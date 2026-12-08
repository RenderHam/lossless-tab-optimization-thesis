#!/usr/bin/env bun
/**
 * Standalone benchmark: plain Chrome vs. Chrome with the extension.
 *
 * Produces results/benchmark/<run-id>/ with per-trial JSON and a readable
 * comparison.md. Two comparisons are recorded:
 *
 *   1. idle overhead   — extension merely loaded, no freeze used
 *   2. freeze benefit  — 50 heavy tabs live (plain) vs. frozen (extension)
 *
 * Defaults: 50 tabs, 3 trials, 15 s warmup, 30 samples at 2 s intervals.
 * Linux records PSS; Windows records Working Set (RSS) via PowerShell/CIM.
 * The two are not comparable with each other.
 */

import { spawnSync } from "node:child_process";
import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { platform } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { CDPError, ChromeSession, Page } from "./cdp.ts";
import { generateBenchmarkFigures } from "./figures.ts";
import {
  CLK_TCK, IS_WINDOWS, MEMORY_PSS, MEMORY_WORKING_SET,
  chromeVersion, findChrome, machineMemoryKb, platformTag,
  resolvePlatformSelection, sampleMemory, sleep,
} from "./platform_support.ts";

const HERE = fileURLToPath(new URL(".", import.meta.url));
const ROOT = fileURLToPath(new URL("../../", import.meta.url));
const FIXTURES = join(HERE, "fixtures");
const RESULTS = join(ROOT, "results", "benchmark");
const PROFILES = join(HERE, "profiles");
const DIST = join(ROOT, "dist");
const FIXTURE_PORT = 8123;

const IDB_LIST_JS = `(async()=>{
  const db = await new Promise((res,rej)=>{
    const r=indexedDB.open('lto-db');
    r.onupgradeneeded=()=>{if(!r.result.objectStoreNames.contains('lto-chunks'))
      r.result.createObjectStore('lto-chunks')};
    r.onsuccess=()=>res(r.result); r.onerror=()=>rej(String(r.error))});
  const st = db.transaction('lto-chunks','readonly').objectStore('lto-chunks');
  const keys = await new Promise((res,rej)=>{const r=st.getAllKeys();
    r.onsuccess=()=>res(r.result); r.onerror=()=>rej(String(r.error))});
  db.close(); return keys;
})()`;

const sleepMs = (ms: number) => sleep(ms);
const round = (v: number, digits = 2) => Number(v.toFixed(digits));
const mean = (values: number[]) => values.length
  ? values.reduce((a, b) => a + b, 0) / values.length : 0;
const floorMean = (values: number[]) => Math.floor(mean(values));

function p95(values: (number | null | undefined)[]): number | null {
  const clean = values.filter((v): v is number => typeof v === "number" && Number.isFinite(v))
    .sort((a, b) => a - b);
  if (!clean.length) return null;
  return clean[Math.max(0, Math.ceil(clean.length * 0.95) - 1)];
}

// --- Fixture server ---------------------------------------------------------

class FixtureServer {
  private server: ReturnType<typeof Bun.serve> | null = null;

  async start(): Promise<void> {
    if (this.server) return;
    this.server = Bun.serve({
      port: FIXTURE_PORT,
      hostname: "127.0.0.1",
      fetch: (request) => {
        const pathname = decodeURIComponent(new URL(request.url).pathname).replace(/^\/+/, "");
        const file = join(FIXTURES, pathname || "index.html");
        if (!file.startsWith(FIXTURES) || !existsSync(file)) {
          return new Response("not found", { status: 404 });
        }
        const type = file.endsWith(".html") ? "text/html; charset=utf-8" : "application/octet-stream";
        return new Response(readFileSync(file), { headers: { "content-type": type } });
      },
    });
    for (let i = 0; i < 50; i++) {
      try {
        const res = await fetch(`http://127.0.0.1:${FIXTURE_PORT}/empty.html`, {
          signal: AbortSignal.timeout(1000),
        });
        if (res.ok) return;
      } catch { /* retry */ }
      await sleepMs(100);
    }
    throw new Error("fixture server did not come up");
  }

  stop(): void { this.server?.stop(true); this.server = null; }
}

// --- Sampling ---------------------------------------------------------------

class Sampler {
  constructor(private rootPid: number, private profile: string) {}

  snapshot(): Record<string, any> {
    const sample = sampleMemory(this.rootPid, this.profile);
    let ticks = 0;
    for (const value of sample.ticks.values()) ticks += value;
    return {
      t: Date.now() / 1000,
      processes: sample.pids.size,
      rss: sample.rss,
      pss: sample.pss,
      pidPss: sample.pidPss,
      ticks,
      metric: sample.metric,
    };
  }

  average(n: number, gapMs: number): Record<string, any> {
    const snaps: any[] = [];
    for (let i = 0; i < n; i++) {
      snaps.push(this.snapshot());
      if (i < n - 1) sleepMs(gapMs);
    }
    return {
      pss: floorMean(snaps.map((s) => s.pss)),
      rss: floorMean(snaps.map((s) => s.rss)),
      processes: snaps[snaps.length - 1].processes,
      pidPss: snaps[snaps.length - 1].pidPss,
    };
  }

  async waitStable(timeoutMs: number, tolerance = 0.01, minReads = 4, gapMs = 1000, minWaitMs = 0): Promise<void> {
    const reads: number[] = [];
    const start = Date.now();
    while (Date.now() - start < timeoutMs) {
      reads.push(this.snapshot().pss);
      if (Date.now() - start >= minWaitMs && reads.length >= minReads) {
        const window = reads.slice(-minReads);
        if (Math.max(...window) - Math.min(...window) <= Math.max(...window) * tolerance) return;
      }
      await sleepMs(gapMs);
    }
  }
}

// --- Minimal extension driver -----------------------------------------------

class ExtensionDriver {
  private pageCache: Page | null = null;

  constructor(private session: ChromeSession) {}

  get popupUrl(): string {
    if (!this.session.extensionId) throw new Error("extension not loaded");
    return `chrome-extension://${this.session.extensionId}/src/ui/popup.html`;
  }

  async eval(expr: string, timeoutMs = 60000): Promise<any> {
    if (!this.pageCache) {
      if (!await this.session.findTarget(this.popupUrl)) await this.session.newTab(this.popupUrl);
      const page = await this.session.page(this.popupUrl, 20000);
      await page.waitReady(15000);
      this.pageCache = page;
    }
    try {
      return await this.pageCache.evaluate(expr, true, timeoutMs);
    } catch (error) {
      if (!(error instanceof CDPError)) throw error;
      this.pageCache = null;
      return this.eval(expr, timeoutMs);
    }
  }

  async tabs(): Promise<any[]> {
    return await this.eval(
      `(async()=>{const t=await chrome.tabs.query({});return t.map(x=>({id:x.id,url:x.url,active:x.active,discarded:x.discarded}))})()`,
    ) ?? [];
  }

  async tabIdFor(url: string): Promise<number | null> {
    for (const tab of await this.tabs()) if (tab.url === url) return tab.id;
    return null;
  }

  async activateControl(): Promise<void> {
    const tabs = await this.tabs();
    if (tabs.some((t) => String(t.url ?? "").startsWith("chrome-extension://") && t.active)) return;
    for (const tab of tabs) {
      if (tab.url === this.popupUrl) {
        await this.eval(`(async()=>{await chrome.tabs.update(${tab.id},{active:true});return true})()`);
        return;
      }
    }
  }

  async freeze(tabId: number): Promise<any> {
    return this.eval(`(async()=>await chrome.runtime.sendMessage({type:'LTO_FREEZE_TAB',tabId:${tabId}}))()`, 90000);
  }

  async restore(tabId: number): Promise<any> {
    return this.eval(`(async()=>await chrome.runtime.sendMessage({type:'LTO_RESTORE_TAB',tabId:${tabId}}))()`, 120000);
  }

  async keys(): Promise<string[]> {
    return await this.eval(IDB_LIST_JS) ?? [];
  }
}

// --- Session runners --------------------------------------------------------

interface Config {
  tabs: number; trials: number; warmupS: number; sampleCount: number; intervalS: number;
  quiesceS: number; chrome: string;
}

function freshProfile(path: string): void {
  rmSync(path, { recursive: true, force: true });
  mkdirSync(path, { recursive: true });
}

async function launch(opts: {
  name: string; profile: string; port: number; urls: string[];
  extensionDir?: string | null; chrome: string;
}): Promise<{ session: ChromeSession; sampler: Sampler }> {
  freshProfile(opts.profile);
  console.log(`[${opts.name}] launching: ${opts.chrome}`);
  const session = new ChromeSession({
    port: opts.port,
    profileDir: opts.profile,
    chromeBin: opts.chrome,
    extensionDir: opts.extensionDir ?? null,
    urls: opts.urls,
    extraFlags: ["--new-window"],
  });
  await session.start();
  if (opts.extensionDir) console.log(`[${opts.name}] extension loaded: ${session.extensionId}`);
  return { session, sampler: new Sampler(session.proc!.pid!, opts.profile) };
}

async function sampleSeries(sampler: Sampler, cfg: Config, label: string): Promise<Record<string, any>> {
  console.log(`[${label}] warming up for ${cfg.warmupS}s with ${cfg.tabs} tabs...`);
  await sleepMs(cfg.warmupS * 1000);
  console.log(`[${label}] sampling ${cfg.sampleCount} times every ${cfg.intervalS}s...`);
  const samples: any[] = [];
  let prevCpu: number | null = null, prevTime: number | null = null;
  for (let i = 0; i < cfg.sampleCount; i++) {
    const snap = sampler.snapshot();
    const now = Date.now() / 1000;
    const cpuSeconds = Number(snap.ticks) / CLK_TCK;
    const cpu = prevCpu !== null && prevTime !== null && now > prevTime
      ? (cpuSeconds - prevCpu) / (now - prevTime) * 100 : null;
    samples.push({
      index: i, time: now, processes: snap.processes,
      rss_bytes: snap.rss, pss_bytes: IS_WINDOWS ? null : snap.pss,
      cpu_percent: cpu,
    });
    prevCpu = cpuSeconds; prevTime = now;
    if (i < cfg.sampleCount - 1) await sleepMs(cfg.intervalS * 1000);
  }
  const metric = IS_WINDOWS ? MEMORY_WORKING_SET : MEMORY_PSS;
  return {
    config: {
      memory_source: IS_WINDOWS ? "powershell" : "proc",
      memory_metric: metric, tabs: cfg.tabs,
      warmup_seconds: cfg.warmupS, sample_interval_seconds: cfg.intervalS,
      sample_count: cfg.sampleCount,
    },
    stats: {
      rss_bytes: { mean: floorMean(samples.map((s) => s.rss_bytes)) },
      pss_bytes: { mean: IS_WINDOWS ? null : floorMean(samples.map((s) => s.pss_bytes ?? 0)) },
      cpu_percent: { mean: mean(samples.map((s) => s.cpu_percent).filter((v): v is number => typeof v === "number")) },
      processes: { mean: mean(samples.map((s) => s.processes)) },
    },
    samples,
  };
}

/** Idle A/B session: plain Chrome vs. Chrome with the extension loaded. */
async function runIdleCase(opts: {
  name: string; profile: string; port: number; urls: string[];
  extensionDir: string | null; cfg: Config;
}): Promise<Record<string, any>> {
  const { session, sampler } = await launch({
    name: opts.name, profile: opts.profile, port: opts.port, urls: opts.urls,
    extensionDir: opts.extensionDir, chrome: opts.cfg.chrome,
  });
  try {
    const result = await sampleSeries(sampler, opts.cfg, opts.name);
    result.name = opts.name;
    result.extension = opts.extensionDir;
    result.timestamp = new Date().toISOString();
    return result;
  } finally {
    session.stop();
  }
}

/** Freeze-benefit case: extension loaded, tabs frozen, before/after samples. */
async function runFreezeCase(opts: {
  name: string; profile: string; port: number; urls: string[]; cfg: Config;
}): Promise<Record<string, any>> {
  const { session, sampler } = await launch({
    name: opts.name, profile: opts.profile, port: opts.port, urls: opts.urls,
    extensionDir: DIST, chrome: opts.cfg.chrome,
  });
  try {
    const driver = new ExtensionDriver(session);
    console.log(`[${opts.name}] warming up for ${opts.cfg.warmupS}s with ${opts.cfg.tabs} tabs...`);
    await sleepMs(opts.cfg.warmupS * 1000);
    await driver.activateControl();
    await sampler.waitStable(30000, 0.01, 4);
    const before = sampler.average(4, 600);

    const freezeMs: number[] = [], restoreMs: number[] = [];
    for (let i = 0; i < opts.urls.length; i++) {
      await driver.activateControl();
      const tabId = await driver.tabIdFor(opts.urls[i]);
      const response = tabId === null ? null : await driver.freeze(tabId);
      if (response?.timings?.totalMs !== undefined) freezeMs.push(response.timings.totalMs);
    }
    console.log(`[${opts.name}] waiting for extension workers to quiesce...`);
    await sampler.waitStable(Math.max(10000, opts.cfg.quiesceS * 2000), 0.01, 5, 1000,
      opts.cfg.quiesceS * 1000);
    const after = sampler.average(4, 600);

    for (const url of opts.urls) {
      const tabId = await driver.tabIdFor(url);
      const response = tabId === null ? null : await driver.restore(tabId);
      if (response?.totalMs !== undefined) restoreMs.push(response.totalMs);
    }

    const saved = before.pss - after.pss;
    const metric = IS_WINDOWS ? MEMORY_WORKING_SET : MEMORY_PSS;
    return {
      name: opts.name,
      timestamp: new Date().toISOString(),
      config: {
        memory_source: IS_WINDOWS ? "powershell" : "proc",
        memory_metric: metric, tabs: opts.cfg.tabs, trial: true,
      },
      stats: {
        pss_bytes: { mean: after.pss },
        rss_bytes: { mean: after.rss },
        cpu_percent: { mean: 0 },
      },
      freeze: {
        before_pss: before.pss, after_pss: after.pss, saved_bytes: saved,
        saved_pct: before.pss ? round(saved / before.pss * 100) : 0,
        freeze_p95_ms: p95(freezeMs), restore_p95_ms: p95(restoreMs),
        processes_before: before.processes, processes_after: after.processes,
      },
      samples: [],
    };
  } finally {
    session.stop();
  }
}

// --- Report -----------------------------------------------------------------

function memoryOf(result: any): number {
  return result?.stats?.pss_bytes?.mean ?? result?.stats?.rss_bytes?.mean ?? 0;
}

function readJson(path: string): any | null {
  try { return JSON.parse(readFileSync(path, "utf8")); } catch { return null; }
}

function writeReport(runDir: string): string {
  const env = readJson(join(runDir, "env.json")) ?? {};
  const summary = readJson(join(runDir, "summary.json")) ?? {};
  const lines = [
    "# Browser benchmark: plain Chrome vs. extension", "",
    `- Run: \`${runDir.split(/[\\/]/).pop()}\``,
    `- Generated: ${new Date().toISOString()}`,
    `- Platform: ${env.os ?? "?"} — metric: ${env.memory_metric ?? "?"}`,
    `- Chrome: ${env.chrome ?? "?"} — tabs: ${summary.tabs ?? "?"}, trials: ${summary.trials ?? "?"}`,
    "",
    "> Windows records Working Set (RSS); Linux records PSS. Numbers from different operating systems are not comparable.",
    "",
    "## Idle overhead (extension loaded, no freeze)", "",
    "| Trial | Plain (MiB) | Extension (MiB) | Ratio | CPU plain % | CPU extension % |",
    "|---|---|---|---|---|---|",
  ];
  for (const t of summary.idle ?? []) {
    lines.push(`| ${t.trial} | ${round(memoryOf(t.baseline) / 2 ** 20, 1)} | ${round(memoryOf(t.extension) / 2 ** 20, 1)} | ${t.ratio === null ? "—" : round(t.ratio, 4)} | ${round(t.baseline.stats.cpu_percent.mean, 1)} | ${round(t.extension.stats.cpu_percent.mean, 1)} |`);
  }
  lines.push(
    "", `**Mean idle ratio:** ${summary.idle_ratio === null || summary.idle_ratio === undefined ? "—" : round(summary.idle_ratio, 4)}`,
    "", "## Freeze benefit (plain live tabs vs. frozen tabs)", "",
    "| Trial | Plain live (MiB) | Extension live (MiB) | Extension frozen (MiB) | Saving (own) | Saving vs plain | Freeze p95 ms | Restore p95 ms |",
    "|---|---|---|---|---|---|---|---|",
  );
  for (const t of summary.freeze ?? []) {
    lines.push(`| ${t.trial} | ${round(memoryOf(t.baseline) / 2 ** 20, 1)} | ${round(t.extension.freeze.before_pss / 2 ** 20, 1)} | ${round(t.extension.freeze.after_pss / 2 ** 20, 1)} | ${round(t.extension.freeze.saved_pct, 1)}% | ${round(t.saved_vs_plain_pct, 1)}% | ${t.extension.freeze.freeze_p95_ms ?? "—"} | ${t.extension.freeze.restore_p95_ms ?? "—"} |`);
  }
  lines.push(
    "", `**Mean saving vs plain:** ${summary.freeze_saving_pct === null || summary.freeze_saving_pct === undefined ? "—" : round(summary.freeze_saving_pct, 1)}%`,
    "", "Each trial is stored as `trial-N-baseline.json`, `trial-N-extension-idle.json` and `trial-N-extension-frozen.json` in this directory.",
    "",
  );
  const out = join(runDir, "comparison.md");
  writeFileSync(out, lines.join("\n"));
  return out;
}

// --- CLI --------------------------------------------------------------------

function parseArgs(argv: string[]): Record<string, string | boolean> {
  const out: Record<string, string | boolean> = {};
  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i];
    if (!arg.startsWith("--")) continue;
    const [key, inline] = arg.slice(2).split("=", 2);
    if (inline !== undefined) { out[key] = inline; continue; }
    const next = argv[i + 1];
    if (next !== undefined && !next.startsWith("--")) { out[key] = next; i++; }
    else out[key] = true;
  }
  return out;
}

async function main(): Promise<void> {
  const [command, ...rest] = process.argv.slice(2);
  const opts = parseArgs(rest);

  if (command === "report") {
    const run = String(opts.run ?? "");
    const dir = join(RESULTS, run);
    if (!run || !existsSync(join(dir, "summary.json"))) throw new Error(`no benchmark run: ${dir}`);
    console.log(writeReport(dir));
    return;
  }
  if (command !== "run" && command !== undefined) {
    console.error("Usage: bench.ts run [--run id] [--linux | --windows] [--tabs N] [--trials N] [--warmup N] [--sample-count N] [--interval N] [--quiesce N] [--chrome PATH]");
    console.error("       bench.ts report --run <id>");
    process.exit(2);
  }
  // Fail fast on --linux/--windows: wrong OS aborts before any run directory
  // or Chrome launch (nothing is recorded). Bench has no test list to carry.
  const selection = resolvePlatformSelection(opts);
  if (selection.tests !== null) {
    throw new Error(`--${selection.expectedOs === "Linux" ? "linux" : "windows"} takes no test list on bench (it runs the whole benchmark)`);
  }

  const cfg: Config = {
    tabs: Number(opts.tabs ?? 50),
    trials: Number(opts.trials ?? 3),
    warmupS: Number(opts.warmup ?? 15),
    sampleCount: Number(opts["sample-count"] ?? 30),
    intervalS: Number(opts.interval ?? 2),
    quiesceS: Number(opts.quiesce ?? 30),
    chrome: String(opts.chrome ?? findChrome()),
  };
  // Auto-generated run ids carry the recording OS; an explicit --run is verbatim.
  const runId = String(opts.run ?? `${new Date().toISOString().replace(/[-:T]/g, "").slice(0, 14)}-${platformTag()}`);
  const runDir = join(RESULTS, runId);
  mkdirSync(runDir, { recursive: true });
  const server = new FixtureServer();
  await server.start();

  const git = spawnSync("git", ["rev-parse", "--short", "HEAD"], { cwd: ROOT, encoding: "utf8" });
  const osName = platform() === "win32" ? "Windows" : platform() === "darwin" ? "macOS" : "Linux";
  writeFileSync(join(runDir, "env.json"), JSON.stringify({
    run: runId,
    timestamp: new Date().toISOString(),
    chrome: chromeVersion(9230, cfg.chrome),
    git_rev: git.status === 0 ? git.stdout?.trim() : "unknown",
    bun: Bun.version,
    os: osName,
    memory_metric: IS_WINDOWS ? MEMORY_WORKING_SET : MEMORY_PSS,
    machine: { cpu_count: navigator.hardwareConcurrency ?? null, mem_total_kb: machineMemoryKb() },
    config: cfg,
  }, null, 2));

  const urls = Array.from({ length: cfg.tabs }, (_, i) =>
    `http://127.0.0.1:${FIXTURE_PORT}/heavy.html?b=${i}`);
  const idle: any[] = [], freeze: any[] = [];
  try {
    for (let trial = 1; trial <= cfg.trials; trial++) {
      console.log(`=== trial ${trial}/${cfg.trials} ===`);
      const base = await runIdleCase({
        name: `trial-${trial}-baseline`, profile: join(PROFILES, `bench-${runId}-b${trial}`),
        port: 9300 + trial * 3, urls, extensionDir: null, cfg,
      });
      writeFileSync(join(runDir, `trial-${trial}-baseline.json`), JSON.stringify(base, null, 2));
      const extIdle = await runIdleCase({
        name: `trial-${trial}-extension-idle`, profile: join(PROFILES, `bench-${runId}-e${trial}`),
        port: 9301 + trial * 3, urls, extensionDir: DIST, cfg,
      });
      writeFileSync(join(runDir, `trial-${trial}-extension-idle.json`), JSON.stringify(extIdle, null, 2));
      const extFrozen = await runFreezeCase({
        name: `trial-${trial}-extension-frozen`, profile: join(PROFILES, `bench-${runId}-f${trial}`),
        port: 9302 + trial * 3, urls, cfg,
      });
      writeFileSync(join(runDir, `trial-${trial}-extension-frozen.json`), JSON.stringify(extFrozen, null, 2));

      const b = memoryOf(base), e = memoryOf(extIdle);
      idle.push({
        trial, baseline: base, extension: extIdle,
        ratio: b ? e / b : null,
      });
      const plainPss = memoryOf(base);
      const frozenPss = extFrozen.freeze.after_pss;
      freeze.push({
        trial, baseline: base, extension: extFrozen,
        saved_vs_plain_pct: plainPss ? round((plainPss - frozenPss) / plainPss * 100) : 0,
      });
    }
  } finally {
    server.stop();
  }

  const idleRatios = idle.map((t) => t.ratio).filter((v): v is number => typeof v === "number");
  const savings = freeze.map((t) => t.saved_vs_plain_pct as number).filter((v) => Number.isFinite(v));
  const summary = {
    run: runId, tabs: cfg.tabs, trials: cfg.trials,
    idle, freeze,
    idle_ratio: idleRatios.length ? mean(idleRatios) : null,
    freeze_saving_pct: savings.length ? mean(savings) : null,
  };
  writeFileSync(join(runDir, "summary.json"), JSON.stringify(summary, null, 2));
  console.log(`report: ${writeReport(runDir)}`);
  console.log(`summary: ${join(runDir, "summary.json")}`);
  try {
    const figures = generateBenchmarkFigures(runDir);
    console.log(`figures: ${figures.length} file(s) in ${join(runDir, "figures")}`);
  } catch (error) {
    console.log(`figure generation skipped: ${error}`);
  }
}

if (import.meta.main) await main();

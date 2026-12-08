#!/usr/bin/env bun
/**
 * Thesis verification harness (TypeScript, Bun-only).
 *
 * Runs the recorded matrix T01..T13 against the built extension in a real
 * Chrome, driving freeze/restore through the extension's own message
 * protocol. Every run — including failures and aborted runs — is recorded as
 * JSON + report.md under results/verification/<run-id>/. Failures stay in
 * the record; a full reset happens only by owner decision (logged in
 * PHASE.md). T11–T13 are Linux-only (they record PSS).
 *
 *   bun tools/thesis-verify/verify.ts run --tests all
 *   bun tools/thesis-verify/verify.ts report --run <run-id>
 *   bun tools/thesis-verify/verify.ts summary
 */

import { spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import { existsSync, mkdirSync, readFileSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { platform } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { CDPError, ChromeSession, Page } from "./cdp.ts";
import { generateVerificationFigures } from "./figures.ts";
import {
  CLK_TCK, IS_WINDOWS, MEMORY_PSS, MEMORY_WORKING_SET,
  chromeVersion, decompressRequestJs, findChrome, machineMemoryKb,
  platformTag, resolvePlatformSelection, sampleMemory, sampledMemoryMean, sleep,
} from "./platform_support.ts";

const HERE = fileURLToPath(new URL(".", import.meta.url));
const ROOT = fileURLToPath(new URL("../../", import.meta.url));
const FIXTURES = join(HERE, "fixtures");
const RESULTS = join(ROOT, "results", "verification");
const PROFILES = join(HERE, "profiles");
const DIST = join(ROOT, "dist");
const FIXTURE_PORT = 8123;
const CDP_PORT = 9226;

const THRESHOLDS: Record<string, number> = {
  T01_freeze_success_rate: 0.95,
  T04_element_ratio_max: 1.10,
  T05_per_tab_mean_pct: 90.0,
  T05_per_tab_p10_pct: 90.0,
  T06_aggregate_pct: 80.0,
  T07_overhead_ratio_max: 1.10,
  T08_freeze_p95_ms: 2000.0,
  T08_restore_p95_ms: 5000.0,
  T08_max_batch_ms: 50.0,
  T10_slope_pct_per_cycle: 1.0,
  // T13: per-pair (time ratio)/(state-size ratio) — the denominator is the
  // serialized state in bytes, which is proportional to DOM node count for
  // these fixtures (element counts are recorded alongside as the DOM-size
  // view). Linear growth scores ≈ 1; quadratic growth would score ≈ the
  // size ratio (≥ 1000 for our fixtures). 5 tolerates fixed-cost noise on
  // the smallest page without admitting O(N²).
  T13_time_vs_size_ratio_max: 5.0,
};

const TEST_NAMES: Record<string, string> = {
  T01: "freeze success rate",
  T02: "byte-exact fidelity after freeze/restore",
  T03: "restore mode correctness (+ auto-restore)",
  T04: "no duplicated UI after restore",
  T05: "per-tab memory saving",
  T06: "aggregate memory saving across 50 tabs",
  T07: "extension idle memory overhead",
  T08: "freeze/restore latency and spikes",
  T09: "determinism of capture+compression",
  T10: "stress: 20 freeze/restore cycles, leak check",
  T11: "Chrome-native discard vs extension restore",
  T12: "compression metrics + >4 MiB round trip",
  T13: "capture/restore scaling (O(N) evidence)",
};

// --- Small helpers -----------------------------------------------------------

const round = (value: number, digits = 2): number => Number(value.toFixed(digits));
const mean = (values: number[]): number => values.length
  ? values.reduce((a, b) => a + b, 0) / values.length : 0;
const floorMean = (values: number[]): number => Math.floor(mean(values));

function percentile(values: (number | null | undefined)[], percent: number): number | null {
  const clean = values.filter((v): v is number => typeof v === "number" && Number.isFinite(v))
    .sort((a, b) => a - b);
  if (!clean.length) return null;
  // nearest rank, deterministic (same as the Python harness)
  return clean[Math.max(0, Math.ceil(clean.length * percent / 100) - 1)];
}
const p95 = (values: (number | null | undefined)[]) => percentile(values, 95);
const p10 = (values: (number | null | undefined)[]) => percentile(values, 10);
const nowIso = (): string => new Date().toISOString();

function firstDiff(a: string, b: string): string {
  if (a === b) return "";
  let i = 0;
  while (i < Math.min(a.length, b.length) && a[i] === b[i]) i++;
  const lo = Math.max(0, i - 60);
  return `at char ${i}: ...${JSON.stringify(a.slice(lo, i + 60))} vs ...${JSON.stringify(b.slice(lo, i + 60))}` +
    ` (len ${a.length} vs ${b.length})`;
}

// Sensitive fields (password, credit-card) are deliberately not captured by
// the extension — after restore they show the server-rendered value again.
// The fidelity comparison therefore excludes them, and records which ones.
function isSensitiveFormEntry(f: any): boolean {
  const type = String(f.type ?? "").toLowerCase();
  if (type === "password") return true;
  return String(f.ac ?? "").toLowerCase().startsWith("cc-");
}

function compareSnapshots(a: any, b: any, scrollTol = 2): Record<string, any> {
  const htmlOk = a.html === b.html;
  const sensitiveIds = [...(a.forms ?? []), ...(b.forms ?? [])]
    .filter(isSensitiveFormEntry).map((f: any) => f.id || f.name || `#${f.i}`).filter((v: string, i: number, arr: string[]) => arr.indexOf(v) === i);
  const formsOf = (s: any) => JSON.stringify((s.forms ?? []).filter((f: any) => !isSensitiveFormEntry(f)));
  const formsOk = formsOf(a) === formsOf(b);
  const scrollDelta = Math.max(Math.abs(a.scroll[0] - b.scroll[0]), Math.abs(a.scroll[1] - b.scroll[1]));
  return {
    html_equal: htmlOk,
    forms_equal: formsOk,
    scroll_ok: scrollDelta <= scrollTol,
    scroll_before: a.scroll,
    scroll_after: b.scroll,
    elements_before: a.elements,
    elements_after: b.elements,
    html_diff: htmlOk ? "" : firstDiff(a.html, b.html),
    forms_before: (a.forms ?? []).filter((f: any) => !isSensitiveFormEntry(f)),
    forms_after: (b.forms ?? []).filter((f: any) => !isSensitiveFormEntry(f)),
    sensitive_fields_excluded: sensitiveIds,
  };
}

// --- Page-side JS ------------------------------------------------------------

const SNAPSHOT_JS = `(() => {
  const root = document.documentElement.cloneNode(true);
  root.querySelectorAll('[data-lto-id]').forEach(e => e.removeAttribute('data-lto-id'));
  root.querySelectorAll('input').forEach(e => e.removeAttribute('value'));
  root.querySelectorAll('textarea').forEach(e => { e.textContent = ''; });
  root.querySelectorAll('option[selected]').forEach(e => e.removeAttribute('selected'));
  const forms = [...document.querySelectorAll('input, textarea, select')].map((el, i) => {
    const tag = el.tagName;
    let v;
    if (tag === 'INPUT' && (el.type === 'checkbox' || el.type === 'radio')) v = el.checked;
    else if (tag === 'SELECT') v = el.multiple ? [...el.selectedOptions].map(o => o.value) : el.value;
    else v = el.value;
    return { i, tag, type: el.type || '', ac: el.autocomplete || '', id: el.id || '', name: el.name || '', v };
  });
  return {
    url: location.href, title: document.title, html: root.outerHTML, forms,
    scroll: [Math.round(window.scrollX), Math.round(window.scrollY)],
    elements: document.querySelectorAll('*').length,
    bodyChildren: document.body ? document.body.children.length : -1,
    ready: document.readyState,
  };
})()`;

const TYPING_JS = `(() => {
  const set = (id, v) => { const el = document.getElementById(id); if (el) el.value = v; };
  set('f-name', 'typed-name-42');
  set('f-nick', 'typed-nick-7');
  set('f-pw', 'typed-secret');
  set('f-cc', 'typed-cc-4242');
  const agree = document.getElementById('f-agree');
  if (agree) agree.checked = false;
  const radios = document.querySelectorAll('input[name="plan"]');
  if (radios[0]) radios[0].checked = true;
  set('f-bio', 'typed bio line one\\nline two');
  set('f-country', 'br');
  const langs = document.getElementById('f-langs');
  if (langs) [...langs.options].forEach(o => { o.selected = (o.value === 'pt' || o.value === 'de'); });
  window.scrollTo(0, 1200);
  return true;
})()`;

const IDB_LIST_JS = `(async()=>{
  const db = await new Promise((res,rej)=>{
    const r=indexedDB.open('lto-db');
    r.onupgradeneeded=()=>{if(!r.result.objectStoreNames.contains('lto-chunks'))
      r.result.createObjectStore('lto-chunks')};
    r.onsuccess=()=>res(r.result); r.onerror=()=>rej(String(r.error))});
  const st = db.transaction('lto-chunks','readonly').objectStore('lto-chunks');
  const keys = await new Promise((res,rej)=>{const r=st.getAllKeys();
    r.onsuccess=()=>res(r.result); r.onerror=()=>rej(String(r.error))});
  const metas=[];
  for (const k of keys){
    if (typeof k==='string' && k.endsWith('/meta')){
      metas.push(await new Promise((res,rej)=>{const r=st.get(k);
        r.onsuccess=()=>res(r.result); r.onerror=()=>rej(String(r.error))}));
    }
  }
  db.close();
  return metas;
})()`;

function chunksJs(tabId: number): string {
  return `(async()=>{
    const db = await new Promise((res,rej)=>{
      const r=indexedDB.open('lto-db');
      r.onupgradeneeded=()=>{if(!r.result.objectStoreNames.contains('lto-chunks'))
        r.result.createObjectStore('lto-chunks')};
      r.onsuccess=()=>res(r.result); r.onerror=()=>rej(String(r.error))});
    const st = db.transaction('lto-chunks','readonly').objectStore('lto-chunks');
    const keys = await new Promise((res,rej)=>{const r=st.getAllKeys();
      r.onsuccess=()=>res(r.result); r.onerror=()=>rej(String(r.error))});
    const prefix = 'tab-${tabId}/chunk-';
    const idxs = keys.filter(k=>typeof k==='string'&&k.startsWith(prefix))
      .map(k=>parseInt(k.slice(prefix.length),10)).sort((a,b)=>a-b);
    const parts=[];
    let total=0;
    for (const i of idxs){
      const buf = await new Promise((res,rej)=>{const r=st.get(prefix+String(i).padStart(6,'0'));
        r.onsuccess=()=>res(r.result); r.onerror=()=>rej(String(r.error))});
      const u8 = new Uint8Array(buf);
      parts.push(u8); total+=u8.length;
    }
    db.close();
    const all = new Uint8Array(total);
    let off=0; for (const p of parts){all.set(p,off); off+=p.length;}
    let bin='';
    const CH=0x8000;
    for (let i=0;i<all.length;i+=CH){
      bin += String.fromCharCode.apply(null, all.subarray(i,i+CH));
    }
    return btoa(bin);
  })()`;
}

// --- Fixture server (Bun.serve, no Python http.server) ------------------------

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
        const body = readFileSync(file);
        const type = file.endsWith(".html") ? "text/html; charset=utf-8"
          : file.endsWith(".js") ? "text/javascript; charset=utf-8"
          : "application/octet-stream";
        return new Response(body, { headers: { "content-type": type } });
      },
    });
    // Wait until it actually accepts connections. Use async fetch — a
    // synchronous curl would block Bun's event loop and starve the server.
    for (let i = 0; i < 50; i++) {
      try {
        const res = await fetch(`http://127.0.0.1:${FIXTURE_PORT}/empty.html`, {
          signal: AbortSignal.timeout(1000),
        });
        if (res.ok) return;
      } catch { /* retry */ }
      await sleep(100);
    }
    throw new Error("fixture server did not come up");
  }

  stop(): void {
    this.server?.stop(true);
    this.server = null;
  }
}

// --- Sampler ---------------------------------------------------------------

// --- Deterministic large fixture (>4 MiB state, generated not committed) -----

const GEN_FIXTURES = join(FIXTURES, ".gen");

/**
 * Deterministically generate `.gen/large.html`: ~4.6 MiB of pseudo-random but
 * reproducible prose (fixed seed + fixed word list), enough to push the
 * serialized tab state past the 4 MiB decompression fallback in
 * public/compression-worker.js. Regenerated on every run; never committed
 * (gitignored) — the run record stores its byte size and SHA-256 instead.
 */
export function ensureLargeFixture(): { file: string; bytes: number; sha256: string } {
  mkdirSync(GEN_FIXTURES, { recursive: true });
  const file = join(GEN_FIXTURES, "large.html");
  const WORDS = [
    "alpha", "brisk", "canvas", "delta", "ember", "flint", "granite", "harbor",
    "indigo", "jade", "kelp", "lumen", "mica", "nimbus", "onyx", "prairie",
    "quartz", "ridge", "sable", "thicket", "umbra", "veld", "willow", "xenon",
    "yarrow", "zephyr", "buffer", "cache", "discard", "entropy", "frame",
    "graph", "hash", "invariant", "journal", "kernel", "lattice", "metric",
    "node", "orbit", "payload", "queue", "render", "socket", "thread",
    "ultra", "vector", "window", "yield", "snapshot", "restore", "freeze",
  ];
  let seed = 0x9e3779b9;
  const next = (): number => {
    seed = (seed + 0x6d2b79f5) | 0;
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
  const TARGET_CHARS = Math.round(4.6 * 1024 * 1024);
  const paras: string[] = [];
  let chars = 0;
  while (chars < TARGET_CHARS) {
    const words: string[] = [];
    while (words.length < 620) words.push(WORDS[Math.floor(next() * WORDS.length)]);
    const text = words.join(" ");
    chars += text.length;
    paras.push(`<p>${text}</p>`);
  }
  const html = `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<title>LTO fixture — large (generated)</title>
<style>body { font-family: system-ui, sans-serif; margin: 16px; }</style>
</head>
<body>
<h1>Large deterministic fixture</h1>
<p id="status">generated: ${paras.length} paragraphs, ${chars} text characters</p>
${paras.join("\n")}
</body>
</html>
`;
  const bytes = Buffer.byteLength(html);
  writeFileSync(file, html);
  const sha256 = createHash("sha256").update(html).digest("hex");
  return { file, bytes, sha256 };
}

class Sampler {
  readonly memoryMetric = IS_WINDOWS ? MEMORY_WORKING_SET : MEMORY_PSS;
  samples: any[] = [];
  private stopFlag = false;
  private captureDone: Promise<void> | null = null;

  constructor(private rootPid: number, private profileDir?: string, private intervalMs = 500) {}

  snapshot(): Record<string, any> {
    const sample = sampleMemory(this.rootPid, this.profileDir);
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

  async average(n = 3, gapMs = 400): Promise<Record<string, any>> {
    const snaps: any[] = [];
    for (let i = 0; i < n; i++) {
      snaps.push(this.snapshot());
      if (i < n - 1) await sleep(gapMs);
    }
    return {
      pss: floorMean(snaps.map((s) => s.pss)),
      rss: floorMean(snaps.map((s) => s.rss)),
      processes: snaps[snaps.length - 1].processes,
      pidPss: snaps[snaps.length - 1].pidPss,
      snapshots: n,
    };
  }

  async waitStable(timeoutMs = 15000, tolerance = 0.02, minReads = 3,
                   gapMs = 500, minWaitMs = 0): Promise<number> {
    const reads: number[] = [];
    const start = Date.now();
    const deadline = start + timeoutMs;
    while (Date.now() < deadline) {
      reads.push(this.snapshot().pss);
      if (Date.now() - start >= minWaitMs && reads.length >= minReads) {
        const window = reads.slice(-minReads);
        const spread = Math.max(...window) - Math.min(...window);
        if (spread <= Math.max(...window) * tolerance) return window[window.length - 1];
      }
      await sleep(gapMs);
    }
    return reads.length ? reads[reads.length - 1] : 0;
  }

  startCapture(): void {
    this.samples = [];
    this.stopFlag = false;
    this.captureDone = (async () => {
      let prev: any = null;
      while (!this.stopFlag) {
        const s = this.snapshot();
        let cpu: number | null = null;
        if (prev) {
          const dt = s.t - prev.t;
          if (dt > 0) cpu = (s.ticks - prev.ticks) / CLK_TCK / dt * 100;
        }
        s.cpu = cpu;
        this.samples.push(s);
        prev = s;
        await sleep(this.intervalMs);
      }
    })();
  }

  async stopCapture(): Promise<Record<string, any>> {
    this.stopFlag = true;
    if (this.captureDone) await this.captureDone;
    const cpus = this.samples.map((s) => s.cpu).filter((v): v is number => typeof v === "number");
    return {
      samples: this.samples.length,
      peak_pss: this.samples.length ? Math.max(...this.samples.map((s) => s.pss)) : null,
      peak_rss: this.samples.length ? Math.max(...this.samples.map((s) => s.rss)) : null,
      peak_cpu_pct: cpus.length ? Math.max(...cpus) : null,
      series: this.samples.map((s) => ({ t: round(s.t, 2), pss: s.pss, cpu: s.cpu })),
    };
  }
}

// --- Extension driver -------------------------------------------------------

class Ext {
  private pageCache: Page | null = null;
  constructor(private session: ChromeSession) {}

  get popupUrl(): string {
    if (!this.session.extensionId) throw new Error("extension not loaded");
    return `chrome-extension://${this.session.extensionId}/src/ui/popup.html`;
  }

  async page(): Promise<Page> {
    if (!this.pageCache) {
      if (!await this.session.findTarget(this.popupUrl)) await this.session.newTab(this.popupUrl);
      const page = await this.session.page(this.popupUrl, 20000);
      await page.waitReady(15000);
      this.pageCache = page;
    }
    return this.pageCache;
  }

  async eval(expr: string, timeoutMs = 60000): Promise<any> {
    try {
      return await (await this.page()).evaluate(expr, true, timeoutMs);
    } catch (error) {
      if (!(error instanceof CDPError)) throw error;
      this.pageCache = null;
      return (await this.page()).evaluate(expr, true, timeoutMs);
    }
  }

  async tabs(): Promise<any[]> {
    return await this.eval(
      `(async()=>{const t=await chrome.tabs.query({});return t.map(x=>({id:x.id,url:x.url,active:x.active,discarded:x.discarded,title:x.title||''}))})()`,
    ) ?? [];
  }

  async tabIdFor(url: string): Promise<number | null> {
    for (const tab of await this.tabs()) if (tab.url === url) return tab.id;
    return null;
  }

  async activate(tabId: number): Promise<void> {
    await this.eval(`(async()=>{await chrome.tabs.update(${tabId},{active:true});return true})()`);
  }

  async activateControl(): Promise<void> {
    const tabs = await this.tabs();
    if (tabs.some((t) => String(t.url ?? "").startsWith("chrome-extension://") && t.active)) return;
    for (const tab of tabs) {
      if (tab.url === this.popupUrl) { await this.activate(tab.id); return; }
    }
  }

  async freeze(tabId: number, timeoutMs = 90000): Promise<any> {
    return this.eval(`(async()=>await chrome.runtime.sendMessage({type:'LTO_FREEZE_TAB',tabId:${tabId}}))()`, timeoutMs);
  }

  async restore(tabId: number, timeoutMs = 120000): Promise<any> {
    return this.eval(`(async()=>await chrome.runtime.sendMessage({type:'LTO_RESTORE_TAB',tabId:${tabId}}))()`, timeoutMs);
  }

  async deleteSnapshot(tabId: number): Promise<any> {
    return this.eval(`(async()=>await chrome.runtime.sendMessage({type:'LTO_DELETE_SNAPSHOT',tabId:${tabId}}))()`);
  }

  async snapshots(): Promise<any[]> {
    return await this.eval(IDB_LIST_JS) ?? [];
  }

  async chunksB64(tabId: number): Promise<string> {
    return this.eval(chunksJs(tabId), 60000);
  }

  async decompressB64(payloadB64: string, timeoutMs = 60000): Promise<string> {
    return this.eval(decompressRequestJs(payloadB64), timeoutMs);
  }

  async cleanupSnapshots(): Promise<number> {
    let metas: any[];
    try { metas = await this.snapshots(); }
    catch (error) { console.log(`  warning: could not list snapshots: ${error}`); return 0; }
    for (const meta of metas) {
      try { await this.deleteSnapshot(meta.tabId); } catch { /* ignore */ }
    }
    return metas.length;
  }
}

// --- Harness ---------------------------------------------------------------

interface Args {
  tests: string; run?: string; tabs: number; smallTabs: number;
  benchTabs: number; cycles: number; keepProfile: boolean; chrome?: string;
}

export class Harness {
  readonly runId: string;
  readonly runDir: string;
  readonly profileDir: string;
  readonly server = new FixtureServer();
  session: ChromeSession | null = null;
  ext: Ext | null = null;
  sampler: Sampler | null = null;
  chromeBin: string;
  private hostSeq = 0;

  constructor(readonly args: Args) {
    // Auto-generated run ids carry the recording OS (`20261208143022-linux`);
    // an explicit --run is used verbatim.
    this.runId = args.run ?? `${new Date().toISOString().replace(/[-:T]/g, "").slice(0, 14)}-${platformTag()}`;
    this.runDir = join(RESULTS, this.runId);
    this.profileDir = join(PROFILES, this.runId);
    mkdirSync(this.runDir, { recursive: true });
    this.chromeBin = findChrome(args.chrome ?? null);
  }

  async start(): Promise<void> {
    await this.server.start();
    rmSync(this.profileDir, { recursive: true, force: true });
    mkdirSync(this.profileDir, { recursive: true });
    this.session = new ChromeSession({
      port: CDP_PORT,
      profileDir: this.profileDir,
      chromeBin: this.chromeBin,
      extensionDir: DIST,
      extraFlags: ["--host-resolver-rules=MAP *.lto.test 127.0.0.1"],
    });
    await this.session.start();
    if (!this.session.extensionId) throw new Error("extension did not load");
    this.ext = new Ext(this.session);
    this.sampler = new Sampler(this.session.proc!.pid!, this.profileDir);
    this.writeEnv();
  }

  async stop(): Promise<void> {
    try {
      this.session?.stop();
    } catch (error) {
      console.log(`warning: browser shutdown failed: ${error}`);
    }
    this.server.stop();
    if (this.args.keepProfile) return;
    // Windows keeps profile files locked until the last Chrome process exits.
    // Retry briefly instead of letting cleanup abort report generation.
    for (let attempt = 0; attempt < 10; attempt++) {
      try {
        rmSync(this.profileDir, { recursive: true, force: true });
        return;
      } catch (error) {
        if (attempt === 9) {
          console.log(`warning: could not remove profile ${this.profileDir}: ${error}`);
        } else {
          await sleep(500);
        }
      }
    }
  }

  async openFixture(name: string): Promise<string> {
    const host = `x${String(++this.hostSeq).padStart(3, "0")}.lto.test`;
    const url = `http://${host}:${FIXTURE_PORT}/${name}`;
    await this.session!.newTab(url);
    const page = await this.session!.page(url, 20000);
    await page.waitReady(20000);
    await sleep(400);
    return url;
  }

  pageFor(url: string, waitMs = 10000): Promise<Page> {
    return this.session!.page(url, waitMs);
  }

  async tabId(url: string): Promise<number> {
    const id = await this.ext!.tabIdFor(url);
    if (id === null) throw new Error(`no chrome tab for ${url}`);
    return id;
  }

  async freezeUrl(url: string): Promise<[number, any]> {
    await this.ext!.activateControl();
    const id = await this.tabId(url);
    return [id, await this.ext!.freeze(id)];
  }

  async restoreUrl(url: string): Promise<[number, any]> {
    const id = await this.tabId(url);
    return [id, await this.ext!.restore(id)];
  }

  async closeUrls(urls: string[]): Promise<void> {
    for (const url of urls) {
      const target = await this.session!.findTarget(url);
      if (target) await this.session!.closeTab(target.id);
    }
  }

  async warmupExtension(): Promise<void> {
    const url = await this.openFixture("light.html");
    await this.freezeUrl(url);
    await this.restoreUrl(url);
    await this.closeUrls([url]);
  }

  writeEnv(): void {
    const git = spawnSync("git", ["rev-parse", "--short", "HEAD"], { cwd: ROOT, encoding: "utf8" });
    const osName = platform() === "win32" ? "Windows" : platform() === "darwin" ? "macOS" : "Linux";
    const env = {
      run: this.runId,
      timestamp: nowIso(),
      chrome: chromeVersion(CDP_PORT, this.chromeBin),
      git_rev: git.status === 0 ? git.stdout?.trim() : "unknown",
      extension_id: this.session?.extensionId ?? null,
      extension_dir: DIST,
      bun: Bun.version,
      os: osName,
      machine: { cpu_count: navigator.hardwareConcurrency ?? null, mem_total_kb: machineMemoryKb() },
      memory_metric: this.sampler?.memoryMetric ?? "unknown",
      memory_backend: IS_WINDOWS ? "windows-cim-working-set" : "linux-proc-smaps",
      thresholds: THRESHOLDS,
    };
    writeFileSync(join(this.runDir, "env.json"), JSON.stringify(env, null, 2));
  }

  record(test: string, result: string, metrics: any, extra: Record<string, any> = {}): void {
    let path = join(this.runDir, `${test}.json`);
    let n = 2;
    while (existsSync(path)) path = join(this.runDir, `${test}-${n++}.json`);
    const doc: Record<string, any> = {
      test, name: TEST_NAMES[test] ?? test, run: this.runId,
      started: extra.started ?? nowIso(), finished: nowIso(),
      threshold: extra.threshold ?? "", result, metrics,
      notes: extra.notes ?? [], artifacts: extra.artifacts ?? [], config: extra.config ?? {},
    };
    if (extra.error) doc.error = extra.error;
    writeFileSync(path, JSON.stringify(doc, null, 2));
    console.log(`[${test}] ${result.toUpperCase()}${extra.error ? ` — ${extra.error}` : ""}`);
  }
}

// --- T01–T10 ---------------------------------------------------------------

async function t01(ctx: Harness): Promise<void> {
  const n = ctx.args.tabs;
  const started = nowIso();
  const urls: string[] = [];
  const rows: any[] = [];
  try {
    for (let i = 0; i < n; i++) urls.push(await ctx.openFixture("light.html"));
    await ctx.ext!.activateControl();
    await sleep(2000);
    for (let i = 0; i < urls.length; i++) {
      const url = urls[i];
      try {
        const [tid, resp] = await ctx.freezeUrl(url);
        const meta = (await ctx.ext!.snapshots()).find((m) => m.tabId === tid);
        rows.push({
          url, ok: !!resp?.ok, rawBytes: resp?.rawBytes, compressedBytes: resp?.compressedBytes,
          timings: resp?.timings, meta_present: !!meta, error: resp?.error,
        });
      } catch (error) {
        rows.push({ url, ok: false, error: String(error) });
      }
      console.log(`  T01 ${i + 1}/${n}: ${rows[rows.length - 1].ok ? "ok" : rows[rows.length - 1].error}`);
    }
    const excluded = rows.filter((r) => r.rawBytes === 0 && r.ok);
    const failed = rows.filter((r) => !r.ok && !excluded.includes(r));
    const successes = rows.filter((r) => r.ok && (r.rawBytes ?? 0) > 0 && r.meta_present);
    const eligible = rows.length - excluded.length;
    const rate = eligible ? successes.length / eligible : 0;
    const result = eligible && rate >= THRESHOLDS.T01_freeze_success_rate ? "pass" : "fail";
    ctx.record("T01", result, {
      attempted: rows.length, eligible, succeeded: successes.length,
      excluded_auto_discarded: excluded.length, failed: failed.length,
      success_rate: round(rate, 4),
      freeze_total_ms: successes.map((r) => r.timings?.totalMs).filter((v) => v !== undefined),
      rows,
    }, {
      threshold: `success rate >= ${Math.round(THRESHOLDS.T01_freeze_success_rate * 100)}% of eligible tabs`,
      config: { tabs: n, fixture: "light.html" }, started,
      notes: [failed.length ? `${failed.length} freeze(s) failed` : "all eligible tabs froze"],
    });
  } catch (error) {
    ctx.record("T01", "error", { rows }, { error: String(error), started, config: { tabs: n, fixture: "light.html" } });
  } finally {
    await ctx.closeUrls(urls);
    if (ctx.ext) await ctx.ext.cleanupSnapshots();
  }
}

async function t02(ctx: Harness): Promise<void> {
  const started = nowIso();
  const urls: string[] = [];
  try {
    const uForm = await ctx.openFixture("form.html");
    const uDyn = await ctx.openFixture("dynamic.html");
    urls.push(uForm, uDyn);
    await (await ctx.pageFor(uForm)).evaluate(TYPING_JS);
    await (await ctx.pageFor(uDyn)).evaluate("window.scrollTo(0, 800); true");
    await sleep(300);

    const before: Record<string, any> = {}, after: Record<string, any> = {};
    for (const url of urls) {
      before[url] = await (await ctx.pageFor(url)).evaluate(SNAPSHOT_JS, true, 30000);
      try { await (await ctx.pageFor(url)).screenshot(join(ctx.runDir, `T02-before-${url.split("/")[2].split(".")[0]}.png`)); } catch { /* optional */ }
    }
    for (const url of urls) await ctx.freezeUrl(url);
    // Read the stored payload back and prove the typed secrets were never
    // written: neither the password nor the credit-card value may appear in
    // the compressed snapshot that lands in IndexedDB.
    const formTid = await ctx.tabId(uForm);
    const storedB64 = await ctx.ext!.chunksB64(formTid);
    const storedJson = Buffer.from(await ctx.ext!.decompressB64(storedB64), "base64").toString("utf8");
    const storedState = JSON.parse(storedJson);
    const storedFormKeys = Object.keys(storedState.formInputs ?? {});
    const secrets = ["typed-secret", "typed-cc-4242"];
    const leakedSecrets = secrets.filter((s) => storedJson.includes(s));
    const storedSensitiveKeys = storedFormKeys.filter((k) => k === "#f-pw" || k === "#f-cc");
    const secretsNotStored = leakedSecrets.length === 0 && storedSensitiveKeys.length === 0;
    const restores: Record<string, any> = {};
    for (const url of urls) restores[url] = (await ctx.restoreUrl(url))[1];
    await sleep(500);
    for (const url of urls) {
      after[url] = await (await ctx.pageFor(url)).evaluate(SNAPSHOT_JS, true, 30000);
      try { await (await ctx.pageFor(url)).screenshot(join(ctx.runDir, `T02-after-${url.split("/")[2].split(".")[0]}.png`)); } catch { /* optional */ }
    }
    const comparisons: Record<string, any> = {};
    for (const url of urls) comparisons[url] = compareSnapshots(before[url], after[url]);
    const allOk = Object.values(comparisons).every((c) => c.html_equal && c.forms_equal && c.scroll_ok);
    const restoreOk = Object.values(restores).every((r) => r?.ok);
    const notes: string[] = [];
    for (const [url, c] of Object.entries(comparisons)) {
      if (!(c.html_equal && c.forms_equal && c.scroll_ok)) notes.push(`${url}: ${c.html_diff || "forms/scroll mismatch"}`);
    }
    if (!secretsNotStored) notes.push(`sensitive data in stored payload: keys=${storedSensitiveKeys.join(",") || "none"} secrets=${leakedSecrets.join(",") || "none"}`);
    ctx.record("T02", allOk && restoreOk && secretsNotStored ? "pass" : "fail", {
      tabs: urls, comparisons, restore_responses: restores,
      sensitive_fields_not_stored: secretsNotStored,
      stored_form_keys: storedFormKeys,
    }, {
      threshold: "html == AND form values == AND scroll ±2px for every tab AND password/credit-card absent from stored payload",
      config: { fixture: ["form.html", "dynamic.html"] }, started, notes,
      artifacts: readdirSync(ctx.runDir).filter((f) => f.startsWith("T02-") && f.endsWith(".png")).sort(),
    });
  } catch (error) {
    ctx.record("T02", "error", {}, { error: String(error), started });
  } finally {
    await ctx.closeUrls(urls);
    if (ctx.ext) await ctx.ext.cleanupSnapshots();
  }
}

async function t03(ctx: Harness): Promise<void> {
  const started = nowIso();
  const urls: string[] = [];
  try {
    const uForm = await ctx.openFixture("form.html");
    const uEmpty = await ctx.openFixture("empty.html");
    urls.push(uForm, uEmpty);
    await (await ctx.pageFor(uForm)).evaluate(TYPING_JS);
    const modes: Record<string, any> = {};
    for (const url of urls) {
      await ctx.freezeUrl(url);
      const resp = (await ctx.restoreUrl(url))[1] ?? {};
      modes[url] = {
        ok: resp.ok, mode: resp.hydration?.mode, totalNodes: resp.hydration?.totalNodes,
        formApplied: resp.hydration?.formApplied, error: resp.error,
      };
    }
    await ctx.freezeUrl(uForm);
    const tid = await ctx.tabId(uForm);
    await ctx.ext!.activate(tid);
    let autoOk = false, autoDetail = "";
    const deadline = Date.now() + 15000;
    while (Date.now() < deadline) {
      try {
        const tabs = await ctx.ext!.tabs();
        const tab = tabs.find((t) => t.id === tid);
        if (tab && !tab.discarded) {
          const snap = await (await ctx.pageFor(uForm)).evaluate(SNAPSHOT_JS, true, 10000);
          const vals: Record<string, any> = {};
          for (const f of snap.forms) if (f.id) vals[f.id] = f.v;
          if (vals["f-name"] === "typed-name-42") { autoOk = true; break; }
          autoDetail = `tab live but values not restored: ${JSON.stringify(vals["f-name"])}`;
        }
      } catch (error) { autoDetail = String(error); }
      await sleep(500);
    }
    const expectOverlay = modes[uForm]?.mode === "overlay";
    const expectFull = modes[uEmpty]?.mode === "full";
    const notes: string[] = [];
    if (!expectOverlay) notes.push(`form.html mode=${modes[uForm]?.mode}, expected overlay`);
    if (!expectFull) notes.push(`empty.html mode=${modes[uEmpty]?.mode}, expected full`);
    if (!autoOk) notes.push(`auto-restore on activation failed: ${autoDetail}`);
    ctx.record("T03", expectOverlay && expectFull && autoOk ? "pass" : "fail", {
      modes, auto_restore_ok: autoOk,
    }, {
      threshold: "form page => overlay; empty page => full; activation auto-restores typed value",
      config: { fixture: ["form.html", "empty.html"] }, started, notes,
    });
  } catch (error) {
    ctx.record("T03", "error", {}, { error: String(error), started });
  } finally {
    await ctx.closeUrls(urls);
    if (ctx.ext) await ctx.ext.cleanupSnapshots();
  }
}

async function t04(ctx: Harness): Promise<void> {
  const started = nowIso();
  const urls: string[] = [];
  try {
    for (const name of ["form.html", "dynamic.html", "heavy.html"]) urls.push(await ctx.openFixture(name));
    await ctx.ext!.activateControl();
    const before: Record<string, any> = {}, after: Record<string, any> = {};
    const artifacts: string[] = [];
    for (const url of urls) {
      before[url] = await (await ctx.pageFor(url)).evaluate(SNAPSHOT_JS, true, 30000);
      try {
        const name = `T04-before-${url.split("/")[2].split(".")[0]}.png`;
        await (await ctx.pageFor(url)).screenshot(join(ctx.runDir, name));
        artifacts.push(name);
      } catch { /* optional */ }
    }
    for (const url of urls) await ctx.freezeUrl(url);
    for (const url of urls) await ctx.restoreUrl(url);
    await sleep(500);
    for (const url of urls) {
      after[url] = await (await ctx.pageFor(url)).evaluate(SNAPSHOT_JS, true, 30000);
      try {
        const name = `T04-after-${url.split("/")[2].split(".")[0]}.png`;
        await (await ctx.pageFor(url)).screenshot(join(ctx.runDir, name));
        artifacts.push(name);
      } catch { /* optional */ }
    }
    const ratios: Record<string, number | null> = {}, perTab: Record<string, any> = {};
    for (const url of urls) {
      const b = before[url].elements, a = after[url].elements;
      const ratio = b ? a / b : null;
      ratios[url] = ratio;
      const htmlEqual = before[url].html === after[url].html;
      perTab[url] = {
        elements_before: b, elements_after: a, ratio: ratio === null ? null : round(ratio, 4),
        html_equal: htmlEqual, diff: htmlEqual ? "" : firstDiff(before[url].html, after[url].html),
      };
    }
    const valid = Object.values(ratios).filter((r): r is number => r !== null);
    const maxRatio = valid.length ? Math.max(...valid) : 0;
    ctx.record("T04", maxRatio <= THRESHOLDS.T04_element_ratio_max ? "pass" : "fail", {
      per_tab: perTab, max_ratio: round(maxRatio, 4),
    }, {
      threshold: `max element-count ratio <= ${THRESHOLDS.T04_element_ratio_max}`,
      config: { fixture: ["form.html", "dynamic.html", "heavy.html"] }, started,
      notes: Object.entries(perTab).filter(([, d]) => !d.html_equal).map(([u]) => u),
      artifacts,
    });
  } catch (error) {
    ctx.record("T04", "error", {}, { error: String(error), started });
  } finally {
    await ctx.closeUrls(urls);
    if (ctx.ext) await ctx.ext.cleanupSnapshots();
  }
}

async function t05(ctx: Harness): Promise<void> {
  const n = ctx.args.smallTabs;
  const started = nowIso();
  const urls: string[] = [];
  try {
    await ctx.warmupExtension();
    for (let i = 0; i < n; i++) urls.push(await ctx.openFixture("heavy.html"));
    await ctx.ext!.activateControl();
    await ctx.sampler!.waitStable(20000);
    console.log("  T05 tree settled, starting measured freezes");
    const rows: any[] = [];
    for (let i = 0; i < urls.length; i++) {
      const url = urls[i];
      await ctx.ext!.activateControl();
      await ctx.sampler!.waitStable(10000);
      const before = await ctx.sampler!.average(5, 500);
      const t0 = Date.now();
      const [, resp] = await ctx.freezeUrl(url);
      const deadline = Date.now() + 6000;
      while (Date.now() < deadline) {
        const tabs = (await ctx.ext!.tabs()).filter((t) => t.url === url);
        if (tabs.length && tabs[0].discarded) break;
        await sleep(300);
      }
      await ctx.sampler!.waitStable(15000);
      const after = await ctx.sampler!.average(5, 500);

      let droppedPid: number | null = null, droppedPss = 0;
      for (const [pidStr, pss] of before.pidPss as Map<number, number>) {
        const nowPss = after.pidPss.get(pidStr) ?? 0;
        if (pss > 0 && nowPss < pss * 0.4 && pss > droppedPss) {
          droppedPid = pidStr; droppedPss = pss;
        }
      }
      const afterPidPss = droppedPid !== null ? (after.pidPss.get(droppedPid) ?? 0) : null;
      const exited = droppedPid !== null && afterPidPss === 0;
      const treeSaved = before.pss - after.pss;
      const processPct = droppedPss ? (droppedPss - (afterPidPss ?? 0)) / droppedPss * 100 : 0;
      const treePct = droppedPss ? treeSaved / droppedPss * 100 : 0;
      rows.push({
        url, ok: !!resp?.ok, error: resp?.error,
        renderer_pid: droppedPid, renderer_exited: exited,
        tab_pss_bytes: droppedPss, tab_pss_after_bytes: afterPidPss,
        tree_pss_before: before.pss, tree_pss_after: after.pss,
        tree_saved_bytes: treeSaved,
        process_saved_pct: round(processPct), tree_saved_pct: round(treePct),
        wall_ms: round(Date.now() - t0, 1), timings: resp?.timings, attributed: droppedPid !== null,
      });
      console.log(`  T05 ${i + 1}/${n}: process ${rows[rows.length - 1].process_saved_pct}%, tree ${rows[rows.length - 1].tree_saved_pct}%${droppedPid === null ? " (no pid attribution)" : ""}`);
    }
    const good = rows.filter((r) => r.ok && r.attributed);
    const pcts = good.map((r) => r.process_saved_pct);
    const treePcts = good.map((r) => r.tree_saved_pct);
    const meanPct = pcts.length ? mean(pcts) : 0;
    const p10Pct = p10(pcts) ?? 0;
    const result = pcts.length && meanPct >= THRESHOLDS.T05_per_tab_mean_pct && p10Pct >= THRESHOLDS.T05_per_tab_p10_pct ? "pass" : "fail";
    ctx.record("T05", result, {
      tabs_attempted: urls.length, tabs_attributed: good.length,
      mean_saved_pct: round(meanPct), p10_saved_pct: round(p10Pct),
      mean_tree_saved_pct: round(treePcts.length ? mean(treePcts) : 0),
      renderers_exited: good.filter((r) => r.renderer_exited).length,
      memory_metric: ctx.sampler!.memoryMetric, rows,
    }, {
      threshold: `mean >= ${THRESHOLDS.T05_per_tab_mean_pct}% and p10 >= ${THRESHOLDS.T05_per_tab_p10_pct}% (pass bar = 90% claim)`,
      config: { tabs: n, fixture: "heavy.html", attribution: `per-renderer ${ctx.sampler!.memoryMetric}` },
      started, notes: [`${rows.length - good.length} tab(s) unattributed or failed`],
    });
  } catch (error) {
    ctx.record("T05", "error", {}, { error: String(error), started, config: { tabs: n, fixture: "heavy.html" } });
  } finally {
    await ctx.closeUrls(urls);
    if (ctx.ext) await ctx.ext.cleanupSnapshots();
  }
}

async function t06(ctx: Harness): Promise<void> {
  const n = ctx.args.tabs;
  const started = nowIso();
  const urls: string[] = [];
  try {
    await ctx.warmupExtension();
    for (let i = 0; i < n; i++) urls.push(await ctx.openFixture("heavy.html"));
    await ctx.ext!.activateControl();
    console.log(`  T06 settling ${n} tabs...`);
    await sleep(8000);
    await ctx.sampler!.waitStable(30000, 0.01, 4);
    const before = await ctx.sampler!.average(4, 600);
    const freezeRows: any[] = [];
    for (let i = 0; i < urls.length; i++) {
      try {
        const [, resp] = await ctx.freezeUrl(urls[i]);
        freezeRows.push({
          url: urls[i], ok: !!resp?.ok, compressedBytes: resp?.compressedBytes,
          error: resp?.error, totalMs: resp?.timings?.totalMs,
        });
      } catch (error) { freezeRows.push({ url: urls[i], ok: false, error: String(error) }); }
      if ((i + 1) % 10 === 0) console.log(`  T06 froze ${i + 1}/${n}`);
    }
    const transient = ctx.sampler!.snapshot();
    console.log("  T06 waiting for extension workers to quiesce...");
    await ctx.sampler!.waitStable(120000, 0.01, 5, 1000, 40000);
    const after = await ctx.sampler!.average(4, 600);

    const saved = before.pss - after.pss;
    const pct = before.pss ? saved / before.pss * 100 : 0;
    const transientPct = before.pss ? (before.pss - transient.pss) / before.pss * 100 : 0;
    const exited = [...(before.pidPss as Map<number, number>).keys()].filter((p) => (after.pidPss.get(p) ?? 0) === 0);
    const held = exited.reduce((sum, p) => sum + (before.pidPss.get(p) ?? 0), 0);
    const residual = exited.reduce((sum, p) => sum + (after.pidPss.get(p) ?? 0), 0);
    const reclaimedPct = held ? (held - residual) / held * 100 : 0;
    const okCount = freezeRows.filter((r) => r.ok && r.compressedBytes).length;
    ctx.record("T06", pct >= THRESHOLDS.T06_aggregate_pct ? "pass" : "fail", {
      tabs: n, freeze_ok: okCount,
      pss_before: before.pss, pss_after: after.pss, pss_after_transient: transient.pss,
      saved_bytes: saved, saved_pct: round(pct), transient_saved_pct: round(transientPct),
      tabs_exited: exited.length, tabs_held_bytes: held,
      tab_reclaimed_pct: round(reclaimedPct),
      avg_tab_mib: n ? round(held / n / 2 ** 20, 1) : 0,
      baseline_after_mib: round(after.pss / 2 ** 20, 1),
      memory_metric: ctx.sampler!.memoryMetric,
      processes_before: before.processes, processes_after: after.processes,
      freeze_total_ms_p95: p95(freezeRows.map((r) => r.totalMs)), rows: freezeRows,
    }, {
      threshold: `aggregate saving >= ${THRESHOLDS.T06_aggregate_pct}% (pass bar = 80% claim)`,
      config: { tabs: n, fixture: "heavy.html (+24 MiB deterministic heap)", sites: "distinct subdomains of lto.test" },
      started,
      notes: [
        okCount < n ? `${n - okCount} freeze(s) failed` : "all tabs froze",
        `steady ${pct.toFixed(1)}% vs transient ${transientPct.toFixed(1)}%; avg tab ${round(held / n / 2 ** 20, 0)} MiB, baseline ${round(after.pss / 2 ** 20, 0)} MiB`,
      ],
    });
  } catch (error) {
    ctx.record("T06", "error", {}, { error: String(error), started, config: { tabs: n, fixture: "heavy.html" } });
  } finally {
    await ctx.closeUrls(urls);
    if (ctx.ext) await ctx.ext.cleanupSnapshots();
  }
}

interface BenchResult {
  name: string; timestamp: string; chrome: string; extension: string | null;
  urls: string[]; config: Record<string, any>; stats: Record<string, any>; samples: any[];
}

/** One A/B session for T07 — replaces the old Python bench.py subprocess. */
async function runBenchSession(ctx: Harness, name: string, profile: string,
                               extensionDir: string | null, urls: string[], port: number): Promise<BenchResult> {
  rmSync(profile, { recursive: true, force: true });
  mkdirSync(profile, { recursive: true });
  console.log(`[${name}] launching: ${ctx.chromeBin}`);
  if (extensionDir) console.log(`[${name}] extension: ${extensionDir}`);
  console.log(`[${name}] warming up for 15s with ${urls.length} tabs...`);
  const session = new ChromeSession({
    port, profileDir: profile, chromeBin: ctx.chromeBin,
    extensionDir, urls, extraFlags: ["--new-window"],
  });
  await session.start();
  if (extensionDir) console.log(`[${name}] extension loaded: ${session.extensionId}`);
  const sampler = new Sampler(session.proc!.pid!, profile);
  await sleep(15000);
  console.log(`[${name}] sampling 30 times every 2.0s...`);
  const samples: any[] = [];
  let prevCpu: number | null = null, prevTime: number | null = null;
  try {
    for (let i = 0; i < 30; i++) {
      const snap = sampler.snapshot();
      const now = Date.now() / 1000;
      const cpuSeconds = Number(snap.ticks) / CLK_TCK;
      const cpu = prevCpu !== null && prevTime !== null && now > prevTime
        ? (cpuSeconds - prevCpu) / (now - prevTime) * 100 : null;
      samples.push({
        index: i, time: now, processes: snap.processes,
        rss_bytes: snap.rss, pss_bytes: IS_WINDOWS ? null : snap.pss,
        cpu_percent: cpu, gpu_util_percent: null, gpu_memory_mib: null,
      });
      prevCpu = cpuSeconds; prevTime = now;
      if (i < 29) await sleep(2000);
    }
  } finally {
    session.stop();
  }
  const metric = IS_WINDOWS ? MEMORY_WORKING_SET : MEMORY_PSS;
  return {
    name, timestamp: nowIso(), chrome: ctx.chromeBin, extension: extensionDir, urls,
    config: {
      memory_source: IS_WINDOWS ? "powershell" : "proc",
      memory_metric: metric, warmup_seconds: 15,
      sample_interval_seconds: 2.0, sample_count: 30,
    },
    stats: {
      rss_bytes: { mean: floorMean(samples.map((s) => s.rss_bytes)) },
      pss_bytes: { mean: IS_WINDOWS ? null : floorMean(samples.map((s) => s.pss_bytes ?? 0)) },
      cpu_percent: { mean: mean(samples.map((s) => s.cpu_percent).filter((v): v is number => typeof v === "number")) },
      processes: { mean: mean(samples.map((s) => s.processes)) },
      gpu_util_percent: { mean: null }, gpu_memory_mib: { mean: null },
    },
    samples,
  };
}

async function t07(ctx: Harness): Promise<void> {
  const started = nowIso();
  try {
    const urlsFile = join(ctx.runDir, "T07-urls.txt");
    const urls = Array.from({ length: ctx.args.benchTabs }, (_, i) =>
      `http://127.0.0.1:${FIXTURE_PORT}/medium.html?b=${i}`);
    writeFileSync(urlsFile, urls.join("\n") + "\n");
    console.log("  T07 baseline run...");
    const base = await runBenchSession(ctx, "baseline", join(PROFILES, `${ctx.runId}-bench-base`), null, urls, 9230);
    writeFileSync(join(ctx.runDir, "T07-baseline.json"), JSON.stringify(base, null, 2));
    console.log(`[baseline] mean ${base.config.memory_metric}: ${round((base.stats.pss_bytes.mean ?? base.stats.rss_bytes.mean) / 2 ** 20, 1)} MiB`);
    console.log("  T07 extension run...");
    const ext = await runBenchSession(ctx, "extension", join(PROFILES, `${ctx.runId}-bench-ext`), DIST, urls, 9231);
    writeFileSync(join(ctx.runDir, "T07-extension.json"), JSON.stringify(ext, null, 2));
    console.log(`[extension] mean ${ext.config.memory_metric}: ${round((ext.stats.pss_bytes.mean ?? ext.stats.rss_bytes.mean) / 2 ** 20, 1)} MiB`);

    const bInfo = sampledMemoryMean(base);
    const eInfo = sampledMemoryMean(ext);
    const b = bInfo.mean ?? 0, e = eInfo.mean ?? 0;
    const ratio = b ? e / b : null;
    const result = ratio !== null && ratio <= THRESHOLDS.T07_overhead_ratio_max ? "pass" : "fail";
    ctx.record("T07", result, {
      baseline_pss_mean: b, extension_pss_mean: e,
      ratio: ratio === null ? null : round(ratio, 4), delta_bytes: e - b,
      memory_metric: bInfo.metric, bench_memory_source: base.config.memory_source,
      baseline_cpu_mean: base.stats.cpu_percent.mean, extension_cpu_mean: ext.stats.cpu_percent.mean,
    }, {
      threshold: `extension/baseline ${bInfo.metric} ratio <= ${THRESHOLDS.T07_overhead_ratio_max} (extension loaded, no freeze used)`,
      config: { bench_tabs: ctx.args.benchTabs, samples: 30, interval_s: 2, warmup_s: 15 },
      started,
      notes: [
        "bench sessions use their own fresh profiles",
        IS_WINDOWS ? "Windows uses Working Set (RSS) because PSS does not exist there" : "PSS via /proc/smaps_rollup",
      ],
      artifacts: ["T07-baseline.json", "T07-extension.json", "T07-urls.txt"],
    });
  } catch (error) {
    ctx.record("T07", "error", {}, { error: String(error), started });
  }
}

async function t08(ctx: Harness): Promise<void> {
  const n = ctx.args.smallTabs;
  const started = nowIso();
  const urls: string[] = [];
  try {
    await ctx.warmupExtension();
    for (let i = 0; i < n; i++) urls.push(await ctx.openFixture("medium.html"));
    await ctx.ext!.activateControl();
    await ctx.sampler!.waitStable(20000);
    const freezeMs: number[] = [], restoreMs: number[] = [], rows: any[] = [], batchMs: number[] = [];
    for (let i = 0; i < urls.length; i++) {
      const url = urls[i];
      await ctx.ext!.activateControl();
      ctx.sampler!.startCapture();
      const t0 = Date.now();
      const [, fresp] = await ctx.freezeUrl(url);
      const wall = Date.now() - t0;
      const cap = await ctx.sampler!.stopCapture();
      const basePss = (await ctx.sampler!.average(2, 200)).pss;
      const fRow = {
        url, ok: !!fresp?.ok, timings: fresp?.timings, wall_ms: round(wall, 1),
        peak_pss: cap.peak_pss, peak_cpu_pct: cap.peak_cpu_pct,
        baseline_pss: basePss, error: fresp?.error,
      };
      rows.push({ phase: "freeze", ...fRow });
      if (fresp?.timings?.totalMs !== undefined) freezeMs.push(fresp.timings.totalMs);

      ctx.sampler!.startCapture();
      const t1 = Date.now();
      const [, rresp] = await ctx.restoreUrl(url);
      const restoreWall = Date.now() - t1;
      const rcap = await ctx.sampler!.stopCapture();
      const hyd = rresp?.hydration ?? {};
      const rRow = {
        url, ok: !!rresp?.ok, totalMs: rresp?.totalMs, wall_ms: round(restoreWall, 1),
        mode: hyd.mode, maxBatchMs: hyd.maxBatchMs, formApplied: hyd.formApplied,
        peak_pss: rcap.peak_pss, peak_cpu_pct: rcap.peak_cpu_pct, error: rresp?.error,
      };
      rows.push({ phase: "restore", ...rRow });
      if (rresp?.totalMs) restoreMs.push(rresp.totalMs);
      if (typeof hyd.maxBatchMs === "number") batchMs.push(hyd.maxBatchMs);
      console.log(`  T08 ${i + 1}/${n}: freeze ${fRow.timings?.totalMs ?? "?"}ms, restore ${rRow.totalMs}ms`);
    }
    const fP95 = p95(freezeMs), rP95 = p95(restoreMs);
    const maxBatch = batchMs.length ? Math.max(...batchMs) : null;
    const ok = fP95 !== null && rP95 !== null
      && fP95 <= THRESHOLDS.T08_freeze_p95_ms && rP95 <= THRESHOLDS.T08_restore_p95_ms
      && (maxBatch === null || maxBatch <= THRESHOLDS.T08_max_batch_ms);
    ctx.record("T08", ok ? "pass" : "fail", {
      freeze_total_ms_p95: fP95, restore_total_ms_p95: rP95, max_batch_ms: maxBatch,
      freeze_peak_cpu_pct: Math.max(0, ...rows.filter((r) => r.phase === "freeze" && r.peak_cpu_pct).map((r) => r.peak_cpu_pct)) || null,
      restore_peak_cpu_pct: Math.max(0, ...rows.filter((r) => r.phase === "restore" && r.peak_cpu_pct).map((r) => r.peak_cpu_pct)) || null,
      rows,
    }, {
      threshold: `freeze p95 <= ${THRESHOLDS.T08_freeze_p95_ms}ms; restore p95 <= ${THRESHOLDS.T08_restore_p95_ms}ms; maxBatchMs <= ${THRESHOLDS.T08_max_batch_ms}ms`,
      config: { tabs: n, fixture: "medium.html", sampler_interval_s: 0.5 }, started,
      notes: ["peak CPU/PSS recorded as spike evidence (no thesis threshold)"],
    });
  } catch (error) {
    ctx.record("T08", "error", {}, { error: String(error), started, config: { tabs: n, fixture: "medium.html" } });
  } finally {
    await ctx.closeUrls(urls);
    if (ctx.ext) await ctx.ext.cleanupSnapshots();
  }
}

async function t09(ctx: Harness): Promise<void> {
  const started = nowIso();
  const excluded = ["timestamp", "tabId", "heapSnapshotRef"];
  const urls: string[] = [];
  try {
    const url = await ctx.openFixture("medium.html");
    urls.push(url);
    const runs: any[] = [], rawStates: any[] = [];
    for (let i = 0; i < 3; i++) {
      const [tid, resp] = await ctx.freezeUrl(url);
      if (!resp?.ok) throw new Error(`freeze run ${i + 1} failed: ${resp?.error}`);
      const b64 = await ctx.ext!.chunksB64(tid);
      const raw = Buffer.from(b64, "base64");
      const compPath = join(ctx.runDir, `T09-run${i + 1}.zst`);
      const outPath = join(ctx.runDir, `T09-run${i + 1}.json`);
      writeFileSync(compPath, raw);
      const decompressed = Buffer.from(await ctx.ext!.decompressB64(b64), "base64");
      writeFileSync(outPath, decompressed);
      const state = JSON.parse(decompressed.toString("utf8"));
      let cliAgrees: boolean | null = null;
      const zstd = Bun.which("zstd");
      if (zstd) {
        try {
          const cliOut = join(ctx.runDir, `T09-run${i + 1}-cli.json`);
          const proc = spawnSync(zstd, ["-d", "-f", compPath, "-o", cliOut], { timeout: 30000 });
          cliAgrees = proc.status === 0 && existsSync(cliOut) && readFileSync(cliOut).equals(decompressed);
        } catch { cliAgrees = null; }
      }
      rawStates.push(state);
      const normalized: Record<string, any> = {};
      for (const [k, v] of Object.entries(state)) if (!excluded.includes(k)) normalized[k] = v;
      const canonical = JSON.stringify(Object.fromEntries(Object.entries(normalized).sort(([a], [b]) => a.localeCompare(b))));
      const digest = createHash("sha256").update(canonical).digest("hex");
      runs.push({
        rawBytes: resp.rawBytes, compressedBytes: resp.compressedBytes,
        chunks_bytes: raw.length, normalized_sha256: digest, zstd_cli_agrees: cliAgrees,
      });
      console.log(`  T09 run ${i + 1}: ${digest.slice(0, 16)}… (${raw.length} B compressed)`);
      await ctx.restoreUrl(url);
      await sleep(500);
    }
    const varying = Object.keys(rawStates[0]).filter((k) =>
      rawStates.slice(1).some((s) => !(k in s) || JSON.stringify(s[k]) !== JSON.stringify(rawStates[0][k]))).sort();
    const hashes = new Set(runs.map((r) => r.normalized_sha256));
    const raws = new Set(runs.map((r) => r.rawBytes));
    const unexpected = varying.filter((k) => !excluded.includes(k));
    const result = hashes.size === 1 && raws.size === 1 && !unexpected.length ? "pass" : "fail";
    const artifacts: string[] = [];
    for (const i of [1, 2, 3]) artifacts.push(`T09-run${i}.zst`, `T09-run${i}.json`);
    ctx.record("T09", result, {
      runs, distinct_hashes: hashes.size, distinct_raw_bytes: raws.size,
      excluded_fields: excluded, varying_fields: varying,
    }, {
      threshold: "3 freezes of the same page: identical rawBytes and identical SHA-256 of decompressed state minus runtime-only fields (timestamp, tabId, heapSnapshotRef); no other field may vary",
      config: { fixture: "medium.html", runs: 3, decompression: "extension offscreen zstd-wasm via runtime message" },
      started,
      notes: result === "pass" ? [] : [unexpected.length
        ? `determinism violated — unexpected varying fields: ${unexpected.join(", ")}`
        : "determinism violated — inspect runs"],
      artifacts,
    });
  } catch (error) {
    ctx.record("T09", "error", {}, { error: String(error), started });
  } finally {
    await ctx.closeUrls(urls);
    if (ctx.ext) await ctx.ext.cleanupSnapshots();
  }
}

async function t10(ctx: Harness): Promise<void> {
  const cycles = ctx.args.cycles;
  const started = nowIso();
  const urls: string[] = [];
  try {
    const url = await ctx.openFixture("medium.html");
    urls.push(url);
    await ctx.ext!.activateControl();
    await sleep(2000);
    await ctx.freezeUrl(url);
    await ctx.restoreUrl(url);
    await ctx.sampler!.waitStable(10000);
    const series: number[] = [], errors: string[] = [];
    for (let i = 0; i < cycles; i++) {
      try {
        const [, fresp] = await ctx.freezeUrl(url);
        if (!fresp?.ok) errors.push(`cycle ${i + 1} freeze: ${fresp?.error}`);
        const [, rresp] = await ctx.restoreUrl(url);
        if (!rresp?.ok) errors.push(`cycle ${i + 1} restore: ${rresp?.error}`);
        await sleep(800);
        const alive = await (await ctx.pageFor(url)).evaluate("1+1", false, 10000);
        if (alive !== 2) errors.push(`cycle ${i + 1} page not responding`);
        const avg = await ctx.sampler!.average(3, 300);
        series.push(avg.pss);
        if ((i + 1) % 5 === 0) console.log(`  T10 cycle ${i + 1}/${cycles}: pss=${round(series[series.length - 1] / 2 ** 20, 1)} MiB`);
      } catch (error) {
        errors.push(`cycle ${i + 1}: ${error}`);
        break;
      }
    }
    let slopePct: number | null = null;
    if (series.length >= 4) {
      const xs = series.map((_, i) => i);
      const mx = mean(xs), my = mean(series);
      const variance = xs.reduce((sum, x) => sum + (x - mx) ** 2, 0);
      const covariance = xs.reduce((sum, x, i) => sum + (x - mx) * (series[i] - my), 0);
      const slope = variance ? covariance / variance : 0;
      slopePct = my ? slope / my * 100 : 0;
    }
    const ok = !errors.length && series.length === cycles && slopePct !== null
      && slopePct <= THRESHOLDS.T10_slope_pct_per_cycle;
    ctx.record("T10", ok ? "pass" : "fail", {
      cycles_planned: cycles, cycles_completed: series.length,
      pss_series_bytes: series,
      slope_pct_per_cycle: slopePct === null ? null : round(slopePct, 4),
      first5_mean: series.length >= 5 ? mean(series.slice(0, 5)) : null,
      last5_mean: series.length >= 5 ? mean(series.slice(-5)) : null,
      errors,
    }, {
      threshold: `0 errors, all ${cycles} cycles, slope <= ${THRESHOLDS.T10_slope_pct_per_cycle}%/cycle`,
      config: { cycles, fixture: "medium.html" }, started, notes: errors.slice(0, 5),
    });
  } catch (error) {
    ctx.record("T10", "error", {}, { error: String(error), started });
  } finally {
    await ctx.closeUrls(urls);
    if (ctx.ext) await ctx.ext.cleanupSnapshots();
  }
}

// --- T11–T13 (Linux-only: PSS) ----------------------------------------------

/** Largest renderer PSS drop between two samples (the discarded tab's process). */
function droppedRendererPss(before: any, after: any): {
  pid: number | null; tabBefore: number; tabAfter: number; savedPct: number; treePct: number;
} {
  let pid: number | null = null;
  let tabBefore = 0;
  for (const [p, pss] of before.pidPss as Map<number, number>) {
    const now = after.pidPss.get(p) ?? 0;
    if (pss > 0 && now < pss * 0.4 && pss > tabBefore) { pid = p; tabBefore = pss; }
  }
  const tabAfter = pid !== null ? (after.pidPss.get(pid) ?? 0) : 0;
  const savedPct = pid !== null && tabBefore > 0 ? (tabBefore - tabAfter) / tabBefore * 100 : 0;
  const treePct = before.pss > 0 ? (before.pss - after.pss) / before.pss * 100 : 0;
  return { pid, tabBefore, tabAfter, savedPct: round(savedPct), treePct: round(treePct) };
}

async function waitDiscardedUrl(ctx: Harness, url: string, timeoutMs = 6000): Promise<boolean> {
  // Poll by URL, never by tab id: Chrome replaces the tab id when a tab is
  // discarded (verified: id changed on discard in background.ts and again in
  // the Phase B smoke run), so an id lookup would never match again.
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    const t = (await ctx.ext!.tabs()).find((x) => x.url === url);
    if (t?.discarded) return true;
    await sleep(300);
  }
  const t = (await ctx.ext!.tabs()).find((x) => x.url === url);
  return !!t?.discarded;
}

/** How long the form tab stays hidden before Chrome's native discard — see t11. */
const BACKGROUND_DWELL_MS = 10_000;

/**
 * T11 — Chrome-native discard vs extension freeze/restore (Linux-only, PSS).
 *
 * Same page, same typed state, two paths measured back to back:
 *   1. Chrome's own chrome.tabs.discard() with no snapshot anywhere — what
 *      does Chrome reclaim, and what does it restore by itself on activation?
 *      (Recorded, never gated: Chrome's behavior is a finding, not a claim
 *      of this thesis. Observed on Chrome 161: once the tab has been hidden
 *      for a few seconds, Chrome brings back the typed form values —
 *      including password fields — and the scroll position.)
 *   2. The extension's freeze (capture + compress + discard) + restore.
 * Pass bars are this thesis's claims: Chrome's discard reclaims >= 90 % of
 * the tab's renderer, and the extension restores every typed value plus
 * scroll while leaving password/credit-card fields empty (they are never
 * captured, so nothing can re-apply them).
 */
async function t11(ctx: Harness): Promise<void> {
  const started = nowIso();
  const notes = ["Linux-only test: memory metric is PSS"];
  const urls: string[] = [];
  try {
    await ctx.warmupExtension();
    await ctx.ext!.cleanupSnapshots(); // no snapshot: Chrome's path must be pure
    const url = await ctx.openFixture("form.html");
    urls.push(url);

    const page = await ctx.pageFor(url, 15000);
    await page.waitReady(20000);
    const pristine = await page.evaluate(SNAPSHOT_JS);
    await page.evaluate(TYPING_JS);
    const typed = await page.evaluate(SNAPSHOT_JS);

    // Fields the fixture actually drives: non-sensitive entries whose typed
    // value differs from the pristine page, so a coincidence (default ==
    // typed) can never count as "restored".
    const entryKey = (f: any) => `${f.tag}#${f.id || f.name || ""}@${f.i}`;
    const formMap = (snap: any): Map<string, any> =>
      new Map<string, any>((snap.forms ?? []).map((f: any): [string, any] => [entryKey(f), f]));
    const pristineByKey = formMap(pristine);
    const comparable = (typed.forms ?? []).filter((f: any) =>
      !isSensitiveFormEntry(f) &&
      pristineByKey.has(entryKey(f)) &&
      JSON.stringify(pristineByKey.get(entryKey(f))!.v) !== JSON.stringify(f.v));
    const valuesRestored = (snap: any): number => {
      const byKey = formMap(snap);
      return comparable.filter((f: any) => {
        const now = byKey.get(entryKey(f));
        return now !== undefined && JSON.stringify(now.v) === JSON.stringify(f.v);
      }).length;
    };
    const sensitiveUntouched = (snap: any): boolean => {
      const byKey = formMap(snap);
      return (typed.forms ?? []).filter(isSensitiveFormEntry).every((f: any) => {
        const now = byKey.get(entryKey(f));
        const was = pristineByKey.get(entryKey(f));
        return now !== undefined && was !== undefined && JSON.stringify(now.v) === JSON.stringify(was.v);
      });
    };
    const scrollMatchesTyped = (snap: any, tol = 2): boolean =>
      Math.abs(snap.scroll[0] - typed.scroll[0]) <= tol &&
      Math.abs(snap.scroll[1] - typed.scroll[1]) <= tol;

    // --- Path 1: Chrome's native discard, no snapshot anywhere --------------
    await ctx.ext!.activateControl();
    await ctx.sampler!.waitStable(15000);
    const nativeBefore = await ctx.sampler!.average(5, 500);
    // Fixed dwell while the tab is hidden. Chrome persists the entry's form
    // and scroll state shortly after a tab is hidden (an unrecorded trial
    // that discarded within ~0.5 s of typing restored nothing), and real
    // auto-discard fires only after minutes of inactivity. The wait makes
    // "what Chrome restores by itself" deterministic; it is recorded.
    await sleep(BACKGROUND_DWELL_MS);
    const tabId = await ctx.tabId(url);
    await ctx.ext!.activateControl(); // popup active: discard refuses the active tab
    const discardRes = await ctx.ext!.eval(
      `(async()=>{const t=await chrome.tabs.discard(${tabId});return t?{id:t.id,discarded:!!t.discarded}:null})()`,
    );
    const nativeDiscarded = (await waitDiscardedUrl(ctx, url)) || !!discardRes?.discarded;
    await ctx.sampler!.waitStable(15000);
    const nativeAfter = await ctx.sampler!.average(5, 500);
    const nativeDrop = droppedRendererPss(nativeBefore, nativeAfter);

    // Activation: Chrome reloads the page; there is no snapshot to apply.
    // The discard may have replaced the tab id — re-resolve it by URL.
    const nativeTab = (await ctx.ext!.tabs()).find((t) => t.url === url);
    if (nativeTab?.id !== undefined) await ctx.ext!.activate(nativeTab.id);
    const nativePage = await ctx.pageFor(url, 15000);
    await nativePage.waitReady(20000);
    await sleep(600);
    const nativeSnap = await nativePage.evaluate(SNAPSHOT_JS);
    const nativeValues = valuesRestored(nativeSnap);

    // --- Path 2: the extension's freeze + restore on the same page ----------
    await nativePage.evaluate(TYPING_JS);
    await ctx.ext!.activateControl();
    await ctx.sampler!.waitStable(15000);
    const extBefore = await ctx.sampler!.average(5, 500);
    const [, fresp] = await ctx.freezeUrl(url);
    const extDiscarded = await waitDiscardedUrl(ctx, url);
    await ctx.sampler!.waitStable(15000);
    const extAfter = await ctx.sampler!.average(5, 500);
    const extDrop = droppedRendererPss(extBefore, extAfter);
    const [, rresp] = await ctx.restoreUrl(url);
    const extPage = await ctx.pageFor(url, 20000);
    await extPage.waitReady(20000);
    await sleep(800);
    const extSnap = await extPage.evaluate(SNAPSHOT_JS);
    const extValues = valuesRestored(extSnap);

    // Chrome's own restoration (values / scroll / sensitive fields) is a
    // finding, not a claim of this thesis — recorded, never gated. The bars
    // cover only what the thesis asserts: Chrome's discard reclaims the
    // renderer, and our freeze restores everything except the fields we
    // deliberately never store.
    const pass = nativeDiscarded && nativeDrop.savedPct >= 90 &&
      !!fresp?.ok && !!rresp?.ok && extDiscarded && extDrop.savedPct >= 90 &&
      extValues === comparable.length && scrollMatchesTyped(extSnap) &&
      sensitiveUntouched(extSnap);

    ctx.record("T11", pass ? "pass" : "fail", {
      memory_metric: ctx.sampler?.memoryMetric ?? "unknown",
      typed_values_total: comparable.length,
      native: {
        discard_ok: nativeDiscarded,
        per_tab_saved_pct: nativeDrop.savedPct,
        tree_saved_pct: nativeDrop.treePct,
        renderer_pid: nativeDrop.pid,
        tab_pss_before: nativeDrop.tabBefore,
        tab_pss_after: nativeDrop.tabAfter,
        values_restored: nativeValues,
        scroll: nativeSnap.scroll,
        scroll_matches_typed: scrollMatchesTyped(nativeSnap),
        sensitive_untouched: sensitiveUntouched(nativeSnap),
      },
      extension: {
        freeze_ok: !!fresp?.ok,
        restore_ok: !!rresp?.ok,
        per_tab_saved_pct: extDrop.savedPct,
        tree_saved_pct: extDrop.treePct,
        renderer_pid: extDrop.pid,
        tab_pss_before: extDrop.tabBefore,
        tab_pss_after: extDrop.tabAfter,
        values_restored: extValues,
        scroll: extSnap.scroll,
        scroll_matches_typed: scrollMatchesTyped(extSnap),
        sensitive_untouched: sensitiveUntouched(extSnap),
      },
    }, {
      started,
      threshold: `chrome discards and reclaims >= 90% of the tab renderer; extension restores ${comparable.length}/${comparable.length} typed values + scroll and leaves sensitive fields untouched; chrome's own form/scroll restoration is recorded, not gated`,
      config: { fixture: "form.html", background_dwell_ms: BACKGROUND_DWELL_MS },
      notes,
    });
  } catch (error) {
    ctx.record("T11", "error", {}, { error: String(error), started, notes });
  } finally {
    await ctx.closeUrls(urls);
    if (ctx.ext) await ctx.ext.cleanupSnapshots();
  }
}

/**
 * T12 — compression metrics per fixture + >4 MiB round trip (Linux-only).
 *
 * For each fixture: raw/compressed bytes and ratio, capture/compress/store
 * timing from the freeze reply, a harness-side read-back of the stored 64 KiB
 * chunks (must byte-match the compressed size), a timed decompression, and a
 * SHA-256 comparison against the hash of the exact bytes the extension
 * compressed. Decompression time is recorded separately from the restore's
 * total wall time (which includes the page reload). The generated fixture
 * pushes the raw state past 4 MiB — the fallback size in
 * public/compression-worker.js — and its round trip proves >4 MiB payloads
 * survive intact (zstd frames per RFC 8878).
 */
async function t12(ctx: Harness): Promise<void> {
  const started = nowIso();
  const notes = ["Linux-only test: memory metric is PSS"];
  const urls: string[] = [];
  try {
    await ctx.warmupExtension();
    const large = ensureLargeFixture();
    const fixtures = ["light.html", "medium.html", "heavy.html", ".gen/large.html"];
    const rows: any[] = [];
    for (const fixture of fixtures) {
      const url = await ctx.openFixture(fixture);
      urls.push(url);
      const [tabId, fresp] = await ctx.freezeUrl(url);
      if (!fresp?.ok) {
        rows.push({ fixture, freeze_ok: false, error: fresp?.error ?? "no reply" });
        continue;
      }
      const chunksB64 = await ctx.ext!.chunksB64(tabId);
      const chunksBytes = Buffer.from(chunksB64, "base64").length;
      const t0 = Date.now();
      const decB64 = await ctx.ext!.decompressB64(chunksB64);
      const harnessDecompressMs = Date.now() - t0;
      const roundTripOk =
        createHash("sha256").update(Buffer.from(decB64, "base64")).digest("hex") === fresp.rawSha256;
      const [, rresp] = await ctx.restoreUrl(url);
      const restoreDecompressMs = rresp?.decompressMs;
      const restoreTotalMs = rresp?.totalMs;
      rows.push({
        fixture,
        freeze_ok: true,
        raw_bytes: fresp.rawBytes,
        compressed_bytes: fresp.compressedBytes,
        ratio: round(fresp.compressedBytes / fresp.rawBytes, 4),
        capture_ms: round(fresp.timings.captureMs, 1),
        compress_ms: round(fresp.timings.compressMs, 1),
        store_ms: round(fresp.timings.storeMs, 1),
        chunks_bytes: chunksBytes,
        chunks_match_compressed: chunksBytes === fresp.compressedBytes,
        harness_decompress_ms: round(harnessDecompressMs, 1),
        restore_ok: !!rresp?.ok,
        restore_decompress_ms: restoreDecompressMs !== undefined ? round(restoreDecompressMs, 1) : null,
        restore_total_ms: restoreTotalMs !== undefined ? round(restoreTotalMs, 1) : null,
        hydration_ms: rresp?.hydration?.elapsedMs ?? null,
        decompress_share_pct: restoreDecompressMs !== undefined && restoreTotalMs
          ? round(restoreDecompressMs / restoreTotalMs * 100, 1) : null,
        round_trip_sha256_ok: roundTripOk,
        exceeds_4mib: fresp.rawBytes > 4 * 1024 * 1024,
        raw_sha256: fresp.rawSha256,
      });
      await ctx.closeUrls([url]);
    }

    const complete = rows.length === fixtures.length;
    const largeRow = rows.find((r) => r.exceeds_4mib);
    const allRoundTrips = complete && rows.every(
      (r) => r.freeze_ok && r.round_trip_sha256_ok && r.chunks_match_compressed && r.restore_ok,
    );
    const pass = !!largeRow && allRoundTrips && largeRow.restore_decompress_ms !== null;
    ctx.record("T12", pass ? "pass" : "fail", {
      fixture_count: rows.length,
      fixtures: rows,
      all_round_trips_ok: allRoundTrips,
      large_fixture_bytes: large.bytes,
      large_fixture_sha256: large.sha256,
      large_raw_bytes: largeRow?.raw_bytes ?? 0,
      large_exceeds_4mib: !!largeRow?.exceeds_4mib,
      large_restore_decompress_ms: largeRow?.restore_decompress_ms ?? null,
      large_restore_total_ms: largeRow?.restore_total_ms ?? null,
      large_hydration_ms: largeRow?.hydration_ms ?? null,
    }, {
      started,
      threshold: "every fixture: stored chunks == compressed bytes, SHA-256 round trip equal, restore ok with decompress timing; raw state of the generated large fixture > 4 MiB",
      config: { fixtures },
      notes,
    });
  } catch (error) {
    ctx.record("T12", "error", {}, { error: String(error), started, notes });
  } finally {
    await ctx.closeUrls(urls);
    if (ctx.ext) await ctx.ext.cleanupSnapshots();
  }
}

/**
 * T13 — capture/restore timing on small/medium/large pages (Linux-only).
 *
 * Evidence for the O(N) claim: DOM capture (walk + serialize) and the restore
 * path (decompress + reload + overlay) should grow in proportion to page
 * size. For each fixture pair we compute (time ratio)/(state-size ratio),
 * where the denominator is the serialized state in bytes — proportional to
 * node count for these fixtures; live element counts are recorded alongside
 * and their own ratios computed as the DOM-size view. ≈1 means linear growth,
 * while quadratic growth would score ≈ the size ratio (≥ 1000 here).
 */
async function t13(ctx: Harness): Promise<void> {
  const started = nowIso();
  const notes = ["Linux-only test: memory metric is PSS"];
  const urls: string[] = [];
  try {
    await ctx.warmupExtension();
    const large = ensureLargeFixture();
    const sizes = [
      { size: "small", fixture: "light.html" },
      { size: "medium", fixture: "medium.html" },
      { size: "large", fixture: ".gen/large.html" },
    ];
    const rows: any[] = [];
    for (const s of sizes) {
      const url = await ctx.openFixture(s.fixture);
      urls.push(url);
      const page = await ctx.pageFor(url, 15000);
      await page.waitReady(20000);
      // Live DOM size from the page itself — hydration stats can't provide
      // it: populated pages restore in overlay mode (totalNodes is 0 there).
      const elements = await page.evaluate("document.querySelectorAll('*').length", false, 10000);
      const [, fresp] = await ctx.freezeUrl(url);
      const [, rresp] = await ctx.restoreUrl(url);
      rows.push({
        size: s.size,
        fixture: s.fixture,
        ok: !!fresp?.ok && !!rresp?.ok,
        elements: typeof elements === "number" ? elements : null,
        raw_bytes: fresp?.rawBytes ?? 0,
        capture_ms: fresp?.timings ? round(fresp.timings.captureMs, 1) : null,
        compress_ms: fresp?.timings ? round(fresp.timings.compressMs, 1) : null,
        hydration_ms: rresp?.hydration?.elapsedMs != null ? round(rresp.hydration.elapsedMs, 1) : null,
        restore_total_ms: rresp?.totalMs != null ? round(rresp.totalMs, 1) : null,
      });
      await ctx.closeUrls([url]);
    }

    const bar = THRESHOLDS.T13_time_vs_size_ratio_max;
    const pairs: [number, number][] = [[0, 1], [0, 2], [1, 2]];
    const captureRatios: number[] = [];
    const restoreRatios: number[] = [];
    const pairRows: any[] = [];
    for (const [i, j] of pairs) {
      const a = rows[i], b = rows[j];
      if (!a || !b || !a.ok || !b.ok || !a.raw_bytes || !b.raw_bytes ||
          a.capture_ms == null || b.capture_ms == null ||
          a.restore_total_ms == null || b.restore_total_ms == null) continue;
      const sizeRatio = b.raw_bytes / a.raw_bytes;
      const captureRatio = (b.capture_ms / Math.max(a.capture_ms, 1)) / sizeRatio;
      const restoreRatio = (b.restore_total_ms / Math.max(a.restore_total_ms, 1)) / sizeRatio;
      captureRatios.push(captureRatio);
      restoreRatios.push(restoreRatio);
      const elementRatio = a.elements && b.elements ? b.elements / a.elements : null;
      pairRows.push({
        from: a.size, to: b.size,
        size_ratio: round(sizeRatio, 1),
        element_ratio: elementRatio === null ? null : round(elementRatio, 2),
        capture_ratio_of_ratios: round(captureRatio, 3),
        restore_ratio_of_ratios: round(restoreRatio, 3),
        capture_ratio_by_elements: elementRatio
          ? round((b.capture_ms / Math.max(a.capture_ms, 1)) / elementRatio, 3) : null,
        restore_ratio_by_elements: elementRatio
          ? round((b.restore_total_ms / Math.max(a.restore_total_ms, 1)) / elementRatio, 3) : null,
      });
    }
    const maxCapture = captureRatios.length ? Math.max(...captureRatios) : null;
    const maxRestore = restoreRatios.length ? Math.max(...restoreRatios) : null;
    const pass = rows.length === 3 && rows.every((r) => r.ok) &&
      pairRows.length === 3 && maxCapture !== null && maxRestore !== null &&
      maxCapture <= bar && maxRestore <= bar;
    ctx.record("T13", pass ? "pass" : "fail", {
      memory_metric: ctx.sampler?.memoryMetric ?? "unknown",
      rows,
      pairs: pairRows,
      max_capture_ratio_of_ratios: maxCapture === null ? null : round(maxCapture, 3),
      max_restore_ratio_of_ratios: maxRestore === null ? null : round(maxRestore, 3),
      large_fixture_bytes: large.bytes,
      large_fixture_sha256: large.sha256,
    }, {
      started,
      threshold: `all 3 sizes freeze+restore ok; per-pair (time ratio)/(state-size ratio) <= ${bar} for capture and restore total (quadratic growth would score ≈ size ratio); element-based ratios recorded`,
      config: { fixtures: sizes.map((s) => s.fixture) },
      notes,
    });
  } catch (error) {
    ctx.record("T13", "error", {}, { error: String(error), started, notes });
  } finally {
    await ctx.closeUrls(urls);
    if (ctx.ext) await ctx.ext.cleanupSnapshots();
  }
}

const TESTS: Record<string, (ctx: Harness) => Promise<void>> = {
  T01: t01, T02: t02, T03: t03, T04: t04, T05: t05,
  T06: t06, T07: t07, T08: t08, T09: t09, T10: t10,
  T11: t11, T12: t12, T13: t13,
};

// --- Reports ----------------------------------------------------------------

const KEY_METRICS: Record<string, (m: any) => string> = {
  T01: (m) => `success rate ${((m.success_rate ?? 0) * 100).toFixed(1)}%`,
  T02: (m) => Object.values(m.comparisons ?? {}).every((c: any) => c.html_equal && c.forms_equal)
    ? "html/forms/scroll equal" : "MISMATCH",
  T03: (m) => `auto-restore ${m.auto_restore_ok ? "ok" : "FAILED"}`,
  T04: (m) => `max ratio ${m.max_ratio}`,
  T05: (m) => `mean ${m.mean_saved_pct}%, p10 ${m.p10_saved_pct}%, tree ${m.mean_tree_saved_pct}%`,
  T06: (m) => `${m.saved_pct}% of ${round((m.pss_before ?? 0) / 2 ** 20, 0)} MiB (transient ${m.transient_saved_pct}%, ${m.avg_tab_mib} MiB/tab)`,
  T07: (m) => `ratio ${m.ratio}`,
  T08: (m) => `freeze p95 ${(m.freeze_total_ms_p95 ?? 0).toFixed(1)}ms, restore p95 ${(m.restore_total_ms_p95 ?? 0).toFixed(1)}ms`,
  T09: (m) => `${m.distinct_hashes} distinct hash(es)`,
  T10: (m) => `slope ${m.slope_pct_per_cycle}%/cycle`,
  T11: (m) => `chrome ${m.native?.per_tab_saved_pct ?? "?"}%/${m.native?.values_restored ?? "?"} restored, ext ${m.extension?.per_tab_saved_pct ?? "?"}%/${m.extension?.values_restored ?? "?"} restored (PSS)`,
  T12: (m) => `${m.fixture_count ?? 0} fixtures, round trip ${m.all_round_trips_ok ? "ok" : "BROKEN"}, large ${round((m.large_raw_bytes ?? 0) / 2 ** 20, 1)} MiB raw`,
  T13: (m) => `capture ratio ${m.max_capture_ratio_of_ratios}, restore ratio ${m.max_restore_ratio_of_ratios} (bar ${THRESHOLDS.T13_time_vs_size_ratio_max})`,
};

function readRecords(runDir: string): any[] {
  return readdirSync(runDir).filter((f) => /^T\d{2}\.json$/.test(f)).map((f) => {
    try { return JSON.parse(readFileSync(join(runDir, f), "utf8")); } catch { return null; }
  }).filter(Boolean);
}

function metricOf(rec: any): string {
  if (!rec) return "—";
  try { return (KEY_METRICS[rec.test] ?? (() => ""))(rec.metrics ?? {}); }
  catch { return ""; }
}

function writeReport(runDir: string): string {
  const records = readRecords(runDir).sort((a, b) => a.test.localeCompare(b.test));
  const lines = [
    "# Thesis verification report", "",
    `- Run: \`${runDir.split(/[\\/]/).pop()}\``,
    `- Generated: ${nowIso()}`, "",
    "| Test | Name | Result | Key metric | Threshold |",
    "|---|---|---|---|---|",
  ];
  for (const rec of records) {
    lines.push(`| ${rec.test} | ${rec.name} | **${String(rec.result).toUpperCase()}** | ${metricOf(rec)} | ${rec.threshold ?? ""} |`);
  }
  const failures = records.filter((r) => r.result !== "pass");
  lines.push("", `Records: ${records.length} file(s), ${failures.length} not passing.`, "");
  for (const rec of failures) lines.push(`- **${rec.test} ${rec.result}**: ${rec.error || (rec.notes ?? []).join("; ")}`);
  if (!failures.length) lines.push("- All recorded tests passed their thresholds.");
  lines.push("", "Every test record (including failures) is a `T*.json` file next to this report.", "");
  const out = join(runDir, "report.md");
  writeFileSync(out, lines.join("\n"));
  return out;
}

const CLAIM_EVIDENCE: [string, string[], string][] = [
  ["90 % memory reduction per frozen tab", ["T05"], "per-tab renderer PSS (Linux) / Working Set (Windows) reclaimed (tree-level delta recorded as conservative secondary)"],
  ["80 % total reduction across 50 open tabs", ["T06"], "whole-tree PSS (Linux) / Working Set (Windows) in steady state"],
  ["Lossless restore", ["T02", "T03", "T04"], "byte-exact DOM/forms/scroll, correct restore mode, no duplicated UI"],
  ["Deterministic pipeline (no ML/AI)", ["T09", "T10"], "identical bytes across freezes; no memory slope over cycles"],
  ["Usable latency / idle cost", ["T07", "T08"], "extension overhead while loaded; freeze/restore p95"],
  ["Our freeze restores typed state and never stores sensitive fields", ["T11"], "same-tab A/B vs chrome.tabs.discard (typed values, scroll, PSS; Chrome's own restoration recorded as a finding)"],
  ["Lossless zstd compression, incl. >4 MiB snapshots", ["T12"], "per-fixture bytes/timing + SHA-256 round trip of the stored chunks"],
  ["Capture/restore time grows linearly with page size (O(N))", ["T13"], "small/medium/large: time ratio vs serialized-state byte ratio (element counts recorded)"],
];

function writeSummary(): string {
  const runs: { dir: string; env: any; records: any[] }[] = [];
  const runNames = readdirSync(RESULTS, { withFileTypes: true })
    .filter((entry) => entry.isDirectory()).map((entry) => entry.name).sort();
  for (const name of runNames) {
    const dir = join(RESULTS, name);
    let env: any = {};
    try { env = JSON.parse(readFileSync(join(dir, "env.json"), "utf8")); } catch { /* none */ }
    const records = existsSync(dir) ? readRecords(dir) : [];
    if (Object.keys(env).length || records.length) runs.push({ dir: name, env, records });
  }
  // Latest status is tracked per platform so "latest" never crosses operating
  // systems (Linux records PSS, Windows records Working Set — not comparable).
  // Runs are ordered by recorded timestamp (not directory name) so a named
  // run id like "20261208-linux-t08-30" can never outrank a later run that
  // sorts after it alphabetically.
  runs.sort((a, b) =>
    String(a.env.timestamp ?? a.dir).localeCompare(String(b.env.timestamp ?? b.dir)));
  const osOf = (run: { env: any }): string => String(run.env.os ?? "unknown");
  const latest = new Map<string, [string, any]>();
  const passing = new Map<string, [string, any]>();
  const oses = new Set<string>();
  for (const run of runs) {
    const os = osOf(run);
    for (const rec of run.records) {
      oses.add(os);
      latest.set(`${os}|${rec.test}`, [run.dir, rec]);
      if (rec.result === "pass") passing.set(`${os}|${rec.test}`, [run.dir, rec]);
    }
  }
  const sortedOses = [...oses].sort();
  const showOs = sortedOses.length > 1;
  const latestRun = runs.filter((r) => r.records.length).sort((a, b) =>
    String(b.env.timestamp ?? b.dir).localeCompare(String(a.env.timestamp ?? a.dir)))[0];
  const latestEnv = latestRun?.env ?? {};
  const machine = latestEnv.machine ?? {};
  const evidence = (tid: string): string => {
    const groups = new Map<string, string[]>();
    for (const run of runs) {
      for (const rec of run.records) {
        if (rec.test === tid && rec.result === "pass") {
          const metric = metricOf(rec);
          groups.set(metric, [...(groups.get(metric) ?? []), run.dir]);
        }
      }
    }
    if (!groups.size) return `${tid}: none`;
    return `${tid}: ` + [...groups].map(([m, ids]) => `${m} (\`${ids.join(", ")}\`)`).join("<br>");
  };
  const lines = [
    "# Verification suite — run index", "",
    `- Generated: ${nowIso()}`,
    `- Chrome: ${latestEnv.chrome ?? "?"}`,
    `- Machine: ${machine.cpu_count ?? "?"} CPUs, ${Math.floor((machine.mem_total_kb ?? 0) / 1024)} MiB RAM`,
    `- Latest run platform: ${latestEnv.os ?? "not recorded"} — memory metric: ${latestEnv.memory_metric ?? "not recorded"}`,
    "- Linux records PSS; Windows records Working Set (RSS). Do not compare numbers across operating systems.",
    "- Suite docs: `tools/thesis-verify/README.md`", "",
    "## Thesis claims vs evidence", "",
    "| Claim | Tests | Latest result | Evidence (all passing runs) |", "|---|---|---|---|",
  ];
  for (const [claim, tids, note] of CLAIM_EVIDENCE) {
    const cells = tids.map((tid) => {
      const parts = sortedOses.map((os) => {
        const entry = latest.get(`${os}|${tid}`);
        if (!entry) return null;
        const osLabel = showOs ? ` · ${os}` : "";
        return `${tid} ${entry[1].result.toUpperCase()} (\`${entry[0]}\`${osLabel})`;
      }).filter((part): part is string => part !== null);
      return parts.length ? parts.join("<br>") : `${tid} —`;
    });
    lines.push(`| ${claim} — _${note}_ | ${tids.join(", ")} | ${cells.join("<br>")} | ${tids.map(evidence).join("<br>")} |`);
  }
  lines.push("", "## All runs", "", "Failures stay in the record; a full reset happens only by owner decision (logged in PHASE.md).", "",
    "| Run | Platform | Metric | Tests recorded | Outcomes | Report |", "|---|---|---|---|---|---|");
  for (const run of runs) {
    if (!run.records.length) continue;
    const outcomes = run.records.map((r) => `${r.test} ${String(r.result).toUpperCase()}`).join(", ");
    const tests = run.records.map((r) => r.test).join(", ");
    lines.push(`| \`${run.dir}\` | ${run.env.os ?? "—"} | ${run.env.memory_metric ?? "—"} | ${tests} | ${outcomes} | [report.md](${run.dir}/report.md) |`);
  }
  lines.push("", "## Latest status per test", "",
    "| Test | Name | OS | Latest run | Result | Key metric | Passing evidence |", "|---|---|---|---|---|---|---|");
  for (const tid of Object.keys(TEST_NAMES).sort()) {
    for (const os of sortedOses) {
      const entry = latest.get(`${os}|${tid}`);
      if (!entry) continue;
      const [rid, rec] = entry;
      lines.push(`| ${tid} | ${rec.name ?? TEST_NAMES[tid]} | ${os} | \`${rid}\` | **${String(rec.result).toUpperCase()}** | ${metricOf(rec)} | ${metricOf(passing.get(`${os}|${tid}`)?.[1])} |`);
    }
  }
  lines.push("");
  const out = join(RESULTS, "SUMMARY.md");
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
  if (command === "summary") { console.log(writeSummary()); return; }
  if (command === "report") {
    const opts = parseArgs(rest);
    const run = String(opts.run ?? "");
    const dir = join(RESULTS, run);
    if (!run || !existsSync(dir)) throw new Error(`no such run: ${dir}`);
    console.log(writeReport(dir));
    return;
  }
  if (command !== "run") {
    console.error("Usage: verify.ts run [--tests all|T01,T02] [--linux [tests] | --windows [tests]] [--run id] [--tabs N] [--small-tabs N] [--bench-tabs N] [--cycles N] [--keep-profile] [--chrome PATH]");
    console.error("       verify.ts report --run <id>");
    console.error("       verify.ts summary");
    process.exit(2);
  }
  const opts = parseArgs(rest);
  // Fail fast on --linux/--windows: a wrong-OS flag aborts here, before any
  // run directory is created and before Chrome launches — nothing is recorded.
  const selection = resolvePlatformSelection(opts);
  const args: Args = {
    tests: String(selection.tests ?? opts.tests ?? "all"),
    run: opts.run ? String(opts.run) : undefined,
    tabs: Number(opts.tabs ?? 50),
    smallTabs: Number(opts["small-tabs"] ?? 8),
    benchTabs: Number(opts["bench-tabs"] ?? 10),
    cycles: Number(opts.cycles ?? 20),
    keepProfile: !!opts["keep-profile"],
    chrome: opts.chrome ? String(opts.chrome) : undefined,
  };
  let wanted = args.tests.split(",").map((t) => t.trim().toUpperCase()).filter(Boolean);
  if (wanted.length === 1 && wanted[0] === "ALL") wanted = Object.keys(TESTS);
  const unknown = wanted.filter((t) => !(t in TESTS));
  if (unknown.length) throw new Error(`unknown tests: ${unknown.join(", ")}`);
  // T11–T13 record PSS, so they only run on Linux. On Windows they are
  // skipped before any run directory exists — never recorded as failures,
  // just reported as Linux-only. (--linux/--windows already failed fast above.)
  const LINUX_ONLY = new Set(["T11", "T12", "T13"]);
  const skippedLinuxOnly = wanted.filter((t) => LINUX_ONLY.has(t));
  if (IS_WINDOWS && skippedLinuxOnly.length) {
    wanted = wanted.filter((t) => !LINUX_ONLY.has(t));
    console.log(`skipped (Linux-only, PSS metric): ${skippedLinuxOnly.join(", ")}`);
    if (!wanted.length) {
      throw new Error("T11-T13 are Linux-only: run them on Linux with --linux (nothing was recorded)");
    }
  }
  const ctx = new Harness(args);
  console.log(`run ${ctx.runId}: ${wanted.join(", ")}`);
  try {
    await ctx.start();
    console.log(`extension loaded: ${ctx.session?.extensionId}`);
    for (const tid of wanted) {
      console.log(`--- ${tid}: ${TEST_NAMES[tid]}`);
      await TESTS[tid](ctx);
    }
  } finally {
    try { await ctx.ext?.cleanupSnapshots(); } catch { /* ignore */ }
    try { await ctx.stop(); } catch (error) { console.log(`warning: cleanup failed: ${error}`); }
    const hasRecords = existsSync(join(ctx.runDir, "env.json")) ||
      readdirSync(ctx.runDir).some((f) => /^T\d{2}\.json$/.test(f));
    if (hasRecords) {
      console.log(`report: ${writeReport(ctx.runDir)}`);
      try { writeSummary(); } catch (error) { console.log(`summary update skipped: ${error}`); }
      try {
        const figures = await generateVerificationFigures(ctx.runDir, RESULTS);
        console.log(`figures: ${figures.length} file(s) in ${join(ctx.runDir, "figures")}`);
      } catch (error) {
        console.log(`figure generation skipped: ${error}`);
      }
    }
  }
}

if (import.meta.main) await main();

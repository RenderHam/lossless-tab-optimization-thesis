/**
 * Generate infographics from recorded verification / benchmark runs.
 *
 * Every `verify` or `bench` run writes SVG + PNG figures into its own run
 * directory. The explicit `bun run figures --run <id> --publish` command
 * copies a chosen run's PNGs into docs/figures/ and rewrites the Chapter 3
 * image links. PNG scale is 2x the 720-unit SVG width (1440 px) — enough for
 * print without bloating the repository.
 */

import { copyFileSync, existsSync, mkdirSync, readFileSync, readdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { Resvg } from "@resvg/resvg-js";
import asciichart from "asciichart";

const TEST_NAMES: Record<string, string> = {
  T01: "Freeze success", T02: "Byte-exact fidelity", T03: "Restore modes",
  T04: "No duplicated UI", T05: "Per-tab saving", T06: "Aggregate saving",
  T07: "Idle overhead", T08: "Latency p95", T09: "Determinism", T10: "Stress / leak",
};

const round = (v: number, digits = 2): number => Number(v.toFixed(digits));
const mib = (bytes: number): string => round(bytes / 2 ** 20, 1).toLocaleString("en-US");

function readJson(path: string): any | null {
  try { return JSON.parse(readFileSync(path, "utf8")); } catch { return null; }
}

function escapeXml(value: string): string {
  return value.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

function renderSvg(svg: string, pngPath: string): string {
  mkdirSync(join(pngPath, ".."), { recursive: true });
  const rendered = new Resvg(svg, {
    fitTo: { mode: "width", value: 1440 },
    font: { loadSystemFonts: true },
  }).render();
  writeFileSync(pngPath, rendered.asPng());
  return pngPath;
}

function normalizeSvg(svg: string): string {
  return svg.split("\n").map((line) => line.replace(/\s+$/, "")).join("\n");
}

function writeFigure(dir: string, name: string, svg: string): { svg: string; png: string } {
  mkdirSync(dir, { recursive: true });
  const svgPath = join(dir, `${name}.svg`);
  const pngPath = join(dir, `${name}.png`);
  const clean = normalizeSvg(svg);
  writeFileSync(svgPath, clean);
  renderSvg(clean, pngPath);
  return { svg: svgPath, png: pngPath };
}

function keyMetric(rec: any): string {
  if (!rec) return "not recorded";
  const m = rec.metrics ?? {};
  switch (rec.test) {
    case "T01": return `success ${round((m.success_rate ?? 0) * 100, 1)}%`;
    case "T02": return "HTML / forms / scroll equal";
    case "T03": return m.auto_restore_ok ? "auto-restore ok" : "auto-restore failed";
    case "T04": return `ratio ${m.max_ratio}`;
    case "T05": return `per tab ${m.mean_saved_pct}% · tree ${m.mean_tree_saved_pct}%`;
    case "T06": return `${m.saved_pct}% of ${mib(m.pss_before ?? 0)} MiB`;
    case "T07": return `rho ${m.ratio}`;
    case "T08": return `p95 ${round(m.freeze_total_ms_p95 ?? 0, 1)}/${round(m.restore_total_ms_p95 ?? 0, 1)} ms`;
    case "T09": return `${m.distinct_hashes} hash(es)`;
    case "T10": return `slope ${m.slope_pct_per_cycle}%/cycle`;
    default: return "";
  }
}

function loadVerificationRecords(runDir: string): any[] {
  return readdirSync(runDir).filter((f) => /^T\d{2}\.json$/.test(f))
    .map((f) => readJson(join(runDir, f))).filter(Boolean);
}

function wrapMetric(text: string, max = 22): [string, string] {
  const words = text.split(" ");
  const lines: string[] = [];
  let current = "";
  for (const word of words) {
    const candidate = current ? `${current} ${word}` : word;
    if (candidate.length <= max) { current = candidate; continue; }
    if (current) lines.push(current);
    current = word.slice(0, max);
    if (lines.length === 1) break;
  }
  if (lines.length < 2 && current) lines.push(current);
  return [lines[0] ?? "", lines[1] ?? ""];
}

function verificationSvg(env: any, records: any[]): string {
  const byTest = new Map(records.map((r) => [r.test, r]));
  const tiles = Object.keys(TEST_NAMES).map((tid, i) => {
    const rec = byTest.get(tid);
    const result = rec ? String(rec.result).toUpperCase() : "—";
    const color = rec ? (result === "PASS" ? "#2e7d32" : "#c62828") : "#777";
    const fill = rec ? (result === "PASS" ? "#e8f5e9" : "#ffebee") : "#f5f5f5";
    const x = 16 + (i % 5) * 136;
    const y = 58 + Math.floor(i / 5) * 118;
    const [line1, line2] = wrapMetric(keyMetric(rec));
    return `
  <rect x="${x}" y="${y}" width="128" height="106" rx="8" fill="${fill}" stroke="${color}"/>
  <text x="${x + 64}" y="${y + 22}" text-anchor="middle" font-size="10" font-weight="700">${tid} ${escapeXml(TEST_NAMES[tid])}</text>
  <text x="${x + 64}" y="${y + 44}" text-anchor="middle" font-size="10" font-weight="700" fill="${color}">${result}</text>
  <text x="${x + 64}" y="${y + 70}" text-anchor="middle" font-size="8" fill="#333">${escapeXml(line1)}</text>
  <text x="${x + 64}" y="${y + 84}" text-anchor="middle" font-size="8" fill="#333">${escapeXml(line2)}</text>`;
  }).join("");

  const failed = records.filter((r) => r.result !== "pass").length;
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 720 320" font-family="Segoe UI, Helvetica, Arial, sans-serif">
  <rect width="720" height="320" fill="#fafbfc"/>
  <text x="360" y="28" text-anchor="middle" font-size="15" font-weight="700">Figure 3.5 — Generated verification dashboard (${escapeXml(env.run ?? "run")})</text>
  <text x="360" y="46" text-anchor="middle" font-size="10" fill="#555">${escapeXml(env.os ?? "?")} · ${escapeXml(env.memory_metric ?? "?")} · ${records.length} record(s) · ${failed} not passing</text>
${tiles}
  <rect x="16" y="298" width="688" height="14" fill="none"/>
</svg>`;
}

function latestRunByOs(resultsRoot: string, os: string): { env: any; dir: string } | null {
  if (!existsSync(resultsRoot)) return null;
  const found: { env: any; dir: string }[] = [];
  for (const name of readdirSync(resultsRoot, { withFileTypes: true })) {
    if (!name.isDirectory()) continue;
    const env = readJson(join(resultsRoot, name.name, "env.json"));
    if (env?.os === os && env?.timestamp) found.push({ env, dir: name.name });
  }
  found.sort((a, b) => String(b.env.timestamp).localeCompare(String(a.env.timestamp)));
  return found[0] ?? null;
}

function t06Saving(resultsRoot: string, dir: string): string | null {
  const rec = readJson(join(resultsRoot, dir, "T06.json"));
  const value = rec?.metrics?.saved_pct;
  return typeof value === "number" ? `${value}%` : null;
}

function osComparisonSvg(env: any, resultsRoot: string, currentRunDir: string): string {
  const os = env.os ?? "?";
  const otherOs = os === "Windows" ? "Linux" : "Windows";
  const other = latestRunByOs(resultsRoot, otherOs);
  const card = (label: string, metric: string, data: { env: any; dir: string } | null, saving: string | null, x: number) => `
  <rect x="${x}" y="60" width="300" height="190" rx="8" fill="#ffffff" stroke="#454"/>
  <text x="${x + 150}" y="88" text-anchor="middle" font-size="13" font-weight="700">${label}</text>
  <text x="${x + 150}" y="112" text-anchor="middle" font-size="10" fill="#555">${metric}</text>
  ${data ? `
  <text x="${x + 150}" y="150" text-anchor="middle" font-size="11">T06 ${escapeXml(saving ?? "recorded")}</text>
  <text x="${x + 150}" y="176" text-anchor="middle" font-size="10">run ${escapeXml(data.dir)}</text>` : `
  <text x="${x + 150}" y="150" text-anchor="middle" font-size="11" fill="#999">no run recorded</text>`}
  <text x="${x + 150}" y="220" text-anchor="middle" font-size="10" fill="#555">${escapeXml(data?.env.memory_metric ?? "—")}</text>`;
  const currentName = String(env.run ?? currentRunDir.split(/[\\/]/).pop() ?? "current");
  const current = { env, dir: currentName };
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 720 310" font-family="Segoe UI, Helvetica, Arial, sans-serif">
  <rect width="720" height="310" fill="#fafbfc"/>
  <text x="360" y="28" text-anchor="middle" font-size="15" font-weight="700">Figure 3.7 — Generated OS metric comparison</text>
  <text x="360" y="46" text-anchor="middle" font-size="10" fill="#c62828">PSS and Working Set are not comparable across operating systems.</text>
${card(os, env.memory_metric ?? "?", current, t06Saving(resultsRoot, currentName), 30)}
${card(otherOs, other?.env.memory_metric ?? "not recorded", other, other ? t06Saving(resultsRoot, other.dir) : null, 390)}
</svg>`;
}

function nearestRank(sorted: number[], percentile: number): number {
  if (!sorted.length) return 0;
  const rank = Math.max(1, Math.ceil(percentile / 100 * sorted.length));
  return sorted[Math.min(rank, sorted.length) - 1];
}

function smoothPath(points: { x: number; y: number }[]): string {
  if (!points.length) return "";
  let path = `M ${round(points[0].x, 1)} ${round(points[0].y, 1)}`;
  for (let i = 1; i < points.length; i++) {
    const prev = points[i - 1], cur = points[i];
    const mid = round((prev.x + cur.x) / 2, 1);
    path += ` C ${mid} ${round(prev.y, 1)}, ${mid} ${round(cur.y, 1)}, ${round(cur.x, 1)} ${round(cur.y, 1)}`;
  }
  return path;
}

function percentileCurveSvg(runId: string, records: any[]): string {
  const t08 = records.find((r) => r.test === "T08");
  const rows: any[] = t08?.metrics?.rows ?? [];
  const series = (phase: string) => rows.filter((r) => r.phase === phase)
    .map((r) => Number(r.timings?.totalMs ?? r.totalMs))
    .filter((v) => Number.isFinite(v)).sort((a, b) => a - b);
  const freeze = series("freeze"), restore = series("restore");
  const left = 66, right = 680;
  const xp = (p: number) => left + p / 100 * (right - left);

  const panels = [
    { name: "freeze", title: "Freeze latency", values: freeze, y0: 92, y1: 206, color: "#1565c0" },
    { name: "restore", title: "Restore latency", values: restore, y0: 286, y1: 400, color: "#2e7d32" },
  ];

  const panelSvgs = panels.map((panel) => {
    const values = panel.values;
    const lo = Math.min(...values), hi = Math.max(...values);
    const pad = Math.max(0.4, (hi - lo) * 0.35);
    const yMin = Math.max(0, lo - pad), yMax = hi + pad;
    const yp = (ms: number) => panel.y1 - (ms - yMin) / (yMax - yMin) * (panel.y1 - panel.y0);
    const points: { x: number; y: number }[] = [];
    for (let p = 0; p <= 100; p += 2) points.push({ x: xp(p), y: yp(nearestRank(values, p)) });
    const p95 = nearestRank(values, 95);
    const verticals = [0, 25, 50, 75, 100].map((p) => `
  <line x1="${xp(p)}" y1="${panel.y0}" x2="${xp(p)}" y2="${panel.y1}" stroke="#e0e0e0"/>
  <text x="${xp(p)}" y="${panel.y1 + 16}" text-anchor="middle" font-size="9" fill="#666">${p}</text>`).join("");
    const ticks = [0, 0.5, 1].map((f) => {
      const ms = yMin + f * (yMax - yMin);
      return `
  <line x1="${left}" y1="${yp(ms)}" x2="${right}" y2="${yp(ms)}" stroke="#e8e8e8"/>
  <text x="${left - 8}" y="${yp(ms) + 3}" text-anchor="end" font-size="9" fill="#666">${round(ms, 1)}</text>`;
    }).join("");
    return `
  <text x="${left}" y="${panel.y0 - 12}" font-size="11" font-weight="600" fill="${panel.color}">${panel.title} (own scale)</text>
  <text x="${right}" y="${panel.y0 - 12}" text-anchor="end" font-size="10" fill="${panel.color}">p95 = ${round(p95, 1)} ms</text>
  <line x1="${left}" y1="${panel.y0}" x2="${left}" y2="${panel.y1}" stroke="#444"/>
  <line x1="${left}" y1="${panel.y1}" x2="${right}" y2="${panel.y1}" stroke="#444"/>
${verticals}${ticks}
  <path d="${smoothPath(points)}" fill="none" stroke="${panel.color}" stroke-width="3"/>
  <line x1="${xp(95)}" y1="${panel.y0}" x2="${xp(95)}" y2="${panel.y1}" stroke="#c62828" stroke-dasharray="5 4"/>
  <circle cx="${xp(95)}" cy="${yp(p95)}" r="4" fill="${panel.color}"/>
  <text x="${xp(95) - 6}" y="${panel.y0 + 14}" text-anchor="end" font-size="9" fill="#c62828">p95</text>`;
  }).join("");

  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 720 440" font-family="Segoe UI, Helvetica, Arial, sans-serif">
  <rect width="720" height="440" fill="#fafbfc"/>
  <text x="360" y="26" text-anchor="middle" font-size="15" font-weight="700">Figure 3.8 — Curved percentile diagram of latency (run ${escapeXml(runId)})</text>
  <text x="360" y="46" text-anchor="middle" font-size="10" fill="#555">Nearest-rank percentiles; each panel uses its own millisecond scale so the curve is visible.</text>
${panelSvgs}
  <text x="360" y="430" text-anchor="middle" font-size="10" fill="#555">Percentile (0 = fastest, 100 = slowest); thresholds are far above these ranges.</text>
</svg>`;
}

function asciiCurve(values: number[], label: string): string {
  const series: number[] = [];
  for (let p = 0; p <= 100; p += 10) series.push(nearestRank(values, p));
  const chart = asciichart.plot(series, { height: 7 })
    .split("\n").map((line) => line.replace(/\s+$/, "")).join("\n");
  return `${label}\n\`\`\`\n${chart}\n\`\`\``;
}

export function generateVerificationFigures(runDir: string, resultsRoot: string): string[] {
  const env = readJson(join(runDir, "env.json")) ?? {};
  const records = loadVerificationRecords(runDir);
  const figuresDir = join(runDir, "figures");
  const dashboard = writeFigure(figuresDir, "figure3-5-dashboard", verificationSvg(env, records));
  const osComparison = writeFigure(figuresDir, "figure3-7-os-comparison",
    osComparisonSvg(env, resultsRoot, runDir));
  const percentile = writeFigure(figuresDir, "figure3-8-percentiles",
    percentileCurveSvg(String(env.run ?? runDir.split(/[\\/]/).pop() ?? "run"), records));

  const lines = [
    "# Generated figures", "",
    `![Figure 3.5 — Verification dashboard](figures/figure3-5-dashboard.png)`,
    "",
    `![Figure 3.7 — OS metric comparison](figures/figure3-7-os-comparison.png)`,
    "",
    `![Figure 3.8 — Curved percentile diagram](figures/figure3-8-percentiles.png)`,
    "",
    "| Test | Result | Key metric |", "|---|---|---|",
  ];
  for (const tid of Object.keys(TEST_NAMES)) {
    const rec = records.find((r) => r.test === tid);
    lines.push(`| ${tid} | ${rec ? String(rec.result).toUpperCase() : "—"} | ${keyMetric(rec)} |`);
  }
  const t08Rows: any[] = records.find((r) => r.test === "T08")?.metrics?.rows ?? [];
  const latencies = (phase: string) => t08Rows.filter((r) => r.phase === phase)
    .map((r) => Number(r.timings?.totalMs ?? r.totalMs))
    .filter((v) => Number.isFinite(v)).sort((a, b) => a - b);
  lines.push("", "## Terminal percentile curves (asciichart)", "",
    asciiCurve(latencies("freeze"), "Freeze latency (ms) by percentile"), "",
    asciiCurve(latencies("restore"), "Restore latency (ms) by percentile"), "");
  const mdPath = join(figuresDir, "figures.md");
  writeFileSync(mdPath, lines.join("\n"));
  return [dashboard.png, osComparison.png, percentile.png, mdPath];
}

function benchmarkSvg(env: any, summary: any): string {
  const idle = summary.idle ?? [], freeze = summary.freeze ?? [];
  const ratio = summary.idle_ratio;
  const saving = summary.freeze_saving_pct;
  const idleRows = idle.map((t: any, i: number) => `
  <text x="40" y="${132 + i * 36}" font-size="11">Trial ${t.trial}: plain ${mib(memoryOf(t.baseline))} MiB, ext ${mib(memoryOf(t.extension))} MiB, ratio ${round(t.ratio ?? 0, 4)}</text>`).join("");
  const freezeRows = freeze.map((t: any, i: number) => `
  <text x="40" y="${342 + i * 36}" font-size="11">Trial ${t.trial}: frozen ${mib(t.extension?.freeze?.after_pss ?? 0)} MiB, saving ${round(t.saved_vs_plain_pct ?? 0, 1)}%</text>`).join("");
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 720 480" font-family="Segoe UI, Helvetica, Arial, sans-serif">
  <rect width="720" height="480" fill="#fafbfc"/>
  <text x="360" y="28" text-anchor="middle" font-size="15" font-weight="700">Figure 3.6 — Generated plain-browser vs extension benchmark</text>
  <text x="360" y="48" text-anchor="middle" font-size="10" fill="#555">${escapeXml(env.os ?? "?")} · ${escapeXml(env.memory_metric ?? "?")} · ${summary.tabs} tabs · ${summary.trials} trials</text>
  <rect x="20" y="68" width="680" height="192" rx="8" fill="#e3f2fd" stroke="#1565c0"/>
  <text x="40" y="96" font-size="12" font-weight="700" fill="#0d47a1">Idle overhead — extension loaded, no freeze</text>
${idleRows}
  <text x="40" y="248" font-size="12" font-weight="700" fill="#0d47a1">Mean ratio = ${ratio === null || ratio === undefined ? "—" : round(ratio, 4)}</text>
  <rect x="20" y="278" width="680" height="192" rx="8" fill="#e8f5e9" stroke="#2e7d32"/>
  <text x="40" y="306" font-size="12" font-weight="700" fill="#1b5e20">Freeze benefit — plain live tabs vs frozen tabs</text>
${freezeRows}
  <text x="40" y="458" font-size="12" font-weight="700" fill="#1b5e20">Mean saving vs plain = ${saving === null || saving === undefined ? "—" : `${round(saving, 1)}%`}</text>
</svg>`;
}

function memoryOf(result: any): number {
  return result?.stats?.pss_bytes?.mean ?? result?.stats?.rss_bytes?.mean ?? 0;
}

export function generateBenchmarkFigures(runDir: string): string[] {
  const env = readJson(join(runDir, "env.json")) ?? {};
  const summary = readJson(join(runDir, "summary.json")) ?? {};
  const figuresDir = join(runDir, "figures");
  const comparison = writeFigure(figuresDir, "figure3-6-comparison", benchmarkSvg(env, summary));

  const lines = ["# Generated figures", "",
    `![Figure 3.6 — Plain browser vs extension](figures/figure3-6-comparison.png)`, "",
    "| Quantity | Mean |", "|---|---|",
    `| Idle overhead ratio | ${summary.idle_ratio === null || summary.idle_ratio === undefined ? "—" : round(summary.idle_ratio, 4)} |`,
    `| Saving vs plain (%) | ${summary.freeze_saving_pct === null || summary.freeze_saving_pct === undefined ? "—" : round(summary.freeze_saving_pct, 1)} |`,
    ""];
  const mdPath = join(figuresDir, "figures.md");
  writeFileSync(mdPath, lines.join("\n"));
  return [comparison.png, mdPath];
}

const FIGURE_NAMES: Record<string, string> = {
  "figure3-5-dashboard": "figure3-5",
  "figure3-7-os-comparison": "figure3-7",
  "figure3-6-comparison": "figure3-6",
  "figure3-8-percentiles": "figure3-8",
};

function captionFrom(text: string, marker: string): string {
  const detail = text.match(new RegExp(`${marker} — ([^<\\]]+)`))?.[1]?.trim()
    ?? "generated figure";
  return `${marker} — ${detail}`;
}

/** Replace either an inline SVG block or an existing image link for one figure. */
function replaceFigure(lines: string[], marker: string, relativePath: string): boolean {
  for (let i = 0; i < lines.length; i++) {
    if (lines[i].includes(marker) && lines[i].startsWith("![")) {
      lines[i] = `![${captionFrom(lines[i], marker)}](${relativePath})`;
      return true;
    }
    if (lines[i].trim() !== "```svg") continue;
    for (let j = i + 1; j < lines.length; j++) {
      if (lines[j].trim() !== "```") continue;
      const block = lines.slice(i, j + 1);
      if (block.some((line) => line.includes(marker))) {
        lines.splice(i, j - i + 1, `![${captionFrom(block.join("\n"), marker)}](${relativePath})`);
        return true;
      }
      break;
    }
  }
  return false;
}

/** Copy one run's generated figures into the thesis and update its image links. */
export function publishThesisFigures(runDir: string, kind: "verification" | "benchmark",
                                     chapterPath: string): string[] {
  const sourceDir = join(runDir, "figures");
  if (!existsSync(sourceDir)) throw new Error(`no generated figures in ${sourceDir}`);
  const targetDir = join(chapterPath, "..", "figures");
  mkdirSync(targetDir, { recursive: true });

  const sourceNames = kind === "verification"
    ? ["figure3-5-dashboard", "figure3-7-os-comparison", "figure3-8-percentiles"]
    : ["figure3-6-comparison"];
  const written: string[] = [];
  let markdown = readFileSync(chapterPath, "utf8");
  for (const sourceName of sourceNames) {
    const canonical = FIGURE_NAMES[sourceName];
    const marker = `Figure 3.${canonical.split("-")[2]}`;
    for (const ext of ["svg", "png"]) {
      const source = join(sourceDir, `${sourceName}.${ext}`);
      if (!existsSync(source)) continue;
      const target = join(targetDir, `${canonical}.${ext}`);
      copyFileSync(source, target);
      written.push(target);
    }
    const lines = markdown.split("\n");
    replaceFigure(lines, marker, `figures/${canonical}.svg`);
    markdown = lines.join("\n");
  }
  writeFileSync(chapterPath, markdown);
  return written;
}

/** Turn the chapter's inline ```svg blocks into real .svg image files. */
export function extractChapterSvgFigures(chapterPath: string): string[] {
  const markdown = readFileSync(chapterPath, "utf8");
  const lines = markdown.split("\n");
  const targetDir = join(chapterPath, "..", "figures");
  mkdirSync(targetDir, { recursive: true });
  const blocks: { start: number; end: number; svg: string; number: string; caption: string }[] = [];

  for (let i = 0; i < lines.length; i++) {
    if (lines[i].trim() !== "```svg") continue;
    for (let j = i + 1; j < lines.length; j++) {
      if (lines[j].trim() !== "```") continue;
      const svg = lines.slice(i + 1, j).join("\n");
      const match = svg.match(/Figure 3\.(\d+)\s*—\s*([^<]+)/);
      if (match) {
        blocks.push({
          start: i, end: j, svg,
          number: match[1],
          caption: `Figure 3.${match[1]} — ${match[2].trim()}`,
        });
      }
      break;
    }
  }

  for (const block of blocks.reverse()) {
    const name = `figure3-${block.number}`;
    const svgPath = join(targetDir, `${name}.svg`);
    const cleanSvg = normalizeSvg(block.svg);
    writeFileSync(svgPath, cleanSvg);
    renderSvg(cleanSvg, join(targetDir, `${name}.png`));
    lines.splice(block.start, block.end - block.start + 1,
      `![${block.caption}](figures/${name}.svg)`);
  }
  writeFileSync(chapterPath, lines.join("\n"));
  return blocks.map((block) => join(targetDir, `figure3-${block.number}.svg`));
}

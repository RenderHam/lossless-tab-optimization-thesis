# PHASE.md — Project Memory & Continuity Log

> Read this file at the start of every session. It records where the build
> stands, how to verify it, and what comes next. Update it whenever a phase
> completes. **Do not start the next phase until the owner says so.**

## Project

Deterministic lossless tab freeze/restore Web Extension (Manifest V3),
undergraduate thesis prototype. **Strictly no ML/AI/heuristics** — pure
deterministic algorithms only.

Pipeline: **Capture → Compress → Terminate → Lazy Restore.**

## Stack

- TypeScript ES2022, Vite + CRXJS, `chrome.*` MV3 APIs
- Compression: vendored Emscripten zstd glue + wasm, fixed level 3
- Concurrency: classic Worker in an offscreen document + zero-copy
  `TransferableObjects`
- Storage: IndexedDB via `idb-keyval`
- Key constants: 64 KiB chunks (`CHUNK_SIZE_BYTES`), 100 nodes/frame
  (`HYDRATION_BATCH_SIZE`), 50 ms long-task budget

## File Map

| Path | Role |
|---|---|
| `src/shared/types.ts` | `SerializedTabState`, `FlatNodeDescriptor`, constants, key/message helpers |
| `src/shared/codec.ts` | `stableStringify`, UTF-8, base64 bridge helpers, chunk/join |
| `src/content/content.ts` | BFS DOM capture, form extraction, message bridge |
| `src/workers/compression.bridge.ts` | Background-side offscreen client |
| `public/offscreen.html`, `public/offscreen.js` | Hidden host for the zstd worker |
| `public/compression-worker.js` | Classic Worker running zstd `cwrap` calls |
| `public/zstd/` | Vendored Emscripten glue + wasm |
| `src/storage/indexeddb.ts` | Chunked snapshot store (`tab-<id>/meta`, `tab-<id>/chunk-<n>`) |
| `src/background/background.ts` | Orchestrator: freeze, discard, restore, auto-restore, idle sweep |
| `src/restoration/restoration.ts` | Batched hydration, form restore, lazy `Proxy` heap |
| `src/ui/popup.*` | Dashboard: manual freeze/restore per tab |
| `tests/contracts.test.mjs` | Determinism/batching/protocol contracts |
| `tests/messaging.test.mjs` | Base64 bridge round-trip through offscreen.js |
| `scripts/` | OS launchers (`.sh`, `.ps1`, `.cmd`) + shared Bun task runner `cli.ts` |
| `tools/thesis-verify/verify.ts` | Bun/TypeScript recorded verification harness: T01–T10, thresholds, JSON + `report.md` per run |
| `tools/thesis-verify/bench.ts` | Standalone plain-Chrome vs. extension benchmark (idle overhead + freeze benefit) → `results/benchmark/<run-id>/` |
| `tools/thesis-verify/platform_support.ts` | Cross-platform layer: Chrome discovery, RAM, process-tree kill, memory sampling, T09 decompress message (Linux + Windows) |
| `tools/thesis-verify/cdp.ts` | Minimal CDP client + `Extensions.loadUnpacked` (Chrome 160 blocks `--load-extension`) |
| `tools/thesis-verify/fixtures/` | Deterministic test pages served via `Bun.serve` on `127.0.0.1:8123` |
| `tools/thesis-verify/tests/` | Bun unit tests for the platform layer (no browser) |
| `.github/workflows/verify.yml` | CI matrix: Bun tests, typecheck + build on Ubuntu and Windows |

## Verified State (verification suite complete)

- **All recorded results were reset on 2026-12-08 (owner decision).** Every
  verification run (including the `debug-*` / `diag-*` leftovers and the
  interrupted run `20261207164720`) and every benchmark run was deleted for
  a clean slate; the old data stays recoverable in git history, and
  `results/verification/SUMMARY.md` was regenerated empty. The policy is now:
  failures stay in the record, full resets happen only by owner decision.
  Entries in this file that predate the reset are historical.
- **The reset was reversed the same day (2026-12-08, owner decision: the
  pre-reset metrics are needed for the chapter).** All 450 deleted files were
  restored from git history: ~46 verification runs — including every
  historical failure, the `debug-*` / `diag-*` diagnostics, the interrupted
  run `20261207164720`, the Windows run `20261202061405`, and the
  light-page run `20261125-072419` cited by the thesis — plus 3 benchmark
  runs. `SUMMARY.md` now indexes the combined record; latest-per-test per
  platform still points at the fresh runs (latest is chosen by
  `env.timestamp` since `cc59fd9`). Published as PR #11. The "fresh start"
  framing above is superseded: the record is complete, pre-reset and
  post-reset runs side by side.
- **Fresh baseline recorded after the reset (2026-12-08, Linux PSS, Chrome
  160 dev).** Suite run `20261208-linux-baseline-1`: T01–T10 all PASS — T05
  process 100 % / tree 66.81 %, T06 **80.07 %** of 2780 MiB across 50 tabs,
  T07 idle ratio 1.0238, T08 p95 19.2 ms freeze / 149.7 ms restore, T09 one
  distinct hash, T10 slope −0.082 %/cycle. Benchmark run
  `20261208-linux-bench-1` (50 tabs, 3 trials): mean idle ratio 1.0298, mean
  saving vs plain Chrome **79.8 %** (within-extension 81.7–82.5 %, trials
  agree within 0.12 pp), batch freeze p95 162–167 ms, restore p95 241–244 ms.
  Both runs published as PR #4 (suite) and PR #5 (benchmark).
- **Chapter 3 re-pointed at the fresh runs (2026-12-08, commit `41e6b50`).**
  All cited run IDs now reference `20261208-linux-baseline-1` /
  `20261208-linux-bench-1` (headline 80.07 % of 2779.9 MiB, T05 tree 66.81 %,
  T07 ρ 1.0238, T08 p95 19.2/149.7 ms, T10 −0.082 %/cycle, benchmark means
  recomputed); Figures 3.5–3.8 regenerated and published. Pre-reset numbers
  (Windows `20261202061405`, light-page `20261125-072419`) were marked as
  removed in the reset; both runs were restored to the record the same day
  (see the reset-reversal note above), and the light-page note still stands
  in Chapter 3. PR #6
  corrects the run-dir copy of Figure 3.7 (Windows panel now reads
  "no run recorded").
- **Platform flags `--linux` / `--windows` added to `verify` and `bench`
  (2026-12-08).** Dual-boot support: the flag asserts the current OS before
  Chrome launches and before any run directory exists (wrong-OS, conflicting
  flags, or a double test list abort with an error and record nothing);
  its value doubles as the `--tests` shorthand on `verify` (bench rejects a
  test list); auto-generated run IDs are tagged `<timestamp>-linux|windows`
  while explicit `--run` stays verbatim; `SUMMARY.md` now tracks latest
  status **per OS** so "latest" never crosses an OS boundary. Unit tests in
  `platform_support.test.ts` cover the resolver (41 pass, typecheck/build
  green); smoke: `verify -- --windows T09` on Linux aborted with zero dirs
  created, `verify -- --linux T09` recorded `20261208060906-linux`
  (T09 PASS, 1 hash).
- **Windows runs recorded and the thesis is now dual-platform (2026-12-08).**
  Suite run `20261208072554-windows` (Chrome 161.0.8198.0 dev, Working Set
  (RSS), T01–T10 all PASS): T05 tree 87.34 %, T06 **85.56 %** of 5342 MiB
  (91.7 MiB/tab), T07 ρ 1.063, T08 p95 23.7 ms freeze / 167.6 ms restore,
  T09 one distinct hash, T10 slope −0.0693 %/cycle. Benchmark run
  `20261208083107-windows` (50 tabs, 3 trials): mean idle ratio 1.0436,
  mean saving vs plain **85.8 %** (frozen ≈ 660 MiB vs ≈ 4664 MiB plain),
  freeze p95 44.9 ms, restore p95 220.1 ms. Published as PR #8 (suite) and
  PR #9 (benchmark). Chapter 3 updated to cite both platforms: new Windows
  headline bullet, T05–T08 real-result lines, dual-platform
  results-at-a-glance table, new Table 3.2 (Windows benchmark means), and
  Figure 3.7 regenerated with both panels — Linux `20261208-linux-baseline-1`
  80.07 % (PSS) vs Windows `20261208072554-windows` 85.56 % (Working Set),
  with the standing warning that the two metrics are not comparable.
- `bun run typecheck` → clean (extension and tooling)
- `bun run build` → succeeds, output in `dist/`
- `bun test` → 41/41 pass (extension contracts + platform-layer tests)
  covering both Linux and Windows code paths with fakes, no browser
- Vendored zstd wasm round-trip verified in a Node VM harness:
  14,500 B → 47 B compressed → byte-exact restoration
- Browser smoke test: the first run exposed `Worker is not defined` in the MV3
  service worker; fixed by moving the worker into an offscreen document.
  Binary data loss across Chrome's JSON-serialized messaging was fixed with
  base64 encoding. Auto-restore on tab activation and form-key fallback added.
- The in-extension benchmark feature was removed at the owner's request;
  memory measurement now lives in the Bun harness (`/proc/smaps_rollup` on
  Linux, PowerShell/CIM Working Set on Windows).
- **Automated verification suite T01–T10 is built, run, and recorded** under
  `tools/thesis-verify/` (see its README for the matrix and thresholds).
  Every run — pass or fail — is stored as JSON + `report.md` in
  `results/verification/<run-id>/`; index in `results/verification/SUMMARY.md`.
  Final results: T01–T10 all PASS, including the two thesis claims:
  T05 per-tab (100 % of the tab's renderer PSS reclaimed) and T06 aggregate
  **80.07 % across 50 tabs** in run `20261208-linux-baseline-1` (claim: 80 %;
  Windows Working Set 85.56 % in `20261208072554-windows`, separate metric,
  never compared). The earlier 80.49 % measurement was reproduced by the
  Bun/TypeScript port in run `20261127223949` (T06 80.51 %) with T07 rerun in
  `20261127224909`; all ten latest records are PASS.
- Chrome 160 blocks `--load-extension`; the harness loads the extension via
  CDP `Extensions.loadUnpacked` with `--enable-unsafe-extension-debugging`.
- **The whole development/tooling chain now uses Bun only.** No Node.js, npm,
  Python, venv, `smem` or `zstd` CLI is needed. `scripts/bootstrap.sh` /
  `.ps1` / `.cmd` install Bun only after confirmation, then delegate to
  `scripts/cli.ts`. CI uses `oven-sh/setup-bun@v2` on Ubuntu and Windows.
- **Latency percentiles now have a curved diagram.** Figure 3.8 is generated
  from T08 freeze/restore timings as smooth percentile curves with the p95
  point marked; it is produced on every verification run and published with
  `--publish`. The curve uses Vega-Lite monotone cubic interpolation for
  accurate axes and smooth lines. `figures.md` gets terminal charts from
  Ruby YouPlot when installed (percentile line chart + histogram of the raw
  samples); machines without Ruby fall back to `asciichart`.
- **T08 rerun with 30 samples (run `20261208-linux-t08-30`, 2026-12-08,
  Linux PSS).** PASS: freeze p95 20.1 ms, restore p95 151.0 ms — both far
  below the 2000/5000 ms thresholds. Freeze mean 16.53 ms (sample SD 2.78);
  restore mean 139.68 ms (SD 18.60), which includes one genuinely fast
  47.7 ms restore; without it 142.85 ms (SD 6.78). The extra samples make
  nearest-rank p95 and any normal-curve fit more precise than the old
  8-sample run.
- **Run `20261207164720` was an interrupted run.** A `verify --help` typo
  started the full suite and it was stopped during T04. T01–T03 passed and
  were recorded with their own `report.md`; the run was removed in the
  2026-12-08 results reset below and restored to the record the same day
  (see the reset-reversal note above).
- **Chapter figures are real `.svg` image files.** `bun run figures -- --extract`
  converted every inline `<svg>` code block into `docs/figures/figure3-N.svg`
  (with a PNG companion) and rewrote the Markdown to embed the SVG.
- **Every `verify` and `bench` run generates infographics automatically.**
  SVG + PNG figures are written into `<run-dir>/figures/`, including failed
  runs (with red result tiles). The explicit `bun run figures -- --run <id>
  [--kind benchmark] --publish` command copies a chosen run's PNGs into
  `docs/figures/` and rewrites the Chapter 3 image links.
- **The thesis draft follows plain-language documentation rules:**
  `docs/chapter2-chapter3-thesis.md` now has TL;DR boxes, a first-use glossary,
  the canonical pipeline, stage cards, a constants table, symbol keys, worked
  examples, ten purpose-first test cards, a results table with limits, and a
  source map. Every original equation, symbol, constant, threshold, and
  measured value was preserved.
- **The thesis draft now covers Chapters 2 and 3 only.**
  `docs/chapter2-chapter3-thesis.md` contains a new Chapter 2 literature review
  (browser process model, native tab unloading, state preservation, zstd, MV3
  constraints, measurement, research gap) and the Chapter 3 methodology with
  Figures 3.5–3.7 (T01–T10 dashboard, plain-vs-extension benchmark with mean
  calculations, and the Linux-PSS vs Windows-Working-Set caveat) plus a
  mean-calculation table. All values come from recorded runs.
- **Results are published through PR review.** `bun run publish-results -- --run
  <run-id>` creates a `results/<machine>-<run-id>` branch, stages only that run
  directory plus `SUMMARY.md`, and pushes it for a PR. Benchmark runs use
  `--kind benchmark` and a `bench/<machine>-<run-id>` branch. Direct pushes of
  result commits to `main` are not used.
- **Windows support is implemented, unit-tested, and has been run on a real
  Windows machine** (suite run `20261208072554-windows`, benchmark run
  `20261208083107-windows`, both merged 2026-12-08 via PRs #8/#9). OS
  behaviour lives in `platform_support.ts`: Chrome discovery
  (`Program Files`/`App Paths`), RAM and Working Set via PowerShell/CIM,
  process-tree kill via `taskkill /T /F`, and T09 through the
  extension's own zstd worker. Linux records PSS, Windows records Working Set
  (RSS) — not comparable.
- **Run history (nothing deleted):** the 2026-11-25 full run
  `20261125-142656` passed T01–T07, then Chrome was lost before T08–T10 when
  the machine was low on disk and memory (T07's extension session dropped to
  four processes). The affected tests were rerun on a clean system in
  `20261125-143951`: T07–T10 all PASS, including T09 through the extension's
  own decompression worker. `20261125-142323` is an aborted run (server
  restart) with a recorded T01 error. All three runs are kept;
  `results/verification/SUMMARY.md` reports the latest record per test.
- Owner will provide manual-intervention test results separately; those are
  recorded into the same `results/verification/` layout when received.
- **Adviser-revision phase (2026-12-08/09):** Phase A (`ad8ea01`) — password
  and credit-card fields are never captured and never restored, T02 asserts
  their absence from the stored payload, and the pass bars now equal the
  chapter's claims (T05 mean/p10 ≥ 90 %, T06 ≥ 80 %; older runs keep their
  recorded bar strings — see the bar-history notes in the chapters). Phase B
  (`851ab6b`, T11 bar corrected in `e67ddbe`) — new Linux-only tests T11
  (same-tab A/B: Chrome's native `chrome.tabs.discard()` vs our freeze/restore),
  T12 (per-fixture compression metrics + SHA-256 round trip incl. a generated
  >4 MiB fixture), T13 (capture/restore timing on small/medium/large pages,
  gated on per-pair time-ratio/state-size-ratio ≤ 5 = O(N) evidence).
  Recorded runs: `20261208234157-linux` (T11 FAIL — the original bar wrongly
  assumed Chrome restores nothing; the record shows Chrome 161 restores all
  typed values incl. the password field and scroll after a 10 s hidden dwell —
  kept as the "what Chrome restores by itself" finding; T12/T13 PASS) and
  `20261208234914-linux` (T11 PASS after gating only our own claims).
  Published as PR #12 / PR #13. T11–T13 skip on Windows before any run dir
  exists (they record PSS) and are reported as Linux-only.
- **Adviser-revision phase, Phase C — Chapter 4 (2026-12-09):** new
  `docs/chapter4.md` with sections 4.1 glance, 4.2 infographics (Figures
  4.1–4.4, Tables 4.1–4.2 mean calculation sheets), 4.3 T11–T13 evidence,
  4.4 summary; figure display numbers renumbered to 4.1–4.4 via the
  `FIGURE_DISPLAY` map in `figures.ts` (SVG file names stay `figure3-*.svg`);
  `figures --publish` now targets `docs/chapter4.md`; Ch3 sections 3.8.5/3.8.6
  reduced to pointers. Commits `b57ef31` (its message phrase was mangled by
  shell backtick substitution — cosmetic, history not rewritten) and
  `6bc06b7` (renumbered figures). Run figures re-published through the two
  result PRs.
- **Adviser-revision phase, Phase D — chapters 1–3 revisions (2026-12-09,
  `c629807`):** Ch1 got the RQ↔tests table, the test-environment table, a
  9-row claims table, and exact Chrome builds in scope; Ch2 got related work
  for Kirisame/MemBalancer [15], Auto Tab Discard [19], The Great Suspender
  [20], and Chang et al. [14]; Ch3 got the capture-lifecycle narrative
  (3.1.3), the "lossless" scoping statement, decompression as the exact
  reverse pipeline with RFC 8878 [18] and >4 MiB pointers (3.5.2/3.6.2),
  the T06 dual per-tab definition (45.9 = tabs-held/50 vs 44.5 = tree
  delta/50; Windows 91.7 vs 91.4), theorems renamed to properties, the
  claims table extended with T11–T13, and §3.8.3 covering thirteen tests.
  The thesis-wide IEEE reference list (20 entries) moved to the end of
  Chapter 4. Formula audit: all 14 display formulas are used — none removed.
  Phase E re-checked every new number against raw JSON (T11/T12/T13, T01/
  T05–T10, both T06 runs, both bench mean sheets, Ch1 environment) and fixed
  two digits found wrong: Windows post-freeze mass 771.4 → 771.2 MiB in the
  91.4 derivation, and Linux RAM 11,729.6 → 11,729.5 MiB in Ch1.
- **Adviser-revision phase, Phase F — panelist manuscript (2026-12-09):**
  `manuscript-draft.md` finalized: F1-format Chapters 1–4 for the panelist.
  Pass bars now equal the claims everywhere (T05 mean/p10 ≥ 90 %, T06 ≥ 80 %,
  with bar-history notes for pre-2026-12-09 runs), the test matrix and claims
  tables cover T01–T13, Section 4.1.3 carries the T11/T12/T13 evidence tables,
  the sensitive-field paragraph now states the implemented and tested
  exclusion, theorems/lemmas are properties, the 47.01 % light-fixture note
  says the run was restored (PR #11), the >4 MiB sentence matches the actual
  buffer logic, RFC 8878 was added as reference [31], all eight figures are
  embedded as real SVG files from docs/figures/, and PDF-conversion debris
  (page headers, page numbers, underline tags, mangled tables, the collapsed
  algorithm listing) was cleaned. Chapter 5 is not drafted yet — noted in the
  manuscript header.
- **PDF phase, Phase G — LaTeX math and panelist PDF (2026-12-12):**
  All display equations in `manuscript-draft.md` were converted to LaTeX
  (`$$...$$` blocks and inline `$...$`), the H1 title line was restored, and
  words mangled by the earlier PDF round-trip were repaired (joined words and
  missing spaces in the related-work, synthesis, IPO, and fixed-constants
  tables). Each of the eight figures is now captioned exactly once: the
  caption drawn inside its SVG is the single caption, and the duplicate
  manual caption lines under each image were removed. A stale-number sweep
  replaced the retired 80.49 % / 86.07 % headline figures with the
  2026-12-08 runs everywhere they still appeared (README,
  docs/ARCHITECTURE.md, tools/thesis-verify/README.md,
  docs/figures/figure3-4.svg and its PNG): T06 80.07 % of 2,779.9 MiB PSS
  (Linux) and 85.56 % of 5,342.2 MiB Working Set (Windows), T07 overhead
  ratio 1.0238 / 1.063, T08 freeze p95 19.2 / 23.7 ms and restore p95
  149.7 / 167.6 ms. Figure 3.4's storage box now cites T12 evidence
  (266 KiB → 13.3 KiB per tab, 5 % of the original, run
  `20261208234157-linux`). The PDF was built with pandoc 3.14 and typst
  0.15.1 static binaries in /tmp/opencode/bin (the system pandoc package is
  broken and no TeX engine is installed); `manuscript-draft.pdf` is 63 pages
  with all eight SVG figures and every equation rendered. Verification green:
  typecheck 0, 43/43 tests, build 0.

## How To Verify

```sh
# one time: curl -fsSL https://bun.com/install | bash   (Windows: see README)
bun install            # dependencies
bun test               # 37 tests: contracts + platform layer
bun run typecheck      # extension and tooling
bun run build          # extension bundle → dist/

# full recorded verification suite (T01..T10), ~30–45 min
bun run verify
```

The same commands work in PowerShell. On Windows, open PowerShell (Start →
type `PowerShell` → Enter), run `irm bun.sh/install.ps1 | iex`, restart
PowerShell, then `cd $HOME\Project\lossless-tab-optimization-thesis`. Chrome
Dev is found at `C:\Program Files\Google\Chrome Dev\Application\chrome.exe`;
otherwise pass `--chrome "C:\path\to\chrome.exe"`. The OS launchers
`./scripts/bootstrap.sh` / `.\scripts\bootstrap.cmd` do the Bun install
(after asking) and then run the same CLI. The suite writes
`results/verification/<run-id>/` (JSON per test + `report.md`). See
`tools/thesis-verify/README.md` for the matrix, thresholds, and metric
definitions. Load `dist/` via `chrome://extensions` → Developer mode → Load
unpacked for manual checks.

For a plain-Chrome vs. extension comparison run `bun run bench` (defaults:
50 tabs, 3 trials). It writes `results/benchmark/<run-id>/comparison.md` with
idle-overhead and freeze-benefit tables.

To share a result, start from a clean checkout at `origin/main`, run
`bun run publish-results -- --run <run-id> --dry-run`, then the same command
without `--dry-run`, and open a PR to `main` for the pushed
`results/<machine>-<run-id>` branch. Add `--kind benchmark` for benchmark runs.
CI reviews every result PR.

## Known Notes

- **Latency/distribution visualizer = this project's own tool** (owner
  instruction, 2026-12-08): plot percentiles and distributions with
  `bun run figures` (Vega-Lite monotone curves for Figure 3.8, plus the
  asciichart/YouPlot text charts in each run's `figures/figures.md`).
  External sites such as empiricalrulecalculators.com are optional
  reference only — never the source of a thesis figure.
- Imports are extensionless (`../shared/types`, not `../shared/types.ts`).
- MV3 service worker has no `Worker` constructor: compression MUST run in
  the offscreen document. Bridge relays via `chrome.runtime.sendMessage`.
- **Chrome extension messaging is JSON-serialized, not structured clone.**
  Uint8Array payloads arrive as plain objects, so all binary crossing
  `runtime.sendMessage` is base64-encoded (`bytesToBase64`/`base64ToBytes`).
  Only the offscreen→worker hop is zero-copy. Symptom of getting this wrong:
  compression stores an empty payload and restore fails with a JSON parse error.
- `@bokuweb/zstd-wasm` npm web entry is broken (points to nonexistent
  `dist/web/lib/index.js`); the working glue + wasm are vendored in
  `public/zstd/`, driven by the classic worker `public/compression-worker.js`.
  MV3 CSP needs `'wasm-unsafe-eval'` (in `manifest.json`).
- Restore is wired end to end: background reloads discarded tab → waits for
  content script → `LTO_RESTORE_PUSH`. If the reloaded page already has a DOM,
  restore uses **overlay mode** (form values + scroll only) because rebuilding
  `documentElement` duplicates UI on framework-heavy sites (YouTube). Full
  batched `hydrateDOM` is used only when the page is empty.
- Message constants live in `src/shared/types.ts` (background must not import
  `content.ts`, which has top-level listener side effects).
- Reopening a discarded tab (`chrome.tabs.onActivated`) auto-restores its
  snapshot; after a successful restore the snapshot is deleted so stale state
  is never resurrected.
- Form restoration matches by BFS node id (`data-lto-id`) first, then `#id` /
  `[name=...]` / capture index. Values are re-applied a second time on the next
  idle frame so page scripts cannot wipe the user's last input.
- Tab lookups use `chrome.tabs.query({})` via `findTab`, with labelled errors.
- Restore falls back to the most recent snapshot with the same URL when Chrome
  assigns a new tab id after discard; otherwise reports "no snapshot ... freeze it first".
- Icons are a real snowflake glyph, not placeholders: source is
  `src/ui/icons/icon.svg`, PNGs regenerated with `bun run icons`
  (deterministic rasterization — edit the SVG, never the PNGs).
- Citation cleanup was committed together with the skeleton.

## NEXT STEPS

1. Record the owner's manual-intervention test results into
   `results/verification/` (same JSON + report layout as the automated runs).
   **The guide is ready:** `docs/MANUAL_TESTS.md` — 7 tests, ~45 min,
   fill-in results table at the end. Waiting on the owner to run it and
   send the table back.
2. ~~Run the full T01–T10 suite on a Windows machine and record it~~ —
   **done 2026-12-08**: run `20261208072554-windows` (`"os": "Windows"`,
   `"memory_metric": "Working Set (RSS)"`, Chrome 161 dev), T01–T10 all
   PASS, plus benchmark `20261208083107-windows`. Published as PR #8 /
   PR #9. The numbers are Windows Working Set — never compare them with
   the Linux PSS runs.
3. ~~Replace the placeholder extension icons (`src/ui/icons/`) before
   defense~~ — **done 2026-12-08**: real snowflake glyph drawn as
   `src/ui/icons/icon.svg`, rasterized to 16/48/128 PNGs by `bun run icons`
   (deterministic — `@resvg/resvg-js`, byte-identical output each run).
4. ~~Update the thesis numbers from the fresh baseline runs~~ — **done
   2026-12-08** (commit `41e6b50`: Chapter 3 citations, results table and
   Figures 3.5–3.8 now come from `20261208-linux-baseline-1` /
   `20261208-linux-bench-1`; PR #6 fixes the run-dir Figure 3.7 copy).
   Windows citations were then re-pointed to `20261208072554-windows` /
   `20261208083107-windows` once those runs merged (PR #8 / #9).
5. ~~On the next Windows session, use the new flag~~ — **done 2026-12-08**:
   both Windows runs were recorded through `--windows` and carry the
   `<timestamp>-windows` run-id tag.

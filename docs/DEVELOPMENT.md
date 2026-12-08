# Development and Build Guide

This document explains how to set up, build, load, debug, and test the
extension. It is meant for the next maintainer or developer who needs to
continue the thesis work.

---

## 1. Prerequisites

| Requirement | Version / notes |
|---|---|
| Bun | 1.4 or newer (the only runtime needed) |
| Chrome / Chromium | 116+ (Manifest V3); 160+ dev channel used for verification |
| PowerShell | built into Windows 10/11; used for Windows memory sampling |

No Node.js, npm, Python, venv, `smem` or `zstd` CLI is needed. The zstd Wasm
binary is vendored in `public/zstd/`.

### Windows: install Bun step by step

1. Press **Start**, type `PowerShell`, press **Enter**.
2. Paste this command and press **Enter**:

   ```powershell
   irm bun.sh/install.ps1 | iex
   ```

   (In Cmd: `powershell -c "irm bun.sh/install.ps1|iex"`.)
3. **Close and reopen PowerShell** so `bun` is on your PATH.
4. Verify: `bun --version`.
5. Change into the repository, e.g.
   `cd $HOME\Project\lossless-tab-optimization-thesis`.

Chrome Dev is detected automatically at
`C:\Program Files\Google\Chrome Dev\Application\chrome.exe`. Override with
`bun run verify -- --chrome "C:\path\to\chrome.exe"` if needed.

### macOS / Linux

```sh
curl -fsSL https://bun.com/install | bash
bun --version
```

Alternatively, on any OS run `./scripts/bootstrap.sh` (or
`.\scripts\bootstrap.ps1` / `bootstrap.cmd`) — it prints the install command
and asks before installing Bun, then delegates every task to `scripts/cli.ts`.

---

## 2. Setup

```sh
cd ~/Project/lossless-tab-optimization-thesis
bun install
```

In PowerShell the same setup is:

```powershell
cd $HOME\Project\lossless-tab-optimization-thesis
bun install
```

This installs Vite, CRXJS, TypeScript, `idb-keyval`, `@bokuweb/zstd-wasm` and
Bun's type definitions.
The npm package's web entry is broken; we only use it as the source of the
vendored Emscripten glue and wasm in `public/zstd/` — do not try to import it
directly in browser code.

### Available Bun scripts

All scripts delegate to `scripts/cli.ts`, so they behave identically on Linux,
macOS and Windows.

| Script | What it does |
|---|---|
| `bun run setup` | Install dependencies, then run `doctor` |
| `bun run dev` | Vite dev server (useful for popup/UI iteration) |
| `bun run build` | `tsc --noEmit` then `vite build` → `dist/` |
| `bun run typecheck` | Typecheck both the extension and the verification tooling |
| `bun test` | All `*.test.mjs` / `*.test.ts` files (extension + platform layer) |
| `bun run doctor` | Report Bun version, Chrome/Edge, disk and memory backend |
| `bun run verify` | Full recorded T01–T10 suite |
| `bun run bench` | Plain Chrome vs. extension benchmark (idle + freeze benefit) |
| `bun run summary` | Regenerate `results/verification/SUMMARY.md` |
| `bun run publish-results` | Publish a verification or benchmark run as a PR branch |
| `bun run figures` | Regenerate a run's infographics; `--publish` copies PNGs into Chapter 3 |

**Always use `bun run build` before loading the extension.** A successful run
prints a clean Vite asset list; `dist/` is a build artifact and is gitignored.

---

## 3. Loading and reloading the extension

1. Run `bun run build`.
2. Open `chrome://extensions`.
3. Enable **Developer mode**.
4. Click **Load unpacked** and select the `dist/` directory (not the repo root).
5. Pin the extension so the popup is easy to reach.

**After any source change:** rebuild, then click the **Reload** button on the
extension card. A change to `manifest.json` requires a full reload. The service
worker does not hot-reload reliably.

### Where to open DevTools (four separate contexts)

| Context | How to inspect |
|---|---|
| Popup | Right-click the popup → Inspect |
| Service worker | `chrome://extensions` → the extension card → **Inspect views: service worker** |
| Content script | DevTools on the page itself; messages appear in the page console |
| Offscreen document | `chrome://extensions` → **Inspect views** may list it; otherwise use `chrome.runtime.getContexts()` in the service worker console |

Most pipeline failures show up in either the service worker console or the
offscreen document console. The popup log is only a summary.

---

## 4. Source map

```text
manifest.json                 MV3 manifest (permissions, CSP, content script, popup)
vite.config.ts                Vite + CRXJS config
tsconfig.json                 strict ES2022, DOM + WebWorker libs

src/
  shared/
    types.ts                  SerializedTabState, FlatNodeDescriptor, constants,
                              message-name constants, ID/key helpers
    codec.ts                  stableStringify, UTF-8, base64 bridge helpers,
                              chunkBytes / joinChunks
  content/
    content.ts                BFS DOM capture, form extraction, scroll capture,
                              LTO_PING / LTO_RESTORE_PUSH handlers
  background/
    background.ts             Orchestrates freeze, restore, auto-restore,
                              and the inactivity sweep
  workers/
    compression.bridge.ts     Service-worker client for the offscreen host
  restoration/
    restoration.ts            Batched hydrateDOM, form restoration, lazy Proxy heap
  storage/
    indexeddb.ts              IndexedDB chunk store via idb-keyval
  ui/
    popup.html / popup.ts / popup.css   Dashboard: freeze/restore controls
public/
  offscreen.html / offscreen.js         Hidden host for the zstd worker
  compression-worker.js                 Classic Worker running zstd cwrap calls
  zstd/zstd.js, zstd/zstd.wasm           Vendored Emscripten zstd build
tests/
  contracts.test.mjs          Determinism/batching/protocol contracts
  messaging.test.mjs          Base64 bridge round-trip through offscreen.js
PHASE.md                      Continuity log: verified state, known issues, next steps
```

---

## 5. Architecture: how the pieces talk

For a full walkthrough of the pipeline, the memory model, every source file,
and the trade-offs, see [`docs/ARCHITECTURE.md`](ARCHITECTURE.md).

There are four isolated JavaScript contexts:

```
popup  ──runtime.sendMessage──►  background service worker
                                   │
                                   ├──tabs.sendMessage──►  content script (per tab)
                                   └──runtime.sendMessage──► offscreen document
                                                                 │
                                                                 └──postMessage (transfer)──► zstd Worker
```

### Critical constraints (do not remove these)

1. **MV3 service workers have no `Worker` constructor.** Compression must run in
   the offscreen document (`public/offscreen.html`). Do not move
   `new Worker(...)` back into `background.ts`.
2. **Chrome extension messages use JSON serialization, not structured clone.**
   A `Uint8Array` sent through `runtime.sendMessage` becomes a plain object.
   All binary crossing that hop must be base64-encoded with
   `bytesToBase64`/`base64ToBytes` from `src/shared/codec.ts`. Only the
   offscreen → Worker hop uses zero-copy `TransferableObjects`.
3. **CSP requires `'wasm-unsafe-eval'`** in `manifest.json` for the zstd Wasm.
4. **Imports are extensionless** (`../shared/types`, not `../shared/types.ts`),
   except `new URL()` strings which keep the `.ts` suffix for Vite.
5. **No ML / AI / heuristic model of any kind.** All algorithms are explicit and
   deterministic: fixed compression level 3, 64 KiB chunks, 100-node batches,
   15-minute inactivity threshold, 50 ms long-task budget.
6. **BFS invariant:** `parentId < id` for every descriptor. Hydration relies on
   this to attach nodes in a single forward pass.

### Message protocol

Defined in `src/shared/types.ts`:

| Name | Direction | Purpose |
|---|---|---|
| `LTO_PING` | background → content | Readiness probe (fixed 100 ms polling, 5 s budget) |
| `LTO_CAPTURE_REQUEST` | background → content | Capture DOM/form/scroll into `SerializedTabState` |
| `LTO_RESTORE_PUSH` | background → content | Deliver decompressed state for hydration |
| `LTO_OFFSCREEN_PING` | background → offscreen | Verify compression host is alive |
| `LTO_OFFSCREEN_COMPRESS` | background → offscreen | Compress base64 payload |
| `LTO_OFFSCREEN_DECOMPRESS` | background → offscreen | Decompress base64 payload |

Popup-facing messages: `LTO_FREEZE_TAB`, `LTO_RESTORE_TAB`,
`LTO_DELETE_SNAPSHOT`.

---

## 6. Freeze flow (what actually happens)

1. Popup sends `LTO_FREEZE_TAB`.
2. Background creates/verifies the offscreen document and initializes the zstd
   worker (`op: "status"` waits for `onRuntimeInitialized`).
3. Background pings the content script; if absent, injects the built path from
   `chrome.runtime.getManifest().content_scripts[0].js[0]` and polls.
4. Content script performs BFS over `document.documentElement`, skips
   whitespace text/comment nodes, records attributes and inline text, extracts
   form values, and returns `SerializedTabState`.
5. `stableStringify(state)` → UTF-8 → zstd (level 3) → compressed bytes.
6. `writeCompressedChunks()` deletes old chunks, stores 64 KiB slices under
   `tab-<id>/chunk-000000`, and writes a `meta` record.
7. `chrome.tabs.discard(tabId)` kills the renderer process. The tab ID/URL
   remain; the process is gone.

## 7. Restore flow

1. Popup **Restore** or `chrome.tabs.onActivated` on a discarded frozen tab.
2. Background reads chunks in order, joins, decompresses, parses state.
3. If the tab is discarded, reload it and wait for `status: "complete"` and a
   content-script ping.
4. `LTO_RESTORE_PUSH` delivers the state; content script calls
   `hydrateDOM(state, document.documentElement)`:
   - `<html>` root maps to the live `documentElement` (no nested `<html>`);
   - nodes are built and attached in batches of 100 with `requestIdleCallback`
     yielding between batches;
   - form values are reapplied by `#id` / `[name=...]` first, capture index last;
   - scroll position is restored.
5. The snapshot is deleted from IndexedDB so stale state cannot reappear.

---

## 8. Storage layout (IndexedDB: `lto-db` / `lto-chunks`)

| Key | Value |
|---|---|
| `tab-<id>/meta` | `TabMeta`: counts, URL, title, timestamp, scroll, raw/compressed bytes |
| `tab-<id>/chunk-000000` | `ArrayBuffer` slice of the compressed stream |

Only the compressed stream is chunked at 64 KiB. The uncompressed payload is
held in memory only during freeze/restore.

---

## 9. Testing

```sh
bun test              # extension contracts + platform layer (no browser)
bun run typecheck     # extension and verification tooling
bun run build         # typecheck + Vite build

# full browser suite (recorded; see section 11)
bun run verify
```

Tests are source-contract checks plus real VM simulations of `offscreen.js`.
They verify constants, batching math, base64 round-trip, and the absence of
ML/probabilistic code. `tools/thesis-verify/tests/platform_support.test.ts`
exercises both the Linux and Windows branches of the platform layer with
injected fakes — no browser, PowerShell or Python needed. The recorded suite
in section 11 drives a real Chrome end to end; for quick manual checks, load
`dist/` and try Freeze/Restore.

All commands work unchanged in PowerShell. CI runs them on `ubuntu-latest` and
`windows-latest` with `oven-sh/setup-bun@v2`
(`.github/workflows/verify.yml`).

---

## 10. Memory / CPU measurement

The extension does not collect metrics. Measurement is built into the Bun
verification harness: **T07** runs two identical sessions (plain Chrome vs.
Chrome with `dist/` loaded), samples the Chrome process tree, and writes
`T07-baseline.json` / `T07-extension.json` into each run directory.

```sh
bun run verify -- --tests T07
```

Linux uses PSS from `/proc/<pid>/smaps_rollup` (no `smem` install); Windows uses
Working Set (RSS) from PowerShell/CIM because Windows has no PSS. CPU comes
from process tick deltas. For whole-browser cgroup totals on Linux you can
still use `systemd-run --user --scope` with `systemd-cgtop --user`. On Windows,
Task Manager / Resource Monitor (`resmon.exe`) give visual alternatives.

---

## 11. Recorded verification suite (T01–T10)

`tools/thesis-verify/verify.ts` runs the thesis verification matrix against
the built extension in a real Chrome, driving freeze/restore through the
extension's own popup message protocol. Full matrix, thresholds, prerequisites
and metric definitions:
[`tools/thesis-verify/README.md`](../tools/thesis-verify/README.md).

```sh
bun run build
bun run verify                         # all tests
bun run verify -- --tests T09,T10      # subset
bun run report -- --run <run-id>       # rebuild one report
bun run summary                        # rebuild the cross-run index
```

The same commands work in PowerShell. Each run (pass **or fail**) is stored
under `results/verification/<run-id>/` as one JSON record per test plus an
aggregated `report.md`; an index of all runs is
`results/verification/SUMMARY.md`. Nothing is ever deleted.

Suite-specific environment facts:

- Chrome 160 blocks `--load-extension`; the harness loads the extension via
  CDP `Extensions.loadUnpacked` with `--enable-unsafe-extension-debugging`.
- `chrome.tabs.discard` assigns a **new tab id** each cycle; the harness
  tracks tabs by URL.
- Fixtures are served by `Bun.serve` on `127.0.0.1:8123` with distinct
  `*.lto.test` hostnames (`--host-resolver-rules`) so every tab gets its own
  renderer process and memory can be attributed per tab.
- The Chrome profiles used by the suite are gitignored.
- **Windows support lives in `tools/thesis-verify/platform_support.ts`:**
  Chrome discovery (PATH, `Program Files`, `App Paths` registry), total RAM
  (PowerShell/CIM), process-tree kill (`taskkill /T /F`), Working Set sampling
  through PowerShell/CIM, and the T09 decompression message. T09 uses the
  extension's own zstd worker — no external `zstd` binary.
- **Linux and Windows memory numbers are not comparable.** Linux records PSS;
  Windows records Working Set (RSS). `env.json` and the T05/T06/T07 records
  carry `memory_metric`, and `SUMMARY.md` prints the platform for each run.
- The platform layer is unit-tested with injected fakes on both operating
  systems: `bun test tools/thesis-verify/tests`. CI runs all tests, typechecks
  and builds on Ubuntu and Windows with `oven-sh/setup-bun@v2`.

---

## 11a. Publishing results from your machine

Teammates with collaborator access publish each recorded run as its own branch
and open a PR. Never push result commits directly to `main`.

```sh
git pull --ff-only origin main
bun run verify
bun run publish-results -- --run <run-id> --dry-run   # inspect the plan
bun run publish-results -- --run <run-id>             # push the PR branch
```

The helper in `scripts/cli.ts` checks that the checkout is clean and at
`origin/main`, regenerates `SUMMARY.md`, creates
`results/<machine>-<run-id>`, and stages **only** that run directory plus
`SUMMARY.md`. It refuses to publish if unrelated local changes exist, so
experiments or local logs never leak into a result PR. `--dry-run` prints the
branch, commit message and file list without touching git.

Open a PR to `main`. CI reruns `bun test`, `bun run typecheck` and
`bun run build`. If two PRs both update `SUMMARY.md`, regenerate it with
`bun run summary` after merging. Nothing in `results/verification/` is ever
deleted — failures and aborted runs are published the same way.

---

## 11b. Browser benchmark

`bun run bench` runs a standalone plain-Chrome vs. extension comparison and
writes `results/benchmark/<run-id>/comparison.md`. It measures:

- idle overhead: extension loaded, no freezing;
- freeze benefit: plain browser with heavy tabs live vs. extension browser
  with those tabs frozen.

Defaults: 50 tabs, 3 trials, 15 s warmup, 30 samples every 2 s, 30 s quiesce
wait. Override with `--tabs`, `--trials`, `--warmup`, `--sample-count`,
`--interval`, `--quiesce` and `--chrome`:

```sh
bun run bench -- --tabs 20 --trials 1
```

Each trial stores `trial-N-baseline.json`, `trial-N-extension-idle.json` and
`trial-N-extension-frozen.json`. Linux records PSS, Windows records Working
Set (RSS); numbers from different OSes are not comparable. Publish a benchmark
run with `bun run publish-results -- --run <run-id> --kind benchmark`.

Both `verify` and `bench` generate SVG + PNG figures into `<run-dir>/figures/`
at the end of every run, including failed and aborted runs (fail tiles are
red). Verification runs also generate a curved percentile diagram from the
T08 freeze/restore timings, with the p95 point marked. The curve is rendered
by Vega-Lite with monotone cubic interpolation (accurate axes and scales);
`@resvg/resvg-js` rasterizes at 1440 px width (2x the SVG viewBox).
`figures.md` also gets terminal charts: a percentile line chart and a
histogram from Ruby YouPlot (`uplot`) when it is installed — found on PATH or
in the user gem bin directory — with the pure-JS `asciichart` as fallback.
The thesis chapter is updated only by the explicit command:

```sh
bun run figures -- --run <run-id> --publish
# add --kind benchmark for a benchmark run
```

The chapter embeds figures as real `.svg` image files under `docs/figures/`,
not as inline code blocks. To extract any inline SVG block into an image file
and update the Markdown link, run:

```sh
bun run figures -- --extract
```

---

## 12. Troubleshooting

| Symptom | Likely cause / fix |
|---|---|
| `ReferenceError: Worker is not defined` | Service worker tried to create a Worker — keep compression in the offscreen document |
| `SyntaxError: Unexpected end of JSON input` | Binary crossed `runtime.sendMessage` unencoded — use base64 helpers |
| `No tab with id: ...` | Stale tab ID — `findTab` uses `tabs.query`; reload the extension and retry |
| `content script not ready in tab ...` | Injection failed/timeout — check page type; `chrome://` pages cannot be injected |
| Empty/cleared form fields after restore | Key mismatch — restoration tries id/name before index; check `#id`/`name` attributes |
| `wasm` / CSP errors | `content_security_policy` must include `'wasm-unsafe-eval'`; rebuild manifest |
| `data:video/mp2t...` in bundle | Vite inlined a worker as a data URL — the literal worker pattern must stay in `public/` |

---

## 13. Contribution conventions

- Keep commits small and plain-language (e.g. "Fix binary data loss across
  extension messages").
- Update `PHASE.md` with verified state, known issues, and next steps whenever a
  phase changes.
- Do not commit `dist/`; it is a build artifact.
- Keep all logic deterministic; no randomness, sampling heuristics, or ML.
- Run typecheck, tests, and build before committing.

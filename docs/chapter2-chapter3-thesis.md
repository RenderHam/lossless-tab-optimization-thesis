# CHAPTER 2
# REVIEW OF RELATED LITERATURE AND STUDIES

> **TL;DR — read this first**
>
> - **Problem:** An idle browser tab can hold tens of megabytes of memory even when nobody is using it.
> - **Goal:** Give that memory back **without** losing the page, typed form values, or scroll position.
> - **Method:** Save a small blueprint of the page (freeze), compress it, let the browser close the tab's process, and rebuild the visible state only when the tab is opened again.
> - **Headline result:** On Linux, 50 heavy tabs went from 2797.4 MiB to 570.3 MiB after freezing — **79.61 %** of whole-browser memory reclaimed (run `20261207-linux-thesis-1`, 2026-12-07).
> - **Biggest limit:** The saved blueprint does not include the page's JavaScript heap, media position, or cross-origin frames.

## Key terms (read these before the chapters)

| Term | Plain meaning |
|---|---|
| **DOM** (Document Object Model) | The page's element tree — the tags you see when you inspect a page. |
| **BFS** (breadth-first search) | Visit a tree top-down, left to right, one level at a time. |
| **Freeze** | Save the tab's visible state, then let the browser close its process to free memory. |
| **Restore** | Bring the page back and re-apply the saved forms and scroll. |
| **Snapshot** | The saved blueprint: DOM, forms, and scroll. |
| **Renderer** | The browser process that runs one site's page. |
| **zstd** | The compression algorithm that shrinks the snapshot. |
| **PSS** (proportional set size) | A Linux memory ruler that shares common pages fairly between processes. |
| **Working Set (RSS)** | A Windows memory ruler that counts shared pages in every process. |
| **p95** (percentile 95) | The near-worst case: about 1 run in 20 is slower than this value. |
| **MV3** (Manifest V3) | Chrome's current extension rules; they change where background code may run. |
| **Deterministic** | No AI, no randomness: the same page always produces the same bytes. |
| **Mean** | The average of all runs; in symbols, \(\bar{x} = \frac{1}{n}\sum_i x_i\). |
| **Distinct hashes** | Fingerprint count; 1 means the output never changed. |
| **Threshold** | The score a test must reach to pass. |

This chapter reviews the body of work that frames the thesis: the browser process model and its memory cost, native tab-unloading features, techniques for preserving user-visible session state, deterministic compression, the Manifest V3 runtime, and the measurement conventions used to evaluate memory reclamation. The review closes with the research gap addressed by the prototype and the scope constraints adopted to keep the study deterministic.

### Why this exists (the pain)

Open 50 tabs and leave them alone. The computer still holds a large amount of memory for pages nobody is reading. Browsers can discard those pages, but a normal discard throws away the typed form values and the scroll position. The user comes back, sees a fresh page, and has to redo the work.

### Goal and non-goals

**Goal:** reclaim the same memory a discard would free, while keeping the page, typed values, and scroll position ready for the user.

**Non-goals:** the system does not save the page's JavaScript heap, media position, canvas pixels, live sockets, cross-origin frames, or server-side data. It does not use AI, randomness, or learned rules to decide what to freeze.

---

## 2.1 Browser Process Isolation and Memory Cost

Chromium isolates sites into separate renderer processes [1]. A renderer owns the live DOM, JavaScript heap, and form state of a tab, so site isolation improves security and fault tolerance but multiplies the fixed cost of running a browser. Empirical measurements of Chromium put the resident cost of an idle renderer in the tens of megabytes, with a browser-wide baseline (browser process, GPU process, network service, and extension hosts) of roughly 500 MiB [1], [2].

Let \(B_{\text{fixed}}\) denote this non-shrinking baseline and \(M_i\) the resident memory of renderer \(i\). The whole-tree memory of \(n\) open tabs is

\[
M_{\text{tree}} = B_{\text{fixed}} + \sum_{i=1}^{n} M_i .
\]

Any technique that reclaims tab memory must terminate or suspend the renderer; it cannot shrink the baseline. This observation motivates the two metrics used throughout the thesis: **per-tab reclamation**, which attributes memory to one renderer, and **aggregate reclamation**, which measures the whole tree and is therefore bounded by \(n\bar{M}/(B_{\text{fixed}} + n\bar{M})\) even when every renderer is removed. Chapter 3 formalizes both expressions.

### 2.1.1 Memory accounting on Linux and Windows

Linux exposes proportional set size (PSS), which apportions shared pages across the processes that map them [10]. Windows does not expose an equivalent value through the standard process API; the closest practical metric is the Working Set (RSS) of each process. Working Set counts shared pages in every process, so it is systematically larger than PSS for a multi-process browser. The study therefore records the metric explicitly in every run and does not compare Linux numbers with Windows numbers [11].

---

## 2.2 Native Tab-Unloading and Memory-Saver Features

Chromium's Memory Saver and Mozilla's tab unloading reclaim memory by discarding inactive tabs [2], [3]. A discarded tab keeps its URL and navigation history but loses its live document: the DOM identity, unsubmitted form values, JavaScript heap, and scroll offset are destroyed. The browser reloads the page when the user returns, but the session is not restored to its previous interactive state; the user must re-enter data [3].

This trade-off is acceptable for read-only browsing but not for tasks where form input or in-page state is valuable. The thesis problem is therefore not "how to free renderer memory" — browsers already do that — but **how to free the same memory while preserving the user-visible state that native discarding destroys**.

| Approach | Memory reclaimed | Live DOM | Forms / scroll | Deterministic |
|---|---|---|---|---|
| Browser session restore [3] | On restart | No | No | n/a |
| Chrome Memory Saver [2] | Yes, on inactivity | No | No | Browser-managed |
| Firefox Tab Unloading [3] | Yes, on inactivity | No | No | Browser-managed |
| **This prototype** | Yes, via `tabs.discard` | Serialized snapshot | Yes | Yes |

---

## 2.3 Preservation of User-Visible Session State

Browser session restore records the tab URLs and navigation history so a browser restart can reopen pages [3]. It does not serialize the live document. Web standards define form controls and their value semantics [6], which makes form values a well-defined serialization target, but no standard browser API exposes a portable "live DOM plus form plus scroll" snapshot that can be reapplied after the renderer dies.

The prototype treats the user-visible state as three independent artifacts:

1. the flattened DOM (Document Object Model — the page's element tree), captured by breadth-first traversal;
2. form control values (`input`, `textarea`, `select`) and checked state [6];
3. exact scroll offsets as integers.

These three artifacts are sufficient for the losslessness claim adopted in this study. In-page JavaScript heap state, media position, and cross-origin iframes are explicitly excluded as non-goals, because they cannot be reconstructed without the process life that the system intentionally terminates. Chapter 3 states these boundaries as functional requirements and scope limits.

---

## 2.4 Deterministic Lossless Compression

Zstandard (called **zstd** below) is a real-time lossless compression algorithm implemented by a compact WebAssembly build [7]. Its output is byte-stable for a fixed input and level, which makes it suitable for a deterministic pipeline. The prototype uses zstd level 3 in a classic Web Worker, vendored locally so that no external command-line tool is required at runtime or during verification.

Losslessness at the byte level requires a canonical serialization before compression: object keys are sorted, so semantically identical states always produce the same input bytes. A second determinism constraint arises at the messaging boundary: Chrome serializes extension messages as JSON rather than structured clone [4], so binary payloads are base64-encoded on both sides of the hop. Storage is likewise binary-safe: compressed output is split into 64 KiB chunks and persisted in IndexedDB [5].

The resulting guarantee is narrow but testable: three captures of the same page produce one SHA-256 digest after three explicitly documented runtime-only fields (`timestamp`, `tabId`, `heapSnapshotRef`) are excluded. Chapter 3 defines this digest and its exclusion set.

---

## 2.5 Manifest V3 Runtime Constraints

Manifest V3 (MV3 — Chrome's current extension rules) replaced persistent background pages with event-driven service workers [4]. A service worker has no `Worker` constructor, so compression cannot be hosted there; the prototype places the zstd worker in an offscreen document and relays messages through `chrome.runtime.sendMessage` [4]. This is a runtime constraint, not a design preference, and it explains the four-context architecture (popup, background, content script, offscreen host) described in Chapter 3.

Extension messaging is JSON-serialized [4]; therefore every binary transfer crosses the message boundary as base64. IndexedDB provides the only local persistent store with the required capacity and binary safety [5], and its asynchronous transaction model fits the chunked storage scheme. Taken together, these platform constraints determine the compression host, the serialization format, and the persistence layer.

---

## 2.6 Performance Measurement and Verification Metrics

Browser performance studies commonly report process-level memory, CPU time, and latency percentiles. For a multi-process browser, per-process attribution is necessary to separate a tab's renderer from the fixed browser baseline [1], [10]. The thesis adopts four measurement primitives:

- **PSS / Working Set** of the Chrome process tree, sampled repeatedly after a fixed warmup and quiescence period [10];
- **nearest-rank p95**, defined as \(t_{(\lceil 0.95n\rceil)}\) over sorted latencies, avoiding interpolation;
- **ordinary least squares** slope of sampled memory over stress-cycle index, normalized to percent per cycle;
- **SHA-256 digest equality** for byte-determinism [9].

Thresholds are fixed before execution and recorded in each run's environment file, so a result is always judged against a stated bar. The verification suite is deterministic and contains no machine-learning or probabilistic component, consistent with the governing constraint of the study.

---

## 2.7 Research Gap and Thesis Contribution

The reviewed work establishes that native discarding reclaims memory but destroys live state [2], [3]; that session restore preserves navigation but not live DOM state [3]; and that deterministic compression and platform APIs are sufficient to build a local snapshot pipeline [4], [5], [6], [7], [10]. What the reviewed literature does not supply is a single deterministic mechanism that recombines these elements: capture user-visible page state, compress it losslessly, terminate the renderer, and later restore the same state without probabilistic policy or external infrastructure.

The thesis contribution is therefore an integrated prototype plus a recorded verification protocol:

1. a deterministic three-stage pipeline — capture, compress, terminate, then recall, decompress, restore;
2. a formal memory model separating renderer memory from the fixed baseline;
3. a cross-platform measurement backend that labels PSS and Working Set explicitly;
4. a ten-test matrix (T01–T10) that maps every thesis claim to a recorded, threshold-gated result.

Chapter 3 develops the design, the algorithms, the mathematical model, and the experimental methodology that operationalize this contribution.

---

## 2.8 Summary of Chapter 2

| Area | Established in literature | Gap addressed by this thesis |
|---|---|---|
| Browser process model | Site isolation creates independent renderers with a fixed baseline [1], [2] | Attribute savings to renderers vs. baseline |
| Native tab unloading | Reclaims memory but loses live DOM and form state [2], [3] | Reclaim the same memory without losing user-visible state |
| Session restore | Saves URLs/history, not live page state [3] | Serialize DOM, forms, and scroll explicitly |
| Deterministic compression | zstd is lossless and byte-stable [7] | Canonical serialization plus message-safe binary transport |
| MV3 runtime | Service workers cannot host Workers; JSON messaging; IndexedDB [4], [5] | Four-context architecture with offscreen compression host |
| Measurement | PSS apportions shared pages; Working Set does not [10] | Label the metric per run and avoid cross-OS comparison |

---

# CHAPTER 3
# SYSTEM DESIGN, DEVELOPMENT, AND METHODOLOGY

> **TL;DR — Chapter 3**
>
> - **Goal:** Free memory from idle tabs while keeping what the user sees.
> - **How:** CAPTURE → COMPRESS → STORE → TERMINATE, then ACTIVATE → LOAD → DECOMPRESS → RESTORE.
> - **Why it works:** Chrome kills the tab's process, so the operating system gets its memory back; the small saved blueprint is rebuilt only when needed.
> - **Trust rule:** No AI, no randomness: the same page always produces the same bytes.
> - **How we prove it:** Ten recorded tests (T01–T10) map every claim to a threshold and a measured number.

This chapter explains how the **Lossless Tab Optimization** prototype was built and how it is tested. It starts with the user-visible story, then shows the parts, the math, and the experimental rules. Source paths appear only after an idea is explained.

---

## 3.1 System Overview

Modern browsers assign an independent operating system process to each site partition (site isolation) [1], which protects security and stability but imposes a baseline memory cost of roughly 45–50 MB per idle renderer, in addition to a fixed browser process baseline of approximately 500 MB (browser, GPU, network service, and extension hosts) [2]. Native memory-saving features such as Chrome Memory Saver or Firefox Tab Unloading reclaim this memory by discarding the tab; however, discarding destroys the live session—DOM identity, unsubmitted form fields, and scroll position—unless the user re-enters the data after reload [3].

The proposed system reclaims the same memory while preserving the user-visible state. The full path is always the same:

```
CAPTURE → COMPRESS → STORE → TERMINATE
                                 ↓ (idle time)
ACTIVATE → LOAD → DECOMPRESS → RESTORE (overlay or full)
```

Think of it as saving a small blueprint of the page, letting Chrome close the heavy process, and rebuilding only the parts the user can see when the tab is opened again.

| Stage | Job (plain language) | Input → Output | Why this stage exists | Where to look |
|---|---|---|---|---|
| CAPTURE | Read the page's visible structure, forms, and scroll. | Live page → ordered node list + form values | Only code inside the page can read the live DOM (page element tree). | `src/content/content.ts` |
| COMPRESS | Shrink the saved blueprint with zstd. | Blueprint bytes → smaller bytes | A smaller file is faster to store and read back. | `public/compression-worker.js` |
| STORE | Keep the compressed bytes on disk. | Compressed bytes → IndexedDB chunks | The snapshot must survive a closed process or browser restart. | `src/storage/indexeddb.ts` |
| TERMINATE | Let Chrome close the tab's process. | Tab → discarded stub | This is the step that actually returns memory to the computer. | `src/background/background.ts` |
| ACTIVATE | Notice the user opened the tab again. | Click → restore request | Work should wait until it is needed, not run while the tab is idle. | `src/background/background.ts` |
| LOAD | Read the saved bytes back. | IndexedDB chunks → compressed bytes | The file is split into chunks; they must be rejoined in order. | `src/storage/indexeddb.ts` |
| DECOMPRESS | Rebuild the original blueprint. | Compressed bytes → blueprint | The stored bytes are smaller; restore needs the original content. | `public/offscreen.js` |
| RESTORE | Put forms and scroll back on the page. | Blueprint + reloaded page → visible state | Without this step, the tab would reopen but lose the user's work. | `src/restoration/restoration.ts` |

**Governing constraint.** The system contains no machine learning, no artificial intelligence, no probabilistic heuristics, and no randomness. Every threshold is a named constant, every traversal order is fixed, and serialization sorts keys so that semantically identical states produce byte-identical output. This constraint is enforced both by design review and by automated contract tests that assert the absence of probabilistic code paths.

### 3.1.1 Functional requirements addressed

1. Capture the DOM tree of an inactive tab as a flat, ordered node descriptor array.
2. Capture unsubmitted form control values (`input`, `textarea`, `select`) and exact scroll offsets [6].
3. Compress the serialized state losslessly with a deterministic codec [7].
4. Persist compressed chunks locally; terminate the renderer to reclaim process memory.
5. Restore the tab on demand: overlay live state onto a reloaded page, or rebuild an empty DOM in bounded idle-time batches [8].
6. Preserve determinism: identical page state yields identical capture bytes across repeated freezes.

### 3.1.2 Explicit non-goals (scope boundaries)

| Excluded | Reason |
|---|---|
| In-page JavaScript heap (framework stores, media position, canvas pixels) | Freeze terminates the process; restore reloads the page |
| Live sockets, timers, audio | Sweep skips audible tabs; not serializable without process life |
| Cross-origin iframes | Manifest sets `all_frames: false`; main frame only |
| Server-side or cloud storage | All snapshots remain in local IndexedDB |
| Adaptive / learned freeze policies | Determinism requirement; policy is fixed constants only |

---

## 3.2 System Architecture

### 3.2.1 High-level architecture

The prototype follows a layered MV3 architecture with four cooperating contexts:

1. **Popup UI** (`src/ui/popup.ts`) — manual Freeze / Restore controls and status display.
2. **Background service worker** (`src/background/background.ts`) — orchestration: eligibility policy, freeze/restore sequencing, idle sweeps, auto-restore on activation.
3. **Content script** (`src/content/content.ts`) — capture and restore inside the page’s isolated world.
4. **Offscreen document + compression Worker** (`public/offscreen.js`, `public/compression-worker.js`) — hosts the Emscripten-compiled zstd WASM module [7].

Storage is provided by IndexedDB through a thin key-value wrapper (`src/storage/indexeddb.ts`) [5].

**Figure 3.1** shows the end-to-end architecture and the direction of each data hop.

```svg
<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 720 420" font-family="Segoe UI, Helvetica, Arial, sans-serif">
  <defs>
    <marker id="arr" markerWidth="8" markerHeight="8" refX="6" refY="3" orient="auto">
      <path d="M0,0 L6,3 L0,6 Z" fill="#1a1a2e"/>
    </marker>
  </defs>
  <rect width="720" height="420" fill="#fafbfc"/>
  <text x="360" y="28" text-anchor="middle" font-size="16" font-weight="700" fill="#1a1a2e">Figure 3.1 — Lossless Tab Optimization: system architecture</text>

  <!-- Popup -->
  <rect x="40" y="60" width="140" height="56" rx="8" fill="#e8f0fe" stroke="#1a73e8" stroke-width="1.5"/>
  <text x="110" y="84" text-anchor="middle" font-size="12" font-weight="600" fill="#1a1a2e">Popup UI</text>
  <text x="110" y="102" text-anchor="middle" font-size="10" fill="#444">Freeze / Restore</text>

  <!-- Background -->
  <rect x="240" y="60" width="160" height="56" rx="8" fill="#e8f5e9" stroke="#2e7d32" stroke-width="1.5"/>
  <text x="320" y="84" text-anchor="middle" font-size="12" font-weight="600" fill="#1a1a2e">Background SW</text>
  <text x="320" y="102" text-anchor="middle" font-size="10" fill="#444">orchestration · idle sweep</text>

  <!-- Offscreen -->
  <rect x="460" y="60" width="160" height="56" rx="8" fill="#fff3e0" stroke="#ef6c00" stroke-width="1.5"/>
  <text x="540" y="84" text-anchor="middle" font-size="12" font-weight="600" fill="#1a1a2e">Offscreen doc</text>
  <text x="540" y="102" text-anchor="middle" font-size="10" fill="#444">JSON hop · base64</text>

  <!-- Worker -->
  <rect x="460" y="150" width="160" height="56" rx="8" fill="#fff3e0" stroke="#ef6c00" stroke-width="1.5"/>
  <text x="540" y="174" text-anchor="middle" font-size="12" font-weight="600" fill="#1a1a2e">Compression Worker</text>
  <text x="540" y="192" text-anchor="middle" font-size="10" fill="#444">zstd WASM · level 3</text>

  <!-- IndexedDB -->
  <rect x="460" y="240" width="160" height="56" rx="8" fill="#f3e5f5" stroke="#7b1fa2" stroke-width="1.5"/>
  <text x="540" y="264" text-anchor="middle" font-size="12" font-weight="600" fill="#1a1a2e">IndexedDB</text>
  <text x="540" y="282" text-anchor="middle" font-size="10" fill="#444">64 KiB chunks · tab-*</text>

  <!-- Content script -->
  <rect x="40" y="240" width="180" height="70" rx="8" fill="#e3f2fd" stroke="#1565c0" stroke-width="1.5"/>
  <text x="130" y="268" text-anchor="middle" font-size="12" font-weight="600" fill="#1a1a2e">Content script</text>
  <text x="130" y="286" text-anchor="middle" font-size="10" fill="#444">BFS capture · forms · restore</text>
  <text x="130" y="300" text-anchor="middle" font-size="10" fill="#444">isolated world</text>

  <!-- Page DOM -->
  <rect x="40" y="330" width="180" height="50" rx="8" fill="#eceff1" stroke="#546e7a" stroke-width="1.5"/>
  <text x="130" y="352" text-anchor="middle" font-size="12" font-weight="600" fill="#1a1a2e">Page DOM</text>
  <text x="130" y="370" text-anchor="middle" font-size="10" fill="#444">live document</text>

  <!-- Chrome process -->
  <rect x="260" y="240" width="160" height="70" rx="8" fill="#fce4ec" stroke="#c62828" stroke-width="1.5"/>
  <text x="340" y="268" text-anchor="middle" font-size="12" font-weight="600" fill="#1a1a2e">chrome.tabs</text>
  <text x="340" y="286" text-anchor="middle" font-size="10" fill="#444">discard · reload</text>
  <text x="340" y="300" text-anchor="middle" font-size="10" fill="#444">renderer teardown</text>

  <!-- Arrows -->
  <line x1="180" y1="88" x2="240" y2="88" stroke="#1a1a2e" stroke-width="1.5" marker-end="url(#arr)"/>
  <text x="210" y="80" text-anchor="middle" font-size="9" fill="#555">msg</text>

  <line x1="400" y1="88" x2="460" y2="88" stroke="#1a1a2e" stroke-width="1.5" marker-end="url(#arr)"/>
  <text x="430" y="80" text-anchor="middle" font-size="9" fill="#555">b64</text>

  <line x1="540" y1="116" x2="540" y2="150" stroke="#1a1a2e" stroke-width="1.5" marker-end="url(#arr)"/>
  <text x="555" y="136" font-size="9" fill="#555">Transferable</text>

  <line x1="540" y1="206" x2="540" y2="240" stroke="#1a1a2e" stroke-width="1.5" marker-end="url(#arr)"/>
  <text x="555" y="226" font-size="9" fill="#555">ArrayBuffer</text>

  <line x1="320" y1="116" x2="320" y2="240" stroke="#1a1a2e" stroke-width="1.5" marker-end="url(#arr)"/>
  <text x="335" y="180" font-size="9" fill="#555">freeze / restore</text>

  <line x1="240" y1="275" x2="220" y2="275" stroke="#1a1a2e" stroke-width="1.5" marker-end="url(#arr)"/>
  <text x="230" y="268" text-anchor="middle" font-size="9" fill="#555">LTO_* msgs</text>

  <line x1="130" y1="310" x2="130" y2="330" stroke="#1a1a2e" stroke-width="1.5" marker-end="url(#arr)"/>
  <text x="145" y="324" font-size="9" fill="#555">read / write</text>

  <line x1="400" y1="275" x2="460" y2="275" stroke="#1a1a2e" stroke-width="1.5" marker-end="url(#arr)"/>
  <text x="430" y="268" text-anchor="middle" font-size="9" fill="#555">discard</text>

  <text x="360" y="410" text-anchor="middle" font-size="10" fill="#666">Deterministic pipeline · no ML · no cloud</text>
</svg>
```

### 3.2.2 Message protocol

Binary payloads cannot cross `chrome.runtime.sendMessage` as raw typed arrays because extension messaging uses JSON serialization rather than structured clone [4]. All binary data is therefore base64-encoded on every runtime hop; zero-copy `Transferable` posting is used only on the offscreen → Worker hop, where the structured clone algorithm applies.

| Message | Direction | Payload | Reply |
|---|---|---|---|
| `LTO_PING` | background → content | — | `{ ok }` |
| `LTO_CAPTURE_REQUEST` | background → content | `tabId` | `{ ok, state }` |
| `LTO_RESTORE_PUSH` | background → content | `state` | `{ ok, stats }` |
| `LTO_OFFSCREEN_PING` | background → offscreen | — | `{ ok }` |
| `LTO_OFFSCREEN_COMPRESS` / `_DECOMPRESS` | background → offscreen | `payloadB64` | `{ ok, resultB64 }` |
| `LTO_FREEZE` / `LTO_RESTORE` / `LTO_DELETE_SNAPSHOT` | popup → background | `tabId` | `{ ok, … }` |

### 3.2.3 Freeze control policy (deterministic triggers)

A tab is eligible for automatic freeze only if **all** of the following named conditions hold:

- not the active tab;
- not pinned;
- not audible;
- not already discarded;
- URL is not a browser-internal page (`chrome://`, `edge://`, etc.);
- `lastAccessed` age ≥ `INACTIVITY_THRESHOLD_MIN = 15` minutes.

Triggers: `chrome.idle` state change to `idle`/`locked`, plus a fallback `chrome.alarms` tick every `CHECK_PERIOD_MIN = 5` minutes. No prediction model is used.

### 3.2.4 Fixed system constants

| Constant | Value | Plain meaning | What breaks if wrong |
|---|---|---|---|
| `CHUNK_SIZE_BYTES` | 64 KiB | Store the compressed file in 64 KiB pieces. | Too small adds overhead; too large hits storage limits. |
| `HYDRATION_BATCH_SIZE` | 100 nodes/frame | Build at most 100 page elements per idle slice. | More nodes can block the page. |
| `LONG_TASK_BUDGET_MS` | 50 ms | Never hold the main thread longer than 50 ms [8]. | A longer slice becomes a visible freeze. |
| `MAX_TEXT_PER_NODE` | 64 KiB | Cap text stored for one element; flag truncation. | Unbounded text can blow up the snapshot. |
| `INACTIVITY_THRESHOLD_MIN` | 15 min | A tab is eligible after 15 minutes idle. | Too short freezes tabs the user still needs. |
| `CHECK_PERIOD_MIN` | 5 min | Check for idle tabs every 5 minutes. | Too often wastes CPU; too rarely delays savings. |
| `COMPRESSION_LEVEL` | 3 | Use zstd level 3 every time [7]. | A different level changes bytes and breaks determinism. |
| Content-script ping budget | 5 s @ 100 ms poll | Wait up to 5 s for the page helper. | Too short fails healthy pages. |
| Tab-complete budget | 10 s | Wait up to 10 s after reload. | Too short restores into a half-loaded page. |

---

## 3.3 Data Model

### 3.3.1 Flat node descriptor

The DOM is represented as a flat array rather than a nested tree object. A tiny saved state looks like this — a blueprint, not a copy of the whole computer memory:

```json
{
  "url": "http://x051.lto.test:8123/form.html",
  "html": "<html>...</html>",
  "forms": [{ "id": "f-name", "v": "typed-name-42" }],
  "scroll": [0, 1200]
}
```

The formal shape of one node is:

```typescript
interface FlatNodeDescriptor {
  id: number;          // dense BFS id; documentElement = 0
  parentId: number;    // parent BFS id; -1 for root
  tagName: string;     // upper-case tag, or "#text"
  attributes: Record<string, string>;
  textContent?: string;
}
```

**Invariant (I1).** *For every non-root descriptor, `parentId < id`.*

*Proof sketch.* Nodes are assigned `id` in BFS dequeue order. A parent is always dequeued before any of its children are enqueued; therefore the parent’s id is strictly smaller than every descendant id. ∎

Consequence: restoration may process `domTree[0..N)` in array order, looking up parents only in a single `Map<id, Node>` already populated by earlier indices—**no recursion, no forward references, no second pass**.

**Figure 3.2** illustrates BFS flattening of a simple document into the descriptor array.

```svg
<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 720 360" font-family="Segoe UI, Helvetica, Arial, sans-serif">
  <rect width="720" height="360" fill="#fafbfc"/>
  <text x="360" y="28" text-anchor="middle" font-size="16" font-weight="700" fill="#1a1a2e">Figure 3.2 — BFS DOM flattening and parent-before-child invariant</text>

  <!-- Tree -->
  <text x="160" y="60" text-anchor="middle" font-size="13" font-weight="600" fill="#1a1a2e">DOM tree (document order)</text>
  <rect x="120" y="75" width="80" height="32" rx="6" fill="#e3f2fd" stroke="#1565c0"/>
  <text x="160" y="96" text-anchor="middle" font-size="11" font-weight="600">HTML id=0</text>

  <rect x="40" y="130" width="80" height="32" rx="6" fill="#e8f5e9" stroke="#2e7d32"/>
  <text x="80" y="151" text-anchor="middle" font-size="11" font-weight="600">HEAD id=1</text>
  <rect x="200" y="130" width="80" height="32" rx="6" fill="#e8f5e9" stroke="#2e7d32"/>
  <text x="240" y="151" text-anchor="middle" font-size="11" font-weight="600">BODY id=2</text>

  <rect x="40" y="185" width="80" height="32" rx="6" fill="#fff3e0" stroke="#ef6c00"/>
  <text x="80" y="206" text-anchor="middle" font-size="11" font-weight="600">TITLE id=3</text>
  <rect x="200" y="185" width="80" height="32" rx="6" fill="#fff3e0" stroke="#ef6c00"/>
  <text x="240" y="206" text-anchor="middle" font-size="11" font-weight="600">H1 id=4</text>
  <rect x="320" y="185" width="80" height="32" rx="6" fill="#fff3e0" stroke="#ef6c00"/>
  <text x="360" y="206" text-anchor="middle" font-size="11" font-weight="600">P id=5</text>

  <rect x="200" y="240" width="80" height="28" rx="6" fill="#fce4ec" stroke="#c62828"/>
  <text x="240" y="259" text-anchor="middle" font-size="10">#text id=6</text>
  <rect x="320" y="240" width="80" height="28" rx="6" fill="#fce4ec" stroke="#c62828"/>
  <text x="360" y="259" text-anchor="middle" font-size="10">#text id=7</text>

  <!-- queue levels -->
  <text x="560" y="60" text-anchor="middle" font-size="13" font-weight="600" fill="#1a1a2e">BFS queue levels</text>
  <rect x="470" y="75" width="180" height="28" rx="6" fill="#e3f2fd" stroke="#1565c0"/>
  <text x="560" y="94" text-anchor="middle" font-size="11">L0: HTML(0)</text>
  <rect x="470" y="115" width="180" height="28" rx="6" fill="#e8f5e9" stroke="#2e7d32"/>
  <text x="560" y="134" text-anchor="middle" font-size="11">L1: HEAD(1), BODY(2)</text>
  <rect x="470" y="155" width="180" height="28" rx="6" fill="#fff3e0" stroke="#ef6c00"/>
  <text x="560" y="174" text-anchor="middle" font-size="11">L2: TITLE, H1, P</text>
  <rect x="470" y="195" width="180" height="28" rx="6" fill="#fce4ec" stroke="#c62828"/>
  <text x="560" y="214" text-anchor="middle" font-size="11">L3: text(6), text(7)</text>

  <!-- flat array -->
  <text x="360" y="300" text-anchor="middle" font-size="13" font-weight="600" fill="#1a1a2e">FlatNodeDescriptor[] (ids dense; parentId &lt; id)</text>
  <g font-size="10" font-family="Consolas, monospace">
    <rect x="40" y="315" width="70" height="32" fill="#e3f2fd" stroke="#1565c0"/>
    <text x="75" y="335" text-anchor="middle">[0] p=-1</text>
    <rect x="120" y="315" width="70" height="32" fill="#e8f5e9" stroke="#2e7d32"/>
    <text x="155" y="335" text-anchor="middle">[1] p=0</text>
    <rect x="200" y="315" width="70" height="32" fill="#e8f5e9" stroke="#2e7d32"/>
    <text x="235" y="335" text-anchor="middle">[2] p=0</text>
    <rect x="280" y="315" width="70" height="32" fill="#fff3e0" stroke="#ef6c00"/>
    <text x="315" y="335" text-anchor="middle">[3] p=1</text>
    <rect x="360" y="315" width="70" height="32" fill="#fff3e0" stroke="#ef6c00"/>
    <text x="395" y="335" text-anchor="middle">[4] p=2</text>
    <rect x="440" y="315" width="70" height="32" fill="#fff3e0" stroke="#ef6c00"/>
    <text x="475" y="335" text-anchor="middle">[5] p=2</text>
    <rect x="520" y="315" width="70" height="32" fill="#fce4ec" stroke="#c62828"/>
    <text x="555" y="335" text-anchor="middle">[6] p=4</text>
    <rect x="600" y="315" width="70" height="32" fill="#fce4ec" stroke="#c62828"/>
    <text x="635" y="335" text-anchor="middle">[7] p=5</text>
  </g>
</svg>
```

### 3.3.2 Serialized tab state

```typescript
interface SerializedTabState {
  tabId: number;
  url: string;
  title: string;
  timestamp: number;
  scrollPosition: { x: number; y: number };
  domTree: FlatNodeDescriptor[];
  formInputs: Record<string, FormValue>;            // string | boolean | string[]
  formInputNodeIds?: Record<string, number>;        // form key → BFS id
  heapSnapshotRef: string;                          // IndexedDB prefix "tab-<id>"
}
```

### 3.3.3 Storage key scheme

```
tab-<id>/meta           → { chunkCount, rawBytes, compressedBytes, timestamp, url, … }
tab-<id>/chunk-000000   → ArrayBuffer (≤ 64 KiB slice of the compressed stream)
tab-<id>/chunk-000001   → …
```

`writeCompressedChunks` deletes any previous snapshot for the same tab before writing, so stale chunks cannot linger; meta is written last (atomic visibility of a complete snapshot) [5].

---

## 3.4 Stage 1 — State Capture Module

### 3.4.1 Breadth-first DOM flattening

**Algorithm 1 — `captureDOMTree(root)`**

```
Input:  root = document.documentElement
Output: nodes[] (FlatNodeDescriptor), truncated[] (ids), ids: Map<Element, id>

queue ← [(root, parentId = -1)]
nextId ← 0
while queue non-empty:
  (node, parentId) ← dequeue()
  id ← nextId++
  if node is Text:
      text ← node.textContent
      if |text| > MAX_TEXT_PER_NODE:
          truncated ← truncated ∪ {id}
          text ← text[0 .. MAX_TEXT_PER_NODE)
      if text is whitespace-only:
          nextId ← nextId - 1          // reclaim id; keep density
          continue
      emit { id, parentId, "#text", {}, text }
  else if node is Comment:
      continue                          // dropped deterministically
  else if node is Element:
      if tagName ∈ SKIP_TAGS:          // SCRIPT, IFRAME, OBJECT, EMBED, CANVAS
          emit { id, parentId, tagName, { data-lto-skipped: "1" } }
          continue                      // no descent
      if node has exactly one Text child:
          emit element with textContent inlined   // leaf fast-path; child not queued
      else:
          enqueue each child with parentId = id
      emit element descriptor
  else if node is Document:
      enqueue children; nextId ← nextId - 1       // document gets no descriptor
  else:
      nextId ← nextId - 1                         // doctype, PI, etc.
```

**Complexity.** Let \(N\) be the number of visited nodes and \(A\) the total attribute count. Each node is enqueued and dequeued at most once; attributes are read once per element. Time \(O(N + A)\); auxiliary space \(O(N)\) for the output plus \(O(W)\) for the BFS frontier (max width \(W\)).

**Determinism lemma (D1).** *For a fixed DOM and fixed rules, `captureDOMTree` emits the same sequence of descriptors on every execution.*

*Proof.* The queue processes children in left-to-right document order; all reductions (whitespace drop, comment drop, skip-tags, leaf fast-path, text cap) are pure predicates on node content; no clock, RNG, or hash-map iteration order affects emission. ∎

### 3.4.2 Form control capture

Controls are enumerated with `document.querySelectorAll("input, textarea, select")` in document order [6]. For each control a **form key** is derived:

```
getFormKey(el, index):
  if el has id:            return "#<id>"
  if el has name:
      base ← "<tag>[name=<name>]"
      if tag is input and type ∈ {radio, checkbox}:
          return base + "|v=" + (value attribute or "#<index>")
      return base
  return "<tag>#<index>"
```

The `|v=` suffix prevents same-name toggle groups (radio lists, checkbox sets) from colliding and overwriting one another’s state.

| Control | Stored as |
|---|---|
| checkbox / radio | `boolean` (`.checked`) |
| password / text / number / … | `string` (`.value`) |
| textarea | `string` |
| select (single) | `string` |
| select (multiple) | `string[]` (selected option values) |

In addition, `formInputNodeIds[key] = bfsId` records the authoritative BFS identity of each control so restore can match by identity rather than by fragile positional index.

**Cost.** \(O(F)\) for \(F\) form controls, plus one attribute lookup per control.

### 3.4.3 Snapshot assembly

`captureTabState` combines URL, title, wall-clock timestamp, scroll offsets \((scrollX, scrollY)\), the flat tree, form values, form node ids, and the storage prefix into a `SerializedTabState`. Live resources (WebSockets, timers, media playback) are intentionally excluded and documented as out of scope.

---

## 3.5 Stage 2 — Lossless Compression and Persistence

### 3.5.1 Canonical serialization (`stableStringify`)

Plain `JSON.stringify` enumerates object keys in insertion order. Two semantically equal states that were built with different key insertion order would therefore yield different bytes and, after compression, different digests—breaking the determinism claim.

**Algorithm 2 — `stableStringify(value)`**

```
if value is null/undefined:     return JSON literal
if value is number|boolean|string: return JSON literal
if value is Array:
      return "[" + join(map stableStringify over elements, ",") + "]"
if value is object:
      keys ← sort(Object.keys(value))            // lexicographic
      parts ← []
      for k in keys:
          v ← value[k]
          if v is undefined or function: continue  // match JSON.stringify
          parts ← parts ∪ { JSON.stringify(k) + ":" + stableStringify(v) }
      return "{" + join(parts, ",") + "}"
return JSON.stringify(String(value))
```

**Property (D2).** *If \(S_1\) and \(S_2\) are semantically equal as JSON values (same structure, same leaf values), then `stableStringify(S₁) = stableStringify(S₂)` as strings, hence identical UTF-8 byte sequences.*

*Proof.* By structural induction: primitives map to the same JSON literals; arrays map element-wise; objects map over the sorted key set with equal values. Sorting removes dependence on insertion order. ∎

### 3.5.2 Compression pipeline and byte-determinism

```
state
  → stableStringify(state)           // canonical JSON text  (D2)
  → encodeUtf8(...)                  // Uint8Array R
  → bytesToBase64(R)                 // JSON-safe for runtime messaging
  → offscreen → postMessage([buf])   // zero-copy Transferable to Worker
  → ZSTD_compress(level = 3)         // fixed level ⇒ deterministic C
  → chunkBytes(C, 65536)             // fixed slicing
  → IndexedDB write (chunks, then meta)
```

**zstd interface (WASM).** The worker allocates with `ZSTD_compressBound(|R|)`, copies `R` into the Emscripten heap, calls `ZSTD_compress`, copies the result out with `.slice()` (the heap is reused), and frees allocations in a `finally` block. Decompression reads `ZSTD_getFrameContentSize` for the exact output length (4 MiB fallback if unknown) before `ZSTD_decompress` [7].

**Theorem (T-det).** *For a fixed page state \(S\) and fixed constants (level 3, key sort, UTF-8, chunk size), the compressed byte string \(C = \mathrm{ZSTD}_3(\mathrm{UTF8}(\mathrm{stableStringify}(S)))\) is identical across executions.*

*Proof.* By (D2) the pre-image of the codec is a unique canonical string; UTF-8 encoding of a string is unique; zstd at a fixed level is a deterministic function of input bytes; chunk slicing is a pure function of \(C\). ∎

This theorem is empirically tested by T09 (Section 3.8): three freezes of the same page must yield one distinct SHA-256 after decompression, excluding only the three runtime-only fields `timestamp`, `tabId`, and `heapSnapshotRef`.

### 3.5.3 Base64 hop and chunked store

Because extension messaging is JSON-serialized, `Uint8Array` values would arrive as objects of the form `{"0":12,"1":45,…}`. All binary crossing `runtime.sendMessage` is therefore base64-encoded. The encoder processes input in 32 KiB windows through `String.fromCharCode` to stay within engine argument limits.

**Chunking.** For compressed length \(C\):

\[
n_{\text{chunks}} = \left\lceil \frac{C}{65536} \right\rceil \quad (C > 0), \qquad n_{\text{chunks}} = 1 \text{ if } C = 0
\]

`joinChunks` concatenates in index order into a single `Uint8Array` of length \(C\) (total work \(O(C)\)).

---

## 3.6 Stage 3 — Process Termination and Lazy Restoration

### 3.6.1 Termination

After a successful store, the background worker calls `chrome.tabs.discard(tabId)`. Chrome tears down the renderer process; the tab remains as a discarded stub. Observed effect: the renderer’s PSS/Working Set contribution drops to zero—**100% of that process’s memory is reclaimed** in measured runs. The frozen tab id is recorded in `chrome.storage.local["lto-frozen"]`.

*Note.* Chrome may replace the tab id across a discard cycle (observed: 469897108 → 469897111). Restore therefore falls back to the newest snapshot with the same URL when a direct id lookup misses.

### 3.6.2 Recall and decompression

On activation (`chrome.tabs.onActivated`) or explicit Restore:

1. Locate snapshot by tab id, else by URL fallback.
2. `readAllChunks()` — sequential fill of a pre-allocated buffer of length `meta.compressedBytes`.
3. Inverse compression path (base64 → offscreen → Worker → `ZSTD_decompress` → UTF-8 → `JSON.parse`).
4. If the tab is discarded, `chrome.tabs.reload` and **always** wait for `status === complete` (10 s budget). Gating on the `discarded` flag alone is unsafe: Chrome flips `discarded` to `false` before handlers observe it.
5. Wait for the content script (`LTO_PING`, 100 ms × 5 s).
6. `LTO_RESTORE_PUSH` with the state.
7. `deleteTabSnapshot()` — consumed snapshots are deleted so stale state cannot resurrect.

### 3.6.3 Restore mode selection

```
hasLiveDom ⇔ readyState ≠ "loading" ∧ |body.children| > 0

if hasLiveDom:  overlayRestore(state)     // normal path after network reload
else:           hydrateDOM(state, documentElement)
```

**Overlay mode** applies only form values (twice) and `window.scrollTo`. Rebuilding a live, framework-initialized DOM would duplicate UI and break framework-owned references—a defect observed and fixed during development on video-site fixtures [3].

**Full hydration** rebuilds the DOM from the descriptor array in bounded batches (Section 3.6.4).

**Figure 3.3** contrasts the two restore paths.

```svg
<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 720 340" font-family="Segoe UI, Helvetica, Arial, sans-serif">
  <rect width="720" height="340" fill="#fafbfc"/>
  <text x="360" y="28" text-anchor="middle" font-size="16" font-weight="700" fill="#1a1a2e">Figure 3.3 — Restore mode selection: overlay vs. full hydration</text>

  <rect x="280" y="50" width="160" height="40" rx="8" fill="#e3f2fd" stroke="#1565c0" stroke-width="1.5"/>
  <text x="360" y="75" text-anchor="middle" font-size="12" font-weight="600">LTO_RESTORE_PUSH</text>

  <line x1="360" y1="90" x2="360" y2="120" stroke="#1a1a2e" stroke-width="1.5"/>
  <polygon points="360,128 354,116 366,116" fill="#1a1a2e"/>

  <rect x="240" y="130" width="240" height="44" rx="8" fill="#fff8e1" stroke="#f9a825" stroke-width="1.5"/>
  <text x="360" y="150" text-anchor="middle" font-size="11" font-weight="600">hasLiveDom?</text>
  <text x="360" y="166" text-anchor="middle" font-size="10" fill="#555">body.children &gt; 0 after reload</text>

  <!-- yes -->
  <line x1="240" y1="152" x2="140" y2="152" stroke="#1a1a2e" stroke-width="1.5"/>
  <line x1="140" y1="152" x2="140" y2="200" stroke="#1a1a2e" stroke-width="1.5"/>
  <polygon points="140,208 134,196 146,196" fill="#1a1a2e"/>
  <text x="175" y="145" font-size="10" fill="#2e7d32" font-weight="600">YES</text>

  <rect x="40" y="210" width="200" height="100" rx="8" fill="#e8f5e9" stroke="#2e7d32" stroke-width="1.5"/>
  <text x="140" y="235" text-anchor="middle" font-size="13" font-weight="600" fill="#1b5e20">overlayRestore</text>
  <text x="140" y="258" text-anchor="middle" font-size="10">• forms ×2</text>
  <text x="140" y="274" text-anchor="middle" font-size="10">• window.scrollTo</text>
  <text x="140" y="290" text-anchor="middle" font-size="10">• no DOM rebuild</text>
  <text x="140" y="306" text-anchor="middle" font-size="10" fill="#555">avoids duplicated UI</text>

  <!-- no -->
  <line x1="480" y1="152" x2="580" y2="152" stroke="#1a1a2e" stroke-width="1.5"/>
  <line x1="580" y1="152" x2="580" y2="200" stroke="#1a1a2e" stroke-width="1.5"/>
  <polygon points="580,208 574,196 586,196" fill="#1a1a2e"/>
  <text x="530" y="145" font-size="10" fill="#c62828" font-weight="600">NO (empty)</text>

  <rect x="480" y="210" width="200" height="100" rx="8" fill="#fff3e0" stroke="#ef6c00" stroke-width="1.5"/>
  <text x="580" y="235" text-anchor="middle" font-size="13" font-weight="600" fill="#e65100">hydrateDOM</text>
  <text x="580" y="258" text-anchor="middle" font-size="10">• 100 nodes / idle frame</text>
  <text x="580" y="274" text-anchor="middle" font-size="10">• requestIdleCallback ≤50 ms</text>
  <text x="580" y="290" text-anchor="middle" font-size="10">• parentId &lt; id ⇒ ordered</text>
  <text x="580" y="306" text-anchor="middle" font-size="10" fill="#555">forms reapplied ×2</text>
</svg>
```

### 3.6.4 Batched DOM hydration

**Algorithm 3 — `hydrateDOM(state, container)`**

```
built ← Map<id, Node>
if state.domTree[0].tagName = "HTML" and container = documentElement:
    mountRootOntoExistingHtml ← true          // avoid nested <html>
clear container
for off ← 0 step HYDRATION_BATCH_SIZE while off < N:
    t_batch ← now
    for desc in domTree[off .. off+B):
        if mountRootOntoExistingHtml and desc.parentId = -1:
            built[desc.id] ← container; continue
        node ← createNode(desc)               // element or text; sets data-lto-id
        built[desc.id] ← node
        parent ← (desc.parentId = -1) ? container : built[desc.parentId]
        (parent or container).appendChild(node)   // orphan fallback: never throws
    maxBatchMs ← max(maxBatchMs, now − t_batch)
    await nextIdle(timeout = LONG_TASK_BUDGET_MS)
restoreFormInputs(state); await nextIdle(); restoreFormInputs(state)
return HydrationStats { mode: "full", N, batches, elapsedMs, maxBatchMs, … }
```

**Scheduling analysis.** Number of batches:

\[
B = \left\lceil \frac{N}{100} \right\rceil
\]

Each batch materializes at most 100 nodes, then yields via `requestIdleCallback({ timeout: 50 })` (fallback `setTimeout(0)`) [8]. The design goal—and the T08 assertion—is:

\[
\texttt{maxBatchMs} \le \texttt{LONG\_TASK\_BUDGET\_MS} = 50\,\text{ms}
\]

so hydration itself does not force a long task on the main thread. By (I1), parents always appear earlier in the array than children, so `built.get(parentId)` is defined whenever the parent was emitted; the map is the only lookup structure required.

**Double form application.** Page scripts may reinitialize fields after hydration; values are therefore applied once after the last batch and again on the following idle frame.

### 3.6.5 Overlay identity recovery (`buildLiveIdMap`)

In overlay mode the live DOM was never stamped with `data-lto-id`. To recover BFS identities, the algorithm **replays capture’s membership rules** on the live tree:

- drop comments;
- drop whitespace-only text nodes;
- do not descend into `SKIP_TAGS`;
- do not descend into single-text-child elements (leaf fast-path);

producing a live node list of length \(|L|\). If \(|L| = |\texttt{domTree}|\), the lists are zipped index-by-index; each pair must agree on tag name and parent link. Any mismatch returns `null` (dynamic page drifted), and callers fall back to key-based matching.

**Complexity.** \(O(N)\) time, \(O(N)\) space for the live list and index map—same asymptotic cost as a single capture traversal.

### 3.6.6 Three-tier form restoration

| Tier | Mechanism | When it applies |
|---|---|---|
| 1 | BFS id via `data-lto-id` or `buildLiveIdMap` | Snapshot has `formInputNodeIds` and structure matches |
| 2 | Key candidates `#id`, `name`, `\|v=`, `tag#index` (mirrors `getFormKey`) | Older snapshots or structural drift |
| 3 | Unapplied keys reported in `missing[]` | Control absent after reload |

`applyFormValue` sets `.checked` for toggles; for text inputs sets **both** `.value` and the `value` attribute (some frameworks read the attribute); textarea sets `.value` and `.textContent`; multi-select toggles `opt.selected` per saved value. Finally `window.scrollTo(x, y)` restores scroll (verification tolerance ±2 px).

### 3.6.7 Proxy-based lazy heap reinitialization

For deferred reinitialization of auxiliary state slices, the system exposes `createLazyHeap(marshalled, loader)`:

```
Proxy target with:
  get(prop):
      if prop not in target: Reflect.get(...)
      if prop not in loaded:
          cache[prop] ← loader.load(prop)   // pure, at most once per key
          loaded ← loaded ∪ {prop}
      return cache[prop]
  has / ownKeys / getOwnPropertyDescriptor → forwarded (with cache materialization)
```

**Property (D3).** *Loaded values are independent of access order: for keys \(k_1,\ldots,k_m\), each `loader.load(k)` is pure and invoked at most once; therefore the cache content after any access sequence is a function of the set of accessed keys only.* ∎

This implements the thesis’s deferred heap reinitialization concept: heavy slices can be unmarshalled on first touch rather than in a single blocking pass.

---

## 3.7 Mathematical Model of Memory Reclamation

### 3.7.1 Process-tree memory model

Let the browser process tree memory (PSS on Linux, Working Set on Windows) be

\[
M_{\text{tree}} \;=\; B_{\text{fixed}} \;+\; \sum_{i=1}^{n} M_i
\]

where \(B_{\text{fixed}} \approx 500\,\text{MiB}\) is the non-shrinking baseline (browser, GPU, network, extension hosts) and \(M_i\) is the resident memory of renderer \(i\) [1], [2].

Freezing a subset \(F \subseteq \{1,\ldots,n\}\) terminates those renderers, so \(M_i \to 0\) for \(i \in F\) (plus any residual attributable pages):

\[
M_{\text{tree}}' \;=\; B_{\text{fixed}} \;+\; \sum_{i \notin F} M_i \;+\; \varepsilon
\]

**Figure 3.4** visualizes the memory composition before and after freezing all tabs.

```svg
<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 720 320" font-family="Segoe UI, Helvetica, Arial, sans-serif">
  <rect width="720" height="320" fill="#fafbfc"/>
  <text x="360" y="28" text-anchor="middle" font-size="16" font-weight="700" fill="#1a1a2e">Figure 3.4 — Process-tree memory before and after freeze (50 tabs)</text>

  <!-- Before -->
  <text x="180" y="60" text-anchor="middle" font-size="13" font-weight="600" fill="#1a1a2e">Before (regular browsing)</text>
  <rect x="60" y="75" width="240" height="40" fill="#c62828"/>
  <text x="180" y="100" text-anchor="middle" font-size="11" fill="#fff" font-weight="600">50 renderers ≈ 50 × 45–97 MiB</text>
  <rect x="60" y="115" width="240" height="36" fill="#546e7a"/>
  <text x="180" y="138" text-anchor="middle" font-size="11" fill="#fff" font-weight="600">B_fixed ≈ 500 MiB baseline</text>
  <text x="180" y="175" text-anchor="middle" font-size="12" font-weight="600" fill="#c62828">M_tree ≈ 2.6–5.7 GiB</text>

  <!-- arrow -->
  <line x1="320" y1="120" x2="400" y2="120" stroke="#1a1a2e" stroke-width="2"/>
  <polygon points="410,120 396,114 396,126" fill="#1a1a2e"/>
  <text x="360" y="108" text-anchor="middle" font-size="10" fill="#555">freeze</text>
  <text x="360" y="138" text-anchor="middle" font-size="10" fill="#555">discard</text>

  <!-- After -->
  <text x="540" y="60" text-anchor="middle" font-size="13" font-weight="600" fill="#1a1a2e">After (all frozen)</text>
  <rect x="420" y="75" width="240" height="8" fill="#e0e0e0" stroke="#bdbdbd"/>
  <text x="540" y="72" text-anchor="middle" font-size="10" fill="#999">renderers exited (ε ≈ 0)</text>
  <rect x="420" y="83" width="240" height="36" fill="#546e7a"/>
  <text x="540" y="106" text-anchor="middle" font-size="11" fill="#fff" font-weight="600">B_fixed ≈ 500–790 MiB</text>
  <rect x="420" y="119" width="240" height="32" fill="#2e7d32"/>
  <text x="540" y="140" text-anchor="middle" font-size="11" fill="#fff" font-weight="600">snapshots in IndexedDB (~14 KB/tab)</text>
  <text x="540" y="175" text-anchor="middle" font-size="12" font-weight="600" fill="#2e7d32">M_tree′ ≈ baseline only</text>

  <!-- savings -->
  <rect x="60" y="200" width="600" height="90" rx="8" fill="#e8f5e9" stroke="#2e7d32"/>
  <text x="360" y="225" text-anchor="middle" font-size="12" font-weight="600" fill="#1b5e20">Measured aggregate saving (T06, heavy fixtures, 50 tabs)</text>
  <text x="360" y="250" text-anchor="middle" font-size="11">Linux PSS: 80.49% of 2583 MiB (43.7 MiB/tab) · run 20261125-081732</text>
  <text x="360" y="270" text-anchor="middle" font-size="11">Windows RSS: 86.07% of 5650 MiB (97.4 MiB/tab) · run 20261202061405</text>
</svg>
```

### 3.7.2 Per-tab saving (claim: 90%)

For a single attributed renderer with pre-freeze memory \(M^{\text{pre}}\) and post-freeze memory \(M^{\text{post}}\):

\[
\text{saved}_{\text{process}}(\%) \;=\; \frac{M^{\text{pre}} - M^{\text{post}}}{M^{\text{pre}}} \times 100
\]

When the process exits, \(M^{\text{post}} = 0\) and \(\text{saved}_{\text{process}} = 100\%\).

Tree-level saving for the same event (conservative secondary metric, includes baseline dilution):

\[
\text{saved}_{\text{tree}}(\%) \;=\; \frac{M_{\text{tree}}^{\text{pre}} - M_{\text{tree}}^{\text{post}}}{M^{\text{pre}}} \times 100
\]

**Ceiling on tree-level percentage.** Even with perfect per-tab reclamation over all \(n\) tabs,

\[
\max \text{saved}_{\text{tree}} \;=\; \frac{n \bar{M}}{B_{\text{fixed}} + n \bar{M}} \times 100
\]

For light pages (\(\bar{M}\) small) the denominator is dominated by \(B_{\text{fixed}}\), so the tree percentage cannot approach 80%. This boundary is recorded honestly in the verification record for light fixtures (47.01%) and is why heavy fixtures (realistic multi-megabyte JS heaps per tab) are required to test the 80% claim fairly.

### 3.7.3 Aggregate saving across 50 tabs (claim: 80%)

\[
\text{saved}_{\text{agg}}(\%) \;=\; \frac{\sum_{i} M_i^{\text{pre}} - \sum_{i} M_i^{\text{post}}}{\sum_{i} M_i^{\text{pre}}} \times 100
\]

**Steady-state condition.** Immediately after the last freeze, the extension’s service worker and offscreen document may hold transient memory (\(\approx +50\,\text{MiB}\) for tens of seconds). The harness therefore waits until sampling is stable (5 samples within 1%, minimum wait 40 s) before recording the pass/fail number; the transient figure is stored separately.

### 3.7.4 Idle overhead ratio

With the extension loaded but unused:

\[
\rho \;=\; \frac{M_{\text{with ext}}}{M_{\text{baseline}}} \;\le\; 1.10
\]

### 3.7.5 Latency percentiles (p95)

For freeze latencies \(t_1,\ldots,t_n\) sorted ascending, the **nearest-rank** percentile is

\[
p_{95} \;=\; t_{(\lceil 0.95\, n \rceil)}
\]

The same definition is used for restore latencies and for the per-batch hydration times. Thresholds: freeze p95 ≤ 2000 ms, restore p95 ≤ 5000 ms, max batch ≤ 50 ms.

### 3.7.6 Leak slope over stress cycles (T10)

Over \(c = 20\) freeze/restore cycles, memory samples \(y_1,\ldots,y_c\) are regressed on cycle index \(x_i = i-1\) by ordinary least squares:

\[
\hat{\beta} \;=\; \frac{\sum_i (x_i - \bar{x})(y_i - \bar{y})}{\sum_i (x_i - \bar{x})^2},
\qquad
\text{slope}(\%\!/\text{cycle}) \;=\; \frac{\hat{\beta}}{\bar{y}} \times 100
\]

Pass criterion: zero errors across all cycles and \(\text{slope} \le 1\,\%\!/\text{cycle}\).

### 3.7.7 Determinism digest (T09)

Let \(H(\cdot)\) denote SHA-256 [9]. For three freezes of the same page, decompress each payload, strip the runtime-only fields \(\{\texttt{timestamp}, \texttt{tabId}, \texttt{heapSnapshotRef}\}\), and require

\[
\bigl|\{\, H(S^{(1)}),\, H(S^{(2)}),\, H(S^{(3)}) \,\}\bigr| \;=\; 1
\]

Any varying field outside the exclusion set fails the test.

### Symbol key for Section 3.7 (read once, use for every formula)

| Symbol | Meaning |
|---|---|
| \(M_{\text{tree}}\) | Total memory of the whole Chrome process tree. |
| \(B_{\text{fixed}}\) | Fixed browser baseline, about \(500\,\text{MiB}\). |
| \(n\) | Number of tabs or number of measured runs, depending on the formula. |
| \(M_i\) | Resident memory of renderer \(i\). |
| \(F\) | Set of frozen renderers. |
| \(\varepsilon\) | Small residual memory left after a renderer exits. |
| \(M^{\text{pre}}\), \(M^{\text{post}}\) | One renderer's memory before and after freezing. |
| \(M_{\text{tree}}^{\text{pre}}\), \(M_{\text{tree}}^{\text{post}}\) | Whole-tree memory before and after freezing. |
| \(\bar{M}\) | Mean memory of one tab. |
| \(\rho\) | Idle overhead ratio (extension loaded but unused). |
| \(t_i\) | Sorted latency of run \(i\); \(p_{95}\) uses nearest rank. |
| \(c\) | Number of stress cycles, \(c = 20\). |
| \(y_i\), \(x_i\) | Memory sample and cycle index (\(x_i = i-1\)) for run \(i\). |
| \(\bar{x}\), \(\bar{y}\) | Means of \(x_i\) and \(y_i\). |
| \(\hat{\beta}\) | Ordinary-least-squares slope of memory on cycle index. |
| \(H(\cdot)\) | SHA-256 fingerprint of decompressed state. |
| \(S^{(1)}, S^{(2)}, S^{(3)}\) | The three normalized snapshots compared by T09. |
| \(C\) | Compressed byte length; chunk count is \(\lceil C/65536\rceil\). |
| \(N\) | Number of DOM nodes to rebuild; batch count is \(\lceil N/100\rceil\). |

**Worked example (aggregate saving, run `20261207-linux-thesis-1`).** Before freezing, \(M_{\text{tree}}^{\text{pre}} = 2933257216\) bytes = \(2797.4\,\text{MiB}\). After steady state, \(M_{\text{tree}}^{\text{post}} = 597991424\) bytes = \(570.3\,\text{MiB}\). Using the saved-aggregate formula above: \((2933257216 - 597991424)/2933257216 \times 100 = 79.61\%\). That is the recorded T06 value.

---

## 3.8 Experimental Design and Verification Methodology

### 3.8.1 Evaluation claims and mapping to tests

| Thesis claim | Test(s) | Operational definition |
|---|---|---|
| 90% memory reduction per frozen tab | T05 | Mean and p10 of per-renderer reclaim % |
| 80% total reduction across 50 open tabs | T06 | Whole-tree saving % in steady state |
| Lossless state preservation | T02, T03, T04 | Byte-equal HTML/forms; scroll ±2 px; correct mode; no duplicated UI |
| Deterministic pipeline (no ML/AI) | T09, T10 | Identical digests; zero leak slope |
| Usable latency / negligible idle cost | T07, T08 | Overhead ratio; freeze/restore p95; batch ≤ 50 ms |
| Freeze reliability | T01 | Success rate on eligible tabs ≥ 95% |

### 3.8.2 Instrumentation

- **Memory metrics.** Linux: PSS from `/proc/<pid>/smaps_rollup`. Windows: Working Set (RSS) via PowerShell/CIM over the Chrome process tree. Each `env.json` records `os`, `memory_metric`, and `memory_backend`. **PSS and Working Set are not comparable across OSes** (Working Set counts shared pages in every process) [10].
- **Per-tab attribution (T05).** Distinct fixture hostnames (`*.lto.test`) force site isolation [1] so each tab has its own renderer. The harness finds the renderer whose post-freeze memory falls below 40% of its pre-freeze value and treats that pid as the attributed tab.
- **Fixtures.** Deterministic HTML pages (empty, light, medium, form, heavy). The heavy fixture allocates and **touches** a multi-megabyte string heap (V8 cons-strings remain lazy until read), yielding a realistic resident heap per tab.
- **Drive path.** The suite drives real Chrome over the DevTools Protocol, loads the unpacked extension via `Extensions.loadUnpacked`, and exercises the extension through its own popup message protocol—the same path a user triggers.

### 3.8.3 The ten tests, in plain language

Each test answers one question a person would actually ask. The exact threshold is stated before the measured value, so a reader can judge the result without trusting a label. Thresholds live in `THRESHOLDS` inside `verify.ts` and are copied into every `env.json`; every run, including failures, is kept under `results/verification/<run-id>/`.

| ID | Friendly name | One-line purpose | Pass bar |
|---|---|---|---|
| T01 | Does freeze actually work? | Can we freeze real tabs reliably? | ≥ 95 % of eligible tabs |
| T02 | Is restore byte-perfect? | After freeze and restore, is the page identical? | HTML and forms equal; scroll ±2 px |
| T03 | Right restore mode every time? | Populated pages get overlay; empty pages get full rebuild. | All three checks correct |
| T04 | No duplicated page content? | Did restore accidentally double the UI? | Element-count ratio ≤ 1.10 |
| T05 | How much RAM does one frozen tab free? | Per-tab savings against the 90 % claim. | Mean ≥ 70 %, p10 ≥ 60 % |
| T06 | How much RAM do 50 frozen tabs free? | Whole-browser savings against the 80 % claim. | ≥ 50 % |
| T07 | Is the extension heavy when idle? | Memory cost just by having it installed. | Ratio ρ ≤ 1.10 |
| T08 | Is freeze/restore fast enough? | Near-worst-case latency and long-task budget. | Freeze p95 ≤ 2000 ms; restore p95 ≤ 5000 ms; batch ≤ 50 ms |
| T09 | Is the pipeline deterministic? | Same page → same bytes every time. | 1 distinct SHA-256 |
| T10 | Does memory leak over time? | 20 cycles; drift must stay near zero. | 0 errors; slope ≤ 1 %/cycle |

#### T01 — Does freeze actually work?

**One-line purpose:** Can we freeze real tabs reliably?

**The idea (story form):** We open 50 ordinary tabs and freeze each one. A freeze only counts if Chrome stored a real snapshot. A tab that was auto-discarded before we reached it is excluded, not counted as a success.

**Setup:** 50 light fixture tabs, each on its own subdomain; Linux PSS in the latest run.

**Procedure:** 1. Open the tabs. 2. Activate the popup so fixture tabs stay discardable. 3. Send the extension's own freeze message for each tab. 4. Check that a snapshot exists.

**What we measure:** Success rate, the share of eligible tabs that produced a snapshot (percent).

**Pass threshold:** ≥ 95 % of eligible tabs — high enough that a user rarely sees a failed freeze, low enough to allow a rare auto-discard.

**How to read a pass:** Freezing works on nearly every eligible tab. It does **not** prove that restore works or that memory was saved.

**Real result (latest run):** 50/50 eligible tabs, success rate 100 %, run `20261207-linux-thesis-1`, 2026-12-07.

**Common confusion to avoid:** A tab Chrome discarded on its own before our turn is excluded; it is not a failed freeze.

#### T02 — Is restore byte-perfect?

**One-line purpose:** After freeze and restore, is the page identical?

**The idea (story form):** We type values into a form, scroll another page, freeze both, then restore them. We compare the page structure, every form value, and scroll offsets. Any difference is a failure.

**Setup:** One form page and one dynamic page; HTML, form values, and scroll compared after restore.

**Procedure:** 1. Type values and scroll. 2. Capture a "before" snapshot. 3. Freeze and restore both tabs. 4. Capture an "after" snapshot and compare.

**What we measure:** HTML equality, form-value equality, and scroll offset difference (pixels).

**Pass threshold:** HTML equal, forms equal, and scroll within ±2 px — small enough to be invisible to a user.

**How to read a pass:** The visible page state survived the round trip. It does **not** prove that JavaScript heap state or media position survived.

**Real result (latest run):** All comparisons equal, run `20261207-linux-thesis-1`, 2026-12-07.

**Common confusion to avoid:** Restore-side identity attributes are removed before comparison; that is normalization, not lost content.

#### T03 — Right restore mode every time?

**One-line purpose:** Populated pages get overlay; empty pages get full rebuild.

**The idea (story form):** A live page should keep its DOM and only get forms and scroll back. An empty page has nothing to overlay, so it must be rebuilt from the snapshot. We also freeze a tab, click it, and check that values return automatically.

**Setup:** One populated form page and one empty page; Linux PSS.

**Procedure:** 1. Type values on the form page. 2. Freeze and restore both pages. 3. Record which mode was used. 4. Freeze again, activate the tab, and check the typed value.

**What we measure:** Restore mode name and whether auto-restore returned the typed value.

**Pass threshold:** Form page → overlay; empty page → full; activation auto-restores the typed value.

**How to read a pass:** Restore chooses the right path for each page type. It does **not** prove every DOM node was rebuilt in overlay mode.

**Real result (latest run):** Overlay, full, and auto-restore all correct, run `20261207-linux-thesis-1`, 2026-12-07.

**Common confusion to avoid:** "Overlay" means the reloaded page stays; it does not mean the snapshot was skipped.

#### T04 — No duplicated page content?

**One-line purpose:** Did restore accidentally double the UI?

**The idea (story form):** A failed restore can append a second copy of the page. We count elements before and after restore. A ratio near 1 means the page was not duplicated.

**Setup:** Form, dynamic, and heavy fixture pages.

**Procedure:** 1. Count elements and take screenshots. 2. Freeze and restore all three tabs. 3. Count again and compare.

**What we measure:** Element-count ratio, after ÷ before (unitless).

**Pass threshold:** ≤ 1.10 — allows small page-generated nodes, rejects a second copy of the UI.

**How to read a pass:** No visible duplication. It does **not** prove pixel-perfect rendering.

**Real result (latest run):** Maximum ratio 1, run `20261207-linux-thesis-1`, 2026-12-07.

**Common confusion to avoid:** A ratio of 1 is the target; lower is not "better" if content was lost.

#### T05 — How much RAM does one frozen tab free?

**One-line purpose:** Per-tab savings against the 90 % claim.

**The idea (story form):** Each fixture tab gets its own process. When we freeze one tab, that process should disappear. We attribute its earlier memory to that tab and measure how much came back.

**Setup:** 8 heavy fixture tabs, one renderer per tab; Linux PSS.

**Procedure:** 1. Warm up the extension. 2. Open the tabs and wait for memory to settle. 3. Freeze one tab at a time. 4. Find the renderer whose memory fell below 40 % of its earlier value and compute the reclaimed share.

**What we measure:** `saved_process` (percent, Section 3.7.2) and a conservative tree-level share.

**Pass threshold:** Mean ≥ 70 %, percentile 10 ≥ 60 % — margin below the 90 % thesis claim.

**How to read a pass:** The renderer's memory was reclaimed. It does **not** say the whole browser fell by 100 %, because the fixed baseline remains.

**Real result (latest run):** Mean 100 %, p10 100 %, tree-level 66.43 %, run `20261207-linux-thesis-1`, 2026-12-07.

**Common confusion to avoid:** Per-tab 100 % and tree-level 66.43 % are different metrics, not a contradiction.

#### T06 — How much RAM do 50 frozen tabs free?

**One-line purpose:** Whole-browser savings against the 80 % claim.

**The idea (story form):** We measure the whole Chrome tree with 50 heavy tabs open, freeze them all, wait for the extension workers to quiet down, then measure again. The difference is what the user actually gets back.

**Setup:** 50 heavy fixture tabs, each with a realistic touched heap; Linux PSS in the latest run.

**Procedure:** 1. Open 50 tabs. 2. Wait for steady state. 3. Freeze all tabs. 4. Wait at least 40 s for worker memory to settle. 5. Measure steady-state memory.

**What we measure:** `saved_agg` (percent) from the whole-tree formula in Section 3.7.3.

**Pass threshold:** ≥ 50 % — the thesis claim is about 80 % on heavy fixtures.

**How to read a pass:** A real reduction in whole-browser memory. It does **not** apply to light pages, where the fixed baseline dominates.

**Real result (latest run):** 79.61 % of 2797.4 MiB (45.8 MiB/tab), run `20261207-linux-thesis-1`, 2026-12-07. Windows Working Set: 86.07 % of 5650 MiB, run `20261202061405`, 2026-12-02.

**Common confusion to avoid:** PSS and Working Set are different rulers; do not compare the two percentages directly.

#### T07 — Is the extension heavy when idle?

**One-line purpose:** Memory cost just by having it installed.

**The idea (story form):** An extension that saves memory must not waste it while doing nothing. We run the same 10 tabs twice: once with plain Chrome, once with the extension loaded but no freeze used.

**Setup:** 10 medium fixture tabs, 15 s warmup, 30 samples every 2 s; Linux PSS.

**Procedure:** 1. Run a baseline Chrome session. 2. Run an identical session with `dist/` loaded. 3. Compare mean tree memory.

**What we measure:** Idle overhead ratio ρ = memory with extension ÷ baseline memory (unitless).

**Pass threshold:** ρ ≤ 1.10 — at most a 10 % cost for merely being installed.

**How to read a pass:** Idle cost is small. It does **not** measure the benefit of freezing.

**Real result (latest run):** ρ = 1.0001, run `20261207-linux-thesis-1`, 2026-12-07. Windows Working Set: 1.0799, run `20261202061405`.

**Common confusion to avoid:** T07 is about idle cost, not about savings.

#### T08 — Is freeze/restore fast enough?

**One-line purpose:** Near-worst-case latency and long-task budget.

**The idea (story form):** An occasional slow run should not hide behind a fast average. We report p95 (percentile 95): line the runs up fastest to slowest and take the near-slow end. We also check that page rebuilding never blocks the browser for more than 50 ms at a time.

**Setup:** 8 medium fixture tabs; timing and sampled CPU/memory from Linux PSS.

**Procedure:** 1. Warm up the extension. 2. Freeze and restore each tab while sampling. 3. Collect timings and the largest hydration batch time.

**What we measure:** Freeze p95 and restore p95 (milliseconds, ms) and `maxBatchMs` (ms).

**Pass threshold:** Freeze p95 ≤ 2000 ms; restore p95 ≤ 5000 ms; batch ≤ 50 ms.

**How to read a pass:** The near-worst case is acceptable and the main thread is not blocked. It does **not** mean every single run was this fast.

**Real result (latest run):** Freeze p95 19.6 ms, restore p95 147.7 ms, max batch 0 ms, run `20261207-linux-thesis-1`, 2026-12-07. Windows: 13.3 ms / 175.8 ms, run `20261202061405`.

**Common confusion to avoid:** p95 does **not** mean "95 % of the time it is faster than this"; it is the nearest-rank percentile defined in Section 3.7.5.

#### T09 — Is the pipeline deterministic?

**One-line purpose:** Same page → same bytes every time.

**The idea (story form):** We freeze the same page three times. After decompression we remove three runtime-only fields (clock time and two Chrome-generated identifiers) and fingerprint the rest with SHA-256 (a unique digital fingerprint). One distinct fingerprint means the content never changed.

**Setup:** One medium fixture page, three freeze cycles; no external randomness.

**Procedure:** 1. Freeze the page. 2. Read the compressed chunks. 3. Decompress through the extension's own worker. 4. Normalize and hash. 5. Repeat twice more.

**What we measure:** Number of distinct SHA-256 digests (count).

**Pass threshold:** 1 distinct digest; no other field may vary.

**How to read a pass:** Page content is byte-identical across freezes. It does **not** claim the three raw payloads were identical; the three runtime fields differ by design.

**Real result (latest run):** 1 distinct hash, run `20261207-linux-thesis-1`, 2026-12-07.

**Common confusion to avoid:** Excluding `timestamp`, `tabId`, and `heapSnapshotRef` is deliberate and recorded in `varying_fields`.

#### T10 — Does memory leak over time?

**One-line purpose:** 20 cycles; drift must stay near zero.

**The idea (story form):** A system can pass once and still leak slowly. We freeze and restore the same tab 20 times and fit a straight line through the memory readings. The slope says how much memory drifts each cycle.

**Setup:** One medium fixture tab, 20 freeze/restore cycles; Linux PSS.

**Procedure:** 1. Do a warmup cycle. 2. For each cycle, freeze, restore, probe the page, and sample memory. 3. Regress memory on cycle index.

**What we measure:** OLS slope in percent per cycle (%/cycle) from Section 3.7.6, plus the error count.

**Pass threshold:** 0 errors and slope ≤ 1 %/cycle — allows noise, rejects steady growth.

**How to read a pass:** No upward memory drift was detected over 20 cycles. It does **not** prove behavior over thousands of cycles.

**Real result (latest run):** Slope −0.0816 %/cycle, 0 errors, 20/20 cycles, run `20261207-linux-thesis-1`, 2026-12-07.

**Common confusion to avoid:** A negative slope means memory went slightly down; it is not an error.

### 3.8.4 Unit and contract tests (no browser)

Complementing the CDP suite, Bun unit tests assert:

- protocol constants stay in sync across modules;
- hydration batching arithmetic \((\lceil N/100 \rceil)\);
- base64 round-trip through the offscreen relay in a Node VM;
- **absence of ML/probabilistic code** in the source tree.

### 3.8.5 Results at a glance

The table states the bar first, then the measured value. All values below are from run `20261207-linux-thesis-1` (Linux, PSS, 2026-12-07) unless another run is named.

| Claim | Threshold | Measured | Pass/Fail | How to read this row |
|---|---|---|---|---|
| 90 % per-tab reduction | Mean ≥ 70 %, p10 ≥ 60 % | Mean 100 %, p10 100 % (run `20261207-linux-thesis-1`) | PASS | One renderer's memory was fully reclaimed; tree-level delta was 66.43 %. |
| 80 % across 50 tabs | ≥ 50 % | 79.61 % of 2797.4 MiB (run `20261207-linux-thesis-1`) | PASS | Heavy fixtures were needed; light pages gave 47.01 % in run `20261125-072419`. |
| Lossless restore | HTML/forms equal; scroll ±2 px; mode correct | All equal, max UI ratio 1 (run `20261207-linux-thesis-1`) | PASS | Visible state survived; JavaScript heap state did not. |
| Deterministic, no AI | 1 SHA-256; slope ≤ 1 %/cycle | 1 hash; −0.0816 %/cycle (run `20261207-linux-thesis-1`) | PASS | Same content in, same bytes out; no upward drift over 20 cycles. |
| Usable latency / idle cost | Freeze p95 ≤ 2000 ms; restore p95 ≤ 5000 ms; ρ ≤ 1.10 | 19.6 ms / 147.7 ms; ρ = 1.0001 (run `20261207-linux-thesis-1`) | PASS | Near-worst case is small; idle cost is about zero. |
| Freeze reliability | ≥ 95 % of eligible tabs | 100 % (50/50) (run `20261207-linux-thesis-1`) | PASS | Freeze worked on every eligible tab in this run. |

**Limits that belong next to these claims:**

- The saved blueprint excludes JavaScript heap state, media position, and cross-origin frames.
- Restore needs the page to reload; it depends on the network.
- PSS (Linux) and Working Set (Windows) are different rulers; percentages from different operating systems are not comparable.
- Light pages cannot reach 80 % tree-level saving because the fixed browser baseline dominates.
- Snapshots stay on local disk; there is no server copy and no age-based deletion.

### 3.8.6 Recorded results and infographics

The figures below convert the recorded JSON evidence into thesis visuals. Values come from the merged Linux run `20261207-linux-thesis-1` (T01–T10), the Windows run `20261202061405`, and the standalone benchmark `20261206233121`. Means are plain arithmetic means over the three benchmark trials; no weighting or interpolation is applied.

**Figure 3.5** summarizes the ten-test matrix. Every tile carries the measured key value that was compared with its threshold.

```svg
<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 720 430" font-family="Segoe UI, Helvetica, Arial, sans-serif">
  <rect width="720" height="430" fill="#fafbfc"/>
  <text x="360" y="28" text-anchor="middle" font-size="16" font-weight="700" fill="#1a1a2e">Figure 3.5 — Verification matrix at a glance (run 20261207-linux-thesis-1, Linux PSS)</text>

  <g font-size="9" fill="#1a1a2e">
    <!-- row 1 -->
    <rect x="16" y="55" width="128" height="108" rx="8" fill="#e8f5e9" stroke="#2e7d32"/>
    <text x="80" y="76" text-anchor="middle" font-size="11" font-weight="700">T01 FREEZE</text>
    <text x="80" y="100" text-anchor="middle" font-size="10" fill="#2e7d32" font-weight="700">PASS</text>
    <text x="80" y="124" text-anchor="middle">50 / 50 tabs</text>
    <text x="80" y="142" text-anchor="middle">success 100%</text>

    <rect x="156" y="55" width="128" height="108" rx="8" fill="#e8f5e9" stroke="#2e7d32"/>
    <text x="220" y="76" text-anchor="middle" font-size="11" font-weight="700">T02 FIDELITY</text>
    <text x="220" y="100" text-anchor="middle" font-size="10" fill="#2e7d32" font-weight="700">PASS</text>
    <text x="220" y="124" text-anchor="middle">HTML / forms /</text>
    <text x="220" y="142" text-anchor="middle">scroll equal</text>

    <rect x="296" y="55" width="128" height="108" rx="8" fill="#e8f5e9" stroke="#2e7d32"/>
    <text x="360" y="76" text-anchor="middle" font-size="11" font-weight="700">T03 MODES</text>
    <text x="360" y="100" text-anchor="middle" font-size="10" fill="#2e7d32" font-weight="700">PASS</text>
    <text x="360" y="124" text-anchor="middle">overlay / full /</text>
    <text x="360" y="142" text-anchor="middle">auto-restore</text>

    <rect x="436" y="55" width="128" height="108" rx="8" fill="#e8f5e9" stroke="#2e7d32"/>
    <text x="500" y="76" text-anchor="middle" font-size="11" font-weight="700">T04 DUPLICATION</text>
    <text x="500" y="100" text-anchor="middle" font-size="10" fill="#2e7d32" font-weight="700">PASS</text>
    <text x="500" y="124" text-anchor="middle">element ratio</text>
    <text x="500" y="142" text-anchor="middle">1.0 (limit 1.10)</text>

    <rect x="576" y="55" width="128" height="108" rx="8" fill="#e8f5e9" stroke="#2e7d32"/>
    <text x="640" y="76" text-anchor="middle" font-size="11" font-weight="700">T05 PER TAB</text>
    <text x="640" y="100" text-anchor="middle" font-size="10" fill="#2e7d32" font-weight="700">PASS</text>
    <text x="640" y="124" text-anchor="middle">100% per renderer</text>
    <text x="640" y="142" text-anchor="middle">tree 66.43%</text>

    <!-- row 2 -->
    <rect x="16" y="177" width="128" height="108" rx="8" fill="#e8f5e9" stroke="#2e7d32"/>
    <text x="80" y="198" text-anchor="middle" font-size="11" font-weight="700">T06 AGGREGATE</text>
    <text x="80" y="222" text-anchor="middle" font-size="10" fill="#2e7d32" font-weight="700">PASS</text>
    <text x="80" y="246" text-anchor="middle">79.61% of 2797 MiB</text>
    <text x="80" y="264" text-anchor="middle">45.8 MiB / tab</text>

    <rect x="156" y="177" width="128" height="108" rx="8" fill="#e8f5e9" stroke="#2e7d32"/>
    <text x="220" y="198" text-anchor="middle" font-size="11" font-weight="700">T07 IDLE COST</text>
    <text x="220" y="222" text-anchor="middle" font-size="10" fill="#2e7d32" font-weight="700">PASS</text>
    <text x="220" y="246" text-anchor="middle">rho = 1.0001</text>
    <text x="220" y="264" text-anchor="middle">limit 1.10</text>

    <rect x="296" y="177" width="128" height="108" rx="8" fill="#e8f5e9" stroke="#2e7d32"/>
    <text x="360" y="198" text-anchor="middle" font-size="11" font-weight="700">T08 LATENCY</text>
    <text x="360" y="222" text-anchor="middle" font-size="10" fill="#2e7d32" font-weight="700">PASS</text>
    <text x="360" y="246" text-anchor="middle">freeze p95 19.6 ms</text>
    <text x="360" y="264" text-anchor="middle">restore p95 147.7 ms</text>

    <rect x="436" y="177" width="128" height="108" rx="8" fill="#e8f5e9" stroke="#2e7d32"/>
    <text x="500" y="198" text-anchor="middle" font-size="11" font-weight="700">T09 DETERMINISM</text>
    <text x="500" y="222" text-anchor="middle" font-size="10" fill="#2e7d32" font-weight="700">PASS</text>
    <text x="500" y="246" text-anchor="middle">1 distinct SHA-256</text>
    <text x="500" y="264" text-anchor="middle">3 frozen runs</text>

    <rect x="576" y="177" width="128" height="108" rx="8" fill="#e8f5e9" stroke="#2e7d32"/>
    <text x="640" y="198" text-anchor="middle" font-size="11" font-weight="700">T10 STRESS</text>
    <text x="640" y="222" text-anchor="middle" font-size="10" fill="#2e7d32" font-weight="700">PASS</text>
    <text x="640" y="246" text-anchor="middle">slope -0.0816%</text>
    <text x="640" y="264" text-anchor="middle">per cycle, 0 errors</text>
  </g>

  <rect x="16" y="310" width="688" height="96" rx="8" fill="#e3f2fd" stroke="#1565c0"/>
  <text x="360" y="336" text-anchor="middle" font-size="12" font-weight="600" fill="#0d47a1">Thesis claims evidenced by this run</text>
  <text x="360" y="360" text-anchor="middle" font-size="11">90% per tab  →  T05 = 100% renderer reclaimed (tree-level delta recorded separately)</text>
  <text x="360" y="382" text-anchor="middle" font-size="11">80% aggregate  →  T06 = 79.61% of whole-tree PSS in steady state</text>
  <text x="360" y="400" text-anchor="middle" font-size="10" fill="#555">Lossless  →  T02–T04; Deterministic  →  T09–T10; Usable  →  T07–T08</text>
</svg>
```

**Figure 3.6** turns the standalone benchmark into a plain-browser vs. extension-browser comparison. The idle panel shows the cost of merely loading the extension; the freeze panel shows the memory actually reclaimed.

```svg
<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 720 430" font-family="Segoe UI, Helvetica, Arial, sans-serif">
  <rect width="720" height="430" fill="#fafbfc"/>
  <text x="360" y="28" text-anchor="middle" font-size="16" font-weight="700" fill="#1a1a2e">Figure 3.6 — Plain Chrome vs. extension (50 tabs, 3 trials, Linux PSS)</text>

  <!-- idle panel -->
  <rect x="20" y="50" width="335" height="330" rx="8" fill="#ffffff" stroke="#90caf9"/>
  <text x="187" y="76" text-anchor="middle" font-size="13" font-weight="700" fill="#0d47a1">Idle overhead (no freeze)</text>
  <text x="40" y="106" font-size="10" fill="#444">Plain Chrome</text>
  <rect x="40" y="114" width="252" height="24" fill="#90caf9"/>
  <text x="300" y="131" font-size="10" fill="#1a1a2e">2517.9 MiB</text>
  <text x="40" y="162" font-size="10" fill="#444">With extension</text>
  <rect x="40" y="170" width="257" height="24" fill="#42a5f5"/>
  <text x="305" y="187" font-size="10" fill="#1a1a2e">2569.7 MiB</text>
  <text x="40" y="220" font-size="11" font-weight="600" fill="#0d47a1">Mean ratio rho = 1.0208</text>
  <text x="40" y="242" font-size="10" fill="#555">(1.0172 + 1.0437 + 1.0016) / 3</text>
  <text x="40" y="262" font-size="10" fill="#555">overhead about 2%; threshold 1.10</text>
  <rect x="40" y="290" width="295" height="66" rx="6" fill="#e8f5e9" stroke="#2e7d32"/>
  <text x="187" y="312" text-anchor="middle" font-size="10" fill="#1b5e20">Per-trial ratios</text>
  <text x="187" y="332" text-anchor="middle" font-size="11" font-weight="600" fill="#1b5e20">1.0172 · 1.0437 · 1.0016</text>
  <text x="187" y="349" text-anchor="middle" font-size="10" fill="#555">mean = 1.0208</text>

  <!-- freeze panel -->
  <rect x="365" y="50" width="335" height="330" rx="8" fill="#ffffff" stroke="#a5d6a7"/>
  <text x="532" y="76" text-anchor="middle" font-size="13" font-weight="700" fill="#1b5e20">Freeze benefit (tabs frozen)</text>
  <text x="385" y="106" font-size="10" fill="#444">Plain live tabs</text>
  <rect x="385" y="114" width="252" height="24" fill="#ef9a9a"/>
  <text x="645" y="131" font-size="10" fill="#1a1a2e">2517.9 MiB</text>
  <text x="385" y="162" font-size="10" fill="#444">Extension frozen</text>
  <rect x="385" y="170" width="51" height="24" fill="#66bb6a"/>
  <text x="444" y="187" font-size="10" fill="#1a1a2e">513.8 MiB</text>
  <text x="385" y="220" font-size="11" font-weight="600" fill="#1b5e20">Mean saving vs plain = 79.6%</text>
  <text x="385" y="242" font-size="10" fill="#555">(79.2 + 79.3 + 80.3) / 3</text>
  <text x="385" y="262" font-size="10" fill="#555">(2517.9 - 513.8) / 2517.9 = 79.6%</text>
  <rect x="385" y="290" width="295" height="66" rx="6" fill="#e8f5e9" stroke="#2e7d32"/>
  <text x="532" y="312" text-anchor="middle" font-size="10" fill="#1b5e20">Mean latency (nearest-rank p95 per trial)</text>
  <text x="532" y="332" text-anchor="middle" font-size="11" font-weight="600" fill="#1b5e20">freeze 121.0 ms · restore 237.8 ms</text>
  <text x="532" y="349" text-anchor="middle" font-size="10" fill="#555">budget: 2000 ms / 5000 ms</text>

  <text x="360" y="404" text-anchor="middle" font-size="10" fill="#555">Bars are proportional to mean MiB. Raw evidence: results/benchmark/20261206233121/</text>
</svg>
```

**Table 3.1 — Mean calculation sheet.** Each mean is the arithmetic average of the three recorded trials; the last row derives the saving from the two mean masses, which reproduces the mean of the three per-trial percentages.

| Quantity | Trial 1 | Trial 2 | Trial 3 | Mean calculation | Mean |
|---|---:|---:|---:|---|---:|
| Plain live memory (MiB) | 2487.2 | 2487.5 | 2579.1 | (2487.2 + 2487.5 + 2579.1) / 3 | **2517.9** |
| Extension idle memory (MiB) | 2529.9 | 2596.1 | 2583.1 | (2529.9 + 2596.1 + 2583.1) / 3 | **2569.7** |
| Idle overhead ratio | 1.0172 | 1.0437 | 1.0016 | (1.0172 + 1.0437 + 1.0016) / 3 | **1.0208** |
| Extension frozen memory (MiB) | 518.0 | 515.5 | 507.9 | (518.0 + 515.5 + 507.9) / 3 | **513.8** |
| Saving vs plain (%) | 79.2 | 79.3 | 80.3 | (79.2 + 79.3 + 80.3) / 3 | **79.6** |
| Derived from means (%) | — | — | — | (2517.9 − 513.8) / 2517.9 | **79.6** |
| Freeze p95 (ms) | 143.0 | 160.3 | 59.8 | (143.0 + 160.3 + 59.8) / 3 | **121.0** |
| Restore p95 (ms) | 236.4 | 239.5 | 237.6 | (236.4 + 239.5 + 237.6) / 3 | **237.8** |

**Figure 3.7** keeps the two operating systems visually separate. Working Set counts shared pages in every process, so Windows percentages are systematically larger than Linux PSS percentages; the numbers are evidence for each platform independently, not for a cross-platform comparison.

```svg
<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 720 300" font-family="Segoe UI, Helvetica, Arial, sans-serif">
  <rect width="720" height="300" fill="#fafbfc"/>
  <text x="360" y="28" text-anchor="middle" font-size="16" font-weight="700" fill="#1a1a2e">Figure 3.7 — Same claim, two memory metrics: do not compare across OS</text>

  <rect x="30" y="55" width="300" height="180" rx="8" fill="#e3f2fd" stroke="#1565c0"/>
  <text x="180" y="82" text-anchor="middle" font-size="13" font-weight="700" fill="#0d47a1">Linux — PSS</text>
  <text x="180" y="112" text-anchor="middle" font-size="11">proportional set size</text>
  <text x="180" y="146" text-anchor="middle" font-size="12" font-weight="600">T06 aggregate 79.61%</text>
  <text x="180" y="172" text-anchor="middle" font-size="11">2797 MiB before → 570 MiB after</text>
  <text x="180" y="198" text-anchor="middle" font-size="11">T07 idle ratio 1.0001</text>
  <text x="180" y="220" text-anchor="middle" font-size="10" fill="#555">run 20261207-linux-thesis-1</text>

  <rect x="390" y="55" width="300" height="180" rx="8" fill="#fff3e0" stroke="#ef6c00"/>
  <text x="540" y="82" text-anchor="middle" font-size="13" font-weight="700" fill="#e65100">Windows — Working Set (RSS)</text>
  <text x="540" y="112" text-anchor="middle" font-size="11">PowerShell/CIM over the Chrome tree</text>
  <text x="540" y="146" text-anchor="middle" font-size="12" font-weight="600">T06 aggregate 86.07%</text>
  <text x="540" y="172" text-anchor="middle" font-size="11">5650 MiB before → 787 MiB after</text>
  <text x="540" y="198" text-anchor="middle" font-size="11">T07 idle ratio 1.0799</text>
  <text x="540" y="220" text-anchor="middle" font-size="10" fill="#555">run 20261202061405</text>

  <rect x="30" y="250" width="660" height="34" rx="6" fill="#ffebee" stroke="#c62828"/>
  <text x="360" y="272" text-anchor="middle" font-size="11" font-weight="600" fill="#b71c1c">Shared pages are counted in every Windows process; PSS apportions them. Report each OS separately.</text>
</svg>
```

---

## 3.9 Development Methodology

### 3.9.1 Toolchain

| Concern | Choice |
|---|---|
| Language | TypeScript / ES2022+ |
| Extension platform | Chrome Manifest V3 (service worker, offscreen, content scripts) [4] |
| Build | Vite (+ extension bundling) |
| Runtime for tools/tests | Bun |
| Compression | zstd compiled to WASM via Emscripten [7] |
| Storage | IndexedDB via a thin key-value wrapper [5] |
| CI | GitHub Actions (Ubuntu + Windows): unit tests, typecheck, build |

### 3.9.2 Iterative verification loop

Development followed a measure–fix–remeasure cycle: each algorithmic change was validated by contract tests, then by the recorded T01–T10 suite. Failures were kept in the results archive as part of the experimental record (e.g. early T05/T06 fixture-weight issues, restore-mode bugs on framework pages, tab-id replacement across discard).

### 3.9.3 Fourteen-week roadmap (as executed)

| Weeks | Focus | Primary artifacts |
|---|---|---|
| 1–3 | State capture engine | Content injection, BFS flattening, form extraction |
| 4–6 | Lossless compression stage | WASM zstd bindings, Worker bridge, IndexedDB chunks |
| 7–10 | Lazy restoration module | Chunked decode, overlay vs full mode, idle batching |
| 11–12 | Heap proxy & integration | `createLazyHeap`, teardown hooks, auto-restore |
| 13–14 | Profiling & writing | T01–T10 harness, recorded runs, thesis write-up |

---

## 3.10 Summary of Chapter 3

The proposed system is a deterministic MV3 extension that (1) flattens the DOM via BFS into a dense, parent-before-child descriptor array, (2) canonicalizes and losslessly compresses the snapshot with fixed-level zstd under a key-sorted serialization, (3) persists fixed-size chunks in IndexedDB and terminates the renderer to reclaim process memory, and (4) restores state through either a minimal overlay (forms + scroll) or a 100-node-per-idle-frame hydration schedule bounded by a 50 ms long-task budget.

The mathematical model separates the non-shrinking browser baseline from per-renderer memory, yielding closed-form expressions for per-tab and aggregate savings, nearest-rank p95 latency bounds, and an ordinary-least-squares leak slope—exactly the quantities measured by the recorded verification suite. The recorded verification suite measures exactly these quantities; its design is specified in Section 3.8.

---

## Appendix — map to source

| Topic | Where to look |
|---|---|
| Why the system exists and what it excludes | `docs/chapter2-chapter3-thesis.md`, Chapter 2 |
| Freeze/restore orchestration | `src/background/background.ts` |
| Page capture and message handling | `src/content/content.ts` |
| Snapshot compression relay | `public/offscreen.js`, `src/workers/compression.bridge.ts` |
| zstd worker | `public/compression-worker.js`, `public/zstd/` |
| Chunk storage | `src/storage/indexeddb.ts` |
| Batched restore | `src/restoration/restoration.ts` |
| Verification harness and thresholds | `tools/thesis-verify/verify.ts` |
| Plain-browser vs. extension benchmark | `tools/thesis-verify/bench.ts` |
| Generated figures | `tools/thesis-verify/figures.ts` |
| Recorded runs, reports, and index | `results/verification/`, `results/benchmark/` |

---

# REFERENCES

[1] Google Chrome Developers, “Site Isolation — Chrome’s process model,” *Chrome Security Documentation*, accessed 2026. [Online]. Available: https://chromium.googlesource.com/chromium/src/+/main/docs/security/site-isolation.md

[2] Google Chrome Developers, “Memory Saver and tab discarding,” *Chrome Platform Status / Documentation*, accessed 2026.

[3] Mozilla Foundation, “Tab unloading and session restore,” *Firefox Developer Documentation*, accessed 2026.

[4] Google Chrome Developers, “Manifest V3 — Service workers, offscreen documents, and messaging,” *Chrome Extension Documentation*, accessed 2026. [Online]. Available: https://developer.chrome.com/docs/extensions

[5] Mozilla Developer Network, “IndexedDB API,” *MDN Web Docs*, accessed 2026. [Online]. Available: https://developer.mozilla.org/en-US/docs/Web/API/IndexedDB_API

[6] WHATWG, “HTML Living Standard — Form control elements,” accessed 2026. [Online]. Available: https://html.spec.whatwg.org/

[7] Y. Collet, “Zstandard — Real-time data compression algorithm,” *Facebook/Meta & zstd project*, accessed 2026. [Online]. Available: https://facebook.github.io/zstd/

[8] WHATWG / W3C, “requestIdleCallback — Cooperative scheduling of main thread work,” *W3C RequestIdleCallback Specification*, accessed 2026.

[9] NIST, “FIPS PUB 180-4: Secure Hash Standard (SHA-256),” National Institute of Standards and Technology, 2015.

[10] Linux kernel documentation, “PSS and smaps_rollup — Proportional set size,” *Documentation/filesystems/proc.rst*, accessed 2026.

[11] R. RenderHam, “lossless-tab-optimization-thesis” (prototype source repository), GitHub, 2026. [Online]. Available: https://github.com/RenderHam/lossless-tab-optimization-thesis

[12] University of Antique, College of Computing and Information Sciences, *Undergraduate Thesis Manual / Format Guidelines*, Antique, Philippines (apply local edition as required by the college).

---

*End of Chapters 2–3 draft.*

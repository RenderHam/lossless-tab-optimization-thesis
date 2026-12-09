# CHAPTER 2
# REVIEW OF RELATED LITERATURE AND STUDIES

> **TL;DR — read this first**
>
> - **Problem:** An idle browser tab can hold tens of megabytes of memory even when nobody is using it.
> - **Goal:** Give that memory back **without** losing the page, typed form values, or scroll position.
> - **Method:** Save a small blueprint of the page (freeze), compress it, let the browser close the tab's process, and rebuild the visible state only when the tab is opened again.
> - **Headline result:** On Linux, 50 heavy tabs went from 2779.9 MiB to 553.9 MiB after freezing — **80.07 %** of whole-browser memory reclaimed (run `20261208-linux-baseline-1`, 2026-12-08).
> - **Headline result (Windows):** The same 50-tab workload went from 5342.2 MiB to 771.2 MiB — **85.56 %** reclaimed by Working Set (run `20261208072554-windows`, 2026-12-08; the two operating systems use different memory metrics and are not compared with each other).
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
| **Mean** | The average of all runs; in symbols, $\bar{x} = \frac{1}{n}\sum_i x_i$. |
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

Let $B_{\text{fixed}}$ denote this non-shrinking baseline and $M_i$ the resident memory of renderer $i$. The whole-tree memory of $n$ open tabs is

$$
M_{\text{tree}} = B_{\text{fixed}} + \sum_{i=1}^{n} M_i .
$$

Any technique that reclaims tab memory must terminate or suspend the renderer; it cannot shrink the baseline. This observation motivates the two metrics used throughout the thesis: **per-tab reclamation**, which attributes memory to one renderer, and **aggregate reclamation**, which measures the whole tree and is therefore bounded by $n\bar{M}/(B_{\text{fixed}} + n\bar{M})$ even when every renderer is removed. Chapter 3 formalizes both expressions.

**Related work — reducing memory from inside the engine.** Kirisame et al. [15] treat the problem as a heap-limit question: their MemBalancer prototype adjusts V8's heap limits using a model of allocation behavior, reducing average memory use on real websites by about 16 % while keeping garbage-collection time constant. That line of work shrinks what the JavaScript heap may hold *while the page stays alive*; it does not terminate the renderer, and it preserves no session state. This thesis is complementary and orthogonal: it terminates the renderer entirely and preserves the user-visible state (DOM, forms, scroll) outside the process. The two approaches could in principle coexist — a leaner heap lowers $M_i$, while snapshots let $M_i$ drop to zero when a tab is discarded.

### 2.1.1 Memory accounting on Linux and Windows

Linux exposes proportional set size (PSS), which apportions shared pages across the processes that map them [10]. Windows does not expose an equivalent value through the standard process API; the closest practical metric is the Working Set (RSS) of each process. Working Set counts shared pages in every process, so it is systematically larger than PSS for a multi-process browser. The study therefore records the metric explicitly in every run and does not compare Linux numbers with Windows numbers [11].

---

## 2.2 Native Tab-Unloading and Memory-Saver Features

Chromium's Memory Saver and Mozilla's tab unloading reclaim memory by discarding inactive tabs [2], [3]. A discarded tab keeps its URL and navigation history but loses its live document: the DOM identity, unsubmitted form values, JavaScript heap, and scroll offset are destroyed. The browser reloads the page when the user returns, but the session is not restored to its previous interactive state; the user must re-enter data [3].

This trade-off is acceptable for read-only browsing but not for tasks where form input or in-page state is valuable. The thesis problem is therefore not "how to free renderer memory" — browsers already do that — but **how to free the same memory while preserving the user-visible state that native discarding destroys**.

**Related work — third-party discarding extensions.** The same trade-off appears in the extension ecosystem. *Auto Tab Discard* [19] automates Chrome's own `chrome.tabs.discard` for inactive tabs — it reclaims memory through the native API but, like the native path, keeps no snapshot, so forms and scroll are lost on reload. *The Great Suspender* [20], one of the most widely used suspenders, instead replaced the page's contents with a placeholder and rebuilt the tab on click; this DOM-replacement approach was withdrawn from the Chrome Web Store in 2021 after a compromised update served modified code. Both precedents frame this thesis's gap: discard-based extensions inherit native discard's state loss, while replacement-based ones do not preserve the live document either — and a snapshot that leaves the browser (or is served by remote code) creates the trust problem that a local, byte-auditable blueprint avoids. Test T11 (Chapter 4) measures the native path directly and shows that whatever Chrome brings back on its own is Chrome's own timing-dependent behavior, not a contract: discarding within half a second of typing restored nothing, while discarding after a 10-second hidden dwell restored all typed values — including the password field. A freeze under test restores by design, and never had the sensitive values to restore.

| Approach | Memory reclaimed | Live DOM | Forms / scroll | Deterministic |
|---|---|---|---|---|
| Browser session restore [3] | On restart | No | No | n/a |
| Chrome Memory Saver [2] | Yes, on inactivity | No | No | Browser-managed |
| Firefox Tab Unloading [3] | Yes, on inactivity | No | No | Browser-managed |
| Auto Tab Discard [19] | Yes, via `chrome.tabs.discard` | No | No | Browser-managed |
| The Great Suspender [20] | Yes, page replaced by placeholder | Rebuilt on click | No | Browser-managed |
| **This prototype** | Yes, via `tabs.discard` | Serialized snapshot | Yes | Yes |

---

## 2.3 Preservation of User-Visible Session State

Browser session restore records the tab URLs and navigation history so a browser restart can reopen pages [3]. It does not serialize the live document. Web standards define form controls and their value semantics [6], which makes form values a well-defined serialization target, but no standard browser API exposes a portable "live DOM plus form plus scroll" snapshot that can be reapplied after the renderer dies.

**Related work — why the state is worth keeping.** Chang et al. [14] interviewed 10 information workers, observed their open tabs over two weeks, and surveyed 103 participants; they found that people keep tabs open precisely to preserve unfinished work and context, at real interaction and attention cost. That finding is the user-side motivation for this chapter's target: the state native discarding destroys — unsubmitted form values, scroll position, the visible structure — is exactly what users were keeping the tab open to protect. Serialization must therefore be judged against what a returning user notices, which is why the preservation target below is defined in terms of the visible document rather than the process that renders it.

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
- **nearest-rank p95**, defined as $t_{(\lceil 0.95n\rceil)}$ over sorted latencies, avoiding interpolation;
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

**What "lossless" means here (and what it does not).** The word is scoped to one payload: the snapshot that capture actually produces — the element tree, form values, and scroll offsets. That payload survives compression and storage byte-for-byte; decompressing it reproduces the exact bytes the compressor received (Section 3.5.2, tests T02 and T12). Everything outside the payload is outside the promise: the JavaScript heap, media position, cross-origin frames, and password/credit-card fields are never captured (Sections 3.1.2 and 3.4.2), so nothing claims to restore them. One capture-side limit is explicit rather than silent: text longer than `MAX_TEXT_PER_NODE` (64 KiB) per element is capped and flagged at capture (Section 3.2.4) — within that documented bound, what was captured is what comes back.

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

### 3.1.3 Lifecycle of a snapshot (the capture story, end to end)

One snapshot travels a fixed path from the moment a tab goes quiet to the
moment its contents are back on screen. The stages in the table above are the
machinery; this is the story they tell, in order — the same sequence every
time, with no branches chosen at runtime.

1. **Waiting for idle.** A tab becomes *eligible* only when every named
   condition in Section 3.2.3 holds: not active, not pinned, not audible, not
   already discarded, not a browser-internal page, and untouched for at least
   15 minutes. Two deterministic triggers fire the check — Chrome's idle state
   change and a 5-minute alarm fallback. Nothing predicts, learns, or scores;
   the policy is a fixed list of conditions.
2. **Capture (inside the page).** The background worker asks the tab's
   content script to walk the live DOM breadth-first into a flat, ordered
   descriptor list, read the values of form controls, and record the scroll
   offset (Section 3.4). Password and credit-card fields are skipped *at
   capture* — `isSensitiveField` returns true, so their values never enter
   the snapshot at all (Section 3.4.2).
3. **Compress and verify.** The blueprint is serialized canonically
   (`stableStringify`, Section 3.5.1), compressed with zstd at level 3, and
   immediately decompressed once to confirm the bytes come back identical
   before anything is trusted (Section 3.5.2).
4. **Store.** The verified bytes are split into 64 KiB chunks and written to
   local IndexedDB under the tab's key (Sections 3.3.3 and 3.5.3). There is no
   server copy: the snapshot lives only on this device.
5. **Terminate.** The extension asks Chrome to discard the tab. The renderer
   process exits and the operating system reclaims its memory — the step that
   actually saves RAM (Section 3.6.1). The snapshot now waits, consuming
   nothing but disk space.
6. **Restore on return.** When the user opens the tab again, Chrome reloads
   the page from the network; the extension reads the chunks back, decompresses
   them (Section 3.6.2), and puts forms and scroll onto the reloaded document
   — the overlay path for populated pages, bounded batched hydration for empty
   ones (Sections 3.6.3–3.6.6).
7. **Consume and clean up.** After a successful restore the snapshot is
   **deleted** (`deleteTabSnapshot` in `background.ts`), so a later discard can
   never resurrect stale state. The next freeze of the same tab starts the
   lifecycle again from step 1 with a fresh capture.

Failures never skip steps: if capture, compression, storage, or restore
reports an error, the tab is left as it was and the failure is recorded by the
harness (Chapter 4) rather than papered over. The only thing the lifecycle
never touches is what it was told not to store — the JavaScript heap, media
position, cross-origin frames, and sensitive form fields (Sections 3.1.2 and
3.4.2).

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

![Figure 3.1 — Lossless Tab Optimization: system architecture](figures/figure3-1.svg)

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

**Property (I1) — parents always precede children.** *For every non-root descriptor, `parentId < id`.*

*Proof sketch.* Nodes are assigned `id` in BFS dequeue order. A parent is always dequeued before any of its children are enqueued; therefore the parent’s id is strictly smaller than every descendant id. ∎

*In plain terms:* the saved array is already in the order restoration needs — a parent is always found earlier in the array than its children, so restore is one straight pass with no recursion and no looking ahead.

Consequence: restoration may process `domTree[0..N)` in array order, looking up parents only in a single `Map<id, Node>` already populated by earlier indices—**no recursion, no forward references, no second pass**.

**Figure 3.2** illustrates BFS flattening of a simple document into the descriptor array.

![Figure 3.2 — BFS DOM flattening and parent-before-child invariant](figures/figure3-2.svg)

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

**Complexity.** Let $N$ be the number of visited nodes and $A$ the total attribute count. Each node is enqueued and dequeued at most once; attributes are read once per element. Time $O(N + A)$; auxiliary space $O(N)$ for the output plus $O(W)$ for the BFS frontier (max width $W$).

**Property (D1) — deterministic capture.** *For a fixed DOM and fixed rules, `captureDOMTree` emits the same sequence of descriptors on every execution.*

*Proof.* The queue processes children in left-to-right document order; all reductions (whitespace drop, comment drop, skip-tags, leaf fast-path, text cap) are pure predicates on node content; no clock, RNG, or hash-map iteration order affects emission. ∎

*In plain terms:* running capture twice on the same page produces the same list of elements, which is the first step toward the byte-identical snapshots that T09 checks.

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

**Cost.** $O(F)$ for $F$ form controls, plus one attribute lookup per control.

### 3.4.3 Snapshot assembly

`captureTabState` combines URL, title, wall-clock timestamp, scroll offsets $(scrollX, scrollY)$, the flat tree, form values, form node ids, and the storage prefix into a `SerializedTabState`. Live resources (WebSockets, timers, media playback) are intentionally excluded and documented as out of scope.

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

**Property (D2) — canonical serialization.** *If $S_1$ and $S_2$ are semantically equal as JSON values (same structure, same leaf values), then `stableStringify(S₁) = stableStringify(S₂)` as strings, hence identical UTF-8 byte sequences.*

*Proof.* By structural induction: primitives map to the same JSON literals; arrays map element-wise; objects map over the sorted key set with equal values. Sorting removes dependence on insertion order. ∎

*In plain terms:* two pages with the same content always serialize to the exact same text, no matter in what order their scripts built the objects — this is what makes the saved bytes reproducible.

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

**Decompression is the exact reverse of the pipeline.** Every forward step has one inverse, and the inverses are applied in the opposite order:

```
C (stored chunks)                 // reverse step 6: rejoin chunks in index order
  → ZSTD_decompress(C)            // reverse step 5: zstd frame → bytes R [7], [18]
  → decodeUtf8(R)                 // reverse step 4: UTF-8 → canonical JSON text
  → JSON.parse(text)              // reverse step 3: text → value S′
  → compare with snapshot S       // S′ must equal S (T02, T12)
```

zstd's format is specified in IETF RFC 8878 [18]: a frame carries a header with the content size, one or more blocks, and an optional checksum, so the decompressor can verify it is reading what the compressor wrote. Losslessness means $S' = S$ exactly — not "close enough": the decompressed bytes are hashed (SHA-256 [9]) and compared with the hash of the bytes the compressor received. One boundary case deserves its own test: `public/compression-worker.js` allocates the output buffer from `ZSTD_getFrameContentSize`, and only when a frame does not declare its content size (−1) does it assume a fixed 4 MiB buffer — a frame whose real output exceeds that assumption would make `ZSTD_decompress` fail loudly rather than silently truncate. Frames written by this pipeline always declare their size, so a snapshot of any size decomposes into an exactly sized buffer; test **T12** (Chapter 4, Section 4.3.2) proves it with a generated fixture whose raw snapshot exceeds 4 MiB (4,909,795 bytes in the recorded run), asserting byte-identical SHA-256 round trips for every fixture, including that one.

**Property (T-det) — byte-identical output.** *For a fixed page state $S$ and fixed constants (level 3, key sort, UTF-8, chunk size), the compressed byte string $C = \mathrm{ZSTD}_3(\mathrm{UTF8}(\mathrm{stableStringify}(S)))$ is identical across executions.*

*Proof.* By (D2) the pre-image of the codec is a unique canonical string; UTF-8 encoding of a string is unique; zstd at a fixed level is a deterministic function of input bytes; chunk slicing is a pure function of $C$. ∎

*In plain terms:* the same page always compresses to the same bytes — no timestamps, no randomness, no hidden state — which is exactly what test T09 (Section 3.8) measures.

This property is empirically tested by T09 (Section 3.8): three freezes of the same page must yield one distinct SHA-256 after decompression, excluding only the three runtime-only fields `timestamp`, `tabId`, and `heapSnapshotRef`.

### 3.5.3 Base64 hop and chunked store

Because extension messaging is JSON-serialized, `Uint8Array` values would arrive as objects of the form `{"0":12,"1":45,…}`. All binary crossing `runtime.sendMessage` is therefore base64-encoded. The encoder processes input in 32 KiB windows through `String.fromCharCode` to stay within engine argument limits.

**Chunking.** For compressed length $C$:

$$
n_{\text{chunks}} = \left\lceil \frac{C}{65536} \right\rceil \quad (C > 0), \qquad n_{\text{chunks}} = 1 \text{ if } C = 0
$$

`joinChunks` concatenates in index order into a single `Uint8Array` of length $C$ (total work $O(C)$).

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

Decompression is timed on every restore: the harness records `decompressMs`
(the `ZSTD_decompress` call alone) next to the total restore time, so the cost
of the reverse operation is visible rather than folded into a single number.
The inverse in step 3 is the exact reverse of the pipeline in Section 3.5.2 —
chunk rejoin, zstd frame decode per RFC 8878 [18], UTF-8 decode, `JSON.parse`
— and the round trip must return byte-identical input (SHA-256 [9]), including
snapshots larger than 4 MiB. Measured decompression metrics and the >4 MiB
boundary test are reported in Chapter 4, Section 4.3.2 (test T12).

### 3.6.3 Restore mode selection

```
hasLiveDom ⇔ readyState ≠ "loading" ∧ |body.children| > 0

if hasLiveDom:  overlayRestore(state)     // normal path after network reload
else:           hydrateDOM(state, documentElement)
```

**Overlay mode** applies only form values (twice) and `window.scrollTo`. Rebuilding a live, framework-initialized DOM would duplicate UI and break framework-owned references—a defect observed and fixed during development on video-site fixtures.

**Full hydration** rebuilds the DOM from the descriptor array in bounded batches (Section 3.6.4).

**Figure 3.3** contrasts the two restore paths.

![Figure 3.3 — Restore mode selection: overlay vs. full hydration](figures/figure3-3.svg)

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

$$
B = \left\lceil \frac{N}{100} \right\rceil
$$

Each batch materializes at most 100 nodes, then yields via `requestIdleCallback({ timeout: 50 })` (fallback `setTimeout(0)`) [8]. The design goal—and the T08 assertion—is:

$$
\texttt{maxBatchMs} \le \texttt{LONG\_TASK\_BUDGET\_MS} = 50\,\text{ms}
$$

so hydration itself does not force a long task on the main thread. By (I1), parents always appear earlier in the array than children, so `built.get(parentId)` is defined whenever the parent was emitted; the map is the only lookup structure required.

**Double form application.** Page scripts may reinitialize fields after hydration; values are therefore applied once after the last batch and again on the following idle frame.

### 3.6.5 Overlay identity recovery (`buildLiveIdMap`)

In overlay mode the live DOM was never stamped with `data-lto-id`. To recover BFS identities, the algorithm **replays capture’s membership rules** on the live tree:

- drop comments;
- drop whitespace-only text nodes;
- do not descend into `SKIP_TAGS`;
- do not descend into single-text-child elements (leaf fast-path);

producing a live node list of length $|L|$. If $|L| = |\texttt{domTree}|$, the lists are zipped index-by-index; each pair must agree on tag name and parent link. Any mismatch returns `null` (dynamic page drifted), and callers fall back to key-based matching.

**Complexity.** $O(N)$ time, $O(N)$ space for the live list and index map—same asymptotic cost as a single capture traversal.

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

**Property (D3).** *Loaded values are independent of access order: for keys $k_1,\ldots,k_m$, each `loader.load(k)` is pure and invoked at most once; therefore the cache content after any access sequence is a function of the set of accessed keys only.* ∎

This implements the thesis’s deferred heap reinitialization concept: heavy slices can be unmarshalled on first touch rather than in a single blocking pass.

---

## 3.7 Mathematical Model of Memory Reclamation

### 3.7.1 Process-tree memory model

Let the browser process tree memory (PSS on Linux, Working Set on Windows) be

$$
M_{\text{tree}} \;=\; B_{\text{fixed}} \;+\; \sum_{i=1}^{n} M_i
$$

where $B_{\text{fixed}} \approx 500\,\text{MiB}$ is the non-shrinking baseline (browser, GPU, network, extension hosts) and $M_i$ is the resident memory of renderer $i$ [1], [2].

Freezing a subset $F \subseteq \{1,\ldots,n\}$ terminates those renderers, so $M_i \to 0$ for $i \in F$ (plus any residual attributable pages):

$$
M_{\text{tree}}' \;=\; B_{\text{fixed}} \;+\; \sum_{i \notin F} M_i \;+\; \varepsilon
$$

**Figure 3.4** visualizes the memory composition before and after freezing all tabs.

![Figure 3.4 — Process-tree memory before and after freeze (50 tabs)](figures/figure3-4.svg)

### 3.7.2 Per-tab saving (claim: 90%)

For a single attributed renderer with pre-freeze memory $M^{\text{pre}}$ and post-freeze memory $M^{\text{post}}$:

$$
\text{saved}_{\text{process}}(\%) \;=\; \frac{M^{\text{pre}} - M^{\text{post}}}{M^{\text{pre}}} \times 100
$$

When the process exits, $M^{\text{post}} = 0$ and $\text{saved}_{\text{process}} = 100\%$.

Tree-level saving for the same event (conservative secondary metric, includes baseline dilution):

$$
\text{saved}_{\text{tree}}(\%) \;=\; \frac{M_{\text{tree}}^{\text{pre}} - M_{\text{tree}}^{\text{post}}}{M^{\text{pre}}} \times 100
$$

**Ceiling on tree-level percentage.** Even with perfect per-tab reclamation over all $n$ tabs,

$$
\max \text{saved}_{\text{tree}} \;=\; \frac{n \bar{M}}{B_{\text{fixed}} + n \bar{M}} \times 100
$$

For light pages ($\bar{M}$ small) the denominator is dominated by $B_{\text{fixed}}$, so the tree percentage cannot approach 80%. This boundary is recorded honestly for light fixtures (47.01 %, run `20261125-072419`, restored to the record on 2026-12-08) and is why heavy fixtures (realistic multi-megabyte JS heaps per tab) are required to test the 80% claim fairly.

### 3.7.3 Aggregate saving across 50 tabs (claim: 80%)

$$
\text{saved}_{\text{agg}}(\%) \;=\; \frac{\sum_{i} M_i^{\text{pre}} - \sum_{i} M_i^{\text{post}}}{\sum_{i} M_i^{\text{pre}}} \times 100
$$

**Steady-state condition.** Immediately after the last freeze, the extension’s service worker and offscreen document may hold transient memory ($\approx +68\,\text{MiB}$ for tens of seconds in run `20261208-linux-baseline-1`). The harness therefore waits until sampling is stable (5 samples within 1%, minimum wait 40 s) before recording the pass/fail number; the transient figure is stored separately.

### 3.7.4 Idle overhead ratio

With the extension loaded but unused:

$$
\rho \;=\; \frac{M_{\text{with ext}}}{M_{\text{baseline}}} \;\le\; 1.10
$$

### 3.7.5 Latency percentiles (p95)

For freeze latencies $t_1,\ldots,t_n$ sorted ascending, the **nearest-rank** percentile is

$$
p_{95} \;=\; t_{(\lceil 0.95\, n \rceil)}
$$

The same definition is used for restore latencies and for the per-batch hydration times. Thresholds: freeze p95 ≤ 2000 ms, restore p95 ≤ 5000 ms, max batch ≤ 50 ms.

### 3.7.6 Leak slope over stress cycles (T10)

Over $c = 20$ freeze/restore cycles, memory samples $y_1,\ldots,y_c$ are regressed on cycle index $x_i = i-1$ by ordinary least squares:

$$
\hat{\beta} \;=\; \frac{\sum_i (x_i - \bar{x})(y_i - \bar{y})}{\sum_i (x_i - \bar{x})^2},
\qquad
\text{slope}(\%\!/\text{cycle}) \;=\; \frac{\hat{\beta}}{\bar{y}} \times 100
$$

Pass criterion: zero errors across all cycles and $\text{slope} \le 1\,\%\!/\text{cycle}$.

### 3.7.7 Determinism digest (T09)

Let $H(\cdot)$ denote SHA-256 [9]. For three freezes of the same page, decompress each payload, strip the runtime-only fields $\{\texttt{timestamp}, \texttt{tabId}, \texttt{heapSnapshotRef}\}$, and require

$$
\bigl|\{\, H(S^{(1)}),\, H(S^{(2)}),\, H(S^{(3)}) \,\}\bigr| \;=\; 1
$$

Any varying field outside the exclusion set fails the test.

### Symbol key for Section 3.7 (read once, use for every formula)

| Symbol | Meaning |
|---|---|
| $M_{\text{tree}}$ | Total memory of the whole Chrome process tree. |
| $B_{\text{fixed}}$ | Fixed browser baseline, about $500\,\text{MiB}$. |
| $n$ | Number of tabs or number of measured runs, depending on the formula. |
| $M_i$ | Resident memory of renderer $i$. |
| $F$ | Set of frozen renderers. |
| $\varepsilon$ | Small residual memory left after a renderer exits. |
| $M^{\text{pre}}$, $M^{\text{post}}$ | One renderer's memory before and after freezing. |
| $M_{\text{tree}}^{\text{pre}}$, $M_{\text{tree}}^{\text{post}}$ | Whole-tree memory before and after freezing. |
| $\bar{M}$ | Mean memory of one tab. |
| $\rho$ | Idle overhead ratio (extension loaded but unused). |
| $t_i$ | Sorted latency of run $i$; $p_{95}$ uses nearest rank. |
| $c$ | Number of stress cycles, $c = 20$. |
| $y_i$, $x_i$ | Memory sample and cycle index ($x_i = i-1$) for run $i$. |
| $\bar{x}$, $\bar{y}$ | Means of $x_i$ and $y_i$. |
| $\hat{\beta}$ | Ordinary-least-squares slope of memory on cycle index. |
| $H(\cdot)$ | SHA-256 fingerprint of decompressed state. |
| $S^{(1)}, S^{(2)}, S^{(3)}$ | The three normalized snapshots compared by T09. |
| $C$ | Compressed byte length; chunk count is $\lceil C/65536\rceil$. |
| $N$ | Number of DOM nodes to rebuild; batch count is $\lceil N/100\rceil$. |

**Worked example (aggregate saving, run `20261208-linux-baseline-1`).** Before freezing, $M_{\text{tree}}^{\text{pre}} = 2914935040$ bytes = $2779.9\,\text{MiB}$. After steady state, $M_{\text{tree}}^{\text{post}} = 580834304$ bytes = $553.9\,\text{MiB}$. Using the saved-aggregate formula above: $(2914935040 - 580834304)/2914935040 \times 100 = 80.07\%$. That is the recorded T06 value.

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
| Our freeze restores typed state and never stores sensitive fields (vs Chrome's own discard) | T11 | Same-tab A/B: Chrome reclaim ≥ 90% of the renderer; extension restores all typed values + scroll; password/credit-card fields untouched (Chrome's own restoration recorded, not gated) |
| Lossless compression incl. snapshots past 4 MiB | T12 | Stored chunks == compressed bytes; SHA-256 round trip equal; raw state > 4 MiB for the generated fixture |
| Capture/restore time grows linearly with page size (O(N)) | T13 | Per-pair (time ratio)/(state-size ratio) ≤ 5 on small/medium/large pages |

### 3.8.2 Instrumentation

- **Memory metrics.** Linux: PSS from `/proc/<pid>/smaps_rollup`. Windows: Working Set (RSS) via PowerShell/CIM over the Chrome process tree. Each `env.json` records `os`, `memory_metric`, and `memory_backend`. **PSS and Working Set are not comparable across OSes** (Working Set counts shared pages in every process) [10].
- **Per-tab attribution (T05).** Distinct fixture hostnames (`*.lto.test`) force site isolation [1] so each tab has its own renderer. The harness finds the renderer whose post-freeze memory falls below 40% of its pre-freeze value and treats that pid as the attributed tab.
- **Fixtures.** Deterministic HTML pages (empty, light, medium, form, heavy). The heavy fixture allocates and **touches** a multi-megabyte string heap (V8 cons-strings remain lazy until read), yielding a realistic resident heap per tab.
- **Drive path.** The suite drives real Chrome over the DevTools Protocol, loads the unpacked extension via `Extensions.loadUnpacked`, and exercises the extension through its own popup message protocol—the same path a user triggers.

### 3.8.3 The thirteen tests, in plain language

Each test answers one question a person would actually ask. The exact threshold is stated before the measured value, so a reader can judge the result without trusting a label. Thresholds live in `THRESHOLDS` inside `verify.ts` and are copied into every `env.json`; every run, including failures, is kept under `results/verification/<run-id>/`.

| ID | Friendly name | One-line purpose | Pass bar |
|---|---|---|---|
| T01 | Does freeze actually work? | Can we freeze real tabs reliably? | ≥ 95 % of eligible tabs |
| T02 | Is restore byte-perfect? | After freeze and restore, is the page identical? | HTML and forms equal; scroll ±2 px |
| T03 | Right restore mode every time? | Populated pages get overlay; empty pages get full rebuild. | All three checks correct |
| T04 | No duplicated page content? | Did restore accidentally double the UI? | Element-count ratio ≤ 1.10 |
| T05 | How much RAM does one frozen tab free? | Per-tab savings against the 90 % claim. | Mean ≥ 90 %, p10 ≥ 90 % |
| T06 | How much RAM do 50 frozen tabs free? | Whole-browser savings against the 80 % claim. | ≥ 80 % |
| T07 | Is the extension heavy when idle? | Memory cost just by having it installed. | Ratio ρ ≤ 1.10 |
| T08 | Is freeze/restore fast enough? | Near-worst-case latency and long-task budget. | Freeze p95 ≤ 2000 ms; restore p95 ≤ 5000 ms; batch ≤ 50 ms |
| T09 | Is the pipeline deterministic? | Same page → same bytes every time. | 1 distinct SHA-256 |
| T10 | Does memory leak over time? | 20 cycles; drift must stay near zero. | 0 errors; slope ≤ 1 %/cycle |
| T11 | What does Chrome restore by itself? | Native discard vs our freeze: reclaim + state, side by side. | Reclaim ≥ 90 % both paths; extension restores all values + scroll; sensitive fields untouched (Chrome's own timing-dependent behavior is recorded, not gated) |
| T12 | Does a >4 MiB snapshot survive the round trip? | Compression correctness past the 4 MiB boundary. | SHA-256 identical for every fixture, incl. 4,909,795-byte raw snapshot |
| T13 | Does capture/restore scale with page size? | Small, medium, large pages → time grows slower than size. | Per-pair time ratio ≤ 5.0 × state-size ratio (both directions) |

#### T01 — Does freeze actually work?

**One-line purpose:** Can we freeze real tabs reliably?

**The idea (story form):** We open 50 ordinary tabs and freeze each one. A freeze only counts if Chrome stored a real snapshot. A tab that was auto-discarded before we reached it is excluded, not counted as a success.

**Setup:** 50 light fixture tabs, each on its own subdomain; Linux PSS in the latest run.

**Procedure:** 1. Open the tabs. 2. Activate the popup so fixture tabs stay discardable. 3. Send the extension's own freeze message for each tab. 4. Check that a snapshot exists.

**What we measure:** Success rate, the share of eligible tabs that produced a snapshot (percent).

**Pass threshold:** ≥ 95 % of eligible tabs — high enough that a user rarely sees a failed freeze, low enough to allow a rare auto-discard.

**How to read a pass:** Freezing works on nearly every eligible tab. It does **not** prove that restore works or that memory was saved.

**Real result (latest run):** 50/50 eligible tabs, success rate 100 %, run `20261208-linux-baseline-1`, 2026-12-08.

**Common confusion to avoid:** A tab Chrome discarded on its own before our turn is excluded; it is not a failed freeze.

#### T02 — Is restore byte-perfect?

**One-line purpose:** After freeze and restore, is the page identical?

**The idea (story form):** We type values into a form, scroll another page, freeze both, then restore them. We compare the page structure, every form value, and scroll offsets. Any difference is a failure.

**Setup:** One form page and one dynamic page; HTML, form values, and scroll compared after restore.

**Procedure:** 1. Type values and scroll. 2. Capture a "before" snapshot. 3. Freeze and restore both tabs. 4. Capture an "after" snapshot and compare.

**What we measure:** HTML equality, form-value equality, and scroll offset difference (pixels).

**Pass threshold:** HTML equal, forms equal, and scroll within ±2 px — small enough to be invisible to a user.

**How to read a pass:** The visible page state survived the round trip. It does **not** prove that JavaScript heap state or media position survived.

**Real result (latest run):** All comparisons equal, run `20261208-linux-baseline-1`, 2026-12-08.

**Common confusion to avoid:** Restore-side identity attributes are removed before comparison; that is normalization, not lost content.

#### T03 — Right restore mode every time?

**One-line purpose:** Populated pages get overlay; empty pages get full rebuild.

**The idea (story form):** A live page should keep its DOM and only get forms and scroll back. An empty page has nothing to overlay, so it must be rebuilt from the snapshot. We also freeze a tab, click it, and check that values return automatically.

**Setup:** One populated form page and one empty page; Linux PSS.

**Procedure:** 1. Type values on the form page. 2. Freeze and restore both pages. 3. Record which mode was used. 4. Freeze again, activate the tab, and check the typed value.

**What we measure:** Restore mode name and whether auto-restore returned the typed value.

**Pass threshold:** Form page → overlay; empty page → full; activation auto-restores the typed value.

**How to read a pass:** Restore chooses the right path for each page type. It does **not** prove every DOM node was rebuilt in overlay mode.

**Real result (latest run):** Overlay, full, and auto-restore all correct, run `20261208-linux-baseline-1`, 2026-12-08.

**Common confusion to avoid:** "Overlay" means the reloaded page stays; it does not mean the snapshot was skipped.

#### T04 — No duplicated page content?

**One-line purpose:** Did restore accidentally double the UI?

**The idea (story form):** A failed restore can append a second copy of the page. We count elements before and after restore. A ratio near 1 means the page was not duplicated.

**Setup:** Form, dynamic, and heavy fixture pages.

**Procedure:** 1. Count elements and take screenshots. 2. Freeze and restore all three tabs. 3. Count again and compare.

**What we measure:** Element-count ratio, after ÷ before (unitless).

**Pass threshold:** ≤ 1.10 — allows small page-generated nodes, rejects a second copy of the UI.

**How to read a pass:** No visible duplication. It does **not** prove pixel-perfect rendering.

**Real result (latest run):** Maximum ratio 1, run `20261208-linux-baseline-1`, 2026-12-08.

**Common confusion to avoid:** A ratio of 1 is the target; lower is not "better" if content was lost.

#### T05 — How much RAM does one frozen tab free?

**One-line purpose:** Per-tab savings against the 90 % claim.

**The idea (story form):** Each fixture tab gets its own process. When we freeze one tab, that process should disappear. We attribute its earlier memory to that tab and measure how much came back.

**Setup:** 8 heavy fixture tabs, one renderer per tab; Linux PSS.

**Procedure:** 1. Warm up the extension. 2. Open the tabs and wait for memory to settle. 3. Freeze one tab at a time. 4. Find the renderer whose memory fell below 40 % of its earlier value and compute the reclaimed share.

**What we measure:** `saved_process` (percent, Section 3.7.2) and a conservative tree-level share.

**Pass threshold:** Mean ≥ 90 %, percentile 10 ≥ 90 % — the pass bar is the thesis claim itself; there is no margin below it. (Bar history: runs recorded before 2026-12-09 were judged against 70 %/60 %, which their stored `threshold` string still shows; the achieved mean/p10 of 100 %/100 % clears both the old and the current bar.)

**How to read a pass:** The renderer's memory was reclaimed. It does **not** say the whole browser fell by 100 %, because the fixed baseline remains.

**Real result (latest run):** Mean 100 %, p10 100 %, tree-level 66.81 %, run `20261208-linux-baseline-1`, 2026-12-08. Windows Working Set tree-level: 87.34 %, run `20261208072554-windows`, 2026-12-08.

**Common confusion to avoid:** Per-tab 100 % and tree-level 66.81 % are different metrics, not a contradiction.

#### T06 — How much RAM do 50 frozen tabs free?

**One-line purpose:** Whole-browser savings against the 80 % claim.

**The idea (story form):** We measure the whole Chrome tree with 50 heavy tabs open, freeze them all, wait for the extension workers to quiet down, then measure again. The difference is what the user actually gets back.

**Setup:** 50 heavy fixture tabs, each with a realistic touched heap; Linux PSS in the latest run.

**Procedure:** 1. Open 50 tabs. 2. Wait for steady state. 3. Freeze all tabs. 4. Wait at least 40 s for worker memory to settle. 5. Measure steady-state memory.

**What we measure:** `saved_agg` (percent) from the whole-tree formula in Section 3.7.3.

**Pass threshold:** ≥ 80 % — the pass bar is the thesis claim itself. (Bar history: runs recorded before 2026-12-09 were judged against a 50 % bar, which their stored `threshold` string still shows; several of those — 59.73 % to 79.61 % — would not clear today's bar. The light-page run at 47.01 % fails both.)

**How to read a pass:** A real reduction in whole-browser memory. It does **not** apply to light pages, where the fixed baseline dominates.

**Real result (latest run):** 80.07 % of 2779.9 MiB, run `20261208-linux-baseline-1`, 2026-12-08. Windows Working Set: 85.56 % of 5342.2 MiB, run `20261208072554-windows`, 2026-12-08. The per-tab number has **two definitions, both correct and both recorded**: the tabs' own attributed memory divided by 50 gives **45.9 MiB/tab** (Linux) and **91.7 MiB/tab** (Windows) — a direct per-tab measurement; the whole-tree saving divided by 50 gives **44.5 MiB/tab** (Linux: (2779.9 − 553.9) / 50) and **91.4 MiB/tab** (Windows: (5342.2 − 771.4) / 50). The tree-level figure is slightly smaller because shared baseline memory (browser UI, GPU, caches) does not shrink when tabs freeze. Quote whichever definition you state — never mix the two.

**Common confusion to avoid:** PSS and Working Set are different rulers; do not compare the two percentages directly.

#### T07 — Is the extension heavy when idle?

**One-line purpose:** Memory cost just by having it installed.

**The idea (story form):** An extension that saves memory must not waste it while doing nothing. We run the same 10 tabs twice: once with plain Chrome, once with the extension loaded but no freeze used.

**Setup:** 10 medium fixture tabs, 15 s warmup, 30 samples every 2 s; Linux PSS.

**Procedure:** 1. Run a baseline Chrome session. 2. Run an identical session with `dist/` loaded. 3. Compare mean tree memory.

**What we measure:** Idle overhead ratio ρ = memory with extension ÷ baseline memory (unitless).

**Pass threshold:** ρ ≤ 1.10 — at most a 10 % cost for merely being installed.

**How to read a pass:** Idle cost is small. It does **not** measure the benefit of freezing.

**Real result (latest run):** ρ = 1.0238, run `20261208-linux-baseline-1`, 2026-12-08. Windows Working Set: ρ = 1.063, run `20261208072554-windows`, 2026-12-08.

**Common confusion to avoid:** T07 is about idle cost, not about savings.

#### T08 — Is freeze/restore fast enough?

**One-line purpose:** Near-worst-case latency and long-task budget.

**The idea (story form):** An occasional slow run should not hide behind a fast average. We report p95 (percentile 95): line the runs up fastest to slowest and take the near-slow end. We also check that page rebuilding never blocks the browser for more than 50 ms at a time.

**Setup:** 8 medium fixture tabs; timing and sampled CPU/memory from Linux PSS.

**Procedure:** 1. Warm up the extension. 2. Freeze and restore each tab while sampling. 3. Collect timings and the largest hydration batch time.

**What we measure:** Freeze p95 and restore p95 (milliseconds, ms) and `maxBatchMs` (ms).

**Pass threshold:** Freeze p95 ≤ 2000 ms; restore p95 ≤ 5000 ms; batch ≤ 50 ms.

**How to read a pass:** The near-worst case is acceptable and the main thread is not blocked. It does **not** mean every single run was this fast.

**Real result (latest run):** Freeze p95 19.2 ms, restore p95 149.7 ms, max batch 0 ms, run `20261208-linux-baseline-1`, 2026-12-08. Windows: freeze p95 23.7 ms, restore p95 167.6 ms, max batch 0 ms, run `20261208072554-windows`, 2026-12-08.

**Common confusion to avoid:** p95 does **not** mean "95 % of the time it is faster than this"; it is the nearest-rank percentile defined in Section 3.7.5.

#### T09 — Is the pipeline deterministic?

**One-line purpose:** Same page → same bytes every time.

**The idea (story form):** We freeze the same page three times. After decompression we remove three runtime-only fields (clock time and two Chrome-generated identifiers) and fingerprint the rest with SHA-256 (a unique digital fingerprint). One distinct fingerprint means the content never changed.

**Setup:** One medium fixture page, three freeze cycles; no external randomness.

**Procedure:** 1. Freeze the page. 2. Read the compressed chunks. 3. Decompress through the extension's own worker. 4. Normalize and hash. 5. Repeat twice more.

**What we measure:** Number of distinct SHA-256 digests (count).

**Pass threshold:** 1 distinct digest; no other field may vary.

**How to read a pass:** Page content is byte-identical across freezes. It does **not** claim the three raw payloads were identical; the three runtime fields differ by design.

**Real result (latest run):** 1 distinct hash, run `20261208060906-linux`, 2026-12-08 (also confirmed in the full-suite run `20261208-linux-baseline-1`).

**Common confusion to avoid:** Excluding `timestamp`, `tabId`, and `heapSnapshotRef` is deliberate and recorded in `varying_fields`.

#### T10 — Does memory leak over time?

**One-line purpose:** 20 cycles; drift must stay near zero.

**The idea (story form):** A system can pass once and still leak slowly. We freeze and restore the same tab 20 times and fit a straight line through the memory readings. The slope says how much memory drifts each cycle.

**Setup:** One medium fixture tab, 20 freeze/restore cycles; Linux PSS.

**Procedure:** 1. Do a warmup cycle. 2. For each cycle, freeze, restore, probe the page, and sample memory. 3. Regress memory on cycle index.

**What we measure:** OLS slope in percent per cycle (%/cycle) from Section 3.7.6, plus the error count.

**Pass threshold:** 0 errors and slope ≤ 1 %/cycle — allows noise, rejects steady growth.

**How to read a pass:** No upward memory drift was detected over 20 cycles. It does **not** prove behavior over thousands of cycles.

**Real result (latest run):** Slope −0.082 %/cycle, 0 errors, 20/20 cycles, run `20261208-linux-baseline-1`, 2026-12-08.

**Common confusion to avoid:** A negative slope means memory went slightly down; it is not an error.

### 3.8.4 Unit and contract tests (no browser)

Complementing the CDP suite, Bun unit tests assert:

- protocol constants stay in sync across modules;
- hydration batching arithmetic $(\lceil N/100 \rceil)$;
- base64 round-trip through the offscreen relay in a Node VM;
- **absence of ML/probabilistic code** in the source tree.

### 3.8.5 Results and infographics — presented in Chapter 4

The results-at-a-glance table, the recorded-results narrative, both mean
calculation sheets, and the four results figures (displayed as Figures 4.1–4.4,
file names `figures/figure3-*.svg`) live in `docs/chapter4.md`, together with
the T11–T13 evidence recorded on 2026-12-08. Chapter 3 keeps the experimental
design — claims, instrumentation, and the test descriptions — and points there
for every measured number.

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
| Results, tables, and the four results figures | `docs/chapter4.md`, Chapter 4 |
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

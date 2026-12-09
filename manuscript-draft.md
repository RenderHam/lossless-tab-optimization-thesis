# Thesis Manuscript — F1 Draft (Chapters 1–4)

> 📝 **F1 draft note.** Chapters 1–4 are organized to the F1 manuscript format; results originally embedded in Chapter 3 are reorganized as Chapter 4. Chapter 5 (Summary of Findings, Conclusions, and Recommendations) will follow in a separate draft. The manuscript follows the college's undergraduate thesis format guidelines [12]. All thresholds, measured values, and run identifiers below are taken from the recorded runs in `results/verification/` and `results/benchmark/` (repository [11]).

###### CHAPTER 1 

###### INTRODUCTION 

TL;DR — read this first 

1.1 Background of the Study 

1.2 Problem Statement 

Research Questions 

Research Questions and the Tests That Answer Them 

Test Environment 

Claims Under Test 

Proposed Process Overview 

1.3 Objectives of the Study 

1.3.1 General Objective 

1.3.2 Specific Objectives 

1.4 Scope and Limitations 

1.4.1 Scope 

1.4.2 Limitations 

1.5 Significance of the Study 

1.6 Definition of Terms 

###### CHAPTER 2 

REVIEW OF RELATED LITERATURE AND STUDIES 

TL;DR — read this first 

Key terms (read these before the chapters) 

Why this exists (the pain) 

Goal and non-goals 

- 2.1 Related Literature 

###### 2.1.1 Browser Process Isolation and Memory Cost 

Memory accounting on Linux and Windows 

2.1.2 Native Tab-Unloading and Memory-Saver Features 

2.1.3 Preservation of User-Visible Session State 

2.1.4 Deterministic Lossless Compression 

2.1.5 Manifest V3 Runtime Constraints 

2.1.6 Performance Measurement and Verification Metrics 

2.1.7 Theoretical Context: Cognitive Offloading 

2.1.8 Permissions and Privacy Considerations 

###### 2.2 Related Studies 

2.2.1 User Studies of Tab Use and Page Management 

2.2.2 Adjacent Technical Studies 

2.2.3 State Persistence and Replay Studies 

2.2.4 Existing Tab-Management Extensions and Distinction of the Proposed Prototype 

2.3 Synthesis of the Literature 

2.4 Research Gap 

2.5 Conceptual Framework 

###### CHAPTER 3 

###### METHODOLOGY 

TL;DR — Chapter 3 

###### 3.1 Research Design 

3.1.1 Iterative Verification Methodology 

3.1.2 Development Schedule 

3.2 System Architecture / Design 

###### 3.2.1 System Overview 

What "lossless" means here (and what it does not)

Functional requirements addressed 

Explicit non-goals (scope boundaries) 

Lifecycle of a snapshot (the capture story, end to end)

- 3.2.2 System Architecture 

High-level architecture 

Message protocol 

Freeze control policy (deterministic triggers) 

Fixed system constants 

3.2.3 Data Model 

Flat node descriptor 

Serialized tab state 

Storage key scheme 

3.3 Algorithm Design 

###### 3.3.1 State Capture Module 

Breadth-first DOM flattening 

Form control capture 

Snapshot assembly 

- 3.3.2 Lossless Compression and Persistence 

Canonical serialization (stableStringify) 

Compression pipeline and byte-determinism 

Base64 hop and chunked store 

###### 3.3.3 Process Termination and Lazy Restoration 

Termination 

Recall and decompression 

Restore mode selection 

Batched DOM hydration 

Overlay identity recovery (buildLiveIdMap) 

Three-tier form restoration 

Proxy-based lazy heap reinitialization 

- 3.4 Data Collection / Dataset Description 

3.4.1 Instrumentation, Fixtures, and Data Collection 

3.5 Tools and Technologies 

3.5.1 Toolchain 

- 3.6 Evaluation Metrics 

Mathematical Model and Evaluation Metrics 

3.6.1 Process-tree memory model 

3.6.2 Per-tab saving (claim: 90%) 

3.6.3 Aggregate saving across 50 tabs (claim: 80%) 

3.6.4 Idle overhead ratio 

3.6.5 Latency percentiles (p95) 

3.6.6 Leak slope over stress cycles (T10) 

3.6.7 Determinism digest (T09) 

Symbol key for Section 3.6 (read once, use for every formula) 

3.6.8 Evaluation Claims and Mapping to Tests 

- 3.7 Testing Procedures 

3.7.1 Test Matrix and Procedures 

T01 — Does freeze actually work? 

T02 — Is restore byte-perfect? 

T03 — Right restore mode every time? 

T04 — No duplicated page content? 

T05 — How much RAM does one frozen tab free? 

T06 — How much RAM do 50 frozen tabs free? 

T07 — Is the extension heavy when idle? 

T08 — Is freeze/restore fast enough? 

T09 — Is the pipeline deterministic? 

T10 — Does memory leak over time? 

- 3.7.2 Unit and Contract Tests 

3.7.3 Summary of Chapter 3 

CHAPTER 4 

###### RESULTS AND DISCUSSION 

4.1 Presentation of Results 

4.1.1 Results at a Glance 

4.1.2 Recorded Results and Infographics 

Terminal percentile curves 

Freeze latency (ms) by percentile 

Restore latency (ms) by percentile 

4.1.3 The three later tests: T11, T12, T13 

4.1.3.1 Chrome's native discard vs. our freeze/restore (T11) 

4.1.3.2 Lossless compression round trip, incl. a >4 MiB snapshot (T12) 

4.1.3.3 Capture/restore timing grows linearly with page size (T13) 

###### 4.2 Analysis of Results 

4.3 Comparison with Existing Methods 

4.4 Discussion 

Appendix — Map to Source 

Draft Completion Note 

###### References 

## CHAPTER 1 

### INTRODUCTION 

#### TL;DR — read this first 

- Problem: An idle browser tab can hold tens of megabytes of memory even when nobody is using it, and Chrome's own fix — discarding the tab — throws away what you typed and where you scrolled. 

- Goal: Give that memory back without losing the page's visible state. 

- Method: A Chrome extension (Manifest V3 — Chrome's current extension platform) saves a small blueprint of the tab (freeze), compresses it losslessly, lets the browser close the tab's process, and rebuilds the state only when the tab is opened again. 

- What this chapter does: States the problem, the research questions, the claims under test, the scope, and the definitions used later. 

- Biggest limit: Only selected page details are saved — not the page's JavaScript heap (the memory its scripts use while running), media position, or any server data. 

### 1.1 Background of the Study 

An open browser tab can hold more than the page's visible text. It may retain a rendered document, JavaScript objects, caches, and other process data. Chrome uses separate processes for browser functions and web content, and memory use can include data kept by individual processes as well as shared components. The amount varies by website and activity, so tab count alone cannot predict how much memory a browser will use [13]. 

People keep tabs open to return to information and continue tasks. Chang et al. interviewed 10 information workers, observed their open tabs over two weeks, and surveyed 103 participants [14]. They found competing reasons to keep tabs open, including interaction and emotional costs, and reasons to close them, including limits on attention and computer resources. This shows why users may hesitate to close a tab even when many open pages make browser use harder to manage. 

Some technical research addresses browser memory without restoring an entire tab session. Kirisame et al. developed MemBalancer, a heap-limit method for V8, Chrome's JavaScript engine [15]. In tests on real websites, their prototype reduced average memory use by about 16 % while keeping garbage-collection time constant. This result concerns JavaScript heap management. It does not show whether selected page details can be saved and restored after a tab is unloaded. 

Browsers also manage inactive pages through lifecycle features. Chrome can freeze a page, which suspends eligible tasks while leaving the page loaded, or discard it to release resources. 

A discarded page must be loaded again before it can be used. Chrome's developer documentation advises websites to save important application and view state before a page is frozen or discarded, as unsaved temporary data can be lost when the page reloads [16]. 

These approaches address separate parts of the problem. User research describes why people keep tabs open, JavaScript heap research targets memory use inside the browser engine, and browser lifecycle features freeze or unload inactive pages [14–16]. They do not establish whether a Chrome extension can save a defined set of tab details, compress that information without changing it, and restore it accurately when requested. That is the specific question tested here. The prototype works only with selected information that it can access and verify; it does not claim to copy a website's server data, a complete JavaScript heap, or every detail of a live page. 

### 1.2 Problem Statement 

People may keep several tabs open to preserve access to unfinished work, but inactive pages can still use computer resources. Browser freezing and discarding can reduce activity or release memory, yet a discarded page has to be loaded again and unsaved details may be lost. This study tests whether a Chrome extension can capture, losslessly compress, and restore selected tab information using Chrome's extension service worker model. Repeatable performance tests and benchmarks run on Linux and Windows 10. They measure saved-data size, memory and storage use, capture and restoration time, and restoration accuracy against the same Chrome Dev build and test workload with the extension disabled. The study reports measured results rather than assuming that compression reduces total browser memory use. 

#### Research Questions 

1. Which selected tab details can the extension save and restore correctly? 

2. How much smaller is the saved information after lossless compression? 

3. How do memory use, storage use, freeze/restore time, and idle cost compare with the extension disabled? 

4. Which test pages or user actions lead to missing or incorrect restored information? 

5. Does the pipeline stay repeatable — the same page always produces the same saved data, and memory does not grow over repeated freeze/restore cycles? 

#### Research Questions and the Tests That Answer Them

Each question maps to recorded tests (T01–T13) and to the section of Chapter 4 where the measured numbers appear. The full test descriptions are in Section 3.7.1; the evidence tables are in Chapter 4.

| Research question | Test(s) | Where the answer appears |
|---|---|---|
| RQ1 — Which details can be saved and restored correctly? | T02 (byte-exact fidelity), T03 (restore mode), T04 (no duplicated UI), extension path of T11 | Chapter 4, Sections 4.1.1 and 4.1.3 |
| RQ2 — How much smaller is the saved information? | T12 (per-fixture raw/compressed bytes, ratio, SHA-256 round trip) | Chapter 4, Section 4.1.3 |
| RQ3 — How do memory, storage, time, and idle cost compare with the extension disabled? | T05 (per-tab), T06 (50 tabs), T07 (idle overhead), T08 (latency), the plain-vs-extension benchmarks, T13 (time vs page size) | Chapter 4, Sections 4.1.1, 4.1.2, and 4.1.3 |
| RQ4 — Which pages or actions lead to missing or incorrect restored state? | T02–T04 on the fixture pages, every recorded failure kept in the run record, and the manual-intervention tests | Chapter 4, Sections 4.1 and 4.1.3; `docs/MANUAL_TESTS.md` |
| RQ5 — Is the pipeline repeatable without memory growth? | T09 (one SHA-256 digest), T10 (leak slope over 20 cycles) | Chapter 4, Section 4.1.1 |

Two supporting tests sit outside the numbered questions: **T01** provides the freeze-reliability evidence for the claims table, and **T11** — added on the adviser's request — compares Chrome's own `chrome.tabs.discard()` with our freeze/restore in the same tab (Chapter 4, Section 4.1.3).

#### Test Environment

Every reported run records the same environment block in its `env.json`; the two machines differ, so each column is evidence for its own operating system only — PSS and Working Set percentages are never compared across columns.

| | Linux machine | Windows machine |
|---|---|---|
| Operating system | Arch Linux (rolling release), kernel 7.3.5 | Windows 10 |
| CPU | 8 logical processors | 8 logical processors |
| RAM | 11,729.5 MiB (12,011,052 KB) | 12,067.3 MiB (12,356,920 KB) |
| Chrome (Dev channel) | 160.0.8171.0 | 161.0.8198.0 |
| Memory metric | PSS (`/proc/<pid>/smaps_rollup`) | Working Set (RSS) via PowerShell/CIM |
| Runs reported here | `20261208-linux-baseline-1`, `20261208-linux-bench-1`, `20261208234157-linux`, `20261208234914-linux` | `20261208072554-windows`, `20261208083107-windows` |

The extension is loaded unpacked from `dist/` through the DevTools Protocol, and the suite drives real Chrome — not a headless substitute — over the same fixtures (`*.lto.test`, port 8123) on both machines.

#### Claims Under Test 

Each claim has a pass threshold that is fixed before testing; Chapter 3 states the full thresholds and Chapter 4 gives the measured values.

| # | Claim | Pass threshold |
|---|---|---|
| 1 | **Per-tab reclamation (claim: 90 %).** Freezing a tab returns most of its renderer's memory. | Mean ≥ 90 %, 10th percentile ≥ 90 % |
| 2 | **Whole-browser reclamation (claim: 80 %).** Freezing 50 heavy tabs returns most of the browser's memory. | ≥ 80 % |
| 3 | **Lossless restore.** The restored HTML, form values, and scroll position match the captured state. | Byte-equal HTML and forms; scroll within ±2 px; correct restore mode; no duplicated UI |
| 4 | **Deterministic, no AI.** The same page always produces the same saved bytes; there is no machine learning and no randomness, and memory does not drift with use. | 1 distinct hash; leak slope ≤ 1 %/cycle over 20 cycles |
| 5 | **Usable speed and low idle cost.** Freeze and restore are fast enough to use, and merely loading the extension costs little memory. | Freeze p95 ≤ 2000 ms; restore p95 ≤ 5000 ms; idle overhead ratio ρ ≤ 1.10 |
| 6 | **Freeze reliability.** Freezing works on every eligible tab. | ≥ 95 % success rate |
| 7 | **Compared with Chrome's own discard.** Chrome's discard reclaims the renderer; our freeze restores every typed value plus scroll and never stores password or credit-card fields. Chrome's own restoration is recorded, not gated. | Chrome reclaim ≥ 90 % of the tab's renderer; extension restores all typed values + scroll; sensitive fields untouched |
| 8 | **Lossless compression, including snapshots past 4 MiB.** Stored chunks equal the compressed bytes and decompress byte-identically. | SHA-256 round trip equal on every fixture; raw state > 4 MiB for the generated large fixture |
| 9 | **Capture/restore time grows linearly with page size.** | Per-pair (time ratio)/(state-size ratio) ≤ 5 for capture and restore |

#### Proposed Process Overview 

The prototype follows one pipeline, repeated for every tab: 

```
CAPTURE → COMPRESS → STORE → TERMINATE
                              ↓ (idle time)
ACTIVATE → LOAD → DECOMPRESS → RESTORE
```

1. Capture. Save the page and session details the prototype is allowed to keep when a tab becomes inactive — the element tree, form values, and scroll position (together, the snapshot). 

2. Compress and check. Shrink the snapshot with zstd, a standard lossless compressor, then decompress it once to verify the bytes come back identical. 

3. Store and terminate. Keep the verified copy in local storage, then let Chrome discard the tab so its renderer process closes and the operating system gets that memory back. 

4. Restore and benchmark. When the user returns, load the page, decompress the snapshot, and put the form values and scroll position back. Compare the result with the capture and record time, memory, and storage use. 

The same test pages and tasks are used on Linux and Windows 10. The comparison baseline uses the same Chrome Dev build with the extension disabled. Exact browser builds, operatingsystem versions, test pages, and benchmark steps are recorded with the results and in Chapter 3. 

### 1.3 Objectives of the Study 

#### 1.3.1 General Objective 

To design and empirically evaluate a deterministic Chrome Manifest V3 extension that captures, losslessly compresses, stores, and restores selected tab information after a tab is discarded, while measuring its memory, storage, latency, and restoration accuracy against an extension-disabled baseline. 

#### 1.3.2 Specific Objectives 

1. Choose which tab information to support and select a reversible compression method for it. 

2. Build the process that restores saved information when a user returns to a tab. 

3. Implement the prototype for the latest available Google Chrome Dev release at test time, using a Manifest V3 extension service worker, and record its version and permissions. 

4. Run repeatable benchmarks on Linux and Windows 10. Compare results with the extensiondisabled baseline and measure saved-data size, memory and storage use, capture and restoration time, and accuracy against the pass thresholds stated in Chapter 3. 

5. Record failed cases and identify pages, actions, or conditions the prototype does not support. 

6. Demonstrate repeatability: verify that the same page always produces the same saved bytes and that memory does not grow across 20 freeze/restore cycles. 

### 1.4 Scope and Limitations 

#### 1.4.1 Scope 

The project covers a Chrome extension built on Manifest V3 (MV3) — Chrome's current extension platform, where background work runs in an extension service worker — and targets the latest available Google Chrome Dev release at test time. Google Chrome is the only browser in scope; Firefox, Edge, and other browsers are not tested or supported. Testing runs on the two machines listed in the Test Environment table above: Arch Linux (rolling release, kernel 7.3.5) with Chrome Dev 160.0.8171.0, and Windows 10 with Chrome Dev 161.0.8198.0, both with 8 logical processors. The exact Chrome build for each run, the test pages, and the benchmark steps are recorded with the results and in Chapter 3. The extension-disabled baseline uses the same Chrome Dev build, operating system, pages, and tasks. 

#### 1.4.2 Limitations 

The prototype captures and compresses only the selected page and session information that it can access through supported extension interfaces. It does not copy a website's server-side data, all browser-internal state, or a complete JavaScript heap. "Lossless" applies only to the selected information being compressed. The pipeline uses no machine learning, no artificial 

intelligence, and no randomness: capture, compression, and restore are fixed steps, so the same input always produces the same output. The extension does not unload a page or release its live memory directly; it relies on Chrome's own discard step. Results therefore separate the size of the saved copy from measured browser and extension memory use, storage use, restoration time, and accuracy. Findings apply only to the tested Chrome Dev builds, the Arch Linux and Windows 10 configurations, pages, and actions. 

### 1.5 Significance of the Study 

People using computers with limited memory. The benchmarks show whether saving selected tab details makes it easier to return to unfinished work, and whether any convenience comes with extra storage use or wait time. The study reports the results rather than promising a benefit. 

Chrome extension developers. The implementation and tests show which selected page details can be captured and restored with the extension service worker model, and where browser APIs or platform differences limit the approach. 

Researchers studying browser memory and tab management. The documented test pages, baseline, measurements, and failure cases provide a clearer basis for repeating or extending this specific evaluation. 

### 1.6 Definition of Terms 

- Baseline: The comparison setup used to judge the prototype. In this study, it uses the same Chrome Dev build, operating system, pages, and tasks with the extension disabled. 

- Benchmark: A repeatable test workload used to measure results such as memory use, storage use, and capture or restoration time. 

- Browser extension: A small software component that adds functions to a browser through its supported extension interfaces. 

- Chrome Dev channel: A Google Chrome release channel used for development and testing. Because its version changes, this study records the exact build used in each test [17]. 

- Deterministic: No AI and no randomness — the same input always gives the same output. The prototype's capture, compression, and restore steps are deterministic. 

- Discarding: Unloading an inactive page to release resources. The tab may remain visible, but the page must be loaded again before use [16]. 

- Extension service worker: The extension's event-driven background component. It handles extension events and coordinates tasks such as the prototype's capture and restore steps [4]. 

- Freezing: Suspending eligible page tasks while the page remains loaded [16]. 

- Idle overhead (ρ): The ratio of browser memory with the extension loaded but unused to plain Chrome. The study passes if ρ ≤ 1.10. 

- JavaScript engine: Software that reads and runs JavaScript code. Chrome uses V8 [15]. 

- JavaScript heap: The memory area managed by a JavaScript engine for objects used by running code [15]. 

- Lazy restoration: Waiting to restore saved information until the user returns to the tab. 

- Lossless compression: Reducing data size in a way that allows the selected original data to be recovered exactly. 

- Memory use: The amount of computer memory used by the browser, its processes, and the extension, measured using the procedure stated in the methodology. 

- p95 (percentile 95): Line up the recorded runs from fastest to slowest; p95 sits near the slow end — about 1 in 20 runs is worse. 

- Restoration accuracy: How closely the restored selected information matches what was captured. 

- Snapshot: The saved blueprint of a tab: element tree, form values, and scroll position. 

- Tab information: The specific page or session details selected for capture and restoration in this study. 

## CHAPTER 2 

### REVIEW OF RELATED LITERATURE AND STUDIES 

#### TL;DR — read this first 

- Problem: An idle browser tab can hold tens of megabytes of memory even when nobody is using it. 

- Goal: Give that memory back without losing the page, typed form values, or scroll position. 

- Method: Save a small blueprint of the page (freeze), compress it, let the browser close the tab's process, and rebuild the visible state only when the tab is opened again. 

- Headline result: On Linux, 50 heavy tabs went from 2779.9 MiB to 553.9 MiB after freezing — 80.07 % of whole-browser memory reclaimed (run 20261208-linux-baseline-1, 2026-1208). 

- Headline result (Windows): The same 50-tab workload went from 5342.2 MiB to 771.2 MiB — 85.56 % reclaimed by Working Set (run 20261208072554-windows, 2026-12-08; the two operating systems use different memory metrics and are not compared with each other). 

- Biggest limit: The saved blueprint does not include the page's JavaScript heap, media position, or cross-origin frames. 

#### Key terms (read these before the chapters) 

|Term|Plain meaning|
|---|---|
|DOM(Document Object<br>Model)|The page's element tree—the tags you see when you inspect a page.|
|BFS(breadth-first search)|Visit a tree top-down, left to right, one level at a time.|
|Freeze|Save the tab's visible state, then let the browser close its process to free<br>memory.|
|Restore|Bring the page back and re-apply the saved forms and scroll.|
|Snapshot|The saved blueprint:DOM, forms, and scroll.|
|Renderer|The browser process that runs one site's page.|
|zstd|The compression algorithm that shrinks the snapshot.|
|PSS(proportional set size)|A Linux memory ruler that shares common pages fairly between<br>processes.|
|Working Set(RSS)|A Windows memory ruler that counts shared pages in every process.|
|p95 (percentile95)|The near-worst case:about1run in20is slower than this value.|
|MV3 (Manifest V3)|Chrome's current extension rules;they change where background code<br>may run.|
|Deterministic|No AI, no randomness:the same page always produces the same bytes.|
|Mean|The average of all runs;in symbols, x̄ = 1 /n∑ᵢ x_i.|
|Distinct hashes|Fingerprint count; 1means the output never changed.|
|Threshold|The score a test must reach to pass.|

This chapter reviews the body of work that frames the thesis: the browser process model and its memory cost, native tab-unloading features, techniques for preserving user-visible session state, deterministic compression, the Manifest V3 runtime, and the measurement conventions used to evaluate memory reclamation. The review closes with the research gap addressed by the prototype and the scope constraints adopted to keep the study deterministic. 

#### Why this exists (the pain) 

Open 50 tabs and leave them alone. The computer still holds a large amount of memory for pages nobody is reading. Browsers can discard those pages, but a normal discard throws away the typed form values and the scroll position. The user comes back, sees a fresh page, and has to redo the work. 

#### Goal and non-goals 

Goal: reclaim the same memory a discard would free, while keeping the page, typed values, and scroll position ready for the user. 

Non-goals: the system does not save the page's JavaScript heap, media position, canvas pixels, live sockets, cross-origin frames, or server-side data. It does not use AI, randomness, or learned rules to decide what to freeze. 

### 2.1 Related Literature 

#### 2.1.1 Browser Process Isolation and Memory Cost 

Chromium isolates sites into separate renderer processes [1]. A renderer owns the live DOM, JavaScript heap, and form state of a tab, so site isolation improves security and fault tolerance but multiplies the fixed cost of running a browser. Empirical measurements of Chromium put the resident cost of an idle renderer in the tens of megabytes, with a browser-wide baseline (browser process, GPU process, network service, and extension hosts) of roughly 500 MiB [1], [2]. 

Let B_fixed denote this non-shrinking baseline and M_i the resident memory of renderer i. The whole-tree memory of n open tabs is 

n<br>M tree = B fixed + Mi<br>∑<br>i =1<br>

Any technique that reclaims tab memory must terminate or suspend the renderer; it cannot shrink the baseline. This observation motivates the two metrics used throughout the thesis: per-tab reclamation, which attributes memory to one renderer, and aggregate reclamation, which measures the whole tree and is therefore bounded by nM̄/(B_fixed + nM̄) even when every renderer is removed. Chapter 3 formalizes both expressions. 

##### Memory accounting on Linux and Windows 

Linux exposes proportional set size (PSS), which apportions shared pages across the processes that map them [10]. Windows does not expose an equivalent value through the standard process API; the closest practical metric is the Working Set (RSS) of each process. Working Set counts shared pages in every process, so it is systematically larger than PSS for a multi-process browser. The study therefore records the metric explicitly in every run and does not compare Linux numbers with Windows numbers [11]. 

#### 2.1.2 Native Tab-Unloading and Memory-Saver Features 

Chromium's Memory Saver and Mozilla's tab unloading reclaim memory by discarding inactive tabs [2], [3]. A discarded tab keeps its URL and navigation history but loses its live document: the DOM identity, unsubmitted form values, JavaScript heap, and scroll offset are destroyed. 

The browser reloads the page when the user returns, but the session is not restored to its previous interactive state; the user must re-enter data [3]. 

This trade-off is acceptable for read-only browsing but not for tasks where form input or inpage state is valuable. The thesis problem is therefore not "how to free renderer memory" — browsers already do that — but how to free the same memory while preserving the user-visible state that native discarding destroys. 

|Approach|Memory reclaimed|Live DOM|Forms/scroll|Deterministic|
|---|---|---|---|---|
|Browser session restore<br>[3]|On restart|No|No|n/a|
|Chrome Memory Saver<br>[2]|Yes, on inactivity|No|No|Browser-<br>managed|
|Firefox Tab Unloading<br>[3]|Yes, on inactivity|No|No|Browser-<br>managed|
|This prototype|Yes, via<br>tabs.discard|Serialized<br>snapshot|Yes|Yes|

#### 2.1.3 Preservation of User-Visible Session State 

Browser session restore records the tab URLs and navigation history so a browser restart can reopen pages [3]. It does not serialize the live document. Web standards define form controls and their value semantics [6], which makes form values a well-defined serialization target, but no standard browser API exposes a portable "live DOM plus form plus scroll" snapshot that can be reapplied after the renderer dies. 

The prototype treats the user-visible state as three independent artifacts: 

1. the flattened DOM (Document Object Model — the page's element tree), captured by breadth-first traversal; 

2. form control values (input, textarea, select) and checked state [6]; 

3. exact scroll offsets as integers. 

These three artifacts are sufficient for the losslessness claim adopted in this study. In-page JavaScript heap state, media position, and cross-origin iframes are explicitly excluded as nongoals, because they cannot be reconstructed without the process life that the system intentionally terminates. Chapter 3 states these boundaries as functional requirements and scope limits. 

#### 2.1.4 Deterministic Lossless Compression 

Zstandard (called zstd below) is a real-time lossless compression algorithm implemented by a compact WebAssembly build [7]; its frame format — header, blocks, optional checksum — is specified in IETF RFC 8878 [31]. Its output is byte-stable for a fixed input and level, which makes it suitable for a deterministic pipeline. The prototype uses zstd level 3 in a classic Web 

Worker, vendored locally so that no external command-line tool is required at runtime or during verification. 

Losslessness at the byte level requires a canonical serialization before compression: object keys are sorted, so semantically identical states always produce the same input bytes. A second determinism constraint arises at the messaging boundary: Chrome serializes extension messages as JSON rather than structured clone [4], so binary payloads are base64-encoded on both sides of the hop. Storage is likewise binary-safe: compressed output is split into 64 KiB chunks and persisted in IndexedDB [5]. 

The resulting guarantee is narrow but testable: three captures of the same page produce one SHA-256 digest after three explicitly documented runtime-only fields (timestamp, tabId, heapSnapshotRef) are excluded. Chapter 3 defines this digest and its exclusion set. 

#### 2.1.5 Manifest V3 Runtime Constraints 

Manifest V3 (MV3 — Chrome's current extension rules) replaced persistent background pages with event-driven service workers [4]. A service worker has no Worker constructor, so compression cannot be hosted there; the prototype places the zstd worker in an offscreen document and relays messages through chrome.runtime.sendMessage [4]. This is a runtime constraint, not a design preference, and it explains the four-context architecture (popup, background, content script, offscreen host) described in Chapter 3. 

Extension messaging is JSON-serialized [4]; therefore every binary transfer crosses the message boundary as base64. IndexedDB provides the only local persistent store with the required capacity and binary safety [5], and its asynchronous transaction model fits the chunked storage scheme. Taken together, these platform constraints determine the compression host, the serialization format, and the persistence layer. 

#### 2.1.6 Performance Measurement and Verification Metrics 

Browser performance studies commonly report process-level memory, CPU time, and latency percentiles. For a multi-process browser, per-process attribution is necessary to separate a tab's renderer from the fixed browser baseline [1], [10]. The thesis adopts four measurement primitives: 

- PSS / Working Set of the Chrome process tree, sampled repeatedly after a fixed warmup and quiescence period [10]; 

- nearest-rank p95, defined as t_( ⌈ 0.95n ⌉ ) over sorted latencies, avoiding interpolation; 

- ordinary least squares slope of sampled memory over stress-cycle index, normalized to percent per cycle; 

- SHA-256 digest equality for byte-determinism [9]. 

Thresholds are fixed before execution and recorded in each run's environment file, so a result is always judged against a stated bar. The verification suite is deterministic and contains no 

machine-learning or probabilistic component, consistent with the governing constraint of the study. 

#### 2.1.7 Theoretical Context: Cognitive Offloading 

Cognitive-offloading theory describes how people use external actions or resources to reduce demands on internal cognition [23]. Work on digital externalization develops this account for digital tools, and experiments have examined people's willingness to offload parts of attentiondemanding tasks to an algorithm [24], [25]. An open page may serve as an external cue or temporary store, providing a user-centered rationale for preserving selected context. This is theoretical context only: the present technical evaluation does not measure cognitive load, attention, productivity, or task performance, and it does not claim that the prototype improves those outcomes. 

#### 2.1.8 Permissions and Privacy Considerations 

Browser-extension APIs and permission guidance make access scope part of the research context. Tab metadata and page access are governed by API and host permissions, and Chrome recommends limiting permissions to those required [26]–[28]. Because URLs, titles, and form values can be sensitive, the captured fields, permission scope, local retention, and deletion policy are stated explicitly. The prototype excludes password and credit-card fields from capture in the implementation itself: the content script skips them (`isSensitiveField`), restore refuses to apply them (`isSensitiveElement`), test T02 asserts their absence from the stored payload, and test T11 verifies that sensitive fields stay untouched after a freeze/restore cycle (Chapter 3, Section 3.3.1; Chapter 4, Section 4.1.3). Snapshots remain in local IndexedDB only — there is no server copy — and a snapshot is deleted as soon as it has been restored. 

Taken together, these sources motivate the user context and distinguish the prototype from heap management, extension-performance studies, and broader state-persistence systems. They complement the technical synthesis and research gap that follow without duplicating the system pipeline or its measured results. 

### 2.2 Related Studies 

#### 2.2.1 User Studies of Tab Use and Page Management 

User studies add empirical context to the technical problem. Chang et al. examine the competing costs of keeping and closing browser tabs; Ma et al. study browsing clutter, habits, and coping strategies; and Rutishauser and Fritz examine how people organize and refind pages as their relevance changes over time [14], [18], [19]. Together, these studies show why tab count alone does not describe a user's task context. They motivate preserving selected page context, but they do not evaluate this prototype's memory reclamation or restoration accuracy. 

#### 2.2.2 Adjacent Technical Studies 

Related technical work addresses neighboring problems rather than the same end-to-end workflow. Kirisame et al. study JavaScript heap limits and garbage-collection trade-offs [15]; that work concerns memory management inside the runtime, not restoring selected page information after a renderer is discarded. Jin et al. examine performance effects across Chrome extensions and report that extension impact varies, supporting direct measurement of overhead rather than assuming an extension is resource-neutral [20]. 

#### 2.2.3 State Persistence and Replay Studies 

State-persistence and replay research also has a broader scope. Bellucci et al. study JavaScript state persistence for moving web applications across devices [21], while Mickens et al.'s Mugshot captures and replays JavaScript execution for debugging [22]. These efforts establish relevant approaches to continuity, but neither is equivalent to this study's bounded, local record of selected tab information. The present work therefore makes claims only about the fields and restoration checks defined in its methodology. 

#### 2.2.4 Existing Tab-Management Extensions and Distinction of the Proposed Prototype 

Auto Tab Discard is a relevant existing extension. Its Chrome Web Store description says that it discards inactive tabs using Chromeʼs native method and reports restoring a tabʼs scroll position and text-box content when the discarded state is released. It also describes configurable exclusions and rules for deciding which tabs may be discarded [29]. This means that restoration of selected user-visible fields is not, by itself, a unique claim of the present prototype. 

The Great Suspender is another relevant extension. Its repository describes automatically suspending tabs that have been inactive for a configured period to reduce memory and CPU use. The repository also documents an `IGNORE_FORMS` setting whose default is `true` , indicating that form-containing tabs may be excluded from suspension under the default configuration [30]. Its suspension workflow is related to the studyʼs goal of reducing the resources used by idle tabs, but the repository description does not establish the same explicit snapshot format or evaluation protocol used here. 

The proposed prototype is distinguished by the implementation and evaluation being tested: it captures a defined DOM representation, selected form values, and scroll offsets; canonicalizes and compresses the snapshot with fixed-level zstd; stores it in local IndexedDB chunks; and checks restoration, deterministic output, memory, storage, and latency against stated thresholds. These are differences in documented design and evaluation scope—not evidence that the prototype outperforms either extension. No direct, like-for-like benchmark against Auto Tab Discard or The Great Suspender was conducted in the reported experiments. 

|Approach|Inactive-tab mechanism|State handling described<br>in available source|Relation to this study|
|---|---|---|---|
|Auto Tab<br>Discard|Uses Chromeʼs native<br>tab-discard method,<br>according to its listing|Listing reports restoring<br>scroll position and text-box<br>content;offers discard<br>rules and exclusions|Closely related on native<br>discard and selected-state<br>return;this study specifies a<br>canonical compressed<br>snapshot and evaluates it with<br>a fixed test suite[29]|
|The Great<br>Suspender|Suspends inactive tabs<br>after an inactivity period|Repository documents a<br>default<br>`IGNORE_FORMS`<br>setting;it does not<br>describe the exact<br>snapshot-and-validation<br>pipeline evaluated here|Related memory-saving<br>objective;different<br>documented suspension/state<br>policy and no head-to-head<br>benchmark in this study[30]|
|Proposed<br>prototype|Captures, compresses,<br>stores a selected-state<br>snapshot, invokes<br>Chrome discard, and<br>restores on return|DOM representation, form<br>values, and scroll offsets<br>are explicitly stored and<br>checked within the stated<br>scope|Evaluated for determinism,<br>state restoration, memory,<br>latency, and storage on the<br>specified fixtures/platforms|

### 2.3 Synthesis of the Literature 

Taken together, these sources motivate the user context and distinguish the prototype from heap management, extension-performance studies, and broader state-persistence systems. They complement the technical synthesis and research gap that follow without duplicating the system pipeline or its measured results. 

|Area|Established in literature|Gap addressed by this thesis|
|---|---|---|
|Browser process<br>model|Site isolation creates independent renderers<br>with a fixed baseline[1], [2]|Attribute savings to renderers vs.<br>baseline|
|Native tab<br>unloading|Reclaims memory;some extensions report<br>restoring selected fields such as scroll and<br>text-box content[2], [3], [29]|Evaluate the prototypeʼs explicit<br>snapshot, compression, and<br>restoration checks without claiming<br>that no tool restores any state|
|Session restore|Saves URLs/history, not live page state[3]|Serialize DOM, forms, and scroll<br>explicitly|
|Deterministic<br>compression|zstd is lossless and byte-stable[7]|Canonical serialization plus<br>message-safe binary transport|
|MV3runtime|Service workers cannot host Workers;JSON<br>messaging;IndexedDB[4], [5]|Four-context architecture with<br>offscreen compression host|
|Measurement|PSS apportions shared pages;Working Set<br>does not[10]|Label the metric per run and avoid<br>cross-OS comparison|

|Area|Established in literature|Gap addressed by this thesis|
|---|---|---|
|User studies/page<br>management|Studies examine tab retention, browsing<br>clutter, and changing page relevance[14],<br>[18], [19]|Motivate preserving selected<br>context;do not establish memory<br>or task-performance gains|
|Adjacent technical<br>work|Heap limits and extension performance<br>address runtime or extension overhead[15],<br>[20]|Distinguish these layers from post-<br>discard state restoration|
|State persistence<br>and replay|Prior work studies cross-device persistence<br>and deterministic replay[21], [22]|Contextualize, but do not equate<br>with a bounded local snapshot|
|Existing tab-<br>management<br>extensions|Auto Tab Discard reports native discard plus<br>scroll/text-box restoration;The Great<br>Suspender suspends inactive tabs and<br>documents a default setting to ignore tabs<br>with forms[29], [30]|The contribution is the specified<br>deterministic snapshot pipeline and<br>its controlled evaluation, not tab<br>discarding alone|
|Cognitive<br>offloading|Digital externalization offers a user-centered<br>theoretical rationale[23]–[25]|The present technical study does<br>not measure cognitive effects|
|Permissions and<br>privacy|Tab and host access are permission-bound;<br>guidance encourages least privilege[26]–[28]|State data scope and retention;do<br>not claim unverified exclusions|

### 2.4 Research Gap 

Existing browser features and extensions already discard or suspend inactive tabs, and Auto Tab Discardʼs product description reports restoration of selected scroll and text-box content. The research gap is therefore not the absence of tab-discard tools or any state restoration. Within the literature and product descriptions reviewed here, the study addresses a narrower evaluation gap: whether this prototypeʼs explicitly defined DOM/form/scroll snapshot, canonical lossless compression, local chunked storage, discard-and-restore sequence, and deterministic verification protocol meet their stated thresholds on the specified Linux and Windows test setups. The study does not claim that these features are unprecedented across all products, nor does it make a direct performance claim against extensions that were not tested head-to-head. 

The thesis contribution is therefore an integrated prototype plus a recorded verification protocol: 

1. a deterministic three-stage pipeline — capture, compress, terminate, then recall, decompress, restore; 

2. a formal memory model separating renderer memory from the fixed baseline; 

3. a cross-platform measurement backend that labels PSS and Working Set explicitly; 

4. a thirteen-test matrix (T01–T13) that maps every thesis claim to a recorded, threshold-gated result. 

Chapter 3 develops the design, the algorithms, the mathematical model, and the experimental methodology that operationalize this contribution. 

### 2.5 Conceptual Framework 

The study follows an Input–Process–Output (IPO) framework. The inputs define the page state and controlled test conditions; the process captures and restores a bounded snapshot; the outputs include both the restored visible state and the measurements used to evaluate the prototype. 

|INPUT|PROCESS|OUTPUT|
|---|---|---|
|Test page and eligible tab;<br>defined DOM, form, and<br>scroll fields;fixed extension<br>settings;Chrome Dev build<br>and operating-system<br>configuration;extension-<br>disabled baseline|Capture selected state → breadth-first<br>DOM representation and form/scroll<br>capture → canonical serialization → zstd<br>compression and lossless check → local<br>chunked storage → Chrome tab discard<br>→ on-return reload, decompression, and<br>restoration → field-by-field verification<br>and performance measurement|Restored selected page state;<br>raw/compressed record size;<br>memory and storage use;<br>capture/freeze and restore<br>latency;restoration accuracy;<br>determinism and repeated-<br>cycle results|

Framework flow: Defined inputs → deterministic capture/compress/store/discard/restore process → verified state and measured outcomes. 

The framework does not assume that a smaller compressed record automatically reduces whole-browser memory. Memory reclamation, saved-record size, storage, latency, and restoration accuracy are measured as separate outcomes. Results apply only to the tested pages, actions, browser builds, and operating-system setups. 

## CHAPTER 3 

### METHODOLOGY 

#### TL;DR — Chapter 3 

Goal: Free memory from idle tabs while keeping what the user sees. 

- How: CAPTURE → COMPRESS → STORE → TERMINATE, then ACTIVATE → LOAD → DECOMPRESS → RESTORE. 

- Why it works: Chrome kills the tab's process, so the operating system gets its memory back; the small saved blueprint is rebuilt only when needed. 

- Trust rule: No AI, no randomness: the same page always produces the same bytes. 

- How we prove it: Thirteen recorded tests (T01–T13) map every claim to a threshold and a measured number. 

This chapter explains how the Lossless Tab Optimization prototype was built and how it is tested. It starts with the user-visible story, then shows the parts, the math, and the experimental rules. Source paths appear only after an idea is explained. 

### 3.1 Research Design 

This study uses a controlled experimental design to evaluate a Chrome Manifest V3 extension that captures and restores selected tab information. The extension-enabled condition is compared with an extension-disabled baseline using the same Chrome Dev build, operatingsystem configuration, pages, and repeatable actions. The evaluation uses Linux and Windows 10, reports Linux PSS and Windows Working Set separately, and applies predeclared thresholds to the recorded tests. The study is limited to the specified fixtures, fields, browser builds, and test procedures; it does not treat saved-data size as a substitute for measured system memory. 

#### 3.1.1 Iterative Verification Methodology 

Development followed a measure–fix–remeasure cycle: each algorithmic change was validated by contract tests, then by the recorded T01–T13 suite. Failures were kept in the results archive as part of the experimental record (e.g. early T05/T06 fixture-weight issues, restore-mode bugs on framework pages, tab-id replacement across discard, and the corrected T11 bar described in Chapter 4). 

#### 3.1.2 Development Schedule 

|Weeks|Focus|Primary artifacts|
|---|---|---|
|1–3|State capture engine|Content injection, BFS flattening, form extraction|
|4–6|Lossless compression stage|WASM zstd bindings, Worker bridge, IndexedDB chunks|
|7–10|Lazy restoration module|Chunked decode, overlay vs full mode, idle batching|
|11–12|Heap proxy & integration|createLazyHeap, teardown hooks, auto-restore|
|13–14|Profiling & writing|T01–T13 harness, recorded runs, thesis write-up|

### 3.2 System Architecture / Design 

#### 3.2.1 System Overview 

Modern browsers assign an independent operating system process to each site partition (site isolation) [1], which protects security and stability but imposes a baseline memory cost of roughly 45–50 MB per idle renderer, in addition to a fixed browser process baseline of approximately 500 MB (browser, GPU, network service, and extension hosts) [2]. Native memory-saving features such as Chrome Memory Saver or Firefox Tab Unloading reclaim this memory by discarding the tab; however, discarding destroys the live session—DOM identity, unsubmitted form fields, and scroll position—unless the user re-enters the data after reload [3]. 

The proposed system reclaims the same memory while preserving the user-visible state. The full path is always the same: 

```
CAPTURE → COMPRESS → STORE → TERMINATE
                                 ↓ (idle time)
ACTIVATE → LOAD → DECOMPRESS → RESTORE (overlay or full)
```

Think of it as saving a small blueprint of the page, letting Chrome close the heavy process, and rebuilding only the parts the user can see when the tab is opened again. 

|Stage|Job (plain<br>language)|Input → Output|Why this stage<br>exists|Where to look|
|---|---|---|---|---|
|CAPTURE|Read the page's<br>visible structure,<br>forms, and<br>scroll.|Live page →<br>ordered node<br>list + form<br>values|Only code inside<br>the page can<br>read the live<br>DOM (page<br>element tree).|src/content/content.ts|
|COMPRESS|Shrink the saved<br>blueprint with<br>zstd.|Blueprint bytes<br>→ smaller bytes|A smaller file is<br>faster to store<br>and read back.|public/compression-worker.js|
|STORE|Keep the<br>compressed<br>bytes on disk.|Compressed<br>bytes →<br>IndexedDB<br>chunks|The snapshot<br>must survive a<br>closed process<br>or browser<br>restart.|src/storage/indexeddb.ts|
|TERMINATE|Let Chrome<br>close the tab's<br>process.|Tab →<br>discarded stub|This is the step<br>that actually<br>returns memory<br>to the computer.|src/background/background.ts|
|ACTIVATE|Notice the user<br>opened the tab<br>again.|Click → restore<br>request|Work should wait<br>until it is needed,<br>not run while the<br>tab is idle.|src/background/background.ts|
|LOAD|Read the saved<br>bytes back.|IndexedDB<br>chunks →<br>compressed<br>bytes|The file is split<br>into chunks; they<br>must be rejoined<br>in order.|src/storage/indexeddb.ts|
|DECOMPRESS|Rebuild the<br>original<br>blueprint.|Compressed<br>bytes →<br>blueprint|The stored bytes<br>are smaller;<br>restore needs<br>the original<br>content.|public/offscreen.js|
|RESTORE|Put forms and<br>scroll back on<br>the page.|Blueprint +<br>reloaded page<br>→ visible state|Without this<br>step, the tab<br>would reopen<br>but lose the<br>user's work.|src/restoration/restoration.ts|

Governing constraint. The system contains no machine learning, no artificial intelligence, no probabilistic heuristics, and no randomness. Every threshold is a named constant, every traversal order is fixed, and serialization sorts keys so that semantically identical states produce byte-identical output. This constraint is enforced both by design review and by automated contract tests that assert the absence of probabilistic code paths. 

##### What "lossless" means here (and what it does not)

The word is scoped to one payload: the snapshot that capture actually produces — the element tree, form values, and scroll offsets. That payload survives compression and storage byte-for-byte; decompressing it reproduces the exact bytes the compressor received (Section 3.3.2, tests T02 and T12). Everything outside the payload is outside the promise: the JavaScript heap, media position, cross-origin frames, and password/credit-card fields are never captured (Sections 3.2.1 and 3.3.1), so nothing claims to restore them. One capture-side limit is explicit rather than silent: text longer than `MAX_TEXT_PER_NODE` (64 KiB) per element is capped and flagged at capture (Section 3.2.2) — within that documented bound, what was captured is what comes back. 

##### Functional requirements addressed 

1. Capture the DOM tree of an inactive tab as a flat, ordered node descriptor array. 

2. Capture unsubmitted form control values (input, textarea, select) and exact scroll offsets [6]. 

3. Compress the serialized state losslessly with a deterministic codec [7]. 

4. Persist compressed chunks locally; terminate the renderer to reclaim process memory. 

5. Restore the tab on demand: overlay live state onto a reloaded page, or rebuild an empty DOM in bounded idle-time batches [8]. 

6. Preserve determinism: identical page state yields identical capture bytes across repeated freezes. 

##### Explicit non-goals (scope boundaries) 

|Excluded|Reason|
|---|---|
|In-page JavaScript heap (framework stores, media<br>position, canvas pixels)|Freeze terminates the process; restore reloads<br>the page|
|Live sockets, timers, audio|Sweep skips audible tabs; not serializable<br>without process life|
|Cross-origin iframes|Manifest sets all_frames: false; main frame only|
|Server-side or cloud storage|All snapshots remain in local IndexedDB|
|Adaptive/learned freeze policies|Determinism requirement; policy is fixed<br>constants only|

##### Lifecycle of a snapshot (the capture story, end to end)

One snapshot travels a fixed path from the moment a tab goes quiet to the moment its contents are back on screen. The stages in the table above are the machinery; this is the story they tell, in order — the same sequence every time, with no branches chosen at runtime.

1. **Waiting for idle.** A tab becomes *eligible* only when every named condition in the freeze control policy (Section 3.2.2) holds: not active, not pinned, not audible, not already discarded, not a browser-internal page, and untouched for at least 15 minutes. Two deterministic triggers fire the check — Chrome's idle state change and a 5-minute alarm fallback. Nothing predicts, learns, or scores; the policy is a fixed list of conditions.

2. **Capture (inside the page).** The background worker asks the tab's content script to walk the live DOM breadth-first into a flat, ordered descriptor list, read the values of form controls, and record the scroll offset (Section 3.3.1). Password and credit-card fields are skipped *at capture* — `isSensitiveField` returns true, so their values never enter the snapshot at all (Section 3.3.1).

3. **Compress and verify.** The blueprint is serialized canonically (`stableStringify`, Section 3.3.2), compressed with zstd at level 3, and immediately decompressed once to confirm the bytes come back identical before anything is trusted (Section 3.3.2).

4. **Store.** The verified bytes are split into 64 KiB chunks and written to local IndexedDB under the tab's key (Sections 3.2.3 and 3.3.2). There is no server copy: the snapshot lives only on this device.

5. **Terminate.** The extension asks Chrome to discard the tab. The renderer process exits and the operating system reclaims its memory — the step that actually saves RAM (Sections 3.3.3 and 3.6.1). The snapshot now waits, consuming nothing but disk space.

6. **Restore on return.** When the user opens the tab again, Chrome reloads the page from the network; the extension reads the chunks back, decompresses them (Section 3.3.3), and puts forms and scroll onto the reloaded document — the overlay path for populated pages, bounded batched hydration for empty ones (Section 3.3.3).

7. **Consume and clean up.** After a successful restore the snapshot is **deleted** (`deleteTabSnapshot` in `background.ts`), so a later discard can never resurrect stale state. The next freeze of the same tab starts the lifecycle again from step 1 with a fresh capture.

Failures never skip steps: if capture, compression, storage, or restore reports an error, the tab is left as it was and the failure is recorded by the harness (Chapter 4) rather than papered over. The only thing the lifecycle never touches is what it was told not to store — the JavaScript heap, media position, cross-origin frames, and sensitive form fields (Sections 3.2.1 and 3.3.1).

#### 3.2.2 System Architecture 

##### High-level architecture 

The prototype follows a layered MV3 architecture with four cooperating contexts: 

1. Popup UI (src/ui/popup.ts) — manual Freeze / Restore controls and status display. 

2. Background service worker (src/background/background.ts) — orchestration: eligibility policy, freeze/restore sequencing, idle sweeps, auto-restore on activation. 

3. Content script (src/content/content.ts) — capture and restore inside the pageʼs isolated world. 

4. Offscreen document + compression Worker (public/offscreen.js, public/compression-worker.js) — hosts the Emscripten-compiled zstd WASM module [7]. 

Storage is provided by IndexedDB through a thin key-value wrapper (src/storage/indexeddb.ts) [5]. 

Figure 3.1 shows the end-to-end architecture and the direction of each data hop. 

![Figure 3.1 — Lossless Tab Optimization: system architecture](docs/figures/figure3-1.svg)

Figure 3.1 — Lossless Tab Optimization: system architecture 

##### Message protocol 

Binary payloads cannot cross chrome.runtime.sendMessage as raw typed arrays because extension messaging uses JSON serialization rather than structured clone [4]. All binary data is therefore base64-encoded on every runtime hop; zero-copy Transferable posting is used only on the offscreen → Worker hop, where the structured clone algorithm applies. 

|Message|Direction|Payload|Reply|
|---|---|---|---|
|LTO_PING|background →<br>content|—|{ok}|
|LTO_CAPTURE_REQUEST|background →<br>content|tabId|{ok, state}|
|LTO_RESTORE_PUSH|background →<br>content|state|{ok, stats}|
|LTO_OFFSCREEN_PING|background →<br>offscreen|—|{ok}|
|LTO_OFFSCREEN_COMPRESS/<br>_DECOMPRESS|background →<br>offscreen|payloadB64|{ok, resultB64<br>}|
|LTO_FREEZE/LTO_RESTORE/<br>LTO_DELETE_SNAPSHOT|popup →<br>background|tabId|{ok, … }|

##### Freeze control policy (deterministic triggers) 

A tab is eligible for automatic freeze only if all of the following named conditions hold: 

- not the active tab; 

- not pinned; 

- not audible; 

- not already discarded; 

- URL is not a browser-internal page (chrome://, edge://, etc.); 

- lastAccessed age ≥ INACTIVITY_THRESHOLD_MIN = 15 minutes. 

Triggers: chrome.idle state change to idle/locked, plus a fallback chrome.alarms tick every CHECK_PERIOD_MIN = 5 minutes. No prediction model is used. 

##### Fixed system constants 

|Constant|Value|Plain meaning|What breaks if wrong|
|---|---|---|---|
|CHUNK_SIZE_BYTES|64KiB|Store the compressed<br>file in64KiB pieces.|Too small adds overhead;<br>too large hits storage<br>limits.|
|HYDRATION_BATCH_SIZE|100<br>nodes/frame|Build at most100page<br>elements per idle slice.|More nodes can block the<br>page.|
|LONG_TASK_BUDGET_MS|50ms|Never hold the main<br>thread longer than50ms<br>[8].|A longer slice becomes a<br>visible freeze.|
|MAX_TEXT_PER_NODE|64KiB|Cap text stored for one<br>element;flag truncation.|Unbounded text can blow<br>up the snapshot.|
|INACTIVITY_THRESHOLD_MIN|15min|A tab is eligible after15<br>minutes idle.|Too short freezes tabs the<br>user still needs.|
|CHECK_PERIOD_MIN|5min|Check for idle tabs every<br>5minutes.|Too often wastes CPU;too<br>rarely delays savings.|
|COMPRESSION_LEVEL|3|Use zstd level3every<br>time[7].|A different level changes<br>bytes and breaks<br>determinism.|
|Content-script ping budget|5s@ 100ms<br>poll|Wait up to5s for the<br>page helper.|Too short fails healthy<br>pages.|
|Tab-complete budget|10s|Wait up to10s after<br>reload.|Too short restores into a<br>half-loaded page.|

#### 3.2.3 Data Model 

##### Flat node descriptor 

The DOM is represented as a flat array rather than a nested tree object. A tiny saved state looks like this — a blueprint, not a copy of the whole computer memory: 

```
{
  "url": "http://x051.lto.test:8123/form.html",
  "html": "<html>...</html>",
  "forms": [{ "id": "f-name", "v": "typed-name-42" }],
  "scroll": [0, 1200]
}
```

The formal shape of one node is: 

```
interface FlatNodeDescriptor {
  id: number;          // dense BFS id; documentElement = 0
  parentId: number;    // parent BFS id; -1 for root
  tagName: string;     // upper-case tag, or "#text"
  attributes: Record<string, string>;
  textContent?: string;
}
```

Invariant (I1). For every non-root descriptor, `parentId < id` . 

Proof sketch. Nodes are assigned id in BFS dequeue order. A parent is always dequeued before any of its children are enqueued; therefore the parentʼs id is strictly smaller than every descendant id. ∎ 

Consequence: restoration may process domTree[0..N) in array order, looking up parents only in a single Map<id, Node> already populated by earlier indices—no recursion, no forward references, no second pass. 

Figure 3.2 illustrates BFS flattening of a simple document into the descriptor array. 

![Figure 3.2 — BFS DOM flattening and parent-before-child invariant](docs/figures/figure3-2.svg)

Figure 3.2 — BFS DOM flattening and parent-before-child invariant 

##### Serialized tab state 

```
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

##### Storage key scheme 

```
tab-<id>/meta           → { chunkCount, rawBytes, compressedBytes, timestamp, url, … }
tab-<id>/chunk-000000   → ArrayBuffer (≤ 64 KiB slice of the compressed stream)
tab-<id>/chunk-000001   → …
```

writeCompressedChunks deletes any previous snapshot for the same tab before writing, so stale chunks cannot linger; meta is written last (atomic visibility of a complete snapshot) [5]. 

### 3.3 Algorithm Design 

#### 3.3.1 State Capture Module 

Breadth-first DOM flattening 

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

##### Form control capture 

Controls are enumerated with document.querySelectorAll("input, textarea, select") in document order [6]. For each control a form key is derived: 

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

The |v= suffix prevents same-name toggle groups (radio lists, checkbox sets) from colliding and overwriting one anotherʼs state. 

Before any value is read, `isSensitiveField(el)` runs: password fields and credit-card inputs (`autocomplete` in the cc-number/cc-csc family) return true, and their values are skipped — they never enter the snapshot in the first place, and restore-side `isSensitiveElement` refuses to apply them even to an old payload that somehow contained one.

|Control|Stored as|
|---|---|
|checkbox/radio|boolean (.checked)|
|text/number/ …|string (.value)|
|password, credit-card|never captured (skipped at capture)|
|textarea|string|
|select (single)|string|
|select (multiple)|string[] (selected option values)|

In addition, formInputNodeIds[key] = bfsId records the authoritative BFS identity of each control so restore can match by identity rather than by fragile positional index. 

**Cost.** $O(F)$ for $F$ form controls, plus one attribute lookup per control. 

##### Snapshot assembly 

captureTabState combines URL, title, wall-clock timestamp, scroll offsets (scrollX, scrollY), the flat tree, form values, form node ids, and the storage prefix into a SerializedTabState. Live resources (WebSockets, timers, media playback) are intentionally excluded and documented as out of scope. 

#### 3.3.2 Lossless Compression and Persistence 

##### Canonical serialization (stableStringify) 

Plain JSON.stringify enumerates object keys in insertion order. Two semantically equal states that were built with different key insertion order would therefore yield different bytes and, after compression, different digests—breaking the determinism claim. 

Algorithm 2 — stableStringify(value) 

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

Property (D2). If _S_ 1 and _S_ 2 are semantically equal as JSON values (same structure, same leaf values), then `stableStringify(S₁) = stableStringify(S₂)` as strings, hence identical UTF-8 byte sequences. 

Proof. By structural induction: primitives map to the same JSON literals; arrays map elementwise; objects map over the sorted key set with equal values. Sorting removes dependence on insertion order. ∎ 

##### Compression pipeline and byte-determinism 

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

**zstd interface (WASM).** The worker allocates with `ZSTD_compressBound(|R|)`, copies $R$ into the Emscripten heap, calls `ZSTD_compress`, copies the result out with `.slice()` (the heap is reused), and frees allocations in a `finally` block. Decompression reads `ZSTD_getFrameContentSize` for the exact output length before `ZSTD_decompress` [7].

**Decompression is the exact reverse of the pipeline.** Every forward step has one inverse, and the inverses are applied in the opposite order:

```
C (stored chunks)                 // reverse step 6: rejoin chunks in index order
  → ZSTD_decompress(C)            // reverse step 5: zstd frame → bytes R [7], [31]
  → decodeUtf8(R)                 // reverse step 4: UTF-8 → canonical JSON text
  → JSON.parse(text)              // reverse step 3: text → value S′
  → compare with snapshot S       // S′ must equal S (T02, T12)
```

zstd's format is specified in IETF RFC 8878 [31]: a frame carries a header with the content size, one or more blocks, and an optional checksum, so the decompressor can verify it is reading what the compressor wrote. Losslessness means $S' = S$ exactly — not "close enough": the decompressed bytes are hashed (SHA-256 [9]) and compared with the hash of the bytes the compressor received. One boundary case deserves its own test: `public/compression-worker.js` allocates the output buffer from `ZSTD_getFrameContentSize`, and only when a frame does not declare its content size (−1) does it assume a fixed 4 MiB buffer — a frame whose real output exceeds that assumption would make `ZSTD_decompress` fail loudly rather than silently truncate. Frames written by this pipeline always declare their size, so a snapshot of any size decomposes into an exactly sized buffer; test **T12** (Chapter 4, Section 4.1.3) proves it with a generated fixture whose raw snapshot exceeds 4 MiB (4,909,795 bytes in the recorded run), asserting byte-identical SHA-256 round trips for every fixture, including that one.

**Property (T-det) — byte-identical output.** *For a fixed page state $S$ and fixed constants (level 3, key sort, UTF-8, chunk size), the compressed byte string $C = \mathrm{ZSTD}_3(\mathrm{UTF8}(\mathrm{stableStringify}(S)))$ is identical across executions.*

*Proof.* By (D2) the pre-image of the codec is a unique canonical string; UTF-8 encoding of a string is unique; zstd at a fixed level is a deterministic function of input bytes; chunk slicing is a pure function of $C$. ∎

*In plain terms:* the same page always compresses to the same bytes — no timestamps, no randomness, no hidden state — which is exactly what test T09 (Section 3.7.1) measures.

This property is empirically tested by T09 (Section 3.7.1): three freezes of the same page must yield one distinct SHA-256 after decompression, excluding only the three runtime-only fields `timestamp`, `tabId`, and `heapSnapshotRef`. 

##### Base64 hop and chunked store 

Because extension messaging is JSON-serialized, Uint8Array values would arrive as objects of the form {"0":12,"1":45,…}. All binary crossing runtime.sendMessage is therefore base64encoded. The encoder processes input in 32 KiB windows through String.fromCharCode to stay within engine argument limits. 

**Chunking.** For compressed length $C$: 

```
n_chunks = ⌈ C / 65536 ⌉ (C > 0), n_chunks = 1 if C = 0
```

`joinChunks` concatenates in index order into a single `Uint8Array` of length $C$ (total work $O(C)$). 

#### 3.3.3 Process Termination and Lazy Restoration 

##### Termination 

After a successful store, the background worker calls `chrome.tabs.discard(tabId)`. Chrome tears down the renderer process; the tab remains as a discarded stub. Observed effect: the renderer's PSS/Working Set contribution drops to zero — 100 % of that process's memory is reclaimed in measured runs. The frozen tab id is recorded in `chrome.storage.local["lto-frozen"]`. 

**Note.** Chrome may replace the tab id across a discard cycle (observed: 469897108 → 469897111). Restore therefore falls back to the newest snapshot with the same URL when a direct id lookup misses. 

##### Recall and decompression 

On activation (chrome.tabs.onActivated) or explicit Restore: 

1. Locate snapshot by tab id, else by URL fallback. 

2. readAllChunks() — sequential fill of a pre-allocated buffer of length meta.compressedBytes. 

3. Inverse compression path (base64 → offscreen → Worker → ZSTD_decompress → UTF-8 → JSON.parse). 

4. If the tab is discarded, chrome.tabs.reload and always wait for status === complete (10 s budget). Gating on the discarded flag alone is unsafe: Chrome flips discarded to false before handlers observe it. 

5. Wait for the content script (LTO_PING, 100 ms × 5 s). 

6. LTO_RESTORE_PUSH with the state. 

7. `deleteTabSnapshot()` — consumed snapshots are deleted so stale state cannot resurrect. 

Decompression is timed on every restore: the harness records `decompressMs` (the `ZSTD_decompress` call alone) next to the total restore time, so the cost of the reverse operation is visible rather than folded into a single number. The inverse in step 3 is the exact reverse of the pipeline in Section 3.3.2 — chunk rejoin, zstd frame decode per RFC 8878 [31], UTF-8 decode, `JSON.parse` — and the round trip must return byte-identical input (SHA-256 [9]), including snapshots larger than 4 MiB. Measured decompression metrics and the >4 MiB boundary test are reported in Chapter 4, Section 4.1.3 (test T12). 

##### Restore mode selection 

```
hasLiveDom ⇔ readyState ≠ "loading" ∧ |body.children| > 0
if hasLiveDom:  overlayRestore(state)     // normal path after network reload
else:           hydrateDOM(state, documentElement)
```

Overlay mode applies only form values (twice) and window.scrollTo. Rebuilding a live, framework-initialized DOM would duplicate UI and break framework-owned references—a defect observed and fixed during development on video-site fixtures. 

Full hydration rebuilds the DOM from the descriptor array in bounded batches (Section 3.3.3.4). 

Figure 3.3 contrasts the two restore paths. 

![Figure 3.3 — Restore mode selection: overlay vs. full hydration](docs/figures/figure3-3.svg)

Figure 3.3 — Restore mode selection: overlay vs. full hydration 

##### Batched DOM hydration 

Algorithm 3 — hydrateDOM(state, container) 

```
built ← Map<id, Node>
```

```
if state.domTree[0].tagName = "HTML" and container = documentElement:
    mountRootOntoExistingHtml ← true          // avoid nested <html>
clear container
```

```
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

##### Scheduling analysis. Number of batches: 

```
B = ⌈ N / 100 ⌉
```

Each batch materializes at most 100 nodes, then yields via requestIdleCallback({ timeout: 50 }) (fallback setTimeout(0)) [8]. The design goal—and the T08 assertion—is: 

```
maxBatchMs ≤ LONG_TASK_BUDGET_MS = 50 ms
```

so hydration itself does not force a long task on the main thread. By (I1), parents always appear earlier in the array than children, so built.get(parentId) is defined whenever the parent was emitted; the map is the only lookup structure required. 

Double form application. Page scripts may reinitialize fields after hydration; values are therefore applied once after the last batch and again on the following idle frame. 

##### Overlay identity recovery (buildLiveIdMap) 

In overlay mode the live DOM was never stamped with data-lto-id. To recover BFS identities, the algorithm replays captureʼs membership rules on the live tree: 

- drop comments; 

- drop whitespace-only text nodes; 

- do not descend into SKIP_TAGS; 

- do not descend into single-text-child elements (leaf fast-path); 

producing a live node list of length |L|. If |L| = |domTree|, the lists are zipped index-by-index; each pair must agree on tag name and parent link. Any mismatch returns null (dynamic page drifted), and callers fall back to key-based matching. 

Complexity. O(N) time, O(N) space for the live list and index map—same asymptotic cost as a single capture traversal. 

##### Three-tier form restoration 

|Tier|Mechanism|When it applies|
|---|---|---|
|1|BFS id via data-lto-id or buildLiveIdMap|Snapshot has formInputNodeIds and<br>structure matches|
|2|Key candidates#id, name, |v=,tag#index<br>(mirrors getFormKey)|Older snapshots or structural drift|
|3|Unapplied keys reported in missing[]|Control absent after reload|

applyFormValue sets .checked for toggles; for text inputs sets both .value and the value attribute (some frameworks read the attribute); textarea sets .value and .textContent; multiselect toggles opt.selected per saved value. Finally window.scrollTo(x, y) restores scroll (verification tolerance ±2 px). 

##### Proxy-based lazy heap reinitialization 

For deferred reinitialization of auxiliary state slices, the system exposes createLazyHeap(marshalled, loader): 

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

Property (D3). Loaded values are independent of access order: for keys _k_ 1, … , _km_ , each `loader.load(k)` is pure and invoked at most once; therefore the cache content after any access sequence is a function of the set of accessed keys only. ∎ 

This implements the thesisʼs deferred heap reinitialization concept: heavy slices can be 

unmarshalled on first touch rather than in a single blocking pass. 

### 3.4 Data Collection / Dataset Description 

#### 3.4.1 Instrumentation, Fixtures, and Data Collection 

Memory metrics. Linux: PSS from /proc/<pid>/smaps_rollup. Windows: Working Set (RSS) via PowerShell/CIM over the Chrome process tree. Each env.json records os, 

memory_metric, and memory_backend. PSS and Working Set are not comparable across OSes (Working Set counts shared pages in every process) [10]. 

- Per-tab attribution (T05). Distinct fixture hostnames (*.lto.test) force site isolation [1] so each tab has its own renderer. The harness finds the renderer whose post-freeze memory falls below 40% of its pre-freeze value and treats that pid as the attributed tab. 

- Fixtures. Deterministic HTML pages (empty, light, medium, form, heavy). The heavy fixture allocates and touches a multi-megabyte string heap (V8 cons-strings remain lazy until read), yielding a realistic resident heap per tab. 

- Drive path. The suite drives real Chrome over the DevTools Protocol, loads the unpacked extension via Extensions.loadUnpacked, and exercises the extension through its own popup message protocol—the same path a user triggers. 

### 3.5 Tools and Technologies 

#### 3.5.1 Toolchain 

|Concern|Choice|
|---|---|
|Language|TypeScript/ES2022+|
|Extension platform|Chrome Manifest V3 (service worker, offscreen, content scripts) [4]|
|Build|Vite(+extension bundling)|
|Runtime for tools/tests|Bun|
|Compression|zstd compiled to WASM via Emscripten[7]|
|Storage|IndexedDB via a thin key-value wrapper[5]|
|CI|GitHub Actions(Ubuntu+Windows):unit tests, typecheck, build|

### 3.6 Evaluation Metrics 

#### Mathematical Model and Evaluation Metrics 

##### 3.6.1 Process-tree memory model 

Let the browser process tree memory (PSS on Linux, Working Set on Windows) be 

n<br>M tree = B fixed + Mi<br>∑<br>i =1<br>

where B_fixed ≈ 500 MiB is the non-shrinking baseline (browser, GPU, network, extension hosts) and M_i is the resident memory of renderer i [1], [2]. 

Freezing a subset F ⊆ 1,…,n terminates those renderers, so M_i → 0 for i ∈ F (plus any residual attributable pages): 

M tree′ = B fixed + ∑ Mi + ε<br>i ∈/ F<br>

Figure 3.4 visualizes the memory composition before and after freezing all tabs. 

![Figure 3.4 — Process-tree memory before and after freeze (50 tabs)](docs/figures/figure3-4.svg)

Figure 3.4 — Process-tree memory before and after freeze (50 tabs) 

##### 3.6.2 Per-tab saving (claim: 90%) 

For a single attributed renderer with pre-freeze memory M^pre and post-freeze memory M^post: 

M pre − M post<br>savedprocess(%) = M pre × 100<br>

When the process exits, M^post = 0 and saved_process = 100%. 

Tree-level saving for the same event (conservative secondary metric, includes baseline dilution): 

pre post<br>M tree − M tree<br>savedtree(%) = × 100<br>M pre<br>

Ceiling on tree-level percentage. Even with perfect per-tab reclamation over all n tabs, 

\max saved_tree = (n M̄) / (B_fixed + n M̄) × 100 

For light pages ($\bar{M}$ small) the denominator is dominated by $B_{\text{fixed}}$, so the tree percentage cannot approach 80 %. This boundary is recorded honestly for light fixtures (47.01 %, run `20261125-072419`, restored to the record on 2026-12-08) and is why heavy fixtures (realistic multi-megabyte JS heaps per tab) are required to test the 80 % claim fairly. 

##### 3.6.3 Aggregate saving across 50 tabs (claim: 80%) 

∑ i Mi pre − ∑ i Mi post<br>savedagg(%) = M pre × 100<br>∑ i i<br>

Steady-state condition. Immediately after the last freeze, the extensionʼs service worker and offscreen document may hold transient memory (≈ +68 MiB for tens of seconds in run 20261208-linux-baseline-1). The harness therefore waits until sampling is stable (5 samples within 1%, minimum wait 40 s) before recording the pass/fail number; the transient figure is stored separately. 

##### 3.6.4 Idle overhead ratio 

With the extension loaded but unused: 

M with ext<br>ρ  = ≤ 1.10<br>M baseline<br>

##### 3.6.5 Latency percentiles (p95) 

For freeze latencies t_1,…,t_n sorted ascending, the nearest-rank percentile is 

p 95 = t (⌈0.95 n ⌉)<br>

The same definition is used for restore latencies and for the per-batch hydration times. Thresholds: freeze p95 ≤ 2000 ms, restore p95 ≤ 5000 ms, max batch ≤ 50 ms. 

##### 3.6.6 Leak slope over stress cycles (T10) 

Over c = 20 freeze/restore cycles, memory samples y_1,…,y_c are regressed on cycle index x_i = i-1 by ordinary least squares: 

∑ i ( xi − x ˉ)( yi − y ˉ) β ^<br>β ^ = , slope(%/ cycle ) = × 100<br>∑ i ( xi −) x ˉ 2 y ˉ<br>

Pass criterion: zero errors across all cycles and slope ≤ 1 %/cycle. 

##### 3.6.7 Determinism digest (T09) 

Let H(·) denote SHA-256 [9]. For three freezes of the same page, decompress each payload, strip the runtime-only fields timestamp, tabId, heapSnapshotRef, and require 

{ H ( S (1)),  H ( S (2)),  H ( S (3))} = 1<br>

Any varying field outside the exclusion set fails the test. 

#### Symbol key for Section 3.6 (read once, use for every formula) 

|Symbol|Meaning|
|---|---|
|M_tree|Total memory of the whole Chrome process tree.|
|B_fixed|Fixed browser baseline, about500MiB.|
|n|Number of tabs or number of measured runs, depending on the formula.|
|M_i|Resident memory of renderer i.|

|Symbol|Meaning|
|---|---|
|F|Set of frozen renderers.|
|ε|Small residual memory left after a renderer exits.|
|M^pre, M^post|One renderer's memory before and after freezing.|
|M_tree^pre, M_tree^post|Whole-tree memory before and after freezing.|
|M|Mean memory of one tab.|
|ρ|Idle overhead ratio(extension loaded but unused).|
|t_i|Sorted latency of run i;p_95uses nearest rank.|
|c|Number of stress cycles, c= 20.|
|y_i, x_i|Memory sample and cycle index(x_i=i-1)for run i.|
|x̄,ȳ|Means of x_i and y_i.|
|β̂|Ordinary-least-squares slope of memory on cycle index.|
|H(·)|SHA-256fingerprint of decompressed state.|
|S^(1),S^(2),S^(3)|The three normalized snapshots compared by T09.|
|C|Compressed byte length;chunk count is ⌈ C/65536⌉.|
|N|Number of DOM nodes to rebuild;batch count is ⌈ N/100⌉.|

Worked example (aggregate saving, run 20261208-linux-baseline-1). Before freezing, M_tree^pre = 2914935040 bytes = 2779.9 MiB. After steady state, M_tree^post = 580834304 bytes = 553.9 MiB. Using the saved-aggregate formula above: (2914935040 - 580834304)/2914935040 × 100 = 80.07%. That is the recorded T06 value. 

#### 3.6.8 Evaluation Claims and Mapping to Tests 

|Thesis claim|Test(s)|Operational definition|
|---|---|---|
|90 % memory reduction per<br>frozen tab|T05|Mean and p10 of per-renderer reclaim %|
|80 % total reduction across 50<br>open tabs|T06|Whole-tree saving % in steady state|
|Lossless state preservation|T02, T03, T04|Byte-equal HTML/forms; scroll ±2 px; correct mode;<br>no duplicated UI|
|Deterministic pipeline (no ML/AI)|T09, T10|Identical digests; zero leak slope|
|Usable latency/negligible idle<br>cost|T07, T08|Overhead ratio; freeze/restore p95; batch ≤ 50 ms|
|Freeze reliability|T01|Success rate on eligible tabs ≥ 95 %|
|Our freeze restores typed state and never stores<br>sensitive fields (vs Chrome's own discard)|T11|Same-tab A/B: Chrome reclaim ≥ 90 % of the renderer;<br>extension restores all typed values + scroll;<br>password/credit-card fields untouched (Chrome's own<br>restoration recorded, not gated)|
|Lossless compression incl. snapshots past 4 MiB|T12|Stored chunks == compressed bytes; SHA-256 round trip<br>equal; raw state > 4 MiB for the generated fixture|
|Capture/restore time grows linearly with page<br>size (O(N))|T13|Per-pair (time ratio)/(state-size ratio) ≤ 5 on<br>small/medium/large pages|

### 3.7 Testing Procedures 

#### 3.7.1 Test Matrix and Procedures 

Each test answers one question a person would actually ask. The exact threshold is stated before the measured value, so a reader can judge the result without trusting a label. Thresholds live in `THRESHOLDS` inside `verify.ts` and are copied into every `env.json`; every run, including failures, is kept under `results/verification/<run-id>/`. 

|ID|Friendly name|One-line purpose|Pass bar|
|---|---|---|---|
|T01|Does freeze actually<br>work?|Can we freeze real tabs<br>reliably?|≥ 95 % of eligible tabs|
|T02|Is restore byte-perfect?|After freeze and restore, is<br>the page identical?|HTML and forms equal; scroll<br>±2 px|
|T03|Right restore mode<br>every time?|Populated pages get overlay;<br>empty pages get full rebuild.|All three checks correct|
|T04|No duplicated page<br>content?|Did restore accidentally<br>double the UI?|Element-count ratio ≤ 1.10|
|T05|How much RAM does<br>one frozen tab free?|Per-tab savings against the<br>90 % claim.|Mean ≥ 90 %, p10 ≥ 90 %|
|T06|How much RAM do 50<br>frozen tabs free?|Whole-browser savings<br>against the 80 % claim.|≥ 80 %|
|T07|Is the extension heavy<br>when idle?|Memory cost just by having<br>it installed.|Ratio ρ ≤ 1.10|
|T08|Is freeze/restore fast<br>enough?|Near-worst-case latency and<br>long-task budget.|Freeze p95 ≤ 2000 ms;<br>restore p95 ≤ 5000 ms; batch<br>≤ 50 ms|
|T09|Is the pipeline<br>deterministic?|Same page → same bytes<br>every time.|1 distinct SHA-256|
|T10|Does memory leak over<br>time?|20 cycles; drift must stay<br>near zero.|0 errors; slope ≤ 1 %/cycle|
|T11|What does Chrome<br>restore by itself?|Native discard vs our freeze:<br>reclaim + state, side by side.|Reclaim ≥ 90 % both paths;<br>extension restores all values +<br>scroll; sensitive fields untouched<br>(Chrome's own timing-dependent<br>behavior is recorded, not gated)|
|T12|Does a >4 MiB snapshot<br>survive the round trip?|Compression correctness past<br>the 4 MiB boundary.|SHA-256 identical for every<br>fixture, incl. 4,909,795-byte<br>raw snapshot|
|T13|Does capture/restore<br>scale with page size?|Small, medium, large pages →<br>time grows slower than size.|Per-pair time ratio ≤ 5.0 ×<br>state-size ratio (both directions)|

##### T01 — Does freeze actually work? 

One-line purpose: Can we freeze real tabs reliably? 

The idea (story form): We open 50 ordinary tabs and freeze each one. A freeze only counts if Chrome stored a real snapshot. A tab that was auto-discarded before we reached it is excluded, not counted as a success. 

Setup: 50 light fixture tabs, each on its own subdomain; Linux PSS in the latest run. 

Procedure: 1. Open the tabs. 2. Activate the popup so fixture tabs stay discardable. 3. Send the extension's own freeze message for each tab. 4. Check that a snapshot exists. 

What we measure: Success rate, the share of eligible tabs that produced a snapshot (percent). 

Pass threshold: ≥ 95 % of eligible tabs — high enough that a user rarely sees a failed freeze, low enough to allow a rare auto-discard. 

How to read a pass: Freezing works on nearly every eligible tab. It does not prove that restore works or that memory was saved. 

Common confusion to avoid: A tab Chrome discarded on its own before our turn is excluded; it is not a failed freeze. 

##### T02 — Is restore byte-perfect? 

One-line purpose: After freeze and restore, is the page identical? 

The idea (story form): We type values into a form, scroll another page, freeze both, then restore them. We compare the page structure, every form value, and scroll offsets. Any difference is a failure. 

Setup: One form page and one dynamic page; HTML, form values, and scroll compared after restore. 

Procedure: 1. Type values and scroll. 2. Capture a "before" snapshot. 3. Freeze and restore both tabs. 4. Capture an "after" snapshot and compare. 

What we measure: HTML equality, form-value equality, and scroll offset difference (pixels). 

Pass threshold: HTML equal, forms equal, and scroll within ±2 px — small enough to be invisible to a user. 

How to read a pass: The visible page state survived the round trip. It does not prove that JavaScript heap state or media position survived. 

Common confusion to avoid: Restore-side identity attributes are removed before comparison; that is normalization, not lost content. 

##### T03 — Right restore mode every time? 

One-line purpose: Populated pages get overlay; empty pages get full rebuild. 

The idea (story form): A live page should keep its DOM and only get forms and scroll back. An empty page has nothing to overlay, so it must be rebuilt from the snapshot. We also freeze a tab, click it, and check that values return automatically. 

Setup: One populated form page and one empty page; Linux PSS. 

Procedure: 1. Type values on the form page. 2. Freeze and restore both pages. 3. Record which mode was used. 4. Freeze again, activate the tab, and check the typed value. 

What we measure: Restore mode name and whether auto-restore returned the typed value. 

Pass threshold: Form page → overlay; empty page → full; activation auto-restores the typed value. 

How to read a pass: Restore chooses the right path for each page type. It does not prove every DOM node was rebuilt in overlay mode. 

Common confusion to avoid: "Overlay" means the reloaded page stays; it does not mean the snapshot was skipped. 

##### T04 — No duplicated page content? 

One-line purpose: Did restore accidentally double the UI? 

The idea (story form): A failed restore can append a second copy of the page. We count elements before and after restore. A ratio near 1 means the page was not duplicated. 

Setup: Form, dynamic, and heavy fixture pages. 

Procedure: 1. Count elements and take screenshots. 2. Freeze and restore all three tabs. 3. Count again and compare. 

What we measure: Element-count ratio, after ÷ before (unitless). 

Pass threshold: ≤ 1.10 — allows small page-generated nodes, rejects a second copy of the UI. How to read a pass: No visible duplication. It does not prove pixel-perfect rendering. 

Common confusion to avoid: A ratio of 1 is the target; lower is not "better" if content was lost. 

##### T05 — How much RAM does one frozen tab free? 

One-line purpose: Per-tab savings against the 90 % claim. 

The idea (story form): Each fixture tab gets its own process. When we freeze one tab, that process should disappear. We attribute its earlier memory to that tab and measure how much came back. 

Setup: 8 heavy fixture tabs, one renderer per tab; Linux PSS. 

Procedure: 1. Warm up the extension. 2. Open the tabs and wait for memory to settle. 3. Freeze one tab at a time. 4. Find the renderer whose memory fell below 40 % of its earlier value and compute the reclaimed share. 

What we measure: saved_process (percent, Section 3.6.2) and a conservative tree-level share. 

**Pass threshold:** Mean ≥ 90 %, percentile 10 ≥ 90 % — the pass bar is the thesis claim itself; there is no margin below it. (Bar history: runs recorded before 2026-12-09 were judged against 70 %/60 %, which their stored `threshold` string still shows; the achieved mean/p10 of 100 %/100 % clears both the old and the current bar.)

How to read a pass: The renderer's memory was reclaimed. It does not say the whole browser fell by 100 %, because the fixed baseline remains. 

Common confusion to avoid: Per-tab 100 % and tree-level 66.81 % are different metrics, not a contradiction. 

##### T06 — How much RAM do 50 frozen tabs free? 

One-line purpose: Whole-browser savings against the 80 % claim. 

The idea (story form): We measure the whole Chrome tree with 50 heavy tabs open, freeze them all, wait for the extension workers to quiet down, then measure again. The difference is what the user actually gets back. 

Setup: 50 heavy fixture tabs, each with a realistic touched heap; Linux PSS in the latest run. Procedure: 1. Open 50 tabs. 2. Wait for steady state. 3. Freeze all tabs. 4. Wait at least 40 s for worker memory to settle. 5. Measure steady-state memory. 

What we measure: saved_agg (percent) from the whole-tree formula in Section 3.6.3. 

**Pass threshold:** ≥ 80 % — the pass bar is the thesis claim itself. (Bar history: runs recorded before 2026-12-09 were judged against a 50 % bar, which their stored `threshold` string still shows; several of those — 59.73 % to 79.61 % — would not clear today's bar. The light-page run at 47.01 % fails both.)

How to read a pass: A real reduction in whole-browser memory. It does not apply to light pages, where the fixed baseline dominates. 

Common confusion to avoid: PSS and Working Set are different rulers; do not compare the two percentages directly. 

##### T07 — Is the extension heavy when idle? 

One-line purpose: Memory cost just by having it installed. 

The idea (story form): An extension that saves memory must not waste it while doing nothing. We run the same 10 tabs twice: once with plain Chrome, once with the extension loaded but no freeze used. 

Setup: 10 medium fixture tabs, 15 s warmup, 30 samples every 2 s; Linux PSS. 

Procedure: 1. Run a baseline Chrome session. 2. Run an identical session with dist/ loaded. 3. Compare mean tree memory. 

What we measure: Idle overhead ratio ρ = memory with extension ÷ baseline memory (unitless). 

Pass threshold: ρ ≤ 1.10 — at most a 10 % cost for merely being installed. 

How to read a pass: Idle cost is small. It does not measure the benefit of freezing. 

Common confusion to avoid: T07 is about idle cost, not about savings. 

##### T08 — Is freeze/restore fast enough? 

One-line purpose: Near-worst-case latency and long-task budget. 

The idea (story form): An occasional slow run should not hide behind a fast average. We report p95 (percentile 95): line the runs up fastest to slowest and take the near-slow end. We also check that page rebuilding never blocks the browser for more than 50 ms at a time. 

Setup: 8 medium fixture tabs; timing and sampled CPU/memory from Linux PSS. 

Procedure: 1. Warm up the extension. 2. Freeze and restore each tab while sampling. 3. Collect timings and the largest hydration batch time. 

What we measure: Freeze p95 and restore p95 (milliseconds, ms) and maxBatchMs (ms). 

Pass threshold: Freeze p95 ≤ 2000 ms; restore p95 ≤ 5000 ms; batch ≤ 50 ms. 

How to read a pass: The near-worst case is acceptable and the main thread is not blocked. It does not mean every single run was this fast. 

Common confusion to avoid: p95 does not mean "95 % of the time it is faster than this"; it is the nearest-rank percentile defined in Section 3.6.5. 

##### T09 — Is the pipeline deterministic? 

One-line purpose: Same page → same bytes every time. 

The idea (story form): We freeze the same page three times. After decompression we remove three runtime-only fields (clock time and two Chrome-generated identifiers) and fingerprint the rest with SHA-256 (a unique digital fingerprint). One distinct fingerprint means the content never changed. 

Setup: One medium fixture page, three freeze cycles; no external randomness. 

Procedure: 1. Freeze the page. 2. Read the compressed chunks. 3. Decompress through the extension's own worker. 4. Normalize and hash. 5. Repeat twice more. 

What we measure: Number of distinct SHA-256 digests (count). 

Pass threshold: 1 distinct digest; no other field may vary. 

How to read a pass: Page content is byte-identical across freezes. It does not claim the three raw payloads were identical; the three runtime fields differ by design. 

Common confusion to avoid: Excluding timestamp, tabId, and heapSnapshotRef is deliberate and recorded in varying_fields. 

##### T10 — Does memory leak over time? 

One-line purpose: 20 cycles; drift must stay near zero. 

The idea (story form): A system can pass once and still leak slowly. We freeze and restore the same tab 20 times and fit a straight line through the memory readings. The slope says how much memory drifts each cycle. 

Setup: One medium fixture tab, 20 freeze/restore cycles; Linux PSS. 

Procedure: 1. Do a warmup cycle. 2. For each cycle, freeze, restore, probe the page, and sample memory. 3. Regress memory on cycle index. 

What we measure: OLS slope in percent per cycle (%/cycle) from Section 3.6.6, plus the error count. 

Pass threshold: 0 errors and slope ≤ 1 %/cycle — allows noise, rejects steady growth. 

How to read a pass: No upward memory drift was detected over 20 cycles. It does not prove behavior over thousands of cycles. 

Common confusion to avoid: A negative slope means memory went slightly down; it is not an error. 

**T11–T13** were added later on the adviser's request and are described in the matrix above; their stories, procedures, and recorded results are told together in Chapter 4, Section 4.1.3, because each of them compares or measures behavior that only shows up in the recorded runs.

#### 3.7.2 Unit and Contract Tests 

Complementing the CDP suite, Bun unit tests assert: 

- protocol constants stay in sync across modules; 

- hydration batching arithmetic ( ⌈ N/100 ⌉ ); 

- base64 round-trip through the offscreen relay in a Node VM; 

- absence of ML/probabilistic code in the source tree. 

#### 3.7.3 Summary of Chapter 3 

The proposed system is a deterministic MV3 extension that (1) flattens the DOM via BFS into a dense, parent-before-child descriptor array, (2) canonicalizes and losslessly compresses the snapshot with fixed-level zstd under a key-sorted serialization, (3) persists fixed-size chunks in IndexedDB and terminates the renderer to reclaim process memory, and (4) restores state through either a minimal overlay (forms + scroll) or a 100-node-per-idle-frame hydration schedule bounded by a 50 ms long-task budget. 

The mathematical model separates the non-shrinking browser baseline from per-renderer memory, yielding closed-form expressions for per-tab and aggregate savings, nearest-rank p95 latency bounds, and an ordinary-least-squares leak slope—exactly the quantities measured by the recorded verification suite. The recorded verification suite measures exactly these quantities; its design is specified in Section 3.7. 

## CHAPTER 4 

### RESULTS AND DISCUSSION 

### 4.1 Presentation of Results 

#### 4.1.1 Results at a Glance 

The table states the bar first, then the measured value. Values come from run `20261208-linux-baseline-1` (Linux, PSS, 2026-12-08) and run `20261208072554-windows` (Windows, Working Set, 2026-12-08), labelled by OS in each cell; both runs recorded T01–T10 on 2026-12-08. The three newer tests (T11–T13) were recorded later the same day in runs `20261208234157-linux` and `20261208234914-linux` and have their own evidence tables in Section 4.1.3. 

|Claim|Threshold|Measured|Pass/Fail|How to read this row|
|---|---|---|---|---|
|90 % per-tab<br>reduction|Mean ≥ 90 %, p10<br>≥ 90 %|Mean 100 %, p10<br>100 % (Linux and<br>Windows)|PASS|One renderer's memory<br>was fully reclaimed on<br>both OSes; tree-level delta<br>was 66.81 % (Linux PSS)<br>and 87.34 % (Windows<br>Working Set).|
|80 % across 50<br>tabs|≥ 80 %|Linux 80.07 % of<br>2779.9 MiB;<br>Windows 85.56 %<br>of 5342.2 MiB|PASS|Heavy fixtures were<br>needed; light pages gave<br>47.01 % in run<br>`20261125-072419`<br>(restored to the record on<br>2026-12-08). The two OS<br>percentages use different<br>metrics and are not<br>compared.|
|Lossless restore|HTML/forms<br>equal; scroll ±2<br>px; mode correct|All equal, max UI<br>ratio 1 (Linux and<br>Windows)|PASS|Visible state survived;<br>JavaScript heap state did<br>not.|
|Deterministic,<br>no AI|1 SHA-256; slope<br>≤ 1 %/cycle|Linux 1 hash,<br>−0.082 %/cycle;<br>Windows 1 hash,<br>−0.0693 %/cycle|PASS|Same content in, same<br>bytes out; no upward drift<br>over 20 cycles on either<br>OS.|
|Usable latency/<br>idle cost|Freeze p95 ≤<br>2000 ms; restore<br>p95 ≤ 5000 ms; ρ<br>≤ 1.10|Linux 19.2 ms /<br>149.7 ms, ρ =<br>1.0238; Windows<br>23.7 ms / 167.6 ms,<br>ρ = 1.063|PASS|Near-worst case is small<br>and idle cost is low on<br>both OSes; the four<br>numbers come from two<br>different memory metrics<br>and are not compared.|
|Freeze reliability|≥ 95 % of eligible<br>tabs|100 % (50/50) in<br>both runs|PASS|Freeze worked on every<br>eligible tab on both OSes.|

Limits that belong next to these claims: 

- The saved blueprint excludes JavaScript heap state, media position, and cross-origin frames. 

- Restore needs the page to reload; it depends on the network. 

- PSS (Linux) and Working Set (Windows) are different rulers; percentages from different operating systems are not comparable. 

- Light pages cannot reach 80 % tree-level saving because the fixed browser baseline dominates. 

- Snapshots stay on local disk; there is no server copy and no age-based deletion. 

#### 4.1.2 Recorded Results and Infographics 

The figures below convert the recorded JSON evidence into thesis visuals. Values come from the merged Linux run 20261208-linux-baseline-1 (T01–T10), the Windows run 20261208072554-windows (T01–T10), and the two standalone benchmarks 20261208-linuxbench-1 and 20261208083107-windows. Means are plain arithmetic means over the three benchmark trials; no weighting or interpolation is applied. Each operating system is recorded with its own metric — Linux PSS, Windows Working Set (RSS) — and each is presented on its own terms; Figure 4.3 places them side by side without mixing them. 

Figure 4.1 summarizes the ten-test core matrix (T01–T10); every tile carries the measured key value that was compared with its threshold. The three later tests, T11–T13, have their own evidence tables in Section 4.1.3. 

![Figure 4.1 — Verification matrix at a glance (run 20261208-linux-baseline-1, Linux PSS)](docs/figures/figure3-5.svg)

Figure 4.1 — Verification matrix at a glance (run 20261208-linux-baseline-1, Linux PSS) 

Figure 4.2 turns the standalone benchmark into a plain-browser vs. extension-browser comparison. The idle panel shows the cost of merely loading the extension; the freeze panel shows the memory actually reclaimed. 

![Figure 4.2 — Plain Chrome vs. extension (50 tabs, 3 trials, Linux PSS)](docs/figures/figure3-6.svg)

Figure 4.2 — Plain Chrome vs. extension (50 tabs, 3 trials, Linux PSS) 

Table 4.1 — Mean calculation sheet. Each mean is the arithmetic average of the three recorded trials; the last row derives the saving from the two mean masses, which reproduces the mean of the three per-trial percentages. 

|Quantity|Trial1|Trial2|Trial3|Mean<br>calculation|Mean|
|---|---|---|---|---|---|
|Plain live<br>memory(MiB)|2482.2|2476.7|2476.6|(2482.2 +<br>2476.7 +<br>2476.6) / 3|2478.5|
|Extension idle<br>memory(MiB)|2521.2|2516.6|2619.1|(2521.2 +<br>2516.6 +<br>2619.1) / 3|2552.3|
|Idle overhead<br>ratio|1.0157|1.0161|1.0575|(1.0157 + 1.0161<br>+ 1.0575) / 3|1.0298|
|Extension<br>frozen memory<br>(MiB)|502.4|501.6|498.6|(502.4 + 501.6<br>+ 498.6) / 3|500.9|
|Saving vs plain<br>(%)|79.76|79.75|79.87|(79.76 + 79.75<br>+ 79.87) / 3|79.8|
|Derived from<br>means(%)|—|—|—|(2478.5 −<br>500.9) / 2478.5|79.8|
|Freeze p95<br>(ms)|166.5|161.8|162.4|(166.5 + 161.8 +<br>162.4) / 3|163.6|

|Quantity|Trial1|Trial2|Trial3|Mean<br>calculation|Mean|
|---|---|---|---|---|---|
|Restore p95<br>(ms)|243.5|241.4|243.6|(243.5 + 241.4<br>+ 243.6) / 3|242.8|

Table 4.2 — Windows mean calculation sheet (run 20261208083107-windows, Working Set, 2026-12-08). Same arithmetic as Table 4.1, applied to the Windows recording of the same 50-tab, 3-trial benchmark. Working Set counts shared pages in every process, so these absolute masses run systematically higher than the Linux PSS masses of Table 4.1; the two sheets are independent evidence per platform, not a cross-platform comparison. 

|Quantity|Trial1|Trial2|Trial3|Mean<br>calculation|Mean|
|---|---|---|---|---|---|
|Plain live<br>memory(MiB)|4676.0|4692.8|4623.6|(4676.0 +<br>4692.8 +<br>4623.6) / 3|4664.1|
|Extension idle<br>memory(MiB)|4844.0|4869.3|4888.2|(4844.0 +<br>4869.3 +<br>4888.2) / 3|4867.2|
|Idle overhead<br>ratio|1.0359|1.0376|1.0572|(1.0359 +<br>1.0376 +<br>1.0572) / 3|1.0436|
|Extension<br>frozen memory<br>(MiB)|671.5|660.2|649.1|(671.5 + 660.2<br>+ 649.1) / 3|660.3|
|Saving vs plain<br>(%)|85.64|85.93|85.96|(85.64 + 85.93<br>+ 85.96) / 3|85.8|
|Derived from<br>means(%)|—|—|—|(4664.1 −<br>660.3) / 4664.1|85.8|
|Freeze p95<br>(ms)|43.2|47.1|44.3|(43.2 + 47.1 +<br>44.3) / 3|44.9|
|Restore p95<br>(ms)|221.5|221.4|217.5|(221.5 + 221.4<br>+ 217.5) / 3|220.1|

Figure 4.3 keeps the two operating systems visually separate: the Linux panel shows run 20261208-linux-baseline-1 (T06 80.07 %, PSS) and the Windows panel run 20261208072554-windows (T06 85.56 %, Working Set). Working Set counts shared pages in every process, so Windows percentages are systematically larger than Linux PSS percentages; the numbers are evidence for each platform independently, not for a cross-platform comparison. 

![Figure 4.3 — Same claim, two memory metrics: do not compare across OS](docs/figures/figure3-7.svg)

Figure 4.3 — Same claim, two memory metrics: do not compare across OS 

Figure 4.4 shows the latency results as smooth percentile curves, rendered with Vega-Lite monotone cubic interpolation so the axes and scales are accurate. The horizontal axis is the percentile, from fastest (0) to slowest (100). The vertical axis is time in milliseconds. The dashed line marks percentile 95 (p95), the near-worst case used by T08. Freeze ends at p95 = 19.2 ms and restore at p95 = 149.7 ms in run 20261208-linux-baseline-1 (2026-12-08); both are far below the 2000 ms and 5000 ms thresholds. The Windows run 20261208072554-windows records freeze p95 = 23.7 ms and restore p95 = 167.6 ms against the same thresholds; its curves are not plotted here, so this figure remains a single-platform (Linux) view. 

![Figure 4.4 — Curved percentile diagram of latency](docs/figures/figure3-8.svg)

Figure 4.4 — Curved percentile diagram of latency 

The same curves as plain text (generated with asciichart), so they remain readable without an image viewer: 

#### Terminal percentile curves 

Freeze latency (ms) by percentile 

```
19.20 ┤        ╭─
      19.03 ┤       ╭╯
      18.86 ┤      ╭╯
      18.69 ┤      │
      18.51 ┤   ╭──╯
      18.34 ┤  ╭╯
      18.17 ┤  │
      18.00 ┼──╯
```

Restore latency (ms) by percentile 

```
149.70 ┤        ╭─
     148.90 ┤        │
     148.10 ┤       ╭╯
     147.30 ┤     ╭─╯
     146.50 ┤  ╭──╯
     145.70 ┤  │
     144.90 ┤ ╭╯
     144.10 ┼─╯
```

#### 4.1.3 The three later tests: T11, T12, T13 

Three tests were added on the adviser's request after the core matrix was already recorded. They are Linux-only (memory numbers are PSS) and were recorded on 2026-12-08 in runs `20261208234157-linux` and `20261208234914-linux`; the first of those kept its recorded T11 failure, and the passing run followed the bar correction described below. Their stories, procedures, and measured values are told together here because each of them compares or measures behavior that only shows up in the recorded runs. 

##### 4.1.3.1 Chrome's native discard vs. our freeze/restore (T11) 

Same page, same typed state, two paths measured back to back. The bar covers this thesis's claims: Chrome's discard reclaims ≥ 90 % of the tab's renderer, and our freeze restores every typed value plus scroll while leaving password/credit-card fields empty. Chrome's own restoration is recorded, not gated — it is Chrome's behavior, not a claim of this thesis. 

| Path | Renderer reclaimed (PSS) | Typed values restored | Scroll restored | Sensitive fields |
|---|---|---|---|---|
| Chrome `chrome.tabs.discard()` (no snapshot) | 100 % (25.6 MiB → 0) | 8/8 | [0, 1200] — matches | **restored too** (password field came back) |
| Extension freeze + restore | 100 % (27.1 MiB → 0) | 8/8 | [0, 1200] — matches | untouched — never captured |

Two findings sit next to the pass: 

1. Chrome 161, once the tab has been hidden for a fixed 10 s dwell, brings back the typed form values — including the password field — and the scroll position on its own. An unrecorded trial that discarded within ~0.5 s of typing restored nothing, so this state is persisted by Chrome shortly after a tab is hidden; real auto-discard fires only after minutes of inactivity. The first recorded run (`20261208234157-linux`) failed because the original bar wrongly asserted "Chrome restores 0 typed values". That failure stays in the record; the corrected bar gates only this thesis's claims, and `20261208234914-linux` passes it. 
2. The privacy difference: Chrome restores what it stored — including the password — while our extension never captures password or credit-card fields at all, so nothing sensitive can be re-applied (or leaked from the snapshot) on either path. 

##### 4.1.3.2 Lossless compression round trip, incl. a >4 MiB snapshot (T12) 

Bar: every fixture's stored chunks equal the compressed bytes, SHA-256 of the decompressed payload equals SHA-256 of the exact bytes handed to zstd, restore reports decompression timing, and the generated large fixture's raw state exceeds 4 MiB — the fixed output buffer `public/compression-worker.js` assumes only for frames that do not declare their content size. Frames written by this pipeline always declare it, so this fixture proves the decompressor handles any declared size with byte-identical output. 

| Fixture | Raw bytes | Compressed | Ratio | Capture / compress / store (ms) | Restore decompress / total (ms) | SHA-256 round trip |
|---|---:|---:|---:|---|---|---|
| light.html | 5,517 | 913 | 0.166 | 4.0 / 2.2 / 0.7 | 1.4 / 134.7 | OK |
| medium.html | 20,426 | 2,593 | 0.127 | 4.2 / 2.3 / 0.6 | 1.8 / 133.8 | OK |
| heavy.html | 272,519 | 13,645 | 0.050 | 18.0 / 14.9 / 0.7 | 8.9 / 183.6 | OK |
| generated large (> 4 MiB) | 4,909,795 | 1,061,976 | 0.216 | 109.2 / 370.8 / 28.1 | 298.7 / 3,016.7 | OK |

For the large fixture the harness also read back the stored 64 KiB chunks itself (1,061,976 bytes — exactly the compressed size) and decompressed them independently (599 ms), reproducing the recorded SHA-256. Decompression is 9.9 % of the restore's total wall time; the rest is the page reload. 

##### 4.1.3.3 Capture/restore timing grows linearly with page size (T13) 

Bar: for each fixture pair, (time ratio) / (state-size ratio) ≤ 5 for both capture and total restore. Linear growth scores ≈ 1; quadratic growth would score ≈ the size ratio — 890× for the small→large pair here. Live element counts are recorded as the independent DOM-size view. 

| Size | Fixture | Elements | Raw bytes | Capture (ms) | Restore total (ms) |
|---|---|---:|---:|---:|---:|
| small | light.html | 53 | 5,517 | 3.1 | 123.6 |
| medium | medium.html | 204 | 20,426 | 4.3 | 134.7 |
| large | generated large | 1,175 | 4,909,795 | 81.7 | 2,115.2 |

| Pair | Size ratio | Element ratio | Capture ratio-of-ratios | Restore ratio-of-ratios |
|---|---:|---:|---:|---:|
| small → medium | 3.7× | 3.85× | 0.375 | 0.294 |
| small → large | 889.9× | 22.17× | 0.030 | 0.019 |
| medium → large | 240.4× | 5.76× | 0.079 | 0.065 |

Every ratio is far below the bar of 5 (maximum observed: 0.375 capture, 0.294 restore). Viewed against element counts instead of bytes, the largest ratio is 3.30 (medium→large capture) — still under the bar, and consistent with a fixed per-page overhead dominating the smallest page rather than with any superlinear term. This is the measured evidence for the O(N) claim in Section 3.6.8. 

### 4.2 Analysis of Results 

The recorded runs report that the tests met their stated thresholds on the tested fixtures and configurations. The 50-tab workload reclaimed 80.07% of whole-browser Linux PSS and 85.56% of Windows Working Set. These are separate operating-system measurements and must not be compared directly. The per-renderer result of 100% reclamation is also distinct 

from whole-tree savings because the browser-wide baseline remains after renderers are discarded. The three later tests complete the picture: Chrome's own discard reclaims the same renderer memory but restores state — including sensitive fields — on its own terms, while the extension restores exactly what it captured and nothing more (T11); compression stays byte-identical for snapshots past 4 MiB (T12); and capture/restore time grows in proportion to page size rather than faster (T13). 

The tests report matching HTML and form values, scroll within the stated tolerance, one normalized digest across repeated captures, and no upward memory drift across the 20-cycle test. The reported freeze/restore latency and idle-overhead ratios are below their thresholds. These results support the stated claims only for the tested pages, actions, browser builds, and measurement procedures; they do not establish full application-state preservation or performance on arbitrary websites. 

### 4.3 Comparison with Existing Methods 

The reported experiment compares the prototype with an extension-disabled Chrome baseline. It does not report a direct, like-for-like benchmark against Auto Tab Discard or The Great Suspender. Chapter 2 provides a descriptive comparison of their publicly documented behavior; those product descriptions are not experimental results. Consequently, this manuscript does not claim that the prototype is faster or more memory-efficient than either extension. 

### 4.4 Discussion 

The results indicate that, under the measured workload, the prototype can reclaim renderer memory while restoring the selected state included in its snapshot. They also show why the reported measures must remain separate: compressed snapshot size, storage use, perrenderer memory, whole-browser memory, latency, and field-level restoration answer different questions. Linux PSS and Windows Working Set use different accounting methods, so the platform results are reported independently. 

The evidence is bounded by the studyʼs explicit exclusions. The snapshot does not preserve the JavaScript heap, media position, cross-origin frames, live sockets, or server-side state. Restoration requires the page to reload and therefore depends on network availability. The results also do not establish user productivity or cognitive benefits, and the tab-management extensions reviewed in Chapter 2 were not tested head-to-head. 

### Appendix — Map to Source 

|Topic|Where to look|
|---|---|
|Why the system exists and what it excludes|docs/<br>chapter2-chapter3-thesis.md, Chapter2|
|Freeze/restore orchestration|src/background/background.ts|
|Page capture and message handling|src/content/content.ts|
|Snapshot compression relay|public/offscreen.js, src/workers/compression.bridge.ts|
|zstd worker|public/compression-worker.js, public/zstd/|

|Topic|Where to look|
|---|---|
|Chunk storage|src/storage/indexeddb.ts|
|Batched restore|src/restoration/restoration.ts|
|Verification harness and thresholds|tools/thesis-verify/verify.ts|
|Plain-browser vs.extension benchmark|tools/thesis-verify/bench.ts|
|Generated figures|tools/thesis-verify/figures.ts|
|Recorded runs, reports, and index|results/verification/,results/benchmark/|

### Draft Completion Note 

The supplied source material supports Chapters 1–4 in this F1-organized draft. Chapter 5 (Summary of Findings, Conclusions, and Recommendations) has not been added because it was not present in the supplied pages. The source pages remain unchanged. 

### References 

[1] Google Chrome Developers, “Site Isolation — Chromeʼs process model,” Chrome Security Documentation, accessed 2026. [Online]. Available: https://chromium.googlesource.com/chromium/src/+/main/docs/security/site-isolation.md 

[2] Google Chrome Developers, “Memory Saver and tab discarding,” Chrome Platform Status / Documentation, accessed 2026. 

[3] Mozilla Foundation, “Tab unloading and session restore,” Firefox Developer Documentation, accessed 2026. 

[4] Google Chrome Developers, “Manifest V3 — Service workers, offscreen documents, and messaging,” Chrome Extension Documentation, accessed 2026. [Online]. Available: https://developer.chrome.com/docs/extensions 

[5] Mozilla Developer Network, “IndexedDB API,” MDN Web Docs, accessed 2026. [Online]. Available: https://developer.mozilla.org/en-US/docs/Web/API/IndexedDB_API 

[6] WHATWG, “HTML Living Standard — Form control elements,” accessed 2026. [Online]. Available: https://html.spec.whatwg.org/ 

[7] Y. Collet, “Zstandard — Real-time data compression algorithm,” Facebook/Meta & zstd project, accessed 2026. [Online]. Available: https://facebook.github.io/zstd/ 

[8] WHATWG / W3C, “requestIdleCallback — Cooperative scheduling of main thread work,” W3C RequestIdleCallback Specification, accessed 2026. 

[9] NIST, “FIPS PUB 180-4: Secure Hash Standard (SHA-256),” National Institute of Standards and Technology, 2015. 

[10] Linux kernel documentation, “PSS and smaps_rollup — Proportional set size,” Documentation/filesystems/proc.rst, accessed 2026. 

[11] R. RenderHam, “lossless-tab-optimization-thesis” (prototype source repository), GitHub, 2026. [Online]. Available: https://github.com/RenderHam/lossless-tab-optimization-thesis 

[12] University of Antique, College of Computing and Information Sciences, Undergraduate Thesis Manual / Format Guidelines, Antique, Philippines (apply local edition as required by the college). 

[13] Chromium Project, “Memory usage backgrounder,” accessed 2026. [Online]. Available: https://www.chromium.org/developers/memory-usage-backgrounder/ 

[14] J. C. Chang, N. Hahn, Y. Kim, J. Coupland, B. Breneisen, H. S. Kim, J. Hwong, and A. Kittur, “When the tab comes due: Challenges in the cost structure of browser tab usage,” Proceedings of the 2021 CHI Conference on Human Factors in Computing Systems, 2021. https://doi.org/10.1145/3411764.3445585 

[15] M. Kirisame, P. Shenoy, and P. Panchekha, “Optimal heap limits for reducing browser memory use,” Proceedings of the ACM on Programming Languages, 6(OOPSLA2), 2022. https://doi.org/10.1145/3563323 

[16] Chrome for Developers, “Page Lifecycle API,” accessed 2026. [Online]. Available: https://developer.chrome.com/docs/web-platform/page-lifecycle-api 

[17] Chrome for Developers, “Chrome release channels,” accessed 2026. [Online]. Available: https://developer.chrome.com/docs/web-platform/chrome-release-channels 

[18] R. Ma, H. Lassila, L. Nurgalieva, and J. Lindqvist, “When browsing gets cluttered: Exploring and modeling interactions of browsing clutter, browsing habits, and coping,” Proceedings of the 2023 CHI Conference on Human Factors in Computing Systems, 2023, pp. 1–29. https://doi.org/10.1145/3544548.3580690 

[19] R. A. Rutishauser and T. Fritz, “From tabs to structures: Understanding and supporting web page management,” Proceedings of the 2026 CHI Conference on Human Factors in Computing Systems, 2026, pp. 1–18. https://doi.org/10.1145/3772318.3791979 

[20] B. Jin, H. Li, and Y. Zou, “Impact of extensions on browser performance: An empirical study on Google Chrome,” Empirical Software Engineering, vol. 30, Article 103, 2025. https://doi.org/10.1007/s10664-025-10633-1 

[21] F. Bellucci, G. Ghiani, F. Paternò, and C. Santoro, “Engineering JavaScript state persistence of web applications migrating across multiple devices,” Proceedings of the 3rd ACM SIGCHI Symposium on Engineering Interactive Computing Systems, 2011, pp. 105–110. https://doi.org/10.1145/1996461.1996502 

[22] J. Mickens, J. Elson, and J. Howell, “Mugshot: Deterministic capture and replay for JavaScript applications,” Proceedings of the 7th USENIX Conference on Networked Systems Design and Implementation, 2010. 

https://www.usenix.org/legacy/events/nsdi10/tech/full_papers/mickens-mugshot.pdf 

[23] E. F. Risko and S. J. Gilbert, “Cognitive offloading,” Trends in Cognitive Sciences, vol. 20, no. 9, pp. 676–688, 2016. https://doi.org/10.1016/j.tics.2016.07.002 

[24] A. Skulmowski, “The cognitive architecture of digital externalization,” Educational Psychology Review, vol. 35, Article 101, 2023. https://doi.org/10.1007/s10648-023-09818-1 

[25] B. Wahn, L. Schmitz, F. N. Gerster, and M. Weiss, “Offloading under cognitive load: Humans are willing to offload parts of an attentionally demanding task to an algorithm,” PLOS ONE, vol. 18, no. 5, e0286102, 2023. https://doi.org/10.1371/journal.pone.0286102 

[26] Chrome for Developers, “chrome.tabs API,” accessed 2026. https://developer.chrome.com/docs/extensions/reference/api/tabs 

[27] Chrome for Developers, “Declare permissions,” accessed 2026. https://developer.chrome.com/docs/extensions/develop/concepts/declare-permissions 

[28] Chrome for Developers, “Stay secure,” accessed 2026. https://developer.chrome.com/docs/extensions/develop/security-privacy/stay-secure 

[29] joue.quroi, “Auto Tab Discard,” Chrome Web Store, version 0.7.7, updated October 12, 2026. [Online]. Available: https://chromewebstore.google.com/detail/auto-tab- discard/jhnleheckmknfcgijgkadoemagpecfol. Accessed December 8, 2026. 

[30] greatsuspender/thegreatsuspender, “The Great Suspender,” GitHub repository and README. [Online]. Available: https://github.com/greatsuspender/thegreatsuspender. Accessed December 8, 2026. 

[31] IETF, “Zstandard Compressed Data Format,” RFC 8878, February 2021. [Online]. Available: https://www.rfc-editor.org/rfc/rfc8878 

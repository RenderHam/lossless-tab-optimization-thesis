# CHAPTER 1
# INTRODUCTION

> **TL;DR — read this first**
>
> - **Problem:** An idle browser tab can hold tens of megabytes of memory even when nobody is using it, and Chrome's own fix — discarding the tab — throws away what you typed and where you scrolled.
> - **Goal:** Give that memory back **without** losing the page's visible state.
> - **Method:** A Chrome extension (Manifest V3 — Chrome's current extension platform) saves a small blueprint of the tab (freeze), compresses it losslessly, lets the browser close the tab's process, and rebuilds the state only when the tab is opened again.
> - **What this chapter does:** States the problem, the research questions, the claims under test, the scope, and the definitions used later.
> - **Biggest limit:** Only selected page details are saved — not the page's JavaScript heap (the memory its scripts use while running), media position, or any server data.

## 1.1 Background of the Study

An open browser tab can hold more than the page's visible text. It may retain a rendered document, JavaScript objects, caches, and other process data. Chrome uses separate processes for browser functions and web content, and memory use can include data kept by individual processes as well as shared components. The amount varies by website and activity, so tab count alone cannot predict how much memory a browser will use [13].

People keep tabs open to return to information and continue tasks. Chang et al. interviewed 10 information workers, observed their open tabs over two weeks, and surveyed 103 participants [14]. They found competing reasons to keep tabs open, including interaction and emotional costs, and reasons to close them, including limits on attention and computer resources. This shows why users may hesitate to close a tab even when many open pages make browser use harder to manage.

Some technical research addresses browser memory without restoring an entire tab session. Kirisame et al. developed MemBalancer, a heap-limit method for V8, Chrome's JavaScript engine [15]. In tests on real websites, their prototype reduced average memory use by about 16 % while keeping garbage-collection time constant. This result concerns JavaScript heap management. It does not show whether selected page details can be saved and restored after a tab is unloaded.

Browsers also manage inactive pages through lifecycle features. Chrome can freeze a page, which suspends eligible tasks while leaving the page loaded, or discard it to release resources. A discarded page must be loaded again before it can be used. Chrome's developer documentation advises websites to save important application and view state before a page is frozen or discarded, as unsaved temporary data can be lost when the page reloads [16].

These approaches address separate parts of the problem. User research describes why people keep tabs open, JavaScript heap research targets memory use inside the browser engine, and browser lifecycle features freeze or unload inactive pages [14–16]. They do not establish whether a Chrome extension can save a defined set of tab details, compress that information without changing it, and restore it accurately when requested. That is the specific question tested here. The prototype works only with selected information that it can access and verify; it does not claim to copy a website's server data, a complete JavaScript heap, or every detail of a live page.

## 1.2 Problem Statement

People may keep several tabs open to preserve access to unfinished work, but inactive pages can still use computer resources. Browser freezing and discarding can reduce activity or release memory, yet a discarded page has to be loaded again and unsaved details may be lost. This study tests whether a Chrome extension can capture, losslessly compress, and restore selected tab information using Chrome's extension service worker model. Repeatable performance tests and benchmarks run on Linux and Windows 10. They measure saved-data size, memory and storage use, capture and restoration time, and restoration accuracy against the same Chrome Dev build and test workload with the extension disabled. The study reports measured results rather than assuming that compression reduces total browser memory use.

### Research Questions

1. Which selected tab details can the extension save and restore correctly?
2. How much smaller is the saved information after lossless compression?
3. How do memory use, storage use, freeze/restore time, and idle cost compare with the extension disabled?
4. Which test pages or user actions lead to missing or incorrect restored information?
5. Does the pipeline stay repeatable — the same page always produces the same saved data, and memory does not grow over repeated freeze/restore cycles?

### Claims Under Test

Each claim has a pass threshold that is fixed before testing; Chapter 3 states the full thresholds and the measured values.

| # | Claim | Pass threshold |
|---|---|---|
| 1 | **Per-tab reclamation (claim: 90 %).** Freezing a tab returns most of its renderer's memory. | Mean ≥ 90 %, 10th percentile ≥ 90 % |
| 2 | **Whole-browser reclamation (claim: 80 %).** Freezing 50 heavy tabs returns most of the browser's memory. | ≥ 80 % |
| 3 | **Lossless restore.** The restored HTML, form values, and scroll position match the captured state. | Byte-equal HTML and forms; scroll within ±2 px; correct restore mode; no duplicated UI |
| 4 | **Deterministic, no AI.** The same page always produces the same saved bytes; there is no machine learning and no randomness, and memory does not drift with use. | 1 distinct hash; leak slope ≤ 1 %/cycle over 20 cycles |
| 5 | **Usable speed and low idle cost.** Freeze and restore are fast enough to use, and merely loading the extension costs little memory. | Freeze p95 ≤ 2000 ms; restore p95 ≤ 5000 ms; idle overhead ratio ρ ≤ 1.10 |

### Proposed Process Overview

The prototype follows one pipeline, repeated for every tab:

```
CAPTURE → COMPRESS → STORE → TERMINATE
                              ↓ (idle time)
ACTIVATE → LOAD → DECOMPRESS → RESTORE
```

1. **Capture.** Save the page and session details the prototype is allowed to keep when a tab becomes inactive — the element tree, form values, and scroll position (together, the *snapshot*).
2. **Compress and check.** Shrink the snapshot with zstd, a standard lossless compressor, then decompress it once to verify the bytes come back identical.
3. **Store and terminate.** Keep the verified copy in local storage, then let Chrome discard the tab so its renderer process closes and the operating system gets that memory back.
4. **Restore and benchmark.** When the user returns, load the page, decompress the snapshot, and put the form values and scroll position back. Compare the result with the capture and record time, memory, and storage use.

The same test pages and tasks are used on Linux and Windows 10. The comparison baseline uses the same Chrome Dev build with the extension disabled. Exact browser builds, operating-system versions, test pages, and benchmark steps are recorded with the results and in the methodology (Section 3.9).

## 1.3 Objectives of the Study

### 1.3.1 Specific Objectives

1. Choose which tab information to support and select a reversible compression method for it.
2. Build the process that restores saved information when a user returns to a tab.
3. Implement the prototype for the latest available Google Chrome Dev release at test time, using a Manifest V3 extension service worker, and record its version and permissions.
4. Run repeatable benchmarks on Linux and Windows 10. Compare results with the extension-disabled baseline and measure saved-data size, memory and storage use, capture and restoration time, and accuracy against the pass thresholds stated in Chapter 3.
5. Record failed cases and identify pages, actions, or conditions the prototype does not support.
6. Demonstrate repeatability: verify that the same page always produces the same saved bytes and that memory does not grow across 20 freeze/restore cycles.

## 1.4 Scope and Limitations

The project covers a Chrome extension built on Manifest V3 (MV3) — Chrome's current extension platform, where background work runs in an extension service worker — and targets the latest available Google Chrome Dev release at test time. Google Chrome is the only browser in scope; Firefox, Edge, and other browsers are not tested or supported. Testing runs on Arch Linux (rolling release, kernel 7.3.5) and Windows 10. The exact Chrome build for each run, the test pages, and the benchmark steps are recorded with the results and in the methodology (Section 3.9). The extension-disabled baseline uses the same Chrome Dev build, operating system, pages, and tasks.

The prototype captures and compresses only the selected page and session information that it can access through supported extension interfaces. It does not copy a website's server-side data, all browser-internal state, or a complete JavaScript heap. "Lossless" applies only to the selected information being compressed. The pipeline uses no machine learning, no artificial intelligence, and no randomness: capture, compression, and restore are fixed steps, so the same input always produces the same output. The extension does not unload a page or release its live memory directly; it relies on Chrome's own discard step. Results therefore separate the size of the saved copy from measured browser and extension memory use, storage use, restoration time, and accuracy. Findings apply only to the tested Chrome Dev builds, the Arch Linux and Windows 10 configurations, pages, and actions.

## 1.5 Significance of the Study

**People using computers with limited memory.** The benchmarks show whether saving selected tab details makes it easier to return to unfinished work, and whether any convenience comes with extra storage use or wait time. The study reports the results rather than promising a benefit.

**Chrome extension developers.** The implementation and tests show which selected page details can be captured and restored with the extension service worker model, and where browser APIs or platform differences limit the approach.

**Researchers studying browser memory and tab management.** The documented test pages, baseline, measurements, and failure cases provide a clearer basis for repeating or extending this specific evaluation.

## 1.6 Definition of Terms

- **Baseline:** The comparison setup used to judge the prototype. In this study, it uses the same Chrome Dev build, operating system, pages, and tasks with the extension disabled.
- **Benchmark:** A repeatable test workload used to measure results such as memory use, storage use, and capture or restoration time.
- **Browser extension:** A small software component that adds functions to a browser through its supported extension interfaces.
- **Chrome Dev channel:** A Google Chrome release channel used for development and testing. Because its version changes, this study records the exact build used in each test [17].
- **Deterministic:** No AI and no randomness — the same input always gives the same output. The prototype's capture, compression, and restore steps are deterministic.
- **Discarding:** Unloading an inactive page to release resources. The tab may remain visible, but the page must be loaded again before use [16].
- **Extension service worker:** The extension's event-driven background component. It handles extension events and coordinates tasks such as the prototype's capture and restore steps [4].
- **Freezing:** Suspending eligible page tasks while the page remains loaded [16].
- **Idle overhead (ρ):** The ratio of browser memory with the extension loaded but unused to plain Chrome. The study passes if ρ ≤ 1.10.
- **JavaScript engine:** Software that reads and runs JavaScript code. Chrome uses V8 [15].
- **JavaScript heap:** The memory area managed by a JavaScript engine for objects used by running code [15].
- **Lazy restoration:** Waiting to restore saved information until the user returns to the tab.
- **Lossless compression:** Reducing data size in a way that allows the selected original data to be recovered exactly.
- **Memory use:** The amount of computer memory used by the browser, its processes, and the extension, measured using the procedure stated in the methodology.
- **p95 (percentile 95):** Line up the recorded runs from fastest to slowest; p95 sits near the slow end — about 1 in 20 runs is worse.
- **Restoration accuracy:** How closely the restored selected information matches what was captured.
- **Snapshot:** The saved blueprint of a tab: element tree, form values, and scroll position.
- **Tab information:** The specific page or session details selected for capture and restoration in this study.

## References

Numbers match the thesis-wide reference list at the end of Chapter 3.

[4] Google Chrome Developers, "Manifest V3 — Service workers, offscreen documents, and messaging," *Chrome Extension Documentation*, accessed 2026. [Online]. Available: https://developer.chrome.com/docs/extensions

[13] Chromium Project, "Memory usage backgrounder," accessed 2026. [Online]. Available: https://www.chromium.org/developers/memory-usage-backgrounder/

[14] J. C. Chang, N. Hahn, Y. Kim, J. Coupland, B. Breneisen, H. S. Kim, J. Hwong, and A. Kittur, "When the tab comes due: Challenges in the cost structure of browser tab usage," *Proceedings of the 2021 CHI Conference on Human Factors in Computing Systems*, 2021. https://doi.org/10.1145/3411764.3445585

[15] M. Kirisame, P. Shenoy, and P. Panchekha, "Optimal heap limits for reducing browser memory use," *Proceedings of the ACM on Programming Languages*, 6(OOPSLA2), 2022. https://doi.org/10.1145/3563323

[16] Chrome for Developers, "Page Lifecycle API," accessed 2026. [Online]. Available: https://developer.chrome.com/docs/web-platform/page-lifecycle-api

[17] Chrome for Developers, "Chrome release channels," accessed 2026. [Online]. Available: https://developer.chrome.com/docs/web-platform/chrome-release-channels

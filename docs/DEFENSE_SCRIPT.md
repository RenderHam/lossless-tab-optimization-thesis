# Defense Script — Oral Answers for the Panel

**Thesis:** Lossless State Compression and Lazy Restoration Algorithm for Browser Tab Memory Optimization  
**Authors:** Loverez · Dagumanpan · Villavert  
**Adviser:** Stephane Keller  

**How to use:** Speak the **Answer** blocks as written (or lightly in your own words). Keep **[beat]** pauses. Do not rush numbers—point at the slide/table when you say them. Time marks are targets, not scripts for speed-reading.

---

## Opening (60–90 seconds)

> Good morning/afternoon. We are presenting **Lossless State Compression and Lazy Restoration for browser tab memory optimization**.
>
> **Problem:** idle tabs still hold tens of megabytes each; Chrome’s own discard frees that memory but throws away what the user typed and where they scrolled.
>
> **Goal:** give the memory back **without** losing the visible session.
>
> **Method:** a Chrome MV3 extension that **captures** a small blueprint of the tab, **compresses** it losslessly, **discards** the process, and **lazily restores** forms, scroll, and structure when you return.
>
> **Evidence:** a recorded suite of tests—memory, fidelity, determinism, latency, and leak—on Linux and Windows, with all thresholds stated up front.
>
> We will cover the problem, the design, the results, and the limits. Thank you for your time.

---

## Q1 — “Where did your algorithm come from? What algorithm is this?”

**Time: ~45–60 s** · *This is the origin question—deliver it cleanly.*

> Thank you for the question.
>
> **[beat]**
>
> We do **not** claim a new graph algorithm from a single paper. What we contribute is a **deterministic composition** of established techniques, assembled to fill a **specific gap** we identified in Chapter 2.
>
> **The gap:** browsers can already free RAM by discarding a tab—but native discard and discard-based extensions **lose** DOM identity, form values, and scroll. Suspender-style extensions either replace the page or (in one famous case) created a **trust** problem when remote code changed. Prior heap work like **MemBalancer** shrinks the JavaScript heap **while the page stays alive**; it never terminates the process and saves no session state.
>
> **So the algorithm is three stages**, each chosen for a constraint:
>
> 1. **Capture** — a standard **breadth-first** walk of the DOM into a flat list with parent pointers, plus live form values and scroll. BFS gives us the invariant **parent id &lt; child id**, so restore is one ordered pass—no recursion.
> 2. **Compress and store** — **canonical JSON** with sorted keys so the same page always yields the same bytes, then **zstd** at a fixed level, then **64 KiB chunks** in IndexedDB. Compression makes the snapshot tiny; it does **not** free the live heap.
> 3. **Terminate and restore** — Chrome’s **`tabs.discard`** actually reclaims the renderer’s memory. On return we either **overlay** forms and scroll onto the reloaded page, or **rebuild** an empty DOM in batches of **100 nodes** per idle slice so we never force a long task over **50 milliseconds**.
>
> **In short:** BFS + deterministic serialization + zstd + native discard + lazy restoration—**utilized** under Manifest V3 rules, **measured** against fixed thresholds. Chapter 2 shows why prior work does not close that loop; Chapter 3 specifies it; Chapter 4 evaluates it.
>
> **[beat]** I can go deeper on any single stage if the panel wishes.

**If pressed — “So nothing is novel?”**

> The novelty is **not** inventing BFS or zstd. It is the **system contribution**: a defined state surface, a byte-stable pipeline that an extension can ship, and **reproducible evidence** that memory, fidelity, determinism, and latency claims hold—together—where discard-only or suspend-only approaches do not.

---

## Q2 — “Isn’t this just Chrome’s discard with extra steps?”

**Time: ~40 s**

> Chrome’s discard **frees memory**; it does **not** guarantee that unsubmitted forms, scroll, and page structure come back as a **contract**.
>
> In our own comparison—**test T11**—native discard’s restore behavior was **timing-dependent**: discarding within about half a second of typing restored nothing; discarding after a longer hidden dwell sometimes restored fields on its own. That is **browser luck**, not a design guarantee.
>
> Our freeze path **always** restores from a snapshot **we** created: capture → compress → store → discard → restore from **our** bytes. The extra steps are exactly what turns “maybe the browser remembers” into a **measurable, deterministic** guarantee.
>
> **[beat]** The RAM still comes from killing the process—the contribution is **state fidelity around** that kill.

---

## Q3 — “How much memory do you actually save?”

**Time: ~45 s** · *Point at the results table.*

> Two levels, and we keep them separate on purpose.
>
> **Per tab (T05):** when the attributed renderer exits, **process-level** reclaim is about **100%** of that process—comfortably above the **90%** claim we set for the tab’s own memory.
>
> **Fifty tabs (T06):** whole-tree saving depends on the workload. On **heavy, realistic** pages the latest Linux baseline recorded **80.07%** of **2780 MiB**; earlier runs landed in the **80–86%** band depending on OS and fixture—against a pass bar of **50%** and a thesis claim of about **80%**.
>
> **Tree-level percentages include the browser baseline**—roughly half a gigabyte that **never** shrinks. That is why light pages **cannot** hit 80%: we recorded that failure and **kept** it, because the ceiling formula in Chapter 3 predicts it.
>
> **[beat]** So: strong per-tab reclamation; aggregate 80% on heavy tabs; honest boundary on light tabs.

---

## Q4 — “What exactly is lossless here? You lose the JavaScript heap.”

**Time: ~40 s**

> Correct—and we state that in Chapter 1.
>
> **Lossless** means: for the **defined capture surface**—DOM structure, attribute set within caps, form values, scroll, URL, title—the round trip restores **equivalent** state. Tests T02–T04 check structural HTML, every form field, and scroll within **±2 pixels**, and that we do **not** duplicate the UI.
>
> We **do not** claim to freeze the live JavaScript heap, media position, canvas, or open sockets. Those die with the process by design.
>
> So the accurate sentence is: **lossless for selected visible state, not for the entire renderer address space.** We would rather be precise than over-claim.

---

## Q5 — “Why p95? Why not average latency?”

**Time: ~30 s**

> **p95** is the nearest-rank value at position **⌈0.95 n⌉** after sorting runs fastest to slowest—meaning about **one run in twenty** may be worse.
>
> Averages hide rare slow freezes. p95 answers the question an examiner cares about: *how bad does it get when it is not lucky?*
>
> On our Linux baseline, freeze p95 was about **19 ms** and restore about **150 ms**—far under the **2 s** and **5 s** bars. Hydration batches must stay under **50 ms** so we never force a long task.

---

## Q6 — “How do you know it is deterministic—no hidden randomness?”

**Time: ~35 s**

> Three layers:
>
> 1. **Design:** fixed BFS order, fixed reduction rules, **sorted-key** JSON, **fixed zstd level**—no ML, no heuristics, no RNG.
> 2. **Contract tests:** the suite asserts those constants and scans the source for probabilistic paths.
> 3. **Empirical (T09):** freeze the same page three times, strip only runtime fields—`timestamp`, `tabId`, `heapSnapshotRef`—and require **one** distinct SHA-256.
>
> Our runs record **exactly one** distinct hash. Same page in, same bytes out.

---

## Q7 — “Does it leak memory over time?”

**Time: ~25 s**

> **T10** runs **twenty** freeze/restore cycles and fits an ordinary least-squares slope in **percent per cycle**.
>
> Pass bar: **≤ 1 %/cycle** and **zero errors**.
>
> Measured slopes are near zero—e.g. **−0.082 %/cycle** on the latest Linux baseline—meaning no accumulation across cycles.

---

## Q8 — “What about security? Passwords in IndexedDB?”

**Time: ~35 s**

> Fair concern. Our capture **can** include password field values because we chose **losslessness** on the defined surface.
>
> Mitigations we can state honestly:
> - Snapshots stay in **local IndexedDB**—never uploaded by this design.
> - After restore, the snapshot is **deleted** so stale sensitive copies do not linger.
> - We **document** this as a limitation; a recommendation is optional **encryption at rest** in future work.
>
> We do not claim passwords are safe—we claim they are **local** and **explicitly disclosed**.

---

## Q9 — “Why a Chrome extension instead of patching the browser?”

**Time: ~30 s**

> The research question is: **can a distributable MV3 extension** do this with public APIs?
>
> A browser patch could reach more internals but would not answer that question and would not ship as a normal installable artifact. We accepted MV3’s limits—JSON messaging, no `Worker` in the service worker—and designed **around** them with base64 hops and an offscreen document.

---

## Q10 — “What is the biggest limitation?”

**Time: ~30 s** · *Answer with confidence; panels respect honesty.*

> The biggest limitation is **scope of state**: we preserve the **user-visible** surface, not the full JavaScript heap.
>
> Secondary limits, all in the manuscript:
> - restore of the page body needs **network** to reload the URL;
> - **main frame only**;
> - **Chrome only**;
> - light pages cannot reach **80%** tree-level savings because of the fixed browser baseline;
> - passwords may rest in local snapshots.
>
> We would rather list these than have the panel find them.

---

## Q11 — “How does Chapter 2 relate to what you built?”

**Time: ~35 s**

> Chapter 2 reviews process isolation, native discard, third-party discarders, session-state research, MemBalancer, zstd, and MV3—and closes with the **gap**: nobody closed the loop of **reclaim memory + defined state restore + repeatable measurement**.
>
> Every major choice in Chapter 3 answers a limitation from Chapter 2:
> - discard loses state → **we snapshot first**;
> - suspenders break trust or don’t keep the live document → **local, auditable blueprint**;
> - heap papers don’t kill the process → **orthogonal; we terminate**;
> - MV3 can’t host Workers in the SW → **offscreen + classic worker**.
>
> Chapter 4 is the evidence that the composition works under stated thresholds.

---

## Closing (30–45 seconds)

> To summarize:
>
> **Problem** — idle tabs waste memory; discard loses state.  
> **Contribution** — a deterministic freeze/restore pipeline: BFS capture, canonical lossless compression, native discard, lazy restoration—implemented as an MV3 extension.  
> **Evidence** — recorded tests for savings, fidelity, determinism, latency, and leak, with failures retained for integrity.  
> **Honesty** — selected state only; limits stated; no ML.
>
> We thank the panel for their questions and our adviser, **Mr. Stephane Keller**, for his guidance.

---

## Quick reference — numbers to have on your lips

| Topic | Say this |
|---|---|
| Per-tab claim | ~**100%** process reclaim; claim **90%** |
| 50-tab claim | **80.07%** of **2780 MiB** (Linux baseline); claim **~80%**; pass ≥ **50%** |
| Light-page fail | **~47%** recorded and **explained** by baseline ceiling |
| Freeze p95 | ~**19 ms** (Linux) · bar **2000 ms** |
| Restore p95 | ~**150 ms** (Linux) · bar **5000 ms** |
| Idle overhead ρ | ~**1.02–1.08** · bar **≤ 1.10** |
| Determinism | **1** SHA-256 over 3 freezes |
| Leak slope | ~**−0.08 %/cycle** · bar **≤ 1 %/cycle** |
| Batch budget | **100** nodes · **≤ 50 ms** |
| Constants | chunk **64 KiB** · idle **15 min** · zstd **L3** |

---

## Delivery tips

1. **Pause** after the thesis sentence in Q1—let the gap land before the three stages.  
2. **Never** say “we compress the heap.” Say “we snapshot; **discard** frees RAM.”  
3. If a number differs from the slide, **trust the slide** and say you will reconcile after the defense.  
4. If you don’t know: *“That is outside our measured scope; we can address it in recommendations.”*  
5. Eye contact per author on your section; one speaker leads Q1–Q3, rotate for method vs results.

---

*Pair with `adviser-qa-paper.md` for written form checks and `docs/chapter4.md` for exact figure cells before the defense date.*

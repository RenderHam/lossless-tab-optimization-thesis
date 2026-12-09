# Defense Notes — What to Say, Chapters 2–4

Brief talking points for the panel defense. Every number here is taken from
the recorded runs in `results/verification/` and `results/benchmark/` and
matches `manuscript-draft.md`.

---

## Chapter 2 — Review of Related Literature

**Say this (~30 seconds):**
"Chapter 2 shows that discarding tabs is not new — Chrome does it natively,
and extensions have done it for years. What was missing is a way to *keep the
user's state while the memory is freed*, and a rigorous way to prove it
works. That's the gap this thesis addresses."

**Hit these points:**

- **The pain is documented:** Chang et al. [14] and the cognitive-offloading
  studies [23]–[25] show people keep tabs open as external memory — so
  discarding a tab and losing its contents has a real cost.
- **Native discard (Chrome Memory Saver) frees memory but loses state** —
  reload brings back an empty page.
- **Kirisame et al. [15]** attack the same problem at the heap level
  (browser-side); we attack it at the extension level without modifying the
  browser.
- **Auto Tab Discard [29]** just automates Chrome's native discard — no
  snapshot, so forms and scroll are lost. **The Great Suspender [30]**
  replaced pages with placeholders (and had remote-code concerns). Our
  prototype stores a local, compressed snapshot instead.
- **The gap (say it precisely):** "Not the absence of discard tools — the
  absence of a *deterministic, threshold-gated evaluation* of a DOM/form/scroll
  snapshot pipeline with lossless compression."

**Likely question:** *"How is yours different from Auto Tab Discard?"*
→ "It reclaims the same memory but keeps no snapshot; we capture a
byte-verifiable snapshot first, so typed values, scroll, and structure come
back — and every claim is gated by a recorded test."

---

## Chapter 3 — Methodology

**Say this (~30 seconds):**
"The system is a Manifest V3 extension with one fixed pipeline: capture the
page as a flat tree with form values and scroll, compress it losslessly with
zstd, store it locally, let Chrome discard the process, and rebuild the page
on return. There is no machine learning and no randomness anywhere — every
threshold is a named constant."

**Hit these points:**

- **Deterministic by construction:** BFS flattening in document order
  (Property D1), canonical JSON serialization, zstd at fixed level 3 → the
  same page always produces the same bytes (Property T-det). Enforced by
  contract tests that assert *no probabilistic code exists* in the source.
- **"Lossless" is scoped:** it means the captured payload (tree + form values
  + scroll) round-trips byte-for-byte. The JavaScript heap, media position,
  cross-origin frames, and **password/credit-card fields are never
  captured** — stated as an explicit non-goal, not a silent omission.
- **Privacy:** sensitive fields are skipped at capture (`isSensitiveField`),
  refused at restore (`isSensitiveElement`), and asserted absent from the
  stored payload by T02.
- **Thirteen tests, thresholds fixed before testing** — and the bar *is* the
  claim (T05 mean/p10 ≥ 90 %, T06 ≥ 80 %). Failures are kept in the record,
  never deleted.
- **Decompression is the exact reverse pipeline** (chunks → zstd frame per
  RFC 8878 → UTF-8 → JSON), verified by SHA-256 — including a generated
  snapshot over 4 MiB.

**Likely question:** *"Why not just use compression + session restore?"*
→ "Chrome's session restore doesn't survive process termination with
form/scroll state, and it isn't verifiable — our pipeline hashes the exact
bytes so 'lossless' is a measured fact, not a promise."

---

## Chapter 4 — Results and Discussion

**Say this (~30 seconds):**
"Chapter 4 reports thirteen tests against their pre-declared bars. Every
claim passed on both machines: 100 % per-tab renderer reclamation, 80.07 %
across 50 heavy tabs on Linux and 85.56 % on Windows, byte-perfect restore,
millisecond latency, and zero memory drift over 20 cycles."

**Hit these numbers (only these — don't volunteer more):**

| Claim | Measured |
|---|---|
| Per-tab (bar 90 %) | mean 100 %, p10 100 % — both OSes |
| 50 tabs (bar 80 %) | Linux **80.07 %** (PSS) / Windows **85.56 %** (Working Set) — *separate metrics, never compared* |
| Speed (bars 2000/5000 ms) | freeze p95 **19.2 / 23.7 ms**, restore p95 **149.7 / 167.6 ms** |
| Idle cost (bar ρ ≤ 1.10) | **1.0238** Linux / **1.063** Windows |
| Reliability | 50/50 freezes, 1 distinct hash, leak slope slightly *negative* |

- **The three adviser-added tests:** T11 shows Chrome's own discard reclaims
  the same 100 % but restores the *password field too* — ours never stores it
  (privacy difference, and Chrome's behavior is recorded, not gated); T12
  proves byte-identical round trips past 4 MiB (4,909,795-byte snapshot);
  T13 shows time grows proportionally to page size (all ratios ≤ 0.375
  against a bar of 5) — the O(N) evidence.
- **Honesty points to volunteer once:** the light-fixture run at 47.01 % is
  in the record (heavy fixtures are required to test the 80 % claim fairly);
  the first T11 run failed and is kept; older runs keep their original
  recorded bar strings.
- **Boundaries:** results hold for the tested fixtures, Chrome Dev builds,
  and machines only — no claim of beating other extensions head-to-head, no
  claim about the JavaScript heap or arbitrary websites.

**Likely question:** *"80.07 % barely passes 80 % — is that honest?"*
→ "The bar was set before the run and equals the claim itself; the 47.01 %
light-fixture failure is also in the record, which is exactly why the
methodology requires heavy fixtures — the threshold wasn't moved after seeing
results."

---

**Closing line for all three:** "Every number in this thesis comes from a
recorded run that anyone can re-verify from the repository — including the
failures."

# CHAPTER 4
# RESULTS AND DISCUSSION

This chapter presents the recorded evidence for every claim of this thesis.
Each table states the bar first, then the measured value, so a reader can see
what was promised before what was observed. All values come from runs recorded
under `results/verification/` and `results/benchmark/`; every run keeps its own
memory metric — Linux records PSS, Windows records Working Set (RSS) — and
percentages from the two operating systems are never compared with each other.
Where a pass bar changed over the course of the project, older runs keep the
bar they were recorded against; those history notes appear next to the tables.

## 4.1 Results at a glance

The table states the bar first, then the measured value. Values come from run `20261208-linux-baseline-1` (Linux, PSS, 2026-12-08) and run `20261208072554-windows` (Windows, Working Set, 2026-12-08), labelled by OS in each cell; both runs recorded T01–T10 on 2026-12-08.

| Claim | Threshold | Measured | Pass/Fail | How to read this row |
|---|---|---|---|---|
| 90 % per-tab reduction | Mean ≥ 90 %, p10 ≥ 90 % | Mean 100 %, p10 100 % (Linux and Windows) | PASS | One renderer's memory was fully reclaimed on both OSes; tree-level delta was 66.81 % (Linux PSS) and 87.34 % (Windows Working Set). |
| 80 % across 50 tabs | ≥ 80 % | Linux 80.07 % of 2779.9 MiB; Windows 85.56 % of 5342.2 MiB | PASS | Heavy fixtures were needed; light pages gave 47.01 % in run `20261125-072419` (restored to the record on 2026-12-08). The two OS percentages use different metrics and are not compared. |
| Lossless restore | HTML/forms equal; scroll ±2 px; mode correct | All equal, max UI ratio 1 (Linux and Windows) | PASS | Visible state survived; JavaScript heap state did not. |
| Deterministic, no AI | 1 SHA-256; slope ≤ 1 %/cycle | Linux 1 hash, −0.082 %/cycle; Windows 1 hash, −0.0693 %/cycle | PASS | Same content in, same bytes out; no upward drift over 20 cycles on either OS. |
| Usable latency / idle cost | Freeze p95 ≤ 2000 ms; restore p95 ≤ 5000 ms; ρ ≤ 1.10 | Linux 19.2 ms / 149.7 ms, ρ = 1.0238; Windows 23.7 ms / 167.6 ms, ρ = 1.063 | PASS | Near-worst case is small and idle cost is low on both OSes; the four numbers come from two different memory metrics and are not compared. |
| Freeze reliability | ≥ 95 % of eligible tabs | 100 % (50/50) in both runs | PASS | Freeze worked on every eligible tab on both OSes. |

**Limits that belong next to these claims:**

- The saved blueprint excludes JavaScript heap state, media position, and cross-origin frames.
- Restore needs the page to reload; it depends on the network.
- PSS (Linux) and Working Set (Windows) are different rulers; percentages from different operating systems are not comparable.
- Light pages cannot reach 80 % tree-level saving because the fixed browser baseline dominates.
- Snapshots stay on local disk; there is no server copy and no age-based deletion.

## 4.2 Recorded results and infographics

The figures below convert the recorded JSON evidence into thesis visuals. Values come from the merged Linux run `20261208-linux-baseline-1` (T01–T10), the Windows run `20261208072554-windows` (T01–T10), and the two standalone benchmarks `20261208-linux-bench-1` and `20261208083107-windows`. Means are plain arithmetic means over the three benchmark trials; no weighting or interpolation is applied. Each operating system is recorded with its own metric — Linux PSS, Windows Working Set (RSS) — and each is presented on its own terms; Figure 4.3 places them side by side without mixing them.

**Figure 4.1** summarizes the ten-test core matrix (T01–T10; the three newer
tests T11–T13 have their own evidence tables in Section 4.3). Every tile
carries the measured key value that was compared with its threshold.

![Figure 4.1 — Verification matrix at a glance (run 20261208-linux-baseline-1, Linux PSS)](figures/figure3-5.svg)

**Figure 4.2** turns the standalone benchmark into a plain-browser vs. extension-browser comparison. The idle panel shows the cost of merely loading the extension; the freeze panel shows the memory actually reclaimed.

![Figure 4.2 — Plain Chrome vs. extension (50 tabs, 3 trials, Linux PSS)](figures/figure3-6.svg)

**Table 4.1 — Mean calculation sheet.** Each mean is the arithmetic average of the three recorded trials; the last row derives the saving from the two mean masses, which reproduces the mean of the three per-trial percentages.

| Quantity | Trial 1 | Trial 2 | Trial 3 | Mean calculation | Mean |
|---|---:|---:|---:|---|---:|
| Plain live memory (MiB) | 2482.2 | 2476.7 | 2476.6 | (2482.2 + 2476.7 + 2476.6) / 3 | **2478.5** |
| Extension idle memory (MiB) | 2521.2 | 2516.6 | 2619.1 | (2521.2 + 2516.6 + 2619.1) / 3 | **2552.3** |
| Idle overhead ratio | 1.0157 | 1.0161 | 1.0575 | (1.0157 + 1.0161 + 1.0575) / 3 | **1.0298** |
| Extension frozen memory (MiB) | 502.4 | 501.6 | 498.6 | (502.4 + 501.6 + 498.6) / 3 | **500.9** |
| Saving vs plain (%) | 79.76 | 79.75 | 79.87 | (79.76 + 79.75 + 79.87) / 3 | **79.8** |
| Derived from means (%) | — | — | — | (2478.5 − 500.9) / 2478.5 | **79.8** |
| Freeze p95 (ms) | 166.5 | 161.8 | 162.4 | (166.5 + 161.8 + 162.4) / 3 | **163.6** |
| Restore p95 (ms) | 243.5 | 241.4 | 243.6 | (243.5 + 241.4 + 243.6) / 3 | **242.8** |

**Table 4.2 — Windows mean calculation sheet (run `20261208083107-windows`, Working Set, 2026-12-08).** Same arithmetic as Table 4.1, applied to the Windows recording of the same 50-tab, 3-trial benchmark. Working Set counts shared pages in every process, so these absolute masses run systematically higher than the Linux PSS masses of Table 4.1; the two sheets are independent evidence per platform, not a cross-platform comparison.

| Quantity | Trial 1 | Trial 2 | Trial 3 | Mean calculation | Mean |
|---|---:|---:|---:|---|---:|
| Plain live memory (MiB) | 4676.0 | 4692.8 | 4623.6 | (4676.0 + 4692.8 + 4623.6) / 3 | **4664.1** |
| Extension idle memory (MiB) | 4844.0 | 4869.3 | 4888.2 | (4844.0 + 4869.3 + 4888.2) / 3 | **4867.2** |
| Idle overhead ratio | 1.0359 | 1.0376 | 1.0572 | (1.0359 + 1.0376 + 1.0572) / 3 | **1.0436** |
| Extension frozen memory (MiB) | 671.5 | 660.2 | 649.1 | (671.5 + 660.2 + 649.1) / 3 | **660.3** |
| Saving vs plain (%) | 85.64 | 85.93 | 85.96 | (85.64 + 85.93 + 85.96) / 3 | **85.8** |
| Derived from means (%) | — | — | — | (4664.1 − 660.3) / 4664.1 | **85.8** |
| Freeze p95 (ms) | 43.2 | 47.1 | 44.3 | (43.2 + 47.1 + 44.3) / 3 | **44.9** |
| Restore p95 (ms) | 221.5 | 221.4 | 217.5 | (221.5 + 221.4 + 217.5) / 3 | **220.1** |

**Figure 4.3** keeps the two operating systems visually separate: the Linux panel shows run `20261208-linux-baseline-1` (T06 80.07 %, PSS) and the Windows panel run `20261208072554-windows` (T06 85.56 %, Working Set). Working Set counts shared pages in every process, so Windows percentages are systematically larger than Linux PSS percentages; the numbers are evidence for each platform independently, not for a cross-platform comparison.

![Figure 4.3 — Same claim, two memory metrics: do not compare across OS](figures/figure3-7.svg)

**Figure 4.4** shows the latency results as smooth percentile curves, rendered with Vega-Lite monotone cubic interpolation so the axes and scales are accurate. The horizontal axis is the percentile, from fastest (0) to slowest (100). The vertical axis is time in milliseconds. The dashed line marks percentile 95 (p95), the near-worst case used by T08. Freeze ends at p95 = 19.2 ms and restore at p95 = 149.7 ms in run `20261208-linux-baseline-1` (2026-12-08); both are far below the 2000 ms and 5000 ms thresholds. The Windows run `20261208072554-windows` records freeze p95 = 23.7 ms and restore p95 = 167.6 ms against the same thresholds; its curves are not plotted here, so this figure remains a single-platform (Linux) view.

![Figure 4.4 — Curved percentile diagram of latency](figures/figure3-8.svg)

The same curves as plain text (generated with `asciichart`), so they remain readable without an image viewer:

**Terminal percentile curves**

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

## 4.3 New evidence: Chrome's own discard, compression round trip, and O(N) scaling

Three tests recorded on 2026-12-08 extend the matrix beyond T01–T10. All
three are Linux-only because they read PSS; on Windows they are skipped before
any run directory exists and are never recorded as failures. Runs:
`20261208234157-linux` (T11 fail, T12 pass, T13 pass) and
`20261208234914-linux` (T11 pass after the bar was corrected — see below).

### 4.3.1 Chrome's native discard vs. our freeze/restore (T11)

Same page, same typed state, two paths measured back to back. The bar covers
this thesis's claims: Chrome's discard reclaims ≥ 90 % of the tab's renderer,
and our freeze restores every typed value plus scroll while leaving
password/credit-card fields empty. Chrome's own restoration is recorded, not
gated — it is Chrome's behaviour, not a claim of this thesis.

| Path | Renderer reclaimed (PSS) | Typed values restored | Scroll restored | Sensitive fields |
|---|---|---|---|---|
| Chrome `chrome.tabs.discard()` (no snapshot) | 100 % (25.6 MiB → 0) | 8/8 | [0, 1200] — matches | **restored too** (password field came back) |
| Extension freeze + restore | 100 % (27.1 MiB → 0) | 8/8 | [0, 1200] — matches | untouched — never captured |

Two findings sit next to the pass:

1. Chrome 161, once the tab has been hidden for a fixed 10 s dwell, brings
   back the typed form values — including the password field — and the scroll
   position on its own. An unrecorded trial that discarded within ~0.5 s of
   typing restored nothing, so this state is persisted by Chrome shortly after
   a tab is hidden; real auto-discard fires only after minutes of inactivity.
   The first recorded run (`20261208234157-linux`) failed because the original
   bar wrongly asserted "Chrome restores 0 typed values". That failure stays
   in the record; the corrected bar (`e67ddbe`) gates only this thesis's
   claims, and `20261208234914-linux` passes it.
2. The privacy difference: Chrome restores what it stored — including the
   password — while our extension never captures password or credit-card
   fields at all, so nothing sensitive can be re-applied (or leaked from the
   snapshot) on either path.

### 4.3.2 Lossless compression round trip, incl. a >4 MiB snapshot (T12)

Bar: every fixture's stored chunks equal the compressed bytes, SHA-256 of the
decompressed payload equals SHA-256 of the exact bytes handed to zstd, restore
reports decompression timing, and the generated large fixture's raw state
exceeds 4 MiB — the fixed output buffer `public/compression-worker.js` assumes
only for frames that do not declare their content size. Frames written by this
pipeline always declare it, so this fixture proves the decompressor handles
any declared size with byte-identical output.

| Fixture | Raw bytes | Compressed | Ratio | Capture / compress / store (ms) | Restore decompress / total (ms) | SHA-256 round trip |
|---|---:|---:|---:|---|---|---|
| light.html | 5,517 | 913 | 0.166 | 4.0 / 2.2 / 0.7 | 1.4 / 134.7 | OK |
| medium.html | 20,426 | 2,593 | 0.127 | 4.2 / 2.3 / 0.6 | 1.8 / 133.8 | OK |
| heavy.html | 272,519 | 13,645 | 0.050 | 18.0 / 14.9 / 0.7 | 8.9 / 183.6 | OK |
| generated large (> 4 MiB) | 4,909,795 | 1,061,976 | 0.216 | 109.2 / 370.8 / 28.1 | 298.7 / 3,016.7 | OK |

For the large fixture the harness also read back the stored 64 KiB chunks
itself (1,061,976 bytes — exactly the compressed size) and decompressed them
independently (599 ms), reproducing the recorded SHA-256. Decompression is
9.9 % of the restore's total wall time; the rest is the page reload.

### 4.3.3 Capture/restore timing grows linearly with page size (T13)

Bar: for each fixture pair, (time ratio) / (state-size ratio) ≤ 5 for both
capture and total restore. Linear growth scores ≈ 1; quadratic growth would
score ≈ the size ratio — 890× for the small→large pair here. Live element
counts are recorded as the independent DOM-size view.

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

Every ratio is far below the bar of 5 (maximum observed: 0.375 capture,
0.294 restore). Viewed against element counts instead of bytes, the largest
ratio is 3.30 (medium→large capture) — still under the bar, and consistent
with a fixed per-page overhead dominating the smallest page rather than with
any superlinear term.

## 4.4 Summary of Chapter 4

The recorded evidence supports every claim in the matrix: full per-tab
reclamation on both operating systems, 80.07 % (Linux PSS) and 85.56 %
(Windows Working Set) across 50 heavy tabs, lossless visible-state restore,
byte-deterministic output with no drift, millisecond-class latency, and
perfect freeze reliability. The three new tests extend the picture: Chrome's
native discard reclaims the same memory but restores state on its own terms —
including sensitive fields — while our freeze restores exactly what it
captured and nothing more; compression is byte-identical for snapshots past
4 MiB; and capture/restore time grows in proportion to page size,
not faster.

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

[13] Chromium Project, “Memory usage backgrounder,” accessed 2026. [Online]. Available: https://www.chromium.org/developers/memory-usage-backgrounder/

[14] J. C. Chang, N. Hahn, Y. Kim, J. Coupland, B. Breneisen, H. S. Kim, J. Hwong, and A. Kittur, “When the tab comes due: Challenges in the cost structure of browser tab usage,” *Proceedings of the 2021 CHI Conference on Human Factors in Computing Systems*, 2021. https://doi.org/10.1145/3411764.3445585

[15] M. Kirisame, P. Shenoy, and P. Panchekha, “Optimal heap limits for reducing browser memory use,” *Proceedings of the ACM on Programming Languages*, 6(OOPSLA2), 2022. https://doi.org/10.1145/3563323

[16] Chrome for Developers, “Page Lifecycle API,” accessed 2026. [Online]. Available: https://developer.chrome.com/docs/web-platform/page-lifecycle-api

[17] Chrome for Developers, “Chrome release channels,” accessed 2026. [Online]. Available: https://developer.chrome.com/docs/web-platform/chrome-release-channels

---

[18] Y. Collet and M. Kucherawy, Ed., “Zstandard Compression and the ‘application/zstd’ Media Type,” RFC 8878, Internet Engineering Task Force, Feb. 2021. DOI: 10.17487/RFC8878.

[19] rNeomy, “Auto Tab Discard” (browser extension), GitHub, accessed 2026. [Online]. Available: https://github.com/rNeomy/auto-tab-discard

[20] D. Oemcke, “The Great Suspender” (Chrome WebExtension), 2016–2021, archived 2020. [Online]. Available: https://web.archive.org/web/20201106205338/https://github.com/deanoemcke/greatsuspender.github.io

---

*End of thesis draft.*

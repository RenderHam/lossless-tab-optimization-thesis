# Thesis verification report

- Run: `20261202051903`
- Generated: 2026-12-02T05:30:25.929Z

| Test | Name | Result | Key metric | Threshold |
|---|---|---|---|---|
| T01 | freeze success rate | **PASS** | success rate 100.0% | success rate >= 95% of eligible tabs |
| T02 | byte-exact fidelity after freeze/restore | **PASS** | html/forms/scroll equal | html == AND form values == AND scroll ±2px for every tab |
| T03 | restore mode correctness (+ auto-restore) | **PASS** | auto-restore ok | form page => overlay; empty page => full; activation auto-restores typed value |
| T04 | no duplicated UI after restore | **PASS** | max ratio 1 | max element-count ratio <= 1.1 |
| T05 | per-tab memory saving | **FAIL** | mean 0%, p10 0%, tree 0% | mean >= 70% and p10 >= 60% (claim: 90%) |
| T06 | aggregate memory saving across 50 tabs | **FAIL** | 0% of 0 MiB (transient 0%, 0 MiB/tab) | aggregate saving >= 50% (claim: 80%) |
| T07 | extension idle memory overhead | **FAIL** | ratio null | extension/baseline Working Set (RSS) ratio <= 1.1 (extension loaded, no freeze used) |
| T08 | freeze/restore latency and spikes | **PASS** | freeze p95 20.1ms, restore p95 173.5ms | freeze p95 <= 2000ms; restore p95 <= 5000ms; maxBatchMs <= 50ms |
| T09 | determinism of capture+compression | **PASS** | 1 distinct hash(es) | 3 freezes of the same page: identical rawBytes and identical SHA-256 of decompressed state minus runtime-only fields (timestamp, tabId, heapSnapshotRef); no other field may vary |
| T10 | stress: 20 freeze/restore cycles, leak check | **PASS** | slope 0%/cycle | 0 errors, all 20 cycles, slope <= 1%/cycle |

Records: 10 file(s), 3 not passing.

- **T05 fail**: 8 tab(s) unattributed or failed
- **T06 fail**: all tabs froze; steady 0.0% vs transient 0.0%; avg tab 0 MiB, baseline 0 MiB
- **T07 fail**: bench sessions use their own fresh profiles; Windows uses Working Set (RSS) because PSS does not exist there

Every test record (including failures) is a `T*.json` file next to this report.

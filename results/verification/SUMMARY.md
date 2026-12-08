# Verification suite — run index

- Generated: 2026-12-08T07:44:33.988Z
- Chrome: Chrome/161.0.8198.0
- Machine: 8 CPUs, 12067 MiB RAM
- Latest run platform: Windows — memory metric: Working Set (RSS)
- Linux records PSS; Windows records Working Set (RSS). Do not compare numbers across operating systems.
- Suite docs: `tools/thesis-verify/README.md`

## Thesis claims vs evidence

| Claim | Tests | Latest result | Evidence (all passing runs) |
|---|---|---|---|
| 90 % memory reduction per frozen tab — _per-tab renderer PSS (Linux) / Working Set (Windows) reclaimed (tree-level delta recorded as conservative secondary)_ | T05 | T05 PASS (`20261208-linux-baseline-1` · Linux)<br>T05 PASS (`20261208072554-windows` · Windows) | T05: mean 100%, p10 100%, tree 66.81% (`20261208-linux-baseline-1`)<br>mean 100%, p10 100%, tree 87.34% (`20261208072554-windows`) |
| 80 % total reduction across 50 open tabs — _whole-tree PSS (Linux) / Working Set (Windows) in steady state_ | T06 | T06 PASS (`20261208-linux-baseline-1` · Linux)<br>T06 PASS (`20261208072554-windows` · Windows) | T06: 80.07% of 2780 MiB (transient 77.63%, 45.9 MiB/tab) (`20261208-linux-baseline-1`)<br>85.56% of 5342 MiB (transient 83.02%, 91.7 MiB/tab) (`20261208072554-windows`) |
| Lossless restore — _byte-exact DOM/forms/scroll, correct restore mode, no duplicated UI_ | T02, T03, T04 | T02 PASS (`20261208-linux-baseline-1` · Linux)<br>T02 PASS (`20261208072554-windows` · Windows)<br>T03 PASS (`20261208-linux-baseline-1` · Linux)<br>T03 PASS (`20261208072554-windows` · Windows)<br>T04 PASS (`20261208-linux-baseline-1` · Linux)<br>T04 PASS (`20261208072554-windows` · Windows) | T02: html/forms/scroll equal (`20261208-linux-baseline-1, 20261208072554-windows`)<br>T03: auto-restore ok (`20261208-linux-baseline-1, 20261208072554-windows`)<br>T04: max ratio 1 (`20261208-linux-baseline-1, 20261208072554-windows`) |
| Deterministic pipeline (no ML/AI) — _identical bytes across freezes; no memory slope over cycles_ | T09, T10 | T09 PASS (`20261208060906-linux` · Linux)<br>T09 PASS (`20261208072554-windows` · Windows)<br>T10 PASS (`20261208-linux-baseline-1` · Linux)<br>T10 PASS (`20261208072554-windows` · Windows) | T09: 1 distinct hash(es) (`20261208-linux-baseline-1, 20261208060906-linux, 20261208072554-windows`)<br>T10: slope -0.082%/cycle (`20261208-linux-baseline-1`)<br>slope -0.0693%/cycle (`20261208072554-windows`) |
| Usable latency / idle cost — _extension overhead while loaded; freeze/restore p95_ | T07, T08 | T07 PASS (`20261208-linux-baseline-1` · Linux)<br>T07 PASS (`20261208072554-windows` · Windows)<br>T08 PASS (`20261208-linux-baseline-1` · Linux)<br>T08 PASS (`20261208072554-windows` · Windows) | T07: ratio 1.0238 (`20261208-linux-baseline-1`)<br>ratio 1.063 (`20261208072554-windows`)<br>T08: freeze p95 19.2ms, restore p95 149.7ms (`20261208-linux-baseline-1`)<br>freeze p95 23.7ms, restore p95 167.6ms (`20261208072554-windows`) |

## All runs

Failures stay in the record; a full reset happens only by owner decision (logged in PHASE.md).

| Run | Platform | Metric | Tests recorded | Outcomes | Report |
|---|---|---|---|---|---|
| `20261208-linux-baseline-1` | Linux | PSS | T01, T02, T03, T04, T05, T06, T07, T08, T09, T10 | T01 PASS, T02 PASS, T03 PASS, T04 PASS, T05 PASS, T06 PASS, T07 PASS, T08 PASS, T09 PASS, T10 PASS | [report.md](20261208-linux-baseline-1/report.md) |
| `20261208060906-linux` | Linux | PSS | T09 | T09 PASS | [report.md](20261208060906-linux/report.md) |
| `20261208072554-windows` | Windows | Working Set (RSS) | T01, T02, T03, T04, T05, T06, T07, T08, T09, T10 | T01 PASS, T02 PASS, T03 PASS, T04 PASS, T05 PASS, T06 PASS, T07 PASS, T08 PASS, T09 PASS, T10 PASS | [report.md](20261208072554-windows/report.md) |

## Latest status per test

| Test | Name | OS | Latest run | Result | Key metric | Passing evidence |
|---|---|---|---|---|---|---|
| T01 | freeze success rate | Linux | `20261208-linux-baseline-1` | **PASS** | success rate 100.0% | success rate 100.0% |
| T01 | freeze success rate | Windows | `20261208072554-windows` | **PASS** | success rate 100.0% | success rate 100.0% |
| T02 | byte-exact fidelity after freeze/restore | Linux | `20261208-linux-baseline-1` | **PASS** | html/forms/scroll equal | html/forms/scroll equal |
| T02 | byte-exact fidelity after freeze/restore | Windows | `20261208072554-windows` | **PASS** | html/forms/scroll equal | html/forms/scroll equal |
| T03 | restore mode correctness (+ auto-restore) | Linux | `20261208-linux-baseline-1` | **PASS** | auto-restore ok | auto-restore ok |
| T03 | restore mode correctness (+ auto-restore) | Windows | `20261208072554-windows` | **PASS** | auto-restore ok | auto-restore ok |
| T04 | no duplicated UI after restore | Linux | `20261208-linux-baseline-1` | **PASS** | max ratio 1 | max ratio 1 |
| T04 | no duplicated UI after restore | Windows | `20261208072554-windows` | **PASS** | max ratio 1 | max ratio 1 |
| T05 | per-tab memory saving | Linux | `20261208-linux-baseline-1` | **PASS** | mean 100%, p10 100%, tree 66.81% | mean 100%, p10 100%, tree 66.81% |
| T05 | per-tab memory saving | Windows | `20261208072554-windows` | **PASS** | mean 100%, p10 100%, tree 87.34% | mean 100%, p10 100%, tree 87.34% |
| T06 | aggregate memory saving across 50 tabs | Linux | `20261208-linux-baseline-1` | **PASS** | 80.07% of 2780 MiB (transient 77.63%, 45.9 MiB/tab) | 80.07% of 2780 MiB (transient 77.63%, 45.9 MiB/tab) |
| T06 | aggregate memory saving across 50 tabs | Windows | `20261208072554-windows` | **PASS** | 85.56% of 5342 MiB (transient 83.02%, 91.7 MiB/tab) | 85.56% of 5342 MiB (transient 83.02%, 91.7 MiB/tab) |
| T07 | extension idle memory overhead | Linux | `20261208-linux-baseline-1` | **PASS** | ratio 1.0238 | ratio 1.0238 |
| T07 | extension idle memory overhead | Windows | `20261208072554-windows` | **PASS** | ratio 1.063 | ratio 1.063 |
| T08 | freeze/restore latency and spikes | Linux | `20261208-linux-baseline-1` | **PASS** | freeze p95 19.2ms, restore p95 149.7ms | freeze p95 19.2ms, restore p95 149.7ms |
| T08 | freeze/restore latency and spikes | Windows | `20261208072554-windows` | **PASS** | freeze p95 23.7ms, restore p95 167.6ms | freeze p95 23.7ms, restore p95 167.6ms |
| T09 | determinism of capture+compression | Linux | `20261208060906-linux` | **PASS** | 1 distinct hash(es) | 1 distinct hash(es) |
| T09 | determinism of capture+compression | Windows | `20261208072554-windows` | **PASS** | 1 distinct hash(es) | 1 distinct hash(es) |
| T10 | stress: 20 freeze/restore cycles, leak check | Linux | `20261208-linux-baseline-1` | **PASS** | slope -0.082%/cycle | slope -0.082%/cycle |
| T10 | stress: 20 freeze/restore cycles, leak check | Windows | `20261208072554-windows` | **PASS** | slope -0.0693%/cycle | slope -0.0693%/cycle |

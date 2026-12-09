# Verification suite — run index

- Generated: 2026-12-09T00:00:38.153Z
- Chrome: Chrome/160.0.8171.0
- Machine: 8 CPUs, 11729 MiB RAM
- Latest run platform: Linux — memory metric: PSS
- Linux records PSS; Windows records Working Set (RSS). Do not compare numbers across operating systems.
- Suite docs: `tools/thesis-verify/README.md`

## Thesis claims vs evidence

| Claim | Tests | Latest result | Evidence (all passing runs) |
|---|---|---|---|
| 90 % memory reduction per frozen tab — _per-tab renderer PSS (Linux) / Working Set (Windows) reclaimed (tree-level delta recorded as conservative secondary)_ | T05 | T05 PASS (`20261208-linux-baseline-1` · Linux)<br>T05 PASS (`20261208072554-windows` · Windows)<br>T05 PASS (`20261125-083228` · unknown) | T05: mean 100%, p10 100%, tree 71.24% (`20261125-072140`)<br>mean 100%, p10 100%, tree 69.79% (`20261125-083228`)<br>mean 100%, p10 100%, tree 74.48% (`20261125-142656`)<br>mean 100%, p10 100%, tree 67.77% (`20261127223949`)<br>mean 100%, p10 100%, tree 86.6% (`20261202054846`)<br>mean 100%, p10 100%, tree 92.43% (`20261202061405`)<br>mean 100%, p10 100%, tree 65.12% (`20261206230142`)<br>mean 100%, p10 100%, tree 66.43% (`20261207-linux-thesis-1`)<br>mean 100%, p10 100%, tree 67.58% (`20261207024401`)<br>mean 100%, p10 100%, tree 66.81% (`20261208-linux-baseline-1`)<br>mean 100%, p10 100%, tree 87.34% (`20261208072554-windows`) |
| 80 % total reduction across 50 open tabs — _whole-tree PSS (Linux) / Working Set (Windows) in steady state_ | T06 | T06 PASS (`20261208-linux-baseline-1` · Linux)<br>T06 PASS (`20261208072554-windows` · Windows)<br>T06 PASS (`20261125-083228` · unknown) | T06: 59.73% of 1320 MiB (transient 48.78%, 18 MiB/tab) (`20261125-074200`)<br>80.49% of 2583 MiB (transient 74.47%, 43.7 MiB/tab) (`20261125-081732`)<br>79.34% of 2721 MiB (transient 76.19%, 44.7 MiB/tab) (`20261125-083228`)<br>79.25% of 2751 MiB (transient 76.16%, 45 MiB/tab) (`20261125-142656`)<br>80.51% of 2877 MiB (transient 78.26%, 47.7 MiB/tab) (`20261127223949`)<br>85.92% of 5573 MiB (transient 83.93%, 95.8 MiB/tab) (`20261202054846`)<br>86.07% of 5650 MiB (transient 84.05%, 97.4 MiB/tab) (`20261202061405`)<br>79.53% of 2790 MiB (transient 76.42%, 45.9 MiB/tab) (`20261206230142`)<br>79.61% of 2797 MiB (transient 76.55%, 45.8 MiB/tab) (`20261207-linux-thesis-1`)<br>80.84% of 2865 MiB (transient 78.56%, 47.7 MiB/tab) (`20261207024401`)<br>80.07% of 2780 MiB (transient 77.63%, 45.9 MiB/tab) (`20261208-linux-baseline-1`)<br>85.56% of 5342 MiB (transient 83.02%, 91.7 MiB/tab) (`20261208072554-windows`) |
| Lossless restore — _byte-exact DOM/forms/scroll, correct restore mode, no duplicated UI_ | T02, T03, T04 | T02 PASS (`20261208-linux-baseline-1` · Linux)<br>T02 PASS (`20261208072554-windows` · Windows)<br>T02 PASS (`20261125-083228` · unknown)<br>T03 PASS (`20261208-linux-baseline-1` · Linux)<br>T03 PASS (`20261208072554-windows` · Windows)<br>T03 PASS (`20261125-083228` · unknown)<br>T04 PASS (`20261208-linux-baseline-1` · Linux)<br>T04 PASS (`20261208072554-windows` · Windows)<br>T04 PASS (`20261125-083228` · unknown) | T02: html/forms/scroll equal (`20261125-065425, 20261125-070802, 20261125-083228, 20261125-142656, 20261127223949, 20261202045156, 20261202051903, 20261202054846, 20261202061405, 20261206230142, 20261207-linux-thesis-1, 20261207024401, 20261207164720, 20261208-linux-baseline-1, 20261208072554-windows`)<br>T03: auto-restore ok (`20261125-070802, 20261125-083228, 20261125-142656, 20261127223949, 20261202045156, 20261202051903, 20261202054846, 20261202061405, 20261206230142, 20261207-linux-thesis-1, 20261207024401, 20261207164720, 20261208-linux-baseline-1, 20261208072554-windows`)<br>T04: max ratio 1 (`20261125-065545, 20261125-070802, 20261125-083228, 20261125-142656, 20261127223949, 20261202045156, 20261202051903, 20261202054846, 20261202061405, 20261206230142, 20261207-linux-thesis-1, 20261207024401, 20261208-linux-baseline-1, 20261208072554-windows`) |
| Deterministic pipeline (no ML/AI) — _identical bytes across freezes; no memory slope over cycles_ | T09, T10 | T09 PASS (`20261208060906-linux` · Linux)<br>T09 PASS (`20261208072554-windows` · Windows)<br>T09 PASS (`20261125-083228` · unknown)<br>T10 PASS (`20261208-linux-baseline-1` · Linux)<br>T10 PASS (`20261208072554-windows` · Windows)<br>T10 PASS (`20261125-083228` · unknown) | T09: 1 distinct hash(es) (`20261125-083008, 20261125-083228, 20261125-143951, 20261127223927, 20261127223949, 20261202045156, 20261202051903, 20261202054846, 20261202061405, 20261206230142, 20261207-linux-thesis-1, 20261207024401, 20261208-linux-baseline-1, 20261208060906-linux, 20261208072554-windows`)<br>T10: slope -0.6915%/cycle (`20261125-083017`)<br>slope 0.0104%/cycle (`20261125-083228`)<br>slope 0.0139%/cycle (`20261125-143951`)<br>slope -0.4797%/cycle (`20261127223822`)<br>slope -0.0498%/cycle (`20261127223949`)<br>slope 0%/cycle (`20261202045156, 20261202051903`)<br>slope -0.0334%/cycle (`20261202054846`)<br>slope -0.0192%/cycle (`20261202061405`)<br>slope -0.0808%/cycle (`20261206230142`)<br>slope -0.0816%/cycle (`20261207-linux-thesis-1`)<br>slope -0.1131%/cycle (`20261207024401`)<br>slope -0.082%/cycle (`20261208-linux-baseline-1`)<br>slope -0.0693%/cycle (`20261208072554-windows`) |
| Usable latency / idle cost — _extension overhead while loaded; freeze/restore p95_ | T07, T08 | T07 PASS (`20261208-linux-baseline-1` · Linux)<br>T07 PASS (`20261208072554-windows` · Windows)<br>T07 PASS (`20261125-083228` · unknown)<br>T08 PASS (`20261208-linux-baseline-1` · Linux)<br>T08 PASS (`20261208072554-windows` · Windows)<br>T08 PASS (`20261125-083228` · unknown) | T07: ratio 0.9886 (`20261125-082014`)<br>ratio 1.0144 (`20261125-083228`)<br>ratio 0.1395 (`20261125-142656`)<br>ratio 1.0249 (`20261125-143951`)<br>ratio 1.0147 (`20261127224909`)<br>ratio 1.0242 (`20261202054846`)<br>ratio 1.0799 (`20261202061405`)<br>ratio 1.0168 (`20261206230142`)<br>ratio 1.0001 (`20261207-linux-thesis-1`)<br>ratio 1.0366 (`20261207024401`)<br>ratio 1.0238 (`20261208-linux-baseline-1`)<br>ratio 1.063 (`20261208072554-windows`)<br>T08: freeze p95 18.3ms, restore p95 152.3ms (`20261125-082658`)<br>freeze p95 19.8ms, restore p95 150.0ms (`20261125-083228`)<br>freeze p95 21.5ms, restore p95 741.2ms (`20261125-143951`)<br>freeze p95 20.4ms, restore p95 148.9ms (`20261127223949`)<br>freeze p95 13.0ms, restore p95 165.7ms (`20261202045156`)<br>freeze p95 20.1ms, restore p95 173.5ms (`20261202051903`)<br>freeze p95 13.7ms, restore p95 165.1ms (`20261202054846`)<br>freeze p95 13.3ms, restore p95 175.8ms (`20261202061405`)<br>freeze p95 19.4ms, restore p95 150.0ms (`20261206230142`)<br>freeze p95 19.6ms, restore p95 147.7ms (`20261207-linux-thesis-1`)<br>freeze p95 19.2ms, restore p95 150.3ms (`20261207024401`)<br>freeze p95 20.1ms, restore p95 151.0ms (`20261208-linux-t08-30`)<br>freeze p95 19.2ms, restore p95 149.7ms (`20261208-linux-baseline-1`)<br>freeze p95 23.7ms, restore p95 167.6ms (`20261208072554-windows`) |
| Our freeze restores typed state and never stores sensitive fields — _same-tab A/B vs chrome.tabs.discard (typed values, scroll, PSS; Chrome's own restoration recorded as a finding)_ | T11 | T11 PASS (`20261208234914-linux` · Linux) | T11: chrome 100%/8 restored, ext 100%/8 restored (PSS) (`20261208234914-linux`) |
| Lossless zstd compression, incl. >4 MiB snapshots — _per-fixture bytes/timing + SHA-256 round trip of the stored chunks_ | T12 | T12 PASS (`20261208234157-linux` · Linux) | T12: 4 fixtures, round trip ok, large 4.7 MiB raw (`20261208234157-linux`) |
| Capture/restore time grows linearly with page size (O(N)) — _small/medium/large: time ratio vs serialized-state byte ratio (element counts recorded)_ | T13 | T13 PASS (`20261208234157-linux` · Linux) | T13: capture ratio 0.375, restore ratio 0.294 (bar 5) (`20261208234157-linux`) |

## All runs

Failures stay in the record; a full reset happens only by owner decision (logged in PHASE.md).

| Run | Platform | Metric | Tests recorded | Outcomes | Report |
|---|---|---|---|---|---|
| `20261125-064735` | — | — | T02 | T02 FAIL | [report.md](20261125-064735/report.md) |
| `20261125-065425` | — | — | T02 | T02 PASS | [report.md](20261125-065425/report.md) |
| `20261125-065545` | — | — | T03, T04 | T03 FAIL, T04 PASS | [report.md](20261125-065545/report.md) |
| `20261125-070155` | — | — | T03 | T03 FAIL | [report.md](20261125-070155/report.md) |
| `20261125-070802` | — | — | T01, T02, T03, T04 | T01 PASS, T02 PASS, T03 PASS, T04 PASS | [report.md](20261125-070802/report.md) |
| `20261125-071302` | — | — | T05 | T05 FAIL | [report.md](20261125-071302/report.md) |
| `20261125-071633` | — | — | T05 | T05 FAIL | [report.md](20261125-071633/report.md) |
| `20261125-072140` | — | — | T05 | T05 PASS | [report.md](20261125-072140/report.md) |
| `20261125-072419` | — | — | T06 | T06 FAIL | [report.md](20261125-072419/report.md) |
| `20261125-074200` | — | — | T06 | T06 PASS | [report.md](20261125-074200/report.md) |
| `20261125-081732` | — | — | T06 | T06 PASS | [report.md](20261125-081732/report.md) |
| `20261125-082014` | — | — | T07 | T07 PASS | [report.md](20261125-082014/report.md) |
| `20261125-082658` | — | — | T08 | T08 PASS | [report.md](20261125-082658/report.md) |
| `20261125-082744` | — | — | T09 | T09 FAIL | [report.md](20261125-082744/report.md) |
| `20261125-083008` | — | — | T09 | T09 PASS | [report.md](20261125-083008/report.md) |
| `20261125-083017` | — | — | T10 | T10 PASS | [report.md](20261125-083017/report.md) |
| `20261125-083228` | — | — | T01, T02, T03, T04, T05, T06, T07, T08, T09, T10 | T01 PASS, T02 PASS, T03 PASS, T04 PASS, T05 PASS, T06 PASS, T07 PASS, T08 PASS, T09 PASS, T10 PASS | [report.md](20261125-083228/report.md) |
| `20261125-142323` | Linux | PSS | T01 | T01 ERROR | [report.md](20261125-142323/report.md) |
| `20261125-142656` | Linux | PSS | T01, T02, T03, T04, T05, T06, T07, T08, T09, T10 | T01 PASS, T02 PASS, T03 PASS, T04 PASS, T05 PASS, T06 PASS, T07 PASS, T08 ERROR, T09 ERROR, T10 ERROR | [report.md](20261125-142656/report.md) |
| `20261125-143951` | Linux | PSS | T07, T08, T09, T10 | T07 PASS, T08 PASS, T09 PASS, T10 PASS | [report.md](20261125-143951/report.md) |
| `20261127223822` | Linux | PSS | T09, T10 | T09 ERROR, T10 PASS | [report.md](20261127223822/report.md) |
| `20261127223927` | Linux | PSS | T09 | T09 PASS | [report.md](20261127223927/report.md) |
| `20261127223949` | Linux | PSS | T01, T02, T03, T04, T05, T06, T07, T08, T09, T10 | T01 PASS, T02 PASS, T03 PASS, T04 PASS, T05 PASS, T06 PASS, T07 ERROR, T08 PASS, T09 PASS, T10 PASS | [report.md](20261127223949/report.md) |
| `20261127224909` | Linux | PSS | T07 | T07 PASS | [report.md](20261127224909/report.md) |
| `20261202045156` | Windows | Working Set (RSS) | T01, T02, T03, T04, T05, T06, T07, T08, T09, T10 | T01 PASS, T02 PASS, T03 PASS, T04 PASS, T05 FAIL, T06 FAIL, T07 FAIL, T08 PASS, T09 PASS, T10 PASS | [report.md](20261202045156/report.md) |
| `20261202051903` | Windows | Working Set (RSS) | T01, T02, T03, T04, T05, T06, T07, T08, T09, T10 | T01 PASS, T02 PASS, T03 PASS, T04 PASS, T05 FAIL, T06 FAIL, T07 FAIL, T08 PASS, T09 PASS, T10 PASS | [report.md](20261202051903/report.md) |
| `20261202054846` | Windows | Working Set (RSS) | T01, T02, T03, T04, T05, T06, T07, T08, T09, T10 | T01 PASS, T02 PASS, T03 PASS, T04 PASS, T05 PASS, T06 PASS, T07 PASS, T08 PASS, T09 PASS, T10 PASS | [report.md](20261202054846/report.md) |
| `20261202061405` | Windows | Working Set (RSS) | T01, T02, T03, T04, T05, T06, T07, T08, T09, T10 | T01 PASS, T02 PASS, T03 PASS, T04 PASS, T05 PASS, T06 PASS, T07 PASS, T08 PASS, T09 PASS, T10 PASS | [report.md](20261202061405/report.md) |
| `20261206230142` | Linux | PSS | T01, T02, T03, T04, T05, T06, T07, T08, T09, T10 | T01 PASS, T02 PASS, T03 PASS, T04 PASS, T05 PASS, T06 PASS, T07 PASS, T08 PASS, T09 PASS, T10 PASS | [report.md](20261206230142/report.md) |
| `20261207-linux-thesis-1` | Linux | PSS | T01, T02, T03, T04, T05, T06, T07, T08, T09, T10 | T01 PASS, T02 PASS, T03 PASS, T04 PASS, T05 PASS, T06 PASS, T07 PASS, T08 PASS, T09 PASS, T10 PASS | [report.md](20261207-linux-thesis-1/report.md) |
| `20261207024401` | Linux | PSS | T01, T02, T03, T04, T05, T06, T07, T08, T09, T10 | T01 PASS, T02 PASS, T03 PASS, T04 PASS, T05 PASS, T06 PASS, T07 PASS, T08 PASS, T09 PASS, T10 PASS | [report.md](20261207024401/report.md) |
| `20261207164720` | Linux | PSS | T01, T02, T03 | T01 PASS, T02 PASS, T03 PASS | [report.md](20261207164720/report.md) |
| `20261208-linux-t08-30` | Linux | PSS | T08 | T08 PASS | [report.md](20261208-linux-t08-30/report.md) |
| `20261208-linux-baseline-1` | Linux | PSS | T01, T02, T03, T04, T05, T06, T07, T08, T09, T10 | T01 PASS, T02 PASS, T03 PASS, T04 PASS, T05 PASS, T06 PASS, T07 PASS, T08 PASS, T09 PASS, T10 PASS | [report.md](20261208-linux-baseline-1/report.md) |
| `20261208060906-linux` | Linux | PSS | T09 | T09 PASS | [report.md](20261208060906-linux/report.md) |
| `20261208072554-windows` | Windows | Working Set (RSS) | T01, T02, T03, T04, T05, T06, T07, T08, T09, T10 | T01 PASS, T02 PASS, T03 PASS, T04 PASS, T05 PASS, T06 PASS, T07 PASS, T08 PASS, T09 PASS, T10 PASS | [report.md](20261208072554-windows/report.md) |
| `20261208234157-linux` | Linux | PSS | T11, T12, T13 | T11 FAIL, T12 PASS, T13 PASS | [report.md](20261208234157-linux/report.md) |
| `20261208234914-linux` | Linux | PSS | T11 | T11 PASS | [report.md](20261208234914-linux/report.md) |

## Latest status per test

| Test | Name | OS | Latest run | Result | Key metric | Passing evidence |
|---|---|---|---|---|---|---|
| T01 | freeze success rate | Linux | `20261208-linux-baseline-1` | **PASS** | success rate 100.0% | success rate 100.0% |
| T01 | freeze success rate | Windows | `20261208072554-windows` | **PASS** | success rate 100.0% | success rate 100.0% |
| T01 | freeze success rate | unknown | `20261125-083228` | **PASS** | success rate 100.0% | success rate 100.0% |
| T02 | byte-exact fidelity after freeze/restore | Linux | `20261208-linux-baseline-1` | **PASS** | html/forms/scroll equal | html/forms/scroll equal |
| T02 | byte-exact fidelity after freeze/restore | Windows | `20261208072554-windows` | **PASS** | html/forms/scroll equal | html/forms/scroll equal |
| T02 | byte-exact fidelity after freeze/restore | unknown | `20261125-083228` | **PASS** | html/forms/scroll equal | html/forms/scroll equal |
| T03 | restore mode correctness (+ auto-restore) | Linux | `20261208-linux-baseline-1` | **PASS** | auto-restore ok | auto-restore ok |
| T03 | restore mode correctness (+ auto-restore) | Windows | `20261208072554-windows` | **PASS** | auto-restore ok | auto-restore ok |
| T03 | restore mode correctness (+ auto-restore) | unknown | `20261125-083228` | **PASS** | auto-restore ok | auto-restore ok |
| T04 | no duplicated UI after restore | Linux | `20261208-linux-baseline-1` | **PASS** | max ratio 1 | max ratio 1 |
| T04 | no duplicated UI after restore | Windows | `20261208072554-windows` | **PASS** | max ratio 1 | max ratio 1 |
| T04 | no duplicated UI after restore | unknown | `20261125-083228` | **PASS** | max ratio 1 | max ratio 1 |
| T05 | per-tab memory saving | Linux | `20261208-linux-baseline-1` | **PASS** | mean 100%, p10 100%, tree 66.81% | mean 100%, p10 100%, tree 66.81% |
| T05 | per-tab memory saving | Windows | `20261208072554-windows` | **PASS** | mean 100%, p10 100%, tree 87.34% | mean 100%, p10 100%, tree 87.34% |
| T05 | per-tab memory saving | unknown | `20261125-083228` | **PASS** | mean 100%, p10 100%, tree 69.79% | mean 100%, p10 100%, tree 69.79% |
| T06 | aggregate memory saving across 50 tabs | Linux | `20261208-linux-baseline-1` | **PASS** | 80.07% of 2780 MiB (transient 77.63%, 45.9 MiB/tab) | 80.07% of 2780 MiB (transient 77.63%, 45.9 MiB/tab) |
| T06 | aggregate memory saving across 50 tabs | Windows | `20261208072554-windows` | **PASS** | 85.56% of 5342 MiB (transient 83.02%, 91.7 MiB/tab) | 85.56% of 5342 MiB (transient 83.02%, 91.7 MiB/tab) |
| T06 | aggregate memory saving across 50 tabs | unknown | `20261125-083228` | **PASS** | 79.34% of 2721 MiB (transient 76.19%, 44.7 MiB/tab) | 79.34% of 2721 MiB (transient 76.19%, 44.7 MiB/tab) |
| T07 | extension idle memory overhead | Linux | `20261208-linux-baseline-1` | **PASS** | ratio 1.0238 | ratio 1.0238 |
| T07 | extension idle memory overhead | Windows | `20261208072554-windows` | **PASS** | ratio 1.063 | ratio 1.063 |
| T07 | extension idle memory overhead | unknown | `20261125-083228` | **PASS** | ratio 1.0144 | ratio 1.0144 |
| T08 | freeze/restore latency and spikes | Linux | `20261208-linux-baseline-1` | **PASS** | freeze p95 19.2ms, restore p95 149.7ms | freeze p95 19.2ms, restore p95 149.7ms |
| T08 | freeze/restore latency and spikes | Windows | `20261208072554-windows` | **PASS** | freeze p95 23.7ms, restore p95 167.6ms | freeze p95 23.7ms, restore p95 167.6ms |
| T08 | freeze/restore latency and spikes | unknown | `20261125-083228` | **PASS** | freeze p95 19.8ms, restore p95 150.0ms | freeze p95 19.8ms, restore p95 150.0ms |
| T09 | determinism of capture+compression | Linux | `20261208060906-linux` | **PASS** | 1 distinct hash(es) | 1 distinct hash(es) |
| T09 | determinism of capture+compression | Windows | `20261208072554-windows` | **PASS** | 1 distinct hash(es) | 1 distinct hash(es) |
| T09 | determinism of capture+compression | unknown | `20261125-083228` | **PASS** | 1 distinct hash(es) | 1 distinct hash(es) |
| T10 | stress: 20 freeze/restore cycles, leak check | Linux | `20261208-linux-baseline-1` | **PASS** | slope -0.082%/cycle | slope -0.082%/cycle |
| T10 | stress: 20 freeze/restore cycles, leak check | Windows | `20261208072554-windows` | **PASS** | slope -0.0693%/cycle | slope -0.0693%/cycle |
| T10 | stress: 20 freeze/restore cycles, leak check | unknown | `20261125-083228` | **PASS** | slope 0.0104%/cycle | slope 0.0104%/cycle |
| T11 | Chrome-native discard vs extension restore | Linux | `20261208234914-linux` | **PASS** | chrome 100%/8 restored, ext 100%/8 restored (PSS) | chrome 100%/8 restored, ext 100%/8 restored (PSS) |
| T12 | compression metrics + >4 MiB round trip | Linux | `20261208234157-linux` | **PASS** | 4 fixtures, round trip ok, large 4.7 MiB raw | 4 fixtures, round trip ok, large 4.7 MiB raw |
| T13 | capture/restore scaling (O(N) evidence) | Linux | `20261208234157-linux` | **PASS** | capture ratio 0.375, restore ratio 0.294 (bar 5) | capture ratio 0.375, restore ratio 0.294 (bar 5) |

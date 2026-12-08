# Verification suite — run index

- Generated: 2026-12-08T04:04:40.357Z
- Chrome: ?
- Machine: ? CPUs, 0 MiB RAM
- Latest run platform: not recorded — memory metric: not recorded
- Linux records PSS; Windows records Working Set (RSS). Do not compare numbers across operating systems.
- Suite docs: `tools/thesis-verify/README.md`

## Thesis claims vs evidence

| Claim | Tests | Latest result | Evidence (all passing runs) |
|---|---|---|---|
| 90 % memory reduction per frozen tab — _per-tab renderer PSS (Linux) / Working Set (Windows) reclaimed (tree-level delta recorded as conservative secondary)_ | T05 | T05 — | T05: none |
| 80 % total reduction across 50 open tabs — _whole-tree PSS (Linux) / Working Set (Windows) in steady state_ | T06 | T06 — | T06: none |
| Lossless restore — _byte-exact DOM/forms/scroll, correct restore mode, no duplicated UI_ | T02, T03, T04 | T02 —<br>T03 —<br>T04 — | T02: none<br>T03: none<br>T04: none |
| Deterministic pipeline (no ML/AI) — _identical bytes across freezes; no memory slope over cycles_ | T09, T10 | T09 —<br>T10 — | T09: none<br>T10: none |
| Usable latency / idle cost — _extension overhead while loaded; freeze/restore p95_ | T07, T08 | T07 —<br>T08 — | T07: none<br>T08: none |

## All runs

Runs are never deleted — failures are part of the record.

| Run | Platform | Metric | Tests recorded | Outcomes | Report |
|---|---|---|---|---|---|

## Latest status per test

| Test | Name | Latest run | Result | Key metric | Passing evidence |
|---|---|---|---|---|---|

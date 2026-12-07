# Browser benchmark: plain Chrome vs. extension

- Run: `20261207030031`
- Generated: 2026-12-07T03:13:08.037Z
- Platform: Linux — metric: PSS
- Chrome: Google Chrome 160.0.8171.0 dev — tabs: 50, trials: 3

> Windows records Working Set (RSS); Linux records PSS. Numbers from different operating systems are not comparable.

## Idle overhead (extension loaded, no freeze)

| Trial | Plain (MiB) | Extension (MiB) | Ratio | CPU plain % | CPU extension % |
|---|---|---|---|---|---|
| 1 | 2566.7 | 2490.3 | 0.9702 | 3.5 | 3.9 |
| 2 | 2472.5 | 2607.7 | 1.0547 | 3.7 | 3.7 |
| 3 | 2462.4 | 2477.9 | 1.0063 | 3.7 | 3.9 |

**Mean idle ratio:** 1.0104

## Freeze benefit (plain live tabs vs. frozen tabs)

| Trial | Plain live (MiB) | Extension live (MiB) | Extension frozen (MiB) | Saving (own) | Saving vs plain | Freeze p95 ms | Restore p95 ms |
|---|---|---|---|---|---|---|---|
| 1 | 2566.7 | 2844.5 | 500.2 | 82.4% | 80.5% | 166.40000000037253 | 241.69999999925494 |
| 2 | 2472.5 | 2805.8 | 485 | 82.7% | 80.4% | 166.2999999988824 | 244.19999999925494 |
| 3 | 2462.4 | 2725.8 | 498.8 | 81.7% | 79.7% | 163.19999999925494 | 236.2999999988824 |

**Mean saving vs plain:** 80.2%

Each trial is stored as `trial-N-baseline.json`, `trial-N-extension-idle.json` and `trial-N-extension-frozen.json` in this directory.

# Browser benchmark: plain Chrome vs. extension

- Run: `20261208-linux-bench-1`
- Generated: 2026-12-08T04:33:40.339Z
- Platform: Linux — metric: PSS
- Chrome: Google Chrome 160.0.8171.0 dev — tabs: 50, trials: 3

> Windows records Working Set (RSS); Linux records PSS. Numbers from different operating systems are not comparable.

## Idle overhead (extension loaded, no freeze)

| Trial | Plain (MiB) | Extension (MiB) | Ratio | CPU plain % | CPU extension % |
|---|---|---|---|---|---|
| 1 | 2482.2 | 2521.2 | 1.0157 | 4 | 4.1 |
| 2 | 2476.7 | 2516.6 | 1.0161 | 3.5 | 3.9 |
| 3 | 2476.6 | 2619.1 | 1.0575 | 3.5 | 3.1 |

**Mean idle ratio:** 1.0298

## Freeze benefit (plain live tabs vs. frozen tabs)

| Trial | Plain live (MiB) | Extension live (MiB) | Extension frozen (MiB) | Saving (own) | Saving vs plain | Freeze p95 ms | Restore p95 ms |
|---|---|---|---|---|---|---|---|
| 1 | 2482.2 | 2742.2 | 502.4 | 81.7% | 79.8% | 166.5 | 243.5 |
| 2 | 2476.7 | 2853.3 | 501.6 | 82.4% | 79.8% | 161.80000000074506 | 241.39999999850988 |
| 3 | 2476.6 | 2842.5 | 498.6 | 82.5% | 79.9% | 162.39999999850988 | 243.59999999962747 |

**Mean saving vs plain:** 79.8%

Each trial is stored as `trial-N-baseline.json`, `trial-N-extension-idle.json` and `trial-N-extension-frozen.json` in this directory.

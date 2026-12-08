# Browser benchmark: plain Chrome vs. extension

- Run: `20261207032320`
- Generated: 2026-12-07T03:35:54.470Z
- Platform: Linux — metric: PSS
- Chrome: Google Chrome 160.0.8171.0 dev — tabs: 50, trials: 3

> Windows records Working Set (RSS); Linux records PSS. Numbers from different operating systems are not comparable.

## Idle overhead (extension loaded, no freeze)

| Trial | Plain (MiB) | Extension (MiB) | Ratio | CPU plain % | CPU extension % |
|---|---|---|---|---|---|
| 1 | 2560.3 | 2566.4 | 1.0024 | 4 | 3.9 |
| 2 | 2564.6 | 2493.5 | 0.9723 | 6 | 2.9 |
| 3 | 2526.6 | 2474.8 | 0.9795 | 3.6 | 3 |

**Mean idle ratio:** 0.9847

## Freeze benefit (plain live tabs vs. frozen tabs)

| Trial | Plain live (MiB) | Extension live (MiB) | Extension frozen (MiB) | Saving (own) | Saving vs plain | Freeze p95 ms | Restore p95 ms |
|---|---|---|---|---|---|---|---|
| 1 | 2560.3 | 2834.9 | 496 | 82.5% | 80.6% | 163.90000000037253 | 242.5 |
| 2 | 2564.6 | 2739.4 | 497.5 | 81.8% | 80.6% | 181.59999999962747 | 249.7000000011176 |
| 3 | 2526.6 | 2747.5 | 496.4 | 81.9% | 80.3% | 166.10000000149012 | 241.80000000074506 |

**Mean saving vs plain:** 80.5%

Each trial is stored as `trial-N-baseline.json`, `trial-N-extension-idle.json` and `trial-N-extension-frozen.json` in this directory.

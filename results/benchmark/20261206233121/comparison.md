# Browser benchmark: plain Chrome vs. extension

- Run: `20261206233121`
- Generated: 2026-12-06T23:43:51.761Z
- Platform: Linux — metric: PSS
- Chrome: Google Chrome 160.0.8171.0 dev — tabs: 50, trials: 3

> Windows records Working Set (RSS); Linux records PSS. Numbers from different operating systems are not comparable.

## Idle overhead (extension loaded, no freeze)

| Trial | Plain (MiB) | Extension (MiB) | Ratio | CPU plain % | CPU extension % |
|---|---|---|---|---|---|
| 1 | 2487.2 | 2529.9 | 1.0172 | 4.1 | 4.1 |
| 2 | 2487.5 | 2596.1 | 1.0437 | 3.6 | 3 |
| 3 | 2579.1 | 2583.1 | 1.0016 | 3.8 | 3.9 |

**Mean idle ratio:** 1.0208

## Freeze benefit (plain live tabs vs. frozen tabs)

| Trial | Plain live (MiB) | Extension live (MiB) | Extension frozen (MiB) | Saving (own) | Saving vs plain | Freeze p95 ms | Restore p95 ms |
|---|---|---|---|---|---|---|---|
| 1 | 2487.2 | 2859.6 | 518 | 81.9% | 79.2% | 143 | 236.39999999850988 |
| 2 | 2487.5 | 2751.6 | 515.5 | 81.3% | 79.3% | 160.30000000074506 | 239.5 |
| 3 | 2579.1 | 2773.6 | 507.9 | 81.7% | 80.3% | 59.80000000074506 | 237.60000000149012 |

**Mean saving vs plain:** 79.6%

Each trial is stored as `trial-N-baseline.json`, `trial-N-extension-idle.json` and `trial-N-extension-frozen.json` in this directory.

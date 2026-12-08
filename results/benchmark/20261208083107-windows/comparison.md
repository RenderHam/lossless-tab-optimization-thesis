# Browser benchmark: plain Chrome vs. extension

- Run: `20261208083107-windows`
- Generated: 2026-12-08T08:43:36.235Z
- Platform: Windows — metric: Working Set (RSS)
- Chrome: Google Chrome 161.0.8198.0 dev — tabs: 50, trials: 3

> Windows records Working Set (RSS); Linux records PSS. Numbers from different operating systems are not comparable.

## Idle overhead (extension loaded, no freeze)

| Trial | Plain (MiB) | Extension (MiB) | Ratio | CPU plain % | CPU extension % |
|---|---|---|---|---|---|
| 1 | 4676 | 4844 | 1.0359 | 1.4 | 5.5 |
| 2 | 4692.8 | 4869.3 | 1.0376 | 2.8 | 1.4 |
| 3 | 4623.6 | 4888.2 | 1.0572 | 1.4 | 1.4 |

**Mean idle ratio:** 1.0436

## Freeze benefit (plain live tabs vs. frozen tabs)

| Trial | Plain live (MiB) | Extension live (MiB) | Extension frozen (MiB) | Saving (own) | Saving vs plain | Freeze p95 ms | Restore p95 ms |
|---|---|---|---|---|---|---|---|
| 1 | 4676 | 4996.5 | 671.5 | 86.6% | 85.6% | 43.200000000186265 | 221.5 |
| 2 | 4692.8 | 4979.7 | 660.2 | 86.7% | 85.9% | 47.09999999962747 | 221.3999999994412 |
| 3 | 4623.6 | 4925.9 | 649.1 | 86.8% | 86% | 44.299999999813735 | 217.5 |

**Mean saving vs plain:** 85.8%

Each trial is stored as `trial-N-baseline.json`, `trial-N-extension-idle.json` and `trial-N-extension-frozen.json` in this directory.

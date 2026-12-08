# Thesis verification report

- Run: `20261208234157-linux`
- Generated: 2026-12-08T23:42:42.405Z

| Test | Name | Result | Key metric | Threshold |
|---|---|---|---|---|
| T11 | Chrome-native discard vs extension restore | **FAIL** | chrome 100%/8 restored, ext 100%/8 restored (PSS) | chrome discards and reclaims >= 90% of the tab renderer; chrome restores 0/8 typed values; extension restores 8/8 + scroll; sensitive fields untouched in both paths |
| T12 | compression metrics + >4 MiB round trip | **PASS** | 4 fixtures, round trip ok, large 4.7 MiB raw | every fixture: stored chunks == compressed bytes, SHA-256 round trip equal, restore ok with decompress timing; raw state of the generated large fixture > 4 MiB |
| T13 | capture/restore scaling (O(N) evidence) | **PASS** | capture ratio 0.375, restore ratio 0.294 (bar 5) | all 3 sizes freeze+restore ok; per-pair (time ratio)/(state-size ratio) <= 5 for capture and restore total (quadratic growth would score ≈ size ratio); element-based ratios recorded |

Records: 3 file(s), 1 not passing.

- **T11 fail**: Linux-only test: memory metric is PSS

Every test record (including failures) is a `T*.json` file next to this report.

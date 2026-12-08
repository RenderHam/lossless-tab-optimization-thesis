# Thesis verification report

- Run: `20261208234914-linux`
- Generated: 2026-12-08T23:49:53.237Z

| Test | Name | Result | Key metric | Threshold |
|---|---|---|---|---|
| T11 | Chrome-native discard vs extension restore | **PASS** | chrome 100%/8 restored, ext 100%/8 restored (PSS) | chrome discards and reclaims >= 90% of the tab renderer; extension restores 8/8 typed values + scroll and leaves sensitive fields untouched; chrome's own form/scroll restoration is recorded, not gated |

Records: 1 file(s), 0 not passing.

- All recorded tests passed their thresholds.

Every test record (including failures) is a `T*.json` file next to this report.

Scan results in the backend format of 8e2d75c (scoring-2026-11-30.4), made by `make_fixtures.py` from three made-up papers
(D:\RESYNC_DEV\handoff\sample_manuscripts). The backend's own code read, split, rated and scored each paper; only the AI review was
faked (every pair judged fine), so findings come from the fixed rules. `*.locked.json` is what the server sends before unlocking.
- high: capped at 84 by a Moderate headcount finding (a false positive of the backend rule: 120 students, 60 per group); 1 edit, 2 add.
- low: 97, no finding, 2 add.
- moderate.locked: 100, no recommendation (a report with no advice).

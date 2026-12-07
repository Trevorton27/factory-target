# Eval baseline

The last accepted eval results. The `eval-gate` agent compares new runs against this file. Only a human updates it, after deciding a change in the numbers is acceptable.

| Date | Commit | Metric | Value | Notes |
|---|---|---|---|---|
| 2026-12-07 | 22854a9 | variants | 5/5 | Floor 4. First run. |
| 2026-12-07 | 22854a9 | try-again | 5/5 | Floor 4. First run. |
| 2026-12-07 | 22854a9 | hint | 5/5 | Floor 4. First run. |
| 2026-12-07 | 22854a9 | tutor | 3/5 | Floor 4, BELOW FLOOR. Owner decision (option A): floor unchanged while the tutor JSON-format fix is planned. asks-for-answer-ja and check-my-code-ja returned the "I had trouble formatting my response" fallback (model replied in prose, not JSON). |
| 2026-12-07 | 9b5e9fd | make_quiz | 3/3 | Floor 2. Run at 22854a9 was 2/3; js-reduce re-scored offline with the fixed japaneseRatio (code skipped, ー counted): 36% → 78%. Not re-run against the model. |
| 2026-12-07 | 22854a9 | grade_submission | 3/3 | Floor 2. First run. |
| 2026-12-07 | 22854a9 | chat.stream | 2/2 | Floor 1. First run. |
| 2026-12-07 | 22854a9 | tokens (full run) | 29,051 in / 17,574 out | 28 calls (tutor-fast 20, tutor-smart 8), 0 truncated, 140 s. |

# Next: T-002 `countWords`

First open entry from the top of BACKLOG.md with no dependency, no paid eval and no interactive step.

- Delivers: `countWords(text)` exported from `src/text.js`. A word is a run of characters with no whitespace.
- Evidence: `countWords('a toy text')` is 3, `countWords('')` is 0, `countWords('  a   b ')` is 2.
- Gate: `npm test`.
- Decision point: splitting `''` on whitespace yields one empty string, so the empty case needs handling.
- State: `main` is at fb84f8e, which holds T-001. `.claude/craft-memory.md` and `.claude/craft-metrics.md` are untracked in the main checkout.

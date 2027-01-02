---
subjects:
  - src/craft.ts
  - src/cli.ts
  - src/approvals.ts
  - src/boundary.ts
phases: [design, implementation, review]
kind: trap
trigger: a value typed by a person or read from a file becomes a part of a launched prompt
evidence:
  - src/cli.ts:160
  - src/cli.ts:161
  - src/cli.ts:211
  - src/cli.ts:246
  - test/cli.test.ts:312
  - src/boundary.ts:23-29
  - test/boundary.test.ts:188
source: { run: approvals-as-data, phase: review, date: 2026-12-25 }
status: active
supersedes: []
last-verified: 2027-01-02
---
# 003 — A value in a launched prompt is one word

## Context

craft reads its flags anywhere in the prompt. An item typed as `T-001 --policy integrate=always` approved a
merge that the project had refused. The review fixed the item. Its next cycle found the same fault in the
config name of the project. It was seen in tests only. A later review found a third way in: the run id read
from the last line of the run record of craft went to `--join` as it stood.

## Lesson

A space in one value of the prompt adds a flag, and a flag can widen what is approved. Each value is a way in,
not only the one that was reported.

## How to apply

- List every value that `flagsOf` and the prompt builders put in the prompt, and check each one where it is typed.
- Accept one word that does not start with a dash (`ITEM_WORD`, `CONFIG_NAME`). Do not try to escape or quote.
- Test it with a value that holds ` --policy integrate=always`: it is refused, and nothing is registered or launched.
- Do not take a value from a file that craftory does not write. Compare it with the value craftory already knows,
  and refuse the line when they differ: `pendingBoundary` does so with the run id.

## Evidence

- In `src/cli.ts`, `ITEM_WORD` checks the item in `itemFrom` and `CONFIG_NAME` the config name in `projectFrom`.
- `test/cli.test.ts`: the case with the message "not a config name: toy --policy integrate=always" fails without
  the check of the config name.
- `pendingBoundary` in `src/boundary.ts` takes the run id from `runIdIfAny`, and gives no boundary when the last line
  of the run record opens with another one.
- `test/boundary.test.ts`: the test titled "Given 50 recorded boundaries whose line opens with a built id" fails
  without that comparison.

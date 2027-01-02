---
subjects:
  - src/start.ts
  - test/scene.ts
phases: [planning, implementation, review]
kind: trap
trigger: a test drives craftory start to its end with toEnd of test/scene.ts, and each of its assertions says that nothing was done
evidence:
  - test/scene.ts:237
  - test/stall.test.ts:455
  - src/start.ts:532
source: { run: stalled-boundary-continue-or-join, phase: validation, date: 2026-12-31 }
status: active
supersedes: []
last-verified: 2027-01-02
---
# 010 — Assert how a start ended

## Context

`toEnd` of `test/scene.ts` waits for `craftory start` and gives back a text: `ended`, the message of the error that `start`
threw, or `still waiting`. It never throws. A test of a boundary crossed while the CLI is checked asserted that no session
was stopped and that no line was journaled, then called `await end()` and dropped the answer. The mutation run replaced
`boundary === undefined` by `false` in `passStalled`. `start` then died on `Cannot read properties of undefined`, stopped
nothing and journaled nothing, and the test passed.

## Lesson

A start that crashes does nothing too. When each assertion of a test says that nothing happened, the test cannot tell a good
end from a crash.

## How to apply

- Read what `toEnd` gives back: `expect(await end()).toBe('ended')`.
- Do it in each test whose other assertions say that nothing was stopped, launched or journaled.
- A test that expects an error asserts its message the same way.

## Evidence

- `toEnd` in `test/scene.ts` turns a rejection into its message.
- `test/stall.test.ts`: the tests titled "Given a $mode boundary that is crossed while the CLI is checked" fail with
  `boundary === undefined` replaced by `false` in `passStalled` of `src/start.ts`, and only on the assertion of the end.

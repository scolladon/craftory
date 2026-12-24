---
subjects:
  - src/start.ts
  - src/hand-off.ts
  - src/pause.ts
phases: [design, implementation, review]
kind: trap
trigger: code reads a run in the journal, then calls claude or gh or waits, then acts on that run
evidence:
  - src/start.ts:103
  - src/hand-off.ts:70
  - test/hand-off.test.ts
  - test/restart.test.ts
source: { run: idempotent-hand-off, phase: review, date: 2026-12-23 }
status: active
supersedes: []
last-verified: 2026-12-24
---
# 001 — Read the run again after a call to claude or gh

## Context

Two starts of one project can run at once. In the first version of the idempotent hand-off, a start read
the run, then asked `gh`, then stopped the session. During the answer of `gh`, another start could end
that run and launch the next item. The late start then stopped the live session of the next item. The
review fixed it in `src/start.ts`, and its second cycle found the same fault in `src/hand-off.ts`.
It was seen in tests only.

## Lesson

A run read before a wait can be over after it. `claude agents`, `claude stop`, `gh` and `delay()` all take
long enough. The state directory names one launch, so it tells whether the last launch is still the same.

## How to apply

- After each call to `claude` or `gh`, and after each `delay()`, read the run again before a journal line, a stop or a launch.
- Compare the state directory, not the item or the place in the journal.
- A start also gives way to a newer one: call `refuseReplaced` before each launch and each resume.
- Test it with a stub that writes the lines of another start during its answer.

## Evidence

- `stillUnsettled` in `src/start.ts` and `isUnseen` in `src/hand-off.ts` read the run again.
- `test/hand-off.test.ts`: the tests titled "Given another start that ends the run and launches the next item"
  fail without these reads.
- `refuseReplaced` in `src/start.ts`. `test/restart.test.ts` holds the tests titled
  "When a newer start comes during".

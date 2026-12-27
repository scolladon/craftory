---
subjects:
  - src/start.ts
  - src/hand-off.ts
  - src/pause.ts
  - src/leftovers.ts
  - src/cli.ts
  - src/retry.ts
phases: [design, implementation, review]
kind: trap
trigger: code reads a run in the journal, then calls claude or gh, waits or asks the owner, then acts on that run
evidence:
  - src/start.ts:159
  - src/hand-off.ts:119
  - test/hand-off.test.ts
  - test/restart.test.ts
  - test/retry.test.ts
  - test/cli.test.ts:1820
  - test/raise.test.ts:143
source: { run: idempotent-hand-off, phase: review, date: 2026-12-23 }
status: active
supersedes: []
last-verified: 2026-12-27
---
# 001 — Read the run again after a call to claude or gh

## Context

Two starts of one project can run at once. In the first version of the idempotent hand-off, a start read
the run, then asked `gh`, then stopped the session. During the answer of `gh`, another start could end
that run and launch the next item. The late start then stopped the live session of the next item. The
review fixed it in `src/start.ts`, and its second cycle found the same fault in `src/hand-off.ts`.
It was seen in tests only.

The first version of `craftory retry` had the fault twice more. `settleRun` and `carryOutRetry` asked
`claude agents` for the pid, then stopped the session with no new read. Another start could have resumed
that same session in between.

A question to the owner had the fault too. During the answer, another order could change the registered project, and
the `yes` then held for a change nobody had been shown. The review fixed it in `src/cli.ts`. It was seen in tests only.

## Lesson

A run read before a wait can be over after it. `claude agents`, `claude stop`, `gh` and `delay()` all take
long enough. The state directory names one launch. A retry opens that launch again in the same state
directory, so the time of the last `retry` line is needed too: both together name one attempt.

## How to apply

- After each call to `claude` or `gh`, and after each `delay()`, read the run again before a journal line, a stop or a launch.
- Compare the state directory and the time of the retry line: `stillUnsettled` does both. Not the item, nor the place in the journal.
- A start also gives way to a newer one: call `refuseReplaced` before each launch, each resume and the stop of a retry.
- Test it with a stub that writes the lines of another start during its answer.
- After a question to the owner, compute what it asked for again: `confirmChanges` refuses when it differs.
- After a yes, make again each check made before the question, the one that asks `claude` too: `confirmOrder` does.

## Evidence

- `confirmChanges` in `src/cli.ts` and `confirmOrder` in `src/retry.ts` look again after the answer.
- `stillUnsettled` and `isUnseen` in `src/hand-off.ts` read the run again.
- `test/hand-off.test.ts`: the tests titled "Given another start that ends the run and launches the next item"
  fail without these reads.
- `test/hand-off.test.ts`: the tests titled "Given another process that settles the run" and "When another
  process settles the run and it is retried" fail without the second read or without the time of the retry.
- `refuseReplaced` in `src/start.ts`. `test/restart.test.ts` holds the tests titled
  "When a newer start comes during".
- `test/raise.test.ts`: the test titled "Given a session that claude forgets during the answer" fails when
  the check is not made again after the yes.

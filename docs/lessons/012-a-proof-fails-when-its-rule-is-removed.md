---
subjects:
  - src/events-cut.ts
  - src/recorder.ts
phases: [planning, implementation, review]
kind: trap
trigger: a test proves one clause of the evidence, and more than one rule of the code can give the result that it asserts
evidence:
  - src/events-cut.ts:25
  - src/events-cut.ts:28
  - test/events-cut.test.ts:587
  - test/events-cut.test.ts:611
  - src/recorder.ts:24
  - test/recorder.test.ts:238-239
source: { run: events-file-size-cap, phase: review, date: 2027-01-01 }
status: active
supersedes: []
last-verified: 2027-01-01
---
# 012 — A proof fails when its rule is removed

## Context

The brief asked that the pending asks and the spend of a finished item be the same after a cut of the events file. `neededOf`
of `src/events-cut.ts` keeps four kinds of events of a session, one line each. The test of the pending asks, through
`craftory start`, recorded one permission request. That request was also the last event of its session, so two other rules
kept it. With the rule of the open requests removed, the test passed. The test of the spend was the same: one event served
every rule at once. The mutation run could not tell: other tests killed both mutants, so the score was whole while two
clauses of the evidence had no proof of their own. Later a fix added the pattern of a file name, and two of its parts had no
test either.

## Lesson

A test that passes with its rule removed proves another rule. A suite with no surviving mutant can still hold a proof that
is empty, when the clause it stands for is proven elsewhere and by chance.

## How to apply

- For each clause of the evidence, name the one line of `src` that serves it.
- Build the set-up so that no other rule gives the result: an event that only this rule keeps, a name that only this part refuses.
- Remove that line in a throwaway copy and run the test alone: it must fail.
- For a pattern, write one row for each of its parts: the start, the end, each separator.

## Evidence

- `test/events-cut.test.ts`, "Given a permission prompt of a sub-agent with no answer": it fails with `...openRequests(events),`
  removed from `neededOf` of `src/events-cut.ts`. With a request of the main thread that is also the last event, it passed.
- `test/events-cut.test.ts`, "Given an item that is done, When the events are cut": it fails with `events.at(-1),` removed.
- `test/recorder.test.ts`, the rows `old-events.1.5` and `events-1.5`: each one fails alone when the start of the pattern of
  `src/recorder.ts`, or its first dot, is removed.

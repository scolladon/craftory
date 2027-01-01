---
subjects:
  - src/work-time.ts
  - src/journal.ts
  - stryker.config.json
phases: [planning, validation]
kind: trap
trigger: a plan or a triage calls a surviving mutant equivalent
evidence:
  - src/work-time.ts:29
  - test/work-time.test.ts:96
  - docs/plan/item-cuts-and-cuts-command.md:44-50
source: { run: item-cuts-and-cuts-command, phase: validation, date: 2026-12-31 }
status: active
supersedes: []
last-verified: 2027-01-01
---
# 011 — Apply a mutant before it is called equivalent

## Context

The plan of the cuts listed five surviving mutants as equivalent, each with a reason. It had run Stryker on each module with
its own test file only. The mutation run of the session, with the command of the repository, left eight survivors. A test
killed five of them, and three of these were rows of that list. One guarded a wrong result: without the filter on `launch` in
`attemptsOf` of `src/work-time.ts`, an `election` line gives the state directory of the run before it, and the attempts of
that run count in the work time of the elected item.

## Lesson

A reason is not a proof. "A cleanup has a state directory of its own" was true, and another kind of line holds the same two
fields. Lines of several kinds share `item`, `stateDir`, `path` and `fullId`: a filter on the kind is what tells them apart.

## How to apply

- Before a mutant is called equivalent, apply it by hand in a throwaway copy and run the whole suite, not one test file.
- For a filter on the kind of a journal line, look in `src/journal.ts` for another kind that holds the same field.
- Then look for such a line in the recorded journals of `docs/probes/`, and read it from its file in the test that kills the mutant.
- Judge with the command of the repository and `--mutate`, never with `--testFiles`.
- An equivalence names the code path that gives each input the same result. "The same when read" is not one.

## Evidence

- `test/work-time.test.ts`, "Given the recorded journal of an item that the run before it elected": it fails with
  `.filter((line) => line.kind === 'launch')` removed from `attemptsOf` of `src/work-time.ts`. It reads
  `docs/probes/F-021/journal.jsonl`.
- `docs/plan/item-cuts-and-cuts-command.md`: the table of the three rows that were wrong.

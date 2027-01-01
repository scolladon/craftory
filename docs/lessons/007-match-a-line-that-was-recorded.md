---
subjects:
  - src/boundary.ts
  - src/craft.ts
  - src/asks.ts
phases: [design, planning, implementation]
kind: trap
trigger: code matches a line or a field that craft or claude writes, such as the run record, an event or the listing
evidence:
  - src/boundary.ts:16
  - test/boundary.test.ts:38
  - test/boundary.test.ts:124
  - test/boundary.test.ts:155
source: { run: asks-detected-in-time, phase: planning, date: 2026-12-28 }
status: active
supersedes: []
last-verified: 2027-01-01
---
# 007 — Match a line that was recorded, not the line of a spec

## Context

craftory must know that a run waits at a boundary of craft. The spec of craft names the token `BOUNDARY(<next>): compact`,
and the design matched a line that opens with it. In the real record each line opens with the run id and the phase. The
pattern could match no line, so each wait at a boundary would have been told as an ask. The planner found it on the record
that a probe had kept, before any code was written.

## Lesson

A spec names the token, not the line around it. A test on a line typed from the spec passes with the wrong pattern.

## How to apply

- Before a pattern goes in a design, run it on a recorded line of `docs/probes/`, and quote that line.
- Read the recorded line in the test from its file. Do not type it.
- Pair the case that matches with a recorded one that must not, such as the same boundary once crossed.
- With no recorded line, say in the title of the test that the value comes from the documentation.

## Evidence

- `PENDING` in `src/boundary.ts` matches the whole last line, with the run id and the phase, and gives the run id,
  the phase after the boundary and the mode.
- `test/boundary.test.ts`: the test titled "Given a recorded run record that ends with the boundary before a phase"
  reads `docs/probes/PB12/steps.jsonl`, and fails with the first pattern of the design.
- `test/boundary.test.ts`: the tests titled "Given the recorded $file up to its line $line" read a `compact` boundary of
  `docs/probes/F-041/ledger.txt` and a `split` one of `docs/probes/PB8/ledger-1.txt`, each with its crossing.

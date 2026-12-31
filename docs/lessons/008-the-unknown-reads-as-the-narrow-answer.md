---
subjects:
  - src/on-blocked.ts
  - src/registry.ts
  - src/start.ts
phases: [design, implementation, review]
kind: trap
trigger: code reads a setting of the project record or a line of the backlog, and one of the answers builds more or drops an error
evidence:
  - src/on-blocked.ts:26
  - src/start.ts:721
  - test/loop.test.ts:954
  - test/loop.test.ts:1082
source: { run: on-blocked-ask-or-next, phase: review, date: 2026-12-28 }
status: active
supersedes: []
last-verified: 2026-12-31
---
# 008 — What is not known reads as the narrow answer

## Context

The project record is read back from JSON with no check. The first version of `on-blocked` gave `ask` only when the field was
missing. A value typed by hand, such as `ASK`, then went on with the next item, with no yes of the owner.

The fix of another finding had the same fault. At its end, `start` left out a built item that was not open in the backlog,
to respect a tick. An item whose line was lost was left out too, and `start` ended without the error. Both were seen in
tests only.

## Lesson

A test on the narrow value lets each value nobody thought of take the wide path. A default covers a missing field, not a
wrong one. The type says nothing here: the value comes from a file.

## How to apply

- Compare with the value that lets more happen, and give the narrow answer to all the rest: `onBlocked === 'next' ? 'next' : 'ask'`.
- To drop an error, ask for the proof that it is over, such as a ticked line. Not finding the item is no proof.
- Test it with a record that holds another value, and with a backlog that lost the line.

## Evidence

- `onBlockedOf` in `src/on-blocked.ts` and `refuseLeftBlocked` in `src/start.ts`.
- `test/loop.test.ts`: the case `UNKNOWN_SETTING` launches T-002 when only a missing field reads as `ask`.
- `test/loop.test.ts`: the test titled "Given a project that goes on after a block, When T-001 is blocked, then its line is
  lost while T-002 builds" fails when a missing item counts as ticked.

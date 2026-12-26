---
subjects:
  - src/retry.ts
  - src/scope.ts
  - src/cleanup.ts
phases: [design, implementation, review]
kind: trap
trigger: a command writes an order in the journal that a later start carries out
evidence:
  - src/retry.ts:57
  - src/retry.ts:113
  - test/cli.test.ts:1055
  - test/cli.test.ts:1184
  - test/cli.test.ts:1282
source: { run: cleanup-by-system-session, phase: review, date: 2026-12-24 }
status: active
supersedes: []
last-verified: 2026-12-26
---
# 002 — Refuse an order before its line is written

## Context

An order line comes first, so that a kill loses nothing: the next start finds it and carries it out. Twice in
one review, such a line could never be carried out. A plain retry of a session that `claude` no longer lists
was written, then each start failed on `claude stop`: `retry`, `retry --fresh` and `park` gave no way out. A
discard refused because of another pending discard sent the owner to `craftory start`, which did nothing while
that other item halted the project. It was seen in tests only.

It came back with the hook copy. The refusal of a retry named `retry --fresh`. That order refused a session with
no run id, and such a session is what a cut in the first seconds leaves. No order could build the item again.

## Lesson

The journal is append-only: a line that no start can end locks the project. What makes an order impossible must
be looked for before the line, and the refusal must name a command that works in that state.

## How to apply

- List what the order needs to be carried out: the session, its transcript, no other order in the way. Check each before the line.
- After a check that calls `claude` or `gh`, look again for a run in flight, then write the line.
- In the refusal, name a command, and test that this command works in that same state.
- For each order line, name the command that drops it when it cannot be carried out.
- Try the command that a refusal names on a run cut early: no event, no transcript, no run id.

## Evidence

- `orderContinued` in `src/retry.ts` refuses the retry before its line, and calls `refuseBusy` a second time.
- `refuseSecondDiscard` in `src/retry.ts` names the command that drops the pending discard.
- `test/cli.test.ts`: the test titled "Given a blocked item whose session is no longer listed, When it is retried,
  Then only a fresh retry is accepted" fails without the first refusal.
- `test/cli.test.ts`: the test titled "Given a cut run with $given, When T-001 is retried afresh, Then what is left is told
  and the item is launched again with no cleanup" fails when a fresh retry asks for a run id.

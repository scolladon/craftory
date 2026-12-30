---
subjects:
  - src/status-view.ts
  - src/cleanup.ts
  - src/budget.ts
phases: [design, implementation, review]
kind: trap
trigger: a view tells the owner what another command would do next, or reads several sources to show one state
evidence:
  - src/status-view.ts:132
  - src/cleanup.ts:189
  - src/budget.ts:104
  - test/status-view.test.ts:392
  - test/status-view.test.ts:434
  - test/status-view.test.ts:754
  - test/status-view.test.ts:933
source: { run: status-view, phase: review, date: 2026-12-28 }
status: active
supersedes: []
last-verified: 2026-12-30
---
# 009 — A view asks what the command asks

## Context

`craftory status` names the next item and the command that starts it. Its first version chose the item with the election of
`start`, and nothing else. `start` also looks for a pending discard, a run still open and a spend at its cap. So the view
said `T-001 is next` where `start` refused T-001, or built T-002. The review found both.

The fix read the spend of each stopped item. One transcript that could not be read then ended the whole view with an error,
and hid the item that was building. The second cycle of the review found it. All was seen in tests only.

## Lesson

A second copy of the rules of a command goes wrong on the rule it forgets. And each source a view reads is one more way to
lose the whole view, at the moment when the owner needs it.

## How to apply

- Make the refusal a value that the command throws and the view shows: `openRefusal` with `refuse`. Do not write its text twice.
- List every check the command makes before it acts, in its order, and give the view the same ones.
- Test the view beside the command: type the command it names in that state, and see that it is not refused.
- Give the read of each item its own failure: say what cannot be read on its line, and show the rest.

## Evidence

- `refusalOf` in `src/status-view.ts` calls `spentRefusal` and `openRefusal`, the ones that `start` throws.
- `test/status-view.test.ts`: the test titled "When the retry of the view is typed, Then it is not refused" types the command.
- `test/status-view.test.ts`: the tests titled "Given an item accepted again" and "Given a discard of T-002 that is pending"
  fail when the view reads the election alone.
- `test/status-view.test.ts`: the tests titled "whose transcript cannot be read and T-002 that builds" fail when one read ends the view.

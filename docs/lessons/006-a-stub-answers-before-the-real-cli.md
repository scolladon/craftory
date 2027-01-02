---
subjects:
  - src/cli-check.ts
  - src/session-host.ts
  - test/claude-stub.ts
phases: [design, implementation, review]
kind: trap
trigger: code launches, stops or resumes a session of claude, then reads what the session or the listing shows
evidence:
  - test/cli-check.test.ts:362
  - test/cli-check.test.ts:336
  - test/claude-stub.ts:61
  - src/cli-check.ts:128
  - src/session-host.ts:184
  - test/session-host.test.ts:493
  - test/start.test.ts:899
source: { run: declared-cli-capability-checks, phase: review, date: 2026-12-27 }
status: active
supersedes: []
last-verified: 2027-01-02
---
# 006 — A stub answers before the real claude does

## Context

`claude --bg` answers before its session is ready. On 2.1.358 the listing had no `pid` yet, and the `SessionStart` hook ran
1.0 to 1.4 s later. The stub of the tests ran the hook before it answered. So the tests of the check of the CLI passed with
its waits removed. The first cycle of the review found it.

On 2027-01-02, on 2.1.358, the listing showed a live session with no `pid` and the state `blocked`. craftory read no `pid` as
dead: `status` said so, and `start` resumes a dead session after 90 s. The stub listed its dead sessions with the state
`working`, or with none, so no test saw it.

## Lesson

A stub that does all its work before it answers hides each wait of the code. With no `pid`, the wait for the exit ends at
once, and a resume sent then starts a copy, with no guard and no settings.

## How to apply

- After a launch, look again until the `pid` and the effect are there, with a limit.
- Keep the `pid` before the stop: the listing can drop it before the process has exited.
- Give the stub a late mode for each thing the code waits for, and prove that the test fails without the wait.
- A missing `pid` is no sign of an end. Read the `state` of the entry, and resume only on `done`, `failed` or `stopped`.
- Give each entry of the stub the `state` that the real listing gives it. A dead session listed as `working` proves nothing.

## Evidence

- `test/cli-check.test.ts`: the tests titled "Given a hook that runs 1.5 s after the" fail when the check looks only once.
- `test/cli-check.test.ts`: the tests titled "whose process lives on after its stop" fail when the resume does not wait for the exit.
- `livenessOf` in `src/session-host.ts`. In `test/session-host.test.ts`, the rows of a session listed without a pid and with the
  state `blocked`, `working`, none or a word nobody knows fail when no `pid` alone reads as dead.
- `test/start.test.ts`: the test titled "When start looks for three grace periods" finds 2 resumes when no `pid` alone reads as dead.

---
subjects:
  - src/cli-check.ts
  - src/session-host.ts
  - test/claude-stub.ts
phases: [design, implementation, review]
kind: trap
trigger: code launches, stops or resumes a session of claude, then reads what the session or the listing shows
evidence:
  - test/cli-check.test.ts:275
  - test/cli-check.test.ts:249
  - test/claude-stub.ts:52
  - src/cli-check.ts:123
source: { run: declared-cli-capability-checks, phase: review, date: 2026-12-27 }
status: active
supersedes: []
last-verified: 2026-12-29
---
# 006 — A stub answers before the real claude does

## Context

`claude --bg` answers before its session is ready. On 2.1.358 the listing had no `pid` yet, and the `SessionStart` hook ran
1.0 to 1.4 s later. The stub of the tests ran the hook before it answered. So the tests of the check of the CLI passed with
its waits removed. The first cycle of the review found it.

## Lesson

A stub that does all its work before it answers hides each wait of the code. With no `pid`, the wait for the exit ends at
once, and a resume sent then starts a copy, with no guard and no settings.

## How to apply

- After a launch, look again until the `pid` and the effect are there, with a limit.
- Keep the `pid` before the stop: the listing can drop it before the process has exited.
- Give the stub a late mode for each thing the code waits for, and prove that the test fails without the wait.

## Evidence

- `test/cli-check.test.ts`: the tests titled "Given a hook that runs 1.5 s after the" fail when the check looks only once.
- `test/cli-check.test.ts`: the tests titled "whose process lives on after its stop" fail when the resume does not wait for the exit.

---
subjects:
  - src/caffeinate.ts
  - craftory.ts
phases: [design, planning, review]
kind: trap
trigger: code starts a program with spawn of node:child_process and goes on without waiting for its end
evidence:
  - src/caffeinate.ts:14-22
  - src/caffeinate.ts:16
  - src/caffeinate.ts:33
  - test/caffeinate.test.ts:100
  - test/caffeinate.test.ts:127
  - test/caffeinate.test.ts:144
  - docs/design/machine-stays-awake.md:80-87
source: { run: machine-stays-awake, phase: review, date: 2027-01-01 }
status: active
supersedes: []
last-verified: 2027-01-01
---
# 013 — A started program fails in more than one way

## Context

`src/caffeinate.ts` starts the command that holds the machine awake and does not wait for it. Its design probed one failure
of `spawn`, a program that does not exist: no throw, a child with no pid, an `error` event later. The fact table said so for
any program that cannot be run, and `hold` only listened to the event. The review ran four other causes: a link to itself
(`ELOOP`), a file that is no program (`ENOEXEC`), a path through a file (`ENOTDIR`), a run that is denied (`EPERM`). For each
one `spawn` throws at once. `hold` threw and ended `craftory start`, where one line and a build that goes on were asked.

The mutation run then left two survivors on the options of `spawn`. No test saw that nobody reads the output of the command:
with a pipe in place of `ignore`, a command that writes more than the pipe holds waits with no end.

The same probe had found a third trap: `kill()` on a child with no pid, before its `error` event, sends `SIGTERM` to the
process group of the caller.

## Lesson

A probe of one cause speaks for that cause. A program that is started and not awaited fails at its start by a throw or by
an event, can block on its output, and can send the signal meant for it back to its caller.

## How to apply

- In the fact table of a design, name the cause that was probed (`ENOENT`), never "cannot be run".
- Listen to the `error` event and catch the throw. Test one cause of each: an absent program, a link to itself.
- Nobody reads its output: pass `stdio: 'ignore'`, and test with a stub that writes more than a pipe holds.
- Signal only a child that has a pid. Test the other case in a detached child, never in the process of the tests.

## Evidence

- `test/caffeinate.test.ts`, "Given a command that is a link to itself, When the machine is held": with the `try` of `started`
  removed it fails on `Error: spawn ELOOP`, and the detached child of the same command ends with the code 1.
- `test/caffeinate.test.ts`, "Given a command that writes more than a pipe holds": with `{}` as the options of `spawn`, or an
  empty `stdio`, it fails after 20 s on `never so`.
- `test/caffeinate.test.ts`, "Given a command that does not exist, When the machine is held then released at once": with
  `child !== undefined` as the check of `release`, the detached child ends by `SIGTERM`.
- `docs/design/machine-stays-awake.md`, the table of the cases run from Node: its sixth row names `ENOENT`, and the paragraph
  after the table names the four causes that throw.

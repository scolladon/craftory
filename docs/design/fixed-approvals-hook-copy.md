# Design — fixed-approvals-hook-copy

> Brief: F-025 (SAF-3, SAF-5, SAF-6, SCH-4). craftory's hooks run from a read-only copy, hashed again on every poll. A changed
> copy stops the session and halts the project. The limit of SAF-6 is stated where the owner reads it.
> Status: self-reviewed ×2, no open candidate

## Context

- **What exists.** `sessionSettings` puts two paths of the checkout in the hook commands: `record-event.ts` and `guard-call.ts`.
  `start` polls the status file each second (`silentRun`) and reads the listing each tenth poll.
- **What is missing.** A change in the checkout changes the guard of a live session, and nothing sees it.
- **Already there.** The approvals are arguments of the hook command, inside the inline settings. A `craftory policy` typed during a run
  applies from the next start (R-194). So the approvals of a launch are fixed.
- **PB3.** A resumed session keeps the settings of its launch, so it keeps the path of its hooks too.
- **Rulings kept.** R-112 (old lines), R-118 and R-180 (what ends a halt), R-127 (the session of an ended run is stopped), R-185 (an impossible
  retry is refused first), R-197 (a failed guard blocks), R-199 (no session writes in the home), R-204 (`ai-traces` is read at each call), D-1, D-2, D-5.

## Requirements

1. R1. The hooks of each session run from files that only this session uses. They are not the ones of the checkout.
2. R2. A changed copy is seen at the next poll. The session is stopped and the project is `halted`, for an item and for a cleanup.
3. R3. A copy that changed is also seen when a status is already there, before each resume, and by a start that adopts the run.
4. R4. No session is resumed on a changed copy. No order launches one on it.
5. R5. An upgrade of craftory does not change the copy of an older run.
6. R6. The halt says its cause, and names orders that work.
7. R7. The home and the inline settings hold no credential of craftory's environment.
8. R8. `craftory init` and `craftory policy` print the limit of SAF-6.

## Design

```
 launch T-001, state directory …-runs/run-a1
   1. copy 7 files to <home>/hooks/run-a1/          files 0444
   2. journal: launch … "hooks":"<sha256>"          the hash of what the copy holds
   3. claude --bg --settings … node <home>/hooks/run-a1/guard-call.ts <home> push=always …

 each poll, 1 s:  newer start? ─► status? ─► run open? ─► same hash? ─► wait
                                    │                         │ no
                                    └────────► endRun ◄───────┘
                                                 │ same hash?
                                       yes ◄─────┴─────► no
                        the end of today                 journal: halted → claude stop → stop (halt) → settled
                                                         "toy is halted: T-001: the hook copy of toy-T-001-1 changed"
```

### The copy (C1, C2)

`<home>/hooks/<name of the state directory>/` holds:

```
package.json  record-event.ts  guard-call.ts  src/recorder.ts  src/guard.ts  src/ai-trace.ts  src/shell-text.ts
```

- One copy for each launch, made just before the launch line. So a new launch never runs from a changed copy, and one changed copy halts
  one project.
- The path comes from the home and the state directory. `sessionSettings` keeps its signature.
- **It sits in the home**, so the guard already protects it (R-199). A hook is not a tool call: its commands already name the home today.
- **Read-only** is mode 0444 on the files. The directories stay writable, so a test can remove its temporary folder.
- Copies are never removed, as state directories are not: the owner can open an old session again. One takes 40 KB.

| Tried on Node 22.22.3, from a copy in a home named `.craftory` | Result |
|---|---|
| `ls`; `git push` not approved | silence; denied |
| `chmod +w <copy>/src/guard.ts`; a `Write` in the copy | denied; denied |
| an event | recorded |
| no `src/shell-text.ts`, or no `src/ai-trace.ts` | the guard exits 1: the call is blocked (R-197) |
| no `src/recorder.ts` | the recorder exits 1, the guard works |
| no `package.json`, and one above the home says `commonjs` | the guard exits 1. With the manifest it works |
| `rmSync` of the home | removed |
| time of a copy; of a hash | 1.4 ms; 0.4 ms |

### The check (C3, C4)

- The hash is a SHA-256 over the relative path and the content of **each file that is there**, sorted. It does not read craftory's list of files:
  after an upgrade that adds one, an older copy would look changed.
- A file that was added counts as a change. So does a link, added or in place of a file or of `src`: Node imports from the real path of a link, so its
  target can sit beside another guard. A link is hashed by its name alone, and is never read nor walked through.
- A copy that is gone, replaced by a link, or cannot be read is a changed copy.
- The expected hash is on the launch line and on the cleanup line, under the key `hooks`.
- A line written before this change has no `hooks`. Its run is not checked, and its hooks still run from the checkout: the two entries stay where they are.

`silentRun` does the check. It is called at each poll and right before each resume, and `adopt` calls it first. It answers nothing on a change, as it does on a
status. Each caller then ends the run, and `endOf` checks the copy again, before it reads the status.

### The halt (C5 to C8)

`endOf` gives a `halted` outcome with no status. The line goes to the journal first, then the session is stopped with the new cause `halt`. A `halted` line now
closes a run, as `status` and `blocked` do (D-5).

| Killed | What the next start does (tried, at each line) |
|---|---|
| before the `halted` line | It adopts the run, sees the change, halts and stops |
| after `halted`, before `settled` | `unsettledRun` is still there: it stops the session again, then settles (R-146) |
| after `settled` | It tells the state |

The reason of a `halted` line now says the whole cause, and `haltedState` adds only the item:

| Cause | Reason in the journal | What `start` tells |
|---|---|---|
| unknown status | `ended with an unknown status: DONE` | `toy is halted: T-001: ended with an unknown status: DONE` |
| changed copy | `the hook copy of toy-T-001-1 changed` | `toy is halted: T-001: the hook copy of toy-T-001-1 changed` |
| a line written before | `DONE` | `toy is halted: T-001: DONE` |

**What each order does then.** Each cell was tried on the draft.

| Order | The session built the item | It cleaned after a merge | It cleaned for a discard |
|---|---|---|---|
| `retry` | Refused before its line: `the hook copy of toy-T-001-1 changed: craftory retry --fresh T-001 discards its run` | Refused: `T-001 is done: craftory skip T-001 ends its halt` | Discards again, on a new copy, then builds |
| `retry --fresh` | Discards the run, then builds it, each on a new copy. With no run id in the transcript, or no event of the session: no cleanup, `start` tells what is left, then builds | Refused, the same | The same |
| `accept` | The halt ends. `start` refuses: the run is still open, and names `retry` | Cleans on a new copy. Builds the item again when its line is not ticked | The halt ends. `start` refuses, and names `retry` |
| `skip`, `park` | Goes on with the next item | Cleans again on a new copy, then goes on | Goes on. What the run left stays |

- After a merge, the halt puts `halted` over `done`. With no change, a `retry` would then discard a merged run and build it again (seen on the draft). So `retry` is
  refused, and the state tells only `craftory skip T-001`. The sign: the item is
  halted, and a `done` line came after its last `launch` line, whatever orders and halts came between.
- `accept` after a merge does what it does today on a done item.

### Edge behaviour

| Case | What happens |
|---|---|
| The copy changes and the status comes in the same second | Halted. The status is not journaled. On `FINISHED`, the PR is left to the owner: `skip` keeps it. `retry` closes it and builds again, as for any closed run |
| The copy of a blocked run changes later, with no session | Nothing until a `retry`: refused |
| It changes between the retry line and the resume | No resume: halted |
| `pause --now` cuts a session whose copy changed, for an item or a cleanup | The session is stopped, then the same `halted` line is written, in place of `blocked` or of nothing. Killed between the two: the next start halts |
| It changes while craftory is dead | The next start halts, whether the session lives or ended |
| The mode of a file changes, not its content | Not a change |
| It is changed and put back between two polls | Not seen: the limit of SAF-6 |
| The checkout of craftory changes during a start | The next launch copies the new files. Its session was not touched |
| `claude stop` fails | `start` throws after the `halted` line. The next start stops it again, as today |

### The limit and the secrets (C9, C10)

`init`, before the lines to commit, and `policy`, after the approvals, print one line:

```
limit: a session runs as your user. It can change the hooks of craftory between two looks, or write in its home. Only a sandbox of the system prevents it.
```

craftory writes no variable of its environment anywhere, and the inline settings hold one variable, the state directory. So SAF-5 needs a test and no code. On the
draft, a whole build with a token in the environment left it in no file of the home and in no argument of `claude`.

### The files

| File | Change |
|---|---|
| `src/hook-copy.ts`, new | The copy, its hash, the check and the halt that `start` and `pause` share. Five functions, below |
| `src/session-settings.ts` | `hookOf` gets the entries of the copy. The two checkout paths go. `guardGroup(entry, args)` |
| `src/journal.ts` | `hooks?: string` on `launch` and `cleanup`; `'halt'` in `StopCause`; `runId` optional on `discard` |
| `src/pause.ts` | `cutRun` halts on a changed copy |
| `src/craft.ts`, `src/cleanup.ts` | `launchCraft` and `launchCleanup` call `copyHooks` before their line, and put `hookHash` on it |
| `src/hand-off.ts` | `hooks` in the `Pick` of `HandOff`; `openRun` counts `halted` as closed |
| `src/start.ts`, +18 | `silentRun`, `endOf`, `End.status` optional, `journalEnd`, and `stopCauseOf(run)` for `settleRun`. `endOf` is split to stay under 20 lines |
| `src/retry.ts` | Two refusals, in `runToRetry` and at the head of `orderContinued` |
| `src/scope.ts`, `src/project-state.ts` | `isDoneAndHalted(events, path, id)`; the text of `haltedState` and what ends it |
| `src/cli.ts`, +4 | The limit, in `runInit` and `runPolicy` |

```ts
hookCopyPath(home, stateDir): string                       // <home>/hooks/<basename of stateDir>
copyHooks(home, stateDir): void
hookHash(home, stateDir): string                           // throws when a file cannot be read
isHookCopyChanged(home, { stateDir, hooks }): boolean      // false with no `hooks`
changedCopyHalt(home, run): Transition | undefined         // the `halted` line of a changed copy
```

`guard.ts`, `ai-trace.ts`, `shell-text.ts`, `recorder.ts` and the two entries do not change. So lesson 004 does not apply.

### Tried

A throwaway copy holds this code: 85 lines added and 26 removed in 10 files, plus the new one. It passes the type check, and the lint on `src`. Before the limit line and the
refusal after a merge, 23 of 1,555 tests failed, each on what changes here: the hook path, the new key, or the text of the halt.

## Decision candidates

| # | Choice | Alternatives (≤3) | Recommendation | Why |
|---|---|---|---|---|
| C1 | Where the copy lives and when it is made | (a) In the home, one for each launch, named as its state directory · (b) In the home, one for each content, named by its hash · (c) One for each start | (a) | With (b), a changed copy stays under the name that the next launch wants: it needs a repair, and it halts each project that shares it. (b) also needs a rename to be safe when killed halfway. With (a) a launch copies, then writes its line. (c) needs a name of its own and one more link from a run to its copy. The state directory cannot hold the copy: sessions write there. The cost of (a): 40 KB for each launch. Trade-off: hook-copy -> one-per-launch-in-the-home. Basis: DOCTRINE(D-1), R-199, docs/probes/PB3.md |
| C2 | What it holds | (a) A list of 7 files · (b) The whole `src` directory, the two entries and the manifest | (a) | A file left out of the list makes a hook exit 1. The tests run both hooks from the copy, so they catch it: no check of the imports is needed. (b) needs no list, but copies and hashes about 36 files each second to use 7. Trade-off: files-of-the-hook-copy -> listed. Basis: DOCTRINE(D-1), BRIEF(a test that runs both hooks from the copy) |
| C3 | Where the expected hash is kept | (a) On the launch line · (b) In the memory of the start · (c) Both | (a) | A start that adopts a run has no memory of it: (b) checks nothing then. (c) sees a forged journal line during one start only. SAF-6 already states that a process of the user can reach the home. Trade-off: expected-hash -> launch-line. Basis: R-149, PRD(SAF-6), DOCTRINE(D-1) |
| C4 | A copy that is gone or cannot be read | (a) Changed · (b) The error of Node ends `start` | (a) | With (b), a `chmod 000` leaves the session alive with nobody to watch it, and each start ends the same way. Trade-off: unreadable-hook-copy -> changed. Basis: PRECEDENT(failed-guard -> blocks, R-197) |
| C5 | How a halt says its cause | (a) The reason holds the whole cause · (b) A field `cause` on the line | (a) | (b) adds a field that is read only to pick words. F-030 adds a third cause, which (a) takes with no change. The cost: a halt written before reads `T-001: DONE`. The real journal holds none. Trade-off: cause-of-a-halt -> in-its-reason. Basis: DOCTRINE(D-1), PRECEDENT(fact-of-an-outcome -> on-its-event, R-124) |
| C6 | A plain `retry` of a run whose copy changed | (a) Refused before its line, it names `--fresh` · (b) The copy is written again, then the run is resumed · (c) It becomes a fresh one by itself | (a) | (b) gives back its trust to a session that may have changed its own guard, and after an upgrade it puts new hooks under old settings. (c) throws work away with no order for it. The cost of (a): the item is paid again. Its commits are kept (R-171). Trade-off: retry-on-a-changed-hook-copy -> refused-first. Basis: PRECEDENT(retry-of-an-unlisted-session -> refused-first, R-185), docs/lessons/002 |
| C7 | A halt in the cleanup after a merge | (a) On its item, `retry` refused, only `skip` told · (b) On its item, no more · (c) Printed, with no halt | (a) | (c) breaks SAF-3. With (b) a `retry`, the first order that the state names, builds a merged item again. (a) costs about 15 lines. Trade-off: halt-over-a-done-item -> skip-ends-it. Basis: PRECEDENT(retry-of-a-done-item -> refused, R-177), PRECEDENT(ending-a-halt -> order-on-the-item, R-180) |
| C8 | A changed copy when the status is there | (a) Halted, the status is not used · (b) The status wins | (a) | A session can change its guard, push and end within one second. With (b) that is never seen. (a) costs no line: the check comes first in `endOf`. Trade-off: status-over-a-changed-copy -> halted. Basis: PRD(SAF-3), PRECEDENT(failed-guard -> blocks, R-197) |
| C9 | Where the owner reads the limit | (a) `init` and `policy` print it · (b) A new README · (c) The usage text | (a) | These are the two commands where the owner approves, and each owner runs `init`. (c) is shown only on a wrong command. (b) is a page that no command shows. Trade-off: stated-limit -> printed-where-approved. Basis: PRECEDENT(change-during-a-start -> next-start, R-194: the command says so), DOCTRINE(D-1) |
| C10 | The `events` file and SAF-5 | (a) As today: each payload whole, stated here · (b) The recorder keeps only the fields that craftory reads | (a) | A payload holds the command and the output of a tool. A session that prints a secret leaves it there, as in its own transcript. craftory adds none of its own. (b) reopens R-030. Trade-off: payload-that-holds-a-secret -> kept-whole. Basis: R-030, DOCTRINE(D-1) |

## Test strategy

Vitest, Given/When/Then, `sut`. Each test has a home of its own. `npm test`, then mutation on the changed lines of `src`.
The first red test: a working session, one byte added to `src/guard.ts` of its copy, one poll: `halted`, `stop` with the cause `halt`, `settled`.

| File | What it proves |
|---|---|
| `test/hook-copy.test.ts`, new | R1, R2, R5: the files and their mode; a hash that changes with a content, a name, an added file; one that ignores the mode; a copy that is gone or unreadable is changed; a run with no hash is not; an older copy with one more file is not changed |
| `test/changed-hook-copy.test.ts`, new, on `openScene` | R2, R3, R4, R6: an item and both cleanups; the status in the same second; the kill before and after each line (`cutAt`); an adopted run; the change between the retry line and the resume; each cell of the table of orders |
| `test/session-settings.test.ts` | Both commands name the copy. `copyHooks` in the Arrange: the hooks then run from it, which proves the list of files |
| `test/craft.test.ts`, `test/cleanup.test.ts` | The key `hooks` on the line, and the copy there when `claude` is called |
| `test/start.test.ts`, `test/loop.test.ts`, `test/project-state.test.ts`, `test/scope.test.ts` | The new text of an unknown status; `isDoneAndHalted` |
| `test/start.test.ts` | R7: a token in the environment, a whole build, then no file of the home and no argument of `claude` holds it |
| `test/cli.test.ts` | R8, and the two refusals of `retry` with the order each one names |

Reuse `openScene`, `nextPolls`, `toEnd`, `cutAt` and `withCuts` of `test/scene.ts`, and `endTurn` and `writeStatus` of `test/session.ts`. The stub modes: `working` for an
item, `lost` for a cleanup that writes nothing, `blocked` then `lost` for a discard. The guard adds nothing on stderr to expect: CI's Node 24.2.0 warns there.

## Out of scope

- The owner's confirmation (F-026), caps (F-028), preflight (F-030), the live runs (F-032).
- A write in the checkout of craftory by a session: the next launch copies it. It is the limit of SAF-6, and none was seen.
- The removal of old copies: nothing removes the state directories either.
- `ai-traces`: the guard reads it at each call on purpose (R-204).

# Design — cleanup-by-system-session

> Brief: F-020 (HND-7, HND-9). A system session removes what a run left: after the owner merged its pull request, on
> `craftory retry --fresh <item>`, and on `craftory retry <item>` of a run the engine closed. The next step waits for its end.
> Status: self-reviewed ×2, accepted: R-167 to R-180, C6 is (a)

## Context

- **What exists.** One hand-off machinery: a line before the launch, the search by name, the adoption, the poll of
  `status`, the crash resumes, `pause --now`, the newest start, the stop, the exit, `settled` (F-016 to F-019).
- **What is missing.** Nothing removes the worktree and the branch of a run whose merge is not approved. A blocked run
  can only be continued. `start` refuses its item (R-164), and `retry` refuses an over run (R-162).
- **Measured before.** PB12: a blocked run leaves its ledger, its worktree and its local branch. A new run on top of them
  builds nothing and costs $0.40. The branch held the whole item, and it was on no remote.
- **By craft's text.** With merge not approved, craft closes the ledger, then writes `BLOCKED integrate: not merged
  <pr-or-branch>`. When craft merges, it tears the worktree and the branch down itself, then writes `FINISHED <url>`.
- **Rulings kept.** R-127, R-134, R-141 to R-150, R-156 to R-161, R-163, R-165, R-166. D-1, D-2, D-5 to D-8.
- **Rulings superseded in part.** R-162 and R-164, see below. R-118: a discard of the halted item also ends its halt.

## Requirements

1. R1. Each of the three cases launches one system session, and the next launch comes after its `settled` line.
2. R2. craftory's own process removes no worktree and no branch, and runs no `git` command that writes (I3).
3. R3. A kill at any step gives neither two cleanups at once, nor a launch before the cleanup has ended.
4. R4. A discard loses no commit of the local branch.
5. R5. An item is never launched over a discard that failed.
6. R6. A retry that is refused writes nothing and calls no `claude`.

## Design

```
 not merged ─ awaiting-merge ─ done ──────────────┐
                                                  ▼
 retry --fresh T-001 ─┐                     journal: cleanup ─► claude --bg <prompt> ─► wait for `status`
                      ├► journal: discard ─► stop the old  ─┘                              │
 retry T-001, over  ──┘                      session, wait                                 ▼
                                             for its exit               status ─ stop ─ exit ─ settled
                                                                              │                │
                                                              BLOCKED ◄───────┘                └──► FINISHED
                                            merge:   printed, the loop goes on       merge:   the next item
                                            discard: T-001 is blocked again          discard: launch T-001, new state directory
```

Journal lines, from the prototype:

```
launch session status done stop settled run  cleanup session status stop settled  launch ...   ← merged by the owner
discard start stop  cleanup session status stop settled  launch session ...                    ← a fresh retry of T-001
discard start stop  cleanup session status blocked stop settled  state                         ← a discard that failed
```

### `src/journal.ts`

```ts
export type StopCause = 'status' | 'pause' | 'copy' | 'retry' | 'discard';

| { kind: 'discard'; path; item; stateDir; runId; origin }                 // the order. stateDir: the run to discard
| { kind: 'cleanup'; path; item; name; prompt; stateDir; cleans }          // the launch. cleans: the state directory of the run
```

A `cleanup` line is not a `launch` line. A reader that asks for launches does not see it. Only `lastHandOff` opts in:

| Reader | With a cleanup |
|---|---|
| `lastHandOff`, `unsettledHandOff`, `unsettledRun`, `openRun`, `stillUnsettled` | **They see it.** It is one more thing in flight, so the adoption, the kill, the pause and the newest start work with no new code |
| `lastRunOf`, `refuseOpen` | They read `launch` only. The run of the item stays the run of the item |
| `isTold` | Reads `state` and `launch` only. No change |
| `nextSequence` | Counts the `session` lines of all launches. The name stays unique: `toy-cleanup-T-001-2` |
| `resumesOf` | Counts per session. A cleanup has its own 2 resumes |
| `promptAfter`, `readElection` in `buildNext` | They read the cleanup when it is last: no election there. None is lost: craft elects nothing when it did not merge |
| `recordRunId` | Not called for a cleanup |
| `standingEvent` | A `cleanup` line sets nothing. A `discard` line is an `accepted`: the owner orders the item built |

`since` needs a bound here: the `status` of a cleanup is the one before its own `settled` line. A cleanup that was cut has
none, and a later `status` belongs to another hand-off.

### `src/hand-off.ts`

```ts
type Opening = Of<'launch'> | Of<'cleanup'>;
export type HandOff = Pick<Opening, 'path' | 'item' | 'name' | 'prompt' | 'stateDir'> & {
  readonly cleans?: string;            // set on a cleanup only
  ...                                  // session, retry, since: as today
};
export const linesOf = (home, path): readonly JournalEvent[];           // exported
export const lastHandOff = (home, path): HandOff | undefined;           // a cleanup counts
export const lastItemRun = (home, path): Run | undefined;               // the same, on the lines without cleanups
```

### `src/cleanup.ts`, new

```ts
export type Leftovers = { readonly run: Run; readonly runId: string; readonly cause: 'merge' | 'discard' };

export const leftoversOf = (home, path): Leftovers | undefined;         // what is left to clean, read from the journal
export const isCleaned = (home, run: Run): boolean;                     // its last cleanup ended FINISHED
export const isDiscarded = (home, run: Run): boolean;                   // a `discard` line names it
export const itemToRebuild = (home, path): string | undefined;          // the discard is pending and its run is cleaned
export const endedCleanup = (home, run: Run): Transition | undefined;   // the outcome for the item, or nothing
export const launchCleanup = (launch, leftovers: Leftovers): void;      // the `cleanup` line, then launchSession
```

| `leftoversOf` answers | When |
|---|---|
| a discard | The `discard` line is after the last `launch` and `retry`, it still gives the item its standing, and no cleanup of that run has a `status` since |
| a merge | The last run of the project is `done`, its `status` was not `FINISHED`, and no cleanup of it has a `status` |

The state is in the journal, so a start after a kill finds what is due with the same query. The merge row reads the
`status`, not the `awaiting-merge` line: a pull request merged while craftory was dead goes to `done` at once, and its
worktree is there all the same.

`src/craft.ts` gets `runIdOf(home, run): string`: the first run key opened since the launch in the recorded transcript, with its own ledger path (R-181), or it throws. The `run` line
does not do: it has no path, and a run cut by `pause --now` has none.

### The prompt

craftory knows the run id. craft names the worktree `../<repo>-<run id>` and the branch `<type>/<run id>`. The prompt holds
the run id and the name of the state directory, both of a safe alphabet. No text of a session goes in, not even the URL (SCH-3).

Discard, whole:

```
The owner discards the craft run truncate-text. Remove what it left, so that a new run can take the same names.
1. Remove the worktree with git worktree remove.
2. Keep its commits: rename the local branch to discarded/truncate-text-run-Ab12Cd.
3. Close the pull request of the branch if one is open, then delete the remote branch if there is one.
4. Last, remove the ledger: the files craft-runs/truncate-text.* in the directory that git rev-parse --git-common-dir prints.

The branch is <type>/truncate-text: git worktree list shows it with its worktree. Touch nothing of another run. What is already gone is fine.
Never force the removal of a worktree. When a command refuses, stop there and end blocked. Ask no question: nobody answers.
Your last tool call is one of these two. The reason is one line, with no quote.
printf '%s\n' 'FINISHED' > "$CRAFT_DRIVER_STATE/status.tmp" && mv "$CRAFT_DRIVER_STATE/status.tmp" "$CRAFT_DRIVER_STATE/status"
printf '%s\n' 'BLOCKED cleanup: <reason>' > "$CRAFT_DRIVER_STATE/status.tmp" && mv "$CRAFT_DRIVER_STATE/status.tmp" "$CRAFT_DRIVER_STATE/status"
```

Merge, its first part. The rest is the same:

```
The owner merged the pull request of the craft run truncate-text. Remove its worktree and its local branch.
First check that this pull request is merged and holds every commit of the local branch. If not, change nothing and end blocked.
1. Remove the worktree with git worktree remove.
2. Delete the local branch.
```

Pinned with git 2.56.1 and craft's own `run-ledger.sh`, in a throwaway repository, with no session:

| Command | Seen |
|---|---|
| `git worktree remove`, a modified or untracked file inside | refused, exit 128, nothing removed |
| the same, ignored files only (`node_modules`) | removed, exit 0 |
| `git branch -m feat/<id> discarded/<id>-run-Ab12Cd` | exit 0, the commit is still there |
| `run-ledger.sh open <id>` before the ledger files are removed | exit 3 |
| the same, after `craft-runs/<id>.*` is removed | exit 0. The files of another run are untouched |
| `git worktree add ../<repo>-<id> -b feat/<id>` after all of it | exit 0 |

A run id holds no dot, so `<id>.*` cannot match another run. `discarded/<id>` alone would: craft stops on a `*/<slug>` branch.

### The end of a cleanup

| It ends | craftory |
|---|---|
| `FINISHED` | `parseStatus` reads the bare verb as `{ kind: 'cleaned' }`. For a discard, `launch` of the item follows |
| `BLOCKED`, or anything else | Prints `toy-cleanup-T-001-2 left something: BLOCKED cleanup: …`, through `printable`. After a merge the loop goes on. After a discard the item is `blocked` with that reason, and nothing is launched. No second try by itself |
| It dies | Resumed as a crash after 90 s, 2 times at most. Then the printed line names the two ways out (R-139) |
| It never answers | `start` waits, as for any run. `craftory pause --now` cuts it. No timer: the cap is F-028 |
| It is cut by `pause --now` | `stop`, the exit, `settled`, and no `blocked` line: the item is not what was cut. The next `start` launches a new cleanup |

For an item, a bare `FINISHED` still blocks, with the same reason.

### `src/start.ts`

```ts
const cleanUp = async (run: Ordered): Promise<void> => {
  const found = leftoversIn(run);                              // nothing while the project is held
  if (found?.cause === 'discard') await stopAndExit(run, found.run, 'discard');
  const leftovers = leftoversIn(run);                          // read again: the wait may have changed it
  if (leftovers === undefined) return;
  refuseBuilding(run);                                         // a newer start, or something in flight
  const stateDir = newStateDir(run.home);
  launchCleanup({ ...run, stateDir }, leftovers);
  await handedOff(run, stateDir);
  await recordEnd(run);
};
```

- It is called after both calls of `mergeDecided`: in `start` and in `build`.
- `start` then builds the item asked for, else `itemToRebuild`, else the next one.
- `stopAndExit` is taken out of `carryOutRetry`. It holds `pidOf`, `refuseReplaced`, `stopSession` and `exited`. The owner may
  have attached the old session: the worktree must not go away under it.
- `endOf` asks `endedCleanup` for the outcome of a cleanup. `journalEnd` writes no outcome line when there is none.
- `refuseOpen` lets an item through when `isCleaned` is true for its last run. It refuses a run that is discarded and not
  cleaned, over or not: an item accepted again would else be built on what is left.
- `openRun` does not see a cleanup cut by `pause --now` (`isCutCleanup`: a `stop` line with the cause `pause`, no status).
  Else a waiting `start` resumed it after 90 s, while its process still lived.

### `src/retry.ts` and `src/cli.ts`

`craftory retry [--fresh] <item> [<message>]`, and `RetryOrder` gets `mode: 'continue' | 'fresh'`.

| The run of the item | `retry` | `retry --fresh` |
|---|---|---|
| open | continued (F-019) | `discard` |
| over, the item not done | `discard` | `discard` |
| a `discard` line names it | `discard` again: a part of it may be gone | `discard` |

| Refused because | Printed, exit 1 |
|---|---|
| As in F-019: something in flight, a merge awaited, no run | As in F-019 |
| The run is over and the item is `done` | `T-001 is done` |
| A `discard` with a message | `a new run of T-001 takes no message`. Its prompt is built from ids (SCH-3) |

No run key in the transcript is no longer a refusal (R-220): the discard has no cleanup, and `start` tells what is left.

| Ruling | Stays | Superseded |
|---|---|---|
| R-162 | The status file tells whether the engine closed the run. A `done` item is refused | "a retry of a run that is over prints its status and does nothing": it now discards the run, then builds the item again |
| R-164 | `start` throws on an open run and names `retry` | Only for a run whose cleanup ended `FINISHED`: its status file still reads as open, but it is no longer |

`src/pause.ts`: `cutRun` writes no `blocked` line when `cleans` is set. `src/scope.ts`: `discard: 'accepted'` in `STANDINGS`.
`src/processes.ts` does not change.

### A kill at each step

| Killed | The next `start` |
|---|---|
| Before the `discard` line | Nothing was ordered. The owner types it again |
| After `discard`, or during the stop of the old session | Does it from the stop. A second stop changes nothing (R-146) |
| After `done`, before `cleanup` | Finds the merge again, and launches the cleanup |
| After `cleanup`, before the `session` line | Looks for it by name, ten looks. Found: adopted. Not found: `settled`, and a new cleanup |
| While the session works | Adopts it. One cleanup |
| After its `status`, before `settled` | Ends it: outcome, stop, exit, `settled` |
| After `settled`, before the `launch` | `itemToRebuild` gives the item. No second cleanup |

### Edge behaviour

| Case | What happens |
|---|---|
| craft merged and removed everything (`FINISHED`) | No cleanup |
| A newer start during a cleanup | The older one ends. The newer one adopts the cleanup |
| `pause` while the old session exits | No cleanup until the next `start` |
| `pause` during a cleanup | It goes to its end. The item is built by the next `start` |
| `start T-002` with a discard pending | The cleanup comes first, then T-002 (R-147). T-001 stays accepted |
| `park` or `skip` of the item during its cleanup | It is not built |
| The worktree has uncommitted changes | git refuses, `BLOCKED cleanup`. The owner commits or removes them, then retries |
| `start T-001` when its pull request was closed | Built on top of what is left, as today. `retry` is the way with a cleanup |
| The last run of an existing journal was merged by the owner | The first `start` launches one cleanup for it |
| The transcript of a merged run is gone, or holds no run key | No cleanup. A line says what is not removed, and the loop goes on |
| `retry --fresh T-002` with the discard of T-001 pending | Refused. The message names T-001 and `park T-001`, which drops its discard, also while a halt holds the cleanup back (R-182) |
| The old session is no longer listed | A discard does not stop it: `claude stop` exits 1 on it (R-183). A plain retry is refused before it is journaled, and the message names `retry --fresh` (R-184, R-185) |
| The session printed the key of an older open run | Skipped: it is older than the launch (R-181) |

Not covered: another run opened between the launch and the session's own `open`, and printed before it.

Limits, not seen: a kill between `done` and `cleanup`, followed
by a `retry` of another item, leaves the worktree there. Commits that are on the remote branch alone go with it, but the
pull request keeps those it has.

### Tried

A throwaway copy holds this code: 352 lines added, 47 removed, 171 of them the new file. Type check and lint pass on `src`.

| Check | Seen |
|---|---|
| The three cases | One cleanup each. No launch between a `cleanup` line and its `settled` |
| Kills, then one `start` | 42 of 42: before and after each of the first 11 lines of a fresh retry and of 10 lines around a merge. One cleanup, one new launch, three items done |
| `BLOCKED`, `pause --now`, a newer start, an attached session | As written above |
| Read in the code, not run | `park` during a cleanup, `start T-002` with a discard pending, a retry after a discard that failed, the crash of a cleanup |
| Existing tests, unchanged | 508 of 529 pass. 21 fail: 14 on the usage text, 3 on the refusal of an over run, 2 of `test/loop.test.ts` that now see a cleanup, 2 on a bare `FINISHED` |
| Mutation, a real session | Not run |

**A live proof is not needed to ship this item.** The evidence is hermetic and the commands are pinned. What stays unproven is
that a session follows the text, and `gh pr close`. A failure is bounded: the item is blocked, and its commits are under another name. The first
real discard shows it. A paid probe has to be asked for first.

## Decision candidates

| # | Choice | Alternatives (≤3) | Recommendation | Why |
|---|---|---|---|---|
| C1 | How a system session says it has ended | (a) HND-1 in its own state directory, with a bare `FINISHED` · (b) HND-1 with the URL of the pull request or of the repository · (c) The end of its turn, or the leftovers being gone | (a) | One reader and one poll for all sessions. (b) needs a URL that says nothing when a discard had no pull request. (c) breaks I2, and craftory would run git to look. The price: HND-1 gains a form for a session that delivers nothing. Trade-off: end-of-a-session-with-no-delivery -> bare-finished. Basis: BRIEF, HND-1, I2 |
| C2 | A cleanup that ends `BLOCKED` | (a) After a merge: printed, and the loop goes on. After a discard: the item is blocked with that reason · (b) Both stop the loop · (c) craftory tries again | (a) | After a merge the item is done, and what is left does not stop the next item. After a discard a launch would end `BLOCKED` and cost $0.40 (PB12). (c) pays each time for the same refusal. Trade-off: failed-cleanup -> blocks-only-its-own-item. Basis: R-116, DOCTRINE(D-1) |
| C3 | A cleanup that dies or never answers | (a) As any run: 2 crash resumes, a printed line, `pause --now` · (b) A timer | (a) | No new code, and the cap is F-028. Trade-off: silent-system-session -> as-any-run. Basis: R-130, R-137, DOCTRINE(D-1) |
| C4 | Its name in the journal | (a) Its own kind `cleanup`, which `lastHandOff` takes as a hand-off · (b) A `launch` line with one more field · (c) Its own kind and its own loop | (a) | Forgetting a reader is safe with (a): it does not see the line. With (b) each reader of `launch` must know. (c) writes the kill safety a second time. Trade-off: session-that-builds-no-item -> own-kind-same-hand-off. Basis: R-141, R-142 |
| C5 | A branch that holds work found nowhere else | (a) A discard always keeps it: it is renamed `discarded/<run id>-<run directory>` · (b) The session checks, and ends `BLOCKED` when a commit is on no remote · (c) It is deleted, since the owner ordered it | (a) | PB12 saw it: the whole item, on no remote. (b) refuses exactly that case, so `--fresh` never works there. (c) cannot be undone. (a) needs no check. The price: old branches stay until the owner deletes them. After a merge the branch is deleted, and only if the pull request holds all of it. Uncommitted files: git refuses, nothing is lost. Trade-off: work-found-nowhere-else -> kept-under-another-name. Basis: PB12, DOCTRINE(D-1) |
| C6 | The remote branch and the open pull request of a discarded run | (a) The session closes the pull request and deletes the remote branch · (b) It ends `BLOCKED` and names them: the owner removes them, then retries | (a) | The new run takes the same branch name, so its push would be refused. The backlog and PB12 count them among the leftovers, and the owner gave the order. The price: it is outward, and a plain `retry` of an item accepted again while its pull request was open closes that one too. ASK(a\|b): it is outward-facing, and BUD-5 lets a system session do nothing outward but the pull requests of ORD-3, LIF-1, LIF-2 and the teardown of HND-9, not the discard of HND-7 |
| C7 | When a merge calls for a cleanup | (a) The run is `done` and its status was not `FINISHED` · (b) An `awaiting-merge` line came before `done` | (a) | (b) misses a pull request merged while craftory was dead, or before its first look. Both leave a `FINISHED` run alone: craft cleaned it. The price: with `integrate` approved and `teardown` refused by hand, the worktree stays. Trade-off: sign-of-a-merge-by-the-owner -> status-not-finished. Basis: HND-9, R-162 |
| C8 | How the run is named to the session | (a) The run id, read from the transcript, kept on the `discard` line · (b) The `run` line of the journal, with a path added | (a) | A run cut by `pause --now` has no `run` line, and old lines have no path. Trade-off: naming-a-run-to-a-session -> run-id-of-the-transcript. Basis: HND-8, SCH-3 |
| C9 | How the ledger is removed | (a) The files `craft-runs/<run id>.*`, by the session · (b) `run-ledger.sh close` of craft | (a) | Same result, pinned. (b) needs the path of the plugin, which a session with no craft skill does not have. The price: a layout of craft is in a prompt. craft documents it in its run-record spec. Trade-off: closing-a-ledger -> its-files. Basis: DOCTRINE(D-1) |
| C10 | The order in the journal | (a) A `discard` line first. It gives the item the standing `accepted`, and stays pending until a launch, a retry or an order on the item · (b) A `retry` line with a field | (a) | (b) opens the old run again, and its session would be resumed. Trade-off: opening-a-closed-run -> order-line-first. Basis: R-158, HND-5 |
| C11 | A plain `retry` of an item that is `done` | (a) Refused · (b) Built again | (a) | One word typed by mistake would pay a whole run. `accept`, then `start`, still builds it. Trade-off: retry-of-a-done-item -> refused. Basis: R-162, the part that stays |

PRD lines amended: HND-1 (the bare `FINISHED`), SCH-3 (a row for a cleanup), BUD-5 (the discard of HND-7).

## Test strategy

Vitest, Given/When/Then, `sut`, fake timers, the stubs. No paid run, no signal to a process the test did not start.

First red tests, in `test/cleanup.test.ts` (new, with the mock of `src/journal.ts` and the set-up of `test/retry.test.ts`):

- `Given a run that ended not merged, When its pull request is merged, Then one system session is launched and the next item waits for its end`
- `Given a blocked item, When it is retried afresh, Then one system session is launched, and T-001 is launched after its end in a new state directory`
- `Given an item whose pull request was closed, When it is retried, Then` the same
- In each: a real worktree and branch in the test's checkout are still there after `start`. The stub removes nothing, so a removal can only come from craftory (I3).

Then:

- `Given a cleanup that ends blocked after $cause, When start goes on, Then $end`
- `Given craftory killed $when line $line of $case, When it is started again, Then one cleanup is over before one launch`
- `Given a cleanup that works, When the project is paused now, Then it is stopped, the item keeps its standing, and the next start launches a new one`
- `Given a cleanup that works, When a newer start comes, Then the older one ends and the cleanup is not launched twice`
- `Given an old session that is alive, When its item is retried afresh, Then no cleanup starts until its process has exited`, and the same with a `pause` during that wait
- `Given an item parked during its cleanup, When the cleanup ends, Then it is not built`
- `Given a run that craft merged, When it ends, Then no cleanup is launched`
- `Given a discard that failed, When the item is retried, Then it is discarded again and not resumed`
- `Given $refused, When it is retried afresh, Then it throws, journals nothing and calls no claude`: done, a message, no run key
- The two prompts, whole, in `toEqual`. None holds a text of the status

| Existing file | Change |
|---|---|
| `test/claude-stub.ts` | A launch whose prompt is not `/craft:run` is a cleanup. **The stub runs the report command found in the prompt** with `/bin/sh` and the state directory of the settings, so the command itself is under test. New modes: a first run that ends `not merged`, a cleanup that ends blocked, one that writes nothing |
| `test/loop.test.ts` | 2 tests on `not merged` get a cleanup between the two items |
| `test/cli.test.ts` | The usage text. The 3 rows of an over run: refused as done, or discarded. `--fresh` through `craftory` |
| `test/status.test.ts`, `test/start.test.ts` | A bare `FINISHED` is `cleaned`. For an item it still blocks. `FINISHED ` with a space stays malformed |
| `test/scope.test.ts`, `test/craft.test.ts`, `test/pause.test.ts` | `discard` as `accepted`, `runIdOf`, a cut cleanup |

A kill case takes about 6 s of real time with four files in parallel. `test/signal-guard.ts` stays in `setupFiles`. No
`mutation` label: `src/processes.ts` does not change.

## Out of scope

- The cap of a system session: F-028. The owner's confirmation of `retry --fresh`: F-026. The live run: F-021.
- The console, the filing of requests and the other system sessions: M4 and later. No port for them here (D-1).
- A cleanup at `start <item>` or at `accept`: the backlog names three cases.

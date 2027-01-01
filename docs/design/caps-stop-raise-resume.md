# Design — caps-stop-raise-resume

> Brief: F-028 (BUD-1, BUD-3, BUD-5). Every item and every system session has a cap, checked on every poll. At the cap craftory stops the session at once
> and marks the item `capped`. A raise, once confirmed, resumes the same run.
> Status: self-reviewed ×3

## Context

- **What exists.** `spendOf(home, path)` in `src/meter.ts` gives one row per session: `kind`, `item`, `name`, `tokens`. No code calls it yet.
  `handedOff` in `src/start.ts` polls each second and looks at the session each ten polls. `cutRun` in `src/pause.ts` stops a session, writes `blocked`, waits for
  the exit and settles. `orderRetry` in `src/retry.ts` opens a run again, and `carryOutRetry` resumes its session.
- **What is missing.** Nothing compares a spend with a cap. A project record has no cap.
- **Who comes next.** F-029 records an estimate and a cap for each item before it starts. It will replace the base cap of an item, not the check.
- **Rulings kept.** R-158 and R-159 (a retry line opens the run, the command becomes the start), R-168 (a failed cleanup is not tried again), R-185 (refused before the line),
  R-189 and R-194 (`policy` entries, applied from the next start), R-221 to R-224 (a yes at a terminal), R-227 to R-231 (the meter).
- **Lessons used.** 001: read the run again after each wait. 002: refuse before the line, and name a command that works.
- **A trap in the record.** `flagsOf` passes each entry of `policy` to craft as `--policy <entry>`. A cap in that map would reach the prompt. Caps are a field of their own.

## Requirements

1. R1. A project with no item cap or no system cap launches nothing. The refusal comes before any line, and names the command that sets them.
2. R2. When the spend of an item reaches its cap, its session is stopped within one poll and the item is `capped`.
3. R3. A cleanup session that reaches the system cap is stopped within one poll. It is not launched again by itself.
4. R4. `craftory retry --cap <tokens> <item>` asks for a yes, then resumes the same session. With no yes, nothing changes.
5. R5. A plain `retry`, an `accept`, a `start <item>` and a bare `start` never run an item whose spend is at its cap.
6. R6. A status that is there wins over the cap.
7. R7. A session with no transcript is neither at its cap nor at zero. A transcript that cannot be read stops the session.
8. R8. No text of a transcript or of an event is printed or journaled by a failed read.
9. R9. The limits of a cap are printed where it is set.

## Design

```
 policy item-cap=20000000 system-cap=1000000          (a yes at a terminal)
        │
 start ─► launch T-001 ─► poll, each second
                           │ status there? ──yes──► the end of today: the status wins
                           │ spent 20400000 >= 20000000 ?
                           │        └─no──► next poll
                           ▼ yes
              stop (cause cap) ─► capped T-001 ─► wait for the exit ─► settled
                           │
 start exits 1: "T-001 is capped: 20400000 of 20000000 tokens spent: craftory retry --cap <tokens> T-001 raises its cap"
                           │
 retry --cap 40000000 T-001 ─► "raise the cap of T-001 from 20000000 to 40000000 tokens? [y/N] "
                           │ y
              retry line (cap 40000000) ─► stop ─► exit ─► resume <the same full id> ─► poll
```

### Where a cap comes from (C1, C2)

`projects.json` gets one optional field. A record of today has none.

```ts
// src/caps.ts, new
export type Caps = { readonly item: number; readonly system: number };          // tokens
isCapEntry(entry: string): boolean                                              // starts with item-cap= or system-cap=
tokensFrom(text: string): number                                                // /^[1-9]\d{0,14}$/, else throws "not a number of tokens: 20M"
capsFrom(entries: readonly string[]): Partial<Caps>
capEntriesOf(caps: Partial<Caps>): readonly string[]                            // ['item-cap=20000000', 'system-cap=1000000']
widenedCaps(before: Partial<Caps>, after: Partial<Caps>): readonly string[]     // the entries above the one held, none held is 0
capsOf(project: Project): Caps                                                  // throws when one is missing

// src/registry.ts
export type Project = { …; readonly caps?: Partial<Caps> };
```

| Order | Caps |
|---|---|
| `craftory policy item-cap=20000000 system-cap=1000000` | Set. Asks, since each goes up: `approve item-cap=20000000 and system-cap=1000000 in toy? [y/N] ` |
| `craftory policy item-cap=5000000`, when it was higher | Set, with no question (R-222) |
| `craftory policy` | Printed after the approvals, for each one set |
| `craftory init --policy item-cap=20000000 …` | The same entries, in the same flag. The first `init` of a path asks nothing (R-186) |
| `init` with no cap | Registered. The first `start` refuses |

`projectFrom` and `setPolicy` split their entries with `isCapEntry`. `wideningOf` compares approvals and caps, and gives one list. `writePolicy` adds the resulting `caps` to
the `policy` line. The message of a bad entry also names `item-cap=<tokens>` and `system-cap=<tokens>`.

`capsOf` is called first in `start`, before the `start` line. `orderRetry` meets it through `itemBudget`, before its line:

```
toy has no item-cap and no system-cap: craftory policy item-cap=<tokens> system-cap=<tokens> sets them
```

| Already there | What happens |
|---|---|
| A project with no cap | `start` and `retry` refuse, with no line. `accept`, `skip`, `park`, `pause` and `policy` work |
| An open run, launched before this change | The next `start` refuses until the caps are set. Then it adopts the run, and the caps of the project hold for it: no launch line needs a cap (C3) |

Figures for the owner, from the toy project: 6.5M to 8.2M tokens per item, 0.16M for a cleanup. Real craft runs reached 18M to 31M.

### What a cap covers (C4, C5)

```ts
// src/budget.ts, new
type Budget = { readonly spent: number; readonly cap: number };
export type Excess = { readonly tokens?: number; readonly reason: string };     // no tokens: the spend cannot be read

itemBudget(home, project: Project, item: string): Budget
refuseSpent(budget: Budget, item: string): void                                 // throws when spent >= cap
refuseNoRaise(budget: Budget, item: string, cap: number): void                  // throws unless cap > max(cap held, spent)
excessOf(home, project: Project, run: Run): Excess | undefined                  // undefined: under the cap
cappedOutcome(home, run: Run, excess: Excess): Transition | undefined
```

| | Spent | Cap |
|---|---|---|
| An item | The sum of its `launch` rows, those before a `retry --fresh` too. Never less than the `tokens` of a `capped` line of the item | The highest of `item-cap` and each `cap` on a `retry` or `discard` line of its runs |
| A cleanup | Its own row | `system-cap` |

- The lines of an item are found by the state directories of its `launch` lines: a `retry` line has no item.
- Example: T-001 spent 18M in a run that was discarded. The new run has 2M left of 20M. The cleanup between the two is not in the 18M.
- A `policy` that raises `item-cap` raises it for each item, from the next start. A plain `retry` of a capped item then works: the yes was given to `policy`.

### On each poll (C6)

```ts
// src/start.ts, in silentRunAtNextLook
await delay(POLL_INTERVAL_MS);
await stopAtCap(run, silentRun(run, stateDir));      // a command: it may close the run
open = silentRun(run, stateDir);                     // a query, as today

const stopAtCap = async (run: Ordered, open: Run | undefined): Promise<void> => {
  const excess = open && excessOf(run.home, run.project, open);
  if (open === undefined || excess === undefined) return;
  console.log(`${open.name} stops: ${excess.reason}`);
  await cutOpenRun(run, open, {
    cause: 'cap',
    refuse: () => refuseReplaced(run),
    outcomeOf: (ended) => cappedOutcome(run.home, ended, excess),
  });
};
```

`spendOf` gets an optional third argument, so that only the rows that count are read:

```ts
type Session = Pick<SessionSpend, 'kind' | 'item' | 'name'>;
spendOf(home, path, isWanted: (session: Session) => boolean = everySession): readonly SessionSpend[]
// item:     ({ kind, item }) => kind === 'launch' && item === run.item
// cleanup:  ({ name }) => name === run.name
```

Measured on the real home, Node 22.22.3, mean of 10 warm reads. The events file has 3.2 MB.

| Read | Time |
|---|---|
| All the rows, 4 sessions | 68 ms in this run; 135 ms and 210 ms were seen before |
| The events file, once | 8 ms |
| The transcripts of one item: 7 files, 3.8 MB | 11 ms |
| **One item, with the filter** | **about 19 ms of each second** (the two rows above) |

The cost grows with the events file: about 2.6 ms per MB, once per session of the item. No cache is kept. A session that enters a worktree moves its transcript, so a kept path would be wrong. Since `events-file-size-cap.md` the file is cut past 4 MB, so this cost has a limit: about 18 ms for one read at the cap.

### The stop

`cutRun` and the cap share one function. `cutRun` becomes: find the open run, then call it with `'pause'` and `blockedByCut(run)`.

```ts
// src/pause.ts
type Cut = { cause: 'pause' | 'cap'; refuse?: () => void; outcomeOf: (run: Run) => Transition | undefined }
cutOpenRun({ claude, home }, run: Run, cut: Cut): Promise<void>
```

| Step | Why |
|---|---|
| `pidOf` | The pid is listed only before the stop (R-134) |
| `stillUnsettled`, else return | `claude` took time: another start may have ended the run (lesson 001). `cutRun` did not do it |
| `refuse`, given by the cap only | A start that a newer one replaced throws here, and stops nothing |
| `stopSession` with the cause | |
| `stillUnsettled` and no status, else return | A status that came during the stop wins. The run stays open, and the end of today does the rest |
| `refuse` again | A newer start may have come during the stop: no `capped` line then |
| `changedCopyHalt(home, run) ?? outcome`, written when there is one | A changed copy still halts (R-217) |
| `settleAfterExit` | As today. It looks at the run again after the exit |

What `cappedOutcome` gives:

| Run | At the cap | The spend cannot be read |
|---|---|---|
| An item | `capped` | `blocked` |
| A cleanup of a discard | `blocked`, on the item that waits for it | `blocked` |
| A cleanup after a merge | None: the item is done. The printed line is all | None |

### The journal

```ts
| { kind: 'capped'; path: string; item: string; tokens: number; reason: string }      // new
| { kind: 'retry';   …; cap?: number }
| { kind: 'discard'; …; cap?: number }
| { kind: 'policy';  …; caps: Partial<Caps> }
type StopCause = … | 'cap'
```

`reason` is `20400000 of 20000000 tokens spent: craftory retry --cap <tokens> T-001 raises its cap`. For a cleanup, printed and on its `blocked` line:
`toy-cleanup-T-001-2 spent 1010000 of 1000000 tokens: craftory policy system-cap=<tokens> raises the cap of the next one`.

`tokens` is there because Claude Code deletes old transcripts:
without it, a plain `retry` a month later would find no spend and pass.

### Each reader of the journal

| Reader | With `capped` |
|---|---|
| `openRun` | Closes the run, as `blocked` |
| `isCutCleanup` | A stop of cause `cap` cuts a cleanup, as `pause` does, when it has no status |
| `cleanupStatus`, `leftoversOf` | A cleanup with a stop of cause `cap` before its `settled` line, and no status, has ended: nothing launches it again. One that `pause --now` cut is launched again, as today |
| `isCleaned`, `itemToRebuild` | False: a capped cleanup cleaned nothing |
| `OUTCOMES`, so `hasOutcome` | Has it. Killed before `settled`, the next start only settles |
| `stopCauseOf` | `capped` gives `cap` |
| `STANDINGS` | `capped`. `accept`, `discard`, `park` and `skip` after it change the standing, not the spend |
| `restingState` | `stopsOf` takes `capped` too: `toy is waiting: T-001 is capped: 20400000 of …`. A dependent stalls, as behind a blocked item. The hint for a capped item is `craftory retry --cap <tokens>, skip or park <item>`: a plain `retry` and an `accept` do not free it |
| `refuseStopped` | Throws `T-001 is capped: …` when the start built it. An adopted run is told, exit 0 (R-155) |
| `resumeCrashed` | Never on a capped run: it is closed, and the cap is looked at in the same poll, before the 90 s of a crash end |
| `carryOutRetry`, `isRetryPending` | No change. The raise is on the retry line, so a kill after it loses nothing |
| `awaitedMerge`, `mergedByOwner`, `pendingDiscard`, `lastHandOff` | No change |

### The raise (C7)

`craftory retry [--fresh] [--cap <tokens>] <item> [<message>]`. In `orderRetry`:

```
refuseBusy ─► runToRetry ─► the caps are set ─► refuseSpent, or refuseNoRaise when --cap is given ─► continued or fresh, as today
   continued: refuseLost ─► refuseBusy ─► the question, only with --cap ─► the cap and refuseLost again ─► retry line
   fresh:     refuseSecondDiscard ─► run id ─► the question, always        ─► the cap again ─► discard line
```

`confirmDiscard` becomes `confirmOrder(host, run, changes: readonly string[], refuse: () => void)`. After the yes it calls `refuse` for the checks above, then counts the lines of the project again, as today. The count comes last: `claude` takes time.
`orderContinued` becomes async. The session gets the text of today (`RETRY_MESSAGE`), then the words of the owner.

| Given | Result |
|---|---|
| `retry T-001`, at its cap | `T-001 spent 20400000 of 20000000 tokens: craftory retry --cap <tokens> T-001 raises its cap` |
| `retry --cap 20100000 T-001` | `20100000 is not a raise: T-001 spent 20400000 of 20000000 tokens` |
| `retry --cap 40000000 T-001`, item blocked, not capped | The same raise: one question, then the resume |
| `retry --cap 40000000 T-001`, while it builds | `toy-T-001-1 has not ended: craftory start goes on with it`. It stops at its cap first |
| `retry --cap 40000000 T-001`, session no longer listed, or hook copy changed | The refusal of today, and it names `craftory retry --fresh --cap 40000000 T-001` |
| `retry --fresh --cap 40000000 T-001` | `discard toy-T-001-1 and build T-001 again and raise the cap of T-001 from 20000000 to 40000000 tokens? [y/N] ` |
| `retry T-001`, its cleanup was capped after a discard | A new discard, with its question. A higher `system-cap` is set by `policy` first |
| `--cap 20M`, `--cap 0`, `--cap -1` | Not a number of tokens |

### No way around the cap

| Order on a capped item | What happens |
|---|---|
| Bare `start` | `waiting`, exit 0. Nothing is launched |
| `start T-001`, also after an `accept` or a `park` | `buildFrom` calls `refuseSpent` before `refuseOpen` and before a launch: the message of the table above |
| `retry --fresh T-001` | Refused before its question: the cap covers the item, not the run |
| `skip`, `park` | Allowed. The next item can be built |
| `pause` | `paused`. The next `start` says `waiting` |

`refuseSpent` before a launch also covers an item whose run is over and that is named again. A session stopped before its first transcript could not be resumed.

### Races

| At the same time | Result |
|---|---|
| A status arrives before the poll | `silentRun` returns `undefined` first: no cap is looked at. An item that finished over its cap is done |
| A status arrives during `claude stop` | The status wins. One `stop` line of cause `cap` stays as a record |
| `pause --now` | Both stop the session, both lines can be written. When `blocked` comes last, `retry` still refuses: it compares tokens, not the standing |
| A retry | Refused while the run is not settled. After a settle, `stillUnsettled` sees the other attempt |
| A newer start | The older one ends at its next poll. When it is about to stop a session at its cap, it looks again after `claude agents` and after `claude stop`: it writes no `capped` line. A `claude stop` it had already given leaves its `stop` line |

### A kill at each step

| Killed | The next `start` |
|---|---|
| Before the `stop` line, or between `stop` and `capped` | The run is open. It is adopted, its spend is still over: stopped again, then `capped` |
| Between `capped` and `settled` | Stops again and settles |
| A cleanup of a discard, between `stop` and `blocked` | The cleanup is settled, not launched again. `start` throws `what the run of T-001 left is not removed: craftory retry T-001 discards it again`, which works |

### A spend that cannot be read (C8, C9)

| Case | The cap |
|---|---|
| `undefined`: no event yet, no transcript yet, or a deleted one | The row adds nothing to the sum: what is known is compared. The poll goes on |
| A broken line, or a file that cannot be opened | The session is stopped. The item is `blocked`: `the spend of toy-T-001-1 cannot be read: a line of <file> is not JSON` |
| A usage with a count that is missing, or is not a whole number from zero | The same stop: `a line of <file> holds a bad count of tokens`. Such a sum would compare with no cap |
| The same, on a `retry` or a `start T-001` | The order throws that message before its line. Once the file is mended or moved away, a plain `retry` works. `skip` and `park` always do |

`JSON.parse` puts a piece of the line in its message. One helper replaces it, for transcripts and for events, since each poll reads both:

```ts
// src/recorder.ts — the hook copy holds this file, so the helper adds no import to it
parsedLine<Entry>(file: string): (line: string) => Entry        // throws `a line of ${file} is not JSON`, with no cause
```

`excessOf` catches the error of the read and gives an `Excess` with no `tokens`. This is the one catch. The error is shown and journaled.

Tried: can a poll read half an event while a hook appends it? One process appended lines of 3, 20, 27, 60 and 200 KB, another read the file in a loop. No torn read in about 49,000. The longest event
of the real home has 27 KB. Reads were torn only in a run where the test itself also cut the file to zero, which craftory never does to the events file. So `readEvents` keeps its rule for a last line.

### The limits

- The figure is under the bill: 1.8 % over 21 sessions, 20.8 % on the worst one.
- A turn is seen when its line is written. A cap is passed by the turns in flight, plus one second, plus the time of `claude agents` and `claude stop`.
- A session whose transcript never appears is never stopped by its cap. Never seen past its first seconds.
- When Claude Code deletes the transcripts of an item that was not capped, their spend leaves the sum.
- Sub-agents after a move into a worktree: one session started 16 after its move, all beside its transcript. In 243 of 244 sessions with a sub-agents directory it is there. A session with sub-agents both before and after a move was not seen.

`init` and `policy` print one line more, after `LIMIT`:

```
limit: a cap is compared with what the transcripts hold: 1.8 % under the bill on 21 sessions, 20.8 % on the worst one. The turn in flight is not seen, nor a session with no transcript.
```

### The files

| File | Change |
|---|---|
| `src/caps.ts` | New: the setting |
| `src/budget.ts` | New: the spend against the cap |
| `src/registry.ts` | `caps?` on `Project` |
| `src/cli.ts` | Entries split in `projectFrom` and `setPolicy`; `wideningOf`, `writePolicy`, `runPolicy`, `runInit`; `--cap` in `RETRY_OPTIONS`; `USAGE`; `CAP_LIMIT` |
| `src/approvals.ts` | The message of a bad entry |
| `src/journal.ts` | See above |
| `src/meter.ts` | `isWanted`; `parsedLine` in `entriesOf` |
| `src/recorder.ts` | `parsedLine`, used by `readEvents` |
| `src/pause.ts` | `cutOpenRun`, shared |
| `src/start.ts` | `capsOf` first; `stopAtCap`; `OUTCOMES`, `stopCauseOf`, `refuseStopped`; `refuseSpent` in `buildFrom` |
| `src/hand-off.ts` | `openRun`, `isCutCleanup` |
| `src/cleanup.ts` | `leftoversOf` sees a capped cleanup as ended |
| `src/scope.ts`, `src/project-state.ts` | `STANDINGS`; `stopsOf`, and the hint of a capped item |
| `src/retry.ts` | `RetryOrder` gets `cap: number \| undefined`; `confirmOrder`; the refusals |

`craft.ts`, `session-host.ts`, `guard.ts` and `crash.ts` do not change. The guard denies `craftory retry` and `craftory policy` in a session today.

This design was not drafted in code. The two measures above were run in a throwaway directory.

## Decision candidates

| # | Choice | Alternatives (≤3) | Recommendation | Why |
|---|---|---|---|---|
| C1 | Where a cap comes from before estimates exist | (a) `item-cap` and `system-cap` in the project record, set by `policy` and by the `--policy` flag of `init` · (b) A setting of craftory for all projects · (c) An argument of `start` | (a) | The PRD gives caps to `policy`, with the approvals. (b) is a new file and a new command. (c) is lost at the next start. The caps are a field apart from `policy`, whose entries all go to craft as flags. Trade-off: source-of-a-cap -> project-record. Basis: PRD(ORD-1, and its definition of the policy), PRECEDENT(syntax-of-an-approval -> same-as-the-flag, R-189), R-190, R-194 |
| C2 | A project with no cap, registered before or since | (a) `start` and `retry` refuse before their line, and name the command · (b) A default value · (c) `init` refuses, and a default for the old records | (a) | The evidence asks for the refusal, and a default would make it impossible. No figure fits: 6.5M to 31M seen per item. One check at the entry covers launches, resumes and adopted runs. The cost: the owner types one `policy` for the project of today. Trade-off: project-with-no-cap -> refused-first. Basis: BRIEF(a launch with no cap is refused), DOCTRINE(D-1), docs/lessons/002 |
| C3 | Where the cap of a run is held | (a) In the project record, and a raise on its `retry` or `discard` line · (b) On each launch line | (a) | An open run of today gets a cap with no code for it. The hash of R-212 is on the launch line because it belongs to that copy; a cap belongs to the item. F-029 can add its own field when it records one. The cost: a lower `item-cap` stops an adopted run at the next start. Trade-off: cap-of-a-run -> project-record. Basis: PRECEDENT(field-no-code-reads -> left-out, R-113), PRECEDENT(change-during-a-start -> next-start, R-194), DOCTRINE(D-1) |
| C4 | What the cap of an item covers | (a) The item: all its launches, `retry --fresh` included · (b) One run | (a) | BUD-1 says every item has a cap, and BUD-3 marks the item. With (b), `retry --fresh` gives a whole new cap under a yes that names no cap. The cost: a fresh run can start with little left. Trade-off: scope-of-an-item-cap -> all-its-launches. Basis: PRD(BUD-1, BUD-3), BRIEF(a retry must not bypass the cap) |
| C5 | A cleanup at its cap | (a) It ends like a failed cleanup: told after a merge, the item `blocked` after a discard, never launched again by itself · (b) Launched again by the next start, as one cut by `pause --now` · (c) The item `capped` | (a) | (b) is a loop that spends. (c) turns a done item into a capped one, and its raise would lift the cap of the item, not the one of the session. Each new attempt has its own yes: `retry` discards again. Trade-off: failed-cleanup -> blocks-only-its-own-item. Basis: PRECEDENT(R-168), R-216, DOCTRINE(D-1) |
| C6 | How to read less on each poll | (a) `spendOf` takes a filter: only the rows of this item, or of this cleanup · (b) The spend is read each ten polls, with the liveness · (c) A cache of paths and of bytes read | (a) | BUD-3 says every poll. (a) costs about 19 ms per second, where all the rows cost 68 to 210 ms. (b) lets ten times more pass. (c) is state to keep right when a transcript moves. Trade-off: spend-read-on-a-poll -> only-the-rows-that-count. Basis: PRD(BUD-3, NF-7), the measure above, DOCTRINE(D-1) |
| C7 | The form of a raise | (a) `retry --cap <tokens> <item>` · (b) A new command `raise` · (c) `policy item-cap=…`, then a plain `retry` | (a) | HND-7 puts a retry and a raised cap on one path: same run, same stop, same resume, same refusals. (b) is not in the table of ORD-1 and copies `retry`. (c) alone raises every item to free one; it works too, with no code. A value not above the cap and the spend is refused. Trade-off: form-of-a-raise -> retry-option. Basis: PRD(HND-7, ORD-1, ORD-5), PRECEDENT(opening-a-closed-run -> retry-line-first, R-158), PRECEDENT(question-of-an-order -> after-its-refusals, R-223) |
| C8 | What `undefined` tokens do | (a) They add nothing, and the poll goes on; a `capped` line keeps its figure · (b) The session is stopped · (c) Stopped after a delay | (a) | (b) stops each session in its first seconds. (c) is for a case never seen. The figure on the `capped` line keeps a deleted transcript from freeing the item. The limit is printed. Trade-off: unknown-spend-at-a-cap -> goes-on. Basis: R-228, PRECEDENT(failed-listing-read -> unknown, R-133), PRD(H13), DOCTRINE(D-1) |
| C9 | A transcript that cannot be read | (a) The session is stopped, the item is `blocked`, with a message that names the file only · (b) `start` ends with the error, and the session goes on · (c) Taken as `undefined` | (a) | (b) leaves a session that no cap sees, which BUD-5 forbids. (c) hides an error. (a) costs one catch, and uses the stop of the cap. `retry` works once the file is mended. `spendOf` still throws (R-231). Trade-off: unreadable-spend -> stops-the-session. Basis: PRD(BUD-5, I5), PRECEDENT(failed-guard -> blocks, R-197), PRECEDENT(unreadable-hook-copy -> changed, R-213), instruction(no swallowed exceptions) |
| C10 | Where the limits of a cap are stated | (a) One line more, printed by `init` and `policy` · (b) In this document only | (a) | The owner sets a cap there, and the figure is under the bill. Trade-off: stated-limit -> printed-where-approved. Basis: PRECEDENT(R-218, R-225), BRIEF(state it as a limit of the cap) |

## Test strategy

Vitest, Given/When/Then, `sut`. Mutation on the changed lines, never on `src/processes.ts`.
The first red test: a scene in mode `working`, a transcript of 20 tokens and an `item-cap` of 10; after one poll the stub has a `stop` call, and the journal ends with `stop`, `capped`, `settled`.

A helper beside `openScene` writes the transcript of a session: one line `{ requestId, message: { usage } }`, and one event with its `transcript_path`. The stub needs no new mode:
in `working` the first session waits, and a `--resume` ends it `FINISHED`.

| File | What it proves |
|---|---|
| `test/budget.test.ts`, new | **The evidence.** R2: under the cap, no stop; at the cap, stopped within one poll. R4: `retry --cap` calls `--resume` with the same full id, and the item is done. R1: no cap, no call of `claude`, no line in the journal |
| | R2, C4: two launches of an item are added; the cleanup between them and the sessions of another item are not |
| | R3, C5: a cleanup at its cap, after a merge and after a discard; two starts later, one cleanup call only. One cut by `pause --now` is still launched again |
| | R5: each order of "No way around the cap", with a raise that then works. The same once the transcript is deleted |
| | R6: a status before the poll; a status written by the stub during `stop` |
| | R7, R8: no event, no transcript: no stop. A broken line that holds `SECRET`: stopped, `blocked`, and `SECRET` is in no printed line, no error and no journal line. The same with a broken event |
| | Races: `pause --now` and a retry written during the answer of `claude agents`, and during `claude stop`, by a stub that writes lines |
| | A kill before and after each line of a stop at the cap (`cutAt` of `test/scene.ts`), for an item and for the cleanup of a discard |
| `test/caps.test.ts`, new | Entries: good, `20M`, `0`, 16 digits. `widenedCaps`: up, down, equal, none held |
| `test/cli.test.ts` | `policy` and `init` with caps: the question, no terminal, the record, the printed lines. A launched prompt holds no cap. `--cap`: the question, `n`, no terminal, not a raise, a line of the project during the answer. The refusal that names `--fresh --cap`, then that command |
| `test/meter.test.ts` | The filter: the other transcripts are not opened (a broken one does not throw). The message of a broken line |
| `test/hand-off.test.ts`, `test/scope.test.ts`, `test/project-state.test.ts` | One case each for `capped` |

**What moves.** Each test that calls `start` or `orderRetry` needs `caps` in its project: `test/scene.ts` and the projects of the `start`, `loop`, `parallel`, `restart`, `retry`, `pause` and
`changed-hook-copy` tests. The `INIT` arguments of `test/cli.test.ts` get two entries. Its usage text and the lines printed after `LIMIT` change.

## Out of scope

- An estimate, a cap per size, the approval of an estimate: F-029.
- A view of the spend against the cap: `status` (F-040).
- A raise of an item while it builds: it stops at its cap, then the raise resumes it. Never asked for.
- A cap per day: the PRD leaves it out.
- A cap for other system sessions (console, inbox, lifecycle): none exists yet. They will use `system-cap`.
- A smaller events file (NF-11): 8 ms for 3.2 MB today.
- An item that is done, whose spend is at its cap, and that the owner builds again by name: `start` names `retry --cap`, which answers that the item is done. A higher `item-cap` lets it go. Never seen.

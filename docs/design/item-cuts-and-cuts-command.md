# Design — item-cuts-and-cuts-command

> Brief: F-048 (CUT-6). craftory records the cuts of each finished item: mode, window, outcome of each boundary, sessions, tokens,
> work time, owner's wait. `craftory cuts` compares the modes on finished items of one size.
> Status: self-reviewed ×3, no open candidate

## Context

- **What exists.** The meter gives one sum of tokens for each session (`src/meter.ts`). The journal holds the mode in the `flags` of the
  launch line, the sessions, and the asks with their times. `src/run-record.ts` reads craft's run record while it is there.
- **What is missing.** craft removes its run record when it closes the run (`PB8.md`): the outcomes are lost then. Nothing tells the main thread
  from the sub-agents. No line says which window a session had.
- **The pattern to follow.** `src/backlog-record.ts`: a line of the journal, written after an item, once, by comparing the journal with itself.
  `src/status-view.ts` with `showStatus`: a view is a list of lines that `src/cli.ts` prints.
- **Prior design.** `meter-transcript-spend.md`, `estimate-before-start.md` (C3), `split-cut-join.md`, `auto-compact-window-setting.md` (C3, C9).
- **Rulings kept.** R-002, R-014, R-227 to R-232, R-238, R-247, R-278, R-280, R-281, R-295, R-300, R-322, R-324, R-363, R-364, R-369.
- **R-363 and R-369 stand.** No launch line and no cleanup line gets a window. The `start` line gets it (C3).
- **R-247 stands.** The estimate still reads the transcripts of a finished item. The new line does not feed it (C2).
- **Lessons.** 007: each pattern below is run on recorded lines. 001: a second start can write the same line twice, with the same content, and the
  last one counts. 003: nothing read here enters a prompt.

## Requirements

1. R1. When an item is done, the journal gets one `cuts` line for it. It holds the size, the runs, the number of sessions, the tokens, the part of
   the sub-agents, the work time and the owner's wait.
2. R2. A run holds its mode, the window of each session launched, and the outcome of each boundary as craft wrote it.
3. R3. The outcomes are there although craft removed its record, and although craftory was dead when craft wrote its last
   lines and removed it. One look at the open run is enough.
4. R4. The tokens are those of the meter for the same sessions. The main thread and the sub-agents add up to them.
5. R5. `craftory cuts` groups the finished items by size, then by mode and window. No figure mixes two sizes.
6. R6. A `compact` run with no compacted boundary is shown as not compacted.
7. R7. What is not known is said, and is never shown as zero: tokens with no transcript, boundaries with no record.
8. R8. `craftory cuts` only reads the journal. It calls neither `claude`, `gh` nor `git`, and it writes nothing.

## Design

```
launch ──► first look with a run id ──► … craft appends … ──► craft closes the run ──► status ──► merged ──► done
 start line    hard link, once             same file                 its name is gone                            │
 holds the     run-GXohGF/run-record.md    two names                 ours stays                                  ▼
 window              └───────────────────────────────────────────────────────────► read ──► one `cuts` line in the journal
                                                       transcripts, launch, start, ask ────────┘        │
                                                                                                        ▼
                                                                                                craftory cuts
```

```
$ craftory cuts
size S
  continue: median 8246744 tokens, items with known tokens: 1
    T-005: 8246744 tokens, main thread 6746744, sub-agents 1500000
      sessions: 1, work time: 6 min, waiting for the owner in it: less than 1 min
  compact: median 6927507 tokens, items with known tokens: 1
    T-008: 6927507 tokens, main thread 6027507, sub-agents 900000
      sessions: 1, work time: 56 min, waiting for the owner in it: 49 min
      before implementation: compacted 129256->31175
      before documentation: not compacted: context 100089 below 120000
  compact, window 140000: median 5457312 tokens, items with known tokens: 1
    T-010: 5457312 tokens, main thread 4757312, sub-agents 700000
      sessions: 1, work time: 7 min, waiting for the owner in it: less than 1 min
      not compacted: no boundary compacted this run
      before implementation: not compacted: context 86665 below 120000
      before documentation: not compacted: context 96553 below 120000
size M
  split: no median, items with known tokens: 0
    T-011: tokens not known, a session has no transcript
      sessions: 3, work time: 56 min, waiting for the owner in it: 49 min
      boundaries: not recorded
not compared, their size in the backlog is not S, M or L: T-012
```

The prototype printed this text. The outcomes and the times come from the recorded runs. The items, the sizes and some tokens are made up.

### Pinned: the lines of the run record

The pattern of an outcome, run on the recorded files:

```
/^\S+ ([a-z][a-z0-9-]*) BOUNDARY-CROSSED\(\1\): (.+)$/
```

| Recorded line, under `docs/probes/` | Match |
|---|---|
| `F-041/ledger.txt:31` `slugify-text implementation BOUNDARY-CROSSED(implementation): compacted 129256->31175` | `implementation`, `compacted 129256->31175` |
| `F-041/ledger.txt:37` `slugify-text documentation BOUNDARY-CROSSED(documentation): not compacted: context 100089 below 120000` | `documentation`, `not compacted: context 100089 below 120000` |
| `PB10/ledger.txt:32`, `:38` | the two `not compacted: …` |
| `PB8/ledger-3.txt:29`, `:37` `swap-case-text documentation BOUNDARY-CROSSED(documentation): joined` | the two `joined` |
| `F-041/ledger.txt:30` `slugify-text implementation BOUNDARY(implementation): compact` | none |

- A boundary compacted when its outcome starts with `compacted`. `not compacted: …` does not.
- **`BOUNDARY-PASSED` is in no recorded line.** craft's text says that it marks a position where the run does not stop. It is not read (C10).
- In `continue` craft writes no line of a boundary: its text says so. No record of such a run was kept.

### Pinned: a second name keeps the record

| Fact | Source | What follows |
|---|---|---|
| A hard link to the record kept its last lines after craft removed it | `PB8.md` (`ledger-3.txt`), `PB10.md` (`watch.ts`), on craft 4.3.1 | craftory can do the same |
| craft appends to the record with `>>`. It replaces the file only when it opens the run | `scripts/run-ledger.sh` of craft at `0ef0c5de` | the two names stay one file |
| `close` removes the record by its name | the same script, `cmd_close` | the other name stays |
| The record is there 25 s after the launch. The first boundary comes minutes later | `PB10/journal.jsonl:4`, `PB10/steps.jsonl:7`, `PB10/ledger.txt:31–33` | a look each 5 s links in time |
| The sessions of a run share its state directory | R-324 | one link for a `split` run |

### `src/run-record.ts`: the kept record

```ts
export type Outcome = { readonly phase: string; readonly outcome: string };

export const keepRecord = (home: string, run: Pick<Run, 'path' | 'fullId' | 'at' | 'joins' | 'stateDir' | 'cleans'>): void;
export const readKeptRecord = (stateDir: string): string | undefined;   // `textOf` of the kept file
export const outcomesIn = (record: string): readonly Outcome[];         // in the order of the record
export const isCompacted = (outcome: Outcome): boolean;
```

- `keepRecord` links `<git-common-dir>/craft-runs/<run-id>.md` to `<stateDir>/run-record.md`. It does nothing for a cleanup, once the link is
  there, or with no run id yet.
- `handedOff` (`src/start.ts`, 521) calls it first in its loop, at each look. An adopted run goes through that loop too. Once the link is there,
  a look costs one `existsSync`.
- craftory never writes in the kept file. The record of craft is only read (R-278), and the repository does not change (I3).
- A record that cannot be kept is not an error of the build: no record yet, two file systems, a transcript that cannot be read, or a repository
  that git refuses. The watch of the session goes on, and R7 says that the boundaries are not recorded. The comment of the `catch` gives these
  reasons, as `textOf` does.

### `src/meter.ts`: the sub-agents apart

`SessionSpend` gains `subAgents: number | undefined`, the part of `tokens` that the sub-agents spent. It is undefined when `tokens` is.

- The turns are the same, in the same map by `requestId`. Each one now says whether it is of a sub-agent. So `tokens` does not change.
- A turn is of a sub-agent when it is in a file under `subagents/` and is not a compaction call.
- **A compaction call is of the main thread.** It is in `subagents/model-calls/calls.jsonl.record`, but it holds the context of the session.
- `turnsOf` (69), `tokensOf` (79) and `tokensIfAny` (85) change. `spendOf` keeps its signature. `src/budget.ts` and `src/estimate.ts` read `tokens`
  as today.

| Session of `F-021`, by the prototype | Tokens |
|---|---|
| `tokens` | 450,045, as today |
| `subAgents` | 69,192 |
| the rest | 380,853: the main thread, 251,432, and its compaction, 129,421 |

### `src/work-time.ts`, new

```ts
export type WorkTime = { readonly workMs: number; readonly waitMs: number };
export const workTimeOf = (lines: readonly JournalEvent[], item: string): WorkTime;   // the lines of one project
```

| Number | What it is now |
|---|---|
| `workMs` | The sum of the attempts of the item. An attempt goes from its `launch` or `retry` line to the next line that ends it: `status`, `blocked`, `capped`, `halted`, `settled`, or another `launch`, `cleanup` or `retry` |
| `waitMs` | The time inside these attempts when at least one ask was pending: from its `since` to its `ask-ended` line, or to the end of the attempt. Two asks at once count once |

- **The wait is a part of the work time.** No timer pauses: that is ASK-7. The view says `waiting for the owner in it`.
- The time between a block and its retry, between a yield and its join, and up to the merge is in neither.
- An ask still open at a cut gets its `ask-ended` line after the retry. The end of the attempt bounds it, so the night between counts for nothing.
- An attempt with no end adds nothing. A done item has none.
- `CLOSINGS` of `src/hand-off.ts` (47) is exported, and gives the first four kinds.

`F-041/journal.jsonl`, read by the prototype: 3,385,028 ms of work in two attempts, 2,981,889 of them waiting. It is 56 min and 49 min.

### `src/cuts.ts`, new: the record

```ts
export type RunCuts = {
  readonly mode?: CutMode;                          // none on a run launched before the modes
  readonly windows: readonly (number | null)[];     // one for each launch line of the run; null is no window
  readonly boundaries?: readonly Outcome[];         // none when the record was not kept
};
export type ItemCuts = WorkTime & {
  readonly item: string;
  readonly size?: Size;                             // none when the backlog gives no S, M or L
  readonly runs: readonly RunCuts[];                // one for each state directory, in order
  readonly sessions: number;
  readonly tokens?: number;                         // none when a session has no transcript
  readonly subAgents?: number;
};
export const recordCuts = (home: string, scope: Scope): void;
```

| Field | Where it comes from |
|---|---|
| `mode` | the word after `--boundaries` in the `flags` of the first launch of the run: `launchedCutMode(flags)`, new in `src/cut-mode.ts`. A join has no such flag |
| `windows` | for each launch line, the last `start` line of the project before it |
| `boundaries` | `outcomesIn(readKeptRecord(stateDir))` |
| `sessions`, `tokens`, `subAgents` | the rows of `spendOf` for the launches of the item, cleanups left out |
| `size` | the backlog that `start` has just fetched, in `scope.items` |

- **When.** `recordCuts` runs right after each `recordBacklog` of `src/start.ts` (742, 776). It writes a line for each item whose last line among
  `done` and `cuts` is `done`.
- **So a kill loses nothing.** An item done with no `cuts` line gets it at the next `craftory start`. The items done before this feature get theirs at
  the first start, with `boundaries` left out.
- **All the launches of the item count**, a run that was discarded too. An item built and done again gets a new line, and the last one counts.

The journal (`src/journal.ts`):

```ts
| { readonly kind: 'start'; readonly path: string; readonly autoCompactWindow?: number; readonly origin: Origin }
| { readonly kind: 'pause'; readonly path: string; readonly origin: Origin }          // was one member with `start`
| ({ readonly kind: 'cuts'; readonly path: string } & ItemCuts)
```

`start` (`src/start.ts`, 765) adds `...autoCompactWindowOf(project)` to its line. Each session it launches gets the window of that same project
record (R-363). An older `start` launches nothing once a newer one wrote its line (`refuseReplaced`), so the last line before a launch is the right one.

### `src/cuts-view.ts`, new, and the command

`export const cutsView = (home: string, path: string): readonly string[]`

| Symbol, line today | Change |
|---|---|
| `USAGE` (`src/cli.ts`, 103) | `       craftory cuts`, last |
| `STATUS` (98), `showStatus` (334), `craftory` (519) | beside them `CUTS` and `showCuts`, the same way: the project registered at the current directory |
| `medianOf` (`src/estimate.ts`) | exported |
| `ageOf` (`src/age.ts`, 4) | its text goes in `lengthText(elapsedMs)`, exported. `ageOf` calls it |
| `'--boundaries'` (`src/craft.ts`, in `flagsOf`) | the constant `MODE_FLAG` of `src/cut-mode.ts` |

The name of a group is the mode, then `, window <tokens>` when a session of the item had one. An item with two values shows both:
`compact and split`, `split, window 200000 and none`. It is then a group of its own, and mixes with neither.

| Case | Printed | Exit |
|---|---|---|
| No finished item | `no finished item to compare` | 0 |
| A size with one group | the group, as any other. There is nothing beside it to compare | 0 |
| A transcript that is gone | `tokens not known, a session has no transcript`. The item is out of the median | 0 |
| A run whose record was not kept | `boundaries: not recorded`, and no claim that it did not compact. Nothing in `continue`: craft writes no boundary there | 0 |
| A run launched with no mode | the group `no mode` | 0 |
| An item with no size, or another word | the last line of the text | 0 |
| `craftory cuts T-001` | the usage | 1 |
| A directory that is not registered | `no project is registered at <directory>` | 1 |

The outcomes go through `printable`: a session can write in the record.

### Edge behaviour

| Case | What happens |
|---|---|
| craftory is killed after the link, then craft writes, closes the run and the session writes its status | The link holds each line. The next `start` ends the run and records the item |
| craftory is dead from the launch to the close of the run | No link was made: `boundaries: not recorded` |
| A blocked run is retried | The same state directory, the same record, the same link |
| `retry --fresh` | A new state directory, a new record. The item then has two runs |
| The mode changes before that fresh run | The item is in the group of its two modes |
| The size of the item changes, or its line leaves the backlog, later | The line keeps the size of the day the item was recorded |
| A second `start` records the same item at the same time | Two lines, the same content. The last one counts |

### Known costs

- **An item that is not recorded within 30 days of its sessions can lose its tokens.** Claude Code deletes a transcript after `cleanupPeriodDays`, 30
  by [default](https://code.claude.com/docs/en/settings-reference#cleanupperioddays). It matters for the items done before this feature.
- **A transcript that is broken makes `start` throw while it records its item**, with the name of the file, until it is mended or moved away. The
  estimate already does so (R-231). Never seen.
- **The work time runs until craftory reads the end.** A run that ends while craftory is dead counts up to the next `start`. The time of a crashed
  session counts too. An ask counts from the event of the session, and ends at the look that saw it, about 5 s later.
- **A retry counts from its order.** An attempt opens at the `retry` line, and the session comes back at the next `craftory start`: the time between
  the two is work time. It is 1 s in `F-041/journal.jsonl`.
- **A window set by the owner's own means is not seen**: the variable `CLAUDE_CODE_AUTO_COMPACT_WINDOW` wins over the setting. Nor is a window that a
  resumed session may have lost. No launch made before this feature has a window on its `start` line: it reads as none.
- **A run can be compacted with no boundary compacted**: the window fires inside a phase (`PB10.md`). `not compacted` speaks of the boundaries.
- **The tokens are under the bill**, as the meter's are (3.4 % on PB8, 1.6 % on PB10).
- **The craftory home and the repository on two file systems**: no hard link can be made, so no boundary is recorded. Not run.

### The pages to change

| Page | Change |
|---|---|
| `docs/PRD.md`, CUT-6 | recorded when the item is done; the wait is a part of the work time until ASK-7; the groups are by mode and window; what is not known is said |
| `BACKLOG.md` | F-048 ticked with the link to this page, and the M5 row of the table of milestones (19) |
| `docs/RULINGS.md` | the rows of this page |

### Tried

A prototype in a throwaway copy, on 2026-12-31. The type check and the lint of `src` pass.

| Check | Seen |
|---|---|
| `src` | 415 lines added, 30 removed, in 13 files, 3 of them new (283 lines) |
| A `compact` run with a window of 140000, on the lines of `PB10/ledger.txt`. The record is removed before the status | one `cuts` line, with the mode, the window and the two outcomes |
| The same, with no craftory alive when the last lines are written, the record is removed and the status comes | the same line, written by the next `start` |
| An item done before, with no `cuts` line | recorded at the first `start`, `boundaries` left out |
| `outcomesIn` on the three recorded records | as the table of patterns |
| Existing tests | 50 of 2830 fail, all on a fixed list or text: 24 on the usage and 1 on a journal in `test/cli.test.ts`, 7 on the rows of the meter, 18 on the list of the journal lines |
| Mutation, a real session, two file systems | not run |

## Decision candidates

| # | Choice | Alternatives (≤3) | Recommendation | Why |
|---|---|---|---|---|
| C1 | How the outcomes outlive craft's record | (a) A hard link in the state directory, made at the first look that knows the run id · (b) A journal line for each outcome, read at each look · (c) A copy of the record at each look | (a) | craft writes in the same file, so craftory may be dead when a boundary is crossed and the run closed. (b) and (c) lose what comes between the last look and the close, and a lost `compacted` would then read as not compacted. The cost: nothing across two file systems. Level: mechanics. Trade-off: file-its-writer-removes -> second-name. Basis: PATTERN(docs/probes/PB8.md), PRINCIPLE(data loss ranks first), R-278, R-324. |
| C2 | Where the record of an item lives | (a) One `cuts` line in the journal, written once the item is done · (b) Nothing stored: all is read again at each `craftory cuts` | (a) | The brief says that craftory records these figures, and names the tokens. A transcript is deleted after 30 days, and its tokens cannot be found later. R-247 refused such a line for the estimate, since its evidence named no such field: here the brief does, and the estimate does not change. (b) is smaller, and loses the figures that CUT-8 waits for. Level: contract. Trade-off: figure-whose-source-is-deleted -> journal-line. Basis: BRIEF(craftory records per item), R-013, PRINCIPLE(data loss ranks first), PATTERN(src/backlog-record.ts). |
| C3 | Where the window of a session is read | (a) On the `start` line, which now holds the window of its project record · (b) In the last `policy` line · (c) On the launch line | (a) | All the sessions of a `start` get one window (R-363, R-364), so it is a fact of the `start`. (b) is wrong after an `init`, which writes no line and is the one way to remove a window (R-367). (c) goes against R-363 and R-369. Level: contract. Trade-off: window-of-a-session -> start-line. Basis: R-363, R-364, R-369, BRIEF(the window). |
| C4 | What the work time and the wait are today | (a) The time of the attempts by the journal, and the part of it with a pending ask · (b) The work time with the wait taken out · (c) The time by the recorded events | (a) | (b) is ASK-7, which the brief leaves out. (c) needs old events, and F-049 will cut that file. The view says that the wait is in the work time. Level: story. Trade-off: work-time-before-the-pausing-timer -> wait-included. Basis: BRIEF(not here the work timer that pauses), R-280, R-281. |
| C5 | What counts for an item built by several runs | (a) All its launches, and a group of its own when their modes differ · (b) Its last run | (a) | The spend of a finished item is already all its launches. (b) hides what a discarded run cost. Tokens of two modes under one of them would be a wrong comparison. Level: story. Trade-off: spend-of-a-finished-item -> all-its-launches. Basis: R-247, R-238. |
| C6 | Where a compaction call counts | (a) In the main thread · (b) In the sub-agents, as its file is beside theirs · (c) In a figure of its own | (a) | It reads the context of the main thread, and it is what `compact` costs there. With (b) a `compact` run would seem to use more sub-agents. (c) is asked by nobody. Level: contract. Trade-off: thread-of-a-compaction-call -> main-thread. Basis: R-230, BRIEF(the tokens of the main thread and of the sub-agents), DOCTRINE(D-1). |
| C7 | Which size an item has | (a) The one of the backlog when it is recorded, on the line · (b) The one of the backlog at each `craftory cuts` | (a) | (b) needs a fetch at each look, and loses an item whose line left the backlog. Level: contract. Trade-off: size-of-a-finished-item -> size-when-recorded. Basis: BRIEF(finished items of the same size), PATTERN(src/backlog-record.ts), DOCTRINE(D-1). |
| C8 | What stands side by side in a size | (a) Each group of mode and window, with its median and its items, also when it is alone · (b) The modes only · (c) Only the sizes with two modes | (a) | PB5 compares `continue` with `continue` under a window: (b) would mix the two. PB5 also wants the tokens of each run, which (c) can hide with no word. The median is the figure of CUT-8 and of the estimate. Level: story. Trade-off: groups-of-a-comparison -> mode-and-window. Basis: BRIEF(compares the modes on finished items of the same size), PATTERN(src/estimate.ts), PRINCIPLE(a clear refusal beats a silent wrong result). |
| C9 | Where a `compact` run that never compacted stands | (a) In the group `compact`, with a line that says it · (b) In the group `continue` · (c) In a group of its own | (a) | The owner picks a mode, and that is what the mode gave. (b) reports a mode that nobody picked. (c) makes `compact` look better than what was got. Level: story. Trade-off: mode-that-had-no-effect -> told-on-its-item. Basis: BRIEF(shown as not compacted), DOCTRINE(D-1). |
| C10 | A position where craft wrote `BOUNDARY-PASSED` | (a) Not read · (b) Shown as an outcome | (a) | No recorded line holds it, and the run does not stop there. Level: story. Trade-off: line-never-recorded -> not-read. Basis: DOCTRINE(D-1), PATTERN(docs/lessons/007-match-a-line-that-was-recorded.md). |
| C11 | What is said of a figure that is missing | (a) Its line says that it is not known, and its item leaves the median · (b) The item is left out · (c) The command fails | (a) | (b) hides an item with no word. (c) hides the others. Level: story. Trade-off: spend-that-cannot-be-read -> undefined. Basis: R-228, R-247, PRINCIPLE(a clear refusal beats a silent wrong result). |
| C12 | The form of the command | (a) `craftory cuts`, no argument, text, the project of the current directory, exit 0 also with nothing to show · (b) An item or a size as an argument | (a) | As `status`. Nothing in the evidence asks for a filter. Level: contract. Trade-off: project-of-a-command -> current-directory. Basis: R-300, R-295, DOCTRINE(D-1). |

## Test strategy

Vitest, Given/When/Then, `sut`, fake timers, the stubs. No live run. The gate is the type check, the lint and the tests.

First red test, in `test/cuts.test.ts` (new): `Given a run whose record craft removed at its close, When its item is done, Then its cuts hold the
outcomes of that record`.

| Clause of the evidence | Test |
|---|---|
| The outcomes, although craft removed the record | `test/cuts.test.ts`: `openScene('working', 'MERGED', backlog)` with a size S, a project in `compact`. The record is written up to line 20 of `PB10/ledger.txt`, then a look, then the rest is appended, the file is removed and the status written. Again with no craftory alive from the look on |
| Two items of one size in two modes, never two sizes | `test/cuts-view.test.ts` (new): three lines, S in `continue`, S in `compact`, M in `split`. The whole text is compared |
| A `compact` run with no compacted boundary | the same file: the outcomes of `PB10/ledger.txt`, beside those of `F-041/ledger.txt`, where one compacted |
| The tokens equal those of the meter | `test/cuts.test.ts`: a `split` run of several sessions. `tokens` is the sum of the rows of `spendOf`. `test/meter.test.ts`: the build of `F-021`, 450,045 and 69,192 |

| File | What else it proves |
|---|---|
| `test/run-record.test.ts` | the table of patterns, each line read from its file; a phase that differs from the one in the brackets; the link: once, not for a cleanup, not with no run id, no error with no record |
| `test/work-time.test.ts`, new | the figures of `F-041/journal.jsonl`; an ask open at a cut and ended after the retry; two asks at once; a yield and its join; a launch that never started; another item and another project left out. A property on seeded lines: the wait is never over the work time |
| `test/cuts.test.ts` | one line for each `done`, none twice, one more once done again; an item done before the feature; a kill before and after the `cuts` line; a session with no transcript; two runs in two modes; a window changed before a join; a size that is not known |
| `test/meter.test.ts` | its rows gain `subAgents`. A property on seeded transcripts: it is never over `tokens` |
| `test/cut-mode.test.ts` | `launchedCutMode`: each mode, no flag, another word after the flag |
| `test/start.test.ts` | the `start` line with a window, and with none |
| `test/cuts-view.test.ts` | each row of the table of cases, and an outcome that holds a control character |
| `test/cli.test.ts` | `craftory cuts` printed line by line, nothing journaled; the refusals; the usage |

The tests that compare the whole list of the journal lines gain `cuts` after `backlog`: they are in `changed-hook-copy`, `cleanup`, `cleanup-cap`,
`cli`, `estimate`, `hand-off`, `loop`, `retry`, `split` and `start`.

Helpers: `openScene`, `nextPolls`, `toEnd`, `cutAt`, `RUN_ID` and `sessionIdOf` of `test/scene.ts`; `stateDirIn`, `writeStatus` and `writeTranscript` of
`test/session.ts`; `recordFinished` and `recordSpend` of `test/spend.ts`; `seeded` of `test/seeded.ts`. The run id of a recorded record is replaced by
`RUN_ID`, as `test/stall.test.ts` does.

Mutation runs on the changed lines only.

## Out of scope

- The work timer that pauses during an ask: ASK-7, M6.
- The pick of a mode by its median, and the least number of items for it: CUT-8, M11.
- The estimate read from the `cuts` lines: R-247 holds.
- The cuts of an item that is not done, such as a blocked one: CUT-6 compares finished items.
- The compactions that fire inside a phase: the brief asks for the boundaries.
- A `BOUNDARY-PASSED` line (C10): none was recorded.
- The cuts in `craftory status`, and the spend for each item in a digest (OBS-3): M7.
- The removal of the kept records: each is a few kilobytes, in a state directory that craftory already keeps.

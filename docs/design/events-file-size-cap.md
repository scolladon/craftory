# Design — events-file-size-cap

> Brief: F-049 (NF-11). The events file stays under a fixed size. What craftory still reads from older events is kept: the state of a live
> session, its pending asks, and the transcript path of each session.
> Status: self-reviewed ×3, no open candidate

## Context

- **What exists.** `<home>/events` holds one JSON line for each hook event, of every session of every project (R-029, R-030). Nothing removes a
  line. `event-recorder-inline-settings.md` left that out on purpose: "grows forever".
- **Who writes.** One short Node process for each hook event, by one `appendFileSync` (`src/recorder.ts`, 27). Several run at the same time: the
  main thread, its sub-agents, and the sessions of other projects.
- **Who cannot change.** A session runs the recorder that was copied at its launch, read-only and hashed (R-210, R-212). A session launched before
  this change appends to `<home>/events` with the old code until it ends. No lock can be asked of it.
- **Who reads.** `eventsOf` and `transcriptsIn` (`src/recorder.ts`, 74 and 104). Each call reads the whole file, with no cache (R-240).
- **Rulings kept.** R-002, R-029, R-030, R-038, R-039, R-210 to R-213, R-219, R-228, R-240, R-243, R-277, R-295.
- **R-219 stands.** A line that is kept is kept whole. The brief asks that the others go.
- **R-029 stands.** The recorder writes in one file, `events`. A cut gives the old file another name for about 20 seconds, then removes it.
- **Lessons.** 007: what a cut keeps was run on the recorded events. 001: the cut asks nobody and waits for nothing between its read and its write.
  003: no value enters a prompt.

## Requirements

1. R1. Past the cap, `events` is under it again, and the older file that the cut makes is gone about 20 seconds later.
2. R2. The spend of a finished item, the pending asks and the state of a live session are the same before, during and after a cut.
3. R3. An event recorded during a cut is not lost, whichever recorder wrote it, the old one too.
4. R4. A `craftory` killed between any two steps of a cut loses nothing. The next one goes on.
5. R5. Two `craftory start` that cut at the same time lose nothing.
6. R6. While it waits for a session or for a merge, craftory wakes no more often than once a second.

## Design

```
 look 1: events is over the cap         look 2, 3                 look 4: 10 s have passed        look 5: all is read back
 ─────────────────────────────         ─────────                 ────────────────────────        ────────────────────────
 events        4,713,042 B ─ rename ┐   events      new lines     events      new lines           events      new lines
                                    ▼                                         + kept lines ◄─┐                + kept lines
 events.<time>.<pid>                    events.…    old lines     events.…    old lines ─────┘    (removed)
                                                    + late ones

 a reader, at any time:  read `events`, then the older files ─► each line once ─► sorted by `at`
```

A small example. The session `s-1` asks for a permission. The one before it, `s-0`, is over.

```
before   s-0 Start │ s-0 Stop │ s-0 End │ s-1 Prompt │ s-1 PreToolUse │ s-1 PermissionRequest │
kept                            s-0 End   s-1 Prompt                    s-1 PermissionRequest
why                             its       busy since                    the pending ask, and
                                transcript                              the last event
```

### Pinned: what the file system does

macOS 27.3, APFS, Node 22.22.3, in throwaway directories. A hook opens the file, the cut runs, another hook writes, then the first one writes:

```
$ node late.mjs
set aside [ [ 's', 'next hook\n' ], [ 's.1', 'old\nlate hook\n' ] ]
replaced  [ [ 'r', 'kept\nnext hook\n' ] ]
```

| Fact | Proof | What follows |
|---|---|---|
| A process that opened the file before a `rename` writes in the renamed file | the first line: `late hook` is in `s.1` | the older file stays until no hook can write in it |
| A file that another one replaces takes such a late line with it | the second line: `late hook` is nowhere | the cut never puts a new file over `events` |
| The next append makes a new `events` | `next hook` is in `s`. `appendFileSync` opens with `O_APPEND` and `O_CREAT` | the old recorder needs no change |
| No append is torn or lost when 2 MB are appended at once beside lines of 3 KB and 300 KB from three processes | two runs: 0 torn in 119 and in 14 reads, and the 11,200 lines there each time | the kept lines are written by one append |

### Pinned: what the recorded events say

The 14 recorded files under `docs/probes/` that hold whole payloads: 1,426 events, session by session. A cut was tried after each event, then the
events that follow were added. Six readings were compared: the open requests, the ended turn, the last event of the main thread, `busy` since, `idle`
since, and the last event.

| Fact | Figure |
|---|---|
| Cuts tried, and readings that differ right after | 1,426, and 0 |
| Cuts with later events added, and readings that differ | 20,439, and 0 |
| Kept for one session, at most | 4 events, 27,568 bytes |
| Kept for a session that ended: its `SessionEnd` | 530 bytes at most |
| Lines that `JSON.stringify(JSON.parse(line))` changes | 0 |
| A `PermissionRequest` as the first event after the end of a turn | none of the 6 recorded: the `PreToolUse` of its call comes first |
| Events recorded a few milliseconds out of the order of their `at` | 4, all on two `InstructionsLoaded` in a row. Sorted, 18 of the 1,426 readings change, all in a time and by less than 10 ms |

Claude Code gives a hook 10 seconds: `HOOK_TIMEOUT_SECONDS` in the settings of a session (`src/session-settings.ts`, 9).

### `src/recorder.ts`: the readers see all the files

```ts
export const eventsPath = (home: string): string;                    // <home>/events
export const appendLines = (home: string, lines: readonly string[]): void;   // one append: recordEvent and the cut call it
export const olderFilesIn = (home: string): readonly string[];       // the files named events.<digits>.<digits>, the oldest first
export const recordedLinesOf = (file: string): readonly string[];    // none when the file is gone
export const unlessGone = <Answer>(act: () => Answer): Answer | undefined;   // undefined on ENOENT, any other error goes on

export const readEvents = (home: string): readonly RecordedEvent[] => {
  const file = eventsPath(home);
  const live = recordedLinesOf(file);
  const older = olderFilesIn(home).flatMap(recordedLinesOf);
  return [...new Set([...older, ...live])]
    .map(parsedLine<RecordedEvent>(file))
    .sort(byTime);
};
```

- **`events` is read first, then the older files.** A `rename` moves lines from the first to the second, so a reader finds them in one of the two.
  In the other direction, an older file goes at a later look than the one that put its lines in `events`.
- **Each line once.** During a cut a kept line is in two files.
- **Sorted by `at`.** A kept line is appended after newer ones. Every reader asks what comes last, so the order counts. The sort keeps the order of
  two lines of the same millisecond.
- **A file that is gone reads as empty.** Another craftory may remove it between the list and the read. Without this, that instant would stop a
  session and block its item (R-243).
- `readEventsSoFar` (68) goes: `readEvents` now does its work, and no longer throws when no event was recorded. Only the tests called it.
- A line that is not JSON still throws `a line of <home>/events is not JSON`, also when it is in an older file.
- `recordEvent` writes the same bytes. Nothing new is imported, so `HOOK_FILES` (`src/hook-copy.ts`, 24) does not change.

### `src/events-cut.ts`, new

```ts
const CAP_BYTES = 4_000_000;
// A hook that opened the file before its name changed can still write in it.
const LAST_WRITE_MS = HOOK_TIMEOUT_SECONDS * 1000;

export const neededOf = (events: readonly RecordedEvent[]): readonly RecordedEvent[];   // of one session, in order

// One step at each look: a kill between two of them loses nothing.
export const cutEvents = (home: string): void => {
  const older = olderFilesIn(home);
  if (older.length === 0) setAside(home);
  else if (older.every(isAtRest)) fold(home, older);
};
```

| Step | What it does |
|---|---|
| `setAside` | When `events` holds more than `CAP_BYTES`, renames it to `events.<Date.now()>.<pid>`. The name is new each time, so no rename falls on another file. It goes through `unlessGone`: another craftory may have just renamed it |
| `isAtRest` | The time in the name is more than `LAST_WRITE_MS` ago |
| `fold`, first time | Computes what is needed of each session over all the files. Appends to `events` the lines it does not hold yet, by one append |
| `fold`, next look | Nothing is missing any more: removes the older files, the oldest first, with `rmSync` and `force` |

**A file is removed only by a look that read in `events` all that is needed of it.** So the removal needs no memory of the step before.

`neededOf` keeps these events of a session. It makes no difference between a live session and one that ended.

| Kept | Read by |
|---|---|
| Each `PermissionRequest` that no later event closes | `openAsks` |
| The event of the main thread right after its last `Stop` or `SessionEnd`, or its first event when no turn ended | `turnStart`, since when a session is busy. The end of the turn is not kept for itself: no reading needs it |
| The last event of the main thread | `endedTurn`, `taskInFlight`, `idleSince` |
| The last event | the time of a dead session, `transcriptsIn` |

Most of the time these are the same event.

### `src/asks.ts`, `src/session-state.ts`, `src/session-settings.ts`

The cut asks the readers which events they read. It does not hold a second copy of their rules.

| Symbol, line today | Change |
|---|---|
| `openRequests` (`src/asks.ts`, after `closes`) | exported, answers the events. The map to an `Ask` becomes a function of its own, called by `openAsks` |
| `busySince` (`src/session-state.ts`) | it becomes `turnStart(events)`, exported: the event of the main thread that starts the turn at work |
| `HOOK_TIMEOUT_SECONDS` (`src/session-settings.ts`, 9) | exported |

### `src/start.ts`

`handedOff` (524) calls `cutEvents(run.home)` right after `keepRecord`, at each look: every fifth poll, 5 seconds (R-277). With no older file and a file
under the cap, this costs one list of the home and one `stat`. No interval changes.

**With no `start` at work the file grows, and nobody reads it each second.** The next `start` cuts it at its first look at a session.

### Every interleaving

| What happens | Why nothing is lost |
|---|---|
| A hook opens `events`, the cut renames it, the hook writes | The line is in the older file. It is read at each reading, and `fold` waits 10 seconds |
| A hook writes just after the `rename` | It makes a new `events` |
| A hook writes during `fold` | Both append. The kept lines are one append, the line of the hook another |
| The recorder is the one of before this change | The same: it only appends to `events` |
| A reader between two steps | It finds each line in one file or in both |
| A kill after the `rename` | The older file is there. The next look, of any project, folds it |
| A kill after the append | The next look finds nothing missing, and removes the file |
| A kill between two removals | The oldest goes first. What is needed of all is already in `events` |
| Two `start` rename at the same time | One finds no file, or renames a new small one. Two older files, both folded |
| Two `start` fold at the same time | The same lines twice in `events`. They are read once, and the next cut keeps one |

### Edge behaviour

| Case | What happens |
|---|---|
| One session with a long turn | At most a few events are kept of it, whatever its length |
| A line of 300 KB that is the last one of its session | Kept whole. `events` is under the cap still |
| A session with no `session_id` in its events | Its events are one group, as `transcriptsIn` takes them today |
| A session that recorded no `transcript_path` | Its last event has none, before and after: its spend stays undefined (R-228) |
| The transcript of a session moved | Only its last event counts, and it is kept |
| `craftory status` during a cut | It reads all the files, and cuts nothing (R-295) |
| A line that is not JSON | The poll before the look has read it, stopped the session and blocked the item (R-243). A cut removes no such line |
| No event was ever recorded | Nothing to cut |
| A file of the home named `events.bak`, or any `events.<something>` that no cut made | It is not read, not waited for and not removed: an older file is named `events.<digits>.<digits>` and nothing else |

### Known costs

- **What is kept has no limit of its own.** One line stays for each session ever recorded, about 500 bytes once it ended. The cap is then
  reached by the kept lines alone after about 8,000 sessions. Past that, `events` stays over the cap, nothing is lost, and a cut starts again as soon
  as the last one ended. It costs about 50 ms in each 20 seconds. Not observed, so not handled (D-1).
- **For about 20 seconds the two files together are over the cap.** `events` itself is under it at once.
- **A session can pass the cap between two looks.** It is cut at the next look, 5 seconds later.
- **A reader can miss a kept line for one reading, with three craftory at once.** One appends the kept lines, another removes the older file right
  after, and the third read `events` before the first and lists the older files after the second. The next reading is right, and no file lost a
  line. 0 times in the 2,508 readings of the stress run below, with two processes that cut without a pause.
- **The order now comes from the clock.** If the clock of the machine goes back between two events of a session, they are read in the wrong order. The
  age of a state already came from `at`. Never seen.
- **The events that are cut are gone**: reverting this change does not bring them back. The brief asks for it. A probe that wants the whole history of
  a session copies `events` while the session runs.
- **That Claude Code ends a hook at its timeout is its documentation, not a measure.** The recorder writes right after it opens the file, so 10
  seconds are far more than it needs.
- **An older file that a `start` of before this change finds is not read by it.** craftory is updated when nothing builds (R-112).

### The pages to change

| Page | Change |
|---|---|
| `docs/PRD.md`, NF-11 (623) | the poll is the one that waits for a session or a merge; the events file is cut past 4 MB; the journal has no cap, as the state is rebuilt from it |
| `BACKLOG.md` | F-049 ticked with the link to this page, and the M5 row of the table of milestones (19) |
| `docs/design/event-recorder-inline-settings.md` (387, 622) | "grows forever" and "not observed" point to this page |
| `docs/design/caps-stop-raise-resume.md` (153) | the cost of a read is now bounded by the cap |
| `docs/RULINGS.md` | the rows of this page |

### Tried

A prototype in a throwaway copy, on 2026-12-31 and 2027-01-01. The type check and the lint of `src` pass.

| Check | Seen |
|---|---|
| Two processes that cut without a pause, four that start 600 real recorders of before this change, one that reads. Cap 200 KB, 100 ms in place of 10 s | three runs: the 600 sessions are there, 0 of them missing in any of 2,508 readings, no process died |
| `start` against the stub `claude`, 4.8 MB, a pending permission, a hook that opened the file before the cut and wrote after it | `events` 4,801,874 → set aside at the first look → 300,678 bytes and no other file. The late event is there. One `ask` line, no `ask-ended`. The spend of a finished item is the same |
| The steps on 4.7 MB of recorded events, six sessions | 0.3 ms, then 0.1 ms, 24 ms for the first fold, 27 ms for the second. 2,286 bytes left |
| One read of 4.7 MB | Measured again on the built code, on recorded lines, medians of two runs of 30 reads: about 20 ms, against about 14 ms with the code before. Taking each line once costs about 5 ms, the sort under 1 ms. At 4 MB: about 18 ms against 12 |
| `POLL_INTERVAL_MS` at 500 | the test of R6 fails |
| The existing tests | 6 of 2,926 need a change (see the test strategy) |
| Mutation, Linux, a live session | not run |

Left aside:

| Way | Why not |
|---|---|
| Write the kept lines in a new file and rename it over `events` | A late line is lost: the second line of the probe |
| Cut the file in place | The recorders append while it is cut, and a reader sees a half file (`caps-stop-raise-resume.md`, 290) |
| The recorder cuts when it appends | The sessions already launched do not have that code. A failed recorder loses its event in silence (R-200), and each hook would load the rules of the asks |
| A lock file | The old recorders do not take it, and a kill leaves it behind |
| Keep the older file as a second generation, and read both for ever | Its lines must still be carried over at the next cut. It is the same code, with twice the size |
| Put the transcript paths in the journal and drop the old events | The asks and the state of a live session still need their events. The path also changes during a session |
| Keep all the events of the sessions that are not over | One long turn can pass the cap by itself |

## Decision candidates

| # | Choice | Alternatives (≤3) | Recommendation | Why |
|---|---|---|---|---|
| C1 | The cap | (a) A constant of 4,000,000 bytes · (b) 16,000,000 · (c) An entry of `craftory policy` | (a) | The file is read at each poll, about 6 ms per MB: (a) costs at most 30 ms of each second, (b) 100. One item records 0.8 MB, so a cut comes about every five items. The home of today holds more than 3.2 MB, so PB5 will see a cut. (c) is a setting that nobody asked for. Level: story. Trade-off: value-with-a-default -> constant. Basis: BRIEF(a fixed size), R-283, DOCTRINE(D-1). |
| C2 | What is under the cap | (a) `events`, at once, and the older file is gone 20 seconds later · (b) `events` and the older file together, at each instant | (a) | The evidence says that past the cap the file is under it again. (b) removes the older file while a hook can still write in it, or cuts at half the cap for a sum that no one reads. Level: story. Trade-off: size-during-a-cut -> back-under-the-cap. Basis: BRIEF(past the cap the file is under it again), PRINCIPLE(data loss ranks first). |
| C3 | Who cuts, and when | (a) `start`, at each look at a session · (b) The recorder, at an append · (c) `start`, at each poll | (a) | (b) does not reach the sessions already launched, and slows each hook. (c) looks five times as often for a file that grows by 0.8 MB per item. With no `start` the file grows, and nobody reads it. Level: mechanics. Trade-off: time-of-a-cut -> each-look. Basis: R-210, R-277, DOCTRINE(D-1), PATTERN(src/run-record.ts). |
| C4 | How a cut loses no event | (a) Rename the file, wait for the timeout of a hook, append what is needed, and remove the file once that was read back · (b) A new file over the old one · (c) A lock | (a) | (b) loses the line of a hook that had opened the file: the probe shows it. (c) is not known to the old recorders. Level: mechanics. Trade-off: cut-beside-writers -> set-aside-then-removed. Basis: BRIEF(an event recorded during the cut is not lost), PRINCIPLE(data loss ranks first), R-210. |
| C5 | What is kept | (a) For each session the events that a reader asks for, at most a few, as whole lines · (b) All the events of the sessions that are not over · (c) A line of a new shape with the state of each session | (a) | (b) can pass the cap with one session, and the cut must then know which ones are over. (c) goes against R-030, and each reader would have two shapes to read. The events that go cannot be found again: the brief orders it. Level: story. Trade-off: events-kept-by-a-cut -> those-that-are-read. Basis: BRIEF(what craftory still reads from older events is kept), R-029, R-030, R-219, DOCTRINE(D-1). |
| C6 | The order of the events that are read | (a) By their time `at` · (b) By their place in the file | (a) | A kept line is written after newer ones. With (b) an old `Stop` would read as the last event of a session that works. The recorded events give the same readings both ways, but for times that move by less than 10 ms. Level: mechanics. Trade-off: order-of-the-events -> by-their-time. Basis: R-030, PRECEDENT(R-301), BRIEF(the same before and after). |
| C7 | The kept lines alone are over the cap | (a) They stay, and the file is over the cap · (b) The oldest sessions go · (c) `start` refuses to go on | (a) | It takes about 8,000 sessions. (b) loses the spend of a finished item, which the evidence names. (c) stops the build for a file that is only slow to read. Level: story. Trade-off: kept-lines-over-the-cap -> nothing-lost. Basis: DOCTRINE(D-1), PRINCIPLE(data loss ranks first), BRIEF(the transcript path of each session). |
| C8 | What "polls no more often than once a second" covers | (a) The waits for a session and for a merge · (b) Each wait of craftory | (a) | NF-11 is named "Idle cost". Two waits are quicker: 100 ms for a stopped process to exit, 250 ms for the check of the CLI. Both last only while a process that craftory just stopped or started ends. (b) makes each stop slower and touches `src/processes.ts`, for no idle cost. Level: story. Trade-off: scope-of-the-poll-rate -> idle-waits. Basis: BRIEF(covers NF-11), R-063, R-108, DOCTRINE(D-1). |
| C9 | What is said of a cut | (a) Nothing · (b) One line printed by `start` | (a) | Nothing changes for the owner: no figure, no ask, no state. Level: story. Trade-off: showing-a-cut -> silent. Basis: DOCTRINE(D-1), DOCTRINE(D-6). |

## Test strategy

Vitest, Given/When/Then, `sut`, fake timers, the stubs. No live run. The gate is the type check, the lint and the tests.

First red test, in `test/events-cut.test.ts` (new): `Given events over the cap, When start has looked at its session for 20 seconds, Then the events file
is under the cap and no other events file is left`.

| Clause of the evidence | Test, in `test/events-cut.test.ts` but for the last |
|---|---|
| Past the cap the file is under it again | `openScene('working')`, sixteen events of 300 KB of another session, then looks: the size of each `events*` file |
| The spend of a finished item is the same | `recordFinished` before the cut, with its tokens. `spendOf` is compared before, after each look, and at the end |
| The pending asks are the same | A `PermissionRequest` recorded before the cut: one `ask` line in the journal and no `ask-ended`, up to the end |
| The liveness of a live session is the same | `sessionStateOf` for `busy`, `idle` and dead, on the prefixes of `PB12/events-t003.jsonl` and `PB9/events-a.jsonl`, with a cut after each |
| An event recorded during the cut is not lost | **The test opens `events` for append before the look, and writes in it after the rename.** It goes on to the end of the cut, then reads that event. A cut that replaces the file fails it, and so does one that removes the older file too soon |
| craftory polls no more often than once a second | `test/start.test.ts`: `setTimeout` is spied for 20 seconds, over four looks. There are 20 waits, each of 1000 ms or more. The same during the wait for a merge |

| File | What else it proves |
|---|---|
| `test/events-cut.test.ts` | at the cap exactly, nothing is cut; at 10 s exactly the older file stays; a kill after each step, then another `start`; two older files; the lines already in `events` are not written again; no event at all. `neededOf`: each row of its table alone. A property on seeded turns, where a `PreToolUse` comes before each request: the readings of the kept events with later ones added are those of all the events |
| `test/recorder.test.ts` | events in two files; a line in both, read once; a kept line after a newer one, read in its time; two lines of one millisecond keep their order; a file that has another start of name is not read; a broken line in an older file; `unlessGone` lets another error go on |
| `test/hook-copy.test.ts` | no change: the list of the copied files is the same |

Changes in the existing tests, all seen in the prototype:

| Test | Why it changes |
|---|---|
| `test/recorder.test.ts`, `readEvents` with no event | it answers none, and no longer throws `ENOENT` |
| `test/asks.test.ts`, four cases that add a recorded line of an earlier time after a later one | the added line takes a later `at`, as it would have had |
| `test/start.test.ts`, a session that waits on one task then on another | it mixes the real clock of a hook process with the fake one: `waitOn` holds the transcript path, and the first `endTurn` goes |

Helpers: `openScene`, `nextPolls` and `sessionIdOf` of `test/scene.ts`; `recordFinished` and `recordSpend` of `test/spend.ts`; `seeded` of
`test/seeded.ts`. A test that mixes `endTurn`, which runs a real process, with `recordEvent` under fake timers must set the fake clock.

Mutation runs on the changed lines only. `cutEvents` runs at each look of each test of `start`: its own tests call it directly.

## Out of scope

- A cap on the journal: the state is rebuilt from it.
- A setting for the cap, or a command that cuts.
- A cut by `craftory status` or by the recorder (C3).
- Fewer fields in a kept line: R-219.
- A file for each session: R-029.
- The hook copies and the state directories that stay in the home.

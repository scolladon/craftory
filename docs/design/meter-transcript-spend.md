# Design — meter-transcript-spend

> Brief: F-027 (BUD-2). A query reads the spend of every session craftory started from its transcripts: sub-agents included, each billed turn once,
> item sessions and system sessions apart.
> Status: self-reviewed ×2

## Context

- **What exists.** The journal has a `session` line for each session. Each recorded event of a session holds the path of its transcript.
  The last one counts: after `EnterWorktree` the file is at a new path only (docs/probes/PB2.md, finding 6).
  `transcriptOf` in `src/craft.ts` reads it for the run id, and throws when there is none.
- **What is missing.** Nothing reads what a session spent.
- **Who comes next.** F-028 reads the spend of an item and of a system session on each poll. F-029 takes a median of past items.
- **Rulings kept.** R-002 and PRD §10 (no port until a test must swap a dependency: the Meter is one file), R-016 and R-039 (a line read back is typed, with no
  runtime check), R-060 (no recorded event: `findRunId` throws), R-112 (a line with no path matches no project).
- **Not the same case as R-154.** A torn last line of the journal throws. craftory writes the journal, and is not writing it while it reads. Another
  process writes a transcript while craftory reads it.

## Requirements

1. R1. The query gives one row per `session` line of a project: `launch` or `cleanup`, the item, the name, the tokens.
2. R2. The tokens of a session are the sum of the four kinds over its billed turns. A turn written on several lines counts once.
3. R3. The turns of its sub-agents and its compaction calls are in the sum.
4. R4. A session with no transcript to read gives `undefined`, never zero.
5. R5. A last line that is not ended is left out. Any other broken line throws.
6. R6. A session that was resumed gives one row, and its transcript is read once.

## Design

```
 journal                                 events                    transcripts
 session craftory-toy-T-004-2  ──id──►  transcript_path  ──►  <id>.jsonl                                 251,432
    │ same name                                               <id>/subagents/agent-*.jsonl                69,192
    ▼                                                         <id>/subagents/model-calls/calls.jsonl.record  129,421
 launch T-004                                                                                            ───────
    │                                                                     each requestId once              450,045
    ▼                                                                                                       │
 { kind: 'launch', item: 'T-004', name: 'craftory-toy-T-004-2', tokens: 450045 }  ◄─────────────────────────┘
```

The figures are those of the fixture below, a part of the real run.

### What Claude Code writes

Read on the 21 transcripts of the toy repository, CLI 2.1.358 for the last ones.

| Fact | Measured |
|---|---|
| A turn spans several lines, each with the usage of the whole turn | 1,338 lines with a usage above zero. All the lines of one `requestId` hold the same usage |
| `requestId` names one turn | One `message.id` for each `requestId`, and the reverse. None is in two files of one session. 45 are in the transcripts of 2 or 3 sessions, the copies of PB3: a sum over the 21 sessions counts them more than once |
| A line with no `requestId` | 3, of model `<synthetic>`, all zeros |
| A compaction call has no `message` | `attachment.came` holds its `requestId` and `usage`, in `calls.jsonl.record`. 5 sessions, 669,221 tokens. None of them is in another file |
| `cost-state` holds the true total, sub-agents included | Written only when the process stops. A running session has none, or an old one after a resume |
| Each file ends in a line end, with no empty line | All |

Counting each line gives 102,262,462 tokens. Counting each turn gives 57,085,143. With the compaction calls: 57,754,364.

### The rows (C3)

| Journal | Row |
|---|---|
| `launch`, `session`, then `resume` twice | One, of kind `launch`. A resume writes no `session` line and goes on in the same transcript |
| `cleanup`, `session` | One, of kind `cleanup` |
| `launch` with no `session` | None: the session is not known yet. `findLaunched` writes its line when it is found |
| Two `launch` lines with the same name, since the first never started | One: the rows come from the `session` lines |
| A `session` line whose name has no launch | Throws. craftory writes the launch first, so the journal is broken |

An item that was discarded and built again has two rows of kind `launch`. F-028 adds them up, or takes the row of one cleanup by its name.

### When there is nothing to read (C2)

| Case | Tokens |
|---|---|
| No recorded event yet, or no events file | `undefined` |
| An event, and the transcript is not written yet | `undefined` |
| Claude Code removed the transcript | `undefined` |
| A transcript with no billed turn yet | 0: this is true |
| No `subagents` directory | The turns of the main thread |
| The last line is half written | Left out. The next read has it |
| A broken line before the last line end | Throws |

The type makes the caller handle `undefined`. What a cap does with it is for F-028.

### The limit

The figure is a little under what Claude Code bills. Some calls are written in no file that was found.

| | Under `cost-state` |
|---|---|
| The 21 sessions | 1.8 % (57,754,364 of 58,817,764) |
| The 5 sessions that compacted | 1.4 % to 2.6 %. It would be 3.0 % to 4.9 % without the compaction calls |
| The worst: a session of 0.27M | 20.8 % |
| 9 sessions | 0 |

A comment on `spendOf` says it, because the author of a cap reads that. F-028 prints caps, so it can print the limit too (R-218).

### The files

| File | Change |
|---|---|
| `src/meter.ts` | New, about 95 lines: `spendOf`, `SessionSpend` |
| `src/recorder.ts` | `transcriptOf` comes here and answers `undefined` when there is none. `HookPayload` gets `transcript_path` |
| `src/craft.ts` | Its own `transcriptOf` goes. `findRunId` throws the same message, `runIdIfAny` returns `undefined` as today |
| `src/hand-off.ts` | `isOpening` is exported |

```ts
// src/recorder.ts
transcriptOf(home: string, fullId: string): string | undefined      // eventsOf(home, fullId).at(-1)?.payload.transcript_path

// src/meter.ts
export type SessionSpend = {
  readonly kind: 'launch' | 'cleanup';
  readonly item: string;
  readonly name: string;
  readonly tokens: number | undefined;      // undefined: no transcript to read. That is not zero
};
export const spendOf = (home: string, path: string): readonly SessionSpend[]

// private
tokensIfAny(transcript: string | undefined): number | undefined     // existsSync, then tokensOf
tokensOf(transcript: string): number                                // new Map([[requestId, tokens], …]), then the sum of its values
filesOf(transcript: string): readonly string[]                      // it, then globSync('subagents/**/*.jsonl*', { cwd: <the path without .jsonl> })
entriesOf(file: string): readonly Entry[]                           // split on the line end, slice(0, -1), JSON.parse
callOf(entry: Entry): Billed                                        // attachment?.came ?? { requestId, usage: message?.usage }
```

- `slice(0, -1)` is all of R5: what follows the last line end is empty, or half written.
- The glob takes `calls.jsonl.record` and leaves out `agent-*.meta.json`. On a directory that does not exist it gives nothing.
- `spendOf` uses `linesOf(home, path)`: the `session` lines give the rows, and `isOpening` with the same `name` gives `kind` and `item`.

### Tried

On a draft in a throwaway copy, Node 22.22.3. The type check and the lint pass.

| Tried | Result |
|---|---|
| The 21 real sessions, against a separate count in Python | The same figure for each session, 57,754,364 in all |
| The real home: T-004, its cleanup, T-005, T-006 | 6,927,507 · 159,842 · 8,246,744 · 6,511,063 |
| The 21 main transcripts, each cut at 50 random bytes | 1,050 cuts: none throws, the figure never goes down nor above the whole |
| The time | 278 ms for the 21 sessions with a small events file. 210 ms for the 4 sessions of the real home, whose events file has 3 MB and is read once per session |
| The tests of today | 1,694 of 1,695 pass. See "What moves" |

## Decision candidates

| # | Choice | Alternatives (≤3) | Recommendation | Why |
|---|---|---|---|---|
| C1 | The unit of spend | (a) Tokens, the four kinds in one sum · (b) USD from `cost-state` · (c) USD from a price table in craftory | (a) | The PRD counts tokens in E11, E13, CUT-6, CUT-8, SC10 and R3, and so does the evidence of the item. (b) does not exist while a session runs, and F-028 reads on each poll. (c) goes stale with each model. The USD of the probes is a record made after the stop. The cost: a token read from the cache weighs as much as one written. One number is kept, since no code reads the kinds apart. Trade-off: unit-of-spend -> tokens. Basis: PRD(E11, E13, CUT-6, SC10), BRIEF(a sub-agent's tokens are in it), R-113 |
| C2 | What a session with no transcript to read gives | (a) `undefined` · (b) 0 · (c) Throw | (a) | (b) hides spend from a cap. (c) ends the poll of F-028 in the first moments of each session, and makes one removed file hide all the other rows. (a) forces the caller to choose. Trade-off: spend-that-cannot-be-read -> undefined. Basis: PRECEDENT(failed-listing-read -> unknown, R-133), instruction(types over runtime checks) |
| C3 | The shape of the query | (a) `spendOf(home, path)`: one row per session · (b) Two totals, items and system · (c) `spendOf(home, fullId)`: one session, the caller finds which | (a) | (b) does not give F-028 the spend of one item, and one `undefined` spoils a total. (c) leaves "every session" and "apart" to each caller. The cost of (a): a poll reads all the sessions of the project. Trade-off: shape-of-the-spend -> row-per-session. Basis: BRIEF(item and system sessions apart), DOCTRINE(D-1), PRECEDENT(R-110: by project path) |
| C4 | The compaction calls | (a) Counted · (b) Left out, and stated as a limit | (a) | BUD-2 asks for each billed turn, and each of these calls is billed. It was seen in 5 sessions, so D-1 does not put it off. It costs about 4 lines: one field of a type, `attachment?.came ??`, and the end of the glob. Without it an item run is up to 4.9 % under, with it 2.6 %. If a later CLI moves the file, the figure falls back to (b). Trade-off: billed-call-outside-a-turn -> counted. Basis: PRD(BUD-2, I5), DOCTRINE(D-1: observed) |
| C5 | A broken line in a transcript | (a) What follows the last line end is left out, any other broken line throws · (b) Each line that does not parse is skipped · (c) Any broken line throws | (a) | (b) hides spend. (c) fails on a live session. R-154 is about a file that craftory writes itself, so it stays. Trade-off: torn-last-line-of-a-live-transcript -> left-out. Basis: BRIEF(only that last line), instruction(no swallowed errors) |
| C6 | The key of a turn | (a) `requestId` · (b) `message.id` with `requestId` | (a) | A compaction call has no `message.id`. The two name the same turns in all the files. The 3 lines with no `requestId` are zeros and share one entry. Trade-off: key-of-a-billed-turn -> request-id. Basis: the matrix above, DOCTRINE(D-1) |
| C7 | Where the path of a transcript is found | (a) `transcriptOf` moves to `src/recorder.ts` and answers `undefined` · (b) It stays in `src/craft.ts`, exported, behind a check of `eventsOf` | (a) | It reads the recorded events, which are not craft's. (b) copies the check of `runIdIfAny` and reads the events file twice. `craft.ts` loses 5 lines. The cost: one assertion moves. Trade-off: reader-of-a-recorded-field -> recorder. Basis: R-002, R-039, instruction(DRY) |
| C8 | Where the fixtures live | (a) `docs/probes/F-021/transcripts/`, beside the journal of that run · (b) `test/fixtures/` | (a) | The tests read the recorded evidence from `docs/probes` today. The journal of F-021 is there and names these sessions. Trade-off: fixture-of-a-live-run -> its-probe-record. Basis: PATTERN(test/recorder.test.ts, test/silence.test.ts, test/session.ts) |

## Test strategy

Vitest, Given/When/Then, `sut`. `npm test`, then mutation on the changed lines of `src`.
The first red test: the cleanup of T-004 has a row of 159,842 tokens.

### The fixtures

From the two sessions of T-004 in F-021. The journal is `docs/probes/F-021/journal.jsonl`, as it is: its project path is `~/workspace/perso/craftory-toy`, given to
`spendOf` as text. The test copies it in a home, and writes one event per session with the path of the fixture.

| File, under `docs/probes/F-021/transcripts/` | Lines kept |
|---|---|
| `abf6f358-….jsonl` | The whole cleanup: its 6 assistant lines and its last `cost-state` |
| `f030e2dc-….jsonl` | One `user` line, the first 7 assistant lines, the `<synthetic>` line |
| `f030e2dc-…/subagents/agent-ab35….jsonl` | The 10 assistant lines of one sub-agent |
| `f030e2dc-…/subagents/model-calls/calls.jsonl.record` | Its 2 lines |

A kept line holds only `type`, `requestId`, `message.id`, `message.model` and the four counts of `usage`; for the record, `attachment.source` and `attachment.came` with its
`requestId` and the same four counts; for `cost-state`, `modelUsage` with its four counts. No text, no path, no name. Before the commit, a search for `/Users`, `~`,
`content`, `cwd` and `text` in the directory must find nothing.

The sum by hand is a table in the test, one line per turn. The expected total is written as a number.

| Session | Turn | input + output + cache read + cache creation | Tokens | Lines |
|---|---|---|---|---|
| cleanup | 1 | 2 + 187 + 21,344 + 24,813 | 46,346 | 1 |
| | 2 | 2 + 416 + 46,157 + 9,934 | 56,509 | 2 |
| | 3 | 2 + 312 + 56,091 + 582 | 56,987 | 3 |
| | | | **159,842** | |
| item | 1 | 2 + 235 + 21,344 + 52,911 | 74,492 | 1 |
| | 2 | 2 + 618 + 74,255 + 11,005 | 85,880 | 2 |
| | 3 | 2 + 977 + 85,260 + 4,821 | 91,060 | 4 |
| its sub-agent | 1 | 2 + 225 + 0 + 8,382 | 8,609 | 2 |
| | 2 | 2 + 227 + 8,382 + 5,614 | 14,225 | 2 |
| | 3 | 2 + 370 + 13,996 + 372 | 14,740 | 2 |
| | 4 | 2 + 335 + 14,368 + 807 | 15,512 | 2 |
| | 5 | 2 + 363 + 15,175 + 566 | 16,106 | 2 |
| its compaction | 1 | 2,309 + 3,738 + 123,374 + 0 | 129,421 | 1 |
| | | | **450,045** | |

The `cost-state` of the cleanup says the same: 6 + 915 + 123,592 + 35,329 = 159,842.

### The tests

| File | What it proves |
|---|---|
| `test/meter.test.ts` | R1, R2, R3, R6: the journal of F-021 gives four rows in order. T-004 is a `launch` of 450,045, resumed twice, and a `cleanup` of 159,842 |
| | R2: the cleanup equals its `cost-state` |
| | R3: with no `subagents` directory, T-004 gives 251,432 |
| | R4: T-005 and T-006 have no event: `undefined`. The same with no events file, and with an event whose file is gone |
| | R5: the cleanup cut inside the first line of its turn 2 gives 46,346. The same broken line followed by a line end throws |
| | R1: the lines of another project give no row. Two launches with one name and one `session` line give one row. A `session` line with no launch throws |
| `test/recorder.test.ts` | `transcriptOf`: the path of the last event of the session, on the events of PB2 where it moves, `undefined` for another session |

**What moves.** `test/start.test.ts`, "Given its events are gone, When another item is started twice": the first start still throws, with
`no recorded transcript for the session` in place of `ENOENT`.

### The check on the real files

CI has none of them, so it is done once, by hand, before the review (lesson 004). A script outside the repository writes a home with a `launch`, a `session` and an event for each
of the 21 transcripts, and calls `spendOf`. A second count, in another language and with no code of craftory, must give the same figure for each session.
Then the reader is broken on purpose, with each line counted: the two counts must differ. The draft passed the first part. The counts go in the pull request, with no path.

## Out of scope

- Caps, `capped`, a raise, and what a cap does with `undefined`: F-028. Estimates: F-029.
- A command or a status line that shows the spend: no evidence asks for it.
- The tokens of the main thread and of sub-agents apart (CUT-6): M5 reads them.
- A faster read, by item or from the last byte read: 210 ms today. F-028 polls each second and can measure it there.
- A copy that a resume starts (R-140): it is stopped at once and only its short id is journaled, so the meter does not see it. A copy holds the turns of its source. Seen in PB3 only: no journaled session shares a turn with another.
- Two `session` lines for one session, if a second start finds a session while the first still launches it: it would count twice. Never seen.
- The sub-agents of a session that enters a worktree: PB2 started none, so whether their directory moves too is not known.
- The calls that no file holds: only `cost-state` has them, after the stop.

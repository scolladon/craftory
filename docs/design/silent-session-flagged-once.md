# Design — silent-session-flagged-once

> Brief: F-055 (SUP-4). A session that the listing shows at work, with no recorded event and no growth of its transcript for the stall
> delay, is flagged once: one line of the journal, one line printed by `start`, and `status` shows it. craftory leaves the session alone.
> Status: self-reviewed ×2, no open candidate

## Context

- **What exists.** `tellLook` in `src/start.ts` prints the line of `silenceOf` when it changes, one look each 5 s. A live session gets a
  line only for a background task. A session that hangs in the middle of a turn gives nothing, for ever.
- **The closest patterns.** An ask: one journal line named by its session and its `since`, so no look and no restart writes it twice
  (`src/asks.ts`). A silent row: one line printed when it changes, and the same line in `status` (`src/silence.ts`).
- **Prior design.** `liveness-silent-rows.md`, `asks-detected-in-time.md`, `stalled-boundary-continue-or-join.md`.
- **Settled by rulings, not asked again:**

| Question | Answer | Ruling |
|---|---|---|
| The delay, its default, its unknown values | `stall-delay` of `policy`, 5 min with none set or with an unknown value | R-354, R-337 |
| Whether `status` may write the flag | No, it only reads | R-295 |
| What a cut of the events file keeps | The events that are read. `events.at(-1)` of each session is kept already: no change | R-387 |
| What is printed during the wait at a boundary | Nothing. That session is idle, this item is about a busy one | R-357 |

**Beside R-130.** It says of three rows (background task, unknown, dead) that they are printed on change and not journaled. This is a
fourth row, printed the same way. Its journal line is what the brief orders. R-130 and R-301 refused a line at each change of a session.
Here only the flag is written: neither the silence under the delay nor its end gets a line.

## Requirements

1. R1. Nothing is flagged before the stall delay.
2. R2. Past it, one line is journaled and one is printed, and no second one at the next looks.
3. R3. An event recorded, or a transcript that grew, within the delay: nothing is flagged.
4. R4. The session is neither stopped nor resumed.
5. R5. `status` shows the flag until the next sign of the session. It writes nothing.
6. R6. A restart of `start` counts from the same moment and journals no second line for the same silence.

## Design

The text assumes the recommended option of each candidate.

```
 look, each 5 s: the listing says `busy`
      │
      ▼
 last sign = the later of ── `at` of the last recorded event      14:02:10   PreToolUse, Bash
      │                   └─ time of the transcript file          14:02:11   the call was written
      ▼
 now - last sign ≥ stall delay? ── no ──► nothing
      │ yes, at 14:07:11
      ▼
 a `silent` line of this session with since 14:02:11? ── yes ──► nothing more
      │ no
      ▼
 journal: { kind: 'silent', path, fullId, since: 14:02:11 } ──► start prints it once, status shows it
      │
 14:20  PostToolUse: the last sign is no longer 14:02:11 ──► status shows it no more. A new silence has a new `since`
```

### Pinned: a long tool call reads the same

Times, tool names and line types of real sessions of this repository, no content.

| Fact | Seen |
|---|---|
| Foreground `Bash` calls of 5 min or more, 27 sessions, 4 days | 19, from 5.1 to 144.5 min: gates, waits on the CI, a mutation run |
| Lines of the transcript during such a call | One when it begins, then none of the session's work. 7 of the 19 hold `queue-operation`, `attachment` or `pr-link` lines |
| Events during a call | `PreToolUse` when it begins, `PostToolUse` when it returns. No recorded hook fires between |
| The listing, read from inside a `Bash` call of a background session | `busy`, `working` |
| A question, 5 to 579 min | Not this case: the listing says `waiting`, and an ask is journaled |
| The recorded toy runs, `docs/probes/` | No gap above 43 s inside a call, questions and permission prompts left out |

So the answer to the brief is yes. craftory cannot tell a long call from a stuck one: both stand after a `PreToolUse` with no end. C1
flags both, and the printed line says that it can be either.

### Pinned: the time of the transcript file

347 transcripts written in the last 6 days, the time of the file against the time in its last line:

| The time of the file is | Files |
|---|---|
| before its last line | 0 |
| after it | 0.1 s for the median, 0.9 s for 90 % |
| more than 5 min after it | 7: a later line with no time in it, or another write |

The file never reads older than its last line, so it never makes a false flag. A late write can only delay one.

### `src/silence.ts`

```ts
const WORKING = 'busy';

// Undefined when Claude Code has not written the file yet.
const grownAt = (transcript: string | undefined): string | undefined =>
  transcript === undefined
    ? undefined
    : statSync(transcript, { throwIfNoEntry: false })?.mtime.toISOString();

// The two times have one form: the later one sorts last.
const lastSign = (home: string, fullId: string): string | undefined => {
  const last = eventsOf(home, fullId).at(-1);
  return [last?.at, grownAt(last?.payload.transcript_path)]
    .filter((at) => at !== undefined)
    .toSorted()
    .at(-1);
};

const isFlagged = (home: string, fullId: string, since: string | undefined): boolean =>
  readJournalSoFar(journalPath(home)).some(
    (line) => line.kind === 'silent' && line.fullId === fullId && line.since === since,
  );

export const recordSilence = (
  home: string,
  project: Project,
  { path, fullId }: Pick<Session, 'path' | 'fullId'>,
  { status }: ListedSession,
): void => {
  const since = lastSign(home, fullId);
  if (status !== WORKING || since === undefined) return;
  if (Date.now() - Date.parse(since) < stallDelayMsOf(project)) return;
  if (isFlagged(home, fullId, since)) return;
  appendEvent(journalPath(home), { kind: 'silent', path, fullId, since });
};
```

`silenceOf` keeps its signature. After its dead and unknown lines, and before the background task:

```ts
if (isFlagged(home, fullId, lastSign(home, fullId)))
  return `${name} gives no sign of work: it is stuck or in a long call, claude attach ${shortId} opens it`;
```

`recordSilence` is the command, `silenceOf` the query. Both `start` and `status` call `silenceOf` today, so both show the flag with no
other change.

### `src/start.ts`, `tellLook` (473)

```ts
const isOpen = canAsk(run, open, listed);
if (isOpen) recordSilence(run.home, run.project, open, listed);
const silence = silenceOf(livenessOf(listed), run.home, open);
if (silence !== undefined && silence !== told.silence) console.log(silence);
if (!isOpen) return { ...told, silence };
// recordAsks and the rest, unchanged
```

`canAsk` moves up, and is called once as today. It reads the run again after the listing: no flag is written for a run that is over, and it
throws when a newer `start` came. That start then throws before it prints the silence, and not after.

### The other files

| File | Change |
|---|---|
| `src/journal.ts` `Transition` | `{ readonly kind: 'silent'; readonly path: string; readonly fullId: string; readonly since: string }`, beside `ask-ended`. Its comment: `since` is the last sign of the session, and names one silence with it |
| `src/stall-delay.ts` | `stallDelayMsOf = (setting: Setting): number => stallDelayOf(setting) * MINUTE_MS`. `MINUTE_MS` moves here from `src/stall.ts` |
| `src/stall.ts` | `stalledBoundary` calls `stallDelayMsOf(project)` |
| `src/status-view.ts`, `src/events-cut.ts` | none |
| `docs/PRD.md`, SUP-4 | "once for each silence"; a long tool call reads the same; `status` shows it until the next sign |
| `BACKLOG.md`, `docs/RULINGS.md` | F-055 ticked with the link to this page; the rows of this page |
| `docs/lessons/` | the lessons 001, 008 and 010 name lines of `src/start.ts` that move: check their numbers |

### What is shown

```
toy-T-001-1 gives no sign of work: it is stuck or in a long call, claude attach aaaaaaa1 opens it
```

`status` shows the same text under `  silence: `. The text holds no age: it would change at each minute, and `start` prints each change.

### Edge behaviour

| Case | What happens |
|---|---|
| `start` is killed and started again during the silence | No second journal line. The new `start` prints the line once, as it does for an ask |
| The session goes on, then is silent again for the delay | A new `since`: one more line in the journal, one more printed |
| A sub-agent works | Its events carry the session id of its parent: no flag. A long call of the sub-agent is flagged, as one of the main thread |
| A background task is in flight and the session is flagged | The flag is shown in place of the task. The task is printed again once the silence is over |
| `idle`, `waiting`, or no status | No flag: a boundary, an ask, a supervisor that just restarted |
| A dead or an unknown session that was flagged | Its own line, as today |
| A transcript that is not there, or no path | The last event alone gives the time |
| No recorded event | No time, no flag |
| The run is closed, or holds a status | `status` shows no silence, as today |
| `pause`, `pause --now`, the cap, a retry | As today: the flag holds nothing back |
| `stall-delay` changed while `start` runs | From the next `start` (R-288). `status` reads the flag, not the delay |

Limits:

- **A long call is flagged though nothing is wrong.** On the sessions measured above it is 19 lines in 4 days. `stall-delay=30` makes them
  rarer, and delays the stalled boundaries as much.
- **A machine that slept longer than the delay** can give one flag when it wakes, before the session gives a sign.
- **A session that hangs while something writes in its transcript** is not flagged until that ends.
- **Two more reads of the events file at each look.** The file is cut at 4 MB.

### Tried

A throwaway copy holds this code.

| Check | Seen |
|---|---|
| Type check, lint of `src` | pass |
| The existing suite | 3091 of 3091 pass, no expectation changed |
| `start` on a busy session of the stub, 1 ms under the delay | 0 journaled, 0 printed |
| Past the delay, then two more looks, the last one 5 min later | 1 journaled, 1 printed, `status` shows it |
| `start` again on the same silence | still 1 journaled, printed once by the new `start` |
| The transcript grows | `status` shows it no more. 5 min later: a second flag |
| Calls to `claude` in all that | the one `--bg`, and listings |
| Modes `idle`, `restarted`, `waiting: sandbox request` at 10 min | 0 and 0 |
| A transcript that does not exist | 1 and 1, from the event |
| Mutation, a real silent session | not run |

## Decision candidates

| # | Choice | Alternatives (≤3) | Recommendation | Why |
|---|---|---|---|---|
| C1 | A long tool call, which reads as the silence of the brief | (a) Flagged as any silence, and the line says that it can be a long call · (b) Flagged, and the line names the tool in flight and since when · (c) Not flagged while a call is in flight | (a) | (c) never flags a call that hangs, and the two have the same signs. (b) needs the pairs of `PreToolUse` and `PostToolUse` of parallel calls, and no evidence asks for the name: `claude attach` shows it. The cost of (a): a line for each long call, 19 in 4 days here. Level: story. Trade-off: long-call-that-reads-as-silence -> flagged. Basis: BRIEF(no recorded event and no growth of its transcript for the stall delay), DOCTRINE(D-1), PRINCIPLE(the smallest design that makes the evidence pass wins). |
| C2 | What "once" means | (a) Once for each silence, named by its last sign · (b) Once for a session | (a) | With (b), a long gate early in a session hides the real hang that comes later. Level: story. Trade-off: silence-flagged-once -> once-for-each-silence. Basis: BRIEF(no second one at the next looks), DOCTRINE(D-6), PATTERN(`pendingAsks` in src/asks.ts). |
| C3 | Where the time of the last growth comes from | (a) The time of the transcript file · (b) Its size, kept between two looks in the memory of `start` · (c) The time in its last line | (a) | (b) is lost at a restart. (c) parses a file of several MB at each look, and some lines have no time. R-349 refused a file time for a moment that an event holds: no event holds this one. Level: mechanics. Trade-off: time-of-the-last-growth -> time-of-the-file. Basis: BRIEF(a transcript that grew within the delay flags nothing), PRINCIPLE(the smallest design that makes the evidence pass wins). |
| C4 | Which events break a silence | (a) Each event of the session, its sub-agents included · (b) Those of the main thread | (a) | With (b), a session whose sub-agent works for 5 min is flagged. Level: story. Trade-off: events-that-break-a-silence -> every-thread. Basis: BRIEF(no recorded event), PATTERN(`eventsOf` in src/recorder.ts). |
| C5 | The shape of the journal line | (a) One line `silent` with `path`, `fullId` and `since`, and none at its end · (b) A second line when the silence ends, as `ask-ended` · (c) The line with the delay and the tool too | (a) | The brief orders one line. The end is the next sign, which is recorded already. The wait of an ask is measured, so an ask needs its end line: nothing measures a silence. No code would read the fields of (c). Level: contract. Trade-off: sign-of-a-silence -> one-journal-line. Basis: BRIEF(one line of the journal), R-013, R-298. |
| C6 | Until when `status` shows the flag | (a) While the `since` of the line is still the last sign of the session · (b) Until the run ends | (a) | (b) says that a session at work is stuck. `status` reads the events, the file and the journal, and writes nothing. Level: story. Trade-off: end-of-a-silence -> next-sign. Basis: R-295, BRIEF(status shows the flag), PRINCIPLE(a clear refusal beats a silent wrong result). |
| C7 | What `start` prints | (a) One line when the silence is flagged, as a fourth silent row · (b) Also one line when the session goes on | (a) | The brief orders one line. A new `start` prints it again, once, as each silent row and each ask. Level: story. Trade-off: showing-a-silent-row -> printed-on-change. Basis: PRECEDENT(R-130), DOCTRINE(D-6), BRIEF(one line printed by start). |
| C8 | A session with no transcript to read, or no recorded event | (a) The sign that is there gives the time; with none, no flag · (b) The time of the launch stands for it · (c) Flagged at once | (a) | The first event of a session comes at its start, and its transcript after it. A session with no event at all was never seen: the CLI check refuses a CLI that lost its hooks. Level: story. Trade-off: silence-with-no-recorded-time -> not-flagged. Basis: R-228, R-301, DOCTRINE(D-1). |
| C9 | What reads as working | (a) The status `busy` alone · (b) Each live session that is neither idle nor waiting, one with no status included | (a) | A session has no status just after a restart of the supervisor, and the next looks give it one. Level: story. Trade-off: status-that-reads-as-working -> busy. Basis: BRIEF(a session that the listing shows at work), PATTERN(src/session-state.ts), DOCTRINE(D-1). |

## Test strategy

Vitest, Given/When/Then, `sut`, fake timers, the stubs. No live run. The gate is the type check, the lint and the unit tests. Mutation runs on
the changed lines only.

First red test, in `test/silent-session.test.ts` (new): `Given a session at work whose last event is a tool call, When the stall delay is
over, Then it is flagged once`.

| Clause of the evidence | Test, through `start` |
|---|---|
| Nothing before the delay | 1 ms under it: the journal and the printed lines do not change. With `stallDelay: 1`, the same at one minute |
| Past it, one line journaled and printed, no second one | the exact `silent` line with its `since`, the exact text; then two more looks; then a second `start`: one journal line in all |
| An event, or a growth, within the delay | two tests. Each sign alone is the recent one, and the other is older than the delay, so that each rule has its own proof (`docs/lessons/012`) |
| Neither stopped nor resumed | the calls to `claude` are one `--bg` and listings. Then the status is written: `expect(await toEnd(…)).toBe('ended')` (`docs/lessons/010`) |
| `status` shows the flag | `test/status-view.test.ts`: the line under the session; gone after an event, and after a growth; the journal is the same after the view |

| File | What else it proves |
|---|---|
| `test/silent-session.test.ts` | a second silence is flagged again; an event of a sub-agent counts; `idle`, `restarted` and `waiting: sandbox request` flag nothing; a newer `start` or a `blocked` line that comes with the listing (`scene.meanwhile('agents', …)`): no flag |
| `test/silence.test.ts` | the flag wins over a background task, a dead or unknown session over the flag; a flag of another session or of an older silence says nothing; a transcript that is not there; no event |
| `test/stall-delay.test.ts` | `stallDelayMsOf` |

**Helpers.** `openScene('alive')` of `test/scene.ts`: a mode that the stub does not know lists its session as `busy`. `working` gives no status,
so it cannot serve. The session id is then the one that the `session` line of the journal holds. `nextPolls` and `toEnd` of `test/scene.ts`,
`writeTranscript` and `stateDirIn` of `test/session.ts`, `recordEvent`. In `test/status-view.test.ts`: `openRun`, `listed`, `record`, `append`.

**Trap.** The clock of the test is fake and the time of a file is real. Each test that writes a transcript sets its time with
`utimesSync(file, new Date(), new Date())`, which takes the fake clock.

## Out of scope

- A turn that ended at a boundary: F-046. A session that dies past the resume limit: F-056.
- A stop or a resume of a silent session: SUP-4 says that craftory does not kill it.
- The name of the tool in flight (C1): no evidence asks for it.
- The growth of the transcripts of the sub-agents: their events count already.
- A delay of its own for the silence: the brief names the stall delay.
- A message to the owner: craftory sends none (ASK-6).

# Design — no-pid-not-ended-is-unknown

> Brief: F-061 (SES-4, SES-5, I1). A session that the listing shows with no pid, and with a state that is not an end, is `unknown`:
> no timer, no resume. Today no pid alone reads as `dead`, and `start` resumes the session 90 s later.
> Status: self-reviewed ×2, no open candidate: the owner ruled C1 and C4 (R-418, R-421); C2, C3, C5 and C6 are adopted (R-419, R-420,
> R-422, R-423)

## Context

- **What exists.** `livenessOf` (`src/session-host.ts:153`) reads one field: a pid is `alive`, no pid is `dead`, no entry is `unknown`.
  `handedOff` (`src/start.ts:541`) counts the dead looks. Past 90 s it resumes the session, 2 times at most.
- **What went wrong (2027-01-02, CLI 2.1.358).** The file that Claude Code keeps for a live session was torn. The listing then showed
  the session with no pid and the state `blocked`. `status` said "dead for 10 h 24 min" while the process lived. A resume of a live
  session starts a copy with no guard (E19).
- **Prior design.** `liveness-silent-rows.md`, `stops-leftovers-crash-resume.md`, `status-view.md`.
- **Settled by rulings, not asked again:**

| Question | Answer | Ruling |
|---|---|---|
| A listing that fails or prints nothing | `unknown`, as today | R-133 |
| How long a dead session waits before its resume | 90 s of dead looks in a row, as today | R-134 |
| When `start` prints a silent row | When it changes, and it journals nothing | R-130, D-6 |
| The time of a state that no event gives | Left out | R-301 |
| Whether `status: busy` or `idle` says alive | No, `status` decides nothing | R-128, the part that stands |

**Against R-128 and R-137.** Both were ruled by the owner, and the brief takes back a part of each. The owner ruled C1 with its
recommendation: R-418 supersedes that part of each.

## Requirements

1. R1. A session with no pid and a state that is not an end is `unknown`. `status` says so.
2. R2. `start` resumes nothing for such a session, however long it looks.
3. R3. A session with no pid and the state `failed` or `stopped` is `dead`, and is resumed as today.
4. R4. A session with a pid is `alive`, whatever its state.
5. R5. The owner can tell a session listed with no process from one that the listing does not show.

## Design

The text assumes the recommended option of each candidate.

```
 entry of the session in the listing            liveness    start                       status
 ─────────────────────────────────────────────  ──────────  ──────────────────────────  ─────────────────
 none                                           unknown     one line                    unknown
 pid 17219                                      alive       asks, silence, boundary     waiting, busy…
 no pid ── state done, failed, stopped          dead        90 s, then a resume         dead for 4 min
        └─ state blocked, working, other, none  unknown     one line, and no resume     unknown      ◄── new
```

Example, the entry of the torn file: `{"id":"2b5484d8","kind":"background","sessionId":"2b5484d8-…","state":"blocked"}`.
Today: `dead`, and resumed after 90 s. With this change: `unknown`, and left alone.

### Pinned: what the listing shows with no pid

Three sources: the records of `docs/probes`, the listing and the log of Claude Code of the owner's machine on 2027-01-02 (CLI 2.1.358,
read only), and the page "agent view" of the Claude Code docs, read the same day.

| State, no pid | Seen when | The process | Where |
|---|---|---|---|
| `working` | 1.4 s after a launch | starting | `PB8/steps.jsonl:2`, `F-042/live-looks.jsonl` |
| `working` | during the 10.4 s after a SIGKILL, in all 18 looks, then a new pid | gone, and Claude Code restarts it | `F-042/live-looks.jsonl`, `live-steps.jsonl:11-13` |
| `blocked` | the torn file | **alive** | `BACKLOG.md`, F-061 |
| `blocked` | the supervisor ended the process after 70 min idle | gone, and nothing restarts it | the log: `bg retire …: idle-prompt, idle 70m`, still listed `blocked` 23 days later |
| `stopped` | after a stop of a session that was `working` or `blocked` | gone | 139 entries: `F-021`, `PB12/steps.jsonl:8, 13` |
| `done` | after a stop of a session that was `done` | gone | 25 entries: `PB3`, `PB12/steps.jsonl:20, 23` |
| `failed` | Claude Code gave up on a crash | gone | 2 sessions of the log: `settled … (crashed)`, listed `failed`; `BACKLOG.md`, F-061 |

What the docs add:

- `state` is on each background session, and is one of `working`, `blocked`, `done`, `failed`, `stopped`.
- "Background sessions in the `working` or `blocked` state that have no running process" are listed: no pid is normal for them.
- `done` holds "whether or not its process is still alive". The records show it: 38 entries are `done` with a pid.
- After a reboot, a session that waited on the owner stays as it was. The others show `failed`, or `stopped` past 48 h. Not run here (PB4).

So `blocked` with no pid is a live session in one case and a gone one in another, and **the listing does not tell them apart**. The state
is no proof of life. An end is the only proof of death, and no proof reads as `unknown`.

The records of `F-042` hold no `sessionId` in their entries: a count by that field misses them.

### `src/session-host.ts`

`ListedSession` (33) gets a field, after `waitingFor`:

```ts
  // The work, not the process: a live session can be `done`.
  readonly state?: string;
```

`livenessOf` (153):

```ts
const ENDED: readonly unknown[] = ['done', 'failed', 'stopped'];

export const livenessOf = (session: ListedSession | undefined): Liveness => {
  if (session === undefined) return 'unknown';
  if (session.pid !== undefined) return 'alive';
  // The listing can lose the pid of a live session: a resume would start a copy of it.
  return ENDED.includes(session.state) ? 'dead' : 'unknown';
};
```

`ENDED` sits with the other constants. `readonly unknown[]` is the form of `TURN_ENDS` in `src/session-state.ts`: it takes a missing state
with no cast. `pidOf` does not change.

### `src/session-state.ts`, `sessionStateOf` (51)

It goes from "not dead" to "alive" today. Left as it is, the new `unknown` would show as `alive`.

```ts
  const liveness = livenessOf(listed);
  if (listed === undefined || liveness === 'unknown')
    return { state: 'unknown', since: undefined };
  if (liveness === 'dead')
    return { state: 'dead', since: read.events.at(-1)?.at };
  return aliveState(listed, read);
```

The test on `listed` is there for the type of the last line.

### `src/silence.ts`, `silenceOf` (71)

It takes the entry in place of the liveness, as `sessionStateOf` does, since the text now depends on it.

```ts
const unknownLine = (
  { name }: Session,
  listed: ListedSession | undefined,
): string => {
  const shown =
    listed === undefined ? 'does not show it' : 'shows it with no process';
  return `${name} may be alive or dead: the session listing ${shown}`;
};

export const silenceOf = (
  listed: ListedSession | undefined,
  home: string,
  session: Session,
): string | undefined => {
  const liveness = livenessOf(listed);
  // deadLine as today
  if (liveness === 'unknown') return unknownLine(session, listed);
  // the flag and the background task, as today
```

### The other files

| File | Change |
|---|---|
| `src/start.ts` 481 | `silenceOf(listed, run.home, open)`. Nothing else: see the readers below |
| `src/status-view.ts` 206, 222 | `silenceLines` takes `listed` in place of `liveness`, and hands it to `silenceOf` |
| `docs/PRD.md`, SES-4 | adds: a session listed with no pid is `dead` only when its state is an end (`done`, `failed`, `stopped`) |
| `docs/PRD.md`, H13 | the cause "a listing gap" becomes "a listing gap, or a session listed with no pid that has not ended" |
| `BACKLOG.md`, `docs/RULINGS.md` | F-061 ticked with the link to this page; the rows of this page |

### What each reader does with the new `unknown`

| Reader | Today, as `dead` | With this change |
|---|---|---|
| `handedOff`, the count of dead looks (551) | one more look | back to 0: no timer, no resume. No change of code |
| `canAsk` (466) | no | no. So no ask is raised or ended, no silence is flagged, no boundary is passed |
| `tellLook` (473) | "is dead, with no status", once | the new line, once |
| `sessionLine` of `status` (194) | `dead for 4 min` | `unknown`, with no time and no attach hint |
| `askLines` of `status` (228) | the pending asks are hidden | they are shown, each with its `claude attach <id>`, as for a session not listed |

The pid is also read with no liveness, by `pidOf` (`src/pause.ts:33`, `src/start.ts:262` and `404`) and by `src/cli-check.ts:114`. None of
them turns a missing pid into a resume that nobody ordered: they do not change.

### What is shown

`start`, once:

```
toy-T-001-1 may be alive or dead: the session listing shows it with no process
```

`status`:

```
  session: toy-T-001-1, unknown
  silence: toy-T-001-1 may be alive or dead: the session listing shows it with no process
```

The line for a session that is not listed keeps its text.

### Edge behaviour

| Case | What happens |
|---|---|
| A look in the second after a launch or a resume: no pid, `working` | The line is printed once, where "is dead" was. The next look finds the pid. The first look comes 5 s after the launch, so this is rare |
| A session is killed and Claude Code restarts it, 10 s | The same line, in place of "is dead". Then it is `alive`. Nothing is resumed, as today |
| Claude Code gives up on a crash: `failed` | `dead` from that look. The 90 s start there and not at the crash, then the resume |
| `unknown` inside the 90 s of a dead session | The count starts again, as for a listing gap |
| A pid and a state that is an end | `alive`: `done` with a pid is a session between two turns |
| No pid and no `state`, or a word that is not known | `unknown`: craftory resumes only on a proof (C3) |
| The supervisor ends a session that waits on the owner, after an idle hour | `unknown`, not resumed. The ask was printed before with `claude attach <id>`, and `status` still shows it. Today craftory resumes it as a crash, 2 times (C1) |
| The same, with the state `done` | `dead`, and resumed as a crash, as today (R-137) |
| A stalled session stopped by a kill of craftory before its resume | `stopped` or `done`: `dead`, and resumed as today (R-359) |
| The status is written while the session is `unknown` | The run ends at the next poll, as today |
| `pause --now`, the cap, a retry | As today. A `claude stop` that fails still shows its error |

Limits:

- **A gone session that never gets an end is not resumed.** `start` says so once and waits. `claude attach <id>` opens the session, by the
  docs. That is the safe side: the other one is two sessions on one run (I1).
- **A torn file on a live session that is `done`** still reads as `dead`, and is resumed after 90 s. Not seen. The copy is stopped (R-140).

### Tried

A throwaway copy holds this code, the stub and the tests changed as below.

| Check | Seen |
|---|---|
| Type check, lint of `src` | pass |
| The new code with the tests of today, 10 files | 22 of 339 fail: each one lists its dead session with no state, or with `working` |
| The new code with the stub and the fixtures changed, 21 files that use the listing | 697 of 697 pass |
| The code of today with the new tests | `blocked`, `working`, no state and an unknown word fail. `done`, `failed`, `stopped` and the pid pass |
| `start`, 57 looks (285 s) at a session `blocked` with no pid | 0 resumes, only listings, 1 line printed, 0 journaled. The run still ends with its status |
| The whole suite, mutation | not run |

## Decision candidates

| # | Choice | Alternatives (≤3) | Recommendation | Why |
|---|---|---|---|---|
| C1 | What a session listed with no pid is | (a) `dead` only when its `state` is an end, else `unknown` · (b) `dead`, whatever its `state`, as today: the item is dropped | (a) | (b) resumes a live session, as the torn file showed: two sessions on one run (I1), and the copy has no guard. The cost of (a): a session whose process the supervisor ended while it waited on the owner is listed the same way, and is no longer resumed. The owner answers it by `claude attach`. To keep the last pid seen and look at its process would tell the two apart, but it is lost at a restart, and the evidence wants no resume on `blocked`. (a) supersedes "listed without one is dead" and "state decides nothing" of R-128. It keeps the rest: a pid is alive, `status` decides nothing, not listed is unknown. Of R-137 it takes back the idle session that is listed `blocked`; one listed `done`, and one stopped by hand, are still resumed and counted. Level: story. ASK(a\|b): case (a) the brief orders the `state` field that R-128 refused, and ends the resume that R-137 ordered for one kind of idle session. Both were ruled by the owner. |
| C2 | The states that are an end | (a) `done`, `failed`, `stopped` · (b) `failed`, `stopped` | (a) | A session that is `done` keeps that state after `claude stop`, and after its idle hour. With (b) a stalled session that a kill left stopped would wait for ever, and R-359 and R-137 want it resumed. The cost of (a): a torn file on a `done` session, which was not seen. Level: story. Trade-off: states-that-are-an-end -> done-failed-stopped. Basis: BRIEF(`failed`, `stopped` and `done` were seen), R-359, R-137, DOCTRINE(D-1). |
| C3 | No pid, and a state that is missing or not known | (a) `unknown` · (b) `dead` | (a) | A new word of the CLI must not resume a live session. The list names the ends, so this costs no code. Level: story. Trade-off: state-that-is-not-known -> unknown. Basis: BRIEF(a state that is not an end is unknown), PRINCIPLE(a clear refusal beats a silent wrong result), PATTERN(docs/lessons/008-the-unknown-reads-as-the-narrow-answer.md). |
| C4 | What is printed for it | (a) The line of today with another end: "shows it with no process" · (b) One text for the two cases: "shows no process for it" · (c) The text of (a) with the state and a way out | (a) | The text of today says that the listing does not show the session, which is false here. (b) hides which case it is: a listing gap ends by itself, this one can last. (c) prints again when the state changes, and the ask already names `claude attach`. Level: story. Trade-off: text-of-an-unknown-session -> what-the-listing-shows. Basis: BRIEF(`status` says so), DOCTRINE(D-6), DOCTRINE(D-1). |
| C5 | How `silenceOf` knows which text | (a) It takes the entry in place of the liveness · (b) A fourth value of `Liveness` · (c) The entry as one more argument | (a) | SES-4 names three values. (c) passes two arguments that can disagree. Level: mechanics. Trade-off: reader-of-the-liveness -> takes-the-entry. Basis: PATTERN(`sessionStateOf` in src/session-state.ts), BRIEF(SES-4). |
| C6 | How the stub lists a session with no process | (a) One mode `no pid: <state>` · (b) One mode for each state | (a) | It takes any state with one branch. Level: mechanics. Trade-off: stub-mode-with-a-value -> prefix. Basis: PATTERN(the mode `waiting: <prompt>` in test/claude-stub.ts). |

## Test strategy

Vitest, Given/When/Then, `sut`, fake timers, the stub. No live run. The gate is the type check, the lint and the unit tests. Mutation runs on
the changed lines only.

First red test, in the table of `livenessOf` in `test/session-host.test.ts`: `Given a session listed without a pid and with the state
blocked, When its liveness is read, Then it is unknown`.

| Clause of the evidence | Test |
|---|---|
| No pid and `blocked` is `unknown` | the table of `livenessOf`: `blocked`, `working`, no state, a word that is not known |
| `status` says so | `test/status-view.test.ts`, the table "and nothing recorded": a row with the two exact lines. Also: its pending ask is still shown |
| `start` resumes nothing however long it looks | `test/start.test.ts`, "a session that dies": `Given a session listed as blocked with no process, When start looks for three grace periods, Then it is not resumed and start says it once` |
| No pid and `failed` or `stopped` is `dead`, resumed as today | `livenessOf`: one row for each, and one for `done`. `test/start.test.ts`: `it.each` on the three states, no resume at look 18, one at look 19 |
| With a pid it is `alive` | `livenessOf`: today's rows, and one with a pid and the state `done`, so that the pid is read first |

**The bound of "however long".** `lookTimes('no pid: blocked', 3 * (GRACE_LOOKS + 1))`, 57 looks. The code of today resumes at look 19 and at
look 38, then reaches its limit. So the test fails on it. It asserts: no `--resume`, no command but the listing after
the launch, the one printed line, the journal unchanged. Then `finish` ends the run (`docs/lessons/010`).

| File | What else it proves |
|---|---|
| `test/start.test.ts` | `no pid: working` joins `ok`, `gap` and `unlisted` in "inside the grace period": the count starts again. It joins `exited` and `gap` in "no ask is raised and none ends" |
| `test/session-state.test.ts` | no pid and `blocked`, with recorded events: `unknown` with no time. It fails if the line of `sessionStateOf` is not changed |
| `test/silence.test.ts` | the new text, and the old one for a session not listed. The 13 calls pass an entry in place of the word |

### The stub, `test/claude-stub.ts`

| Listed today | Becomes |
|---|---|
| `exited`, `copied`: no pid, `working` | no pid, `failed` |
| new mode `no pid: <state>` | no pid, that state. `PROCESS` becomes a function of three branches, as it would nest two conditions |
| `faithful` family, stopped: no pid, no state | no pid, `stopped` |
| mode `crashed`, its cleanup: no pid, no state | no pid, `failed` |
| mode `late`, its first listing: no pid, no state | no pid, `working`, as in `PB8/steps.jsonl:2` |
| `faithful` family, with a pid: no state | `working` |

`hasProcess` (119) becomes `processOf`, which answers the fields `state` and `pid`. The state of the entries with a pid is not made finer:
no code reads it. Lesson 006 asks for a late mode for each wait of the code. This item adds no wait, and `late` keeps its use.

### Fixtures that list a dead session by hand

Each one gets `state: 'failed'`:

| File | Where |
|---|---|
| `test/status-view.test.ts` | 1173, 1208, 1343: `{ sessionId: FULL_ID }` |
| `test/session-state.test.ts` | "a session with no process", "a session with no process and no event" |
| `test/events-cut.test.ts` | 96, the third entry of `LISTED` |
| `test/restart.test.ts` | 409, 437, 460, the three `dead` listings |
| `test/session-host.test.ts` | the row "listed without a pid" of `livenessOf` is replaced by the rows above |

**Trap.** With a state that is not an end, a test that says "not resumed" passes for the wrong reason (`docs/lessons/012`). After the change
no fixture may list a session with no pid and no state, but the row of `livenessOf` that tests it. The decoys of the stub are other sessions.
`test/pause.test.ts:264` is such a test: it is right again once `exited` lists `failed`.

## Out of scope

- A session listed with no pid after a reboot: PB4 and F-059. By the docs, one that waited on the owner is then `blocked`, so `unknown`.
- Reading or repairing a file of Claude Code: the brief leaves it out.
- The run that stays open behind an `unknown` session: no timer (SES-4). A limit on it was not asked for.
- The retry of a session listed with no pid: it does not wait for the exit, and a copy is stopped (R-140). Known in `split-cut-join.md`, and
  the owner orders it.
- The pid of the session kept in the journal: see C1.
- A `state` read for a session that has a pid: no evidence asks for it.

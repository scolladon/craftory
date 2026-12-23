# Design — liveness-silent-rows

> Brief: F-015 (SES-3, SES-4, H9, H12, H13). With no `status`, craftory reads the session listing and the
> recorded events. It waits on a live background task, and does nothing on a session it stopped or cannot
> see.
> Status: self-reviewed ×2

## Context

- **What exists.** `handedOff` in `src/start.ts` polls for the status file and for the `blocked` line, once
  a second. It never looks at the session. A dead session, a sub-agent at work and a question look the same:
  nothing is printed.
- **What is missing.** The liveness of the session, the row it stands on, and one line that says so.
- **Rulings kept.** R-002 (one flat file per concept), R-029 (one events file for the home), R-063 (the
  one-second poll), R-110 (events tied to a project by its path), R-113 (no field that no code reads),
  R-119 (a `blocked` line closes a run), R-125 (the command does the cut).
- **Rulings touched.** R-049 runs the listing with `execFileSync`. The launch keeps it. The new read uses
  `spawnSync`: still synchronous, but a failed command gives a value and not an exception (C6).

## Requirements

1. R1. Liveness is `alive`, `dead` or `unknown`. An empty listing gives `unknown`.
2. R2. `unknown` starts no timer and no resume. The only timer is the poll that exists.
3. R3. A turn end with a live background task is a wait (H9).
4. R4. A session that craftory stopped gets nothing more (H12).
5. R5. The absence of a `status` alone decides no row: with no other sign, `start` says and does nothing.
6. R6. Text from a session is printed through `printable()`.

## Design

The design assumes the recommended option of each candidate.

```
handedOff: poll each second ─► status, or run closed? ─ yes ─► recordEnd, as today (H2 to H6, H12)
      ▲                              │ no
      │                              ▼
      │                        10th poll? ─ no ──────────────────────────┐
      │                              │ yes: one look                     │
      │      ┌───────────────────────┴───────────────────────┐           │
      │      │ claude agents --json --all, by full id        │           │
      │      ├─ not listed ─► unknown ─► one line (H13)      │           │
      │      ├─ no pid ─────► dead ────► one line (H11, no action yet)   │
      │      └─ pid ────────► alive ─► last event of the main thread     │
      │                         ├─ a task in flight ─► one line (H9)     │
      │                         └─ else ─► nothing (H7, H8, H10, H14)    │
      └──────────────────────────────────────────────────────────────────┘
```

Every branch goes back to the same poll. No row stops, resumes or journals anything.

Example: the events of a real run (PB12, T-003), replayed through the draft, one look each 10 s. In
546 s and 54 looks, three lines:

```
 40s  toy-T-003-1 waits on a background task: Design capitalize function
110s  toy-T-003-1 waits on a background task: Plan capitalize implementation
180s  toy-T-003-1 waits on a background task: Implement capitalize via TDD
```

The other two rows print:

```
toy-T-003-1 may be alive or dead: the session listing does not show it
toy-T-003-1 is dead, with no status
```

### What the listing shows

`claude agents --json --all`. Sources: the owner's machine today (2.1.357, 75 entries), every listing in
`PB3/steps.jsonl` (2.1.356), PB2 and `F-008/listing.jsonl`.

| Session | `pid` | `status` | `state` |
|---|---|---|---|
| a turn runs, or a sub-agent works | yes | `busy` | `working` |
| idle after its `Stop` | yes | `idle` | `done`, `working` or `blocked` |
| waits for an answer | yes | `waiting` | `blocked` |
| just after a supervisor restart | yes | **none**, after 2 restarts of 3 (PB3) | `working` |
| stopped or exited | no | none | `done`, `stopped`, `blocked` or `failed` |

- Only `pid` follows the process. `status` can lack on a live session. `state` says `done` for both.
- The Claude Code docs say the same: `pid` is present "while the process is alive".
- The docs also say that a running session can be missing from the listing. E21 saw it print nothing.
- After `claude stop` returns, the `pid` goes 0.1 to 2.7 s later, up to about 1 s **before** the process
  exits (PB3). So `dead` does not mean "safe to resume". F-016 must also wait for the exit.
- One call takes 0.07 s, and 0.10 s of CPU (three calls, 75 entries).

### What the events show

From the 9 recorded event files of PB2, PB3, PB7 and PB12:

| Fact | Count |
|---|---|
| `Stop` with a background task | 12 of 48. Each task is a `subagent`, `running` |
| First event with no `agent_id` after such a `Stop` | `UserPromptSubmit`, 12 of 12: the sub-agent's answer |
| Events between the two | tool events and a `SubagentStop`, all with the `agent_id` of the sub-agent |
| `SubagentStop` with no `agent_id` | 0 of 20 |

So the **last event with no `agent_id`** tells where the main thread stands. Only a `Stop` among those
carries `background_tasks`, so the name of the event is not checked. The docs define each entry as a task
"in flight": its `status` is not checked either.

### `src/session-host.ts`

`ListedSession` gains `pid?: number`.

```ts
export type Liveness = 'alive' | 'dead' | 'unknown';

// The listing at times prints nothing while the session lives.
export const livenessOf = (claude: string, fullId: string): Liveness => {
  const { stdout } = spawnSync(claude, LISTING, { encoding: 'utf8' });
  const listed: readonly ListedSession[] = JSON.parse(stdout || EMPTY_LISTING);
  const session = listed.find(({ sessionId }) => sessionId === fullId);
  if (session === undefined) return 'unknown';
  return session.pid === undefined ? 'dead' : 'alive';
};
```

### `src/recorder.ts`

`HookPayload` gains `background_tasks?: readonly BackgroundTask[]`, where `BackgroundTask` holds a
`description`. `eventsOf(home, fullId)` returns the events of one session, and none when the file is absent.
`readEvents` still throws then: `recordRunId` relies on it.

### `src/silence.ts`, new

```ts
// The hooks of a sub-agent carry the session id of its parent, and its own agent id.
const taskInFlight = (home: string, fullId: string): BackgroundTask | undefined =>
  eventsOf(home, fullId).findLast(({ payload }) => payload.agent_id === undefined)
    ?.payload.background_tasks?.[0];

// Undefined when no row speaks: the absence of a status alone decides nothing.
export const silenceOf = (claude, home, { name, fullId }): string | undefined => {
  const liveness = livenessOf(claude, fullId);
  if (liveness === 'dead') return `${name} is dead, with no status`;
  if (liveness === 'unknown')
    return `${name} may be alive or dead: the session listing does not show it`;
  const task = taskInFlight(home, fullId);
  if (task === undefined) return undefined;
  return `${name} waits on a background task: ${printable(task.description)}`;
};
```

Liveness comes first: the last `Stop` of a dead session still names its sub-agent as `running`.

### `src/start.ts`

```ts
const handedOff = async (run: Start, stateDir: string): Promise<void> => {
  let told: string | undefined;
  let open = await silentRunAtNextLook(run, stateDir);
  while (open !== undefined) {
    const silence = silenceOf(run.claude, run.home, open);
    if (silence !== undefined && silence !== told) console.log(silence);
    told = silence;
    open = await silentRunAtNextLook(run, stateDir);
  }
};
```

- `silentRun(run, stateDir)` is today's condition: the open run, or undefined once a status or a `blocked`
  line is there.
- `silentRunAtNextLook` polls it with `delay(POLL_INTERVAL_MS)`, up to `POLLS_PER_LOOK = 10` times. It
  returns at once when the run closes. So a hand-off is still seen within 1 s, and there is one timer.

### Where each value can be seen

| Value | Today | Later |
|---|---|---|
| `alive` | It lets the events speak: the H9 line, or nothing | |
| `unknown` | The H13 line | |
| `dead` | The `is dead` line, **and nothing else**: `start` keeps polling, as today | F-016: grace period, then resume |

### Edge behaviour

| Case | What happens |
|---|---|
| `pause --now` | The `blocked` line ends the poll within 1 s: `toy is paused`, no further look (H12) |
| `pause --now` whose stop fails | The run stays open, the session is alive: the looks go on |
| The owner types `claude stop` | craftory did not stop it: `is dead` |
| A gap, then the same row again | The row is printed again |
| Several tasks in flight | The first one is named |
| `start` typed while an item builds | `an item is building: …`, exit 1, as today. No look |

Limits:

- An idle session with nobody attached may be ended by the supervisor after an hour (docs). It then reads
  `dead`, with no crash. F-016 must know this.
- `pause --now` on a session that is already dead was not run: what `claude stop` answers then is unknown.
- Each look parses the whole events file of the home: 2 ms for one item (0.8 MB), 94 ms for fifty.

### Tried

A throwaway copy holds this code: 89 lines added and 7 removed in `src`. The tests came first, and were
red: no `silence.ts`, and nothing printed by `start`.

| Check | Seen |
|---|---|
| All tests | 379 pass, 17 of them new. No existing expectation changes |
| Type check, lint | Pass |
| Mutation on the changed functions | 75 of 76 killed. The survivor, the literal `'alive'`, died with the `livenessOf` table |
| Listing empty for two looks | One line, one timer, calls are `--bg` then `agents` only, journal unchanged |
| Read of the events file during writes of 300 KB lines | 0 torn lines in 2,601 reads (macOS) |

## Decision candidates

| # | Choice | Alternatives (≤3) | Recommendation | Why |
|---|---|---|---|---|
| C1 | What makes a session alive, dead or unknown | (a) The `pid` of its entry: there is `alive`, listed without is `dead`, not listed is `unknown` · (b) `status` and `state` · (c) (a), and a recent recorded event also makes it `alive` | (a) | (b) fails on real listings: `state` is `done` for an idle session and for a stopped one, and two live sessions had no `status` after a supervisor restart. (c) turns some `unknown` into `alive`, but both do nothing today, and it needs a threshold nobody has measured. (a) says `dead` up to 1 s before the process exits: harmless until F-016 resumes. ASK(c): the owner asked for this choice in the brief |
| C2 | How "craftory stopped it" is known (H12) | (a) The journal: the run is closed by a `status` or `blocked` line, so an open run was not stopped by craftory · (b) A new `stop` event with its cause, now · (c) The `pause` event | (a) | (a) needs no code. craftory stops a session in two places: `recordEnd`, after the `status` line, and `cutRun`, just before the `blocked` line. In that gap the `pid` is still listed: it goes 0.1 s at the earliest after the stop returns, and the line is written at once. (b) is what F-016 delivers. (c) is also written by a plain `pause`, which stops nothing. ASK(c): the owner asked for this choice in the brief |
| C3 | What `start` does and prints on each silent row | (a) It keeps polling. It prints one line when the row changes, for H9, H13 and a dead session. Nothing is journaled · (b) The same for H13 and a dead session only · (c) (a), and each change is journaled | (a) | 3 to 4 lines a run on the three runs replayed. With (b), H9 has no visible effect: a sub-agent at work looks like a question, and the evidence tests code with no consumer. (c) writes lines no code reads (R-113). A gap can print a line that means nothing is wrong: that is the cost of showing `unknown`. ASK(c): the owner asked for this choice in the brief |
| C4 | Whether to read craft's run record now | (a) No. The first row that needs it reads it · (b) Yes, read-only, in the same look | (a) | The record tells H8 and H14 from H10, by its last boundary. It changes nothing in H9, H12 or H13. Without it those rows stay silent, which R5 asks. The cost of (a): SES-3 is not whole until F-033, H8 and H14. ASK(c): the owner asked for this choice in the brief |
| C5 | When the listing is read | (a) Each 10th poll · (b) Each poll · (c) Only after a `Stop` | (a) | (b) costs 0.10 s of CPU each second, a tenth of a core for the whole build. (c) never sees a session that dies during a turn. 10 s is the delay ASK-1 gives to detect an ask. Trade-off: listing-read-rate -> each-ten-seconds. Basis: PRD(ASK-1), the measured call |
| C6 | A listing command that fails | (a) `unknown`, as when it prints nothing · (b) `start` throws | (a) | (b) ends the wait on an item that still builds. `start` does not read the listing during the wait today, so (b) would be a new way to fail. (a) needs no extra line: `spawnSync` gives no output. Output that is not JSON still throws: never seen. Trade-off: failed-listing-read -> unknown. Basis: PRD(G5, SES-4) |

## Test strategy

Vitest, Given/When/Then, `sut`, no network, the existing stubs. `npm test`, then mutation on the changed
lines. The first red test: an empty listing makes `start` print the H13 line, with one timer.

| File | What it proves |
|---|---|
| `test/silence.test.ts`, new | Slices of `docs/probes/PB12/events-t003.jsonl`: the `Stop` with a task (line 34), a tool of the sub-agent (35), its `SubagentStop` (63): a wait. The answer (65), a `Stop` with no task (109), a running turn (6): nothing. A gap or a dead session wins over the task. No events file; events of another session; a control character in the description |
| `test/session-host.test.ts` | `livenessOf`: with a `pid`, without, not listed, empty output, command not found |
| `test/recorder.test.ts` | `eventsOf`: one session of two, and no file |
| `test/start.test.ts` | R2: alive says nothing; a gap of two looks says one line, one timer, no call but `agents`, journal unchanged; the row back after a gap is said again; the status is then read within one poll. A dead session: one line, no resume |
| `test/pause.test.ts` | H12: after the cut, 20 more polls make no call and print no `dead` |

**Helpers to extend**

| File | Change |
|---|---|
| `test/claude-stub.ts` | The listed session gains `pid` and `status: 'busy'`. Without them every existing session would read `dead`. Mode `exited` drops both. Mode `gap` prints nothing on `agents` |
| `test/claude.ts` | None. A test changes the mode by calling `stubClaude` again on the same root |

## Out of scope

- The cause of each stop, the grace period, the resume, leftover processes: F-016.
- An empty listing at launch, where `launchSession` still throws: F-017 looks for the session by its name.
- Adoption of a live session by a new `start`: F-018.
- H7 and H10, the asks: F-033. H8 and H14, the boundaries and the run record: with the cuts (M5).
- A message to the owner: F-038.

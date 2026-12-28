# Design — asks-detected-in-time

> Brief: F-033 (ASK-1, ASK-2, ASK-9, H7, H10). `start` sees that a session waits for the owner, journals the
> ask once with its kind, prints it, and keeps it pending until the wait is over. It answers nothing.
> Status: self-reviewed ×3, revised against rulings R-276 to R-285, no open candidate

## Context

- **What exists.** `handedOff` in `src/start.ts` polls each second for the status. At each tenth poll it takes
  a look: the listing gives the liveness, `silenceOf` gives one line for a sub-agent at work, a listing gap or
  a dead session. A session that waits for the owner prints nothing.
- **What it cost.** In F-021, T-004 ended its turn on a sentence and stayed idle from 08:46:17 to 09:12:32
  UTC. `start` said nothing (`docs/probes/F-021.md`, finding 1).
- **Prior design.** `liveness-silent-rows.md` hands H7, H10 and the reading of the run record to this item.
- **Rulings kept.** R-002, R-016, R-029, R-034 (the 11 recorded events), R-063 (the poll), R-068 (a value under
  its own key), R-113, R-128 (`pid` alone says alive), R-130, R-131, R-133, R-137, R-138, R-139, R-219.
- **Ruling replaced.** R-132 read the listing at each tenth poll. R-277 replaces it: each fifth poll.
- **Lesson 001.** The run is read again after `claude` answered, before a journal line.

## Requirements

1. R1. An ask has one of five kinds: `question`, `permission`, `sandbox`, `dialog`, `prose`.
2. R2. The first four are journaled and printed 10 s or less after they are raised (NF-3), but for a gap of the
   listing (H13).
3. R3. `prose` is raised once this state has held for 60 s: the turn ended, nothing runs, no boundary is
   pending. A shorter state raises nothing.
4. R4. An ask is journaled once, whatever the number of looks and of restarts of `start`.
5. R5. A `question`, a `permission` or a `prose` stays pending until a recorded event says the wait is over
   (R-279). A `sandbox` or a `dialog`, which has no event, stays pending until the listing says so.
6. R6. Two asks in a row are two asks.
7. R7. craftory sends nothing to the session and answers nothing (ASK-9).
8. R8. A session that is dead or not listed raises and ends no ask (H11, H13).

## Design

The text follows the ruled option of each candidate.

```
look, each 5th poll
  │
  ├─ claude agents --json --all ──► not alive ─► silence line, as today. No ask is touched
  │                                 alive
  ├─ read the run again ──────────► closed or replaced ─► stop here
  │
  ├─ recordAsks ── events ────────► PermissionRequest still open ──► question | permission
  │             ├─ listing ───────► waiting on another prompt ─────► sandbox  | dialog
  │             │                   (a request still open or not)
  │             └─ events + listing + run record ─► turn over ≥ 60 s ► prose
  │
  └─ pendingAsks (journal) ───────► print each one this start has not printed
```

Example: `PB2/events-manual.jsonl` replayed through the prototype, one look each 5 s. Seconds count from its
first event.

| Raised at | Kind | Journaled at | Over at (event) | Ended line at |
|---|---|---|---|---|
| 3.2 | `question` | 5 | 34.5 (`PostToolUse` of `AskUserQuestion`) | 35 |
| 37.9 | `permission` | 40 | 50.7 (`PostToolUse` of `Write`) | 55 |
| 54.1 | `prose` | 115 | none, the run stops | none |

### What each kind rests on

| Kind | Source | Proof | How a test covers it |
|---|---|---|---|
| `question` | `PermissionRequest` of `AskUserQuestion` | recorded: manual:7, auto:7 | replay |
| `permission` | `PermissionRequest` of another tool | recorded: manual:18, `PB14/events-b.jsonl`:14 | replay |
| `prose` | `Stop` with no background task | recorded: manual:22, held 119 s; auto:20, held 79 s. The text was `DONE`: the state is proven, not a question. A real one was seen in F-021, whose record keeps no payload | replay |
| `sandbox` | listing: `waiting`, `sandbox request` | **not recorded.** The value is in the Claude Code docs only | the stub prints the documented value; the title of the test says so |
| `dialog` | listing: `waiting`, `dialog open` or `worker request` | **not recorded.** Docs only | the same |

No record in `docs/probes/` holds a sandbox request or a dialog: PB2 is the only one that saw `waiting`, with
`input needed` and `permission prompt`. The other two rest on the docs, read on 2026-12-28:

| Page of code.claude.com/docs/en | What it says |
|---|---|
| `agent-view.md`, fields | `status` is `busy`, `waiting` or `idle`. `waitingFor` is `permission prompt`, `input needed` ("a question from Claude or an MCP server's input request"), `sandbox request`, `worker request` or `dialog open` |
| `hooks.md`, PermissionRequest | It does not run for the network request of a sandboxed command |
| `hooks.md`, Stop and Interrupt | An interrupted turn fires `Interrupt`, not `Stop`. `Esc` at a permission prompt is an interrupt |
| `sub-agents.md` | The prompt of a background sub-agent shows in the main session |

### What the records say of the rest

| Fact | Seen |
|---|---|
| `status` during a compaction at a boundary | `busy` in every look of F-021 that fell in one: three compactions, 21 to 22 s |
| `status` while a sub-agent works | `busy`, in every look of F-021 |
| `status` in the prose stall of T-004 | `idle`, in every look |
| `status` just after a restart of the supervisor | absent, 2 times of 3 (PB3) |
| Turn end with no task, then a boundary continued | 0.3 to 31 s in PB12, less than 60 s |
| `idle_prompt` | 60 s after `Stop`; on the main thread, so it must not count as activity |
| `SubagentStop` after `Stop` | has an `agent_id`: it does not hide the turn end |
| `PostToolBatch` | 0.1 s after the last `PostToolUse` of its calls; also after a call that a hook denied (PB14) |

### `src/session-host.ts`

`ListedSession` gains `status?: string` and `waitingFor?: string`. A look needs the liveness and these two from
one call, since two calls can disagree (E21). So `listedSession(claude, fullId)` is exported and `livenessOf`
takes its answer. It calls `claude` no more.

```ts
export const livenessOf = (session: ListedSession | undefined): Liveness => {
  if (session === undefined) return 'unknown';
  return session.pid === undefined ? 'dead' : 'alive';
};
```

### `src/journal.ts`: two lines

```ts
| { readonly kind: 'ask'; readonly path: string; readonly fullId: string;
    readonly ask: AskKind; readonly since: string }
| { readonly kind: 'ask-ended'; readonly path: string; readonly fullId: string; readonly since: string }
```

- `since` is when the ask was raised: the `at` of its `PermissionRequest`, the `at` of its `Stop`, or the time
  of the look for a kind that only the listing shows. The `at` of the line is when craftory saw it.
- `fullId` and `since` name one ask. A second question has another `PermissionRequest`, so another `since`.
- An ask that has a line, ended or not, is not raised again. The restart of `start` reads the same journal.
- The ending line does not say how: allowed, denied and interrupted read the same.

```
{"kind":"ask","path":"/work/toy","fullId":"12c837a3-…","ask":"question","since":"…23:23:55.1Z","at":"…23:23:56.9Z"}
{"kind":"ask-ended","path":"/work/toy","fullId":"12c837a3-…","since":"…23:23:55.1Z","at":"…23:24:26.9Z"}
```

### `src/asks.ts`, new

A command and a query. F-040 will read the query.

```ts
export type AskKind = 'question' | 'permission' | 'sandbox' | 'dialog' | 'prose';
export type Ask = { readonly ask: AskKind; readonly since: string };

export const recordAsks = (home: string, run: Run, listed: ListedSession): void => …
export const pendingAsks = (home: string, fullId: string): readonly Ask[] => …
```

`recordAsks` first ends the pending asks that are over, then raises the new ones.

**When a request is open.** A `PermissionRequest` is open until one of these comes after it:

| Later event | Thread | Closes |
|---|---|---|
| `PostToolUse` of the same tool, whose input holds every field of the request | the same `agent_id`, or none on both | the answered question, the allowed call. `AskUserQuestion` adds `answers` to its input, so equality would fail |
| `PostToolBatch`, `Stop`, `SubagentStop`, `UserPromptSubmit` | the same | a denied call whose batch or turn went on |
| `SessionStart`, `SessionEnd` | any | the prompt died with its process. The resume text tells the session to ask again (R-139): a new request, a new ask. A `SessionStart` whose `source` is `compact` closes nothing: the process goes on (PB12, `events-t003.jsonl`:174) |

`Notification` and `PreToolUse` close nothing. Neither does the `PostToolUse` of a parallel call.

**When an ask is raised and ended:**

| Kind | Raised when | Over when |
|---|---|---|
| `question` | its request is open | its request is closed |
| `permission` | its request is open | its request is closed |
| `sandbox`, `dialog` | the listing waits on it and no ask of this kind is pending | the listing no longer waits on it |
| `prose` | see below | another event of the main thread follows its `Stop`, but for a `Notification` |

- A question and a permission prompt end on a recorded event only (R-279). The listing never ends one: no probe
  recorded what it shows once a prompt is allowed.
- Known limit: no event says that a command was allowed (PB2, finding 4). An allowed command that runs for
  minutes stays pending until its `PostToolUse`.
- So an open request does not hide a `sandbox` or a `dialog` (R-276). An allowed `Bash` command keeps its request
  open while it runs, and that same command can raise the sandbox request. Both asks are then pending.
- `Esc` at a question or a permission prompt fires no event craftory records. The session then waits for the
  owner anyway. The ask stays pending until the owner types: `UserPromptSubmit`.
- `sandbox request` gives `sandbox`. `input needed` and `permission prompt` give nothing: the events hold them.
  Any other value of `waitingFor` gives `dialog`, so a value of a later CLI is not silent. `waiting` with no
  `waitingFor` gives nothing.
- A sub-agent's prompt is an ask of the session: it blocks the same run and shows in the same place. Threads are
  only told apart to close the right request.

**Prose.** All of these hold:

1. The last event with no `agent_id`, but for a `Notification` and a compaction, is a `Stop` with no background task.
2. Its `at` is 60 s old or more (`PROSE_DELAY_MS`). No timer is kept, so a restart of `start` loses nothing.
3. The listing says `idle`, or has no `status`.
4. No boundary is pending. This is read last, only when 1 to 3 hold and the ask has no line yet.

`silence.ts` finds the task in flight from the same last event. The two share one query in `src/recorder.ts`.
So a `Notification` no longer hides the wait on a task.

### `src/boundary.ts`, new

craft's run record is `craft-runs/<run-id>.md` in the git common directory (craft `specs/run-record.md`). Its
last line is `BOUNDARY(<next>): compact` or `split` while a boundary is pending, and
`BOUNDARY-CROSSED(<next>): …` comes after it (seen in `PB12/steps.jsonl`).

```ts
// Each line of a record opens with the run id and the phase that wrote it.
const PENDING = /\n\S+ \S+ BOUNDARY\([a-z][a-z0-9-]*\): (?:compact|split)\n$/;
export const isAtBoundary = (home: string, run: Run): boolean => …
```

- The run id is the one `runIdIfAny` finds in the transcript. The directory is what
  `git rev-parse --path-format=absolute --git-common-dir` answers in the project.
- No run id or no record means no boundary: a cleanup session has none, a closed run has removed its own.
- The file is only read, and only when it is a regular file: anything else, or a file that cannot be read, shows no
  boundary. The owner is then told of a wait that may be a boundary, never the reverse.
- The transcript is live: what follows its last line end is left out. A run id too long for a file name is no run id.

### `src/start.ts`

```ts
const POLLS_PER_LOOK = 5;

// `claude` takes time: the run may be over, or another start may have it.
const canAsk = (run: Ordered, open: Run, listed: ListedSession | undefined): listed is ListedSession =>
  livenessOf(listed) === 'alive' && silentRun(run, open.stateDir) !== undefined;
```

A look that `canAsk` calls `recordAsks`, then `pendingAsks`. `handedOff` keeps the `since` of each ask it printed, beside `told`. It prints the others:

```
toy-T-003-1 waits for the owner on a question: claude attach 12c837a3 opens it
toy-T-003-1 waits for the owner on a permission prompt: claude attach 12c837a3 opens it
toy-T-003-1 waits for the owner on a sandbox request: claude attach 12c837a3 opens it
toy-T-003-1 waits for the owner on an open dialog: claude attach 12c837a3 opens it
toy-T-003-1 waits for the owner, its turn ended with no status: claude attach 12c837a3 opens it
```

- One line per ask and per start. A new `start` prints a pending ask again, in its own terminal. No line says that
  an ask is over.
- The prose line does not say "question": the state can be a stall, as in F-021.
- `handedOff` would pass 20 lines with this: the look becomes a function of its own.

### The time bound

A poll is 1 s of delay plus about 19 ms of reading for one item (`caps-stop-raise-resume.md`). The listing takes
70 ms (`liveness-silent-rows.md`).

| Look | Worst case, ask raised just after a look | NF-3 |
|---|---|---|
| each 10th poll, today | 10 × 1.019 + 0.07 = 10.3 s | missed |
| **each 5th poll** (R-277) | 5 × 1.019 + 0.07 = 5.2 s | held, with room for a loaded machine |

`prose` is then raised 60 to 66 s after the `Stop`. What else moves: the 90 s of dead looks end at 95 s and no
longer at 100 s; the listing costs 0.10 s of CPU each 5 s.

### Edge behaviour

| Case | What happens |
|---|---|
| The run ends with an ask pending | No line. The ask belongs to a run that is closed: it is pending only while `openRun` answers that run |
| `retry` resumes the same session | `claude stop` fires `SessionEnd`: the next look ends the old ask |
| The session dies with an ask pending | Nothing until it is resumed, then `SessionStart` ends the ask |
| Asked and answered between two looks | No line: nobody waits |
| `start` was off when the ask came | Journaled at the first look. `since` is the true time, but for `sandbox` and `dialog` |
| Two `start` at once | `silentRun` throws in the older one, before the line |
| A cap is reached while an ask is pending | The cap stops the session, as today |
| An allowed command still runs | Its `permission` stays pending until its `PostToolUse` |
| That command raises a sandbox request | A second ask, `sandbox`: its own line in the journal, its own line printed. It ends when the listing no longer waits on it; the `permission` stays |
| A sub-agent at work and its prompt open | Both lines are printed: the wait on the task, the ask |

Limits, none of them seen:

- An MCP server's request for input reads `input needed` too, and is not said to fire a `PermissionRequest`. It is
  not detected.
- A command to run again outside the sandbox is a tool call: it reads `permission`, not `sandbox`.
- Two sandbox requests, or two dialogs, with no look between them are one ask.
- A turn ended by an API error fires `StopFailure`, and an interrupted one `Interrupt`. Neither is recorded
  (R-034): no `prose` is raised.
- A run that stalls at a pending boundary stays silent, as today, until H8 and H14 (M5).
- Two requests raised in the same millisecond share their identity: they are not told apart.
- `Esc` at the prompt of a sub-agent may leave its ask pending until the session ends: no record says which event follows.
- A turn that ended with a wake-up planned (`session_crons`) raises a `prose`, though the session may go on by itself.
- A `git` that fails, or a transcript line that is ended and is not JSON, ends `start` with the error.

### Tried

A throwaway copy of `src/asks.ts`, without `boundary.ts`, replayed the event files of PB2, PB3, PB7, PB12 and
PB14, one look each 5 s. The listing gave no `status`, which is the worst case for a false `prose`.
The copy came before the rulings: it ended a permission prompt on a listing not `waiting`, and raised no sandbox
request while a request was open. R-279 and R-276 dropped both. The replays do not depend on them, for want of a
`status`. The new behaviour was not tried: the tests below cover it.

| Check | Seen |
|---|---|
| PB2, both runs | the table above; `events-auto`: `question` 3 s after it was raised, `prose` 64 s after |
| PB12 and PB7, four craft sessions, 289 looks | no ask before the last turn end; one `prose` after it, in PB7, whose status was written by then |
| PB14 b | `permission`, 0.4 s after it was raised |
| PB3, three sessions stopped and resumed | each `prose` ended after its resume; none raised twice |
| Built by hand: parallel call done, sub-agent's prompt while the main thread goes on, two questions in a row, `sandbox request` twice | each as the tables say |

## Decision candidates

| # | Choice | Alternatives (≤3) | Recommendation | Why |
|---|---|---|---|---|
| C1 | Which source detects each kind | (a) Recorded events for a question, a permission prompt and prose; the listing for the other two · (b) The listing for the first four · (c) Events for all, with `Notification` `permission_prompt` and no request open read as a sandbox request | (a) | (b) cannot tell a second question from the first one, and its `since` is a look. (c) comes 6 s late, says nothing of a login dialog, and is not recorded either. (a) takes the recorded source where there is one. Trade-off: source-of-an-ask -> events-then-listing. Basis: BRIEF(tests replay the events PB2 recorded), DOCTRINE(D-1). Settled by R-276, which adds: an open request hides neither a sandbox request nor a dialog |
| C2 | How often the listing and the asks are looked at | (a) Each 5th poll · (b) The events at each poll and the listing at each 10th, as today: a sandbox request and a dialog can miss the 10 s by 0.3 s · (c) Both at each 10th poll: the first four kinds can miss it | (a) | The brief asks for 10 s, and ten polls take 10.3 s. (a) is one constant. It costs 0.10 s of CPU each 5 s instead of each 10 s. Trade-off: listing-read-rate -> each-five-seconds. Basis: BRIEF(detected within 10 s). Settled by R-277, which replaces R-132 |
| C3 | How "no boundary pending" is judged | (a) The last line of craft's run record, read once the state has held · (b) The delay and `idle` alone · (c) The text of the last message | (a) | R-131 leaves the record out until a row needs it: H10 is that row. (b) is enough for each recorded compaction, but it calls a stalled boundary a question, which H8 and H14 handle otherwise. (c) reads prose of craft that no spec holds. Trade-off: sign-of-a-pending-boundary -> last-line-of-the-record. Basis: R-131, BRIEF(no boundary pending), PRD(H8, H10, H14). Settled by R-278 |
| C4 | What ends a question and a permission prompt | (a) Events for both, and for a permission prompt also a listing that no longer waits · (b) Events alone · (c) The listing alone | (b) | Ruled: a recorded event only. What the listing shows once a prompt is allowed was not recorded, so (a) rests on a guess. (c) drops a question on one wrong reading, and the brief wants an event. The price of (b): an allowed command that runs for minutes stays pending until it is done. Trade-off: sign-of-an-ended-ask -> recorded-event. Basis: BRIEF(an ask stays pending until an event records the owner's answer), PB2 finding 4. Settled by R-279 |
| C5 | How an ask is journaled once | (a) An `ask` line and an `ask-ended` line, tied by the session and `since` · (b) An `ask` line only, the end computed from the events at each read · (c) In the memory of `start` | (a) | (b) works for no kind that only the listing shows, and gives F-040 no journal to read. (c) is lost at a restart. Trade-off: sign-of-a-pending-ask -> journal-lines. Basis: R-141, R-149, BRIEF(each ask is journaled with its kind). Settled by R-280 |
| C6 | What becomes of a pending ask when its run ends | (a) No line: it is pending only while its run is open · (b) An `ask-ended` line at each way a run can end | (a) | A run is closed by a status, a cap, a cut or a halt: (b) adds a write to each. The closing line already says it. Trade-off: ask-of-an-ended-run -> closed-with-its-run. Basis: DOCTRINE(D-5), R-119, DOCTRINE(D-1). Settled by R-281 |
| C7 | What `start` prints | (a) The kind and the command that opens the session, once per ask and per start · (b) The same with the text of the question or the command · (c) Once per ask, whatever the number of starts | (a) | (b) can print a secret of a command, and two kinds have no text. With (c) the owner who starts craftory again does not learn that it waits for him. Trade-off: showing-a-silent-row -> printed-on-change. Basis: DOCTRINE(D-6), R-139, R-219. Settled by R-282 |
| C8 | Where the prose delay is set | (a) A constant, 60 s · (b) A field of the project, set by `policy` | (a) | The PRD says "a setting, 60 s by default", as it does for the grace period, which was ruled a constant. Trade-off: value-with-a-default -> constant. Basis: DOCTRINE(D-1). Settled by R-283 |
| C9 | A prompt of a sub-agent | (a) An ask as any other · (b) Left out, only the main thread asks | (a) | The docs say that it shows in the main session and waits for the owner. (b) leaves a blocked run silent. Trade-off: ask-of-a-sub-agent -> as-any-ask. Basis: PRD(ASK-1), one condition less in the code. Settled by R-284 |
| C10 | A `waitingFor` with no kind of its own, such as `worker request` | (a) `dialog` · (b) Nothing · (c) An error | (a) | The PRD defines a dialog as "any other prompt of the CLI that blocks a session". Trade-off: unlisted-prompt -> dialog. Basis: PRD(glossary, Open dialog). Settled by R-285 |

## Test strategy

Vitest, Given/When/Then, `sut`, fake timers, no network, no live session. `npm test`, then mutation on the
changed lines. The first red test: the first 7 lines of `events-manual.jsonl` give one pending `question`.

| File | What it proves |
|---|---|
| `test/asks.test.ts`, new | Replay of PB2: pending after line 7, still pending after line 8, ended after line 9; the write pending after line 18, ended after line 20; the `Stop` raises nothing at 59.999 s and `prose` at 60 s, with and without line 24. The same looks twice: one line. Lines 1 to 18: two asks. PB14 b: pending at line 14, ended at line 16 |
| | Prose: nothing with a task in flight (`PB12/events-t003.jsonl`:34), with `busy`, with `waiting`, at a boundary, after a `UserPromptSubmit` |
| | Built from recorded lines, and named so: a denied call (a `PostToolBatch` with no `PostToolUse`), a parallel call, an `agent_id` on the request, a `SessionStart` before the answer, a permission prompt with the listing `busy` stays pending until its `PostToolUse`, a question with the listing `busy` stays pending |
| | Built from the documented values, and named so: `sandbox request`, `dialog open`, `worker request`, raised once, ended, raised again; `input needed` with no event raises nothing; `sandbox request` while the `PermissionRequest` of PB14 b, line 14, is open raises `sandbox`, and the `permission` stays pending |
| `test/boundary.test.ts`, new | A record whose last line is `BOUNDARY(…): compact`, `split`, then `BOUNDARY-CROSSED(…)`; another line after; no record; no run id; a project that is a linked worktree |
| `test/session-host.test.ts` | `livenessOf` on an entry; `listedSession` with one call, an empty output, a failed command |
| `test/start.test.ts` | Each printed line; an ask is journaled 5 polls or less after its event; a second start prints it again and journals nothing; a dead session and a listing gap touch no ask; a run closed during the answer of `claude` gets no `ask` line; `claude` is called with `agents` only |
| `test/silence.test.ts` | Unchanged results, and a wait on a task still named after a `Notification` |
| `test/cleanup.test.ts` | A cleanup whose turn ended with no status for 60 s gets a `prose` line too |

A recorded line `{ts, ms, payload}` is written to the events file as `{at, payload}`, with `at` from `ms`. The
payload is not changed, but for the built cases.

| Helper | Change |
|---|---|
| `test/claude-stub.ts` | Modes that list the session as `waiting`, with a given `waitingFor`, and as `idle` |
| Tests that count polls or listings | The look moves from 10 to 5 polls |

Not proven by these tests: that the CLI prints `sandbox request` and `dialog open`, and what it does after a
denied prompt or an `Esc`.

## Out of scope

- The reminder of a plain session before its ask: M9.
- The `status` view, which shows the kind and the age: F-040. It reads `pendingAsks`.
- Remote Control, which carries the ask to the phone: F-034.
- The pause of the work timer during an ask: ASK-7, M6. `since` and the ending line give the
  wait, but for an allowed command: its ending line comes when it is done, not at the answer (R-279).
- What to do at a stalled boundary: H8 and H14, M5.
- `Interrupt`, `StopFailure` and `Elicitation` in the recorder: R-034 keeps the events seen to fire.

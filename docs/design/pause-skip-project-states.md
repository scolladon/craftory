# Design — pause-skip-project-states

> Brief: F-014 (H5, H6, HND-1, SCH-4, ORD-4). Every end of a run stops its session and gives its item
> an outcome. An unknown verb halts the project. A project that does not build is `done`, `stalled`,
> `waiting`, `paused` or `halted`, and each change is told once. `pause` and `skip` are orders.
> Status: self-reviewed ×2

## Context

- **What exists.** `recordEnd` in `src/start.ts` gives an outcome and stops the session only when
  `deliveryOf(status)` is defined. Any other status is journaled alone: the session lives on, the item
  stays `accepted`, and the next `craftory start` builds it again.
- **What is missing.** An outcome for the other ends, the five states, `pause`, `skip`, and the origin of
  an order.
- **Rulings kept.** R-002 (one flat file per concept), R-010 and R-011 (state is read from an append-only
  journal), R-082 (a project is named by its path), R-083 and R-084 (an order takes one id, unchecked),
  R-098 (`gh` is asked before the status is journaled).
- **Rulings touched.**

| Ruling | Effect | By |
|---|---|---|
| R-099, the session is stopped on a finished status only | Stopped on every status | the brief, H5 and H6 |
| R-067, a status that is not finished exits 1, with no outcome | Exit 1 is kept; the item is now `blocked` or `halted` | the brief |
| R-101, the loop ends in silence when no item is ready | It prints the state. Exit 0 is kept | the brief |
| R-101, `start` throws when its item is not done | Not for an item the owner parked or skipped | C7 |
| R-086, `start <item>` takes any item | Refused while the project is halted | H6 |
| R-109, one line when a wait begins | The same facts, as a `waiting` state | SCH-4 |
| R-111, a run is open until a `status` line | A `blocked` line closes it too | C5 |

## Requirements

1. R1. Every status that is not a delivery stops the session. The item is `halted` for an unknown verb,
   else `blocked`, with its reason. The reason is one line with no control character, since a session writes
   the text and it is printed. The `status` event keeps the text as written.
2. R2. While the project is halted, no `start` launches anything, named item or not.
3. R3. When `start` ends or waits, the project is in one of the five states. It is printed with its reason
   and what ends it. The journal holds each change once, across restarts of `start`.
4. R4. `pause` lets the session reach its hand-off, then nothing is launched. `pause --now` stops the
   session at once. `start` ends a pause.
5. R5. `skip` closes an item. An item that depends on it is not built.
6. R6. `start`, `accept`, `park`, `skip` and `pause` are journaled with their origin.
7. R7. An order on one project changes nothing in another.

## Design

The design assumes the recommended option of each candidate.

```
craftory start ─► {start, origin} ─► close a missed run ─► look at the state ◄────────┐
                                                                │                    │
  first match, top-down                                         ▼                    │
  ┌───────────────────────────────────┬─────────────────────────────────────┐        │
  │ an item ended with an unknown verb│ halted                              │        │
  │ the last pause or start is a pause│ paused                              │        │
  │ a PR is open                      │ waiting, look again after 60 s      │        │
  │ open items, none ready            │ stalled                             │        │
  │ a blocked item                    │ waiting                             │        │
  │ an item is ready                  │ launch, wait for the end ───────────┼────────┘
  │ a proposed item                   │ waiting                             │
  │ nothing of these                  │ done                                │
  └───────────────────────────────────┴─────────────────────────────────────┘
```

Example, on a toy backlog (output of the draft):

```
$ craftory start                                  T-001 ends BLOCKED build: tests are red
toy is waiting: T-001 is blocked: BLOCKED build: tests are red
  ends with: craftory accept, skip or park <item>
Error: T-001 is blocked: BLOCKED build: tests are red                             exit 1
$ craftory skip T-001 && craftory start           T-003 depends on T-001; T-002 was skipped before
toy is stalled: T-003 depends on T-001 (skipped)
  ends with: the dependency ticked, or craftory accept, skip or park <item>       exit 0
```

### The journal

| `kind` | Fields besides `at` | New |
|---|---|---|
| `accept`, `park`, `skip` | `path`, `item`, `origin` | `skip`, `origin` |
| `start`, `pause` | `path`, `origin` | both |
| `blocked`, `halted` | `path`, `item`, `reason` | `halted`, `reason` |
| `state` | `path`, `state`, `reason`, `endedBy` | yes |

`Origin` is the type `'cli'`. The console session (ORD-2) will add its own value. `STANDINGS` in
`src/scope.ts` gains `skip: 'skipped'` and `halted: 'halted'`. So the item carries the halt, and any later
order on that item ends it. `blocked` and `halted` are two members of `Transition`: TypeScript does not
narrow a member whose `kind` is a union.

### `src/project-state.ts`, new

```ts
export type ProjectState = {
  readonly state: 'done' | 'stalled' | 'waiting' | 'paused' | 'halted';
  readonly reason: string;
  readonly endedBy: string;
};

// halted, paused, or waiting for a merge: read from the journal alone, with no fetch.
export const heldState = (events, path): ProjectState | undefined => …

// Undefined when an item can be built.
export const restingState = (scope: Scope): ProjectState | undefined => {
  const resting =
    heldState(scope.events, scope.path) ??
    stalledState(scope) ??
    blockedState(scope);
  if (resting !== undefined || nextItem(scope) !== undefined) return resting;
  return proposedState(scope) ?? DONE;
};
```

- **Paused:** the last `pause` or `start` of the project is a `pause`.
- **Stalled:** the reason also lists the blocked items. The draft hid one at first.
- `tell(home, project, state)` prints the state. It journals it unless the last `state` or `launch` of the
  project is the same `state` with the same `reason`. A launch in between makes it a new change.

### `src/start.ts`

- `endOf` returns `{ status, outcome }`. The outcome is a `Transition`: the delivery as today, else
  `halted` for the kind `unknown`, else `blocked`. The reason is the text of the status, or
  `the pull request is closed or not one of the project: <url>`.
- `recordEnd` always journals the outcome, then stops the session.
- The timer helper `pause(duration)` becomes `delay(duration)`.
- `start` first journals the order. `run.item` is used only when `heldState` is undefined.
- `elect` calls `restingState`. A state is told and ends the loop. Else it returns `nextItem`, as today.
- `mergeDecided` tells the `waiting` state in place of its `console.log`. It stops waiting when the
  project is paused.
- `refuseUndone` becomes `refuseStopped`. It runs after `elect`, so the state is told first. It throws
  when the item is `blocked` or `halted`.

```ts
const handedOff = async ({ home, project }: Start, stateDir: string): Promise<void> => {
  while (!holdsStatus(stateDir) && openRun(home, project.path) !== undefined)
    await delay(POLL_INTERVAL_MS);
};
```

### `pause --now`: `src/pause.ts`, new

The command cuts the run itself, so it works when no `start` is alive. The order is journaled first, by
`src/cli.ts`, as for the other orders.

```
terminal 2                                     terminal 1: craftory start
craftory pause --now
  {pause}
  open run, no status? ─ no ─► nothing to cut
  claude stop 92888960
  {blocked, T-001, "cut by craftory pause --now"} ──► seen within 1 s: "toy is paused", exit 1
```

```ts
export const cutRun = (claude: string, home: string, { path }: Project): void => {
  const run = openRun(home, path); // exported by start.ts; a `blocked` line now closes a run
  if (run === undefined || holdsStatus(run.stateDir)) return;
  const { item, shortId, stateDir } = run;
  stopSession(claude, path, shortId);
  if (holdsStatus(stateDir)) return;
  appendEvent(journalPath(home), { kind: 'blocked', path, item, reason: CUT });
};
```

A status wins over the cut, already written or written during the stop: a finished run is not lost.
A `start` whose run was cut ends, even when the item was accepted again before it looked. When the stop
fails, the command exits 1, the pause stands and the run stays open.

### Edge behaviour

| Case | What the owner sees |
|---|---|
| `pause` while an item builds | Nothing until the hand-off. Then `toy is paused`, exit 0 when the item is done |
| `pause` while a PR is open | `toy is paused` within 60 s, exit 0. The next `start` watches the PR again |
| `pause`, then `start` typed while the item builds | `an item is building: …`, exit 1. The pause is lifted: the last order wins |
| `pause` with no `start` alive | Nothing is printed. The next `start` lifts it |
| `pause` or `pause --now` on a halted project | It stays halted |
| `skip` on the item that builds | The order is journaled. The end of the run is a later line and wins, as for `park` today |
| `skip` on an unknown or ticked id | Journaled as it is (R-083) |
| `start T-001`, skipped or blocked | It is built (R-086), unless the project is halted |
| `start T-002` on a halted project | `toy is halted: …`, exit 0, no launch |
| A dependency that is parked, proposed, or done and not ticked | `stalled`, with that standing in the reason |
| A missed run that ended `BLOCKED`, then `start` | It is `blocked`, its session is stopped, and `toy is waiting` |

Exit code: 1 when the item that `start` built is `blocked` or `halted`, else 0 (R-067, R-101).

Limits:

- `accept` on a blocked item starts a **fresh** run. craft stops at once on the old run's open ledger
  (PB12), and the item is blocked again, until the old run is discarded by hand. F-019 and F-020 lift
  this.
- A `blocked` line journaled before this change has no reason. It prints `undefined`.
- `pause` typed in the instant between the last look and a launch waits for the next hand-off. So does
  `pause --now` typed while `claude --bg` starts the session (0.7 s in the F-008 journal): the session
  has no id yet. A second `pause --now` cuts it.
- `claude stop` returns before the process exits (PB3). F-016 waits for it.

### Tried

A throwaway copy holds this code. It passes the type check on `src`, and the lint. The probes ran on real
git repositories with the stub `claude` and the stub `gh`.

| Case | Seen |
|---|---|
| Each of `BLOCKED build: …`, `YIELDED …`, `FINISHED` with no url | `status, blocked, run, state`, one stop, `waiting`, exit 1 |
| `DONE` | `status, halted, run, state`, one stop. `start` and `start T-002` launch nothing. `accept T-001`, then `start`, launches |
| `start` typed again on a blocked item | The state is printed again. The journal still holds one `state` |
| The same item blocked twice, with a launch between | Two `state` events |
| `pause` during a build, 5 s, then merged | No stop before the hand-off, then `done, run, state`. `start` launches T-002 |
| `pause --now` from a second process | The command takes under 0.5 s. `pause, blocked, state`; the waiting `start` ends |
| `pause`, then `skip`, in the merge wait | `paused`, exit 0. After `start` and `skip`, T-002 is launched by the same command |
| All items skipped, one proposed; then that one parked | `waiting`; then `done` |

## Decision candidates

| # | Choice | Alternatives (≤3) | Recommendation | Why |
|---|---|---|---|---|
| C1 | Which SCH-4 causes are in this item | (a) Those the code can meet: `done`; `stalled`; `waiting` for a blocked item, a PR or proposals; `paused`; `halted` on an unknown verb. `stalled` is looked at before the blocked item · (b) The same causes, the blocked item first · (c) (a) without the proposals, left to F-039 | (a) | Left out in all three: capped item, estimate, guard copy, capability check. No code can raise them. A blocked dependency meets two rows of the table. (a) gives `toy is stalled: T-001 is blocked: …; T-003 depends on T-001 (blocked)`, so each cause has a test. With (b) it reads `waiting`, and a blocked dependency gives `stalled` only once F-038 brings `next`. With (c), `toy is done` is printed while T-004 is proposed, which SCH-4 forbids. ASK(a\|b\|c): the owner asked for this choice in the brief |
| C2 | What happens after a blocked item, until F-038 | (a) `start` ends, and each later `start` stays `waiting` until the owner accepts, skips or parks the item. `start T-002` still builds T-002 · (b) `start` ends, and the next bare `start` passes over the item, as today · (c) The same `start` goes on with T-002 | (a) | (a) is `on-blocked: ask`, the default of SCH-5: `toy is waiting: T-001 is blocked: BLOCKED build: tests are red`. (b) takes a second `start` as the answer, and T-001 can be forgotten. (c) is `next`, not the default. The size is the same: one line moves. ASK(a\|b\|c): the owner asked for this choice in the brief |
| C3 | `YIELDED` and a malformed line | (a) Both block the item · (b) Both halt the project · (c) `YIELDED` blocks, a malformed line halts | (a) | HND-1, H6 and SCH-4 halt on an unknown verb only. Under C2 (a) both stop the project anyway: `toy is waiting: T-001 is blocked: FINISHED`. The difference today is `start T-002`: allowed when blocked, refused when halted. The cost of (a): under a later `next`, a newer contract that writes two lines would block item after item. (c) guards against that for one condition more, but it has not been seen (D-1). ASK(a\|b\|c): the owner asked for this choice in the brief |
| C4 | What ends a halted project | (a) An order on the item that halted it: `accept`, `skip` or `park` · (b) `craftory start`, as for a pause · (c) A new command `resume` | (a) | `toy is halted: T-001 ended with an unknown status: DONE`, `ends with: craftory accept, skip or park <item>`. (a) needs no event of its own: the halt is the standing of the item. (b) lifts a safety stop by the command one types by reflex, and a service that starts at login (SUP-2) would lift it too. (c) is not in ORD-1. ASK(a\|b\|c): the owner asked for this choice in the brief |
| C5 | What `pause --now` does to the item it cuts | (a) The item is `blocked`, reason `cut by craftory pause --now`, and that line closes the run · (b) The item stays `accepted`, a new `cut` event closes the run, and the next `start` builds it again · (c) The run stays open, for F-019 to resume | (a) | After `start`: `toy is waiting: T-001 is blocked: cut by craftory pause --now`. With (b) the next `start` launches a fresh run, which craft stops once the first one has opened its ledger: seen in PB12, 51 s and $0.40. With (c) every `start` throws `an item is building` until F-019, and a live `start` waits for ever. (a) costs an order from the owner after each cut. ASK(a\|b\|c): the owner asked for this choice in the brief |
| C6 | Is a state journaled or computed, and what "told once" means | (a) Computed at each look. A `state` event is journaled when it differs from the last one since the last launch. `start` prints its state each time it ends · (b) The same, but printed only when it is journaled · (c) Journaled by the code that causes it, never computed | (a) | The journal keeps "once" across restarts, and F-038 sends one message per event. With (a) a second `craftory start` prints `toy is waiting: …` again, as the merge wait does today. With (b) it prints nothing and exits 0. (c) misses what no order causes: a line ticked or added on the default branch between two starts. ASK(a\|b\|c): the owner asked for this choice in the brief |
| C7 | `park` or `skip` on the item whose merge `start` waits for. Narrows R-101 | (a) `start` goes on with the next ready item · (b) `start` throws `T-001 is skipped`, exit 1, as `park` does today | (a) | With (b), `start` stops while T-002 is ready: the project is in none of the five states and nothing is told. (a) is one condition less. ASK(a\|b): the recommendation narrows R-101, which throws when the item is not done |
| C8 | What ends a pause | (a) `craftory start` · (b) A command `resume` | (a) | ORD-1: `start` "resumes a paused one". Trade-off: ending-a-pause -> start. Basis: PRD(ORD-1) |
| C9 | The origin of an order, and which orders are journaled | (a) `origin: 'cli'` on every order, `start` included · (b) `origin` on every order, and `start` journaled only when it ends a pause · (c) No origin until a second one exists | (a) | ORD-4 says every order, and ORD-2 lists `start` among them. Old lines cannot gain the field. The cost of (a) over (b): one more line in the kinds expected by about 15 tests. Trade-off: field-the-evidence-names -> added-now. Basis: PRD(ORD-4), D-1 counter-case R-013 |
| C10 | Where the reason of a blocked item is kept | (a) `reason` on the `blocked` and `halted` events · (b) Read back from the `status` event before it | (a) | The event stands alone. A closed PR and a cut have no reason in a `status`. Trade-off: fact-of-an-outcome -> on-its-event. Basis: precedent R-106 |
| C11 | Who does the cut of `pause --now` | (a) The command · (b) The live `start`, when it reads the order | (a) | (b) does nothing when no `start` is alive, and the session goes on. Trade-off: carrying-out-an-order -> the-command. Basis: PRD(ORD-4, "at once") |
| C12 | `skip` on the item that builds | (a) Journaled; the end of the run wins · (b) Refused | (a) | It is what `park` does. Trade-off: order-on-a-building-item -> journaled-as-is. Basis: R-083, DOCTRINE(D-1) |

## One PR or two

The work has two separable parts. Sizes are from the draft: 327 lines added and 52 removed in `src`.

| Part | Holds | `src` lines added |
|---|---|---|
| 1. Ends and states | R1 to R3: the outcomes, `halted`, `project-state.ts`, `tell`, the loop | about 245 |
| 2. Orders | R4 to R6: `skip`, `pause`, `--now`, `origin`, the `start` event | about 80 |

The seam is `heldState`: part 2 adds its `paused` branch, and the `blocked` line in `openRun`. Part 1 works
alone, because `accept` and `park` already end a blocked or halted item. Part 2 depends on part 1.

Cost of a split: about 15 tests change their expected kinds twice, and the 16-minute mutation job runs
twice. Recommendation: one PR. The owner decides.

## Test strategy

Vitest, Given/When/Then, `sut`, no network, the existing stubs. `npm test`, then mutation on the changed
lines. The first red test: an unknown verb leaves the project `halted`.

**New**

| File | What it proves |
|---|---|
| `test/project-state.test.ts` | One row per cause of C1, with its reason and what ends it. The order when two causes hold. An order in another project changes nothing. `tell`: once; again after a launch; again for another reason; another project |
| `test/loop.test.ts` | Each kind of end: outcome, one stop, state, exit. A halted project refuses a named item, until an order on its item. `start` twice journals one `state`. `pause` during a build: no stop before the hand-off, nothing launched after it. `pause` and `skip` in the merge wait |
| `test/pause.test.ts` | `cutRun`: an open run; no run; a status already written; a stop that fails; the run of another project. A live `start` ends within one poll |
| `test/scope.test.ts` | `skipped` and `halted`; `haltedItem`, with a later order on the item, on another item, and in another project |
| `test/cli.test.ts` | `skip`, `pause`, `pause --now`, an argument too many, the usage |

**Existing tests whose expectation changes:** 43 of 289 fail on the draft.

| File | Count | Change |
|---|---|---|
| `test/cli.test.ts` | 12 | The usage (10); `origin` on `accept` and `park`; the kinds of the entry test |
| `test/start.test.ts` | 14 | `start` and `state` in the kinds. The four other ends give an outcome and one stop, and the message is `T-001 is blocked: …` or `T-001 is halted: …` |
| `test/loop.test.ts` | 16 | The same kinds. The printed line of the wait. A bare `start` after a blocked item launches nothing (C2). `park` in the wait goes on (C7) |
| `test/parallel.test.ts` | 1 | `start` in the kinds |

The fixtures that build `accept`, `park` and `blocked` events gain `origin` and `reason`, for their types.
`test/start.test.ts` mutes `console.log`.

**Mutation** on the changed lines: 99.4 %, 332 mutants, 2 survivors. Both drop one `?.` of `last?.kind` in
`refuseStopped`. `last` is always set there: each write that closes a run is followed by an outcome of its item.
It is unset only when another `start` dies between those two writes. The `?.` is what the type asks for.

## Out of scope

- `on-blocked` and the message to the owner: F-038.
- `retry`, and the resume of a cut run: F-019. The discard of an old run: F-020.
- Restart and adoption of a live session: F-018. A hand-off cut at any step: F-017.
- The cause of each stop, and the wait for the exit of the process: F-016.
- Capped item, estimate, guard copy, capability check: the items that build them add their cause.
- LIF-4 (`verify` before `done`): M10.

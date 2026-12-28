# Design — on-blocked-ask-or-next

> Brief: F-038 (SCH-5, H5). `on-blocked` is `ask` or `next`. Under `ask`, the default, nothing starts after a
> blocked item before an order of the owner. Under `next`, `start` goes on with the next item that does not depend on it.
> Status: self-reviewed ×3, no open candidate

## Context

- **What exists.** `restingState` in `src/project-state.ts` rests on any blocked or capped item, so `start` ends. That
  is `ask`. `endTurn` in `src/start.ts` then throws the reason of the item, and the command exits 1.
- **What is missing.** The setting, and the way on under `next`.
- **Prior design.** `pause-skip-project-states.md` C2 and `finish-verify-next-item.md` C10 each left `next` to this item.
- **Rulings kept.** R-002, R-067, R-086, R-103, R-115, R-118, R-120, R-122, R-155, R-164, R-190, R-194, R-222, R-235, R-250.
- **Rulings narrowed, by the brief.** They still hold as written under `ask`.

| Ruling | Under `next` |
|---|---|
| R-116, `start` ends after a blocked item and a bare `start` waits | Both go on with the next ready item |
| R-121, `start` throws when the item it built is blocked | It still throws, once nothing more can be built (C5) |

- **Lessons.** 001: no new wait and no new call of `claude`, so no new read. 002: a printed command must work in the
  state where it is printed (C6). 003: the setting is not a part of the launched prompt.

## Requirements

1. R1. A project holds `on-blocked`: `ask` or `next`. A record with none is `ask`.
2. R2. `craftory policy on-blocked=next` and `init --policy on-blocked=next` set it. `craftory policy` prints it.
3. R3. On a registered project, `ask` to `next` needs the yes of the owner at a terminal. `next` to `ask` does not.
4. R4. Under `next`, a blocked item does not stop an item that does not depend on it. Its dependents are not started.
5. R5. Under `next`, each choice of an item to build prints the blocked items left behind, with the way to end each.
6. R6. Under `next`, a capped item, a halt, a pause, an open PR and an estimate to approve hold the project, as today.
7. R7. A `start` that built an item which is still blocked at its end exits 1, whatever was built after it.
8. R8. Under `ask`, what `start` launches, journals, prints and returns does not change.

## Design

The text follows the pick of each candidate.

```
an item ends ─► fetch the backlog ─► look at the project, first match
                                        │
  halted, paused, a PR to merge ────────┼─► tell the state, end          as today
  open items, none ready ───────────────┼─► stalled, end                 as today
  a capped item ────────────────────────┼─► waiting, end                 as today
  a blocked item:  ask ─────────────────┼─► waiting, end                 as today
                   next, none ready ────┼─► waiting, end                 as today
                   next, one ready ─────┼─► name the blocked ones, build the ready one     NEW
  an item is ready ─────────────────────┴─► build it                     as today

at the end:  an item this start built is still blocked ─► throw its reason, exit 1
```

Example, output of the prototype. T-003 depends on T-001; T-002 and T-004 are independent. The lines of the estimates
are left out.

```
$ craftory start                                                             on-blocked=next
toy goes on without T-001, blocked: BLOCKED build: tests are red
  ends with: craftory skip or park T-001, or craftory retry T-001 once craftory start has ended
                                                                             T-002 is built, merged
toy goes on without T-001, blocked: BLOCKED build: tests are red
  ends with: craftory skip or park T-001, or craftory retry T-001 once craftory start has ended
                                                                             T-004 is built, merged
toy is stalled: T-001 is blocked: BLOCKED build: tests are red; T-003 depends on T-001 (blocked)
  ends with: the dependency ticked, or craftory retry, accept, skip or park <item>
Error: T-001 is blocked: BLOCKED build: tests are red                        exit 1

$ craftory start                                                             the same project, on-blocked=ask
toy is waiting: T-001 is blocked: BLOCKED build: tests are red
  ends with: craftory retry, accept, skip or park <item>
Error: T-001 is blocked: BLOCKED build: tests are red                        exit 1, T-002 not started
```

### Why the dependents need no code

`firstReady` and `judge` in `src/scheduler.ts` take an item only when each of its `deps` is ticked on the default branch
(R-091). A blocked item is not ticked, so its dependents are never ready, nor are theirs. An election that names one is
ignored and journaled, as today. craft elects nothing when a run ends `BLOCKED` (PRD annex, C1): the next item is then
the first ready one, top-down.

### The setting: `src/on-blocked.ts`, new

It follows `src/caps.ts` and `src/estimate-settings.ts`: the entry, the reading, the printing, the widening.

```ts
export type OnBlocked = 'ask' | 'next';
type Setting = Pick<Project, 'onBlocked'>;

export const isOnBlockedEntry = (entry: string): boolean => …          // starts with `on-blocked=`
export const onBlockedFrom = (entries: readonly string[]): Setting => … // the last one wins, {} with none
export const onBlockedOf = ({ onBlocked }: Setting): OnBlocked => (onBlocked === 'next' ? 'next' : 'ask');
export const onBlockedEntryOf = (setting: Setting): string => …        // `on-blocked=ask`
export const widenedOnBlocked = (before: Setting, after: Setting): readonly string[] => …
```

- Another value throws `not ask or next: on-blocked=wait`, before any question and any line.
- A value of the record that is not known, such as one typed by hand, reads as `ask`: only `next` lets more be built.
- `Project` gains `onBlocked?: OnBlocked`, for the records written before it. The `policy` event gains
  `onBlocked: OnBlocked`, always written, as the approvals are written whole (R-190).

### `src/cli.ts`

| Symbol, line today | Change |
|---|---|
| `USAGE` (61) | `on-blocked=ask\|next` in the entries of `init --policy` and of `policy` |
| `Settings` (99), `SettledProject` (100) | the field `onBlocked`, set in the second one |
| `isApprovalEntry` (105), `settingsFrom` (108) | the entry goes to `onBlockedFrom`, not to the approvals |
| `wideningOf` (186) | `widenedOnBlocked(before, after)` after the estimates. The parameter is taken whole |
| `writePolicy` (354), `settledBy` (367) | the event holds it; `given.onBlocked ?? onBlockedOf(project)` |
| `runPolicy` (388) | prints `onBlockedEntryOf(project)` after the estimates, the default too |

`src/approvals.ts`: the refusal of an unknown entry also names `on-blocked=ask or next`.

- The question is `approve on-blocked=next in toy? [y/N]`. With no terminal: `nothing changed: … needs your yes`.
- The first `init` of a path asks nothing. An `init` on a registered path writes the whole record again, so with no
  `on-blocked` entry it goes back to `ask`, which narrows. The caps do the same.
- The value is read once, in the record that `start` was given. A change says `applies from the next craftory start`.
- Inside a session the guard denies `craftory policy`, as every order.

### `src/project-state.ts`

Today: `restingState(scope: Scope)`. After: `restingState(scope: Scope, onBlocked: OnBlocked)`. `Scope` does not change:
it holds what the journal and the backlog say. Only `blockedState` (122) reads the setting.

```ts
// A capped item waits for the owner whatever the setting.
const isHeldBy = (scope: Scope, stops: readonly Stop[], onBlocked: OnBlocked): boolean =>
  stops.length > 0 &&
  (onBlocked === 'ask' || stops.some(isCapped) || nextItem(scope) === undefined);

export const isPassedOver = (project: Project, { events, path }: Scope, item: string): boolean =>
  onBlockedOf(project) === 'next' && standingOf(events, path, item) === 'blocked';

export const tellPassedOver = ({ name }: Project, scope: Scope): void => … // one line per stop of the scope
```

- `heldState` and `stalledState` do not change and come first, so a halt, a pause and an open PR still win.
- A state that holds the project still lists every blocked and every capped item.
- `tellPassedOver` prints only. The project builds, so it is in none of the five states, and the `blocked` line of the
  journal already holds the item and its reason.
- It does not name `accept`: it does not help while the run of the item is open (R-164). It says that a `retry` waits,
  since `refuseBusy` refuses one while another item builds. `craftory pause` makes `start` end after the item in flight.

### `src/start.ts`

26 lines in, 7 out. The new rules are in the two files above.

| Symbol, line today | Change |
|---|---|
| `itemToBuild` (484) | takes the run first, and passes `onBlockedOf(project)` to `restingState` |
| `tellRest` (487) | with no state: `tellPassedOver`. It runs after each item and before the first one of a bare `start` |
| `endTurn` (578) | returns after `tellElected` when `isPassedOver`. Else `refuseStopped`, then the check of the status, as today |
| `buildFrom` (601) | keeps the ids it built; `break` in place of `return` on an estimate to approve; then the end below |

```ts
  // An item that was passed over is blocked still at the end, unless the owner gave an order or ticked it.
  refuseLeftBlocked(scope, built);
```

`refuseLeftBlocked` calls `refuseStopped` for each built item, except one that the backlog, as last read, holds as
ticked. An item whose line is lost from the backlog is not ticked: it still ends the command with the error.

`endTurn` returns before `the run of T-001 was cut`: a run whose spend cannot be read is blocked with no status (R-243),
and it is passed over like any other. A cut by `pause --now` still ends the loop: the project is paused.

### Can the next item start cleanly?

Yes, for all that craftory holds, and for all that craft is known to leave.

| What the blocked item leaves | Why the next one is not touched | Shown by |
|---|---|---|
| Its session | `settleRun` (216) stops it, waits for the exit of its process, ends its leftover processes, then writes `settled`. All of this comes before the next election, and `refuseBuilding` (496) throws when a hand-off is not settled | code; the prototype's journal: `blocked stop settled run launch` |
| Its state directory, its hook copy | Each launch makes its own: `newStateDir`, `copyHooks` | code |
| Its open craft ledger | craft refuses a second `open` of the same run id only: `refuse_if_open` in its `scripts/run-ledger.sh`. The id comes from the topic of the item | craft at `bac325f`, read |
| Its worktree and its branch | `../<repo>-<slug>` and `<type>/<slug>`: another item has another slug. `git worktree add` beside an existing one exits 0 | craft's `workspace` skill, read; git, tried |
| The main checkout | A run blocked before its merge left it as it was, on `main` | `PB12/steps.jsonl`:38 |
| Its pull request, open or closed | It is on its own branch. A PR to merge is `awaiting-merge`, not blocked, and still holds the project (R-103) | code |

`start T-002` after a blocked T-001 does the same launch today, and `test/loop.test.ts`:704 covers it on the stub. No
probe has seen a real session build an item beside the open run of another one: M4's exit (F-041) can show it.

### Edge behaviour, under `next`

| Case | What happens |
|---|---|
| The PR of T-001 is closed during the wait | T-001 is blocked: named, then T-002 is built |
| T-001 is blocked, then T-002 ends on an unknown verb | `toy is halted`, exit 1 with the reason of T-002. T-001 was named before |
| T-001 is blocked and T-002 capped | `waiting`, both reasons, and the order for each. Nothing is started |
| Only T-001 is left, blocked, with no dependent | `toy is waiting: T-001 is blocked: …` |
| `start` typed again, nothing ready | The state is printed again, exit 0: this `start` built nothing (R-155) |
| `start` typed again, T-004 newly accepted | T-001 is named, T-004 is built |
| `skip T-001` while T-002 builds | T-001 is named no more. Exit 0 if nothing else is blocked |
| `retry T-001` while T-002 builds | Refused before its line, as today: `toy-T-002-2 has not ended: craftory start goes on with it` |
| `pause` while T-002 builds | T-002 ends, `toy is paused`, exit 1 with the reason of T-001. `retry T-001` then ends the pause |
| `pause --now` on T-001, then `start` | T-001 is blocked by the cut: named, then T-002 is built |
| `accept T-001` while T-002 builds, its run open | After T-002, `start` ends: `the run of T-001 is still open: craftory retry T-001 continues it` (R-164) |
| An item needs an approval of its estimate | `start` ends `waiting`, as today. Exit 1 when it built an item that is still blocked |
| T-001, retried by its owner, is blocked again | It is named and the loop goes on. Exit as for an adopted run (R-155) |
| A discard of T-001 whose cleanup failed | T-001 is blocked (D-9): the others are built |
| `start T-003`, whose dependency is blocked | It is built: a named item is taken as it is (R-086) |

Known costs of `next`. No line of craftory states them:

- One cause can block each item in turn, such as a push that is always refused. Each run costs up to its item cap.
- A run retried late goes on from its old branch point. What craft does then with a conflict was not measured.

### Tried

A throwaway copy holds this code. It passes the type check, and the lint but for the tests. The probes ran on real git
repositories with the stub `claude` and the stub `gh`.

| Case | Seen |
|---|---|
| `next`: T-001 blocked, T-002 and T-004 merged | Prompts T-001, T-002, T-004, never T-003. The output above. One `state` line, `stalled` |
| `ask`, the same | Prompt T-001 alone, `waiting`, the error of T-001 |
| Each row of the edge table. The closed PR was one of a `FINISHED` run, not of a wait | As the row says |
| `next`, a spend that cannot be read | T-001 is blocked with no status, then T-002 and T-004 are built |
| `next`, a live session over its cap | `T-001 is capped`, `waiting`, nothing more launched |
| `blocked` in the journal, a bare `start` under `ask`, then under `next` | Nothing; then T-002 and T-004 |
| The whole existing suite, 2,229 tests | 34 fail, all on the text of the usage, of an unknown entry or of `policy`. None on the loop: R8 |

## Decision candidates

| # | Choice | Alternatives (≤3) | Recommendation | Why |
|---|---|---|---|---|
| C1 | Where `on-blocked` is set | (a) An entry of `craftory policy` and of `init --policy`, a field of the project record · (b) An option of `start` · (c) A key of craft's manifest in the repository | (a) | It is where the caps and the estimates are. (b) must be typed at each `start`, and a `retry`, which becomes a `start`, would lose it. (c) can be changed by a session. Trade-off: source-of-a-project-setting -> project-record. Basis: PRECEDENT(R-235, R-246), R-190 |
| C2 | Who may change it | (a) The owner; `ask` to `next` asks for the yes, `next` to `ask` does not · (b) No yes in either direction · (c) A yes in both | (a) | `next` builds items that `ask` holds back until an order, so it widens what is built, and ORD-5 asks for the yes. (b) lets a script widen it. (c) asks for a change that only narrows. Trade-off: policy-that-widens-what-is-built -> asks. Basis: PRD(ORD-5), PRECEDENT(R-250), R-222 |
| C3 | When a change takes effect | (a) At the next `start` · (b) At the next item of a `start` already running | (a) | The approvals, the caps and the estimates of one `start` come from one record, read once. (b) reads the registry again in the loop. `craftory pause`, then `start`, gives it sooner. Trade-off: change-during-a-start -> next-start. Basis: PRECEDENT(R-194), DOCTRINE(D-1) |
| C4 | What `start` does under `next` when every open item depends on the blocked one | (a) It ends `stalled`, with the blocked item and each dependency in the reason; with no open item left, `waiting` on the blocked one · (b) `waiting` in both cases · (c) It stays alive and looks again until an order comes | (a) | SCH-4: "open items remain and none can run: a dependency is blocked" is `stalled`. It is what the code does today. `done` would be false for a blocked item left alone. (c) adds a wait, and `retry` needs that `start` has ended. Trade-off: two-causes-at-once -> stalled-first. Basis: PRD(SCH-4), PRECEDENT(R-115) |
| C5 | The exit code when a blocked item was left behind | (a) 1 when an item that this `start` built is still blocked at the end · (b) The last item built decides, as the code does today · (c) 0 | (a) | With (b), T-001 blocked then T-002 done exits 0, and T-002 done then T-001 blocked exits 1: the order of the backlog decides. (c) hides the block from a script. (a) is one list of ids, and an order given meanwhile is respected. Trade-off: exit-after-a-blocked-item -> throws-at-the-end. Basis: R-067, R-121, R-155 |
| C6 | How a blocked item left behind is told | (a) One line per blocked item before each launch that follows, bare `start` included, with the commands that work then · (b) Once per `start` · (c) A new event or a sixth state in the journal | (a) | It needs the owner, so D-6 has it always printed. An item takes many minutes: the line is not noise. (b) needs a memory in the loop. (c) repeats the `blocked` line, and the five states are for a project that does not build. Trade-off: showing-an-item-left-behind -> printed-each-item. Basis: DOCTRINE(D-6), PRECEDENT(R-269), R-113 |
| C7 | A capped item under `next` | (a) It is not a blocked item: it holds the project under both settings · (b) It is passed over as a blocked one · (c) A second setting `on-capped` | (a) | The PRD ranks it. BUD-3: craftory "marks the item `capped` and waits for the owner's order". SCH-4 ties only the blocked item to `on-blocked`. A cap is a stop on money: (b) spends more just after one. (c) is a setting for a case nobody asked for. Trade-off: capped-item-under-next -> holds-the-project. Basis: PRD(BUD-3, SCH-4, SCH-5), DOCTRINE(D-1) |
| C8 | Which blocked items `next` passes over | (a) All, whatever the cause and whichever `start` saw it · (b) Only a status `BLOCKED`, not a closed PR, a cut or a malformed line · (c) All, but `start` ends after a number of blocks in a row | (a) | They share one standing, and SCH-5 says "the blocked one". (b) adds a cause to the journal line. (c) guards against one cause that blocks item after item, which was not seen; the item caps bound it. Trade-off: cause-of-a-block -> all-alike. Basis: PRD(SCH-5), R-117, R-119, DOCTRINE(D-1) |
| C9 | `policy` with `on-blocked` never set | (a) Prints `on-blocked=ask` · (b) Prints nothing, as for the caps and the estimates | (a) | It has a default, as an approval has, and the owner sees which behaviour holds. A cap has no default to show. Trade-off: record-that-lacks-an-approval -> default. Basis: PRECEDENT(R-187), R-189 |

PRD line to amend: SCH-4, `waiting`: "a blocked item under `on-blocked: ask`, or one that is all that is left under `next`".

## Test strategy

Vitest, Given/When/Then, `sut`, fake timers, the existing stubs, no live session. The gate is the type check, the lint and
the tests. The first red test: under `next`, T-001 blocked, then T-002 is launched.

| File | What it proves |
|---|---|
| `test/on-blocked.test.ts`, new | The entry: `ask`, `next`, two entries, none, another value, an empty one. The default. The widening: the four pairs, and a record with none |
| `test/project-state.test.ts` | `restingState` takes the setting. Under `next`: a blocked item and a ready one: undefined; a capped one too: `waiting` with both; a blocked one alone: `waiting`; dependents only: `stalled`; halted, paused, a PR to merge: as today. The present cases run under `ask`. `tellPassedOver`: two blocked items, two lines, no `state` event. `isPassedOver`: `ask`, `next`, a capped, a halted and a skipped item |
| `test/loop.test.ts` | The backlog of its `ITEMS`, where T-003 depends on T-001. `next`: the prompts are T-001 then T-002, never T-003; the printed lines; `stalled`; the throw at the end. `ask`: T-001 alone, then a bare `start` launches nothing, and T-002 only after `skip T-001`. A closed PR. A halt after a block. `skip T-001` while T-002 builds: no throw. `pause` while T-002 builds: no later launch, and the throw. A bare `start` on a blocked item |
| `test/item-cap.test.ts` | `next` and a session over its cap: nothing more is launched |
| `test/item-cap.test.ts` | `next` and a spend that cannot be read: the item is blocked with no status, and the next one is launched |
| `test/estimate.test.ts` | `next`, a block, then an estimate to approve: `waiting`, and the throw of the blocked item |
| `test/cli.test.ts` | `policy on-blocked=next`: the yes, its three refusals, the record, the event, the printed entry. `next` to `ask` with no terminal. `init` with it, and an `init` that widens. A bad value with a wider entry before it: no question, no change. The launched prompt holds none |

Existing tests that change, counted on the prototype: 24 in `test/cli.test.ts` (19 on the usage, 5 on what `policy` prints or
journals), 10 in `test/approvals.test.ts` (one message). The calls of `restingState` in `test/project-state.test.ts` gain
`'ask'`.

Helpers: `openScene`, `answerAs('blocked')`, `toEnd` and `nextPolls` in `test/scene.ts`; `endSession` and `finish` in
`test/loop.test.ts`; `recordSpend` in `test/spend.ts`; `terminal` and `answered` in `test/cli.test.ts`. `openScene` takes
a backlog with dependencies as its third argument. No new stub mode.

Mutation runs on the changed lines, one `--mutate` with all the ranges, never `src/processes.ts`.

## Out of scope

- The `status` view, which lists the blocked items: F-040.
- A message to the phone: craftory sends none (ASK-6).
- A limit on the number of blocks in a row, and a setting for a capped item: not seen (D-1).
- A `retry` queued while another item builds: it is refused today, and `pause` or the end of `start` gives the way.
- A live run of `next`: F-041.

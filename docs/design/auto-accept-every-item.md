# Design — auto-accept-every-item

> Brief: F-050 (BKL-4, ORD-5). A project holds `accept=ask`, the default, or `accept=always`. Under `always`, an unticked
> item with no order in the scope ledger is accepted, not proposed. On a registered project, going to `always`
> needs the yes of the owner.
> Status: self-reviewed ×3, settled by R-338 to R-344 (C3: the owner chose (b), against the recommendation: R-340, D-10)

## Context

- **What exists.** `standingOf` in `src/scope.ts` gives `proposed` to an item with no order. `openItems` keeps the
  accepted ones, and `start` builds only those. The owner types one `craftory accept <item>` for each item.
- **What is missing.** A setting of the project that accepts the items with no order.
- **The pattern.** `on-blocked=ask|next`: `src/on-blocked.ts`, `docs/design/on-blocked-ask-or-next.md`. An entry of
  `policy` and of `init --policy`, a field of the record, a yes to widen a registered project. The first
  `init` of a path asks for none.
- **Owner's ruling (2026-12-30).** The owner accepts a project as a whole, against the remedy of P4, for that project
  only. The caps, `park` and `pause` bound it.
- **Rulings kept.** R-002, R-016, R-083, R-086, R-087, R-091, R-115, R-120, R-189, R-190, R-194, R-221, R-222, R-224,
  R-226, R-249, R-251, R-286, R-287, R-298.
- **Ruling narrowed, by the brief.** It holds as written under `ask`.

| Ruling | Under `always` |
|---|---|
| R-081, an item with no order is proposed | An unticked item of the backlog with no order is accepted. The last order still wins (R-338) |

- **Lessons.** 001: no new wait. `confirmChanges` already looks again after the yes. 003: an id goes from the backlog to
  the prompt with no `accept` typed. `ITEM` in `src/backlog.ts` reads `\w[\w-]*`, the same word as `PROMPT_WORD`. 008: an
  unknown value reads as `ask`. 009: `status` and `start` read the same function.

## Requirements

1. R1. A project holds `accept`: `ask` or `always`. A record with none, or with another value, is `ask`.
2. R2. `craftory policy accept=always` and `init --policy accept=always` set it. `craftory policy` prints it.
3. R3. On a registered path, `ask` to `always` needs the yes of the owner at a terminal, by `policy` or by `init`. Without
   it nothing changes, and the error says why. `always` to `ask` needs none. The first `init` of a path takes
   `accept=always` from its flag and asks nothing.
4. R4. Under `always`, each unticked item with no order is open: it is elected, built and counted as `open`.
5. R5. Under `always`, an id that appears during an item is built after it, with no `accept`.
6. R6. Under `always`, a parked or skipped item is not built. A blocked, capped, halted or awaiting-merge item holds the
   project as today.
7. R7. Under `always`, an estimate to approve still waits for the `accept` of its item.
8. R8. Under `always`, a project whose items are all built ends `done`, not `waiting`.
9. R9. Under `ask`, what `start` launches, journals, prints and returns does not change.

## Design

The text follows the ruling on each candidate.

```
an unticked item of the backlog ─► its last order or outcome in the journal
                                     │
  park, skip ────────────────────────┼─► parked, skipped            not built, as today
  blocked, capped, halted, … ────────┼─► that standing              as today
  accept, discard ───────────────────┼─► accepted                   open, as today
  none ──── accept=ask ──────────────┼─► proposed                   not built, as today
            accept=always ───────────┴─► accepted                   open                    NEW

open and its dependencies ticked ─► estimate to approve? ─ yes ─► waits for `craftory accept <item>`   as today
                                                         └ no ──► built
```

Example, output of the prototype. The lines of the estimates are left out.

```
$ craftory start                                                   accept=ask, T-001 and T-002, no order
toy is waiting: not accepted yet: T-001, T-002
  ends with: craftory accept or park <item>

$ craftory policy accept=always                                    no terminal
Error: nothing changed: approve accept=always in toy needs your yes at a terminal

$ craftory policy accept=always                                    at a terminal
approve accept=always in toy? [y/N] y
…
accept=always
…
applies from the next craftory start

$ craftory start                                                   T-001 is built, then T-002, both merged
toy is done: every accepted item is done or skipped
  ends with: a new item, accepted
```

The other way to set it is the first `init` of the path. It asks for no yes to this setting, with a terminal or with none:

```
$ craftory init … --policy accept=always                           no record at this path: registered
$ craftory init … --policy accept=always                           a record at this path holds ask, no terminal
Error: nothing changed: approve accept=always in toy needs your yes at a terminal
```

### The setting: `src/auto-accept.ts`, new

A copy of the shape of `src/on-blocked.ts`, 38 lines.

```ts
export type AutoAccept = 'ask' | 'always';
type Setting = Pick<Project, 'autoAccept'>;

export const isAutoAcceptEntry = (entry: string): boolean => …            // starts with `accept=`
export const autoAcceptFrom = (entries: readonly string[]): Setting => …  // the last one wins, {} with none
export const autoAcceptOf = ({ autoAccept }: Setting): AutoAccept => (autoAccept === 'always' ? 'always' : 'ask');
export const autoAcceptEntryOf = (setting: Setting): string => …          // `accept=ask`
export const widenedAutoAccept = (before: Setting, after: Setting): readonly string[] => …
```

- Another value throws `not ask or always: accept=never`, before any question and any line.
- **The name.** `accept` is no policy action of craft 4.3.1: its actions are `isolate`, `commit`, `push`, `propose`,
  `integrate`, `teardown`, `external-send` and `backlog-write`. `ENTRY` in `src/approvals.ts` refuses it today. The entry
  goes to its own reader, so it never reaches the approvals or the prompt.
- The word `accept` with no `=` is still refused as an unknown entry. The text of that refusal names `accept=ask or always`.

### Where the setting is read: `Scope`

`Scope` is what the scheduler, the states and `status` already share. It gains the setting. Two places build a `Scope`.

```ts
// src/scheduler.ts
export type Scope = { …; readonly autoAccept: AutoAccept };   // required: a builder that forgets it does not compile

// src/scope.ts
// today: openItems(events, path, items)
export const standingIn = ({ events, path, autoAccept }: Scope, id: string): Standing => {
  const standing = standingOf(events, path, id);
  return standing === 'proposed' && autoAccept === 'always' ? 'accepted' : standing;
};
export const openItems = (scope: Scope): readonly Item[] => …   // not ticked, and standingIn is 'accepted'
```

`src/scope.ts` takes the type `Scope` by an `import type`, as `src/on-blocked.ts` and `src/registry.ts` do between them.

| Symbol, line today | Change |
|---|---|
| `src/scheduler.ts`: `Scope` (7), `judge` (33), `firstReady` (47) | The field. Both call `openItems(scope)` |
| `src/scope.ts`: `openItems` (80) | Takes the scope. `standingIn`, new, before it. `standingOf` (39) does not change |
| `src/project-state.ts`: `unmetReason` (111), `stalledState` (118), `proposedIds` (156) | `standingIn` or `openItems(scope)` |
| `src/status-view.ts`: `estimateLines` (293), `countsLine` (307) | `openItems(scope)`, `standingIn` |
| `src/status-view.ts`: `readAll` (321); `src/start.ts`: `freshScope` (543) | `autoAccept: autoAcceptOf(project)` |

Four calls of `standingOf` stay: `isPassedOver`, `isDoneAndHalted`, `awaitedMerge` and `src/retry.ts`:53. None of them looks for `proposed`.

What follows, with no more code:

- **Election.** `judge` finds the elected item among the open ones. An election of a new id is taken.
- **State.** `proposedIds` is empty, so `restingState` falls to `DONE` when nothing is open.
- **Status.** The `proposed:` line goes away. The last line counts these items as `open`.
- **An id that appears.** `buildFrom` calls `freshScope` after each item (BKL-5). The new id has no order: it is open.

### The estimate still waits

`offerOf` (`src/estimate.ts`:161) decides. It reads the journal, not the scope. An item is approved when an `accept` line
comes after its `estimate` line: `pendingEstimate` (47). `always` writes no `accept` line, so nothing approves an estimate.
`start` ends `waiting`, and `craftory accept T-001` then `craftory start` builds it. Seen on the prototype.

### `src/cli.ts`, `src/registry.ts`, `src/journal.ts`

| Symbol, line today | Change |
|---|---|
| `USAGE` (81) | `accept=ask\|always` after `on-blocked=ask\|next`, in `init --policy` and in `policy` |
| `Settings` (124), `SettledProject` (128) | The field `autoAccept`, set in the second one |
| `isApprovalEntry` (135), `settingsFrom` (141) | The entry goes to `autoAcceptFrom` |
| `wideningOf` (221) | `widenedAutoAccept(before, after)`, last |
| `changesOf` (238) | No change. With no record at the path it does not call `wideningOf`, so a first `init` asks nothing for the setting (C3) |
| `writePolicy` (393), `settledBy` (408) | The event holds it; `given.autoAccept ?? autoAcceptOf(project)` |
| `runPolicy` (431) | Prints `autoAcceptEntryOf(project)` after `on-blocked`, the default too |
| `Project` in `src/registry.ts` (8) | `autoAccept?: AutoAccept`, for the records written before it |
| The `policy` event in `src/journal.ts` (165) | `autoAccept: AutoAccept`, always written (R-190) |
| `approvalFrom` in `src/approvals.ts` (31) | The refusal of an unknown entry names it |

- One question holds every change: `approve on-blocked=next and accept=always in toy? [y/N]`.
- A second `init` with no `accept` entry writes the record whole, so it goes back to `ask`. It narrows, and asks nothing.
- A `start` that runs keeps the value it was given. `craftory pause` is the way to stop it sooner.
- Inside a session the guard denies `craftory policy` and `craftory init`, as every order.

### Edge behaviour, under `always`

| Case | What happens |
|---|---|
| `park T-002` while T-001 builds | T-002 is not built |
| `accept T-002` after a `park` | It is open again, as today |
| T-001 is blocked | As `on-blocked` says. `always` accepts no item that has a standing |
| T-001 is done and its line is not ticked | Not built again: its standing is `done` (R-096) |
| All that is left depends on a parked item | `toy is stalled: T-003 depends on T-001 (parked)` |
| A dependency with no order | `(accepted)` in place of `(proposed)`. An id that the backlog does not hold reads the same: `craftory backlog lint` names it |
| Back to `accept=ask` | The items with no order and not built yet are proposed again (C4) |
| Back to `accept=ask`, a run of an item with no order still open | The next `start` adopts it: that reads the run, not the standing |
| A record that holds `ALWAYS`, typed by hand | `ask` |
| The first `init` of a path with `accept=always`, with a terminal or with none | Registered with it. No question names it (R-340) |
| The same, with a name that belongs to another path | It asks as today, to replace that record (R-226). The question does not name `accept=always` |
| A second `init` with `accept=always`, on a record that holds it | It asks nothing |

Known costs of `always`. No line of craftory states them (C6):

- `start` does not read the `engine` of an item (until M9). A `plain` item and a milestone line are launched as craft
  runs, unless the owner parks them. On this repository: PB5 and M6 to M12.
- An item that a run files in the backlog is built once it is on the default branch, and nobody read it before.
- With `estimate-approval=never`, the default, only the item cap bounds each item. There is no cap for the whole project.

### Tried

A throwaway copy holds this code: 76 lines in and 39 out in 9 files, and the new file. `src` passes the type check and the
lint. The probes ran in the test files of the repository, with their stubs and their throwaway homes. The rows on `start`
were seen on a first copy, written before R-340. The rows on `policy` and `init`, and the whole suite, ran on the code of
this document.

| Case | Seen |
|---|---|
| `ask`, two items with no order | No launch, `waiting: not accepted yet: T-001, T-002` |
| `always`, the same | T-001 then T-002 launched, one `state` line, `done`, no `accept` line |
| `always`, T-001 parked and T-002 skipped | No launch |
| `always`, T-010 published while T-001 builds, and elected | T-001, T-010, T-002 |
| `always`, `park T-002` while T-001 builds | T-001 alone |
| `always`, `estimate-approval=always`, two `start`, then `accept T-001` | No launch, `waiting` twice; then T-001 alone, and T-002 waits |
| A record that holds `ALWAYS` | No launch |
| `policy accept=always`: no terminal; `y` | The refusal and the same record; the record, the event and the printed entry |
| A first `init` with it: no terminal; a terminal | Registered with it twice, no question |
| The same, with a name that belongs to another path: no terminal; `n`; `y` | Refused twice, the same record; then registered with it. The question names the replaced record only |
| An `init` on a registered path with it: no terminal; `n`; `y` | Refused twice, the same record; then registered with it |
| An `init` on a path set to `always`, no terminal: with it; without it | No question; `always`, then no setting in the record |
| The whole existing suite, 2,578 tests, before any test was changed | 38 fail: 37 on the text of the usage, of an unknown entry or of `policy`, one on the parameters of `openItems`. None on the loop: R9 |

## Decision candidates

| # | Choice | Alternatives (≤3) | Recommendation | Why |
|---|---|---|---|---|
| C1 | Where the setting makes an item open | (a) A field of `Scope`, read by one function, `standingIn` · (b) A parameter beside `scope`, as `on-blocked` has · (c) `start` writes an `accept` line for each item with no order | (a) | (b) adds a parameter to most functions that take a scope, and one that forgets it shows another answer than `start`. (c) approves an estimate that is pending, since an `accept` line does; `status`, which only reads, would still show the items as proposed; and the journal would hold orders nobody gave. Level: mechanics. Trade-off: item-with-no-order-under-always -> read-through-the-scope. Basis: DOCTRINE(D-1), R-010, R-249, docs/lessons/009. Settled: R-338 |
| C2 | How the record and the journal hold it | (a) A field of its own, `autoAccept`, in the record and on the `policy` event · (b) The key `accept` in the approvals map | (a) | The approvals are the actions of craft and go to the prompt as flags: `accept` is none of them. Level: contract. Trade-off: source-of-auto-accept -> project-record. Basis: PRECEDENT(R-286, R-315), R-190. Settled: R-339 |
| C3 | A first `init` of a path with `accept=always` | (a) It asks for the same yes, and is refused with no terminal: nothing is registered · (b) As for every setting today: the flag is enough, and nothing is asked | (a). The owner chose (b) | For (a): the brief says that `always` takes effect only once the owner confirms it at a terminal, and that without it nothing changes. It names no exception. With (b), one command in a script opens a whole backlog. (a) costs about 10 lines, and at a terminal one more question. Against (a): R-224, "the first init of a path does not change", and R-186, no terminal asks nothing. The ruling: a first `init` has no record to widen, and the yes guards a registered project (D-10). Level: story. Trade-off: first-init-that-accepts-every-item -> flag-is-enough. Settled: R-340, against the recommendation |
| C4 | Back to `accept=ask` | (a) The items with no order that are not built are proposed again · (b) They stay accepted | (a) | It follows from C1: nothing was written. The setting is about items with no order, and `ask` proposes them. (b) needs the lines that C1 refuses. Level: story. Trade-off: items-after-a-narrowed-accept -> proposed-again. Basis: BRIEF(under `ask` an item with no order is proposed), R-081. Settled: R-341 |
| C5 | When a change takes effect, and what `policy` prints with none set | (a) At the next `start`; `accept=ask` · (b) At the next item of a running `start`; nothing | (a) | The settings of one `start` come from one record, read once. A setting with a default is shown. Level: contract. Trade-off: change-during-a-start -> next-start. Basis: PRECEDENT(R-288, R-294, R-319, R-321). Settled: R-342 |
| C6 | Where the known costs are told | (a) In this document, and the `Known` line of the backlog · (b) A line printed by `policy` and `init`, as for the limits of the guard and of the caps | (a) | The printed limits say what a protection does not catch. Here the owner chose the cost, and the question, when there is one, names the setting. The `engine` one ends with M9. Level: story. Trade-off: known-cost-of-a-setting -> in-the-design. Basis: PATTERN(docs/design/on-blocked-ask-or-next.md), DOCTRINE(D-1). Settled: R-343 |
| C7 | The text of the state `done` under `always` | (a) No change: `ends with: a new item, accepted` · (b) `a new item` | (a) | It stays true: a new item is accepted by the setting. (b) gives the state a second text and `DONE` a parameter. Level: contract. Trade-off: text-of-done-under-always -> unchanged. Basis: DOCTRINE(D-1). Settled: R-344 |

PRD lines to amend:

- BKL-4: "An item with no order is proposed; in a project set to `accept=always` it is accepted."
- BKL-5: "`craftory status` lists the proposed items" holds under `accept=ask`.

ORD-5 does not change. It already names `policy`, and the first `init` of a path asks for no yes (D-10).

## Test strategy

Vitest, Given/When/Then, `sut`, fake timers, the existing stubs, no live session. The gate is the type check, the lint and
the tests. The first red test: under `always`, a backlog of two items with no order is built, and the project ends `done`.

| File | What it proves |
|---|---|
| `test/auto-accept.test.ts`, new | As `test/on-blocked.test.ts`. The entry: `ask`, `always`, two entries, none, `never`, an empty value. The default. The widening: the four pairs, and a record with none. A property on `autoAcceptOf`: `always` for exactly `always` |
| `test/scope.test.ts` | `openItems` on its backlog of every standing, under `ask` then `always`: only T-004, in no order, is added. `standingIn` on each standing |
| `test/scheduler.test.ts` | Under `always`: the first ready item with no order; an election of it is journaled with the item; one of a parked item is ignored |
| `test/project-state.test.ts` | Under `always`: `done` with nothing open, never `not accepted yet`; `stalled` with `(accepted)` and `(parked)` |
| `test/loop.test.ts` | R4 to R6, R8, the evidence: two items with no order under `ask` and under `always`; a parked one; T-010 published while T-001 builds, with and with no election; `park` while T-001 builds; a record with an unknown value |
| `test/estimate.test.ts` | R7: `always` with `estimate-approval=always`: no launch, twice; then `accept`, and only that item is launched |
| `test/status-view.test.ts` | Under `always`: no `proposed:` line, the count of `open`, the next item, a pending estimate of an item with no order |
| `test/cli.test.ts` | `policy accept=always`: the yes, its three refusals (`NOT_YES`), the record, the event, the printed entry. `always` to `ask` with no terminal. `policy push=always` keeps it. An `init` on a registered path with it: the three refusals and the yes; without it, the record holds none. A first `init` with it (C3): with no terminal it registers it and asks nothing, and with a terminal no question names it. A bad value after a wider entry: no question, no change. The launched prompt holds none |

Existing tests that change, counted on the prototype:

- 27 in `test/cli.test.ts`: 20 on the usage, 7 on what `policy` prints or journals.
- 10 in `test/approvals.test.ts`: one message.
- 1 in `test/scope.test.ts`: the parameter of `openItems`.
- The literals of `Scope` gain `autoAccept: 'ask'`: `test/scheduler.test.ts`:34, `test/backlog-record.test.ts`:29, and six in
  `test/project-state.test.ts`. The type check names each one.

Helpers and traps:

- `test/loop.test.ts`: `goingOn` is the pattern for a run with another setting. `publish` and `publishNew` change the
  default branch during an item. `finish`, `endSession`, `launched` and `writeElection` drive a run. `NEW_ITEM` is T-010.
- Its `beforeEach` accepts the three items. A test on items with no order needs a journal without these lines.
- `prompts()` reads the file of the calls of `claude`. With no call at all the file is missing and it throws: check that
  the journal holds no `launch` line.
- `test/cli.test.ts`: `terminal`, `answered`, `confirmed`, `INIT`, `UNCHANGED`, `AS_BEFORE`, `NOT_YES`. With `INIT` alone, a
  terminal gets the questions on the missing approvals first: `AS_BEFORE` answers them.

No new stub mode. Mutation runs on the changed lines, one `--mutate` with all the ranges.

## Out of scope

- An end date for the setting, and several ids on one `accept`: the brief leaves them out.
- Reading the `engine` of an item: M9.
- A cap for the whole project: not asked. The item cap, `park` and `pause` bound it.
- A live run under `always`: the evidence is tests against the stub.

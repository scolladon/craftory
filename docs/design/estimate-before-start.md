# Design — estimate-before-start

> Brief: F-029 (BUD-4). Before an item starts, craftory records an estimate and a cap, and shows the past error of its estimates.
> A policy says when the owner approves the estimate first: always, from a threshold, never.
> Status: self-reviewed ×2

## Context

- **What exists.** `spendOf(home, path, isWanted)` in `src/meter.ts` gives one row per session. `itemBudget` in `src/budget.ts` gives the spend and the cap of an item.
  `src/caps.ts` holds `item-cap` and `system-cap`, in the `caps` field of the project record. `Item.size` in `src/backlog.ts` is any text, or nothing: only the lint reads `SIZES`.
- **What is missing.** Nothing says what an item will spend. The owner accepts an item with no figure in front of him.
- **Where an item starts.** `buildFrom` in `src/start.ts` is the only caller of `launchCraft`. The elected item, the named item and the item of a fresh retry all go through it.
- **Rulings kept.** R-083 (`accept` fetches nothing), R-113 (a field no code reads is left out), R-116 (start ends when the owner must decide), R-190 and R-194 (`policy`), R-221 to R-224 (the yes),
  R-228 (unknown is not zero), R-235 to R-238 (the caps), R-242.
- **Lessons used.** 001: after a yes, compute again what was asked. 002: a refusal names a command that works.
- **A sentence that does not hold.** `caps-stop-raise-resume.md` says that this item "will replace the base cap of an item". It does not (C1): R-237 came after that sentence and rules the cap.

## Requirements

1. R1. With finished items of its size, the estimate of an item is the median of their spend. Three finished items: the one in the middle.
2. R2. With none, it is the default of its size in the project record. With no default, there is no estimate, and that is said. It is never zero.
3. R3. The estimate is shown with the cap and with the past error of estimates, before the launch.
4. R4. Under `always`, no item starts before the owner approved its estimate, elected or named. Under a threshold, the same from that figure on, and when there is no estimate.
5. R5. An approval needs a yes at a terminal. A session cannot give it.
6. R6. No cap changes. A raise still holds.
7. R7. An item launched before this change goes on, with no estimate asked.

## Design

```
 start [T-007] ─► T-007 elected or named ─► was it launched before? ──yes──► build, as today
                                              │ no
                          its last estimate line has an accept after it? ──yes──► build
                                              │ no
        median of the finished items of size S, else estimate-S, else none
                                              │
                     estimate line { T-007, tokens 6927507, cap 20000000 }
                                              │
                         estimate-approval: must the owner approve?
                            │ no                          │ yes
             printed, then the launch        "toy is waiting: T-007 has an estimate to approve: …", exit 0
                                                          │
                                 craftory accept T-007 ─► one question with both figures ─► y ─► accept line
                                                          │
                                                craftory start T-007 ─► build
```

### An example

The three finished items of the toy project, read from its real transcripts. All have size S.

| Item | Spent |
|---|---|
| T-004 | 6927507 |
| T-005 | 8246744 |
| T-006 | 6511063 |

The next ones are made up, to show the past error.

| Item, size S | Estimate | Spent after | Error | Shown before its start |
|---|---|---|---|---|
| T-007 | 6927507, median of 3 | 9000000 | 30 % | `no past error yet` |
| T-008 | 7587126, median of 4 | 6900000 | 9 % | `past error 30 % (items: 1, worst 30 %)` |
| T-009 | 6927507, median of 5 | | | `past error 20 % (items: 2, worst 30 %)` |

```
T-009: estimate 6927507 tokens (median of size S, finished items: 5); cap 20000000 tokens; past error 20 % (items: 2, worst 30 %)
```

### The settings (C2, C6)

`projects.json` gets one optional field, beside `caps`. A record of today has none.

```ts
// src/backlog.ts
export const SIZES = ['S', 'M', 'L'] as const;
export type Size = (typeof SIZES)[number];
export const isSize = (text: string | undefined): text is Size

// src/estimate-settings.ts, new
export type Approval = 'always' | 'never' | number;                     // a number: from that many tokens on
export type EstimateSettings = Readonly<Partial<Record<Size, number>>> & { readonly approval?: Approval };

isEstimateEntry(entry: string): boolean                                 // starts with estimate-
estimatesFrom(entries: readonly string[]): EstimateSettings             // throws on estimate-XL=5, estimate-M=20M, estimate-approval=maybe
estimateEntriesOf(settings?: EstimateSettings): readonly string[]       // S, M, L, approval: each one set
needsApproval(settings: EstimateSettings | undefined, tokens: number | undefined): boolean
widenedEstimates(before?: EstimateSettings, after?: EstimateSettings): readonly string[]

// src/registry.ts
export type Project = { …; readonly estimates?: EstimateSettings };
```

| Entry of `policy`, and of the `--policy` flag of `init` | Meaning |
|---|---|
| `estimate-S=8000000`, `estimate-M=…`, `estimate-L=…` | The default of a size. `tokensFrom` of `src/caps.ts` reads it |
| `estimate-approval=always` | Each estimate is approved first |
| `estimate-approval=10000000` | An estimate of 10000000 or more is approved first, and an item with no estimate too |
| `estimate-approval=never`, or none set | No approval. The estimate is still recorded and shown |

`needsApproval`: `never` or unset gives false. `always` gives true. A number gives true with no tokens, else `tokens >= threshold`, as a cap is reached at its figure.
Any other value, written by hand in `projects.json`, counts as `always`: only `never` or no value means no approval.

What asks for a yes, compared on the complete settings, in the one question of `confirmChanges`:

| Change | Yes? |
|---|---|
| `always` to a number, a number to a higher one, any of them to `never` | Asked |
| The other way | Not asked (R-222) |
| A default that takes its size out of the approval, under a threshold: `estimate-M` from 30000000, or none, to 5000000, under 10000000 | Asked. Else a lower default passes the threshold with no yes |
| Any other default | Not asked: it changes a figure, and nothing that is built |
| A second `init` that leaves `estimate-approval` out | Compared as `never`: asked when it was `always` or a number (R-224) |

`settingsFrom` splits the entries in three. `wideningOf` adds `widenedEstimates`. `settledBy` merges the field as it does `caps`. `writePolicy` puts the resulting `estimates` on the `policy` line.
`runPolicy` prints the entries that are set, after the caps. The message of a bad entry and `USAGE` name the new ones.
`flagsOf` reads `policy` only: no estimate reaches craft.

### The estimate (C2, C3)

```ts
// src/estimate.ts, new
export type Offer = {
  readonly line: Extract<Transition, { readonly kind: 'estimate' }>;
  readonly shown: string;
  readonly needsApproval: boolean;
};
type Finished = { readonly size: Size | undefined; readonly spent: number; readonly estimated: number | undefined };

medianOf(values: readonly number[]): number | undefined
offerOf(home, project: Project, items: readonly Item[], item: string): Offer | undefined   // a query
recordOffer(home, project: Project, offer: Offer): void                                     // a command
pendingEstimate(events, path, item): Extract<JournalEvent, { readonly kind: 'estimate' }> | undefined
```

- **Finished** is an item of the backlog that has a `done` line in the journal of this project. Its size is the one the default branch holds now.
- **Its spend** is the sum of all its `launch` rows, those before a fresh retry too, and never its cleanups. It is what its cap covers (R-238).
- **One unknown row, or no row, and the item leaves the median.** A part of a spend is not a spend. It leaves the past error too.
- **The median** of an even number is the mean of the two in the middle, rounded: tokens are whole. One or two finished items are enough: the default is for none.
- `spendOf` is called once, for the `launch` rows of the finished items.

| The item | Estimate | Shown |
|---|---|---|
| Size S, 3 finished with a known spend | Their median | `estimate 6927507 tokens (median of size S, finished items: 3)` |
| Size M, none finished, `estimate-M` set | The default | `estimate 12000000 tokens (default of size M)` |
| Size M, none finished, no default | None | `no estimate: no finished item of size M, craftory policy estimate-M=<tokens> sets a default` |
| No size, a size such as `XL`, or an id that is not in the backlog | None | `no estimate: its size in the backlog is not S, M or L` |

An item with no estimate still has its cap. It starts, unless the policy asks for an approval.

### The past error (C4)

For each finished item, of any size, with a known spend and an estimate: `|spent − estimate| / estimate`, in whole percents. Its estimate is its last `estimate` line, when that line has tokens.
None is written after its first launch, so it is the one it started with. Each error is rounded first. Shown: the median of these errors, by `medianOf`, the number of items, and the worst.
With none: `no past error yet`. The items finished before this change have no estimate line: they count in the median of the spend, not in the error.

### The journal

```ts
| { kind: 'estimate'; path: string; item: string; tokens?: number; cap: number }      // new. No tokens: there is no estimate
| { kind: 'policy'; …; estimates: EstimateSettings }
```

`recordOffer` writes the line, then prints: `tell` when the approval is needed, else one `console.log`. It writes no line in two cases:

| Case | Why |
|---|---|
| The last `estimate` line of the item has the same tokens and the same cap | A start given twice while the owner thinks repeats nothing |
| No tokens, no approval needed, and no `estimate` line of the item before | The line would say nothing (R-113). It is only printed. After an older line it is written: the last line is the one the item starts with |

`cap` is `capsOf(project).item`: an item that was never launched has no raise. It is what the owner saw when he said yes, and `accept` reads it. **No check of a spend reads it.**
`itemBudget` does not change: the highest of `item-cap` and each raise on a `retry` or `discard` line.

No reader of the journal takes `estimate` for a closing, an outcome or a standing: `CLOSINGS`, `OUTCOMES` and `STANDINGS` are lists of kinds, and it is in none.

### The gate (C5)

```ts
// src/start.ts, in buildFrom, for each item
const offer = offerOf(run.home, run.project, scope.items, item); // reads the transcripts: slow
refuseToLaunch(run, scope, item);                                // reads the spend, then refuseBuilding, refuseHeldBack, refuseSpent, refuseOpen
if (offer !== undefined) recordOffer(run.home, run.project, offer);
if (offer?.needsApproval) return;
```

`offerOf` gives `undefined` in two cases, and reads the journal itself, at that moment:

| Case | Why |
|---|---|
| The item has a `launch` line in this project | It started before. Its estimate covers all its launches, as its cap does |
| An `accept` line of the item comes after its last `estimate` line | It is approved. An `accept` given before there was a figure approves none |

The transcripts take seconds to read when many items are finished, and another start can launch the item in that time.
So each check that refuses a launch comes after the last of these reads. The owner can also give a `pause`, or a `park` or a `skip` of the item. `refuseHeldBack` looks for one in the lines written since the item was picked, and ends the start.
From there to the launch line nothing is slow: no transcript is read, and `claude`, `gh` and `git` are not called.

`buildFrom` needs the items of the backlog, so `start` fetches once before it picks the item:

```ts
await cleanUp(run);
const scope = freshScope(run);                                   // was in buildNext
…
if (named !== undefined) return buildFrom(run, scope, named);
return buildNext(run, scope);
```

The loop gives its own fresh scope to the next turn. A start that names an item now fetches before its launch. With no network it fails there, and no longer after the build.

| The launch | Estimate |
|---|---|
| First one of an item, elected or named | Recorded, and gated |
| `retry` that continues a run | None: the same session goes on, and `buildFrom` is not called |
| `retry --fresh`, or a retry of a closed run | None: the item has a launch line. The discard has its own yes |
| `start T-001` on an item that ran before | None, for the same reason. Its spend still counts to the same cap |
| An open run, launched before this change | Adopted, as today. None |

The state, told by `tell`, journaled once by `isTold`:

```
toy is waiting: T-007 has an estimate to approve: estimate 6927507 tokens (median of size S, finished items: 3); cap 20000000 tokens; no past error yet
  ends with: craftory accept T-007 then craftory start T-007, or craftory skip or park T-007
```

`start` ends there with exit 0, elected or named. It does not pass over the item: the owner decides first (R-116). `start T-008` still builds another one.
The order names the item, because a bare `start` elects: the item may have been named, and another one be the first ready.

### The approval (C5)

There is no new command. `craftory accept T-007` approves the estimate that waits.

```ts
// src/cli.ts, acceptItem
await confirmChanges(invocation, () => [acceptanceOf(home, project, item)]);     // was confirm
```

| `pendingEstimate` | Question |
|---|---|
| The last of the `estimate`, `accept` and `launch` lines of the item is an `estimate` with tokens | `accept T-007 in toy with an estimate of 6927507 tokens and a cap of 20000000? [y/N] ` |
| The same, with no tokens | `accept T-007 in toy with no estimate and a cap of 20000000? [y/N] ` |
| None | `accept T-007 in toy? [y/N] `, as today |

- `accept` still fetches nothing and computes no estimate: it reads the recorded line.
- It writes the line of today and returns. It does not go on to start: it may be typed while another item builds, and a new start would take over (R-150).
- `confirmChanges` computes the question again after the yes. A start that recorded another estimate during the answer makes it refuse, and nothing is written.
- With no terminal, or another answer, nothing changes and the exit is 1.
- In a session, `ORDER` in `src/guard.ts` denies every `craftory` command but `report`. `accept` is one of them, and `test/guard.test.ts` has its case: no change there.

**When the estimate changes.**

| When | What happens |
|---|---|
| Before the approval: an item ended, or a default moved | The next start computes again. Another figure is a new line, to approve |
| After the approval | The approved one holds: it is not computed again. The cap still stops the item |
| The policy moves to `never` while it waits | The next start launches it |
| The policy moves to `always` after the line and before the launch | The next start waits: that line has no accept after it |

### A kill at each step

| Killed | The next `start` |
|---|---|
| Between the `estimate` line and the `state` line | The same figures: no second line. The state is told |
| Between the `estimate` line and the `launch` line | The same figures: no second line. The item is launched |
| Between the `accept` line and the next start | Nothing is lost: the line approves |

### The limits

- The estimate is under the bill, as the cap is: 1.8 % over 21 sessions, 20.8 % on the worst one. Both come from the same reader, so they compare. The line that `init` and `policy` print is now `limit: a cap and an estimate count what the transcripts hold: …`.
- An approved estimate is not a promise. The item can spend up to its cap: the question gives both.
- Claude Code deletes old transcripts, after `cleanupPeriodDays`. The median and the past error then cover the items whose transcripts are left. With none left, the default is back. The spend is not recorded at the end of an item (C3).
- A session cut before its first transcript has no known spend. Its item leaves the median, even when a later run finished it.
- A transcript of a finished item that is broken makes `start` throw before the launch, with the name of the file (R-231). It goes on once the file is mended or moved away. Never seen.
- An item that ran before `always` was set is not asked for when it is started again.
- Estimates are asked one at a time, when the turn of the item comes. Under `always` each item ends `start` once.
- An estimate of zero tokens gives a past error that is not a number. It needs finished items that spent nothing. Never seen.
- Cost: 60 ms for the 4 sessions of the toy project, Node 22.22.3, warm. Once per item, not on each poll. It grows with the finished items and with the events file, which `spendOf` reads once.

### The files

| File | Change |
|---|---|
| `src/estimate-settings.ts` | New: the setting |
| `src/estimate.ts` | New: the estimate, the past error, the offer |
| `src/backlog.ts` | `SIZES` exported as a constant type, `Size`, `isSize`. `Item.size` stays text (R-003) |
| `src/registry.ts` | `estimates?` on `Project` |
| `src/journal.ts` | The `estimate` line; `estimates` on `policy` |
| `src/start.ts` | The gate in `buildFrom`; the fetch moved from `buildNext` to `start` |
| `src/cli.ts` | `Settings`, `settingsFrom`, `wideningOf`, `settledBy`, `writePolicy`, `runPolicy`; `acceptItem`; `USAGE`; `CAP_LIMIT` |
| `src/approvals.ts` | The message of a bad entry |
| `src/meter.ts`, `src/recorder.ts` | The events file is read once for all the sessions, no longer once for each |

`budget.ts`, `caps.ts`, `retry.ts`, `guard.ts`, `scope.ts`, `scheduler.ts`, `project-state.ts` and `craft.ts` do not change.

This design was not drafted in code. The spends and the 60 ms come from `spendOf` run on the real home, read only.

## Decision candidates

| # | Choice | Alternatives (≤3) | Recommendation | Why |
|---|---|---|---|---|
| C1 | How the cap of an item follows from its estimate, and what `item-cap` becomes | (a) It does not follow: `item-cap` stays the cap of each item, and is recorded and shown beside the estimate · (b) A factor times the estimate, with `item-cap` as the ceiling · (c) The estimate replaces `item-cap` | (a) | (b) and (c) put the cap of an item on a line of its own, which R-237 refused, and need a factor that no data gives: the one known miss was 18M against more than 31M (E13), so a factor of 1.7 stops a good run. With (a) a raise, a fresh retry and an open run of today keep their cap with no code. The cost: a small item can spend as much as a large one. Trade-off: cap-of-a-run -> project-record. Basis: PRECEDENT(cap-of-a-run -> project-record, R-237), R-235, R-236, R-238, DOCTRINE(D-1) |
| C2 | Where the defaults per size live, and what an item with no estimate does | (a) `estimate-S`, `-M`, `-L` in the project record, set by `policy` and `init`. With none, or with no size, the item starts under its cap and "no estimate" is said; a threshold or `always` asks first · (b) The same place, and `start` refuses until a default is there · (c) Defaults built into craftory | (a) | The place is the one of the caps. R-236 refuses a project with no cap because nothing else stops a session; here the cap still does. (b) makes the size mandatory, and the backlog says it is optional. (c) is a figure that fits no project: 6.5M to 31M seen per item. Trade-off: item-with-no-estimate -> starts-under-its-cap. Basis: PRECEDENT(source-of-a-cap -> project-record, R-235), PRECEDENT(syntax-of-an-approval -> same-as-the-flag, R-189), R-228, BRIEF(a default per size from the settings), DOCTRINE(D-1) |
| C3 | What the spend of a finished item is | (a) All its launches, read from the transcripts; one unknown launch and the item leaves the median · (b) Its last run · (c) All its launches, recorded on a line when it ends | (a) | A cap covers all the launches, so the estimate beside it must too. (b) hides what a discarded run cost. A sum with an unknown part is too low, and pulls the median down. (c) keeps the figure when the transcript is deleted, but needs a write in each way an item ends, and no transcript of a finished item was missed yet. A field that cannot be added later is added now only when the evidence names it (R-013), and it does not. The cost: a spend not recorded now cannot be found later. The items left, then the default, stand in. Trade-off: spend-of-a-finished-item -> all-its-launches. Basis: PRECEDENT(scope-of-an-item-cap -> all-its-launches, R-238), PRECEDENT(spend-that-cannot-be-read -> undefined, R-228), DOCTRINE(D-1) |
| C4 | The form of the past error | (a) The median of the errors with no sign, in whole percents, with the number of items and the worst one; with none, `no past error yet` · (b) One mean with its sign · (c) One error per size | (a) | In (b), 50 % over and 50 % under give 0 %. (c) is empty for longer, and needs a finished item with an estimate in each size. (a) uses the median the estimate already needs, and has the form of the limit of the cap: a usual miss and a worst one. The cost: it does not say if estimates are too low or too high. Trade-off: form-of-a-past-error -> median-and-worst. Basis: PRD(BUD-4, E13), PATTERN(`CAP_LIMIT` in src/cli.ts), DOCTRINE(D-1) |
| C5 | How the owner approves an estimate, and what `start` does meanwhile | (a) `craftory accept <item>`, given after the estimate was recorded; `start` ends `waiting`, exit 0, and the approved estimate holds · (b) A new command `approve` that goes on to start · (c) `start` asks at its terminal and waits | (a) | `accept` has the yes, the line and the place in the guard, and ORD-1 lists no `approve`. A new command to end a state was refused twice, for a halt and for a pause. In (b), an approval typed while another item builds would take over its start. (c) blocks a start for hours, and one with no terminal cannot answer. An `accept` given before the figure approves none. The cost: two commands, `accept` then `start`, as for proposals. Trade-off: approving-an-estimate -> order-on-the-item. Basis: PRECEDENT(ending-a-halt -> order-on-the-item, R-118), PRECEDENT(ending-a-pause -> start, R-122), PRECEDENT(next-item-after-a-blocked-one -> wait-for-the-owner, R-116), R-083, R-221, PRD(ORD-1, SCH-4, ASK-6) |
| C6 | The policy that says when to approve | (a) One entry, `estimate-approval=always`, `never` or `<tokens>`; none set is `never`; a move that approves less asks for a yes, a default that passes under the threshold too · (b) The same, and none set is `always` · (c) Two entries, a mode and a threshold | (a) | One entry cannot contradict itself; (c) can hold a threshold that nothing reads. With `never`, a project of today builds as today: its items and its `item-cap` each had a yes. (b) stops each project after every item with nobody asking for it. The cost: the owner turns the approval on. Trade-off: project-with-no-estimate-policy -> never. Basis: PRECEDENT(record-that-lacks-an-approval -> default, R-187), PRECEDENT(policy-that-narrows -> not-asked, R-222), PRECEDENT(second-init-that-widens -> asks-like-policy, R-224), PRD(ORD-5), DOCTRINE(D-1) |
| C7 | Which launch records an estimate | (a) The first launch of an item only · (b) Each launch that is not a resume, fresh retries too | (a) | The estimate covers the item, as its cap does: a second one would count the spend of the first run again in the past error. A fresh retry has its own yes. An item launched before this change needs no case of its own. The cost: an item that ran before `always` is started again with no approval. Trade-off: scope-of-an-estimate -> the-item. Basis: PRECEDENT(scope-of-an-item-cap -> all-its-launches, R-238), BRIEF(before an item starts), DOCTRINE(D-1) |

## Test strategy

Vitest, Given/When/Then, `sut`. Mutation on the changed lines, never on `src/processes.ts`.
The first red test: a scene with three finished items of size S that spent 30, 10 and 20 tokens; when the next item of size S is started, its `estimate` line holds 20 and comes before its `launch` line.

`openScene` publishes items with no size: it gets a way to give the lines of the backlog. A helper beside `recordSpend` appends the `launch`, `session` and `done` lines of a finished item, then its transcript.

| File | What it proves |
|---|---|
| `test/estimate.test.ts`, new | **The evidence.** R1: the median of three. R2: with none, the default. R3: the printed line with the past error, with one and with two items. R4: under `always`, no `launch` line and no launch call of the stub, elected and named; then `accept`, then `start`, and the item is launched |
| | R1: one, two and four finished items; a finished item of another size, one of another project and a cleanup do not count; two launches of one item are added |
| | R2: an item with one known and one unknown launch leaves the median; one with no row too. No size, `XL`, an unknown id |
| | R4: a threshold: one token under, equal, one over, and no estimate. An `accept` given before the estimate approves nothing |
| | The estimate changes before the approval: a new line. After it: none. The same figures twice: one line |
| | R6: a raise on a `retry` line, then a start: the cap is the raised one. R7: an open run and a blocked item with no `estimate` line go on under `always` |
| | A kill before and after the `estimate` line (`cutAt` of `test/scene.ts`) |
| | The second item of a loop is gated as the first one |
| `test/estimate-settings.test.ts`, new | Entries: good, `XL`, `20M`, `maybe`. `needsApproval` and `widenedEstimates`: each row of their tables |
| `test/cli.test.ts` | `policy` and `init` with estimates: the question, no terminal, the record, the journal line, the printed lines. A launched prompt holds no estimate. `accept`: the three questions; `n`; no terminal; an `estimate` line written during the answer |

**What moves.** In `test/cli.test.ts`: the usage text, the message of a bad entry, the text of `CAP_LIMIT`, and the exact `policy` lines and records. The items of the other scenes have no size and no policy: no new journal line,
one more printed line at their first launch.

## Out of scope

- A cap that follows the estimate: C1. It needs figures of past errors first, and this item makes them.
- The spend recorded at the end of an item: C3. It waits for a transcript that is missed.
- `preflight`: F-030.
- The estimate in `craftory status`: F-040.
- Approving several estimates at once: never asked for.
- An estimate of a cleanup: it has its `system-cap`.

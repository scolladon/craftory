# Design — cap-may-be-infinite

> Brief: F-052 (BUD-1, BUD-3, ORD-5). `item-cap` and `system-cap` each take `infinite` in place of a number. `--no-cap`, on
> `policy` and on `init`, sets both. A session under an infinite cap is never stopped for its spend, which is still shown.
> Status: self-reviewed ×3

## Context

- **What exists.** `src/caps.ts` reads and writes the two caps. `src/budget.ts` compares a spend with them. The record of
  the project holds them in `caps`. `docs/design/caps-stop-raise-resume.md` fixed this.
- **What is missing.** A cap is always a number. F-050 was stopped at 45,114,903 of 45,000,000 tokens, 83 s after its merge.
- **Owner's ruling (2026-12-31).** A cap category may have no limit, against BUD-1, for that project only. The yes at a
  terminal is what is left of the guard.
- **"No cap" has two meanings.** `test/no-cap.test.ts` is about a record where a cap is **not set**: `start` and `retry`
  refuse it (R-236). That does not change. An **infinite** cap is set, by the owner.
- **Rulings kept.** R-016, R-189, R-190, R-194, R-221 to R-224, R-226, R-235 to R-245, R-251, R-332, R-340.
- **Lessons.** 001: no new wait; `confirmChanges` looks again after the yes. 002: a refusal names an order that works in that
  state. 008: an unknown value of the record gives the narrow answer. 009: `status` and `start` read the same budget.
  010: a test where nothing happens asserts how the start ended.

Where a cap lives today. Lines are those of the current code.

| What | Where | Signature or text |
|---|---|---|
| Parsed | `src/caps.ts`: `tokensFrom` (14), `capsFrom` (19) | `(text: string) => number`; `(entries: readonly string[]) => Partial<Caps>` |
| Called by | `src/cli.ts`: `settingsFrom`, from `projectFrom` (190) for `init` and `setPolicy` for `policy` | `(entries: readonly string[]) => Settings` |
| Stored | `src/registry.ts`: `registerProject`, `JSON.stringify`. The `policy` event of `src/journal.ts` (179) | `caps?: Partial<Caps>`; `caps: Partial<Caps>` |
| Read back | `src/registry.ts`: `readProjects`, then `capsOf` in `src/caps.ts` (49) | `({ name, caps }: Project) => Caps`, throws when one is not set |
| Compared | `src/budget.ts`: `isReached` (20), on the figures of `budgetOf` (72) and `runBudget` (121) | `Budget = { spent: number; cap: number }` |
| Looked at on each poll | `src/start.ts`: `stopAtCap` (352), and the one of a yield (189) | `excessOf(home, project, run): Excess \| undefined` |
| Checked before a launch | `src/start.ts`: `refuseToLaunch` (694); `start` (783) | `refuseSpent(budget, item)`; `capsOf(project)` |
| A capped item is continued | `src/retry.ts`: `refuseOverCap`, from `orderRetry` | `refuseSpent` with no `--cap`, else `refuseNoRaise` |
| The yes for a wider cap | `src/cli.ts`: `wideningOf` (262), which calls `widenedCaps` of `src/caps.ts` (37) | `(before, after) => readonly string[]` |
| Printed | `status`: `spendLine` in `src/budget.ts` (131), `estimateState` in `src/status-view.ts` (108) | `20 of 10 tokens`; `cap 10 tokens` |
| | At a launch: `newOffer` in `src/estimate.ts` (136), printed by `recordOffer` (185) | `; cap 10 tokens; ` |
| | `accept`: `acceptanceOf` in `src/cli.ts` (390). `policy`: `capEntriesOf` | `a cap of 10`; `item-cap=10` |

## Requirements

1. R1. `item-cap=infinite` and `system-cap=infinite` are taken by `policy` and by `init --policy`.
2. R2. `--no-cap`, on `policy` and on `init`, sets both to `infinite`. They are stored as if each had been typed.
3. R3. Under `item-cap=infinite`, a session is not stopped for its spend, and its item is not `capped`. The same holds for a
   system session under `system-cap=infinite`. One category at a number still caps its own sessions.
4. R4. What one command wrote, the next one reads as infinite.
5. R5. A number set later caps again, and asks for no yes, since it narrows.
6. R6. On a registered path, a cap that goes to `infinite` waits for the yes at a terminal. Without it nothing changes, and
   the error says why. The first `init` of a path asks nothing (D-10), as for a number.
7. R7. An item capped under a number is continued by a plain `retry` once `item-cap` is `infinite`.
8. R8. A project where a cap is not set is refused at `start` and at `retry`, as today.
9. R9. `status` and the line printed before a first launch say `no cap`. `status` still shows the spend.
10. R10. With two numbers, nothing changes in what craftory launches, stops, journals, prints or asks. The texts of the
    usage and of an unknown entry change.

## Design

```
 policy item-cap=infinite ─┐                        ┌─► projects.json   {"caps":{"item":"infinite","system":5}}
 policy --no-cap ──────────┼─► Cap = number|'infinite' ─► policy line   the same words
 init … --no-cap ──────────┘    (yes if it widens)  └─► estimate line   "cap":"infinite"
                                                               │
                              limitOf: 'infinite' ─► Infinity  ▼
 a poll ─► spent 45,114,903 >= Infinity ─► false ─► the session goes on
                              shown: `45114903 tokens, no cap`
```

Example. The output is the one of the prototype, except `…`.

```
$ craftory policy --no-cap                                        no terminal
Error: nothing changed: approve item-cap=infinite and system-cap=infinite in toy needs your yes at a terminal

$ craftory policy --no-cap                                        at a terminal
approve item-cap=infinite and system-cap=infinite in toy? [y/N] y
…
item-cap=infinite
system-cap=infinite
…
applies from the next craftory start

$ craftory start
T-001: no estimate: its size in the backlog is not S, M or L; no cap; no past error yet

$ craftory status
toy is building T-001
  …
  spend: 45114903 tokens, no cap

$ craftory policy item-cap=7                                      no yes: it narrows
```

### The value: `src/caps.ts`

```ts
// A word, not a number: JSON writes an infinite number as null.
export const INFINITE = 'infinite';
export type Cap = number | typeof INFINITE;                       // in tokens
export type Caps = { readonly item: Cap; readonly system: Cap };
const NO_CAP: Caps = { item: INFINITE, system: INFINITE };        // a new category does not compile until it is here

const capFrom = (text: string): Cap => (text === INFINITE ? text : tokensFrom(text));   // called by capsFrom
const isCap = (cap: Cap | undefined): cap is Cap => cap === INFINITE || Number.isFinite(cap);
export const limitOf = (cap: Cap | undefined): number => …        // INFINITE → Infinity, a number → itself, else NOT_HELD
export const shownCap = (cap: Cap): string => …                   // `no cap` or `cap 10 tokens`
export const withNoCap = (entries: readonly string[]): readonly string[] => …   // adds capEntriesOf(NO_CAP)
```

- `tokensFrom` does not change. `retry --cap`, the estimates and the auto-compact window read a number with it, and still
  refuse `infinite`.
- Only the exact word is taken. `item-cap=Infinity` is refused: `not a number of tokens: Infinity`.
- `widenedCaps` compares `limitOf(after) > limitOf(held)`. From a number or from nothing to `infinite` widens. From `infinite` to
  `infinite` or to a number does not.
- `capsOf` uses `isCap` in place of `!== undefined`. A `null`, or a word typed by hand, is a cap that is not set (C5). So is a number
  too large for JSON, such as `1e999`: `JSON.parse` reads it as an infinite number, and only the word makes a cap infinite.
- `capEntriesOf` does not change: it prints `item-cap=infinite`.

### The budget: `src/budget.ts`

`Budget.cap` stays a `number`, and is `Infinity` for an infinite cap. A budget is compared and never written.

| Symbol | Change |
|---|---|
| `budgetOf`, `runBudget` | `limitOf(capsOf(project).item)`, `limitOf(capsOf(project).system)`. `Math.max` with the raises stays |
| `spendLine` | `45114903 tokens, no cap` by a new `shownSpend(budget)`; `at least 0 tokens, no cap: a session has no transcript` |
| `refuseNoRaise` | With `held === Infinity`, throws `T-001 has no cap to raise: give the order without --cap` (C6) |
| `isReached`, `excessOf`, `spentRefusal`, `retryOrder`, `cappedOutcome` | None. `spent >= Infinity` is false |

R7 then needs no code in `src/retry.ts`: `refuseSpent` does not refuse, and the same session is resumed. `status` already names
`craftory retry T-001` for it, by `retryOrder`.

### The flag and the texts

| Symbol | Change |
|---|---|
| `src/cli.ts`: `PROJECT_OPTIONS` | `'no-cap': { type: 'boolean' }` |
| `src/cli.ts`: `projectFrom` | Takes `'no-cap': noCap` **out of** `values`, or the rest spread puts it in the record. `settingsFrom(noCap ? withNoCap(policy) : policy)` |
| `src/cli.ts`: `policyEntriesFrom(args)`, new, and `craftory` | `parseArgs` with the flag and the positionals. Replaces `positionalsOf(args)` for `policy` alone |
| `src/cli.ts`: `acceptanceOf` | `… with an estimate of 7 tokens and no cap` |
| `src/cli.ts`: `USAGE` | `item-cap=<tokens>\|infinite\|system-cap=<tokens>\|infinite` and `[--no-cap]`, for `init` and for `policy` |
| `src/approvals.ts`: `approvalFrom` | The refusal of an unknown entry names `item-cap=<tokens> or infinite, system-cap=<tokens> or infinite` |
| `src/estimate.ts`: `newOffer`; `src/status-view.ts`: `estimateState` | `shownCap(cap)` in place of `cap ${cap} tokens` |
| `src/journal.ts`: the `estimate` event (105) | `cap: Cap`. The `cap` of `retry` and `discard` stays a number |

`wideningOf`, `changesOf`, `settledBy`, `writePolicy`, `src/registry.ts`, `src/start.ts` and `src/retry.ts` do not change. The flag becomes
entries before anything reads them, so the yes, the record and the `policy` line follow.

`parseArgs` of Node 22.22.3, pinned by a run with `'no-cap': { type: 'boolean' }` and `allowPositionals`:

| Arguments | Answer |
|---|---|
| `--no-cap push=always`, and `push=always --no-cap` | The flag, and the positional `push=always` |
| `--no-cap` twice | The flag |
| `--no-cap=x` | Throws `Option '--no-cap' does not take an argument` |
| `--no-cap` where only `cap` is declared, as in `retry`, or nothing is, as in `start` | Throws `Unknown option '--no-cap'` |

`JSON.stringify({ a: Infinity, b: 'infinite' })` gives `{"a":null,"b":"infinite"}`.

### Edge behaviour

| Case | What happens |
|---|---|
| `--no-cap` with an `item-cap` or a `system-cap` entry | Refused, nothing changes (C4): `--no-cap sets every cap to infinite: give the order without item-cap=5` |
| A record whose cap is a number too large for JSON, such as `1e999` | A cap that is not set: `start` refuses, and going to `infinite` from it asks for the yes |
| `--no-cap` on a record that holds both as infinite | No question. Journaled as any order |
| `policy --no-cap push=never` | One order: both caps and the approval |
| A second `init` with no cap entry | The record is written whole, with no cap, as today. `start` refuses |
| `policy item-cap=infinite` while `start` runs | That `start` keeps the number it read (R-194) |
| A session launched under a number, adopted by a `start` after the change | No longer stopped for its spend |
| `item-cap=7` set after 20 tokens spent | The next poll stops the session: the item is `capped` |
| An item raised to 60 by `retry --cap`, then `infinite`, then `item-cap=7` | Its cap is 60: a raise is kept (R-237) |
| `retry --cap 500` under `item-cap=infinite` | Refused before its line (C6) |
| A transcript that cannot be read | The session is stopped and the item `blocked`, as today (C7) |
| An estimate recorded under a number, never launched, then `infinite` | `isDue` sees another cap: a new line holds `infinite` |
| A threshold in `estimate-approval` | It still asks: it compares the estimate, not the cap |
| A fresh retry, or an item approved by `accept` | `start` prints no figure at that launch, as today (R-251). `status` shows `no cap` |
| The state `waiting` of a capped item, under `infinite` | Its general line still reads `craftory retry --cap <tokens>, …`. The line of the item names the plain retry (C6) |

Known costs. No command prints them, as for `accept=always` (R-343):

- With `item-cap=infinite`, `accept=always` and `on-blocked=next` together, nothing bounds the spend of the project.
  `craftory pause --now` stops it.
- An older craftory that reads `infinite` compares with `NaN` and stops nothing. After a downgrade, set a number.

### Tried

A throwaway copy held this code: about 69 lines in and 29 out in six files of `src`, without the text of `src/approvals.ts`
and the `[--no-cap]` of the usage. It passed the type check and the lint. A probe ran on the stubs of the repository. The
existing suite was not run on it.

| Case | Seen |
|---|---|
| `item-cap=infinite`, 45,114,903 tokens, three polls | No `claude stop`, no `capped` line, `spend: 45114903 tokens, no cap` |
| `item-cap=infinite`, `system-cap=87598`, a cleanup of 87,598 tokens | The cleanup is stopped. The three items are built |
| Capped at 10, then `infinite`, `retry --cap 500` | `T-001 has no cap to raise: give the order without --cap` |
| The same, a plain `retry`, then `start` | No question, one `--resume`, T-001 done, launched once |
| A record that holds `null`, or `INFINITE` | `toy has no item-cap: craftory policy item-cap=<tokens> system-cap=<tokens> sets them` |
| `policy --no-cap`: no terminal; `n`; `y` | Refused twice, the same record; then both `"infinite"` in the record and on the line |
| First `init --no-cap`; the same on a path that holds numbers, no terminal | Registered, no question; refused |
| `policy --no-cap item-cap=5` | Refused, the same record |

## Decision candidates

| # | Choice | Alternatives (≤3) | Recommendation | Why |
|---|---|---|---|---|
| C1 | What is written for an infinite cap, in `projects.json` and in the journal | (a) The word `"infinite"`, in the field of the number · (b) `null`, which `JSON.stringify` writes for `Infinity` · (c) A field of its own, `uncapped: ["item"]`, beside `caps` | (a) | The record then holds the word that the owner typed and that `policy` prints. (b) cannot be told from a mistake, and `Math.max(null)` is a cap of 0. (c) lets a number and its contrary be there at once. An `estimate-approval` already holds a word or a number. Level: contract. Trade-off: infinite-cap-in-json -> the-word. Basis: PATTERN(src/estimate-settings.ts), R-235, R-003, BRIEF(each cap category takes infinite in place of a number) |
| C2 | The infinite cap in memory | (a) The word in `Caps`, turned into `Infinity` in `Budget` by `limitOf` · (b) `Infinity` everywhere, converted at each read and write of the record and the journal · (c) The word in `Budget` too | (a) | A budget is only compared: one function converts, and `isReached` and `Math.max` stay. With (b), a write that forgets to convert gives `null` in silence, and the type does not see it. (c) puts a test of the word in each comparison. Level: mechanics. Trade-off: infinite-cap-in-memory -> infinity-when-compared. Basis: R-016, DOCTRINE(D-1), PRINCIPLE(KISS) |
| C3 | A first `init` of a path with `--no-cap` or `item-cap=infinite` | (a) The flag is enough, nothing is asked · (b) The same yes as `policy` | (a) | The brief asks for the yes "as a raised cap does", and a first `init` asks none for a cap. The yes guards a project that is registered. Level: story. Trade-off: first-init-with-an-infinite-cap -> flag-is-enough. Basis: DOCTRINE(D-10), R-340, R-224 |
| C4 | `--no-cap` given with an `item-cap` or a `system-cap` entry | (a) Refused, nothing changes · (b) The entry wins for its category · (c) The flag wins | (a) | The flag sets **every** category, so the order contradicts itself. (c) drops a limit that the owner typed. (b) makes the flag mean something else than the brief. On a first `init` no question would show either. The cost is one check. Level: contract. Trade-off: flag-against-an-entry -> refused-when-typed. Basis: PRINCIPLE(a clear refusal beats a silent wrong result), R-192, BRIEF(sets every cap category to infinite at once) |
| C5 | A cap of the record that is neither a number nor `infinite` | (a) Read as not set: `start` refuses and names the order that sets it · (b) No check: a word compares as `NaN`, and nothing is ever stopped | (a) | The field now holds a word, so a wrong word or a `null` is at hand. With (b) it is a cap that never stops, with no yes. (a) is one predicate, used by `capsOf` and `limitOf`. Level: story. Trade-off: record-that-holds-an-unknown-value -> default. Basis: PRECEDENT(R-337), R-236, PATTERN(docs/lessons/008-the-unknown-reads-as-the-narrow-answer.md) |
| C6 | `retry --cap 500` on an item whose cap is infinite | (a) Refused, and the message says to leave `--cap` out; the general line of the state `waiting` stays · (b) The same refusal, and that line becomes `craftory retry [--cap <tokens>], …` · (c) The number is taken as the new cap of the item | (a) | A raise must be above the cap held, and nothing is. The message names what works. (b) would send the owner of a numeric cap, the default path, to an order that is refused. (c) is a cap per item, which nobody asked for. Level: contract. Trade-off: raise-over-an-infinite-cap -> refused-and-names-the-plain-retry. Basis: R-241, DOCTRINE(D-1), PATTERN(docs/lessons/002-refuse-an-order-before-its-line.md) |
| C7 | A spend that cannot be read, under an infinite cap | (a) The session is stopped and the item `blocked`, as today · (b) The session goes on | (a) | The brief still has the spend read and shown. The cause is the unreadable file, not the spend. (b) reopens a ruling, hides an error and needs code. Level: story. Trade-off: unreadable-spend -> stops-the-session. Basis: R-243, BRIEF(its spend is still read and shown), DOCTRINE(D-1) |
| C8 | The words shown in place of the figure | (a) `no cap` · (b) `cap infinite` | (a) | The evidence says that the item has no cap. `policy` prints the entry, `item-cap=infinite`, which can be typed again. Level: contract. Trade-off: showing-an-infinite-cap -> no-cap. Basis: BRIEF(status and the line printed at a launch say that the item has no cap), R-189 |

PRD lines to amend:

- BUD-1: "Every item has a cap. Every system session has a cap. The owner may set either to `infinite` for a project: then no
  session of that kind is stopped for its spend."
- I5: "Every session craftory starts is metered, and capped unless the owner set its cap to `infinite`."

BUD-3 and ORD-5 do not change: there is no cap to reach, and a raised cap is already named there.

## Test strategy

Vitest, Given/When/Then, `sut`, fake timers, the existing stubs, no live session. The first red test: under `item-cap=infinite`, a
session that spent more than the cap held before is not stopped.

The nine clauses of the evidence:

| # | Clause | Test | Extends |
|---|---|---|---|
| E1 | Under `item-cap=infinite`, not stopped and not `capped` | `test/item-cap.test.ts` | `run` with the caps that `capsFrom(['item-cap=infinite'])` reads, `openBuilding`, `recordSpend(scene.home, FIRST_ID, 20)` past the cap of 10 of `CAPS`, `nextPolls(3)`, `stops()`, `countOf('capped')`. Then `writeStatus`, and the text of `await end` |
| E2 | `system-cap` at its number still stops a system session | `test/cleanup-cap.test.ts` | `runWith({ item: 'infinite', system: 87_598 })`, whose parameter becomes `Caps`. The `stops:` line with `REASON`, and no `capped`. The contrary too: `system: 'infinite'` is not stopped |
| E3 | `policy --no-cap` and `init --no-cap` leave both infinite | `test/cli.test.ts` | `confirmed('policy', '--no-cap')`, `recordOf('toy')`, the `policy` line, the printed entries. `invoke('init', ...REQUIRED, '--no-cap')`: the whole record by `toEqual`, so that no `no-cap` key is in it |
| E4 | No confirmation: nothing changes, and it says why | `test/cli.test.ts` | `it.each(NOT_YES)` with `answered`, on `item-cap=infinite` and on `--no-cap`. The same for an `init` on a registered path, with `AS_BEFORE` |
| E5 | Read as infinite by the next command | `test/cli.test.ts` | After E3, `policy` with no argument prints both. `policy push=never` keeps both and asks nothing about them |
| E6 | A number set after it caps again | `test/cli.test.ts`, `test/item-cap.test.ts` | `invoke('policy', 'item-cap=5000000')` with no terminal. A `start` on the number adopts the session and stops it at its cap |
| E7 | A capped item is continued by a plain `retry` | `test/raise.test.ts` | `capItem()`, then `retry({}, free)` with `free` a `run` whose item cap is infinite, then `start(free)`: no `confirm`, `resumedIds()` is `[FIRST_ID]`, one launch, `doneItems()`. Then `retry({ cap: RAISED }, free)`: the refusal, and no line |
| E8 | A project with no cap is refused at `start` | `test/no-cap.test.ts` | Not changed: its three tests stay green. One case more: a record with `item: null` |
| E9 | `status` and the line of a launch say `no cap` | `test/status-view.test.ts`, `test/estimate.test.ts` | The `settings: { caps }` of the tables: a run that builds, and an estimate to approve. The table "When the $changed changed" gains a cap that goes to `infinite`: the line holds it, `; no cap; ` is printed |

The units:

| File | What it proves |
|---|---|
| `test/caps.test.ts` | `capsFrom` and `capEntriesOf` with `infinite`, and the refusal of `Infinity`, `INFINITE` and an empty value. `tokensFrom` still refuses `infinite`. `widenedCaps`: number to infinite, none to infinite, infinite to infinite, infinite to number, an unknown word to infinite. `capsOf`: `infinite` is taken; `null` and an unknown word are missing. `limitOf`, `shownCap`. `withNoCap`: the entries kept, each cap entry refused |
| `test/caps.test.ts`, property | With `seeded` of `test/seeded.ts`: for any caps, `capsFrom(capEntriesOf(caps))` gives them back, also through `JSON.parse(JSON.stringify(…))` |
| `test/budget.test.ts` | `itemBudget` is `Infinity`, with and with no raise. `excessOf` is `undefined` for an item and for a cleanup. `spendLine`, whole and `at least`. `refuseNoRaise` with no cap. A transcript that cannot be read still gives its reason (C7) |
| `test/cli.test.ts` | `--no-cap` with a cap entry is refused for `policy` and for `init`, with no question and no change (C4). A first `init --no-cap` at a terminal: no question names a cap (C3). `accept` with `and no cap`. `retry --cap infinite`, `retry --no-cap` and `start --no-cap` are refused |

Existing tests that change: the text of the usage in `test/cli.test.ts`, and the one of an unknown entry in `test/approvals.test.ts`.

Traps:

- `toEnd` never throws: assert the text it gives back in E1.
- At a terminal, `init` asks for each missing approval first: `AS_BEFORE` answers them.
- A `Caps` literal widened to `string` does not compile: write `'infinite' as const`, or type the fixture as `Caps`.
- `null` and an unknown word do not fit `Cap`. Build such a record with `JSON.parse`, as the registry reads it: no type escape.
- The word written by hand in a fixture proves nothing: on the code of before, `'infinite'` compares as no number and stops nothing
  either. A test through `start` or `retry` reads the cap from its typed entry, with `capsFrom`.

No new stub mode and no new helper file. Mutation runs on the changed lines.

## Out of scope

- `--cap infinite` on `retry`: the brief leaves it out. The category is what goes infinite.
- `--no-cap` on `start`, for one run only: the owner chose the stored flag.
- A cap in time, and a cap for the whole project: there is none today.
- A way to unset a cap: a number or `infinite` replaces it.

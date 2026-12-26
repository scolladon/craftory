# Design — confirm-widening-orders

> Brief: F-026 (ORD-5). An order that widens what is approved or built takes effect only once the owner says yes at a terminal:
> `accept`, `policy`, the fresh form of `retry`.
> Status: self-reviewed ×2, settled by R-221 to R-226 (C4: the owner chose (a); R-226 came after, from a review)

## Context

- **What exists.** The guard denies each craftory command but `report` in a session (`ORDER` in `src/guard.ts`). `init` asks its questions when the
  input is a terminal (`askAtTerminal` in `src/cli.ts`, R-186, R-195).
- **What is missing.** Outside the guard, any process that runs `craftory accept` widens the build with no question.
- **A trap in `retry`.** `orderRetry` turns a plain `retry` into a fresh one when its run is over, or when a discard of it exists (R-178). The flag alone does not tell.
- **Seen.** In F-021 the owner widened `integrate` with a second `init` on a registered path, not with `policy`.
- **Rulings kept.** R-083 and R-126 (`accept` takes any id), R-176 (the discard line comes first), R-185 and R-215 (refused before the line), R-189 to R-194
  (`policy`), R-218 (the limit is printed). PRD D11: no confirmation by message.

## Requirements

1. R1. `accept`, a `policy` that widens, and a `retry` that discards a run each ask one question at a terminal. The question says what changes.
2. R2. With no terminal, or with an answer that is not yes, the order changes nothing, says why and exits 1.
3. R3. In a session, the guard denies the order. If the guard misses it, R2 holds: the shell of a session has no terminal.
4. R4. An impossible order is refused before the question. What changed during the answer is seen before the line.
5. R5. An order that does not widen asks nothing: `park`, `skip`, `pause`, a `retry` that resumes, a `policy` that shows or narrows.
6. R6. A second `init` that widens the approvals of its path asks the same question (C4). So does an `init` whose name belongs to another path, since it
   replaces that record and the next `init` of the lost path would be a first one (R-226).
7. R7. The limit is printed: a process of the same user can answer in the owner's place.

## Design

```
 craftory retry T-001        (its run is over: this is a fresh one)

   refused today? ──yes──► the error of today, no question
        │ no
   terminal? ──no──► "nothing changed: discard toy-T-001-1 and build T-001 again needs your yes at a terminal"   exit 1
        │ yes                                                    ▲
   "discard toy-T-001-1 and build T-001 again? [y/N] " ──not yes─┘
        │ y
   new line of the project in the journal? ──yes──► "nothing changed: the project went on before your yes, …"    exit 1
        │ no
   discard line, then start
```

### How the owner is told from a session (C1)

| Layer | A session types `craftory accept T-001` |
|---|---|
| The guard | Denied: `craftory denies its own commands in a session` |
| The terminal | Refused: `input.isTTY` is not set |

Measured in the shell of a Claude Code session: `process.stdin.isTTY` is `undefined`, and `/dev/tty` cannot be opened. It was not measured again in a `--bg` session.

### What each order asks

| Order | Asks | The change in the question |
|---|---|---|
| `accept T-001` | Always | `accept T-001 in toy` |
| `policy integrate=always` | When an approval goes from `never` to `always` | `approve integrate=always and teardown=always in toy` |
| `policy`, `policy push=never` | No | |
| `retry --fresh T-001`, or a `retry` that becomes one | Always | `discard toy-T-001-1 and build T-001 again` |
| A `retry` that resumes | No | |
| `init` on a registered path (C4) | As `policy` | As `policy` |
| `init` with the name of a project at another path (R-226) | Always | `replace toy at <its path>` |
| The first `init` of a path, its name free | As today (R-186) | |

- The approvals are compared once complete (`entriesOf`), so `teardown` and a default are seen.
- One order gets one question: an `init` that takes a name and widens its path names both changes in it.
- A `policy` that widens one action and narrows another applies whole, or not at all.
- The item of `accept` is one word already. The item of a `retry` is the one of a launched run. The name
  of a project and a path are free text: `confirm` shows the whole change through `printable`, in the question and in the refusal.

### Before and after the question (C3)

| Order | Refused before the question | Looked at again after the yes |
|---|---|---|
| `accept` | Not registered | Nothing: any id is taken (R-083) |
| `policy` | Not registered, a bad entry | The change of the question: another one refuses the order. The entries go on the record as it is then |
| `init` | `push` or `propose` not approved | The change of the question: another one refuses the order |
| fresh `retry` | All of today: busy, done, a message, a second discard, an unreadable transcript | The number of lines of the project in the journal |

An answer can take hours. The journal only grows, so one more line of the project means that something happened: another start, a done item, a second discard.
The order is then refused, and the owner gives it again. This one check covers each case of lesson 001. It also refuses for a line that would do no
harm, as the park of another item.

`policy` and `init` compute their change again after the yes. When it is not the one of the question, they are refused before any write:

```
nothing changed: the project changed before your yes, give the order again
```

Example: `integrate` is `always`, and `policy integrate=always external-send=always` asks for `external-send` only. During the answer, another order sets
`integrate=never`. The yes did not name `integrate`, so the order is refused. An approval that the entries of `policy` do not name is kept as it is then.
An order that asks nothing is not looked at again.

### Tried

On the draft, through the entry, with `expect`, on Node 22.22.3 and 26.15.1. Both gave the same result.

| Input | Printed | Exit | Lines written |
|---|---|---|---|
| none; `yes \|` | `Error: nothing changed: accept T-001 in toy needs your yes at a terminal` | 1 | 0 |
| `n`; an empty answer | the same | 1 | 0 |
| Ctrl-C; Ctrl-D | `AbortError: Aborted with Ctrl+C`; `… Ctrl+D` | 1 | 0 |
| `y` | the question alone | 0 | 1 |
| `policy integrate=always`, `y` | the question, then what `policy` prints today | not read | 1 |
| `policy integrate=never`, no terminal | what it prints today | not read | 1 |
| `echo y \| script -q /dev/null craftory accept T-002` | the question | not read | 1 |

So Ctrl-C and Ctrl-D need no code.

### The limit (C5)

The last line above is the limit: `script` gives a terminal to any process. The guard lets `script -q /dev/null craftory accept T-001` pass, as it does `expect`, `python3 -c`
and a script file (tried). A process that can do this can also write in the home (SAF-6). The line of R-218 becomes:

```
limit: a session runs as your user. It can change the hooks of craftory between two looks, write in its home, or answer its questions. Only a sandbox of the system prevents it.
```

### The files

| File | Change |
|---|---|
| `src/approvals.ts` | `widenedBy` and `isYes`, new. `askMissing` uses `isYes` |
| `src/cli.ts` | `askAtTerminal` takes the questions to ask. `confirm`, `confirmChanges`, `wideningOf`, `replacedBy`, `changesOf`, `hostOf`, `acceptItem`, `writePolicy` and `registeredAt`, new. `runInit`, `runRetry`, `setPolicy` and `runPolicy` changed. `LIMIT` |
| `src/retry.ts` | `Host` gets `confirm`. `orderRetry` and `orderFresh` become async. `confirmDiscard` and `appendDiscard`, new |

`guard.ts`, `init.ts`, `journal.ts` and `craftory.ts` do not change.

```ts
// src/approvals.ts
widenedBy(before: Approvals, after: Approvals): readonly string[]     // ['integrate=always', 'teardown=always']
isYes(answer: string): boolean

// src/cli.ts
// today: askAtTerminal(invocation, given: Approvals): Promise<Approvals>, which looks at isTTY itself
askAtTerminal<Answer>(invocation, questions: (ask: Ask) => Promise<Answer>): Promise<Answer>
confirm(invocation, change: string): Promise<void>                    // throws when the answer is not yes
confirmChanges(invocation, changesNow: () => readonly string[]): Promise<void>   // asks nothing on an empty list, looks again after the yes
wideningOf(before: Project, after: Approvals): readonly string[]      // ['approve integrate=always and teardown=always in toy']
replacedBy(home, project): readonly string[]                          // ['replace toy at <its path>']
changesOf(home, project): readonly string[]                           // both, for init
acceptItem(invocation, item: string): Promise<void>
registeredAt(home, directory): Project | undefined                    // projectAt throws on undefined
setPolicy(invocation, entries): Promise<void>                         // today: (home, project, entries): void
writePolicy(home, project, approvals: Approvals): void                // the record, then its line

// src/retry.ts
type Host = { claude: string; home: string; confirm: (change: string) => Promise<void> }
orderRetry(host, project, order): Promise<void>                       // today: void
confirmDiscard(host, run): Promise<void>                              // the question, then the count of lines
appendDiscard(home, run, runId): void                                 // the line
```

- `orderFresh` calls `confirmDiscard` right before `appendDiscard`. `orderContinued` does not change.
- `runInit` looks at `isTTY` before it calls `askMissing`, then asks for its yes before `init`: the record of its path that widens, the
  record of its name at another path, or both.
- `runRetry` awaits `orderRetry` before `runStart`. A small `hostOf(invocation)` keeps it short.
- `accept` leaves `orderItem`'s branch in `craftory()`. `park` and `skip` stay there.

The draft passes the type check on `src` and the lint. It has no `hostOf` and not the new text of the limit.

## Decision candidates

| # | Choice | Alternatives (≤3) | Recommendation | Why |
|---|---|---|---|---|
| C1 | How the owner's confirmation is told from a session's | (a) A yes typed at a terminal: `input.isTTY`, behind the guard · (b) A code that craftory prints and the owner types again · (c) A `--yes` flag | (a) | (b) stops nothing more: who has a terminal can read the code. (c) is a word that a script can type. (a) reuses the seam of `init` and adds no input. The cost: `!craftory accept` typed inside Claude Code, or a script of the owner, is refused. Trade-off: sign-of-the-owner -> yes-at-a-terminal. Basis: PRD(ORD-5, D11), PRECEDENT(terminal-seam -> streams, R-195), DOCTRINE(D-1) |
| C2 | Which `policy` asks | (a) One that sets an approval from `never` to `always` · (b) Each one that has an entry | (a) | ORD-5 names an order that widens. A project must be easy to narrow, also from a script. (b) saves only `widenedBy`, 9 lines, and the question must name what widens anyway. Trade-off: policy-that-narrows -> not-asked. Basis: PRD(ORD-5), PRECEDENT(narrowing-below-the-required -> accepted, R-191) |
| C3 | Where a fresh `retry` asks | (a) In `orderFresh`, before its line, through `confirm` of `Host`; then the count of lines · (b) In `src/cli.ts`, on the flag · (c) In `src/cli.ts`, after a query that tells the form | (a) | (b) misses a plain `retry` that discards. (c) resolves the form and its refusals twice. In (a) all the refusals of today come first. The cost: `orderRetry` is async, and one helper of a test follows. Trade-off: question-of-an-order -> after-its-refusals-before-its-line. Basis: R-176, PRECEDENT(retry-of-an-unlisted-session -> refused-first, R-185), docs/lessons/001, docs/lessons/002 |
| C4 | `init` on a registered path, when it widens the approvals | (a) The same question, and refused with no terminal · (b) As today | (a) | With (b), `craftory init … --policy integrate=always` does with no question what `policy` now asks for, and the owner took this way in F-021. (a) costs about 5 lines. The first `init` of a path keeps R-186. The cost: at a terminal, an owner who answers yes to `integrate` is asked once more; a script that widens by `init` stops working. ASK(a\|b): the item names three orders and `init` is not one, so (a) widens its scope. It also refuses a case that R-186 lets pass with no terminal |
| C5 | Where the limit of the confirmation is stated | (a) A few words more in the line that `init` and `policy` print · (b) In this document only | (a) | The line of today says that a session can write in the home, not that it can say yes. That was tried: it can. Trade-off: stated-limit -> printed-where-approved. Basis: PRECEDENT(stated-limit -> printed-where-approved, R-218), PRD(SAF-6) |

## Test strategy

Vitest, Given/When/Then, `sut`. `npm test`, then mutation on the changed lines of `src`.
The first red test: `accept T-001` with no terminal throws, and the journal is as before.

| File | What it proves |
|---|---|
| `test/cli.test.ts` | R1, R2: for `accept`, a wider `policy`, `retry --fresh`, a plain `retry` of a run that is over: no terminal, `n`, an empty answer. Each throws its message, and the journal and the record are as before. With `y`: one question, its text, then the order |
| | R4: with a terminal and an order that is refused today, no question is asked. A line added to the journal during the answer: no discard. An approval set during the answer, that the entries do not name: it is kept |
| | R4: `init` and `policy`: an approval set to `never` during the answer, that the question does not name, refuses the order. So does an `init` whose name goes to another path during the answer. The record stays as the other order left it |
| | R1, R2: control characters in a name or in a path: the question and the refusal hold none |
| | R5: with no terminal, a narrower `policy` and a `retry` that resumes work |
| | R6: a second `init` that widens, with no terminal then with `y`; one that narrows asks nothing. The two steps of R-226: the first is refused with no terminal and the record stays |
| | R3: the entry, run by a shell with no terminal, exits 1 on `accept` |
| `test/guard.test.ts` | R3: `craftory policy integrate=always` and `craftory retry --fresh T-001` join the denied commands. `accept` is there |
| `test/approvals.test.ts` | `widenedBy`: `integrate` with `teardown`; `backlog-write` from its default; nothing on an equal or a narrower record |

**What moves.** On the draft, 33 of 1,644 tests failed, in two files.

| File | Failed | Fix |
|---|---|---|
| `test/changed-hook-copy.test.ts` | 18 | One helper, `order`: it returns the promise and passes a `confirm` that says yes. Its callers await it. The two tests that use it as `sut` expect a rejection |
| `test/cli.test.ts` | 15: two with `accept`, one with `policy`, twelve that discard a run | A helper beside `invokeOn` that adds `terminal('y')`. `init` must keep no terminal there: a yes would answer its questions |
| `test/cli.test.ts` | the text of `LIMIT` (C5) | The constant |

With the two helpers changed, all the tests pass on the draft, and so does one that adds a line of the project during the answer: no discard is written.

`test/retry.test.ts` and `test/discard.test.ts` do not call `orderRetry`: nothing moves there.
The helper `terminal(...)` answers each question. To add a line during the answer, a test writes it when the question comes, before the `y`.

## Out of scope

- A raised cap (F-028) and `done` (M10): they will call `confirm`.
- The console session (M7). ORD-2 lets it run `retry`. One that discards a run is refused there: no terminal.
- `craftory start T-003` on an item that is not accepted (R-086): ORD-5 does not name it.
- A `--yes` flag for scripts: none was needed.
- A guard that reads `script` or `expect`: a script file passes it anyway. It is the limit of SAF-6.

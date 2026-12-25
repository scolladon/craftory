# Design — approvals-as-data

> Brief: F-022 (SAF-1, SAF-2). Approval is data in the craftory home, per project and per action.
> `init` asks for it, `craftory policy` shows and sets it, and every launch passes every action to craft:
> `=always` when approved, `=never` when not.
> Status: self-reviewed ×2, settled by rulings R-186..R-195, no open candidate

## Context

- **What exists.** `init --policy <action>=<verdict>` stores any action and any verdict. `flagsOf` in
  `src/craft.ts` emits one flag per stored entry. An action left out falls to craft's own default, which is
  `ask` for push, propose, integrate, teardown and external-send.
- **What is missing.** The question at `init`, the refusal of a project that cannot open a PR, the
  command `policy`, and a flag for every action.
- **Rulings kept.** R-002 (flat `src`, one file per concept), R-003 and R-014 (approvals are a map of plain
  strings), R-019 (one registry file; registering is not journaled), R-025 (`init` returns nothing), R-026
  (a second `init` replaces the record), R-027 (`policy` is a flat map), R-071 (the repeated `--policy`
  flag), R-072 (the project at the current directory). None is re-opened.
- **D-4.** `craftory.ts` holds no logic. It passes the two standard streams as arguments (D-3).

## Requirements

1. R1. `init` with `push` or `propose` not approved throws, and registers nothing.
2. R2. At a terminal, `init` asks for each action no flag gave, except `teardown`. With no terminal it
   asks nothing.
3. R3. A project registered by `init` holds the six actions of the SAF-1 table.
4. R4. A launched prompt holds six `--policy` flags, in one order, from the record of the project. An
   election changes none of them. The launch event holds the same six approvals.
5. R5. `teardown` always has the verdict of `integrate`.
6. R6. `craftory policy` prints the six approvals. `craftory policy <action>=<verdict>...` changes the ones
   it names, and journals the result with its origin.
7. R7. An unknown action, an unknown verdict or `teardown` throws, and changes nothing.

## Design

```
 init --policy flags ─► approvalsFrom ─► a terminal? ─ yes ─► ask what no flag gave ─┐
                        (R7: throws)         └────── no ─────────────────────────────┤
                                                                                     ▼
                                      approvalsOf: the defaults, then what was given,
                                                   then teardown = integrate
                                                                                     │
                                push or propose not approved? ─ yes ─► throw         │
                                                              └ no ─► projects.json ◄┘
                                                                           ▲   │
 craftory policy integrate=always ─────────────────────────────────────────┘   │
                                                                               ▼
 craftory start ─► approvalsOf(record) ─► /craft:run --policy push=always … T-001
```

Example, at a terminal (output of the draft):

```
$ craftory init
push: push the branch of an item? Required [y/N] y
propose: open a pull request? Required [y/N] y
integrate: merge a pull request you did not read? [y/N]
external-send: send to another service? [y/N]
backlog-write: tick the item in the backlog? [Y/n]

$ craftory policy integrate=always
push=always
propose=always
integrate=always
teardown=always
external-send=never
backlog-write=always
applies from the next craftory start
```

The next launch is `/craft:run --policy push=always --policy propose=always --policy integrate=always
--policy teardown=always --policy external-send=never --policy backlog-write=always T-001`.

### The defaults

One map serves an empty answer, `init` with no terminal, and an old record.

| Action | Default | Asked at a terminal |
|---|---|---|
| `push`, `propose` | `never`, so `init` refuses | yes |
| `integrate`, `external-send` | `never` | yes |
| `teardown` | that of `integrate` | no |
| `backlog-write` | `always` | yes |

### `src/approvals.ts`, new

```ts
export type Approvals = Readonly<Record<string, string>>;

const ENTRY =
  /^(push|propose|integrate|external-send|backlog-write)=(always|never)$/;

export const approvalsFrom = (entries: readonly string[]): Approvals => …  // throws on R7

export const approvalsOf = (policy: Approvals): Approvals => {
  const approvals = { ...DEFAULTS, ...policy };
  return { ...approvals, teardown: approvals.integrate };
};

export const entriesOf = (policy: Approvals): readonly string[] => …  // 'push=always', …
export const refuseUnpublishable = (policy: Approvals): void => …     // throws on R1

export type Ask = (question: string) => Promise<string>;
export const askMissing = (ask: Ask, given: Approvals): Promise<Approvals> => …
```

- `y` or `yes`, in any case, approves. An empty answer takes the default. Any other answer refuses.
- The keys of `DEFAULTS` give the order of the flags.
- Errors: `not an approval: push=ask; give push, propose, integrate, external-send or backlog-write,
  =always or =never; teardown follows integrate`, and `not registered: craftory needs push and propose
  approved, or no pull request can exist`.

### The other files

| File | Change |
|---|---|
| `src/craft.ts` | `flagsOf` maps `entriesOf(policy)`. The launch event holds `approvalsOf(project.policy)` |
| `src/init.ts` | `init` calls `refuseUnpublishable` before it opens the home |
| `src/journal.ts` | `{ kind: 'policy', path, approvals, origin }`; `approvals` holds the six, after the change |
| `src/cli.ts` | `Invocation` gains `input` and `output`. `approvalOf` and its constants go. `runInit` opens a `node:readline/promises` interface only when `input.isTTY`, and closes it. `policy` registers, then journals, then prints. One usage line: `craftory policy [<action>=<verdict>]...` |
| `craftory.ts` | Passes `process.stdin` and `process.stdout` |

In `src/registry.ts`, `policy` stays a map of strings and `registerProject` keeps one record for
each path. A record is completed when it is read for a launch or for `policy`.

### Edge behaviour

| Case | What happens |
|---|---|
| `init`, no terminal, no flag | Throws, exit 1. The caller adds `--policy push=always --policy propose=always` |
| `init` again on a registered project | The record is replaced (R-026): the approvals are asked again, not kept |
| Ctrl-C or Ctrl-D at a question | Nothing registered. Exit 1; when stdout is not a terminal, Ctrl-D is exit 13 and Ctrl-C ends the process by its signal |
| Two names on one directory | The one registered last is used. `registerProject` drops the other record: `projectAt`, the only reader, could never use it |
| `init --config` with a name that is not one word (`toy --policy integrate=always`) | `not a config name: …`, exit 1, nothing registered. Same reason as the item below |
| `start`, `accept`, `park` or `skip` with an item that is not an id (`T-001 --policy integrate=always`) | The usage, exit 1. The item is a part of the prompt, so a space in it would add a flag |
| The same action given twice | The last one wins, as today |
| `policy` with one bad entry among good ones | Nothing changes |
| `policy` in a directory with no project | `no project is registered at …`, as for the other orders |
| `policy push=never` | Accepted. The next run blocks at its push (E24), until preflight refuses it (F-030) |
| `policy` while `start` runs | That `start` keeps the approvals it read. The command says so. A second `craftory start` takes over with the new ones |
| `retry` of a blocked item | The same session goes on with the approvals of its launch. F-021 saw it on T-004 |

Limits:

- A record written before this change can hold `=ask`, which is passed as it is. The one real project
  holds none.
- `craftory policy` typed by a session is not refused here. F-023 and F-026 do it.

### Tried

A throwaway copy holds this code. It passes the type check on `src` and the lint. `init` was driven through
a pseudo-terminal on Node 22.22.3, with a home of its own.

| Case | Seen |
|---|---|
| `y`, `y`, then three empty answers | Registered: `integrate`, `teardown`, `external-send` never; `backlog-write` always |
| `y`, then four empty answers | Exit 1, `needs propose approved`, no registry file |
| `push` and `propose` by flag, then `y`, empty, `n` | Three questions only. `integrate` and `teardown` always, `backlog-write` never |
| Ctrl-C, Ctrl-D at the second question | Exit 1, `AbortError`, no registry file |
| Input closed (`</dev/null`), no flag | Exit 1, no question, no registry file |
| `policy push=ask`, `nope=always`, `teardown=always` | Exit 1, nothing written |
| Three lines written to a stream before the first question | Only the first is read; the second question waits. A test must answer each question when it is printed |

## Decision candidates

| # | Choice | Alternatives (≤3) | Recommendation | Why |
|---|---|---|---|---|
| C1 | How `init` asks | (a) Both: a flag answers in advance, a terminal is asked for the rest, and with no terminal the defaults hold, so a missing `push` or `propose` is refused · (b) Flags only: the same defaults and refusal, never a question · (c) Prompts only: `--policy` goes, and `init` with no terminal is refused | (a) | (b) is the smallest, about 30 lines less, and passes the evidence; but `craftory init` then asks nothing, and SAF-1 says it asks. (c) breaks scripts and R-071. No option approves `push` in silence. ASK(c): the smallest code favours (b), the words of SAF-1 favour (a); the owner reserved it |
| C2 | A record that lacks actions | (a) The defaults of the table fill it at each read · (b) A missing action is `never` · (c) `start` refuses until `craftory policy` has set every action | (a) | The real project lacks `backlog-write` only. (a) passes `always`, what craft does today. (b) stops the tick in silence, and an item done but not ticked stalls the ones that depend on it. (c) is the strictest: only what the owner said is passed. It costs a check in `start` and one command by hand. With (a), a missing `push` is still `never`. ASK(c): (a) is the smallest and changes nothing for the project, (c) passes no approval the owner did not give; the owner reserved it |
| C3 | `teardown` apart from `integrate` | (a) Never: it is derived, and naming it is an error · (b) It follows unless it is set · (c) It is asked like the others | (a) | Neither split is of use. `integrate=never teardown=always`: craft removes the worktree of an unmerged PR (F-021). `integrate=always teardown=never`: nothing removes it, since craftory cleans only after a merge by the owner (`mergedByOwner` in `src/cleanup.ts`). F-021 needed both at `never`, which (a) gives. The cost: `--policy teardown=…` in an old script now fails. ASK(c): (a) is safe and follows SAF-1, (b) keeps a freedom the flags give today; the owner reserved it |
| C4 | The form of `policy` | (a) `craftory policy [<action>=<verdict>]...`, and it always prints the result · (b) `policy show` and `policy set …` · (c) `policy --approve <action> --refuse <action>` | (a) | The same words as `init --policy` and as craft's flag, one parser. Printing shows that `teardown` moved. Trade-off: syntax-of-an-approval -> same-as-the-flag. Basis: R-071, DOCTRINE(D-1) |
| C5 | Is a change by `policy` journaled | (a) Yes, kind `policy`, with the six approvals and the origin · (b) No, the next launch event shows them | (a) | ORD-4: every order is journaled with its origin. `init` stays out of the journal (R-019). Trade-off: order-that-sets-data -> journaled. Basis: PRD(ORD-4), R-123 |
| C6 | Refusing `push` or `propose` through `policy` | (a) Accepted · (b) Refused, as at `init` | (a) | SAF-1 gives the refusal to `init` and to preflight, so such a record can exist. A narrower approval is never unsafe, and M3 needs one to see a push denied live (SC6). Trade-off: narrowing-below-the-required -> accepted. Basis: PRD(SAF-1, SC6), DOCTRINE(D-1) |
| C7 | An unknown action or verdict, `ask` included | (a) Refused when it is typed · (b) Stored, and craft fails at launch, as today | (a) | An action is approved or not (SAF-1), and SAF-2 passes `always` or `never` only. `ask` would put a question in a background session. Trade-off: bad-approval -> refused-when-typed. Basis: PRD(SAF-1, SAF-2) |
| C8 | `isolate` and `commit`, which craft also knows | (a) Not passed and not accepted · (b) Always passed as `always` | (a) | The table does not list them, and craft approves both by default. A manifest that refuses one was never seen. Trade-off: action-outside-the-table -> left-out. Basis: PRD(SAF-1 table), DOCTRINE(D-1) |
| C9 | `policy` while a `start` runs | (a) It applies from the next `start`, and the command says so · (b) Each launch reads the registry again | (a) | It is how `init` behaves today. A second `start` takes over without losing the run. The line printed avoids a refused merge that still happens in silence. Trade-off: change-during-a-start -> next-start. Basis: DOCTRINE(D-1) |
| C10 | How a test stands in for the terminal | (a) `Invocation` carries the two streams · (b) `Invocation` carries an `ask` function, absent with no terminal | (a) | With (b) the entry must test `isTTY` and build the prompt, which is logic. Trade-off: terminal-seam -> streams. Basis: DOCTRINE(D-3, D-4) |

If the owner picks otherwise: C1 (b) drops `askMissing`, `Ask`, the two streams and C10. C2 (c) adds a check
in `runStart` and the message that names the command. C3 (b) adds `teardown` to `ENTRY` and swaps the two
spreads in `approvalsOf`.

## Test strategy

Vitest, Given/When/Then, `sut`, the existing stubs, a home of its own in each test. `npm test`, then
mutation on the changed lines of `src`. The first red test: `init` with `push=never` registers nothing.

| File | What it proves |
|---|---|
| `test/approvals.test.ts`, new | `approvalsFrom`: each action with each verdict; the bad entries of R7. `approvalsOf`: empty, partial, and a stored `teardown` that differs from `integrate`. `askMissing`: `y`, `YES`, empty, `n`, other text; an action given is not asked |
| `test/init.test.ts` | R1: `push` refused, `propose` refused, both missing; no home is made |
| `test/craft.test.ts` | R4: six flags in order, for a full, a partial and an empty record; the event holds the same |
| `test/scheduler.test.ts` | R4: a hostile election changes no flag |
| `test/cli.test.ts` | R2 with a `PassThrough` whose `isTTY` is true, answered one question at a time; no terminal; R6: show, set, the journal, a second project unchanged; the usage |

**Existing tests whose expectation changes.** On the draft 200 of 612 fail, in ten files. Three causes:

- The exact prompt `/craft:run T-001`, in most of them. A helper in `test/` that gives the prompt of an item
  replaces the literal; it writes the flags out by hand, so that it does not repeat `src`.
- `test/cli.test.ts` gives no `input`, and its bare `init` is now refused. Its helper passes a stream that is
  no terminal, and the two required approvals.
- The error text of a bad `--policy`, and the usage.

The `policy: {}` of the fixtures can stay: the type does not change.

## Out of scope

- The caps in `policy` (F-028).
- The owner's confirmation of `policy` (F-026).
- The guard that enforces the approvals (F-023).
- Preflight, which refuses a project that cannot open a PR (F-030).
- Per-item approvals: the PRD excludes them.

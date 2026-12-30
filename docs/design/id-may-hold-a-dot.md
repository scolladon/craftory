# Design — id-may-hold-a-dot

> Brief: F-051 (BKL-2, SCH-2). A backlog id may hold a dot after its first character, as in `31.12`. The backlog reader,
> the item given to an order, the id an election names and the `cut-mode-<item>` entry all take it.
> Status: self-reviewed ×3

## Context

- **What exists.** Four patterns say what an id is. None takes a dot.

| Place | Pattern today | What `31.12` gives today |
|---|---|---|
| `ITEM`, `src/backlog.ts`:19 | `\w[\w-]*` in the item line | No item. The lint says `not an item line` |
| `PROMPT_WORD`, `src/cli.ts`:130 | `^\w[\w-]*$` | `start`, `accept`, `park` and `skip` throw the usage |
| `WORD`, `src/scheduler.ts`:18 | `[\w-]+` | Two words, `31` and `12`: another item can be elected |
| `ENTRY`, `src/cut-mode.ts`:13 | `cut-mode(?:-\w[\w-]*)?` | `not a cut mode: cut-mode-31.12=split` |

- **`PROMPT_WORD` has a second use.** It also checks the config name (`src/cli.ts`:164).
- **Rulings kept.** R-002, R-003 (an id stays a plain string), R-074, R-078, R-083, R-087 (first line only, exactly one id),
  R-317, R-320.
- **Lesson 003.** An item is one word of the launched prompt. A dot adds no space and no dash, so it adds no flag.
- **Earlier designs.** `backlog-reader-and-lint.md`, `next-item-election.md`, `cut-mode-default-override.md` and
  `auto-accept-every-item.md` quote the old patterns. They are records of their time: they do not change.

## Requirements

1. R1. `- [ ] **31.12** <title>` is read as the item `31.12`. A `deps` line may name it.
2. R2. `start`, `accept`, `park` and `skip` take `31.12`. `accept 31.12` is journaled with that id.
3. R3. An election whose first line names `31.12` elects it, and never an item `31` or `12`.
4. R4. A full stop after an id is not a part of it: `… F-052.` still names `F-052`, and `… 31.12.` names `31.12`.
5. R5. `cut-mode-31.12=split` is taken, and sets the mode of `31.12` only.
6. R6. An id that starts or ends with a dot, or holds two dots in a row, is refused by the reader, the orders and the entry.
7. R7. An id with no dot is read, typed and set as today. The config name is checked as today.
8. R8. The rule in `BACKLOG.md` says it, and `BACKLOG.md` passes the lint.

## Design

```
                       ITEM_ID   \w[\w-]*(?:\.[\w-]+)*      src/backlog.ts, the one rule
                          │
      ┌───────────────────┼─────────────────────┐
      ▼                   ▼                     ▼
  ITEM                ITEM_WORD               ENTRY
  - [ ] **31.12** …   craftory accept 31.12   cut-mode-31.12=split
  src/backlog.ts      src/cli.ts              src/cut-mode.ts

  WORD   [\w-]+(?:\.[\w-]+)*     src/scheduler.ts
  /craft:run 31.12.  ─►  words: craft, run, 31.12  ─►  kept: the ids of the backlog  ─►  31.12
```

### The code

```ts
// src/backlog.ts
// A dot stands inside an id, never at its end: there it ends a sentence.
export const ITEM_ID = /\w[\w-]*(?:\.[\w-]+)*/;
const ITEM = new RegExp(`^- \\[[ x]\\] \\*\\*(${ITEM_ID.source})\\*\\* .+$`);

// src/cli.ts
// The item and the config name are parts of the launched prompt: a space in one would add a flag.
const ITEM_WORD = new RegExp(`^${ITEM_ID.source}$`);   // itemFrom
const CONFIG_NAME = /^\w[\w-]*$/;                      // projectFrom, the pattern of today

// src/cut-mode.ts
const ENTRY = new RegExp(`^(cut-mode(?:-${ITEM_ID.source})?)=(\\w+)$`);

// src/scheduler.ts
const WORD = /[\w-]+(?:\.[\w-]+)*/g;
```

- No function changes, except the name of the constant that `itemFrom` and `projectFrom` test.
- `ITEM_ID` has no `g` flag and no anchor. It is only read through `.source`.
- `WORD` stays apart: it also takes a word that starts with a dash. With `ITEM_ID`, `--config` would give the word
  `config`, and an item of that name would be elected.
- `src/cut-mode.ts` now imports `src/backlog.ts`, which imports nothing: no cycle.
- `deps` needs no change. Its values are split on `,` and compared with the ids read.

### What is an id

Seen on the prototype. The reader, the orders and the entry give the same answer on each row.

| Text | An id |
|---|---|
| `31.12`, `1.2.3`, `v1.2-b`, `31.-1` | yes |
| `.31`, `31.`, `31..12`, `..`, `-31.12`, `31.12 x`, `a/b.c` | no |

A refused one is told as today: `not an item line` by the lint, the usage by an order, `not a cut mode` by `policy`.

### What an election names

Seen on the prototype, on a backlog with the open items `31`, `12`, `31.12`, `31.120`, `F-052`, `x` and `T-003`.

| First line, after `/craft:run` | Ids named today | Ids named after |
|---|---|---|
| `31.12` | `31`, `12` | `31.12` |
| `31.12.`, `31.12...`, `31.12, then stop` | `31`, `12` | `31.12` |
| `31.120` | `31` | `31.120` |
| `31` | `31` | `31` |
| `Do F-052.` | `F-052` | `F-052` |
| `F-052 docs/F-052.md` | `F-052` | `F-052` |
| `31.12 31` | `31`, `12` | `31.12`, `31`: several, so ignored |
| `F-052 with craft 31.12` | `F-052`, `31`, `12` | `F-052`, `31.12`: several, so ignored |
| `x.md` | `x` | none, so ignored |
| `docs/T-003.md` | `T-003` | none, so ignored |
| `F-052.Then stop`, no space after the dot | `F-052` | none, so ignored |
| `31.12-31.120` | `31` | none, so ignored |

- **The cost.** The last four rows name an id today, or a wrong one, and none after. An ignored election is journaled with
  its reason, and the first ready item is built (SCH-1). No wrong item is elected by it.
- The prompt of craft is `/craft:run <entry>` (`skills/run/done.md` of craft 4.3.1), so the id stands alone, as in
  `/craft:run T-002` (`docs/probes/PB7/state/next.prompt`).

### Where else an id goes

| Place | With a dot |
|---|---|
| The launched prompt, `/craft:run … 31.12` | One word. craft reads the entry by the convention of the backlog, with no pattern (`docs/contributing/specs/backlog.md` of craft) |
| The journal, the scope, the budget, the estimates | A string of a JSON line, compared by `===` |
| The key `cut-mode-31.12` of the project record | A whole key of a JSON object. No code splits it on a dot |
| The state directory | `run-` and random characters. No id |
| The run id, and the names of the branch and of the worktree | craft makes them from the topic, in kebab case: they hold no dot |
| `retry 31.12` | Works with no change: `retryFrom` has no pattern, and the item must have a run |
| The name of the session, `toy-31.12-5` | One argument of `claude`, with no shell. craftory compares it whole with the listing |

Not proven: that the installed `claude` keeps a dot in `--name`. No record in `docs/probes` has one, and no session was
launched for this design. To prove it: `claude --bg --name toy-31.12-1` with no prompt, `claude agents --json --all`, then
`claude stop`. `launchSession` finds its session by the short id. Only a start that was killed during a launch
looks for the name.

### The config name does not change

craft takes a config name of the form `^[a-z0-9]+(-[a-z0-9]+)*$` (`engine/src/init-config.js` of craft 4.3.1). One with
a dot stops the run. craftory refuses it at `init`, as today.

### The pages

| Page | Change |
|---|---|
| `BACKLOG.md`:34 | "An id holds letters, digits, `_` and `-`, does not start with `-`, and is used once. It may hold dots, each between two of these characters, as in `31.12`." |
| `docs/lessons/003-one-word-in-a-launched-prompt.md` | `PROMPT_WORD` becomes `ITEM_WORD` and `CONFIG_NAME`, and its line references follow |

`docs/PRD.md` does not change: BKL-2 says "a stable id", SCH-2 "one backlog id".

### Tried

A throwaway copy holds this code.

| Check | Seen |
|---|---|
| The type check, the lint of `src` | Pass |
| The whole suite, 2,665 tests, no test changed | Pass: no existing test tells an id with a dot |
| `docs/BACKLOG.md` of the other project, 341 checkbox lines | 0 read today. 305 read after, 19 of them open, 36 faults: the figures of the brief |
| The same, with `\w[\w.-]*` | The same 305. No id there ends with a dot or holds two in a row |
| `BACKLOG.md` of this repository | The same 64 items before and after |

## Decision candidates

| # | Choice | Alternatives (≤3) | Recommendation | Why |
|---|---|---|---|---|
| C1 | Which dots an id takes | (a) A dot between two other characters: `\w[\w-]*(?:\.[\w-]+)*` · (b) Any dot after the first character: `\w[\w.-]*` | (a) | The brief says "after its first character", and (b) is its widest reading. With (b), `31.` is read as an item that no election can name: its dot reads as a full stop, and with an item `31` beside it the wrong one is elected. (a) refuses `31.` in the lint. Both read the same 305 lines. Level: contract. Trade-off: dot-at-the-end-of-an-id -> refused. Basis: PRINCIPLE(a clear refusal beats a silent wrong result), BRIEF(the four places all take the id). |
| C2 | How an election reads a word that holds a dot | (a) A dot between two characters is in the word, any other ends it: `T-003.md` names nothing · (b) The longest id of the backlog found in the text: `T-003.md` names `T-003` | (a) | (b) reads `31` in `31.12` when the backlog has no `31.12`: a wrong item is elected. (a) ignores it and says so in the journal. A file name as the only sign of the item was not seen. Level: story. Trade-off: word-with-a-dot-in-an-election -> whole-word. Basis: PRINCIPLE(a clear refusal beats a silent wrong result), BRIEF(elects 31.12 and not 31 or 12), R-087, DOCTRINE(D-1). |
| C3 | The config name | (a) It keeps its pattern of today, in a constant of its own · (b) It takes a dot too, with one shared constant | (a) | craft refuses a config name with a dot, so (b) registers a project whose runs all stop. The brief names the item only. Level: contract. Trade-off: config-name-with-a-dot -> refused. Basis: PATTERN(engine/src/init-config.js of craft), BRIEF(the item given to start, accept, park and skip). |
| C4 | Where the rule lives | (a) One exported pattern in `src/backlog.ts`, put in the three others by `.source` · (b) The same text written in each of the three patterns | (a) | The rule had to change in three places at once, which is this item. With (a) an id that is read can be typed. Its cost is one export and two imports. `fieldNamed` already builds a pattern this way. Level: mechanics. Trade-off: rule-of-an-id -> one-pattern. Basis: PRINCIPLE(DRY), R-002, PATTERN(src/backlog.ts). |

## Test strategy

Vitest, Given/When/Then, `sut`, the existing stubs, no live session. The gate is the type check, the lint and the tests.
The first red test: `- [ ] **31.12** <title>` is read as the item `31.12`.

| File | What it proves |
|---|---|
| `test/backlog.test.ts` | R1: `31.12` and `1.2.3` are read with their id and title; `deps: 31.11, 31.12` gives both. In the big `findFaults` test: a sound `31.12`, a `deps` that names it with no fault, and one that names `31` when only `31.12` is there: `unknown dependency: 31`. R6: `.31`, `31.` and `31..12` are `not an item line`. R8: the existing test on `OWN_BACKLOG` |
| `test/cli.test.ts` | R2: `accept 31.12` confirmed at a terminal gives an `accept` line with the item `31.12`; `park` and `skip` too; `start 31.12` launches `promptOf('31.12')`. R6: `accept .31`, `accept 31.` and `accept 31..12` join the table of the usage, with `31.12 --policy integrate=always` (lesson 003). R7: `--config toy.v2` joins the table of the refusals of `init`: `not a config name: toy.v2` |
| `test/scheduler.test.ts` | R3 and R4, on a backlog of its own with `31`, `12`, `31.12` and `F-052`, in that order and all open: `31.12`, `31.12.`, `31`, `Do F-052.`, `docs/F-052.md`, `31.12 31`. Each one by `nextItem` and by `recordElection`. The first ready item is `31`, so an ignored election does not look like an elected `31.12` |
| `test/cut-mode.test.ts` | R5: `cut-mode-31.12=split` gives that key; `cutModeOf` gives `split` for `31.12` and `continue` for `31`. R6: `cut-mode-.31=split`, `cut-mode-31.=split` and `cut-mode-31..12=split` are refused |

Property, in `test/backlog.test.ts` with `seeded`: any text made of `a`, `1`, `_`, `-` and `.` is read as an id exactly when its
parts between the dots are all non-empty and it does not start with `-`. The oracle splits the text on the dot, with no pattern.

Mutation runs on the changed lines, one `--mutate` with all the ranges. What kills the mutants of the patterns:

- The repeat of the dotted part: `T-001` with no dot, `31.12` with one, `1.2.3` with two.
- The repeat inside a part: a second part of two characters, `12`.
- The dot itself: the existing cases `F 9` and `/T-001` stay refused.
- The anchors of the built patterns: the cases with ` --policy integrate=always`, and the existing cases with text before.
- The built patterns are text in a template. Stryker only empties them, so the refused cases above are what proves their detail.

## Out of scope

- The 36 lines that stay faulty in the other project: old lines, ticked or abandoned. The lint names them, `start` passes over them.
- A backlog with no `deps`, `size` or `Evidence` line: its items are built in file order, with no estimate, as today.
- A live run on another project: the evidence is tests against the stub.
- Another character in an id, such as `/`: not asked.
- A check of the typed id against the backlog: R-083 settles it.

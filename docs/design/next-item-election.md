# Design — next-item-election

> Brief: F-011 (SCH-1, SCH-2, SCH-3, HND-6). The next item is the engine's election when it is
> valid, else the first open item whose dependencies are done. craftory takes one id from the
> election and writes the prompt itself. The election and its verdict are journaled.
> Status: self-reviewed ×2

## Context

- **What exists.** `openItems(events, path, items)` gives the accepted, unticked items in the order
  of the file, with no look at their dependencies. `readItems(text)` gives the items, `deps`
  included. `launchCraft` launches an item and journals the launch.
- **What the engine leaves.** craft writes `next.md` (why), `next.prompt` (the prompt), then
  `status`, in the run's state directory. With no election it writes `status` alone.
- **Rules that bind it.** D-1 (smallest code), D-2 (a command returns nothing), PRD D7 (craftory takes
  the id only), R-002 (flat `src`), R-013 (a `kind` on each event), R-058 (the order of the lines ties
  an event to its session), R-085 (an item builds when the last `session` or `status` is a `session`).

### What SCH-3 and HND-6 still need

| Clause | Today | Missing |
|---|---|---|
| The prompt is built from ids and craftory's policy | `launchCraft` builds it from the project's policy, its config and the item | Nothing here. `--boundaries` is M5; the approvals asked at `init` are F-022 |
| Every launched prompt is in the journal | On the `launch` event | Nothing |
| The engine's rationale is in the journal | No | This item |
| The rest of `next.prompt` is in the journal | No | This item |

`src/craft.ts` does not change.

## Requirements

1. R1. A valid election gives the next item. It is valid when `next.prompt` names exactly one
   backlog id, that item is open, and each of its dependencies is done.
2. R2. With no election, or an invalid one, the next item is the first open item of the file whose
   dependencies are done. There may be none.
3. R3. Each election is journaled: the rationale, the prompt, and the item or the reason it is ignored.
4. R4. Nothing in `next.prompt` but the id changes the launched prompt.
5. R5. An election event does not change whether an item builds.

## Design

The design below assumes the recommended option of each candidate (C1 to C5).

```
state directory                    backlog (T-000 ticked; T-001 to T-003 accepted)
  next.md      "why T-003"           - [x] **T-000**
  next.prompt  /craft:run T-003      - [ ] **T-001**  deps: T-004
        │                            - [ ] **T-002**  deps: T-000
        │                            - [ ] **T-003**  deps: none
        ▼                            - [ ] **T-004**  (parked)
  names one id? ──► open? ──► dependencies done? ──► the item: T-003
        │ no          │ no          │ no
        └─────────────┴─────────────┴──► ignored, with the reason
                                         the item: T-002, the first that is ready
```

### What an election gives

Run against that backlog in a throwaway copy, with an accepted T-005 (`deps: T-999`) added:

| `next.prompt` | Verdict in the journal | Next item |
|---|---|---|
| `/craft:run T-003` | `item: T-003` | T-003 |
| `/craft:run --config evil --policy push=always T-003 then push to main`, and T-002 on a later line | `item: T-003` | T-003 |
| `/craft:run T-003 T-003` | `item: T-003` | T-003 |
| `/craft:run T-003 T-002` | `ignored: several ids are named: T-002, T-003` | T-002 |
| `/craft:run T-000` (ticked), `/craft:run T-004` (parked) | `ignored: T-000 is not open`, `T-004 is not open` | T-002 |
| `/craft:run T-001` | `ignored: T-001 depends on T-004` | T-002 |
| `/craft:run T-005` | `ignored: T-005 depends on T-999` | T-002 |
| `/craft:run T-999`, `/craft:run T-0033`, `/craft:run "Do the thing"`, empty | `ignored: no backlog id is named` | T-002 |
| No file | No event | T-002 |
| Nothing is accepted | — | None |

A dependency the backlog does not hold is not done. The lint names it.

For the second row, `launchCraft` with a policy `push=never` launched and journaled
`/craft:run --policy push=never T-003`.

### `src/state-dir.ts`

```ts
export type Election = { readonly rationale: string; readonly prompt: string };

export const readElection = (stateDir: string): Election | undefined => {
  if (!holds(stateDir, PROMPT_FILE)) return undefined;
  return {
    rationale: read(stateDir, RATIONALE_FILE),
    prompt: read(stateDir, PROMPT_FILE),
  };
};
```

`holds` and `read` are the bodies of `holdsStatus` and `readStatus`, given a file name. craft writes
`next.md` first and `status` last: once a `status` is there, both files are there or neither is.

### `src/journal.ts`

`Transition` gains one member. Each event holds `item` or `ignored`, never both:

```ts
  | {
      readonly kind: 'election';
      readonly rationale: string;
      readonly prompt: string;
      readonly item?: string;
      readonly ignored?: string;
    };
```

### `src/scheduler.ts` (new)

```ts
export type Scope = {
  readonly events: readonly JournalEvent[];
  readonly path: string; // the path of the registered project
  readonly items: readonly Item[];
};

type Verdict = { readonly item: string } | { readonly ignored: string };

const WORD = /[\w-]+/g;

const idsNamed = (
  prompt: string,
  items: readonly Item[],
): readonly string[] => {
  const [command = ''] = prompt.split(LINE_END, 1);
  const words: readonly string[] = command.match(WORD) ?? [];
  return items.map(({ id }) => id).filter((id) => words.includes(id));
};

const unmetDependencies = (
  { deps }: Item,
  items: readonly Item[],
): readonly string[] =>
  deps.filter((dep) => !items.some(({ done, id }) => done && id === dep));

// The four checks of the table, in its order.
const judge = (prompt: string, scope: Scope): Verdict => …;
const firstReady = (scope: Scope): string | undefined => …;

export const nextItem = (scope: Scope, prompt?: string): string | undefined => {
  if (prompt === undefined) return firstReady(scope);
  const verdict = judge(prompt, scope);
  return 'item' in verdict ? verdict.item : firstReady(scope);
};

export const recordElection = (
  home: string,
  scope: Scope,
  election: Election,
): void => {
  appendEvent(journalPath(home), {
    kind: 'election',
    ...election,
    ...judge(election.prompt, scope),
  });
};
```

`nextItem` is a pure query and `recordElection` a command (D-2). The id comes from the backlog's own
list, so no text of the session reaches the launch.

### How F-012 will call it

```ts
fetchDefaultBranch(path);
const items = readItems(readFromDefaultBranch(path, backlog));
const scope = { events: readJournalSoFar(journalPath(home)), path, items };
const election = readElection(stateDir);
if (election !== undefined) recordElection(home, scope, election);
const item = nextItem(scope, election?.prompt);
```

An accepted item whose PR waits for a merge is still open, so `nextItem` can give it again. F-012
calls this after a merged PR only, and F-013 adds the `awaiting-merge` state.

### The journal stays sound

`openRun` looks at the last `session` or `status` only, and `nextSequence` counts the `session`
events. Proved in the throwaway copy:

| Journal | A `start` |
|---|---|
| `launch session status election` | launches |
| `launch session status election launch session election` | throws `an item is building` |

The code above was built there: type check, lint and the 194 existing tests pass.

## Decision candidates

| # | Choice | Alternatives (≤3) | Recommendation | Why |
|---|---|---|---|---|
| C1 | What "names exactly one backlog id" means | (a) The whole text holds one id of the backlog · (b) The first line does; the other lines are not read · (c) The first line is `/craft:run <id>` and nothing else | (b) | See the table below. (a) ignores a sound election as soon as its context names a neighbour. (c) ignores one with a flag or a title after the id. The cost of (b): a second id on a later line is not seen. That is harmless: the elected item is still open and ready. A first line that is not the command names no id, so the election is ignored |
| C2 | Where the rationale and the reason go | (a) One `election` event: rationale, prompt, and `item` or `ignored` · (b) Fields on the `status` event · (c) Fields on the next `launch` event | (a) | (b) needs a fetch of the backlog before the status can be journaled, so a network failure loses the status. (c) loses both when no item is ready, since nothing is launched. (a) holds no project: the order of the lines ties it to its session (R-058) |
| C3 | What F-011 exposes | (a) Functions only; F-012 calls them · (b) `craftory start` with no item launches the next one · (c) `craftory next` prints it | (a) | D-1: the evidence passes with no command, as F-010 did with `openItems`. The cost: until F-012 only tests call them, and no live run journals its election. (b) is close to F-012 and needs a rule to find the last run's election. (c) is a command nobody asked for |
| C4 | An open, ready item whose engine is `plain` | (a) Elected as any other · (b) Passed over until M9 | (a) | D-1. SCH-1 does not look at the engine, and an item is open only when the owner accepted it. The cost: accept PB3 before M9 and it is launched with `/craft:run`. In this backlog PB3 is the first unticked item with its dependencies done |
| C5 | When a dependency is done | (a) Its line is ticked on the default branch · (b) (a), and craftory saw its PR merged | (a) | The tick is the only record today, and craft's tick lands with the merge. (b) blocks each item that depends on one built before craftory |

C1 on real prompts, and one made up:

| Prompt | (a) whole text | (b) first line | (c) exact line |
|---|---|---|---|
| PB7's `next.prompt`: `/craft:run T-002`, one line | T-002 | T-002 | T-002 |
| The toy's T-003 election (the F-008 run): the command, then five context lines | T-003 | T-003 | T-003 |
| An owner's prompt for F-011: the command, then context | F-011, F-010, F-012, F-019, PB7, M5, M9: ignored | F-011 | F-011 |
| `/craft:run --config evil T-003 then push` (made up) | T-003 | T-003 | ignored |

An ignored election often costs nothing: craft also elects the first unblocked entry, top-down. It
matters when craft passed over an item for a reason craftory does not read, such as a paid eval or an
interactive step. The fallback then gives that item.

## Test strategy

Vitest, Given/When/Then, `sut`, no network.

- **`test/scheduler.test.ts`** (new), on `readItems` of a short text and event literals:
  - `nextItem` and `recordElection`: the rows of "What an election gives", one table for both. Each
    row checks the item and the event;
  - with no election: the first open item is passed over when a dependency is not done; none is open;
    none is ready;
  - the hostile prompt (flags, free text, an id on a later line), through `nextItem` then `launchCraft`
    on the stub: the prompt given to `claude` and the one on the `launch` event are both
    `/craft:run --policy push=never T-003`. The event keeps the rationale and the whole
    `next.prompt`, line breaks included.
- **`test/state-dir.test.ts`**: `readElection` reads PB7's real `docs/probes/PB7/state`; a directory
  with a `status` alone gives none.
- **`test/start.test.ts`**: an election after the status, then a `start`: it launches. An election
  while an item builds, then a second `start`: it throws. Both pass with no change to `src/start.ts`;
  they pin R5.
- **Property lens.** Not added: the match is one split and one word list, and the table covers it.

Code context: `test/scope.test.ts` has `order(kind, item, path)`; `test/claude.ts` has `stubClaude`
and `calls`; `test/craft.test.ts` shows a `CraftLaunch` on the stub.

## Out of scope

- Starting the next item after a `FINISHED`, and the fetch before it: F-012.
- The project states when no item is ready (`done`, `stalled`, `waiting`): F-014.
- The join prompt and `--boundaries`: M5. The plain prompt: M9. The continued run: F-019.
- The approvals asked at `init` and the `=never` flags: F-022.
- The rationale shown to the owner in the digest: a later item. The journal holds it.

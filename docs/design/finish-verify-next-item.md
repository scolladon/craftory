# Design — finish-verify-next-item

> Brief: F-012 (H1, H2, HND-4, CUT-1). On `FINISHED <url>` craftory asks the VCS host about the PR:
> merged makes the item done, open `awaiting-merge`, closed `blocked`. After a done item it stops the
> session, elects, and starts the next item in a fresh session. A state directory that already holds
> a `status` refuses the launch.
> Status: self-reviewed ×2

## Context

- **What exists.** `start` settles a run nobody waited for, launches one item, waits for its `status`,
  journals it and the run id, then returns. It never looks at the PR and never stops the session.
  `nextItem`, `recordElection`, `readElection`, `fetchDefaultBranch` and `openItems` exist. Only
  tests call them, `fetchDefaultBranch` aside (the lint).
- **What is missing.** The look at the PR, the stop, a record of what became of the item, the loop.
- **Rules that bind it.** D-1 (smallest code), D-2 (a command returns nothing), D-3 (a value is an
  argument), D-4 (the entry holds no logic), R-002 and R-042 (no port while a stub executable
  works), R-013 (a `kind` on each event), R-056 (the launch is journaled first), R-067 (a run that
  does not finish exits 1), R-082 (an event names its project by path), R-085 (an item builds when the
  last `session` or `status` is a `session`), R-086, R-089, R-091 (a dependency is done when ticked).

## Requirements

1. R1. `FINISHED <url>` marks the item done only when `<url>` is a merged PR of the project.
2. R2. An open PR makes the item `awaiting-merge`. A closed PR, or a url that is not a PR of the
   project, makes it `blocked`. Neither is ever elected again without an order of the owner.
3. R3. After a done item, craftory stops its session, elects, and launches the next item in a new
   session with a new state directory. No input is needed between two items.
4. R4. The loop ends when no item is ready. It never builds the same item twice by itself.
5. R5. When the VCS host cannot be asked, nothing is journaled and the next `start` asks again.
6. R6. A state directory that holds a `status` refuses the launch, and nothing is journaled.

## Design

The design below assumes the recommended option of each candidate (C1 to C11).

```
craftory start [T-001]
   │
   ▼
 settle a missed run ──► item given? ──no──► fetch, first ready item ──none──► exit 0
                              │ yes                    │
                              ▼                        ▼
        ┌────────────► launch in a new state directory ◄───────────┐
        │                     │ status: FINISHED …/pull/1          │
        │                     ▼                                    │
        │              gh pr list: state of …/pull/1               │
        │                     │                                    │
        │     MERGED ─────────┼───────── OPEN / CLOSED / not listed
        │        ▼                              ▼                  │
        │   journal: status, done     journal: status,             │
        │   claude stop               awaiting-merge or blocked    │
        │        ▼                    claude stop, exit 1          │
        │   fetch, elect ── T-003 ─────────────────────────────────┘
        │        │ none
        │        ▼
        │     exit 0
```

### What `gh` gives, pinned

gh 2.108.0, read-only calls, in the checkout of `scolladon/craftory-toy` (PRs 1 and 2, merged).
`gh pr view` was given `--json state,url`.

| Call | Output | Exit |
|---|---|---|
| `gh pr view <toy>/pull/2` | `{"state":"MERGED","url":"https://github.com/scolladon/craftory-toy/pull/2"}` | 0 |
| `gh pr view https://github.com/cli/cli/pull/1`, **from the toy** | `{"state":"MERGED","url":"https://github.com/cli/cli/pull/1"}` | **0** |
| `gh pr view <toy>/pull/2/files`, and with `?x=1`, `#issuecomment-1`, `http:` or another case | PR 2, with its canonical url | 0 |
| `gh pr view <toy>/pull/9999` | `GraphQL: Could not resolve to a PullRequest with the number of 9999.` | 1 |
| `gh pr view https://example.test/toy/pull/1` | `no pull requests found for branch "https://example.test/toy/pull/1"` | 1 |
| `gh pr list --state all --limit 100 --json state,url` | `[{"state":"MERGED","url":"…/pull/2"},{"state":"MERGED","url":"…/pull/1"}]`, newest first | 0 |
| The same list on `cli/cli` | 100 entries in 0.64 s: 33 `CLOSED`, 44 `MERGED`, 23 `OPEN` | 0 |
| The list with the host unreachable (a dead proxy) | `proxyconnect tcp: … connection refused` | 1 |
| The list with a bad token | `HTTP 401: Bad credentials` | 1 |
| The list outside a repository, or with no remote | `not a git repository`, `no git remotes found` | 1 |

Three facts decide the design:

- `gh pr view <url>` follows the url to **any** repository. A session that names a merged PR of
  another project would pass.
- `gh pr view` exits 1 both for a PR that does not exist and for a host that cannot be reached.
- `gh pr list` in the checkout lists the PRs of that project only. A PR of another project is
  absent from an answer that exits 0; a dead host exits 1.

A draft is `OPEN`. The url in PB7's `status` is the canonical one, so an exact match finds it.

### What `claude stop` does, pinned

| Point | Seen | Source |
|---|---|---|
| Argument | the short id. The conversation is kept | `claude stop --help`, 2.1.355 |
| Effect | `SessionEnd` with `reason: other`; the entry stays listed as `done`, with no `pid` | PB2, PB7, F-008 |
| An id no session has | `No session matching 'zzzzzzzz'.`, exit 1 | run for this design |
| A session still in its last turn | **Not pinned.** The three probes stopped an idle session. In F-008 the last `Stop` came 8.8 s after the `status`, so the loop stops the session inside that turn | F-008, finding 3 |

craft closes its ledger, then writes `next.md`, `next.prompt` and last `status`. In F-008 no tool ran
after the one that wrote it. What the stop cuts is the closing text. F-021, the live run, pins it.

### `src/vcs-host.ts` (new)

```ts
type PullRequest = {
  readonly url: string;
  readonly state: 'MERGED' | 'OPEN' | 'CLOSED';
};

export type Outcome = 'done' | 'awaiting-merge' | 'blocked';

const NEWEST_PULL_REQUESTS = [
  ...['pr', 'list', '--state', 'all', '--limit', '100'],
  ...['--json', 'state,url'],
];
const OUTCOMES = {
  MERGED: 'done',
  OPEN: 'awaiting-merge',
  CLOSED: 'blocked',
} as const;

// execFileSync(gh, NEWEST_PULL_REQUESTS, { cwd: checkout, encoding: 'utf8' }), parsed
const pullRequestsOf = (gh: string, checkout: string): readonly PullRequest[] => …;

export const outcomeOf = (
  gh: string,
  checkout: string,
  url: string,
): Outcome => {
  const pullRequest = pullRequestsOf(gh, checkout).find(
    (listed) => listed.url === url,
  );
  return pullRequest === undefined ? 'blocked' : OUTCOMES[pullRequest.state];
};
```

No text of the session reaches `gh`. Run against the real `gh` in the toy checkout: `/pull/1` gives
`done`; `/pull/9999`, `/pull/2/files` and `https://github.com/cli/cli/pull/1` give `blocked`.

### `src/journal.ts` and `src/scope.ts`

The `accept | park` member of `Transition` takes three more kinds, and the `launch` member two fields:

```ts
  | {
      readonly kind: 'launch';
      readonly path: string; // the path of the registered project
      readonly item: string;
      … // prompt, flags, approvals, stateDir: unchanged
    }
  | {
      readonly kind: 'accept' | 'park' | 'done' | 'awaiting-merge' | 'blocked';
      readonly path: string;
      readonly item: string;
    }
```

`standingOf` gives the last of these five events on the item, so `openItems` drops a done, an awaited
and a blocked item with no change of its own:

```ts
const STANDINGS = {
  accept: 'accepted',
  park: 'parked',
  done: 'done',
  'awaiting-merge': 'awaiting-merge',
  blocked: 'blocked',
} as const;

type StandingKind = keyof typeof STANDINGS;
type StandingEvent = Extract<JournalEvent, { readonly kind: StandingKind }>;

export type Standing = (typeof STANDINGS)[StandingKind] | 'proposed';

const setsStanding = (event: JournalEvent): event is StandingEvent =>
  event.kind in STANDINGS;
```

| Last event on T-001 | Its line | Elected again? | Its dependents |
|---|---|---|---|
| `done` | ticked | No | Ready |
| `done` | **not ticked** | No | Wait (R-091) |
| `awaiting-merge` | not ticked | No | Wait |
| `awaiting-merge`, then the owner merges by hand | ticked by the merge | No | Ready at the next `start`, with no need of F-013 |
| `blocked` | not ticked | No | Wait |
| `blocked`, then `craftory accept T-001` | not ticked | Yes | Wait |

Each turn of the loop needs a `done` event, and a done item is not open. So the loop runs at most once
per accepted item, whatever the backlog says, unless the owner accepts an item again meanwhile.

The url is on the `status` event just before (R-058). `openRun` ignores the new kinds: R-085 holds.

### `src/session-host.ts` and `src/craft.ts`

```ts
export const stopSession = (
  claude: string,
  checkout: string,
  shortId: string,
): void => {
  execFileSync(claude, ['stop', shortId], { cwd: checkout });
};
```

`createStateDir` makes a new, empty directory by `mkdtemp`: `start` cannot meet a stale one today.
`launchCraft` takes the directory from its caller, so the guard sits there, on its first line, before
the launch is journaled:

```ts
if (holdsStatus(stateDir))
  throw new Error(`the state directory already holds a status: ${stateDir}`);
```

### `src/start.ts`

`Start` gains `gh: string`, and `item` becomes `string | undefined`. `OpenRun` gains `shortId`, `path`
and `item`: `openRun` returns `{ ...last, ...launch }`.

```ts
type End = { readonly status: Status; readonly outcome: Outcome | undefined };

// Throws "an item is building" with no status, as today. Asks gh on a finished status only.
const endOf = (gh: string, run: OpenRun): End => …;

const recordEnd = ({ claude, gh, home }: Start): void => {
  const run = openRun(home);
  if (run === undefined) return;
  const { path, item, shortId, fullId } = run;
  const { status, outcome } = endOf(gh, run);
  const journal = journalPath(home);
  appendEvent(journal, { kind: 'status', status });
  if (outcome !== undefined) {
    appendEvent(journal, { kind: outcome, path, item });
    stopSession(claude, path, shortId);
  }
  recordRunId(home, fullId);
};

// 'the run did not finish: …', as today; else '<item> is <standing>: …' unless it is done.
const refuseUndone = (run: Start, item: string, content: string): void => …;

// The sequence of the F-011 design: fetch, read the items, read the journal.
const freshScope = ({ home, project }: Start): Scope => …;

const elect = (run: Start, election?: Election): string | undefined => {
  const scope = freshScope(run);
  if (election !== undefined) recordElection(run.home, scope, election);
  return nextItem(scope, election?.prompt);
};

const build = async (run: Start, item: string, stateDir: string): Promise<void> => {
  launchCraft({ ...run, item, stateDir });
  await statusWritten(stateDir);
  recordEnd(run);
  refuseUndone(run, item, readStatus(stateDir));
};

export const start = async (run: Start): Promise<void> => {
  recordEnd(run);
  let item = run.item ?? elect(run);
  while (item !== undefined) {
    const stateDir = newStateDir(run.home);
    await build(run, item, stateDir);
    item = elect(run, readElection(stateDir));
  }
};
```

The missed run may be of another project: its `path` and `item` come from its own `launch` event, not
from the arguments of this `start`.

### Where it can fail

| What fails | The journal ends with | The next `start` |
|---|---|---|
| `gh` (host, login) | `session` | Reads the same `status`, asks again, then goes on. A `start <item>` that names the item just settled as `done` builds it again (R-100: the item given picks the first) |
| `claude stop` | `status`, `done` | Goes on. The session may still be listed, idle |
| The run id (no recorded event) | `status`, `done` | Goes on, as today |
| `git fetch`, or the backlog read | `status`, `done`, `run` | Goes on with the first ready item. The engine's election is lost |
| The next launch is refused | `… election`, `launch` | Goes on with the first ready item, as today |

Limits, each left to its item:

- Between the `status` event and the next `session` event no item is building in the journal. A second
  `start` typed in those seconds launches too. That exists today, for a shorter time: F-017.
- An item that ends `BLOCKED`, `YIELDED` or unknown keeps its standing, `accepted`. The command exits
  1. A `start` with no item then gives the same item again, as `start T-001` does today: F-014.
- A `FINISHED` that names an older merged PR of the same project passes. Its item is marked done, its
  line is not ticked, and its dependents wait.

### `src/cli.ts` and `craftory.ts`

`Invocation` gains `gh: string`; the entry passes `'gh'`, as it passes `'claude'`. The usage reads
`craftory start [<item>]`. `start` with no argument gives `item: undefined`; else `itemFrom(args)`.

### Tried

A throwaway copy holds the code above. `npm test` passes there: type check, lint, 237 tests, of which
7 are new. What the new ones ran, on real git repositories, a stub `claude` and a stub `gh`:

| Case | Seen |
|---|---|
| Three accepted items; the first run elects T-003 | Prompts: T-001, T-003, T-002. Calls: `--bg`, `agents`, `stop`, three times, each `stop` with its own short id. Three state directories |
| T-001's PR is `OPEN`, `CLOSED`, or of another project | Exit with `T-001 is awaiting-merge`, `is blocked`, `is blocked`. No `done` event. A `start` with no item launches T-002 |
| T-001 and T-002 merged, their lines left unticked | T-001, T-002, then the end. T-003, which depends on T-001, is not launched |
| The same, with a done item left open in `openItems` | T-001, T-001, T-001, T-001: **the endless loop** |
| `gh` exits 1, then answers `OPEN` | The journal stays at `session`. The next `start` appends `status`, `awaiting-merge`, `run`, then launches T-002 |
| `launchCraft` on a directory that holds a `status` | It throws. There is no journal |

The mutation step on the five files it changes gives 92 %. 13 of the 20 mutants left are in
`src/vcs-host.ts`: the draft tests did not check the arguments given to `gh`. The test strategy
closes that gap, and two more the step showed: the `election` event and the directory of the stop.

## Decision candidates

| # | Choice | Alternatives (≤3) | Recommendation | Why |
|---|---|---|---|---|
| C1 | The shape of the VcsHost port | (a) One function in `src/vcs-host.ts`, given the path of the `gh` executable; the tests run a stub `gh` · (b) A `VcsHost` type, a `gh` adapter and an in-memory fake | (a) | R-002, R-042: a stub executable runs, so no test needs the seam. It also tests the arguments and the parsing. F-013's evidence already says "a stub `gh`". The cost: the backlog entry says "port", and this is a function |
| C2 | How the url is checked | (a) `gh pr list` in the checkout, the 100 newest PRs, the exact url looked up · (b) `gh pr view <number>` in the checkout, then its url compared · (c) `gh pr view <url>`, then its repository compared with `gh repo view` | (a) | One call, and no text of the session reaches `gh`. It tells "not a PR of the project" from "host not reached"; `gh pr view` exits 1 for both. The cost: a PR older than the 100 newest reads as not of the project. F-013, which watches a PR for days, may need (b) |
| C3 | A url that is not a PR of the project | (a) The item is `blocked` · (b) craftory throws and journals nothing | (a) | F-013 already sends such a PR to the blocked path. With (b) the bad `status` stays, so each later `start` throws, for every project |
| C4 | Which events hold done, awaiting-merge and blocked | (a) Three kinds, `done`, `awaiting-merge`, `blocked`, with `path` and `item`, read by `standingOf` beside `accept` and `park` · (b) One `outcome` event with a field for the state · (c) No event: done is the tick, the others are derived from the last `status` | (a) | `openItems` and `nextItem` need no change, and `accept` re-opens an item. (b) is the same data with one more branch in `standingOf`. (c) asks `gh` again at each election and loses the PR's state at that time |
| C5 | A merged PR whose line is not ticked | (a) The `done` event closes the item for craftory; its dependents wait for the tick · (b) craftory throws and names the line · (c) The tick alone decides | (a) | (c) is the endless, paid loop, reproduced above. (a) comes free with C4. The cost: nothing tells the owner that the tick is missing; its dependents just do not start |
| C6 | How a missed run finds its project and item | (a) The `launch` event also holds `path` and `item` · (b) They are parsed from the prompt and the arguments of the new `start` · (c) A missed run gets no outcome | (a) | The new `start` may be for another project. With (c) a missed run with an open PR is built again. The two fields cannot be added to old lines later (D-1, counter-cases R-013 and R-065). R-065 did the same with `stateDir` |
| C7 | When `gh` is asked | (a) Before the `status` is journaled · (b) After it | (a) | With (a) a failed `gh` leaves the run open, and the next `start` asks again. With (b) an item with an open PR stays `accepted` and is built twice. The cost of (a): while `gh` fails, no `start` launches anything. Without `gh` craftory cannot verify anything either |
| C8 | When the session is stopped | (a) On each read `FINISHED`, whatever the PR's state, once the outcome is journaled · (b) After a done item only · (c) On every read `status` | (a) | H2 stops the session on `FINISHED`. With (b) an idle session is left behind for an open or closed PR. (c) is the path of F-014. F-016 keeps: the stop's own event with its cause, the leftover processes, the resume after a crash. The cost: the stop comes inside the session's last turn, and that is not pinned live |
| C9 | What `craftory start` does | (a) `start` loops from the first ready item; `start <item>` builds that item first, open or not (R-086), then loops · (b) `start` loops; `start <item>` builds that item and returns · (c) `start <item>` only, then loops | (a) | One path and no branch. S1 of the PRD types `craftory start` with no item. The cost: no command builds just one item; `park` the others for that. After a missed run, `start` takes the first ready item and does not read that run's election: F-017 owns the interrupted hand-off |
| C10 | What ends the loop | (a) No ready item: return, exit 0, nothing printed. An item that is not done: throw, exit 1 · (b) The same, but no ready item also throws when open items remain · (c) After an open or a closed PR, go on with the next ready item | (a) | R-067 for the throw. The project states and their text, `done`, `stalled` and `waiting`, are F-014; (b) is a part of them. (c) is `on-blocked: next`, and the PRD's default is `ask`. The cost: `start` with nothing accepted exits 0 in silence until F-014. The next `start` goes on past the item in both cases |
| C11 | Where a stale state directory is refused | (a) In `launchCraft`, before the launch is journaled · (b) In `start`, after `createStateDir` · (c) Nowhere: `mkdtemp` is always new | (a) | `launchCraft` is where a caller gives the directory. (b) checks a directory made one line above: no test can reach it. (c) does not meet the evidence |

## Test strategy

Vitest, Given/When/Then, `sut`, no network. `npm test` and the mutation step cover it.

- **`test/gh.ts`** (new): `stubGh(root, ...listed)` writes `<root>/gh`, a sh file that appends its
  directory and arguments to a record, then prints the listing. A listing file that is removed makes
  it exit 1, as the real one does. `ghCalls(root)` reads the record. The stub `claude` is a Node file
  since it has modes (R-047); this one has none.
- **`test/vcs-host.test.ts`** (new): the three states; a PR that is not listed; the exact arguments and
  the directory; a failing `gh` throws.
- **`test/loop.test.ts`** (new): the hermetic end-to-end test. It holds the rows of "Tried".
  - It also checks what the draft missed: the `election` event is in the journal, between the `run` of
    T-001 and the `launch` of T-003, and `stop` runs in the project's directory.
  - A bare remote and a clone, from `test/git.ts`. For each run the test plays the session: it
    publishes the ticked backlog, calls `endTurn` and `writeStatus`, then advances one poll.
  - **Distinct ids.** The loop needs one full id per session, else "each `stop` names its own session"
    proves nothing. `stubClaude(root, 'ok', id)` rewrites the same file, so the test calls it with
    the next id before it advances the poll. `test/claude-stub.ts` does not change: its first eight
    characters are the short id, and it answers `stop` with exit 0.
- **`test/scope.test.ts`**: `standingOf` for each new kind; `accept` after `blocked` re-opens. Its
  `order(kind, item, path)` helper takes the new kinds.
- **`test/craft.test.ts`**: the stale directory: it throws, no journal, no call to `claude`. The
  `launch` event expects `path` and `item`.
- **`test/start.test.ts`**: `beforeEach` needs a checkout with a remote and a backlog of one ticked
  item, so that the loop ends after each run. The expected journals gain `done`. A missed run of
  another project gets its outcome under its own path.
- **`test/cli.test.ts`**: `start` with no item launches the first ready one. The `[['start']]` row
  leaves the usage table. The checkout needs a remote. `runEntry` needs `git` on its `PATH`: today
  it holds the temporary directory alone.
- **`test/journal.test.ts`, `test/session-host.test.ts`**: the `launch` literals gain `path` and `item`.
- **Property lens.** Not added: the only match is an equality.

## Out of scope

- Watching an `awaiting-merge` PR, and `BLOCKED integrate: not merged <pr>`: F-013.
- The other `BLOCKED` ends, an unknown verb, the project states and their text: F-014.
- The stop's event and cause, leftover processes, the resume after a crash: F-016.
- A hand-off cut at any step, and two `start` at once: F-017.
- The worktree and the branch a run leaves: F-020.
- The done-check of HND-4, for an item with no PR: the plain engine, M9.
- A message to the owner when an item waits or is blocked: F-038. The error text says it until then.

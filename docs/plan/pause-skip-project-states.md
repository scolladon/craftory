# Plan — pause-skip-project-states

> Source: design doc `docs/design/pause-skip-project-states.md` · Rulings `R-115 to R-127`
> The plan is the implementation script AND the knowledge handoff. Part agents start
> with zero context: whatever a part block omits is paid later as agent rediscovery.
> `plan-lint.sh` enforces the schema below — the plan phase cannot close without it.

Four parts, one after the other, in one working tree and one PR. Each ends on a green gate.

```
Part 1  every end of a run ──► {blocked | halted, reason}, session stopped     R1, R2, skipped of R5
Part 2  the five states, read from the journal and the backlog (nothing calls it)
Part 3  start tells them, honours a pause, journals its order                  R3, R4 but --now
Part 4  craftory skip, pause, pause --now, origin on accept and park           R4 to R7
```

Why four: three parts would hold 8, 9 and 14 files, over the ceiling of six. src/start.ts and
test/loop.test.ts are in Parts 1 and 3: first what ends a run, then what is told of it. src/journal.ts gains
its kinds where the first code uses them. The `start` and `state` lines land together in Part 3, so the lists
of expected kinds change once. test/orders.ts (Part 2) builds the `accept` and `park` fixtures of four test
files, so their `origin` is one line in Part 4.

The four parts were built in a throwaway copy, with these tests. Each RED reason, each list of tests that
change and each test count is the one observed.

Rules, for each part:

- Write all the RED tests of the part, see each stated failure, then write the GREEN. The tests come first
  and decide. The code blocks passed them; write less when less passes. A `GUARD` row passes already: write
  it with the others, and expect no failure.
- Vitest does not check types. At a RED the type check can fail; the gate runs at the end of the part.
- No backlog, ruling, phase or probe number as a reference in code, comments, test titles or the commit.
  Ids as fixture data are fine. No suppression comment, no `as never`, no `any`.
- A function has at most 20 lines, a nesting of at most 2, and no boolean parameter. A function that writes
  returns nothing; a query writes nothing.
- No real wait: fake timers and stubs only, as in test/loop.test.ts. Titles are Given/When/Then, the body
  is AAA, the subject is `sut`.
- Do not run `craftory.ts` by hand: it would use your real home and launch a paid session. Do not call the
  real `gh` or `claude`.
- Give `--no-ext-diff` to `git diff` and `git show`. Stage the files of the part by name. The commit is one
  line, with no body and no trailer.
- Do not edit the present test helpers (test/claude.ts, test/claude-stub.ts, test/gh.ts, test/git.ts,
  test/session.ts), BACKLOG.md or the docs.
- Every new export is **internal**: the package is private and has no barrel. The one public surface is the
  command line. Its gate is the usage text in src/cli.ts and the regular expression that pins it in
  test/cli.test.ts, both in Part 4.

Helpers, read-only, all in test/:

- claude.ts: `stubClaude(root, mode, fullId): string`. Mode `ok` launches only; `finished` also ends the run
  at once; `unstoppable` fails on `stop`. The short id is the first 8 characters of `fullId`. `calls(root)`
  gives each call with `args` and `cwd`; it throws when there was none.
- gh.ts: `stubGh(root, ...{ state, url })`, `breakGh(root)`, `ghCalls(root)`.
- git.ts: `createAuthor(root, branch)`, `publish(author, file, text)`, `remoteIn(root)`, `git(dir, ...args)`.
- session.ts: `endTurn(launchArgs, fullId)`, needed before a status since `recordRunId` reads its event;
  `writeStatus(launchArgs, content)`, `writeElection(launchArgs, rationale, prompt)`.
- Inside test/loop.test.ts: `launched()`, `endSession(session, content)`, `finish(session, state)`,
  `decide(state)`, `publishTicked(...ids)`, `prompts()`, `kinds()`, `callsOf(command)`. Its backlog is T-001,
  T-002, and T-003 which depends on T-001; all three are accepted. `console.log` is muted.

## Part 1 — Every end of a run gives its item an outcome

### Context

- `src/journal.ts`: the union `Transition`. Today one member holds
  `kind: 'accept' | 'park' | 'done' | 'blocked'`.
- `src/scope.ts`: `STANDINGS`, `standingOf(events, path, id): Standing`, `awaitedMerge`, `openItems`.
- `src/start.ts`: `endOf`, `recordEnd`, `lookAtMerge`, `refuseUndone`, `elect`, `build`, `start`.
  `openRun`, `awaitedIn`, `mergeDecided`, `freshScope`, `newStateDir`, `statusWritten` do not change.
- `test/loop.test.ts`, `test/start.test.ts`, `test/scope.test.ts`: extended.

What the code must hold:

- `gh` is asked before the status is journaled. Order of a run's end: `status`, outcome, stop, `run`.
- The reason is the text of the status, or, for a delivery that is closed or not listed,
  `the pull request is closed or not one of the project: <delivery>`.
- **A reason holds no control character.** A session writes the text. Where the reason is built, each run of
  control characters (Unicode `Cc`, C1 included) becomes one space, and the ends are trimmed. This holds for
  the delivery too: the text after `not merged` is not checked by the parser. The `status` event keeps the
  text as written. Nothing is cleaned where a reason is printed or thrown, and no length is capped.
- `blocked` and `halted` are two members of the union. TypeScript does not narrow a member whose `kind` is a
  union.
- `elect` writes and returns a value today. It splits: the loop records the election, `itemToBuild` answers.
- A named item is not fetched for, unless the project is halted. A halted `start` ends in silence here;
  Part 3 prints the state.

### TDD steps

`npx vitest run test/loop.test.ts test/start.test.ts test/scope.test.ts`. 34 tests fail.

**RED 1 — an unknown verb leaves the project halted** (`test/loop.test.ts`). Fails with
`the run did not finish: DONE`.

```ts
it.each([
  { asked: 'no item', item: undefined },
  { asked: 'another item', item: 'T-002' },
])(
  'Given a run that ended with an unknown verb, When start is asked for $asked, Then the project is halted and nothing is launched',
  async ({ item }) => {
    // Arrange
    const sut = start;
    const refusal = expect(sut(run)).rejects.toThrow('T-001 is halted: DONE');
    await endSession(1, 'DONE\n');
    await refusal;

    // Act
    await sut({ ...run, item });

    // Assert
    expect(prompts()).toEqual(['/craft:run T-001']);
    expect(callsOf('stop')).toHaveLength(1);
    expect(kinds().slice(ITEMS.length)).toEqual([
      'launch',
      'session',
      'status',
      'halted',
      'run',
    ]);
  },
);
```

Second test, same failure: `Given a halted project, When the item that halted it is accepted, Then the next
start builds it again`. End session 1 with `DONE`, append `accept` of T-001, start again, end session 2 with
`DONE`. Expect two prompts of T-001.

**RED 2 — the standings** (`test/scope.test.ts`). `order` takes `'skip'` and `'halted'` too, and gives
`reason: 'tests are red'` and `origin: 'cli'`.

| Test | Expected | Fails with |
|---|---|---|
| `standingOf`: an accept then a skip; an accept then a halted | `skipped`; `halted` | `accepted` |
| `standingOf`: an accept then a `launch` of the item | `accepted` | GUARD: a launch sets no standing |
| `openItems`: add `T-008`, accepted then halted | T-001, T-003, as before | T-008 is given too |
| `haltedItem`: no event; a blocked; a halted in another project; a halted then an accept, a park, a skip (one row each) | `undefined` | `sut is not a function` |
| `haltedItem`: a halted; then an accept of another item; then an accept in another project; then a halted T-002 that an accept ended (one row each) | the `halted` event of T-001 (`toBe`) | the same |

**RED 3 — the other ends block the item.** Existing tests that change:

| File, test | Change | Fails with |
|---|---|---|
| start, `Given a run that ends with $content` (4 rows) | `BLOCKED build: tests are red`, `YIELDED reverse-text build` and `FINISHED` are `blocked`, `DONE` is `halted`. The message is `T-001 is <outcome>: <reason>`. From the `status` event the three events are exactly `{ kind: 'status', path, status, at }`, `{ kind: outcome, path, item, reason, at }`, `run`. The calls are `--bg`, `agents`, `stop` | `the run did not finish: …` |
| the same, 2 new rows: control characters | `\u001b[31mDONE\u009b0m` is `halted`, reason `[31mDONE 0m`. `BLOCKED build: red\r\nFINISHED` (two lines, malformed) is `blocked`, reason `BLOCKED build: red FINISHED`. The `status` event holds the raw text, under `line` and `content` | the same |
| start, `Given turn ends with no status` | The `done` event is exactly `{ kind, path, item, at }` | it holds a `url` |
| start, a run nobody waits for, row `BLOCKED build` | `outcomes` is `[{ kind: 'blocked', item: 'T-001', reason: 'BLOCKED build: tests are red' }]` | no `blocked` event |
| loop, `Given a pull request of the project that is $state` (5 rows) | The message is `T-001 is blocked: the pull request is closed or not one of the project: <delivery>`. Each row gains its `delivery`: the url, or `feat/x` | the text of the status |
| the same, 1 new row | `not merged feat/x\u001b[2J`: the delivery in the reason is `feat/x [2J` | the same |
| loop, `When the pull request is closed` (2 rows) | The same message, with `pullRequest(1)` | the text of the status |
| loop, `When the item is parked` | `it.each` on `parked` and `skipped`: `Then start goes on with the next ready item and gh is not asked again`. After the minute `gh` was not asked again; then `finish(2, 'CLOSED')` and `T-002 is blocked`. Two prompts | `T-001 is parked: …`; for `skipped`, T-002 is not launched |
| loop, `Given a run that did not finish` | Deleted: its claim is no longer true. The rows above cover the end | — |

**GREEN.**

`src/journal.ts`: `blocked` leaves the shared member, which keeps `accept`, `park` and `done`.

```ts
export type Origin = 'cli';

| { readonly kind: 'skip'; readonly path: string; readonly item: string; readonly origin: Origin }
| { readonly kind: 'blocked'; readonly path: string; readonly item: string; readonly reason: string }
| { readonly kind: 'halted'; readonly path: string; readonly item: string; readonly reason: string }
```

`src/scope.ts`: `STANDINGS` gains `skip: 'skipped'` and `halted: 'halted'`. `standingOf` calls `standingEvent`.

```ts
type HaltedItem = Extract<JournalEvent, { readonly kind: 'halted' }>;

export const standingEvent = (
  events: readonly JournalEvent[],
  path: string,
  id: string,
): StandingEvent | undefined =>
  events
    .filter(setsStanding)
    .findLast((event) => event.path === path && event.item === id);

export const haltedItem = (
  events: readonly JournalEvent[],
  path: string,
): HaltedItem | undefined =>
  events
    .filter((event) => event.kind === 'halted')
    .findLast((event) => standingEvent(events, path, event.item) === event);
```

`src/start.ts`: `refuseUndone` and `elect` go, with the imports of `Outcome`, `Election` and `standingOf`.
`build` loses its last line.

```ts
type Delivery = {
  readonly path: string;
  readonly item: string;
  readonly url: string;
};

type End = { readonly status: Status; readonly outcome: Transition };

const CONTROL_CHARACTERS = /\p{Cc}+/gu;

// A session writes this text: raw, it could drive the owner's terminal.
const reasonFrom = (text: string): string =>
  text.replace(CONTROL_CHARACTERS, ' ').trim();

const deliveryOutcome = (
  gh: string,
  { path, item, url }: Delivery,
): Transition => {
  const kind = outcomeOf(gh, path, url);
  if (kind === 'done') return { kind, path, item };
  if (kind === 'awaiting-merge') return { kind, path, item, url };
  const reason = reasonFrom(
    `the pull request is closed or not one of the project: ${url}`,
  );
  return { kind, path, item, reason };
};

const endOf = (gh: string, { name, path, item, stateDir }: OpenRun): End => {
  if (!holdsStatus(stateDir))
    throw new Error(`an item is building: ${name}, no status in ${stateDir}`);
  const content = readStatus(stateDir);
  const status = parseStatus(content);
  const url = deliveryOf(status);
  if (url !== undefined)
    return { status, outcome: deliveryOutcome(gh, { path, item, url }) };
  const kind = status.kind === 'unknown' ? 'halted' : 'blocked';
  return { status, outcome: { kind, path, item, reason: reasonFrom(content) } };
};

const recordEnd = ({ claude, gh, home, project }: Start): void => {
  const run = openRun(home, project.path);
  if (run === undefined) return;
  const { path, shortId, fullId } = run;
  const { status, outcome } = endOf(gh, run);
  const journal = journalPath(home);
  appendEvent(journal, { kind: 'status', path, status });
  appendEvent(journal, outcome);
  stopSession(claude, path, shortId);
  recordRunId(home, fullId);
};

const lookAtMerge = async (run: Start, merge: AwaitingMerge): Promise<void> => {
  const outcome = deliveryOutcome(run.gh, merge);
  if (outcome.kind !== 'awaiting-merge')
    return appendEvent(journalPath(run.home), outcome);
  await pause(MERGE_POLL_INTERVAL_MS);
  // Another start may have launched an item during the pause: this throws then.
  recordEnd(run);
};

const refuseStopped = ({ events, path }: Scope, item: string): void => {
  const last = standingEvent(events, path, item);
  if (last?.kind === 'blocked' || last?.kind === 'halted')
    throw new Error(`${item} is ${last.kind}: ${last.reason}`);
};

const itemToBuild = (scope: Scope, prompt?: string): string | undefined =>
  haltedItem(scope.events, scope.path) === undefined
    ? nextItem(scope, prompt)
    : undefined;

const namedItem = ({ home, project, item }: Start): string | undefined => {
  const events = readJournalSoFar(journalPath(home));
  return haltedItem(events, project.path) === undefined ? item : undefined;
};

const buildFrom = async (run: Start, first?: string): Promise<void> => {
  let item = first;
  while (item !== undefined) {
    const stateDir = newStateDir(run.home);
    await build(run, item, stateDir);
    const scope = freshScope(run);
    const election = readElection(stateDir);
    if (election !== undefined) recordElection(run.home, scope, election);
    refuseStopped(scope, item);
    item = itemToBuild(scope, election?.prompt);
  }
};

export const start = async (run: Start): Promise<void> => {
  recordEnd(run);
  await mergeDecided(run);
  const item = namedItem(run);
  if (item !== undefined) return buildFrom(run, item);
  return buildFrom(run, itemToBuild(freshScope(run)));
};
```

**REFACTOR.** None.

### Gate

`npm test`: type check, lint, 308 tests, coverage green.

### Commit

`feat: block or halt the item of every run that does not deliver`

## Part 2 — The state of a project that does not build

### Context

- `src/journal.ts`: the kinds `start`, `pause` and `state`.
- `src/scheduler.ts`: `unmetDependencies({ deps }, items): readonly string[]` is exported. `nextItem(scope,
  prompt?)` and `Scope` (`events`, `path`, `items`) do not change.
- `src/project-state.ts`: new. Nothing in src calls it before Part 3.
- `test/project-state.test.ts`: new.
- `test/orders.ts`: new helper, `itemOrder(kind: 'accept' | 'park', path, item): Transition`.
- `test/scheduler.test.ts`: its `accept` fixture spreads `itemOrder('accept', TOY, item)`. No expectation
  changes.

From Part 1, in src/scope.ts: `standingEvent(events, path, id)`, `haltedItem(events, path)`, beside
`standingOf`, `awaitedMerge` and `openItems`.

What the code must hold:

- The first match wins: halted, paused, merge, stalled, blocked, an item is ready (`undefined`), proposed,
  done.
- Paused: the last `pause` or `start` of the project is a `pause`.
- `tell` prints each time. It journals unless the last `state` or `launch` of the project is the same state
  with the same reason.
- `pausedState` keeps one `findLast` with both conditions. A `filter` on the two kinds does not narrow the
  type, since they share one member.

### TDD steps

`npx vitest run test/project-state.test.ts`. The file does not load: src/project-state.ts does not exist.

**RED 1 — the states held by the journal: `heldState(events, path)`.**

| Given | Expected |
|---|---|
| No event; a blocked item; a halted item in another project; a pause then a start; a pause in another project | `undefined` |
| A halted item; the same with an open pull request; the same with a pause | `halted`: `T-001 ended with an unknown status: DONE` |
| A start then a pause; a pause then a skip of an item; a pause then a start in another project; an open pull request then a pause | `paused`: `craftory pause` |
| An open pull request | `waiting`: `T-001 waits for the merge of https://example.test/toy/pull/1` |

**RED 2 — the states that need the backlog: `restingState(scope)`.** The backlog is T-000 ticked, T-001, T-002,
T-003 (deps T-001), T-004 (deps T-001, T-002). "All parked" is a `park` of T-001 to T-004, before the events
of the row.

| Given | Expected `state`: reason |
|---|---|
| All parked, T-001 accepted | `undefined` |
| T-001 accepted, the others proposed | `undefined` |
| All parked, T-001 blocked, T-002 accepted | `waiting`: `T-001 is blocked: tests are red` |
| All parked, T-002 blocked, then T-001 blocked | `waiting`: `T-001 is blocked: tests are red; T-002 is blocked: tests are red` |
| All parked, T-000 (ticked) blocked | `done` |
| All parked, T-001 blocked, T-003 and T-004 accepted | `stalled`: `T-001 is blocked: tests are red; T-003 depends on T-001 (blocked); T-004 depends on T-001 (blocked), T-002 (parked)` |
| T-003 accepted, the others proposed | `stalled`: `T-003 depends on T-001 (proposed)` |
| All parked, T-001 done and not ticked, T-003 accepted | `stalled`: `T-003 depends on T-001 (done)` |
| All parked, T-001 skipped, T-003 accepted | `stalled`: `T-003 depends on T-001 (skipped)` |
| T-002 blocked, T-001 halted | `halted` |
| T-001 done, T-002 parked | `waiting`: `not accepted yet: T-003, T-004` |
| The four parks are in another project | `waiting`: `not accepted yet: T-001, T-002, T-003, T-004` |
| All parked | `done`: `every accepted item is done or skipped` |

| `state` | `endedBy` |
|---|---|
| `halted`; `waiting` for a blocked item | `craftory accept, skip or park <item>` |
| `stalled` | `the dependency ticked, or craftory accept, skip or park <item>` |
| `waiting` for proposals | `craftory accept or park <item>` |
| `waiting` for a merge | `the pull request merged or closed` |
| `paused` | `craftory start` |
| `done` | `a new item, accepted` |

**RED 3 — `tell(home, project, state)`.** A journal in a `mkdtemp` home, `console.log` muted.

| Between two `tell` | Expected |
|---|---|
| Nothing | Printed twice, as `toy is halted: …\n  ends with: …`. One event, `{ kind: 'state', path, state, reason, endedBy, at }` |
| A launch | 2 `state` events for the project |
| A launch in another project | 1 |
| A `state` of another project with another reason | 1 |
| An order; the second `tell` has another reason | 2 |
| An order; the second `tell` has another state and the same reason | 2 |

**GREEN.**

`src/journal.ts`: import the type `ProjectState` from ./project-state.ts.

```ts
| { readonly kind: 'start' | 'pause'; readonly path: string; readonly origin: Origin }
| ({ readonly kind: 'state'; readonly path: string } & ProjectState)
```

`test/orders.ts`:

```ts
export const itemOrder = (
  kind: 'accept' | 'park',
  path: string,
  item: string,
): Transition => ({ kind, path, item });
```

`src/project-state.ts`:

```ts
export type ProjectState = {
  readonly state: 'done' | 'stalled' | 'waiting' | 'paused' | 'halted';
  readonly reason: string;
  readonly endedBy: string;
};

const REASON_SEPARATOR = '; ';
const ID_SEPARATOR = ', ';
const ITEM_ORDER = 'craftory accept, skip or park <item>';
const DONE: ProjectState = {
  state: 'done',
  reason: 'every accepted item is done or skipped',
  endedBy: 'a new item, accepted',
};

const haltedState = (
  events: readonly JournalEvent[],
  path: string,
): ProjectState | undefined => {
  const halted = haltedItem(events, path);
  if (halted === undefined) return undefined;
  return {
    state: 'halted',
    reason: `${halted.item} ended with an unknown status: ${halted.reason}`,
    endedBy: ITEM_ORDER,
  };
};

const pausedState = (
  events: readonly JournalEvent[],
  path: string,
): ProjectState | undefined => {
  const last = events.findLast(
    (event) =>
      (event.kind === 'pause' || event.kind === 'start') && event.path === path,
  );
  if (last?.kind !== 'pause') return undefined;
  return {
    state: 'paused',
    reason: 'craftory pause',
    endedBy: 'craftory start',
  };
};

const mergeState = (
  events: readonly JournalEvent[],
  path: string,
): ProjectState | undefined => {
  const merge = awaitedMerge(events, path);
  if (merge === undefined) return undefined;
  return {
    state: 'waiting',
    reason: `${merge.item} waits for the merge of ${merge.url}`,
    endedBy: 'the pull request merged or closed',
  };
};

// The states read from the journal alone, with no fetch.
export const heldState = (
  events: readonly JournalEvent[],
  path: string,
): ProjectState | undefined =>
  haltedState(events, path) ??
  pausedState(events, path) ??
  mergeState(events, path);

const blockedReasons = ({ events, path, items }: Scope): readonly string[] =>
  items.flatMap(({ done, id }) => {
    const last = standingEvent(events, path, id);
    if (done || last?.kind !== 'blocked') return [];
    return [`${id} is blocked: ${last.reason}`];
  });

const unmetReason = ({ events, path, items }: Scope, item: Item): string => {
  const unmet = unmetDependencies(item, items).map(
    (dep) => `${dep} (${standingOf(events, path, dep)})`,
  );
  return `${item.id} depends on ${unmet.join(ID_SEPARATOR)}`;
};

const stalledState = (scope: Scope): ProjectState | undefined => {
  const open = openItems(scope.events, scope.path, scope.items);
  if (open.length === 0 || nextItem(scope) !== undefined) return undefined;
  const unmet = open.map((item) => unmetReason(scope, item));
  return {
    state: 'stalled',
    reason: [...blockedReasons(scope), ...unmet].join(REASON_SEPARATOR),
    endedBy: `the dependency ticked, or ${ITEM_ORDER}`,
  };
};

const blockedState = (scope: Scope): ProjectState | undefined => {
  const blocked = blockedReasons(scope);
  if (blocked.length === 0) return undefined;
  return {
    state: 'waiting',
    reason: blocked.join(REASON_SEPARATOR),
    endedBy: ITEM_ORDER,
  };
};

const proposedState = ({
  events,
  path,
  items,
}: Scope): ProjectState | undefined => {
  const proposed = items
    .filter(
      ({ done, id }) => !done && standingOf(events, path, id) === 'proposed',
    )
    .map(({ id }) => id);
  if (proposed.length === 0) return undefined;
  return {
    state: 'waiting',
    reason: `not accepted yet: ${proposed.join(ID_SEPARATOR)}`,
    endedBy: 'craftory accept or park <item>',
  };
};

// Undefined when an item can be built.
export const restingState = (scope: Scope): ProjectState | undefined => {
  const resting =
    heldState(scope.events, scope.path) ??
    stalledState(scope) ??
    blockedState(scope);
  if (resting !== undefined || nextItem(scope) !== undefined) return resting;
  return proposedState(scope) ?? DONE;
};

const isTold = (
  events: readonly JournalEvent[],
  path: string,
  { state, reason }: ProjectState,
): boolean => {
  const last = events
    .filter((event) => event.kind === 'state' || event.kind === 'launch')
    .findLast((event) => event.path === path);
  return (
    last?.kind === 'state' && last.state === state && last.reason === reason
  );
};

export const tell = (
  home: string,
  { name, path }: Project,
  state: ProjectState,
): void => {
  console.log(
    `${name} is ${state.state}: ${state.reason}\n  ends with: ${state.endedBy}`,
  );
  const journal = journalPath(home);
  if (isTold(readJournalSoFar(journal), path, state)) return;
  appendEvent(journal, { kind: 'state', path, ...state });
};
```

**REFACTOR.** None.

### Gate

`npm test`: type check, lint, 340 tests, coverage green.

### Commit

`feat: read the state of a project that does not build`

## Part 3 — start tells the state and honours a pause

### Context

- `src/start.ts`: `openRun`, `awaitedIn`, `mergeDecided`, `statusWritten`, `build`, `itemToBuild`,
  `namedItem`, `buildFrom`, `start`, and the timer helper `pause`.
- `test/loop.test.ts`, `test/start.test.ts`, `test/parallel.test.ts`, `test/cli.test.ts`: extended.

From Part 2, in src/project-state.ts: `heldState(events, path)`, `restingState(scope)` and
`tell(home, project, state)`. In test/orders.ts: `itemOrder(kind, path, item)`. The `accept` and `park`
fixtures of the loop, start and parallel tests use it.

What the code must hold:

- `start` journals its order first, before it closes a missed run. A `start` that is refused is journaled
  too: the last order wins.
- A state is told once by a `start`. So `mergeDecided` tells it only when it is `waiting`. The state is told
  before `start` throws.
- `openRun`: a `blocked` line closes a run. It is exported: src/pause.ts calls it in Part 4.
- Exit 1 when the item that `start` built is blocked or halted, else 0.

### TDD steps

`npx vitest run`. 40 tests fail. Add in the loop tests:

```ts
const states = () =>
  journal().flatMap((event) => (event.kind === 'state' ? [event] : []));
const pause = () =>
  appendEvent(join(home, 'journal'), {
    kind: 'pause',
    origin: 'cli',
    path: run.project.path,
  });
```

**RED 1 — the loop tells the states** (`test/loop.test.ts`).

| Test | Change or expectation | Fails with |
|---|---|---|
| `Given a run that ended with an unknown verb` (2 rows) | `…the project is halted, told once more, and nothing is launched`. After `mockClear`, the second `start` prints once `toy is halted: T-001 ended with an unknown status: DONE\n  ends with: craftory accept, skip or park <item>`. One `state` event over both, with `path`, `state`, `reason` and `endedBy`. The list of kinds goes | nothing is printed |
| `Given a halted project, When the item that halted it is accepted` | Two `state` events: a launch in between makes it a new change | no `state` |
| New: `Given a run that ended with $content, When its state is told, Then the reason is printed on one line with no control character` | `\u001b[31mDONE\n` prints `toy is halted: T-001 ended with an unknown status: [31mDONE`. `BLOCKED build: red\nFINISHED\n` prints `toy is waiting: T-001 is blocked: BLOCKED build: red FINISHED`. Each is one print, with its `ends with` line | nothing is printed |
| `Given three accepted items…` | `start` after the accepts, `state` at the end | no `start` |
| `Given a pull request of the project that is $state` (6 rows) | `…and the next start waits for the owner`. The second `start` resolves. One prompt, one stop, one `state`: `waiting`, `T-001 is blocked: …` | the second start launches T-002 and never ends: `Test timed out` |
| `When the pull request is merged, Then the item is done and the item that depends…` (2 rows) | `start` first; `state` between `run` and `done`. The first print is `toy is waiting: T-001 waits for the merge of <url>\n  ends with: the pull request merged or closed` | no `start` |
| `When the pull request is closed` (2 rows) | The last five kinds: `awaiting-merge`, `run`, `state`, `blocked`, `state` | no `state` |
| `Given a wait that a failing gh cut` | Two tests, with a shared `cutByGh()`. MERGED: before `run`, `state`; after `start`, `done`, `launch`, `session`; T-002 is built. CLOSED: after `start`, `blocked`, `state`; `start` resolves; one prompt | no `state`; `Test timed out` |
| `Given gh cannot be asked` | The next start resolves: `start`, `status`, `blocked`, `run`, `state`. One stop, one prompt | `Test timed out` |
| `Given a session that cannot be stopped` | `start` first. No `state`: it throws before | no `start` |
| `Given every item is ticked` | One `state`: `done`. The journal holds `{ kind: 'start', path, origin: 'cli', at }` | no `state` |
| New: `Given the blocked item T-001, When start is asked for %s, Then that item is built` (T-001, T-002) | After `BLOCKED build: tests are red`, the named item is launched; it ends CLOSED. Two prompts, two `state` | no `state` |
| New: `Given a merged item that is not ticked, When only its dependent is open` | T-002 is ticked. `start` resolves and prints once `toy is stalled: T-003 depends on T-001 (done)\n  ends with: the dependency ticked, or craftory accept, skip or park <item>` | nothing is printed |

**RED 2 — a pause and a cut** (`test/loop.test.ts`), all new.

| Test | Expectation | Fails with |
|---|---|---|
| `Given an item that builds, When the project is paused` | 5 polls after the pause, no stop. After `finish(1, 'MERGED')`, `start` resolves, one prompt, the first print is `toy is paused: craftory pause\n  ends with: craftory start`. The next `start` builds T-002 | `start` launches T-002 and does not end: `Test timed out` |
| `Given start waits for a merge, When the project is paused` | After 60 s `start` resolves and `gh` was not asked again. The next `start` watches: `decide('MERGED')`, then T-002 is built and ends CLOSED. States: `waiting`, `paused`, `waiting`, `stalled` (T-002 is blocked, and T-003 waits for T-001, not ticked) | `start` goes on waiting: `Test timed out` |
| `Given an item that builds, When a blocked line closes its run` | Append `blocked` of T-001, reason `cut`. After one poll: `T-001 is blocked: cut`, no stop, kinds `start`, `launch`, `session`, `blocked`, `state` | `start` waits for a status: `Test timed out` |
| `Given an item that builds, When it is skipped, Then the end of its run is its outcome` | After `BLOCKED build: tests are red`, `T-001 is blocked`, and the last state is `waiting` | no `state` |

**RED 3 — the lists of kinds.** Each fails because there is no `start` or `state`.

| File, test | Kinds now |
|---|---|
| `test/start.test.ts`, `Given turn ends with no status` | `start` first, twice while it builds and once at the end; `state` last |
| `test/start.test.ts`, `When a second start is asked on the same path` (2 rows) | `start`, `launch`, `session`, `start` |
| `test/start.test.ts`, `Given an item accepted while another builds` (2 tests) | `start` first and `state` last; `start`, `launch`, `session`, `accept`, `start` |
| `test/start.test.ts`, `Given an election journaled while an item builds` | `start`, `launch`, `session`, `election`, `start` |
| `test/start.test.ts`, a run nobody waits for (2 rows) | `start` after the first `session`; `state` last |
| `test/start.test.ts`, `Given a session line written with no path` | `launch`, `session`, `start`, `launch`, …, `run`, `state` |
| `test/start.test.ts`, `Given a launch that was refused` | `start`, `launch`, `start`, `launch`, …, `run`, `state` |
| `test/parallel.test.ts`, interleaved lines, `kindsBefore` | `start`, `launch`, `start`, `launch`, `session`, `session` |
| `test/cli.test.ts`, `Given a shell` | `start` first, `state` last |

`test/start.test.ts` mutes `console.log` in `beforeEach` and calls `vi.restoreAllMocks()` in `afterEach`.

**GREEN.** `src/start.ts`. The timer helper `pause` becomes `delay`: `pause` is now an order.

```ts
export const openRun = (home: string, path: string): OpenRun | undefined => {
  const events = readJournalSoFar(journalPath(home)).filter(
    (event) => 'path' in event && event.path === path,
  );
  const last = events.findLast(
    ({ kind }) => kind === 'session' || kind === 'status' || kind === 'blocked',
  );
  const launch = events.findLast((event) => event.kind === 'launch');
  if (last?.kind !== 'session' || launch === undefined) return undefined;
  return { ...last, ...launch };
};

const heldIn = ({ home, project }: Start): ProjectState | undefined =>
  heldState(readJournalSoFar(journalPath(home)), project.path);

const awaitedIn = (run: Start): AwaitingMerge | undefined => {
  if (heldIn(run)?.state !== 'waiting') return undefined;
  const events = readJournalSoFar(journalPath(run.home));
  return awaitedMerge(events, run.project.path);
};

const mergeDecided = async (run: Start): Promise<void> => {
  const held = heldIn(run);
  if (held?.state !== 'waiting') return;
  tell(run.home, run.project, held);
  let merge = awaitedIn(run);
  while (merge !== undefined) {
    await lookAtMerge(run, merge);
    merge = awaitedIn(run);
  }
};

const handedOff = async (
  { home, project }: Start,
  stateDir: string,
): Promise<void> => {
  while (!holdsStatus(stateDir) && openRun(home, project.path) !== undefined)
    await delay(POLL_INTERVAL_MS);
};

const itemToBuild = (scope: Scope, prompt?: string): string | undefined =>
  restingState(scope) === undefined ? nextItem(scope, prompt) : undefined;

const tellRest = ({ home, project }: Start, scope: Scope): void => {
  const state = restingState(scope);
  if (state !== undefined) tell(home, project, state);
};

const namedItem = (run: Start): string | undefined =>
  heldIn(run) === undefined ? run.item : undefined;

const buildFrom = async (run: Start, first?: string): Promise<void> => {
  let item = first;
  while (item !== undefined) {
    const stateDir = newStateDir(run.home);
    await build(run, item, stateDir);
    const scope = freshScope(run);
    const election = readElection(stateDir);
    if (election !== undefined) recordElection(run.home, scope, election);
    tellRest(run, scope);
    refuseStopped(scope, item);
    item = itemToBuild(scope, election?.prompt);
  }
};

export const start = async (run: Start): Promise<void> => {
  const { path } = run.project;
  const journal = journalPath(run.home);
  appendEvent(journal, { kind: 'start', path, origin: 'cli' });
  recordEnd(run);
  await mergeDecided(run);
  const item = namedItem(run);
  if (item !== undefined) return buildFrom(run, item);
  const scope = freshScope(run);
  tellRest(run, scope);
  return buildFrom(run, itemToBuild(scope));
};
```

`build` awaits `handedOff(run, stateDir)` in place of `statusWritten(stateDir)`, which goes.

**REFACTOR.** None.

### Gate

`npm test`: type check, lint, 349 tests, coverage green.

### Commit

`feat: tell the state of a project and honour a pause`

## Part 4 — craftory skip and craftory pause

### Context

- `src/journal.ts`: `accept` and `park` join the member of `skip`, which holds `origin`. `done` becomes a
  member of its own, `path` and `item`.
- `src/pause.ts`: new, `cutRun(claude, home, project): void`.
- `src/cli.ts`: `craftory` is at its limit of lines, so its branches become functions.
- `test/pause.test.ts`: new. `test/cli.test.ts`: extended.
- `test/orders.ts`: `itemOrder` gives `origin: 'cli'`, for its type.

Read-only: src/start.ts exports `openRun(home, path)`, `undefined` when no run is open; it gives `item`,
`shortId` and `stateDir`. src/state-dir.ts has `holdsStatus(stateDir)`; src/session-host.ts has
`stopSession(claude, checkout, shortId)`; src/craft.ts has `launchCraft({ claude, home, project, item,
stateDir })`.

What the code must hold:

- Arguments are parsed before the project is looked up, and the project before anything is journaled.
- `pause --now` journals the pause first. It then stops the session, then journals `blocked`. When the stop
  fails the pause stands and the run stays open.
- A status that is already written wins over the cut.
- `itemFrom` throws the usage. `craftory pause T-001` throws the error of `parseArgs`, as `init` does.

### TDD steps

`npx vitest run`. 16 tests of `test/cli.test.ts` fail, and `test/pause.test.ts` does not load.

**RED 1 — the command line** (`test/cli.test.ts`).

| Test | Expectation | Fails with |
|---|---|---|
| `When an item is accepted then parked` | `…accepted, parked then skipped`: three events with `path`, `item: 'T-001'`, `origin: 'cli'`, `at`. Nothing is printed. T-001 is not in the backlog: an unknown id is taken | the usage |
| `Given the arguments %j` (12 rows, 2 new: `skip`, `skip T-001 T-002`) | The regular expression gains `craftory skip <item>` and `craftory pause [--now]` between `park` and `backlog lint` | the old usage |
| New: `Given an item that builds, When the arguments are $args` | `pause`: adds `{ kind: 'pause', path, origin: 'cli', at }`, no stop. `pause --now`: adds `pause`, `blocked`, one stop. Nothing is printed | the usage |
| New: `When pause is given an item` | `Unexpected argument`, nothing is journaled | the usage |

The third one launches with `launchCraft`, for each project of `readProjects(home)`, with the stub in mode
`ok`. Make that stub after `invoke('init')`, since `invoke` writes a stub in mode `finished`. `invoke` writes
it again for the act, and it stops as well.

**RED 2 — the cut** (`test/pause.test.ts`). The module does not exist. The run is opened by `launchCraft`
with the stub in mode `ok`; a plain directory is enough as the checkout.

| Given | Expected of `cutRun(claude, home, project)` |
|---|---|
| An item that builds, cut twice | One `stop 92888960`, from the checkout. Kinds `launch`, `session`, `blocked`; the last is `{ kind, path, item: 'T-001', reason: 'cut by craftory pause --now', at }` |
| No run | No call, no journal |
| A run whose status is written | No stop, `launch`, `session` |
| A run of another project | No stop, `launch`, `session` |
| The stub in mode `unstoppable` | Throws `Command failed`; `launch`, `session` |
| A `start` that waits for the hand-off | After one poll it is rejected with `T-001 is blocked: cut by craftory pause --now`. One stop. `start`, `launch`, `session`, `blocked`, `state` |

The last one needs a published backlog, a clone and fake timers, as in test/parallel.test.ts. Call
`vi.useRealTimers()` in `afterEach`.

**GREEN.**

`src/pause.ts`:

```ts
const CUT = 'cut by craftory pause --now';

export const cutRun = (
  claude: string,
  home: string,
  { path }: Project,
): void => {
  const run = openRun(home, path);
  if (run === undefined || holdsStatus(run.stateDir)) return;
  const { item, shortId } = run;
  stopSession(claude, path, shortId);
  appendEvent(journalPath(home), { kind: 'blocked', path, item, reason: CUT });
};
```

`src/cli.ts`: the usage gains two lines after `park`.

```ts
const homeOf = ({ userHome }: Invocation): string =>
  join(userHome, HOME_DIRECTORY);

const runStart = (
  invocation: Invocation,
  args: readonly string[],
): Promise<void> => {
  const { claude, directory, gh } = invocation;
  const item = args.length === 0 ? undefined : itemFrom(args);
  const home = homeOf(invocation);
  return start({ claude, gh, home, project: projectAt(home, directory), item });
};

const orderItem = (
  invocation: Invocation,
  kind: 'accept' | 'park' | 'skip',
  item: string,
): void => {
  const home = homeOf(invocation);
  const { path } = projectAt(home, invocation.directory);
  appendEvent(journalPath(home), { kind, path, item, origin: 'cli' });
};

const orderPause = (invocation: Invocation, args: readonly string[]): void => {
  const options = { now: { type: 'boolean' } } as const;
  const { now } = parseArgs({ args: [...args], options }).values;
  const home = homeOf(invocation);
  const project = projectAt(home, invocation.directory);
  const { path } = project;
  appendEvent(journalPath(home), { kind: 'pause', path, origin: 'cli' });
  if (now) cutRun(invocation.claude, home, project);
};

export const craftory = async (invocation: Invocation): Promise<void> => {
  const { args: words, directory } = invocation;
  const home = homeOf(invocation);
  const [command, ...args] = words;
  if (command === 'init') return runInit(home, projectFrom(args, directory));
  if (command === 'start') return runStart(invocation, args);
  if (command === 'accept' || command === 'park' || command === 'skip')
    return orderItem(invocation, command, itemFrom(args));
  if (command === 'pause') return orderPause(invocation, args);
  if (words.join(WORD_SEPARATOR) === BACKLOG_LINT)
    return lintBacklog(projectAt(home, directory));
  throw new Error(USAGE);
};
```

**REFACTOR.** None.

Every row of the design's table of edge behaviour, and the test that holds it:

| Case | Test |
|---|---|
| `pause` while an item builds | loop, `Given an item that builds, When the project is paused` |
| `pause` while a PR is open | loop, `Given start waits for a merge, When the project is paused` |
| `pause`, then `start` while the item builds | `test/start.test.ts`, `When a second start is asked on the same path` (exit 1, the order is journaled), and `heldState`, pause then start (it is lifted) |
| `pause` with no `start` alive | cli, `When the arguments are pause` (nothing is printed), and the second `start` of the two loop tests |
| `pause` or `pause --now` on a halted project | `heldState`, a halted item then pause; `cutRun`, no open run |
| `skip` on the item that builds | loop, `When it is skipped, Then the end of its run is its outcome` |
| `skip` on an unknown or ticked id | cli, `accepted, parked then skipped` |
| `start T-001`, skipped or blocked | Part 3, `Given the blocked item T-001, When start is asked for T-001`. A skipped item takes the same path: no code looks at its standing |
| `start T-002` on a halted project | Parts 1 and 3, `Given a run that ended with an unknown verb`, row `another item` |
| A dependency parked, proposed, or done and not ticked | Part 2, `restingState` |
| A missed run that ended `BLOCKED`, then `start` | Part 1, a run nobody waits for; Part 3, `Given gh cannot be asked` (one stop, `waiting`) |

### Gate

`npm test`: type check, lint, 360 tests, coverage green.

### Commit

`feat: skip an item and pause a project`

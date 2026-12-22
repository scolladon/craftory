# Design — awaiting-merge-watch-pr

> Brief: F-013 (H4, HND-9). On `BLOCKED integrate: not merged <pr>`, when `<pr>` is a PR of the
> project, craftory stops the session, marks the item `awaiting-merge` and watches the PR: merged
> makes the item done, closed makes it blocked.
> Status: self-reviewed ×2

## Context

- **What exists.** `recordEnd` journals the `status`, and for a `FINISHED` also the outcome that
  `outcomeOf` gives, then stops the session. An open PR ends `start` with exit 1. A `BLOCKED` of any
  kind journals the `status` only, and its item keeps its standing.
- **What is missing.** The PR read from a `BLOCKED`, and a second look at an open PR.
- **Rulings kept.** R-085 (when an item builds), R-086 and R-100 (the item given picks the first one),
  R-091 and R-096 (dependents wait for the tick), R-092 and R-093 (`outcomeOf`, the 100 newest PRs),
  R-098 (`gh` is asked before the `status` is journaled).
- **Rulings a candidate touches.** R-101 and R-067 (C1, C2), R-094 and R-099 (C3), R-095 (C4).

## Requirements

1. R1. `BLOCKED integrate: not merged <pr>` with an open PR of the project stops the session and makes
   the item `awaiting-merge`. With a merged one the item is done at once.
2. R2. While the PR is open, craftory looks at it again. Merged makes the item done, and the loop goes
   on. Closed makes it blocked.
3. R3. A `<pr>` that is not a PR of the project (a branch, another url) makes the item blocked. Its text
   never reaches `gh`.
4. R4. A `start` that was cut while it waited comes back to the PR at the next `start`.
5. R5. A `gh` that fails changes the standing of no item.
6. R6. A second `start` typed during the wait never builds an item twice.

## Design

The design assumes the recommended option of each candidate.

```
craftory start
   │
   ▼
 recordEnd ◄──────────── launch, wait for the status ◄────────────┐
   │  FINISHED <url>, or BLOCKED integrate: not merged <url>      │
   ▼                                                              │
 gh pr list ── MERGED ───────────────► done ──► fetch, elect ─────┤
   │      └─── CLOSED / not listed ──► blocked ──► exit 1         │
   │ OPEN                                                         │
   ▼                                                              │
 awaiting-merge, claude stop                                      │
 "T-001 waits for the merge of …/pull/1"                          │
   │                                                              │
   ▼                                                              │
 gh pr list ── OPEN ──► 60 s ──► gh pr list …                     │
   ├── MERGED ──► done ──► fetch, elect ──────────────────────────┘
   └── CLOSED ──► blocked ──► exit 1
```

The journal of one item, whose PR is merged by hand (from the draft, paths shortened):

```
{"kind":"status","status":{"kind":"blocked","phase":"integrate","reason":"not merged https://example.test/toy/pull/1"},"at":"…15:07:23.243Z"}
{"kind":"awaiting-merge","path":"<checkout>","item":"T-001","url":"https://example.test/toy/pull/1","at":"…15:07:23.243Z"}
{"kind":"run","runId":"reverse-text","at":"…15:07:23.243Z"}
{"kind":"done","path":"<checkout>","item":"T-001","at":"…15:10:23.243Z"}
{"kind":"launch","path":"<checkout>","item":"T-002","prompt":"/craft:run T-002", …}
```

### What is pinned

| Point | Seen | Source |
|---|---|---|
| What craft writes | `blocked integrate -` with `not merged <pr-or-branch>`, and **no election** | `<craft>/skills/run/SKILL.md:894-895`, `:976-977` |
| When craft writes `FINISHED` in a driven run | after it saw the PR merged | the same file, `:889-893` |
| Cost of a look | 0.47 s. The GraphQL count went from 21 to 22 of 5000 an hour over five looks | gh 2.108.0, the craftory checkout |
| The host unreachable | `proxyconnect tcp: … connection refused`, exit 1 | the same, with a dead proxy |
| The three states of a PR | `MERGED`, `OPEN`, `CLOSED`; a draft is `OPEN` | the F-012 design |

The first row settles the lost election: H4 has none to lose. A `FINISHED` that waits keeps its
election, since `readElection` runs after the wait. Only a `start` cut during the wait loses it, and
the next one takes the first ready item, as after any missed run.

### `src/status.ts`

`parseStatus` does not change (R-004, R-005). A query beside it reads what the status claims:

```ts
const MERGE_PHASE = 'integrate';
const NOT_MERGED = 'not merged ';

export const deliveryOf = (status: Status): string | undefined => {
  if (status.kind === 'finished') return status.url;
  if (status.kind !== 'blocked' || status.phase !== MERGE_PHASE)
    return undefined;
  const [before, delivery] = splitOnce(status.reason, NOT_MERGED);
  return before === '' ? delivery : undefined;
};
```

A branch name comes out too. `outcomeOf` compares it with the listed urls, finds none, and gives
`blocked`. So R3 needs no code of its own.

### `src/journal.ts` and `src/scope.ts`

`awaiting-merge` leaves the shared member of `Transition` and gets its own, with
`readonly url: string`. `standingOf` does not change.

```ts
// The last awaiting-merge event of the project, while it is still the standing of its item.
export const awaitedMerge = (
  events: readonly JournalEvent[],
  path: string,
): AwaitingMerge | undefined => {
  const last = events
    .filter((event) => event.kind === 'awaiting-merge')
    .findLast((event) => event.path === path);
  if (last === undefined) return undefined;
  return standingOf(events, path, last.item) === last.kind ? last : undefined;
};
```

One is enough: `start` waits before it launches, so a project never awaits two PRs.

### `src/start.ts`

`endOf` asks `outcomeOf` when `deliveryOf(status)` is defined, not only on `finished`, and `recordEnd`
writes the url on the event. `refuseUndone` says `the run did not finish` when `deliveryOf` is
undefined. `nextPoll()` becomes `pause(duration)`. New:

```ts
const MERGE_POLL_INTERVAL_MS = 60_000;

const lookAtMerge = async (
  run: Start,
  { path, item, url }: AwaitingMerge,
): Promise<void> => {
  const outcome = outcomeOf(run.gh, path, url);
  if (outcome !== 'awaiting-merge')
    return appendEvent(journalPath(run.home), { kind: outcome, path, item });
  await pause(MERGE_POLL_INTERVAL_MS);
  recordEnd(run); // throws when another start launched an item meanwhile
};

const mergeDecided = async (run: Start): Promise<void> => {
  let merge = awaitedIn(run); // awaitedMerge on the journal as it is now
  if (merge === undefined) return;
  console.log(`${merge.item} waits for the merge of ${merge.url}`);
  while (merge !== undefined) {
    await lookAtMerge(run, merge);
    merge = awaitedIn(run);
  }
};
```

`start` and `build` call `await mergeDecided(run)` right after `recordEnd(run)`. The next `elect`
fetches the default branch, so the line ticked by the merge is read (R-091).

### Edge behaviour

| Case | What the owner sees |
|---|---|
| Ctrl-C during the wait, then `craftory start` | The same line is printed. The watch goes on |
| The PR is closed while no `start` runs | The next `start` journals `blocked`, then builds the next ready item. A missed run does the same today |
| `craftory park T-001` in another terminal | The wait ends within 60 s: `T-001 is parked: …`, exit 1 |
| A second `start` during the wait | Both wait. One goes on; the other ends with `an item is building: …`, exit 1 |
| `gh` fails at the first look, before the `status` is journaled | As today (R-098): exit 1, and the next `start` asks again |
| `gh` fails at a later look | C5 |
| `start` on another project | It does not wait for this PR |

Limits:

- `craftory start T-001`, typed again after a cut wait, waits for the merge, then **builds T-001
  again**. R-086 and R-100 say so. `craftory start` with no item does not.
- Two starts that look within the few seconds of a launch can still launch twice, as today: F-017.
- A watched PR that leaves the 100 newest (R-093) reads as `blocked`. That takes 100 newer PRs.
- An `awaiting-merge` line journaled before this change has no `url`. Its item becomes `blocked` at the
  next `start`. `craftory accept` opens it again.

### Tried

A throwaway copy holds this code. It passes the type check on `src`, and the lint. The probes ran on
real git repositories with the stub `claude` and the stub `gh`.

| Case | Seen |
|---|---|
| Open, then merged, for `FINISHED` and for `not merged` | `status, awaiting-merge, run, done`, then T-002 is launched by the same command |
| Open, then closed, for both | `status, awaiting-merge, run, blocked`; `T-001 is blocked: BLOCKED integrate: not merged …/pull/1` |
| `not merged feat/x` | `status, blocked, run`, one `stop`, `T-001 is blocked: …` |
| `gh` fails during the wait | It throws. The journal still ends with `awaiting-merge, run` |
| Two starts, **without** the `recordEnd` after the pause | T-001, T-002, **T-002**: the same item is built twice |
| Two starts, with it | T-001, T-002. The second ends with `an item is building: toy-T-002-2` |

## Decision candidates

| # | Choice | Alternatives (≤3) | Recommendation | Why |
|---|---|---|---|---|
| C1 | Who watches the PR. Re-opens R-067 and R-101 in part | (a) `start` waits: the command stays open, goes on after the merge, exits 1 when the PR is closed. A cut `start` is typed again · (b) No wait: `start` exits 1 as today, and each `start` first looks at the awaited PR once · (c) `start` waits, and builds other ready items meanwhile | (a) | The PRD says craftory waits (H4, D4), and that a PR to merge puts the project in `waiting` (SCH-4). F-043 expects one project to wait while another goes on. (b) is a few lines shorter, but the owner types `start` after each merge. (c) puts two open PRs in one project and needs a watch beside the build. The cost of (a): a slow merge holds the whole project; `park` frees it |
| C2 | A `FINISHED` whose PR is open. Re-opens R-101 | (a) Watched the same way · (b) Exit 1 as today, and only `not merged` is watched | (a) | HND-9 speaks of any `awaiting-merge` item. (b) needs a branch to tell the two apart. With (a) the owner no longer gets exit 1 on an open PR; exit 1 stays for a closed one. craft writes `FINISHED` after the merge, so this is rare |
| C3 | `not merged <x>`, where `<x>` is not a PR of the project. Extends R-094 and R-099 | (a) The item is `blocked`, the session is stopped, exit 1 · (b) As the other `BLOCKED` today: the `status` alone, no stop, exit 1 | (a) | It is H5, which F-014 will give to every other `BLOCKED`, and it costs no code. With (b) the next `craftory start` builds the same item again. With (a) it goes past it, and `craftory accept` opens it again |
| C4 | Where the watched url is kept. Extends R-095 | (a) A `url` on the `awaiting-merge` event · (b) Read back from the `status` event before it | (a) | The event then stands alone after a restart. (b) needs a search by the order of the lines, and parses the reason again. A field cannot be added to old lines later (D-1, counter-case R-013). The owner sees no difference |
| C5 | `gh` fails while the PR is watched | (a) It throws: exit 1, the item stays `awaiting-merge`, the next `start` watches again · (b) The error is printed, and `start` looks again a minute later | (a) | No item is failed, which is the half of SUP-6 the brief needs. The other half, to go on when the host answers, is M6. (b) needs a catch, and a bad login would loop for ever. The cost of (a): one network cut in a night of waiting ends the command, and the owner types `craftory start` again |
| C6 | How often `gh` is asked | (a) Every 60 s, a constant · (b) Every second, with the poll of the status · (c) A setting | (a) | 60 calls an hour, and the owner waits at most a minute after a merge. (b) is 3600 calls an hour, each of which blocks the process for 0.5 s. (c) waits for a need (D-1) |
| C7 | What the owner sees during the wait | (a) One line when the wait begins: `T-001 waits for the merge of <url>` · (b) Nothing | (a) | Today exit 1 names the item and the url. With (b) that is lost: a wait looks like a build, and nobody merges. It is one `console.log`, and the evidence passes without it. F-014 will print the project states, F-038 will send the message |

## Test strategy

Vitest, Given/When/Then, `sut`, no network, the existing stubs. `npm test`, then mutation on the changed
lines.

**New**

- `test/loop.test.ts`, for `FINISHED` and for `BLOCKED integrate: not merged`: open then merged (the next
  item is launched, one line is printed, the session is stopped once); open then closed (exit 1). Then:
  - no call to `gh` before 60 s, one at 60 s;
  - `not merged` with a branch, and with the url of another project: `blocked`, one `stop`;
  - a dependent item is launched after the merge that ticks its dependency;
  - a wait cut by a failing `gh`, then a `start` that ends it; `park` during the wait; two starts.
- `test/status.test.ts`, `deliveryOf`: `finished`; `integrate` with `not merged <x>`; another phase; another
  reason; `not merged` in the middle of a reason; `yielded`.
- `test/scope.test.ts`, `awaitedMerge`: none; awaited; then `done`, `park` or `accept`; awaited twice, the
  last url; another project.

**Existing tests whose expectation changes**, all in `test/loop.test.ts`

| Test | Change |
|---|---|
| `Given a pull request of the project that is $state, When the run finishes with $url, …` | The `OPEN` row leaves: `start` now waits. In the other two, T-002 ends `CLOSED`, not `OPEN`: `T-002 is blocked` |
| `Given gh cannot be asked, When the run finishes, …` | The next `start` finds the PR `CLOSED`, not `OPEN`: it journals `blocked`, then builds T-002, which ends `CLOSED` too |
| `Given a run that did not finish, When start is asked for no item again, …` | The second run ends `CLOSED`, not `OPEN`: `T-001 is blocked` |

**Existing tests that only need one more line.** `start` now awaits once before the first launch. A test
that reads the launch right after `sut(run)` first calls `vi.advanceTimersByTimeAsync(0)`:

- `test/loop.test.ts`: in `endSession`, before `writeElection` in the three-item test, and in the test of
  the session that cannot be stopped.
- `test/start.test.ts`: `Given turn ends with no status`, `Given an item of toy that is building`, `Given an
  item accepted while another builds` (two), `Given an election journaled while an item builds`, `Given a
  run that ends with $content`.
- `test/scope.test.ts`: the `order` helper gives a `url` to the `awaiting-merge` event, for its type.

## Out of scope

- The message to the owner: F-038.
- The worktree and the branch of a merged PR: F-020.
- The other `BLOCKED` ends, the project states, their text: F-014.
- Several projects in one command: F-043. The wait is asynchronous between two looks, so it can share.
- Going on by itself when an unreachable host answers again: M6 (SUP-6).
- A hand-off cut at any step: F-017.

# Design — several-projects-in-parallel

> Brief: F-043 (PRJ-3). Several projects build in parallel, one item at a time each. A project that
> waits for a merge leaves the others building.
> Status: self-reviewed ×2

## Context

- **What exists.** `openRun(home)` in `src/start.ts` finds the run that is building. It takes the last
  `session` or `status` event of the whole journal, and the last `launch` of the whole journal.
  `recordEnd` calls it: at each start, once the status is written, and after each pause of the merge
  watch.
- **What is missing.** `session` and `status` events do not say which project they belong to. One
  journal serves all projects, so `openRun` cannot tell them apart.
- **What already fits.** `launch`, `accept`, `park`, `done`, `awaiting-merge` and `blocked` hold the
  `path` of the project (R-082, R-095, R-097). `awaitedMerge` and `standingOf` filter on it. Each run
  has its own state directory.
- **Rulings kept.** R-011 and R-016 (append-only, typed with no check), R-045 (one session number over
  all projects), R-082 (a project is named by its path), R-098 and R-099 (the order of an end).
- **Rulings touched.**

| Ruling | Effect |
|---|---|
| R-069, `start` on another project is refused while an item builds | Reversed |
| R-085, "building" is read on the whole journal | Narrowed to the events of one project |
| R-046, refused a session event that also holds the project | Reversed for the path (C1) |
| R-068, a status event holds the parsed status | Extended with the path (C1) |
| R-065, a start closes a missed run it finds | Narrowed to the runs of its own project (C4) |
| R-058, line order ties a run id to its session | The event is kept; line order no longer ties it when two projects build (C3) |

## Requirements

1. R1. `start` on a project launches its item while another project builds.
2. R2. A second `start` on a project that builds is refused, as today.
3. R3. The end of a run is journaled, asked to `gh` and stopped with the ids of that run, in any order of
   the lines of two projects.
4. R4. A project that waits for a merge leaves the others building, and its watch is not cut by them.

## Design

The design assumes the recommended option of each candidate.

```
one journal                                          openRun(home, "/toy")
 launch   /toy    T-001  stateDir run-1   ─────────►  launch  ┐
 launch   /other  T-001  stateDir run-2               skipped │
 session  /other  other-T-001-1  2222…                skipped ├─► T-001, run-1, 1111…
 session  /toy    toy-T-001-1    1111…    ─────────►  session ┘
 status   /other  finished                            skipped    toy still builds
```

### The defect, reproduced

Probes ran in a throwaway copy, on real git repositories, with the stub `claude` and the stub `gh`.

| Case | Before | After |
|---|---|---|
| `start` on `other` while `toy` builds | Refused: nothing is launched | Both build. A second `start` on each is refused |
| `toy` waits for a merge, `other` builds | The watch of `toy` ends: `an item is building: other-T-001-2` | `toy` waits, `other` builds two items |
| Lines interleaved as above, `other` ends first | `claude stop 11111111` from the checkout of `other`: **the session of `toy` is stopped while it works** | `claude stop 22222222` |
| Lines interleaved as above, `toy` ends first | `toy` throws `an item is building`, though its status is written | Its end is journaled |

The interleaving is real. Two `craftory start` processes, typed at the same time with a stub `claude`
that takes 1 s and 2 s, wrote `launch b, launch a, session b, session a`. Seen in 2 runs of 2.
`launchCraft` appends `launch`, waits for two calls to `claude`, then appends `session`.

### The change

`src/journal.ts`: `session` and `status` gain `readonly path: string`.

`src/session-host.ts`, in `launchSession`:

```ts
const { path } = launch.project;
appendEvent(journal, { kind: 'session', path, name, shortId, fullId });
```

`src/start.ts`:

```ts
const openRun = (home: string, path: string): OpenRun | undefined => {
  const events = readJournalSoFar(journalPath(home)).filter(
    (event) => 'path' in event && event.path === path,
  );
  // unchanged from here: the last session or status, the last launch
};

const recordEnd = ({ claude, gh, home, project }: Start): void => {
  const run = openRun(home, project.path);
  // …
  appendEvent(journal, { kind: 'status', path, status });
```

Three files, 15 lines added, 7 removed. It passes the type check on `src`, and the lint.

### Edge behaviour

| Case | What the owner sees |
|---|---|
| Two starts on two projects at the same time | Both build. Both session names may end with the same number (`a-T-001-1`, `b-T-001-1`): the names still differ |
| A run of `other` ended while no `start` waited for it, then `start` on `toy` | `toy` builds. The end of `other` is journaled at the next `start` on `other` (C4) |
| A run was open when craftory was updated | C2 |
| Two starts on the same project within the seconds of a launch | They can launch twice, as today: F-017 |

## Decision candidates

| # | Choice | Alternatives (≤3) | Recommendation | Why |
|---|---|---|---|---|
| C1 | What ties a `session`, and the `status` that closes it, to a project. Reverses R-046 in part | (a) The `path` of the project on both events · (b) The `stateDir` of the launch on both events | (a) | (a) is 3 files, +15 −7: one filter in `openRun`, the rest unchanged. (b) is 4 files, +23 −12: `openRun` finds the launch by path, then the session by `stateDir`, and `Launch` gains a field. Both pass the same probes. (a) names a project as the other events do (R-082). (b) names the exact run, which matters only when one project has two open runs, and R2 forbids that. The field is permanent: old lines cannot gain it. ASK(a\|b): the smallest code (a) against the exact run on each line (b), in a format that cannot be changed later; the owner asked to choose |
| C2 | Lines already written, with no `path` | (a) They match no project · (b) They count for every project: the filter becomes `!('path' in event) \|\| event.path === path`, same size · (c) They take the path of the launch line before them: a pass over the journal, not written | (a) | The only known journal holds 4 lines and its run is closed: the three options give the same result on it. With a run left open by the old version, (a) forgets it: `start` launched a second item of the project in the probe. (b) refuses that start, but with an older closed run of `other` in the journal, `start` on `other` stopped the session of `toy` in the probe. (c) is right in both cases, and is code for a case that has not happened. With (a), update craftory when nothing builds. ASK(a\|b\|c): no code for a case not seen (a) against never two items in one project, even across the update (c); the owner asked to choose |
| C3 | The `run` and `election` events, which hold no path either | (a) Left as they are · (b) `path` on both: 15 more lines added in 4 files, and `recordRunId` gains a parameter | (a) | No code reads them, and the evidence of F-043 names neither, so the counter-case R-013 does not apply. The cost: when two projects build, such a line does not say whose it is. The run id can be read again from the transcript of the session. The item that first reads these events adds the field. Trade-off: smallest code vs complete lines -> smallest code. Basis: DOCTRINE(D-1) |
| C4 | A missed run of another project. Narrows R-065 | (a) Closed by the next `start` on its own project · (b) Closed by any `start`, as today | (a) | (a) falls out of the filter. (b) needs a loop over the projects, and lets one project stop the session of another. The end still lands under its own project (R-097). Trade-off: smallest code vs an earlier record -> smallest code. Basis: DOCTRINE(D-1), PRJ-3 |

## Test strategy

Vitest, Given/When/Then, `sut`, no network, the existing stubs. `npm test`, then mutation on the changed
lines.

**Two projects in the stubs.** The stubs write in the root they are given, and `Start` carries the paths
of `claude` and `gh`. So each project gets a root of its own, with its remote, its checkout, its stub
`claude` with its own id, and its stub `gh`. Both share one home. No stub changes.

```
root/home                    one journal, one events file
root/toy/{remote.git,author,checkout,claude,gh,calls}      ids 1111…
root/other/{remote.git,author,checkout,claude,gh,calls}    ids 2222…
```

**New**, in `test/parallel.test.ts`. The first one is written first and seen red:

1. Lines interleaved as in the diagram, `other` ends first: each session is stopped once, from its own
   checkout, and each outcome is journaled under its own project. In one process a launch cannot be cut
   in two, so the test takes the `session` line of `toy` out of the journal, starts `other`, then
   appends the line again.
2. Two starts on two projects: one launch each. A second `start` on each throws `an item is building`
   and launches nothing.
3. `toy` waits for a merge while `other` ends an item and launches its next one. The merge of `toy` then
   ends its wait.

**Existing tests whose expectation changes**

| Test | Change |
|---|---|
| `test/session-host.test.ts`, `Given a project and a home with no journal, …`, and the `SESSION` constant | The event holds `path` |
| `test/craft.test.ts`, `Given a project with $name, When craft is launched, …` | The `session` event holds `path` |
| `test/start.test.ts`, `Given a run of another project nobody waited for, …` | `start` on `toy` leaves the run of `other` as it is; `start` on `other` then journals its end (C4) |

## Out of scope

- Pause, skip and the project states: F-014.
- Restart and adoption of a run: F-018.
- One command that builds several projects: `start` serves the project of the current directory (R-072).
- Two starts that race on one project: F-017.
- A paid run on the toy repository: the evidence is hermetic.

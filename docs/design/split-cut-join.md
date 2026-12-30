# Design — split-cut-join

> Brief: F-045 (H3, CUT-3, SCH-3). The cut mode `split` is accepted. On `YIELDED <run-id> <phase>` craftory journals the
> hand-off, stops the session, waits for its exit, and starts a joining session in the same directory, with the same state
> directory. The item is done in several sessions and one run.
> Status: self-reviewed ×2

## Context

- **What exists.** `build` launches, polls the `status`, ends the run, then takes the next item. A start that finds an open run
  adopts it. `YIELDED` is parsed, then `undelivered` makes the item blocked. `cut-mode=split` is refused for that reason.
- **What is missing.** The step from a yield to the next session, and a run that has more than one launch line.
- **The closest pattern.** `carryOutRetry`: a journal line first, the pid read before the stop, the wait for the exit, a new read
  of the run after each wait.
- **Prior design.** `idempotent-hand-off.md`, `retry-continue-same-run.md`, `restart-adopt-live-sessions.md`,
  `fixed-approvals-hook-copy.md`, `caps-stop-raise-resume.md`, `cut-mode-default-override.md`.
- **Rulings kept.** R-102, R-127, R-134, R-140 to R-146, R-149, R-150, R-155, R-156, R-160, R-212, R-238, R-241, R-263. D-1, D-2, D-5 to D-8.
- **Rulings the brief changes.** R-117: a yielded status of a run is joined, and no longer blocks the item. The refusal of `split`,
  written with F-044, goes.
- **Lessons.** 001: its sentence "The state directory names one launch" stops being true here. 002: no line that no start can end.
  003: each value in a prompt is one word. 006: the listing drops the pid before the process has exited. 007: the lines below are recorded ones.

## Requirements

1. R1. `cut-mode=split` and `cut-mode-<item>=split` are accepted, and the launch holds `--boundaries split`.
2. R2. An item that yields, then finishes, is done in one run: one state directory, one `done`, one `run` line.
3. R3. The prompt of a join is `/craft:run`, the `--policy` flags of the launch, `--join <run-id>`. No text of a session is in it.
4. R4. craftory killed at any step, then started again, never has two live sessions and never loses the join.
5. R5. The cap, the estimate, the status view, a retry, a discard and the cleanup after a merge work on a joined run.
6. R6. A pause, a newer start, a cap that is reached or a changed hook copy, each during the hand-off, starts no session.

## Design

The text assumes the recommended option of each candidate.

```
 toy-T-001-1 works ── status: YIELDED swap-case-text implementation
      │
      ▼
 hook copy changed? ──yes──► halted, stop, settled
 resume.prompt names another run, or none? ──yes──► blocked, stop, settled
 cap reached? ──yes──► capped, stop, settled
      │ no
      ▼
 journal: status {yielded, swap-case-text, implementation}     ◄── the hand-off, before any file changes
 read the pid ─► claude stop ─► journal: stop ─► wait for the exit ─► end the leftovers        no `settled` line
      │
      ▼
 claude checked ─► newer start? paused? hook copy changed? ──yes──► no join
      │ no
      ▼
 remove status, then resume.prompt ─► journal: launch {joins: swap-case-text} ─► claude --bg ─► journal: session
      │
      ▼
 toy-T-001-2 works ── the same wait, the same end. It yields again: the same path. It finishes: done, stop, settled
```

The journal of an item that yields twice, from the prototype:

```
launch session status stop          toy-T-001-1   /craft:run --policy … --boundaries split T-001
launch session status stop          toy-T-001-2   /craft:run --policy … --join swap-case-text
launch session status done stop settled run       toy-T-001-3
```

### Pinned: what craft leaves and takes

From `docs/probes/PB8/` (craft at `0ef0c5de`, CLI 2.1.358) and craft's `skills/run/resolve.md`.

| Fact | Recorded | What follows |
|---|---|---|
| The status | `state-1-status.txt`: `YIELDED swap-case-text implementation` | The run id and the phase, both checked by the grammar: one word each |
| The join prompt of craft | `state-1-resume.prompt.txt`: `/craft:run --join swap-case-text`, the same at the second yield | It names the run and nothing else |
| The prompt that worked | `journal.jsonl`: the `--policy` flags, then `--join swap-case-text` | R3 |
| The mode after a join | `ledger-2.txt`: `RESOLVE: --boundaries split --policy …`, with no such flag in the prompt | The mode is fixed for the run by craft |
| Any flag beside `--join` but `--policy` | dropped, by craft's text | `--config` is not passed: craft takes it from its record |
| The run key in a joining session | `run-ids.jsonl`: the time the run was opened, before the launch of sessions 2 and 3 | `findRunId` finds nothing there |
| `status` | the last tool call of the run, 5 to 9 s before the end of the turn | The boundary line is already in the run record: the session can be stopped at once (C12) |
| Two joins of one boundary | one atomic claim, the other ends `BLOCKED resolve`, by craft's text | A second line of defence, not relied on |
| A resume of the session that yielded | it goes on by itself, `continued in the yielding session`, by craft's text | A retry after a refused yield works |

### What the journal holds (C1, C2)

```ts
// src/journal.ts, on the kind `launch`
// The run that this session goes on with. None on the launch that opens a run.
readonly joins?: string;
```

- **The hand-off line is the `status` line of today.** It already holds the run id and the phase. No new kind.
- **The join is a `launch` line**: same item, same `stateDir`, same `hooks`, same `approvals`, its own name and prompt, and `joins`.
  `flags` holds the policy pairs.
- **The session that yielded gets no `settled` line.** That line says that nothing is left to do for a launch (R-141), and the join is
  left to do. The launch line of the join takes its place. So the run stays "in flight" for every reader that asks: `retry`, `refuseBuilding`,
  the status view.

### When a join is due: `src/hand-off.ts`

```ts
export type HandOff = Pick<Opening, …> & {
  readonly cleans?: string;
  readonly approvals?: Approvals;      // these two come from a launch: a cleanup has none
  readonly joins?: string;
  …
};
export type Join = HandOff & { readonly approvals: Approvals; readonly runId: string };

export const joinAfter = (last: HandOff): Join | undefined => {
  const { approvals, joins, session, since } = last;
  if (approvals === undefined) return undefined;
  const closing = since.findLast(({ kind }) => CLOSINGS.includes(kind));
  const unseen = session === undefined ? joins : undefined;
  const runId = closing === undefined ? unseen : yieldedId(closing);
  return runId === undefined ? undefined : { ...last, approvals, runId };
};
```

| The last hand-off | A join is due |
|---|---|
| Its last closing line is a yielded status | yes, with the run id of that status |
| It is a join with no session line, looked for and not found | yes, with its own `joins` |
| An outcome follows the yield: `blocked`, `capped`, `halted` | no |
| A cleanup, whatever its status | no |

Three readers assumed one launch for each state directory. Each gives a wrong result on a joined run:

| Symbol, line today | Fault on a joined run | Change |
|---|---|---|
| `handOffOf` (47) | It takes a retry line older than the join: `since` then holds the end of the session before | The retry is looked for after the launch line only |
| `stillUnsettled` (119) | A slow process that ends session 1 takes session 2 for it. It would kill its processes and settle it | Also compares `at`, the time of the launch line |
| `isUnseen` (147) | A slow look writes the `session` line of a join that another start launched | The same comparison, in one shared `isSame` |

`findLaunched` (153) settles a launch that never started. It leaves a join as it is: it is still due.

### `src/start.ts`

```ts
// A pause takes effect at the end of a session, and the next start joins the run.
// A halt cannot hold it back: the one of an item that was retried still stands.
const dueJoin = (run: Ordered): Join | undefined => {
  refuseReplaced(run);
  const { home, project } = run;
  const events = readJournalSoFar(journalPath(home));
  if (pausedState(events, project.path) !== undefined) return undefined;
  const last = unsettledHandOff(home, project.path);
  return last && joinAfter(last);
};

// Launches nothing when the session of the join was found, or when an order holds it back.
const launchDue = (run: Ordered): void => {
  const join = dueJoin(run);
  if (join === undefined) return;
  const halt = changedCopyHalt(run.home, join);
  if (halt !== undefined) {
    haltJoin(run.home, join, halt);
    return;
  }
  const { item, runId, session, stateDir } = join;
  console.log(`the run ${runId} of ${item} goes on in a new session`);
  // With no session line, a status is the one of the join itself, and nobody read it.
  if (session !== undefined) removeYield(stateDir);
  launchJoin(run, join);
};

const joinYielded = async (run: Ordered): Promise<void> => {
  let due = dueJoin(run);
  while (due !== undefined) {
    const { path, stateDir } = due;
    await refuseFailingCli(run);
    // Another start may have launched this join since.
    await findLaunched(run.claude, run.home, path);
    launchDue(run);
    await handedOff(run, stateDir);
    await recordEnd(run);
    due = dueJoin(run);
  }
};
```

From the `dueJoin` of `launchDue` to the launch line there is no wait.

| Symbol, line today | Change |
|---|---|
| `reportedEnd` (163) | takes the whole `Start`. A yielded status of an item has the outcome of `yieldOutcome`: `blocked` when `resume.prompt` does not name the run, else what `excessOf` and `cappedOutcome` say, else none |
| `endOf` (177) | no outcome and no status when the status file is gone and a join is due: craftory was killed after the removal |
| `settleRun` (209) | on a yield: with no pid listed it waits 5 s (`EXIT_LIMIT_MS`), and it writes no `run` line |
| `build` (534) | `await joinYielded(run)` after `recordEnd` |
| `start` (628) | the same after `endRun`. `ended` is `unsettledHandOff(…) ?? awaitedIn(run)`: with `last`, `start T-001` built T-001 twice after a kill between the launch line and the session line of a join (seen on the prototype) |

`settleAfterExit` in `src/leftovers.ts` writes `settled` only when no join is due.

### The order, and a kill at each step (C3, C4)

| # | Step | Killed after it, what is there | The next `craftory start` |
|---|---|---|---|
| 0 | craft writes `status` | The run is open, the file is there | Adopts the run, reads the status, goes to 1 |
| 1 | `status` line | Session 1 alive and idle, both files | Does 2 to 4 again, then goes on. No second `status` line |
| 2 | `claude stop` returned | Session 1 exiting, maybe with no pid in the listing | The same. With no pid listed it waits 5 s |
| 3 | `stop` line | The same as 2 | The same. A second `stop` line |
| 4 | Exit seen, leftovers ended | No session | The same. `claude stop` on a stopped session exits 0 (R-146) |
| 5 | `status` removed | `resume.prompt` alone | The journal still says that a join is due. The stop again, then 6 |
| 6 | `resume.prompt` removed | An empty directory | The same |
| 7 | `launch` line | No session, or one that starts, or one that lives | Looks for its name, twice ten looks: the table below |
| 8 | `claude --bg` answered | Session 2 alive, no `session` line | Finds it by its name, writes the line, waits on it |
| 9 | `session` line | Session 2 alive | Adopts it, as any run |

| At step 7 the session is | The next start |
|---|---|
| alive | One look finds it. Its line is written. Nothing is launched |
| still starting | A later look finds it |
| never started | After twice ten looks, about 20 s, the join is launched again, with the same prompt. Its line follows the first one, with the same name |
| not found, but a `status` is there | `start` throws and launches nothing: nobody has read that status, and it is kept |
| not known: the listing fails or prints nothing | `start` throws and launches nothing (R-144). The join stays due |

- **Two looks.** The one at the top of `start` finds what a kill left. The one before a join finds what another start launched since: without it,
  two starts launch the same join.
- **Journal before files** (HND-5): the only change of a file comes at step 5, after the `status` line.
- **`status` is removed first.** With `resume.prompt` gone and `status` there, a restart would read a refused yield.
- **The old session has exited before the launch line.** The sign is the exit of the pid listed before the stop (R-134). The listing drops
  the pid up to 2.7 s after the stop, and in 4 stops of 6 over 1 s before the exit (`PB3.md`). A start that comes in that second lists no
  pid. It waits 5 s instead: the longest exit measured is 2.4 s. The same wait covers a listing gap.
- **The same yield read twice**, by a restart or by two starts: `openRun` is closed by the first `status` line, so there is no second one.
  Of two starts, the older one throws in `dueJoin`.

### An order or an event during the hand-off (C8, C9)

| What comes | Before the launch line of the join | After it |
|---|---|---|
| `craftory pause`, also given earlier in the session | The session is stopped, no join. `start` prints `toy is paused` and ends, exit 0. The next `start` joins | It holds at the next yield, or at the end of the item |
| `craftory pause --now` | The same: the run has a status, so there is nothing to cut | It cuts session 2: `blocked`. `retry` resumes session 2 |
| The cap is reached | Read at the yield: `capped`, no join. `retry --cap` resumes session 1, which goes on past its boundary | Read at each poll, over all the sessions: session 2 is stopped |
| A newer `craftory start` | The older one throws. The newer one stops session 1 again and joins | The newer one looks for session 2 and adopts it |
| A changed hook copy | At the yield: `halted`, the status is not journaled. Later: `halted`, then `settled`. No join | Seen at the first poll, as for any session: the launch line carries the hash of the first launch |
| `park` or `skip` of the item | The run goes on, as an open run does today | The same |
| `retry` of the item | Refused: `toy-T-001-1 has not ended: craftory start goes on with it` | The same |
| `start T-002` | T-001 is joined and ended first, then T-002 is built (R-151) | The same |
| The CLI fails its check | `start` throws, the project is told halted. The next start joins | — |

### `src/craft.ts`, `src/state-dir.ts`

```ts
export const launchCraft = (launch: CraftLaunch): void;                                        // unchanged for its callers
export const launchJoin = (host: Pick<CraftLaunch, 'claude' | 'home' | 'project'>, join: Join): void;
export const joinedRun = (prompt: string): string | undefined;                                 // /--join (\S+)/

export const readJoinPrompt = (stateDir: string): string | undefined;                          // undefined with no file
export const removeYield = (stateDir: string): void;                                           // status, then resume.prompt
```

- `launchCraft` and `launchJoin` share one private function: the name, the launch line, the settings, `launchSession`. It replaces `launchEvent` (49).
- `launchJoin` calls `refuseStale` as a launch does. It does not call `copyHooks`: the copy of the run is used, and its files are 0444.
- The approvals come from the launch line, not from the project record (C7).
- `findRunId` (103) and `runIdIfAny` (114) answer `joins` when it is there, before any transcript. Nothing else changes for the readers of the id.
- `recordRunId` runs at the end of the run only. The last session answers its `joins`, so the run has one `run` line.

### What `resume.prompt` decides (C5)

It is compared, never launched. Only the first word after `--join` is read.

| `resume.prompt` | Result |
|---|---|
| `/craft:run --join swap-case-text` | joined |
| `/craft:run --join swap-case-text --policy integrate=always`, then a line of text | joined. The launched prompt is the same, to the byte |
| `/craft:run --join other`, a text with no `--join`, no file | `T-001 is blocked: yielded, but its resume.prompt does not name the run swap-case-text`. `retry` resumes session 1 |

### A yield that nobody asked for (C6)

- **In a run whose mode is `continue` or `compact`.** It is joined. The run did stop, and its record is open. craft never writes it there.
- **From a cleanup session.** As today: `toy-cleanup-T-001-2 left something: YIELDED …` after a merge, the item blocked after a discard. No join.
- **`YIELDED` that does not parse** is malformed: the item is blocked, as today.

### The readers of a launch line

"None" means: no change of code, and the result is right on a joined run.

| Reader | On a joined run | Change |
|---|---|---|
| `meter.ts` `sessionsIn` | One row per session: each launch has its own name | none |
| `budget.ts` `itemRows`, `raisesOf`, `cappedTokensOf` | The spend sums every session of the item. A raise is found by the state directory, whatever session it resumed | none |
| `estimate.ts` `finishedIn`, `isLaunched` | The sessions are summed by item: one item, one figure. No new offer at a join | none |
| `scope.ts` `isDoneAndHalted` | A join is a launch that comes before `done` | none |
| `project-state.ts` `isTold` | A join makes a state new again, as a launch does: a pause at a later yield is journaled again | none |
| `scheduler.ts` `recordElection` | One election for each state directory, so one for each run | none |
| `status-view.ts` | Between the sessions: `toy is building T-001`, with session 1. After the launch line: `toy-T-001-2, not seen yet`, then session 2. The phase is read with `joins` | none |
| `crash.ts` `resumesOf` | Counted by session: each session has its 2 resumes | none |
| `retry.ts` `runToRetry`, `refuseLost`, `orderFresh` | The last session is resumed. The discard line holds the run id | through `findRunId` |
| `cleanup.ts` `leftoversOf`, `discardSteps`, `openRefusal` | The cleanup names the run. One state directory, so one name for the kept branch | through `findRunId` |
| `run-record.ts`, `boundary.ts`, `asks.ts` | The record of the run is found, so a wait at a boundary is not told as an ask | through `runIdIfAny` |
| `pause.ts`, `leftovers.ts` | The last session is the one that is cut | `leftovers.ts`, above |

### `src/cut-mode.ts` and the texts

`CutMode` gains `'split'`, and the constant `SPLIT` with its refusal goes. One message is left:

```
not a cut mode: <entry>; give cut-mode=continue, compact or split, or cut-mode-<item>=continue, compact or split
```

| Where | Change |
|---|---|
| `src/cut-mode.ts` `isCutMode` (16), `refusalOf` (22) | the third mode; one message, one parameter |
| `src/approvals.ts` `approvalFrom` (35) | the same words in the message of an unknown entry |
| `src/cli.ts` `USAGE`, lines 86, 87, 96, 97 | `continue\|compact\|split` |

`split` typed by hand in `projects.json` was passed over. It now holds, as it is a known mode (R-323).

### The pages to change

| Page | Change |
|---|---|
| `docs/PRD.md`, H3 | the order: stops the session, waits until its process has exited, then removes the two files |
| `docs/PRD.md`, HND-8 | the run id of a joining session is the one of `YIELDED`: that session prints the key with an older time |
| `docs/PRD.md`, SCH-3 | "the same `--policy` flags" gains "as the launch of the run" |
| `docs/lessons/001-read-the-run-again-after-a-wait.md` | "The state directory names one launch" (55) and "Compare the state directory and the time of the retry line" (61): a run has one state directory and several launches, so the time of the launch line is compared too |
| `BACKLOG.md` | F-045 ticked with the link to this page; the M5 row of the milestone table |
| `docs/RULINGS.md` | the rows of this page, and R-117 marked as superseded for a yielded status |

There is no README. The guard, the driver contract of craft and the doctrine do not change. `docs/design/cut-mode-default-override.md`
describes F-044 and stays as it was written.

### Limits

- **A session that yielded and that Claude Code no longer lists.** `claude stop` exits 1 on it, so each start throws and the project stays
  there (C10). The end of any run has this limit today (`idempotent-hand-off.md`). Not seen at a yield.
- **A join that never started, then a hook copy that changed.** The project is halted. `skip` ends it, and what the run left is removed by hand.
- **A join that left a `status` and that is never found.** Each start throws `the state directory already holds a status: <dir>`, and a retry is
  refused. The owner reads that file, then removes it: the next start goes on. Forced with a stub, not seen.
- **A pause at the yield of an item that was halted, then retried.** The join is held, but `start` tells the old halt. The next start joins.
- **5 s is a measured bound, not a proof.** A session that takes longer to exit, with no pid listed, would overlap the first seconds of the next one.
- **A yield whose status was never written** waits, as today: F-046.

### Tried

A throwaway copy holds this code, with a stub that writes the files of `docs/probes/PB8/`. The type check and the lint of `src` pass.

| Check | Seen |
|---|---|
| `src` | 203 lines added, 61 removed, in 7 files. The texts of `cli.ts` and `approvals.ts` were not changed |
| Two yields, then `FINISHED` | 3 sessions, 1 state directory, 1 `done`, 1 `run`. Three rows of 87,598 tokens in the meter |
| Killed before and after each of the 17 lines of the item, and 5 more | 44 of 44: three sessions of T-001, one `done`, never two sessions with no stop between them |
| Killed after the `stop` line, the process still alive | No join while it lived. Without the wait of 5 s: red, a join beside it |
| A process that still ends session 1 when session 2 runs | It writes nothing. Without the comparison of `at`: red, it takes session 2 for its own |
| Text and flags in `resume.prompt`; another run; no `--join` | As in the table above |
| A pause, a newer start, a changed copy, the cap, a changed policy, at a yield | As in the tables above |
| The cap reached in session 2, then `retry --cap` | Session 2 is resumed, and the spend holds both sessions |
| The status view after the stop, and after the launch line | As in the table of the readers |
| Existing tests, unchanged | 2,496 of 2,520 pass. 23 of the 24 that fail are on the refusal or the text of a cut mode, 1 is the yielded row of `test/start.test.ts` |
| Mutation, a real session, a discard of a joined run | Not run |

## Decision candidates

| # | Choice | Alternatives (≤3) | Recommendation | Why |
|---|---|---|---|---|
| C1 | How the journal holds a join | (a) The `status` line is the hand-off; the join is a `launch` line with the field `joins` · (b) A new `yield` line first, then the same launch line · (c) A new kind `join`, as `cleanup` is | (a) | The `status` line has the run id and the phase already, and it comes before any file changes. (b) writes them twice. (c): the meter, the cap, the estimate, the scope and the retry read `launch`, and each would need the new kind. R-170 gave a cleanup its own kind because it builds no item; a join does. Level: contract. Trade-off: session-that-goes-on-with-a-run -> launch-line-with-its-run. Basis: R-141, R-170, R-068, DOCTRINE(D-1). |
| C2 | Whether the session that yielded is settled | (a) No: the launch line of the join closes it · (b) Settled after its exit, and the join is looked for behind the `settled` line | (a) | With (b), a kill between the two leaves a project that looks idle: `retry` would open the old session again, and the status view would name another item. Level: mechanics. Trade-off: sign-of-a-done-hand-off -> settled-event. Basis: R-141, HND-5. |
| C3 | When the two files are removed | (a) After the exit, right before the launch line · (b) After the `status` line, before the stop, as H3 lists it | (a) | Both journal first. With (a) a restart reads the yield again from its file, and the check of `resume.prompt` and of the cap is made again after a kill between two lines. (b) loses them, and a session that still ends its turn has an empty directory. H3 of the PRD is put in this order. Level: mechanics. Trade-off: removal-of-a-read-status -> just-before-the-launch. Basis: HND-5, PATTERN(docs/probes/PB8/handoff.sh). |
| C4 | The sign of the exit when no pid is listed | (a) A wait of 5 s · (b) The pid kept on a journal line, and waited for · (c) Nothing, as for a retry | (a) | (c) starts a second session beside the first: red on the prototype. (b) is a proof, but a pid is given again: a start days later could wait for ever on another program. Level: mechanics. Trade-off: sign-of-an-ended-stop -> listed-pid-exited. Basis: R-134 (a time stands for the exit when no pid can), PATTERN(docs/probes/PB3.md). |
| C5 | A `resume.prompt` that is missing or names another run | (a) The item is blocked, with the reason · (b) The file is never read, only removed | (a) | SCH-3 asks for it. A refusal beats a session that joins the wrong run. (b) saves about ten lines. Level: story. Trade-off: two-names-of-one-run -> blocked-when-they-differ. Basis: BRIEF(covers SCH-3), PRINCIPLE(a clear refusal beats a silent wrong result). |
| C6 | A yield in a run whose mode is not `split` | (a) Joined · (b) Blocked, as today | (a) | H3 has no condition on the mode. The run waits for a join whatever craftory asked. (b) needs the mode read back from the flags, for a case never seen. The cap bounds it. Level: story. Trade-off: yield-in-another-mode -> joined. Basis: BRIEF(on YIELDED craftory joins), DOCTRINE(D-1). |
| C7 | The approvals of a join after `craftory policy` changed them | (a) The ones of the launch of the run · (b) The ones of the project record at the join | (a) | SCH-3 says "the same `--policy` flags", SAF-3 "fixed before launch". A resume and a retry keep them too. The price: a narrower policy does not reach a run that is split, as it does not reach one that is resumed. Level: story. Trade-off: policy-changed-during-a-run -> fixed-for-the-run. Basis: BRIEF(SCH-3), PATTERN(retry and resume keep the approvals of the launch), R-319. |
| C8 | A pause during a split run | (a) It holds at the next yield; the next `start` joins · (b) The whole run goes on, and the pause holds at the end of the item | (a) | ORD-4: a pause takes effect after the hand-off of the current session. It also gives `pause --now` its effect during the hand-off, when no session is left to cut. Level: story. Trade-off: order-before-a-session -> holds-it-back. Basis: BRIEF(ORD-4), PATTERN(`refusePaused` and `refuseHeldBack` in src/start.ts). |
| C9 | The cap reached when the session yields | (a) Read at the yield: the item is capped, no join · (b) The join starts, and its first poll stops it | (a) | No launch starts over its cap today. (b) pays the start of a session, about $0.17 on PB8, and cuts it in its first second. A raise then resumes the session that yielded, which craft allows. Level: story. Trade-off: scope-of-an-item-cap -> all-its-launches. Basis: R-238, R-241, PATTERN(`refuseSpent` before a launch). |
| C10 | The stop of a session that Claude Code no longer lists | (a) `claude stop` always runs, and `start` shows its failure · (b) It is skipped when the listing answers without the session | (a) | The end of every run does it. The case was not seen at a yield. The price is the first limit above. Level: story. Trade-off: session-of-an-ended-run -> always-stopped. Basis: DOCTRINE(D-7), R-146, R-184, DOCTRINE(D-1). |
| C11 | What `start` prints at a join | (a) One line: `the run <run-id> of <item> goes on in a new session` · (b) Nothing | (a) | A line that also spends money is always printed. Level: story. Trade-off: showing-a-silent-row -> printed-on-change. Basis: DOCTRINE(D-6). |
| C12 | When the session that yielded is stopped | (a) At once, as on any status · (b) Once its turn has ended, 5 to 9 s later | (a) | `status` is the last tool call of the run, and the boundary line is written before it. (b) needs a wait with a limit. Level: mechanics. Trade-off: session-of-an-ended-run -> always-stopped. Basis: R-127, DOCTRINE(D-7). |
| C13 | The hash of the hook copy on the launch line of a join | (a) The one of the first launch, and the copy is checked right before · (b) A new copy and a new hash | (a) | (b) would trust a copy that a session changed, or write over the one that proves it. Level: mechanics. Trade-off: expected-hash -> launch-line. Basis: R-212, R-215, BRIEF(SAF-3). |

## Test strategy

Vitest, Given/When/Then, `sut`, fake timers, the stubs. No live run and no `claude`. The gate is the type check, the lint and the tests.

First red test, in `test/split.test.ts` (new): `Given an item in split that yields twice then finishes, When it is started, Then it is done
in three sessions of one run`. The stub reads the status and the prompt from `docs/probes/PB8/`.

| Clause of the evidence | Test |
|---|---|
| Two sessions, one run | the test above: the prompts, one state directory, one `done`, one `run` line with `swap-case-text` |
| Killed at each step | `Given craftory killed $when line $line of a split run, When it is started again, Then no two sessions live at once and the join is launched once`, over the 17 lines, with `start T-001`. After the last `settled` line, with no item: a named item that is settled is built again, as today |
| … in the wait for the exit | a real process (`startProcess`) that lives after the stop: no join before its exit, with and without its pid in the listing |
| … between the launch line and the session line | session alive, listed late, never started: rows of `test/hand-off.test.ts` for a join |
| `resume.prompt` changes nothing | flags and text added: the same prompt, to the byte. Another run, no `--join`, no file: blocked, then `retry` |
| The cap counts both sessions | `test/item-cap.test.ts`: the cap falls in session 2, then `retry --cap` resumes session 2 and counts on. The cap reached at the yield: no join |

| File | What else it proves |
|---|---|
| `test/hand-off.test.ts` | a process that ends session 1 while session 2 runs writes nothing and ends no process; a look that ends after a second launch of the join writes no line for it; a joined run retried before its yield is open again |
| `test/retry.test.ts`, `test/discard.test.ts` | a joined run is resumed in its last session; `--fresh` journals its run id |
| `test/cleanup.test.ts` | after a merge by the owner, the cleanup of a joined run names it |
| `test/run-record.test.ts` | the phase of a joined run, on `docs/probes/PB8/ledger-2.txt` |
| `test/estimate.test.ts` | a finished item of three sessions gives one figure |
| `test/pause.test.ts`, `test/changed-hook-copy.test.ts`, `test/restart.test.ts` | a pause, a changed copy, a newer start, a changed policy, each at a yield. `start T-001` after a kill at the launch line of a join does not build it twice |
| `test/craft.test.ts`, `test/state-dir.test.ts` | the prompt, the line and the settings of a join; the hash is carried; the order of the removal |
| `test/cut-mode.test.ts`, `test/cli.test.ts`, `test/approvals.test.ts`, `test/craft.test.ts` | `split` is a mode. The tests of its refusal go. The property of `cutModeOf` takes three values |
| `test/start.test.ts` | the yielded row (582) has no `resume.prompt`: blocked, with the new reason |

Helpers: a mode `split` in `test/claude-stub.ts`, which writes `state-<n>-resume.prompt.txt`, then `state-<n>-status.txt` with the `wx` flag.
`openScene`, `withCuts`, `cutAt`, `attach`, `meanwhile`, `toEnd` and `nextPolls` in `test/scene.ts`. `earlyLaunches` there counts a launch with
no `settled` before it: it is not for a split run.

Mutation runs on the changed lines, one `--mutate` with all the ranges, never `src/processes.ts`, which does not change.

What the stub cannot show: that craft takes the join. PB8 shows it, twice.

## Out of scope

- A yield whose status write failed, and a boundary that stalls: F-046. It can use `joinYielded` once it has the run id.
- The auto-compact window: F-047. The record of the cuts and `craftory cuts`: F-048.
- `auto`: M11. A paid run in `split`: PB5.
- A way out for a session that is no longer listed at the end of a run: not seen (D-1).
- The wait of 5 s for a retry, which has the same second with no pid: not seen, and a copy is stopped there (R-140).

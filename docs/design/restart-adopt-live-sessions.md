# Design — restart-adopt-live-sessions

> Brief: F-018 (SUP-1). craftory can be killed at any point. The next start reads the journal, waits again on
> the live session, and handles its end once. Killing craftory stops no session.
> Status: self-reviewed ×2

## Context

- **What exists.** `handedOff` waits on the open run, but only `build` calls it, just after a launch. A start
  that finds an open run with no status throws `an item is building` (`endOf`). F-017 already carries out what
  a kill left, once the status is there.
- **What is missing.** That wait, in `start`.
- **Rulings kept.** R-063 (one-second poll), R-100, R-116, R-119, R-129 and D-5 (a closed run was stopped by
  craftory), R-130, R-134, R-137, R-138, R-141 to R-144, R-146.
- **Rulings touched.** R-065 (C1). R-064, R-069 and R-111 on the second start that refuses (C2, C3). R-145:
  its window is larger than it says (C2).

## Requirements

1. R1. craftory killed while a session works, then started again: no stop, no launch, no resume of the live
   session. NF-5: it waits again in 30 s or less.
2. R2. The end of the adopted run is handled once: one status, one outcome, one election, then the next item.
3. R3. Two starts never launch an item twice, nor resume a session twice.
4. R4. A restart gives no extra resume to a session that keeps dying.

## Design

The design assumes the recommended option of each candidate.

```
craftory start            journal: start (its order = the number of `start` lines of the project)
   │
   ├─ launch, no session line ─► look for the name (F-017) ─► session line
   │
   ├─ open run, no status ─────► ADOPT: one printed line, then the wait of any run ──┐
   │                                                                                 │
   │    each second: a newer `start` line? ─ yes ─► this start throws, exit 1        │
   │                 status, or closed?  ─ yes ──────────────────────────────────────┤
   ▼                                                                                 ▼
 end the run (F-017) ─► wait for its merge ─► named item, or the elected one ─► launch
                                                                                  ▲
                                             a newer `start` line? throws here too ┘
```

Example. T-001 works, craftory is killed, then `craftory start`:

```
toy-T-001-1 is already building: start waits for its status
```

### What follows the wait

Nothing is copied from `buildFrom`. `endRun`, `mergeDecided` and `buildNext` already do it for a run that ended
while craftory was dead. An adopted run is that same case, a wait later.

| After the wait | `buildFrom`, its own run | `start`, an adopted run |
|---|---|---|
| End, merge, election, rest | yes | yes, the F-017 code |
| Item blocked or halted | printed, then throws: exit 1 | printed: exit 0, as for a missed run today (C7) |
| Run cut by `pause --now` | throws | the project is told as paused: exit 0 |
| Named item | was the run | see C3 |

### `src/start.ts`

The only file of `src` that changes.

```ts
// The number of starts of the project, this one included.
type Ordered = Start & { readonly order: number };

const startsOf = ({ home, project }: Start): number;      // `start` lines of this project

// Two starts that end the same run would launch the next item at the same time.
const refuseReplaced = (run: Ordered): void => {
  if (startsOf(run) > run.order)
    throw new Error(`a newer craftory start took over ${run.project.name}`);
};

const adopt = async (run: Ordered, { name, stateDir }: Run): Promise<void> => {
  if (silentRun(run, stateDir) === undefined) return;
  console.log(`${name} is already building: start waits for its status`);
  await handedOff(run, stateDir);
};

export const start = async (asked: Start): Promise<void> => {
  const { claude, home, project, item } = asked;
  const { path } = project;
  appendEvent(journalPath(home), { kind: 'start', path, origin: 'cli' });
  const run = { ...asked, order: startsOf(asked) };
  await findLaunched(claude, home, path);
  const last = unsettledRun(home, path);
  const ended = last ?? awaitedIn(run);
  if (last !== undefined) await adopt(run, last);
  await endRun(run, unsettledRun(home, path));
  await mergeDecided(run);
  // The item that ended above is the one asked for: it is not built a second time.
  const named = ended?.item === item ? undefined : namedItem(run);
  if (named !== undefined) return buildFrom(run, named);
  return buildNext(run);
};
```

| Now | Then |
|---|---|
| `carryOut` | inlined in `start`, which needs the run that was not settled |
| `silentRun(run, stateDir)` | calls `refuseReplaced` first. It runs at each poll, and again before a resume |
| `refuseBuilding` | calls `refuseReplaced` first |
| `silentRunAtNextLook`, `resumeRun`, `handedOff`, `build`, `buildFrom`, `buildNext` | take `Ordered` |

Lesson 001: no comparison of the state directory is added to the wait. Another start launches only after its own
`start` line, and that line ends this start.

### Two starts at once, measured

On 2026-12-24, two real processes of `start` against stub commands: a listing takes 0.3 s, `claude --bg` 0.7 s,
`gh` 0.5 s. The stub session exits 1 s after `claude stop`. The real listing takes 0.14 to 0.18 s here.

| Code | Both wait, then the status comes: next item launched twice | Second start typed within 1 s of the first, status already there: twice | Dead session, looks 0.3 s apart (grace cut to 10 s): resumed twice |
|---|---|---|---|
| today | cannot happen: the second refuses | **5 of 20** | cannot happen |
| adoption alone, both wait | **3 of 64** | not run | **4 of 10** |
| adoption, the newest takes over | 0 of 40 | 0 of 20 | 0 of 10 |

- The 1 ms of R-145 holds when two starts come by chance. Here both wait for the exit of the same process, then
  do the same steps in step.
- With both waiting, looks at a random distance gave 40 single resumes in 40: the window is the 1 s of a listing
  and a resume, out of 10 s.
- A second resume reaches a session that is alive: a copy with no guard (E5). R-140 stops it after it started.

### Edge behaviour

| Case | What happens |
|---|---|
| A launch with no `session` line, its session at work | Found by name, then adopted by the same start |
| The run ended while craftory was dead | As today (F-017). New: `start T-001` no longer builds T-001 again after it |
| Killed after the `status` line, before `settled`, then `start T-001` | The end is finished, and T-001 is not built again (R-156). The same after a `pause --now` that was killed halfway: a second `start T-001` builds it |
| Killed during the wait for the merge of T-001, then `start T-001` | It waits for the merge, and T-001 is not built again (R-157) |
| The session is dead with no status | The 90 s start again. Earlier resumes count, from the journal (C4) |
| Two resumes used | The line with the two ways out is printed again. No resume |
| `pause --now` while an adopted run waits | The run is closed, `start` tells the pause and ends |
| `pause`, then `start` while the first one lives | The new one takes over and ends the pause. Today it ends the pause, then refuses |
| The newest start dies on an error (an empty listing in the look by name) | The older one has ended too. Nobody waits until the next start. The session lives on |
| The older start waits for a merge | It goes on asking `gh`. It throws at its next launch, or, as today, at the next look once another start has launched an item |
| The older start is inside a call to `claude` or `gh` | It does the end of the run too. Each step can be done twice (R-146). It launches nothing |
| Two starts whose `start` lines are both written before either counts them | Both have the same order, and both wait. The window is one append and one read |
| `start T-002`, T-001 adopted, then blocked | T-002 is built (R-116). If T-001 halts the project, it is not |

### The torn last line

| Check | Seen |
|---|---|
| `SIGKILL` of a process that appends without pause, 200 times, 0.3 KB lines | 0 torn, 44,665 lines whole |
| The same, 100 times, 300 KB lines | 0 torn, 1,142 lines whole |
| A line torn by hand, then `start` twice | Both throw `SyntaxError`. The first one glued its own `start` line to the torn one |

One line is one write, and a killed process finishes it. A full disk or a power cut can still tear it: not
observed, not measured.

### Tried

A throwaway copy holds this code. Red first.

| Check | Seen |
|---|---|
| Code of today | Red as the brief says: a restart throws `an item is building`, and never waits |
| Adoption alone | The restart tests pass. Two races are red: two resumes, and a wait that goes on over the item of another start |
| This design | `src/start.ts`: 47 lines added, 26 removed. 9 new tests |
| Existing tests | 10 held the refusal and were changed: 5 in `start`, 3 in `hand-off`, 1 in `loop`, 1 in `parallel`. |
| `npm test` | 472 pass, types and lint pass |
| Mutation, real session | Not run |

## Decision candidates

| # | Choice | Alternatives (≤3) | Recommendation | Why |
|---|---|---|---|---|
| C1 | A start that finds an open run with no status | (a) It waits on it again · (b) It refuses, as today | (a) | SUP-1 asks for it. With (b) a `FINISHED` is read only when the owner types `start` again after it, so a kill stops the loop. R-065 refused (a) when nothing handled two waiters: C2 does. Trade-off: open-run-at-start -> adopted. ASK(a\|b): it reverses R-065 |
| C2 | A second start while the first one is alive | (a) The newest takes over: the older one ends at its next poll, or before its next launch, with `a newer craftory start took over toy`, exit 1. The sign is the `start` line that is already written · (b) Both wait, and one refuses at the next launch · (c) The second refuses while the first lives: the `start` line holds a pid | (a) | (b) launched twice in 3 of 64 and resumed twice in 4 of 10. (c) keeps the refusal of today, but a pid is used again by another process, after a reboot above all: each start then refuses a project that nobody builds. R-064 refused a pid for a lock. (a) needs no pid and no new event, and also closes the 5 of 20 of today. Its price: a start typed by mistake ends the loop of the other terminal, and becomes the loop. Trade-off: two-starts-at-once -> newest-takes-over. ASK(a\|b\|c): it changes the second start that refuses (R-064, R-111) |
| C3 | `start T-002`, and `start T-001`, while T-001 is live | (a) T-001 is adopted in both cases. Then T-002 is built, before the elected item. T-001 is not built again · (b) `start T-002` refuses, as today. `start T-001` and a bare `start` adopt | (a) | R-147 builds the named item before the elected one: (a) says the same, a wait later. `start T-002` then means "T-002 next". Its price: `start T-001` typed again from the shell history while T-002 is live waits for T-002, then builds T-001 again if it was done. That is a paid run (R-086 allows it today, once nothing builds). (b) avoids that, but has to refuse before it writes its `start` line, or it ends the live start of C2 and then itself. In both, `start T-001` without the "not again" check would pay T-001 twice. Trade-off: named-item-over-a-live-run -> adopted-then-named. ASK(a\|b): the owner asked for this choice |
| C4 | A session found dead with no status at a restart | (a) The 90 s start again, and earlier resumes count · (b) It is resumed at the first dead look, and earlier resumes count · (c) The 90 s start again, and the count too | (a) | It needs no code: the looks are in memory, the resumes in the journal. craftory does not know when the session died, and the supervisor restarts one in 11 s (E6): (b) can then make a copy. (c) pays two more resumes at each restart, without end. The price of (a): up to 100 s more before a resume. If restarts keep coming sooner than that, the session is never resumed. Trade-off: grace-period-at-restart -> starts-again. ASK(a\|b\|c): the owner asked for this choice |
| C5 | The trace of an adoption | (a) One printed line. The journal has the `start` line, after a `session` line with no end · (b) Also an `adopted` event with the path and the state directory | (a) | No code would read (b): C2 reads the `start` line. R-113 leaves such a field out. The adoption can be found from the order of the lines. The price: a later screen that shows adoptions has to compute them. Trade-off: field-no-code-reads -> left-out. ASK(a\|b): the owner asked for this choice |
| C6 | The torn last line | (a) Not in this item. A torn line still throws, and the owner removes it by hand · (b) The reader skips a last line with no newline, and the writer cuts it off before it appends | (a) | 300 kills tore nothing, so SUP-1 does not need it. With (a), after a full disk or a power cut every command that reads the journal throws, for all projects, until the file is mended. (b) is an estimated 10 lines in `src/journal.ts`. It loses an event in silence, and its writer can cut a line that another process is writing. `journal-events-state-rebuild.md` gave the recovery to F-018: it would move to M6, with the reboot. Trade-off: torn-last-line -> throws. ASK(a\|b): it leaves out what an earlier design gave to this item |
| C7 | The exit of a start whose adopted run ends blocked | (a) The state is printed, exit 0, as for a missed run today · (b) It throws, exit 1, as for its own run | (a) | R-121 throws only for the item that start built. No status read before or after the restart then changes the exit. Trade-off: exit-after-a-run-not-its-own -> told-not-thrown. Basis: R-121, DOCTRINE(D-1) |

If C2 is (b) or (c), `silentRun` must compare the state directory: a cut, then a launch by another start within
one poll, left the wait on the wrong run (red in "Tried").

## Test strategy

Vitest, Given/When/Then, `sut`, fake timers, the stubs. No paid run, no real signal.

**How a test kills craftory during the wait.** No journal line is written then, so the throw of
`test/hand-off.test.ts` has no place. While `start` waits, one fake timer is all that is left of it.
`vi.clearAllTimers()` drops it: no code of that start runs again. A kill does the same. The promise stays
pending, and the test does not await it.

It does not cover a kill inside a listing: that call only reads.

| File | What it proves |
|---|---|
| `test/restart.test.ts`, new | Killed at work, then `start` and `start T-001`: no stop and no launch while the session works, then each item once, the elected one second, one election. `start T-002`: T-002 second. Adopted, then blocked: told, exit 0. Dead: 9 looks give no resume, the 10th does, the earlier one counts, never a third. Two starts: the older one ends, one resume, one launch per item. Cut, then another start launches: this one ends |
| `test/start.test.ts`, `test/hand-off.test.ts`, `test/parallel.test.ts` | The second start waits and launches nothing. The older one throws the new message |
| `test/loop.test.ts` | Two starts on one exit: the new message, one launch. Two starts on one merge: unchanged |

**Helper to extend.** `test/claude-stub.ts`, mode `faithful`, gets two variants, and answers a resume without
counting it as a launch:

| Mode | Differs from `faithful` |
|---|---|
| `working` | The first session has no status until the test writes it |
| `dead` | No session is listed with a pid |

Fixtures reused: `endTurn`, `writeStatus`, `writeElection` (`test/session.ts`), `calls` (`test/claude.ts`),
`stubGh`. `test/signal-guard.ts` stays in `setupFiles`. `src/processes.ts` does not change: no `mutation` label.

## Out of scope

- `retry`: F-019. Cleanup of worktrees: F-020.
- A session that a reboot ended, and a start at login: SUP-2, M6.
- An item made `blocked` past the resume limit: SUP-5, M6.
- Ending an older start while it waits for a merge: it launches nothing anyway (D-1).

# Design — idempotent-hand-off

> Brief: F-017 (HND-5). A hand-off is in the journal before anything changes. A start that follows a kill
> first does what the journal says was not done. It looks for a session by its name before it launches again.
> Status: self-reviewed ×2

## Context

- **What exists.** One start does: `status`, outcome, `claude stop`, wait for the exit, leftovers, run id,
  election, `launch`, `claude --bg`, `session`. `openRun` reads one thing back: is a run open.
- **What is missing.** Nothing reads a hand-off that stopped halfway. The next start builds the item again,
  or forgets the elected one.
- **No kill is needed.** An empty listing just after `claude --bg` (E21) makes `launchSession` throw. The
  session then lives with no `session` line.
- **Rulings kept.** R-013, R-045 (the number in a name), R-050, R-056 (`launch` line first), R-082 and R-110
  (events name their project by path), R-100, R-119, R-128 (`pid` means alive), R-134, R-135.
- **Rulings touched.** R-113: an election now holds its run, since code reads it. R-127: no `claude stop` on a
  session that the listing shows dead.
- **HND-5, "before it changes any file".** The `status` line comes before every change. No code removes a
  file of the state directory yet: that is HND-7 and H3.

## Requirements

1. R1. craftory killed at any step, then started again: one session per item, each stopped before the next.
2. R2. The elected item is still the next one. A launch that never started is done first.
3. R3. Each run gets one outcome and one election line.
4. R4. A launch line with no session line is never followed by a launch before the name was looked for.
5. R5. A listing that prints nothing never allows a launch.
6. R6. What a killed craftory left of a run (session, processes) is ended by the next start.

## Design

The design assumes the recommended option of each candidate.

```
journal line        what craftory does after it            killed here
────────────        ───────────────────────────            ───────────
launch  T-001 ────►                                         K1
                    claude --bg, claude agents              K2
session       ────► waits for the status                    K3
status        ────► asks nothing more                       K4
done (outcome)────► claude stop                             K5
stop          ────► waits for the exit, ends leftovers      K6
settled (new) ────► reads the run id in the transcript      K7
run           ────► fetches the backlog, reads next.prompt  K7
election T-003────► makes a state directory                 K8
launch  T-003 ────► and so on
```

### What the next start reads

It takes the last `launch` line of the project and the lines after it.

| After the last `launch` | It means | The next start |
|---|---|---|
| no `session`, no `settled` | it may have started | looks for the name: found, or not |
| `session`, nothing that closes it | open | as today: ends it if a status is there, else refuses |
| closed (`status` or `blocked`), no `settled` | the end was cut | does the steps that have no line, then `settled` |
| `settled` | nothing is left to do | takes the next step |

The next step, when no item is named:

| Last launch | Prompt judged by `nextItem` |
|---|---|
| never started | the prompt of the `launch` line |
| started | `next.prompt` of its state directory, if there is one |

### Each kill point

Example: T-001 elected T-003, T-002 is also ready. T-003 elects nothing. "Today" is what the red tests saw.

| Killed | Journal ends with | Today, at the next start | With this design |
|---|---|---|---|
| K1 after the `launch` of T-003, before `claude --bg` | `launch` T-003 | T-003 forgotten, T-002 built | not found: `settled`, T-003 launched |
| K2 after `claude --bg` | `launch` T-003 | T-002 launched beside the live T-003, and T-003 launched again later. For the first item: two sessions of T-001 | found by name: `session` line written |
| K3 after `session` | `session` | the status is read, but the election is lost | the election is used |
| K4 after `status` | `status` | first session never stopped, T-001 built again | outcome, then the rest |
| K5 after the outcome, before or after `claude stop` | `done` | never stopped (if before), election lost | stopped, unless listed dead |
| K6 after `stop`, or during the wait | `stop` | leftovers stay, election lost | leftovers ended |
| K7 after `settled` or `run` | `settled`, `run` | election lost | election journaled and used |
| K8 after `election` | `election` | T-003 forgotten, T-002 built | T-003 launched, no second `election` line |

### The look for a session

```
launch, no session line
   └─► listing ─┬─ prints nothing, or fails ─► start throws, the next start looks again
        ▲       ├─ shows the name ───────────► `session` line ─► open run, as today
        │ 1 s   └─ does not show it ─┐
        └──────── fewer than 10 ◄────┴─ 10 looks in a row ─► `settled` line
```

- `claude --bg` took 0.7 s (F-008) and 0.89 s (PB7). The listing showed the session 0.1 s later (PB7). Ten
  looks, one second apart, leave ten times that. They cover a `claude --bg` that outlives a killed craftory,
  and one that another start is running.
- Real listing entries hold `id`, `sessionId` and `name` for a background session. Read on 2026-12-23: the 67
  background sessions listed all had a name. PB3 shows the name unchanged after stops and resumes.
- The listing is the only thing asked. It gave nothing 7 times in E21. No record shows it printing other
  sessions and omitting a live one.

### `src/journal.ts`

```ts
| { kind: 'launch';   …; name: string }                      // new field
| { kind: 'settled';  path: string; stateDir: string }       // new kind
| { kind: 'election'; …; stateDir: string }                  // new field
```

`settled` names its run by the state directory, not by its place. `pause --now` can write it after another
start has launched: by place, it would settle the new launch.

Old lines: the only journal in use predates `path`, so its lines match no project (R-112).

### `src/hand-off.ts`, new, 99 lines

```ts
export type HandOff = Omit<Of<'launch'>, 'kind' | 'at'> & {
  readonly session: Of<'session'> | undefined;
  readonly since: readonly JournalEvent[];          // the project's lines after the launch
};
export type Run = HandOff & { readonly shortId: string; readonly fullId: string };

export const lastHandOff = (home: string, path: string): HandOff | undefined;
export const unsettledHandOff = (home: string, path: string): HandOff | undefined;
export const unsettledRun = (home: string, path: string): Run | undefined;   // it has a session line
export const openRun = (home: string, path: string): Run | undefined;        // moved from start.ts
export const promptAfter = (last: HandOff): string | undefined;
export const settle = (home: string, run: Pick<HandOff, 'path' | 'stateDir'>): void;
export const findLaunched = (claude: string, home: string, path: string): Promise<void>;
```

`findLaunched` prints one line, `toy-T-003-2 may have started: looking for it`. It stops looking when the
journal gains a `session` line or another launch. It waits through `delay()`.

### Changes

| File | Now | Then |
|---|---|---|
| `src/session-host.ts` | `Launch.purpose`; the name is made in `launchSession` | `Launch.name`; `nextName(home, project, purpose): string`; `namedSession(claude, path, name): Transition \| undefined`. `fullIdOf` and `namedSession` share `sessionsAt`, which throws on an empty listing |
| `src/craft.ts` | `launchEvent(launch, prompt)` | `launchCraft` calls `nextName` once, for the `launch` line and for the session |
| `src/start.ts` `recordEnd` | all the steps | `journalEnd` (status and outcome, whichever is missing), then `settleRun` (stop, leftovers, `settled`, run id) |
| `src/start.ts` `start` | `recordEnd` | `carryOut`: `findLaunched`, `journalEnd`, `settleRun`. With no named item, `buildNext` journals the election if needed and gives `promptAfter` to `itemToBuild` |
| `src/start.ts` `refuseBuilding` | refuses an open run | refuses an unsettled hand-off |
| `src/pause.ts` `cutRun` | ends with the leftovers | then `settle` |
| `src/state-dir.ts` | `Election { rationale, prompt }` | also `stateDir` |
| `src/scheduler.ts` `recordElection` | appends | returns when an election of that state directory is there |

`settled` comes before the run id. `recordRunId` throws when the events are gone: after it, every later start
would throw too.

### Edge behaviour

| Case | What happens |
|---|---|
| The found session still works, or is dead with no status | `start` throws `an item is building`, as today for an open run. Adoption is F-018 |
| A launch that `claude` refused (untrusted checkout) | Same journal as K1. The next start waits 10 s, then launches the same item. **Cost: 10 s that today does not have** |
| `start T-002` while T-003 is pending | The hand-off is settled, then T-002 is built (R-100). T-003 stays accepted, its election is not used |
| The pending item was parked or skipped since, or was never accepted | `nextItem` judges it: the first ready item is built |
| A project that rests with an election unused, started again later | The election is used if its item is ready. Its line is written once |
| `claude stop` fails on a live session | `start` throws, as today. New: the next start tries again, and launches nothing until it is stopped or dead |
| Killed between `claude stop` and the `stop` line | Listed dead: no second `claude stop`, no `stop` line. Still exiting: `claude stop` runs twice. What that answers was never run. If it fails, `start` throws, and the next one finds the session dead |
| Not listed at all, no `stop` line, and `claude stop` fails | Every start throws. It needs a kill in that instant and a session removed by hand. Not observed |
| A second start during the wait for the exit | It waits for the same exit. One launches, the other refuses. A leftover can get two lines |
| `pause --now` killed before its leftovers | The next start ends them |
| `pause --now` killed between `stop` and `blocked` | The run stays open, as today: the known price of R-129 |
| `pause --now` with a `launch` line alone | Does nothing, as today. A `craftory start` first writes the `session` line |

Limits:

- Killed between `settled` and `run`: the run id is not journaled. No code reads it. The transcript has it.
- Two homes can make the same name. A dead session of another home could then be taken for a launch that never
  started. The 5 item sessions on this machine have 5 names: not observed.

### Tried

A throwaway copy holds this code: 250 lines added and 62 removed in `src`. Red first, then green.

| Check | Seen |
|---|---|
| The new tests on the code of today | 24 fail, 6 pass. The 6: both sides of `start`, both sides of the first `launch`, after line 10, before line 11 |
| All five windows of the brief | Real. Found beside them: K3, K6, K7, K8 lose the election, and K1 loses an elected item |
| `npm test` with this code | 443 pass, types and lint pass. 30 tests are new |
| Existing expectations | Changed where they list journal kinds (`settled`), and in two tests that launch again after a launch with no session: they now advance 10 s |
| Time from the last look at the journal to the `launch` line | 0.84 ms median, 1.48 ms at most, 50 tries, 1000 lines |
| Not written there | The unit tests of `namedSession` and of the second `recordElection`, a named item over a pending one |
| Mutation, real session | Not run |

## Decision candidates

| # | Choice | Alternatives (≤3) | Recommendation | Why |
|---|---|---|---|---|
| C1 | What the journal holds for a hand-off, and what says it was carried out | (a) The existing lines, each the proof of its own step, and one new event `settled` with the path and the state directory: nothing is left to do for this launch · (b) The existing lines only, read again at each start · (c) A `hand-off` event before, and a second one after | (a) | Two facts have no line today: the leftovers are ended, and a launch never started. With (b) each start redoes both looks. It would also wait on a finished session that the owner has attached again, since its `pid` is back. (c) repeats the `status` line. Trade-off: sign-of-a-done-hand-off -> settled-event. Basis: R-013, DOCTRINE(D-1). ASK(c): the owner asked for this choice in the brief |
| C2 | How the session is found when only the `launch` line exists | (a) The `launch` line holds the name, made once by `launchCraft`, then matched in the listing · (b) The name is computed again from the project, the item and the count · (c) The recorded `SessionStart` whose `session_title` is the name | (a) | With (b) another project's `session` line changes the count, and the name is wrong. (c) gives the full id but not the short id. A field missing from a written line cannot be added later (D-1, counter-case R-013). Trade-off: finding-a-launched-session -> name-on-the-launch. Basis: PRD(HND-5), R-013. ASK(c): the owner asked for this choice in the brief |
| C3 | What `start` does with a session found | (a) It writes the missing `session` line, and nothing else. The run is then open: a status ends it, no status refuses the start · (b) It stops the session and launches again · (c) It throws and writes nothing | (a) | It finishes the hand-off and adopts nothing. `pause --now` and F-018 then see a normal open run. (b) throws paid work away. (c) leaves a finished run unread. Trade-off: session-found-by-name -> its-line-written. Basis: PRD(HND-5), DOCTRINE(D-1). ASK(c): the owner asked for this choice in the brief |
| C4 | What a listing without the name means | (a) Never started, after 10 looks in a row, one second apart, that each printed something. An empty listing throws · (b) (a), and no recorded event carries the name · (c) Never enough: the owner orders the launch | (a) | E21 saw empty listings, never a partial one. The 10 s cover a launch in progress. (b) adds a second witness: PB3 recorded `SessionStart` 0.4 s after the launch. It is about 5 lines, for a case nobody saw. (c) stops the build at each refused launch. Trade-off: launch-not-listed -> ten-looks. Basis: E21, PB7, DOCTRINE(D-1). ASK(c): the owner asked for this choice in the brief |
| C5 | Two starts at once | (a) Closed by the same look: a start refuses while the last launch is not settled. About 1 ms stays open · (b) (a), and a lock file made with an exclusive open · (c) Left as it is | (a) | The window goes from about 1 s (`claude --bg`, then the listing) to 0.84 ms, with one changed line. (b) closes it, but a kill leaves the lock: it needs a pid and a rule for a stale one, and R-064 refused a lock. Trade-off: two-starts-at-once -> launch-line-refuses. Basis: R-064, DOCTRINE(D-1). ASK(c): the owner asked for this choice in the brief |
| C6 | `claude stop` when an end is done again | (a) Skipped when the `stop` line is there, or when the session is listed dead · (b) Always run again | (a) | What it answers on a dead session was never run. If it fails, (b) blocks every later start. This also holds for a session that died just after its status: R-127 has nothing to stop there. The price: the supervisor can restart a dead session (E6, 11 s), and nothing would then stop it. ASK(a): R-127 says craftory stops the session on every status |
| C7 | A named item while another step is pending | (a) The named item is built first · (b) The pending step first, then the named item | (a) | HND-5 says the pending step comes first, but the order is the owner's and is newer than the election. (b) needs a queue of two. Trade-off: named-item-over-a-pending-step -> named-first. Basis: R-100, DOCTRINE(D-1) |
| C8 | What ties an election to its run | (a) The state directory · (b) The project path | (a) | It is there to write the line once per run. Two starts can write an election after the next launch: the path and the order would then tie it to the wrong run. Trade-off: tie-of-an-election -> state-directory. Basis: R-113 (a field waits for the code that reads it), BRIEF(old lines lack new fields) |

## Test strategy

Vitest, Given/When/Then, `sut`, fake timers, the stubs. No paid run.

**How a test kills craftory.** Not with a signal, and not in a child process, where `test/signal-guard.ts` does
not reach. `test/hand-off.test.ts` mocks `src/journal.ts`: its `appendEvent` counts the lines, and throws at
line N, before or after the real write.

| Why it stands for a kill | |
|---|---|
| Nothing runs after the throw | no code on the path of `start` catches or cleans up. The one `catch` of `src` is around `process.kill` |
| Every step is covered | each effect outside the journal (`claude --bg`, `claude stop`, a `SIGKILL`) sits between two lines. "After line N" is before the effect, "before line N+1" is after it |
| What it does not cover | a kill in the middle of one effect: `claude --bg` goes on without craftory. The test of a session listed late covers that |

| File | What it proves |
|---|---|
| `test/hand-off.test.ts`, new, 24 cuts | Lines 1 to 12, before and after: from the first `start` line to the outcome of the second item. After the restart the commands are exactly launch, stop, launch, stop, launch, stop, in the order T-001, T-003, T-002. Three outcomes, one election |
| the same file, 6 more | Found at work: one `session` line over two starts. Empty listing: throws, no launch, journal unchanged. Listed late. Another start launches during the look. A leftover is ended after a cut run and after a status |
| `test/session-host.test.ts` | `nextName` in place of the name of `launchSession`; `namedSession`: found, absent, an entry with no name |
| `test/scheduler.test.ts`, `test/state-dir.test.ts` | One election line per state directory; the field |
| `test/start.test.ts`, `test/loop.test.ts`, `test/pause.test.ts`, `test/cli.test.ts` | The `settled` line. A named item while another is pending. A dead session is not stopped |

**Helper to extend.** `test/claude-stub.ts` gains a mode `faithful`. It lists one session per launch, with its
name, dead once stopped. A second `claude stop` of the same session exits 1, the worst case. T-001 elects T-003.

`src/processes.ts` does not change: no `mutation` label.

## Out of scope

- Waiting on the session that was found, or on any open run: F-018.
- `retry`, and the `status` file it removes: F-019. Cleanup of worktrees: F-020. After a reboot: M6.
- The joining session of H3: M5.

# Plan — stops-leftovers-crash-resume

> Source: design doc `docs/design/stops-leftovers-crash-resume.md` · Rulings `R-134 to R-140`
> The plan is the implementation script AND the knowledge handoff. Part agents start
> with zero context: whatever a part block omits is paid later as agent rediscovery.
> `plan-lint.sh` enforces the schema below — the plan phase cannot close without it.

Seven parts, one after the other, in one working tree and one PR. Each ends on a green gate.

```
Part 1  the guard of the tests, and the first signal: endProcess                       R6, half of R3
Part 2  processesOf (whose environment holds the state directory), exited              R3
Part 3  start: `stop` line, then it waits for the exit of the session                  half of R1
Part 4  start: `leftover` lines                                                        half of R2
Part 5  pause --now: `stop` line, wait, `leftover` lines                               R1, R2
Part 6  resumeSession, resumeCrashed, resumesOf (nothing calls resumeCrashed yet)      R5, a copy stopped
Part 7  start: ten dead looks in a row ──► resumeCrashed, and the line of the limit    R4, R5
```

Why seven: the work touches 24 files, and the ceiling is six per part. The `stop` line alone touches nine.
src/start.ts, src/session-host.ts and src/journal.ts are in several parts, since each part wires what
the one before it made. Two seams come from the ceiling, not from the design:

- The kind `leftover` and the exported type `StopCause` land in Part 3. Their users are Parts 4 and 5.
- src/cli.ts awaits `cutRun` in Part 4. `cutRun` becomes async in Part 5.

All the parts were built in a throwaway copy, in this order, with these tests. Each RED reason and each test
count is the one observed. The last state is, byte for byte in src, the code that the design tried.

Rules, for each part:

- Write the RED tests of a cycle, see each stated failure, then write its GREEN. A `GUARD` passes already:
  write it with the others, and expect no failure. In a `diff` block, a `-` line is the code of today.
- **Keep the order of the parts, and in Part 1 the order of the steps.** No code that sends a signal runs in a
  test before the guard is there.
- **Do not run Stryker on src/processes.ts, not even once.** A mutant of `processesOf` matches every process of
  the user. Mutation is left to the CI. Do not run `craftory.ts` by hand, nor the real `claude` or `gh`.
- **Never print the output of `ps` with the environment (`axeww`), and never write it to a file.** It holds the
  variables, and so the tokens, of every process of the user.
- A test only starts a process with `startProcess` of test/process.ts. A failed test can leave one: it ends by
  itself after 60 s. Do not hunt it with `kill` or `pkill`.
- Vitest does not check types. At a RED the type check can fail; the gate runs at the end of the part.
- No backlog, ruling, phase or probe number as a reference in code, comments, test titles or the commit. Ids
  as fixture data are fine. No suppression comment, no `any`.
- A comment only says why. A function has at most 20 lines, a nesting of at most 2, and no boolean parameter.
- In src, a wait goes through `delay()`: the tests use fake timers.
- Titles are Given/When/Then, the body is AAA, the subject is `sut`.
- Give `--no-ext-diff` to `git diff` and `git show`. Stage the files of the part by name. The commit is one
  line, with no body and no trailer.
- Do not edit BACKLOG.md or the docs. Do not edit a test helper that the part does not name.
- Every new export is **internal**: the package is private and has no barrel, and the command line does not
  change. So there is no surface gate to pay.
- CI mutates all of src. Each literal, boundary and branch below has a test that names it: keep them all.

Two things that are not a failure of the part:

- `npm test` prints `Error: no project is registered at …`: a present test of the command line does that.
- A test can hit the 5 s limit of vitest when other projects load the machine (`uptime` over 20). Seen in
  test/parallel.test.ts, with the code of today too, and in `Given three accepted items` of
  test/loop.test.ts. From Part 4 on, the end of a run costs one more listing and two `ps`: that last test
  goes from 2.4 s to 3.1 s on a loaded machine. Run the same code again before you change anything, with
  `npx vitest run --coverage --testTimeout=60000` if the load stays. Do not change the limit in the config.

Helpers, all in test/, read-only unless a part names them:

- claude.ts: `stubClaude(root, mode, fullId): string`, the path of the stub. A second call on the same root
  changes the mode and keeps the record of the calls. `calls(root)` gives each call with `args` and `cwd`.
- claude-stub.ts, the modes: `ok` (listed, with a pid), `exited` (listed, no pid), `gap` (an empty listing),
  `unlisted`, `untrusted` (each command fails), `unstoppable` (`stop` fails), `finished` (`--bg` also ends the
  turn and writes the status). The short id is the first 8 characters of the full id.
- session.ts: `endTurn(launchArgs, fullId)`, `writeStatus(launchArgs, content)`.

## Part 1 — End a process, behind a guard of the tests

### Context

- `test/process.ts`, new: `startedPids`, `startProcess(env?, ...args): Started`, `endProcess(started)`.
- `test/signal-guard.ts`, new: it wraps `process.kill` for every test file.
- `vitest.config.ts`: one line, `setupFiles`.
- `test/claude-stub.ts`: today `const LIVE = { pid: 4343, status: 'busy' };`. The pid becomes one that no
  process can have.
- `src/processes.ts`, new: `endProcess(pid: number): void`. Part 4 calls it.
- `test/processes.test.ts`, new.

What must hold:

- The guard lets signal 0 pass, since it only tests a pid. Any other signal passes for a pid of `startedPids`
  only. Else it throws, **and** `afterEach` fails the test: src swallows the error, so the throw alone is mute.
- `startProcess` gives the child a bare environment (`PATH`), so nothing of the owner is in it.
- 4343 can be a real process. From Part 3 on, `start` waits for the exit of the listed pid: a test would then
  hang. 99_999_999 is over the highest pid of macOS and of Linux.
- `signal` returns false when the signal is refused: the process is gone. That is an answer, not an error.
- In `test/processes.test.ts` both sides have an `endProcess`. The helpers are imported as `own`.

### TDD steps

`npx vitest run test/processes.test.ts`.

**Set the guard up first.** `test/process.ts`:

```ts
import { type ChildProcess, spawn } from 'node:child_process';
import { once } from 'node:events';

// Every pid a test may signal. The guard of the tests refuses the others.
export const startedPids = new Set<number>();

const IDLE = 'setTimeout(() => {}, 60_000)';

export type Started = { readonly child: ChildProcess; readonly pid: number };

export const startProcess = (
  env: Readonly<Record<string, string>> = {},
  ...args: readonly string[]
): Started => {
  const child = spawn(process.execPath, ['-e', IDLE, ...args], {
    env: { PATH: process.env.PATH, ...env },
    stdio: 'ignore',
  });
  if (child.pid === undefined) throw new Error('the process did not start');
  startedPids.add(child.pid);
  return { child, pid: child.pid };
};

export const endProcess = async ({ child }: Started): Promise<void> => {
  if (child.exitCode !== null || child.signalCode !== null) return;
  const exit = once(child, 'exit');
  child.kill('SIGKILL');
  await exit;
};
```

`test/signal-guard.ts`:

```ts
import { afterEach, expect } from 'vitest';
import { startedPids } from './process.ts';

const kill = process.kill.bind(process);
const refused: number[] = [];

// A wrong match in the code, or a mutant of it, must never reach a process of the machine.
process.kill = (pid, signal) => {
  if (signal === 0 || startedPids.has(pid)) return kill(pid, signal);
  refused.push(pid);
  throw new Error(`the tests did not start the process ${pid}`);
};

afterEach(() => {
  expect(refused.splice(0)).toEqual([]);
});
```

The config and the stub:

```diff
--- a/test/claude-stub.ts
+++ b/test/claude-stub.ts
@@ -29,5 +29,7 @@
 );
 
-const LIVE = { pid: 4343, status: 'busy' };
+// Over the highest pid of macOS and of Linux: no process can have it.
+const NO_PROCESS = 99_999_999;
+const LIVE = { pid: NO_PROCESS, status: 'busy' };
 // A listed session keeps its entry after its process ended, without these two.
 // Just after a restart of the supervisor, a live session has no status yet.
--- a/vitest.config.ts
+++ b/vitest.config.ts
@@ -4,4 +4,5 @@
   test: {
     include: ['test/**/*.test.ts'],
+    setupFiles: ['test/signal-guard.ts'],
     // The developer's own git settings must not decide a test.
     env: { GIT_CONFIG_GLOBAL: '/dev/null', GIT_CONFIG_NOSYSTEM: '1' },
```

Run `npx vitest run` once: the 386 present tests stay green.

**RED — a process is ended** (`test/processes.test.ts`, new, 2 tests). The file fails to load:
`Cannot find module '../src/processes.ts'`. The second test sends no signal: `process.kill` is a mock there.

```ts
import { once } from 'node:events';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { endProcess } from '../src/processes.ts';
import * as own from './process.ts';

describe('processes', () => {
  const started: own.Started[] = [];
  const run = (...given: Parameters<typeof own.startProcess>): own.Started => {
    const one = own.startProcess(...given);
    started.push(one);
    return one;
  };

  afterEach(async () => {
    vi.restoreAllMocks();
    for (const one of started.splice(0)) await own.endProcess(one);
  });

  it('Given a process that runs, When it is ended, Then it is killed', async () => {
    // Arrange
    const sut = endProcess;
    const { child, pid } = run();
    const exit = once(child, 'exit');

    // Act
    sut(pid);

    // Assert
    expect(await exit).toEqual([null, 'SIGKILL']);
  });

  it('Given a process that is gone, When it is ended, Then nothing is thrown', () => {
    // Arrange
    const sut = endProcess;
    const kill = vi.spyOn(process, 'kill').mockImplementation(() => {
      throw new Error('kill ESRCH');
    });

    // Act
    sut(4343);

    // Assert
    expect(kill).toHaveBeenCalledExactlyOnceWith(4343, 'SIGKILL');
  });
});
```

**GREEN** (`src/processes.ts`).

```ts
// False when no process has this pid any more.
const signal = (pid: number, name: 'SIGKILL'): boolean => {
  try {
    return process.kill(pid, name);
  } catch {
    return false;
  }
};

export const endProcess = (pid: number): void => {
  signal(pid, 'SIGKILL');
};
```

**REFACTOR.** None. Part 2 adds the signal 0 to `signal`.

### Gate

`npm test`: type check, lint, 388 tests, coverage green.

### Commit

`feat(processes): end a process, behind a guard of the tests`

## Part 2 — Find the processes of a run, and await an exit

### Context

- `src/processes.ts`: gains `processesOf(stateDir): readonly Process[]` and
  `exited(pid: number | undefined): Promise<void>`. Part 3 calls `exited`, Part 4 calls `processesOf`.
- `src/session-settings.ts`: gains `stateDirSetting(stateDir): string`. `STATE_DIR_VARIABLE` is there, and it
  is `CRAFT_DRIVER_STATE`.
- `src/delay.ts`, new: `delay(duration)`, moved out of src/start.ts.
- `src/start.ts`: it imports `delay`. Nothing else changes.
- `test/processes.test.ts`: 3 tests.

From Part 1: `endProcess(pid)` and the private `signal(pid, name)` in src/processes.ts; `own.startProcess`
and the local `run` in the test file.

What must hold:

- A wrong match kills a process of the owner. The proof is the exact text ` CRAFT_DRIVER_STATE=<dir> `, with a
  space on each side, in the **environment** of the process, never in its arguments.
- `ps axeww -o pid=,command=` prints the command, then the environment, on one line. `ps axww -o
  pid=,command=` prints the command alone. What the first has after the length of the second is the
  environment. A line break inside a value is printed as `\012`, so it cannot forge a line.
- The command that is returned holds no environment.
- `execFileSync` throws over 1 MB by default, so `maxBuffer` is lifted.
- `exited` polls each 100 ms, through `delay`, with no limit. With no pid it sets no timer.
- macOS hides the environment of its own binaries (`/bin/sleep`). So the tests start `node`.

### TDD steps

`npx vitest run test/processes.test.ts`.

**RED** (`test/processes.test.ts`). The 3 tests fail with `TypeError: sut is not a function`.

```diff
--- a/test/processes.test.ts
+++ b/test/processes.test.ts
@@ -1,7 +1,10 @@
 import { once } from 'node:events';
 import { afterEach, describe, expect, it, vi } from 'vitest';
-import { endProcess } from '../src/processes.ts';
+import { endProcess, exited, processesOf } from '../src/processes.ts';
 import * as own from './process.ts';
 
+const VARIABLE = 'CRAFT_DRIVER_STATE';
+const STATE_DIR = '/home of tests/run-a1B2c3';
+
 describe('processes', () => {
   const started: own.Started[] = [];
@@ -13,4 +16,5 @@
 
   afterEach(async () => {
+    vi.useRealTimers();
     vi.restoreAllMocks();
     for (const one of started.splice(0)) await own.endProcess(one);
@@ -43,3 +47,50 @@
     expect(kill).toHaveBeenCalledExactlyOnceWith(4343, 'SIGKILL');
   });
+
+  it('Given a process of the run, one of another run, one of another variable, one whose arguments name the directory and one with no sign, When the processes of the run are read, Then only the first is there, with its command and no environment', () => {
+    // Arrange
+    const sut = processesOf;
+    const left = run({ [VARIABLE]: STATE_DIR, SECRET: 'x' }, 'left');
+    run({ [VARIABLE]: `${STATE_DIR}X` });
+    run({ [`X${VARIABLE}`]: STATE_DIR });
+    run({}, `${VARIABLE}=${STATE_DIR}`);
+    run();
+
+    // Act
+    const result = sut(STATE_DIR);
+
+    // Assert
+    expect(result).toEqual([
+      { pid: left.pid, command: expect.stringMatching(/60_000\) left$/) },
+    ]);
+  });
+
+  it('Given a process that runs, When its exit is awaited, Then it is seen within a poll of the exit and not before', async () => {
+    // Arrange
+    const sut = exited;
+    const one = run();
+    vi.useFakeTimers({ toFake: ['setTimeout'] });
+    const seen = vi.fn();
+    const wait = sut(one.pid).then(seen);
+
+    // Act / Assert
+    await vi.advanceTimersByTimeAsync(5000);
+    expect(seen).not.toHaveBeenCalled();
+    await own.endProcess(one);
+    await vi.advanceTimersByTimeAsync(100);
+    expect(seen).toHaveBeenCalledOnce();
+    await wait;
+  });
+
+  it('Given no pid, When the exit is awaited, Then nothing is waited for', async () => {
+    // Arrange
+    const sut = exited;
+    vi.useFakeTimers({ toFake: ['setTimeout'] });
+
+    // Act
+    await sut(undefined);
+
+    // Assert
+    expect(vi.getTimerCount()).toBe(0);
+  });
 });
```

**GREEN.** `src/delay.ts`:

```ts
export const delay = (duration: number): Promise<void> =>
  new Promise((resolve) => setTimeout(resolve, duration));
```

```diff
--- a/src/processes.ts
+++ b/src/processes.ts
@@ -1,4 +1,15 @@
-// False when no process has this pid any more.
-const signal = (pid: number, name: 'SIGKILL'): boolean => {
+import { execFileSync } from 'node:child_process';
+import { delay } from './delay.ts';
+import { stateDirSetting } from './session-settings.ts';
+
+type Process = { readonly pid: number; readonly command: string };
+
+const EXIT_POLL_MS = 100;
+const WITH_ENVIRONMENT = 'axeww';
+const WITHOUT_ENVIRONMENT = 'axww';
+const LISTED = /^ *(\d+) (.*)$/gm;
+
+// False when no process has this pid any more. The signal 0 only tests the pid.
+const signal = (pid: number, name: 0 | 'SIGKILL'): boolean => {
   try {
     return process.kill(pid, name);
@@ -8,4 +19,32 @@
 };
 
+export const exited = async (pid: number | undefined): Promise<void> => {
+  while (pid !== undefined && signal(pid, 0)) await delay(EXIT_POLL_MS);
+};
+
+const listed = (selection: string): ReadonlyMap<number, string> => {
+  const output = execFileSync('ps', [selection, '-o', 'pid=,command='], {
+    encoding: 'utf8',
+    maxBuffer: Number.POSITIVE_INFINITY,
+  });
+  return new Map(
+    [...output.matchAll(LISTED)].map(([, pid, line = '']) => [
+      Number(pid),
+      line,
+    ]),
+  );
+};
+
+// A process that only names the directory in its arguments is not one of the run.
+export const processesOf = (stateDir: string): readonly Process[] => {
+  const sign = ` ${stateDirSetting(stateDir)} `;
+  const full = listed(WITH_ENVIRONMENT);
+  return [...listed(WITHOUT_ENVIRONMENT)]
+    .map(([pid, command]) => ({ pid, command }))
+    .filter(({ pid, command }) =>
+      `${full.get(pid)?.slice(command.length)} `.includes(sign),
+    );
+};
+
 export const endProcess = (pid: number): void => {
   signal(pid, 'SIGKILL');
--- a/src/session-settings.ts
+++ b/src/session-settings.ts
@@ -32,4 +32,8 @@
 };
 
+// As an environment holds it.
+export const stateDirSetting = (stateDir: string): string =>
+  `${STATE_DIR_VARIABLE}=${stateDir}`;
+
 const shellWord = (word: string): string =>
   `${QUOTE}${word.replaceAll(QUOTE, ESCAPED_QUOTE)}${QUOTE}`;
```

**REFACTOR.** The copy of `delay` in src/start.ts goes.

```diff
--- a/src/start.ts
+++ b/src/start.ts
@@ -3,4 +3,5 @@
 import { launchCraft, recordRunId } from './craft.ts';
 import { fetchDefaultBranch, readFromDefaultBranch } from './default-branch.ts';
+import { delay } from './delay.ts';
 import { journalPath, runsPath } from './home.ts';
 import { appendEvent, readJournalSoFar, type Transition } from './journal.ts';
@@ -55,7 +56,4 @@
 const MERGE_POLL_INTERVAL_MS = 60_000;
 
-const delay = (duration: number): Promise<void> =>
-  new Promise((resolve) => setTimeout(resolve, duration));
-
 export const openRun = (home: string, path: string): OpenRun | undefined => {
   const events = readJournalSoFar(journalPath(home)).filter(
```

### Gate

`npm test`: type check, lint, 391 tests, coverage green.

### Commit

`feat(processes): find the processes of a run and await an exit`

## Part 3 — start journals the stop of an ended run and awaits its end

### Context

- `src/journal.ts`: the union `Transition` gains `stop` and `leftover`. New: `StopCause`. Part 4 writes the
  first `leftover`, Part 5 imports `StopCause`.
- `src/session-host.ts`: gains `pidOf(claude, fullId): number | undefined`. It shares the read of the listing
  with `livenessOf`, whose answers do not change. `stopSession(claude, checkout, shortId)` does not change:
  Part 5 moves the `stop` line into it, when it has a second caller.
- `src/start.ts`: `recordEnd` becomes async, and its three callers (`lookAtMerge`, `build`, `start`) await it.
- `test/start.test.ts`, `test/loop.test.ts`, `test/cli.test.ts`: present expectations change. No test is new.

`recordEnd` today:

```ts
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
```

What must hold:

- The order: `status`, outcome, the pid from the listing, `claude stop`, the `stop` line, the exit of that pid,
  `run`. The pid is read **before** the stop: the listing drops it up to 1 s before the process exits.
- A stop that fails throws and leaves no `stop` line.
- A listing gap gives no pid, so no wait. The stop is still sent.
- `openRun` does not read the new kinds: a `stop` line neither opens nor closes a run.

### TDD steps

`npx vitest run test/start.test.ts test/loop.test.ts test/cli.test.ts`. 21 tests fail.

**RED — the `stop` line and the read of the pid.** All three files change where they list the kinds of the
journal or the calls.

| Changed expectation | Fails with |
|---|---|
| A `stop` between the outcome and `run`: 1 test of test/cli.test.ts, 6 of test/loop.test.ts, 13 of test/start.test.ts | The list has one element less for each run that ended |
| The calls of one run: `--bg`, `agents`, `agents`, `stop` (one more `agents`), in the test of the three accepted items and in the 6 rows of `Given a run that ends with $given` | The same tests, already red |
| The last kinds of a run whose events are gone are `done`, `stop` | `[ 'status', 'done' ]` |
| `Given two starts that wait for the same merge`: the roles swap, see below | `Promise returned by … was not awaited`, and `expected … 'T-002 is blocked' but got 'an item is building: toy-T-002-2…'` |

Two starts wait for one merge. As before, one launches the next item and the other refuses. Today the first
one goes on without a break, and launches. Now `await recordEnd` gives the turn to the second one, which
launches first. Nothing else in that test changes.

```diff
--- a/test/cli.test.ts
+++ b/test/cli.test.ts
@@ -376,4 +376,5 @@
       'status',
       'done',
+      'stop',
       'run',
       'state',
--- a/test/loop.test.ts
+++ b/test/loop.test.ts
@@ -25,5 +25,5 @@
 const OTHER_PULL_REQUEST = 'https://example.test/other/pull/1';
 const CLOSED_REASON = 'the pull request is closed or not one of the project: ';
-const FINISHED_KINDS = ['launch', 'session', 'status', 'done', 'run'];
+const FINISHED_KINDS = ['launch', 'session', 'status', 'done', 'stop', 'run'];
 const ITEM_ORDER = 'craftory accept, skip or park <item>';
 const told = (state: string, reason: string, endedBy: string): string =>
@@ -177,5 +177,5 @@
     );
     expect(calls(root).map(({ args }) => args[0])).toEqual(
-      ITEMS.flatMap(() => ['--bg', 'agents', 'stop']),
+      ITEMS.flatMap(() => ['--bg', 'agents', 'agents', 'stop']),
     );
     expect(callsOf('stop').map(({ args, cwd }) => ({ args, cwd }))).toEqual(
@@ -278,4 +278,5 @@
         'status',
         'awaiting-merge',
+        'stop',
         'run',
         'state',
@@ -327,6 +328,7 @@
 
       // Assert
-      expect(kinds().slice(-5)).toEqual([
+      expect(kinds().slice(-6)).toEqual([
         'awaiting-merge',
+        'stop',
         'run',
         'state',
@@ -432,15 +434,15 @@
     // Arrange
     const sut = start;
-    const first = expect(sut(run)).rejects.toThrow('T-002 is blocked');
-    await finish(1, 'OPEN');
-    const second = expect(sut(run)).rejects.toThrow(
+    const first = expect(sut(run)).rejects.toThrow(
       'an item is building: toy-T-002-2',
     );
+    await finish(1, 'OPEN');
+    const second = expect(sut(run)).rejects.toThrow('T-002 is blocked');
 
     // Act
     await decide('MERGED');
-    await second;
-    await finish(2, 'CLOSED');
     await first;
+    await finish(2, 'CLOSED');
+    await second;
 
     // Assert
@@ -509,4 +511,5 @@
       'status',
       'blocked',
+      'stop',
       'run',
       'state',
```

```diff
--- a/test/start.test.ts
+++ b/test/start.test.ts
@@ -154,4 +154,5 @@
         at: expect.any(String),
       },
+      expect.objectContaining({ kind: 'stop', cause: 'status' }),
       expect.objectContaining({ kind: 'run', runId: 'reverse-text' }),
       expect.objectContaining({ kind: 'state', state: 'done' }),
@@ -208,4 +209,5 @@
       'status',
       'done',
+      'stop',
       'run',
       'state',
@@ -337,4 +339,5 @@
           expect.objectContaining({ kind: 'status', status }),
           ...outcomes.map((outcome) => expect.objectContaining(outcome)),
+          expect.objectContaining({ kind: 'stop' }),
           expect.objectContaining({ kind: 'run', runId: 'reverse-text' }),
           expect.objectContaining({ kind: 'launch' }),
@@ -342,4 +345,5 @@
           expect.objectContaining({ kind: 'status' }),
           expect.objectContaining({ kind: 'done', item: 'T-002' }),
+          expect.objectContaining({ kind: 'stop' }),
           expect.objectContaining({ kind: 'run' }),
           expect.objectContaining({ kind: 'state' }),
@@ -368,5 +372,5 @@
       // Act / Assert
       await expect(sut(next)).rejects.toThrow('ENOENT');
-      expect(kinds().at(-1)).toBe('done');
+      expect(kinds().slice(-2)).toEqual(['done', 'stop']);
       expect(sessions()).toHaveLength(2);
       await sut(next);
@@ -430,4 +434,5 @@
       'status',
       'done',
+      'stop',
       'run',
       'state',
@@ -455,4 +460,5 @@
       'status',
       'done',
+      'stop',
       'run',
       'state',
@@ -526,4 +532,5 @@
         { kind: 'status', path, status, at },
         { kind: outcome, path, item: 'T-001', reason, at },
+        { kind: 'stop', path, shortId: SHORT_ID, cause: 'status', at },
         { kind: 'run', runId: 'reverse-text', at },
         expect.objectContaining({ kind: 'state' }),
@@ -532,4 +539,5 @@
         '--bg',
         'agents',
+        'agents',
         'stop',
       ]);
```

**GREEN.**

```diff
--- a/src/journal.ts
+++ b/src/journal.ts
@@ -5,4 +5,6 @@
 export type Origin = 'cli';
 
+export type StopCause = 'status' | 'pause' | 'copy';
+
 export type Transition =
   | {
@@ -22,4 +24,16 @@
       readonly fullId: string;
     }
+  | {
+      readonly kind: 'stop';
+      readonly path: string;
+      readonly shortId: string;
+      readonly cause: StopCause;
+    }
+  | {
+      readonly kind: 'leftover';
+      readonly path: string;
+      readonly pid: number;
+      readonly command: string;
+    }
   | { readonly kind: 'run'; readonly runId: string }
   | {
--- a/src/session-host.ts
+++ b/src/session-host.ts
@@ -57,8 +57,18 @@
 
 // The listing at times prints nothing while the session lives.
-export const livenessOf = (claude: string, fullId: string): Liveness => {
+const listedSession = (
+  claude: string,
+  fullId: string,
+): ListedSession | undefined => {
   const { stdout } = spawnSync(claude, LISTING, { encoding: 'utf8' });
   const listed: readonly ListedSession[] = JSON.parse(stdout || EMPTY_LISTING);
-  const session = listed.find(({ sessionId }) => sessionId === fullId);
+  return listed.find(({ sessionId }) => sessionId === fullId);
+};
+
+export const pidOf = (claude: string, fullId: string): number | undefined =>
+  listedSession(claude, fullId)?.pid;
+
+export const livenessOf = (claude: string, fullId: string): Liveness => {
+  const session = listedSession(claude, fullId);
   if (session === undefined) return 'unknown';
   return session.pid === undefined ? 'dead' : 'alive';
--- a/src/start.ts
+++ b/src/start.ts
@@ -7,4 +7,5 @@
 import { appendEvent, readJournalSoFar, type Transition } from './journal.ts';
 import { printable } from './printable.ts';
+import { exited } from './processes.ts';
 import {
   heldState,
@@ -16,5 +17,5 @@
 import { nextItem, recordElection, type Scope } from './scheduler.ts';
 import { type AwaitingMerge, awaitedMerge, standingEvent } from './scope.ts';
-import { stopSession } from './session-host.ts';
+import { pidOf, stopSession } from './session-host.ts';
 import { silenceOf } from './silence.ts';
 import {
@@ -93,5 +94,10 @@
 };
 
-const recordEnd = ({ claude, gh, home, project }: Start): void => {
+const recordEnd = async ({
+  claude,
+  gh,
+  home,
+  project,
+}: Start): Promise<void> => {
   const run = openRun(home, project.path);
   if (run === undefined) return;
@@ -101,5 +107,8 @@
   appendEvent(journal, { kind: 'status', path, status });
   appendEvent(journal, outcome);
+  const pid = pidOf(claude, fullId);
   stopSession(claude, path, shortId);
+  appendEvent(journal, { kind: 'stop', path, shortId, cause: 'status' });
+  await exited(pid);
   recordRunId(home, fullId);
 };
@@ -120,5 +129,5 @@
   await delay(MERGE_POLL_INTERVAL_MS);
   // Another start may have launched an item during the delay: this throws then.
-  recordEnd(run);
+  await recordEnd(run);
 };
 
@@ -200,5 +209,5 @@
   launchCraft({ ...run, item, stateDir });
   await handedOff(run, stateDir);
-  recordEnd(run);
+  await recordEnd(run);
   await mergeDecided(run);
 };
@@ -224,5 +233,5 @@
   const journal = journalPath(run.home);
   appendEvent(journal, { kind: 'start', path, origin: 'cli' });
-  recordEnd(run);
+  await recordEnd(run);
   await mergeDecided(run);
   const item = namedItem(run);
```

**REFACTOR.** None.

### Gate

`npm test`: type check, lint, 391 tests, coverage green.

### Commit

`feat(start): journal the stop of an ended run and await its end`

## Part 4 — start ends the processes that an ended run left

### Context

- `src/leftovers.ts`, new: `endLeftovers(home, { path, stateDir }, sessionPid): Promise<void>`.
- `src/start.ts`: `recordEnd` calls it in place of `exited`. An `OpenRun` holds `path` and `stateDir`.
- `src/cli.ts`: `orderPause` becomes async and awaits `cutRun`, which returns nothing yet. Its caller,
  `craftory`, already returns what it gives.
- `test/claude.ts`: `stubClaude(root, mode, fullId, pid = NO_PROCESS)`.
- `test/claude-stub.ts`: it takes the pid as its fourth argument. `NO_PROCESS` moves to `test/claude.ts`.
- `test/start.test.ts`: 1 test, in `describe('a run with no status')`.

From Parts 1 to 3: `endProcess(pid)`, `exited(pid | undefined)` and `processesOf(stateDir)` in
src/processes.ts, with `Process = { pid, command }`; the kind
`{ kind: 'leftover', path, pid, command }` in src/journal.ts; `startProcess(env?, ...args)` and
`endProcess(started)` in test/process.ts.

What must hold:

- The search starts **after** the exit. While the session exits, its `SessionEnd` hook runs the recorder of
  craftory, which has the state directory in its environment: it would be killed as a leftover.
- Each process found is ended, then journaled. Nothing is printed.
- A process of another directory is left alone.

### TDD steps

`npx vitest run test/start.test.ts`.

**Set the helpers up first.** Then run `npx vitest run` once: the 391 present tests stay green.

```diff
--- a/test/claude-stub.ts
+++ b/test/claude-stub.ts
@@ -2,5 +2,6 @@
 import { endTurn, writeStatus } from './session.ts';
 
-const [record = '', mode = '', fullId = '', ...args] = process.argv.slice(2);
+const [record = '', mode = '', fullId = '', pid = '', ...args] =
+  process.argv.slice(2);
 const FINISHED = 'FINISHED https://example.test/toy/pull/1\n';
 const SHORT_ID_LENGTH = 8;
@@ -29,7 +30,5 @@
 );
 
-// Over the highest pid of macOS and of Linux: no process can have it.
-const NO_PROCESS = 99_999_999;
-const LIVE = { pid: NO_PROCESS, status: 'busy' };
+const LIVE = { pid: Number(pid), status: 'busy' };
 // A listed session keeps its entry after its process ended, without these two.
 // Just after a restart of the supervisor, a live session has no status yet.
--- a/test/claude.ts
+++ b/test/claude.ts
@@ -4,4 +4,6 @@
 const STUB = join(import.meta.dirname, 'claude-stub.ts');
 const RECORD_FILE = 'calls';
+// Over the highest pid of macOS and of Linux: no process can have it.
+const NO_PROCESS = 99_999_999;
 
 export type Call = {
@@ -15,4 +17,5 @@
   mode: string,
   fullId: string,
+  pid = NO_PROCESS,
 ): string => {
   const claude = join(root, 'claude');
@@ -20,5 +23,5 @@
   writeFileSync(
     claude,
-    `#!/bin/sh\nexec '${process.execPath}' '${STUB}' '${record}' '${mode}' '${fullId}' "$@"\n`,
+    `#!/bin/sh\nexec '${process.execPath}' '${STUB}' '${record}' '${mode}' '${fullId}' '${pid}' "$@"\n`,
     { mode: 0o755 },
   );
```

**RED — a leftover is ended.** 1 test fails: the line after `stop` is `{ kind: 'run' }`, not
`{ kind: 'leftover' }`. Its first assertion, that nothing follows `stop` while the session runs, passes
already: Part 3 waits.

```diff
--- a/test/start.test.ts
+++ b/test/start.test.ts
@@ -28,4 +28,5 @@
 import { ghCalls, stubGh } from './gh.ts';
 import { createAuthor, git, publish, remoteIn } from './git.ts';
+import { endProcess, startProcess } from './process.ts';
 import { endTurn, writeStatus } from './session.ts';
 
@@ -611,4 +612,56 @@
     );
 
+    it('Given a process left by the run, When the item ends, Then it is ended once the session has exited, and journaled', async () => {
+      // Arrange
+      const sut = start;
+      const session = startProcess();
+      run = { ...run, claude: stubClaude(root, 'ok', FULL_ID, session.pid) };
+      const ended = sut(run);
+      await launched();
+      const stateDir = join(root, 'home-runs', runs()[0] ?? '');
+      const left = startProcess({ CRAFT_DRIVER_STATE: stateDir }, 'left');
+      const other = startProcess({ CRAFT_DRIVER_STATE: `${stateDir}X` });
+
+      // Act
+      endTurn(launchArgs(), FULL_ID);
+      writeStatus(launchArgs(), `FINISHED ${URL}\n`);
+      await nextPoll();
+      await nextPoll();
+      const whileItRuns = kinds();
+      await endProcess(session);
+      await nextPoll();
+      await ended;
+
+      // Assert
+      expect(whileItRuns).toEqual([
+        'start',
+        'launch',
+        'session',
+        'status',
+        'done',
+        'stop',
+      ]);
+      expect(journal().slice(5, 7)).toEqual([
+        {
+          kind: 'stop',
+          path: run.project.path,
+          shortId: SHORT_ID,
+          cause: 'status',
+          at: expect.any(String),
+        },
+        {
+          kind: 'leftover',
+          path: run.project.path,
+          pid: left.pid,
+          command: expect.stringContaining(' left'),
+          at: expect.any(String),
+        },
+      ]);
+      expect(left.child.killed).toBe(false);
+      await vi.waitUntil(() => left.child.signalCode === 'SIGKILL');
+      expect(other.child.signalCode).toBeNull();
+      await endProcess(other);
+    });
+
     it('Given a session the listing shows again, When the listing is empty once more, Then start says it again and prints nothing between', async () => {
       // Arrange
```

**GREEN.** `src/leftovers.ts`:

```ts
import { journalPath } from './home.ts';
import { appendEvent } from './journal.ts';
import { endProcess, exited, processesOf } from './processes.ts';

type EndedRun = { readonly path: string; readonly stateDir: string };

// While the session exits, its own last hooks still run: they are not leftovers.
export const endLeftovers = async (
  home: string,
  { path, stateDir }: EndedRun,
  sessionPid: number | undefined,
): Promise<void> => {
  await exited(sessionPid);
  for (const { pid, command } of processesOf(stateDir)) {
    endProcess(pid);
    appendEvent(journalPath(home), { kind: 'leftover', path, pid, command });
  }
};
```

```diff
--- a/src/start.ts
+++ b/src/start.ts
@@ -6,6 +6,6 @@
 import { journalPath, runsPath } from './home.ts';
 import { appendEvent, readJournalSoFar, type Transition } from './journal.ts';
+import { endLeftovers } from './leftovers.ts';
 import { printable } from './printable.ts';
-import { exited } from './processes.ts';
 import {
   heldState,
@@ -110,5 +110,5 @@
   stopSession(claude, path, shortId);
   appendEvent(journal, { kind: 'stop', path, shortId, cause: 'status' });
-  await exited(pid);
+  await endLeftovers(home, run, pid);
   recordRunId(home, fullId);
 };
```

**REFACTOR** (`src/cli.ts`). It prepares Part 5, and the present tests of `pause` guard it.

```diff
--- a/src/cli.ts
+++ b/src/cli.ts
@@ -119,5 +119,8 @@
 };
 
-const orderPause = (invocation: Invocation, args: readonly string[]): void => {
+const orderPause = async (
+  invocation: Invocation,
+  args: readonly string[],
+): Promise<void> => {
   const options = { now: { type: 'boolean' } } as const;
   const { now } = parseArgs({ args: [...args], options }).values;
@@ -126,5 +129,5 @@
   const { path } = project;
   appendEvent(journalPath(home), { kind: 'pause', path, origin: 'cli' });
-  if (now) cutRun(invocation.claude, home, project);
+  if (now) await cutRun(invocation.claude, home, project);
 };
 
```

### Gate

`npm test`: type check, lint, 392 tests, coverage green.

### Commit

`feat(start): end the processes that an ended run left`

## Part 5 — pause --now journals the stop and ends what the run left

### Context

- `src/session-host.ts`: `stopSession` changes from `(claude, checkout, shortId)` to
  `(claude, home, { path, shortId }, cause: StopCause)`, and appends the `stop` line. `runClaude` changes from
  `(launch, args)` to `(claude, checkout, args)`, so that `stopSession` can use it.
- `src/start.ts`: `recordEnd` no longer appends the `stop` line itself.
- `src/pause.ts`: `cutRun` becomes async.
- `test/session-host.test.ts`: `describe('stopSession')` is replaced, `describe('pidOf')` is new.
- `test/pause.test.ts`: `cutRun` is awaited everywhere, 1 test is new.
- `test/cli.test.ts`: the `pause --now` row.

Read-only: `StopCause` is exported by src/journal.ts. `endLeftovers(home, run, pid)` is in src/leftovers.ts,
`pidOf(claude, fullId)` in src/session-host.ts. src/cli.ts already awaits `cutRun`.

`cutRun` today:

```ts
  const run = openRun(home, path);
  if (run === undefined || holdsStatus(run.stateDir)) return;
  const { item, shortId, stateDir } = run;
  stopSession(claude, path, shortId);
  if (holdsStatus(stateDir)) return;
  appendEvent(journalPath(home), { kind: 'blocked', path, item, reason: CUT });
```

What must hold:

- The `blocked` line follows the `stop` line **at once**, with no `await` between them. A live `start` would
  otherwise read the run as open.
- The leftovers come last, after the exit.
- A status that came during the stop wins: no `blocked` line. The `start` that reads it ends the leftovers.
- A stop that fails leaves no `stop` line, and the run stays open.

### TDD steps

`npx vitest run test/session-host.test.ts test/pause.test.ts test/cli.test.ts`. 7 tests fail.

**RED.**

| Test | Fails with |
|---|---|
| session-host: `Given a session and a cause, When it is stopped` | The call is `stop` with an object, not the short id |
| pause: `When its run is cut twice` | No `stop` before `blocked` |
| pause: `Given a session that writes its status while it is stopped` | No `stop` after `session` |
| pause: `Given a session that cannot be stopped` | It throws at once: `cutRun` gives no promise |
| pause, new: `Given a session that is still exiting and a process it left` | No `stop` before `blocked` |
| pause: `Given a start that waits for the hand-off` | One `agents` less before `stop` |
| cli: the arguments `[ 'pause', '--now' ]` | One line less |

In the test of the status written during the stop, the fake `claude` now writes on `stop` only: `cutRun` also
calls it for the listing.

**GUARD.** session-host: `Given a session that cannot be stopped` (the command throws before anything is
written) and the 3 rows of `pidOf` (from Part 3). pause: the other tests only gain an `await`.

```diff
--- a/test/cli.test.ts
+++ b/test/cli.test.ts
@@ -245,5 +245,9 @@
     it.each([
       { args: ['pause'], kinds: ['pause'], stopped: 0 },
-      { args: ['pause', '--now'], kinds: ['pause', 'blocked'], stopped: 1 },
+      {
+        args: ['pause', '--now'],
+        kinds: ['pause', 'stop', 'blocked'],
+        stopped: 1,
+      },
     ])(
       'Given an item that builds, When the arguments are $args, Then the orders are journaled and nothing is printed',
@@ -263,4 +267,11 @@
         const events = {
           pause: { kind: 'pause', path: checkout, origin: 'cli', at },
+          stop: {
+            kind: 'stop',
+            path: checkout,
+            shortId: FULL_ID.slice(0, 8),
+            cause: 'pause',
+            at,
+          },
           blocked: {
             kind: 'blocked',
--- a/test/session-host.test.ts
+++ b/test/session-host.test.ts
@@ -3,4 +3,5 @@
   mkdirSync,
   mkdtempSync,
+  readdirSync,
   realpathSync,
   rmSync,
@@ -15,4 +16,5 @@
   launchSession,
   livenessOf,
+  pidOf,
   stopSession,
 } from '../src/session-host.ts';
@@ -214,10 +216,11 @@
   });
 
-  it('Given the short id of a session, When it is stopped, Then claude stops that session in the checkout', () => {
+  it('Given a session and a cause, When it is stopped, Then claude stops that session in the checkout and the stop is journaled with its cause', () => {
     // Arrange
     const sut = stopSession;
+    const claude = stubClaude(root, 'ok', FULL_ID);
 
     // Act
-    sut(stubClaude(root, 'ok', FULL_ID), checkout, SHORT_ID);
+    sut(claude, root, { path: checkout, shortId: SHORT_ID }, 'pause');
 
     // Assert
@@ -225,5 +228,60 @@
       { args: ['stop', SHORT_ID], cwd: checkout },
     ]);
+    expect(readJournal(join(root, 'journal'))).toEqual([
+      {
+        kind: 'stop',
+        path: checkout,
+        shortId: SHORT_ID,
+        cause: 'pause',
+        at: expect.any(String),
+      },
+    ]);
+  });
+
+  it('Given a session that cannot be stopped, When it is stopped, Then it throws and nothing is journaled', () => {
+    // Arrange
+    const sut = stopSession;
+    const claude = stubClaude(root, 'unstoppable', FULL_ID);
+
+    // Act / Assert
+    expect(() =>
+      sut(claude, root, { path: checkout, shortId: SHORT_ID }, 'pause'),
+    ).toThrow('Command failed');
+    expect(readdirSync(root)).not.toContain('journal');
+  });
+});
+
+describe('pidOf', () => {
+  let root: string;
+
+  beforeEach(() => {
+    root = realpathSync(mkdtempSync(join(tmpdir(), 'craftory-test-')));
+  });
+
+  afterEach(() => {
+    rmSync(root, { recursive: true, force: true });
   });
+
+  it.each([
+    { given: 'a session listed with a pid', mode: 'ok', expected: 4343 },
+    {
+      given: 'a session listed without a pid',
+      mode: 'exited',
+      expected: undefined,
+    },
+    { given: 'an empty listing', mode: 'gap', expected: undefined },
+  ])(
+    'Given $given, When its pid is read, Then it is $expected',
+    ({ mode, expected }) => {
+      // Arrange
+      const sut = pidOf;
+
+      // Act
+      const result = sut(stubClaude(root, mode, FULL_ID, 4343), FULL_ID);
+
+      // Assert
+      expect(result).toBe(expected);
+    },
+  );
 });
 
```

```diff
--- a/test/pause.test.ts
+++ b/test/pause.test.ts
@@ -21,4 +21,5 @@
 import { stubGh } from './gh.ts';
 import { createAuthor, git, publish, remoteIn } from './git.ts';
+import { endProcess, startProcess } from './process.ts';
 import { writeStatus } from './session.ts';
 
@@ -73,5 +74,5 @@
   });
 
-  it('Given an item that builds, When its run is cut twice, Then the session is stopped once and the item is blocked', () => {
+  it('Given an item that builds, When its run is cut twice, Then the session is stopped once and the item is blocked', async () => {
     // Arrange
     const sut = cutRun;
@@ -79,6 +80,6 @@
 
     // Act
-    sut(claude, home, project);
-    sut(claude, home, project);
+    await sut(claude, home, project);
+    await sut(claude, home, project);
 
     // Assert
@@ -86,5 +87,12 @@
       { args: ['stop', '92888960'], cwd: project.path },
     ]);
-    expect(kinds()).toEqual(['launch', 'session', 'blocked']);
+    expect(kinds()).toEqual(['launch', 'session', 'stop', 'blocked']);
+    expect(readJournal(journalPath(home)).at(2)).toEqual({
+      kind: 'stop',
+      path: project.path,
+      shortId: '92888960',
+      cause: 'pause',
+      at: expect.any(String),
+    });
     expect(readJournal(journalPath(home)).at(-1)).toEqual({
       kind: 'blocked',
@@ -96,5 +104,5 @@
   });
 
-  it('Given no run, When the project is cut, Then nothing is called and nothing is journaled', () => {
+  it('Given no run, When the project is cut, Then nothing is called and nothing is journaled', async () => {
     // Arrange
     const sut = cutRun;
@@ -102,5 +110,5 @@
 
     // Act
-    sut(claude, home, project);
+    await sut(claude, home, project);
 
     // Assert
@@ -109,5 +117,5 @@
   });
 
-  it('Given a run whose status is written, When it is cut, Then the status wins', () => {
+  it('Given a run whose status is written, When it is cut, Then the status wins', async () => {
     // Arrange
     const sut = cutRun;
@@ -116,5 +124,5 @@
 
     // Act
-    sut(claude, home, project);
+    await sut(claude, home, project);
 
     // Assert
@@ -123,5 +131,5 @@
   });
 
-  it('Given a session that writes its status while it is stopped, When its run is cut, Then the status wins', () => {
+  it('Given a session that writes its status while it is stopped, When its run is cut, Then the status wins', async () => {
     // Arrange
     const sut = cutRun;
@@ -130,16 +138,16 @@
     const status = join(runsPath(home), stateDir, 'status');
     const claude = join(root, 'claude-that-finishes');
-    const script = `#!/bin/sh\necho FINISHED > '${status}'\n`;
+    const script = `#!/bin/sh\n[ "$1" != stop ] || echo FINISHED > '${status}'\n`;
     writeFileSync(claude, script, { mode: 0o755 });
 
     // Act
-    sut(claude, home, project);
+    await sut(claude, home, project);
 
     // Assert
     expect(readFileSync(status, 'utf8')).toBe('FINISHED\n');
-    expect(kinds()).toEqual(['launch', 'session']);
+    expect(kinds()).toEqual(['launch', 'session', 'stop']);
   });
 
-  it('Given a run of another project, When the project is cut, Then that run is left alone', () => {
+  it('Given a run of another project, When the project is cut, Then that run is left alone', async () => {
     // Arrange
     const sut = cutRun;
@@ -147,5 +155,5 @@
 
     // Act
-    sut(claude, home, project);
+    await sut(claude, home, project);
 
     // Assert
@@ -154,5 +162,5 @@
   });
 
-  it('Given a session that cannot be stopped, When its run is cut, Then it throws and the run stays open', () => {
+  it('Given a session that cannot be stopped, When its run is cut, Then it throws and the run stays open', async () => {
     // Arrange
     const sut = cutRun;
@@ -160,8 +168,36 @@
 
     // Act / Assert
-    expect(() => sut(claude, home, project)).toThrow('Command failed');
+    await expect(sut(claude, home, project)).rejects.toThrow('Command failed');
     expect(kinds()).toEqual(['launch', 'session']);
   });
 
+  it('Given a session that is still exiting and a process it left, When its run is cut, Then the item is blocked at once and the process is ended after the exit', async () => {
+    // Arrange
+    const sut = cutRun;
+    launchOn(project);
+    const session = startProcess();
+    const claude = stubClaude(root, 'ok', FULL_ID, session.pid);
+    const [stateDir = ''] = readdirSync(runsPath(home));
+    const left = startProcess({
+      CRAFT_DRIVER_STATE: join(runsPath(home), stateDir),
+    });
+
+    // Act
+    const cut = sut(claude, home, project);
+    const atOnce = kinds();
+    const leftAlone = left.child.signalCode;
+    await endProcess(session);
+    await cut;
+
+    // Assert
+    expect(atOnce).toEqual(['launch', 'session', 'stop', 'blocked']);
+    expect(leftAlone).toBeNull();
+    expect(readJournal(journalPath(home)).at(-1)).toEqual(
+      expect.objectContaining({ kind: 'leftover', pid: left.pid }),
+    );
+    await endProcess(left);
+    expect(left.child.signalCode).toBe('SIGKILL');
+  });
+
   it('Given a start that waits for the hand-off, When the run is cut, Then start fails on the blocked item and looks at the session no more', async () => {
     // Arrange
@@ -185,5 +221,5 @@
 
     // Act
-    sut(claude, home, cloned);
+    await sut(claude, home, cloned);
     await vi.advanceTimersByTimeAsync(POLL_MS);
     await ended;
@@ -195,4 +231,5 @@
       '--bg',
       'agents',
+      'agents',
       'stop',
     ]);
@@ -201,5 +238,12 @@
     );
     expect(stops()).toEqual([{ args: ['stop', '92888960'], cwd: path }]);
-    expect(kinds()).toEqual(['start', 'launch', 'session', 'blocked', 'state']);
+    expect(kinds()).toEqual([
+      'start',
+      'launch',
+      'session',
+      'stop',
+      'blocked',
+      'state',
+    ]);
   });
 });
```

**GREEN.**

```diff
--- a/src/pause.ts
+++ b/src/pause.ts
@@ -1,6 +1,7 @@
 import { journalPath } from './home.ts';
 import { appendEvent } from './journal.ts';
+import { endLeftovers } from './leftovers.ts';
 import type { Project } from './registry.ts';
-import { stopSession } from './session-host.ts';
+import { pidOf, stopSession } from './session-host.ts';
 import { openRun } from './start.ts';
 import { holdsStatus } from './state-dir.ts';
@@ -8,14 +9,16 @@
 const CUT = 'cut by craftory pause --now';
 
-export const cutRun = (
+export const cutRun = async (
   claude: string,
   home: string,
   { path }: Project,
-): void => {
+): Promise<void> => {
   const run = openRun(home, path);
   if (run === undefined || holdsStatus(run.stateDir)) return;
-  const { item, shortId, stateDir } = run;
-  stopSession(claude, path, shortId);
-  if (holdsStatus(stateDir)) return;
+  const pid = pidOf(claude, run.fullId);
+  stopSession(claude, home, run, 'pause');
+  if (holdsStatus(run.stateDir)) return;
+  const { item } = run;
   appendEvent(journalPath(home), { kind: 'blocked', path, item, reason: CUT });
+  await endLeftovers(home, run, pid);
 };
--- a/src/session-host.ts
+++ b/src/session-host.ts
@@ -1,5 +1,5 @@
 import { execFileSync, spawnSync } from 'node:child_process';
 import { journalPath } from './home.ts';
-import { appendEvent, readJournalSoFar } from './journal.ts';
+import { appendEvent, readJournalSoFar, type StopCause } from './journal.ts';
 import type { Project } from './registry.ts';
 import type { SessionSettings } from './session-settings.ts';
@@ -16,4 +16,6 @@
 export type Liveness = 'alive' | 'dead' | 'unknown';
 
+type StoppedSession = { readonly path: string; readonly shortId: string };
+
 type ListedSession = {
   readonly id?: string;
@@ -32,7 +34,11 @@
   FIRST_SEQUENCE;
 
-const runClaude = (launch: Launch, args: readonly string[]): string =>
-  execFileSync(launch.claude, args, {
-    cwd: launch.project.path,
+const runClaude = (
+  claude: string,
+  checkout: string,
+  args: readonly string[],
+): string =>
+  execFileSync(claude, args, {
+    cwd: checkout,
     // Explicit utf8 types the output as a string; a Buffer parses to the same value.
     encoding: 'utf8',
@@ -48,5 +54,5 @@
 const fullIdOf = (launch: Launch, shortId: string): string => {
   const listed: readonly ListedSession[] = JSON.parse(
-    runClaude(launch, LISTING),
+    runClaude(launch.claude, launch.project.path, LISTING),
   );
   const fullId = listed.find(({ id }) => id === shortId)?.sessionId;
@@ -77,8 +83,10 @@
 export const stopSession = (
   claude: string,
-  checkout: string,
-  shortId: string,
+  home: string,
+  { path, shortId }: StoppedSession,
+  cause: StopCause,
 ): void => {
-  execFileSync(claude, ['stop', shortId], { cwd: checkout });
+  runClaude(claude, path, ['stop', shortId]);
+  appendEvent(journalPath(home), { kind: 'stop', path, shortId, cause });
 };
 
@@ -91,5 +99,5 @@
   ].join(NAME_SEPARATOR);
   const shortId = shortIdOf(
-    runClaude(launch, [
+    runClaude(launch.claude, launch.project.path, [
       '--bg',
       '--name',
--- a/src/start.ts
+++ b/src/start.ts
@@ -102,5 +102,5 @@
   const run = openRun(home, project.path);
   if (run === undefined) return;
-  const { path, shortId, fullId } = run;
+  const { path, fullId } = run;
   const { status, outcome } = endOf(gh, run);
   const journal = journalPath(home);
@@ -108,6 +108,5 @@
   appendEvent(journal, outcome);
   const pid = pidOf(claude, fullId);
-  stopSession(claude, path, shortId);
-  appendEvent(journal, { kind: 'stop', path, shortId, cause: 'status' });
+  stopSession(claude, home, run, 'status');
   await endLeftovers(home, run, pid);
   recordRunId(home, fullId);
```

**REFACTOR.** None.

### Gate

`npm test`: type check, lint, 397 tests, coverage green.

### Commit

`feat(pause): journal the stop of a cut run and end what it left`

## Part 6 — Resume a dead session, twice at most

### Context

- `src/journal.ts`: the union `Transition` gains `{ kind: 'resume', path, fullId }`.
- `src/session-host.ts`: gains `resumeSession(claude, home, { path, shortId, fullId }): void`.
- `src/crash.ts`, new: `resumesOf(home, { path, fullId }): number` and
  `resumeCrashed(claude, home, run): void`. Part 7 calls both.
- `test/claude-stub.ts`: mode `copied`: listed with no pid, and a resume answers another short id.
- `test/session-host.test.ts`: new `describe('resumeSession')`.
- `test/crash.test.ts`, new.

From Part 5, in src/session-host.ts: `runClaude(claude, checkout, args): string`,
`stopSession(claude, home, { path, shortId }, cause)`, `StoppedSession`, and `shortIdOf(output)`, which reads
`backgrounded · <short id>`.

What must hold:

- The command is `claude --bg --resume <full id> <text>`, from the checkout, with **no option**: the session
  wakes with its saved ones. A short id, or an option, would start another session.
- The `resume` line comes **before** the command. So a refused resume counts too.
- Another short id in the answer is a copy, which runs with no guard: it is stopped at once, cause `copy`.
- The count is per session **and** per project: the journal is shared by all projects.
- At the limit nothing happens, and nothing is printed: Part 7 says it.

### TDD steps

`npx vitest run test/crash.test.ts test/session-host.test.ts`.

**Set the stub up first.** The present tests stay green.

```diff
--- a/test/claude-stub.ts
+++ b/test/claude-stub.ts
@@ -6,5 +6,8 @@
 const FINISHED = 'FINISHED https://example.test/toy/pull/1\n';
 const SHORT_ID_LENGTH = 8;
-const shortId = fullId.slice(0, SHORT_ID_LENGTH);
+const COPY_ID = 'c0b1c0b1';
+const resumed = args[1] === '--resume';
+const shortId =
+  mode === 'copied' && resumed ? COPY_ID : fullId.slice(0, SHORT_ID_LENGTH);
 const INTERACTIVE_DECOY = {
   cwd: '/elsewhere',
@@ -35,4 +38,5 @@
 const PROCESS_BY_MODE: Readonly<Record<string, object>> = {
   exited: {},
+  copied: {},
   restarted: { pid: LIVE.pid },
 };
```

**RED 1 — the resume of a session** (`test/session-host.test.ts`). The 3 tests fail with
`sut is not a function`.

```diff
--- a/test/session-host.test.ts
+++ b/test/session-host.test.ts
@@ -17,4 +17,5 @@
   livenessOf,
   pidOf,
+  resumeSession,
   stopSession,
 } from '../src/session-host.ts';
@@ -25,4 +26,7 @@
 const SHORT_ID = '12c837a3';
 const FULL_ID = '12c837a3-f304-4644-9e1c-05cca156f1da';
+const COPY_ID = 'c0b1c0b1';
+const MESSAGE =
+  'Your session ended before the run did. Check the state of the work, then continue the same run to its end. If you were waiting for an answer from the owner, ask again: do not answer in their place.';
 const PURPOSE = 'F-005';
 const PROMPT = '/craft:run F-005';
@@ -252,4 +256,72 @@
 });
 
+describe('resumeSession', () => {
+  let root: string;
+  let checkout: string;
+
+  const session = () => ({
+    path: checkout,
+    shortId: SHORT_ID,
+    fullId: FULL_ID,
+  });
+  const lines = () => readJournal(join(root, 'journal'));
+  const at = expect.any(String);
+
+  beforeEach(() => {
+    root = realpathSync(mkdtempSync(join(tmpdir(), 'craftory-test-')));
+    checkout = join(root, 'checkout');
+    mkdirSync(checkout);
+  });
+
+  afterEach(() => {
+    rmSync(root, { recursive: true, force: true });
+  });
+
+  it('Given a dead session, When it is resumed, Then claude resumes its full id in the checkout with a message and no option, and the resume is journaled', () => {
+    // Arrange
+    const sut = resumeSession;
+
+    // Act
+    sut(stubClaude(root, 'exited', FULL_ID), root, session());
+
+    // Assert
+    expect(calls(root).map(({ args, cwd }) => ({ args, cwd }))).toEqual([
+      { args: ['--bg', '--resume', FULL_ID, MESSAGE], cwd: checkout },
+    ]);
+    expect(lines()).toEqual([
+      { kind: 'resume', path: checkout, fullId: FULL_ID, at },
+    ]);
+  });
+
+  it('Given a resume that starts a copy, When it answers, Then the copy is stopped and the stop is journaled with its cause', () => {
+    // Arrange
+    const sut = resumeSession;
+
+    // Act
+    sut(stubClaude(root, 'copied', FULL_ID), root, session());
+
+    // Assert
+    expect(calls(root).at(-1)).toMatchObject({
+      args: ['stop', COPY_ID],
+      cwd: checkout,
+    });
+    expect(lines()).toEqual([
+      expect.objectContaining({ kind: 'resume' }),
+      { kind: 'stop', path: checkout, shortId: COPY_ID, cause: 'copy', at },
+    ]);
+  });
+
+  it('Given a claude that refuses, When a session is resumed, Then it throws and the resume is journaled', () => {
+    // Arrange
+    const sut = resumeSession;
+
+    // Act / Assert
+    expect(() =>
+      sut(stubClaude(root, 'untrusted', FULL_ID), root, session()),
+    ).toThrow('Workspace not trusted.');
+    expect(lines().map(({ kind }) => kind)).toEqual(['resume']);
+  });
+});
+
 describe('pidOf', () => {
   let root: string;
```

**GREEN 1.**

```diff
--- a/src/journal.ts
+++ b/src/journal.ts
@@ -36,4 +36,9 @@
       readonly command: string;
     }
+  | {
+      readonly kind: 'resume';
+      readonly path: string;
+      readonly fullId: string;
+    }
   | { readonly kind: 'run'; readonly runId: string }
   | {
--- a/src/session-host.ts
+++ b/src/session-host.ts
@@ -17,4 +17,5 @@
 
 type StoppedSession = { readonly path: string; readonly shortId: string };
+type DeadSession = StoppedSession & { readonly fullId: string };
 
 type ListedSession = {
@@ -29,4 +30,6 @@
 const LISTING = ['agents', '--json', '--all'];
 const EMPTY_LISTING = '[]';
+const RESUME_MESSAGE =
+  'Your session ended before the run did. Check the state of the work, then continue the same run to its end. If you were waiting for an answer from the owner, ask again: do not answer in their place.';
 
 const nextSequence = (journal: string): number =>
@@ -91,4 +94,17 @@
 };
 
+export const resumeSession = (
+  claude: string,
+  home: string,
+  { path, shortId, fullId }: DeadSession,
+): void => {
+  appendEvent(journalPath(home), { kind: 'resume', path, fullId });
+  const resume = ['--bg', '--resume', fullId, RESUME_MESSAGE];
+  const answered = shortIdOf(runClaude(claude, path, resume));
+  if (answered === shortId) return;
+  // Another id is a copy of the session, which runs beside it with no guard.
+  stopSession(claude, home, { path, shortId: answered }, 'copy');
+};
+
 export const launchSession = (launch: Launch): void => {
   const journal = journalPath(launch.home);
```

**RED 2 — the limit** (`test/crash.test.ts`, new, 2 tests). The file fails to load:
`Cannot find module '../src/crash.ts'`.

```ts
import { mkdtempSync, realpathSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { resumeCrashed, resumesOf } from '../src/crash.ts';
import { appendEvent, readJournal } from '../src/journal.ts';
import { stubClaude } from './claude.ts';

const FULL_ID = '92888960-5d0c-4b7e-9f43-0c7a3f1f5b11';
const OTHER_ID = '12c837a3-f304-4644-9e1c-05cca156f1da';
const PATH = '/work/toy';

describe('crash', () => {
  let home: string;

  const resumed = (path: string, fullId: string): void =>
    appendEvent(join(home, 'journal'), { kind: 'resume', path, fullId });

  beforeEach(() => {
    home = realpathSync(mkdtempSync(join(tmpdir(), 'craftory-test-')));
    vi.spyOn(console, 'log').mockReturnValue();
  });

  afterEach(() => {
    vi.restoreAllMocks();
    rmSync(home, { recursive: true, force: true });
  });

  it('Given the resumes of three sessions in two projects, When those of one are counted, Then only its own in its project count', () => {
    // Arrange
    const sut = resumesOf;
    resumed(PATH, FULL_ID);
    resumed(PATH, OTHER_ID);
    resumed('/work/other', FULL_ID);
    resumed(PATH, FULL_ID);
    appendEvent(join(home, 'journal'), {
      kind: 'session',
      path: PATH,
      name: 'toy-T-001-1',
      shortId: '92888960',
      fullId: FULL_ID,
    });

    // Act
    const result = sut(home, { path: PATH, fullId: FULL_ID });

    // Assert
    expect(result).toBe(2);
  });

  it('Given a session that crashes three times, When each crash is handled, Then the first two are resumed, each is said, and the third does nothing', () => {
    // Arrange
    const sut = resumeCrashed;
    const claude = stubClaude(home, 'exited', FULL_ID);
    const run = {
      name: 'toy-T-001-1',
      path: home,
      shortId: '92888960',
      fullId: FULL_ID,
    };

    // Act
    for (const _crash of [1, 2, 3]) sut(claude, home, run);

    // Assert
    expect(readJournal(join(home, 'journal')).map(({ kind }) => kind)).toEqual([
      'resume',
      'resume',
    ]);
    expect(vi.mocked(console.log).mock.calls.flat()).toEqual([
      'toy-T-001-1 is resumed after a crash, 1 of 2',
      'toy-T-001-1 is resumed after a crash, 2 of 2',
    ]);
  });
});
```

**GREEN 2** (`src/crash.ts`).

```ts
import { journalPath } from './home.ts';
import { readJournalSoFar } from './journal.ts';
import { resumeSession } from './session-host.ts';

type CrashedRun = {
  readonly name: string;
  readonly path: string;
  readonly shortId: string;
  readonly fullId: string;
};

const RESUME_LIMIT = 2;

export const resumesOf = (
  home: string,
  { path, fullId }: Pick<CrashedRun, 'path' | 'fullId'>,
): number =>
  readJournalSoFar(journalPath(home)).filter(
    (event) =>
      event.kind === 'resume' && event.path === path && event.fullId === fullId,
  ).length;

export const resumeCrashed = (
  claude: string,
  home: string,
  run: CrashedRun,
): void => {
  const resumes = resumesOf(home, run);
  if (resumes >= RESUME_LIMIT) return;
  console.log(
    `${run.name} is resumed after a crash, ${resumes + 1} of ${RESUME_LIMIT}`,
  );
  resumeSession(claude, home, run);
};
```

**REFACTOR.** None.

### Gate

`npm test`: type check, lint, 402 tests, coverage green.

### Commit

`feat(crash): resume a dead session, twice at most`

## Part 7 — start resumes a crashed session after the grace period

### Context

- `src/crash.ts`: gains `GRACE_PERIOD_MS`, and exports `RESUME_LIMIT`.
- `src/silence.ts`: `silenceOf` changes from `(claude, home, { name, fullId })` to
  `(liveness, home, { name, path, shortId, fullId })`. The caller reads the liveness once per look.
- `src/start.ts`: `handedOff` counts the dead looks in a row.
- `test/silence.test.ts`: each call passes a liveness, and the stub is gone. 2 tests are new.
- `test/start.test.ts`: new `describe('a session that dies')`, in `describe('a run with no status')`.

From Part 6: `resumesOf(home, { path, fullId })` and `resumeCrashed(claude, home, run)`, which prints
`<name> is resumed after a crash, <n> of 2` and does nothing at the limit. The stub has the mode `copied`.

`handedOff` today:

```ts
const handedOff = async (run: Start, stateDir: string): Promise<void> => {
  let told: string | undefined;
  let open = await silentRunAtNextLook(run, stateDir);
  while (open !== undefined) {
    const silence = silenceOf(run.claude, run.home, open);
    if (silence !== undefined && silence !== told) console.log(silence);
    told = silence;
    open = await silentRunAtNextLook(run, stateDir);
  }
};
```

What must hold:

- A look comes each 10 s. Nine dead looks span 80 s, ten span 90 s: the resume comes at the **tenth**. So
  `deadLooks * LOOK_INTERVAL_MS > GRACE_PERIOD_MS`, not `>=`.
- `alive` and `unknown` both set the count back to 0. `unknown` starts nothing: a listing gap is not a stop.
- After a resume the count is 0 again. A resume whose session stays dead waits a new grace period.
- The line of a dead session at the limit, to the byte:
  `toy-T-001-1 is dead, with no status, after 2 resumes: claude attach 92888960 opens it, craftory pause --now cuts it`
- At the limit `start` keeps polling: a status still ends the run. There is one timer.

### TDD steps

`npx vitest run test/silence.test.ts test/start.test.ts`. 15 tests fail.

**RED 1 — the line at the limit** (`test/silence.test.ts`). 12 of its 13 tests fail: `silenceOf` takes the
liveness for the path of `claude`, finds no such command, and says `may be alive or dead`. The row of the
empty listing passes for that very reason: it is a `GUARD`.

```diff
--- a/test/silence.test.ts
+++ b/test/silence.test.ts
@@ -9,13 +9,19 @@
 import { join } from 'node:path';
 import { afterEach, beforeEach, describe, expect, it } from 'vitest';
+import { appendEvent } from '../src/journal.ts';
 import { recordEvent } from '../src/recorder.ts';
 import { silenceOf } from '../src/silence.ts';
-import { stubClaude } from './claude.ts';
 
 const FULL_ID = '0a8cdda2-9f00-4096-a4be-0dbcfe47995b';
 const OTHER_ID = '12c837a3-f304-4644-9e1c-05cca156f1da';
 const NAME = 'toy-T-003-1';
-const SESSION = { name: NAME, fullId: FULL_ID };
+const SESSION = {
+  name: NAME,
+  path: '/work/toy',
+  shortId: '0a8cdda2',
+  fullId: FULL_ID,
+};
 const WAIT = `${NAME} waits on a background task: Design capitalize function`;
+const DEAD = `${NAME} is dead, with no status`;
 const EVENTS = join(
   import.meta.dirname,
@@ -82,5 +88,5 @@
 
       // Act
-      const result = sut(stubClaude(root, 'ok', FULL_ID), home, SESSION);
+      const result = sut('alive', home, SESSION);
 
       // Assert
@@ -102,5 +108,5 @@
 
       // Act
-      const result = sut(stubClaude(root, 'ok', FULL_ID), home, SESSION);
+      const result = sut('alive', home, SESSION);
 
       // Assert
@@ -112,15 +118,15 @@
     {
       given: 'a dead session',
-      mode: 'exited',
-      expected: `${NAME} is dead, with no status`,
+      liveness: 'dead',
+      expected: DEAD,
     },
     {
       given: 'an empty listing',
-      mode: 'gap',
+      liveness: 'unknown',
       expected: `${NAME} may be alive or dead: the session listing does not show it`,
     },
-  ])(
+  ] as const)(
     'Given $given whose last turn end holds a live task, When its silence is read, Then the task is not named',
-    ({ mode, expected }) => {
+    ({ liveness, expected }) => {
       // Arrange
       const sut = silenceOf;
@@ -128,5 +134,28 @@
 
       // Act
-      const result = sut(stubClaude(root, mode, FULL_ID), home, SESSION);
+      const result = sut(liveness, home, SESSION);
+
+      // Assert
+      expect(result).toBe(expected);
+    },
+  );
+
+  it.each([
+    { resumes: 1, expected: DEAD },
+    {
+      resumes: 2,
+      expected: `${DEAD}, after 2 resumes: claude attach 0a8cdda2 opens it, craftory pause --now cuts it`,
+    },
+  ])(
+    'Given a dead session with $resumes resumes in the journal, When its silence is read, Then it is "$expected"',
+    ({ resumes, expected }) => {
+      // Arrange
+      const sut = silenceOf;
+      const { path, fullId } = SESSION;
+      for (let resume = 0; resume < resumes; resume += 1)
+        appendEvent(join(home, 'journal'), { kind: 'resume', path, fullId });
+
+      // Act
+      const result = sut('dead', home, SESSION);
 
       // Assert
@@ -142,5 +171,5 @@
 
     // Act
-    const result = sut(stubClaude(root, 'ok', FULL_ID), home, SESSION);
+    const result = sut('alive', home, SESSION);
 
     // Assert
@@ -154,5 +183,5 @@
 
     // Act
-    const result = sut(stubClaude(root, 'ok', FULL_ID), home, SESSION);
+    const result = sut('alive', home, SESSION);
 
     // Assert
```

**RED 2 — the resume** (`test/start.test.ts`). 3 tests fail.

| Test | Fails with |
|---|---|
| `When the grace period is over` | No `--resume` call |
| `Given a session that crashed twice` | No `--resume` call, 2 expected |
| `Given a resume that starts a copy` | The last calls are `agents`, `agents` |

**GUARD.** The 3 rows `listed as %s inside the grace period`: nothing resumes today. They keep the count from
going on over a session that is alive, or not seen.

```diff
--- a/test/start.test.ts
+++ b/test/start.test.ts
@@ -39,4 +39,6 @@
   'toy-T-001-1 may be alive or dead: the session listing does not show it';
 const DEAD = 'toy-T-001-1 is dead, with no status';
+const LEFT_TO_ITSELF =
+  'toy-T-001-1 is dead, with no status, after 2 resumes: claude attach 92888960 opens it, craftory pause --now cuts it';
 
 describe('start', () => {
@@ -612,4 +614,119 @@
     );
 
+    describe('a session that dies', () => {
+      const lookTimes = async (mode: string, looks: number) => {
+        stubClaude(root, mode, FULL_ID);
+        for (let look = 0; look < looks; look += 1) await nextLook();
+      };
+      const resumes = () =>
+        calls(root).filter(({ args }) => args[1] === '--resume');
+
+      it('Given a dead session, When the grace period is over, Then it is resumed once by its full id, with a message and no option', async () => {
+        // Arrange
+        const sut = start;
+        const ended = sut(run);
+        await launched();
+
+        // Act
+        await lookTimes('exited', 9);
+        const inGrace = resumes().length;
+        await lookTimes('exited', 1);
+        await lookTimes('ok', 12);
+
+        // Assert
+        expect(inGrace).toBe(0);
+        expect(resumes().map(({ args, cwd }) => ({ args, cwd }))).toEqual([
+          {
+            args: [
+              '--bg',
+              '--resume',
+              FULL_ID,
+              expect.stringMatching(
+                /^Your session ended before the run did\. /,
+              ),
+            ],
+            cwd: run.project.path,
+          },
+        ]);
+        expect(journal().at(-1)).toEqual({
+          kind: 'resume',
+          path: run.project.path,
+          fullId: FULL_ID,
+          at: expect.any(String),
+        });
+        expect(printed()).toEqual([
+          DEAD,
+          'toy-T-001-1 is resumed after a crash, 1 of 2',
+        ]);
+        await finish(ended);
+      });
+
+      it.each(['ok', 'gap', 'unlisted'])(
+        'Given a dead session listed as %s inside the grace period, When it is dead again, Then the grace period starts again',
+        async (between) => {
+          // Arrange
+          const sut = start;
+          const ended = sut(run);
+          await launched();
+
+          // Act
+          await lookTimes('exited', 9);
+          await lookTimes(between, 1);
+          await lookTimes('exited', 9);
+
+          // Assert
+          expect(resumes()).toEqual([]);
+          await finish(ended);
+        },
+      );
+
+      it('Given a session that crashed twice, When it is dead a third time, Then it gets no resume and start says what the owner can do', async () => {
+        // Arrange
+        const sut = start;
+        const ended = sut(run);
+        await launched();
+
+        // Act
+        await lookTimes('exited', 32);
+
+        // Assert
+        expect(resumes()).toHaveLength(2);
+        expect(printed()).toEqual([
+          DEAD,
+          'toy-T-001-1 is resumed after a crash, 1 of 2',
+          'toy-T-001-1 is resumed after a crash, 2 of 2',
+          LEFT_TO_ITSELF,
+        ]);
+        expect(vi.getTimerCount()).toBe(1);
+        await finish(ended);
+        expect(kinds()).toContain('done');
+      });
+
+      it('Given a resume that starts a copy, When it answers, Then the copy is stopped and the stop is journaled with its cause', async () => {
+        // Arrange
+        const sut = start;
+        const ended = sut(run);
+        await launched();
+
+        // Act
+        await lookTimes('copied', 10);
+
+        // Assert
+        expect(commands().slice(-2)).toEqual(['--bg', 'stop']);
+        expect(calls(root).at(-1)?.args).toEqual(['stop', 'c0b1c0b1']);
+        expect(journal().slice(-2)).toEqual([
+          expect.objectContaining({ kind: 'resume' }),
+          {
+            kind: 'stop',
+            path: run.project.path,
+            shortId: 'c0b1c0b1',
+            cause: 'copy',
+            at: expect.any(String),
+          },
+        ]);
+        await finish(ended);
+      });
+    });
+
     it('Given a process left by the run, When the item ends, Then it is ended once the session has exited, and journaled', async () => {
       // Arrange
```

**GREEN** (both).

```diff
--- a/src/crash.ts
+++ b/src/crash.ts
@@ -10,5 +10,7 @@
 };
 
-const RESUME_LIMIT = 2;
+// The supervisor of Claude Code may restart a dead session by itself.
+export const GRACE_PERIOD_MS = 90_000;
+export const RESUME_LIMIT = 2;
 
 export const resumesOf = (
--- a/src/silence.ts
+++ b/src/silence.ts
@@ -1,7 +1,19 @@
+import { RESUME_LIMIT, resumesOf } from './crash.ts';
 import { printable } from './printable.ts';
 import { type BackgroundTask, eventsOf } from './recorder.ts';
-import { livenessOf } from './session-host.ts';
+import type { Liveness } from './session-host.ts';
 
-type Session = { readonly name: string; readonly fullId: string };
+type Session = {
+  readonly name: string;
+  readonly path: string;
+  readonly shortId: string;
+  readonly fullId: string;
+};
+
+const deadLine = (home: string, session: Session): string => {
+  const line = `${session.name} is dead, with no status`;
+  if (resumesOf(home, session) < RESUME_LIMIT) return line;
+  return `${line}, after ${RESUME_LIMIT} resumes: claude attach ${session.shortId} opens it, craftory pause --now cuts it`;
+};
 
 // The hooks of a sub-agent carry the session id of its parent, and its own agent id.
@@ -16,10 +28,10 @@
 // Undefined when no sign says more: the absence of a status alone decides nothing.
 export const silenceOf = (
-  claude: string,
+  liveness: Liveness,
   home: string,
-  { name, fullId }: Session,
+  session: Session,
 ): string | undefined => {
-  const liveness = livenessOf(claude, fullId);
-  if (liveness === 'dead') return `${name} is dead, with no status`;
+  const { name, fullId } = session;
+  if (liveness === 'dead') return deadLine(home, session);
   if (liveness === 'unknown')
     return `${name} may be alive or dead: the session listing does not show it`;
--- a/src/start.ts
+++ b/src/start.ts
@@ -2,4 +2,5 @@
 import { readItems } from './backlog.ts';
 import { launchCraft, recordRunId } from './craft.ts';
+import { GRACE_PERIOD_MS, resumeCrashed } from './crash.ts';
 import { fetchDefaultBranch, readFromDefaultBranch } from './default-branch.ts';
 import { delay } from './delay.ts';
@@ -17,5 +18,5 @@
 import { nextItem, recordElection, type Scope } from './scheduler.ts';
 import { type AwaitingMerge, awaitedMerge, standingEvent } from './scope.ts';
-import { pidOf, stopSession } from './session-host.ts';
+import { livenessOf, pidOf, stopSession } from './session-host.ts';
 import { silenceOf } from './silence.ts';
 import {
@@ -55,4 +56,5 @@
 const POLL_INTERVAL_MS = 1000;
 const POLLS_PER_LOOK = 10;
+const LOOK_INTERVAL_MS = POLLS_PER_LOOK * POLL_INTERVAL_MS;
 const MERGE_POLL_INTERVAL_MS = 60_000;
 
@@ -167,10 +169,18 @@
 
 const handedOff = async (run: Start, stateDir: string): Promise<void> => {
+  const { claude, home } = run;
   let told: string | undefined;
+  let deadLooks = 0;
   let open = await silentRunAtNextLook(run, stateDir);
   while (open !== undefined) {
-    const silence = silenceOf(run.claude, run.home, open);
+    const liveness = livenessOf(claude, open.fullId);
+    const silence = silenceOf(liveness, home, open);
     if (silence !== undefined && silence !== told) console.log(silence);
     told = silence;
+    deadLooks = liveness === 'dead' ? deadLooks + 1 : 0;
+    if (deadLooks * LOOK_INTERVAL_MS > GRACE_PERIOD_MS) {
+      resumeCrashed(claude, home, open);
+      deadLooks = 0;
+    }
     open = await silentRunAtNextLook(run, stateDir);
   }
```

**REFACTOR.** None.

### Gate

`npm test`: type check, lint, 410 tests, coverage green.

### Commit

`feat(start): resume a crashed session after the grace period`

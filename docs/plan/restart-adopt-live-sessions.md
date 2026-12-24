# Plan — restart-adopt-live-sessions

> Source: design doc `docs/design/restart-adopt-live-sessions.md` · Rulings `R-149 to R-156`
> The plan is the implementation script AND the knowledge handoff. Part agents start
> with zero context: whatever a part block omits is paid later as agent rediscovery.
> `plan-lint.sh` enforces the schema below — the plan phase cannot close without it.

Two parts, one after the other, in one working tree and one PR. Each ends on a green gate.

```
Part 1  a run that ended while craftory was dead is not built again   half of R2, R-151
Part 2  start waits again on a live run, and the newest start wins    R1, R2, R3, R4
```

Why two: the work touches seven files, and a part holds six at most. Why this order:

- No commit holds adoption without the takeover: two starts would launch the same item twice.
- No commit holds adoption without the rule of Part 1: `start T-001` typed on a live T-001 would pay T-001 twice.
- The takeover alone first would leave a commit where a second start ends the first one, then refuses: nobody waits.

Everything was built in this order in a throwaway copy. Each RED reason and each test count below was seen there.

| After | `npm test` | Tests |
|---|---|---|
| today | passes | 463 |
| Part 1 | passes | 466 |
| Part 2 | passes | 477 |

What differs from the design and its prototype:

- The final src/start.ts is the one of the prototype, except that `start` reads the unsettled run in place of the open
  one, and `adopt` asks `silentRun` (R-156). That last change was not replayed in the throwaway copy: if a count or a
  hunk differs, the rule in "What must hold" decides.
- No function is over 20 lines, no nesting is over 2.
- The stub gets one new mode, not two. `dead` is not needed: the present mode `exited`, given the full id of the
  first session, lists it with no pid and answers a resume with the same id.
- Rows of the edge table with no test in the prototype, tested here: `pause --now` during an adopted wait,
  `start T-002` after T-001 is blocked or halted, a newer start that comes during the listing before a resume.
- Dropped from the prototype: its test of the torn last line (nothing changes there) and its `console.info` lines.
- Not tested, on purpose: `pause` then `start` while the first start lives. It is the takeover, plus a pause that
  `start` already ends today.

Rules, for each part:

- Red test first. Write the tests, see each stated failure, then write the GREEN. A `GUARD` passes already.
- The code below is exact. A `diff` block is the output of git: put it in a file **outside the working tree**,
  then `git apply <file>` from the root. A `ts` block is a whole file.
- Vitest does not check types. The gate runs the type check at the end of the part.
- A kill during the wait is simulated by `vi.clearAllTimers()`: no signal, no child process. The promise of the
  killed start stays pending, and the test does not await it.
- test/signal-guard.ts stays in `setupFiles` of vitest.config.ts. A test never signals a process that it did
  not start. Never start or stop a real `claude` session, never run `craftory.ts` by hand, nor the real `gh`.
- The tests use fake timers. In src, a wait goes through `delay()` of src/delay.ts.
- Each read of the journal filters on the path of the project: all projects share one journal.
- After each call to `claude` or `gh` and each `delay()`, read the run again before a journal line, a stop or a
  launch (docs/lessons/001-read-the-run-again-after-a-wait.md).
- Text that a session wrote goes through `printable()` before it is printed. The new lines print none: a name
  that craftory made, and the name of the project.
- **Never print the output of `ps` with the environment (`axeww`), and never write it to a file.** It holds the
  tokens of the user.
- **Never run mutation testing.** A later phase does it. src/processes.ts does not change.
- At most 20 lines for a function and 2 for a nesting. A comment only says why.
- Titles are Given/When/Then, the body is AAA, the subject is `sut`.
- No backlog, ruling, phase or probe number as a reference in code, comments, test titles or the commit. Ids as
  fixture data (`T-001`) are fine. No suppression comment, no `any`.
- A hook refuses `git diff` and `git show` without a literal `--no-ext-diff`. It also refuses a shell command
  with quoted text that holds brackets or backticks: write such text with the Write tool.
- Stage the files of the part by name. The commit is one line: no body, no trailer, no trace of an AI.
- Do not edit BACKLOG.md or the docs.
- Public surface: **no new export**. Each new symbol is private to src/start.ts. `Start` and `start` keep their
  signatures, so src/cli.ts does not change. There is no surface gate to pay.

Not a failure of the part: `npm test` prints `Error: no project is registered at …`, `Workspace not trusted.`
and `cat: … pull-requests: No such file or directory`. Present tests do that. It takes about a minute.

Helpers in test/, read-only unless a part names them:

- claude.ts: `stubClaude(root, mode, fullId, pid?): string` is the path of a stub. A second call on the same
  root changes the mode and keeps the record. `calls(root)` gives each call with `args`, `cwd` and `env`.
- claude-stub.ts, mode `faithful`: the launch number n is the session `aaaaaaa<n>`, it writes its status at once,
  and it is dead once stopped. The launch of `/craft:run T-001` also elects T-003.
- session.ts: `endTurn(launchArgs, fullId)`, `writeStatus(launchArgs, content)`,
  `writeElection(launchArgs, rationale, prompt)`. gh.ts: `stubGh(root, ...pullRequests)`.
- git.ts: `createAuthor`, `publish`, `remoteIn`, `git`.

## Part 1 — A run that ended while craftory was dead is not built again

### Context

- `src/start.ts`: `carryOut(run: Start): Promise<void>` goes, inlined in `start(run: Start): Promise<void>`,
  which now needs the run that was not settled. `start` keeps its signature.
- `test/claude-stub.ts`: a new mode `working`.
- `test/restart.test.ts`: new. Part 2 extends it.

Used as they are, in src/hand-off.ts: `findLaunched(claude, home, path): Promise<void>`,
`openRun(home, path): Run | undefined` (a session with no `status` nor `blocked` line after it),
`unsettledRun(home, path): Run | undefined` (a run whose end is not all done). In src/start.ts: `endRun`,
`mergeDecided`, `namedItem`, `buildFrom`, `buildNext`.

What must hold:

- `last` is read after `findLaunched`, which can write the missing `session` line, and before `endRun`, which
  settles the run.
- With no item asked and no such run, `last?.item === item` compares undefined with undefined. `named` is then
  undefined, and `buildNext` runs, as before.
- A run closed by `pause --now` is settled by it: `start T-001` after it builds T-001 again, as before.
- A run closed by a `status` line but not settled (a kill while its session exits) counts too: `start T-001`
  finishes its end and does not build T-001 again.
- An open run with no status still throws `an item is building` in this part. Part 2 changes that.

### TDD steps

Red run: `npx vitest run test/restart.test.ts`.

| Entry | Test | Why |
|---|---|---|
| RED | `Given T-001 finished after craftory was killed, When start is asked for T-001, …` | `start` ends the missed run, then builds the item it was asked for: the commands hold `/craft:run T-001` twice |
| RED | `Given craftory killed after T-001 was journaled as done, …` | the same: T-001 is built a second time |
| GUARD | the first one, asked for `no item` | the hand-off already goes on with the elected item |

The mode of the stub:

```diff
diff --git a/test/claude-stub.ts b/test/claude-stub.ts
index 44ba5cb..fefaf68 100644
--- a/test/claude-stub.ts
+++ b/test/claude-stub.ts
@@ -34,6 +34,7 @@ appendFileSync(
 );
 
 // Mode `faithful`: one session for each launch, dead once it is stopped. Each stop exits 0.
+// Mode `working`: the same, but the first session has no status until the test writes it.
 const recorded = (): readonly (readonly string[])[] =>
   readFileSync(record, 'utf8')
     .trimEnd()
@@ -58,6 +59,7 @@ const sessionAt = (launch: readonly string[], index: number): object => ({
 
 const endRunAt = (index: number): void => {
   process.stdout.write(`backgrounded · ${idAt(index)} · ${args[2]}\n`);
+  if (mode === 'working' && index === 0) return;
   endTurn(args, fullIdAt(index));
   if (args.at(-1) === ELECTING_PROMPT)
     writeElection(args, 'It is urgent.\n', '/craft:run T-003\n');
@@ -75,7 +77,7 @@ const faithful = (): void => {
   if (args[0] === '--bg') endRunAt(launches.length - 1);
 };
 
-if (mode === 'faithful') {
+if (mode === 'faithful' || mode === 'working') {
   faithful();
   process.exit(0);
 }
```

The new file test/restart.test.ts:

```ts
import { mkdirSync, mkdtempSync, realpathSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { appendEvent, readJournal, type Transition } from '../src/journal.ts';
import { type Start, start } from '../src/start.ts';
import { calls, stubClaude } from './claude.ts';
import { stubGh } from './gh.ts';
import { createAuthor, git, publish, remoteIn } from './git.ts';
import { endTurn, writeElection, writeStatus } from './session.ts';

const FULL_ID = '92888960-5d0c-4b7e-9f43-0c7a3f1f5b11';
const WORKING_ID = `aaaaaaa1${FULL_ID.slice(8)}`;
const ITEMS = ['T-001', 'T-002', 'T-003'];
const POLL_MS = 1000;
const LOOK_MS = 10 * POLL_MS;
const PULL_REQUEST = 'https://example.test/toy/pull/1';
const FINISHED = `FINISHED ${PULL_REQUEST}\n`;

describe('a restart', () => {
  let root: string;
  let home: string;
  let run: Start;

  const append = (event: Transition) =>
    appendEvent(join(home, 'journal'), event);
  const count = (kind: string) =>
    readJournal(join(home, 'journal')).filter((event) => event.kind === kind)
      .length;
  const commands = () => calls(root).map(({ args }) => args);
  const spent = () =>
    commands()
      .filter(([command]) => command !== 'agents')
      .map((args) => (args[0] === 'stop' ? args.join(' ') : args.at(-1)));
  const pass = (duration: number) => vi.advanceTimersByTimeAsync(duration);
  // While start waits, its next timer is all that is left of it: without it, no code of it runs again.
  const kill = () => vi.clearAllTimers();
  const killedAtWork = async () => {
    void start(run);
    await pass(LOOK_MS + POLL_MS);
    kill();
  };
  const endWork = (status: string) => {
    const launch = commands()[0] ?? [];
    endTurn(launch, WORKING_ID);
    writeElection(launch, 'It is urgent.\n', '/craft:run T-003\n');
    writeStatus(launch, status);
  };
  const follow = (started: Promise<void>) => {
    const seen = { end: 'still waiting' };
    started.then(
      () => {
        seen.end = 'ended';
      },
      (error: Error) => {
        seen.end = error.message;
      },
    );
    return seen;
  };

  beforeEach(() => {
    root = realpathSync(mkdtempSync(join(tmpdir(), 'craftory-test-')));
    home = join(root, 'home');
    mkdirSync(home);
    publish(
      createAuthor(root, 'main'),
      'BACKLOG.md',
      ITEMS.map((id) => `- [ ] **${id}** Item\n  - deps: none\n`).join(''),
    );
    const path = join(root, 'toy');
    git(root, 'clone', remoteIn(root), path);
    vi.useFakeTimers({ toFake: ['Date', 'setTimeout'] });
    vi.spyOn(console, 'log').mockReturnValue();
    run = {
      claude: stubClaude(root, 'working', FULL_ID),
      gh: stubGh(root, { state: 'MERGED', url: PULL_REQUEST }),
      home,
      project: {
        name: 'toy',
        path,
        backlog: 'BACKLOG.md',
        engine: 'craft',
        channel: 'remote-control',
        policy: {},
      },
      item: undefined,
    };
    for (const item of ITEMS)
      append({ kind: 'accept', path, item, origin: 'cli' });
  });

  afterEach(() => {
    vi.useRealTimers();
    vi.restoreAllMocks();
    rmSync(root, { recursive: true, force: true });
  });

  it('Given craftory killed after T-001 was journaled as done, When start is asked for T-001, Then its end is finished and T-001 is not built again', async () => {
    // Arrange
    const sut = start;
    const { path } = run.project;
    await killedAtWork();
    endWork(FINISHED);
    append({
      kind: 'status',
      path,
      status: { kind: 'finished', url: PULL_REQUEST },
    });
    append({ kind: 'done', path, item: 'T-001' });

    // Act
    const closed = follow(sut({ ...run, item: 'T-001' }));
    await pass(LOOK_MS);

    // Assert
    expect(closed.end).toBe('ended');
    expect(spent().slice(0, 3)).toEqual([
      '/craft:run T-001',
      'stop aaaaaaa1',
      '/craft:run T-003',
    ]);
    expect(count('done')).toBe(3);
  });

  it.each(['no item', 'T-001'])(
    'Given T-001 finished after craftory was killed, When start is asked for %s, Then T-001 is not built again and the elected item is next',
    async (asked) => {
      // Arrange
      const sut = start;
      const item = asked === 'no item' ? undefined : asked;
      await killedAtWork();
      endWork(FINISHED);

      // Act
      const restarted = follow(sut({ ...run, item }));
      await pass(LOOK_MS);

      // Assert
      expect(restarted.end).toBe('ended');
      expect(spent()).toEqual([
        '/craft:run T-001',
        'stop aaaaaaa1',
        '/craft:run T-003',
        'stop aaaaaaa2',
        '/craft:run T-002',
        'stop aaaaaaa3',
      ]);
      expect([count('done'), count('election')]).toEqual([3, 1]);
    },
  );
});
```

GREEN:

```diff
diff --git a/src/start.ts b/src/start.ts
index 1962a20..97ca8c9 100644
--- a/src/start.ts
+++ b/src/start.ts
@@ -140,13 +140,6 @@ const endRun = async (start: Start, run: Run | undefined): Promise<void> => {
 const recordEnd = (run: Start): Promise<void> =>
   endRun(run, openRun(run.home, run.project.path));
 
-// What a craftory that was killed left undone.
-const carryOut = async (run: Start): Promise<void> => {
-  const { claude, home, project } = run;
-  await findLaunched(claude, home, project.path);
-  await endRun(run, unsettledRun(home, project.path));
-};
-
 const heldIn = ({ home, project }: Start): ProjectState | undefined =>
   heldState(readJournalSoFar(journalPath(home)), project.path);
 
@@ -297,12 +290,15 @@ const buildNext = (run: Start): Promise<void> => {
 };
 
 export const start = async (run: Start): Promise<void> => {
-  const { path } = run.project;
-  const journal = journalPath(run.home);
-  appendEvent(journal, { kind: 'start', path, origin: 'cli' });
-  await carryOut(run);
+  const { claude, home, project, item } = run;
+  const { path } = project;
+  appendEvent(journalPath(home), { kind: 'start', path, origin: 'cli' });
+  await findLaunched(claude, home, path);
+  const last = unsettledRun(home, path);
+  await endRun(run, last);
   await mergeDecided(run);
-  const item = namedItem(run);
-  if (item !== undefined) return buildFrom(run, item);
+  // The run that ended above is the one asked for: it is not built a second time.
+  const named = last?.item === item ? undefined : namedItem(run);
+  if (named !== undefined) return buildFrom(run, named);
   return buildNext(run);
 };
```

REFACTOR: none.

### Gate

`npx vitest run test/restart.test.ts test/start.test.ts test/hand-off.test.ts test/loop.test.ts && npm run typecheck && npm run lint`

Then the phase gate, `npm test`: 27 files, 466 tests.

### Commit

`feat: never build again an item that ended while craftory was dead`

## Part 2 — Start waits again on a live run, and the newest start takes over

### Context

- `src/start.ts`: the only file of src. New, all private: `Ordered`, `startsOf`, `refuseReplaced`, `adopt`.
  `silentRun`, `silentRunAtNextLook`, `resumeRun`, `handedOff`, `build`, `buildFrom`, `buildNext` and
  `refuseBuilding` take `Ordered` in place of `Start`.
- `test/restart.test.ts`: from Part 1.
- `test/start.test.ts`: four titles that hold the refusal, five cases: `Given an item of toy that is building`
  (two cases), `Given an item accepted while another builds, When it is started`, `Given an election journaled
  while an item builds`, and in `describe('a run nobody waits for')`, `Given it has no status`.
- `test/hand-off.test.ts`: in `describe('a launch with no session line')`, `Given its session at work`, `Given a
  session that is listed late`, `Given another start that writes the session line meanwhile`.
- `test/parallel.test.ts`: `Given two projects that build, When a second start is asked on each`.
- `test/loop.test.ts`: `Given a start that waits for the exit of an ended session`. The test just before it, on
  two starts that wait for one merge, does not change.

```
start line written ─► order = number of start lines of the project
   │
   ├─ open run, no status ─► one printed line, then the wait of any run
   │                          each poll, and before a resume: a newer start line? throw
   ▼
 endRun ─► mergeDecided ─► buildFrom ─► before each launch: a newer start line? throw
```

What must hold:

- `refuseReplaced` comes first in `silentRun`, before the status is read: with a status **and** a newer start,
  the newer one handles the end.
- `resumeRun` calls `silentRun` after the listing, so a start that came during the listing stops the resume.
- `startsOf` filters on the path: a start of another project ends nothing. Guard: the first test of
  test/parallel.test.ts, where two projects start one after the other and both end well.
- `adopt` prints nothing when the status is there already, or when the run is closed. Guard: the test of Part 1, which gets one more line.
- An adopted run that ends blocked, halted or cut is told, and `start` does not throw. This needs no code: only
  `buildFrom` throws, for the item it built.
- The count of dead looks lives in memory and the resumes in the journal, so a restart gives the 90 s again and
  no extra resume. This needs no code.
- `endOf` keeps its throw `an item is building: …, no status in …`: `lookAtMerge` relies on it when another
  start launched an item during a merge wait.
- The printed line is exactly `toy-T-001-1 is already building: start waits for its status`. The error is
  exactly `a newer craftory start took over toy`. There is no new journal event.

Two cycles, one commit. **Do not commit between them**: after the first one, two starts can race.

### TDD steps

**Cycle 1, start waits again.** Red run:
`npx vitest run test/restart.test.ts test/start.test.ts test/hand-off.test.ts`.

RED, 12 tests. Each fails because `endOf` throws `an item is building: …` instead of waiting:

| File | Tests | Seen |
|---|---|---|
| test/restart.test.ts | `Given craftory killed while T-001 works, …`, two cases | `end` is the refusal, not `still waiting` |
| | `Given start is asked for T-002 while T-001 works, …`, three cases | `end` is the refusal, not `ended` |
| | `… When T-001 ends as blocked, …` and `… When the owner pauses the project now, …` | the same |
| | `Given a session resumed once then dead, …` | resumes are 1, 1, 1, 1, not 1, 1, 2, 2 |
| test/start.test.ts | `Given it has no status, …` | 0 timers, not 1: nothing waits |
| test/hand-off.test.ts | the three tests above | the refusal, not `still waiting` |

Vitest also reports two unhandled rejections with the same message: a `void start(…)` that throws. They go with
the GREEN.

```diff
diff --git a/test/hand-off.test.ts b/test/hand-off.test.ts
index 5c31e4d..40e21a8 100644
--- a/test/hand-off.test.ts
+++ b/test/hand-off.test.ts
@@ -300,7 +300,6 @@ describe('a hand-off', () => {
     it('Given its session at work, When start is asked twice, Then its session line is written once and nothing is launched', async () => {
       // Arrange
       const sut = start;
-      const refusal = `an item is building: ${NAME}, no status in ${join(root, 'run-1')}`;
       list(LISTED);
 
       // Act
@@ -308,8 +307,8 @@ describe('a hand-off', () => {
       const second = await toEnd(sut(run));
 
       // Assert
-      expect([first, second]).toEqual([refusal, refusal]);
-      expect(commands()).toEqual(['agents']);
+      expect([first, second]).toEqual(['still waiting', 'still waiting']);
+      expect(new Set(commands())).toEqual(new Set(['agents']));
       expect(journal().filter(({ kind }) => kind === 'session')).toEqual([
         {
           kind: 'session',
@@ -350,7 +349,7 @@ describe('a hand-off', () => {
       const end = await toEnd(started);
 
       // Assert
-      expect(end).toContain(`an item is building: ${NAME}`);
+      expect(end).toBe('still waiting');
       expect(new Set(commands())).toEqual(new Set(['agents']));
       expect(console.log).toHaveBeenCalledWith(
         `${NAME} may have started: looking for it`,
@@ -411,7 +410,7 @@ describe('a hand-off', () => {
       const end = await toEnd(started);
 
       // Assert
-      expect(end).toContain(`an item is building: ${NAME}`);
+      expect(end).toBe('still waiting');
       expect(kinds().filter((kind) => kind === 'session')).toHaveLength(1);
     });
 
diff --git a/test/restart.test.ts b/test/restart.test.ts
index 628903d..9e677b3 100644
--- a/test/restart.test.ts
+++ b/test/restart.test.ts
@@ -3,6 +3,7 @@ import { tmpdir } from 'node:os';
 import { join } from 'node:path';
 import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
 import { appendEvent, readJournal, type Transition } from '../src/journal.ts';
+import { cutRun } from '../src/pause.ts';
 import { type Start, start } from '../src/start.ts';
 import { calls, stubClaude } from './claude.ts';
 import { stubGh } from './gh.ts';
@@ -16,6 +17,9 @@ const POLL_MS = 1000;
 const LOOK_MS = 10 * POLL_MS;
 const PULL_REQUEST = 'https://example.test/toy/pull/1';
 const FINISHED = `FINISHED ${PULL_REQUEST}\n`;
+const ADOPTED = 'toy-T-001-1 is already building: start waits for its status';
+const LEFT_TO_ITSELF =
+  'toy-T-001-1 is dead, with no status, after 2 resumes: claude attach aaaaaaa1 opens it, craftory pause --now cuts it';
 
 describe('a restart', () => {
   let root: string;
@@ -32,6 +36,11 @@ describe('a restart', () => {
     commands()
       .filter(([command]) => command !== 'agents')
       .map((args) => (args[0] === 'stop' ? args.join(' ') : args.at(-1)));
+  const builds = () =>
+    spent().filter((command) => command?.startsWith('/craft:run'));
+  const resumes = () =>
+    commands().filter(([, option]) => option === '--resume').length;
+  const printed = () => vi.mocked(console.log).mock.calls.flat();
   const pass = (duration: number) => vi.advanceTimersByTimeAsync(duration);
   // While start waits, its next timer is all that is left of it: without it, no code of it runs again.
   const kill = () => vi.clearAllTimers();
@@ -110,6 +119,7 @@ describe('a restart', () => {
       await pass(LOOK_MS);
 
       // Assert
+      expect(printed()).not.toContain(ADOPTED);
       expect(restarted.end).toBe('ended');
       expect(spent()).toEqual([
         '/craft:run T-001',
@@ -122,4 +132,130 @@ describe('a restart', () => {
       expect([count('done'), count('election')]).toEqual([3, 1]);
     },
   );
+
+  it.each(['no item', 'T-001'])(
+    'Given craftory killed while T-001 works, When start is asked for %s, Then the live session is left alone, its end is handled once and the elected item is next',
+    async (asked) => {
+      // Arrange
+      const sut = start;
+      const item = asked === 'no item' ? undefined : asked;
+      await killedAtWork();
+
+      // Act
+      const restarted = follow(sut({ ...run, item }));
+      await pass(LOOK_MS);
+      const atWork = { spent: spent(), end: restarted.end };
+      endWork(FINISHED);
+      await pass(LOOK_MS);
+
+      // Assert
+      expect(atWork).toEqual({
+        spent: ['/craft:run T-001'],
+        end: 'still waiting',
+      });
+      expect(printed().filter((line) => line === ADOPTED)).toHaveLength(1);
+      expect(restarted.end).toBe('ended');
+      expect(spent()).toEqual([
+        '/craft:run T-001',
+        'stop aaaaaaa1',
+        '/craft:run T-003',
+        'stop aaaaaaa2',
+        '/craft:run T-002',
+        'stop aaaaaaa3',
+      ]);
+      expect([count('status'), count('done'), count('election')]).toEqual([
+        3, 3, 1,
+      ]);
+    },
+  );
+
+  it.each([
+    {
+      given: 'finished',
+      status: FINISHED,
+      after: ['/craft:run T-002', '/craft:run T-003'],
+    },
+    {
+      given: 'blocked',
+      status: 'BLOCKED build: tests are red\n',
+      after: ['/craft:run T-002'],
+    },
+    { given: 'halted', status: 'DONE\n', after: [] },
+  ])(
+    'Given start is asked for T-002 while T-001 works, When T-001 ends as $given, Then T-002 is built next, unless the project is halted',
+    async ({ status, after }) => {
+      // Arrange
+      const sut = start;
+      await killedAtWork();
+      const restarted = follow(sut({ ...run, item: 'T-002' }));
+      await pass(POLL_MS);
+
+      // Act
+      endWork(status);
+      await pass(LOOK_MS);
+
+      // Assert
+      expect(restarted.end).toBe('ended');
+      expect(builds()).toEqual(['/craft:run T-001', ...after]);
+    },
+  );
+
+  it('Given a start that waits again on T-001, When T-001 ends as blocked, Then start tells it, launches nothing and does not throw', async () => {
+    // Arrange
+    const sut = start;
+    await killedAtWork();
+    const restarted = follow(sut(run));
+    await pass(POLL_MS);
+
+    // Act
+    endWork('BLOCKED build: tests are red\n');
+    await pass(LOOK_MS);
+
+    // Assert
+    expect(restarted.end).toBe('ended');
+    expect(spent()).toEqual(['/craft:run T-001', 'stop aaaaaaa1']);
+    expect(printed().at(-1)).toContain('T-001 is blocked: BLOCKED build');
+  });
+
+  it('Given a start that waits again on T-001, When the owner pauses the project now, Then start tells the pause, launches nothing and does not throw', async () => {
+    // Arrange
+    const sut = start;
+    const { claude, project } = run;
+    await killedAtWork();
+    const restarted = follow(sut(run));
+    await pass(POLL_MS);
+
+    // Act
+    append({ kind: 'pause', path: project.path, origin: 'cli' });
+    await cutRun(claude, home, project);
+    await pass(LOOK_MS);
+
+    // Assert
+    expect(restarted.end).toBe('ended');
+    expect(spent()).toEqual(['/craft:run T-001', 'stop aaaaaaa1']);
+    expect(printed().at(-1)).toContain('toy is paused');
+  });
+
+  it('Given a session resumed once then dead, When craftory is killed inside the grace period and started again, Then the period starts again and the earlier resume counts', async () => {
+    // Arrange
+    const sut = start;
+    void sut(run);
+    await pass(0);
+    stubClaude(root, 'exited', WORKING_ID);
+    await pass(18 * LOOK_MS);
+    kill();
+    const beforeKill = resumes();
+
+    // Act
+    void sut(run);
+    await pass(9 * LOOK_MS);
+    const inGrace = resumes();
+    await pass(LOOK_MS);
+    const afterGrace = resumes();
+    await pass(12 * LOOK_MS);
+
+    // Assert
+    expect([beforeKill, inGrace, afterGrace, resumes()]).toEqual([1, 1, 2, 2]);
+    expect(printed().at(-1)).toBe(LEFT_TO_ITSELF);
+  });
 });
diff --git a/test/start.test.ts b/test/start.test.ts
index 2c80e97..06c293f 100644
--- a/test/start.test.ts
+++ b/test/start.test.ts
@@ -362,14 +362,16 @@ describe('start', () => {
       },
     );
 
-    it('Given it has no status, When another item is started, Then it throws and nothing starts', async () => {
+    it('Given it has no status, When another item is started, Then start waits for it and nothing starts', async () => {
       // Arrange
       const sut = start;
 
-      // Act / Assert
-      await expect(sut(next)).rejects.toThrow(
-        'an item is building: toy-T-001-2',
-      );
+      // Act
+      void sut(next);
+      await nextPoll();
+
+      // Assert
+      expect(vi.getTimerCount()).toBe(1);
       expect(sessions()).toHaveLength(2);
       expect(runs()).toHaveLength(2);
     });
```

GREEN:

```diff
diff --git a/src/start.ts b/src/start.ts
index 97ca8c9..c45a7b5 100644
--- a/src/start.ts
+++ b/src/start.ts
@@ -221,6 +221,12 @@ const handedOff = async (run: Start, stateDir: string): Promise<void> => {
   }
 };
 
+const adopt = async (run: Start, { name, stateDir }: Run): Promise<void> => {
+  if (silentRun(run, stateDir) === undefined) return;
+  console.log(`${name} is already building: start waits for its status`);
+  await handedOff(run, stateDir);
+};
+
 const freshScope = ({ home, project }: Start): Scope => {
   const { path, backlog } = project;
   fetchDefaultBranch(path);
@@ -295,6 +301,7 @@ export const start = async (run: Start): Promise<void> => {
   appendEvent(journalPath(home), { kind: 'start', path, origin: 'cli' });
   await findLaunched(claude, home, path);
   const last = unsettledRun(home, path);
-  await endRun(run, last);
+  if (last !== undefined) await adopt(run, last);
+  await endRun(run, unsettledRun(home, path));
   await mergeDecided(run);
   // The run that ended above is the one asked for: it is not built a second time.
```

Green run: test/restart.test.ts and test/hand-off.test.ts pass. In test/start.test.ts, four cases time out after
30 s each: they await the refusal of a second start, which now waits. Cycle 2 rewrites them. Skip them here with
`npx vitest run test/restart.test.ts test/hand-off.test.ts`.

**Cycle 2, the newest start takes over.** From the GREEN of cycle 1, the older start goes on waiting. Red run,
about two minutes, since five tests wait for their limit of 30 s:
`npx vitest run test/restart.test.ts test/start.test.ts test/loop.test.ts test/parallel.test.ts`.

RED, 9 tests:

| File | Tests | Why it fails |
|---|---|---|
| test/restart.test.ts | `Given two starts that wait on one live session, …` | both are `still waiting`: none ends |
| | `Given a dead session whose grace period is over, …` | the older start is `still waiting`, and goes on to the resume |
| | `Given a start that waits, When its run is cut and another start launches …` | it is `still waiting`, on the item of the other start |
| test/start.test.ts | the three titles on a second start, four cases | time out: the first start never throws |
| test/parallel.test.ts | `Given two projects that build, …` | times out, for the same reason |
| test/loop.test.ts | `Given a start that waits for the exit …` | the message is `an item is building: toy-T-002-2` |

```diff
diff --git a/test/loop.test.ts b/test/loop.test.ts
index 5198419..85360a9 100644
--- a/test/loop.test.ts
+++ b/test/loop.test.ts
@@ -460,14 +460,14 @@ describe('the loop', () => {
     expect(prompts()).toEqual(['/craft:run T-001', '/craft:run T-002']);
   });
 
-  it('Given a start that waits for the exit of an ended session, When another start launches the next item, Then the first one throws that it is building', async () => {
+  it('Given a start that waits for the exit of an ended session, When another start launches the next item, Then the first one throws that a newer one took over', async () => {
     // Arrange
     const sut = start;
     const session = startProcess();
     stubClaude(root, 'ok', fullIdOf(1), session.pid);
     stubGh(root, { state: 'MERGED', url: pullRequest(1) });
     const first = expect(sut(run)).rejects.toThrow(
-      'an item is building: toy-T-002-2',
+      'a newer craftory start took over toy',
     );
     await launched();
     endTurn(launchArgs(1), fullIdOf(1));
diff --git a/test/parallel.test.ts b/test/parallel.test.ts
index 2804a78..de5085d 100644
--- a/test/parallel.test.ts
+++ b/test/parallel.test.ts
@@ -76,6 +76,11 @@ const finish = async (site: Site, state: string): Promise<void> => {
   await vi.advanceTimersByTimeAsync(POLL_MS);
 };
 
+const replacedOn = (name: string) => ({
+  status: 'rejected',
+  reason: new Error(`a newer craftory start took over ${name}`),
+});
+
 describe('several projects in one home', () => {
   let root: string;
   let journal: string;
@@ -147,27 +152,21 @@ describe('several projects in one home', () => {
     expect(ended).toEqual([ENDED, ENDED]);
   });
 
-  it('Given two projects that build, When a second start is asked on each, Then it throws that its own item is building and launches nothing', async () => {
+  it('Given two projects that build, When a second start is asked on each, Then it takes over the start of its own project and launches nothing', async () => {
     // Arrange
     const sut = start;
-    const toyEnd = sut(toy.run);
-    await launched();
-    const ends = Promise.allSettled([toyEnd, sut(other.run)]);
+    const ends = Promise.allSettled([sut(toy.run), sut(other.run)]);
     await launched();
 
-    // Act / Assert
-    await expect(sut({ ...toy.run, item: 'T-002' })).rejects.toThrow(
-      'an item is building: toy-T-001-1',
-    );
-    await expect(sut({ ...other.run, item: 'T-002' })).rejects.toThrow(
-      'an item is building: other-T-001-2',
-    );
+    // Act
+    void sut({ ...toy.run, item: 'T-002' });
+    void sut({ ...other.run, item: 'T-002' });
+    await vi.advanceTimersByTimeAsync(POLL_MS);
+
+    // Assert
+    expect(await ends).toEqual([replacedOn('toy'), replacedOn('other')]);
     expect(prompts(toy)).toEqual(['/craft:run T-001']);
     expect(prompts(other)).toEqual(['/craft:run T-001']);
-
-    await finish(toy, 'MERGED');
-    await finish(other, 'MERGED');
-    expect(await ends).toEqual([ENDED, ENDED]);
   });
 
   it('Given a project that waits for a merge, When another project ends an item and launches its next one, Then the wait goes on until the pull request is merged', async () => {
diff --git a/test/restart.test.ts b/test/restart.test.ts
index 9e677b3..69fcd54 100644
--- a/test/restart.test.ts
+++ b/test/restart.test.ts
@@ -1,4 +1,11 @@
-import { mkdirSync, mkdtempSync, realpathSync, rmSync } from 'node:fs';
+import {
+  mkdirSync,
+  mkdtempSync,
+  readFileSync,
+  realpathSync,
+  rmSync,
+  writeFileSync,
+} from 'node:fs';
 import { tmpdir } from 'node:os';
 import { join } from 'node:path';
 import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
@@ -18,6 +25,7 @@ const LOOK_MS = 10 * POLL_MS;
 const PULL_REQUEST = 'https://example.test/toy/pull/1';
 const FINISHED = `FINISHED ${PULL_REQUEST}\n`;
 const ADOPTED = 'toy-T-001-1 is already building: start waits for its status';
+const TOOK_OVER = 'a newer craftory start took over toy';
 const LEFT_TO_ITSELF =
   'toy-T-001-1 is dead, with no status, after 2 resumes: claude attach aaaaaaa1 opens it, craftory pause --now cuts it';
 
@@ -55,6 +63,21 @@ describe('a restart', () => {
     writeElection(launch, 'It is urgent.\n', '/craft:run T-003\n');
     writeStatus(launch, status);
   };
+  // The line of a newer start comes while `claude` lists its sessions.
+  const startDuringListing = () => {
+    const line = JSON.stringify({
+      kind: 'start',
+      path: run.project.path,
+      origin: 'cli',
+      at: new Date().toISOString(),
+    });
+    const write = `[ "$1" = agents ] && echo '${line}' >> '${join(home, 'journal')}'`;
+    const stub = readFileSync(run.claude, 'utf8');
+    writeFileSync(
+      run.claude,
+      stub.replace('exec', () => `${write}\nexec`),
+    );
+  };
   const follow = (started: Promise<void>) => {
     const seen = { end: 'still waiting' };
     started.then(
@@ -258,4 +281,80 @@ describe('a restart', () => {
     expect([beforeKill, inGrace, afterGrace, resumes()]).toEqual([1, 1, 2, 2]);
     expect(printed().at(-1)).toBe(LEFT_TO_ITSELF);
   });
+
+  it('Given two starts that wait on one live session, When it ends, Then the older one has ended, and the newer one handles that end once and goes on', async () => {
+    // Arrange
+    const sut = start;
+    const older = follow(sut(run));
+    await pass(0);
+
+    // Act
+    const newer = follow(sut(run));
+    await pass(POLL_MS);
+    const atWork = [older.end, newer.end];
+    endWork(FINISHED);
+    await pass(LOOK_MS);
+
+    // Assert
+    expect(atWork).toEqual([TOOK_OVER, 'still waiting']);
+    expect(newer.end).toBe('ended');
+    expect(builds()).toEqual([
+      '/craft:run T-001',
+      '/craft:run T-003',
+      '/craft:run T-002',
+    ]);
+    expect([count('status'), count('done'), count('election')]).toEqual([
+      3, 3, 1,
+    ]);
+  });
+
+  it('Given a dead session whose grace period is over, When a newer start comes during the listing, Then the older start does not resume it', async () => {
+    // Arrange
+    const sut = start;
+    const older = follow(sut(run));
+    await pass(0);
+    stubClaude(root, 'exited', WORKING_ID);
+    await pass(9 * LOOK_MS);
+    startDuringListing();
+
+    // Act
+    await pass(LOOK_MS);
+
+    // Assert
+    expect(older.end).toBe(TOOK_OVER);
+    expect(resumes()).toBe(0);
+  });
+
+  it('Given a start that waits, When its run is cut and another start launches the next item before its next poll, Then it does not wait on that item', async () => {
+    // Arrange
+    const sut = start;
+    const { path } = run.project;
+    const older = follow(sut(run));
+    await pass(0);
+
+    // Act
+    append({ kind: 'blocked', path, item: 'T-001', reason: 'cut' });
+    append({ kind: 'start', path, origin: 'cli' });
+    append({
+      kind: 'launch',
+      path,
+      item: 'T-002',
+      name: 'toy-T-002-2',
+      prompt: '/craft:run T-002',
+      flags: [],
+      approvals: {},
+      stateDir: join(root, 'run-2'),
+    });
+    append({
+      kind: 'session',
+      path,
+      name: 'toy-T-002-2',
+      shortId: 'aaaaaaa2',
+      fullId: `aaaaaaa2${FULL_ID.slice(8)}`,
+    });
+    await pass(POLL_MS);
+
+    // Assert
+    expect(older.end).toBe(TOOK_OVER);
+  });
 });
diff --git a/test/start.test.ts b/test/start.test.ts
index 06c293f..8e4c371 100644
--- a/test/start.test.ts
+++ b/test/start.test.ts
@@ -41,6 +41,7 @@ const LOOK_MS = 10 * POLL_MS;
 const UNSEEN =
   'toy-T-001-1 may be alive or dead: the session listing does not show it';
 const DEAD = 'toy-T-001-1 is dead, with no status';
+const TOOK_OVER = 'a newer craftory start took over toy';
 const LEFT_TO_ITSELF =
   'toy-T-001-1 is dead, with no status, after 2 resumes: claude attach 92888960 opens it, craftory pause --now cuts it';
 
@@ -168,11 +169,11 @@ describe('start', () => {
   });
 
   it.each(['toy', 'other'])(
-    'Given an item of toy that is building, When a second start is asked on the same path under the name %s, Then it throws and nothing starts',
+    'Given an item of toy that is building, When a second start is asked on the same path under the name %s, Then the first one throws, the second one waits and nothing starts',
     async (name) => {
       // Arrange
       const sut = start;
-      const ended = sut(run);
+      const replaced = expect(sut(run)).rejects.toThrow(TOOK_OVER);
       await launched();
       const second = {
         ...run,
@@ -180,18 +181,16 @@ describe('start', () => {
         item: 'T-002',
       };
 
-      // Act / Assert
-      await expect(sut(second)).rejects.toThrow(
-        `an item is building: toy-T-001-1, no status in ${join(root, 'home-runs', runs()[0] ?? '')}`,
-      );
+      // Act
+      void sut(second);
+      await nextPoll();
+      await replaced;
+
+      // Assert
+      expect(vi.getTimerCount()).toBe(1);
       expect(calls(root)).toHaveLength(2);
       expect(kinds()).toEqual(['start', 'launch', 'session', 'start']);
       expect(runs()).toHaveLength(1);
-
-      endTurn(launchArgs(), FULL_ID);
-      writeStatus(launchArgs(), `FINISHED ${URL}\n`);
-      await nextPoll();
-      await ended;
     },
   );
 
@@ -223,24 +222,21 @@ describe('start', () => {
     ]);
   });
 
-  it('Given an item accepted while another builds, When it is started, Then it throws and nothing starts', async () => {
+  it('Given an item accepted while another builds, When it is started, Then the first start throws and nothing starts', async () => {
     // Arrange
     const sut = start;
-    const ended = sut(run);
+    const replaced = expect(sut(run)).rejects.toThrow(TOOK_OVER);
     await launched();
     acceptAnother();
 
-    // Act / Assert
-    await expect(sut({ ...run, item: 'T-002' })).rejects.toThrow(
-      'an item is building: toy-T-001-1',
-    );
+    // Act
+    void sut({ ...run, item: 'T-002' });
+    await nextPoll();
+    await replaced;
+
+    // Assert
     expect(kinds()).toEqual(['start', 'launch', 'session', 'accept', 'start']);
     expect(runs()).toHaveLength(1);
-
-    endTurn(launchArgs(), FULL_ID);
-    writeStatus(launchArgs(), `FINISHED ${URL}\n`);
-    await nextPoll();
-    await ended;
   });
 
   it('Given a run that ended, When another item is started, Then it is launched', async () => {
@@ -270,17 +266,19 @@ describe('start', () => {
     expect(sessions()).toHaveLength(2);
   });
 
-  it('Given an election journaled while an item builds, When another item is started, Then it throws and nothing starts', async () => {
+  it('Given an election journaled while an item builds, When another item is started, Then the first start throws and nothing starts', async () => {
     // Arrange
     const sut = start;
-    const ended = sut(run);
+    const replaced = expect(sut(run)).rejects.toThrow(TOOK_OVER);
     await launched();
     elect();
 
-    // Act / Assert
-    await expect(sut({ ...run, item: 'T-002' })).rejects.toThrow(
-      'an item is building: toy-T-001-1',
-    );
+    // Act
+    void sut({ ...run, item: 'T-002' });
+    await nextPoll();
+    await replaced;
+
+    // Assert
     expect(kinds()).toEqual([
       'start',
       'launch',
@@ -289,11 +287,6 @@ describe('start', () => {
       'start',
     ]);
     expect(runs()).toHaveLength(1);
-
-    endTurn(launchArgs(), FULL_ID);
-    writeStatus(launchArgs(), `FINISHED ${URL}\n`);
-    await nextPoll();
-    await ended;
   });
 
   describe('a run nobody waits for', () => {
```

GREEN:

```diff
diff --git a/src/start.ts b/src/start.ts
index c45a7b5..197bfaf 100644
--- a/src/start.ts
+++ b/src/start.ts
@@ -46,6 +46,9 @@ export type Start = {
   readonly item: string | undefined;
 };
 
+// The number of starts of the project, this one included.
+type Ordered = Start & { readonly order: number };
+
 type Delivery = {
   readonly path: string;
   readonly item: string;
@@ -175,14 +178,26 @@ const newStateDir = (home: string): string => {
   return createStateDir(runs);
 };
 
-const silentRun = (
-  { home, project }: Start,
-  stateDir: string,
-): Run | undefined =>
-  holdsStatus(stateDir) ? undefined : openRun(home, project.path);
+const startsOf = ({ home, project }: Start): number =>
+  readJournalSoFar(journalPath(home)).filter(
+    (event) => event.kind === 'start' && event.path === project.path,
+  ).length;
+
+// Two starts that end the same run would launch the next item at the same time.
+const refuseReplaced = (run: Ordered): void => {
+  if (startsOf(run) > run.order)
+    throw new Error(`a newer craftory start took over ${run.project.name}`);
+};
+
+const silentRun = (run: Ordered, stateDir: string): Run | undefined => {
+  refuseReplaced(run);
+  return holdsStatus(stateDir)
+    ? undefined
+    : openRun(run.home, run.project.path);
+};
 
 const silentRunAtNextLook = async (
-  run: Start,
+  run: Ordered,
   stateDir: string,
 ): Promise<Run | undefined> => {
   let open = silentRun(run, stateDir);
@@ -194,7 +209,7 @@ const silentRunAtNextLook = async (
 };
 
 // `craftory pause --now` may cut the run while `claude` answers, before or during the resume.
-const resumeRun = (run: Start, crashed: Run): void => {
+const resumeRun = (run: Ordered, crashed: Run): void => {
   const { claude, home } = run;
   if (silentRun(run, crashed.stateDir) === undefined) return;
   resumeCrashed(claude, home, crashed);
@@ -202,7 +217,7 @@ const resumeRun = (run: Start, crashed: Run): void => {
     stopSession(claude, home, crashed, 'pause');
 };
 
-const handedOff = async (run: Start, stateDir: string): Promise<void> => {
+const handedOff = async (run: Ordered, stateDir: string): Promise<void> => {
   const { claude, home } = run;
   let told: string | undefined;
   let deadLooks = 0;
@@ -221,7 +236,7 @@ const handedOff = async (run: Start, stateDir: string): Promise<void> => {
   }
 };
 
-const adopt = async (run: Start, { name, stateDir }: Run): Promise<void> => {
+const adopt = async (run: Ordered, { name, stateDir }: Run): Promise<void> => {
   if (silentRun(run, stateDir) === undefined) return;
   console.log(`${name} is already building: start waits for its status`);
   await handedOff(run, stateDir);
@@ -252,14 +267,16 @@ const namedItem = (run: Start): string | undefined =>
   heldIn(run) === undefined ? run.item : undefined;
 
 // Another start may have launched an item while this one waited for a session to exit.
-const refuseBuilding = ({ home, project }: Start): void => {
+const refuseBuilding = (run: Ordered): void => {
+  refuseReplaced(run);
+  const { home, project } = run;
   const building = unsettledHandOff(home, project.path);
   if (building !== undefined)
     throw new Error(`an item is building: ${building.name}`);
 };
 
 const build = async (
-  run: Start,
+  run: Ordered,
   item: string,
   stateDir: string,
 ): Promise<void> => {
@@ -269,7 +286,7 @@ const build = async (
   await mergeDecided(run);
 };
 
-const buildFrom = async (run: Start, first?: string): Promise<void> => {
+const buildFrom = async (run: Ordered, first?: string): Promise<void> => {
   let item = first;
   while (item !== undefined) {
     refuseBuilding(run);
@@ -286,7 +303,7 @@ const buildFrom = async (run: Start, first?: string): Promise<void> => {
   }
 };
 
-const buildNext = (run: Start): Promise<void> => {
+const buildNext = (run: Ordered): Promise<void> => {
   const scope = freshScope(run);
   const last = lastHandOff(run.home, scope.path);
   const election = last && readElection(last.stateDir);
@@ -295,10 +312,11 @@ const buildNext = (run: Start): Promise<void> => {
   return buildFrom(run, itemToBuild(scope, last && promptAfter(last)));
 };
 
-export const start = async (run: Start): Promise<void> => {
-  const { claude, home, project, item } = run;
+export const start = async (asked: Start): Promise<void> => {
+  const { claude, home, project, item } = asked;
   const { path } = project;
   appendEvent(journalPath(home), { kind: 'start', path, origin: 'cli' });
+  const run = { ...asked, order: startsOf(asked) };
   await findLaunched(claude, home, path);
   const last = unsettledRun(home, path);
   if (last !== undefined) await adopt(run, last);
```

REFACTOR: none.

Checked: without `refuseReplaced` in `refuseBuilding`, the test of test/loop.test.ts fails.

### Gate

`npx vitest run test/restart.test.ts test/start.test.ts test/hand-off.test.ts test/loop.test.ts test/parallel.test.ts && npm run typecheck && npm run lint`

Then the phase gate, `npm test`: 27 files, 477 tests.

### Commit

`feat: wait again on the live session after a restart`

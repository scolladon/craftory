# Plan — machine-stays-awake

> Source: design doc `docs/design/machine-stays-awake.md` · Rulings `R-402 to R-406`
> The plan is the implementation script AND the knowledge handoff. Part agents start
> with zero context: whatever a part block omits is paid later as agent rediscovery.
> `plan-lint.sh` enforces the schema below — the plan phase cannot close without it.

Four parts, one after the other, in one working tree and one PR.

```
 Part 1  the adapter: hold and release the system command            R1 R3 (the command) R6
 Part 2  the setting: its module and its field in the record         R5 (what is refused, the default)
 Part 3  policy and init set it, the journal and the PRD hold it     R5
 Part 4  start holds the machine, and lets it go                     R1 R2 R3 R4 R6

 keep-awake=never ─► projects.json ─► next start ─► handedOff: hold() ─► caffeinate -i -w <pid>
      Part 3            Part 2                      lookAtMerge, end: release()      Part 1
                                                          Part 4
```

Why four and not three: the change touches 23 files, src/cli.ts twice, and a part holds 6 at most. Each part below holds 6.

The new field `caffeinate` of `Start` is required, so 9 test files must pass one before the type check of Part 4 can be green. With the
source files, that is over the limit. So Part 1 exports a constant from test/caffeinate.ts, and each scene spreads it:

```ts
export const NO_HOLD = { caffeinate: '/usr/bin/true' } as const;
run = { ...NO_HOLD, claude: …, gh: … };
```

TypeScript refuses an unknown key that is written in an object, and lets one through that comes from a spread. So a scene can take the line before the
field exists, and the field is required from its first commit.

| Part | Scenes that take the line |
|---|---|
| 1 | test/hand-off.test.ts, test/loop.test.ts, test/parallel.test.ts |
| 2 | test/pause.test.ts, test/restart.test.ts, test/retry.test.ts |
| 3 | test/cli.test.ts, which changes there anyway |
| 4 | test/scene.ts, test/start.test.ts |

That is also why the command line comes before `start`: test/cli.test.ts then needs one part, not two. Between Parts 3 and 4, the setting can be
typed and nothing obeys it. Both land in the same PR.

All four were built in this order in a throwaway copy, from the diffs below. Each red was seen there. The type check and the lint
passed after each part, and the whole suite passed at the end: 3,088 tests, against 3,049 before. Eight mutants were set by hand in
src/caffeinate.ts and src/start.ts: the new tests killed them all. Stryker was not run.

Read down to the end of this head, then your own part only: `grep -n '^## Part'` on this file gives its lines.

Rules, for each part:

- Red test first. Apply the RED diff, run the test files it names, compare with the stated failures. Then apply the GREEN diff.
- Each diff has a name, in the comment above it. Take it out with the command below, and do not retype it.
- When a diff does not apply, stop and report it. Do not adapt it by guess.
- Vitest does not check types: the gate does. Between a RED and its GREEN, the type check may fail.
- Give each gate, and each run of test/cli.test.ts (110 to 210 s) or of test/awake.test.ts while it is red (about 150 s), a timeout of 10 minutes.
- Functions of 20 lines at most, nesting at most 2, no boolean parameter, named constants, immutable values, no `any`, no type escape, no suppression comment, no swallowed error.
- A comment only says why. Titles are Given/When/Then, the body is `// Arrange`, `// Act`, `// Assert`, the subject is `sut`.
- `src` stays flat, one file per concept.
- Tests run on the stubs, in a temp home. Never start a live session, and never touch the real home or a sibling checkout.
- Never touch src/processes.ts.
- Run the gate of the part, not `npm test` nor the mutation tests: the session runs them after the last part. The gate has no `--coverage`, so the threshold of 80 % in vitest.config.ts does not apply to it.
- No backlog, ruling, requirement or phase number in code, comments, titles or the commit. An id such as T-001 as test data is fine.
- A `git diff` or a `git show` needs `--no-ext-diff` right after its verb.
- Stage the files of the part by name. The commit is one line: no body, no trailer. Do not edit BACKLOG.md, the lessons or the rulings. docs/PRD.md changes in Part 3 only, by its diff.

```sh
# the diff named 1-red, into a file outside the working tree, then applied from the root
name=1-red; out="$(mktemp -d)/$name.diff"
awk -v m="<!-- diff $name -->" '$0==m{f=1;next} f&&/^```$/{exit} f&&!/^```diff$/' docs/plan/machine-stays-awake.md > "$out"
git apply "$out"
```

Public surface: the package is private, with no barrel, API report or README. Every new export is **internal**. What the owner types is public: the
entry `keep-awake=always|never` of `policy` and of `init --policy`. Its surfaces are the usage in src/cli.ts, the refusal of an unknown entry in
src/approvals.ts and SUP-3 in docs/PRD.md, all three in Part 3.

Where the build differs from the design:

- **The tests of the adapter** are in test/caffeinate.test.ts, as src/caffeinate.ts lands alone. test/awake.test.ts holds those of `start`.
- **The stub** also ends when its record is gone. Some tests leave a `start` that waits for ever: the stub would then live as long as the tests.
- **`until`** gives up after 20 s of real time, under the 30 s of a test, and names what it waited for.
- **The scenes** take `...NO_HOLD`, for the reason above, in place of the literal.

Where each clause is proven:

| Clause | Test |
|---|---|
| Runs while a session works | Part 4, "Given a session at work, When start waits for its status" |
| Runs while an ask is pending | Part 4, "Given a session that waits for the owner" |
| Ended when `start` waits for a merge, held again for the cleanup | Part 4, "Given a session that has ended" |
| No gap between two items | Part 4, "Given three items whose pull requests are merged" |
| Ends when `start` ends, throws, or is killed | Part 4, "Given three items", "When start throws", "When craftory is killed" |
| Never run with the setting off | Part 4, "Given a project that does not keep the machine awake" |
| A command that cannot run is told, and the build goes on | Part 4, "Given a command that does not exist"; Part 1, the line itself |
| The order: set, kept, changed, journaled, printed, at `init`, refused | Part 3, test/cli.test.ts |
| What is refused, and what a bad record gives | Part 2, test/keep-awake.test.ts |

## Part 1 — Hold and release the system command

### Context

- `src/caffeinate.ts`, new: the one file that knows the arguments of the command. Exports `Awake` and `awakeBy`, both internal. Part 4 is the first caller.
- `test/caffeinate.ts`, new: the stub and its readers, for this part and for Parts 3 and 4.
- `test/caffeinate.test.ts`, new: the tests of `awakeBy`.
- `test/hand-off.test.ts` (line 206), `test/loop.test.ts` (line 159), `test/parallel.test.ts` (line 44): `...NO_HOLD,` at the top of the `run` they build. Nothing else changes there.

```ts
// the source
export type Awake = { readonly hold: () => void; readonly release: () => void };
export const awakeBy = (caffeinate: string): Awake;
// the helper of the tests
export type Held = { readonly pid: number; readonly args: string };
export const stubCaffeinate = (root: string): string;              // writes the stub in root, gives its path
export const caffeinated = (root: string): readonly Held[];        // each call, the ended ones included
export const running = (root: string): readonly Held[];            // those whose process lives
export const until = (isSo: () => boolean): Promise<void>;         // waits in real time, moves no fake clock
```

- The command is `caffeinate -i -w <pid of craftory>`: `-i` prevents the idle sleep, `-w` makes it end when that process does, whatever ends it. Add no other flag, and no signal handler.
- A `hold` while it is held does nothing. A `hold` after a `release` starts a new command.
- A command that cannot start does not throw. Node gives a child with no `pid`, then an `error` event. The line is `the machine may sleep: <message>`, through `printable(text: string): string` of src/printable.ts.
- **The trap.** `child.kill()` on a child that failed to start sends `SIGTERM` to the process group of the parent. The test of that case runs in a child process with `detached: true`, never in the test process. Never take the check of the `pid` out of `release` to see a test fail: with it gone, a `release` right after a failed `hold` in the process of the tests ends the whole run.
- test/signal-guard.ts replaces `process.kill` in the tests: it lets the signal 0 through, which `running` uses, and refuses the others. `child.kill()` does not go through it.
- `spawn` answers before the stub has written its line: a test waits with `until`, never with `vi.waitFor`, which moves the fake clock. docs/lessons/006-a-stub-answers-before-the-real-cli.md has the reason.
- For the mutation run that comes later: the detached child runs the plain source, so a mutant that only this case would kill is listed as alive. `child !== undefined` in place of `child?.pid !== undefined` was set by hand: the last test fails with `[null, 'SIGTERM']`.

### TDD steps

**1. RED** — `1-red`: the helper, the five tests, the line of the three scenes. Run test/caffeinate.test.ts.

| Test | Why it fails |
|---|---|
| The five of test/caffeinate.test.ts | src/caffeinate.ts does not exist: `Cannot find module '../src/caffeinate.ts'`, and vitest reports one failed file with no test |

<!-- diff 1-red -->
```diff
diff --git a/test/caffeinate.test.ts b/test/caffeinate.test.ts
new file mode 100644
index 0000000..f6485c3
--- /dev/null
+++ b/test/caffeinate.test.ts
@@ -0,0 +1,104 @@
+import { spawn } from 'node:child_process';
+import { once } from 'node:events';
+import { mkdtempSync, realpathSync, rmSync } from 'node:fs';
+import { tmpdir } from 'node:os';
+import { join } from 'node:path';
+import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
+import { awakeBy } from '../src/caffeinate.ts';
+import { caffeinated, running, stubCaffeinate, until } from './caffeinate.ts';
+
+const ADAPTER = new URL('../src/caffeinate.ts', import.meta.url).href;
+const ABSENT = '/absent/caffeinate';
+const ARGUMENTS = `-i -w ${process.pid}`;
+
+describe('awakeBy', () => {
+  let root: string;
+  let print: ReturnType<typeof vi.spyOn>;
+
+  beforeEach(() => {
+    root = realpathSync(mkdtempSync(join(tmpdir(), 'craftory-test-')));
+    print = vi.spyOn(console, 'log').mockReturnValue(undefined);
+  });
+
+  afterEach(() => {
+    vi.restoreAllMocks();
+    rmSync(root, { recursive: true, force: true });
+  });
+
+  it('Given a machine that is not held, When it is held twice, Then one command runs, against the idle sleep and for as long as this process', async () => {
+    // Arrange
+    const sut = awakeBy(stubCaffeinate(root));
+
+    // Act
+    sut.hold();
+    await until(() => running(root).length > 0);
+    sut.hold();
+
+    // Assert
+    sut.release();
+    await until(() => running(root).length === 0);
+    expect(caffeinated(root).map(({ args }) => args)).toEqual([ARGUMENTS]);
+    expect(print).not.toHaveBeenCalled();
+  });
+
+  it('Given a machine that was held then released, When it is held again, Then a second command runs, alone', async () => {
+    // Arrange
+    const sut = awakeBy(stubCaffeinate(root));
+    sut.hold();
+    await until(() => running(root).length === 1);
+    sut.release();
+    await until(() => running(root).length === 0);
+
+    // Act
+    sut.hold();
+
+    // Assert
+    await until(() => caffeinated(root).length === 2);
+    expect(running(root)).toEqual(caffeinated(root).slice(1));
+    sut.release();
+    await until(() => running(root).length === 0);
+  });
+
+  it('Given a machine that is not held, When it is released, Then nothing is run and it does not throw', () => {
+    // Arrange
+    const sut = awakeBy(stubCaffeinate(root));
+
+    // Act / Assert
+    expect(() => sut.release()).not.toThrow();
+    expect(caffeinated(root)).toEqual([]);
+  });
+
+  it('Given a command that does not exist, When the machine is held, Then one line says why it may sleep, with no control character', async () => {
+    // Arrange
+    const sut = awakeBy(`${ABSENT}\u001b[2J`);
+
+    // Act
+    sut.hold();
+
+    // Assert
+    await until(() => print.mock.calls.length > 0);
+    expect(print.mock.calls).toEqual([
+      [`the machine may sleep: spawn ${ABSENT} [2J ENOENT`],
+    ]);
+  });
+
+  // In a process group of its own: a signal sent by mistake would end the whole run of the tests.
+  it('Given a command that does not exist, When the machine is held then released at once, Then craftory is not signalled', async () => {
+    // Arrange
+    const sut = `import { awakeBy } from '${ADAPTER}';
+      const awake = awakeBy('${ABSENT}');
+      awake.hold();
+      awake.release();`;
+    const options = ['--input-type=module', '--eval', sut];
+
+    // Act
+    const child = spawn(process.execPath, options, {
+      detached: true,
+      stdio: 'ignore',
+    });
+    const end = await once(child, 'exit');
+
+    // Assert
+    expect(end).toEqual([0, null]);
+  });
+});
diff --git a/test/caffeinate.ts b/test/caffeinate.ts
new file mode 100644
index 0000000..f7df90f
--- /dev/null
+++ b/test/caffeinate.ts
@@ -0,0 +1,58 @@
+import { existsSync, readFileSync, writeFileSync } from 'node:fs';
+import { join } from 'node:path';
+import { setImmediate } from 'node:timers/promises';
+
+const RECORD_FILE = 'caffeinate-calls';
+const LIMIT_MS = 20_000;
+
+export type Held = { readonly pid: number; readonly args: string };
+
+// For a scene that does not look at the command: it ends at once and leaves no process behind.
+export const NO_HOLD = { caffeinate: '/usr/bin/true' } as const;
+
+// As the real one, it ends with the process that -w names. It also ends with the scene, whose start may never end.
+export const stubCaffeinate = (root: string): string => {
+  const caffeinate = join(root, 'caffeinate');
+  const record = join(root, RECORD_FILE);
+  writeFileSync(
+    caffeinate,
+    `#!/bin/sh\necho "$$ $*" >> '${record}'\nwhile [ -e '${record}' ] && kill -0 "$3" 2>/dev/null; do sleep 0.1; done\n`,
+    { mode: 0o755 },
+  );
+  return caffeinate;
+};
+
+// The commands that ran, the ended ones included.
+export const caffeinated = (root: string): readonly Held[] => {
+  const record = join(root, RECORD_FILE);
+  if (!existsSync(record)) return [];
+  return readFileSync(record, 'utf8')
+    .split('\n')
+    .slice(0, -1)
+    .map((line) => {
+      const [pid = '', ...args] = line.split(' ');
+      return { pid: Number(pid), args: args.join(' ') };
+    });
+};
+
+const isRunning = ({ pid }: Held): boolean => {
+  try {
+    return process.kill(pid, 0);
+  } catch (error) {
+    if (error instanceof Error && 'code' in error && error.code === 'ESRCH')
+      return false;
+    throw error;
+  }
+};
+
+export const running = (root: string): readonly Held[] =>
+  caffeinated(root).filter(isRunning);
+
+// A process starts and ends in real time: the clock of the test must not move for it.
+export const until = async (isSo: () => boolean): Promise<void> => {
+  const limit = performance.now() + LIMIT_MS;
+  while (!isSo()) {
+    if (performance.now() > limit) throw new Error(`never so: ${isSo}`);
+    await setImmediate();
+  }
+};
diff --git a/test/hand-off.test.ts b/test/hand-off.test.ts
index d0b9e6b..f092882 100644
--- a/test/hand-off.test.ts
+++ b/test/hand-off.test.ts
@@ -15,6 +15,7 @@ import { appendEvent, readJournal, type Transition } from '../src/journal.ts';
 import { cutRun } from '../src/pause.ts';
 import { recordEvent } from '../src/recorder.ts';
 import { type Start, start } from '../src/start.ts';
+import { NO_HOLD } from './caffeinate.ts';
 import { calls, keepCheck, stubClaude } from './claude.ts';
 import { stubGh } from './gh.ts';
 import { createAuthor, git, publish, remoteIn } from './git.ts';
@@ -204,6 +205,7 @@ describe('a hand-off', () => {
     vi.useFakeTimers({ toFake: ['Date', 'setTimeout'] });
     vi.spyOn(console, 'log').mockReturnValue();
     run = {
+      ...NO_HOLD,
       claude: stubClaude(root, 'faithful', FULL_ID),
       gh: stubGh(root, {
         state: 'MERGED',
diff --git a/test/loop.test.ts b/test/loop.test.ts
index 214fe12..1ca83bd 100644
--- a/test/loop.test.ts
+++ b/test/loop.test.ts
@@ -12,6 +12,7 @@ import { appendEvent, readJournal } from '../src/journal.ts';
 import { cutRun } from '../src/pause.ts';
 import type { Project } from '../src/registry.ts';
 import { type Start, start } from '../src/start.ts';
+import { NO_HOLD } from './caffeinate.ts';
 import { calls, keepCheck, stubClaude } from './claude.ts';
 import { breakGh, ghCalls, stubGh } from './gh.ts';
 import { createAuthor, git, publish, remoteIn } from './git.ts';
@@ -157,6 +158,7 @@ describe('the loop', () => {
     vi.useFakeTimers({ toFake: ['Date', 'setTimeout'] });
     vi.spyOn(console, 'log').mockReturnValue();
     run = {
+      ...NO_HOLD,
       claude: answerAs(1),
       gh: stubGh(root),
       home,
diff --git a/test/parallel.test.ts b/test/parallel.test.ts
index 0fb250b..200db76 100644
--- a/test/parallel.test.ts
+++ b/test/parallel.test.ts
@@ -11,6 +11,7 @@ import { join } from 'node:path';
 import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
 import { appendEvent, readJournal } from '../src/journal.ts';
 import { type Start, start } from '../src/start.ts';
+import { NO_HOLD } from './caffeinate.ts';
 import { calls, keepCheck, stubClaude } from './claude.ts';
 import { stubGh } from './gh.ts';
 import { createAuthor, git, publish, remoteIn } from './git.ts';
@@ -42,6 +43,7 @@ const createSite = (parent: string, name: string, fullId: string): Site => {
     fullId,
     pullRequest: `https://example.test/${name}/pull/1`,
     run: {
+      ...NO_HOLD,
       claude: stubClaude(root, 'ok', fullId),
       gh: stubGh(root),
       home: join(parent, 'home'),
```

**2. GREEN** — `1-green`. The 5 tests pass.

<!-- diff 1-green -->
```diff
diff --git a/src/caffeinate.ts b/src/caffeinate.ts
new file mode 100644
index 0000000..c8ca579
--- /dev/null
+++ b/src/caffeinate.ts
@@ -0,0 +1,29 @@
+import { type ChildProcess, spawn } from 'node:child_process';
+import { printable } from './printable.ts';
+
+export type Awake = {
+  readonly hold: () => void;
+  readonly release: () => void;
+};
+
+// The command ends by itself when craftory does, whatever ends it.
+const started = (caffeinate: string): ChildProcess =>
+  spawn(caffeinate, ['-i', '-w', String(process.pid)], {
+    stdio: 'ignore',
+  }).on('error', ({ message }) =>
+    console.log(printable(`the machine may sleep: ${message}`)),
+  );
+
+export const awakeBy = (caffeinate: string): Awake => {
+  let child: ChildProcess | undefined;
+  return {
+    hold: () => {
+      child ??= started(caffeinate);
+    },
+    release: () => {
+      // A signal to a child that did not start reaches the process group of craftory.
+      if (child?.pid !== undefined) child.kill();
+      child = undefined;
+    },
+  };
+};
```

**3. GUARD** — test/hand-off.test.ts, test/loop.test.ts and test/parallel.test.ts pass before and after: nothing reads the new key yet.

**4. REFACTOR** — none.

### Gate

`npx tsc --noEmit && npx biome check src/caffeinate.ts test/caffeinate.ts test/caffeinate.test.ts test/hand-off.test.ts test/loop.test.ts test/parallel.test.ts && npx vitest run test/caffeinate.test.ts test/hand-off.test.ts test/loop.test.ts test/parallel.test.ts`

Seen: 122 tests pass, in 71 s.

### Commit

`feat: add the command that holds the machine awake`

## Part 2 — Read whether a project keeps the machine awake

### Context

- `src/keep-awake.ts`, new: a type and four functions, on the model of src/on-blocked.ts without its `widened…` function. All internal. Part 3 calls the four, Part 4 calls `keepAwakeOf`.
- `src/registry.ts`: `keepAwake?: KeepAwake` on `Project`, after `autoCompactWindow` (line 31), with the comment of its neighbours.
- `test/keep-awake.test.ts`, new: on the model of test/on-blocked.test.ts, its seeded property included (`seeded(seed)` of test/seeded.ts).
- `test/pause.test.ts` (line 248), `test/restart.test.ts` (line 113), `test/retry.test.ts` (line 180): `...NO_HOLD,` at the top of what they give to `start`, from test/caffeinate.ts of Part 1. Nothing else changes there.

```ts
export type KeepAwake = 'always' | 'never';
type Setting = Pick<Project, 'keepAwake'>;
export const isKeepAwakeEntry = (entry: string): boolean;                 // starts with keep-awake=
export const keepAwakeFrom = (entries: readonly string[]): Setting;       // the last one wins, each is checked
export const keepAwakeOf = ({ keepAwake }: Setting): KeepAwake;           // never for exactly never, else always
export const keepAwakeEntryOf = (setting: Setting): string;               // keep-awake=always, keep-awake=never
```

- A bad entry throws `not always or never: <entry>`.
- The record is read back from JSON unchecked. docs/lessons/008-the-unknown-reads-as-the-narrow-answer.md asks to compare with the value that lets more happen. Here `always` builds nothing more and drops no error, and it is the default: an unknown value reads as `always`.

### TDD steps

**1. RED** — `2-red`: the tests of the module, the line of the three scenes. Run test/keep-awake.test.ts.

| Test | Why it fails |
|---|---|
| The 23 of test/keep-awake.test.ts | src/keep-awake.ts does not exist: `Cannot find module '../src/keep-awake.ts'`, and vitest reports one failed file with no test |

<!-- diff 2-red -->
```diff
diff --git a/test/keep-awake.test.ts b/test/keep-awake.test.ts
new file mode 100644
index 0000000..1dbf51e
--- /dev/null
+++ b/test/keep-awake.test.ts
@@ -0,0 +1,135 @@
+import { describe, expect, it } from 'vitest';
+import {
+  isKeepAwakeEntry,
+  keepAwakeEntryOf,
+  keepAwakeFrom,
+  keepAwakeOf,
+} from '../src/keep-awake.ts';
+import type { Project } from '../src/registry.ts';
+import { seeded } from './seeded.ts';
+
+type Setting = Pick<Project, 'keepAwake'>;
+
+const ALWAYS = { keepAwake: 'always' } as const;
+const NEVER = { keepAwake: 'never' } as const;
+const SEED = 20_270_101;
+const RUNS = 2000;
+const PIECES = ['never', 'always', 'NEVER', 'off', ' ', '\n', '\0', '=', ''];
+const OTHER_VALUES = [null, false, true, 0, 1, [], ['never'], { never: 1 }];
+
+// The record is read back from JSON as it is, so it can hold any value.
+const recorded = (value: unknown): Setting =>
+  JSON.parse(JSON.stringify({ keepAwake: value }));
+const UNKNOWN = [null, false, '', 'NEVER', 'never ', 'off', ['never']];
+
+describe('isKeepAwakeEntry', () => {
+  it.each([
+    { entry: 'keep-awake=never', expected: true },
+    { entry: 'keep-awake=off', expected: true },
+    { entry: 'keep-awake', expected: false },
+    { entry: 'not-keep-awake=never', expected: false },
+    { entry: 'push=always', expected: false },
+  ])(
+    'Given the entry $entry, When it is asked if it sets whether the machine is held awake, Then the answer is $expected',
+    ({ entry, expected }) => {
+      // Arrange
+      const sut = isKeepAwakeEntry;
+
+      // Act
+      const result = sut(entry);
+
+      // Assert
+      expect(result).toBe(expected);
+    },
+  );
+});
+
+describe('keepAwakeFrom', () => {
+  it.each([
+    { entries: [], expected: {} },
+    { entries: ['keep-awake=always'], expected: ALWAYS },
+    { entries: ['keep-awake=never'], expected: NEVER },
+    { entries: ['keep-awake=never', 'keep-awake=always'], expected: ALWAYS },
+  ])(
+    'Given the entries $entries, When they are read, Then the last one holds',
+    ({ entries, expected }) => {
+      // Arrange
+      const sut = keepAwakeFrom;
+
+      // Act
+      const result = sut(entries);
+
+      // Assert
+      expect(result).toStrictEqual(expected);
+    },
+  );
+
+  it.each([
+    { entries: ['keep-awake=off'], refused: 'keep-awake=off' },
+    { entries: ['keep-awake='], refused: 'keep-awake=' },
+    {
+      entries: ['keep-awake=off', 'keep-awake=never'],
+      refused: 'keep-awake=off',
+    },
+  ])(
+    'Given the entries $entries, When they are read, Then it throws and names $refused',
+    ({ entries, refused }) => {
+      // Arrange
+      const sut = keepAwakeFrom;
+
+      // Act / Assert
+      expect(() => sut(entries)).toThrow(
+        new Error(`not always or never: ${refused}`),
+      );
+    },
+  );
+});
+
+describe('keepAwakeEntryOf', () => {
+  it.each([
+    { setting: {}, expected: 'keep-awake=always' },
+    { setting: ALWAYS, expected: 'keep-awake=always' },
+    { setting: NEVER, expected: 'keep-awake=never' },
+    ...UNKNOWN.map((value) => ({
+      setting: recorded(value),
+      expected: 'keep-awake=always',
+    })),
+  ])(
+    'Given the setting $setting, When its entry is asked, Then it is $expected',
+    ({ setting, expected }) => {
+      // Arrange
+      const sut = keepAwakeEntryOf;
+
+      // Act
+      const result = sut(setting);
+
+      // Assert
+      expect(result).toBe(expected);
+    },
+  );
+});
+
+describe('keepAwakeOf', () => {
+  it('Given any value in the record, When it is asked whether the machine is held awake, Then it is never for exactly never, and always for all the others', () => {
+    // Arrange
+    const sut = keepAwakeOf;
+    const below = seeded(SEED);
+    const pick = <Value>(values: readonly Value[]): Value =>
+      values[below(values.length)] as Value;
+    const values = Array.from({ length: RUNS }, () =>
+      below(4) === 0
+        ? pick(OTHER_VALUES)
+        : Array.from({ length: 1 + below(3) }, () => pick(PIECES)).join(''),
+    );
+    const expected = values.map((value) =>
+      value === 'never' ? 'never' : 'always',
+    );
+
+    // Act
+    const result = values.map((value) => sut(recorded(value)));
+
+    // Assert
+    expect(new Set(expected).size).toBe(2);
+    expect(result).toEqual(expected);
+  });
+});
diff --git a/test/pause.test.ts b/test/pause.test.ts
index 599fe1d..9278071 100644
--- a/test/pause.test.ts
+++ b/test/pause.test.ts
@@ -18,6 +18,7 @@ import { cutRun } from '../src/pause.ts';
 import type { Project } from '../src/registry.ts';
 import { start } from '../src/start.ts';
 import { createStateDir } from '../src/state-dir.ts';
+import { NO_HOLD } from './caffeinate.ts';
 import { calls, keepCheck, stubClaude } from './claude.ts';
 import { stubGh } from './gh.ts';
 import { createAuthor, git, publish, remoteIn } from './git.ts';
@@ -246,6 +247,7 @@ describe('cutRun', () => {
     vi.useFakeTimers({ toFake: ['Date', 'setTimeout'] });
     const ended = expect(
       start({
+        ...NO_HOLD,
         claude,
         gh: stubGh(root),
         home,
diff --git a/test/restart.test.ts b/test/restart.test.ts
index b5877d0..2851169 100644
--- a/test/restart.test.ts
+++ b/test/restart.test.ts
@@ -13,6 +13,7 @@ import { openRun } from '../src/hand-off.ts';
 import { appendEvent, readJournal, type Transition } from '../src/journal.ts';
 import { cutRun } from '../src/pause.ts';
 import { type Start, start } from '../src/start.ts';
+import { NO_HOLD } from './caffeinate.ts';
 import { answerBefore, calls, keepCheck, stubClaude } from './claude.ts';
 import { stubGh } from './gh.ts';
 import { createAuthor, git, publish, remoteIn } from './git.ts';
@@ -111,6 +112,7 @@ describe('a restart', () => {
     vi.useFakeTimers({ toFake: ['Date', 'setTimeout'] });
     vi.spyOn(console, 'log').mockReturnValue();
     run = {
+      ...NO_HOLD,
       claude: stubClaude(root, 'working', FULL_ID),
       gh: stubGh(root, { state: 'MERGED', url: PULL_REQUEST }),
       home,
diff --git a/test/retry.test.ts b/test/retry.test.ts
index 68c2b06..844f6d0 100644
--- a/test/retry.test.ts
+++ b/test/retry.test.ts
@@ -14,6 +14,7 @@ import type * as Journal from '../src/journal.ts';
 import { appendEvent, readJournal, type Transition } from '../src/journal.ts';
 import { cutRun } from '../src/pause.ts';
 import { type Start, start } from '../src/start.ts';
+import { NO_HOLD } from './caffeinate.ts';
 import { answerBefore, calls, keepCheck, stubClaude } from './claude.ts';
 import { stubGh } from './gh.ts';
 import { createAuthor, git, publish, remoteIn } from './git.ts';
@@ -178,6 +179,7 @@ describe('a retry', () => {
     vi.useFakeTimers({ toFake: ['Date', 'setTimeout'] });
     vi.spyOn(console, 'log').mockReturnValue();
     run = {
+      ...NO_HOLD,
       claude: stubClaude(root, 'blocked', FULL_ID),
       gh: stubGh(root, {
         state: 'MERGED',
```

**2. GREEN** — `2-green`. The 23 tests pass.

<!-- diff 2-green -->
```diff
diff --git a/src/keep-awake.ts b/src/keep-awake.ts
new file mode 100644
index 0000000..73f98e3
--- /dev/null
+++ b/src/keep-awake.ts
@@ -0,0 +1,30 @@
+import type { Project } from './registry.ts';
+
+// Whether craftory start holds the machine awake while a session works or an ask is pending.
+export type KeepAwake = 'always' | 'never';
+
+type Setting = Pick<Project, 'keepAwake'>;
+
+const PREFIX = 'keep-awake=';
+
+export const isKeepAwakeEntry = (entry: string): boolean =>
+  entry.startsWith(PREFIX);
+
+const valueFrom = (entry: string): KeepAwake => {
+  const value = entry.slice(PREFIX.length);
+  if (value === 'always' || value === 'never') return value;
+  throw new Error(`not always or never: ${entry}`);
+};
+
+// The last entry wins, and each one is checked.
+export const keepAwakeFrom = (entries: readonly string[]): Setting => {
+  const keepAwake = entries.map(valueFrom).at(-1);
+  return keepAwake === undefined ? {} : { keepAwake };
+};
+
+// The record is read back unchecked: a value that is not known is the default.
+export const keepAwakeOf = ({ keepAwake }: Setting): KeepAwake =>
+  keepAwake === 'never' ? 'never' : 'always';
+
+export const keepAwakeEntryOf = (setting: Setting): string =>
+  `${PREFIX}${keepAwakeOf(setting)}`;
diff --git a/src/registry.ts b/src/registry.ts
index cf9e8bd..3ea8343 100644
--- a/src/registry.ts
+++ b/src/registry.ts
@@ -4,6 +4,7 @@ import type { AutoAccept } from './auto-accept.ts';
 import type { Caps } from './caps.ts';
 import type { CutModes } from './cut-mode.ts';
 import type { EstimateSettings } from './estimate-settings.ts';
+import type { KeepAwake } from './keep-awake.ts';
 import type { OnBlocked } from './on-blocked.ts';
 
 export type Project = {
@@ -29,6 +30,8 @@ export type Project = {
   readonly stallDelay?: number;
   // In tokens. A project with no window set has none.
   readonly autoCompactWindow?: number;
+  // The records written before the machine could be held awake have none.
+  readonly keepAwake?: KeepAwake;
 };
 
 type Registry = Readonly<Record<string, Project>>;
```

**3. GUARD** — test/pause.test.ts, test/restart.test.ts and test/retry.test.ts pass before and after: nothing reads the new key yet.

**4. REFACTOR** — none.

### Gate

`npx tsc --noEmit && npx biome check src/keep-awake.ts src/registry.ts test/keep-awake.test.ts test/pause.test.ts test/restart.test.ts test/retry.test.ts && npx vitest run test/keep-awake.test.ts test/registry.test.ts test/pause.test.ts test/restart.test.ts test/retry.test.ts`

Seen: 93 tests pass, in 77 s.

### Commit

`feat: read whether a project keeps the machine awake`

## Part 3 — Set it with policy and init

### Context

- `src/cli.ts`: `USAGE` (two texts, lines 113 and 124), `Settings`, `SettledProject`, `isApprovalEntry`, `settingsFrom`, `writePolicy`, `settledBy`, `shownEntriesOf`. `wideningOf` does not change: the setting asks for no yes.
- `src/journal.ts`: `keepAwake: KeepAwake` on the kind `policy`, after `autoCompactWindow`. Required: `writePolicy` is its one writer.
- `src/approvals.ts`: the end of the refusal in `approvalFrom` (line 35).
- `docs/PRD.md`: SUP-3 (line 519) names the entry, its default, the next `start`, no yes, and what still puts the machine to sleep.
- `test/cli.test.ts`: three new tests in `describe('policy')`, the printed lists, the two `policy` lines compared whole, the usage text, `...NO_HOLD` in `invocation`, and the stub in the test that starts an item through the real entry.
- `test/approvals.test.ts`: the text of the refusal.

```ts
// of src/keep-awake.ts, from Part 2
isKeepAwakeEntry(entry) · keepAwakeFrom(entries) · keepAwakeOf(project) · keepAwakeEntryOf(project)
```

- The entry is printed right after `stall-delay`, so before `auto-compact-window`, and always, as it has a default.
- A record with none set stays so at `init`. The first `policy` order that sets anything writes `always` in it, as for `stallDelay`.
- `slice(SIX_LINES.length, -7)` in test/cli.test.ts becomes `-8`: one more line is printed after the caps.
- `runEntry` puts the scene first on the `PATH`. With no stub there, Part 4 would run the real caffeinate of the machine: the stub comes now, in the same file.
- `start` does not read the setting before Part 4.

### TDD steps

**1. RED** — `3-red`. Run test/cli.test.ts and test/approvals.test.ts: 49 fail, 224 pass.

| Tests | Why they fail |
|---|---|
| 10 of test/approvals.test.ts, "Given the entry … after a good one" | the refusal ends with `or auto-compact-window=<tokens>` |
| 25 of test/cli.test.ts, "Given the arguments …" | the usage does not name `keep-awake` |
| 11 of `policy`, those that compare what is printed or journaled | no `keep-awake=always` is printed, and no `keepAwake` is on the line |
| "When it is set not to keep the machine awake", "Given keep-awake=never typed at init" | `not an approval: keep-awake=never`: no module takes the entry |
| "a wider entry then keep-awake=off" | the error is `not an approval: keep-awake=off; …`, and not `not always or never: keep-awake=off` |

<!-- diff 3-red -->
```diff
diff --git a/test/approvals.test.ts b/test/approvals.test.ts
index 9e85535..42ce01f 100644
--- a/test/approvals.test.ts
+++ b/test/approvals.test.ts
@@ -57,7 +57,7 @@ describe('approvalsFrom', () => {
       // Assert
       expect(result).toThrow(
         new Error(
-          `not an approval: ${entry}; give push, propose, integrate, external-send or backlog-write, =always or =never, item-cap=<tokens> or infinite, system-cap=<tokens> or infinite, estimate-<size>=<tokens>, estimate-approval=always, never or <tokens>, on-blocked=ask or next, accept=ask or always, cut-mode=continue, compact or split, cut-mode-<item>=continue, compact or split, stall-delay=<minutes>, or auto-compact-window=<tokens>; teardown follows integrate`,
+          `not an approval: ${entry}; give push, propose, integrate, external-send or backlog-write, =always or =never, item-cap=<tokens> or infinite, system-cap=<tokens> or infinite, estimate-<size>=<tokens>, estimate-approval=always, never or <tokens>, on-blocked=ask or next, accept=ask or always, cut-mode=continue, compact or split, cut-mode-<item>=continue, compact or split, stall-delay=<minutes>, auto-compact-window=<tokens>, or keep-awake=always or never; teardown follows integrate`,
         ),
       );
     },
diff --git a/test/cli.test.ts b/test/cli.test.ts
index 78c1102..edd5313 100644
--- a/test/cli.test.ts
+++ b/test/cli.test.ts
@@ -26,6 +26,7 @@ import { appendEvent, readJournal } from '../src/journal.ts';
 import { recordEvent } from '../src/recorder.ts';
 import { readProjects, registerProject } from '../src/registry.ts';
 import { createStateDir } from '../src/state-dir.ts';
+import { NO_HOLD, stubCaffeinate } from './caffeinate.ts';
 import {
   type Answers,
   answerBefore,
@@ -88,6 +89,7 @@ describe('craftory', () => {
   let print: ReturnType<typeof vi.spyOn>;
 
   const invocation = (...args: readonly string[]): Invocation => ({
+    ...NO_HOLD,
     args,
     claude: stubClaude(root, 'finished', FULL_ID),
     directory: checkout,
@@ -1875,6 +1877,7 @@ describe('craftory', () => {
         ['accept=ask'],
         ['cut-mode=continue'],
         ['stall-delay=5'],
+        ['keep-awake=always'],
         [LIMIT],
         [CAP_LIMIT],
       ]);
@@ -1913,6 +1916,7 @@ describe('craftory', () => {
           autoAccept: 'ask',
           cutModes: {},
           stallDelay: 5,
+          keepAwake: 'always',
           origin: 'cli',
           at,
         })),
@@ -1929,6 +1933,7 @@ describe('craftory', () => {
         ['accept=ask'],
         ['cut-mode=continue'],
         ['stall-delay=5'],
+        ['keep-awake=always'],
         [LIMIT],
         [CAP_LIMIT],
         ['applies from the next craftory start'],
@@ -2002,6 +2007,7 @@ describe('craftory', () => {
           autoAccept: 'ask',
           cutModes: {},
           stallDelay: 5,
+          keepAwake: 'always',
           origin: 'cli',
           at,
         },
@@ -2060,7 +2066,7 @@ describe('craftory', () => {
       expect(readJournal(journalFile())).toMatchObject([
         { kind: 'policy', approvals: policy, caps: NO_CAP },
       ]);
-      expect(print.mock.calls.flat().slice(SIX_LINES.length, -7)).toEqual(
+      expect(print.mock.calls.flat().slice(SIX_LINES.length, -8)).toEqual(
         NO_CAP_ENTRIES,
       );
     });
@@ -2114,6 +2120,7 @@ describe('craftory', () => {
         ['accept=ask'],
         ['cut-mode=continue'],
         ['stall-delay=5'],
+        ['keep-awake=always'],
         [LIMIT],
         [CAP_LIMIT],
       ]);
@@ -2162,6 +2169,7 @@ describe('craftory', () => {
         'accept=ask',
         'cut-mode=continue',
         'stall-delay=5',
+        'keep-awake=always',
         LIMIT,
         CAP_LIMIT,
         'applies from the next craftory start',
@@ -2317,6 +2325,7 @@ describe('craftory', () => {
         'accept=ask',
         'cut-mode=continue',
         'stall-delay=5',
+        'keep-awake=always',
         LIMIT,
         CAP_LIMIT,
         'applies from the next craftory start',
@@ -2415,6 +2424,7 @@ describe('craftory', () => {
         'accept=always',
         'cut-mode=continue',
         'stall-delay=5',
+        'keep-awake=always',
         LIMIT,
         CAP_LIMIT,
         'applies from the next craftory start',
@@ -2502,6 +2512,7 @@ describe('craftory', () => {
         'cut-mode-T-001=compact',
         'cut-mode-T-002=compact',
         'stall-delay=5',
+        'keep-awake=always',
         LIMIT,
         CAP_LIMIT,
         'applies from the next craftory start',
@@ -2584,6 +2595,7 @@ describe('craftory', () => {
         'accept=ask',
         'cut-mode=continue',
         'stall-delay=1',
+        'keep-awake=always',
         LIMIT,
         CAP_LIMIT,
         'applies from the next craftory start',
@@ -2644,6 +2656,7 @@ describe('craftory', () => {
         'accept=ask',
         'cut-mode=continue',
         'stall-delay=5',
+        'keep-awake=always',
         'auto-compact-window=300000',
         LIMIT,
         CAP_LIMIT,
@@ -2682,6 +2695,69 @@ describe('craftory', () => {
       expect(readdirSync(home)).not.toContain('journal');
     });
 
+    it('Given a project and no terminal, When it is set not to keep the machine awake, another entry is set, then it is set back, Then no yes is asked, it is kept by the other order, and each one is journaled and printed', async () => {
+      // Arrange
+      const sut = invoke;
+      await sut(...INIT);
+      await sut('policy', 'keep-awake=never');
+      await sut('policy', 'push=never');
+      const kept = recordOf('toy')?.keepAwake;
+      const shown = print.mock.calls.flat().includes('keep-awake=never');
+      print.mockClear();
+
+      // Act
+      await sut('policy', 'keep-awake=always');
+
+      // Assert
+      expect(kept).toBe('never');
+      expect(shown).toBe(true);
+      expect(recordOf('toy')?.keepAwake).toBe('always');
+      expect(readJournal(journalFile())).toMatchObject([
+        { kind: 'policy', keepAwake: 'never' },
+        { kind: 'policy', keepAwake: 'never' },
+        { kind: 'policy', keepAwake: 'always' },
+      ]);
+      expect(print.mock.calls.flat().slice(SIX_LINES.length)).toEqual([
+        ...CAP_ENTRIES,
+        'on-blocked=ask',
+        'accept=ask',
+        'cut-mode=continue',
+        'stall-delay=5',
+        'keep-awake=always',
+        LIMIT,
+        CAP_LIMIT,
+        'applies from the next craftory start',
+      ]);
+    });
+
+    it('Given keep-awake=never typed at init, When the project is registered, Then its record holds it', async () => {
+      // Arrange
+      const sut = invoke;
+
+      // Act
+      await sut(...INIT, '--policy', 'keep-awake=never');
+
+      // Assert
+      expect(recordOf('toy')?.keepAwake).toBe('never');
+    });
+
+    it('Given a terminal and a wider entry then keep-awake=off, When the policy is changed, Then it throws, asks nothing and nothing changes', async () => {
+      // Arrange
+      const sut = craftory;
+      await invoke(...INIT);
+      const before = readProjects(home);
+      const { input, output, questions } = terminal('y');
+      const order = invocation('policy', 'integrate=always', 'keep-awake=off');
+
+      // Act / Assert
+      await expect(sut({ ...order, input, output })).rejects.toThrow(
+        new Error('not always or never: keep-awake=off'),
+      );
+      expect(questions).toEqual([]);
+      expect(readProjects(home)).toEqual(before);
+      expect(readdirSync(home)).not.toContain('journal');
+    });
+
     it('Given a directory that is not registered, When its policy is changed, Then it throws and nothing is journaled', async () => {
       // Arrange
       const sut = invoke;
@@ -3262,7 +3338,7 @@ describe('craftory', () => {
 
       // Act / Assert
       await expect(sut(...args)).rejects.toThrow(
-        /^usage: craftory init [^\n]+\n {21}\[--engine <engine>\] \[--config <name>\] \[--channel <channel>\] \[--no-cap\]\n {21}\[--policy <action>=<verdict>\|item-cap=<tokens>\|infinite\|system-cap=<tokens>\|infinite\|\n {31}estimate-<size>=<tokens>\|estimate-approval=always\|never\|<tokens>\|\n {31}on-blocked=ask\|next\|accept=ask\|always\|cut-mode=continue\|compact\|split\|\n {31}cut-mode-<item>=continue\|compact\|split\|stall-delay=<minutes>\|\n {31}auto-compact-window=<tokens>\]\.\.\.\n {7}craftory start \[<item>\]\n {7}craftory accept <item>\n {7}craftory park <item>\n {7}craftory skip <item>\n {7}craftory retry \[--fresh\] \[--cap <tokens>\] <item> \[<message>\]\n {7}craftory pause \[--now\]\n {7}craftory policy \[--no-cap\] \[<action>=<verdict>\|item-cap=<tokens>\|infinite\|system-cap=<tokens>\|infinite\|\n {24}estimate-<size>=<tokens>\|estimate-approval=always\|never\|<tokens>\|\n {24}on-blocked=ask\|next\|accept=ask\|always\|cut-mode=continue\|compact\|split\|\n {24}cut-mode-<item>=continue\|compact\|split\|stall-delay=<minutes>\|\n {24}auto-compact-window=<tokens>\]\.\.\.\n {7}craftory backlog lint\n {7}craftory preflight\n {7}craftory status\n {7}craftory cuts$/,
+        /^usage: craftory init [^\n]+\n {21}\[--engine <engine>\] \[--config <name>\] \[--channel <channel>\] \[--no-cap\]\n {21}\[--policy <action>=<verdict>\|item-cap=<tokens>\|infinite\|system-cap=<tokens>\|infinite\|\n {31}estimate-<size>=<tokens>\|estimate-approval=always\|never\|<tokens>\|\n {31}on-blocked=ask\|next\|accept=ask\|always\|cut-mode=continue\|compact\|split\|\n {31}cut-mode-<item>=continue\|compact\|split\|stall-delay=<minutes>\|\n {31}auto-compact-window=<tokens>\|keep-awake=always\|never\]\.\.\.\n {7}craftory start \[<item>\]\n {7}craftory accept <item>\n {7}craftory park <item>\n {7}craftory skip <item>\n {7}craftory retry \[--fresh\] \[--cap <tokens>\] <item> \[<message>\]\n {7}craftory pause \[--now\]\n {7}craftory policy \[--no-cap\] \[<action>=<verdict>\|item-cap=<tokens>\|infinite\|system-cap=<tokens>\|infinite\|\n {24}estimate-<size>=<tokens>\|estimate-approval=always\|never\|<tokens>\|\n {24}on-blocked=ask\|next\|accept=ask\|always\|cut-mode=continue\|compact\|split\|\n {24}cut-mode-<item>=continue\|compact\|split\|stall-delay=<minutes>\|\n {24}auto-compact-window=<tokens>\|keep-awake=always\|never\]\.\.\.\n {7}craftory backlog lint\n {7}craftory preflight\n {7}craftory status\n {7}craftory cuts$/,
       );
     },
   );
@@ -3270,6 +3346,7 @@ describe('craftory', () => {
   it('Given a shell, When the entry initialises a project then starts an item, Then the run is journaled to its end', () => {
     // Arrange
     const sut = runEntry;
+    stubCaffeinate(root);
     stubClaude(root, 'finished', FULL_ID);
     stubGh(root, MERGED);
 
```

**2. GREEN** — `3-green`, the PRD included. The 273 tests pass.

<!-- diff 3-green -->
```diff
diff --git a/docs/PRD.md b/docs/PRD.md
index a6996bc..27e8522 100644
--- a/docs/PRD.md
+++ b/docs/PRD.md
@@ -517,7 +517,10 @@ has data (CUT-8).
   it. After a reboot craftory restarts, under their own ids, the sessions of the item in
   flight that it did not stop itself, and the console session. These restarts do not count against the resume limit.
 - **SUP-3** While a session works or an ask is pending, craftory keeps the machine awake
-  (E22). A setting turns this off.
+  (E22). It lets the machine sleep while it waits for a merge, and when it ends or is killed.
+  The entry `keep-awake=always|never` of `craftory policy` and of `--policy` at `init` sets
+  it, `always` with none set. A change holds from the next `craftory start` and asks for no
+  yes. A closed lid and a low battery still put the machine to sleep.
 - **SUP-4** A session that reads as working, with no recorded event and no transcript growth
   for the stall delay, is flagged and told to the owner once. craftory does not kill it.
 - **SUP-5** A session that dies more often than the resume limit makes its item `blocked`.
diff --git a/src/approvals.ts b/src/approvals.ts
index 06bb39e..c5908fb 100644
--- a/src/approvals.ts
+++ b/src/approvals.ts
@@ -32,7 +32,7 @@ const approvalFrom = (entry: string): readonly [string, string] => {
   const [, action, verdict] = ENTRY.exec(entry) ?? [];
   if (action === undefined || verdict === undefined)
     throw new Error(
-      `not an approval: ${entry}; give push, propose, integrate, external-send or backlog-write, =always or =never, item-cap=<tokens> or infinite, system-cap=<tokens> or infinite, estimate-<size>=<tokens>, estimate-approval=always, never or <tokens>, on-blocked=ask or next, accept=ask or always, cut-mode=continue, compact or split, cut-mode-<item>=continue, compact or split, stall-delay=<minutes>, or auto-compact-window=<tokens>; teardown follows integrate`,
+      `not an approval: ${entry}; give push, propose, integrate, external-send or backlog-write, =always or =never, item-cap=<tokens> or infinite, system-cap=<tokens> or infinite, estimate-<size>=<tokens>, estimate-approval=always, never or <tokens>, on-blocked=ask or next, accept=ask or always, cut-mode=continue, compact or split, cut-mode-<item>=continue, compact or split, stall-delay=<minutes>, auto-compact-window=<tokens>, or keep-awake=always or never; teardown follows integrate`,
     );
   return [action, verdict];
 };
diff --git a/src/cli.ts b/src/cli.ts
index 904152d..5916a80 100644
--- a/src/cli.ts
+++ b/src/cli.ts
@@ -63,6 +63,13 @@ import {
 import { journalPath } from './home.ts';
 import { init, linesToCommit } from './init.ts';
 import { appendEvent, readJournalSoFar } from './journal.ts';
+import {
+  isKeepAwakeEntry,
+  type KeepAwake,
+  keepAwakeEntryOf,
+  keepAwakeFrom,
+  keepAwakeOf,
+} from './keep-awake.ts';
 import {
   isOnBlockedEntry,
   type OnBlocked,
@@ -110,7 +117,7 @@ const USAGE = [
   '                               estimate-<size>=<tokens>|estimate-approval=always|never|<tokens>|',
   '                               on-blocked=ask|next|accept=ask|always|cut-mode=continue|compact|split|',
   '                               cut-mode-<item>=continue|compact|split|stall-delay=<minutes>|',
-  '                               auto-compact-window=<tokens>]...',
+  '                               auto-compact-window=<tokens>|keep-awake=always|never]...',
   '       craftory start [<item>]',
   '       craftory accept <item>',
   '       craftory park <item>',
@@ -121,7 +128,7 @@ const USAGE = [
   '                        estimate-<size>=<tokens>|estimate-approval=always|never|<tokens>|',
   '                        on-blocked=ask|next|accept=ask|always|cut-mode=continue|compact|split|',
   '                        cut-mode-<item>=continue|compact|split|stall-delay=<minutes>|',
-  '                        auto-compact-window=<tokens>]...',
+  '                        auto-compact-window=<tokens>|keep-awake=always|never]...',
   '       craftory backlog lint',
   '       craftory preflight',
   '       craftory status',
@@ -162,6 +169,7 @@ type Settings = Pick<
   | 'cutModes'
   | 'stallDelay'
   | 'autoCompactWindow'
+  | 'keepAwake'
 >;
 type SettledProject = Project & {
   readonly caps: Partial<Caps>;
@@ -170,6 +178,7 @@ type SettledProject = Project & {
   readonly autoAccept: AutoAccept;
   readonly cutModes: CutModes;
   readonly stallDelay: number;
+  readonly keepAwake: KeepAwake;
 };
 
 const isApprovalEntry = (entry: string): boolean =>
@@ -179,7 +188,8 @@ const isApprovalEntry = (entry: string): boolean =>
   !isAutoAcceptEntry(entry) &&
   !isCutModeEntry(entry) &&
   !isStallDelayEntry(entry) &&
-  !isAutoCompactWindowEntry(entry);
+  !isAutoCompactWindowEntry(entry) &&
+  !isKeepAwakeEntry(entry);
 
 const settingsFrom = (entries: readonly string[]): Settings => ({
   policy: approvalsFrom(entries.filter(isApprovalEntry)),
@@ -190,6 +200,7 @@ const settingsFrom = (entries: readonly string[]): Settings => ({
   cutModes: cutModesFrom(entries.filter(isCutModeEntry)),
   ...stallDelayFrom(entries.filter(isStallDelayEntry)),
   ...autoCompactWindowFrom(entries.filter(isAutoCompactWindowEntry)),
+  ...keepAwakeFrom(entries.filter(isKeepAwakeEntry)),
 });
 
 const projectFrom = (args: readonly string[], directory: string): Project => {
@@ -453,7 +464,7 @@ const orderPause = async (
 
 const writePolicy = (home: string, project: SettledProject): void => {
   const { path, policy, caps, estimates } = project;
-  const { onBlocked, autoAccept, cutModes, stallDelay } = project;
+  const { onBlocked, autoAccept, cutModes, stallDelay, keepAwake } = project;
   registerProject(home, project);
   appendEvent(journalPath(home), {
     kind: 'policy',
@@ -466,6 +477,7 @@ const writePolicy = (home: string, project: SettledProject): void => {
     cutModes,
     stallDelay,
     ...autoCompactWindowOf(project),
+    keepAwake,
     origin: 'cli',
   });
 };
@@ -480,6 +492,7 @@ const settledBy = (project: Project, given: Settings): SettledProject => ({
   cutModes: { ...project.cutModes, ...given.cutModes },
   stallDelay: given.stallDelay ?? stallDelayOf(project),
   ...autoCompactWindowOf(given),
+  keepAwake: given.keepAwake ?? keepAwakeOf(project),
 });
 
 const setPolicy = async (
@@ -506,6 +519,7 @@ const shownEntriesOf = (project: Project): readonly string[] => {
     autoAcceptEntryOf(project),
     ...cutModeEntriesOf(project),
     stallDelayEntryOf(project),
+    keepAwakeEntryOf(project),
     ...autoCompactWindowEntriesOf(project),
   ];
 };
diff --git a/src/journal.ts b/src/journal.ts
index 554d76d..57ee84f 100644
--- a/src/journal.ts
+++ b/src/journal.ts
@@ -5,6 +5,7 @@ import type { Cap, Caps } from './caps.ts';
 import type { CutModes } from './cut-mode.ts';
 import type { ItemCuts } from './cuts.ts';
 import type { EstimateSettings } from './estimate-settings.ts';
+import type { KeepAwake } from './keep-awake.ts';
 import type { OnBlocked } from './on-blocked.ts';
 import type { ProjectState } from './project-state.ts';
 import type { Status } from './status.ts';
@@ -185,6 +186,7 @@ export type Transition =
       readonly stallDelay: number;
       // In tokens. Absent when the project has none.
       readonly autoCompactWindow?: number;
+      readonly keepAwake: KeepAwake;
       readonly origin: Origin;
     }
   | ({ readonly kind: 'state'; readonly path: string } & ProjectState)
```

**3. REFACTOR** — none.

### Gate

`npx tsc --noEmit && npx biome check src/cli.ts src/journal.ts src/approvals.ts test/cli.test.ts test/approvals.test.ts && npx vitest run test/cli.test.ts test/approvals.test.ts`

Seen: 273 tests pass, in 110 to 210 s. Biome leaves Markdown out, so docs/PRD.md is not in the list.

### Commit

`feat: set with policy and init whether the machine is kept awake`

## Part 4 — Keep the machine awake while a session works

### Context

- `src/start.ts`: the one change of behaviour, below.
- `src/cli.ts`: `caffeinate: string` on `Invocation`, passed on by `runStart`.
- `craftory.ts`: `caffeinate: 'caffeinate'`, the name of the real command.
- `test/awake.test.ts`, new: eight tests of `start`.
- `test/scene.ts` (line 116), `test/start.test.ts` (line 141): `...NO_HOLD,` at the top of the `run` they build. The seven other scenes have it since Parts 1 to 3.

```ts
// the types of start
export type Start = { readonly caffeinate: string; readonly claude: string; … };      // new, required
type Ordered = Start & { readonly order: number; readonly awake: Awake };             // awake is new
// signatures that change
const lookAtMerge = async (run: Ordered, merge: AwaitingMerge): Promise<void>;        // was run: Start
const mergeDecided = async (run: Ordered): Promise<void>;                             // was run: Start
// new
const stayAwake = ({ awake, project }: Ordered): void;                                // holds unless the setting is never
const buildProject = async (run: Ordered): Promise<void>;                             // the rest of the start of today
```

| Where | What |
|---|---|
| `handedOff`, first line | `stayAwake(run)`. Each launch, join, cleanup and adoption waits there |
| `lookAtMerge`, right before its `delay` | `run.awake.release()`. Nowhere else between two sessions: a gap there could let an idle machine sleep |
| `start` | `capsOf`, `recordStart`, then `awakeBy`, and `buildProject` in a `try` whose `finally` releases |

- `awakeBy(caffeinate)` comes from src/caffeinate.ts (Part 1), `keepAwakeOf(project)` from src/keep-awake.ts (Part 2), the stub and its readers from test/caffeinate.ts (Part 1).
- `openScene(mode, state)` of test/scene.ts: in the mode `working`, the first session has no status until the test writes one, and the next ones finish at once. `state` is the one of each pull request.
- The first session ends in two steps: `endTurn(launch, sessionIdOf(1))` of test/session.ts records its transcript, then `writeStatus`. With no transcript, `start` ends on `no recorded transcript for the session`.
- Each test waits with `until` for the stub to run before it moves the clock. Else a fast scene could release a stub that has not written its line.
- `toEnd` never throws: it gives `ended`, the message of the error, or `still waiting`. docs/lessons/010-assert-how-a-start-ended.md: a test that says that nothing ran must first assert `ended`.
- The kill is tested on the real entry, in a child process, with the stubs first on its `PATH` and its own home in the scene. The stub ends as the real command does: it looks at the pid that `-w` names.
- Never start the real caffeinate in a test, and never end a caffeinate that runs on this machine: it belongs to another session.

### TDD steps

**1. RED** — `4-red`. Run test/awake.test.ts: 7 fail, 1 passes, in about 150 s, as each red waits its 20 s.

| Test | Why it fails |
|---|---|
| "Given a session at work, When start waits for its status" | `start` runs no command: `never so: () => running(scene.root).length === 1` |
| "Given a session that waits for the owner" | the same |
| "Given a session that has ended" | the same |
| "Given three items whose pull requests are merged" | the same |
| "Given a session at work, When start throws" | the same |
| "When craftory is killed by a signal it cannot see" | the same, for the `start` of the real entry |
| "Given a command that does not exist" | no line is printed: `never so: () => scene.printed().includes(told)` |

**GUARD**, in the same diff — "Given a project that does not keep the machine awake": it passes, as `start` never runs a command today. It holds the setting from the GREEN on.

<!-- diff 4-red -->
```diff
diff --git a/test/awake.test.ts b/test/awake.test.ts
new file mode 100644
index 0000000..93b45ce
--- /dev/null
+++ b/test/awake.test.ts
@@ -0,0 +1,195 @@
+import { spawn } from 'node:child_process';
+import { once } from 'node:events';
+import { mkdirSync } from 'node:fs';
+import { join } from 'node:path';
+import { afterEach, describe, expect, it } from 'vitest';
+import { registerProject } from '../src/registry.ts';
+import { type Start, start } from '../src/start.ts';
+import { caffeinated, running, stubCaffeinate, until } from './caffeinate.ts';
+import { keepCheck } from './claude.ts';
+import {
+  nextPolls,
+  openScene,
+  PULL_REQUEST,
+  type Scene,
+  sessionIdOf,
+  toEnd,
+} from './scene.ts';
+import { endTurn, writeStatus } from './session.ts';
+
+const ENTRY = join(import.meta.dirname, '..', 'craftory.ts');
+const ARGUMENTS = `-i -w ${process.pid}`;
+const ABSENT = '/absent/caffeinate';
+const FINISHED = `FINISHED ${PULL_REQUEST}\n`;
+const NOT_MERGED = `BLOCKED integrate: not merged ${PULL_REQUEST}\n`;
+const POLLS_PER_LOOK = 5;
+const MERGE_POLLS = 60;
+
+describe('the machine while craftory start runs', () => {
+  let scene: Scene;
+
+  const watched = (): Start => ({
+    ...scene.run,
+    caffeinate: stubCaffeinate(scene.root),
+  });
+
+  const endFirstSession = (status: string): void => {
+    const launch = scene.launchesOf('T-001')[0] ?? [];
+    endTurn(launch, sessionIdOf(1));
+    writeStatus(launch, status);
+  };
+
+  const isHeld = (): boolean => running(scene.root).length === 1;
+  const isFree = (): boolean => running(scene.root).length === 0;
+
+  afterEach(() => scene.close());
+
+  it('Given a session at work, When start waits for its status, Then the system command runs', async () => {
+    // Arrange
+    const sut = start;
+    scene = openScene('working', 'OPEN');
+
+    // Act
+    void sut(watched());
+
+    // Assert
+    await until(isHeld);
+    expect(caffeinated(scene.root).map(({ args }) => args)).toEqual([
+      ARGUMENTS,
+    ]);
+  });
+
+  it('Given a session that waits for the owner, When start has told the ask, Then the same command still runs', async () => {
+    // Arrange
+    const sut = start;
+    scene = openScene('waiting: sandbox request');
+
+    // Act
+    void sut(watched());
+    await until(isHeld);
+    await nextPolls(POLLS_PER_LOOK + 1);
+
+    // Assert
+    expect(scene.kinds()).toContain('ask');
+    expect(running(scene.root)).toHaveLength(1);
+    expect(caffeinated(scene.root)).toHaveLength(1);
+  });
+
+  it('Given a session that has ended, When start waits for the merge of its pull request, Then no command runs until the next session', async () => {
+    // Arrange
+    const sut = start;
+    scene = openScene('working', 'OPEN');
+    const started = sut(watched());
+    await until(isHeld);
+
+    // Act
+    endFirstSession(NOT_MERGED);
+    await nextPolls(1);
+
+    // Assert
+    await until(isFree);
+    expect(scene.kinds()).toContain('awaiting-merge');
+    await nextPolls(MERGE_POLLS);
+    expect(caffeinated(scene.root)).toHaveLength(1);
+    scene.decide('MERGED');
+    expect(await toEnd(started)).toBe('ended');
+    expect(scene.cleanups()).toHaveLength(1);
+    expect(caffeinated(scene.root)).toHaveLength(2);
+    await until(isFree);
+  });
+
+  it('Given three items whose pull requests are merged, When start builds them, Then one command runs from the first session to the end', async () => {
+    // Arrange
+    const sut = start;
+    scene = openScene('working');
+    const started = sut(watched());
+    await until(isHeld);
+
+    // Act
+    endFirstSession(FINISHED);
+    const end = await toEnd(started);
+
+    // Assert
+    expect(end).toBe('ended');
+    expect(scene.launchesOf('T-003')).toHaveLength(1);
+    expect(caffeinated(scene.root)).toHaveLength(1);
+    await until(isFree);
+  });
+
+  it('Given a session at work, When start throws, Then no command runs any more', async () => {
+    // Arrange
+    const sut = start;
+    scene = openScene('working');
+    const started = sut(watched());
+    await until(isHeld);
+
+    // Act
+    scene.append({ kind: 'start', path: scene.path, origin: 'cli' });
+    const end = await toEnd(started);
+
+    // Assert
+    expect(end).toBe('a newer craftory start took over toy');
+    await until(isFree);
+  });
+
+  it('Given a session at work, When craftory is killed by a signal it cannot see, Then the command ends', async () => {
+    // Arrange
+    const sut = ENTRY;
+    scene = openScene('working');
+    const { root, path, run } = scene;
+    const home = join(root, '.craftory');
+    mkdirSync(home);
+    keepCheck(home);
+    registerProject(home, run.project);
+    stubCaffeinate(root);
+    const child = spawn(process.execPath, [sut, 'start', 'T-001'], {
+      cwd: path,
+      env: { HOME: root, PATH: `${root}:${process.env.PATH}` },
+      stdio: 'ignore',
+    });
+    await until(isHeld);
+
+    // Act
+    child.kill('SIGKILL');
+    await once(child, 'exit');
+
+    // Assert
+    await until(isFree);
+    expect(caffeinated(root).map(({ args }) => args)).toEqual([
+      `-i -w ${child.pid}`,
+    ]);
+  });
+
+  it('Given a project that does not keep the machine awake, When start builds its items, Then the command is never run', async () => {
+    // Arrange
+    const sut = start;
+    scene = openScene('faithful');
+    const project = { ...scene.run.project, keepAwake: 'never' } as const;
+
+    // Act
+    const end = await toEnd(sut({ ...watched(), project }));
+
+    // Assert
+    expect(end).toBe('ended');
+    expect(scene.launchesOf('T-003')).toHaveLength(1);
+    expect(caffeinated(scene.root)).toEqual([]);
+  });
+
+  it('Given a command that does not exist, When start builds its items, Then one line says why the machine may sleep, and each item is built', async () => {
+    // Arrange
+    const sut = start;
+    scene = openScene('working');
+    const started = sut({ ...scene.run, caffeinate: ABSENT });
+    const told = `the machine may sleep: spawn ${ABSENT} ENOENT`;
+    await until(() => scene.printed().includes(told));
+
+    // Act
+    endFirstSession(FINISHED);
+    const end = await toEnd(started);
+
+    // Assert
+    expect(end).toBe('ended');
+    expect(scene.launchesOf('T-003')).toHaveLength(1);
+    expect(scene.printed().filter((line) => line === told)).toHaveLength(1);
+  });
+});
diff --git a/test/scene.ts b/test/scene.ts
index 7d0d7eb..c4afb0f 100644
--- a/test/scene.ts
+++ b/test/scene.ts
@@ -13,6 +13,7 @@ import { vi } from 'vitest';
 import type * as Journal from '../src/journal.ts';
 import type { JournalEvent, Transition } from '../src/journal.ts';
 import type { Start } from '../src/start.ts';
+import { NO_HOLD } from './caffeinate.ts';
 import { type Call, calls, keepCheck, stubClaude } from './claude.ts';
 import { stubGh } from './gh.ts';
 import { createAuthor, git, publish, remoteIn } from './git.ts';
@@ -114,6 +115,7 @@ export const openScene = (
   cutAt(undefined);
 
   const run: Start = {
+    ...NO_HOLD,
     claude: stubClaude(root, mode, FULL_ID),
     gh: stubGh(root, { state, url: PULL_REQUEST }),
     home,
diff --git a/test/start.test.ts b/test/start.test.ts
index dd8936c..a7ba7d6 100644
--- a/test/start.test.ts
+++ b/test/start.test.ts
@@ -27,6 +27,7 @@ import { appendEvent, readJournal } from '../src/journal.ts';
 import { readEvents, recordEvent } from '../src/recorder.ts';
 import { type Start, start } from '../src/start.ts';
 import { createStateDir } from '../src/state-dir.ts';
+import { NO_HOLD } from './caffeinate.ts';
 import { calls, keepCheck, stubClaude } from './claude.ts';
 import { ghCalls, stubGh } from './gh.ts';
 import { createAuthor, git, publish, remoteIn } from './git.ts';
@@ -139,6 +140,7 @@ describe('start', () => {
     vi.useFakeTimers({ toFake: ['Date', 'setTimeout'] });
     vi.spyOn(console, 'log').mockReturnValue();
     run = {
+      ...NO_HOLD,
       claude: stubClaude(root, 'ok', FULL_ID),
       gh: stubGh(
         root,
```

**2. GREEN** — `4-green`. The 8 tests pass, in 14 s.

<!-- diff 4-green -->
```diff
diff --git a/craftory.ts b/craftory.ts
index 184e394..b19be71 100755
--- a/craftory.ts
+++ b/craftory.ts
@@ -6,6 +6,7 @@ const FIRST_ARGUMENT = 2;
 
 await craftory({
   args: process.argv.slice(FIRST_ARGUMENT),
+  caffeinate: 'caffeinate',
   claude: 'claude',
   directory: process.cwd(),
   gh: 'gh',
diff --git a/src/cli.ts b/src/cli.ts
index 5916a80..d9e249f 100644
--- a/src/cli.ts
+++ b/src/cli.ts
@@ -94,6 +94,7 @@ import { statusView } from './status-view.ts';
 
 export type Invocation = {
   readonly args: readonly string[];
+  readonly caffeinate: string;
   readonly claude: string;
   readonly directory: string;
   readonly gh: string;
@@ -376,10 +377,11 @@ const runStart = (
   invocation: Invocation,
   args: readonly string[],
 ): Promise<void> => {
-  const { claude, directory, gh } = invocation;
+  const { caffeinate, claude, directory, gh } = invocation;
   const item = args.length === 0 ? undefined : itemFrom(args);
   const home = homeOf(invocation);
-  return start({ claude, gh, home, project: projectAt(home, directory), item });
+  const project = projectAt(home, directory);
+  return start({ caffeinate, claude, gh, home, project, item });
 };
 
 const hostOf = (invocation: Invocation): Host => ({
diff --git a/src/start.ts b/src/start.ts
index f679f23..359e028 100644
--- a/src/start.ts
+++ b/src/start.ts
@@ -5,6 +5,7 @@ import { readItems } from './backlog.ts';
 import { recordBacklog } from './backlog-record.ts';
 import type { Boundary } from './boundary.ts';
 import { cappedOutcome, excessOf, itemBudget, refuseSpent } from './budget.ts';
+import { type Awake, awakeBy } from './caffeinate.ts';
 import { capsOf } from './caps.ts';
 import {
   cleanupOutcome,
@@ -59,6 +60,7 @@ import {
   type StopCause,
   type Transition,
 } from './journal.ts';
+import { keepAwakeOf } from './keep-awake.ts';
 import { settleAfterExit } from './leftovers.ts';
 import { onBlockedOf } from './on-blocked.ts';
 import { cutOpenRun } from './pause.ts';
@@ -102,6 +104,7 @@ import { deliveryOf, parseStatus, type Status } from './status.ts';
 import { outcomeOf } from './vcs-host.ts';
 
 export type Start = {
+  readonly caffeinate: string;
   readonly claude: string;
   readonly gh: string;
   readonly home: string;
@@ -109,8 +112,11 @@ export type Start = {
   readonly item: string | undefined;
 };
 
-// The number of starts of the project, this one included.
-type Ordered = Start & { readonly order: number };
+type Ordered = Start & {
+  // The number of starts of the project, this one included.
+  readonly order: number;
+  readonly awake: Awake;
+};
 
 type Delivery = {
   readonly path: string;
@@ -282,18 +288,22 @@ const awaitedIn = (run: Start): AwaitingMerge | undefined => {
   return awaitedMerge(events, run.project.path);
 };
 
-const lookAtMerge = async (run: Start, merge: AwaitingMerge): Promise<void> => {
+const lookAtMerge = async (
+  run: Ordered,
+  merge: AwaitingMerge,
+): Promise<void> => {
   const outcome = deliveryOutcome(run.gh, merge);
   // Another start may have written its outcome while `gh` answered.
   if (awaitedIn(run)?.at !== merge.at) return;
   if (outcome.kind !== 'awaiting-merge')
     return appendEvent(journalPath(run.home), outcome);
+  run.awake.release();
   await delay(MERGE_POLL_INTERVAL_MS);
   // Another start may have launched an item during the delay: this throws then.
   await recordEnd(run);
 };
 
-const mergeDecided = async (run: Start): Promise<void> => {
+const mergeDecided = async (run: Ordered): Promise<void> => {
   const held = heldIn(run);
   if (held?.state !== 'waiting') return;
   tell(run.home, run.project, held);
@@ -522,7 +532,12 @@ const passStalled = async (
   await pass(run, open, boundary);
 };
 
+const stayAwake = ({ awake, project }: Ordered): void => {
+  if (keepAwakeOf(project) === 'always') awake.hold();
+};
+
 const handedOff = async (run: Ordered, stateDir: string): Promise<void> => {
+  stayAwake(run);
   let told: Told = { silence: undefined, asks: [] };
   let deadLooks = 0;
   let open = await silentRunAtNextLook(run, stateDir);
@@ -777,12 +792,9 @@ const recordStart = ({ home, project }: Start): void =>
     origin: 'cli',
   });
 
-export const start = async (asked: Start): Promise<void> => {
-  const { claude, home, project, item } = asked;
+const buildProject = async (run: Ordered): Promise<void> => {
+  const { claude, home, project, item } = run;
   const { path } = project;
-  capsOf(project);
-  recordStart(asked);
-  const run = { ...asked, order: startsOf(asked) };
   await findLaunched(claude, home, path);
   const last = unsettledRun(home, path);
   const ended = unsettledHandOff(home, path) ?? awaitedIn(run);
@@ -799,3 +811,14 @@ export const start = async (asked: Start): Promise<void> => {
   if (named !== undefined) return buildFrom(run, scope, named);
   return buildNext(run, scope);
 };
+
+export const start = async (asked: Start): Promise<void> => {
+  capsOf(asked.project);
+  recordStart(asked);
+  const awake = awakeBy(asked.caffeinate);
+  try {
+    await buildProject({ ...asked, order: startsOf(asked), awake });
+  } finally {
+    awake.release();
+  }
+};
```

**3. GUARD** — test/start.test.ts and test/cli.test.ts pass before and after. Each other scene runs on `NO_HOLD`, whose command ends at once.

**4. REFACTOR** — none.

### Gate

`npx tsc --noEmit && npx biome check craftory.ts src/start.ts src/cli.ts test/awake.test.ts test/scene.ts test/start.test.ts && npx vitest run test/awake.test.ts test/start.test.ts test/cli.test.ts`

### Commit

`feat: keep the machine awake while a session works or an ask is pending`

# Plan — cli-check-says-what-resume-did

> Source: design doc `docs/design/cli-check-says-what-resume-did.md` · Rulings `R-424 to R-431`
> The plan is the implementation script AND the knowledge handoff. Part agents start
> with zero context: whatever a part block omits is paid later as agent rediscovery.

One part, one commit, one PR.

```
 1 GUARD     two error texts and the note at the terminal are pinned     green on the code of today
 2 REFACTOR  session-host.ts runs claude through answerOf                green, same behaviour
 3 RED       the copy says what claude printed                           8 tests fail
 4 GREEN     cli-check.ts: copiedFailure, and the version handed down    green

 claude --bg --resume <full id>   answers c0b1c0b1, not aaaaaaa1
   today   "the settings of a session do not survive its resume"                          fix: install 2.1.358
   after   "the resume of a session started a copy of it, and claude said: note: could …" fix: look in ~/.claude/sessions …
```

Why one: the change touches 6 files, the most that a part holds, and has one RED→GREEN cycle. A first part with `src/session-host.ts` alone
would export `startBackground` before any module calls it.

The steps were built in this order in a throwaway copy, from the diffs below. Each result that this page states was seen there.
The diffs were then taken out of this page with the command below and applied to the code of the branch: they give that same code.
Stryker and the whole suite (`npm test`) were not run: the session runs them after the part.

Rules:

- Do the steps in their order. Apply a diff, run what its step names, compare with the stated result, then go on.
- Each diff has a name, in the comment above it. Take it out with the command below, and do not retype it.
- When a diff does not apply, stop and report it. Do not adapt it by guess.
- Vitest does not check types: the gate does.
- Functions of 20 lines at most, nesting at most 2, no boolean parameter, named constants, immutable values, no `any`, no type escape, no suppression comment, no swallowed error, command-query separation.
- A comment only says why. Titles are Given/When/Then, the body is `// Arrange`, `// Act`, `// Assert`, the subject is `sut`.
- Tests run on the stubs, in a temp home. Never start a live session, never run a craftory command, and never touch the real home.
- Never touch src/processes.ts.
- Run the gate of the part, not `npm test` nor the mutation tests. The gate has no `--coverage`. Give it a timeout of 10 minutes.
- No backlog, ruling, requirement or phase number in code, comments, titles or the commit. An id such as T-001 as test data is fine.
- A `git diff` or a `git show` needs `--no-ext-diff` right after its verb, with literal arguments.
- Stage the files of the part by name. The commit is one line: no body, no trailer. Do not edit BACKLOG.md, docs/RULINGS.md, docs/PRD.md, docs/lessons or the design.

```sh
# the diff named 1-guard, into a file outside the working tree, then applied from the root
name=1-guard; out="$(mktemp -d)/$name.diff"
awk -v m="<!-- diff $name -->" '$0==m{f=1;next} f&&/^```$/{exit} f&&!/^```diff$/' docs/plan/cli-check-says-what-resume-did.md > "$out"
git apply "$out"
```

Where each requirement is proven:

| Requirement | Test |
|---|---|
| R1, the copy and what `claude` printed | test/cli-check.test.ts: "Given a CLI of version $version whose resume answers another id and prints a note", four exact failures; "Given a resume that answers another id and prints nothing" |
| R2, `cli-check.json` | the same, and "Given a kept pass, a refused push and a CLI that resumes a session as a copy" of test/cli.test.ts |
| R2, the journal and the line of `start` | test/cli-check.test.ts: "Given a CLI that resumes a session as a copy, When start is called" |
| R2, `preflight` | test/cli.test.ts: the same title as above, its printed rows |
| R3, no install on a tested version | the rows 2.1.356 and 2.1.358, exact fix |
| R4, the same id with lost settings | test/cli-check.test.ts: the rows `resumed-hookless` and `resumed-envless`, which do not change |
| R5, a run keeps its output, its errors and the terminal | step 1, and the tests of test/session-host.test.ts that do not change |

**For the session, after the part.** F-062 is ticked in BACKLOG.md by the session, as the design says. Five lines cited by `evidence:` in
docs/lessons move. Their text does not change:

| Lesson | Cites today | After the part |
|---|---|---|
| 001 | test/cli.test.ts:3240 | 3241 |
| 006 | src/cli-check.ts:123 | 126 |
| 006 | src/session-host.ts:160 | 184 |
| 006 | test/session-host.test.ts:448 | 477 |
| 006 | test/cli-check.test.ts:249 and 275 | 314 and 340 |

test/claude-stub.ts:61 (006) and the three lines of test/cli.test.ts that 002 cites, with the one that 003 cites, stay where they are.

## Part 1 — A copy started by the resume of the check says so, with the words of claude

### Context

**What it gives.** When the resume of the check session answers another id, the failure says that a copy was started, holds what `claude`
printed on its standard error, and its fix names the torn file to look for. The install is in that fix on an untested version only.

**Files to edit**, these six and no other:

- `src/session-host.ts`: new `answerOf` (internal), new `startBackground` (exported), the types `Answer` and `Started`. `runClaude` and `background` go through them. The import of `execFileSync` goes.
- `src/cli-check.ts`: new `REPAIR` and `copiedFailure`; `probe`, `failureOf` and `checkCli` hand the version down. `LOST_BY_RESUME` stays, for `lookAtResume` only.
- `test/claude-stub.ts`: in `resumeCheck`, the mode `copying` prints the note on its standard error. Its comment, line 62, says so.
- `test/session-host.test.ts`: one test more, and two that take an exact error.
- `test/cli-check.test.ts`: the constants `REPAIR` and `COPIED`, two rows that change, a table of four versions and one test more.
- `test/cli.test.ts`: the `preflight` test on the mode `copying`.

**Signatures.**

```ts
// src/session-host.ts, unchanged for their callers
const runClaude = (claude: string, checkout: string, args: readonly string[]): string
export const background = (claude: string, path: string, args: readonly string[]): string
// new
const answerOf = (claude: string, checkout: string, args: readonly string[]): Answer          // { stdout, stderr }
export const startBackground = (claude: string, path: string, args: readonly string[]): Started // { shortId, note }

// src/cli-check.ts, as they stand
const probe = async (cli: Cli, directory: string): Promise<Failure | undefined>
const failureOf = async (cli: Cli): Promise<Failure | undefined>
// after
const probe = async (cli: Cli, version: string): Promise<Failure | undefined>   // makes its directory itself
const failureOf = async (cli: Cli, version: string): Promise<Failure | undefined>
const copiedFailure = (version: string, note: string): Failure                  // new
```

**Public surface.** One new exported symbol, `startBackground`: **internal**. src/cli-check.ts is its only caller outside its file. The package
is private, with no barrel, API report or README, and no switch reads a new value: no surface gate is owed. `Answer` and `Started` are not exported.
What the owner reads is the new problem and its fix, through code that does not change: `refuseFailingCli` in src/start.ts, `showFailure`
in src/cli.ts, and src/status-view.ts.

**What to know.**

- `execFileSync` already writes the standard error of its command with `process.stderr.write`, in this process. So the spy of step 1 sees it before and after.
- `spawnSync` gives `null` as `stderr` when the program did not start: `error` is thrown before the write.
- One case differs, outside the eight of the design: a command that prints over 1 MiB on its output. It throws the same `ENOBUFS`, but its standard error no longer reaches the terminal. Keep the code of the design.
- `execFileSync` adds `status`, `stderr` and `pid` to its error, and Vitest compares them with `toThrow(new Error(…))`. Hence `expect.objectContaining({ message })` in step 1.
- A failed command with nothing on its standard error has no line end in its message. The check hides it, as `printable` trims: only test/session-host.test.ts sees it.
- `stubClaude` writes a shell wrapper whose last line starts with `exec`. A test that answers before the stub replaces that first `exec` by its own line and `exec`.
- The stub gives `aaaaaaa1` to its first session, and `c0b1c0b1` to a copy. Its mode `copied` is another one, for the resume of a run: it does not change.
- `thenStopped` stops the id that the resume answered: the copy is stopped, as today.
- The notes of the stub show in the output of Vitest, as the refusals of `untrusted` already do.

**Two tests of the design are not new ones.** test/session-host.test.ts already has a claude that does not exist, and one that fails and prints
nothing. Each takes the title and the exact message of the design, and keeps what it proved.

### TDD steps

**1. GUARD** — `1-guard`. Run test/session-host.test.ts: 41 of 41 pass, on the code of today. These tests pin what step 2 must keep.

| Test | Why it passes today |
|---|---|
| "Given a claude that does not exist, When a session is launched" | `execFileSync` throws `spawnSync <path> ENOENT`, with its code |
| "Given a claude that fails and prints nothing, When a session is stopped" | its message is `Command failed: <path> stop 12c837a3`, with no line end |
| "Given a claude that prints a note on its standard error, When a session is resumed" | `execFileSync` passes the text on to `process.stderr.write` |

<!-- diff 1-guard -->
```diff
diff --git a/test/session-host.test.ts b/test/session-host.test.ts
index ef7d591..fb9096e 100644
--- a/test/session-host.test.ts
+++ b/test/session-host.test.ts
@@ -3,6 +3,7 @@ import {
   mkdirSync,
   mkdtempSync,
   readdirSync,
+  readFileSync,
   realpathSync,
   rmSync,
   writeFileSync,
@@ -189,13 +190,17 @@ describe('launchSession', () => {
     },
   );
 
-  it('Given a missing claude, When a session is launched, Then it throws ENOENT', () => {
+  it('Given a claude that does not exist, When a session is launched, Then the error names the missing program', () => {
     // Arrange
     const sut = launchSession;
+    const claude = join(root, 'missing');
 
     // Act / Assert
-    expect(() => sut(launch(join(root, 'missing')))).toThrow(
-      expect.objectContaining({ code: 'ENOENT' }),
+    expect(() => sut(launch(claude))).toThrow(
+      expect.objectContaining({
+        code: 'ENOENT',
+        message: `spawnSync ${claude} ENOENT`,
+      }),
     );
   });
 });
@@ -237,7 +242,7 @@ describe('stopSession', () => {
     ]);
   });
 
-  it('Given a session that cannot be stopped, When it is stopped, Then it throws and nothing is journaled', () => {
+  it('Given a claude that fails and prints nothing, When a session is stopped, Then the error is the failed command alone and nothing is journaled', () => {
     // Arrange
     const sut = stopSession;
     const claude = stubClaude(root, 'unstoppable', FULL_ID);
@@ -245,7 +250,11 @@ describe('stopSession', () => {
     // Act / Assert
     expect(() =>
       sut(claude, root, { path: checkout, shortId: SHORT_ID }, 'pause'),
-    ).toThrow('Command failed');
+    ).toThrow(
+      expect.objectContaining({
+        message: `Command failed: ${claude} stop ${SHORT_ID}`,
+      }),
+    );
     expect(readdirSync(root)).not.toContain('journal');
   });
 });
@@ -262,6 +271,7 @@ describe('resumeSession', () => {
   const lines = () => readJournal(join(root, 'journal'));
   const at = expect.any(String);
   const RETRY = { cause: 'retry', message: 'The key is rotated.' } as const;
+  const NOTE = `note: session ${SHORT_ID} woke`;
 
   beforeEach(() => {
     root = realpathSync(mkdtempSync(join(tmpdir(), 'craftory-test-')));
@@ -270,6 +280,7 @@ describe('resumeSession', () => {
   });
 
   afterEach(() => {
+    vi.restoreAllMocks();
     rmSync(root, { recursive: true, force: true });
   });
 
@@ -307,6 +318,24 @@ describe('resumeSession', () => {
     ]);
   });
 
+  it('Given a claude that prints a note on its standard error, When a session is resumed, Then the note reaches the terminal', () => {
+    // Arrange
+    const sut = resumeSession;
+    const claude = stubClaude(root, 'exited', FULL_ID);
+    const stub = readFileSync(claude, 'utf8');
+    writeFileSync(
+      claude,
+      stub.replace('exec', () => `echo '${NOTE}' >&2\nexec`),
+    );
+    const terminal = vi.spyOn(process.stderr, 'write').mockReturnValue(true);
+
+    // Act
+    sut(claude, root, session(), RETRY);
+
+    // Assert
+    expect(terminal.mock.calls).toEqual([[`${NOTE}\n`]]);
+  });
+
   it('Given a claude that refuses, When a session is resumed, Then it throws and the resume is journaled', () => {
     // Arrange
     const sut = resumeSession;
```

**2. REFACTOR, under these guards** — `2-host`. Run the three test files: 334 of 334 pass, and the type check passes.

<!-- diff 2-host -->
```diff
diff --git a/src/session-host.ts b/src/session-host.ts
index 78c7672..4eda46b 100644
--- a/src/session-host.ts
+++ b/src/session-host.ts
@@ -1,4 +1,4 @@
-import { execFileSync, spawnSync } from 'node:child_process';
+import { spawnSync } from 'node:child_process';
 import { journalPath } from './home.ts';
 import {
   appendEvent,
@@ -29,6 +29,9 @@ type Resume = {
   readonly boundary?: string;
 };
 type DeadSession = StoppedSession & { readonly fullId: string };
+type Answer = { readonly stdout: string; readonly stderr: string };
+// The note is what claude said of the start on its standard error.
+type Started = { readonly shortId: string; readonly note: string };
 
 export type ListedSession = {
   readonly id?: string;
@@ -60,16 +63,28 @@ export const nextName = (
 ): string =>
   [name, purpose, nextSequence(journalPath(home))].join(NAME_SEPARATOR);
 
-const runClaude = (
+// The standard error still goes to the terminal: the owner sees what claude says of a run.
+const answerOf = (
   claude: string,
   checkout: string,
   args: readonly string[],
-): string =>
-  execFileSync(claude, args, {
+): Answer => {
+  const { error, status, stdout, stderr } = spawnSync(claude, args, {
     cwd: checkout,
-    // Explicit utf8 types the output as a string; a Buffer parses to the same value.
     encoding: 'utf8',
   });
+  if (error) throw error;
+  process.stderr.write(stderr);
+  if (status === 0) return { stdout, stderr };
+  const command = [claude, ...args].join(' ');
+  throw new Error(`Command failed: ${command}${stderr && `\n${stderr}`}`);
+};
+
+const runClaude = (
+  claude: string,
+  checkout: string,
+  args: readonly string[],
+): string => answerOf(claude, checkout, args).stdout;
 
 const shortIdOf = (output: string): string => {
   const shortId = BACKGROUNDED.exec(output)?.[1];
@@ -78,12 +93,21 @@ const shortIdOf = (output: string): string => {
   return shortId;
 };
 
+export const startBackground = (
+  claude: string,
+  path: string,
+  args: readonly string[],
+): Started => {
+  const { stdout, stderr } = answerOf(claude, path, ['--bg', ...args]);
+  return { shortId: shortIdOf(stdout), note: stderr };
+};
+
 // Answers the short id of the session it started.
 export const background = (
   claude: string,
   path: string,
   args: readonly string[],
-): string => shortIdOf(runClaude(claude, path, ['--bg', ...args]));
+): string => startBackground(claude, path, args).shortId;
 
 export const endSession = (
   claude: string,
```

**3. RED** — `3-red`. Run the three test files: 8 of 339 fail. In each of the 8, `probe` gives `LOST_BY_RESUME` for another id: the problem
is `the settings of a session do not survive its resume`, and the fix is the install.

| File | Tests that fail |
|---|---|
| test/cli-check.test.ts | "Given a CLI of version … whose resume answers another id and prints a note", the 4 rows |
| the same | "Given a resume that answers another id and prints nothing" |
| the same | "Given a CLI in mode copying" and "Given a CLI that resumes a session as a copy, When start is called" |
| test/cli.test.ts | "Given a kept pass, a refused push and a CLI that resumes a session as a copy, When preflight runs" |

<!-- diff 3-red -->
```diff
diff --git a/test/claude-stub.ts b/test/claude-stub.ts
index e7bea22..ec498c4 100644
--- a/test/claude-stub.ts
+++ b/test/claude-stub.ts
@@ -59,7 +59,7 @@ appendFileSync(
 // The other modes are the same as `faithful`, but for a check session, which has no prompt.
 // Modes `hookless` and `envless`: its hooks do not run, or get no env. With `resumed-`, at its resume only.
 // Mode `late`: its first listing has no pid.
-// Mode `copying`: its resume starts a copy, whose hooks run: only the id tells it.
+// Mode `copying`: its resume starts a copy, whose hooks run, and says so on its standard error, as the real CLI.
 const RESUMED = 'resumed-';
 const CHECKED = [
   'hookless',
@@ -143,6 +143,10 @@ const startCheck = (launch: readonly string[], moment = ''): void => {
 
 const resumeCheck = (launch: readonly string[], id: string): void => {
   const answered = mode === 'copying' ? COPY_ID : id;
+  if (mode === 'copying')
+    process.stderr.write(
+      `note: could not check whether session ${id} is running, so this started a copy as ${COPY_ID}.\n`,
+    );
   process.stdout.write(`backgrounded · ${answered} · resumed\n`);
   startCheck(launch, RESUMED);
 };
diff --git a/test/cli-check.test.ts b/test/cli-check.test.ts
index 7bb01efe..01583b9 100644
--- a/test/cli-check.test.ts
+++ b/test/cli-check.test.ts
@@ -52,6 +52,12 @@ const LOST = {
   problem: 'the settings of a session do not survive its resume',
   fix: INSTALL,
 };
+const REPAIR =
+  'look in ~/.claude/sessions for a .json file that does not parse and repair it: the one cause seen so far in this check';
+const COPIED = {
+  problem: `the resume of a session started a copy of it, and claude said: note: could not check whether session ${SHORT_ID} is running, so this started a copy as ${COPY_ID}.`,
+  fix: REPAIR,
+};
 const UNLISTED =
   'claude agents does not show the name, sessionId and pid of a session';
 
@@ -228,7 +234,7 @@ describe('the check of a CLI', () => {
     { mode: 'envless', failure: NO_ENV, stopped: [SHORT_ID] },
     { mode: 'resumed-hookless', failure: LOST, stopped: [SHORT_ID, SHORT_ID] },
     { mode: 'resumed-envless', failure: LOST, stopped: [SHORT_ID, SHORT_ID] },
-    { mode: 'copying', failure: LOST, stopped: [SHORT_ID, COPY_ID] },
+    { mode: 'copying', failure: COPIED, stopped: [SHORT_ID, COPY_ID] },
   ])(
     'Given a CLI in mode $mode, When it is checked, Then its failure is kept and each session that it started is stopped',
     async ({ mode, failure, stopped }) => {
@@ -245,6 +251,65 @@ describe('the check of a CLI', () => {
     },
   );
 
+  it.each([
+    { version: '2.1.356', kept: '2.1.356', told: 'the repair', fix: REPAIR },
+    { version: '2.1.358', kept: '2.1.358', told: 'the repair', fix: REPAIR },
+    {
+      version: '2.1.359',
+      kept: '2.1.359',
+      told: 'the repair or the install',
+      fix: `${REPAIR}, or ${INSTALL}`,
+    },
+    {
+      version: 'a CLI',
+      kept: 'unknown',
+      told: 'the repair or the install',
+      fix: `${REPAIR}, or ${INSTALL}`,
+    },
+  ])(
+    'Given a CLI of version $version whose resume answers another id and prints a note, When it is checked, Then the failure holds the note and its fix is $told',
+    async ({ version, kept, fix }) => {
+      // Arrange
+      const sut = checkCli;
+      const cli = cliOn('copying');
+      stubClaude(root, 'copying', FULL_ID, undefined, version);
+
+      // Act
+      const end = await toEnd(sut(cli));
+
+      // Assert
+      expect(end).toBe('ended');
+      expect(lastCheck(home)).toEqual({
+        version: kept,
+        failure: { ...COPIED, fix },
+      });
+    },
+  );
+
+  it('Given a resume that answers another id and prints nothing, When the CLI is checked, Then the failure says that claude said nothing and the copy is stopped', async () => {
+    // Arrange
+    const sut = checkCli;
+    const cli = cliOn('faithful');
+    const stub = readFileSync(cli.claude, 'utf8');
+    const answer = `[ "$2" = --resume ] && echo 'backgrounded · ${COPY_ID} · resumed' && exit 0`;
+    writeFileSync(
+      cli.claude,
+      stub.replace('exec', () => `${answer}\nexec`),
+    );
+
+    // Act
+    const end = await toEnd(sut(cli));
+
+    // Assert
+    expect(end).toBe('ended');
+    expect(lastCheck(home)?.failure).toEqual({
+      problem:
+        'the resume of a session started a copy of it, and claude said: nothing',
+      fix: REPAIR,
+    });
+    expect(stops()).toEqual([SHORT_ID, COPY_ID]);
+  });
+
   it.each(['faithful', 'late'])(
     'Given a session in mode %s whose process lives on after its stop, When the CLI is checked, Then the resume waits for the exit',
     async (mode) => {
@@ -513,7 +578,7 @@ describe('a start that checks its CLI', () => {
     },
     { fault: 'runs no hook', mode: 'hookless', ...NO_HOOK },
     { fault: 'gives no env to a hook', mode: 'envless', ...NO_ENV },
-    { fault: 'resumes a session as a copy', mode: 'copying', ...LOST },
+    { fault: 'resumes a session as a copy', mode: 'copying', ...COPIED },
   ])(
     'Given a CLI that $fault, When start is called, Then it throws the problem, tells the project as halted with the fix and launches no item',
     async ({ mode, listed, problem, fix }) => {
diff --git a/test/cli.test.ts b/test/cli.test.ts
index d67c0dc..21fa29d 100644
--- a/test/cli.test.ts
+++ b/test/cli.test.ts
@@ -3028,7 +3028,7 @@ describe('craftory', () => {
       ]);
     });
 
-    it('Given a kept pass, a refused push and a CLI that loses the settings of a session, When preflight runs, Then the lost settings are one more row and the failure replaces the pass', async () => {
+    it('Given a kept pass, a refused push and a CLI that resumes a session as a copy, When preflight runs, Then the copy, with the note of claude, is one more row and the failure replaces the pass', async () => {
       // Arrange
       const sut = craftory;
       writeManifest(...DECLARATION.slice(1));
@@ -3036,9 +3036,10 @@ describe('craftory', () => {
       await invoke('policy', 'push=never');
       keepCheck(home);
       print.mockClear();
-      const problem = 'the settings of a session do not survive its resume';
+      const problem =
+        'the resume of a session started a copy of it, and claude said: note: could not check whether session aaaaaaa1 is running, so this started a copy as c0b1c0b1.';
       const fix =
-        'install a tested version: claude install 2.1.358, or npm install -g @anthropic-ai/claude-code@2.1.358 when npm installed it; DISABLE_AUTOUPDATER=1 in the env of ~/.claude/settings.json keeps it';
+        'look in ~/.claude/sessions for a .json file that does not parse and repair it: the one cause seen so far in this check';
 
       // Act / Assert
       await expect(sut(ready('copying'))).rejects.toThrow(
```

**4. GREEN** — `4-green`. Run the three test files: 339 of 339 pass.

<!-- diff 4-green -->
```diff
diff --git a/src/cli-check.ts b/src/cli-check.ts
index 3c83fc5..ba20134 100644
--- a/src/cli-check.ts
+++ b/src/cli-check.ts
@@ -12,6 +12,7 @@ import {
   type ListedSession,
   listedAs,
   sessionArgs,
+  startBackground,
 } from './session-host.ts';
 import { probeSettings } from './session-settings.ts';
 import { newStateDir } from './state-dir.ts';
@@ -50,6 +51,8 @@ const LOST_BY_RESUME: Failure = {
   problem: 'the settings of a session do not survive its resume',
   fix: INSTALL,
 };
+const REPAIR =
+  'look in ~/.claude/sessions for a .json file that does not parse and repair it: the one cause seen so far in this check';
 
 export const versionOf = (claude: string): string => {
   const { status, stdout } = spawnSync(claude, ['--version'], {
@@ -149,6 +152,11 @@ const lookAtResume = async (
   return second === directory ? undefined : LOST_BY_RESUME;
 };
 
+const copiedFailure = (version: string, note: string): Failure => ({
+  problem: `the resume of a session started a copy of it, and claude said: ${printable(note) || 'nothing'}`,
+  fix: TESTED_VERSIONS.includes(version) ? REPAIR : `${REPAIR}, or ${INSTALL}`,
+});
+
 const thrownFailure = (what: string, error: unknown): Failure => {
   const { message } = error as Error;
   return {
@@ -185,9 +193,10 @@ const thenStopped = async <Seen>(
 
 const probe = async (
   cli: Cli,
-  directory: string,
+  version: string,
 ): Promise<Failure | undefined> => {
-  const { claude, project } = cli;
+  const { claude, home, project } = cli;
+  const directory = newStateDir(home);
   const shortId = launch(cli, directory);
   if (typeof shortId !== 'string') return shortId;
   const first = await thenStopped(cli, shortId, () =>
@@ -196,16 +205,22 @@ const probe = async (
   if ('problem' in first) return first;
   // Resumed before its process has exited, the session would start a copy.
   await exited(first.pid);
-  const resumed = background(claude, project.path, ['--resume', first.fullId]);
-  return thenStopped(cli, resumed, async () =>
-    resumed === shortId ? lookAtResume(directory) : LOST_BY_RESUME,
+  const args = ['--resume', first.fullId];
+  const resumed = startBackground(claude, project.path, args);
+  return thenStopped(cli, resumed.shortId, async () =>
+    resumed.shortId === shortId
+      ? lookAtResume(directory)
+      : copiedFailure(version, resumed.note),
   );
 };
 
 // Thrown, an error would leave the pass of an older check for the next launch.
-const failureOf = async (cli: Cli): Promise<Failure | undefined> => {
+const failureOf = async (
+  cli: Cli,
+  version: string,
+): Promise<Failure | undefined> => {
   try {
-    return await probe(cli, newStateDir(cli.home));
+    return await probe(cli, version);
   } catch (error) {
     return thrownFailure('the check of the CLI ended with an error', error);
   }
@@ -215,7 +230,7 @@ export const checkCli = async (cli: Cli): Promise<void> => {
   const { claude, home } = cli;
   // Read first: an update during the check is then seen at the next launch.
   const version = versionOf(claude);
-  const failure = await failureOf(cli);
+  const failure = await failureOf(cli, version);
   const check: CliCheck = { version, ...(failure && { failure }) };
   writeFileSync(checkPath(home), JSON.stringify(check));
 };
```

**5. REFACTOR.** Nothing more: `probe` and `answerOf` stay under 20 lines.

**Mutants.** 24 were set by hand on the code after step 4, and all were killed. Do not set them again. One test that fails, for each:

| Mutant | Killed by |
|---|---|
| `TESTED_VERSIONS.includes(version)` is `true` | the rows 2.1.359 and "a CLI" of the table of versions |
| it is `false` | the rows 2.1.356 and 2.1.358 |
| `'nothing'` is empty | "Given a resume that answers another id and prints nothing" |
| `\|\|` is `&&`; no `printable`; the problem is empty | the table of versions |
| `REPAIR` is empty; the fix with the install is empty | the table of versions: each row, and its last two |
| `resumed.shortId === shortId` is `true` | the table of versions |
| it is `false` | "Given a CLI whose version cannot be read and a pass kept for such a CLI", and 13 more |
| `if (error)` is `false` | "Given a claude that does not exist, When a session is launched" |
| no `process.stderr.write` | "Given a claude that prints a note on its standard error, When a session is resumed" |
| `status === 0` is `true` | "Given a claude that fails and prints nothing, When a session is stopped" |
| it is `false`; the answer is `{}` | "Given a project and a home with no journal, When a session is launched" |
| the words of the command are joined by nothing | "Given a claude that fails and prints nothing" |
| `stderr &&` is `stderr \|\|`, or is gone | "Given a claude that fails and prints nothing": a line end is added |
| the standard error is not in the message; the message is empty | "Given a claude that refuses, When a session is resumed" |
| no options for `spawnSync`, or an empty encoding | "Given a claude that prints a note on its standard error" |
| the note is empty | the table of versions |
| `--bg` is empty | "Given a project, When a session is launched" |

### Gate

```sh
npx tsc --noEmit && npx biome check src/session-host.ts src/cli-check.ts test/claude-stub.ts test/session-host.test.ts test/cli-check.test.ts test/cli.test.ts && npx vitest run test/session-host.test.ts test/cli-check.test.ts test/cli.test.ts test/craft.test.ts test/start.test.ts test/pause.test.ts test/retry.test.ts test/discard.test.ts test/hand-off.test.ts test/crash.test.ts test/stall.test.ts test/status-view.test.ts
```

Seen in the throwaway copy: exit 0, 12 files, 724 of 724 tests, 125 s. The nine other files run the callers of the session host.

### Commit

`fix: say that the resume of a CLI check started a copy, and what claude said`

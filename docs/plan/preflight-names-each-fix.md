# Plan — preflight-names-each-fix

> Source: design doc `docs/design/preflight-names-each-fix.md` · Rulings `R-252 to R-261`
> The plan is the implementation script AND the knowledge handoff. Part agents start
> with zero context: whatever a part block omits is paid later as agent rediscovery.
> `plan-lint.sh` enforces the schema below — the plan phase cannot close without it.

Three parts, one after the other, in one working tree and one PR.

```
 Part 1  craftory preflight ─► manifest, approvals          reads the record and the checkout, calls no program
 Part 2                     ─► trust, remote                 claude workspace-trust, git remote, gh repo view
 Part 3                     ─► node, engine                  process.versions.node, claude plugin list
         each failure: problem, fix, lines ─► printed, then "preflight: 2 checks failed", exit 1
         no failure ─► nothing printed, exit 0
```

`craftory preflight` runs end to end from Part 1 on. Parts 2 and 3 add checks to it. Merge the three together.

Why some files come back: src/preflight.ts, src/cli.ts and their two test files change in each part, because each part adds checks and is green alone.
One part would hold ten files.

All three were built in this order in a throwaway copy. Each red below was seen there, and `npm test` passed on each of the three commits.

Read down to the end of the words below, then your own part only: `grep -n '^## Part'` on this file gives its lines.

Rules, for each part:

- Red test first. Apply the RED diff, run the test files it names, compare with the stated failures. Then apply the GREEN diff.
- To use a `diff` block, write it to a file **outside the working tree**, then `git apply` it from the root. The lines of a block are exact: do not retype them.
- When a diff does not apply, stop and report it. Do not adapt it by guess.
- Vitest does not check types: `npm run typecheck` does. After a RED diff alone, types can be wrong; after the GREEN diff they are right.
- test/cli.test.ts starts real processes. It takes one to three minutes: send the output to a file, give the call a timeout of 600,000 ms, and read back what matters.
  To look at the new cases only: `npx vitest run test/cli.test.ts -t 'preflight|usage'`.
- Two stack traces, `no project is registered at …` and `nothing changed: accept T-001 in toy …`, are printed by passing tests of test/cli.test.ts.
- Functions of 20 lines or so, nesting at most 2, no boolean parameter, named constants, no `any`, no suppression comment, no swallowed error. Commands return nothing, queries answer.
- A comment only says why. Titles are Given/When/Then, the body is `// Arrange`, `// Act`, `// Assert`, the subject is `sut`.
- Never start a live session: the tests use stubs for `claude` and `gh`. Never touch the real home. `git` is real, on throwaway repositories.
- Never run the mutation tests in a part: they come later.
- No backlog, ruling, requirement or phase number in code, comments, titles or the commit.
- A `git diff` or a `git show` needs `--no-ext-diff` right after its verb.
- Stage the files of the part by name. The commit is one line: no body, no trailer. Do not edit BACKLOG.md or the other docs.

Public surface: the package is private, with no barrel, API report or README. Every new export is **internal**. The command `craftory preflight` is **public**:
`USAGE` in src/cli.ts is its only document in the code, and test/cli.test.ts holds the exact text. Part 1 pays both.
In a session, src/guard.ts already denies every `craftory` command but `report`: it does not change.

Do not change src/start.ts, src/retry.ts, src/session-host.ts, src/vcs-host.ts, src/default-branch.ts, test/init.test.ts or test/approvals.test.ts.

Words: a **check** is one private function of src/preflight.ts, which gives a `Failure` or `undefined`. The **record** is the `Project` that `init` wrote in the home. The **checkout** is `project.path`.

## Part 1 — The command, the manifest and the approvals

### Context

- `src/preflight.ts`, new: `failuresOf`, the types `Preflight` and `Failure`, the checks of the manifest and of the approvals. All its exports are internal.
- `src/init.ts`: `manifestOf` is exported; `backlogKey` is taken out of `backlogDeclaration` and exported. What `linesToCommit` returns does not change.
- `src/approvals.ts`: `missingApprovals` is taken out of `refuseUnpublishable` and exported. What `init` refuses does not change.
- `src/cli.ts`: the command, its line in `USAGE`, the print.
- `test/preflight.test.ts`, new.
- `test/cli.test.ts`: a `describe('preflight')` before the control characters table, one more bad argument list, one more line in the usage expression.

```ts
// new, in src/preflight.ts
type Preflight = { readonly project: Project };                  // Parts 2 and 3 add claude, gh and node
type Failure = { readonly problem: string; readonly fix: string; readonly lines?: readonly string[] };
failuresOf(asked: Preflight): readonly Failure[]                 // a query: the caller prints
// new, in src/init.ts and src/approvals.ts
manifestOf(project: Project): string                             // was private: .claude/workflow.md, or .claude/craft-<config>.md
backlogKey(backlog: string): readonly string[]                   // 'backlog:', '  source: file', '  ref: <backlog>'
missingApprovals(policy: Approvals): readonly string[]           // push, propose, both or none
// private, in src/cli.ts
showFailure(failure: Failure): void
runPreflight(project: Project): void                             // prints, then throws the count
```

Facts:

- `projectAt(home, directory)` in src/cli.ts gives the record, or throws `no project is registered at <directory>`. `lintBacklog` is the pattern: print each fault, then throw.
- An extra argument gives the usage, since the words joined by a space must be exactly `preflight`, as for `backlog lint`.
- The problem and the fix go through `printable` in the print of src/cli.ts, once for all: src/preflight.ts gives raw texts. The manifest lines do not, because `printable` trims and their indentation is part of the YAML.
- The manifest is the file of the working tree, where craft reads it. An edit that is not committed passes.
- The front matter opens when the first line, trimmed, is `---`. It goes to the next such line, or to the end. `split('\n')` leaves a `\r` at the end of a CRLF line: `trim` and the `\s` of the expression take it.
- `init` still scans nothing: a manifest that exists gives no line there.
- The `ref` to add is the backlog path of the record.
- `policy push=never` is accepted by the command `policy`. Preflight is what catches it.
- Helpers used: `git(directory, ...args)` of test/git.ts; `invocation`, `invoke`, `print`, `INIT`, `DECLARATION` of test/cli.test.ts.

### TDD steps

RED. Apply this diff, then run test/preflight.test.ts and test/cli.test.ts:

```diff
diff --git a/test/cli.test.ts b/test/cli.test.ts
index d17bcd3..37e98c3 100644
--- a/test/cli.test.ts
+++ b/test/cli.test.ts
@@ -1978,6 +1978,66 @@ describe('craftory', () => {
     });
   });
 
+  describe('preflight', () => {
+    const preflight = (): Promise<void> => craftory(invocation('preflight'));
+
+    const writeManifest = (...lines: readonly string[]): void => {
+      mkdirSync(join(checkout, '.claude'));
+      writeFileSync(join(checkout, '.claude/workflow.md'), lines.join('\n'));
+    };
+
+    it('Given a refused push and a manifest with no backlog key, When preflight runs, Then each problem, its fix and the lines to add are printed and it throws the count', async () => {
+      // Arrange
+      const sut = preflight;
+      writeManifest('---', 'phases:', '---');
+      await invoke(...INIT);
+      await invoke('policy', 'push=never');
+      print.mockClear();
+
+      // Act / Assert
+      await expect(sut()).rejects.toThrow(
+        new Error('preflight: 2 checks failed'),
+      );
+      expect(print.mock.calls).toEqual([
+        ['the manifest .claude/workflow.md has no backlog: key'],
+        [
+          '  fix: add these lines between its first two --- lines, then commit it',
+        ],
+        ['backlog:'],
+        ['  source: file'],
+        ['  ref: BACKLOG.md'],
+        ['craftory needs push approved, or no pull request can exist'],
+        ['  fix: craftory policy push=always, and answer yes at a terminal'],
+      ]);
+    });
+
+    it('Given a sound project, When preflight runs, Then nothing is printed and nothing is written in the home', async () => {
+      // Arrange
+      const sut = preflight;
+      writeManifest(...DECLARATION.slice(1));
+      await invoke(...INIT);
+      const before = readdirSync(home);
+      print.mockClear();
+
+      // Act
+      await sut();
+
+      // Assert
+      expect(print).not.toHaveBeenCalled();
+      expect(readdirSync(home)).toEqual(before);
+    });
+
+    it('Given a directory that is not registered, When preflight runs, Then it throws', async () => {
+      // Arrange
+      const sut = preflight;
+
+      // Act / Assert
+      await expect(sut()).rejects.toThrow(
+        `no project is registered at ${checkout}`,
+      );
+    });
+  });
+
   it.each([
     {
       order: 'an accept in a project',
@@ -2101,6 +2161,7 @@ describe('craftory', () => {
     [['backlog']],
     [['backlog', 'show']],
     [['backlog', 'lint', 'extra']],
+    [['preflight', 'extra']],
   ])(
     'Given the arguments %j, When craftory runs, Then it throws its usage',
     async (args) => {
@@ -2109,7 +2170,7 @@ describe('craftory', () => {
 
       // Act / Assert
       await expect(sut(...args)).rejects.toThrow(
-        /^usage: craftory init [^\n]+\n {21}\[--engine <engine>\] \[--config <name>\] \[--channel <channel>\]\n {21}\[--policy <action>=<verdict>\|item-cap=<tokens>\|system-cap=<tokens>\|\n {31}estimate-<size>=<tokens>\|estimate-approval=always\|never\|<tokens>\]\.\.\.\n {7}craftory start \[<item>\]\n {7}craftory accept <item>\n {7}craftory park <item>\n {7}craftory skip <item>\n {7}craftory retry \[--fresh\] \[--cap <tokens>\] <item> \[<message>\]\n {7}craftory pause \[--now\]\n {7}craftory policy \[<action>=<verdict>\|item-cap=<tokens>\|system-cap=<tokens>\|\n {24}estimate-<size>=<tokens>\|estimate-approval=always\|never\|<tokens>\]\.\.\.\n {7}craftory backlog lint$/,
+        /^usage: craftory init [^\n]+\n {21}\[--engine <engine>\] \[--config <name>\] \[--channel <channel>\]\n {21}\[--policy <action>=<verdict>\|item-cap=<tokens>\|system-cap=<tokens>\|\n {31}estimate-<size>=<tokens>\|estimate-approval=always\|never\|<tokens>\]\.\.\.\n {7}craftory start \[<item>\]\n {7}craftory accept <item>\n {7}craftory park <item>\n {7}craftory skip <item>\n {7}craftory retry \[--fresh\] \[--cap <tokens>\] <item> \[<message>\]\n {7}craftory pause \[--now\]\n {7}craftory policy \[<action>=<verdict>\|item-cap=<tokens>\|system-cap=<tokens>\|\n {24}estimate-<size>=<tokens>\|estimate-approval=always\|never\|<tokens>\]\.\.\.\n {7}craftory backlog lint\n {7}craftory preflight$/,
       );
     },
   );
diff --git a/test/preflight.test.ts b/test/preflight.test.ts
new file mode 100644
index 0000000..a014463
--- /dev/null
+++ b/test/preflight.test.ts
@@ -0,0 +1,234 @@
+import {
+  mkdirSync,
+  mkdtempSync,
+  realpathSync,
+  rmSync,
+  writeFileSync,
+} from 'node:fs';
+import { tmpdir } from 'node:os';
+import { join } from 'node:path';
+import { afterEach, beforeEach, describe, expect, it } from 'vitest';
+import { failuresOf, type Preflight } from '../src/preflight.ts';
+import type { Project } from '../src/registry.ts';
+import { git } from './git.ts';
+
+const MANIFEST = '.claude/workflow.md';
+const KEY = ['backlog:', '  source: file', '  ref: BACKLOG.md'];
+const SOUND_MANIFEST = ['---', ...KEY, '---', ''].join('\n');
+const PROBLEM = `the manifest ${MANIFEST} has no backlog: key`;
+const KEY_MISSING = {
+  problem: PROBLEM,
+  fix: 'add these lines between its first two --- lines, then commit it',
+  lines: KEY,
+};
+const FRONT_MATTER_MISSING = {
+  problem: PROBLEM,
+  fix: `put these lines at the top of ${MANIFEST}, then commit it`,
+  lines: ['---', ...KEY, '---'],
+};
+
+describe('failuresOf', () => {
+  let root: string;
+  let checkout: string;
+
+  const project = (changed: Partial<Project> = {}): Project => ({
+    name: 'toy',
+    path: checkout,
+    backlog: 'BACKLOG.md',
+    engine: 'craft',
+    channel: 'remote-control',
+    policy: { push: 'always', propose: 'always' },
+    ...changed,
+  });
+
+  const asked = (changed: Partial<Preflight> = {}): Preflight => ({
+    project: project(),
+    ...changed,
+  });
+
+  const writeManifest = (text: string, manifest = MANIFEST): void =>
+    writeFileSync(join(checkout, manifest), text);
+
+  beforeEach(() => {
+    root = realpathSync(mkdtempSync(join(tmpdir(), 'craftory-test-')));
+    checkout = join(root, 'toy');
+    mkdirSync(join(checkout, '.claude'), { recursive: true });
+    git(checkout, 'init');
+    writeManifest(SOUND_MANIFEST);
+  });
+
+  afterEach(() => {
+    rmSync(root, { recursive: true, force: true });
+  });
+
+  it('Given a sound project, When it is checked, Then there is no failure', () => {
+    // Arrange
+    const sut = failuresOf;
+
+    // Act
+    const failures = sut(asked());
+
+    // Assert
+    expect(failures).toEqual([]);
+  });
+
+  it('Given two faults, When the project is checked, Then both are given in the order of the checks', () => {
+    // Arrange
+    const sut = failuresOf;
+    writeManifest('---\nphases:\n---\n');
+
+    // Act
+    const failures = sut(asked({ project: project({ policy: {} }) }));
+
+    // Assert
+    expect(failures.map(({ problem }) => problem)).toEqual([
+      PROBLEM,
+      'craftory needs push and propose approved, or no pull request can exist',
+    ]);
+  });
+
+  describe('manifest', () => {
+    it.each([
+      { form: 'a block', text: SOUND_MANIFEST },
+      {
+        form: 'a block with CRLF',
+        text: SOUND_MANIFEST.replaceAll('\n', '\r\n'),
+      },
+      { form: 'a flow value', text: '---\nbacklog: { source: file }\n---\n' },
+      { form: 'a double quoted key', text: '---\n"backlog":\n---\n' },
+      { form: 'a single quoted key', text: "---\n'backlog':\n---\n" },
+      { form: 'a space before the colon', text: '---\nbacklog :\n---\n' },
+      { form: 'a key after another', text: '---\nphases:\nbacklog:\n---\n' },
+      { form: 'no closing fence', text: '---\nbacklog:\n  source: file' },
+    ])(
+      'Given a manifest that declares its backlog as $form, When the project is checked, Then there is no failure',
+      ({ text }) => {
+        // Arrange
+        const sut = failuresOf;
+        writeManifest(text);
+
+        // Act
+        const failures = sut(asked());
+
+        // Assert
+        expect(failures).toEqual([]);
+      },
+    );
+
+    it.each([
+      { form: 'another key', text: '---\nphases:\n---\n' },
+      { form: 'an empty front matter', text: '---\n---\n' },
+      { form: 'a comment', text: '---\n# backlog:\n---\n' },
+      { form: 'a nested key', text: '---\nphases:\n  backlog:\n---\n' },
+      { form: 'a longer key', text: '---\nbacklogs:\n---\n' },
+      {
+        form: 'a key that ends with the word',
+        text: '---\nmy-backlog:\n---\n',
+      },
+      { form: 'a key with one quote', text: '---\n"backlog:\n---\n' },
+      { form: 'a value stuck to the colon', text: '---\nbacklog:file\n---\n' },
+      { form: 'the key in the body', text: '---\nphases:\n---\nbacklog:\n' },
+      { form: 'the key in a CRLF body', text: '---\r\n---\r\nbacklog:\r\n' },
+    ])(
+      'Given a manifest whose front matter holds no backlog key but $form, When the project is checked, Then the failure holds the three lines to add',
+      ({ text }) => {
+        // Arrange
+        const sut = failuresOf;
+        writeManifest(text);
+
+        // Act
+        const failures = sut(asked());
+
+        // Assert
+        expect(failures).toEqual([KEY_MISSING]);
+      },
+    );
+
+    it.each([
+      { form: 'no front matter', text: '# Toy\n' },
+      { form: 'the key and no front matter', text: 'backlog:\n---\n' },
+      { form: 'nothing', text: '' },
+    ])(
+      'Given a manifest that holds $form, When the project is checked, Then the failure holds a whole front matter',
+      ({ text }) => {
+        // Arrange
+        const sut = failuresOf;
+        writeManifest(text);
+
+        // Act
+        const failures = sut(asked());
+
+        // Assert
+        expect(failures).toEqual([FRONT_MATTER_MISSING]);
+      },
+    );
+
+    it('Given no manifest, When the project is checked, Then the failure holds a whole front matter', () => {
+      // Arrange
+      const sut = failuresOf;
+      rmSync(join(checkout, MANIFEST));
+
+      // Act
+      const failures = sut(asked());
+
+      // Assert
+      expect(failures).toEqual([FRONT_MATTER_MISSING]);
+    });
+
+    it('Given a config name and another backlog path, When only the default manifest declares a backlog, Then the failure names the manifest of the config and that path', () => {
+      // Arrange
+      const sut = failuresOf;
+      const named = project({ config: 'cheap', backlog: 'docs/TODO.md' });
+      writeManifest('---\nphases:\n---\n', '.claude/craft-cheap.md');
+
+      // Act
+      const failures = sut(asked({ project: named }));
+
+      // Assert
+      expect(failures).toEqual([
+        {
+          ...KEY_MISSING,
+          problem: 'the manifest .claude/craft-cheap.md has no backlog: key',
+          lines: ['backlog:', '  source: file', '  ref: docs/TODO.md'],
+        },
+      ]);
+    });
+  });
+
+  describe('approvals', () => {
+    it.each([
+      {
+        policy: { push: 'never', propose: 'always' },
+        missing: 'push',
+        entries: 'push=always',
+      },
+      {
+        policy: { push: 'always', propose: 'never' },
+        missing: 'propose',
+        entries: 'propose=always',
+      },
+      {
+        policy: { push: 'never', propose: 'never' },
+        missing: 'push and propose',
+        entries: 'push=always propose=always',
+      },
+    ])(
+      'Given a project with $missing refused, When it is checked, Then the fix is the policy command that approves it',
+      ({ policy, missing, entries }) => {
+        // Arrange
+        const sut = failuresOf;
+
+        // Act
+        const failures = sut(asked({ project: project({ policy }) }));
+
+        // Assert
+        expect(failures).toEqual([
+          {
+            problem: `craftory needs ${missing} approved, or no pull request can exist`,
+            fix: `craftory policy ${entries}, and answer yes at a terminal`,
+          },
+        ]);
+      },
+    );
+  });
+});
```

Expected failures:

| Test file | What fails | Reason |
|---|---|---|
| test/preflight.test.ts | The whole file | `Cannot find module '../src/preflight.ts'` |
| test/cli.test.ts, `preflight`, 3 tests | All | The command is unknown: it throws the usage |
| test/cli.test.ts, `Given the arguments …`, 19 tests | All | `USAGE` has no `craftory preflight` line |

GUARD: test/init.test.ts and test/approvals.test.ts pass before and after. They hold what `init` prints and refuses.

GREEN. Apply this diff:

```diff
diff --git a/src/approvals.ts b/src/approvals.ts
index 7b7f893..619a53f 100644
--- a/src/approvals.ts
+++ b/src/approvals.ts
@@ -61,8 +61,11 @@ export const widenedBy = (
 
 export const isYes = (answer: string): boolean => YES.test(answer);
 
+export const missingApprovals = (policy: Approvals): readonly string[] =>
+  REQUIRED.filter((action) => policy[action] !== APPROVED);
+
 export const refuseUnpublishable = (policy: Approvals): void => {
-  const missing = REQUIRED.filter((action) => policy[action] !== APPROVED);
+  const missing = missingApprovals(policy);
   if (missing.length > 0)
     throw new Error(
       `not registered: craftory needs ${missing.join(LIST_SEPARATOR)} approved, or no pull request can exist`,
diff --git a/src/cli.ts b/src/cli.ts
index 8393bbe..25a2971 100644
--- a/src/cli.ts
+++ b/src/cli.ts
@@ -35,6 +35,7 @@ import { journalPath } from './home.ts';
 import { init, linesToCommit } from './init.ts';
 import { appendEvent, readJournalSoFar } from './journal.ts';
 import { cutRun } from './pause.ts';
+import { type Failure, failuresOf } from './preflight.ts';
 import { printable } from './printable.ts';
 import { type Project, readProjects, registerProject } from './registry.ts';
 import { type Host, orderRetry, type RetryOrder } from './retry.ts';
@@ -52,6 +53,7 @@ export type Invocation = {
 
 const HOME_DIRECTORY = '.craftory';
 const BACKLOG_LINT = 'backlog lint';
+const PREFLIGHT = 'preflight';
 const WORD_SEPARATOR = ' ';
 const LINE_END = '\n';
 const USAGE = [
@@ -68,6 +70,7 @@ const USAGE = [
   '       craftory policy [<action>=<verdict>|item-cap=<tokens>|system-cap=<tokens>|',
   '                        estimate-<size>=<tokens>|estimate-approval=always|never|<tokens>]...',
   '       craftory backlog lint',
+  '       craftory preflight',
 ].join(LINE_END);
 const PROJECT_OPTIONS = {
   name: { type: 'string' },
@@ -231,6 +234,19 @@ const lintBacklog = ({ path, backlog }: Project): void => {
   if (faults.length > 0) throw new Error(`${backlog} has faulty lines`);
 };
 
+const showFailure = ({ problem, fix, lines = [] }: Failure): void => {
+  console.log(printable(problem));
+  console.log(`  fix: ${printable(fix)}`);
+  for (const line of lines) console.log(line);
+};
+
+const runPreflight = (project: Project): void => {
+  const failures = failuresOf({ project });
+  for (const failure of failures) showFailure(failure);
+  if (failures.length > 0)
+    throw new Error(`preflight: ${failures.length} checks failed`);
+};
+
 const homeOf = ({ userHome }: Invocation): string =>
   join(userHome, HOME_DIRECTORY);
 
@@ -389,5 +405,7 @@ export const craftory = async (invocation: Invocation): Promise<void> => {
   if (command === 'pause') return orderPause(invocation, args);
   if (words.join(WORD_SEPARATOR) === BACKLOG_LINT)
     return lintBacklog(projectAt(home, directory));
+  if (words.join(WORD_SEPARATOR) === PREFLIGHT)
+    return runPreflight(projectAt(home, directory));
   throw new Error(USAGE);
 };
diff --git a/src/init.ts b/src/init.ts
index a6d6fba..a2ceb10 100644
--- a/src/init.ts
+++ b/src/init.ts
@@ -6,7 +6,7 @@ import { type Project, registerProject } from './registry.ts';
 
 const DEFAULT_MANIFEST = '.claude/workflow.md';
 
-const manifestOf = (project: Project): string =>
+export const manifestOf = (project: Project): string =>
   project.config === undefined
     ? DEFAULT_MANIFEST
     : `.claude/craft-${project.config}.md`;
@@ -15,12 +15,16 @@ const holdsManifest = (repository: string, manifest: string): boolean =>
   lstatSync(join(repository, manifest), { throwIfNoEntry: false }) !==
   undefined;
 
-const backlogDeclaration = (manifest: string, backlog: string): string[] => [
-  manifest,
-  '---',
+export const backlogKey = (backlog: string): readonly string[] => [
   'backlog:',
   '  source: file',
   `  ref: ${backlog}`,
+];
+
+const backlogDeclaration = (manifest: string, backlog: string): string[] => [
+  manifest,
+  '---',
+  ...backlogKey(backlog),
   '---',
 ];
 
diff --git a/src/preflight.ts b/src/preflight.ts
new file mode 100644
index 0000000..b07f1c0
--- /dev/null
+++ b/src/preflight.ts
@@ -0,0 +1,58 @@
+import { existsSync, readFileSync } from 'node:fs';
+import { join } from 'node:path';
+import { LIST_SEPARATOR, missingApprovals } from './approvals.ts';
+import { backlogKey, manifestOf } from './init.ts';
+import type { Project } from './registry.ts';
+
+export type Preflight = { readonly project: Project };
+
+export type Failure = {
+  readonly problem: string;
+  readonly fix: string;
+  // Printed as they are: their indentation is part of the YAML.
+  readonly lines?: readonly string[];
+};
+
+const FENCE = '---';
+const BACKLOG_KEY = /^(["']?)backlog\1\s*:(\s|$)/;
+const ADD_KEY =
+  'add these lines between its first two --- lines, then commit it';
+
+const frontMatterOf = (text: string): readonly string[] | undefined => {
+  const [first = '', ...lines] = text.split('\n');
+  if (first.trim() !== FENCE) return undefined;
+  const end = lines.findIndex((line) => line.trim() === FENCE);
+  return end === -1 ? lines : lines.slice(0, end);
+};
+
+const textOf = (file: string): string =>
+  existsSync(file) ? readFileSync(file, 'utf8') : '';
+
+const manifestFailure = ({ project }: Preflight): Failure | undefined => {
+  const manifest = manifestOf(project);
+  const frontMatter = frontMatterOf(textOf(join(project.path, manifest)));
+  if (frontMatter?.some((line) => BACKLOG_KEY.test(line))) return undefined;
+  const problem = `the manifest ${manifest} has no backlog: key`;
+  const key = backlogKey(project.backlog);
+  if (frontMatter) return { problem, fix: ADD_KEY, lines: key };
+  return {
+    problem,
+    fix: `put these lines at the top of ${manifest}, then commit it`,
+    lines: [FENCE, ...key, FENCE],
+  };
+};
+
+const approvalsFailure = ({ project }: Preflight): Failure | undefined => {
+  const missing = missingApprovals(project.policy);
+  if (missing.length === 0) return undefined;
+  const entries = missing.map((action) => `${action}=always`).join(' ');
+  return {
+    problem: `craftory needs ${missing.join(LIST_SEPARATOR)} approved, or no pull request can exist`,
+    fix: `craftory policy ${entries}, and answer yes at a terminal`,
+  };
+};
+
+export const failuresOf = (asked: Preflight): readonly Failure[] =>
+  [manifestFailure(asked), approvalsFailure(asked)].filter(
+    (failure) => failure !== undefined,
+  );
```

REFACTOR: done in the diff. `backlogDeclaration` is built on `backlogKey`, and `refuseUnpublishable` on `missingApprovals`.

### Gate

`npm run typecheck && npm run lint && npx vitest run test/preflight.test.ts test/cli.test.ts test/init.test.ts test/approvals.test.ts`

### Commit

`feat: name the fix of a manifest with no backlog key and of a refused approval in preflight`

## Part 2 — The trust, the remote and the login

### Context

- `src/preflight.ts`: `claude` and `gh` on `Preflight`; the checks `trustFailure` and `remoteFailure`, put before the manifest in `failuresOf`.
- `src/cli.ts`: `runPreflight` takes the `Invocation` too, and passes `claude` and `gh`.
- `test/claude.ts`: `answerClaude`, a stub that prints the text given for each command and records its calls.
- `test/gh.ts`: `refuseGh`, a stub that fails with an exit code and a text.
- `test/preflight.test.ts`: a remote and the two stubs for the sound project; the cases of the trust and of the remote.
- `test/cli.test.ts`: the stub of claude in `describe('preflight')`; one case with control characters.

```ts
// src/preflight.ts, after Part 1 → now
type Preflight = { project }                                     → { claude, gh, project }      // claude and gh: the program to run
// private, new
answerOf(program: string, args: readonly string[], checkout: string): Answer    // { succeeded, stdout, text }
trustIn(answer: Answer): unknown                                 // the verdict, or undefined when there is none
// src/cli.ts
runPreflight(project)                                            → runPreflight(invocation, project)
// test helpers, new
answerClaude(root: string, answers: Answers): string             // Answers: { [first argument]: { text, status? } }; returns the path of the stub
refuseGh(root: string, status: number, refusal: string): string
// test helpers, there today
calls(root): readonly Call[]                                     // { args, cwd, env } of each call; answerClaude records args and cwd
stubGh(root, ...listed): string                                  // exits 0 and records "<cwd> <args>"
ghCalls(root): readonly string[]                                 // throws ENOENT when gh was never called
```

Facts, measured on claude 2.1.358 and gh 2.108.0:

- `claude workspace-trust --json` starts no session, exits 0 for both verdicts, and prints `{"trusted":true,"directory":"…","root":"…"}`. It is not a documented command: an answer with no verdict is a failure of its own, never a pass, and never "not trusted".
- No CLI command grants trust: running `claude` there once does.
- `gh` accepts a remote of any name, and `start` fetches from `origin`: so `git remote get-url origin` comes first, and `gh` is not called when it fails.
- `gh repo view --json url` exits 4 with no login, 1 with a bad token or an unknown repository. One fix serves all, after the text of `gh`. No text is matched.
- `spawnSync` does not throw when a program is missing: `error` holds the reason and `stdout` is null. `answerOf` gives the message of that error as its text.
- The stubs `claude` and `gh` are one file each under `root`: the last stub written wins. So `asked()` comes before the stub of a case.
- The `catch` in `trustIn` hides nothing: the failure shows the text that could not be read.

### TDD steps

RED. Apply this diff, then run test/preflight.test.ts and test/cli.test.ts:

```diff
diff --git a/test/claude.ts b/test/claude.ts
index ab25935..98943b7 100644
--- a/test/claude.ts
+++ b/test/claude.ts
@@ -12,6 +12,10 @@ export type Call = {
   readonly env: readonly string[];
 };
 
+export type Answers = Readonly<
+  Record<string, { readonly text: string; readonly status?: number }>
+>;
+
 export const stubClaude = (
   root: string,
   mode: string,
@@ -28,6 +32,30 @@ export const stubClaude = (
   return claude;
 };
 
+// Each command prints the text given for it. One with no text fails, as a command that the CLI does not know.
+export const answerClaude = (root: string, answers: Answers): string => {
+  const claude = join(root, 'claude');
+  const clauses = Object.entries(answers).map(
+    ([command, { text, status = 0 }]) => {
+      const answer = join(root, `${command}.answer`);
+      writeFileSync(answer, text);
+      return `${command}) cat '${answer}'; exit ${status};;`;
+    },
+  );
+  const script = [
+    '#!/bin/sh',
+    `args=$(printf '"%s",' "$@")`,
+    `printf '{"args":[%s],"cwd":"%s"}\\n' "\${args%,}" "$PWD" >> '${join(root, RECORD_FILE)}'`,
+    'case "$1" in',
+    ...clauses,
+    'esac',
+    `echo "error: unknown command '$1'" >&2`,
+    'exit 1',
+  ];
+  writeFileSync(claude, `${script.join('\n')}\n`, { mode: 0o755 });
+  return claude;
+};
+
 export const calls = (root: string): readonly Call[] =>
   readFileSync(join(root, RECORD_FILE), 'utf8')
     .split('\n')
diff --git a/test/cli.test.ts b/test/cli.test.ts
index 37e98c3..c360c1a 100644
--- a/test/cli.test.ts
+++ b/test/cli.test.ts
@@ -19,8 +19,8 @@ import { appendEvent, readJournal } from '../src/journal.ts';
 import { recordEvent } from '../src/recorder.ts';
 import { readProjects, registerProject } from '../src/registry.ts';
 import { createStateDir } from '../src/state-dir.ts';
-import { calls, stubClaude } from './claude.ts';
-import { stubGh } from './gh.ts';
+import { answerClaude, calls, stubClaude } from './claude.ts';
+import { refuseGh, stubGh } from './gh.ts';
 import { createAuthor, git, publish, remoteIn } from './git.ts';
 import { APPROVALS, promptOf } from './scene.ts';
 import { OPENED_AT } from './session.ts';
@@ -1979,7 +1979,14 @@ describe('craftory', () => {
   });
 
   describe('preflight', () => {
-    const preflight = (): Promise<void> => craftory(invocation('preflight'));
+    const ready = (): Invocation => ({
+      ...invocation('preflight'),
+      claude: answerClaude(root, {
+        'workspace-trust': { text: '{"trusted":true}' },
+      }),
+    });
+
+    const preflight = (): Promise<void> => craftory(ready());
 
     const writeManifest = (...lines: readonly string[]): void => {
       mkdirSync(join(checkout, '.claude'));
@@ -2027,6 +2034,24 @@ describe('craftory', () => {
       expect(readdirSync(home)).toEqual(before);
     });
 
+    it('Given a refusal of gh that holds control characters, When preflight runs, Then the problem is printed on one line with none', async () => {
+      // Arrange
+      const sut = craftory;
+      writeManifest(...DECLARATION.slice(1));
+      await invoke(...INIT);
+      print.mockClear();
+      const order = { ...ready(), gh: refuseGh(root, 1, `${RAW}\nagain\n`) };
+
+      // Act / Assert
+      await expect(sut(order)).rejects.toThrow('preflight: 1 checks failed');
+      expect(print.mock.calls).toEqual([
+        [`gh cannot read the repository: ${SHOWN} again`],
+        [
+          '  fix: gh auth login, or git remote set-url origin <url> when the login is good',
+        ],
+      ]);
+    });
+
     it('Given a directory that is not registered, When preflight runs, Then it throws', async () => {
       // Arrange
       const sut = preflight;
diff --git a/test/gh.ts b/test/gh.ts
index be2bf64..b8a8ab5 100644
--- a/test/gh.ts
+++ b/test/gh.ts
@@ -3,6 +3,7 @@ import { join } from 'node:path';
 
 const RECORD_FILE = 'gh-calls';
 const LISTING_FILE = 'pull-requests';
+const REFUSAL_FILE = 'gh-refusal';
 
 export type PullRequest = { readonly state: string; readonly url: string };
 
@@ -21,6 +22,20 @@ export const stubGh = (
   return gh;
 };
 
+export const refuseGh = (
+  root: string,
+  status: number,
+  refusal: string,
+): string => {
+  const gh = join(root, 'gh');
+  const text = join(root, REFUSAL_FILE);
+  writeFileSync(text, refusal);
+  writeFileSync(gh, `#!/bin/sh\ncat '${text}' >&2\nexit ${status}\n`, {
+    mode: 0o755,
+  });
+  return gh;
+};
+
 export const breakGh = (root: string): void => rmSync(join(root, LISTING_FILE));
 
 export const ghCalls = (root: string): readonly string[] =>
diff --git a/test/preflight.test.ts b/test/preflight.test.ts
index a014463..7065c55 100644
--- a/test/preflight.test.ts
+++ b/test/preflight.test.ts
@@ -10,8 +10,13 @@ import { join } from 'node:path';
 import { afterEach, beforeEach, describe, expect, it } from 'vitest';
 import { failuresOf, type Preflight } from '../src/preflight.ts';
 import type { Project } from '../src/registry.ts';
+import { type Answers, answerClaude, calls } from './claude.ts';
+import { ghCalls, refuseGh, stubGh } from './gh.ts';
 import { git } from './git.ts';
 
+const TRUST = 'workspace-trust';
+const TRUSTED = '{"trusted":true,"directory":"/toy","root":"/toy"}\n';
+const ANSWERS = { [TRUST]: { text: TRUSTED } };
 const MANIFEST = '.claude/workflow.md';
 const KEY = ['backlog:', '  source: file', '  ref: BACKLOG.md'];
 const SOUND_MANIFEST = ['---', ...KEY, '---', ''].join('\n');
@@ -42,6 +47,8 @@ describe('failuresOf', () => {
   });
 
   const asked = (changed: Partial<Preflight> = {}): Preflight => ({
+    claude: answerClaude(root, ANSWERS),
+    gh: stubGh(root),
     project: project(),
     ...changed,
   });
@@ -54,6 +61,7 @@ describe('failuresOf', () => {
     checkout = join(root, 'toy');
     mkdirSync(join(checkout, '.claude'), { recursive: true });
     git(checkout, 'init');
+    git(checkout, 'remote', 'add', 'origin', 'https://example.test/toy.git');
     writeManifest(SOUND_MANIFEST);
   });
 
@@ -87,6 +95,162 @@ describe('failuresOf', () => {
     ]);
   });
 
+  it('Given a sound project, When it is checked, Then claude is asked in the checkout, no session starts and nothing is written there', () => {
+    // Arrange
+    const sut = failuresOf;
+    git(checkout, 'add', '.');
+    git(checkout, 'commit', '--message', 'fixture');
+
+    // Act
+    sut(asked());
+
+    // Assert
+    expect(calls(root)).toEqual([{ args: [TRUST, '--json'], cwd: checkout }]);
+    expect(git(checkout, 'status', '--porcelain', '--ignored')).toBe('');
+  });
+
+  describe('trust', () => {
+    const answeredBy = (answers: Answers): Preflight => ({
+      ...asked(),
+      claude: answerClaude(root, answers),
+    });
+
+    it('Given a directory that Claude Code does not trust, When it is checked, Then the fix is to run claude there once', () => {
+      // Arrange
+      const sut = failuresOf;
+      const untrusted = { [TRUST]: { text: '{"trusted":false}' } };
+
+      // Act
+      const failures = sut(answeredBy(untrusted));
+
+      // Assert
+      expect(failures).toEqual([
+        {
+          problem: `Claude Code does not trust ${checkout}`,
+          fix: `run \`claude\` in ${checkout} once and accept the trust prompt`,
+        },
+      ]);
+    });
+
+    it.each([
+      {
+        given: 'an unknown command',
+        answers: {},
+        text: "error: unknown command 'workspace-trust'\n",
+      },
+      {
+        given: 'a verdict with a failed exit',
+        answers: { [TRUST]: { text: TRUSTED, status: 1 } },
+        text: TRUSTED,
+      },
+      ...[
+        { given: 'a text that is not JSON', text: 'trusted' },
+        { given: 'no verdict', text: '{"directory":"/toy"}' },
+        { given: 'a verdict that is a text', text: '{"trusted":"true"}' },
+      ].map(({ given, text }) => ({
+        given,
+        answers: { [TRUST]: { text } },
+        text,
+      })),
+    ])(
+      'Given a claude that answers $given, When the trust is checked, Then the failure shows its text and does not say untrusted',
+      ({ answers, text }) => {
+        // Arrange
+        const sut = failuresOf;
+
+        // Act
+        const failures = sut(answeredBy(answers));
+
+        // Assert
+        expect(failures).toEqual([
+          {
+            problem: `claude does not say whether it trusts ${checkout}: ${text}`,
+            fix: 'claude update, then craftory preflight',
+          },
+        ]);
+      },
+    );
+  });
+
+  describe('remote', () => {
+    it('Given a remote and a login, When the project is checked, Then gh reads the repository of the checkout', () => {
+      // Arrange
+      const sut = failuresOf;
+
+      // Act
+      const failures = sut(asked());
+
+      // Assert
+      expect(failures).toEqual([]);
+      expect(ghCalls(root)).toEqual([`${checkout} repo view --json url`]);
+    });
+
+    it('Given a remote of another name only, When the project is checked, Then the fix adds origin and gh is not called', () => {
+      // Arrange
+      const sut = failuresOf;
+      git(checkout, 'remote', 'rename', 'origin', 'upstream');
+
+      // Act
+      const failures = sut(asked());
+
+      // Assert
+      expect(failures).toEqual([
+        {
+          problem: 'no git remote is named origin',
+          fix: 'git remote add origin <url>',
+        },
+      ]);
+      expect(() => ghCalls(root)).toThrow('ENOENT');
+    });
+
+    it.each([
+      {
+        given: 'no login',
+        status: 4,
+        text: 'To get started with GitHub CLI, please run: gh auth login\n',
+      },
+      { given: 'a bad token', status: 1, text: 'HTTP 401: Bad credentials\n' },
+      {
+        given: 'an unknown repository',
+        status: 1,
+        text: "GraphQL: Could not resolve to a Repository with the name 'toy'.\n",
+      },
+    ])(
+      'Given a gh that exits $status on $given, When the project is checked, Then the failure shows that text before its fix',
+      ({ status, text }) => {
+        // Arrange
+        const sut = failuresOf;
+        const order = asked();
+        const gh = refuseGh(root, status, text);
+
+        // Act
+        const failures = sut({ ...order, gh });
+
+        // Assert
+        expect(failures).toEqual([
+          {
+            problem: `gh cannot read the repository: ${text}`,
+            fix: 'gh auth login, or git remote set-url origin <url> when the login is good',
+          },
+        ]);
+      },
+    );
+
+    it('Given no gh on the machine, When the project is checked, Then the failure says that it cannot be run', () => {
+      // Arrange
+      const sut = failuresOf;
+      const gh = join(root, 'nowhere');
+
+      // Act
+      const [failure] = sut({ ...asked(), gh });
+
+      // Assert
+      expect(failure?.problem).toBe(
+        `gh cannot read the repository: spawnSync ${gh} ENOENT`,
+      );
+    });
+  });
+
   describe('manifest', () => {
     it.each([
       { form: 'a block', text: SOUND_MANIFEST },
```

Expected failures: 14 tests.

| Test file | What fails | Reason |
|---|---|---|
| test/preflight.test.ts, `Then claude is asked in the checkout …` | 1 | Claude is never called: no record of calls, `ENOENT` |
| test/preflight.test.ts, `trust` | All 6 | There is no such check: the failures are `[]` |
| test/preflight.test.ts, `remote` | All 6 | The good one reads the calls of gh: `ENOENT`. The others get no failure |
| test/cli.test.ts, `Given a refusal of gh that holds control characters …` | 1 | gh is not called: the command resolves |

GUARD, in the same diff: the sound project and the tests of Part 1 pass with the new stubs, since no check calls them yet. They must still pass after the GREEN.

GREEN. Apply this diff:

```diff
diff --git a/src/cli.ts b/src/cli.ts
index 25a2971..508c976 100644
--- a/src/cli.ts
+++ b/src/cli.ts
@@ -240,8 +240,8 @@ const showFailure = ({ problem, fix, lines = [] }: Failure): void => {
   for (const line of lines) console.log(line);
 };
 
-const runPreflight = (project: Project): void => {
-  const failures = failuresOf({ project });
+const runPreflight = ({ claude, gh }: Invocation, project: Project): void => {
+  const failures = failuresOf({ claude, gh, project });
   for (const failure of failures) showFailure(failure);
   if (failures.length > 0)
     throw new Error(`preflight: ${failures.length} checks failed`);
@@ -406,6 +406,6 @@ export const craftory = async (invocation: Invocation): Promise<void> => {
   if (words.join(WORD_SEPARATOR) === BACKLOG_LINT)
     return lintBacklog(projectAt(home, directory));
   if (words.join(WORD_SEPARATOR) === PREFLIGHT)
-    return runPreflight(projectAt(home, directory));
+    return runPreflight(invocation, projectAt(home, directory));
   throw new Error(USAGE);
 };
diff --git a/src/preflight.ts b/src/preflight.ts
index b07f1c0..53d66e0 100644
--- a/src/preflight.ts
+++ b/src/preflight.ts
@@ -1,10 +1,15 @@
+import { spawnSync } from 'node:child_process';
 import { existsSync, readFileSync } from 'node:fs';
 import { join } from 'node:path';
 import { LIST_SEPARATOR, missingApprovals } from './approvals.ts';
 import { backlogKey, manifestOf } from './init.ts';
 import type { Project } from './registry.ts';
 
-export type Preflight = { readonly project: Project };
+export type Preflight = {
+  readonly claude: string;
+  readonly gh: string;
+  readonly project: Project;
+};
 
 export type Failure = {
   readonly problem: string;
@@ -13,11 +18,72 @@ export type Failure = {
   readonly lines?: readonly string[];
 };
 
+type Answer = {
+  readonly succeeded: boolean;
+  readonly stdout: string;
+  readonly text: string;
+};
+
 const FENCE = '---';
 const BACKLOG_KEY = /^(["']?)backlog\1\s*:(\s|$)/;
 const ADD_KEY =
   'add these lines between its first two --- lines, then commit it';
 
+const answerOf = (
+  program: string,
+  args: readonly string[],
+  checkout: string,
+): Answer => {
+  const { error, status, stdout, stderr } = spawnSync(program, args, {
+    cwd: checkout,
+    encoding: 'utf8',
+  });
+  const text = error?.message ?? `${stdout}${stderr}`;
+  return { succeeded: status === 0, stdout, text };
+};
+
+const trustIn = ({ succeeded, stdout }: Answer): unknown => {
+  if (!succeeded) return undefined;
+  try {
+    return JSON.parse(stdout).trusted;
+  } catch {
+    // Not JSON is no verdict: the failure shows the text of the CLI.
+    return undefined;
+  }
+};
+
+const trustFailure = ({ claude, project }: Preflight): Failure | undefined => {
+  const { path } = project;
+  const answer = answerOf(claude, ['workspace-trust', '--json'], path);
+  const trusted = trustIn(answer);
+  if (trusted === true) return undefined;
+  if (trusted === false)
+    return {
+      problem: `Claude Code does not trust ${path}`,
+      fix: `run \`claude\` in ${path} once and accept the trust prompt`,
+    };
+  return {
+    problem: `claude does not say whether it trusts ${path}: ${answer.text}`,
+    fix: 'claude update, then craftory preflight',
+  };
+};
+
+const remoteFailure = ({ gh, project }: Preflight): Failure | undefined => {
+  const { path } = project;
+  const origin = answerOf('git', ['remote', 'get-url', 'origin'], path);
+  if (!origin.succeeded)
+    return {
+      problem: 'no git remote is named origin',
+      fix: 'git remote add origin <url>',
+    };
+  const repository = answerOf(gh, ['repo', 'view', '--json', 'url'], path);
+  if (repository.succeeded) return undefined;
+  return {
+    problem: `gh cannot read the repository: ${repository.text}`,
+    fix: 'gh auth login, or git remote set-url origin <url> when the login is good',
+  };
+};
+
 const frontMatterOf = (text: string): readonly string[] | undefined => {
   const [first = '', ...lines] = text.split('\n');
   if (first.trim() !== FENCE) return undefined;
@@ -53,6 +119,9 @@ const approvalsFailure = ({ project }: Preflight): Failure | undefined => {
 };
 
 export const failuresOf = (asked: Preflight): readonly Failure[] =>
-  [manifestFailure(asked), approvalsFailure(asked)].filter(
-    (failure) => failure !== undefined,
-  );
+  [
+    trustFailure(asked),
+    remoteFailure(asked),
+    manifestFailure(asked),
+    approvalsFailure(asked),
+  ].filter((failure) => failure !== undefined);
```

REFACTOR: none.

### Gate

`npm run typecheck && npm run lint && npx vitest run test/preflight.test.ts test/cli.test.ts`

### Commit

`feat: name the fix of an untrusted directory, a missing remote and a refused gh login in preflight`

## Part 3 — Node and the engine

### Context

- `src/preflight.ts`: `node` on `Preflight`; `NODE_RANGE`, exported and internal; the checks `nodeFailure`, first in `failuresOf`, and `engineFailure`, between the remote and the manifest.
- `src/cli.ts`: `node` on `Invocation`, passed by `runPreflight`.
- `craftory.ts`: gives `process.versions.node`.
- `test/preflight.test.ts`: the plugin listing and the Node version of the sound project; the cases of Node and of the engine.
- `test/cli.test.ts`: `node` in the invocation; the plugin listing in `describe('preflight')`; one case through the entry.
- `test/package-manifest.test.ts`: `NODE_RANGE` is the range of package.json.

```ts
// src/preflight.ts, after Part 2 → now
type Preflight = { claude, gh, project }                         → { claude, gh, node, project }    // node: '24.2.0', with no v
export const NODE_RANGE = '^22.18 || >=24.2';
// private, new
type Plugin = { id: string; enabled: boolean; installPath: string; readFromFolder?: string };
isSupported(version: string): boolean
pluginIn(claude: string, checkout: string): Plugin | undefined   // throws when the listing fails
contractFailure(plugin: Plugin), pluginFailure(plugin: Plugin | undefined): Failure | undefined
// test helpers, from Part 2
answerClaude(root, answers)                                      // the plugin listing is the answer of 'plugin'
```

Facts, measured on claude 2.1.358:

- `claude plugin list --json` starts no session and prints an array. The entry of craft is the first whose `id` starts with `craft@`.
- `enabled` is the value of the merged settings for the directory. `projectEnabled` is one layer of them: it is not read.
- `readFromFolder` is there only for a plugin read from a local folder, and its `installPath` is then stale. `claude plugin update` changes nothing for such a plugin: the fix is a `git pull` in the folder.
- The driver contract is the file `scripts/driver-state.sh` of that folder. The check proves that it is there, not that it is kept.
- `claude plugin list` runs with `execFileSync`: its failure throws, with the text of the CLI, and the other failures are then not shown. That is a stated limit.
- Nothing reads `project.engine` at a launch: `start` launches craft whatever it says. So another engine is a failure, and the plugins are not listed for it.
- The Node range is a fixed function. The new case in test/package-manifest.test.ts holds its text equal to package.json.
- `runEntry` in test/cli.test.ts runs craftory.ts in a child process with `root` first on the PATH, so it finds the stubs `claude` and `gh`. It uses the real Node, which is in the range.

### TDD steps

RED. Apply this diff, then run test/preflight.test.ts, test/cli.test.ts and test/package-manifest.test.ts:

```diff
diff --git a/test/cli.test.ts b/test/cli.test.ts
index c360c1a..b37ba0a 100644
--- a/test/cli.test.ts
+++ b/test/cli.test.ts
@@ -19,7 +19,7 @@ import { appendEvent, readJournal } from '../src/journal.ts';
 import { recordEvent } from '../src/recorder.ts';
 import { readProjects, registerProject } from '../src/registry.ts';
 import { createStateDir } from '../src/state-dir.ts';
-import { answerClaude, calls, stubClaude } from './claude.ts';
+import { type Answers, answerClaude, calls, stubClaude } from './claude.ts';
 import { refuseGh, stubGh } from './gh.ts';
 import { createAuthor, git, publish, remoteIn } from './git.ts';
 import { APPROVALS, promptOf } from './scene.ts';
@@ -77,6 +77,7 @@ describe('craftory', () => {
     directory: checkout,
     gh: stubGh(root, MERGED),
     input: new PassThrough(),
+    node: '24.2.0',
     output: new PassThrough(),
     userHome: root,
   });
@@ -1979,11 +1980,24 @@ describe('craftory', () => {
   });
 
   describe('preflight', () => {
+    const answers = (): Answers => {
+      const craft = join(root, 'craft');
+      mkdirSync(join(craft, 'scripts'), { recursive: true });
+      writeFileSync(join(craft, 'scripts/driver-state.sh'), '');
+      const entry = {
+        id: 'craft@scolladon',
+        enabled: true,
+        installPath: craft,
+      };
+      return {
+        'workspace-trust': { text: '{"trusted":true}' },
+        plugin: { text: JSON.stringify([entry]) },
+      };
+    };
+
     const ready = (): Invocation => ({
       ...invocation('preflight'),
-      claude: answerClaude(root, {
-        'workspace-trust': { text: '{"trusted":true}' },
-      }),
+      claude: answerClaude(root, answers()),
     });
 
     const preflight = (): Promise<void> => craftory(ready());
@@ -2052,6 +2066,21 @@ describe('craftory', () => {
       ]);
     });
 
+    it('Given a shell and a sound project, When the entry runs preflight, Then nothing is printed', () => {
+      // Arrange
+      const sut = runEntry;
+      writeManifest(...DECLARATION.slice(1));
+      sut(...INIT);
+      answerClaude(root, answers());
+      stubGh(root);
+
+      // Act
+      const printed = sut('preflight');
+
+      // Assert
+      expect(printed).toBe('');
+    });
+
     it('Given a directory that is not registered, When preflight runs, Then it throws', async () => {
       // Arrange
       const sut = preflight;
diff --git a/test/package-manifest.test.ts b/test/package-manifest.test.ts
index 2c39aa2..f3428a1 100644
--- a/test/package-manifest.test.ts
+++ b/test/package-manifest.test.ts
@@ -1,5 +1,6 @@
 import { describe, expect, it } from 'vitest';
 import manifest from '../package.json' with { type: 'json' };
+import { NODE_RANGE } from '../src/preflight.ts';
 
 const CRAFT_NODE_RANGE = '^22.18 || >=24.2';
 
@@ -12,6 +13,14 @@ describe('package manifest', () => {
     expect(nodeRange).toBe(CRAFT_NODE_RANGE);
   });
 
+  it('Given the Node range that preflight checks, When it is compared with the package manifest, Then both are the same', () => {
+    const sut = NODE_RANGE;
+
+    const nodeRange = manifest.engines.node;
+
+    expect(sut).toBe(nodeRange);
+  });
+
   it('Given the package manifest, When its bin is read, Then craftory is the entry at the root', () => {
     const sut = manifest;
 
diff --git a/test/preflight.test.ts b/test/preflight.test.ts
index 7065c55..191d99a 100644
--- a/test/preflight.test.ts
+++ b/test/preflight.test.ts
@@ -16,7 +16,8 @@ import { git } from './git.ts';
 
 const TRUST = 'workspace-trust';
 const TRUSTED = '{"trusted":true,"directory":"/toy","root":"/toy"}\n';
-const ANSWERS = { [TRUST]: { text: TRUSTED } };
+const DRIVER_CONTRACT = 'scripts/driver-state.sh';
+const CRAFT = 'craft@scolladon';
 const MANIFEST = '.claude/workflow.md';
 const KEY = ['backlog:', '  source: file', '  ref: BACKLOG.md'];
 const SOUND_MANIFEST = ['---', ...KEY, '---', ''].join('\n');
@@ -46,9 +47,31 @@ describe('failuresOf', () => {
     ...changed,
   });
 
+  const folder = (name: string): string => join(root, name);
+
+  // A plugin named `sound` has the driver contract, any other has not.
+  const plugin = (changed: object = {}): object => ({
+    id: CRAFT,
+    scope: 'user',
+    enabled: true,
+    installPath: folder('sound'),
+    projectEnabled: false,
+    ...changed,
+  });
+
+  const listing = (...plugins: readonly object[]): Answers => ({
+    plugin: { text: JSON.stringify(plugins) },
+  });
+
+  const answers = (...plugins: readonly object[]): Answers => ({
+    [TRUST]: { text: TRUSTED },
+    ...listing(...plugins),
+  });
+
   const asked = (changed: Partial<Preflight> = {}): Preflight => ({
-    claude: answerClaude(root, ANSWERS),
+    claude: answerClaude(root, answers(plugin())),
     gh: stubGh(root),
+    node: '24.2.0',
     project: project(),
     ...changed,
   });
@@ -63,6 +86,8 @@ describe('failuresOf', () => {
     git(checkout, 'init');
     git(checkout, 'remote', 'add', 'origin', 'https://example.test/toy.git');
     writeManifest(SOUND_MANIFEST);
+    mkdirSync(join(folder('sound'), 'scripts'), { recursive: true });
+    writeFileSync(join(folder('sound'), DRIVER_CONTRACT), '');
   });
 
   afterEach(() => {
@@ -105,14 +130,171 @@ describe('failuresOf', () => {
     sut(asked());
 
     // Assert
-    expect(calls(root)).toEqual([{ args: [TRUST, '--json'], cwd: checkout }]);
+    expect(calls(root)).toEqual([
+      { args: [TRUST, '--json'], cwd: checkout },
+      { args: ['plugin', 'list', '--json'], cwd: checkout },
+    ]);
     expect(git(checkout, 'status', '--porcelain', '--ignored')).toBe('');
   });
 
+  describe('node', () => {
+    it.each(['22.18.0', '22.22.3', '24.2.0', '25.0.0'])(
+      'Given Node %s, When it is checked, Then there is no failure',
+      (node) => {
+        // Arrange
+        const sut = failuresOf;
+
+        // Act
+        const failures = sut(asked({ node }));
+
+        // Assert
+        expect(failures).toEqual([]);
+      },
+    );
+
+    it.each(['20.19.0', '22.17.1', '23.11.0', '24.1.0'])(
+      'Given Node %s, When it is checked, Then the fix is a version of the range',
+      (node) => {
+        // Arrange
+        const sut = failuresOf;
+
+        // Act
+        const failures = sut(asked({ node }));
+
+        // Assert
+        expect(failures).toEqual([
+          {
+            problem: `Node ${node} is not in ^22.18 || >=24.2`,
+            fix: 'install Node 24.2 or later',
+          },
+        ]);
+      },
+    );
+  });
+
+  describe('engine', () => {
+    const checkedWith = (...plugins: readonly object[]): Preflight => ({
+      ...asked(),
+      claude: answerClaude(root, answers(...plugins)),
+    });
+
+    it('Given a craft that is not installed beside another plugin, When the project is checked, Then the fix installs it', () => {
+      // Arrange
+      const sut = failuresOf;
+      const other = plugin({ id: 'craftsman@elsewhere' });
+
+      // Act
+      const failures = sut(checkedWith(other));
+
+      // Assert
+      expect(failures).toEqual([
+        {
+          problem: 'the plugin craft is not installed',
+          fix: 'claude plugin install craft@scolladon, after claude plugin marketplace add scolladon/craft if the marketplace is unknown',
+        },
+      ]);
+    });
+
+    it('Given a disabled craft beside an enabled plugin, When the project is checked, Then the fix enables it', () => {
+      // Arrange
+      const sut = failuresOf;
+      const other = plugin({ id: 'other@scolladon' });
+
+      // Act
+      const failures = sut(checkedWith(other, plugin({ enabled: false })));
+
+      // Assert
+      expect(failures).toEqual([
+        {
+          problem: 'craft@scolladon is disabled in this project',
+          fix: 'claude plugin enable craft@scolladon',
+        },
+      ]);
+    });
+
+    it('Given an installed craft with no driver contract, When the project is checked, Then the fix updates the plugin', () => {
+      // Arrange
+      const sut = failuresOf;
+      const old = plugin({ installPath: folder('old') });
+
+      // Act
+      const failures = sut(checkedWith(old));
+
+      // Assert
+      expect(failures).toEqual([
+        {
+          problem: `craft@scolladon has no driver contract: ${folder('old')}/scripts/driver-state.sh is missing`,
+          fix: 'claude plugin update craft@scolladon',
+        },
+      ]);
+    });
+
+    it('Given a craft read from a folder with no driver contract, When only its install path has one, Then the fix updates the folder', () => {
+      // Arrange
+      const sut = failuresOf;
+      const old = plugin({ readFromFolder: folder('old') });
+
+      // Act
+      const failures = sut(checkedWith(old));
+
+      // Assert
+      expect(failures).toEqual([
+        {
+          problem: `craft@scolladon has no driver contract: ${folder('old')}/scripts/driver-state.sh is missing`,
+          fix: `git -C ${folder('old')} pull`,
+        },
+      ]);
+    });
+
+    it('Given a craft read from a folder with the driver contract, When its install path has none, Then there is no failure', () => {
+      // Arrange
+      const sut = failuresOf;
+      const paths = {
+        installPath: folder('old'),
+        readFromFolder: folder('sound'),
+      };
+
+      // Act
+      const failures = sut(checkedWith(plugin(paths)));
+
+      // Assert
+      expect(failures).toEqual([]);
+    });
+
+    it('Given a project with another engine, When it is checked, Then the fix is a new init and the plugins are not listed', () => {
+      // Arrange
+      const sut = failuresOf;
+
+      // Act
+      const failures = sut(asked({ project: project({ engine: 'plain' }) }));
+
+      // Assert
+      expect(failures).toEqual([
+        {
+          problem: 'craftory cannot run the engine plain',
+          fix: 'craftory init --engine craft, with your other flags given again: it replaces the record',
+        },
+      ]);
+      expect(calls(root).map(({ args }) => args)).toEqual([[TRUST, '--json']]);
+    });
+
+    it('Given a claude that cannot list its plugins, When the project is checked, Then it throws the text of the CLI', () => {
+      // Arrange
+      const sut = failuresOf;
+      const order = asked();
+      const claude = answerClaude(root, { [TRUST]: { text: TRUSTED } });
+
+      // Act / Assert
+      expect(() => sut({ ...order, claude })).toThrow(
+        "error: unknown command 'plugin'",
+      );
+    });
+  });
+
   describe('trust', () => {
-    const answeredBy = (answers: Answers): Preflight => ({
+    const answeredBy = (trust: Answers): Preflight => ({
       ...asked(),
-      claude: answerClaude(root, answers),
+      claude: answerClaude(root, { ...listing(plugin()), ...trust }),
     });
 
     it('Given a directory that Claude Code does not trust, When it is checked, Then the fix is to run claude there once', () => {
```

Expected failures: 12 tests.

| Test file | What fails | Reason |
|---|---|---|
| test/preflight.test.ts, `Then claude is asked in the checkout …` | 1 | The call `plugin list --json` is missing |
| test/preflight.test.ts, `node`, the 4 versions out of the range | 4 | There is no such check: the failures are `[]` |
| test/preflight.test.ts, `engine` | 6 of 7 | The same; for the listing that fails, nothing throws |
| test/package-manifest.test.ts, `Given the Node range that preflight checks …` | 1 | `NODE_RANGE` is not exported: `undefined` |

GUARD, in the same diff:

- `node`, the 4 versions in the range, and `Given a craft read from a folder with the driver contract …`: they pass because nothing is checked yet. They hold the bounds of the range and the choice of the folder after the GREEN.
- test/cli.test.ts, `Given a shell and a sound project, When the entry runs preflight …`: it passes because craftory.ts already runs the command. After the GREEN, it fails if craftory.ts gives no `node`.

GREEN. Apply this diff:

```diff
diff --git a/craftory.ts b/craftory.ts
index 343a7eb..184e394 100755
--- a/craftory.ts
+++ b/craftory.ts
@@ -10,6 +10,7 @@ await craftory({
   directory: process.cwd(),
   gh: 'gh',
   input: process.stdin,
+  node: process.versions.node,
   output: process.stdout,
   userHome: homedir(),
 });
diff --git a/src/cli.ts b/src/cli.ts
index 508c976..9750676 100644
--- a/src/cli.ts
+++ b/src/cli.ts
@@ -47,6 +47,7 @@ export type Invocation = {
   readonly directory: string;
   readonly gh: string;
   readonly input: Readable & { readonly isTTY?: boolean };
+  readonly node: string;
   readonly output: Writable;
   readonly userHome: string;
 };
@@ -240,8 +241,11 @@ const showFailure = ({ problem, fix, lines = [] }: Failure): void => {
   for (const line of lines) console.log(line);
 };
 
-const runPreflight = ({ claude, gh }: Invocation, project: Project): void => {
-  const failures = failuresOf({ claude, gh, project });
+const runPreflight = (
+  { claude, gh, node }: Invocation,
+  project: Project,
+): void => {
+  const failures = failuresOf({ claude, gh, node, project });
   for (const failure of failures) showFailure(failure);
   if (failures.length > 0)
     throw new Error(`preflight: ${failures.length} checks failed`);
diff --git a/src/preflight.ts b/src/preflight.ts
index 53d66e0..d03114c 100644
--- a/src/preflight.ts
+++ b/src/preflight.ts
@@ -1,4 +1,4 @@
-import { spawnSync } from 'node:child_process';
+import { execFileSync, spawnSync } from 'node:child_process';
 import { existsSync, readFileSync } from 'node:fs';
 import { join } from 'node:path';
 import { LIST_SEPARATOR, missingApprovals } from './approvals.ts';
@@ -8,6 +8,7 @@ import type { Project } from './registry.ts';
 export type Preflight = {
   readonly claude: string;
   readonly gh: string;
+  readonly node: string;
   readonly project: Project;
 };
 
@@ -24,11 +25,38 @@ type Answer = {
   readonly text: string;
 };
 
+type Plugin = {
+  readonly id: string;
+  readonly enabled: boolean;
+  readonly installPath: string;
+  // There for a plugin read from its own folder: its installPath is then stale.
+  readonly readFromFolder?: string;
+};
+
+export const NODE_RANGE = '^22.18 || >=24.2';
+const ENGINE = 'craft';
+const PLUGIN = `${ENGINE}@scolladon`;
+const DRIVER_CONTRACT = 'scripts/driver-state.sh';
 const FENCE = '---';
 const BACKLOG_KEY = /^(["']?)backlog\1\s*:(\s|$)/;
 const ADD_KEY =
   'add these lines between its first two --- lines, then commit it';
 
+const isSupported = (version: string): boolean => {
+  const [major = 0, minor = 0] = version.split('.').map(Number);
+  if (major === 22) return minor >= 18;
+  if (major === 24) return minor >= 2;
+  return major > 24;
+};
+
+const nodeFailure = ({ node }: Preflight): Failure | undefined => {
+  if (isSupported(node)) return undefined;
+  return {
+    problem: `Node ${node} is not in ${NODE_RANGE}`,
+    fix: 'install Node 24.2 or later',
+  };
+};
+
 const answerOf = (
   program: string,
   args: readonly string[],
@@ -84,6 +112,52 @@ const remoteFailure = ({ gh, project }: Preflight): Failure | undefined => {
   };
 };
 
+const pluginIn = (claude: string, checkout: string): Plugin | undefined => {
+  const listing: readonly Plugin[] = JSON.parse(
+    execFileSync(claude, ['plugin', 'list', '--json'], {
+      cwd: checkout,
+      encoding: 'utf8',
+    }),
+  );
+  return listing.find(({ id }) => id.startsWith(`${ENGINE}@`));
+};
+
+const contractFailure = (plugin: Plugin): Failure | undefined => {
+  const { id, installPath, readFromFolder } = plugin;
+  const script = join(readFromFolder ?? installPath, DRIVER_CONTRACT);
+  if (existsSync(script)) return undefined;
+  return {
+    problem: `${id} has no driver contract: ${script} is missing`,
+    fix:
+      readFromFolder === undefined
+        ? `claude plugin update ${id}`
+        : `git -C ${readFromFolder} pull`,
+  };
+};
+
+const pluginFailure = (plugin: Plugin | undefined): Failure | undefined => {
+  if (plugin === undefined)
+    return {
+      problem: `the plugin ${ENGINE} is not installed`,
+      fix: `claude plugin install ${PLUGIN}, after claude plugin marketplace add scolladon/craft if the marketplace is unknown`,
+    };
+  const { id, enabled } = plugin;
+  if (enabled) return contractFailure(plugin);
+  return {
+    problem: `${id} is disabled in this project`,
+    fix: `claude plugin enable ${id}`,
+  };
+};
+
+const engineFailure = ({ claude, project }: Preflight): Failure | undefined => {
+  const { engine, path } = project;
+  if (engine === ENGINE) return pluginFailure(pluginIn(claude, path));
+  return {
+    problem: `craftory cannot run the engine ${engine}`,
+    fix: `craftory init --engine ${ENGINE}, with your other flags given again: it replaces the record`,
+  };
+};
+
 const frontMatterOf = (text: string): readonly string[] | undefined => {
   const [first = '', ...lines] = text.split('\n');
   if (first.trim() !== FENCE) return undefined;
@@ -120,8 +194,10 @@ const approvalsFailure = ({ project }: Preflight): Failure | undefined => {
 
 export const failuresOf = (asked: Preflight): readonly Failure[] =>
   [
+    nodeFailure(asked),
     trustFailure(asked),
     remoteFailure(asked),
+    engineFailure(asked),
     manifestFailure(asked),
     approvalsFailure(asked),
   ].filter((failure) => failure !== undefined);
```

REFACTOR: none.

### Gate

`npm run typecheck && npm run lint && npx vitest run test/preflight.test.ts test/cli.test.ts test/package-manifest.test.ts`

Then the phase gate, once, since this is the last part: `npm test`. It runs every test, with a coverage threshold of 80 % of the lines.

### Commit

`feat: name the fix of a Node out of the range and of a craft that is not ready in preflight`

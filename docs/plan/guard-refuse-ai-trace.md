# Plan — guard-refuse-ai-trace

> Source: design doc `docs/design/guard-refuse-ai-trace.md` · Rulings `R-204 to R-209`
> The plan is the implementation script AND the knowledge handoff. Part agents start
> with zero context: whatever a part block omits is paid later as agent rediscovery.
> `plan-lint.sh` enforces the schema below — the plan phase cannot close without it.

Two parts, one after the other, in one working tree and one PR.

```
 approved git push / gh pr create / gh pr merge
        │
 Part 1 ├─ the raw command, and the commits no remote holds ── a pattern matches ──► deny     R1, R3, R4, R6, half of R2
 Part 2 └─ the file of --body-file ─────────────────────────── matches, or no file ─► deny     R5, the rest of R2
```

Why two parts, with the guard in both: one part would hold seven files and six cycles. Between them, a body file with a trace goes out. It is one PR: no release holds that state.

Both parts were built in this order in a throwaway copy. `npm test` passes after each: 1456 tests, then 1474.

Rules, for each part:

- Red test first, one cycle at a time: write its tests, see the stated failure, then write its GREEN. A `GUARD` passes already.
- The code below was seen green. To use a `diff` block, write it to a file **outside the working tree**, then `git apply` it from the root.
- Vitest does not check types: the gate does.
- Functions under 20 lines, nesting at most 2, no boolean parameter, named constants, no `any`, no suppression comment. A comment only says why.
- Titles are Given/When/Then, the body is `// Arrange`, `// Act`, `// Assert`, the subject is `sut`.
- A test writes its reasons by hand. It never computes them with src.
- A test has a home and a repository in a temp directory, never the real ones. Never run craftory.ts, `claude` or `gh` by hand.
- Mutation testing comes later: **never run it yourself**. Do not touch src/processes.ts, src/shell-text.ts or src/session-settings.ts.
- No backlog, ruling, probe or phase number in code, comments, titles or the commit.
- A `git diff` or a `git show` needs `--no-ext-diff` right after its verb, and a shell call of its own: a hook refuses the others.
- Stage the files of the part by name. The commit is one line: no body, no trailer. Do not edit BACKLOG.md or the docs.

`npm test` takes more than two minutes: run it in the background, or with a timeout of 400 s.

Public surface: the package is private, with no barrel, API report or README. Every new export is **internal**: `refusalOfTrace`,
`ShellCall`, `Environment` (src/ai-trace.ts), `shellCallIn` and `denialOf` (test/guard-answer.ts).

## Part 1 — A trace in the commits or in the command

### Context

- `src/ai-trace.ts`, new. One export: `refusalOfTrace(home, directory, command): string | undefined`.
- `src/guard.ts`. `answerTo(home, approvals, payload)` keeps its signature. `refusalOfShell` had the approval check in it: that check moves to
  `refusalOfGuarded`, which then looks for a trace. The payload type gets `cwd`, the directory of the session.
- `test/guard-answer.ts`, new. `denialOf` moves here from the guard test, unchanged. `shellCallIn` is its `shellCall` with a `cwd`.
- `test/ai-trace.test.ts`, new. Everything goes through `answerTo`, on a real repository.
- `test/guard.test.ts`, `test/session-settings.test.ts`. An approved push now reads git, so its payload needs a `cwd` that is a repository.

What a session runs passes through `commandsIn(text): string[]` (src/shell-text.ts): one line for each command, with quoted texts and heredoc bodies taken out.
The guarded calls are found on these lines. The trace is looked for in the raw text, since a PR body is a quoted text.

Helpers of test/git.ts: `git(directory, ...args)`, `createAuthor(root, branch)` (a checkout at root/author with a bare remote, not pushed yet),
`publish(author, file, text)` (commits and pushes).

Traps:

- The hook runs before the command. `git commit -m "<trailer>" && git push` has no commit yet: the raw command denies it.
- `git log --exclude=refs/* --all --not --remotes` reads the HEAD of each worktree, less what a remote-tracking ref holds. The recorded directory is
  never the worktree that is pushed, so do not read the HEAD of the directory alone.
- No `catch`: a git that fails, or a pattern that is no regular expression, throws, the entry exits 1, and the hook blocks the call.
- The approval comes first: a call that is not approved keeps its reason of today, and runs no git.
- The home of a test ends in .craftory. A short name such as h is found in `gh`, and the call is denied for another reason.

The reason, byte for byte:

```
craftory denies git push: a commit that is not pushed holds an AI trace, "Co-Authored-By: Claude <noreply@anthropic.com". Take it out in a call of its own, then try again
```

The quoted text is what the pattern matched, so it stops at `.com`. The place is `the command` for the raw text.

### TDD steps

**Preparation, no behaviour.** Create `test/guard-answer.ts` and apply the diff. The two old test files still pass: the guard does not read `cwd` yet.

```ts
export const shellCallIn = (cwd: string, command: string): string =>
  JSON.stringify({ tool_name: 'Bash', cwd, tool_input: { command } });

export const denialOf = (reason: string) => ({
  hookSpecificOutput: {
    hookEventName: 'PreToolUse',
    permissionDecision: 'deny',
    permissionDecisionReason: reason,
  },
});
```

````diff
diff --git a/test/guard.test.ts b/test/guard.test.ts
--- a/test/guard.test.ts
+++ b/test/guard.test.ts
@@ -11,8 +11,18 @@ import {
 } from 'node:fs';
 import { tmpdir } from 'node:os';
 import { join } from 'node:path';
-import { afterEach, beforeEach, describe, expect, it } from 'vitest';
+import {
+  afterAll,
+  afterEach,
+  beforeAll,
+  beforeEach,
+  describe,
+  expect,
+  it,
+} from 'vitest';
 import { answerTo } from '../src/guard.ts';
+import { git } from './git.ts';
+import { denialOf, shellCallIn } from './guard-answer.ts';
 
 const ENTRY = join(import.meta.dirname, '..', 'guard-call.ts');
 const HOME_NAME = '.craftory';
@@ -371,24 +381,26 @@ const NO_ORDERS = [
   'node "$S/save.mjs" ../craftory',
 ];
 
-const shellCall = (command: string): string =>
-  JSON.stringify({ tool_name: 'Bash', tool_input: { command } });
+// It holds no commit: an approved push has nothing to judge there.
+const REPOSITORY = mkdtempSync(join(tmpdir(), 'craftory-test-'));
+
+const shellCall = (command: string): string => shellCallIn(REPOSITORY, command);
 
 const fileCall = (field: 'file_path' | 'notebook_path', path: string): string =>
   JSON.stringify({ tool_input: { [field]: path } });
 
-const denialOf = (reason: string) => ({
-  hookSpecificOutput: {
-    hookEventName: 'PreToolUse',
-    permissionDecision: 'deny',
-    permissionDecisionReason: reason,
-  },
-});
-
 describe('the guard', () => {
   let root: string;
   let home: string;
 
+  beforeAll(() => {
+    git(REPOSITORY, 'init');
+  });
+
+  afterAll(() => {
+    rmSync(REPOSITORY, { recursive: true, force: true });
+  });
+
   beforeEach(() => {
     root = realpathSync(mkdtempSync(join(tmpdir(), 'craftory-test-')));
     home = join(root, HOME_NAME);
diff --git a/test/session-settings.test.ts b/test/session-settings.test.ts
--- a/test/session-settings.test.ts
+++ b/test/session-settings.test.ts
@@ -14,6 +14,8 @@ import {
   type SessionSettings,
   sessionSettings,
 } from '../src/session-settings.ts';
+import { git } from './git.ts';
+import { shellCallIn } from './guard-answer.ts';
 
 const ENTRY = join(import.meta.dirname, '..', 'record-event.ts');
 const EVENTS: readonly string[] = [
@@ -346,18 +348,16 @@ describe('the guard command', () => {
       mkdirSync(home);
       const settings = settingsWith(home, APPROVALS);
       const sut = guardCommand(settings);
-      const push = {
-        tool_name: 'Bash',
-        tool_input: { command: 'git push' },
-      };
-      const write = {
+      git(root, 'init');
+      const push = shellCallIn(root, 'git push');
+      const write = JSON.stringify({
         tool_name: 'Write',
         tool_input: { file_path: join(home, 'journal') },
-      };
+      });
 
       // Act
       const [pushed, written] = [push, write].map((payload) =>
-        runCommand(sut, JSON.stringify(payload), settings.env, root),
+        runCommand(sut, payload, settings.env, root),
       );
 
       // Assert
````

**Cycle 1 — the commits.** `describe('the search for an AI trace')`, then `describe('in the commits')`. The first red test, with its set-up:

```ts
import { mkdirSync, mkdtempSync, realpathSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { answerTo } from '../src/guard.ts';
import { createAuthor, git, publish } from './git.ts';
import { denialOf, shellCallIn } from './guard-answer.ts';

const APPROVED = ['push=always', 'propose=always', 'integrate=always'];
const TRAILER = 'Co-Authored-By: Claude <noreply@anthropic.com>';
const TRAILER_FOUND = 'Co-Authored-By: Claude <noreply@anthropic.com';
const MESSAGE = `feat: x\n\n${TRAILER}`;

const refusal = (call: string, place: string, trace: string): string =>
  `craftory denies ${call}: ${place} holds an AI trace, "${trace}". Take it out in a call of its own, then try again`;

const COMMIT_REFUSED = refusal(
  'git push',
  'a commit that is not pushed',
  TRAILER_FOUND,
);

const commit = (directory: string, message: string): void => {
  git(directory, 'commit', '--allow-empty', '--message', message);
};

describe('the search for an AI trace', () => {
  let root: string;
  let home: string;
  let checkout: string;
  let worktree: string;

  beforeEach(() => {
    root = realpathSync(mkdtempSync(join(tmpdir(), 'craftory-test-')));
    home = join(root, '.craftory');
    mkdirSync(home);
    checkout = createAuthor(root, 'main');
    publish(checkout, 'first', '1');
    worktree = join(root, 'worktree');
    git(checkout, 'worktree', 'add', '-b', 'item', worktree);
  });

  afterEach(() => {
    rmSync(root, { recursive: true, force: true });
  });

  describe('in the commits', () => {
    it.each([
      { command: 'git push', call: 'git push' },
      { command: 'gh pr create --fill', call: 'gh pr create' },
      { command: 'gh pr merge --squash', call: 'gh pr merge' },
    ])(
      'Given a commit with a trailer that is not pushed, When the session runs $command, Then it is denied and the reason names the commit',
      ({ command, call }) => {
        // Arrange
        const sut = answerTo;
        commit(checkout, MESSAGE);

        // Act
        const result = sut(home, APPROVED, shellCallIn(checkout, command));

        // Assert
        expect(JSON.parse(result)).toEqual(
          denialOf(refusal(call, 'a commit that is not pushed', TRAILER_FOUND)),
        );
      },
    );
```

- RED: Given a commit with a trailer that is not pushed, When the session runs $command, Then it is denied and the reason names the commit.
  The three rows are above. The answer is empty: the guard reads no git.
- RED: Given a commit with a trailer in another worktree, When the session runs %s from the checkout, Then it is denied.
  Rows: `cd ../worktree && git push`, `git -C ../worktree push`. The answer is empty.
- RED: Given a commit with a trailer under a clean one, When the session pushes, Then it is denied. The answer is empty.
- RED: Given a directory that is no repository, When the session runs a call that is not guarded, then a push, Then only the push throws
  (`ls` answers an empty text, the push throws `not a git repository`). The push does not throw: no git runs.
- GUARD, as the guard answers nothing to an approved push today. They hold the search to its limits:
  - Given a commit with a trailer that is already pushed, When the session pushes, Then nothing is answered.
  - Given a commit that says "%s", When the session pushes, Then nothing is answered. Rows: `feat: x`; `feat: x\n\nCo-Authored-By: Ada <ada@example.com>`;
    ``docs: say what a `Co-Authored-By:` or a `Claude-Session:` trailer is``; `docs: say why Generated with is no trace, and what claude.ai/code is`.
  - Given a discard that kept a commit with a trailer under another name, When it deletes the remote branch, Then nothing is answered. Arrange: commit in the
    worktree, `worktree remove`, `branch --move item discarded/item`. The call is `git push origin --delete item`.
- GUARD: Given a commit with a trailer and push refused, When the session pushes, Then the reason is the approval
  (`craftory denies git push: the project did not approve push`). The approval is judged today.
- GREEN: `refusalOfGuarded`, `ShellCall` and `cwd` in the guard, and in the new file `UNPUSHED`, `unpushedMessages` and `refusalOfTrace` with the co-author
  pattern alone. The guard, as it is at the end of the part:

````diff
diff --git a/src/guard.ts b/src/guard.ts
--- a/src/guard.ts
+++ b/src/guard.ts
@@ -1,5 +1,6 @@
 import { existsSync, lstatSync, readlinkSync, realpathSync } from 'node:fs';
 import { basename, dirname, join, resolve, sep } from 'node:path';
+import { refusalOfTrace } from './ai-trace.ts';
 import { commandsIn, FILLER } from './shell-text.ts';
 
 const MISSING_HOME = 'the craftory home argument is missing';
@@ -83,27 +84,40 @@ const isInside = (home: string, path: string): boolean =>
     `${realPathOf(written)}${sep}`.startsWith(`${realPathOf(home)}${sep}`),
   );
 
+const refusalOfGuarded = (
+  home: string,
+  approvals: readonly string[],
+  { directory, command }: ShellCall,
+  lines: readonly string[],
+): string | undefined => {
+  const guarded = GUARDED.filter(({ pattern }) =>
+    lines.some((line) => pattern.test(line)),
+  );
+  const refused = guarded.find(
+    ({ action }) => !approvals.includes(`${action}=always`),
+  );
+  if (refused)
+    return `craftory denies ${refused.call}: the project did not approve ${refused.action}`;
+  const [first] = guarded;
+  const trace = first && refusalOfTrace(home, directory, command);
+  return trace && `craftory denies ${first.call}: ${trace}`;
+};
+
 const refusalOfShell = (
   home: string,
   approvals: readonly string[],
-  shell: string,
+  call: ShellCall,
 ): string | undefined => {
-  const commands = commandsIn(shell);
+  const commands = commandsIn(call.command);
   if (isNamed(home, commands.join('\n'))) return HOME_NAMED;
   const lines = commands.map(caseless);
   if (lines.some((line) => ORDER.test(line))) return ORDER_REFUSAL;
-  const refused = GUARDED.find(
-    ({ action, pattern }) =>
-      !approvals.includes(`${action}=always`) &&
-      lines.some((line) => pattern.test(line)),
-  );
-  return (
-    refused &&
-    `craftory denies ${refused.call}: the project did not approve ${refused.action}`
-  );
+  return refusalOfGuarded(home, approvals, call, lines);
 };
 
+type ShellCall = { readonly directory: string; readonly command: string };
 type GuardedCall = {
+  readonly cwd: string;
   readonly tool_input: {
     readonly command?: string;
     readonly file_path?: string;
@@ -114,10 +128,11 @@ type GuardedCall = {
 const refusalOf = (
   home: string,
   approvals: readonly string[],
-  { tool_input }: GuardedCall,
+  { cwd, tool_input }: GuardedCall,
 ): string | undefined => {
   const { command, file_path, notebook_path } = tool_input;
-  if (command !== undefined) return refusalOfShell(home, approvals, command);
+  if (command !== undefined)
+    return refusalOfShell(home, approvals, { directory: cwd, command });
   const path = file_path ?? notebook_path;
   if (path === undefined) throw new Error(UNKNOWN_CALL);
   return isInside(home, path) ? HOME_WRITTEN : undefined;
````

**Cycle 2 — the raw command and the four defaults.** `describe('in the command')`.

- RED: Given "$trace" in the $place, When the session creates the pull request, Then it is denied and the reason holds the trace.
  18 rows, `DEFAULTS.flatMap` over three commands. The place in the reason is `the command`. The answer is empty: only the commits are read.

```ts
const DEFAULTS = [
  { trace: TRAILER, found: TRAILER_FOUND },
  {
    trace: 'co-authored-by: Claude Opus <noreply@anthropic.com>',
    found: 'co-authored-by: Claude Opus <noreply@anthropic.com',
  },
  {
    trace: 'Claude-Session: https://example.com/a',
    found: 'Claude-Session: https:',
  },
  {
    trace: 'https://claude.ai/code/session_01ab',
    found: 'claude.ai/code/session_0',
  },
  {
    trace: 'Generated with [Claude Code](https://claude.com/claude-code)',
    found: 'Generated with [Claude Code',
  },
  {
    trace: 'Generated with Claude Code',
    found: 'Generated with Claude Code',
  },
];
// title    gh pr create --title "${trace}" --body x
// body     gh pr create -t x -b '${trace}'
// heredoc  gh pr create -t x -b "$(cat <<'E'\nWhat it does.\n\n${trace}\nE\n)"
```

- RED: Given a clean repository, When one command commits a trailer and pushes, Then it is denied. The command is
  `git commit -m "${MESSAGE}" && git push`, the reason names `git push` and `the command`. The answer is empty.
- GUARD: Given a clean repository, When the session runs %s, Then nothing is answered. No pattern matches, or the call is not guarded. Rows:
  `gh pr create --title x --body "It refuses a Co-Authored-By: trailer"`; `gh pr create --title x --body-file - <<E\nWhat it does.\nE`; `git commit -m "${MESSAGE}"`.
- GREEN: `DEFAULT_PATTERNS`, `Text`, `refusalOfText`, and the two texts of `refusalOfTrace`.

**Cycle 3 — the patterns of the home.** `describe('with the patterns of the home')`. The file is `ai-traces` in the home.

- RED: Given two patterns with an empty line between them, When a pull request holds the second in another case, Then it is denied.
  File `made by \\w+bot\n\n^robot:\n`, body `a\nRobot: yes`, trace `Robot:`. The answer is empty: nothing reads the file.
- RED: Given a pattern that is no regular expression, When the session pushes, Then it throws the error that names it. File `robot(\n`, error `robot(`.
  Nothing throws. The repository has no commit to push: a pattern is compiled even for an empty text.
- GUARD: Given a pattern of its own, When the session pushes a clean commit, then one with a default trace, Then only the second is denied.
  File `\n^robot:\n`, clean commit `feat: no robot: here`. The defaults work already. It holds the file to adding, the empty line to matching nothing, `^` to a line start.
- GREEN: `patternsOf`. The new file, whole:

```ts
import { execFileSync } from 'node:child_process';
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';

type Text = { readonly place: string; readonly text: string };

const PATTERNS_FILE = 'ai-traces';
const LINE_END = '\n';
const PATTERN_FLAGS = 'im';
// What Claude Code adds by itself. A text that only names a trailer holds none of these.
const DEFAULT_PATTERNS = [
  String.raw`Co-Authored-By:.*@anthropic\.com`,
  'Claude-Session: *https?:',
  String.raw`claude\.ai/code/session_\w`,
  String.raw`Generated with \[?Claude Code`,
];
// `--all` is then the HEAD of each worktree: a session pushes from one that is not its directory.
const UNPUSHED = [
  'log',
  '--exclude=refs/*',
  '--all',
  '--not',
  '--remotes',
  '--format=%B',
];

// The owner writes this file by hand. It adds to the defaults.
const patternsOf = (home: string): readonly string[] => {
  const file = join(home, PATTERNS_FILE);
  if (!existsSync(file)) return DEFAULT_PATTERNS;
  const own = readFileSync(file, 'utf8')
    .split(LINE_END)
    .map((line) => line.trim())
    .filter((line) => line !== '');
  return [...DEFAULT_PATTERNS, ...own];
};

const unpushedMessages = (directory: string): string =>
  execFileSync('git', ['-C', directory, ...UNPUSHED], { encoding: 'utf8' });

const refusalOfText = (
  patterns: readonly string[],
  { place, text }: Text,
): string | undefined => {
  const trace = patterns
    .map((pattern) => new RegExp(pattern, PATTERN_FLAGS).exec(text)?.[0])
    .find(Boolean);
  return (
    trace &&
    `${place} holds an AI trace, "${trace}". Take it out in a call of its own, then try again`
  );
};

// Why a guarded call is refused, or nothing.
export const refusalOfTrace = (
  home: string,
  directory: string,
  command: string,
): string | undefined => {
  const texts: readonly Text[] = [
    { place: 'the command', text: command },
    { place: 'a commit that is not pushed', text: unpushedMessages(directory) },
  ];
  const patterns = patternsOf(home);
  return texts.map((text) => refusalOfText(patterns, text)).find(Boolean);
};
```

REFACTOR: none is left once the file reads as above.

### Gate

`npm run typecheck && npm run lint && npx vitest run test/ai-trace.test.ts test/guard.test.ts test/session-settings.test.ts` gives 803 tests, all green. Then `npm test`.

### Commit

`feat: refuse a push or a pull request that holds an AI trace`

## Part 2 — A trace in the body file

### Context

- `src/ai-trace.ts`. `refusalOfTrace(home, directory, command)` becomes `refusalOfTrace(home, call: ShellCall, guarded: readonly string[])`.
  `ShellCall` moves here from the guard and gets `lines` and `environment`. `guarded` holds the lines that are guarded calls.
- `src/guard.ts`. `guardedIn(lines)` gives `{ action, call, line }` for each guarded line. `answerTo` gets a fourth argument, `environment: Environment = {}`.
- `guard-call.ts`. The entry passes `process.env`: src reads no environment by itself.
- `test/ai-trace.test.ts`: a `describe('in the body file')` between the command and the patterns. Its helpers `refusal`, `TRAILER`, `TRAILER_FOUND`, `APPROVED`,
  `checkout` and `home` are there from Part 1.
- `test/guard.test.ts`: `runEntry` gets an environment.

What `commandsIn` gives, and why the path is read from the line of the call:

```
 B="$JOB_DIR/pr.md"; cat > $B <<E … E; gh pr create -t x -F "$B"
     ▼ lines
 cat            > $B            gh pr create -t x -F $B
                └ the command writes it: its text is in the command, do not read the old file
```

Traps:

- `caseless` lowers each word of a line. Judge the pattern on `caseless(line)`, and keep `line` itself: it holds the path.
- A `-F` on another line (`grep -F x f; git push`) names no body file.
- The path is compared with the `> path` lines before its variables are replaced.
- A variable of the command comes before one of the environment, and its value can hold one of the environment: two passes, in that order.
- A variable that nobody sets stays in the path. The file is then missing, and the call is refused.

The reason for a file that is not there, byte for byte:

```
craftory denies gh pr create: the guard cannot read /none/pr.md. Write it in a call of its own, then name it by its full path
```

### TDD steps

Set-up of the `describe`, with a directory and a file in capitals to catch a path in lower case:

```ts
let jobs: string;
let file: string;

beforeEach(() => {
  jobs = join(root, 'Jobs');
  mkdirSync(jobs);
  file = join(jobs, 'PR.md');
  writeFileSync(file, `What it does.\n\n${TRAILER}\n`);
});
```

**Cycle 1 — a path as it is written.**

- RED, first: Given a body file with a trailer, When a pull request names it after "%s", Then it is denied and the reason names the file.
  Rows `--body-file `, `--body-file=`, `-F `, `-F`; the command is `gh pr create -t x ${flag}${file}`; the reason is `refusal('gh pr create', file, TRAILER_FOUND)`.
  The answer is empty: no file is read.
- RED: Given a body file with a trailer, When the session runs %s, Then the file is found and the call is denied. The answer holds `${file} holds an AI trace`.
  Rows: `gh pr create -t x -F ../Jobs/PR.md`, `gh pr merge --squash --body-file ../Jobs/PR.md`. The answer is empty.
- RED: Given no file at $path, When a pull request names it, Then it is denied and the reason says what to do. Paths `/none/pr.md` and `/none/$NO_SUCH/pr.md`,
  in double quotes. The answer is empty.
- GUARD: Given a clean body file, When a pull request names it, Then nothing is answered. Nothing is read today.
- GUARD: Given a file with a trailer, When the session runs %s, which does not send its text, Then nothing is answered. Nothing is read today. Rows:
  `cat > ../Jobs/PR.md <<E\nClean.\nE\ngh pr create -t x -F ../Jobs/PR.md`; `gh pr create -t x -F - <<E\nClean.\nE`; `grep -F none ../Jobs/PR.md; git push`.
- GREEN: `ShellCall` with its `lines`, `guardedIn`, `BODY_FILE`, `STDIN`, `bodyFilesOf` with no variable, `textsOf`, the refusal of a missing file.

**Cycle 2 — a variable that the command sets.** More rows of "Then the file is found and the call is denied".

- RED: `J=../Jobs; gh pr create -t x -F "$J/PR.md"`, and `export J='../Jobs' && gh pr create -t x -F ${J}/PR.md`. In a template string write `\${J}`: the lint warns on
  `${` in a plain one. The call is denied, but because the guard cannot read `$J/PR.md`: the answer does not hold the path of the file.
- GREEN: `VARIABLE`, `assignedIn`, and `expanded` with its first `replace`.

**Cycle 3 — a variable of the environment.** The same test now calls `sut(home, APPROVED, call, { JOB_DIR: jobs })`.

- RED: `gh pr create -t x -F "$JOB_DIR/PR.md"`, and `B="$JOB_DIR/PR.md"\ngh pr create -t x --body-file "$B"`. The guard cannot read `$JOB_DIR/PR.md`: it has no environment.
- RED, in `describe('the entry')` of `test/guard.test.ts`: Given a body file named by a variable of its environment, When it gets a pull request, Then it reads that file.
  The same reason.
- GUARD: `JOB_DIR=../Jobs; gh pr create -t x -F $JOB_DIR/PR.md`. The command sets it, and cycle 2 reads that.
- GREEN: `Environment`, the second `replace` of `expanded`, the fourth argument of `answerTo`, and the entry.

````diff
diff --git a/test/guard.test.ts b/test/guard.test.ts
--- a/test/guard.test.ts
+++ b/test/guard.test.ts
@@ -816,10 +816,15 @@ describe('the guard', () => {
   });
 
   describe('the entry', () => {
-    const runEntry = (args: readonly string[], input: string) =>
+    const runEntry = (
+      args: readonly string[],
+      input: string,
+      env: Readonly<Record<string, string>> = {},
+    ) =>
       spawnSync(process.execPath, [ENTRY, ...args], {
         input,
         cwd: root,
+        env: { ...process.env, ...env },
         encoding: 'utf8',
       });
 
@@ -845,6 +850,20 @@ describe('the guard', () => {
       },
     );
 
+    it('Given a body file named by a variable of its environment, When it gets a pull request, Then it reads that file', () => {
+      // Arrange
+      const sut = runEntry;
+      writeFileSync(join(root, 'pr.md'), 'Generated with Claude Code');
+      const call = shellCall('gh pr create -t x -F "$JOB_DIR/pr.md"');
+
+      // Act
+      const result = sut([home, ...ALL_APPROVED], call, { JOB_DIR: root });
+
+      // Assert
+      expect(result.status).toBe(0);
+      expect(result.stdout).toContain('pr.md holds an AI trace');
+    });
+
     it.each([
       {
         given: 'no home',
````

REFACTOR: none is left once the source reads as below. The whole part, from the end of Part 1:

````diff
diff --git a/src/ai-trace.ts b/src/ai-trace.ts
--- a/src/ai-trace.ts
+++ b/src/ai-trace.ts
@@ -1,7 +1,15 @@
 import { execFileSync } from 'node:child_process';
 import { existsSync, readFileSync } from 'node:fs';
-import { join } from 'node:path';
+import { join, resolve } from 'node:path';
 
+export type Environment = Readonly<Record<string, string | undefined>>;
+// `lines` holds each command that a shell runs in `command`.
+export type ShellCall = {
+  readonly directory: string;
+  readonly command: string;
+  readonly lines: readonly string[];
+  readonly environment: Environment;
+};
 type Text = { readonly place: string; readonly text: string };
 
 const PATTERNS_FILE = 'ai-traces';
@@ -23,6 +31,9 @@ const UNPUSHED = [
   '--remotes',
   '--format=%B',
 ];
+const BODY_FILE = / (?:--body-file[ =]|-F ?)(\S+)/;
+const STDIN = '-';
+const VARIABLE = /\$\{?(\w+)\}?/g;
 
 // The owner writes this file by hand. It adds to the defaults.
 const patternsOf = (home: string): readonly string[] => {
@@ -38,6 +49,25 @@ const patternsOf = (home: string): readonly string[] => {
 const unpushedMessages = (directory: string): string =>
   execFileSync('git', ['-C', directory, ...UNPUSHED], { encoding: 'utf8' });
 
+const assignedIn = (command: string, name: string): string | undefined =>
+  new RegExp(`(?:^|[\\s;&(])${name}=["']?([^\\s;&"')]+)`).exec(command)?.[1];
+
+// A variable that the command sets can hold one of the environment.
+const expanded = ({ command, environment }: ShellCall, path: string): string =>
+  path
+    .replace(VARIABLE, (all, name) => assignedIn(command, name) ?? all)
+    .replace(VARIABLE, (all, name) => environment[name] ?? all);
+
+// The files that the guarded lines name. The text of one that the command writes is in the command.
+const bodyFilesOf = (
+  call: ShellCall,
+  guarded: readonly string[],
+): readonly string[] =>
+  guarded
+    .flatMap((line) => BODY_FILE.exec(line)?.[1] ?? [])
+    .filter((file) => file !== STDIN && !call.lines.includes(`> ${file}`))
+    .map((file) => resolve(call.directory, expanded(call, file)));
+
 const refusalOfText = (
   patterns: readonly string[],
   { place, text }: Text,
@@ -51,16 +81,27 @@ const refusalOfText = (
   );
 };
 
-// Why a guarded call is refused, or nothing.
+const textsOf = (
+  { directory, command }: ShellCall,
+  files: readonly string[],
+): readonly Text[] => [
+  { place: 'the command', text: command },
+  { place: 'a commit that is not pushed', text: unpushedMessages(directory) },
+  ...files.map((file) => ({ place: file, text: readFileSync(file, 'utf8') })),
+];
+
+// Why the guarded lines of a call are refused, or nothing.
 export const refusalOfTrace = (
   home: string,
-  directory: string,
-  command: string,
+  call: ShellCall,
+  guarded: readonly string[],
 ): string | undefined => {
-  const texts: readonly Text[] = [
-    { place: 'the command', text: command },
-    { place: 'a commit that is not pushed', text: unpushedMessages(directory) },
-  ];
+  const files = bodyFilesOf(call, guarded);
+  const missing = files.find((file) => !existsSync(file));
+  if (missing !== undefined)
+    return `the guard cannot read ${missing}. Write it in a call of its own, then name it by its full path`;
   const patterns = patternsOf(home);
-  return texts.map((text) => refusalOfText(patterns, text)).find(Boolean);
+  return textsOf(call, files)
+    .map((text) => refusalOfText(patterns, text))
+    .find(Boolean);
 };
diff --git a/guard-call.ts b/guard-call.ts
--- a/guard-call.ts
+++ b/guard-call.ts
@@ -5,4 +5,6 @@ const FIRST_ARGUMENT = 2;
 const STDIN = 0;
 
 const [home, ...approvals] = process.argv.slice(FIRST_ARGUMENT);
-process.stdout.write(answerTo(home, approvals, readFileSync(STDIN, 'utf8')));
+process.stdout.write(
+  answerTo(home, approvals, readFileSync(STDIN, 'utf8'), process.env),
+);
diff --git a/src/guard.ts b/src/guard.ts
--- a/src/guard.ts
+++ b/src/guard.ts
@@ -1,6 +1,10 @@
 import { existsSync, lstatSync, readlinkSync, realpathSync } from 'node:fs';
 import { basename, dirname, join, resolve, sep } from 'node:path';
-import { refusalOfTrace } from './ai-trace.ts';
+import {
+  type Environment,
+  refusalOfTrace,
+  type ShellCall,
+} from './ai-trace.ts';
 import { commandsIn, FILLER } from './shell-text.ts';
 
 const MISSING_HOME = 'the craftory home argument is missing';
@@ -84,23 +88,29 @@ const isInside = (home: string, path: string): boolean =>
     `${realPathOf(written)}${sep}`.startsWith(`${realPathOf(home)}${sep}`),
   );
 
+// The line keeps its case: it can name a file.
+const guardedIn = (lines: readonly string[]) =>
+  GUARDED.flatMap(({ action, call, pattern }) =>
+    lines
+      .filter((line) => pattern.test(caseless(line)))
+      .map((line) => ({ action, call, line })),
+  );
+
 const refusalOfGuarded = (
   home: string,
   approvals: readonly string[],
-  { directory, command }: ShellCall,
-  lines: readonly string[],
+  call: ShellCall,
 ): string | undefined => {
-  const guarded = GUARDED.filter(({ pattern }) =>
-    lines.some((line) => pattern.test(line)),
-  );
+  const guarded = guardedIn(call.lines);
   const refused = guarded.find(
     ({ action }) => !approvals.includes(`${action}=always`),
   );
   if (refused)
     return `craftory denies ${refused.call}: the project did not approve ${refused.action}`;
   const [first] = guarded;
-  const trace = first && refusalOfTrace(home, directory, command);
-  return trace && `craftory denies ${first.call}: ${trace}`;
+  const lines = guarded.map(({ line }) => line);
+  const reason = first && refusalOfTrace(home, call, lines);
+  return reason && `craftory denies ${first.call}: ${reason}`;
 };
 
 const refusalOfShell = (
@@ -108,14 +118,12 @@ const refusalOfShell = (
   approvals: readonly string[],
   call: ShellCall,
 ): string | undefined => {
-  const commands = commandsIn(call.command);
-  if (isNamed(home, commands.join('\n'))) return HOME_NAMED;
-  const lines = commands.map(caseless);
-  if (lines.some((line) => ORDER.test(line))) return ORDER_REFUSAL;
-  return refusalOfGuarded(home, approvals, call, lines);
+  if (isNamed(home, call.lines.join('\n'))) return HOME_NAMED;
+  if (call.lines.some((line) => ORDER.test(caseless(line))))
+    return ORDER_REFUSAL;
+  return refusalOfGuarded(home, approvals, call);
 };
 
-type ShellCall = { readonly directory: string; readonly command: string };
 type GuardedCall = {
   readonly cwd: string;
   readonly tool_input: {
@@ -129,10 +137,16 @@ const refusalOf = (
   home: string,
   approvals: readonly string[],
   { cwd, tool_input }: GuardedCall,
+  environment: Environment,
 ): string | undefined => {
   const { command, file_path, notebook_path } = tool_input;
   if (command !== undefined)
-    return refusalOfShell(home, approvals, { directory: cwd, command });
+    return refusalOfShell(home, approvals, {
+      directory: cwd,
+      command,
+      lines: commandsIn(command),
+      environment,
+    });
   const path = file_path ?? notebook_path;
   if (path === undefined) throw new Error(UNKNOWN_CALL);
   return isInside(home, path) ? HOME_WRITTEN : undefined;
@@ -152,8 +166,9 @@ export const answerTo = (
   home: string | undefined,
   approvals: readonly string[],
   payload: string,
+  environment: Environment = {},
 ): string => {
   if (!home) throw new Error(MISSING_HOME);
-  const reason = refusalOf(home, approvals, JSON.parse(payload));
+  const reason = refusalOf(home, approvals, JSON.parse(payload), environment);
   return reason === undefined ? '' : denial(reason);
 };
````

### Gate

`npm run typecheck && npm run lint && npx vitest run test/ai-trace.test.ts test/guard.test.ts test/session-settings.test.ts` gives 821 tests, all green. Then `npm test`.

### Commit

`feat: refuse a pull request whose body file holds an AI trace or cannot be read`

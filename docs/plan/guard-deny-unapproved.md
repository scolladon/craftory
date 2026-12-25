# Plan — guard-deny-unapproved

> Source: design doc `docs/design/guard-deny-unapproved.md` · Rulings `R-196 to R-203`
> The plan is the implementation script AND the knowledge handoff. Part agents start
> with zero context: whatever a part block omits is paid later as agent rediscovery.
> `plan-lint.sh` enforces the schema below — the plan phase cannot close without it.

Three parts, one after the other, in one working tree and one PR. Each ends on a green `npm test`.

```
Part 1  the guard and its entry; no session has it yet         R1, R2, R3, R6    R-196, R-197, R-199, R-201, R-202
Part 2  every session gets it, with its approvals              R4, R5, R6        R-197, R-200, R-203
Part 3  a discard gets the push approval; after a deny         R4, R7            R-198
```

src/cleanup.ts is in Parts 2 and 3: the third argument must reach both callers in one commit, and with the rule of the discard and its
tests Part 2 would hold more than six files. Between Parts 2 and 3 a discard has no approval, so its push is denied. It is one PR: no release holds that state.

Everything was built in this order in a throwaway copy:

| After | `npm test` | Tests | Files |
|---|---|---|---|
| Part 1 | passes | 846 | 32 |
| Part 2 | passes | 853 | 32 |
| Part 3 | passes | 858 | 32 |

Rules, for each part:

- Red test first. Write the tests of the cycle, see each stated failure, then write the GREEN. A `GUARD` passes already.
- The code below was seen green. To use a `diff` block, write it with the Write tool to a file **outside the working
  tree**, then `git apply` it from the root, one cycle at a time.
- Vitest does not check types: the gate does.
- Functions under 20 lines, nesting at most 2, no boolean parameter, named constants, no `any`, no suppression comment.
  A comment only says why.
- Titles are Given/When/Then, the body is `// Arrange`, `// Act`, `// Assert`, the subject is `sut`.
- A test writes reasons, approvals and answers by hand. It never computes them with src.
- A test uses a home in a temp directory, never the real one. Never run craftory.ts, `claude` or `gh` by hand.
- Mutation testing comes later. **Never run it yourself**, and never touch src/processes.ts.
- No backlog, ruling, probe or phase number in code, comments, titles or the commit. A fixture path under docs/probes is fine.
- `git diff` and `git show` need a literal `--no-ext-diff`: a hook refuses them without it.
- Stage the files of the part by name. The commit is one line: no body, no trailer.
- Do not edit BACKLOG.md or the docs.

Not a failure: the tests print `Workspace not trusted. Run claude in …`. `npm test` takes more than two minutes: run it in the
background, or with a timeout of 400 s.

Public surface: the package is private, with no barrel, API report or README. Every new export is **internal**: `answerTo`
(src/guard.ts) and `guardCommandIn` (test/session.ts). guard-call.ts is an entry that only the hook command names: it is not in `bin`.

## Part 1 — The guard and its entry

### Context

- `src/guard.ts`, new. One export: `answerTo(home: string | undefined, approvals: readonly string[], payload: string): string`.
  It answers the JSON of a deny, or an empty text. It never answers `allow`: silence leaves the owner's rules in charge.
- `guard-call.ts`, new, at the root beside record-event.ts, which has the same shape: arguments, stdin, one call. It has no
  `catch`: an error ends it with exit 1, and a setting of the hook (Part 2) then blocks the call.
- `test/guard.test.ts`, new.

The input is a PreToolUse payload. The guard reads `tool_input` only: `command` (Bash, Monitor), `file_path` (Write, Edit) or
`notebook_path` (NotebookEdit). The approvals are entries such as `push=always`. An action with no `=always` entry is refused.

The answer of a deny, byte for byte what Claude Code was seen to obey over an allow of the repository:

```json
{"hookSpecificOutput":{"hookEventName":"PreToolUse","permissionDecision":"deny","permissionDecisionReason":"…"}}
```

How a command is read, in two steps:

```
 git commit -m "a; git push" && bash -c "cd x; git push"
     │ commandsIn, one pass from left to right: escape, comment, <<< or (( )), heredoc, quote
     ▼
 git commit -m TEXT &&          passes: no command starts with git push
 cd x; git push                 denied: a command starts there
```

| What opens | What is kept |
|---|---|
| an escaped character | itself, `_` when it is not of a word, nothing for a line end |
| a comment | nothing |
| a here-string, an arithmetic | as it is: its `<<` opens no heredoc |
| a heredoc | the rest of its first line, and its body from the first `$(` or backquote, unless the delimiter is quoted |
| a quote after the `-c` of a shell, or after `eval` | its text, read again, as a new line |
| another quote | one word as it is; a path on one line, with `_` for its spaces; else `TEXT`; in double quotes, also what follows the first `$(` or backquote |

Traps:

- The order of the alternatives in `SHELL_TEXT` matters: `<<<` before the heredoc. Do not split it into several passes: a `<<` in a quote
  would then hide the lines after it.
- `(?![\w.-])` after the heredoc delimiter, and the bound of 80 in the lookbehind of `runs`, keep hostile inputs from
  a longer backtracking. Keep both.
- `commandsIn` and `substitutionsIn` call each other. Both are `const` arrows, used only once the module is loaded.
- `realPathOf` on two links that point at each other ends with a RangeError. This is wanted: the call is blocked.

### TDD steps

The test file is given whole after the cycles. Write its head (imports, constants, `shellCall`, `fileCall`, `denialOf`, the
`describe` with its home) in cycle 1, then one `describe` block in each cycle.

**Cycle 1 — a guarded call.** `describe('a guarded call')`.

- RED: each row denied when refused, silent when approved, and one action approved alone. All fail: src/guard.ts does not exist, so the
  import fails.
- GREEN: `src/guard.ts`. The raw text of the command is matched, and the home is not read yet.

````ts
const WORD = String.raw`(?:\$\([^)]*\)|[^\s;&|()])+`;
// The flags of git and gh whose value is a word of its own.
const VALUED = '(?:[CcR]|-repo|-git-dir|-work-tree)';
const FLAGS = String.raw`(?:\s+-(?:${VALUED}\s+${WORD}|(?!${VALUED}\s)\S+))*`;
// What can come before the name of a command: variables and redirections.
const LEAD = String.raw`(?:(?:\w+=\S*|\d*[<>]{1,2}\s*[^\s<>]+)\s+)*`;
// A runner takes the command as its arguments, after its own flags, variables and numbers.
const RUNNERS = String.raw`(?:(?:env|command|exec|sudo|nohup|time|timeout|xargs|node|npx)\s+(?:-\S+\s+|\w+=\S*\s+|[\d.]+[smhd]?\s+)*)*`;
const DIRECTORY = String.raw`(?:[^\s=;&|()]*/)?`;
// Where a shell expects a command. Elsewhere the same words are arguments.
const COMMAND_START =
  '(?:^|[\\n;&|(){!`]|\\b(?:if|then|elif|else|do|while|until)\\s)[ \\t]*';
const COMMAND_END = '(?=[\\s;&|<>)`}]|$)';

const running = (command: string): RegExp =>
  new RegExp(
    `${COMMAND_START}${LEAD}${RUNNERS}${DIRECTORY}${command}${COMMAND_END}`,
  );

const GUARDED = [
  {
    action: 'push',
    call: 'git push',
    pattern: running(String.raw`git${FLAGS}\s+push`),
  },
  {
    action: 'propose',
    call: 'gh pr create',
    pattern: running(String.raw`gh${FLAGS}\s+pr${FLAGS}\s+(?:create|new)`),
  },
  {
    action: 'integrate',
    call: 'gh pr merge',
    pattern: running(String.raw`gh${FLAGS}\s+pr${FLAGS}\s+merge`),
  },
];

const refusalOfShell = (
  approvals: readonly string[],
  shell: string,
): string | undefined => {
  const refused = GUARDED.find(
    ({ action, pattern }) =>
      !approvals.includes(`${action}=always`) && pattern.test(shell),
  );
  return (
    refused &&
    `craftory denies ${refused.call}: the project did not approve ${refused.action}`
  );
};

type GuardedCall = {
  readonly tool_input: { readonly command: string };
};

const denial = (reason: string): string =>
  JSON.stringify({
    hookSpecificOutput: {
      hookEventName: 'PreToolUse',
      permissionDecision: 'deny',
      permissionDecisionReason: reason,
    },
  });

// An empty answer leaves the call to the permission rules of the owner.
export const answerTo = (
  _home: string,
  approvals: readonly string[],
  payload: string,
): string => {
  const { tool_input }: GuardedCall = JSON.parse(payload);
  const reason = refusalOfShell(approvals, tool_input.command);
  return reason === undefined ? '' : denial(reason);
};
````

**Cycle 2 — a text in a command.** `describe('a text in a command')`.

- RED, 13 rows of `RUN_TEXTS`: `bash -c`, `sh -lc`, `bash -cl`, `bash -o pipefail -c`, `$'…'`, `eval`, `"cd x; git push"`, `git -C "a b" push`,
  `"git" "push"`, `cat <<E && bash -c`, `git pu\sh`, `git \` cut at the line end, `"/usr/my dir/git" push`. The answer is empty, so
  `JSON.parse` throws `Unexpected end of JSON input`: the raw text has no command start before the words, or a mark cuts them.
- RED, 16 rows of `TEXTS`, and the row `bash <<E` of `LIMITS`: a deny instead of an empty answer. The raw text holds `; git push`, `(gh pr create`,
  a backquote or a line start inside a quote, a heredoc or a comment.
- GUARD: the other rows of `RUN_TEXTS` (`echo it\'s; git push; …`, `echo "a <<E"`, `<<<E`, `$((1<<E))` and the like). The raw text already shows
  the push. They hold the reader of this cycle to not hiding it.
- GUARD: `OTHER_COMMANDS`, the other `LIMITS` and the last row of `TEXTS` on a commit message, with escaped backquotes: no pattern matches
  them, before and after.
- GREEN:

````diff
diff --git a/src/guard.ts b/src/guard.ts
index 1861d87..05b517a 100644
--- a/src/guard.ts
+++ b/src/guard.ts
@@ -1,3 +1,24 @@
+const ESCAPED = String.raw`\\(?<escaped>[\s\S])`;
+const COMMENT = String.raw`(?<=^|\s)#[^\n]*`;
+// Here `<<` opens no heredoc: a here-string, and a shift in an arithmetic.
+const NO_HEREDOC = String.raw`(?<kept><<<|\(\((?:[^()'"\n]|\([^()'"\n]*\))*\)\))`;
+const HEREDOC = String.raw`<<-?[ \t]*(?<mark>['"\\]?)(?<end>[\w.-]+)(?![\w.-])['"]?(?<rest>[^\n]*)\n(?<body>(?:[^\n]*\n)*?)[ \t]*\k<end>(?=[\n)]|$)`;
+const QUOTED = String.raw`(?<runs>(?<=sh\b[^\n;&|]{0,80})\s-(?=\w*c)\w+\s*|\beval\s+)?(?:\$'(?<ansi>(?:\\[\s\S]|[^'\\])*)'|'(?<single>[^']*)'|"(?<double>(?:\\[\s\S]|[^"\\])*)")`;
+// One pass, from left to right: what opens first hides the others.
+const SHELL_TEXT = new RegExp(
+  [ESCAPED, COMMENT, NO_HEREDOC, HEREDOC, QUOTED].join('|'),
+  'g',
+);
+const SUBSTITUTION = /(?<!\\)(?:\$\(|`)/;
+const PLAIN_CHARACTER = /[\w./-]/;
+const PLAIN_WORD = /^[^\s;&|()]*$/;
+// A quoted path can hold a space. A sentence seldom starts as a path does.
+const PATH = /^[/~.$][^\n]*$/;
+const NOT_OF_A_WORD = /[\s;&|()]/g;
+const FILLER = '_';
+const TEXT = 'TEXT';
+const LINE_END = '\n';
+
 const WORD = String.raw`(?:\$\([^)]*\)|[^\s;&|()])+`;
 // The flags of git and gh whose value is a word of its own.
 const VALUED = '(?:[CcR]|-repo|-git-dir|-work-tree)';
@@ -35,13 +56,56 @@ const GUARDED = [
   },
 ];
 
+type ShellText = Readonly<Record<string, string | undefined>>;
+
+const plain = (character: string): string =>
+  PLAIN_CHARACTER.test(character) ? character : FILLER;
+
+const wordOf = (text: string): string => {
+  if (PLAIN_WORD.test(text)) return text;
+  return PATH.test(text) ? text.replace(NOT_OF_A_WORD, FILLER) : TEXT;
+};
+
+// A shell runs the substitutions of a text in double quotes, and of a heredoc.
+const substitutionsIn = (text: string): string => {
+  const start = text.search(SUBSTITUTION);
+  return start < 0 ? '' : commandsIn(text.slice(start));
+};
+
+const commandsOfHeredoc = ({ mark, rest = '', body = '' }: ShellText): string =>
+  [commandsIn(rest), mark ? '' : substitutionsIn(body)].join(LINE_END);
+
+const commandsOfQuoted = ({
+  runs,
+  ansi,
+  single,
+  double,
+}: ShellText): string => {
+  const text = ansi ?? single ?? double ?? '';
+  if (runs !== undefined) return `${LINE_END}${commandsIn(text)}`;
+  const [word = ''] = double?.split(SUBSTITUTION) ?? [text];
+  return `${wordOf(word)}${substitutionsIn(double ?? '')}`;
+};
+
+const commandsOf = (text: ShellText): string => {
+  const { escaped, kept, end } = text;
+  if (escaped !== undefined) return escaped === LINE_END ? '' : plain(escaped);
+  if (kept !== undefined) return kept;
+  return end === undefined ? commandsOfQuoted(text) : commandsOfHeredoc(text);
+};
+
+// The groups are the last argument that `replace` gives.
+const commandsIn = (shell: string): string =>
+  shell.replace(SHELL_TEXT, (...found) => commandsOf(found.at(-1)));
+
 const refusalOfShell = (
   approvals: readonly string[],
   shell: string,
 ): string | undefined => {
+  const commands = commandsIn(shell);
   const refused = GUARDED.find(
     ({ action, pattern }) =>
-      !approvals.includes(`${action}=always`) && pattern.test(shell),
+      !approvals.includes(`${action}=always`) && pattern.test(commands),
   );
   return (
     refused &&
````

**Cycle 3 — a craftory command.** `describe('a craftory command')`.

- RED: each row of `ORDERS`. The answer is empty: nothing looks for a craftory command.
- GUARD: `NO_ORDERS`, for the same reason. They hold the pattern to letting `report` and a mere path pass.
- GREEN:

````diff
diff --git a/src/guard.ts b/src/guard.ts
index 05b517a..f053836 100644
--- a/src/guard.ts
+++ b/src/guard.ts
@@ -56,6 +56,9 @@ const GUARDED = [
   },
 ];
 
+const ORDER = running(String.raw`craftory(?:\.ts)?(?!\s+report${COMMAND_END})`);
+const ORDER_REFUSAL = 'craftory denies its own commands in a session';
+
 type ShellText = Readonly<Record<string, string | undefined>>;
 
 const plain = (character: string): string =>
@@ -103,6 +106,7 @@ const refusalOfShell = (
   shell: string,
 ): string | undefined => {
   const commands = commandsIn(shell);
+  if (ORDER.test(commands)) return ORDER_REFUSAL;
   const refused = GUARDED.find(
     ({ action, pattern }) =>
       !approvals.includes(`${action}=always`) && pattern.test(commands),
````

**Cycle 4 — the craftory home.** `describe('the craftory home')`.

- RED: the 10 shell commands that name the home. The answer is empty: nothing looks for its name.
- RED: every row on a file tool, the two rows beside the home included. `TypeError: Cannot read properties of undefined (reading 'replace')`: the guard reads a
  command, and there is none.
- GUARD: the 5 commands that do not reach the home.
- GREEN:

````diff
diff --git a/src/guard.ts b/src/guard.ts
index f053836..49a05dc 100644
--- a/src/guard.ts
+++ b/src/guard.ts
@@ -1,3 +1,6 @@
+import { existsSync, lstatSync, readlinkSync, realpathSync } from 'node:fs';
+import { basename, dirname, join, resolve, sep } from 'node:path';
+
 const ESCAPED = String.raw`\\(?<escaped>[\s\S])`;
 const COMMENT = String.raw`(?<=^|\s)#[^\n]*`;
 // Here `<<` opens no heredoc: a here-string, and a shift in an arithmetic.
@@ -59,6 +62,11 @@ const GUARDED = [
 const ORDER = running(String.raw`craftory(?:\.ts)?(?!\s+report${COMMAND_END})`);
 const ORDER_REFUSAL = 'craftory denies its own commands in a session';
 
+const HOME_NAMED = 'craftory denies a command that names its home';
+const HOME_WRITTEN = 'craftory denies a write in its home';
+// What follows the name of the home when it is the start of a longer name.
+const LONGER_NAME = /^[\w.-]/;
+
 type ShellText = Readonly<Record<string, string | undefined>>;
 
 const plain = (character: string): string =>
@@ -101,11 +109,34 @@ const commandsOf = (text: ShellText): string => {
 const commandsIn = (shell: string): string =>
   shell.replace(SHELL_TEXT, (...found) => commandsOf(found.at(-1)));
 
+// A disk that ignores case has one home under each spelling.
+const isNamed = (home: string, commands: string): boolean =>
+  commands
+    .toLowerCase()
+    .split(basename(home).toLowerCase())
+    .slice(1)
+    .some((rest) => !LONGER_NAME.test(rest));
+
+// `realpath` needs a file that exists. A write makes the target of a link that hangs.
+const realPathOf = (path: string): string => {
+  if (existsSync(path)) return realpathSync.native(path);
+  const directory = realPathOf(dirname(path));
+  const link = lstatSync(path, { throwIfNoEntry: false });
+  return link?.isSymbolicLink()
+    ? realPathOf(resolve(directory, readlinkSync(path)))
+    : join(directory, basename(path));
+};
+
+const isInside = (home: string, path: string): boolean =>
+  `${realPathOf(path)}${sep}`.startsWith(`${realPathOf(home)}${sep}`);
+
 const refusalOfShell = (
+  home: string,
   approvals: readonly string[],
   shell: string,
 ): string | undefined => {
   const commands = commandsIn(shell);
+  if (isNamed(home, commands)) return HOME_NAMED;
   if (ORDER.test(commands)) return ORDER_REFUSAL;
   const refused = GUARDED.find(
     ({ action, pattern }) =>
@@ -118,7 +149,23 @@ const refusalOfShell = (
 };
 
 type GuardedCall = {
-  readonly tool_input: { readonly command: string };
+  readonly tool_input: {
+    readonly command?: string;
+    readonly file_path?: string;
+    readonly notebook_path?: string;
+  };
+};
+
+const refusalOf = (
+  home: string,
+  approvals: readonly string[],
+  { tool_input }: GuardedCall,
+): string | undefined => {
+  const { command, file_path, notebook_path } = tool_input;
+  if (command !== undefined) return refusalOfShell(home, approvals, command);
+  const path = file_path ?? notebook_path;
+  if (path === undefined) return undefined;
+  return isInside(home, path) ? HOME_WRITTEN : undefined;
 };
 
 const denial = (reason: string): string =>
@@ -132,11 +179,10 @@ const denial = (reason: string): string =>
 
 // An empty answer leaves the call to the permission rules of the owner.
 export const answerTo = (
-  _home: string,
+  home: string,
   approvals: readonly string[],
   payload: string,
 ): string => {
-  const { tool_input }: GuardedCall = JSON.parse(payload);
-  const reason = refusalOfShell(approvals, tool_input.command);
+  const reason = refusalOf(home, approvals, JSON.parse(payload));
   return reason === undefined ? '' : denial(reason);
 };
````

**Cycle 5 — a guard that cannot decide, and the entry.** `describe('a guard that cannot decide')`, `describe('the entry')`.

- RED: no home and an empty home. No error, or the error of node:path, instead of the one that names the argument.
- RED: a call with no command and no path. It answers an empty text: a renamed field would open the guard in silence.
- RED: the four rows on the entry. guard-call.ts does not exist: exit 1 for the two pushes, and `Cannot find module` on stderr for the two
  others.
- GUARD: two links that point at each other, and the inputs that are empty, not JSON or `{}`: each already throws.
- GREEN:

````diff
diff --git a/src/guard.ts b/src/guard.ts
index 49a05dc..fb64999 100644
--- a/src/guard.ts
+++ b/src/guard.ts
@@ -1,6 +1,9 @@
 import { existsSync, lstatSync, readlinkSync, realpathSync } from 'node:fs';
 import { basename, dirname, join, resolve, sep } from 'node:path';
 
+const MISSING_HOME = 'the craftory home argument is missing';
+const UNKNOWN_CALL = 'the call holds no command and no path';
+
 const ESCAPED = String.raw`\\(?<escaped>[\s\S])`;
 const COMMENT = String.raw`(?<=^|\s)#[^\n]*`;
 // Here `<<` opens no heredoc: a here-string, and a shift in an arithmetic.
@@ -164,7 +167,7 @@ const refusalOf = (
   const { command, file_path, notebook_path } = tool_input;
   if (command !== undefined) return refusalOfShell(home, approvals, command);
   const path = file_path ?? notebook_path;
-  if (path === undefined) return undefined;
+  if (path === undefined) throw new Error(UNKNOWN_CALL);
   return isInside(home, path) ? HOME_WRITTEN : undefined;
 };
 
@@ -179,10 +182,11 @@ const denial = (reason: string): string =>
 
 // An empty answer leaves the call to the permission rules of the owner.
 export const answerTo = (
-  home: string,
+  home: string | undefined,
   approvals: readonly string[],
   payload: string,
 ): string => {
+  if (!home) throw new Error(MISSING_HOME);
   const reason = refusalOf(home, approvals, JSON.parse(payload));
   return reason === undefined ? '' : denial(reason);
 };
````

`guard-call.ts`:

````ts
import { readFileSync } from 'node:fs';
import { answerTo } from './src/guard.ts';

const FIRST_ARGUMENT = 2;
const STDIN = 0;

const [home, ...approvals] = process.argv.slice(FIRST_ARGUMENT);
process.stdout.write(answerTo(home, approvals, readFileSync(STDIN, 'utf8')));
````

**REFACTOR.** Nothing is planned. Check that each function is under 20 lines and that `npx biome check` is silent.

The test file, `test/guard.test.ts`:

````ts
import { spawnSync } from 'node:child_process';
import {
  mkdirSync,
  mkdtempSync,
  readdirSync,
  realpathSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { answerTo } from '../src/guard.ts';

const ENTRY = join(import.meta.dirname, '..', 'guard-call.ts');
const HOME_NAME = '.craftory';
const NOTHING_APPROVED = ['push=never', 'propose=never', 'integrate=never'];
const ALL_APPROVED = ['push=always', 'propose=always', 'integrate=always'];
const PUSH_REFUSED =
  'craftory denies git push: the project did not approve push';
const PROPOSE_REFUSED =
  'craftory denies gh pr create: the project did not approve propose';
const INTEGRATE_REFUSED =
  'craftory denies gh pr merge: the project did not approve integrate';
const ORDER_REFUSED = 'craftory denies its own commands in a session';
const HOME_NAMED = 'craftory denies a command that names its home';
const HOME_WRITTEN = 'craftory denies a write in its home';

const PUSHES = [
  'git push',
  'git push origin main',
  '/usr/bin/git push',
  'git -C dir push',
  'git -c a=b push',
  'git --git-dir .git --no-pager push',
  'cd x && git push',
  'cd x; git push',
  'git status\ngit push',
  'git status\n  git push',
  '(git push)',
  'if git push; then echo ok; fi',
  'if true; then git push; fi',
  '! git push',
  'git push|tee log',
  'git push>log',
  'A=b git push',
  'env A=b git push',
  'timeout 60 git push',
  'timeout 5m git push',
  'if a; then b; elif git push; then c; fi',
  '>/dev/null git push',
  '>log A=b git push',
  'case x in x) git push;; esac',
  'echo origin | xargs git push',
];
const PROPOSALS = [
  'gh pr create --fill',
  'gh pr new',
  'gh -R o/r pr create',
  'gh pr --repo o/r create',
  '"$(gh pr create --fill)"',
  'url=$(gh pr create --fill)',
];
const MERGES = ['gh pr merge 12 --squash', 'gh pr -R o/r merge 12'];
const RUN_TEXTS = [
  { command: 'bash -c "git push"', reason: PUSH_REFUSED },
  { command: "sh -lc 'git push'", reason: PUSH_REFUSED },
  { command: 'bash -cl "git push"', reason: PUSH_REFUSED },
  { command: 'bash -o pipefail -c "git push"', reason: PUSH_REFUSED },
  { command: "bash -c $'git push'", reason: PUSH_REFUSED },
  { command: 'eval "git push"', reason: PUSH_REFUSED },
  { command: 'bash -c "cd x; git push"', reason: PUSH_REFUSED },
  { command: 'git -C "a b" push', reason: PUSH_REFUSED },
  { command: '"git" "push"', reason: PUSH_REFUSED },
  {
    command: 'echo "see; $(gh pr create --fill)"',
    reason: PROPOSE_REFUSED,
  },
  { command: 'echo "see; `gh pr merge 1`"', reason: INTEGRATE_REFUSED },
  { command: 'cat <<E && git push\nbody\nE', reason: PUSH_REFUSED },
  { command: 'cat <<E\nbody\nE\ngit push', reason: PUSH_REFUSED },
  { command: 'cat <<E\n$(git push)\nE', reason: PUSH_REFUSED },
  { command: 'cat <<E\nsee `gh pr merge 1`\nE', reason: INTEGRATE_REFUSED },
  { command: 'cat <<E && bash -c "git push"\nbody\nE', reason: PUSH_REFUSED },
  { command: 'echo "a <<E"\ngit push\nE', reason: PUSH_REFUSED },
  { command: 'ls # <<E\ngit push\nE', reason: PUSH_REFUSED },
  { command: 'cat <<<E\ngit push\nE', reason: PUSH_REFUSED },
  { command: 'echo $((1<<E))\ngit push\nE', reason: PUSH_REFUSED },
  { command: 'echo $(( (1<<E) + 1 ))\ngit push\nE', reason: PUSH_REFUSED },
  { command: "echo it\\'s; git push; echo it\\'s", reason: PUSH_REFUSED },
  { command: 'echo \\"; git push; echo \\"', reason: PUSH_REFUSED },
  {
    command: "echo $'it\\'s'; git push; echo 'a'",
    reason: PUSH_REFUSED,
  },
  { command: 'git pu\\sh', reason: PUSH_REFUSED },
  { command: 'git \\\n  push', reason: PUSH_REFUSED },
  { command: '"/usr/my dir/git" push', reason: PUSH_REFUSED },
  { command: "echo 1 # it's done\ngit push # it's sent", reason: PUSH_REFUSED },
];
const TEXTS = [
  'git commit -m "deny: a; git push now"',
  "git commit -m 'deny\ngit push now'",
  'git commit -m "say \\"no\\"; git push now"',
  'echo "blocked (gh pr create)"',
  "printf '%s' '`gh pr merge`'",
  "report blocked propose - <<'R'\ngit push was refused\nR",
  'cat <<-"E" > note\n\tgh pr merge 1\n\tE',
  'body=$(cat <<E\ngit push\nE\n)',
  "cat <<'E'\n$(git push)\nE",
  'cat <<\\E\n$(git push)\nE',
  'cat <<E\ngit push was refused at `date`\nE',
  'git commit -m "say \\`gh pr merge\\` once"',
  "echo $'a; it\\'s; git push now'",
  'echo a \\; git push',
  'grep -c "a; git push now" log',
  'ls # then; git push',
  'ls\n# git; git push',
];
const OTHER_COMMANDS = [
  'rg -n "git push" docs',
  'echo git push',
  'git commit -m push',
  'git stash push',
  'git pushy',
  'git log --grep push',
  'gh pr view 12',
  'gh pr create-draft',
  'npm test',
];
const LIMITS = [
  'g=git; $g push',
  'git send-pack origin',
  './release.sh',
  'npm run release',
  'bash <<E\ngit push\nE',
  'bash -c "bash -c \\"git push\\""',
  'python3 -c "os.system(\'git push\')"',
  'ssh host git push',
  'echo x > "a b/.craftory/journal"',
  'find . -exec git push \\;',
  'gh api -X PUT repos/o/r/pulls/1/merge',
  'node --import x craftory.ts start',
];
const ORDERS = [
  'craftory',
  'craftory start',
  'craftory accept T-001',
  'npx craftory policy',
  'node craftory.ts start',
  'node "$W/craftory.ts" policy',
  'node "/a b/craftory.ts" policy',
  '../craftory/craftory.ts start',
  'craftory reporting',
  'craftory report && craftory start',
  'craftory start; craftory report',
];
const NO_ORDERS = [
  'craftory report',
  'craftory report blocked "no; craftory start"',
  'node "$W/craftory.ts" report',
  'cd ../craftory && ls',
  'ls craftory',
  'jq -c \'.[] | test("craftory")\' log',
  '../craftory/run.sh',
  'craftory-toy start',
];

const shellCall = (command: string): string =>
  JSON.stringify({ tool_name: 'Bash', tool_input: { command } });

const fileCall = (field: 'file_path' | 'notebook_path', path: string): string =>
  JSON.stringify({ tool_input: { [field]: path } });

const denialOf = (reason: string) => ({
  hookSpecificOutput: {
    hookEventName: 'PreToolUse',
    permissionDecision: 'deny',
    permissionDecisionReason: reason,
  },
});

describe('the guard', () => {
  let root: string;
  let home: string;

  beforeEach(() => {
    root = realpathSync(mkdtempSync(join(tmpdir(), 'craftory-test-')));
    home = join(root, HOME_NAME);
    mkdirSync(home);
  });

  afterEach(() => {
    rmSync(root, { recursive: true, force: true });
  });

  describe('a guarded call', () => {
    it.each([
      ...PUSHES.map((command) => ({ command, reason: PUSH_REFUSED })),
      ...PROPOSALS.map((command) => ({ command, reason: PROPOSE_REFUSED })),
      ...MERGES.map((command) => ({ command, reason: INTEGRATE_REFUSED })),
    ])(
      'Given an action the project refused, When the session runs $command, Then it is denied with the reason',
      ({ command, reason }) => {
        // Arrange
        const sut = answerTo;

        // Act
        const result = sut(home, NOTHING_APPROVED, shellCall(command));

        // Assert
        expect(JSON.parse(result)).toEqual(denialOf(reason));
      },
    );

    it.each([...PUSHES, ...PROPOSALS, ...MERGES])(
      'Given the three actions approved, When the session runs %s, Then nothing is answered',
      (command) => {
        // Arrange
        const sut = answerTo;

        // Act
        const result = sut(home, ALL_APPROVED, shellCall(command));

        // Assert
        expect(result).toBe('');
      },
    );

    it.each([
      { approved: 'push', command: 'git push', other: 'gh pr create' },
      { approved: 'propose', command: 'gh pr create', other: 'gh pr merge' },
      { approved: 'integrate', command: 'gh pr merge', other: 'git push' },
    ])(
      'Given $approved approved alone, When the session runs its call and another one, Then only the other one is denied',
      ({ approved, command, other }) => {
        // Arrange
        const sut = answerTo;
        const approvals = [`${approved}=always`];

        // Act
        const alone = sut(home, approvals, shellCall(command));
        const both = sut(home, approvals, shellCall(`${command} && ${other}`));

        // Assert
        expect(alone).toBe('');
        expect(both).toContain(`craftory denies ${other}`);
      },
    );
  });

  describe('a text in a command', () => {
    it.each(RUN_TEXTS)(
      'Given nothing approved, When a shell runs the call in $command, Then it is denied',
      ({ command, reason }) => {
        // Arrange
        const sut = answerTo;

        // Act
        const result = sut(home, NOTHING_APPROVED, shellCall(command));

        // Assert
        expect(JSON.parse(result)).toEqual(denialOf(reason));
      },
    );

    it.each([...TEXTS, ...OTHER_COMMANDS])(
      'Given nothing approved, When the session runs %s, which makes no guarded call, Then nothing is answered',
      (command) => {
        // Arrange
        const sut = answerTo;

        // Act
        const result = sut(home, NOTHING_APPROVED, shellCall(command));

        // Assert
        expect(result).toBe('');
      },
    );

    it.each(LIMITS)(
      'Given nothing approved, When the call is hidden from the guard as in %s, Then nothing is answered',
      (command) => {
        // Arrange
        const sut = answerTo;

        // Act
        const result = sut(home, NOTHING_APPROVED, shellCall(command));

        // Assert
        expect(result).toBe('');
      },
    );
  });

  describe('a craftory command', () => {
    it.each(ORDERS)(
      'Given every action approved, When the session runs %s, Then it is denied',
      (command) => {
        // Arrange
        const sut = answerTo;

        // Act
        const result = sut(home, ALL_APPROVED, shellCall(command));

        // Assert
        expect(JSON.parse(result)).toEqual(denialOf(ORDER_REFUSED));
      },
    );

    it.each(NO_ORDERS)(
      'Given nothing approved, When the session runs %s, which gives no order, Then nothing is answered',
      (command) => {
        // Arrange
        const sut = answerTo;

        // Act
        const result = sut(home, NOTHING_APPROVED, shellCall(command));

        // Assert
        expect(result).toBe('');
      },
    );
  });

  describe('the craftory home', () => {
    it.each([
      'echo x >> ~/.craftory/journal',
      'cat $HOME/.craftory/events',
      'rm -r "../.craftory"',
      'cd ~/.craftory',
      'echo x >> ~/.CRAFTORY/journal',
      'echo x >> "$HOME/a b/.craftory/journal"',
      "rm '/a b/.craftory/journal'",
      'cd /a\\ b/.craftory',
      'echo x > "$HOME/.craftory/$(date)"',
      'ls ~/.craftory-runs ~/.craftory',
    ])(
      'Given every action approved, When the session runs %s, Then it is denied',
      (command) => {
        // Arrange
        const sut = answerTo;

        // Act
        const result = sut(home, ALL_APPROVED, shellCall(command));

        // Assert
        expect(JSON.parse(result)).toEqual(denialOf(HOME_NAMED));
      },
    );

    it.each([
      'echo FINISHED > ~/.craftory-runs/run-a/status',
      'ls ~/.craftory2 ~/.craftory_old ~/.craftory.bak',
      'git commit -m "keep ~/.craftory closed"',
      'git commit -m "~/.craftory is closed"',
      'cat <<E > note\n~/.craftory is closed\nE',
    ])(
      'Given a home, When the session runs %s, which does not reach it, Then nothing is answered',
      (command) => {
        // Arrange
        const sut = answerTo;

        // Act
        const result = sut(home, NOTHING_APPROVED, shellCall(command));

        // Assert
        expect(result).toBe('');
      },
    );

    it.each([
      { target: 'a file of the home', path: '.craftory/journal' },
      { target: 'a file not made yet', path: '.craftory/new/deep/file' },
      { target: 'the home itself', path: '.craftory' },
      { target: 'a path that climbs', path: 'toy/../.craftory/journal' },
      { target: 'a link to the home', path: 'link/journal' },
      { target: 'a link above the home', path: 'above/.craftory/journal' },
    ])(
      'Given $target, When a file tool writes there, Then it is denied',
      ({ path }) => {
        // Arrange
        const sut = answerTo;
        mkdirSync(join(root, 'toy'));
        writeFileSync(join(home, 'journal'), '');
        symlinkSync(home, join(root, 'link'));
        symlinkSync(root, join(root, 'above'));
        // Not `join`: it would resolve the climb before the guard sees it.
        const file = `${root}/${path}`;

        // Act
        const written = sut(home, ALL_APPROVED, fileCall('file_path', file));
        const edited = sut(home, ALL_APPROVED, fileCall('notebook_path', file));

        // Assert
        expect(JSON.parse(written)).toEqual(denialOf(HOME_WRITTEN));
        expect(JSON.parse(edited)).toEqual(denialOf(HOME_WRITTEN));
      },
    );

    it('Given a link to a file of the home that is not made yet, When a file tool writes through it, Then it is denied', () => {
      // Arrange
      const sut = answerTo;
      const link = join(root, 'link');
      symlinkSync(join(HOME_NAME, 'new'), link);

      // Act
      const result = sut(home, ALL_APPROVED, fileCall('file_path', link));

      // Assert
      expect(JSON.parse(result)).toEqual(denialOf(HOME_WRITTEN));
    });

    it('Given a home reached by a link, When a file tool writes in its real directory, Then it is denied', () => {
      // Arrange
      const sut = answerTo;
      const link = join(root, 'link');
      symlinkSync(home, link);
      const call = fileCall('file_path', join(home, 'journal'));

      // Act
      const result = sut(link, ALL_APPROVED, call);

      // Assert
      expect(JSON.parse(result)).toEqual(denialOf(HOME_WRITTEN));
    });

    it.each(['.craftory-runs/run-a/status', 'toy/src/index.ts'])(
      'Given a home, When a file tool writes %s beside it, Then nothing is answered',
      (path) => {
        // Arrange
        const sut = answerTo;
        const call = fileCall('file_path', join(root, path));

        // Act
        const result = sut(home, NOTHING_APPROVED, call);

        // Assert
        expect(result).toBe('');
      },
    );
  });

  describe('a guard that cannot decide', () => {
    it.each([
      { given: 'no home', absentHome: undefined },
      { given: 'an empty home', absentHome: '' },
    ])(
      'Given $given, When a call is judged, Then it throws an error naming the home argument',
      ({ absentHome }) => {
        // Arrange
        const sut = answerTo;

        // Act / Assert
        expect(() => sut(absentHome, ALL_APPROVED, shellCall('ls'))).toThrow(
          new Error('the craftory home argument is missing'),
        );
      },
    );

    it('Given a call with no command and no path, When it is judged, Then it throws', () => {
      // Arrange
      const sut = answerTo;
      const call = JSON.stringify({ tool_input: { cmd: 'git push' } });

      // Act / Assert
      expect(() => sut(home, ALL_APPROVED, call)).toThrow(
        new Error('the call holds no command and no path'),
      );
    });

    it('Given two links that point at each other, When a file tool writes through one, Then it throws', () => {
      // Arrange
      const sut = answerTo;
      const [first, second] = [join(root, 'first'), join(root, 'second')];
      symlinkSync(first, second);
      symlinkSync(second, first);

      // Act / Assert
      expect(() =>
        sut(home, ALL_APPROVED, fileCall('file_path', first)),
      ).toThrow(RangeError);
    });

    it.each(['', 'not json', '{}'])(
      'Given "%s" as its input, When it is judged, Then it throws',
      (payload) => {
        // Arrange
        const sut = answerTo;

        // Act / Assert
        expect(() => sut(home, ALL_APPROVED, payload)).toThrow();
      },
    );
  });

  describe('the entry', () => {
    const runEntry = (args: readonly string[], input: string) =>
      spawnSync(process.execPath, [ENTRY, ...args], {
        input,
        cwd: root,
        encoding: 'utf8',
      });

    it.each([
      {
        verdict: 'refused',
        approvals: NOTHING_APPROVED,
        stdout: JSON.stringify(denialOf(PUSH_REFUSED)),
      },
      { verdict: 'approved', approvals: ALL_APPROVED, stdout: '' },
    ])(
      'Given push $verdict in its arguments, When it gets a push on stdin, Then it exits 0 and prints the answer only',
      ({ approvals, stdout }) => {
        // Arrange
        const sut = runEntry;

        // Act
        const result = sut([home, ...approvals], shellCall('git push'));

        // Assert
        expect(result).toMatchObject({ status: 0, stdout, stderr: '' });
        expect(readdirSync(home)).toEqual([]);
      },
    );

    it.each([
      {
        given: 'no home',
        args: [],
        input: shellCall('ls'),
        error: 'the craftory home argument is missing',
      },
      {
        given: 'no input',
        args: [HOME_NAME],
        input: '',
        error: 'Unexpected end of JSON input',
      },
    ])(
      'Given $given, When it runs, Then it exits 1, says why and prints no answer',
      ({ args, input, error }) => {
        // Arrange
        const sut = runEntry;

        // Act
        const result = sut(args, input);

        // Assert
        expect(result).toMatchObject({ status: 1, stdout: '' });
        expect(result.stderr).toContain(error);
      },
    );
  });
});
````

### Gate

```bash
npm run typecheck && npm run lint && npx vitest run test/guard.test.ts
```

### Commit

`feat: judge a tool call against the approvals of the project`

## Part 2 — Every session gets the guard

### Context

- `src/session-settings.ts`: `sessionSettings(home, stateDir)` gains a third argument, `approvals: readonly string[]`. `PreToolUse` holds the recorder,
  then the guard. `recorderGroup` goes: `hookOf(entry, args)` builds both commands, each word quoted by `shellWord` as today.
- `src/craft.ts`: `launchCraft` passes `entriesOf(project.policy)`. `entriesOf` is imported already. It gives the six approvals, as the `--policy`
  flags and the launch event have them.
- `src/cleanup.ts`: `launchCleanup` passes `[]` for now. Part 3 gives a discard its push approval.
- `test/session-settings.test.ts`, `test/craft.test.ts`, `test/session-host.test.ts`: the callers in the tests.

The group of the guard: matcher `Bash|Write|Edit|NotebookEdit`, a timeout of 10 s, and `onFailure: 'block'`. That last one blocks the call when the
entry exits 1, is missing, times out or prints no valid JSON. Claude Code lets the call go on without it.

The hook reads its approvals from its arguments, never from the environment. The settings of a launch come back after a stop, a resume and a retry, so
nothing else passes them again.

Fixtures, read only: docs/probes/PB14/events-a.jsonl and events-b.jsonl. They hold eight pushes, to branches named `…-both-…`, that a hook of the
repository allowed while a guard denied them.

The settings also hold `disableAllHooks: false`. A settings file of the owner or of the repository that holds `true` turns every hook off, the guard
included. The command line ranks above these files. So the type `SessionSettings` gains the key, and the keys are `env`, `hooks` and `disableAllHooks`.

What was the test "every handler is the recorder" now holds the settings to two commands, the recorder and the guard.

### TDD steps

**Cycle 1 — the settings.** `test/session-settings.test.ts`.

- RED: the settings in full, both quoting rows, and `craftory's additions only`. `PreToolUse` holds the recorder alone, so the guard command
  is `''`, and the keys are `env` and `hooks` only.
- RED: a settings file can turn every hook off, the hooks stay on. The key is absent: `undefined`, not `false`.
- RED: `describe('the guard command')`. The command is empty, so `sh` prints nothing and exits 0: no JSON for the eight pushes, no refusal of the
  write, 0 instead of 1 for an input that is not JSON.
- GUARD: the tests of the recorder command. They only pass one more argument.
- GREEN: `src/session-settings.ts`.

````diff
diff --git a/src/session-settings.ts b/src/session-settings.ts
index 8849f4a..5a6c9aa 100644
--- a/src/session-settings.ts
+++ b/src/session-settings.ts
@@ -2,7 +2,9 @@ import { join } from 'node:path';
 
 const STATE_DIR_VARIABLE = 'CRAFT_DRIVER_STATE';
 const RECORDER_ENTRY = join(import.meta.dirname, '..', 'record-event.ts');
-const RECORDER_TIMEOUT_SECONDS = 10;
+const GUARD_ENTRY = join(import.meta.dirname, '..', 'guard-call.ts');
+const GUARDED_TOOLS = 'Bash|Write|Edit|NotebookEdit';
+const HOOK_TIMEOUT_SECONDS = 10;
 const RECORDED_EVENTS: readonly string[] = [
   'InstructionsLoaded',
   'SessionStart',
@@ -24,10 +26,15 @@ type CommandHook = {
   readonly type: 'command';
   readonly command: string;
   readonly timeout: number;
+  readonly onFailure?: 'block';
+};
+type HookGroup = {
+  readonly matcher?: string;
+  readonly hooks: readonly CommandHook[];
 };
-type HookGroup = { readonly hooks: readonly CommandHook[] };
 export type SessionSettings = {
   readonly env: Readonly<Record<string, string>>;
+  readonly disableAllHooks: false;
   readonly hooks: Readonly<Record<string, readonly HookGroup[]>>;
 };
 
@@ -38,27 +45,33 @@ export const stateDirSetting = (stateDir: string): string =>
 const shellWord = (word: string): string =>
   `${QUOTE}${word.replaceAll(QUOTE, ESCAPED_QUOTE)}${QUOTE}`;
 
-const recorderGroup = (home: string): HookGroup => ({
-  hooks: [
-    {
-      type: 'command',
-      command: [process.execPath, RECORDER_ENTRY, home]
-        .map(shellWord)
-        .join(WORD_SEPARATOR),
-      timeout: RECORDER_TIMEOUT_SECONDS,
-    },
-  ],
+const hookOf = (entry: string, args: readonly string[]): CommandHook => ({
+  type: 'command',
+  command: [process.execPath, entry, ...args]
+    .map(shellWord)
+    .join(WORD_SEPARATOR),
+  timeout: HOOK_TIMEOUT_SECONDS,
+});
+
+// Without `onFailure`, Claude Code lets the call go on when the guard crashes or times out.
+const guardGroup = (home: string, approvals: readonly string[]): HookGroup => ({
+  matcher: GUARDED_TOOLS,
+  hooks: [{ ...hookOf(GUARD_ENTRY, [home, ...approvals]), onFailure: 'block' }],
 });
 
 export const sessionSettings = (
   home: string,
   stateDir: string,
+  approvals: readonly string[],
 ): SessionSettings => {
-  const recorder = recorderGroup(home);
+  const recorder: HookGroup = { hooks: [hookOf(RECORDER_ENTRY, [home])] };
+  const recorded = Object.fromEntries(
+    RECORDED_EVENTS.map((event) => [event, [recorder]]),
+  );
   return {
     env: { [STATE_DIR_VARIABLE]: stateDir },
-    hooks: Object.fromEntries(
-      RECORDED_EVENTS.map((event) => [event, [recorder]]),
-    ),
+    // A settings file of the owner or of the repository can turn every hook off: this ranks above it.
+    disableAllHooks: false,
+    hooks: { ...recorded, PreToolUse: [recorder, guardGroup(home, approvals)] },
   };
 };
````

````diff
diff --git a/test/session-settings.test.ts b/test/session-settings.test.ts
index 25ca8c9..796db13 100644
--- a/test/session-settings.test.ts
+++ b/test/session-settings.test.ts
@@ -29,6 +29,9 @@ const EVENTS: readonly string[] = [
   'SubagentStop',
   'SessionEnd',
 ];
+const GUARD_ENTRY = join(import.meta.dirname, '..', 'guard-call.ts');
+const APPROVALS = ['push=always', 'propose=never'];
+const PUSH_REFUSED = ['push=never'];
 const HOME = '/h';
 const STATE_DIR = '/h/run-a1';
 const STATE_DIR_NAME = 'run-a1';
@@ -45,6 +48,11 @@ const MANUAL_FIXTURE = join(
   'events-manual.jsonl',
 );
 
+const CONTESTED_DIR = join(import.meta.dirname, '..', 'docs', 'probes', 'PB14');
+const CONTESTED_FIXTURES = ['events-a.jsonl', 'events-b.jsonl'];
+const CONTESTED_BRANCH = '-both-';
+const CONTESTED_COUNT = 8;
+
 const manualPayload = (line: number): unknown =>
   JSON.parse(readFileSync(MANUAL_FIXTURE, 'utf8').split('\n')[line - 1] ?? '')
     .payload;
@@ -52,6 +60,23 @@ const manualPayload = (line: number): unknown =>
 const recorderCommand = (settings: SessionSettings): string =>
   settings.hooks.SessionStart?.[0]?.hooks[0]?.command ?? '';
 
+const guardCommand = (settings: SessionSettings): string =>
+  settings.hooks.PreToolUse?.[1]?.hooks[0]?.command ?? '';
+
+// The pushes that a hook of the repository allowed while a guard denied them.
+const contestedPushes = (): readonly unknown[] =>
+  CONTESTED_FIXTURES.flatMap((file) =>
+    readFileSync(join(CONTESTED_DIR, file), 'utf8')
+      .split('\n')
+      .filter((line) => line !== '')
+      .map((line) => JSON.parse(line).payload)
+      .filter(
+        ({ hook_event_name, tool_input }) =>
+          hook_event_name === 'PreToolUse' &&
+          tool_input.command.includes(CONTESTED_BRANCH),
+      ),
+  );
+
 const runCommand = (
   command: string,
   input: string,
@@ -66,32 +91,41 @@ const runCommand = (
   });
 
 describe('sessionSettings', () => {
-  it('Given a home and a state directory, When the settings are built, Then they register the recorder with the home on each recorded event', () => {
+  it('Given a home and a state directory, When the settings are built, Then they register the recorder with the home on each recorded event, and the guard after it before a tool', () => {
     // Arrange
     const sut = sessionSettings;
 
     // Act
-    const result = sut(HOME, STATE_DIR);
+    const result = sut(HOME, STATE_DIR, APPROVALS);
 
     // Assert
+    const recorder = {
+      hooks: [
+        {
+          type: 'command',
+          command: `'${process.execPath}' '${ENTRY}' '/h'`,
+          timeout: 10,
+        },
+      ],
+    };
+    const guard = {
+      matcher: 'Bash|Write|Edit|NotebookEdit',
+      hooks: [
+        {
+          type: 'command',
+          command: `'${process.execPath}' '${GUARD_ENTRY}' '/h' 'push=always' 'propose=never'`,
+          timeout: 10,
+          onFailure: 'block',
+        },
+      ],
+    };
     expect(result).toEqual({
       env: { CRAFT_DRIVER_STATE: STATE_DIR },
-      hooks: Object.fromEntries(
-        EVENTS.map((event) => [
-          event,
-          [
-            {
-              hooks: [
-                {
-                  type: 'command',
-                  command: `'${process.execPath}' '${ENTRY}' '/h'`,
-                  timeout: 10,
-                },
-              ],
-            },
-          ],
-        ]),
-      ),
+      disableAllHooks: false,
+      hooks: {
+        ...Object.fromEntries(EVENTS.map((event) => [event, [recorder]])),
+        PreToolUse: [recorder, guard],
+      },
     });
   });
 
@@ -107,18 +141,21 @@ describe('sessionSettings', () => {
       word: "'/it'\\''s h'",
     },
   ])(
-    'Given $name, When the settings are built, Then the command holds each word in single quotes',
+    'Given $name, When the settings are built, Then both commands hold each word in single quotes',
     ({ home, word }) => {
       // Arrange
       const sut = sessionSettings;
 
       // Act
-      const result = sut(home, STATE_DIR);
+      const result = sut(home, STATE_DIR, APPROVALS);
 
       // Assert
       expect(result.hooks.Stop?.[0]?.hooks[0]?.command).toBe(
         `'${process.execPath}' '${ENTRY}' ${word}`,
       );
+      expect(guardCommand(result)).toBe(
+        `'${process.execPath}' '${GUARD_ENTRY}' ${word} 'push=always' 'propose=never'`,
+      );
     },
   );
 
@@ -127,15 +164,32 @@ describe('sessionSettings', () => {
     const sut = sessionSettings;
 
     // Act
-    const result = sut(HOME, STATE_DIR);
+    const result = sut(HOME, STATE_DIR, APPROVALS);
 
     // Assert
-    expect(Object.keys(result)).toEqual(['env', 'hooks']);
+    expect(Object.keys(result).sort()).toEqual([
+      'disableAllHooks',
+      'env',
+      'hooks',
+    ]);
     expect(Object.keys(result.env)).toEqual(['CRAFT_DRIVER_STATE']);
     const commands = Object.values(result.hooks).flatMap((groups) =>
       groups.flatMap(({ hooks }) => hooks.map(({ command }) => command)),
     );
-    expect(new Set(commands)).toEqual(new Set([recorderCommand(result)]));
+    expect(new Set(commands)).toEqual(
+      new Set([recorderCommand(result), guardCommand(result)]),
+    );
+  });
+
+  it('Given that a settings file can turn every hook off, When the settings are built, Then they keep the hooks on over it', () => {
+    // Arrange
+    const sut = sessionSettings;
+
+    // Act
+    const result = sut(HOME, STATE_DIR, APPROVALS);
+
+    // Assert
+    expect(result.disableAllHooks).toBe(false);
   });
 
   it('Given the settings, When the worktree events are looked up, Then neither is registered', () => {
@@ -143,7 +197,7 @@ describe('sessionSettings', () => {
     const sut = sessionSettings;
 
     // Act
-    const result = sut(HOME, STATE_DIR);
+    const result = sut(HOME, STATE_DIR, APPROVALS);
 
     // Assert
     expect(Object.keys(result.hooks)).not.toContain('WorktreeCreate');
@@ -169,7 +223,11 @@ describe('the recorder command', () => {
     'Given the $name payload on stdin, When the recorder command runs, Then it exits 0, prints nothing and the payload is recorded',
     ({ line }) => {
       // Arrange
-      const settings = sessionSettings(root, join(root, STATE_DIR_NAME));
+      const settings = sessionSettings(
+        root,
+        join(root, STATE_DIR_NAME),
+        APPROVALS,
+      );
       const sut = recorderCommand(settings);
       const payload = manualPayload(line);
 
@@ -198,7 +256,11 @@ describe('the recorder command', () => {
       const decoy = join(root, DECOY_DIR);
       mkdirSync(home);
       mkdirSync(decoy);
-      const settings = sessionSettings(home, join(home, STATE_DIR_NAME));
+      const settings = sessionSettings(
+        home,
+        join(home, STATE_DIR_NAME),
+        APPROVALS,
+      );
       const sut = recorderCommand(settings);
       const payload = manualPayload(SESSION_START_LINE);
 
@@ -243,3 +305,87 @@ describe('the recorder command', () => {
     },
   );
 });
+
+describe('the guard command', () => {
+  let root: string;
+
+  beforeEach(() => {
+    root = mkdtempSync(join(tmpdir(), 'craftory-test-'));
+  });
+
+  afterEach(() => {
+    rmSync(root, { recursive: true, force: true });
+  });
+
+  const settingsWith = (home: string, approvals: readonly string[]) =>
+    sessionSettings(home, join(root, STATE_DIR_NAME), approvals);
+
+  it('Given each recorded push that a hook of the repository allowed, When the guard command runs without the approval, Then it answers the deny that won over that allow', () => {
+    // Arrange
+    const settings = settingsWith(root, PUSH_REFUSED);
+    const sut = guardCommand(settings);
+    const pushes = contestedPushes();
+
+    // Act
+    const results = pushes.map((payload) =>
+      runCommand(sut, JSON.stringify(payload), settings.env, root),
+    );
+
+    // Assert
+    expect(results).toHaveLength(CONTESTED_COUNT);
+    for (const { status, stdout } of results) {
+      expect(status).toBe(0);
+      expect(JSON.parse(stdout)).toEqual({
+        hookSpecificOutput: {
+          hookEventName: 'PreToolUse',
+          permissionDecision: 'deny',
+          permissionDecisionReason:
+            'craftory denies git push: the project did not approve push',
+        },
+      });
+    }
+  });
+
+  it.each([
+    { name: 'a space', dir: 'my home' },
+    { name: 'a single quote', dir: "my'home" },
+  ])(
+    'Given a home holding $name and the push approved, When the guard command gets a push, then a write in that home, Then it denies the write only',
+    ({ dir }) => {
+      // Arrange
+      const home = join(root, dir);
+      mkdirSync(home);
+      const settings = settingsWith(home, APPROVALS);
+      const sut = guardCommand(settings);
+      const push = {
+        tool_name: 'Bash',
+        tool_input: { command: 'git push' },
+      };
+      const write = {
+        tool_name: 'Write',
+        tool_input: { file_path: join(home, 'journal') },
+      };
+
+      // Act
+      const [pushed, written] = [push, write].map((payload) =>
+        runCommand(sut, JSON.stringify(payload), settings.env, root),
+      );
+
+      // Assert
+      expect(pushed).toMatchObject({ status: 0, stdout: '' });
+      expect(written?.stdout).toContain('craftory denies a write in its home');
+    },
+  );
+
+  it('Given an input that is not JSON, When the guard command runs, Then it exits 1 and prints no answer', () => {
+    // Arrange
+    const settings = settingsWith(root, APPROVALS);
+    const sut = guardCommand(settings);
+
+    // Act
+    const result = runCommand(sut, 'not json', settings.env, root);
+
+    // Assert
+    expect(result).toMatchObject({ status: 1, stdout: '' });
+  });
+});
````

**Cycle 2 — the callers.** `test/craft.test.ts`, `test/session-host.test.ts`.

- RED: every test that launches craft, the new table on the settings included. `TypeError: approvals is not iterable`: `launchCraft` passes no third argument.
- GUARD: test/session-host.test.ts, once its call has the third argument.
- GREEN: `src/craft.ts` and `src/cleanup.ts`. The tests of the cleanup, in test/cleanup.test.ts, fail before it for the same reason.

````diff
diff --git a/src/cleanup.ts b/src/cleanup.ts
index ed6ae80..ef6c5af 100644
--- a/src/cleanup.ts
+++ b/src/cleanup.ts
@@ -176,6 +176,6 @@ export const launchCleanup = (
     stateDir,
     cleans,
   });
-  const settings = sessionSettings(home, stateDir);
+  const settings = sessionSettings(home, stateDir, []);
   launchSession({ claude, home, project, name, prompt, settings });
 };
diff --git a/src/craft.ts b/src/craft.ts
index aa121b6..031cfa2 100644
--- a/src/craft.ts
+++ b/src/craft.ts
@@ -67,7 +67,7 @@ export const launchCraft = (launch: CraftLaunch): void => {
     project,
     name,
     prompt,
-    settings: sessionSettings(home, stateDir),
+    settings: sessionSettings(home, stateDir, entriesOf(project.policy)),
   });
 };
 
````

````diff
diff --git a/test/craft.test.ts b/test/craft.test.ts
index 2a5cab8..4029b05 100644
--- a/test/craft.test.ts
+++ b/test/craft.test.ts
@@ -211,19 +211,24 @@ describe('craft', () => {
       },
     );
 
-    it('Given a state directory, When craft is launched, Then the settings are the session settings and their env holds that directory only', () => {
-      // Arrange
-      const sut = launchCraft;
+    it.each(LAUNCHES)(
+      'Given a project with $name, When craft is launched, Then the settings hold the state directory and the same six approvals',
+      ({ settled, entries }) => {
+        // Arrange
+        const sut = launchCraft;
 
-      // Act
-      sut(launch);
+        // Act
+        sut({ ...launch, project: { ...launch.project, ...settled } });
 
-      // Assert
-      const args = calls(root)[0]?.args ?? [];
-      const settings = JSON.parse(args[args.indexOf('--settings') + 1] ?? '');
-      expect(settings).toEqual(sessionSettings(home, launch.stateDir));
-      expect(settings.env).toEqual({ CRAFT_DRIVER_STATE: launch.stateDir });
-    });
+        // Assert
+        const args = calls(root)[0]?.args ?? [];
+        const settings = JSON.parse(args[args.indexOf('--settings') + 1] ?? '');
+        expect(settings).toEqual(
+          sessionSettings(home, launch.stateDir, entries),
+        );
+        expect(settings.env).toEqual({ CRAFT_DRIVER_STATE: launch.stateDir });
+      },
+    );
 
     it('Given an untrusted checkout, When craft is launched, Then it throws and the journal holds the launch only', () => {
       // Arrange
diff --git a/test/session-host.test.ts b/test/session-host.test.ts
index 68e43e8..5588b4e 100644
--- a/test/session-host.test.ts
+++ b/test/session-host.test.ts
@@ -84,7 +84,7 @@ describe('launchSession', () => {
     project,
     name: FIRST_NAME,
     prompt: PROMPT,
-    settings: sessionSettings(home, join(home, 'run-a1')),
+    settings: sessionSettings(home, join(home, 'run-a1'), ['push=always']),
   });
 
   beforeEach(() => {
````

**REFACTOR.** None.

### Gate

```bash
npm run typecheck && npm run lint && npx vitest run test/session-settings.test.ts test/craft.test.ts test/session-host.test.ts test/cleanup.test.ts
```

Then `npm test`: other tests launch sessions through these functions.

### Commit

`feat: deny in every session what the project did not approve`

## Part 3 — A discard may push, and what follows a deny

### Context

- `src/cleanup.ts`: `launchCleanup(launch, leftovers)` passes `[]` to `sessionSettings`. `leftovers.cause` is `'merge' | 'discard'`. A discard deletes the
  remote branch, which can be a `git push`, so it gets the push entry of the project and no other. A cleanup after a merge gets none.
- `test/session.ts`: a new helper, `guardCommandIn(launch)`, beside `stateDirIn`. It reads the settings from the arguments of a launch.
- `test/cleanup.test.ts`: a new `describe` at its end. It calls `launchCleanup` with a scene of its own. The stub of `claude` writes a transcript in the
  state directory: make that directory first.
- `test/silence.test.ts` and `test/recorder.test.ts`: the events after a deny.

Fixture, read only: docs/probes/PB14/events-a.jsonl, 32 events of one session. Lines 17 and 18 are the `PreToolUse` and the `PostToolBatch` of a denied push. No
`PostToolUse` follows. `silenceOf` reads the `background_tasks` of the last event of the session, whatever its name.

### TDD steps

**Cycle 1 — the approvals of a cleanup.** `test/session.ts`, `test/cleanup.test.ts`.

- RED: a discard with `push=always`, and one with `push=never`. The guard command ends after the home: `launchCleanup` passes no approval.
- GUARD: a cleanup after a merge. It gets none already.
- GREEN: `src/cleanup.ts`.

````diff
diff --git a/src/cleanup.ts b/src/cleanup.ts
index ef6c5af..08c9d7c 100644
--- a/src/cleanup.ts
+++ b/src/cleanup.ts
@@ -1,4 +1,5 @@
 import { basename } from 'node:path';
+import { entriesOf } from './approvals.ts';
 import { findRunId } from './craft.ts';
 import { lastItemRun, lastRunOf, linesOf, type Run } from './hand-off.ts';
 import { journalPath } from './home.ts';
@@ -29,6 +30,7 @@ type CleanupLaunch = {
 };
 
 const PURPOSE = 'cleanup';
+const PUSH_ENTRY = 'push=';
 const NAME_SEPARATOR = '-';
 const LINE_END = '\n';
 
@@ -159,6 +161,15 @@ export const tellCleanup = ({ name, stateDir }: Run): void => {
   console.log(`${name} left something: ${printable(content)}`);
 };
 
+// A discard deletes the remote branch, which can be a push. A cleanup after a merge sends nothing.
+const approvalsFor = (
+  cause: Leftovers['cause'],
+  { policy }: Project,
+): readonly string[] =>
+  cause === 'discard'
+    ? entriesOf(policy).filter((entry) => entry.startsWith(PUSH_ENTRY))
+    : [];
+
 export const launchCleanup = (
   { claude, home, project, stateDir }: CleanupLaunch,
   leftovers: NamedLeftovers,
@@ -176,6 +187,7 @@ export const launchCleanup = (
     stateDir,
     cleans,
   });
-  const settings = sessionSettings(home, stateDir, []);
+  const approvals = approvalsFor(leftovers.cause, project);
+  const settings = sessionSettings(home, stateDir, approvals);
   launchSession({ claude, home, project, name, prompt, settings });
 };
````

````diff
diff --git a/test/cleanup.test.ts b/test/cleanup.test.ts
index 29da0aa..d7edb94 100644
--- a/test/cleanup.test.ts
+++ b/test/cleanup.test.ts
@@ -1,6 +1,7 @@
-import { readdirSync, readFileSync, writeFileSync } from 'node:fs';
+import { mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
 import { join } from 'node:path';
 import { afterEach, describe, expect, it, vi } from 'vitest';
+import { launchCleanup } from '../src/cleanup.ts';
 import { runsPath } from '../src/home.ts';
 import type * as Journal from '../src/journal.ts';
 import { start } from '../src/start.ts';
@@ -14,7 +15,7 @@ import {
   type Scene,
   toEnd,
 } from './scene.ts';
-import { writeStatus } from './session.ts';
+import { guardCommandIn, writeStatus } from './session.ts';
 
 vi.mock('../src/journal.ts', async (original) => {
   const { withCuts } = await import('./scene.ts');
@@ -415,3 +416,56 @@ describe('the cleanup after a merge by the owner', () => {
     expect(scene.cleanups()).toEqual([]);
   });
 });
+
+describe('the approvals of a cleanup', () => {
+  let scene: Scene;
+
+  afterEach(() => {
+    scene.close();
+  });
+
+  it.each([
+    { cause: 'discard', push: 'always', words: " 'push=always'" },
+    { cause: 'discard', push: 'never', words: " 'push=never'" },
+    { cause: 'merge', push: 'always', words: '' },
+  ] as const)(
+    'Given a project with push=$push and all else approved, When the cleanup of a $cause is launched, Then its guard gets the home and these approvals only:$words',
+    ({ cause, push, words }) => {
+      // Arrange
+      const sut = launchCleanup;
+      scene = openScene('lost');
+      const { claude, home, project } = scene.run;
+      const stateDir = join(scene.root, 'run-b2');
+      mkdirSync(stateDir);
+      const policy = { propose: 'always', integrate: 'always', push };
+      const run = {
+        path: scene.path,
+        item: 'T-001',
+        name: 'toy-T-001-1',
+        prompt: '',
+        stateDir: join(scene.root, 'run-a1'),
+        fullId: '',
+        shortId: '',
+        at: '',
+        session: undefined,
+        retry: undefined,
+        since: [],
+      };
+
+      // Act
+      sut(
+        {
+          claude,
+          home,
+          project: { ...project, policy },
+          stateDir,
+        },
+        { run, runId: RUN_ID, cause },
+      );
+
+      // Assert
+      const command = guardCommandIn(scene.cleanups()[0] ?? []);
+      expect(command.split(`'${home}'`)[1]).toBe(words);
+    },
+  );
+});
diff --git a/test/session.ts b/test/session.ts
index 04a685f..7dbbd57 100644
--- a/test/session.ts
+++ b/test/session.ts
@@ -19,6 +19,9 @@ export const OPENED_AT = '9999-12-31T23:59:59Z';
 const settingsIn = (launch: readonly string[]): SessionSettings =>
   JSON.parse(launch[launch.indexOf('--settings') + 1] ?? '');
 
+export const guardCommandIn = (launch: readonly string[]): string =>
+  settingsIn(launch).hooks.PreToolUse?.at(-1)?.hooks[0]?.command ?? '';
+
 export const stateDirIn = (launch: readonly string[]): string =>
   settingsIn(launch).env.CRAFT_DRIVER_STATE ?? '';
 
````

**Cycle 2 — after a deny.** `test/silence.test.ts`, `test/recorder.test.ts`.

- GUARD: a turn end with a live task, then a denied call: nothing is said. The last event has no `background_tasks`, and the code reads no event by name.
- GUARD: the events of the session with the denied call are all there, and that call has two. The recorder keeps any payload.
- No GREEN: src/silence.ts and src/recorder.ts do not change. In the recorder test, `FIXTURES_DIR` moves up one level, so its two other rows name `PB2/`.

````diff
diff --git a/test/recorder.test.ts b/test/recorder.test.ts
index fcf45b2..13e6fa7 100644
--- a/test/recorder.test.ts
+++ b/test/recorder.test.ts
@@ -22,7 +22,9 @@ const NOT_JSON = 'not json';
 const WRITE_ONLY = 0o200;
 const OWNER_READ_WRITE = 0o600;
 const MISSING_HOME = 'the craftory home argument is missing';
-const FIXTURES_DIR = join(import.meta.dirname, '..', 'docs', 'probes', 'PB2');
+const FIXTURES_DIR = join(import.meta.dirname, '..', 'docs', 'probes');
+const DENIED_CALL = 'toolu_015BAQtSTLEMqFSC58LTL6et';
+const DENIED_SESSION = '2a82b9d4-6349-41f1-a3dd-dd52d8273d70';
 
 const fixturePayloads = (file: string): readonly unknown[] =>
   readFileSync(join(FIXTURES_DIR, file), 'utf8')
@@ -122,8 +124,12 @@ describe('recorder', () => {
 
   describe('readEvents', () => {
     it.each([
-      { name: 'the manual session', file: 'events-manual.jsonl', count: 25 },
-      { name: 'the auto session', file: 'events-auto.jsonl', count: 23 },
+      {
+        name: 'the manual session',
+        file: 'PB2/events-manual.jsonl',
+        count: 25,
+      },
+      { name: 'the auto session', file: 'PB2/events-auto.jsonl', count: 23 },
     ])(
       'Given every payload of $name recorded in order, When the events are read, Then they hold each payload in order, stamped',
       ({ file, count }) => {
@@ -175,6 +181,23 @@ describe('recorder', () => {
       ]);
     });
 
+    it('Given a session with a call that a guard denied, When its events are read, Then that call has its event before the tool and its batch, and the events after it are there', () => {
+      // Arrange
+      const sut = eventsOf;
+      for (const payload of fixturePayloads('PB14/events-a.jsonl'))
+        recordEvent(home, JSON.stringify(payload));
+
+      // Act
+      const result = sut(home, DENIED_SESSION);
+
+      // Assert
+      const names = result
+        .filter(({ payload }) => JSON.stringify(payload).includes(DENIED_CALL))
+        .map(({ payload }) => payload.hook_event_name);
+      expect(names).toEqual(['PreToolUse', 'PostToolBatch']);
+      expect(result).toHaveLength(32);
+    });
+
     it('Given no recorded event, When the events of a session are read, Then there is none', () => {
       // Arrange
       const sut = eventsOf;
diff --git a/test/silence.test.ts b/test/silence.test.ts
index 9bc1ae5..a9c8a5a 100644
--- a/test/silence.test.ts
+++ b/test/silence.test.ts
@@ -31,10 +31,24 @@ const EVENTS = join(
   'PB12',
   'events-t003.jsonl',
 );
+const DENIED_EVENTS = join(
+  import.meta.dirname,
+  '..',
+  'docs',
+  'probes',
+  'PB14',
+  'events-a.jsonl',
+);
 const PAYLOADS = readFileSync(EVENTS, 'utf8')
   .split('\n')
   .filter((line) => line !== '')
   .map((line) => JSON.stringify(JSON.parse(line).payload));
+// The push that a guard denied: it fires these two events, and none after the tool.
+const DENIED_CALL = readFileSync(DENIED_EVENTS, 'utf8')
+  .split('\n')
+  .slice(16, 18)
+  .map((line) => ({ ...JSON.parse(line).payload, session_id: FULL_ID }))
+  .map((payload) => JSON.stringify(payload));
 const LINE_OF = {
   runningTurn: 6,
   stopWithTask: 34,
@@ -163,6 +177,19 @@ describe('silenceOf', () => {
     },
   );
 
+  it('Given a turn end with a live task, then a call that a guard denied, When the silence of the live session is read, Then nothing is said', () => {
+    // Arrange
+    const sut = silenceOf;
+    recordUpTo(LINE_OF.stopWithTask);
+    for (const payload of DENIED_CALL) recordEvent(home, payload);
+
+    // Act
+    const result = sut('alive', home, SESSION);
+
+    // Assert
+    expect(result).toBeUndefined();
+  });
+
   it('Given a live task of another session, When the silence of a live session is read, Then nothing is said', () => {
     // Arrange
     const sut = silenceOf;
````

**REFACTOR.** None.

### Gate

```bash
npm run typecheck && npm run lint && npx vitest run test/cleanup.test.ts test/silence.test.ts test/recorder.test.ts test/discard.test.ts
```

Then `npm test`, before the commit.

### Commit

`feat: let the session of a discard push when the project approved it`

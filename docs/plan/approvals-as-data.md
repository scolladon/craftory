# Plan — approvals-as-data

> Source: design doc `docs/design/approvals-as-data.md` · Rulings `R-186 to R-195`
> The plan is the implementation script AND the knowledge handoff. Part agents start
> with zero context: whatever a part block omits is paid later as agent rediscovery.
> `plan-lint.sh` enforces the schema below — the plan phase cannot close without it.

Three parts, one after the other, in one working tree and one PR. Each ends on a green `npm test`.

```
Part 1  src/approvals.ts, and the fixtures that hold six approvals   R5, R7       R-186 to R-188, R-192, R-193
Part 2  init asks, refuses and records six; craftory policy          R1 to R3,    R-186, R-189 to R-192,
                                                                     R5 to R7     R-194, R-195
Part 3  every launch passes the six                                  R4           R-187, R-188
```

Why the fixtures are split over Parts 1 and 3: the change of src/craft.ts breaks exact prompts in ten test files,
and a part may hold six files. A fixture that already holds the six approvals gives the same prompt before and
after that change. So Part 1 moves hand-off, loop and the scene, and Part 3 moves restart, retry and parallel. No file is in two
parts.

Everything was built in this order in a throwaway copy:

| After | `npm test` | Tests | Files | Coverage |
|---|---|---|---|---|
| today | passes | 612 | 30 | 100 % |
| Part 1 | passes | 639 | 31 | 100 % |
| Part 2 | passes | 648 | 31 | 100 % |
| Part 3 | passes | 648 | 31 | 100 % |

Rules, for each part:

- Red test first. Write the tests of the cycle, see each stated failure, then write the GREEN. A `GUARD` passes already.
- The code below was seen green. To use a `diff` block, write it with the Write tool to a file **outside the working
  tree**, then `git apply` it from the root, one cycle at a time.
- Vitest does not check types: the gate does.
- Functions under 20 lines, nesting at most 2, no boolean parameter, named constants, no `any`, no suppression comment.
  A comment only says why.
- Titles are Given/When/Then, the body is `// Arrange`, `// Act`, `// Assert`, the subject is `sut`.
- A test writes the flags and the verdicts by hand. It never imports src/approvals.ts to compute an expectation.
- Each error text and each boundary has an assertion: mutation testing comes later, on the changed lines. **Never run it
  yourself**, and never touch src/processes.ts.
- A test uses a home in a temp directory, never the real one. Never run craftory.ts, `claude` or `gh` by hand.
- No backlog, ruling or phase number in code, comments, titles or the commit. `T-001` as fixture data is fine.
- `git diff` and `git show` need a literal `--no-ext-diff`: a hook refuses them without it.
- Stage the files of the part by name. The commit is one line: no body, no trailer.
- Do not edit BACKLOG.md or the docs.

Not a failure: the tests print `Error: no project is registered at …`. `npm test` takes about two minutes: give it a
timeout of 400 s. test/cli.test.ts alone takes about one.

Public surface: the package is private, with no barrel, API report or README. Every new export is internal. The only
surface is the command line: the usage text and its check in test/cli.test.ts, both in Part 2.

## Part 1 — The approvals, and the fixtures that hold them

### Context

- `src/approvals.ts`, new: the entries, the defaults, the refusal and the questions. Nothing in src uses it yet.
- `test/approvals.test.ts`, new.
- `test/scene.ts`: exports `APPROVALS` and `promptOf(item)`, the one place that writes the six flags. Its fixture holds
  `APPROVALS`. The tests of cleanup and discard use it through `openScene` and do not change.
- `test/claude-stub.ts`: a stub of `claude`, run as a process of its own. It elects T-003 when the prompt is exactly
  the one of T-001. It must know that prompt with and without flags.
- `test/hand-off.test.ts`, `test/loop.test.ts`: `policy: {}` in the fixture, and the literal `'/craft:run T-00n'`.

Today `flagsOf` of src/craft.ts emits one `--policy` flag for each stored entry, in the order of the record. So a
fixture with six entries in the order of `APPROVALS` already gives the prompt of `promptOf`.

`Project.policy` in src/registry.ts stays `Readonly<Record<string, string>>`. That file does not change.

What must hold in src/approvals.ts:

- `approvalsFrom` refuses `teardown`, `ask`, `isolate` and `commit`. The regular expression is anchored at both ends.
- `approvalsOf` gives six keys in the order of `DEFAULTS`, whatever the order of the policy. `teardown` is written last,
  so a stored one never wins over `integrate`, and it keeps its place.
- An unknown answer refuses. An empty one is left out, so that `approvalsOf` gives the default.
- The questions end with one space. `teardown` has none.

### TDD steps

**Cycle 1, `approvalsFrom`.** All RED: src/approvals.ts does not exist, so the file of tests does not load.

- RED `Given %s with each verdict, When the entries are read, Then the approvals hold the verdict`: the five actions
  that can be named, each with `always` and with `never`.
- RED `Given one action twice, When the entries are read, Then the last one wins`: `push=always`, `push=never`.
- RED `Given the entry %s after a good one, When the entries are read, Then it throws and names it`: `push`, `push=`,
  `=always`, `push=ask`, `push=always=never`, `git-push=always`, `nope=always`, `isolate=always`, `commit=always`,
  `teardown=always`. Compare the whole text, with `toThrow(new Error(…))`: `not an approval: <entry>; give push,
  propose, integrate, external-send or backlog-write, =always or =never; teardown follows integrate`.

GREEN: `Approvals`, `ENTRY`, `approvalFrom`, `approvalsFrom`.

**Cycle 2, `approvalsOf` and `entriesOf`.** All RED: the export is missing, `sut is not a function`.

- RED `Given $given, When its approvals are asked, Then the defaults fill it and teardown follows integrate`, four
  cases against the whole map of six: `{}`; `{ push: 'always', 'backlog-write': 'never' }`; `{ integrate: 'always' }`,
  where `teardown` is `always`; `{ integrate: 'never', teardown: 'always' }`, where `teardown` is `never`.
- RED `Given a policy in another order, When its entries are asked, Then the six come in the order of the table`:
  `{ integrate: 'always', push: 'always' }` gives `push=always`, `propose=never`, `integrate=always`,
  `teardown=always`, `external-send=never`, `backlog-write=always`, as an array.

GREEN: `DEFAULTS`, `approvalsOf`, `entriesOf`.

**Cycle 3, `refuseUnpublishable`.** RED: the export is missing.

- RED `Given the policy $policy, When it is checked, Then it throws and names $missing`:
  `{ propose: 'always' }` names `push`; `{ push: 'always', propose: 'never' }` names `propose`; `{}` names
  `push and propose`. The whole text: `not registered: craftory needs <missing> approved, or no pull request can exist`.
- RED `Given push and propose approved, When the policy is checked, Then it does not throw`.

GREEN: `REQUIRED`, `LIST_SEPARATOR`, `refuseUnpublishable`.

**Cycle 4, `askMissing`.** RED: the export is missing. The test passes an `ask` that records the question and gives the
next answer.

- RED `Given no approval, When the owner answers, Then the five questions are asked in order, yes approves, any other
  text refuses and an empty answer is left out`. Answers `y`, `YES`, empty, `yesterday`, `n`. The five questions are
  compared word for word. The result is `push` and `propose` always, `external-send` and `backlog-write` never, and no
  `integrate`.
- RED `Given approvals from flags, When the owner answers, Then only the other actions are asked and the given ones are
  kept`. Given `{ push: 'never', propose: 'always' }`, answers `Y`, `okay`, `y`: the last three questions only;
  `integrate` always, `external-send` never, `backlog-write` always.

GREEN: `YES`, `QUESTIONS`, `Ask`, `askMissing`. The whole file at the end of the cycle:

```ts
export type Approvals = Readonly<Record<string, string>>;

const APPROVED = 'always';
const REFUSED = 'never';
const ENTRY =
  /^(push|propose|integrate|external-send|backlog-write)=(always|never)$/;
const REQUIRED = ['push', 'propose'];
const LIST_SEPARATOR = ' and ';
const YES = /^y(es)?$/i;

// What holds for an action the owner said nothing about, in the order the flags are passed.
const DEFAULTS = {
  push: REFUSED,
  propose: REFUSED,
  integrate: REFUSED,
  teardown: REFUSED,
  'external-send': REFUSED,
  'backlog-write': APPROVED,
};

const QUESTIONS = {
  push: 'push: push the branch of an item? Required [y/N] ',
  propose: 'propose: open a pull request? Required [y/N] ',
  integrate: 'integrate: merge a pull request you did not read? [y/N] ',
  'external-send': 'external-send: send to another service? [y/N] ',
  'backlog-write': 'backlog-write: tick the item in the backlog? [Y/n] ',
};

export type Ask = (question: string) => Promise<string>;

const approvalFrom = (entry: string): readonly [string, string] => {
  const [, action, verdict] = ENTRY.exec(entry) ?? [];
  if (action === undefined || verdict === undefined)
    throw new Error(
      `not an approval: ${entry}; give push, propose, integrate, external-send or backlog-write, =always or =never; teardown follows integrate`,
    );
  return [action, verdict];
};

export const approvalsFrom = (entries: readonly string[]): Approvals =>
  Object.fromEntries(entries.map(approvalFrom));

export const approvalsOf = (policy: Approvals): Approvals => {
  const approvals = { ...DEFAULTS, ...policy };
  return { ...approvals, teardown: approvals.integrate };
};

export const entriesOf = (policy: Approvals): readonly string[] =>
  Object.entries(approvalsOf(policy)).map((approval) => approval.join('='));

export const refuseUnpublishable = (policy: Approvals): void => {
  const missing = REQUIRED.filter((action) => policy[action] !== APPROVED);
  if (missing.length > 0)
    throw new Error(
      `not registered: craftory needs ${missing.join(LIST_SEPARATOR)} approved, or no pull request can exist`,
    );
};

export const askMissing = async (
  ask: Ask,
  given: Approvals,
): Promise<Approvals> => {
  let policy = given;
  for (const [action, question] of Object.entries(QUESTIONS)) {
    if (action in given) continue;
    const answer = await ask(question);
    if (answer === '') continue;
    policy = { ...policy, [action]: YES.test(answer) ? APPROVED : REFUSED };
  }
  return policy;
};
```

**REFACTOR, the fixtures.** No new behaviour, so no RED. GUARD: test/hand-off.test.ts, test/loop.test.ts,
test/cleanup.test.ts and test/discard.test.ts pass before and after, since the fixture and the expectation move together.

```diff
diff --git a/test/claude-stub.ts b/test/claude-stub.ts
index 10807c5..40ca08e 100644
--- a/test/claude-stub.ts
+++ b/test/claude-stub.ts
@@ -10,7 +10,7 @@ const BLOCKED = 'BLOCKED build: tests are red\n';
 const NOT_MERGED =
   'BLOCKED integrate: not merged https://example.test/toy/pull/1\n';
 const CRAFT_COMMAND = '/craft:run';
-const ELECTING_PROMPT = '/craft:run T-001';
+const ELECTING_ITEM = ' T-001';
 const SHORT_ID_LENGTH = 8;
 const COPY_ID = 'c0b1c0b1';
 const resumed = args[1] === '--resume';
@@ -120,7 +120,7 @@ const endRunAt = (index: number): void => {
     writeStatus(args, BLOCKED);
     return;
   }
-  if (args.at(-1) === ELECTING_PROMPT)
+  if (args.at(-1)?.endsWith(ELECTING_ITEM))
     writeElection(args, 'It is urgent.\n', '/craft:run T-003\n');
   writeStatus(args, FINISHED);
 };
diff --git a/test/scene.ts b/test/scene.ts
index 8f7f05e..b46fcdb 100644
--- a/test/scene.ts
+++ b/test/scene.ts
@@ -33,6 +33,22 @@ const FULL_ID = '92888960-5d0c-4b7e-9f43-0c7a3f1f5b11';
 // A resume after a crash comes after more than 90 s.
 const MAX_POLLS = 150;
 const CRAFT_COMMAND = '/craft:run';
+// Written by hand: a test must not repeat what src computes.
+const POLICY_FLAGS =
+  '--policy push=always --policy propose=always --policy integrate=never --policy teardown=never --policy external-send=never --policy backlog-write=always';
+
+export const APPROVALS = {
+  push: 'always',
+  propose: 'always',
+  integrate: 'never',
+  teardown: 'never',
+  'external-send': 'never',
+  'backlog-write': 'always',
+};
+
+// The prompt of an item of a project that holds APPROVALS.
+export const promptOf = (item: string): string =>
+  `${CRAFT_COMMAND} ${POLICY_FLAGS} ${item}`;
 
 // The kill comes at this line of the journal, counted from `cutAt`.
 const cutting: { cut: Cut | undefined; lines: number } = {
@@ -94,7 +110,7 @@ export const openScene = (mode: string, state = 'MERGED') => {
       backlog: 'BACKLOG.md',
       engine: 'craft',
       channel: 'remote-control',
-      policy: {},
+      policy: APPROVALS,
     },
     item: undefined,
   };
@@ -152,7 +168,7 @@ export const openScene = (mode: string, state = 'MERGED') => {
     launchesOf: (item: string) =>
       calls(root)
         .map(({ args }) => args)
-        .filter((args) => args.at(-1) === `${CRAFT_COMMAND} ${item}`),
+        .filter((args) => args.at(-1) === promptOf(item)),
     // The launches of anything while the hand-off before them had no `settled` line.
     earlyLaunches: () =>
       journal()
```

In test/hand-off.test.ts and test/loop.test.ts:

- Import `APPROVALS` and `promptOf` from `./scene.ts`, just before the import of `./session.ts`.
- The fixture: `policy: {}` becomes `policy: APPROVALS`.
- Each expected `'/craft:run T-00n'` becomes `promptOf('T-00n')`. In test/loop.test.ts, also the two templates with
  `first` and `second`.
- Leave alone what a session or an old journal wrote: the elections `'/craft:run T-003\n'`, and in
  test/hand-off.test.ts the default prompt of `launchIn` and `'/craft:run --config T-002 T-003'`.

### Gate

```sh
npx vitest run test/approvals.test.ts test/hand-off.test.ts test/loop.test.ts test/cleanup.test.ts test/discard.test.ts test/retry.test.ts test/restart.test.ts
npm run typecheck
npm run lint
```

Then `npm test`, before the commit.

### Commit

`feat: read, complete and ask the approvals of a project`

## Part 2 — init asks and refuses, and craftory policy shows and sets

### Context

- `src/init.ts`: `init(home, project)` calls `refuseUnpublishable` before it opens the home.
- `src/cli.ts`: `Invocation` gains `input` and `output`. `approvalOf`, `APPROVAL` and `APPROVAL_SEPARATOR` go.
  `runInit(home, project)` becomes `runInit(invocation, args)`, async. New: `askAtTerminal`, `setPolicy`, `runPolicy`.
- `src/journal.ts`: one more kind in `Transition`, `policy`. No reader of the journal needs a change: each one filters on
  its kinds.
- `craftory.ts`: passes `process.stdin` and `process.stdout`. No logic there.
- `test/init.test.ts`: `projectAt(repo, config)` already approves `push` and `propose`.
- `test/cli.test.ts`: `invokeOn(mode)` builds the `Invocation`; a bare `init` is in most tests.

From Part 1, read-only. src/approvals.ts:

```ts
export type Approvals = Readonly<Record<string, string>>;
export const approvalsFrom = (entries: readonly string[]): Approvals;   // throws `not an approval: push=ask; give …`
export const approvalsOf = (policy: Approvals): Approvals;              // the six, teardown = integrate
export const entriesOf = (policy: Approvals): readonly string[];        // 'push=always', … six, in order
export const refuseUnpublishable = (policy: Approvals): void;           // `not registered: craftory needs push approved, …`
export const askMissing = (ask: (question: string) => Promise<string>, given: Approvals): Promise<Approvals>;
```

test/scene.ts exports `APPROVALS` (`push`, `propose` and `backlog-write` always, the three others never) and
`promptOf(item)`, the prompt with its six flags.

What must hold:

- `init` checks the flags before the first question: `projectFrom` calls `approvalsFrom` and throws.
- The readline interface is opened only when `input.isTTY`, and closed in a `finally`, else the process never ends.
- readline keeps only the line that answers the question asked. A test answers each question when it is printed.
- `init` is not journaled. A change by `policy` is: first the registry, then the journal, then the print.
- `policy` reads the approvals from the record, so what it does not name is kept. It accepts `push=never`.
- `policy` with no argument writes nothing, and does not print `applies from the next craftory start`.

### TDD steps

**Cycle 1, the refusal (R1).**

- RED, in test/init.test.ts, `Given a project with $missing not approved, When it is initialised, Then it throws and no
  home is made`: `push` never; `propose` never; `{}`, which names `push and propose`. Assert the text
  `craftory needs <missing> approved`, and that the home does not exist (`existsSync`). It fails: `init` registers any policy.
- GREEN: the call in src/init.ts.
- The bare `init` of test/cli.test.ts is now refused. Fix its helper in the same cycle:
  - `const REQUIRED = ['--policy', 'push=always', '--policy', 'propose=always'];` and
    `const INIT = ['init', ...REQUIRED];`
  - Each `sut('init'` becomes `sut(...INIT`, and `invoke('init'` becomes `invoke(...INIT`. The entry test too.
  - `invocation(...args)` below replaces the object built in `invokeOn`. Import `PassThrough` from `node:stream`, and
    `type Invocation` from src/cli.ts. `terminal` is for cycle 3.
  - `Given a merge that another start waits for while the sessions are listed`: `invocation` writes the stub again, so
    build `const order = invocation('retry', 'T-001');` **before** `const claude = stubClaude(root, 'blocked', …)`,
    then call `sut(order)`. The path of the stub is the same.

```ts
  const invocation = (...args: readonly string[]): Invocation => ({
    args,
    claude: stubClaude(root, 'finished', FULL_ID),
    directory: checkout,
    gh: stubGh(root, MERGED),
    input: new PassThrough(),
    output: new PassThrough(),
    userHome: root,
  });

  const invokeOn =
    (mode: string) =>
    (...args: readonly string[]): Promise<void> =>
      craftory({
        ...invocation(...args),
        claude: stubClaude(root, mode, FULL_ID),
      });

  const invoke = invokeOn('finished');

  // A line written before its question is lost: each answer waits for the question.
  const terminal = (...answers: readonly string[]) => {
    const input = Object.assign(new PassThrough(), { isTTY: true });
    const output = new PassThrough();
    const questions: string[] = [];
    output.on('data', (question: Buffer) => {
      input.write(`${answers[questions.length] ?? ''}\n`);
      questions.push(question.toString());
    });
    return { input, output, questions };
  };
```

**Cycle 2, the record (R3, R5, R7).** In test/cli.test.ts.

- RED `Given a checkout and the two required approvals, When it is initialised, Then it is registered with the defaults
  and the lines to commit are printed`: the policy is `APPROVALS`. The record holds two actions today.
- RED `Given every flag, …`: with `--policy integrate=always --policy backlog-write=never` after the two required, the
  policy is `{ ...APPROVALS, integrate: 'always', teardown: 'always', 'backlog-write': 'never' }`. It lacks two today.
- RED, in `describe('start')`, the two literal prompts become `promptOf('T-001')` and `promptOf('T-002')`. The prompt
  has two flags today.
- The cases of `not an <action>=<verdict> policy` go. In their place `Given the flags $flags and no terminal, When a
  project is initialised, Then it throws, asks nothing and registers nothing`, through
  `craftory({ ...invocation('init', ...flags), output })`. Assert the message, `output.read()` null, and no `.craftory`
  in the root:
  - RED `--policy push=ask`: `not an approval: push=ask;`. Today the text is the one of a missing approval.
  - GUARD `--policy propose=always`: `not registered: craftory needs push approved`. Cycle 1 refuses it.
  - GUARD no flag: `not registered: craftory needs push and propose approved`. The same.
- GREEN: `approvalsFrom` in `projectFrom`; the three old names go; `runInit(invocation, args)` registers
  `approvalsOf(asked.policy)`.

**Cycle 3, the questions (R2).**

- RED, the test below. It fails with `craftory needs propose approved`: nothing asks.
- GUARD: `Given the flags [] and no terminal` still finds no question in `output`.
- GREEN: `input` and `output` in `Invocation`, `askAtTerminal`, its call in `runInit`, and the two lines of craftory.ts.

```ts
    it('Given a terminal and push from a flag, When the owner answers each question, Then the answers are registered with the default of an empty one', async () => {
      // Arrange
      const sut = craftory;
      const { input, output, questions } = terminal('y', '', 'yes', 'n');
      const flags = ['--policy', 'push=always'];

      // Act
      await sut({ ...invocation('init', ...flags), input, output });

      // Assert
      expect(questions).toEqual([
        'propose: open a pull request? Required [y/N] ',
        'integrate: merge a pull request you did not read? [y/N] ',
        'external-send: send to another service? [y/N] ',
        'backlog-write: tick the item in the backlog? [Y/n] ',
      ]);
      expect(readProjects(home)[0]?.policy).toEqual({
        ...APPROVALS,
        'external-send': 'always',
        'backlog-write': 'never',
      });
      expect(input.isPaused()).toBe(true);
    });
```

**Cycle 4, `craftory policy` (R5 to R7).** A new `describe('policy')` before `describe('backlog lint')`. All RED: `policy`
is no command yet, so craftory throws its usage. Clear `print` after the `init`.

- RED `Given a registered project, When policy is given nothing, Then the six approvals are printed in order and nothing
  is journaled`: exactly six lines, and no `journal` in the home.
- RED `Given two registered projects, When the policy of one is changed twice, Then only its record changes, the others
  of its approvals are kept, and each change is journaled and printed`. Register `elsewhere` at the root, then the
  checkout. `policy push=never`, then `policy integrate=always external-send=always`. Assert:
  - both records: `elsewhere` holds `APPROVALS`; the checkout holds `push` never, `integrate`, `teardown` and
    `external-send` always, and the two others as they were;
  - the whole journal: two lines `{ kind: 'policy', path: checkout, approvals, origin: 'cli', at }`, each with the six
    after its change;
  - the lines of the second call: the six in order, then `applies from the next craftory start`.
- RED `Given a good entry then %s, When the policy is changed, Then it throws and nothing changes`: `push=never` then
  `push=ask`, `nope=always` or `teardown=always`. The message is `not an approval: <entry>;`. The record is the same, no
  journal, nothing printed.
- RED `Given a directory that is not registered, When its policy is changed, Then it throws and nothing is journaled`:
  `init` with `--path root`, then `no project is registered at <checkout>`.
- RED, the usage: the regular expression of the last `it.each` gains
  `\n {7}craftory policy \[<action>=<verdict>\]\.\.\.` between `pause` and `backlog lint`.
- GREEN: the kind in src/journal.ts, `NEXT_START`, the usage line, `setPolicy`, `runPolicy`, and the command.

The code of src and of the entry at the end of the part:

```diff
diff --git a/craftory.ts b/craftory.ts
index a63cdae..343a7eb 100755
--- a/craftory.ts
+++ b/craftory.ts
@@ -9,5 +9,7 @@ await craftory({
   claude: 'claude',
   directory: process.cwd(),
   gh: 'gh',
+  input: process.stdin,
+  output: process.stdout,
   userHome: homedir(),
 });
diff --git a/src/cli.ts b/src/cli.ts
index e5f2546..8811239 100644
--- a/src/cli.ts
+++ b/src/cli.ts
@@ -1,5 +1,14 @@
 import { basename, join, resolve } from 'node:path';
+import { createInterface } from 'node:readline/promises';
+import type { Readable, Writable } from 'node:stream';
 import { parseArgs } from 'node:util';
+import {
+  type Approvals,
+  approvalsFrom,
+  approvalsOf,
+  askMissing,
+  entriesOf,
+} from './approvals.ts';
 import { findFaults } from './backlog.ts';
 import { fetchDefaultBranch, readFromDefaultBranch } from './default-branch.ts';
 import { journalPath } from './home.ts';
@@ -7,7 +16,7 @@ import { init, linesToCommit } from './init.ts';
 import { appendEvent } from './journal.ts';
 import { cutRun } from './pause.ts';
 import { printable } from './printable.ts';
-import { type Project, readProjects } from './registry.ts';
+import { type Project, readProjects, registerProject } from './registry.ts';
 import { orderRetry } from './retry.ts';
 import { start } from './start.ts';
 
@@ -16,6 +25,8 @@ export type Invocation = {
   readonly claude: string;
   readonly directory: string;
   readonly gh: string;
+  readonly input: Readable & { readonly isTTY?: boolean };
+  readonly output: Writable;
   readonly userHome: string;
 };
 
@@ -33,6 +44,7 @@ const USAGE = [
   '       craftory skip <item>',
   '       craftory retry [--fresh] <item> [<message>]',
   '       craftory pause [--now]',
+  '       craftory policy [<action>=<verdict>]...',
   '       craftory backlog lint',
 ].join(LINE_END);
 const PROJECT_OPTIONS = {
@@ -46,15 +58,7 @@ const PROJECT_OPTIONS = {
   policy: { type: 'string', multiple: true },
 } as const;
 const RETRY_OPTIONS = { fresh: { type: 'boolean' } } as const;
-const APPROVAL_SEPARATOR = '=';
-const APPROVAL = /^[^=]+=[^=]+$/;
-
-const approvalOf = (entry: string): readonly [string, string] => {
-  if (!APPROVAL.test(entry))
-    throw new Error(`not an <action>=<verdict> policy: ${entry}`);
-  const index = entry.indexOf(APPROVAL_SEPARATOR);
-  return [entry.slice(0, index), entry.slice(index + 1)];
-};
+const NEXT_START = 'applies from the next craftory start';
 
 const projectFrom = (args: readonly string[], directory: string): Project => {
   const { values } = parseArgs({ args: [...args], options: PROJECT_OPTIONS });
@@ -64,7 +68,7 @@ const projectFrom = (args: readonly string[], directory: string): Project => {
     name: name ?? basename(checkout),
     path: checkout,
     ...settled,
-    policy: Object.fromEntries(policy.map(approvalOf)),
+    policy: approvalsFrom(policy),
   };
 };
 
@@ -84,8 +88,27 @@ const itemFrom = (args: readonly string[]): string => {
   return item;
 };
 
-const runInit = (home: string, project: Project): void => {
-  init(home, project);
+const askAtTerminal = async (
+  { input, output }: Invocation,
+  given: Approvals,
+): Promise<Approvals> => {
+  if (!input.isTTY) return given;
+  const terminal = createInterface({ input, output });
+  try {
+    return await askMissing((question) => terminal.question(question), given);
+  } finally {
+    terminal.close();
+  }
+};
+
+const runInit = async (
+  invocation: Invocation,
+  args: readonly string[],
+): Promise<void> => {
+  const asked = projectFrom(args, invocation.directory);
+  const policy = await askAtTerminal(invocation, asked.policy);
+  const project = { ...asked, policy: approvalsOf(policy) };
+  init(homeOf(invocation), project);
   for (const line of linesToCommit(project)) console.log(line);
 };
 
@@ -154,11 +177,41 @@ const orderPause = async (
   if (now) await cutRun(invocation.claude, home, project);
 };
 
+const setPolicy = (
+  home: string,
+  project: Project,
+  entries: readonly string[],
+): void => {
+  const given = { ...project.policy, ...approvalsFrom(entries) };
+  const approvals = approvalsOf(given);
+  const { path } = project;
+  registerProject(home, { ...project, policy: approvals });
+  appendEvent(journalPath(home), {
+    kind: 'policy',
+    path,
+    approvals,
+    origin: 'cli',
+  });
+};
+
+const runPolicy = (
+  invocation: Invocation,
+  entries: readonly string[],
+): void => {
+  const { directory } = invocation;
+  const home = homeOf(invocation);
+  if (entries.length > 0) setPolicy(home, projectAt(home, directory), entries);
+  for (const entry of entriesOf(projectAt(home, directory).policy))
+    console.log(entry);
+  if (entries.length > 0) console.log(NEXT_START);
+};
+
 export const craftory = async (invocation: Invocation): Promise<void> => {
   const { args: words, directory } = invocation;
   const home = homeOf(invocation);
   const [command, ...args] = words;
-  if (command === 'init') return runInit(home, projectFrom(args, directory));
+  if (command === 'init') return runInit(invocation, args);
+  if (command === 'policy') return runPolicy(invocation, positionalsOf(args));
   if (command === 'start') return runStart(invocation, args);
   if (command === 'accept' || command === 'park' || command === 'skip')
     return orderItem(invocation, command, itemFrom(args));
diff --git a/src/init.ts b/src/init.ts
index ef1a22f..a6d6fba 100644
--- a/src/init.ts
+++ b/src/init.ts
@@ -1,5 +1,6 @@
 import { lstatSync } from 'node:fs';
 import { join } from 'node:path';
+import { refuseUnpublishable } from './approvals.ts';
 import { openHome } from './home.ts';
 import { type Project, registerProject } from './registry.ts';
 
@@ -24,6 +25,7 @@ const backlogDeclaration = (manifest: string, backlog: string): string[] => [
 ];
 
 export const init = (home: string, project: Project): void => {
+  refuseUnpublishable(project.policy);
   openHome(home);
   registerProject(home, project);
 };
diff --git a/src/journal.ts b/src/journal.ts
index c351b5d..fcdbb66 100644
--- a/src/journal.ts
+++ b/src/journal.ts
@@ -116,6 +116,12 @@ export type Transition =
       readonly path: string;
       readonly origin: Origin;
     }
+  | {
+      readonly kind: 'policy';
+      readonly path: string;
+      readonly approvals: Readonly<Record<string, string>>;
+      readonly origin: Origin;
+    }
   | ({ readonly kind: 'state'; readonly path: string } & ProjectState)
   | {
       readonly kind: 'election';
```

**REFACTOR.** None.

### Gate

```sh
npx vitest run test/init.test.ts test/cli.test.ts
npm run typecheck
npm run lint
```

Then `npm test`, before the commit.

### Commit

`feat: ask the approvals at init, show and set them with craftory policy`

## Part 3 — Every launch passes the six approvals

### Context

- `src/craft.ts`: `flagsOf({ policy, config }: Project): readonly string[]` maps the stored entries. `launchEvent` writes
  `approvals: project.policy`. Neither signature changes.
- `test/craft.test.ts`: the table `LAUNCHES`, and the `it.each(LAUNCHES)` of `describe('launchCraft')`.
- `test/scheduler.test.ts`: `Given a prompt with flags and free text, …`, on `HOSTILE_PROMPT`, which holds
  `--policy push=always`. The project holds `{ push: 'never' }`.
- `test/restart.test.ts`, `test/retry.test.ts`, `test/parallel.test.ts`: `policy: {}` in the fixture, and literal prompts.

From Part 1, read-only. src/approvals.ts exports `approvalsOf(policy)`, the six with the defaults (`never`, but
`backlog-write` always) and `teardown` equal to `integrate`, and `entriesOf(policy)`, the same as `push=always` strings
in order. test/scene.ts exports `APPROVALS`, a policy of six, and `promptOf(item)`, its prompt.

A project registered before this work lacks actions. Its record is not rewritten: it is completed at each launch.
`--config` stays after the policy flags, and the item stays last.

### TDD steps

**First, the three fixtures.** GUARD: restart, retry and parallel pass before and after, since `flagsOf` already emits
the six entries of a full record. Do it before the GREEN, or they break with it.

- Import `APPROVALS` and `promptOf` from `./scene.ts`, just before the import of `./session.ts`.
- `policy: {}` becomes `policy: APPROVALS`.
- Each expected `'/craft:run T-00n'` becomes `promptOf('T-00n')`. In test/retry.test.ts it is the template of `launchesOf`.
- Leave alone in test/restart.test.ts: the `startsWith('/craft:run')` of `builds`, the election `'/craft:run T-003\n'`,
  and the `launch` line appended for T-002, whose `approvals` are `{}`.

**The cycle (R4).**

- In test/craft.test.ts, each case of `LAUNCHES` holds `name`, `settled`, `entries` (the six, by hand) and `config`. The
  test builds the flags as `--policy <entry>` for each entry, then `config`, and the prompt as
  `/craft:run <flags> T-001`. The event holds `prompt`, `flags`, and `approvals` made of the entries split at `=`. Title:
  `Given a project with $name, When craft is launched, Then the prompt holds one flag for each action, in order, and the
  journal holds the launch with the same six approvals, then the session`.
  - GUARD `the six approvals`: all always, but `backlog-write` never. A full record passes already.
  - RED `a policy that lacks actions and a config name`: `{ propose: 'always', push: 'always' }` and `config: 'toy'`. In
    this order, `push` must still come first. Today the prompt starts with `propose` and has two flags.
  - RED `an empty policy`: five never, `backlog-write` always. Today the prompt is `/craft:run T-001`.
- RED, in test/scheduler.test.ts, the expected prompt becomes `/craft:run --policy push=never --policy propose=never
  --policy integrate=never --policy teardown=never --policy external-send=never --policy backlog-write=always T-003`, on
  one line. Today it is `/craft:run --policy push=never T-003`.
- GREEN:

```diff
diff --git a/src/craft.ts b/src/craft.ts
index bed867b..aa121b6 100644
--- a/src/craft.ts
+++ b/src/craft.ts
@@ -1,4 +1,5 @@
 import { readFileSync, statSync } from 'node:fs';
+import { approvalsOf, entriesOf } from './approvals.ts';
 import type { Run } from './hand-off.ts';
 import { journalPath } from './home.ts';
 import { appendEvent, type Transition } from './journal.ts';
@@ -30,10 +31,7 @@ const RUN_KEY =
   /^([a-z0-9][a-z0-9-]*)@(\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2})Z .*\/craft-runs\/\1\.md$/gm;
 
 const flagsOf = ({ policy, config }: Project): readonly string[] => [
-  ...Object.entries(policy).flatMap(([action, verdict]) => [
-    '--policy',
-    `${action}=${verdict}`,
-  ]),
+  ...entriesOf(policy).flatMap((entry) => ['--policy', entry]),
   ...(config === undefined ? [] : ['--config', config]),
 ];
 
@@ -53,7 +51,7 @@ const launchEvent = (
   name,
   prompt,
   flags: flagsOf(project),
-  approvals: project.policy,
+  approvals: approvalsOf(project.policy),
   stateDir,
 });
 
```

**REFACTOR.** None.

### Gate

```sh
npx vitest run test/craft.test.ts test/scheduler.test.ts test/restart.test.ts test/retry.test.ts test/parallel.test.ts
npm run typecheck
npm run lint
```

Then `npm test`, before the commit.

### Commit

`feat: pass every approval to craft at each launch`

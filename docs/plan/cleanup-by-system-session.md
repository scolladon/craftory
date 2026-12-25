# Plan — cleanup-by-system-session

> Source: design doc `docs/design/cleanup-by-system-session.md` · Rulings `R-167 to R-180`
> The plan is the implementation script AND the knowledge handoff. Part agents start
> with zero context: whatever a part block omits is paid later as agent rediscovery.
> `plan-lint.sh` enforces the schema below — the plan phase cannot close without it.

Four parts, one after the other, in one working tree and one PR. Each ends on a green gate.

```
Part 1  the words: a bare FINISHED, two journal events, the stub, the shared set-up     R-167, R-170, R-176
Part 2  a merge by the owner: one cleanup, then the next item                           R1 to R3   R-168 to R-170, R-173, R-174
Part 3  a discard line: stop, exit, cleanup, launch again. And a cleanup that is cut    R1 to R5   R-168, R-171, R-172, R-175, R-176, R-179, R-180
Part 4  craftory retry --fresh, and craftory retry of a run that is over                R1, R6     R-177, R-178
```

The parts share src/start.ts, src/cleanup.ts and src/hand-off.ts. They stay apart because a part may hold six files.

The steps, and the function that does each one, at the end of Part 4:

```
craftory retry --fresh T-001
  src/cli.ts ─► src/retry.ts orderRetry ─► journal: discard
             ─► src/start.ts start ─► findLaunched ─► adopt ─► endRun ─► mergeDecided ─► cleanUp
                                                                                           │
   leftoversOf ─► stopAndExit 'discard' ─► leftoversOf again ─► refuseBuilding ─► launchCleanup ─► handedOff ─► recordEnd
                                                                                           │
                                                       itemToRebuild ─► buildFrom T-001 ◄──┘
```

Everything was built in this order in a throwaway copy. Each RED reason was seen there.

| After | `npm test` | Tests | Files |
|---|---|---|---|
| today | passes | 529 | 28 |
| Part 1 | passes | 530 | 28 |
| Part 2 | passes | 544 | 29 |
| Part 3 | passes | 570 | 30 |
| Part 4 | passes | 576 | 30 |

You write the tests, so your count can differ.

## Requirement to test

| Requirement | Test, by its title |
|---|---|
| R1, a merge | Part 2 `Given a run that ended not merged, When its pull request is merged, …` |
| R1, a discard | Part 3 `Given $state, When its run is discarded, …`. Through the command: Part 4 `When $order, Then the discard of its run is journaled, …` |
| R2 | The same tests of Parts 2 and 3: `leftInGit()` still gives the worktree and the branch after `start` |
| R3 | Part 2 and Part 3 `Given craftory killed $when the line $kind …`. Part 3 `Given a pause that was killed …` |
| R4 | Part 3 `Given a run to discard, When its system session is launched, Then its prompt keeps the commits …` |
| R5 | Part 3 `Given a cleanup that ends blocked, …` and `Given a run that ended %s and whose discard failed, …` |
| R6 | Part 4 `Given $refused, When T-001 is retried afresh, Then it throws, journals nothing and calls no claude` |

The four cases that the design only read in the code:

| Case | Test |
|---|---|
| `park` during a cleanup | Part 3 `Given an item parked during its cleanup, …` |
| `start T-002` with a discard pending | Part 3 `Given a pending discard, When start is asked for T-002, …` |
| `retry` after a discard that failed | Part 4 `Given a discard that failed, When the item is retried, …` |
| The crash of a cleanup | Part 2 `Given a cleanup that dies, …` |

## What differs from the design

Two faults of the design were seen in the throwaway copy. Their fixes are in Part 3:

- **A cleanup cut by `pause --now` was resumed while its process lived.** With no `blocked` line, `openRun` still gave the
  cleanup until its `settled` line. A session that the owner attached can live longer than the 90 s of grace after
  `claude stop`: the waiting `start` then resumed it. A `pause --now` killed after its `stop` line had the same end. So
  `isCutCleanup` in src/hand-off.ts reads the `stop` line with the cause `pause` as the sign of the cut.
- **An item was launched over a discard that failed.** Case: its pull request was closed, the discard failed, the owner
  accepts the item again. `refuseOpen` let it through, since its run is over. That breaks R5. `refuseOpen` now refuses a run
  that is discarded and not cleaned, and names `craftory retry`, which discards it again.

Smaller ones:

- `endedCleanup` of the design printed a line and gave an outcome. It is two functions: `cleanupOutcome`, which only reads,
  and `tellCleanup`, which only prints.
- `discard: 'accepted'` is tested through `start`, not in test/scope.test.ts, and `runIdOf` through the prompt and through
  the refusal of the command, not in test/craft.test.ts. The file limit of a part decides that.
- The two tests of test/loop.test.ts on `not merged`: one gets a cleanup between its items. The other one loses its
  `not merged` row, which the first test of Part 2 replaces.

A third fault of the design: when the transcript of a run merged by the owner is gone, each later `start` of that project
threw, and no order got out of it. **Amendment A** fixes it, and wins over the diffs below:

- src/craft.ts, Part 2: `runIdIn` gives `undefined` when the transcript file is not there. `recordRunId` then stays silent,
  as for a transcript with no run key. Part 2 exports `findRunId(home, fullId): string | undefined`, used by
  `recordRunId` too, in place of `runIdOf`. Part 4 adds `runIdOf`, which throws `no run id in the transcript of the
  session <id>` when `findRunId` gives nothing.
- src/cleanup.ts, Part 2: the `runId` of `Leftovers` is `string | undefined`, read with `findRunId`. `launchCleanup` takes a
  run id that is known.
- src/start.ts, Part 2: `cleanUp` launches nothing when the run id is unknown. It prints
  `what toy-T-001-1 left is not removed: no run id in its transcript`, and the loop goes on. Each later `start` prints it
  again, until another item is launched.
- Red test, Part 2: `Given a run merged by the owner whose transcript is gone, When start goes on, Then it says what is not
  removed, launches no cleanup and builds the next item`. Without the amendment it ends with `ENOENT`.
- Red test, Part 2, in the same file: a transcript with no run key gives the same line.

## Rules, for each part

- Red test first. Write the tests of the cycle, see each stated failure, then write the GREEN. A `GUARD` passes already.
- The code of src below was seen green with these tests. Each `diff` block is the output of git: put it in a file
  **outside the working tree**, then `git apply <file>` from the root, or type it. The tests are yours to write.
- Vitest does not check types. The gate runs the type check at the end of the part.
- **Read the run again** after each call to `claude` or `gh` and each `delay()`, before a journal line, a stop or a
  launch (docs/lessons/001-read-the-run-again-after-a-wait.md). `stillUnsettled` compares the state directory and the
  time of the retry line. In `cleanUp`, `leftoversIn` is read a second time after the wait: keep it.
- `refuseReplaced` runs before each launch, each resume, and the stop of a retry or of a discard.
- craftory's own process runs no `git` command that writes, and removes no worktree and no branch. Only the text of a
  prompt speaks of it.
- The tests of a wait use fake timers. In src, a wait goes through `delay()` of src/delay.ts, or `exited()` that uses it.
- A kill is simulated by the mock of src/journal.ts, never by a signal. A test signals only a process that it started
  with `startProcess` of test/process.ts. test/signal-guard.ts stays in `setupFiles` of vitest.config.ts.
- Never run the real `claude` or `gh`, nor craftory.ts by hand.
- Old journal lines lack the new events. Each read of the journal filters on the path of the project.
- Text that a session wrote goes through `printable()` before it is printed, thrown or journaled as a reason. None goes in
  a prompt.
- **Never print the output of `ps` with the environment (`axeww`), and never write it to a file.** It holds the
  tokens of the user.
- src/processes.ts does not change. **Never run mutation testing**: a later phase does it.
- At most 20 lines for a function, 2 for a nesting, no boolean parameter. A comment only says why.
- Titles are Given/When/Then, the body is AAA, the subject is `sut`.
- No backlog, ruling, phase or probe number as a reference in code, comments, test titles or the commit. Ids as
  fixture data (`T-001`) are fine. No suppression comment, no `any`.
- A hook refuses `git diff` and `git show` without a literal `--no-ext-diff`, even as text inside a shell command. It
  also refuses a shell command with quoted text that holds brackets or backticks: write such text with the Write tool.
- A probe that writes state runs in a `mktemp` directory. A throwaway copy of the tests needs docs/probes and
  record-event.ts too.
- Stage the files of the part by name. The commit is one line: no body, no trailer, no trace of an AI.
- Do not edit BACKLOG.md, the PRD or the docs: a later phase does it.

Public surface: the package is private and has no barrel, no API report and no README. The only surface is the command
line: the usage text of src/cli.ts and its check in test/cli.test.ts, both in Part 4. Every new export is internal.

Not a failure of the part: a run of the tests prints `Error: no project is registered at …`, `Workspace not trusted.`
and `cat: … pull-requests: No such file or directory`. Present tests do that. The whole suite takes about two minutes.
Run it in the background, or with a time limit over 120 s. Once, `git clone` in test/pause.test.ts failed on
`maintenance.lock`: git ran its own upkeep in the test remote. Run that file again before you look for a cause.

Helpers in test/, read-only unless a part names them:

- claude.ts: `stubClaude(root, mode, fullId, pid?): string` is the path of a stub. A second call on the same root changes
  the mode and keeps the record. `calls(root)` gives each call with `args`, `cwd` and `env`.
- claude-stub.ts: the launch number n is the session `aaaaaaa<n>`, a cleanup included. Its modes are in Part 1.
- session.ts: `writeStatus(launchArgs, content)`, `stateDirIn(launchArgs)`. orders.ts: `itemOrder(kind, path, item)`.
- process.ts: `startProcess(env?)`, `endProcess(started)`. gh.ts: `stubGh(root, ...pullRequests)`.

## Part 1 — The words of a cleanup, and the stand-ins of its tests

### Context

- `src/status.ts`: a bare `FINISHED` reads as `cleaned`. `FINISHED ` with a space stays malformed.
- `src/journal.ts`: the events `discard` and `cleanup`, and the stop cause `'discard'`. Nothing writes them yet.
- `test/status.test.ts`, `test/start.test.ts`: the rows on a bare `FINISHED`.
- `test/claude-stub.ts`: a session that cleans, and four modes.
- `test/scene.ts`, new: the set-up that the test files of Parts 2 and 3 share. Written whole below.

Signatures after this part:

```ts
| { readonly kind: 'cleaned' }                                                     // Status
export type StopCause = 'status' | 'pause' | 'copy' | 'retry' | 'discard';
{ kind: 'discard'; path; item; stateDir; runId; origin }                           // Transition: the order
{ kind: 'cleanup'; path; item; name; prompt; stateDir; cleans }                    // Transition: the launch
```

What must hold:

- For an item, a bare `FINISHED` still blocks it with the reason `FINISHED`. No code of src/start.ts changes for that:
  `deliveryOf` gives nothing for `cleaned`, and a status that is not `unknown` blocks.
- `FINISHED` with no end of line stays malformed.
- A `cleanup` event is not a `launch`: a reader of launches does not see it. Part 2 opts one reader in.

The modes of the stub after this part. In each one a launch whose prompt does not start with `/craft:run` is a cleanup:

| Mode | The first session | A cleanup |
|---|---|---|
| `faithful`, `blocked` | as today | runs the first report command of its prompt: `FINISHED` |
| `unmerged` | ends `BLOCKED integrate: not merged <url>` | the same |
| `dirty` | as `unmerged` | runs the second one: `BLOCKED cleanup: <reason>` |
| `lost` | as `unmerged` | lives and writes nothing: the test writes the status |
| `crashed` | as `unmerged` | is listed with no process. Once resumed it runs the first command |

The stub runs the **command text found in the prompt**, with `/bin/sh` and the state directory of the settings. So the
commands themselves are under test.

What test/scene.ts gives:

| Export | Use |
|---|---|
| `openScene(mode, state = 'MERGED')` | Three accepted items, a clone, the worktree `../toy-reverse-text` with the branch `feat/reverse-text`, fake timers, and the two stubs. `state` is the one of the pull request |
| `close()` | In `afterEach` |
| `append`, `journal`, `kinds`, `printed` | `append` writes past the mock: its line is not counted by `cutAt` |
| `answerAs(mode)`, `decide(state)` | Another answer of `claude`, or of `gh`, from now on |
| `cleanups()`, `launchesOf(item)` | The arguments of each launch, as `claude` got them |
| `earlyLaunches()` | The launches that came before the `settled` line of the hand-off before them. Must be `[]` |
| `leftInGit()` | `{ worktrees: 2, branch: '+ feat/reverse-text' }` when nothing was removed |
| `attach(n)` | The session n gets a real process that outlives `claude stop`. Gives the function that ends it |
| `cutAt({ when, line, kind })`, `withCuts` | craftory is killed at the line number `line` that it writes from now on. `cutAt(undefined)` ends that |
| `toEnd(promise)`, `nextPolls(n)` | `ended`, the message of the error, or `still waiting` after 150 s |

test/scene.ts imports only types of src: the mock of src/journal.ts loads it, and an import of src there never ends.

### TDD steps

One cycle. Red run: `npx vitest run test/status.test.ts test/start.test.ts -t "parsed|a run that ends with"`.

| Entry | Test | Why |
|---|---|---|
| RED | status: `Given the verb FINISHED alone, When parsed, Then it reads as cleaned` | it reads as malformed |
| RED | start, the row `a malformed status` becomes `the bare verb of a cleanup`, with the status `{ kind: 'cleaned' }`. The reason stays `FINISHED` | the journaled status is malformed |
| GUARD | status, in the malformed rows: `'FINISHED\n'` becomes `'FINISHED'` | it has no end of line |

GREEN:

```diff
diff --git a/src/journal.ts b/src/journal.ts
index 1829520..c351b5d 100644
--- a/src/journal.ts
+++ b/src/journal.ts
@@ -4,7 +4,7 @@ import type { Status } from './status.ts';
 
 export type Origin = 'cli';
 
-export type StopCause = 'status' | 'pause' | 'copy' | 'retry';
+export type StopCause = 'status' | 'pause' | 'copy' | 'retry' | 'discard';
 
 export type ResumeCause = 'crash' | 'retry';
 
@@ -57,6 +57,25 @@ export type Transition =
       readonly origin: Origin;
       readonly message?: string;
     }
+  | {
+      // The order to remove what the run in this state directory left, then to build its item again.
+      readonly kind: 'discard';
+      readonly path: string;
+      readonly item: string;
+      readonly stateDir: string;
+      readonly runId: string;
+      readonly origin: Origin;
+    }
+  | {
+      // The launch of a system session. `cleans` is the state directory of the run it cleans.
+      readonly kind: 'cleanup';
+      readonly path: string;
+      readonly item: string;
+      readonly name: string;
+      readonly prompt: string;
+      readonly stateDir: string;
+      readonly cleans: string;
+    }
   | { readonly kind: 'run'; readonly runId: string }
   | {
       readonly kind: 'status';
diff --git a/src/status.ts b/src/status.ts
index d6ed942..bb5d98d 100644
--- a/src/status.ts
+++ b/src/status.ts
@@ -1,5 +1,6 @@
 export type Status =
   | { readonly kind: 'finished'; readonly url: string }
+  | { readonly kind: 'cleaned' }
   | {
       readonly kind: 'blocked';
       readonly phase: string;
@@ -9,6 +10,7 @@ export type Status =
   | { readonly kind: 'unknown'; readonly line: string }
   | { readonly kind: 'malformed'; readonly content: string };
 
+const FINISHED = 'FINISHED';
 const LINE_END = '\n';
 const SPACE = ' ';
 const REASON_SEPARATOR = ': ';
@@ -56,7 +58,7 @@ const parseVerb = (
   line: string,
 ): Status | undefined => {
   switch (verb) {
-    case 'FINISHED':
+    case FINISHED:
       return parseFinished(rest);
     case 'BLOCKED':
       return parseBlocked(rest);
@@ -70,6 +72,8 @@ const parseVerb = (
 export const parseStatus = (content: string): Status => {
   if (!isOneLine(content)) return { kind: 'malformed', content };
   const line = content.slice(0, -LINE_END.length);
+  // A session that delivers nothing ends with the verb alone.
+  if (line === FINISHED) return { kind: 'cleaned' };
   const [verb, rest] = splitOnce(line, SPACE);
   return parseVerb(verb, rest, line) ?? { kind: 'malformed', content };
 };
```

Then the stand-ins. No test uses the new modes before Part 2. The present tests that use the stub stay green:

```diff
diff --git a/test/claude-stub.ts b/test/claude-stub.ts
index 0de17db..082a604 100644
--- a/test/claude-stub.ts
+++ b/test/claude-stub.ts
@@ -1,3 +1,4 @@
+import { execFileSync } from 'node:child_process';
 import { appendFileSync, readFileSync, writeFileSync } from 'node:fs';
 import { join } from 'node:path';
 import { endTurn, stateDirIn, writeElection, writeStatus } from './session.ts';
@@ -6,6 +7,9 @@ const [record = '', mode = '', fullId = '', pid = '', ...args] =
   process.argv.slice(2);
 const FINISHED = 'FINISHED https://example.test/toy/pull/1\n';
 const BLOCKED = 'BLOCKED build: tests are red\n';
+const NOT_MERGED =
+  'BLOCKED integrate: not merged https://example.test/toy/pull/1\n';
+const CRAFT_COMMAND = '/craft:run';
 const ELECTING_PROMPT = '/craft:run T-001';
 const SHORT_ID_LENGTH = 8;
 const COPY_ID = 'c0b1c0b1';
@@ -38,6 +42,9 @@ appendFileSync(
 // Mode `faithful`: one session for each launch, dead once it is stopped. Each stop exits 0.
 // Mode `working`: the same, but the first session has no status until the test writes it.
 // Mode `blocked`: the same as `faithful`, but the first session ends blocked, then finished once it is resumed.
+// Mode `unmerged`: the same as `faithful`, but the first session ends not merged.
+// Modes `dirty`, `lost` and `crashed`: the same as `unmerged`, but a cleanup ends blocked, writes nothing, or dies.
+const UNMERGED = ['unmerged', 'dirty', 'lost', 'crashed'];
 const recorded = (): readonly (readonly string[])[] =>
   readFileSync(record, 'utf8')
     .trimEnd()
@@ -58,12 +65,29 @@ const isStopped = (id: string): boolean => {
   return own.at(-1)?.[0] === 'stop';
 };
 
+const isCleanup = (launch: readonly string[]): boolean =>
+  !launch.at(-1)?.startsWith(CRAFT_COMMAND);
+
+const hasProcess = (launch: readonly string[], id: string): boolean => {
+  if (mode === 'crashed' && isCleanup(launch)) return false;
+  return !isStopped(id);
+};
+
+// The session of a cleanup runs one of the two report commands that end its prompt.
+const report = (launch: readonly string[]): void => {
+  const [cleaned = '', blocked = ''] =
+    launch.at(-1)?.split('\n').slice(-2) ?? [];
+  execFileSync('/bin/sh', ['-c', mode === 'dirty' ? blocked : cleaned], {
+    env: { PATH: process.env.PATH, CRAFT_DRIVER_STATE: stateDirIn(launch) },
+  });
+};
+
 const sessionAt = (launch: readonly string[], index: number): object => ({
   kind: 'background',
   id: idAt(index),
   sessionId: fullIdAt(index),
   name: launch[2],
-  ...(isStopped(idAt(index)) ? {} : { pid: Number(pid) }),
+  ...(hasProcess(launch, idAt(index)) ? { pid: Number(pid) } : {}),
 });
 
 // craft refuses to write a status over another one: the flag fails when the old one is still there.
@@ -73,13 +97,23 @@ const endResumed = (launches: readonly (readonly string[])[]): void => {
   process.stdout.write(`backgrounded · ${id} · resumed\n`);
   const launch = launches.find((_, index) => idAt(index) === id) ?? [];
   endTurn(launch, resumedId);
-  writeFileSync(join(stateDirIn(launch), 'status'), FINISHED, { flag: 'wx' });
+  if (isCleanup(launch)) report(launch);
+  else
+    writeFileSync(join(stateDirIn(launch), 'status'), FINISHED, { flag: 'wx' });
 };
 
 const endRunAt = (index: number): void => {
   process.stdout.write(`backgrounded · ${idAt(index)} · ${args[2]}\n`);
   if (mode === 'working' && index === 0) return;
   endTurn(args, fullIdAt(index));
+  if (isCleanup(args)) {
+    if (mode !== 'lost' && mode !== 'crashed') report(args);
+    return;
+  }
+  if (UNMERGED.includes(mode) && index === 0) {
+    writeStatus(args, NOT_MERGED);
+    return;
+  }
   if (mode === 'blocked' && index === 0) {
     writeStatus(args, BLOCKED);
     return;
@@ -103,7 +137,7 @@ const faithful = (): void => {
   else if (args[0] === '--bg') endRunAt(launches.length - 1);
 };
 
-if (['faithful', 'working', 'blocked'].includes(mode)) {
+if (['faithful', 'working', 'blocked', ...UNMERGED].includes(mode)) {
   faithful();
   process.exit(0);
 }
```

test/scene.ts, whole. It uses the type `Start` of src/start.ts as it is today:

```ts
import {
  appendFileSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  realpathSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { vi } from 'vitest';
import type * as Journal from '../src/journal.ts';
import type { JournalEvent, Transition } from '../src/journal.ts';
import type { Start } from '../src/start.ts';
import { type Call, calls, stubClaude } from './claude.ts';
import { stubGh } from './gh.ts';
import { createAuthor, git, publish, remoteIn } from './git.ts';
import { endProcess, startProcess } from './process.ts';

export type Cut = {
  readonly when: 'before' | 'after';
  readonly line: number;
  readonly kind: string;
};

export const ITEMS = ['T-001', 'T-002', 'T-003'];
// The run key that the recorded transcript holds.
export const RUN_ID = 'reverse-text';
export const POLL_MS = 1000;
export const PULL_REQUEST = 'https://example.test/toy/pull/1';
const FULL_ID = '92888960-5d0c-4b7e-9f43-0c7a3f1f5b11';
// A resume after a crash comes after more than 90 s.
const MAX_POLLS = 150;
const CRAFT_COMMAND = '/craft:run';

// The kill comes at this line of the journal, counted from `cutAt`.
const cutting: { cut: Cut | undefined; lines: number } = {
  cut: undefined,
  lines: 0,
};

export const cutAt = (cut: Cut | undefined): void => {
  cutting.cut = cut;
  cutting.lines = 0;
};

const killAt = (when: Cut['when'], kind: string): void => {
  const { cut, lines } = cutting;
  if (cut?.when === when && cut.line === lines)
    throw new Error(`killed ${when} ${kind}`);
};

// Nothing in src catches: a throw at a line leaves what a kill there leaves.
// For the factory of a mock of src/journal.ts, so this file imports only types of src.
export const withCuts = (real: typeof Journal): typeof Journal => ({
  ...real,
  appendEvent: (journal, transition) => {
    cutting.lines += 1;
    killAt('before', transition.kind);
    real.appendEvent(journal, transition);
    killAt('after', transition.kind);
  },
});

const isCleanup = ({ args }: Call): boolean =>
  args[1] === '--name' && !args.at(-1)?.startsWith(CRAFT_COMMAND);

// Three accepted items, a checkout, and what the first run leaves: a worktree and a branch.
export const openScene = (mode: string, state = 'MERGED') => {
  const root = realpathSync(mkdtempSync(join(tmpdir(), 'craftory-test-')));
  const home = join(root, 'home');
  const path = join(root, 'toy');
  const journalFile = join(home, 'journal');
  mkdirSync(home);
  publish(
    createAuthor(root, 'main'),
    'BACKLOG.md',
    ITEMS.map((id) => `- [ ] **${id}** Item\n  - deps: none\n`).join(''),
  );
  git(root, 'clone', remoteIn(root), path);
  git(path, 'worktree', 'add', `../toy-${RUN_ID}`, '-b', `feat/${RUN_ID}`);
  vi.useFakeTimers({ toFake: ['Date', 'setTimeout'] });
  vi.spyOn(console, 'log').mockReturnValue();
  cutAt(undefined);

  const run: Start = {
    claude: stubClaude(root, mode, FULL_ID),
    gh: stubGh(root, { state, url: PULL_REQUEST }),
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
  const append = (event: Transition): void =>
    appendFileSync(
      journalFile,
      `${JSON.stringify({ ...event, at: new Date().toISOString() })}\n`,
    );
  const journal = (): readonly JournalEvent[] =>
    readFileSync(journalFile, 'utf8')
      .trimEnd()
      .split('\n')
      .map((line) => JSON.parse(line));
  for (const item of ITEMS)
    append({ kind: 'accept', path, item, origin: 'cli' });

  // A session that the owner attached: its process lives on after `claude stop`, which ends its listing.
  const attach = (session: number) => {
    const attached = startProcess();
    const stopped = join(root, 'stopped');
    const id = `aaaaaaa${session}`;
    const sessionId = `${id}${FULL_ID.slice(id.length)}`;
    const listing = JSON.stringify([{ id, sessionId, pid: attached.pid }]);
    const stub = readFileSync(run.claude, 'utf8');
    writeFileSync(
      run.claude,
      stub.replace(
        'exec',
        () =>
          `[ "$1" = stop ] && : > '${stopped}'\n[ "$1" = agents ] && [ ! -e '${stopped}' ] && echo '${listing}' && exit 0\nexec`,
      ),
    );
    return async (): Promise<void> => {
      writeFileSync(run.claude, stub);
      await endProcess(attached);
    };
  };

  return {
    root,
    home,
    path,
    run,
    append,
    journal,
    attach,
    kinds: () => journal().map(({ kind }) => kind),
    printed: () => vi.mocked(console.log).mock.calls.flat(),
    answerAs: (next: string) => stubClaude(root, next, FULL_ID),
    decide: (next: string) => stubGh(root, { state: next, url: PULL_REQUEST }),
    cleanups: () =>
      calls(root)
        .filter(isCleanup)
        .map(({ args }) => args),
    launchesOf: (item: string) =>
      calls(root)
        .map(({ args }) => args)
        .filter((args) => args.at(-1) === `${CRAFT_COMMAND} ${item}`),
    // The launches of anything while the hand-off before them had no `settled` line.
    earlyLaunches: () =>
      journal()
        .filter(({ kind }) => ['launch', 'cleanup', 'settled'].includes(kind))
        .filter(
          ({ kind }, index, steps) =>
            kind !== 'settled' &&
            index > 0 &&
            steps[index - 1]?.kind !== 'settled',
        ),
    leftInGit: () => ({
      worktrees: git(path, 'worktree', 'list').trimEnd().split('\n').length,
      branch: git(path, 'branch', '--list', `feat/${RUN_ID}`).trim(),
    }),
    close: () => {
      vi.useRealTimers();
      vi.restoreAllMocks();
      rmSync(root, { recursive: true, force: true });
    },
  };
};

export type Scene = ReturnType<typeof openScene>;

export const nextPolls = (polls: number) =>
  vi.advanceTimersByTimeAsync(polls * POLL_MS);

// The message of the error that ends a start, else `ended`.
export const toEnd = async (started: Promise<void>): Promise<string> => {
  let end: string | undefined;
  started.then(
    () => {
      end = 'ended';
    },
    (error: Error) => {
      end = error.message;
    },
  );
  for (let poll = 0; poll < MAX_POLLS && end === undefined; poll += 1)
    await nextPolls(1);
  return end ?? 'still waiting';
};
```

REFACTOR: none.

### Gate

`npm run typecheck && npm run lint && npx vitest run test/status.test.ts test/start.test.ts test/retry.test.ts test/cli.test.ts`

### Commit

`feat: read a bare FINISHED as the end of a cleanup`

## Part 2 — A merge by the owner launches one cleanup, then the next item

### Context

- `src/hand-off.ts`: `Opening`, `HandOff` with `cleans`, `lastIn`, `lastItemRun`. `linesOf` is exported.
- `src/craft.ts`: `runIdOf`. `recordRunId` does not change: it stays silent when there is no run id.
- `src/cleanup.ts`, new: what is left after a merge, the prompt, the launch, the printed line.
- `src/start.ts`: `cleanUp`, called after both calls of `mergeDecided`. `endOf`, `journalEnd` and `settleRun` know a cleanup.
- `test/cleanup.test.ts`, new.
- `test/loop.test.ts`: two tests on `not merged`.

Signatures after this part:

```ts
export type HandOff = Pick<Opening, 'path' | 'item' | 'name' | 'prompt' | 'stateDir'> & { readonly cleans?: string; /* session, retry, since: as today */ };
export const linesOf = (home: string, path: string): readonly JournalEvent[];
export const lastHandOff = (home: string, path: string): HandOff | undefined;       // a cleanup counts
export const lastItemRun = (home: string, path: string): Run | undefined;           // cleanups left out
export const runIdOf = (home: string, fullId: string): string;                      // or throws
export type Leftovers = { readonly run: Run; readonly runId: string };
export const leftoversOf = (home: string, path: string): Leftovers | undefined;
export const tellCleanup = (run: Run): void;
export const launchCleanup = (launch: CleanupLaunch, leftovers: Leftovers): void;   // claude, home, project, stateDir
```

What must hold:

- `lastHandOff` sees a `cleanup` line, so the adoption, the search by name, the crash resumes, the newer start and
  `refuseBuilding` work with no code of their own. `lastRunOf` and `refuseOpen` read `launch` only: they do not change.
- A merge calls for a cleanup when the last run of the project is `done`, its status was not `FINISHED`, and no cleanup
  of it has a `status`. Not from the `awaiting-merge` line: a pull request merged while craftory was dead has none.
- The `status` of a cleanup is the one before its own `settled` line. A cleanup cut or never started has none, so the
  next `start` launches a new one.
- A cleanup that ends in another way than `FINISHED` is printed, and not tried again. The loop goes on, with no
  `blocked` line: the item is done.
- Nothing is cleaned while the project is held: paused, halted, or a merge awaited.
- `run` is not journaled for a cleanup.
- `claude` gets the prompt as one argument. It holds the run id only: no text of a session, no URL.
- src/cleanup.ts imports src/hand-off.ts and src/craft.ts, which import nothing of it: no cycle.

The run id of the recorded transcript is `reverse-text`. The cleanup of T-001 is the session 2: `toy-cleanup-T-001-2`.

### TDD steps

One cycle. Red run: `npx vitest run test/cleanup.test.ts test/loop.test.ts`. Write the evidence test first.

The mock stands in each test file, since it must come before src/journal.ts is loaded:

```ts
vi.mock('../src/journal.ts', async (original) => {
  const { withCuts } = await import('./scene.ts');
  return withCuts(await original<typeof Journal>());
});
```

The evidence test, whole:

```ts
it('Given a run that ended not merged, When its pull request is merged, Then one system session is launched and the next item waits for its end', async () => {
  // Arrange
  const sut = start;
  scene = openScene('lost', 'OPEN');

  // Act
  const started = sut(scene.run);
  await nextPolls(1);
  const whileOpen = scene.cleanups();
  scene.decide('MERGED');
  await nextPolls(65);
  const whileItWorks = scene.launchesOf('T-002');
  writeStatus(scene.cleanups()[0] ?? [], 'FINISHED\n');
  const end = await toEnd(started);

  // Assert
  expect(whileOpen).toEqual([]);
  expect(whileItWorks).toEqual([]);
  expect(end).toBe('ended');
  expect(scene.cleanups()).toHaveLength(1);
  expect(scene.launchesOf('T-001')).toHaveLength(1);
  expect(scene.launchesOf('T-002')).toHaveLength(1);
  expect(scene.earlyLaunches()).toEqual([]);
  expect(scene.kinds().slice(3, 20)).toEqual([
    'start',
    'launch',
    'session',
    'status',
    'awaiting-merge',
    'stop',
    'settled',
    'run',
    'state',
    'done',
    'cleanup',
    'session',
    'status',
    'stop',
    'settled',
    'launch',
    'session',
  ]);
  expect(scene.leftInGit()).toEqual({
    worktrees: 2,
    branch: `+ feat/${RUN_ID}`,
  });
});
```

All in `describe('the cleanup after a merge by the owner')`:

| Entry | Test | Set-up and check | Why it fails today |
|---|---|---|---|
| RED | the evidence test above | `lost`, `OPEN` | no cleanup is launched: there is no session whose status could be written |
| RED | `Given a run to clean, When its system session is launched, Then its prompt names the run id and its journal line names the run` | `unmerged`. The prompt whole, with `toBe`. The whole `cleanup` line: `cleans` is the state directory of the launch of T-001, `stateDir` is another one. Nothing `left something` is printed | no cleanup |
| RED | `Given a cleanup that ends blocked, When start goes on, Then it is told, the next items are built and no cleanup is tried again` | `dirty`, then a second `start`. Printed: `toy-cleanup-T-001-2 left something: BLOCKED cleanup: <reason>`. One cleanup, T-003 launched, no `blocked` line | the line is not printed |
| RED | `Given a cleanup whose status holds control characters, When it ends, Then they are not printed` | `lost`, status `BLOCKED cleanup: a\u001b[2J file` | no cleanup |
| RED | `Given a cleanup that dies, When the grace period is over, Then its own session is resumed once and the next item follows its end` | `crashed`. One `--resume`, of `aaaaaaa2` | no resume |
| RED | `Given a cleanup that works, When a newer start comes, Then the older one ends and the cleanup is not launched twice` | `lost`. The older one ends with `a newer craftory start took over toy` | no cleanup |
| RED | `Given a paused project, When its last run is merged, Then the cleanup waits for the next start` | `unmerged`. Kill after the `session` line (line 3), start again, append a `pause` line at once. No cleanup until one more `start` | none after that `start` either |
| RED | `Given craftory killed $when the line $kind of a merge, When it is started again, Then one cleanup is over before one launch` | `unmerged`, 7 rows below | the kill comes at another line, or there is no cleanup |
| GUARD | `Given a run that craft merged, When it ends, Then no cleanup is launched` | `faithful` | nothing launches a cleanup today. With `end?.status.kind` not read, it goes red |
| RED | loop: `Given a pull request that was merged meanwhile, When the run ends as not merged, …` | after `endSession(1, …)`: `endSession(2, 'FINISHED\n')`, then `finish(3, 'CLOSED')`. `prompts()` has the cleanup in the middle | the session 2 is T-002, not a cleanup |
| GUARD | loop: `Given a run that ended as finished and its pull request open, When the pull request is merged, …` | the row `not merged` goes, so it is a plain `it` | it does not change |

The 7 rows of the kill, as `{ when, line, kind }`. The line is counted from the `start` line, which is 1:

| When | Line | What the next start does |
|---|---|---|
| after | 5 `done` | finds the merge again |
| after | 9 `cleanup` | looks ten times, settles it, launches a new one: `claude` saw one launch |
| before | 10 `session` | finds the session by its name |
| after | 10 `session` | adopts it |
| after | 11 `status` | ends it |
| before | 13 `settled` | stops it again, settles it |
| after | 13 `settled` | launches T-002, no second cleanup |

Check for each: the message `killed <when> <kind>`, which proves that the line is the one meant, then `ended`, one
cleanup, one launch of T-001 and of T-002, and no early launch. A row that gives the same proof is not worth its 2 s.

GREEN:

```diff
diff --git a/src/cleanup.ts b/src/cleanup.ts
new file mode 100644
index 0000000..89a7d7c
--- /dev/null
+++ b/src/cleanup.ts
@@ -0,0 +1,107 @@
+import { runIdOf } from './craft.ts';
+import { lastItemRun, linesOf, type Run } from './hand-off.ts';
+import { journalPath } from './home.ts';
+import { appendEvent } from './journal.ts';
+import { printable } from './printable.ts';
+import type { Project } from './registry.ts';
+import { launchSession, nextName } from './session-host.ts';
+import { sessionSettings } from './session-settings.ts';
+import { readStatus } from './state-dir.ts';
+import { parseStatus, type Status } from './status.ts';
+
+export type Leftovers = { readonly run: Run; readonly runId: string };
+
+type CleanupLaunch = {
+  readonly claude: string;
+  readonly home: string;
+  readonly project: Project;
+  readonly stateDir: string;
+};
+
+const PURPOSE = 'cleanup';
+const NAME_SEPARATOR = '-';
+const LINE_END = '\n';
+
+const reportWith = (line: string): string =>
+  `printf '%s\\n' '${line}' > "$CRAFT_DRIVER_STATE/status.tmp" && mv "$CRAFT_DRIVER_STATE/status.tmp" "$CRAFT_DRIVER_STATE/status"`;
+
+const mergeSteps = (runId: string): readonly string[] => [
+  `The owner merged the pull request of the craft run ${runId}. Remove its worktree and its local branch.`,
+  'First check that this pull request is merged and holds every commit of the local branch. If not, change nothing and end blocked.',
+  '1. Remove the worktree with git worktree remove.',
+  '2. Delete the local branch.',
+];
+
+const promptFor = ({ runId }: Leftovers): string =>
+  [
+    ...mergeSteps(runId),
+    '',
+    `The branch is <type>/${runId}: git worktree list shows it with its worktree. Touch nothing of another run. What is already gone is fine.`,
+    'Never force the removal of a worktree. When a command refuses, stop there and end blocked. Ask no question: nobody answers.',
+    'Your last tool call is one of these two. The reason is one line, with no quote.',
+    reportWith('FINISHED'),
+    reportWith('BLOCKED cleanup: <reason>'),
+  ].join(LINE_END);
+
+// The status of the last cleanup of a run. A cleanup that was cut, or never started, has none.
+const cleanupStatus = (
+  home: string,
+  { path, stateDir }: Run,
+): Status | undefined => {
+  const events = linesOf(home, path);
+  const last = events.findLastIndex(
+    (event) => event.kind === 'cleanup' && event.cleans === stateDir,
+  );
+  if (last === -1) return undefined;
+  const end = events
+    .slice(last)
+    .find(({ kind }) => kind === 'status' || kind === 'settled');
+  return end?.kind === 'status' ? end.status : undefined;
+};
+
+// craft removes what a run left when it merges by itself: the status is then `FINISHED`.
+const mergedByOwner = (home: string, path: string): Run | undefined => {
+  const run = lastItemRun(home, path);
+  const isDone = run?.since.some(
+    (event) => event.kind === 'done' && event.item === run.item,
+  );
+  const end = run?.since.find((event) => event.kind === 'status');
+  return isDone && end?.status.kind !== 'finished' ? run : undefined;
+};
+
+export const leftoversOf = (
+  home: string,
+  path: string,
+): Leftovers | undefined => {
+  const run = mergedByOwner(home, path);
+  if (run === undefined || cleanupStatus(home, run) !== undefined)
+    return undefined;
+  return { run, runId: runIdOf(home, run.fullId) };
+};
+
+export const tellCleanup = ({ name, stateDir }: Run): void => {
+  const content = readStatus(stateDir);
+  if (parseStatus(content).kind === 'cleaned') return;
+  console.log(`${name} left something: ${printable(content)}`);
+};
+
+export const launchCleanup = (
+  { claude, home, project, stateDir }: CleanupLaunch,
+  leftovers: Leftovers,
+): void => {
+  const { item, stateDir: cleans } = leftovers.run;
+  const { path } = project;
+  const prompt = promptFor(leftovers);
+  const name = nextName(home, project, [PURPOSE, item].join(NAME_SEPARATOR));
+  appendEvent(journalPath(home), {
+    kind: 'cleanup',
+    path,
+    item,
+    name,
+    prompt,
+    stateDir,
+    cleans,
+  });
+  const settings = sessionSettings(home, stateDir);
+  launchSession({ claude, home, project, name, prompt, settings });
+};
diff --git a/src/craft.ts b/src/craft.ts
index 0863110..1047fd7 100644
--- a/src/craft.ts
+++ b/src/craft.ts
@@ -89,6 +89,13 @@ const runIdIn = (transcript: string): string | undefined =>
     .map((line) => RUN_KEY.exec(stdoutOf(line))?.[1])
     .find((runId) => runId !== undefined);
 
+export const runIdOf = (home: string, fullId: string): string => {
+  const runId = runIdIn(transcriptOf(home, fullId));
+  if (runId === undefined)
+    throw new Error(`no run id in the transcript of the session ${fullId}`);
+  return runId;
+};
+
 export const recordRunId = (home: string, fullId: string): void => {
   const runId = runIdIn(transcriptOf(home, fullId));
   if (runId === undefined) return;
diff --git a/src/hand-off.ts b/src/hand-off.ts
index f6a1098..bc459a5 100644
--- a/src/hand-off.ts
+++ b/src/hand-off.ts
@@ -7,7 +7,14 @@ import { deliveryOf, parseStatus } from './status.ts';
 
 type Of<Kind> = Extract<JournalEvent, { readonly kind: Kind }>;
 
-export type HandOff = Omit<Of<'launch'>, 'kind' | 'at'> & {
+type Opening = Of<'launch'> | Of<'cleanup'>;
+
+export type HandOff = Pick<
+  Opening,
+  'path' | 'item' | 'name' | 'prompt' | 'stateDir'
+> & {
+  // Set on a cleanup: the state directory of the run it cleans.
+  readonly cleans?: string;
   readonly session: Of<'session'> | undefined;
   readonly retry: Of<'retry'> | undefined;
   readonly since: readonly JournalEvent[];
@@ -18,6 +25,9 @@ export type Run = HandOff & {
   readonly fullId: string;
 };
 
+const isOpening = (event: JournalEvent): event is Opening =>
+  event.kind === 'launch' || event.kind === 'cleanup';
+
 const LOOKS = 10;
 const LOOK_INTERVAL_MS = 1000;
 
@@ -27,7 +37,7 @@ const runOf = (handOff: HandOff): Run | undefined => {
   return { ...handOff, shortId, fullId };
 };
 
-const linesOf = (home: string, path: string): readonly JournalEvent[] =>
+export const linesOf = (home: string, path: string): readonly JournalEvent[] =>
   readJournalSoFar(journalPath(home)).filter(
     (event) => 'path' in event && event.path === path,
   );
@@ -35,7 +45,7 @@ const linesOf = (home: string, path: string): readonly JournalEvent[] =>
 // A retry opens its launch again: the lines of the attempts before it are out of `since`.
 const handOffOf = (
   events: readonly JournalEvent[],
-  launch: Of<'launch'>,
+  launch: Opening,
 ): HandOff => {
   const retry = events
     .filter((event) => event.kind === 'retry')
@@ -47,19 +57,26 @@ const handOffOf = (
   return { ...launch, session, retry, since };
 };
 
-// The launch or the retry that comes last in the project, with the lines after it.
-export const lastHandOff = (
-  home: string,
-  path: string,
-): HandOff | undefined => {
-  const events = linesOf(home, path);
+const lastIn = (events: readonly JournalEvent[]): HandOff | undefined => {
   const last = events.findLast(
-    (event) => event.kind === 'launch' || event.kind === 'retry',
+    (event) => isOpening(event) || event.kind === 'retry',
   );
-  const launch = events
-    .filter((event) => event.kind === 'launch')
+  const opening = events
+    .filter(isOpening)
     .findLast(({ stateDir }) => stateDir === last?.stateDir);
-  return launch && handOffOf(events, launch);
+  return opening && handOffOf(events, opening);
+};
+
+// The launch, the cleanup or the retry that comes last in the project, with the lines after it.
+export const lastHandOff = (home: string, path: string): HandOff | undefined =>
+  lastIn(linesOf(home, path));
+
+// The same, with the cleanups left out.
+export const lastItemRun = (home: string, path: string): Run | undefined => {
+  const last = lastIn(
+    linesOf(home, path).filter(({ kind }) => kind !== 'cleanup'),
+  );
+  return last && runOf(last);
 };
 
 export const lastRunOf = (
diff --git a/src/start.ts b/src/start.ts
index 3e9fea5..eb25d51 100644
--- a/src/start.ts
+++ b/src/start.ts
@@ -1,5 +1,11 @@
 import { mkdirSync } from 'node:fs';
 import { readItems } from './backlog.ts';
+import {
+  type Leftovers,
+  launchCleanup,
+  leftoversOf,
+  tellCleanup,
+} from './cleanup.ts';
 import { launchCraft, recordRunId } from './craft.ts';
 import { GRACE_PERIOD_MS, resumeCrashed } from './crash.ts';
 import { fetchDefaultBranch, readFromDefaultBranch } from './default-branch.ts';
@@ -60,7 +66,10 @@ type Delivery = {
   readonly url: string;
 };
 
-type End = { readonly status: Status; readonly outcome: Transition };
+type End = {
+  readonly status: Status;
+  readonly outcome: Transition | undefined;
+};
 
 const OUTCOMES: readonly string[] = [
   'done',
@@ -86,11 +95,13 @@ const deliveryOutcome = (
   return { kind, path, item, reason };
 };
 
-const endOf = (gh: string, { name, path, item, stateDir }: Run): End => {
+const endOf = (gh: string, run: Run): End => {
+  const { name, path, item, stateDir, cleans } = run;
   if (!holdsStatus(stateDir))
     throw new Error(`an item is building: ${name}, no status in ${stateDir}`);
   const content = readStatus(stateDir);
   const status = parseStatus(content);
+  if (cleans !== undefined) return { status, outcome: undefined };
   const url = deliveryOf(status);
   if (url !== undefined)
     return { status, outcome: deliveryOutcome(gh, { path, item, url }) };
@@ -113,7 +124,8 @@ const journalEnd = ({ gh, home }: Start, run: Run): void => {
   const journal = journalPath(home);
   if (openRun(home, path) !== undefined)
     appendEvent(journal, { kind: 'status', path, status });
-  appendEvent(journal, outcome);
+  if (outcome !== undefined) appendEvent(journal, outcome);
+  if (run.cleans !== undefined) tellCleanup(run);
 };
 
 const settleRun = async (
@@ -128,7 +140,7 @@ const settleRun = async (
   if (stillUnsettled(home, run) === undefined) return;
   stopSession(claude, home, run, hasStatus ? 'status' : 'pause');
   await settleAfterExit(home, run, pid);
-  if (hasStatus) recordRunId(home, run.fullId);
+  if (hasStatus && run.cleans === undefined) recordRunId(home, run.fullId);
 };
 
 const endRun = async (start: Start, run: Run | undefined): Promise<void> => {
@@ -297,6 +309,21 @@ const refuseOpen = ({ home, project }: Start, item: string): void => {
   );
 };
 
+const leftoversIn = (run: Start): Leftovers | undefined =>
+  heldIn(run) === undefined
+    ? leftoversOf(run.home, run.project.path)
+    : undefined;
+
+const cleanUp = async (run: Ordered): Promise<void> => {
+  const leftovers = leftoversIn(run);
+  if (leftovers === undefined) return;
+  refuseBuilding(run);
+  const stateDir = newStateDir(run.home);
+  launchCleanup({ ...run, stateDir }, leftovers);
+  await handedOff(run, stateDir);
+  await recordEnd(run);
+};
+
 const build = async (
   run: Ordered,
   item: string,
@@ -306,6 +333,7 @@ const build = async (
   await handedOff(run, stateDir);
   await recordEnd(run);
   await mergeDecided(run);
+  await cleanUp(run);
 };
 
 const buildFrom = async (run: Ordered, first?: string): Promise<void> => {
@@ -346,6 +374,7 @@ export const start = async (asked: Start): Promise<void> => {
   if (last !== undefined) await adopt(run, last);
   await endRun(run, unsettledRun(home, path));
   await mergeDecided(run);
+  await cleanUp(run);
   // The item that ended above is the one asked for: it is not built a second time.
   const named = ended?.item === item ? undefined : namedItem(run);
   if (named !== undefined) return buildFrom(run, named);
```

REFACTOR: none.

### Gate

`npm run typecheck && npm run lint && npx vitest run test/cleanup.test.ts test/loop.test.ts test/hand-off.test.ts test/restart.test.ts test/start.test.ts`

### Commit

`feat: clean up by a system session after a merge by the owner`

## Part 3 — start carries out a discard, and a cleanup can be cut

### Context

- `src/scope.ts`: a `discard` line makes the item `accepted`, and so ends its halt.
- `src/cleanup.ts`: the discard. `Leftovers` gets `cause`.
- `src/start.ts`: `stopAndExit` is taken out of `carryOutRetry`. `cleanUp`, `refuseOpen`, `namedItem` and `start` know a discard.
- `src/pause.ts`: `cutRun` writes no `blocked` line for a cleanup.
- `src/hand-off.ts`: `isCutCleanup`, and `openRun` reads it.
- `test/discard.test.ts`, new. It uses test/scene.ts of Part 1, with the same mock as test/cleanup.test.ts.

Signatures after this part:

```ts
export type Leftovers = { readonly run: Run; readonly runId: string; readonly cause: 'merge' | 'discard' };
export const isCleaned = (home: string, run: Run): boolean;                      // its last cleanup ended FINISHED
export const isDiscarded = (home: string, run: Run): boolean;                    // a discard line names it
export const itemToRebuild = (home: string, path: string): string | undefined;   // the discard is pending, its run is cleaned
export const cleanupOutcome = (home: string, run: Run): Transition | undefined;  // blocked, for a discard that failed
export const isCutCleanup = (handOff: HandOff): boolean;                         // src/hand-off.ts
```

What must hold:

- A discard is pending while its line comes after the last `launch` and `retry` of the project, and still gives the item its
  standing. A `park`, a `skip`, an `accept` or a `blocked` after it ends it.
- The old session is stopped, and its process has exited, before the cleanup is launched: the owner may have it open in that
  worktree. The leftovers are read again after that wait.
- The run id comes from the `discard` line, not from the transcript.
- A cleanup that failed blocks the item with its reason. Nothing tries again by itself. A new `discard` line asks for a new
  cleanup.
- `start T-002` with a discard pending: the cleanup, then T-002, then T-001, which is still accepted.
- `refuseOpen`, in this order: a cleaned run passes, a discarded one is refused, a run that is over passes, an open one is
  refused as today. The new message:
  `what the run of T-001 left is not removed: craftory retry T-001 discards it again`.
- A cleanup cut by `pause --now` has a `stop` line with the cause `pause` and no status. It is not open: no `start` waits on
  it, and none resumes it. The next `start` stops it again, waits for the exit, settles it and launches a new one.
- A status written while the cleanup is stopped wins, as for any run.

### TDD steps

Two cycles, one commit. A helper in the test file appends the order, as Part 4 will write it:
`{ kind: 'discard', path, item: 'T-001', stateDir, runId: 'reverse-text', origin: 'cli' }`, with the state directory of the
first launch of T-001. `openDiscard(mode)` opens the scene with the pull request `CLOSED`, runs `start` to its end, answers
`MERGED` from then on, and appends that line. All in `describe('the discard of a run')`.

**Cycle 1, the discard.** Red run: `npx vitest run test/discard.test.ts`.

| Entry | Test | Set-up and check | Why it fails today |
|---|---|---|---|
| RED | `Given $state, When its run is discarded, Then one system session is launched, and T-001 is launched after its end in a new state directory`, for `a blocked item` (`blocked`) and `an item whose pull request was closed` (`unmerged`) | `answerAs('lost')`. After 5 polls T-001 has one launch. Then the test writes `FINISHED`: two launches, two state directories, one cleanup, no early launch, a `stop` of `aaaaaaa1` with the cause `discard`, `leftInGit()` unchanged. The kinds from `discard` on: `discard start stop cleanup session status stop settled launch session` | no cleanup, so no status to write |
| RED | `Given the item that halted its project, When its run is discarded, Then the halt ends and the item is built again` | append a `halted` line before the `discard` line | one launch, not two |
| RED | `Given a run to discard, When its system session is launched, Then its prompt keeps the commits under another name and holds no text of the status` | the prompt whole, with `toBe`. The name is `discarded/reverse-text-<basename of the state directory>` | no cleanup |
| RED | `Given a cleanup that ends blocked, When start goes on, Then the item is blocked with that reason and nothing is launched until a new discard` | `dirty`, two starts: one cleanup, one launch. Then `answerAs('blocked')`, a new `discard` line, `start`: two of each | the line is not printed |
| RED | `Given a run that ended %s and whose discard failed, When its item is accepted again, Then start refuses to build it over what is left`, for `blocked` and `unmerged` | `dirty`, then an `accept` line. The exact message above, one launch | `blocked`: the message is the one of an open run. `unmerged`: T-001 is launched |
| RED | `Given a pending discard, When start is asked for T-002, Then the cleanup comes first, then T-002, then T-001` | the order of the `cleanup` and `launch` lines, T-003 last | `launch T-002` only |
| RED | `Given an item parked during its cleanup, When the cleanup ends with %s, Then it stays parked and is not built`, for `FINISHED` and `BLOCKED cleanup: a file is left` | `lost`, a `park` line after 2 polls. T-001 has one launch, T-002 has one, and there is one `blocked` line, the one of the first run | no cleanup |
| RED | `Given an old session that is alive and $event that comes meanwhile, When its process has exited, Then $cleanups cleanup is launched, never before`, for nothing (1), a `pause` (0) and a newer `start` (0, `a newer craftory start took over toy`) | `attach(1)`. After 3 polls the kinds are `discard start stop` | there is no `stop` |
| RED | `Given craftory killed $when the line $kind of a discard, When it is started again, Then one cleanup is over before one launch` | 9 rows below. `ended`, one cleanup, two launches of T-001, one of T-003, no early launch | nothing is killed: `start` ends before that line |

The 9 rows of the kill. `cutAt` comes after the `discard` line, so the `start` line is 1:

| When | Line | What the next start does |
|---|---|---|
| before, after | 2 `stop` | stops the old session again |
| after | 3 `cleanup` | looks ten times, settles it, launches a new one |
| before | 4 `session` | finds it by its name |
| after | 4 `session` | adopts it |
| after | 5 `status` | ends it |
| before | 7 `settled` | stops it again, settles it |
| after | 7 `settled` | `itemToRebuild` gives T-001 |
| after | 8 `launch` | a launch that never started: T-001 is launched, the discard is no longer pending |

GREEN: the hunks of src/scope.ts and src/cleanup.ts, and those of src/start.ts but `isCutCleanup`.

**Cycle 2, the cut.** Red run: `npx vitest run test/discard.test.ts -t "paused now|pause that was killed|lives on"`.
`cutRun(claude, home, project)` of src/pause.ts stands for `pause --now`. Append the `pause` line before it.

| Entry | Test | Set-up and check | Why |
|---|---|---|---|
| RED | `Given a cleanup that works, When the project is paused now, Then it is stopped, the item keeps its standing, and the next start launches a new one` | `lost`, cut after 2 polls. One `blocked` line in all. Then `answerAs('blocked')` and `start`: two cleanups, two launches of T-001 | two `blocked` lines |
| RED | `Given a pause that was killed after it stopped a cleanup, When start comes again, Then that cleanup is settled and a new one is launched` | kill `start` after line 4 `session`, then kill `cutRun` after its line 1 `stop`. No `--resume` in the calls, two cleanups, no early launch | the cleanup is resumed |
| GUARD | `Given a cleanup that was cut and whose process lives on, When the grace period is over, Then its session is not resumed` | `attach(2)` after 2 polls, cut, 120 polls, no `--resume`. Then end the process | the `blocked` line closes the run today. **Once src/pause.ts writes none, it goes red until `openRun` reads `isCutCleanup`**: write src/pause.ts first and see it |
| GUARD | `Given a cleanup that writes its status while it is stopped, When the project is paused now, Then the status wins and no other cleanup is launched` | wrap the stub: `[ "$1" = stop ] && echo FINISHED > '<status>'` before its `exec`. One cleanup, and the next `start` builds T-001 | the status wins today. `isCutCleanup` must read it too |

GREEN: the hunk of src/pause.ts, then those of src/hand-off.ts, and `isCutCleanup` in `journalEnd` of src/start.ts.

```diff
diff --git a/src/cleanup.ts b/src/cleanup.ts
index 89a7d7c..6d99f48 100644
--- a/src/cleanup.ts
+++ b/src/cleanup.ts
@@ -1,15 +1,23 @@
+import { basename } from 'node:path';
 import { runIdOf } from './craft.ts';
-import { lastItemRun, linesOf, type Run } from './hand-off.ts';
+import { lastItemRun, lastRunOf, linesOf, type Run } from './hand-off.ts';
 import { journalPath } from './home.ts';
-import { appendEvent } from './journal.ts';
+import { appendEvent, type JournalEvent, type Transition } from './journal.ts';
 import { printable } from './printable.ts';
 import type { Project } from './registry.ts';
+import { standingEvent } from './scope.ts';
 import { launchSession, nextName } from './session-host.ts';
 import { sessionSettings } from './session-settings.ts';
 import { readStatus } from './state-dir.ts';
 import { parseStatus, type Status } from './status.ts';
 
-export type Leftovers = { readonly run: Run; readonly runId: string };
+export type Leftovers = {
+  readonly run: Run;
+  readonly runId: string;
+  readonly cause: 'merge' | 'discard';
+};
+
+type Discard = Extract<JournalEvent, { readonly kind: 'discard' }>;
 
 type CleanupLaunch = {
   readonly claude: string;
@@ -32,9 +40,17 @@ const mergeSteps = (runId: string): readonly string[] => [
   '2. Delete the local branch.',
 ];
 
-const promptFor = ({ runId }: Leftovers): string =>
+const discardSteps = (runId: string, { stateDir }: Run): readonly string[] => [
+  `The owner discards the craft run ${runId}. Remove what it left, so that a new run can take the same names.`,
+  '1. Remove the worktree with git worktree remove.',
+  `2. Keep its commits: rename the local branch to discarded/${runId}-${basename(stateDir)}.`,
+  '3. Close the pull request of the branch if one is open, then delete the remote branch if there is one.',
+  `4. Last, remove the ledger: the files craft-runs/${runId}.* in the directory that git rev-parse --git-common-dir prints.`,
+];
+
+const promptFor = ({ run, runId, cause }: Leftovers): string =>
   [
-    ...mergeSteps(runId),
+    ...(cause === 'merge' ? mergeSteps(runId) : discardSteps(runId, run)),
     '',
     `The branch is <type>/${runId}: git worktree list shows it with its worktree. Touch nothing of another run. What is already gone is fine.`,
     'Never force the removal of a worktree. When a command refuses, stop there and end blocked. Ask no question: nobody answers.',
@@ -44,21 +60,42 @@ const promptFor = ({ runId }: Leftovers): string =>
   ].join(LINE_END);
 
 // The status of the last cleanup of a run. A cleanup that was cut, or never started, has none.
+// A new discard asks for a new cleanup.
 const cleanupStatus = (
   home: string,
   { path, stateDir }: Run,
 ): Status | undefined => {
   const events = linesOf(home, path);
   const last = events.findLastIndex(
-    (event) => event.kind === 'cleanup' && event.cleans === stateDir,
+    (event) =>
+      (event.kind === 'cleanup' && event.cleans === stateDir) ||
+      (event.kind === 'discard' && event.stateDir === stateDir),
   );
-  if (last === -1) return undefined;
+  if (events[last]?.kind !== 'cleanup') return undefined;
   const end = events
     .slice(last)
     .find(({ kind }) => kind === 'status' || kind === 'settled');
   return end?.kind === 'status' ? end.status : undefined;
 };
 
+export const isCleaned = (home: string, run: Run): boolean =>
+  cleanupStatus(home, run)?.kind === 'cleaned';
+
+export const isDiscarded = (home: string, { path, stateDir }: Run): boolean =>
+  linesOf(home, path).some(
+    (event) => event.kind === 'discard' && event.stateDir === stateDir,
+  );
+
+// A later launch or retry, or a later order on the item, ends the order.
+const pendingDiscard = (home: string, path: string): Discard | undefined => {
+  const events = linesOf(home, path);
+  const last = events.findLast(({ kind }) =>
+    ['discard', 'launch', 'retry'].includes(kind),
+  );
+  if (last?.kind !== 'discard') return undefined;
+  return standingEvent(events, path, last.item) === last ? last : undefined;
+};
+
 // craft removes what a run left when it merges by itself: the status is then `FINISHED`.
 const mergedByOwner = (home: string, path: string): Run | undefined => {
   const run = lastItemRun(home, path);
@@ -73,10 +110,36 @@ export const leftoversOf = (
   home: string,
   path: string,
 ): Leftovers | undefined => {
-  const run = mergedByOwner(home, path);
+  const discard = pendingDiscard(home, path);
+  const run =
+    discard === undefined
+      ? mergedByOwner(home, path)
+      : lastRunOf(home, path, discard.item);
   if (run === undefined || cleanupStatus(home, run) !== undefined)
     return undefined;
-  return { run, runId: runIdOf(home, run.fullId) };
+  if (discard !== undefined)
+    return { run, runId: discard.runId, cause: 'discard' };
+  return { run, runId: runIdOf(home, run.fullId), cause: 'merge' };
+};
+
+export const itemToRebuild = (
+  home: string,
+  path: string,
+): string | undefined => {
+  const item = pendingDiscard(home, path)?.item;
+  const run = item === undefined ? undefined : lastRunOf(home, path, item);
+  return run && isCleaned(home, run) ? item : undefined;
+};
+
+// After a merge the item is done: a cleanup that failed changes nothing for it.
+export const cleanupOutcome = (
+  home: string,
+  { path, item, stateDir }: Run,
+): Transition | undefined => {
+  const content = readStatus(stateDir);
+  if (parseStatus(content).kind === 'cleaned') return undefined;
+  if (pendingDiscard(home, path) === undefined) return undefined;
+  return { kind: 'blocked', path, item, reason: printable(content) };
 };
 
 export const tellCleanup = ({ name, stateDir }: Run): void => {
diff --git a/src/hand-off.ts b/src/hand-off.ts
index bc459a5..7201715 100644
--- a/src/hand-off.ts
+++ b/src/hand-off.ts
@@ -124,9 +124,16 @@ export const stillUnsettled = (
   return isSame ? last : undefined;
 };
 
+// `craftory pause --now` blocks no item when it cuts a cleanup: its stop line is the only sign.
+export const isCutCleanup = ({ cleans, since, stateDir }: HandOff): boolean =>
+  cleans !== undefined &&
+  !holdsStatus(stateDir) &&
+  since.some((event) => event.kind === 'stop' && event.cause === 'pause');
+
 export const openRun = (home: string, path: string): Run | undefined => {
   const run = unsettledRun(home, path);
-  const closed = run?.since.some(
+  if (run === undefined || isCutCleanup(run)) return undefined;
+  const closed = run.since.some(
     ({ kind }) => kind === 'status' || kind === 'blocked',
   );
   return closed ? undefined : run;
diff --git a/src/pause.ts b/src/pause.ts
index 2b9577b..9ae282c 100644
--- a/src/pause.ts
+++ b/src/pause.ts
@@ -18,7 +18,14 @@ export const cutRun = async (
   const pid = pidOf(claude, run.fullId);
   stopSession(claude, home, run, 'pause');
   if (holdsStatus(run.stateDir)) return;
-  const { item } = run;
-  appendEvent(journalPath(home), { kind: 'blocked', path, item, reason: CUT });
+  const { item, cleans } = run;
+  // A cleanup that was cut is launched again by the next start.
+  if (cleans === undefined)
+    appendEvent(journalPath(home), {
+      kind: 'blocked',
+      path,
+      item,
+      reason: CUT,
+    });
   await settleAfterExit(home, run, pid);
 };
diff --git a/src/scope.ts b/src/scope.ts
index 8e85799..7c43a6f 100644
--- a/src/scope.ts
+++ b/src/scope.ts
@@ -3,6 +3,7 @@ import type { JournalEvent } from './journal.ts';
 
 const STANDINGS = {
   accept: 'accepted',
+  discard: 'accepted',
   park: 'parked',
   done: 'done',
   'awaiting-merge': 'awaiting-merge',
diff --git a/src/start.ts b/src/start.ts
index eb25d51..da70d44 100644
--- a/src/start.ts
+++ b/src/start.ts
@@ -1,6 +1,10 @@
 import { mkdirSync } from 'node:fs';
 import { readItems } from './backlog.ts';
 import {
+  cleanupOutcome,
+  isCleaned,
+  isDiscarded,
+  itemToRebuild,
   type Leftovers,
   launchCleanup,
   leftoversOf,
@@ -12,6 +16,7 @@ import { fetchDefaultBranch, readFromDefaultBranch } from './default-branch.ts';
 import { delay } from './delay.ts';
 import {
   findLaunched,
+  isCutCleanup,
   isOver,
   lastHandOff,
   lastRunOf,
@@ -95,13 +100,14 @@ const deliveryOutcome = (
   return { kind, path, item, reason };
 };
 
-const endOf = (gh: string, run: Run): End => {
+const endOf = ({ gh, home }: Start, run: Run): End => {
   const { name, path, item, stateDir, cleans } = run;
   if (!holdsStatus(stateDir))
     throw new Error(`an item is building: ${name}, no status in ${stateDir}`);
   const content = readStatus(stateDir);
   const status = parseStatus(content);
-  if (cleans !== undefined) return { status, outcome: undefined };
+  if (cleans !== undefined)
+    return { status, outcome: cleanupOutcome(home, run) };
   const url = deliveryOf(status);
   if (url !== undefined)
     return { status, outcome: deliveryOutcome(gh, { path, item, url }) };
@@ -115,10 +121,11 @@ const hasOutcome = ({ item, since }: Run): boolean =>
       OUTCOMES.includes(event.kind) && 'item' in event && event.item === item,
   );
 
-const journalEnd = ({ gh, home }: Start, run: Run): void => {
-  if (hasOutcome(run)) return;
+const journalEnd = (start: Start, run: Run): void => {
+  const { home } = start;
+  if (hasOutcome(run) || isCutCleanup(run)) return;
   const { path } = run;
-  const { status, outcome } = endOf(gh, run);
+  const { status, outcome } = endOf(start, run);
   const last = stillUnsettled(home, run);
   if (last === undefined || hasOutcome(last)) return;
   const journal = journalPath(home);
@@ -230,14 +237,22 @@ const resumeRun = (
     stopSession(claude, home, stopped, 'pause');
 };
 
-// A retry cut before its resume is carried out from its first step.
-const carryOutRetry = async (run: Ordered, open: Run): Promise<void> => {
+const stopAndExit = async (
+  run: Ordered,
+  old: Run,
+  cause: 'retry' | 'discard',
+): Promise<void> => {
   const { claude, home } = run;
-  removeStatus(open.stateDir);
-  const pid = pidOf(claude, open.fullId);
+  const pid = pidOf(claude, old.fullId);
   refuseReplaced(run);
-  stopSession(claude, home, open, 'retry');
+  stopSession(claude, home, old, cause);
   await exited(pid);
+};
+
+// A retry cut before its resume is carried out from its first step.
+const carryOutRetry = async (run: Ordered, open: Run): Promise<void> => {
+  removeStatus(open.stateDir);
+  await stopAndExit(run, open, 'retry');
   resumeRun(run, open, resumeRetried);
 };
 
@@ -289,8 +304,8 @@ const tellRest = ({ home, project }: Start, scope: Scope): void => {
   if (state !== undefined) tell(home, project, state);
 };
 
-const namedItem = (run: Start): string | undefined =>
-  heldIn(run) === undefined ? run.item : undefined;
+const namedItem = (run: Start, item?: string): string | undefined =>
+  heldIn(run) === undefined ? item : undefined;
 
 // Another start may have launched an item while this one waited for a session to exit.
 const refuseBuilding = (run: Ordered): void => {
@@ -303,7 +318,12 @@ const refuseBuilding = (run: Ordered): void => {
 
 const refuseOpen = ({ home, project }: Start, item: string): void => {
   const last = lastRunOf(home, project.path, item);
-  if (last === undefined || isOver(last.stateDir)) return;
+  if (last === undefined || isCleaned(home, last)) return;
+  if (isDiscarded(home, last))
+    throw new Error(
+      `what the run of ${item} left is not removed: craftory retry ${item} discards it again`,
+    );
+  if (isOver(last.stateDir)) return;
   throw new Error(
     `the run of ${item} is still open: craftory retry ${item} continues it`,
   );
@@ -315,6 +335,9 @@ const leftoversIn = (run: Start): Leftovers | undefined =>
     : undefined;
 
 const cleanUp = async (run: Ordered): Promise<void> => {
+  const found = leftoversIn(run);
+  // The owner may have the old session open in this worktree.
+  if (found?.cause === 'discard') await stopAndExit(run, found.run, 'discard');
   const leftovers = leftoversIn(run);
   if (leftovers === undefined) return;
   refuseBuilding(run);
@@ -376,7 +399,8 @@ export const start = async (asked: Start): Promise<void> => {
   await mergeDecided(run);
   await cleanUp(run);
   // The item that ended above is the one asked for: it is not built a second time.
-  const named = ended?.item === item ? undefined : namedItem(run);
+  const wanted = ended?.item === item ? undefined : item;
+  const named = namedItem(run, wanted ?? itemToRebuild(home, path));
   if (named !== undefined) return buildFrom(run, named);
   return buildNext(run);
 };
```

REFACTOR: `stopAndExit` is the one new function that a retry and a discard share.

### Gate

`npm run typecheck && npm run lint && npx vitest run test/discard.test.ts test/cleanup.test.ts test/retry.test.ts test/pause.test.ts test/scope.test.ts test/loop.test.ts`

This takes about two minutes: give it a time limit over 120 s.

### Commit

`feat: carry out the discard of a run, then build its item again`

## Part 4 — `craftory retry --fresh`, and the retry of a run that is over

### Context

- `src/retry.ts`: `orderRetry` writes a `retry` or a `discard` line.
- `src/cli.ts`: the option and the usage text.
- `test/cli.test.ts`: `describe('retry')`, and the usage test.

Signatures after this part:

```ts
export type RetryOrder = { readonly item: string; readonly message: string | undefined; readonly mode: 'continue' | 'fresh' };
export const orderRetry = (home: string, project: Project, order: RetryOrder): void;   // as today: refuses, or appends one line
```

What a retry writes:

| The run of the item | `retry` | `retry --fresh` |
|---|---|---|
| open | `retry` | `discard` |
| over, the item not done | `discard` | `discard` |
| a `discard` line names it | `discard` | `discard` |

The refusals, in this order. Each one writes nothing and calls no `claude`:

| Case | Error |
|---|---|
| Something in flight, a merge awaited, no run | the three messages of today |
| The run is over and the item is `done`, with `--fresh` or not | `T-001 is done` |
| A `discard` with a message | `a new run of T-001 takes no message` |
| No run key in the transcript | `no run id in the transcript of the session <id>`, thrown by `runIdOf` |

What must hold:

- The usage line is `craftory retry [--fresh] <item> [<message>]`, at the same place.
- `retry` still ends with `runStart(invocation, [])`: a start with no item. `itemToRebuild` gives it the item.
- A plain retry of an open run needs no run id: it works with no transcript.
- The refusal `the run of T-001 is over: …` goes, with its use of `printable` and `readStatus`.

### TDD steps

One cycle. Red run: `npx vitest run test/cli.test.ts`. These tests use real timers, and in the green code none of them
waits a poll. The mode of `retried` is `blocked`, where a cleanup ends `FINISHED`.

| Entry | Test | Set-up and check | Why it fails today |
|---|---|---|---|
| RED | `When $order, Then the discard of its run is journaled, one cleanup is launched, and the item is built again to its end` | 3 rows: `--fresh` on a blocked item, a plain retry after `endWith('FINISHED <url>')`, and one after `endWith('BLOCKED integrate: not merged <url>')`. The whole `discard` line with the run id `reverse-text`. The names of the launches: `toy-T-001-1`, `toy-cleanup-T-001-2`, `toy-T-001-3`. No resume, a new state directory, T-001 `done` | `--fresh` is an unknown option. The two others: the run is over |
| RED | `Given a discard that failed, When the item is retried, Then it is discarded again and not resumed` | `invokeOn('dirty')('retry', '--fresh', 'T-001')`, then `retried('retry', 'T-001')`. Two `discard` lines, no resume, the names `toy-T-001-1`, `toy-cleanup-T-001-2`, `toy-cleanup-T-001-3`, `toy-T-001-4` | an unknown option |
| RED | `Given $refused, When T-001 is retried afresh, Then it throws, journals nothing and calls no claude` | 3 rows: a done item (`invoke('start', 'T-001')`), a message on a blocked item, a run with no run key. The exact error with `toThrow(new Error(…))`, the journal and the calls before and after | an unknown option |
| RED | in `Given $state, When T-001 is retried, …`: the 3 rows of a run that is over go, and `an item that is done` comes | `invoke('start', 'T-001')`, `T-001 is done` | the message is `the run of T-001 is over: …` |
| RED | the usage test, all rows, with the new line and one new row `['retry', '--fresh']` | | the text has no `[--fresh]` |

The run with no run key: `launchItem('T-001', 'working')`, `retried('pause', '--now')`, then `recordEvent(home, …)` of
src/recorder.ts with the JSON of `{ session_id, transcript_path, hook_event_name: 'Stop' }`. The session id is `FIRST_ID`,
and the transcript is an empty file in `root`. With no recorded event the error is another one: `no recorded transcript …`.

GREEN:

```diff
diff --git a/src/cli.ts b/src/cli.ts
index 5c38a99..a30da92 100644
--- a/src/cli.ts
+++ b/src/cli.ts
@@ -31,7 +31,7 @@ const USAGE = [
   '       craftory accept <item>',
   '       craftory park <item>',
   '       craftory skip <item>',
-  '       craftory retry <item> [<message>]',
+  '       craftory retry [--fresh] <item> [<message>]',
   '       craftory pause [--now]',
   '       craftory backlog lint',
 ].join(LINE_END);
@@ -113,11 +113,21 @@ const runRetry = (
   invocation: Invocation,
   args: readonly string[],
 ): Promise<void> => {
-  const [item, message, ...others] = positionalsOf(args);
+  const options = { fresh: { type: 'boolean' } } as const;
+  const { values, positionals } = parseArgs({
+    args: [...args],
+    allowPositionals: true,
+    options,
+  });
+  const [item, message, ...others] = positionals;
   if (!item || others.length > 0) throw new Error(USAGE);
   const home = homeOf(invocation);
   const project = projectAt(home, invocation.directory);
-  orderRetry(home, project, { item, message });
+  orderRetry(home, project, {
+    item,
+    message,
+    mode: values.fresh ? 'fresh' : 'continue',
+  });
   return runStart(invocation, []);
 };
 
diff --git a/src/retry.ts b/src/retry.ts
index 1292604..7088e0f 100644
--- a/src/retry.ts
+++ b/src/retry.ts
@@ -1,15 +1,16 @@
+import { isDiscarded } from './cleanup.ts';
+import { runIdOf } from './craft.ts';
 import { isOver, lastRunOf, type Run, unsettledHandOff } from './hand-off.ts';
 import { journalPath } from './home.ts';
 import { appendEvent, readJournalSoFar } from './journal.ts';
-import { printable } from './printable.ts';
 import type { Project } from './registry.ts';
-import { awaitedMerge } from './scope.ts';
+import { awaitedMerge, standingOf } from './scope.ts';
 import { resumeSession } from './session-host.ts';
-import { readStatus } from './state-dir.ts';
 
 export type RetryOrder = {
   readonly item: string;
   readonly message: string | undefined;
+  readonly mode: 'continue' | 'fresh';
 };
 
 const RETRY_MESSAGE =
@@ -27,22 +28,38 @@ const refuseBusy = (home: string, path: string): void => {
     throw new Error(`${merge.item} waits for the merge of ${merge.url}`);
 };
 
-const stateDirToRetry = (home: string, path: string, item: string): string => {
+const runToRetry = (home: string, path: string, item: string): Run => {
   const run = lastRunOf(home, path, item);
   if (run === undefined) throw new Error(`${item} has no run to continue`);
-  const { stateDir } = run;
-  if (!isOver(stateDir)) return stateDir;
-  const status = printable(readStatus(stateDir));
-  throw new Error(`the run of ${item} is over: ${status}`);
+  const events = readJournalSoFar(journalPath(home));
+  if (isOver(run.stateDir) && standingOf(events, path, item) === 'done')
+    throw new Error(`${item} is done`);
+  return run;
 };
 
-export const orderRetry = (
+const orderFresh = (
   home: string,
-  { path }: Project,
-  { item, message }: RetryOrder,
+  { path, item, stateDir, fullId }: Run,
+  message: string | undefined,
+): void => {
+  if (message !== undefined)
+    throw new Error(`a new run of ${item} takes no message`);
+  const runId = runIdOf(home, fullId);
+  appendEvent(journalPath(home), {
+    kind: 'discard',
+    path,
+    item,
+    stateDir,
+    runId,
+    origin: 'cli',
+  });
+};
+
+const orderContinued = (
+  home: string,
+  { path, stateDir }: Run,
+  message: string | undefined,
 ): void => {
-  refuseBusy(home, path);
-  const stateDir = stateDirToRetry(home, path, item);
   const words = message === undefined ? {} : { message };
   appendEvent(journalPath(home), {
     kind: 'retry',
@@ -53,6 +70,19 @@ export const orderRetry = (
   });
 };
 
+export const orderRetry = (
+  home: string,
+  { path }: Project,
+  { item, message, mode }: RetryOrder,
+): void => {
+  refuseBusy(home, path);
+  const run = runToRetry(home, path, item);
+  const isFresh =
+    mode === 'fresh' || isOver(run.stateDir) || isDiscarded(home, run);
+  const order = isFresh ? orderFresh : orderContinued;
+  order(home, run, message);
+};
+
 export const isRetryPending = ({ retry, since }: Run): boolean =>
   retry !== undefined && !since.some(({ kind }) => kind === 'resume');
 
```

REFACTOR: none. `positionalsOf` stays for `itemFrom`.

### Gate

`npm run typecheck && npm run lint && npx vitest run test/cli.test.ts test/discard.test.ts test/retry.test.ts`

Then the phase gate, `npm test`.

### Commit

`feat: add craftory retry --fresh, and discard a run that is over`

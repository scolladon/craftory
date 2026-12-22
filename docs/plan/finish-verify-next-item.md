# Plan — finish-verify-next-item

> Source: design doc `docs/design/finish-verify-next-item.md` · Rulings `R-092 to R-102`
> The plan is the implementation script AND the knowledge handoff. Part agents start
> with zero context: whatever a part block omits is paid later as agent rediscovery.
> `plan-lint.sh` enforces the schema below — the plan phase cannot close without it.

Three parts, one after the other, in one working tree. Six files each. Parts 1 and 2 both edit
`src/journal.ts`, in two different members of its union: together they would be eleven files.

```
Part 1  outcomeOf(gh, checkout, url) ──► done | awaiting-merge | blocked      R1, R2
        standingOf reads those three as journal events                        R2, R4
Part 2  launch event ──► + path, item     stale state directory ──► refused   R6
        stopSession(claude, checkout, shortId)
Part 3  FINISHED …/pull/1 ──► status, done, claude stop ──► elect ──► launch  R1 to R5
        craftory start [<item>]
```

Every block below was applied step by step in a throwaway copy. Each RED reason and each test count
is the one observed.

Rules, for every part:

- Do the steps in order. Run the test command at each RED and see the stated failure before the GREEN.
- Copy the code as written. A `ts` block is a whole new file. A `diff` block is against the tree as
  the previous step left it.
- At a RED the type check can fail too. The gate runs only at the end of the part.
- No backlog, ruling or probe number as a reference in code, comments or test titles. Ids as fixture
  data are fine.
- No suppression comment. Tests are Given/When/Then, Arrange/Act/Assert, `sut`.
- Do not run `craftory.ts` by hand: it would use your real home and launch a paid session. Do not
  call the real `gh` or `claude`.
- In git commands, write literal paths, never shell variables, and no quoted word that holds
  brackets: a hook refuses them. Give `--no-ext-diff` to `git diff` and `git show`. Stage the files of
  the part by name. The commit is one line, with no body and no trailer.
- The package is private, with no barrel, no API report and no README. Every new export is internal.
- Do not edit `test/claude-stub.ts`, `test/claude.ts`, `test/git.ts`, `test/session.ts`, BACKLOG.md or
  the docs.

## Decision candidates

None. The rulings above settle C1 to C11 of the design.

## Part 1 — What became of a pull request, and the standing it gives

### Context

- `src/vcs-host.ts` (new): the type `Outcome` and the query
  `outcomeOf(gh: string, checkout: string, url: string): Outcome`. Only tests call it until Part 3. No
  tool here refuses an unused export.
- `test/gh.ts` (new): the stub `gh`. `stubGh(root, ...listed)` writes the executable `<root>/gh` and the
  listing it prints, and gives its path. `breakGh(root)` removes the listing, so the stub exits 1.
  `ghCalls(root)` gives one line per call: the directory, then the arguments. Parts 2 and 3 do not
  change it.
- `test/vcs-host.test.ts` (new).
- `src/journal.ts`: the `accept | park` member of the union `Transition` takes three more kinds.
- `src/scope.ts`: `standingOf(events, path, id): Standing` keeps its signature. `Standing` gains
  `done`, `awaiting-merge` and `blocked`. `openItems` does not change: it keeps the accepted ones.
- `test/scope.test.ts`: the helper `order(kind, item, path = TOY)` makes an event.

What the code must hold:

- `gh pr list` runs in the checkout, so it lists the PRs of that project only. The url is looked up in
  the list by equality and never given to `gh`: `gh pr view` accepts a PR of any repository.
- A url that is not listed is `blocked`. A `gh` that exits 1 throws Node's error. Do not catch it.
- `src/scope.ts` filters by kind before it reads `path` and `item`: Part 2 gives `path` and `item` to
  the `launch` event, which sets no standing.

### TDD steps

Test command: `npx vitest run` and the test file the step edits.

**RED 1 — the outcome of a pull request.** Two new files. `test/gh.ts`:

```ts
import { readFileSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

const RECORD_FILE = 'gh-calls';
const LISTING_FILE = 'pull-requests';

export type PullRequest = { readonly state: string; readonly url: string };

export const stubGh = (
  root: string,
  ...listed: readonly PullRequest[]
): string => {
  const gh = join(root, 'gh');
  const listing = join(root, LISTING_FILE);
  writeFileSync(listing, JSON.stringify(listed));
  writeFileSync(
    gh,
    `#!/bin/sh\necho "$PWD $*" >> '${join(root, RECORD_FILE)}'\nexec cat '${listing}'\n`,
    { mode: 0o755 },
  );
  return gh;
};

export const breakGh = (root: string): void => rmSync(join(root, LISTING_FILE));

export const ghCalls = (root: string): readonly string[] =>
  readFileSync(join(root, RECORD_FILE), 'utf8').trimEnd().split('\n');
```

`test/vcs-host.test.ts`:

```ts
import { mkdirSync, mkdtempSync, realpathSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { outcomeOf } from '../src/vcs-host.ts';
import { breakGh, ghCalls, stubGh } from './gh.ts';

const URL = 'https://example.test/toy/pull/1';
const NEWER_URL = 'https://example.test/toy/pull/2';

describe('outcomeOf', () => {
  let root: string;
  let checkout: string;

  beforeEach(() => {
    root = realpathSync(mkdtempSync(join(tmpdir(), 'craftory-test-')));
    checkout = join(root, 'checkout');
    mkdirSync(checkout);
  });

  afterEach(() => {
    rmSync(root, { recursive: true, force: true });
  });

  it.each([
    { state: 'MERGED', newer: 'OPEN', outcome: 'done' },
    { state: 'OPEN', newer: 'MERGED', outcome: 'awaiting-merge' },
    { state: 'CLOSED', newer: 'MERGED', outcome: 'blocked' },
  ])(
    'Given a pull request that is $state, When its outcome is asked, Then it is $outcome',
    ({ state, newer, outcome }) => {
      // Arrange
      const sut = outcomeOf;
      const gh = stubGh(
        root,
        { state: newer, url: NEWER_URL },
        { state, url: URL },
      );

      // Act
      const result = sut(gh, checkout, URL);

      // Assert
      expect(result).toBe(outcome);
    },
  );

  it.each(['https://example.test/other/pull/1', `${URL}0`, `${URL}/files`])(
    'Given the url %s, which the project does not list, When its outcome is asked, Then it is blocked',
    (url) => {
      // Arrange
      const sut = outcomeOf;
      const gh = stubGh(root, { state: 'MERGED', url: URL });

      // Act
      const result = sut(gh, checkout, url);

      // Assert
      expect(result).toBe('blocked');
    },
  );

  it('Given a checkout, When an outcome is asked, Then gh lists the newest pull requests of every state there, once', () => {
    // Arrange
    const sut = outcomeOf;

    // Act
    sut(stubGh(root), checkout, URL);

    // Assert
    expect(ghCalls(root)).toEqual([
      `${checkout} pr list --state all --limit 100 --json state,url`,
    ]);
  });

  it('Given gh cannot list the pull requests, When an outcome is asked, Then it throws', () => {
    // Arrange
    const sut = outcomeOf;
    const gh = stubGh(root);
    breakGh(root);

    // Act / Assert
    expect(() => sut(gh, checkout, URL)).toThrow('Command failed');
  });
});
```

The file fails to load: `Cannot find module '../src/vcs-host.ts'`.

**GREEN 1.** New file `src/vcs-host.ts`. 8 passed.

```ts
import { execFileSync } from 'node:child_process';

type PullRequest = {
  readonly url: string;
  readonly state: 'MERGED' | 'OPEN' | 'CLOSED';
};

export type Outcome = 'done' | 'awaiting-merge' | 'blocked';

const NEWEST_PULL_REQUESTS = [
  ...['pr', 'list', '--state', 'all', '--limit', '100'],
  ...['--json', 'state,url'],
];
const OUTCOMES = {
  MERGED: 'done',
  OPEN: 'awaiting-merge',
  CLOSED: 'blocked',
} as const;

const pullRequestsOf = (gh: string, checkout: string): readonly PullRequest[] =>
  JSON.parse(
    execFileSync(gh, NEWEST_PULL_REQUESTS, { cwd: checkout, encoding: 'utf8' }),
  );

export const outcomeOf = (
  gh: string,
  checkout: string,
  url: string,
): Outcome => {
  const pullRequest = pullRequestsOf(gh, checkout).find(
    (listed) => listed.url === url,
  );
  return pullRequest === undefined ? 'blocked' : OUTCOMES[pullRequest.state];
};
```

**RED 2 — the three new standings.**

```diff
diff --git a/test/scope.test.ts b/test/scope.test.ts
index 34975d5..8b0f056 100644
--- a/test/scope.test.ts
+++ b/test/scope.test.ts
@@ -6,13 +6,16 @@ import { openItems, standingOf } from '../src/scope.ts';
 const TOY = '/work/toy';
 
 const order = (
-  kind: 'accept' | 'park',
+  kind: 'accept' | 'park' | 'done' | 'awaiting-merge' | 'blocked',
   item: string,
   path = TOY,
 ): JournalEvent => ({ kind, path, item, at: '2026-01-01T00:00:00.000Z' });
 
 const accept = order('accept', 'T-001');
 const park = order('park', 'T-001');
+const done = order('done', 'T-001');
+const awaitingMerge = order('awaiting-merge', 'T-001');
+const blocked = order('blocked', 'T-001');
 
 describe('standingOf', () => {
   it.each([
@@ -30,6 +33,26 @@ describe('standingOf', () => {
       standing: 'accepted',
     },
     { given: 'two accepts', events: [accept, accept], standing: 'accepted' },
+    {
+      given: 'an accept then a done',
+      events: [accept, done],
+      standing: 'done',
+    },
+    {
+      given: 'an accept then an awaiting-merge',
+      events: [accept, awaitingMerge],
+      standing: 'awaiting-merge',
+    },
+    {
+      given: 'an accept then a blocked',
+      events: [accept, blocked],
+      standing: 'blocked',
+    },
+    {
+      given: 'a blocked then an accept',
+      events: [accept, blocked, accept],
+      standing: 'accepted',
+    },
     {
       given: 'an accept, then a park of another item',
       events: [accept, order('park', 'T-002')],
@@ -66,6 +89,9 @@ describe('openItems', () => {
         '- [ ] **T-002** Parked',
         '- [ ] **T-003** Accepted first',
         '- [ ] **T-004** In no order',
+        '- [ ] **T-005** Done and not ticked',
+        '- [ ] **T-006** Awaiting its merge',
+        '- [ ] **T-007** Blocked',
       ].join('\n'),
     );
     const events = [
@@ -73,6 +99,12 @@ describe('openItems', () => {
       order('accept', 'T-000'),
       order('park', 'T-002'),
       order('accept', 'T-999'),
+      order('accept', 'T-005'),
+      order('accept', 'T-006'),
+      order('accept', 'T-007'),
+      order('done', 'T-005'),
+      order('awaiting-merge', 'T-006'),
+      order('blocked', 'T-007'),
       accept,
     ];
 
```

4 failed, 9 passed. `standingOf` skips the new kinds and answers the accept before them:
`expected 'accepted' to be 'done'`, then `'awaiting-merge'`, then `'blocked'`. `openItems` gives T-005,
T-006 and T-007 too.

**GUARD — the row "a blocked then an accept".** It passes already: the last accept is found. It keeps
an owner's order able to re-open a blocked item.

**GREEN 2.** 13 passed.

```diff
diff --git a/src/journal.ts b/src/journal.ts
index a924890..0326938 100644
--- a/src/journal.ts
+++ b/src/journal.ts
@@ -18,7 +18,7 @@ export type Transition =
   | { readonly kind: 'run'; readonly runId: string }
   | { readonly kind: 'status'; readonly status: Status }
   | {
-      readonly kind: 'accept' | 'park';
+      readonly kind: 'accept' | 'park' | 'done' | 'awaiting-merge' | 'blocked';
       readonly path: string;
       readonly item: string;
     }
diff --git a/src/scope.ts b/src/scope.ts
index 1ea48b4..ae773ac 100644
--- a/src/scope.ts
+++ b/src/scope.ts
@@ -1,22 +1,31 @@
 import type { Item } from './backlog.ts';
 import type { JournalEvent } from './journal.ts';
 
-export type Standing = 'accepted' | 'parked' | 'proposed';
+const STANDINGS = {
+  accept: 'accepted',
+  park: 'parked',
+  done: 'done',
+  'awaiting-merge': 'awaiting-merge',
+  blocked: 'blocked',
+} as const;
+
+type StandingKind = keyof typeof STANDINGS;
+type StandingEvent = Extract<JournalEvent, { readonly kind: StandingKind }>;
+
+export type Standing = (typeof STANDINGS)[StandingKind] | 'proposed';
+
+const setsStanding = (event: JournalEvent): event is StandingEvent =>
+  event.kind in STANDINGS;
 
 export const standingOf = (
   events: readonly JournalEvent[],
   path: string,
   id: string,
 ): Standing => {
-  const order = events.findLast(
-    (event) =>
-      (event.kind === 'accept' || event.kind === 'park') &&
-      event.path === path &&
-      event.item === id,
-  );
-  if (order?.kind === 'accept') return 'accepted';
-  if (order?.kind === 'park') return 'parked';
-  return 'proposed';
+  const last = events
+    .filter(setsStanding)
+    .findLast((event) => event.path === path && event.item === id);
+  return last === undefined ? 'proposed' : STANDINGS[last.kind];
 };
 
 export const openItems = (
```

**REFACTOR.** None.

### Gate

```
npm test
```

242 tests pass.

### Commit

`feat: ask the VCS host what became of a pull request`

## Part 2 — The item of a launch, a stale state directory, the stop of a session

### Context

- `src/journal.ts`: the `launch` member of the union `Transition` gains `path` and `item`, both
  `readonly … : string`. `path` is the path of the registered project.
- `src/craft.ts`: `launchCraft(launch: CraftLaunch): void` keeps its signature. It refuses a state
  directory that holds a status on its first line, then journals `path` and `item`.
- `src/session-host.ts`: gains the command
  `stopSession(claude: string, checkout: string, shortId: string): void`. Only a test calls it until
  Part 3.
- `test/craft.test.ts`: `describe('launchCraft')` has `launch`, whose `stateDir` is `<home>/run-a1`, a
  directory that does not exist yet.
- `test/journal.test.ts` and `test/session-host.test.ts`: their `launch` literals need the two fields.

Used as they are:

- src/state-dir.ts: `holdsStatus(stateDir): boolean`. It is false when the directory is absent.
- test/claude.ts: `stubClaude(root, mode, fullId)` gives the path of a fake `claude`; `calls(root)`
  gives its calls, each with `args`, `cwd` and `env`. In mode `ok` it answers any command, `stop`
  included, with exit 0. It writes the file `<root>/calls` at the first call.

### TDD steps

Test command: `npx vitest run test/craft.test.ts test/journal.test.ts test/session-host.test.ts`.

**RED 1 — a launch names its project and its item.**

```diff
diff --git a/test/craft.test.ts b/test/craft.test.ts
index ba30b79..b14c7f6 100644
--- a/test/craft.test.ts
+++ b/test/craft.test.ts
@@ -139,6 +139,8 @@ describe('craft', () => {
         expect(readJournal(join(home, 'journal'))).toEqual([
           {
             kind: 'launch',
+            path: launch.project.path,
+            item: ITEM,
             prompt,
             flags,
             approvals: settled.policy,
diff --git a/test/journal.test.ts b/test/journal.test.ts
index 0bc6807..571eeef 100644
--- a/test/journal.test.ts
+++ b/test/journal.test.ts
@@ -12,6 +12,8 @@ import {
 const FIRST_INSTANT = '2026-12-21T09:30:00.000Z';
 const CRAFT_LAUNCH: Transition = {
   kind: 'launch',
+  path: '/work/toy',
+  item: 'F-013',
   prompt: '/craft:run --policy push=always --policy integrate=never F-013',
   flags: ['--policy', 'push=always', '--policy', 'integrate=never'],
   approvals: { push: 'always', integrate: 'never' },
@@ -20,6 +22,8 @@ const CRAFT_LAUNCH: Transition = {
 const SECOND_INSTANT = '2026-12-21T09:31:05.250Z';
 const PLAIN_LAUNCH: Transition = {
   kind: 'launch',
+  path: '/work/other',
+  item: 'T-001',
   prompt: 'Brief: é 😀\n\nProtocol:\n\treport when done\u2028',
   flags: [],
   approvals: {},
@@ -27,7 +31,7 @@ const PLAIN_LAUNCH: Transition = {
 };
 const EARLIER_BYTES = 'earlier bytes\n';
 const CRAFT_LAUNCH_LINE =
-  '{"kind":"launch","prompt":"/craft:run --policy push=always --policy integrate=never F-013","flags":["--policy","push=always","--policy","integrate=never"],"approvals":{"push":"always","integrate":"never"},"stateDir":"/runs/run-a1B2c3","at":"2026-12-21T09:30:00.000Z"}\n';
+  '{"kind":"launch","path":"/work/toy","item":"F-013","prompt":"/craft:run --policy push=always --policy integrate=never F-013","flags":["--policy","push=always","--policy","integrate=never"],"approvals":{"push":"always","integrate":"never"},"stateDir":"/runs/run-a1B2c3","at":"2026-12-21T09:30:00.000Z"}\n';
 
 describe('journal', () => {
   let dir: string;
diff --git a/test/session-host.test.ts b/test/session-host.test.ts
index a589ac4..d992f64 100644
--- a/test/session-host.test.ts
+++ b/test/session-host.test.ts
@@ -40,6 +40,8 @@ const FAILED_LAUNCHES = [
 ];
 const LAUNCH: Transition = {
   kind: 'launch',
+  path: '/work/toy',
+  item: 'F-004',
   prompt: '/craft:run F-004',
   flags: [],
   approvals: {},
```

3 failed, 27 passed: the three `launchCraft` rows of `test/craft.test.ts`, since the `launch` event
holds neither `path` nor `item`. The other two files pass, since no code checks a literal at run time;
the type check refuses them until the GREEN.

**GREEN 1.** 30 passed.

```diff
diff --git a/src/craft.ts b/src/craft.ts
index 7c5e426..81f8884 100644
--- a/src/craft.ts
+++ b/src/craft.ts
@@ -37,6 +37,8 @@ export const launchCraft = (launch: CraftLaunch): void => {
   const prompt = [RUN_COMMAND, ...flags, item].join(WORD_SEPARATOR);
   appendEvent(journalPath(home), {
     kind: 'launch',
+    path: project.path,
+    item,
     prompt,
     flags,
     approvals: project.policy,
diff --git a/src/journal.ts b/src/journal.ts
index 0326938..b4afe72 100644
--- a/src/journal.ts
+++ b/src/journal.ts
@@ -4,6 +4,8 @@ import type { Status } from './status.ts';
 export type Transition =
   | {
       readonly kind: 'launch';
+      readonly path: string;
+      readonly item: string;
       readonly prompt: string;
       readonly flags: readonly string[];
       readonly approvals: Readonly<Record<string, string>>;
```

**RED 2 — a stale state directory is refused.**

```diff
diff --git a/test/craft.test.ts b/test/craft.test.ts
index b14c7f6..00cb1de 100644
--- a/test/craft.test.ts
+++ b/test/craft.test.ts
@@ -2,6 +2,7 @@ import {
   lstatSync,
   mkdirSync,
   mkdtempSync,
+  readdirSync,
   readFileSync,
   realpathSync,
   rmSync,
@@ -186,6 +187,21 @@ describe('craft', () => {
       ).toEqual(['launch']);
     });
 
+    it('Given a state directory that holds a status, When craft is launched, Then it throws, nothing is journaled and claude is not called', () => {
+      // Arrange
+      const sut = launchCraft;
+      const { stateDir } = launch;
+      mkdirSync(stateDir);
+      writeFileSync(join(stateDir, 'status'), 'BLOCKED build: tests are red\n');
+
+      // Act / Assert
+      expect(() => sut(launch)).toThrow(
+        `the state directory already holds a status: ${stateDir}`,
+      );
+      expect(readdirSync(home)).toEqual(['run-a1']);
+      expect(readdirSync(root)).not.toContain('calls');
+    });
+
     it('Given an environment with no state directory, When craft is launched, Then the environment of claude holds none', () => {
       // Arrange
       const sut = launchCraft;
```

1 failed: `expected [Function] to throw an error`. `launchCraft` launches in that directory.

**GREEN 2.** All pass.

```diff
diff --git a/src/craft.ts b/src/craft.ts
index 81f8884..8a2bfd7 100644
--- a/src/craft.ts
+++ b/src/craft.ts
@@ -5,6 +5,7 @@ import { readEvents } from './recorder.ts';
 import type { Project } from './registry.ts';
 import { launchSession } from './session-host.ts';
 import { sessionSettings } from './session-settings.ts';
+import { holdsStatus } from './state-dir.ts';
 
 export type CraftLaunch = {
   readonly claude: string;
@@ -33,6 +34,8 @@ const flagsOf = ({ policy, config }: Project): readonly string[] => [
 
 export const launchCraft = (launch: CraftLaunch): void => {
   const { claude, home, project, item, stateDir } = launch;
+  if (holdsStatus(stateDir))
+    throw new Error(`the state directory already holds a status: ${stateDir}`);
   const flags = flagsOf(project);
   const prompt = [RUN_COMMAND, ...flags, item].join(WORD_SEPARATOR);
   appendEvent(journalPath(home), {
```

**RED 3 — a session is stopped.**

```diff
diff --git a/test/session-host.test.ts b/test/session-host.test.ts
index d992f64..e8c9277 100644
--- a/test/session-host.test.ts
+++ b/test/session-host.test.ts
@@ -10,7 +10,11 @@ import { join } from 'node:path';
 import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
 import { appendEvent, readJournal, type Transition } from '../src/journal.ts';
 import type { Project } from '../src/registry.ts';
-import { type Launch, launchSession } from '../src/session-host.ts';
+import {
+  type Launch,
+  launchSession,
+  stopSession,
+} from '../src/session-host.ts';
 import { sessionSettings } from '../src/session-settings.ts';
 import { calls, stubClaude } from './claude.ts';
 
@@ -191,3 +195,31 @@ describe('launchSession', () => {
     );
   });
 });
+
+describe('stopSession', () => {
+  let root: string;
+  let checkout: string;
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
+  it('Given the short id of a session, When it is stopped, Then claude stops that session in the checkout', () => {
+    // Arrange
+    const sut = stopSession;
+
+    // Act
+    sut(stubClaude(root, 'ok', FULL_ID), checkout, SHORT_ID);
+
+    // Assert
+    expect(calls(root).map(({ args, cwd }) => ({ args, cwd }))).toEqual([
+      { args: ['stop', SHORT_ID], cwd: checkout },
+    ]);
+  });
+});
```

1 failed: `TypeError: sut is not a function`, since `src/session-host.ts` has no `stopSession`.

**GREEN 3.** All pass.

```diff
diff --git a/src/session-host.ts b/src/session-host.ts
index 985eb36..7a9e432 100644
--- a/src/session-host.ts
+++ b/src/session-host.ts
@@ -48,6 +48,14 @@ const fullIdOf = (launch: Launch, shortId: string): string => {
   return fullId;
 };
 
+export const stopSession = (
+  claude: string,
+  checkout: string,
+  shortId: string,
+): void => {
+  execFileSync(claude, ['stop', shortId], { cwd: checkout });
+};
+
 export const launchSession = (launch: Launch): void => {
   const journal = journalPath(launch.home);
   const name = [
```

**REFACTOR.** None.

### Gate

```
npm test
```

244 tests pass.

### Commit

`feat: name the item of a launch, refuse a stale state directory and stop a session`

## Part 3 — The loop

### Context

- `src/start.ts`: `start(run: Start): Promise<void>` keeps its signature. `Start` gains `gh: string`,
  and its `item` becomes `string | undefined`. The private `recordEnd` takes the whole `Start`, asks
  `gh`, journals the outcome and stops the session. `refuseUnfinished` becomes `refuseUndone`.
- `src/cli.ts`: `Invocation` gains `gh: string`. `start` with no argument gives `item: undefined`. The
  usage line becomes `craftory start [<item>]`.
- `craftory.ts`: the entry passes `gh: 'gh'`, as it passes `claude: 'claude'`.
- `test/start.test.ts`: one item at a time. `beforeEach` gets a remote, a clone and a backlog of one
  ticked item, so that the loop ends after each run.
- `test/loop.test.ts` (new): the end-to-end test of the loop, on real git repositories, a stub `claude`
  and a stub `gh`.
- `test/cli.test.ts`: the checkout becomes a clone of a remote for every test, so `publishBacklog` goes.
  `runEntry` gets the real `PATH` after the temporary directory: `git` is needed now, and the stubs
  still win.

Used as they are:

- src/vcs-host.ts (Part 1): `outcomeOf(gh, checkout, url): 'done' | 'awaiting-merge' | 'blocked'`.
- src/session-host.ts (Part 2): `stopSession(claude, checkout, shortId): void`.
- src/scope.ts: `standingOf(events, path, id): Standing`.
- src/scheduler.ts: `nextItem(scope, prompt?): string | undefined`,
  `recordElection(home, scope, election): void`, and `Scope`, which is `{ events, path, items }`.
- src/state-dir.ts: `readElection(stateDir): Election | undefined`; `Election` is
  `{ rationale, prompt }`.
- src/default-branch.ts: `fetchDefaultBranch(checkout)`, `readFromDefaultBranch(checkout, file)`.
  src/backlog.ts: `readItems(text)`.
- test/gh.ts (Part 1): `stubGh`, `breakGh`, `ghCalls`.
- test/git.ts: `createAuthor(root, branch)` makes `<root>/remote.git` and `<root>/author`, and gives the
  latter; `publish(author, file, text)` commits and pushes; it fails when the text does not change;
  `remoteIn(root)` gives the remote; `git(directory, ...args)` runs git.
- test/session.ts: `endTurn(launchArgs, fullId)` records the events of a session, and
  `writeStatus(launchArgs, content)` writes its `status`. `launchArgs` are those of its `--bg` call.
- test/claude.ts: `stubClaude(root, mode, fullId)` rewrites the same file at each call. The first eight
  characters of `fullId` are the short id. In mode `finished` the session ends at once with
  `FINISHED https://example.test/toy/pull/1`.

What the code must hold:

- `gh` is asked before the `status` is journaled. When it fails, nothing is journaled and the next
  `start` asks again.
- The session is stopped on every finished status, merged or not, after the outcome is journaled. A
  status that is not finished asks nothing of `gh` and stops nothing.
- A missed run gets its outcome under the `path` and `item` of its own `launch` event: the new `start`
  may be for another project.
- `start` fetches the default branch before each election, and reads the journal after the `done` event
  is in it. Without that event, a merged item whose line is not ticked is built forever.
- No ready item: `start` returns and prints nothing.

Do not add a limit, a retry, a message, a new event kind or a `catch`.

### TDD steps

Test command: `npx vitest run` and the test file the step edits. Between GREEN 1 and GREEN 3
`test/cli.test.ts` fails, since `src/cli.ts` does not pass `gh` yet.

**RED 1 — a finished run gets its outcome and its session is stopped.**

```diff
diff --git a/test/start.test.ts b/test/start.test.ts
index fb717f9..769e18b 100644
--- a/test/start.test.ts
+++ b/test/start.test.ts
@@ -14,16 +14,19 @@ import { readEvents } from '../src/recorder.ts';
 import { type Start, start } from '../src/start.ts';
 import { createStateDir } from '../src/state-dir.ts';
 import { calls, stubClaude } from './claude.ts';
+import { ghCalls, stubGh } from './gh.ts';
+import { createAuthor, git, publish, remoteIn } from './git.ts';
 import { endTurn, writeStatus } from './session.ts';
 
 const FULL_ID = '92888960-5d0c-4b7e-9f43-0c7a3f1f5b11';
+const SHORT_ID = '92888960';
 const URL = 'https://example.test/toy/pull/1';
 const POLL_MS = 1000;
 
 describe('start', () => {
   let root: string;
   let home: string;
-  let run: Start;
+  let run: Start & { readonly item: string };
 
   const journal = () => readJournal(join(home, 'journal'));
   const kinds = () => journal().map(({ kind }) => kind);
@@ -50,10 +53,20 @@ describe('start', () => {
     home = join(root, 'home');
     const checkout = join(root, 'checkout');
     mkdirSync(home);
-    mkdirSync(checkout);
+    publish(
+      createAuthor(root, 'main'),
+      'BACKLOG.md',
+      '- [x] **T-000** Ticked\n',
+    );
+    git(root, 'clone', remoteIn(root), checkout);
     vi.useFakeTimers({ toFake: ['Date', 'setTimeout'] });
     run = {
       claude: stubClaude(root, 'ok', FULL_ID),
+      gh: stubGh(
+        root,
+        { state: 'MERGED', url: `${URL}0` },
+        { state: 'MERGED', url: URL },
+      ),
       home,
       project: {
         name: 'toy',
@@ -102,6 +115,7 @@ describe('start', () => {
         kind: 'status',
         status: { kind: 'finished', url: URL },
       }),
+      expect.objectContaining({ kind: 'done', item: 'T-001' }),
       expect.objectContaining({ kind: 'run', runId: 'reverse-text' }),
     ]);
   });
@@ -146,7 +160,14 @@ describe('start', () => {
     await ended;
 
     // Assert
-    expect(kinds()).toEqual(['launch', 'session', 'accept', 'status', 'run']);
+    expect(kinds()).toEqual([
+      'launch',
+      'session',
+      'accept',
+      'status',
+      'done',
+      'run',
+    ]);
   });
 
   it('Given an item accepted while another builds, When it is started, Then it throws and nothing starts', async () => {
@@ -217,10 +238,12 @@ describe('start', () => {
   describe('a run nobody waits for', () => {
     let next: Start;
     let missedArgs: readonly string[];
+    let earlier: number;
 
     beforeEach(async () => {
       stubClaude(root, 'finished', FULL_ID);
       await start({ ...run, item: 'T-000' });
+      earlier = journal().length;
       stubClaude(root, 'ok', FULL_ID);
       const stateDir = createStateDir(join(root, 'home-runs'));
       launchCraft({ ...run, stateDir });
@@ -233,14 +256,16 @@ describe('start', () => {
       {
         content: `FINISHED ${URL}0\n`,
         status: { kind: 'finished', url: `${URL}0` },
+        outcomes: [{ kind: 'done', item: 'T-001' }],
       },
       {
         content: 'BLOCKED build: tests are red\n',
         status: { kind: 'blocked', phase: 'build', reason: 'tests are red' },
+        outcomes: [],
       },
     ])(
       'Given its status is $content, When another item is started, Then that end is journaled and the item is launched',
-      async ({ content, status }) => {
+      async ({ content, status, outcomes }) => {
         // Arrange
         const sut = start;
         writeStatus(missedArgs, content);
@@ -249,14 +274,16 @@ describe('start', () => {
         await sut(next);
 
         // Assert
-        expect(journal().slice(-8)).toEqual([
+        expect(journal().slice(earlier)).toEqual([
           expect.objectContaining({ kind: 'launch' }),
           expect.objectContaining({ kind: 'session', name: 'toy-T-001-2' }),
           expect.objectContaining({ kind: 'status', status }),
+          ...outcomes.map((outcome) => expect.objectContaining(outcome)),
           expect.objectContaining({ kind: 'run', runId: 'reverse-text' }),
           expect.objectContaining({ kind: 'launch' }),
           expect.objectContaining({ kind: 'session', name: 'toy-T-002-3' }),
           expect.objectContaining({ kind: 'status' }),
+          expect.objectContaining({ kind: 'done', item: 'T-002' }),
           expect.objectContaining({ kind: 'run' }),
         ]);
       },
@@ -274,7 +301,7 @@ describe('start', () => {
       expect(runs()).toHaveLength(2);
     });
 
-    it('Given its events are gone, When another item is started twice, Then the first throws after the status is journaled and the second launches', async () => {
+    it('Given its events are gone, When another item is started twice, Then the first throws after the outcome is journaled and the second launches', async () => {
       // Arrange
       const sut = start;
       writeStatus(missedArgs, `FINISHED ${URL}\n`);
@@ -282,13 +309,43 @@ describe('start', () => {
 
       // Act / Assert
       await expect(sut(next)).rejects.toThrow('ENOENT');
-      expect(kinds().at(-1)).toBe('status');
+      expect(kinds().at(-1)).toBe('done');
       expect(sessions()).toHaveLength(2);
       await sut(next);
       expect(sessions()).toHaveLength(3);
     });
   });
 
+  it('Given a run of another project nobody waited for, When an item is started, Then the outcome of each is journaled, asked and its session stopped in its own project', async () => {
+    // Arrange
+    const sut = start;
+    const project = {
+      ...run.project,
+      name: 'other',
+      path: join(root, 'other'),
+    };
+    mkdirSync(project.path);
+    launchCraft({ ...run, project, stateDir: createStateDir(root) });
+    endTurn(launchArgs(), FULL_ID);
+    writeStatus(launchArgs(), `FINISHED ${URL}\n`);
+    stubClaude(root, 'finished', FULL_ID);
+
+    // Act
+    await sut({ ...run, item: 'T-002' });
+
+    // Assert
+    const paths = [project.path, run.project.path];
+    const [missed, built] = journal().filter(({ kind }) => kind === 'done');
+    expect(missed).toMatchObject({ path: project.path, item: 'T-001' });
+    expect(built).toMatchObject({ path: run.project.path, item: 'T-002' });
+    expect(ghCalls(root).map((call) => call.split(' ')[0])).toEqual(paths);
+    expect(
+      calls(root)
+        .filter(({ args }) => args[0] === 'stop')
+        .map(({ args, cwd }) => ({ args, cwd })),
+    ).toEqual(paths.map((cwd) => ({ args: ['stop', SHORT_ID], cwd })));
+  });
+
   it('Given a launch that was refused, When the item is started again, Then it is launched', async () => {
     // Arrange
     const sut = start;
@@ -301,7 +358,14 @@ describe('start', () => {
     await sut({ ...run, claude: stubClaude(root, 'finished', FULL_ID) });
 
     // Assert
-    expect(kinds()).toEqual(['launch', 'launch', 'session', 'status', 'run']);
+    expect(kinds()).toEqual([
+      'launch',
+      'launch',
+      'session',
+      'status',
+      'done',
+      'run',
+    ]);
   });
 
   it.each([
@@ -339,6 +403,7 @@ describe('start', () => {
         expect.objectContaining({ kind: 'status', status }),
       );
       expect(kinds().at(-1)).toBe('run');
+      expect(calls(root)).toHaveLength(2);
     },
   );
 });
```

7 failed, 11 passed. Six wait for a `done` event that `start` does not journal, for one
`expected 'status' to be 'done'`. The seventh, the run of another project, finds no `done` event at all:
`expected undefined to match object`.

**GUARD — `expect(calls(root)).toHaveLength(2)` in the test "Given a run that ends with $content".** It
passes already: `start` never stops a session. It keeps a run that did not finish from being stopped.

**GREEN 1.** 18 passed.

```diff
diff --git a/src/start.ts b/src/start.ts
index 9a0d073..0d76ca5 100644
--- a/src/start.ts
+++ b/src/start.ts
@@ -3,11 +3,14 @@ import { launchCraft, recordRunId } from './craft.ts';
 import { journalPath, runsPath } from './home.ts';
 import { appendEvent, readJournalSoFar } from './journal.ts';
 import type { Project } from './registry.ts';
+import { stopSession } from './session-host.ts';
 import { createStateDir, holdsStatus, readStatus } from './state-dir.ts';
-import { parseStatus } from './status.ts';
+import { parseStatus, type Status } from './status.ts';
+import { type Outcome, outcomeOf } from './vcs-host.ts';
 
 export type Start = {
   readonly claude: string;
+  readonly gh: string;
   readonly home: string;
   readonly project: Project;
   readonly item: string;
@@ -15,10 +18,15 @@ export type Start = {
 
 type OpenRun = {
   readonly name: string;
+  readonly shortId: string;
   readonly fullId: string;
+  readonly path: string;
+  readonly item: string;
   readonly stateDir: string;
 };
 
+type End = { readonly status: Status; readonly outcome: Outcome | undefined };
+
 const POLL_INTERVAL_MS = 1000;
 
 const nextPoll = (): Promise<void> =>
@@ -31,17 +39,29 @@ const openRun = (home: string): OpenRun | undefined => {
   );
   const launch = events.findLast((event) => event.kind === 'launch');
   if (last?.kind !== 'session' || launch === undefined) return undefined;
-  return { ...last, stateDir: launch.stateDir };
+  return { ...last, ...launch };
 };
 
-const recordEnd = (home: string): void => {
-  const run = openRun(home);
-  if (run === undefined) return;
-  const { name, fullId, stateDir } = run;
+const endOf = (gh: string, { name, path, stateDir }: OpenRun): End => {
   if (!holdsStatus(stateDir))
     throw new Error(`an item is building: ${name}, no status in ${stateDir}`);
   const status = parseStatus(readStatus(stateDir));
-  appendEvent(journalPath(home), { kind: 'status', status });
+  const outcome =
+    status.kind === 'finished' ? outcomeOf(gh, path, status.url) : undefined;
+  return { status, outcome };
+};
+
+const recordEnd = ({ claude, gh, home }: Start): void => {
+  const run = openRun(home);
+  if (run === undefined) return;
+  const { path, item, shortId, fullId } = run;
+  const { status, outcome } = endOf(gh, run);
+  const journal = journalPath(home);
+  appendEvent(journal, { kind: 'status', status });
+  if (outcome !== undefined) {
+    appendEvent(journal, { kind: outcome, path, item });
+    stopSession(claude, path, shortId);
+  }
   recordRunId(home, fullId);
 };
 
@@ -62,10 +82,10 @@ const refuseUnfinished = (content: string): void => {
 
 export const start = async (run: Start): Promise<void> => {
   const { home } = run;
-  recordEnd(home);
+  recordEnd(run);
   const stateDir = newStateDir(home);
   launchCraft({ ...run, stateDir });
   await statusWritten(stateDir);
-  recordEnd(home);
+  recordEnd(run);
   refuseUnfinished(readStatus(stateDir));
 };
```

**RED 2 — the loop.** New file `test/loop.test.ts`:

```ts
import {
  mkdirSync,
  mkdtempSync,
  readdirSync,
  realpathSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { appendEvent, readJournal } from '../src/journal.ts';
import { type Start, start } from '../src/start.ts';
import { calls, stubClaude } from './claude.ts';
import { breakGh, stubGh } from './gh.ts';
import { createAuthor, git, publish, remoteIn } from './git.ts';
import { endTurn, writeStatus } from './session.ts';

const POLL_MS = 1000;
const ITEMS = [
  { id: 'T-001', deps: 'none' },
  { id: 'T-002', deps: 'none' },
  { id: 'T-003', deps: 'T-001' },
];
const FINISHED_KINDS = ['launch', 'session', 'status', 'done', 'run'];

const shortIdOf = (session: number): string => `aaaaaaa${session}`;
const fullIdOf = (session: number): string =>
  `${shortIdOf(session)}-5d0c-4b7e-9f43-0c7a3f1f5b11`;
const pullRequest = (session: number): string =>
  `https://example.test/toy/pull/${session}`;
const backlogWith = (...ticked: readonly string[]): string =>
  ITEMS.map(
    ({ id, deps }) =>
      `- [${ticked.includes(id) ? 'x' : ' '}] **${id}** Item\n  - deps: ${deps}\n`,
  ).join('');

describe('the loop', () => {
  let root: string;
  let home: string;
  let author: string;
  let run: Start;

  const journal = () => readJournal(join(home, 'journal'));
  const kinds = () => journal().map(({ kind }) => kind);
  const callsOf = (command: string) =>
    calls(root).filter(({ args }) => args[0] === command);
  const launchArgs = (session: number) =>
    callsOf('--bg')[session - 1]?.args ?? [];
  const prompts = () => callsOf('--bg').map(({ args }) => args.at(-1));
  const stateDirs = () =>
    journal().flatMap((event) =>
      event.kind === 'launch' ? [event.stateDir] : [],
    );
  const answerAs = (session: number) =>
    stubClaude(root, 'ok', fullIdOf(session));
  const publishTicked = (...ticked: readonly string[]) =>
    publish(author, 'BACKLOG.md', backlogWith(...ticked));

  const endSession = async (
    session: number,
    content: string,
  ): Promise<void> => {
    endTurn(launchArgs(session), fullIdOf(session));
    answerAs(session + 1);
    writeStatus(launchArgs(session), content);
    await vi.advanceTimersByTimeAsync(POLL_MS);
  };
  const finish = (session: number, state: string): Promise<void> => {
    stubGh(root, { state, url: pullRequest(session) });
    return endSession(session, `FINISHED ${pullRequest(session)}\n`);
  };

  beforeEach(() => {
    root = realpathSync(mkdtempSync(join(tmpdir(), 'craftory-test-')));
    home = join(root, 'home');
    mkdirSync(home);
    author = createAuthor(root, 'main');
    publishTicked();
    const path = join(root, 'toy');
    git(root, 'clone', remoteIn(root), path);
    vi.useFakeTimers({ toFake: ['Date', 'setTimeout'] });
    run = {
      claude: answerAs(1),
      gh: stubGh(root),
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
    for (const { id } of ITEMS)
      appendEvent(join(home, 'journal'), { kind: 'accept', path, item: id });
  });

  afterEach(() => {
    vi.useRealTimers();
    rmSync(root, { recursive: true, force: true });
  });

  it('Given three accepted items and a first run that elects the third, When each pull request is merged, Then each item is built once in a session of its own, the elected one second', async () => {
    // Arrange
    const sut = start;

    // Act
    const ended = sut(run);
    const [stateDir = ''] = stateDirs();
    writeFileSync(join(stateDir, 'next.md'), 'It is unblocked.\n');
    writeFileSync(join(stateDir, 'next.prompt'), '/craft:run T-003\n');
    publishTicked('T-001');
    await finish(1, 'MERGED');
    publishTicked('T-001', 'T-003');
    await finish(2, 'MERGED');
    publishTicked('T-001', 'T-002', 'T-003');
    await finish(3, 'MERGED');
    await ended;

    // Assert
    expect(prompts()).toEqual([
      '/craft:run T-001',
      '/craft:run T-003',
      '/craft:run T-002',
    ]);
    expect(new Set(stateDirs()).size).toBe(3);
    expect(kinds()).toEqual([
      ...ITEMS.map(() => 'accept'),
      ...FINISHED_KINDS,
      'election',
      ...FINISHED_KINDS,
      ...FINISHED_KINDS,
    ]);
    expect(journal()).toContainEqual(
      expect.objectContaining({ kind: 'election', item: 'T-003' }),
    );
    expect(calls(root).map(({ args }) => args[0])).toEqual(
      ITEMS.flatMap(() => ['--bg', 'agents', 'stop']),
    );
    expect(callsOf('stop').map(({ args, cwd }) => ({ args, cwd }))).toEqual(
      [1, 2, 3].map((session) => ({
        args: ['stop', shortIdOf(session)],
        cwd: run.project.path,
      })),
    );
  });

  it.each([
    { state: 'OPEN', url: pullRequest(1), standing: 'awaiting-merge' },
    { state: 'CLOSED', url: pullRequest(1), standing: 'blocked' },
    {
      state: 'MERGED',
      url: 'https://example.test/other/pull/1',
      standing: 'blocked',
    },
  ])(
    'Given a pull request of the project that is $state, When the run finishes with $url, Then start throws that the item is $standing and the next start builds another item',
    async ({ state, url, standing }) => {
      // Arrange
      const sut = start;
      stubGh(root, { state, url: pullRequest(1) });

      // Act
      const refusal = expect(sut(run)).rejects.toThrow(
        `T-001 is ${standing}: FINISHED ${url}`,
      );
      await endSession(1, `FINISHED ${url}\n`);
      await refusal;
      const next = expect(sut(run)).rejects.toThrow('T-002 is awaiting-merge');
      await finish(2, 'OPEN');
      await next;

      // Assert
      expect(prompts()).toEqual(['/craft:run T-001', '/craft:run T-002']);
      expect(kinds()).toContain(standing);
      expect(kinds()).not.toContain('done');
      expect(callsOf('stop')).toHaveLength(2);
    },
  );

  it.each([
    { item: undefined, built: ['/craft:run T-001', '/craft:run T-002'] },
    { item: 'T-002', built: ['/craft:run T-002', '/craft:run T-001'] },
  ])(
    'Given the first item asked is $item and no line is ticked, When each pull request is merged, Then $built are built once and the dependent item waits',
    async ({ item, built }) => {
      // Arrange
      const sut = start;

      // Act
      const ended = sut({ ...run, item });
      await finish(1, 'MERGED');
      await finish(2, 'MERGED');
      await ended;

      // Assert
      expect(prompts()).toEqual(built);
    },
  );

  it('Given gh cannot be asked, When the run finishes, Then start throws and journals nothing, and the next start journals the outcome before it builds another item', async () => {
    // Arrange
    const sut = start;
    breakGh(root);

    // Act
    const refusal = expect(sut(run)).rejects.toThrow('Command failed');
    await endSession(1, `FINISHED ${pullRequest(1)}\n`);
    await refusal;
    const kindsBefore = kinds();
    stubGh(root, { state: 'OPEN', url: pullRequest(1) });
    const next = expect(sut(run)).rejects.toThrow('T-002 is awaiting-merge');
    const kindsAfter = kinds();
    await finish(2, 'OPEN');
    await next;

    // Assert
    expect(kindsBefore.at(-1)).toBe('session');
    expect(kindsAfter.slice(kindsBefore.length)).toEqual([
      'status',
      'awaiting-merge',
      'run',
      'launch',
      'session',
    ]);
    expect(prompts()).toEqual(['/craft:run T-001', '/craft:run T-002']);
  });

  it('Given a run that did not finish, When start is asked for no item again, Then its item is still open and is launched', async () => {
    // Arrange
    const sut = start;

    // Act
    const refusal = expect(sut(run)).rejects.toThrow('the run did not finish');
    await endSession(1, 'BLOCKED build: tests are red\n');
    await refusal;
    const next = expect(sut(run)).rejects.toThrow('T-001 is awaiting-merge');
    await finish(2, 'OPEN');
    await next;

    // Assert
    expect(prompts()).toEqual(['/craft:run T-001', '/craft:run T-001']);
  });

  it('Given every item is ticked, When start is asked for no item, Then it ends and launches nothing', async () => {
    // Arrange
    const sut = start;
    publishTicked('T-001', 'T-002', 'T-003');

    // Act
    await sut(run);

    // Assert
    expect(readdirSync(root)).not.toContain('calls');
  });
});
```

9 failed. `start` launches with no item, `/craft:run ` and nothing after it, and returns after one
session:

- three items, and the two rows with no line ticked: `Unexpected end of JSON input`, since there is no
  second launch whose settings the test can read;
- the three rows that are not merged, the `gh` that fails, and the run that did not finish:
  `promise resolved "undefined" instead of rejecting`. vitest also reports them as unhandled errors;
- every item ticked: `Test timed out in 5000ms`, since it launches a session and waits for its status.

**GREEN 2.** `test/loop.test.ts` and `test/start.test.ts`: 27 passed.

```diff
diff --git a/src/start.ts b/src/start.ts
index 0d76ca5..968096c 100644
--- a/src/start.ts
+++ b/src/start.ts
@@ -1,10 +1,20 @@
 import { mkdirSync } from 'node:fs';
+import { readItems } from './backlog.ts';
 import { launchCraft, recordRunId } from './craft.ts';
+import { fetchDefaultBranch, readFromDefaultBranch } from './default-branch.ts';
 import { journalPath, runsPath } from './home.ts';
 import { appendEvent, readJournalSoFar } from './journal.ts';
 import type { Project } from './registry.ts';
+import { nextItem, recordElection, type Scope } from './scheduler.ts';
+import { standingOf } from './scope.ts';
 import { stopSession } from './session-host.ts';
-import { createStateDir, holdsStatus, readStatus } from './state-dir.ts';
+import {
+  createStateDir,
+  type Election,
+  holdsStatus,
+  readElection,
+  readStatus,
+} from './state-dir.ts';
 import { parseStatus, type Status } from './status.ts';
 import { type Outcome, outcomeOf } from './vcs-host.ts';
 
@@ -13,7 +23,7 @@ export type Start = {
   readonly gh: string;
   readonly home: string;
   readonly project: Project;
-  readonly item: string;
+  readonly item: string | undefined;
 };
 
 type OpenRun = {
@@ -75,17 +85,49 @@ const statusWritten = async (stateDir: string): Promise<void> => {
   while (!holdsStatus(stateDir)) await nextPoll();
 };
 
-const refuseUnfinished = (content: string): void => {
+const refuseUndone = (
+  { home, project }: Start,
+  item: string,
+  content: string,
+): void => {
   if (parseStatus(content).kind !== 'finished')
     throw new Error(`the run did not finish: ${content}`);
+  const events = readJournalSoFar(journalPath(home));
+  const standing = standingOf(events, project.path, item);
+  if (standing !== 'done')
+    throw new Error(`${item} is ${standing}: ${content}`);
 };
 
-export const start = async (run: Start): Promise<void> => {
-  const { home } = run;
-  recordEnd(run);
-  const stateDir = newStateDir(home);
-  launchCraft({ ...run, stateDir });
+const freshScope = ({ home, project }: Start): Scope => {
+  const { path, backlog } = project;
+  fetchDefaultBranch(path);
+  const items = readItems(readFromDefaultBranch(path, backlog));
+  return { events: readJournalSoFar(journalPath(home)), path, items };
+};
+
+const elect = (run: Start, election?: Election): string | undefined => {
+  const scope = freshScope(run);
+  if (election !== undefined) recordElection(run.home, scope, election);
+  return nextItem(scope, election?.prompt);
+};
+
+const build = async (
+  run: Start,
+  item: string,
+  stateDir: string,
+): Promise<void> => {
+  launchCraft({ ...run, item, stateDir });
   await statusWritten(stateDir);
   recordEnd(run);
-  refuseUnfinished(readStatus(stateDir));
+  refuseUndone(run, item, readStatus(stateDir));
+};
+
+export const start = async (run: Start): Promise<void> => {
+  recordEnd(run);
+  let item = run.item ?? elect(run);
+  while (item !== undefined) {
+    const stateDir = newStateDir(run.home);
+    await build(run, item, stateDir);
+    item = elect(run, readElection(stateDir));
+  }
 };
```

**RED 3 — `craftory start` with no item.**

```diff
diff --git a/test/cli.test.ts b/test/cli.test.ts
index 425e24b..61768e0 100644
--- a/test/cli.test.ts
+++ b/test/cli.test.ts
@@ -1,6 +1,5 @@
 import { execFileSync } from 'node:child_process';
 import {
-  mkdirSync,
   mkdtempSync,
   readdirSync,
   realpathSync,
@@ -14,11 +13,13 @@ import { craftory } from '../src/cli.ts';
 import { readJournal } from '../src/journal.ts';
 import { readProjects } from '../src/registry.ts';
 import { calls, stubClaude } from './claude.ts';
+import { stubGh } from './gh.ts';
 import { createAuthor, git, publish, remoteIn } from './git.ts';
 
 const ENTRY = join(import.meta.dirname, '..', 'craftory.ts');
 const ENTRY_TIMEOUT_MS = 4000;
 const FULL_ID = '92888960-5d0c-4b7e-9f43-0c7a3f1f5b11';
+const MERGED = { state: 'MERGED', url: 'https://example.test/toy/pull/1' };
 const DECLARATION = [
   '.claude/workflow.md',
   '---',
@@ -32,6 +33,7 @@ describe('craftory', () => {
   let root: string;
   let home: string;
   let checkout: string;
+  let author: string;
   let print: ReturnType<typeof vi.spyOn>;
 
   const invoke = (...args: readonly string[]): Promise<void> =>
@@ -39,6 +41,7 @@ describe('craftory', () => {
       args,
       claude: stubClaude(root, 'finished', FULL_ID),
       directory: checkout,
+      gh: stubGh(root, MERGED),
       userHome: root,
     });
 
@@ -46,7 +49,7 @@ describe('craftory', () => {
     execFileSync(process.execPath, [ENTRY, ...args], {
       cwd: checkout,
       encoding: 'utf8',
-      env: { HOME: root, PATH: root },
+      env: { HOME: root, PATH: `${root}:${process.env.PATH}` },
       timeout: ENTRY_TIMEOUT_MS,
     });
 
@@ -54,7 +57,9 @@ describe('craftory', () => {
     root = realpathSync(mkdtempSync(join(tmpdir(), 'craftory-test-')));
     home = join(root, '.craftory');
     checkout = join(root, 'toy');
-    mkdirSync(checkout);
+    author = createAuthor(root, 'main');
+    publish(author, 'BACKLOG.md', '- [x] **T-000** Ticked\n');
+    git(root, 'clone', remoteIn(root), checkout);
     print = vi.spyOn(console, 'log').mockReturnValue(undefined);
   });
 
@@ -156,6 +161,24 @@ describe('craftory', () => {
       expect(calls(root)[0]?.args).toContain('cheap-T-001-1');
     });
 
+    it('Given a second item is accepted, When start is given no item, Then craft is launched on that item', async () => {
+      // Arrange
+      const sut = invoke;
+      publish(
+        author,
+        'BACKLOG.md',
+        '- [ ] **T-001** In no order\n- [ ] **T-002** Accepted\n',
+      );
+      await sut('init');
+      await sut('accept', 'T-002');
+
+      // Act
+      await sut('start');
+
+      // Assert
+      expect(calls(root)[0]?.args.at(-1)).toBe('/craft:run T-002');
+    });
+
     it('Given only the parent directory is registered, When an item is started, Then it throws and names the directory', async () => {
       // Arrange
       const sut = invoke;
@@ -202,16 +225,11 @@ describe('craftory', () => {
   });
 
   describe('backlog lint', () => {
-    const publishBacklog = (file: string, text: string): void => {
-      publish(createAuthor(root, 'main'), file, text);
-      git(checkout, 'init');
-      git(checkout, 'remote', 'add', 'origin', remoteIn(root));
-    };
-
     it('Given a faulty backlog on the remote and a sound one in the checkout, When it is linted, Then each faulty line is printed and it throws', async () => {
       // Arrange
       const sut = invoke;
-      publishBacklog(
+      publish(
+        author,
         'TODO.md',
         '- [ ] No id\n- [ ] **F-1** One\n  - size: XL\n',
       );
@@ -232,7 +250,7 @@ describe('craftory', () => {
     it('Given a sound backlog on the remote, When it is linted, Then nothing is printed', async () => {
       // Arrange
       const sut = invoke;
-      publishBacklog('BACKLOG.md', '- [ ] **F-1** One\n');
+      publish(author, 'BACKLOG.md', '- [ ] **F-1** One\n');
       await sut('init');
       print.mockClear();
 
@@ -247,7 +265,6 @@ describe('craftory', () => {
   it.each([
     [[]],
     [['begin', 'T-001']],
-    [['start']],
     [['start', 'toy', 'T-001']],
     [['accept']],
     [['accept', 'T-001', 'T-002']],
@@ -264,7 +281,7 @@ describe('craftory', () => {
 
       // Act / Assert
       await expect(sut(...args)).rejects.toThrow(
-        /^usage: craftory init [\s\S]+\n {7}craftory accept <item>\n {7}craftory park <item>\n {7}craftory backlog lint$/,
+        /^usage: craftory init [\s\S]+\n {7}craftory start \[<item>\]\n {7}craftory accept <item>\n {7}craftory park <item>\n {7}craftory backlog lint$/,
       );
     },
   );
@@ -273,6 +290,7 @@ describe('craftory', () => {
     // Arrange
     const sut = runEntry;
     stubClaude(root, 'finished', FULL_ID);
+    stubGh(root, MERGED);
 
     // Act
     const printed = sut('init');
@@ -284,6 +302,7 @@ describe('craftory', () => {
       'launch',
       'session',
       'status',
+      'done',
       'run',
     ]);
   });
```

14 failed, 12 passed:

- the ten usage rows: the usage still says `craftory start <item>`;
- `start` with no item: it throws the usage;
- the two `start` with an item and the shell entry: `The "file" argument must be of type string.
  Received undefined`, since `src/cli.ts` passes no `gh`.

**GREEN 3.** 26 passed.

```diff
diff --git a/craftory.ts b/craftory.ts
index 96366e5..a63cdae 100755
--- a/craftory.ts
+++ b/craftory.ts
@@ -8,5 +8,6 @@ await craftory({
   args: process.argv.slice(FIRST_ARGUMENT),
   claude: 'claude',
   directory: process.cwd(),
+  gh: 'gh',
   userHome: homedir(),
 });
diff --git a/src/cli.ts b/src/cli.ts
index c4c4032..26af882 100644
--- a/src/cli.ts
+++ b/src/cli.ts
@@ -12,6 +12,7 @@ export type Invocation = {
   readonly args: readonly string[];
   readonly claude: string;
   readonly directory: string;
+  readonly gh: string;
   readonly userHome: string;
 };
 
@@ -23,7 +24,7 @@ const USAGE = [
   'usage: craftory init [--name <name>] [--path <dir>] [--backlog <file>] [--prd <file>]',
   '                     [--engine <engine>] [--config <name>] [--channel <channel>]',
   '                     [--policy <action>=<verdict>]...',
-  '       craftory start <item>',
+  '       craftory start [<item>]',
   '       craftory accept <item>',
   '       craftory park <item>',
   '       craftory backlog lint',
@@ -91,13 +92,14 @@ const lintBacklog = ({ path, backlog }: Project): void => {
 };
 
 export const craftory = async (invocation: Invocation): Promise<void> => {
-  const { claude, directory, userHome } = invocation;
+  const { claude, directory, gh, userHome } = invocation;
   const home = join(userHome, HOME_DIRECTORY);
   const [command, ...args] = invocation.args;
   if (command === 'init') return runInit(home, projectFrom(args, directory));
   if (command === 'start') {
-    const item = itemFrom(args);
-    return start({ claude, home, project: projectAt(home, directory), item });
+    const item = args.length === 0 ? undefined : itemFrom(args);
+    const project = projectAt(home, directory);
+    return start({ claude, gh, home, project, item });
   }
   if (command === 'accept' || command === 'park') {
     const item = itemFrom(args);
```

**REFACTOR.** None.

### Gate

```
npm test
npx stryker run --mutate src/start.ts,src/cli.ts,src/vcs-host.ts,src/scope.ts,src/craft.ts,src/session-host.ts
```

254 tests pass. The mutation run takes about four minutes: give it a long timeout.

Six mutants are not killed. They are equivalent or older than this work; add no test for them:

- `encoding: 'utf8'` → `""` in `src/vcs-host.ts` and `src/session-host.ts`: a Buffer parses to the same
  value. The type check needs the string;
- two lines of the `init` usage in `src/cli.ts`, `?? ''` in `src/craft.ts`, and
  `launch === undefined` in `src/start.ts`: code this plan does not change.

### Commit

`feat: build the next item after a merged pull request`

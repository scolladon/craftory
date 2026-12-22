# Plan — awaiting-merge-watch-pr

> Source: design doc `docs/design/awaiting-merge-watch-pr.md` · Rulings `R-103 to R-109`
> The plan is the implementation script AND the knowledge handoff. Part agents start
> with zero context: whatever a part block omits is paid later as agent rediscovery.
> `plan-lint.sh` enforces the schema below — the plan phase cannot close without it.

Two parts, one after the other, in one working tree. Three files are in both: together the parts would
be eight files, and Part 1 is a whole behaviour by itself.

```
Part 1  BLOCKED integrate: not merged <x> ──► gh ──► done | awaiting-merge + url | blocked, stop   R1, R3
        an open pull request still ends start with exit 1
Part 2  awaiting-merge ──► one line ──► gh ──► 60 s ──► gh … ──► done: elect | blocked: exit 1     R2, R4 to R6
```

Every block below was applied step by step in a throwaway copy. Each RED reason and each test count is
the one observed. Mutation of the changed code, at the end of Part 2: no survivor.

Rules, for every part:

- Do the steps in order. Run the test command at each RED and see the stated failure before the GREEN.
- Copy the code as written. A `diff` block is against the tree as the previous step left it. `git apply`
  takes it as it is.
- At a RED the type check can fail too. The gate runs only at the end of the part.
- No backlog, ruling or probe number as a reference in code, comments or test titles. Ids as fixture
  data are fine.
- No suppression comment. Tests are Given/When/Then, Arrange/Act/Assert, `sut`.
- Do not run `craftory.ts` by hand: it would use your real home and launch a paid session. Do not call
  the real `gh` or `claude`.
- In git commands, write literal paths, never shell variables, and no quoted word that holds brackets: a
  hook refuses them. Give `--no-ext-diff` to `git diff` and `git show`. Stage the files of the part by
  name. The commit is one line, with no body and no trailer.
- The package is private, with no barrel, no API report and no README. Every new export is internal.
- Do not edit the test helpers (test/gh.ts, test/claude.ts, test/claude-stub.ts, test/git.ts,
  test/session.ts), BACKLOG.md or the docs.

Where the plan settles a point of the design:

| Point | In the design | Here |
|---|---|---|
| First look of the watch | The code looks, then pauses. The test strategy says no call to `gh` before 60 s | The code stays. A resumed `start` looks at once. After a run that just ended, `gh` is asked twice in a row, once by `recordEnd` and once by the watch; then not before 60 s. To save that one call needs a branch |
| End of the watch | `awaitedIn(run)?.url === merge.url`, always with the first event read | The loop reads the awaited event again at each turn and stops when there is none. Comparing urls could write the outcome of a stale item when another one awaits the same url |
| `url` on the event | "`recordEnd` writes the url on the event" | It is also on a `done` or a `blocked` that `recordEnd` writes at once. Nothing reads it there. To drop it needs a branch |

## Part 1 — A run that ends as not merged gets the outcome of its pull request

### Context

- `src/status.ts`: new query `deliveryOf(status: Status): string | undefined`. It uses the private
  `splitOnce(text, separator)`, which gives `[text, '']` when the separator is absent. `parseStatus` does
  not change.
- `src/journal.ts`: in the union `Transition`, `awaiting-merge` leaves the shared member and gets its own,
  with a `url`.
- `src/start.ts`: `endOf(gh, run): End`, `recordEnd(run): void` and `refuseUndone(run, item, content)`
  use `deliveryOf`. In `End`, `outcome` becomes `delivery`.
- `test/status.test.ts`: a new `describe` at the end.
- `test/loop.test.ts`: `finish(session, state)` lists one pull request in that state and ends the session
  with `FINISHED <its url>`; `endSession(session, content)` ends it with any status;
  `callsOf('stop')` gives the calls to `claude stop`.
- `test/scope.test.ts`: the helper `order` makes an event. It needs a `url`, for the type only.

What the code must hold:

- The text after `not merged` is written by a session and can be a branch. It is never given to `gh`:
  `outcomeOf(gh, checkout, url)` in src/vcs-host.ts compares it with the listed urls, and gives `blocked`
  when none is equal.
- `gh` is asked before the `status` is journaled. When it fails, nothing is journaled.
- Every other `BLOCKED` stays as it is: the `status` alone, no stop, `the run did not finish: …`.

### TDD steps

Test command: `npx vitest run` and the test file the step edits.

**RED 1 — what a status claims to deliver.** The 7 new tests fail with `sut is not a function`:
`deliveryOf` does not exist.

```diff
diff --git a/test/status.test.ts b/test/status.test.ts
--- a/test/status.test.ts
+++ b/test/status.test.ts
@@ -1,4 +1,4 @@
 import { describe, expect, it } from 'vitest';
-import { parseStatus } from '../src/status.ts';
+import { deliveryOf, parseStatus } from '../src/status.ts';
 
 const LONG_REASON = '😀'.repeat(241);
@@ -151,2 +151,32 @@ describe('parseStatus', () => {
   );
 });
+
+describe('deliveryOf', () => {
+  it.each([
+    { content: 'FINISHED https://x.test/a\n', delivery: 'https://x.test/a' },
+    {
+      content: 'BLOCKED integrate: not merged https://x.test/a\n',
+      delivery: 'https://x.test/a',
+    },
+    { content: 'BLOCKED integrate: not merged feat/x\n', delivery: 'feat/x' },
+    { content: 'BLOCKED build: not merged feat/x\n', delivery: undefined },
+    { content: 'BLOCKED integrate: tests are red\n', delivery: undefined },
+    {
+      content: 'BLOCKED integrate: still not merged feat/x\n',
+      delivery: undefined,
+    },
+    { content: 'YIELDED r-1 integrate\n', delivery: undefined },
+  ])(
+    'Given a status read from $content, When its delivery is asked, Then it is $delivery',
+    ({ content, delivery }) => {
+      // Arrange
+      const sut = deliveryOf;
+
+      // Act
+      const result = sut(parseStatus(content));
+
+      // Assert
+      expect(result).toBe(delivery);
+    },
+  );
+});
```

**GREEN 1.** 54 tests pass.

```diff
diff --git a/src/status.ts b/src/status.ts
--- a/src/status.ts
+++ b/src/status.ts
@@ -13,4 +13,6 @@ const LINE_END = '\n';
 const SPACE = ' ';
 const REASON_SEPARATOR = ': ';
+const MERGE_PHASE = 'integrate';
+const NOT_MERGED = 'not merged ';
 
 const URL_PATTERN = /^https?:\/\/[\x21-\x7e]+$/;
@@ -72,2 +74,10 @@ export const parseStatus = (content: string): Status => {
   return parseVerb(verb, rest, line) ?? { kind: 'malformed', content };
 };
+
+export const deliveryOf = (status: Status): string | undefined => {
+  if (status.kind === 'finished') return status.url;
+  if (status.kind !== 'blocked' || status.phase !== MERGE_PHASE)
+    return undefined;
+  const [before, delivery] = splitOnce(status.reason, NOT_MERGED);
+  return before === '' ? delivery : undefined;
+};
```

**RED 2 — the outcome of a run that is not merged.** In `test/loop.test.ts`. 6 tests fail:

- the three `not merged` rows of the first table, and the test of the pull request merged meanwhile: `start`
  throws `the run did not finish: BLOCKED integrate: …`, since only a `finished` status gets an outcome;
- `Given a pull request that is open`, with `FINISHED`: the `awaiting-merge` event has no `url`; with
  `not merged`: `the run did not finish`.

GUARD: the two `FINISHED` rows of the first table pass, since a `FINISHED` already gets its outcome. Their
second run now ends `CLOSED`, not `OPEN`, because Part 2 makes `start` wait on an open one.

```diff
diff --git a/test/loop.test.ts b/test/loop.test.ts
--- a/test/loop.test.ts
+++ b/test/loop.test.ts
@@ -22,4 +22,5 @@ const ITEMS = [
   { id: 'T-003', deps: 'T-001' },
 ];
+const OTHER_PULL_REQUEST = 'https://example.test/other/pull/1';
 const FINISHED_KINDS = ['launch', 'session', 'status', 'done', 'run'];
 
@@ -29,4 +30,7 @@ const fullIdOf = (session: number): string =>
 const pullRequest = (session: number): string =>
   `https://example.test/toy/pull/${session}`;
+const finished = (delivery: string): string => `FINISHED ${delivery}\n`;
+const notMerged = (delivery: string): string =>
+  `BLOCKED integrate: not merged ${delivery}\n`;
 const backlogWith = (...ticked: readonly string[]): string =>
   ITEMS.map(
@@ -68,5 +72,5 @@ describe('the loop', () => {
   const finish = (session: number, state: string): Promise<void> => {
     stubGh(root, { state, url: pullRequest(session) });
-    return endSession(session, `FINISHED ${pullRequest(session)}\n`);
+    return endSession(session, finished(pullRequest(session)));
   };
 
@@ -147,14 +151,12 @@ describe('the loop', () => {
 
   it.each([
-    { state: 'OPEN', url: pullRequest(1), standing: 'awaiting-merge' },
-    { state: 'CLOSED', url: pullRequest(1), standing: 'blocked' },
-    {
-      state: 'MERGED',
-      url: 'https://example.test/other/pull/1',
-      standing: 'blocked',
-    },
+    { state: 'CLOSED', content: finished(pullRequest(1)) },
+    { state: 'MERGED', content: finished(OTHER_PULL_REQUEST) },
+    { state: 'CLOSED', content: notMerged(pullRequest(1)) },
+    { state: 'MERGED', content: notMerged(OTHER_PULL_REQUEST) },
+    { state: 'MERGED', content: notMerged('feat/x') },
   ])(
-    'Given a pull request of the project that is $state, When the run finishes with $url, Then start throws that the item is $standing and the next start builds another item',
-    async ({ state, url, standing }) => {
+    'Given a pull request of the project that is $state, When the run ends with $content, Then start throws that the item is blocked and the next start builds another item',
+    async ({ state, content }) => {
       // Arrange
       const sut = start;
@@ -163,15 +165,14 @@ describe('the loop', () => {
       // Act
       const refusal = expect(sut(run)).rejects.toThrow(
-        `T-001 is ${standing}: FINISHED ${url}`,
+        `T-001 is blocked: ${content}`,
       );
-      await endSession(1, `FINISHED ${url}\n`);
+      await endSession(1, content);
       await refusal;
-      const next = expect(sut(run)).rejects.toThrow('T-002 is awaiting-merge');
-      await finish(2, 'OPEN');
+      const next = expect(sut(run)).rejects.toThrow('T-002 is blocked');
+      await finish(2, 'CLOSED');
       await next;
 
       // Assert
       expect(prompts()).toEqual(['/craft:run T-001', '/craft:run T-002']);
-      expect(kinds()).toContain(standing);
       expect(kinds()).not.toContain('done');
       expect(callsOf('stop')).toHaveLength(2);
@@ -179,4 +180,52 @@ describe('the loop', () => {
   );
 
+  it.each([
+    { content: finished(pullRequest(1)) },
+    { content: notMerged(pullRequest(1)) },
+  ])(
+    'Given a pull request that is open, When the run ends with $content, Then the item awaits the merge of that pull request',
+    async ({ content }) => {
+      // Arrange
+      const sut = start;
+      stubGh(root, { state: 'OPEN', url: pullRequest(1) });
+
+      // Act
+      const refusal = expect(sut(run)).rejects.toThrow(
+        `T-001 is awaiting-merge: ${content}`,
+      );
+      await endSession(1, content);
+      await refusal;
+
+      // Assert
+      expect(journal()).toContainEqual(
+        expect.objectContaining({
+          kind: 'awaiting-merge',
+          path: run.project.path,
+          item: 'T-001',
+          url: pullRequest(1),
+        }),
+      );
+      expect(callsOf('stop')).toHaveLength(1);
+    },
+  );
+
+  it('Given a pull request that was merged meanwhile, When the run ends as not merged, Then the item is done and the next one is launched', async () => {
+    // Arrange
+    const sut = start;
+    stubGh(root, { state: 'MERGED', url: pullRequest(1) });
+
+    // Act
+    const refusal = expect(sut(run)).rejects.toThrow('T-002 is blocked');
+    await endSession(1, notMerged(pullRequest(1)));
+    await finish(2, 'CLOSED');
+    await refusal;
+
+    // Assert
+    expect(prompts()).toEqual(['/craft:run T-001', '/craft:run T-002']);
+    expect(journal()).toContainEqual(
+      expect.objectContaining({ kind: 'done', item: 'T-001' }),
+    );
+  });
+
   it.each([
     { asked: 'no item', item: undefined, first: 'T-001', second: 'T-002' },
```

**GREEN 2.** All tests pass.

```diff
diff --git a/src/journal.ts b/src/journal.ts
--- a/src/journal.ts
+++ b/src/journal.ts
@@ -21,8 +21,14 @@ export type Transition =
   | { readonly kind: 'status'; readonly status: Status }
   | {
-      readonly kind: 'accept' | 'park' | 'done' | 'awaiting-merge' | 'blocked';
+      readonly kind: 'accept' | 'park' | 'done' | 'blocked';
       readonly path: string;
       readonly item: string;
     }
+  | {
+      readonly kind: 'awaiting-merge';
+      readonly path: string;
+      readonly item: string;
+      readonly url: string;
+    }
   | {
       readonly kind: 'election';
diff --git a/src/start.ts b/src/start.ts
--- a/src/start.ts
+++ b/src/start.ts
@@ -16,5 +16,5 @@ import {
   readStatus,
 } from './state-dir.ts';
-import { parseStatus, type Status } from './status.ts';
+import { deliveryOf, parseStatus, type Status } from './status.ts';
 import { type Outcome, outcomeOf } from './vcs-host.ts';
 
@@ -36,5 +36,8 @@ type OpenRun = {
 };
 
-type End = { readonly status: Status; readonly outcome: Outcome | undefined };
+type End = {
+  readonly status: Status;
+  readonly delivery?: { readonly kind: Outcome; readonly url: string };
+};
 
 const POLL_INTERVAL_MS = 1000;
@@ -57,7 +60,7 @@ const endOf = (gh: string, { name, path, stateDir }: OpenRun): End => {
     throw new Error(`an item is building: ${name}, no status in ${stateDir}`);
   const status = parseStatus(readStatus(stateDir));
-  const outcome =
-    status.kind === 'finished' ? outcomeOf(gh, path, status.url) : undefined;
-  return { status, outcome };
+  const url = deliveryOf(status);
+  if (url === undefined) return { status };
+  return { status, delivery: { kind: outcomeOf(gh, path, url), url } };
 };
 
@@ -66,9 +69,9 @@ const recordEnd = ({ claude, gh, home }: Start): void => {
   if (run === undefined) return;
   const { path, item, shortId, fullId } = run;
-  const { status, outcome } = endOf(gh, run);
+  const { status, delivery } = endOf(gh, run);
   const journal = journalPath(home);
   appendEvent(journal, { kind: 'status', status });
-  if (outcome !== undefined) {
-    appendEvent(journal, { kind: outcome, path, item });
+  if (delivery !== undefined) {
+    appendEvent(journal, { ...delivery, path, item });
     stopSession(claude, path, shortId);
   }
@@ -91,5 +94,5 @@ const refuseUndone = (
   content: string,
 ): void => {
-  if (parseStatus(content).kind !== 'finished')
+  if (deliveryOf(parseStatus(content)) === undefined)
     throw new Error(`the run did not finish: ${content}`);
   const events = readJournalSoFar(journalPath(home));
diff --git a/test/scope.test.ts b/test/scope.test.ts
--- a/test/scope.test.ts
+++ b/test/scope.test.ts
@@ -10,5 +10,11 @@ const order = (
   item: string,
   path = TOY,
-): JournalEvent => ({ kind, path, item, at: '2026-01-01T00:00:00.000Z' });
+): JournalEvent => ({
+  kind,
+  path,
+  item,
+  url: 'https://example.test/toy/pull/1',
+  at: '2026-01-01T00:00:00.000Z',
+});
 
 const accept = order('accept', 'T-001');
```

**REFACTOR.** None.

### Gate

`npm test` — 267 tests, type check, lint and coverage green.

### Commit

`feat: give a run that ends as not merged the outcome of its pull request`

## Part 2 — start waits while the pull request is open

### Context

- `src/scope.ts`: new type `AwaitingMerge` and new query `awaitedMerge(events, path): AwaitingMerge |
  undefined`, beside `standingOf(events, path, id): Standing`, which does not change.
- `src/start.ts`: `nextPoll()` becomes `pause(duration)`. New: `awaitedIn`, `lookAtMerge`, `mergeDecided`.
  `start` and `build` call `await mergeDecided(run)` right after `recordEnd(run)`.
- `test/scope.test.ts`: `order` takes the url as a last parameter; a new `describe` at the end.
- `test/loop.test.ts`: the test of the open pull request from Part 1 is replaced by the tests of the wait.
  `ghCalls(root)`, in test/gh.ts, gives one line per call to `gh`; `breakGh(root)` makes it fail until the
  next `stubGh`.
- `test/start.test.ts`: six tests get one more line.

What the code must hold:

- `recordEnd` runs again after each pause. Without it, two starts that wait for the same merge build the
  next item twice. It throws `an item is building: …` when the other one launched it.
- `gh` that fails during the wait throws. Do not catch it. The item stays `awaiting-merge`, and the next
  `start` looks at once.
- The session is stopped by `recordEnd` only, so once.
- The wait ends when the item is parked or accepted in another terminal: the event no longer stands.
- `elect`, after the wait, already fetches the default branch, so a line ticked by the merge is read.
- Only the pull request of the project of this `start` is awaited.

### TDD steps

Test command: `npx vitest run` and the test files the step edits.

**RED 1 — the awaited merge of a project.** The 11 new tests fail with `sut is not a function`:
`awaitedMerge` does not exist.

```diff
diff --git a/test/scope.test.ts b/test/scope.test.ts
--- a/test/scope.test.ts
+++ b/test/scope.test.ts
@@ -2,5 +2,5 @@ import { describe, expect, it } from 'vitest';
 import { readItems } from '../src/backlog.ts';
 import type { JournalEvent } from '../src/journal.ts';
-import { openItems, standingOf } from '../src/scope.ts';
+import { awaitedMerge, openItems, standingOf } from '../src/scope.ts';
 
 const TOY = '/work/toy';
@@ -10,9 +10,10 @@ const order = (
   item: string,
   path = TOY,
+  url = 'https://example.test/toy/pull/1',
 ): JournalEvent => ({
   kind,
   path,
   item,
-  url: 'https://example.test/toy/pull/1',
+  url,
   at: '2026-01-01T00:00:00.000Z',
 });
@@ -23,4 +24,10 @@ const done = order('done', 'T-001');
 const awaitingMerge = order('awaiting-merge', 'T-001');
 const blocked = order('blocked', 'T-001');
+const awaitingAnotherMerge = order(
+  'awaiting-merge',
+  'T-001',
+  TOY,
+  'https://example.test/toy/pull/2',
+);
 
 describe('standingOf', () => {
@@ -122,2 +129,66 @@ describe('openItems', () => {
   });
 });
+
+describe('awaitedMerge', () => {
+  it.each([
+    { given: 'no event', events: [], awaited: undefined },
+    { given: 'an accept', events: [accept], awaited: undefined },
+    {
+      given: 'an awaiting-merge',
+      events: [accept, awaitingMerge],
+      awaited: awaitingMerge,
+    },
+    {
+      given: 'two awaiting-merge',
+      events: [awaitingMerge, accept, awaitingAnotherMerge],
+      awaited: awaitingAnotherMerge,
+    },
+    {
+      given: 'an awaiting-merge, then a park of another item',
+      events: [awaitingMerge, order('park', 'T-002')],
+      awaited: awaitingMerge,
+    },
+    {
+      given: 'an awaiting-merge, then one in another project',
+      events: [awaitingMerge, order('awaiting-merge', 'T-001', '/work/other')],
+      awaited: awaitingMerge,
+    },
+    {
+      given: 'an awaiting-merge in another project',
+      events: [order('awaiting-merge', 'T-001', '/work/other')],
+      awaited: undefined,
+    },
+    {
+      given: 'an awaiting-merge then a done',
+      events: [awaitingMerge, done],
+      awaited: undefined,
+    },
+    {
+      given: 'an awaiting-merge then a blocked',
+      events: [awaitingMerge, blocked],
+      awaited: undefined,
+    },
+    {
+      given: 'an awaiting-merge then a park',
+      events: [awaitingMerge, park],
+      awaited: undefined,
+    },
+    {
+      given: 'an awaiting-merge then an accept',
+      events: [awaitingMerge, accept],
+      awaited: undefined,
+    },
+  ])(
+    'Given $given, When the awaited merge is asked, Then it is the last one that still stands, if any',
+    ({ events, awaited }) => {
+      // Arrange
+      const sut = awaitedMerge;
+
+      // Act
+      const result = sut(events, TOY);
+
+      // Assert
+      expect(result).toBe(awaited);
+    },
+  );
+});
```

**GREEN 1.** 24 tests pass.

```diff
diff --git a/src/scope.ts b/src/scope.ts
--- a/src/scope.ts
+++ b/src/scope.ts
@@ -13,4 +13,8 @@ type StandingKind = keyof typeof STANDINGS;
 type StandingEvent = Extract<JournalEvent, { readonly kind: StandingKind }>;
 
+export type AwaitingMerge = Extract<
+  JournalEvent,
+  { readonly kind: 'awaiting-merge' }
+>;
 export type Standing = (typeof STANDINGS)[StandingKind] | 'proposed';
 
@@ -29,4 +33,15 @@ export const standingOf = (
 };
 
+export const awaitedMerge = (
+  events: readonly JournalEvent[],
+  path: string,
+): AwaitingMerge | undefined => {
+  const last = events
+    .filter((event) => event.kind === 'awaiting-merge')
+    .findLast((event) => event.path === path);
+  if (last === undefined) return undefined;
+  return standingOf(events, path, last.item) === last.kind ? last : undefined;
+};
+
 export const openItems = (
   events: readonly JournalEvent[],
```

**GUARD — the tests that read the launch.** `start` will await once before its first launch. The tests that
read the launch right after `sut(run)` first let it happen, and no test ends on an open pull request by
accident. The 33 tests of the two files pass before the change and after it.

```diff
diff --git a/test/loop.test.ts b/test/loop.test.ts
--- a/test/loop.test.ts
+++ b/test/loop.test.ts
@@ -61,8 +61,10 @@ describe('the loop', () => {
     publish(author, 'BACKLOG.md', backlogWith(...ticked));
 
+  const launched = () => vi.advanceTimersByTimeAsync(0);
   const endSession = async (
     session: number,
     content: string,
   ): Promise<void> => {
+    await launched();
     endTurn(launchArgs(session), fullIdOf(session));
     answerAs(session + 1);
@@ -113,4 +115,5 @@ describe('the loop', () => {
     // Act
     const ended = sut(run);
+    await launched();
     writeElection(launchArgs(1), 'It is unblocked.\n', '/craft:run T-003\n');
     publishTicked('T-001');
@@ -261,8 +264,9 @@ describe('the loop', () => {
     await refusal;
     const kindsBefore = kinds();
-    stubGh(root, { state: 'OPEN', url: pullRequest(1) });
-    const next = expect(sut(run)).rejects.toThrow('T-002 is awaiting-merge');
+    stubGh(root, { state: 'CLOSED', url: pullRequest(1) });
+    const next = expect(sut(run)).rejects.toThrow('T-002 is blocked');
+    await launched();
     const kindsAfter = kinds();
-    await finish(2, 'OPEN');
+    await finish(2, 'CLOSED');
     await next;
 
@@ -271,5 +275,5 @@ describe('the loop', () => {
     expect(kindsAfter.slice(kindsBefore.length)).toEqual([
       'status',
-      'awaiting-merge',
+      'blocked',
       'run',
       'launch',
@@ -286,4 +290,5 @@ describe('the loop', () => {
     // Act
     const refusal = expect(sut(run)).rejects.toThrow('Command failed');
+    await launched();
     endTurn(launchArgs(1), fullIdOf(1));
     stubClaude(root, 'unstoppable', fullIdOf(1));
@@ -309,6 +314,6 @@ describe('the loop', () => {
     await endSession(1, 'BLOCKED build: tests are red\n');
     await refusal;
-    const next = expect(sut(run)).rejects.toThrow('T-001 is awaiting-merge');
-    await finish(2, 'OPEN');
+    const next = expect(sut(run)).rejects.toThrow('T-001 is blocked');
+    await finish(2, 'CLOSED');
     await next;
 
```

```diff
diff --git a/test/start.test.ts b/test/start.test.ts
--- a/test/start.test.ts
+++ b/test/start.test.ts
@@ -45,4 +45,5 @@ describe('start', () => {
   const runs = () => readdirSync(join(root, 'home-runs'));
   const sessions = () => kinds().filter((kind) => kind === 'session');
+  const launched = () => vi.advanceTimersByTimeAsync(0);
   const nextPoll = () => vi.advanceTimersByTimeAsync(POLL_MS);
   const acceptAnother = () =>
@@ -112,4 +113,5 @@ describe('start', () => {
     // Act
     const ended = sut(run);
+    await launched();
     for (const turn of [1, 2, 3]) {
       endTurn(launchArgs(), FULL_ID);
@@ -147,4 +149,5 @@ describe('start', () => {
       const sut = start;
       const ended = sut(run);
+      await launched();
       const second = {
         ...run,
@@ -174,4 +177,5 @@ describe('start', () => {
     // Act
     const ended = sut(run);
+    await launched();
     acceptAnother();
     endTurn(launchArgs(), FULL_ID);
@@ -195,4 +199,5 @@ describe('start', () => {
     const sut = start;
     const ended = sut(run);
+    await launched();
     acceptAnother();
 
@@ -241,4 +246,5 @@ describe('start', () => {
     const sut = start;
     const ended = sut(run);
+    await launched();
     elect();
 
@@ -414,4 +420,5 @@ describe('start', () => {
         `the run did not finish: ${content}`,
       );
+      await launched();
       endTurn(launchArgs(), FULL_ID);
       writeStatus(launchArgs(), content);
```

**RED 2 — the wait.** In `test/loop.test.ts`. The 9 new tests fail: `start` throws `T-001 is awaiting-merge: …`
as soon as the run ends, instead of waiting. The test of the two starts ends on a timeout of 5 s for the
same reason.

```diff
diff --git a/test/loop.test.ts b/test/loop.test.ts
--- a/test/loop.test.ts
+++ b/test/loop.test.ts
@@ -12,9 +12,10 @@ import { appendEvent, readJournal } from '../src/journal.ts';
 import { type Start, start } from '../src/start.ts';
 import { calls, stubClaude } from './claude.ts';
-import { breakGh, stubGh } from './gh.ts';
+import { breakGh, ghCalls, stubGh } from './gh.ts';
 import { createAuthor, git, publish, remoteIn } from './git.ts';
 import { endTurn, writeElection, writeStatus } from './session.ts';
 
 const POLL_MS = 1000;
+const MERGE_POLL_MS = 60_000;
 const ITEMS = [
   { id: 'T-001', deps: 'none' },
@@ -76,4 +77,8 @@ describe('the loop', () => {
     return endSession(session, finished(pullRequest(session)));
   };
+  const decide = async (state: string): Promise<void> => {
+    stubGh(root, { state, url: pullRequest(1) });
+    await vi.advanceTimersByTimeAsync(MERGE_POLL_MS);
+  };
 
   beforeEach(() => {
@@ -86,4 +91,5 @@ describe('the loop', () => {
     git(root, 'clone', remoteIn(root), path);
     vi.useFakeTimers({ toFake: ['Date', 'setTimeout'] });
+    vi.spyOn(console, 'log').mockReturnValue();
     run = {
       claude: answerAs(1),
@@ -106,4 +112,5 @@ describe('the loop', () => {
   afterEach(() => {
     vi.useRealTimers();
+    vi.restoreAllMocks();
     rmSync(root, { recursive: true, force: true });
   });
@@ -187,5 +194,5 @@ describe('the loop', () => {
     { content: notMerged(pullRequest(1)) },
   ])(
-    'Given a pull request that is open, When the run ends with $content, Then the item awaits the merge of that pull request',
+    'Given a run that ended with $content and its pull request open, When the pull request is merged, Then the item is done and the item that depends on it is launched',
     async ({ content }) => {
       // Arrange
@@ -194,11 +201,24 @@ describe('the loop', () => {
 
       // Act
-      const refusal = expect(sut(run)).rejects.toThrow(
-        `T-001 is awaiting-merge: ${content}`,
-      );
+      const refusal = expect(sut(run)).rejects.toThrow('T-003 is blocked');
       await endSession(1, content);
+      publishTicked('T-001', 'T-002');
+      await decide('MERGED');
+      const kindsAfter = kinds().slice(ITEMS.length);
+      await finish(2, 'CLOSED');
       await refusal;
 
       // Assert
+      expect(kindsAfter).toEqual([
+        'launch',
+        'session',
+        'status',
+        'awaiting-merge',
+        'run',
+        'done',
+        'launch',
+        'session',
+      ]);
+      expect(prompts()).toEqual(['/craft:run T-001', '/craft:run T-003']);
       expect(journal()).toContainEqual(
         expect.objectContaining({
@@ -209,8 +229,130 @@ describe('the loop', () => {
         }),
       );
+      expect(console.log).toHaveBeenCalledExactlyOnceWith(
+        `T-001 waits for the merge of ${pullRequest(1)}`,
+      );
+      expect(callsOf('stop').map(({ args }) => args[1])).toEqual([
+        shortIdOf(1),
+        shortIdOf(2),
+      ]);
+    },
+  );
+
+  it.each([
+    { content: finished(pullRequest(1)) },
+    { content: notMerged(pullRequest(1)) },
+  ])(
+    'Given a run that ended with $content and its pull request open, When the pull request is closed, Then start throws that the item is blocked',
+    async ({ content }) => {
+      // Arrange
+      const sut = start;
+      stubGh(root, { state: 'OPEN', url: pullRequest(1) });
+
+      // Act
+      const refusal = expect(sut(run)).rejects.toThrow(
+        `T-001 is blocked: ${content}`,
+      );
+      await endSession(1, content);
+      await decide('CLOSED');
+      await refusal;
+
+      // Assert
+      expect(kinds().slice(-3)).toEqual(['awaiting-merge', 'run', 'blocked']);
+      expect(prompts()).toEqual(['/craft:run T-001']);
       expect(callsOf('stop')).toHaveLength(1);
     },
   );
 
+  it('Given start waits for a merge, When time goes by, Then gh is asked again every 60 seconds', async () => {
+    // Arrange
+    const sut = start;
+    const refusal = expect(sut(run)).rejects.toThrow('T-001 is blocked');
+    await finish(1, 'OPEN');
+    const asked = ghCalls(root).length;
+
+    // Act / Assert
+    await vi.advanceTimersByTimeAsync(MERGE_POLL_MS - 1);
+    expect(ghCalls(root)).toHaveLength(asked);
+    await vi.advanceTimersByTimeAsync(1);
+    expect(ghCalls(root)).toHaveLength(asked + 1);
+
+    await decide('CLOSED');
+    await refusal;
+  });
+
+  it.each([
+    { state: 'MERGED', outcome: 'done' },
+    { state: 'CLOSED', outcome: 'blocked' },
+  ])(
+    'Given a wait that a failing gh cut, When start is asked again and the pull request is $state, Then the item is $outcome at once and the next one is launched',
+    async ({ state, outcome }) => {
+      // Arrange
+      const sut = start;
+      const cut = expect(sut(run)).rejects.toThrow('Command failed');
+      await finish(1, 'OPEN');
+      breakGh(root);
+      await vi.advanceTimersByTimeAsync(MERGE_POLL_MS);
+      await cut;
+      const kindsBefore = kinds();
+      stubGh(root, { state, url: pullRequest(1) });
+
+      // Act
+      const refusal = expect(sut(run)).rejects.toThrow('T-002 is blocked');
+      await launched();
+      const kindsAfter = kinds();
+      await finish(2, 'CLOSED');
+      await refusal;
+
+      // Assert
+      expect(kindsBefore.slice(-2)).toEqual(['awaiting-merge', 'run']);
+      expect(kindsAfter.slice(kindsBefore.length)).toEqual([
+        outcome,
+        'launch',
+        'session',
+      ]);
+      expect(prompts()).toEqual(['/craft:run T-001', '/craft:run T-002']);
+    },
+  );
+
+  it('Given start waits for a merge, When the item is parked, Then start throws that it is parked and gh is not asked again', async () => {
+    // Arrange
+    const sut = start;
+    const refusal = expect(sut(run)).rejects.toThrow('T-001 is parked');
+    await finish(1, 'OPEN');
+    const asked = ghCalls(root).length;
+
+    // Act
+    appendEvent(join(home, 'journal'), {
+      kind: 'park',
+      path: run.project.path,
+      item: 'T-001',
+    });
+    await vi.advanceTimersByTimeAsync(MERGE_POLL_MS);
+    await refusal;
+
+    // Assert
+    expect(ghCalls(root)).toHaveLength(asked);
+    expect(prompts()).toEqual(['/craft:run T-001']);
+  });
+
+  it('Given two starts that wait for the same merge, When the pull request is merged, Then one launches the next item and the other throws that it is building', async () => {
+    // Arrange
+    const sut = start;
+    const first = expect(sut(run)).rejects.toThrow('T-002 is blocked');
+    await finish(1, 'OPEN');
+    const second = expect(sut(run)).rejects.toThrow(
+      'an item is building: toy-T-002-2',
+    );
+
+    // Act
+    await decide('MERGED');
+    await second;
+    await finish(2, 'CLOSED');
+    await first;
+
+    // Assert
+    expect(prompts()).toEqual(['/craft:run T-001', '/craft:run T-002']);
+  });
+
   it('Given a pull request that was merged meanwhile, When the run ends as not merged, Then the item is done and the next one is launched', async () => {
     // Arrange
```

**GREEN 2.** All tests pass.

```diff
diff --git a/src/start.ts b/src/start.ts
--- a/src/start.ts
+++ b/src/start.ts
@@ -7,5 +7,5 @@ import { appendEvent, readJournalSoFar } from './journal.ts';
 import type { Project } from './registry.ts';
 import { nextItem, recordElection, type Scope } from './scheduler.ts';
-import { standingOf } from './scope.ts';
+import { type AwaitingMerge, awaitedMerge, standingOf } from './scope.ts';
 import { stopSession } from './session-host.ts';
 import {
@@ -42,7 +42,8 @@ type End = {
 
 const POLL_INTERVAL_MS = 1000;
+const MERGE_POLL_INTERVAL_MS = 60_000;
 
-const nextPoll = (): Promise<void> =>
-  new Promise((resolve) => setTimeout(resolve, POLL_INTERVAL_MS));
+const pause = (duration: number): Promise<void> =>
+  new Promise((resolve) => setTimeout(resolve, duration));
 
 const openRun = (home: string): OpenRun | undefined => {
@@ -79,4 +80,29 @@ const recordEnd = ({ claude, gh, home }: Start): void => {
 };
 
+const awaitedIn = ({ home, project }: Start): AwaitingMerge | undefined =>
+  awaitedMerge(readJournalSoFar(journalPath(home)), project.path);
+
+const lookAtMerge = async (
+  run: Start,
+  { path, item, url }: AwaitingMerge,
+): Promise<void> => {
+  const outcome = outcomeOf(run.gh, path, url);
+  if (outcome !== 'awaiting-merge')
+    return appendEvent(journalPath(run.home), { kind: outcome, path, item });
+  await pause(MERGE_POLL_INTERVAL_MS);
+  // Another start may have launched an item during the pause: this throws then.
+  recordEnd(run);
+};
+
+const mergeDecided = async (run: Start): Promise<void> => {
+  let merge = awaitedIn(run);
+  if (merge === undefined) return;
+  console.log(`${merge.item} waits for the merge of ${merge.url}`);
+  while (merge !== undefined) {
+    await lookAtMerge(run, merge);
+    merge = awaitedIn(run);
+  }
+};
+
 const newStateDir = (home: string): string => {
   const runs = runsPath(home);
@@ -86,5 +112,5 @@ const newStateDir = (home: string): string => {
 
 const statusWritten = async (stateDir: string): Promise<void> => {
-  while (!holdsStatus(stateDir)) await nextPoll();
+  while (!holdsStatus(stateDir)) await pause(POLL_INTERVAL_MS);
 };
 
@@ -123,4 +149,5 @@ const build = async (
   await statusWritten(stateDir);
   recordEnd(run);
+  await mergeDecided(run);
   refuseUndone(run, item, readStatus(stateDir));
 };
@@ -128,4 +155,5 @@ const build = async (
 export const start = async (run: Start): Promise<void> => {
   recordEnd(run);
+  await mergeDecided(run);
   let item = run.item ?? elect(run);
   while (item !== undefined) {
```

**REFACTOR.** None.

### Gate

`npm test` — 285 tests, type check, lint and coverage green.

### Commit

`feat: wait for the merge of an open pull request, then start the next item`

# Plan — several-projects-in-parallel

> Source: design doc `docs/design/several-projects-in-parallel.md` · Rulings `R-110 to R-114`
> The plan is the implementation script AND the knowledge handoff. Part agents start
> with zero context: whatever a part block omits is paid later as agent rediscovery.
> `plan-lint.sh` enforces the schema below — the plan phase cannot close without it.

Two parts, one after the other, in one working tree. Seven files are over the ceiling of six. The split is
at the format: Part 1 writes the field, Part 2 reads it. Each ends on a green gate. src/start.ts and
test/start.test.ts are in both.

```
Part 1  session, status + path ──► the journal names the project of a run           no change for the owner
Part 2  openRun(home, path) reads the lines of one project ──► recordEnd(run)       R1 to R4
```

Every block below was applied step by step in a throwaway copy. Each RED reason and each test count is
the one observed. The first test of Part 2 was also seen red on the source as it is before Part 1, for the
same reason.

Rules, for each part:

- Do the steps in order. See each stated failure before the GREEN. Copy the code as written; `git apply`
  takes each `diff` block as it is, against the tree as the previous step left it.
- Vitest does not check types. At a RED the type check can fail; the gate runs only at the end of the part.
- No backlog, ruling or probe number as a reference in code, comments or test titles. Ids as fixture data
  are fine. No suppression comment.
- Do not run `craftory.ts` by hand: it would use your real home and launch a paid session. Do not call the
  real `gh` or `claude`.
- Give `--no-ext-diff` to `git diff` and `git show`. Stage the files of the part by name. The commit is one
  line, with no body and no trailer.
- Do not edit the test helpers (test/claude.ts, test/claude-stub.ts, test/gh.ts, test/git.ts,
  test/session.ts), BACKLOG.md or the docs.
- No part adds an export: nothing to decide on the public surface.

## Part 1 — The session and status events name their project

### Context

- `src/journal.ts`: the union `Transition`. The `session` and `status` members gain
  `readonly path: string`. `launch`, `accept`, `park`, `done`, `blocked` and `awaiting-merge` hold it
  already. `run` and `election` do not, and stay so (R-113).
- `src/session-host.ts`: `launchSession(launch: Launch): void` appends the `session` event.
  `launch.project.path` is the path. `nextSequence` still counts the sessions of all projects (R-045).
- `src/start.ts`: private `recordEnd(run: Start): void` appends the `status` event. It has `path` in hand,
  from the open run. `openRun` does not change here.
- `test/session-host.test.ts`: the `SESSION` constant and the first test of `launchSession`.
- `test/craft.test.ts`: the `session` event expected by the first test of `launchCraft`.
- `test/start.test.ts`: the `status` event expected by the first test of `start`.

### TDD steps

**RED — the path on both events.**
`npx vitest run test/session-host.test.ts test/craft.test.ts test/start.test.ts`. 5 tests fail:

- one in test/session-host.test.ts and three in test/craft.test.ts: the `session` event has no `path`;
- the first test of test/start.test.ts: the `status` event has no `path`.

The `SESSION` constant changes for the types only.

```diff
diff --git a/test/session-host.test.ts b/test/session-host.test.ts
--- a/test/session-host.test.ts
+++ b/test/session-host.test.ts
@@ -54,4 +54,5 @@ const LAUNCH: Transition = {
 const SESSION: Transition = {
   kind: 'session',
+  path: '/work/other',
   name: 'other-F-001-1',
   shortId: '544e751c',
@@ -110,5 +111,5 @@ describe('launchSession', () => {
   });
 
-  it('Given a project and a home with no journal, When a session is launched, Then the journal holds its name, its short id and its full id', () => {
+  it('Given a project and a home with no journal, When a session is launched, Then the journal holds the path of the project, its name, its short id and its full id', () => {
     // Arrange
     const sut = launchSession;
@@ -121,4 +122,5 @@ describe('launchSession', () => {
       {
         kind: 'session',
+        path: checkout,
         name: FIRST_NAME,
         shortId: SHORT_ID,
```

```diff
diff --git a/test/craft.test.ts b/test/craft.test.ts
--- a/test/craft.test.ts
+++ b/test/craft.test.ts
@@ -151,4 +151,5 @@ describe('craft', () => {
           {
             kind: 'session',
+            path: launch.project.path,
             name: 'toy-T-001-1',
             shortId: SHORT_ID,
```

```diff
diff --git a/test/start.test.ts b/test/start.test.ts
--- a/test/start.test.ts
+++ b/test/start.test.ts
@@ -136,4 +136,5 @@ describe('start', () => {
       expect.objectContaining({
         kind: 'status',
+        path: run.project.path,
         status: { kind: 'finished', url: URL },
       }),
```

**GREEN.** The same command passes.

```diff
diff --git a/src/journal.ts b/src/journal.ts
--- a/src/journal.ts
+++ b/src/journal.ts
@@ -14,4 +14,5 @@ export type Transition =
   | {
       readonly kind: 'session';
+      readonly path: string;
       readonly name: string;
       readonly shortId: string;
@@ -19,5 +20,9 @@ export type Transition =
     }
   | { readonly kind: 'run'; readonly runId: string }
-  | { readonly kind: 'status'; readonly status: Status }
+  | {
+      readonly kind: 'status';
+      readonly path: string;
+      readonly status: Status;
+    }
   | {
       readonly kind: 'accept' | 'park' | 'done' | 'blocked';
diff --git a/src/session-host.ts b/src/session-host.ts
--- a/src/session-host.ts
+++ b/src/session-host.ts
@@ -75,4 +75,5 @@ export const launchSession = (launch: Launch): void => {
   );
   const fullId = fullIdOf(launch, shortId);
-  appendEvent(journal, { kind: 'session', name, shortId, fullId });
+  const { path } = launch.project;
+  appendEvent(journal, { kind: 'session', path, name, shortId, fullId });
 };
diff --git a/src/start.ts b/src/start.ts
--- a/src/start.ts
+++ b/src/start.ts
@@ -72,5 +72,5 @@ const recordEnd = ({ claude, gh, home }: Start): void => {
   const { status, delivery } = endOf(gh, run);
   const journal = journalPath(home);
-  appendEvent(journal, { kind: 'status', status });
+  appendEvent(journal, { kind: 'status', path, status });
   if (delivery !== undefined) {
     appendEvent(journal, { ...delivery, path, item });
```

**REFACTOR.** None.

### Gate

Three commands at the same time. The block ends non-zero when one of them fails.

```sh
npm run typecheck & typecheck=$!
npm run lint & lint=$!
npm run test:unit & unit=$!
failed=0
for gate in $typecheck $lint $unit; do wait $gate || failed=1; done
(exit $failed)
```

285 tests, type check, lint and coverage green, coverage at 100%.

### Commit

`feat: name the project on the session and status events`

## Part 2 — Each project has its own building item

### Context

- `src/start.ts`: private `openRun(home: string): OpenRun | undefined` becomes
  `openRun(home: string, path: string)`. Private `recordEnd` gives it `project.path`. No other function
  changes: `start`, `build` and `lookAtMerge` call `recordEnd(run)` as today.
- `test/parallel.test.ts`: new. Two projects, one home.
- `test/start.test.ts`: the test of the run of another project changes; one test is added after it.

Helpers, read-only, all in test/:

- claude.ts: `stubClaude(root, mode, fullId): string` writes the stub `claude` in `root`; its short id is
  the first 8 characters of `fullId`. Mode `ok` launches only; mode `finished` also ends the run at once.
  `calls(root)` gives each call, with `args` and `cwd`.
- gh.ts: `stubGh(root, ...pullRequests): string`. git.ts: `createAuthor(root, branch)`,
  `publish(author, file, text)`, `remoteIn(root)`, `git(directory, ...args)`.
- session.ts: `endTurn(launchArgs, fullId)` records the transcript, which `recordRunId` needs;
  `writeStatus(launchArgs, content)`.
- The stubs write in the root they are given, so each project has a root of its own.

What the code must hold:

- A line written with no `path` matches no project (R-112). No code reads old lines in another way.
- `'path' in event` is there for the types only: `run` and `election` have no `path`, and without it the
  type check refuses `event.path`. At run time `event.path === path` alone gives the same result. Do not
  write a test for it.

### TDD steps

**RED 1 — two projects in one home.** Create `test/parallel.test.ts`, then
`npx vitest run test/parallel.test.ts`. 3 tests fail:

- interleaved lines: `stops(other)` holds `stop 11111111`, not `stop 22222222`. `openRun` pairs the last
  session, of `toy`, with the last launch, of `other`;
- two projects that build: the second start on `other` throws `an item is building: toy-T-001-1`, not
  `other-T-001-2`. The first start on `other` was refused too;
- the wait: the start of `toy` is rejected with `an item is building: other-T-002-3`. After its pause,
  `recordEnd` finds the session of `other`.

In one process a launch cannot be cut in two. So the first test takes the `session` line of `toy` out of
the journal, starts `other`, then writes the line back.

```ts
import {
  mkdirSync,
  mkdtempSync,
  readFileSync,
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
import { stubGh } from './gh.ts';
import { createAuthor, git, publish, remoteIn } from './git.ts';
import { endTurn, writeStatus } from './session.ts';

const POLL_MS = 1000;
const MERGE_POLL_MS = 60_000;
const BACKLOG = '- [ ] **T-001** Item\n- [ ] **T-002** Item\n';
const TOY_ID = '11111111-5d0c-4b7e-9f43-0c7a3f1f5b11';
const OTHER_ID = '22222222-5d0c-4b7e-9f43-0c7a3f1f5b11';
const ENDED = { status: 'fulfilled', value: undefined };

type Site = {
  readonly root: string;
  readonly fullId: string;
  readonly pullRequest: string;
  readonly run: Start;
};

const createSite = (parent: string, name: string, fullId: string): Site => {
  const root = join(parent, name);
  const path = join(root, 'checkout');
  mkdirSync(root);
  publish(createAuthor(root, 'main'), 'BACKLOG.md', BACKLOG);
  git(root, 'clone', remoteIn(root), path);
  return {
    root,
    fullId,
    pullRequest: `https://example.test/${name}/pull/1`,
    run: {
      claude: stubClaude(root, 'ok', fullId),
      gh: stubGh(root),
      home: join(parent, 'home'),
      project: {
        name,
        path,
        backlog: 'BACKLOG.md',
        engine: 'craft',
        channel: 'remote-control',
        policy: {},
      },
      item: 'T-001',
    },
  };
};

const callsOf = ({ root }: Site, command: string) =>
  calls(root).filter(({ args }) => args[0] === command);
const prompts = (site: Site) =>
  callsOf(site, '--bg').map(({ args }) => args.at(-1));
const stops = (site: Site) =>
  callsOf(site, 'stop').map(({ args, cwd }) => ({ args, cwd }));

const launched = () => vi.advanceTimersByTimeAsync(0);
const decide = ({ root, pullRequest }: Site, state: string): void => {
  stubGh(root, { state, url: pullRequest });
};
const finish = async (site: Site, state: string): Promise<void> => {
  const launch = callsOf(site, '--bg').at(-1)?.args ?? [];
  decide(site, state);
  endTurn(launch, site.fullId);
  writeStatus(launch, `FINISHED ${site.pullRequest}\n`);
  await vi.advanceTimersByTimeAsync(POLL_MS);
};

describe('several projects in one home', () => {
  let root: string;
  let journal: string;
  let toy: Site;
  let other: Site;

  const outcomes = () =>
    readJournal(journal).flatMap((event) =>
      event.kind === 'done' ? [{ path: event.path, item: event.item }] : [],
    );
  const takeLastLine = (): string => {
    const lines = readFileSync(journal, 'utf8').trimEnd().split('\n');
    const last = lines.pop() ?? '';
    writeFileSync(journal, lines.map((line) => `${line}\n`).join(''));
    return `${last}\n`;
  };

  beforeEach(() => {
    root = realpathSync(mkdtempSync(join(tmpdir(), 'craftory-test-')));
    mkdirSync(join(root, 'home'));
    journal = join(root, 'home', 'journal');
    toy = createSite(root, 'toy', TOY_ID);
    other = createSite(root, 'other', OTHER_ID);
    vi.useFakeTimers({ toFake: ['Date', 'setTimeout'] });
    vi.spyOn(console, 'log').mockReturnValue();
  });

  afterEach(() => {
    vi.useRealTimers();
    vi.restoreAllMocks();
    rmSync(root, { recursive: true, force: true });
  });

  it('Given two projects whose launch and session lines are interleaved, When each run ends, Then each session is stopped once from its own checkout and each outcome is journaled under its own project', async () => {
    // Arrange
    const sut = start;
    const toyEnd = sut(toy.run);
    await launched();
    const toySession = takeLastLine();
    const ends = Promise.allSettled([toyEnd, sut(other.run)]);
    await launched();
    writeFileSync(journal, toySession, { flag: 'a' });
    const kindsBefore = readJournal(journal).map(({ kind }) => kind);

    // Act
    await finish(other, 'MERGED');
    await finish(toy, 'MERGED');
    const ended = await ends;

    // Assert
    expect(kindsBefore).toEqual(['launch', 'launch', 'session', 'session']);
    expect(stops(other)).toEqual([
      { args: ['stop', '22222222'], cwd: other.run.project.path },
    ]);
    expect(stops(toy)).toEqual([
      { args: ['stop', '11111111'], cwd: toy.run.project.path },
    ]);
    expect(outcomes()).toEqual([
      { path: other.run.project.path, item: 'T-001' },
      { path: toy.run.project.path, item: 'T-001' },
    ]);
    expect(ended).toEqual([ENDED, ENDED]);
  });

  it('Given two projects that build, When a second start is asked on each, Then it throws that its own item is building and launches nothing', async () => {
    // Arrange
    const sut = start;
    const toyEnd = sut(toy.run);
    await launched();
    const ends = Promise.allSettled([toyEnd, sut(other.run)]);
    await launched();

    // Act / Assert
    await expect(sut({ ...toy.run, item: 'T-002' })).rejects.toThrow(
      'an item is building: toy-T-001-1',
    );
    await expect(sut({ ...other.run, item: 'T-002' })).rejects.toThrow(
      'an item is building: other-T-001-2',
    );
    expect(prompts(toy)).toEqual(['/craft:run T-001']);
    expect(prompts(other)).toEqual(['/craft:run T-001']);

    await finish(toy, 'MERGED');
    await finish(other, 'MERGED');
    expect(await ends).toEqual([ENDED, ENDED]);
  });

  it('Given a project that waits for a merge, When another project ends an item and launches its next one, Then the wait goes on until the pull request is merged', async () => {
    // Arrange
    const sut = start;
    appendEvent(journal, {
      kind: 'accept',
      path: other.run.project.path,
      item: 'T-002',
    });
    const toyEnd = sut(toy.run);
    await launched();
    await finish(toy, 'OPEN');
    const ends = Promise.allSettled([toyEnd, sut(other.run)]);
    await launched();

    // Act
    await finish(other, 'MERGED');
    await vi.advanceTimersByTimeAsync(MERGE_POLL_MS);
    const promptsBefore = prompts(other);
    const outcomesBefore = outcomes();
    decide(toy, 'MERGED');
    await vi.advanceTimersByTimeAsync(MERGE_POLL_MS);
    const outcomesAfter = outcomes();
    await finish(other, 'MERGED');
    const ended = await ends;

    // Assert
    expect(ended).toEqual([ENDED, ENDED]);
    expect(promptsBefore).toEqual(['/craft:run T-001', '/craft:run T-002']);
    expect(outcomesBefore).toEqual([
      { path: other.run.project.path, item: 'T-001' },
    ]);
    expect(outcomesAfter).toEqual([
      { path: other.run.project.path, item: 'T-001' },
      { path: toy.run.project.path, item: 'T-001' },
    ]);
    expect(prompts(toy)).toEqual(['/craft:run T-001']);
  });
});
```

**RED 2 — a missed run, and a line with no path.** `npx vitest run test/start.test.ts`. 2 tests fail:

- the run of another project: the first `done` is `T-001` of `other`, since the start on `toy` still ends
  that run;
- the line with no path: `an item is building: toy-T-001-1`, since `openRun` counts every session line.
  The test writes the lines itself: `appendEvent` will not take a `session` with no `path`.

GUARD: `Given an item of toy that is building, When a second start is asked for the project other` passes,
before and after. Its second project has another name and the same path, and a project is its path. Leave it.

```diff
diff --git a/test/start.test.ts b/test/start.test.ts
--- a/test/start.test.ts
+++ b/test/start.test.ts
@@ -1,3 +1,4 @@
 import {
+  appendFileSync,
   cpSync,
   mkdirSync,
@@ -344,5 +345,5 @@ describe('start', () => {
   });
 
-  it('Given a run of another project nobody waited for, When an item is started, Then the outcome of each is journaled, asked and its session stopped in its own project', async () => {
+  it('Given a run of another project nobody waited for, When an item is started in each project, Then the missed run is ended by the start on its own project', async () => {
     // Arrange
     const sut = start;
@@ -352,5 +353,5 @@ describe('start', () => {
       path: join(root, 'other'),
     };
-    mkdirSync(project.path);
+    cpSync(join(template, 'checkout'), project.path, { recursive: true });
     launchCraft({ ...run, project, stateDir: createStateDir(root) });
     endTurn(launchArgs(), FULL_ID);
@@ -360,10 +361,13 @@ describe('start', () => {
     // Act
     await sut({ ...run, item: 'T-002' });
+    await sut({ ...run, project, item: 'T-002' });
 
     // Assert
-    const paths = [project.path, run.project.path];
-    const [missed, built] = journal().filter(({ kind }) => kind === 'done');
-    expect(missed).toMatchObject({ path: project.path, item: 'T-001' });
-    expect(built).toMatchObject({ path: run.project.path, item: 'T-002' });
+    const paths = [run.project.path, project.path, project.path];
+    expect(journal().filter(({ kind }) => kind === 'done')).toEqual([
+      expect.objectContaining({ path: run.project.path, item: 'T-002' }),
+      expect.objectContaining({ path: project.path, item: 'T-001' }),
+      expect.objectContaining({ path: project.path, item: 'T-002' }),
+    ]);
     expect(ghCalls(root).map((call) => call.split(' ')[0])).toEqual(paths);
     expect(
@@ -374,4 +378,29 @@ describe('start', () => {
   });
 
+  it('Given a session line written with no path, When an item is started, Then the line matches no project and the item is launched', async () => {
+    // Arrange
+    const sut = start;
+    launchCraft({ ...run, stateDir: createStateDir(root) });
+    const [launch, session] = journal();
+    const lines = [launch, { ...session, path: undefined }];
+    rmSync(join(home, 'journal'));
+    for (const line of lines)
+      appendFileSync(join(home, 'journal'), `${JSON.stringify(line)}\n`);
+
+    // Act
+    await sut({ ...run, claude: stubClaude(root, 'finished', FULL_ID) });
+
+    // Assert
+    expect(kinds()).toEqual([
+      'launch',
+      'session',
+      'launch',
+      'session',
+      'status',
+      'done',
+      'run',
+    ]);
+  });
+
   it('Given a launch that was refused, When the item is started again, Then it is launched', async () => {
     // Arrange
```

**GREEN.** `npx vitest run test/parallel.test.ts test/start.test.ts` passes.

```diff
diff --git a/src/start.ts b/src/start.ts
--- a/src/start.ts
+++ b/src/start.ts
@@ -47,6 +47,8 @@ const pause = (duration: number): Promise<void> =>
   new Promise((resolve) => setTimeout(resolve, duration));
 
-const openRun = (home: string): OpenRun | undefined => {
-  const events = readJournalSoFar(journalPath(home));
+const openRun = (home: string, path: string): OpenRun | undefined => {
+  const events = readJournalSoFar(journalPath(home)).filter(
+    (event) => 'path' in event && event.path === path,
+  );
   const last = events.findLast(
     (event) => event.kind === 'session' || event.kind === 'status',
@@ -66,6 +68,6 @@ const endOf = (gh: string, { name, path, stateDir }: OpenRun): End => {
 };
 
-const recordEnd = ({ claude, gh, home }: Start): void => {
-  const run = openRun(home);
+const recordEnd = ({ claude, gh, home, project }: Start): void => {
+  const run = openRun(home, project.path);
   if (run === undefined) return;
   const { path, item, shortId, fullId } = run;
```

**REFACTOR.** None.

Mutants of the changed lines, for the mutation job in CI:

| Mutant | Killed by |
|---|---|
| The filter is gone, or always true; `&&` becomes `\|\|` | The three tests of `test/parallel.test.ts` |
| The filter is always false; `===` becomes `!==`; `'path'` becomes `''` | `When a second start is asked for the project toy` in `test/start.test.ts` |

### Gate

Three commands at the same time. The block ends non-zero when one of them fails.

```sh
npm run typecheck & typecheck=$!
npm run lint & lint=$!
npm run test:unit & unit=$!
failed=0
for gate in $typecheck $lint $unit; do wait $gate || failed=1; done
(exit $failed)
```

289 tests, type check, lint and coverage green, coverage at 100%.

### Commit

`feat: build several projects in parallel, one item at a time each`

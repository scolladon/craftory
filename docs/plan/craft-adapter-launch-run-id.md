# Plan — craft-adapter-launch-run-id

> Source: design doc `docs/design/craft-adapter-launch-run-id.md` · Rulings `R-053, R-054, R-055, R-056, R-057, R-058, R-059, R-060, R-061`
> The plan is the implementation script AND the knowledge handoff. Part agents start
> with zero context: whatever a part block omits is paid later as agent rediscovery.
> `plan-lint.sh` enforces the schema below — the plan phase cannot close without it.

Two parts, in order, in one working tree. One part would hold 10 files. Both edit
`test/session-host.test.ts`: Part 1 moves its helpers out, Part 2 changes one assertion when the
stub's record gains a field that only Part 2's test needs.

```
Part 1  the state directory's variable is renamed; journalPath and the stub helpers get a home
Part 2  src/craft.ts: launchCraft, recordRunId      <- uses all of Part 1

launchCraft({ claude, home, project, item: 'T-001', stateDir })
  <home>/journal += {"kind":"launch","prompt":"/craft:run --policy push=always T-001",…}
  <home>/journal += {"kind":"session","name":"toy-T-001-1",…}
recordRunId(home, '<full id>')
  <home>/journal += {"kind":"run","runId":"reverse-text","at":…}
```

Every block below was run in a throwaway copy (macOS, Node v22.22.3): `npm test` green after
each part (112 tests, then 125; 100 % coverage). Each RED reason is the one observed.

Rules for both parts:

- Copy the code as written. Diffs are against the tree as the previous step left it;
  `git apply` takes them as they are.
- Never run the real `claude`. The tests run the stub, a script they write in a temp directory.
- No backlog, ruling or probe number in new code, comments or test titles. The literals
  already in the tests (`'F-005'`) stay.
- Test titles are Given/When/Then, bodies are Arrange/Act/Assert, the subject is `sut`.
- No suppression comment. Biome formats: 2 spaces, single quotes, 80 columns.
- The files under docs/probes are read, never edited. `CRAFTORY_STATE_DIR` stays in docs/.

## Part 1 — Rename the state directory variable, share the journal path and the stub helpers

### Context

Six files:

- `src/session-settings.ts`: the value of `STATE_DIR_VARIABLE`. `sessionSettings(home: string,
  stateDir: string): SessionSettings` keeps its signature.
- `test/session-settings.test.ts`: two literals, one assertion, one constant dropped.
- `src/home.ts`: new export `journalPath(home: string): string`. `join` is already imported.
- `src/session-host.ts`: uses it. `JOURNAL_FILE` and the `join` import leave.
- `test/claude.ts` (new): `Call`, `stubClaude(root, mode, fullId): string`,
  `calls(root): readonly Call[]`, moved out of the next file. Its name does not end in
  .test.ts, so vitest does not collect it.
- `test/session-host.test.ts`: imports them. Its nine tests keep their titles.

Read only: test/claude-stub.ts, the fake `claude`. It gets the record file, the mode and the
full id before the CLI's own arguments. Modes used: ok, untrusted, silent, unlisted.

Surface: `journalPath` is internal. The package is private and has no barrel, no API report
and no README, so there is no surface gate to pay. The same holds for the test helpers.

### TDD steps

**RED 1: the variable's name.** Edit `test/session-settings.test.ts`:

```diff
diff --git a/test/session-settings.test.ts b/test/session-settings.test.ts
index e454336..25ca8c9 100644
--- a/test/session-settings.test.ts
+++ b/test/session-settings.test.ts
@@ -35,7 +35,6 @@ const STATE_DIR_NAME = 'run-a1';
 const DECOY_DIR = 'my';
 const SESSION_START_LINE = 4;
 const USER_PROMPT_SUBMIT_LINE = 5;
-const CRAFTORY_PREFIX = 'CRAFTORY_';
 const MISSING_HOME = 'Error: the craftory home argument is missing';
 const MANUAL_FIXTURE = join(
   import.meta.dirname,
@@ -76,7 +75,7 @@ describe('sessionSettings', () => {
 
     // Assert
     expect(result).toEqual({
-      env: { CRAFTORY_STATE_DIR: STATE_DIR },
+      env: { CRAFT_DRIVER_STATE: STATE_DIR },
       hooks: Object.fromEntries(
         EVENTS.map((event) => [
           event,
@@ -132,9 +131,7 @@ describe('sessionSettings', () => {
 
     // Assert
     expect(Object.keys(result)).toEqual(['env', 'hooks']);
-    expect(
-      Object.keys(result.env).every((name) => name.startsWith(CRAFTORY_PREFIX)),
-    ).toBe(true);
+    expect(Object.keys(result.env)).toEqual(['CRAFT_DRIVER_STATE']);
     const commands = Object.values(result.hooks).flatMap((groups) =>
       groups.flatMap(({ hooks }) => hooks.map(({ command }) => command)),
     );
@@ -235,7 +232,7 @@ describe('the recorder command', () => {
       const result = runCommand(
         sut,
         JSON.stringify(payload),
-        { CRAFTORY_STATE_DIR: join(root, STATE_DIR_NAME) },
+        { CRAFT_DRIVER_STATE: join(root, STATE_DIR_NAME) },
         root,
       );
 
```

Run `npx vitest run test/session-settings.test.ts`. Two tests fail, 9 pass:

- "…Then they register the recorder with the home on each recorded event": the env holds
  `CRAFTORY_STATE_DIR`.
- "…Then they hold craftory's additions only": `expected [ 'CRAFTORY_STATE_DIR' ] to deeply
  equal [ 'CRAFT_DRIVER_STATE' ]`.

**GREEN 1.** Edit `src/session-settings.ts`. The same command gives 11 passed.

```diff
diff --git a/src/session-settings.ts b/src/session-settings.ts
index 15cea9f..41b2169 100644
--- a/src/session-settings.ts
+++ b/src/session-settings.ts
@@ -1,6 +1,6 @@
 import { join } from 'node:path';
 
-const STATE_DIR_VARIABLE = 'CRAFTORY_STATE_DIR';
+const STATE_DIR_VARIABLE = 'CRAFT_DRIVER_STATE';
 const RECORDER_ENTRY = join(import.meta.dirname, '..', 'record-event.ts');
 const RECORDER_TIMEOUT_SECONDS = 10;
 const RECORDED_EVENTS: readonly string[] = [
```

**GUARD 2: the nine tests of `test/session-host.test.ts`.** They pass now and must pass after
each refactor below: the journal's path and the stub's behaviour do not change. No new test.

**REFACTOR 2a: `journalPath`.**

```diff
diff --git a/src/home.ts b/src/home.ts
index 5cc055e..d645115 100644
--- a/src/home.ts
+++ b/src/home.ts
@@ -3,6 +3,9 @@ import { dirname, join } from 'node:path';
 
 const GIT_ENTRY = '.git';
 const OWNER_ONLY_DIR = 0o700;
+const JOURNAL_FILE = 'journal';
+
+export const journalPath = (home: string): string => join(home, JOURNAL_FILE);
 
 const holdsGitEntry = (dir: string): boolean =>
   lstatSync(join(dir, GIT_ENTRY), { throwIfNoEntry: false }) !== undefined;
diff --git a/src/session-host.ts b/src/session-host.ts
index 9356630..d1c0da8 100644
--- a/src/session-host.ts
+++ b/src/session-host.ts
@@ -1,6 +1,6 @@
 import { execFileSync } from 'node:child_process';
 import { lstatSync } from 'node:fs';
-import { join } from 'node:path';
+import { journalPath } from './home.ts';
 import { appendEvent, readJournal } from './journal.ts';
 import type { Project } from './registry.ts';
 import type { SessionSettings } from './session-settings.ts';
@@ -16,7 +16,6 @@ export type Launch = {
 
 type ListedSession = { readonly id?: string; readonly sessionId?: string };
 
-const JOURNAL_FILE = 'journal';
 const FIRST_SEQUENCE = 1;
 const NAME_SEPARATOR = '-';
 const BACKGROUNDED = /backgrounded · (\S+)/;
@@ -56,7 +55,7 @@ const fullIdOf = (launch: Launch, shortId: string): string => {
 };
 
 export const launchSession = (launch: Launch): void => {
-  const journal = join(launch.home, JOURNAL_FILE);
+  const journal = journalPath(launch.home);
   const name = [
     launch.project.name,
     launch.purpose,
```

**REFACTOR 2b: the stub helpers.** Create `test/claude.ts`:

```ts
import { readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

const STUB = join(import.meta.dirname, 'claude-stub.ts');
const RECORD_FILE = 'calls';

export type Call = { readonly args: readonly string[]; readonly cwd: string };

export const stubClaude = (
  root: string,
  mode: string,
  fullId: string,
): string => {
  const claude = join(root, 'claude');
  const record = join(root, RECORD_FILE);
  writeFileSync(
    claude,
    `#!/bin/sh\nexec '${process.execPath}' '${STUB}' '${record}' '${mode}' '${fullId}' "$@"\n`,
    { mode: 0o755 },
  );
  return claude;
};

export const calls = (root: string): readonly Call[] =>
  readFileSync(join(root, RECORD_FILE), 'utf8')
    .split('\n')
    .filter((line) => line !== '')
    .map((line): Call => JSON.parse(line));
```

Then edit `test/session-host.test.ts`:

```diff
diff --git a/test/session-host.test.ts b/test/session-host.test.ts
index c207c16..1179344 100644
--- a/test/session-host.test.ts
+++ b/test/session-host.test.ts
@@ -2,10 +2,8 @@ import {
   lstatSync,
   mkdirSync,
   mkdtempSync,
-  readFileSync,
   realpathSync,
   rmSync,
-  writeFileSync,
 } from 'node:fs';
 import { tmpdir } from 'node:os';
 import { join } from 'node:path';
@@ -14,8 +12,8 @@ import { appendEvent, readJournal, type Transition } from '../src/journal.ts';
 import type { Project } from '../src/registry.ts';
 import { type Launch, launchSession } from '../src/session-host.ts';
 import { sessionSettings } from '../src/session-settings.ts';
+import { calls, stubClaude } from './claude.ts';
 
-const STUB = join(import.meta.dirname, 'claude-stub.ts');
 const INSTANT = '2026-12-21T09:30:00.000Z';
 const SHORT_ID = '12c837a3';
 const FULL_ID = '12c837a3-f304-4644-9e1c-05cca156f1da';
@@ -66,31 +64,12 @@ const EARLIER_JOURNALS = [
   },
 ];
 
-type Call = { readonly args: readonly string[]; readonly cwd: string };
-
 describe('launchSession', () => {
   let root: string;
   let home: string;
   let checkout: string;
-  let record: string;
   let project: Project;
 
-  const stub = (mode: string): string => {
-    const claude = join(root, 'claude');
-    writeFileSync(
-      claude,
-      `#!/bin/sh\nexec '${process.execPath}' '${STUB}' '${record}' '${mode}' '${FULL_ID}' "$@"\n`,
-      { mode: 0o755 },
-    );
-    return claude;
-  };
-
-  const calls = (): readonly Call[] =>
-    readFileSync(record, 'utf8')
-      .split('\n')
-      .filter((line) => line !== '')
-      .map((line): Call => JSON.parse(line));
-
   const launch = (claude: string): Launch => ({
     claude,
     home,
@@ -104,7 +83,6 @@ describe('launchSession', () => {
     root = realpathSync(mkdtempSync(join(tmpdir(), 'craftory-test-')));
     home = join(root, 'home');
     checkout = join(root, 'checkout');
-    record = join(root, 'calls');
     mkdirSync(home);
     mkdirSync(checkout);
     project = {
@@ -129,7 +107,7 @@ describe('launchSession', () => {
     const sut = launchSession;
 
     // Act
-    sut(launch(stub('ok')));
+    sut(launch(stubClaude(root, 'ok', FULL_ID)));
 
     // Assert
     expect(readJournal(join(home, 'journal'))).toEqual([
@@ -146,13 +124,13 @@ describe('launchSession', () => {
   it('Given a project, When a session is launched, Then claude starts one background session in the checkout, then lists the sessions', () => {
     // Arrange
     const sut = launchSession;
-    const given = launch(stub('ok'));
+    const given = launch(stubClaude(root, 'ok', FULL_ID));
 
     // Act
     sut(given);
 
     // Assert
-    expect(calls()).toEqual([
+    expect(calls(root)).toEqual([
       {
         args: [
           '--bg',
@@ -177,7 +155,7 @@ describe('launchSession', () => {
       for (const transition of earlier) appendEvent(journal, transition);
 
       // Act
-      sut(launch(stub('ok')));
+      sut(launch(stubClaude(root, 'ok', FULL_ID)));
 
       // Assert
       expect(readJournal(journal).at(-1)).toMatchObject({ name: expected });
@@ -191,7 +169,9 @@ describe('launchSession', () => {
       const sut = launchSession;
 
       // Act / Assert
-      expect(() => sut(launch(stub(mode)))).toThrow(message);
+      expect(() => sut(launch(stubClaude(root, mode, FULL_ID)))).toThrow(
+        message,
+      );
       expect(
         lstatSync(join(home, 'journal'), { throwIfNoEntry: false }),
       ).toBeUndefined();
```

Last check: `grep -rn CRAFTORY_STATE_DIR src test` prints nothing.

### Gate

`npm test` (112 tests)

### Commit

`refactor: name the state directory variable CRAFT_DRIVER_STATE and share the journal path`

## Part 2 — Launch craft and journal its run id

### Context

Six files:

- `src/craft.ts` (new): `launchCraft(launch: CraftLaunch): void`,
  `recordRunId(home: string, fullId: string): void`, type `CraftLaunch`.
- `test/craft.test.ts` (new): 13 tests.
- `src/journal.ts`: a third member of the `Transition` union. Type only.
- `test/claude-stub.ts`: each record gains the names of its environment variables. Names
  only: values can be secrets.
- `test/claude.ts`: `Call` gains `env`.
- `test/session-host.test.ts`: one assertion ignores the new field.

What it calls, all present after Part 1:

- src/home.ts `journalPath(home): string`
- src/journal.ts `appendEvent(journal, transition): void` stamps `at`; `readJournal(journal)`
- src/recorder.ts `recordEvent(home, payloadJson): void`; `readEvents(home)` gives
  `{ at, payload }[]`, `payload` a `Record<string, unknown>`
- src/session-host.ts `launchSession({ claude, home, project, purpose, prompt, settings }): void`
  runs `claude --bg --name <name> --settings <json> <prompt>`, then appends the `session` event
- src/session-settings.ts `sessionSettings(home, stateDir)`
- src/registry.ts `Project`: `policy: Record<string, string>`, `config?: string`

Fixture, read only: docs/probes/PB7/transcript-run-key.jsonl. Line 1 is the tool call and holds
no run key. Line 2 is its result: `toolUseResult.stdout` opens with
`reverse-text@2026-12-21T19:45:12Z <ledger path>`.

Behaviour to keep in mind:

- The `launch` event is written before the session starts. A refused launch leaves it alone
  in the journal.
- The run key is the first one that opens a line of a tool's stdout, not only the first line.
- No run key yet: return, journal nothing. No recorded event for the session: throw.
- craftory does not remove an inherited `CRAFT_DRIVER_STATE`. The test clears it with
  `vi.stubEnv`, then proves craftory adds none.
- Add no quoting, no runtime check of the transcript's shape, no port or `Engine` type, no
  `--model`.

Surface: the three exports are internal. No barrel, no API report, no README: no surface gate.

### TDD steps

**RED 1: the launch.** Create `test/craft.test.ts` whole. Its tests turn green over three cycles.

```ts
import {
  lstatSync,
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
import { type CraftLaunch, launchCraft, recordRunId } from '../src/craft.ts';
import { readJournal } from '../src/journal.ts';
import { recordEvent } from '../src/recorder.ts';
import { sessionSettings } from '../src/session-settings.ts';
import { calls, stubClaude } from './claude.ts';

const INSTANT = '2026-12-21T09:30:00.000Z';
const SHORT_ID = '92888960';
const FULL_ID = '92888960-5d0c-4b7e-9f43-0c7a3f1f5b11';
const OTHER_FULL_ID = '544e751c-0357-4aa0-aa41-db1a822f8ee5';
const ITEM = 'T-001';
const OTHER_KEY =
  'other-run@2026-12-20T08:00:00Z /toy/.git/craft-runs/other-run.md';
const FIXTURE = readFileSync(
  join(
    import.meta.dirname,
    '..',
    'docs',
    'probes',
    'PB7',
    'transcript-run-key.jsonl',
  ),
  'utf8',
);
const [CALL_LINE = '', RESULT_LINE = ''] = FIXTURE.split('\n');
const KEY_STDOUT: string = JSON.parse(RESULT_LINE).toolUseResult.stdout;

const printed = (stdout: string): string =>
  JSON.stringify({ type: 'user', toolUseResult: { stdout } });

const prompted = (content: string): string =>
  JSON.stringify({ type: 'user', message: { role: 'user', content } });

const LAUNCHES = [
  {
    name: 'a policy',
    settled: { policy: { push: 'always', 'external-send': 'never' } },
    prompt:
      '/craft:run --policy push=always --policy external-send=never T-001',
    flags: ['--policy', 'push=always', '--policy', 'external-send=never'],
  },
  {
    name: 'a policy and a config name',
    settled: { policy: { push: 'always' }, config: 'toy' },
    prompt: '/craft:run --policy push=always --config toy T-001',
    flags: ['--policy', 'push=always', '--config', 'toy'],
  },
  {
    name: 'an empty policy',
    settled: { policy: {} },
    prompt: '/craft:run T-001',
    flags: [],
  },
];
const TRANSCRIPTS = [
  { name: 'the run key opening a stdout', transcript: FIXTURE },
  {
    name: 'other output before the run key',
    transcript: printed(`ls: no such file\n${KEY_STDOUT}`),
  },
  {
    name: "another run's key printed later",
    transcript: `${RESULT_LINE}\n${printed(OTHER_KEY)}\n`,
  },
  {
    name: "another run's key inside an earlier line",
    transcript: `${printed(`see ${OTHER_KEY}`)}\n${RESULT_LINE}\n`,
  },
  {
    name: "another run's key in an earlier prompt",
    transcript: `${prompted(OTHER_KEY)}\n${RESULT_LINE}\n`,
  },
];

describe('craft', () => {
  let root: string;
  let home: string;

  beforeEach(() => {
    root = realpathSync(mkdtempSync(join(tmpdir(), 'craftory-test-')));
    home = join(root, 'home');
    mkdirSync(home);
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(INSTANT);
    vi.stubEnv('CRAFT_DRIVER_STATE', undefined);
  });

  afterEach(() => {
    vi.unstubAllEnvs();
    vi.useRealTimers();
    rmSync(root, { recursive: true, force: true });
  });

  describe('launchCraft', () => {
    let launch: CraftLaunch;

    beforeEach(() => {
      const checkout = join(root, 'checkout');
      mkdirSync(checkout);
      launch = {
        claude: stubClaude(root, 'ok', FULL_ID),
        home,
        project: {
          name: 'toy',
          path: checkout,
          backlog: 'BACKLOG.md',
          engine: 'craft',
          channel: 'slack',
          policy: { push: 'always' },
        },
        item: ITEM,
        stateDir: join(home, 'run-a1'),
      };
    });

    it.each(LAUNCHES)(
      'Given a project with $name, When craft is launched, Then the prompt is $prompt and the journal holds the launch, then the session',
      ({ settled, prompt, flags }) => {
        // Arrange
        const sut = launchCraft;

        // Act
        sut({ ...launch, project: { ...launch.project, ...settled } });

        // Assert
        expect(calls(root)[0]?.args.at(-1)).toBe(prompt);
        expect(readJournal(join(home, 'journal'))).toEqual([
          {
            kind: 'launch',
            prompt,
            flags,
            approvals: settled.policy,
            at: INSTANT,
          },
          {
            kind: 'session',
            name: 'toy-T-001-1',
            shortId: SHORT_ID,
            fullId: FULL_ID,
            at: INSTANT,
          },
        ]);
      },
    );

    it('Given a state directory, When craft is launched, Then the settings are the session settings and their env holds that directory only', () => {
      // Arrange
      const sut = launchCraft;

      // Act
      sut(launch);

      // Assert
      const args = calls(root)[0]?.args ?? [];
      const settings = JSON.parse(args[args.indexOf('--settings') + 1] ?? '');
      expect(settings).toEqual(sessionSettings(home, launch.stateDir));
      expect(settings.env).toEqual({ CRAFT_DRIVER_STATE: launch.stateDir });
    });

    it('Given an untrusted checkout, When craft is launched, Then it throws and the journal holds the launch only', () => {
      // Arrange
      const sut = launchCraft;
      const claude = stubClaude(root, 'untrusted', FULL_ID);

      // Act / Assert
      expect(() => sut({ ...launch, claude })).toThrow(
        'Workspace not trusted.',
      );
      expect(
        readJournal(join(home, 'journal')).map(({ kind }) => kind),
      ).toEqual(['launch']);
    });

    it('Given an environment with no state directory, When craft is launched, Then the environment of claude holds none', () => {
      // Arrange
      const sut = launchCraft;

      // Act
      sut(launch);

      // Assert
      const names = calls(root)[0]?.env;
      expect(names).toContain('PATH');
      expect(names).not.toContain('CRAFT_DRIVER_STATE');
    });
  });

  describe('recordRunId', () => {
    const recordSession = (fullId: string, transcript: string): void => {
      const path = join(root, `${fullId}.jsonl`);
      writeFileSync(path, transcript);
      recordEvent(
        home,
        JSON.stringify({
          session_id: fullId,
          transcript_path: path,
          hook_event_name: 'SessionStart',
        }),
      );
    };

    beforeEach(() => {
      recordSession(OTHER_FULL_ID, printed(OTHER_KEY));
    });

    it.each(TRANSCRIPTS)(
      'Given a transcript with $name, When the run id is recorded, Then the journal holds the run id',
      ({ transcript }) => {
        // Arrange
        const sut = recordRunId;
        recordSession(FULL_ID, transcript);

        // Act
        sut(home, FULL_ID);

        // Assert
        expect(readJournal(join(home, 'journal'))).toEqual([
          { kind: 'run', runId: 'reverse-text', at: INSTANT },
        ]);
      },
    );

    it('Given a transcript with no run key yet, When the run id is recorded, Then the journal stays absent', () => {
      // Arrange
      const sut = recordRunId;
      recordSession(FULL_ID, CALL_LINE);

      // Act
      sut(home, FULL_ID);

      // Assert
      expect(
        lstatSync(join(home, 'journal'), { throwIfNoEntry: false }),
      ).toBeUndefined();
    });

    it('Given a session with no recorded event, When the run id is recorded, Then it throws and names the session', () => {
      // Arrange
      const sut = recordRunId;

      // Act / Assert
      expect(() => sut(home, FULL_ID)).toThrow(
        `no recorded transcript for the session ${FULL_ID}`,
      );
    });
  });
});
```

Run `npx vitest run test/craft.test.ts`. The file fails to load:
`Cannot find module '../src/craft.ts'`.

**GREEN 1.** Create `src/craft.ts` with this much. Some imports and constants wait for cycle 3;
do not run the gate before the end.

```ts
import { readFileSync } from 'node:fs';
import { journalPath } from './home.ts';
import { appendEvent } from './journal.ts';
import { readEvents } from './recorder.ts';
import type { Project } from './registry.ts';
import { launchSession } from './session-host.ts';
import { sessionSettings } from './session-settings.ts';

export type CraftLaunch = {
  readonly claude: string;
  readonly home: string;
  readonly project: Project;
  readonly item: string;
  readonly stateDir: string;
};

type TranscriptEntry = {
  readonly toolUseResult?: { readonly stdout?: string };
};

const RUN_COMMAND = '/craft:run';
const WORD_SEPARATOR = ' ';
const LINE_END = '\n';
const RUN_KEY = /^([a-z0-9][a-z0-9-]*)@\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}Z /m;

const flagsOf = ({ policy, config }: Project): readonly string[] => [
  ...Object.entries(policy).flatMap(([action, verdict]) => [
    '--policy',
    `${action}=${verdict}`,
  ]),
  ...(config === undefined ? [] : ['--config', config]),
];

export const launchCraft = (launch: CraftLaunch): void => {
  const { claude, home, project, item, stateDir } = launch;
  const flags = flagsOf(project);
  const prompt = [RUN_COMMAND, ...flags, item].join(WORD_SEPARATOR);
  appendEvent(journalPath(home), {
    kind: 'launch',
    prompt,
    flags,
    approvals: project.policy,
  });
  launchSession({
    claude,
    home,
    project,
    purpose: item,
    prompt,
    settings: sessionSettings(home, stateDir),
  });
};
```

Same command: 5 pass (three prompts, the settings, the untrusted checkout), 8 fail.

**RED 2: the environment.** Already in the file: "Given an environment with no state directory,
When craft is launched, Then the environment of claude holds none". It fails because the stub
records no `env`: `expect(names).toContain('PATH')` gets `undefined` ("the given combination of
arguments (undefined and string) is invalid").

**GREEN 2.** Record the names, and keep the session host's exact assertion on `args` and `cwd`:

```diff
diff --git a/test/claude-stub.ts b/test/claude-stub.ts
index 6bb83f0..6278d8e 100644
--- a/test/claude-stub.ts
+++ b/test/claude-stub.ts
@@ -21,7 +21,10 @@ const BACKGROUND_DECOY = {
   sessionId: '0badc0de-0000-4000-8000-000000000000',
 };
 
-appendFileSync(record, `${JSON.stringify({ args, cwd: process.cwd() })}\n`);
+appendFileSync(
+  record,
+  `${JSON.stringify({ args, cwd: process.cwd(), env: Object.keys(process.env) })}\n`,
+);
 
 const listing = (): string =>
   JSON.stringify([
diff --git a/test/claude.ts b/test/claude.ts
index 04fc258..7210921 100644
--- a/test/claude.ts
+++ b/test/claude.ts
@@ -4,7 +4,11 @@ import { join } from 'node:path';
 const STUB = join(import.meta.dirname, 'claude-stub.ts');
 const RECORD_FILE = 'calls';
 
-export type Call = { readonly args: readonly string[]; readonly cwd: string };
+export type Call = {
+  readonly args: readonly string[];
+  readonly cwd: string;
+  readonly env: readonly string[];
+};
 
 export const stubClaude = (
   root: string,
diff --git a/test/session-host.test.ts b/test/session-host.test.ts
index 1179344..d308982 100644
--- a/test/session-host.test.ts
+++ b/test/session-host.test.ts
@@ -130,7 +130,7 @@ describe('launchSession', () => {
     sut(given);
 
     // Assert
-    expect(calls(root)).toEqual([
+    expect(calls(root).map(({ args, cwd }) => ({ args, cwd }))).toEqual([
       {
         args: [
           '--bg',
```

Run `npx vitest run test/craft.test.ts test/session-host.test.ts`: the 7 `recordRunId` tests
fail, all others pass.

**RED 3: the run id.** Those 7 tests fail with `sut is not a function`: `src/craft.ts` exports no
`recordRunId`.

**GREEN 3.** Add the journal's third kind:

```diff
diff --git a/src/journal.ts b/src/journal.ts
index 0004d66..ca4890a 100644
--- a/src/journal.ts
+++ b/src/journal.ts
@@ -12,7 +12,8 @@ export type Transition =
       readonly name: string;
       readonly shortId: string;
       readonly fullId: string;
-    };
+    }
+  | { readonly kind: 'run'; readonly runId: string };
 
 export type JournalEvent = Transition & { readonly at: string };
 
```

Append to `src/craft.ts`:

```ts
const transcriptOf = (home: string, fullId: string): string => {
  const path = readEvents(home).find(
    ({ payload }) => payload.session_id === fullId,
  )?.payload.transcript_path;
  if (typeof path !== 'string')
    throw new Error(`no recorded transcript for the session ${fullId}`);
  return path;
};

const stdoutOf = (line: string): string => {
  const entry: TranscriptEntry = JSON.parse(line);
  return entry.toolUseResult?.stdout ?? '';
};

const runIdIn = (transcript: string): string | undefined =>
  readFileSync(transcript, 'utf8')
    .split(LINE_END)
    .filter((line) => line !== '')
    .map((line) => RUN_KEY.exec(stdoutOf(line))?.[1])
    .find((runId) => runId !== undefined);

export const recordRunId = (home: string, fullId: string): void => {
  const runId = runIdIn(transcriptOf(home, fullId));
  if (runId === undefined) return;
  appendEvent(journalPath(home), { kind: 'run', runId });
};
```

Same command: 22 passed.

**REFACTOR.** None: every function is under 20 lines (`launchCraft` has 19).

### Gate

`npm test` (125 tests)

### Commit

`feat: launch craft on an item and journal its run id from the transcript`

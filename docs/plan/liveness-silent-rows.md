# Plan — liveness-silent-rows

> Source: design doc `docs/design/liveness-silent-rows.md` · Rulings `R-128 to R-133`
> The plan is the implementation script AND the knowledge handoff. Part agents start
> with zero context: whatever a part block omits is paid later as agent rediscovery.
> `plan-lint.sh` enforces the schema below — the plan phase cannot close without it.

Two parts, one after the other, in one working tree and one PR. Each ends on a green gate.

```
Part 1  two reads: livenessOf (the listing), eventsOf (the events of one session)   R1, half of R2
Part 2  silenceOf gives the line of a row, start prints it when it changes          R2 to R6
```

Why two: one part would hold nine files, over the ceiling of six. After Part 1 the two reads have no caller;
Part 2 calls both.

Both parts were built in a throwaway copy, with these tests. Each RED reason and each test count is the one
observed. Stryker on the changed lines killed 77 mutants of 77.

Rules, for each part:

- Write the RED tests of a cycle, see each stated failure, then write its GREEN. A `GUARD` passes already:
  write it with the others, and expect no failure.
- Vitest does not check types. At a RED the type check can fail; the gate runs at the end of the part.
- No backlog, ruling, phase or probe number as a reference in code, comments, test titles or the commit. Ids
  as fixture data and the fixture path are fine. No suppression comment, no `any`.
- A comment only says why. A function has at most 20 lines, a nesting of at most 2, and no boolean parameter.
- No real wait: fake timers and stubs only. In src, a wait goes through `delay()` of src/start.ts.
- Titles are Given/When/Then, the body is AAA, the subject is `sut`.
- Do not run `craftory.ts` by hand: it would use your real home and launch a paid session. Do not call the
  real `gh` or `claude`.
- Give `--no-ext-diff` to `git diff` and `git show`. Stage the files of the part by name. The commit is one
  line, with no body and no trailer.
- Do not edit BACKLOG.md or the docs. Do not edit a test helper that the part does not name.
- Every new export is **internal**: the package is private and has no barrel, and the command line does not
  change. So there is no surface gate to pay.
- CI mutates all of src. Each literal, boundary and branch below has a test that names it: keep them all.

`npm test` prints `Error: no project is registered at …`: a present test of the command line does that. It is
not a failure.

## Part 1 — Read the liveness and the events of one session

### Context

- `src/session-host.ts`: `ListedSession` (today `{ id?, sessionId? }`) gains `pid`. New: `Liveness`,
  `EMPTY_LISTING`, `livenessOf(claude, fullId)`. `LISTING` is there: `['agents', '--json', '--all']`.
  `runClaude`, `fullIdOf`, `launchSession` and `stopSession` do not change: the listing of the launch still
  throws.
- `src/recorder.ts`: `HookPayload` (today `Readonly<Record<string, unknown>>`) gains `background_tasks`. New:
  `BackgroundTask`, `eventsOf(home, fullId)`. `readEvents(home)` does not change: it still throws `ENOENT`
  with no file, and `recordRunId` in src/craft.ts relies on it.
- `test/claude-stub.ts`: the listing of the stub.
- `test/session-host.test.ts`: new `describe('livenessOf')` at the end of the file.
- `test/recorder.test.ts`: new `describe('eventsOf')`, last inside `describe('recorder')`, after `readEvents`.

What the code must hold:

- Only `pid` decides. `status` and `state` are not read.
- A command that fails, or is not found, or prints nothing, gives `unknown`. `spawnSync` does not throw:
  `stdout` is then `null` or empty. Output that is not JSON still throws.
- The entry is found by the **full** id.

Helpers, read-only: test/claude.ts has `stubClaude(root, mode, fullId): string`, the path of the stub, and
`calls(root)`, each call with `args` and `cwd`. A second `stubClaude` on the same root changes the mode, and
keeps the record of the calls. In test/session-host.test.ts, `FULL_ID` and `LISTING_ARGS` are there. In
test/recorder.test.ts, `home`, `INSTANT` and the fake date are there.

### TDD steps

`npx vitest run test/session-host.test.ts test/recorder.test.ts`. 7 tests fail.

**Set the stub up first** (`test/claude-stub.ts`). Nothing in src reads `pid` yet, so the 362 present tests
stay green. Run them once after this step.

```ts
// A listed session keeps its entry after its process ended, without these two.
const PROCESS = mode === 'exited' ? {} : { pid: 4343, status: 'busy' };
```

- `PROCESS` goes above `listing`. The entry of the session gains `...PROCESS` after `sessionId: fullId`.
- Mode `gap` prints nothing on `agents`. The line becomes, on one line as the formatter wants it:
  `if (args[0] === 'agents') process.stdout.write(mode === 'gap' ? '' : listing());`
- The decoys stay as they are. The interactive one holds a `pid`: it catches a search that does not compare
  the id.

**RED 1 — the liveness** (`test/session-host.test.ts`). Import `livenessOf`. The 5 tests fail with
`TypeError: sut is not a function`.

```ts
describe('livenessOf', () => {
  let root: string;

  beforeEach(() => {
    root = realpathSync(mkdtempSync(join(tmpdir(), 'craftory-test-')));
  });

  afterEach(() => {
    rmSync(root, { recursive: true, force: true });
  });

  it.each([
    { given: 'a session listed with a pid', mode: 'ok', expected: 'alive' },
    {
      given: 'a session listed without a pid',
      mode: 'exited',
      expected: 'dead',
    },
    {
      given: 'a session the listing lacks',
      mode: 'unlisted',
      expected: 'unknown',
    },
    { given: 'an empty listing', mode: 'gap', expected: 'unknown' },
  ])(
    'Given $given, When its liveness is read, Then it is $expected',
    ({ mode, expected }) => {
      // Arrange
      const sut = livenessOf;

      // Act
      const result = sut(stubClaude(root, mode, FULL_ID), FULL_ID);

      // Assert
      expect(result).toBe(expected);
      expect(calls(root).map(({ args }) => args)).toEqual([LISTING_ARGS]);
    },
  );

  it('Given a missing claude, When the liveness of a session is read, Then it is unknown', () => {
    // Arrange
    const sut = livenessOf;

    // Act
    const result = sut(join(root, 'missing'), FULL_ID);

    // Assert
    expect(result).toBe('unknown');
  });
});
```

**GREEN 1** (`src/session-host.ts`). Import `spawnSync` beside `execFileSync`.

```ts
export type Liveness = 'alive' | 'dead' | 'unknown';

type ListedSession = {
  readonly id?: string;
  readonly sessionId?: string;
  readonly pid?: number;
};

const EMPTY_LISTING = '[]';

// The listing at times prints nothing while the session lives.
export const livenessOf = (claude: string, fullId: string): Liveness => {
  const { stdout } = spawnSync(claude, LISTING, { encoding: 'utf8' });
  const listed: readonly ListedSession[] = JSON.parse(stdout || EMPTY_LISTING);
  const session = listed.find(({ sessionId }) => sessionId === fullId);
  if (session === undefined) return 'unknown';
  return session.pid === undefined ? 'dead' : 'alive';
};
```

**RED 2 — the events of one session** (`test/recorder.test.ts`). Import `eventsOf`. The 2 tests fail with
`TypeError: sut is not a function`.

```ts
describe('eventsOf', () => {
  it('Given the events of two sessions, When the events of one are read, Then only its events are given, in order', () => {
    // Arrange
    const sut = eventsOf;
    const first = { session_id: 's-1', hook_event_name: 'PreToolUse' };
    const other = { session_id: 's-2', hook_event_name: 'Stop' };
    const last = { session_id: 's-1', hook_event_name: 'Stop' };
    for (const payload of [first, other, last])
      recordEvent(home, JSON.stringify(payload));

    // Act
    const result = sut(home, 's-1');

    // Assert
    expect(result).toEqual([
      { at: INSTANT, payload: first },
      { at: INSTANT, payload: last },
    ]);
  });

  it('Given no recorded event, When the events of a session are read, Then there is none', () => {
    // Arrange
    const sut = eventsOf;

    // Act
    const result = sut(home, 's-1');

    // Assert
    expect(result).toEqual([]);
  });
});
```

**GREEN 2** (`src/recorder.ts`). Import `lstatSync`. The absent file is seen as `readJournalSoFar` of
src/journal.ts sees it.

```ts
export type BackgroundTask = { readonly description: string };
export type HookPayload = Readonly<Record<string, unknown>> & {
  readonly background_tasks?: readonly BackgroundTask[];
};

export const eventsOf = (
  home: string,
  fullId: string,
): readonly RecordedEvent[] => {
  const events = join(home, EVENTS_FILE);
  if (lstatSync(events, { throwIfNoEntry: false }) === undefined) return [];
  return readEvents(home).filter(
    ({ payload }) => payload.session_id === fullId,
  );
};
```

**REFACTOR.** None.

### Gate

`npm test`: type check, lint, 369 tests, coverage green.

### Commit

`feat(session): read the liveness and the events of one session`

## Part 2 — start says on which row a silent run stands

### Context

- `src/silence.ts`, new: `silenceOf(claude, home, { name, fullId }): string | undefined`.
- `src/start.ts`: `handedOff` is replaced, and its caller `build` does not change. New: `POLLS_PER_LOOK`,
  `silentRun`, `silentRunAtNextLook`. Today:

  ```ts
  const handedOff = async (
    { home, project }: Start,
    stateDir: string,
  ): Promise<void> => {
    while (!holdsStatus(stateDir) && openRun(home, project.path) !== undefined)
      await delay(POLL_INTERVAL_MS);
  };
  ```

- `test/silence.test.ts`, new.
- `test/start.test.ts`: new `describe('a run with no status')`, last inside `describe('start')`.
- `test/pause.test.ts`: the last test is extended.

From Part 1: `livenessOf(claude, fullId): 'alive' | 'dead' | 'unknown'` in src/session-host.ts;
`eventsOf(home, fullId)` and the type `BackgroundTask` in src/recorder.ts; the modes `exited` (listed, no
`pid`) and `gap` (an empty listing) of the stub. `printable(text)` in src/printable.ts turns each run of
control characters into one space, and trims. `openRun(home, path)` in src/start.ts gives the open run, with
its `name` and `fullId`, and undefined after a `status` or a `blocked` line.

The three lines, to the byte:

```
toy-T-001-1 waits on a background task: <description>
toy-T-001-1 may be alive or dead: the session listing does not show it
toy-T-001-1 is dead, with no status
```

What the code must hold:

- Liveness comes first: the last `Stop` of a dead session still names its task as running.
- The last event **with no `agent_id`** tells where the main thread stands. The events of a sub-agent carry the
  `session_id` of the parent, and their own `agent_id`. Its `SubagentStop` also holds `background_tasks`.
- With several tasks, the first one is named. A task's `status` and `type` are not read.
- A live session with no task in flight gives undefined, and nothing is printed.
- A line is printed when it differs from the last look. A look with no line resets it, so the same row is said
  again after a gap.
- A look is at each tenth poll: the first at 10 s, none at 9 s. The status and the `blocked` line are still
  read at each poll, so a hand-off is seen within 1 s. There is one timer.
- No row stops, resumes or journals anything.

The fixture docs/probes/PB12/events-t003.jsonl has 307 lines, all `{ at, payload }` and all of the session
`0a8cdda2-9f00-4096-a4be-0dbcfe47995b`. `recordEvent(home, JSON.stringify(payload))` replays one. Line numbers
start at 1, and a test records all the lines up to its own:

| Line | Event | `agent_id` | `background_tasks` | Says |
|---|---|---|---|---|
| 6 | `PreToolUse` | none | — | nothing |
| 34 | `Stop` | none | `Design capitalize function` | the wait |
| 35 | `PostToolUse` | `a7e00773686aa29f4` | — | the wait |
| 63 | `SubagentStop` | the same | `Design capitalize function` | the wait |
| 65 | `UserPromptSubmit`, the answer | none | — | nothing |
| 109 | `Stop` | none | `[]` | nothing |

### TDD steps

`npx vitest run test/silence.test.ts test/start.test.ts test/pause.test.ts`.

**RED 1 — the line of a row** (`test/silence.test.ts`, new, 11 tests). The file fails to load:
`Cannot find module '../src/silence.ts'`.

```ts
import {
  mkdirSync,
  mkdtempSync,
  readFileSync,
  realpathSync,
  rmSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { recordEvent } from '../src/recorder.ts';
import { silenceOf } from '../src/silence.ts';
import { stubClaude } from './claude.ts';

const FULL_ID = '0a8cdda2-9f00-4096-a4be-0dbcfe47995b';
const OTHER_ID = '12c837a3-f304-4644-9e1c-05cca156f1da';
const NAME = 'toy-T-003-1';
const SESSION = { name: NAME, fullId: FULL_ID };
const WAIT = `${NAME} waits on a background task: Design capitalize function`;
const EVENTS = join(
  import.meta.dirname,
  '..',
  'docs',
  'probes',
  'PB12',
  'events-t003.jsonl',
);
const PAYLOADS = readFileSync(EVENTS, 'utf8')
  .split('\n')
  .filter((line) => line !== '')
  .map((line) => JSON.stringify(JSON.parse(line).payload));
const LINE_OF = {
  runningTurn: 6,
  stopWithTask: 34,
  toolOfSubagent: 35,
  stopOfSubagent: 63,
  answer: 65,
  stopWithNoTask: 109,
};

describe('silenceOf', () => {
  let root: string;
  let home: string;

  const recordUpTo = (line: number): void => {
    for (const payload of PAYLOADS.slice(0, line)) recordEvent(home, payload);
  };

  const recordStop = (
    fullId: string,
    ...descriptions: readonly string[]
  ): void =>
    recordEvent(
      home,
      JSON.stringify({
        session_id: fullId,
        hook_event_name: 'Stop',
        background_tasks: descriptions.map((description) => ({ description })),
      }),
    );

  beforeEach(() => {
    root = realpathSync(mkdtempSync(join(tmpdir(), 'craftory-test-')));
    home = join(root, 'home');
    mkdirSync(home);
  });

  afterEach(() => {
    rmSync(root, { recursive: true, force: true });
  });

  it.each([
    { given: 'a turn end with a live task', line: LINE_OF.stopWithTask },
    { given: 'a tool of the sub-agent', line: LINE_OF.toolOfSubagent },
    { given: 'the end of the sub-agent', line: LINE_OF.stopOfSubagent },
  ])(
    'Given a live session whose last event is $given, When its silence is read, Then it waits on that task',
    ({ line }) => {
      // Arrange
      const sut = silenceOf;
      recordUpTo(line);

      // Act
      const result = sut(stubClaude(root, 'ok', FULL_ID), home, SESSION);

      // Assert
      expect(result).toBe(WAIT);
    },
  );

  it.each([
    { given: 'a tool of a running turn', line: LINE_OF.runningTurn },
    { given: 'the answer of the sub-agent', line: LINE_OF.answer },
    { given: 'a turn end with no task', line: LINE_OF.stopWithNoTask },
    { given: 'not recorded', line: 0 },
  ])(
    'Given a live session whose last event is $given, When its silence is read, Then nothing is said',
    ({ line }) => {
      // Arrange
      const sut = silenceOf;
      recordUpTo(line);

      // Act
      const result = sut(stubClaude(root, 'ok', FULL_ID), home, SESSION);

      // Assert
      expect(result).toBeUndefined();
    },
  );

  it.each([
    {
      given: 'a dead session',
      mode: 'exited',
      expected: `${NAME} is dead, with no status`,
    },
    {
      given: 'an empty listing',
      mode: 'gap',
      expected: `${NAME} may be alive or dead: the session listing does not show it`,
    },
  ])(
    'Given $given whose last turn end holds a live task, When its silence is read, Then the task is not named',
    ({ mode, expected }) => {
      // Arrange
      const sut = silenceOf;
      recordUpTo(LINE_OF.stopWithTask);

      // Act
      const result = sut(stubClaude(root, mode, FULL_ID), home, SESSION);

      // Assert
      expect(result).toBe(expected);
    },
  );

  it('Given a live task of another session, When the silence of a live session is read, Then nothing is said', () => {
    // Arrange
    const sut = silenceOf;
    recordStop(FULL_ID);
    recordStop(OTHER_ID, 'Design');

    // Act
    const result = sut(stubClaude(root, 'ok', FULL_ID), home, SESSION);

    // Assert
    expect(result).toBeUndefined();
  });

  it('Given two live tasks and control characters in the first, When the silence is read, Then the first is named on one line with none', () => {
    // Arrange
    const sut = silenceOf;
    recordStop(FULL_ID, '\u001b[31mDesign\r\nit\u009b0m', 'Plan');

    // Act
    const result = sut(stubClaude(root, 'ok', FULL_ID), home, SESSION);

    // Assert
    expect(result).toBe(`${NAME} waits on a background task: [31mDesign it 0m`);
  });
});
```

**GREEN 1** (`src/silence.ts`).

```ts
import { printable } from './printable.ts';
import { type BackgroundTask, eventsOf } from './recorder.ts';
import { livenessOf } from './session-host.ts';

type Session = { readonly name: string; readonly fullId: string };

// The hooks of a sub-agent carry the session id of its parent, and its own agent id.
const taskInFlight = (
  home: string,
  fullId: string,
): BackgroundTask | undefined =>
  eventsOf(home, fullId).findLast(
    ({ payload }) => payload.agent_id === undefined,
  )?.payload.background_tasks?.[0];

// Undefined when no sign says more: the absence of a status alone decides nothing.
export const silenceOf = (
  claude: string,
  home: string,
  { name, fullId }: Session,
): string | undefined => {
  const liveness = livenessOf(claude, fullId);
  if (liveness === 'dead') return `${name} is dead, with no status`;
  if (liveness === 'unknown')
    return `${name} may be alive or dead: the session listing does not show it`;
  const task = taskInFlight(home, fullId);
  if (task === undefined) return undefined;
  return `${name} waits on a background task: ${printable(task.description)}`;
};
```

**RED 2 — start says it** (`test/start.test.ts`, 5 tests). `recordEvent` joins the import of `readEvents`. Below
`POLL_MS`:

```ts
const LOOK_MS = 10 * POLL_MS;
const UNSEEN =
  'toy-T-001-1 may be alive or dead: the session listing does not show it';
const DEAD = 'toy-T-001-1 is dead, with no status';
```

| Test | Fails with |
|---|---|
| a live session | `expected [ '--bg', 'agents' ] to deeply equal [ '--bg', 'agents', 'agents' ]`: no look |
| an empty listing; a dead session | `expected [] to deeply equal [ Array(1) ]`: nothing is printed |
| the listing is empty once more | `expected [] to deeply equal [ …(2) ]`: the same |
| one task then another | the same |

The first `agents` call is the one of the launch. `endTurn` comes before the tasks in the last test: the end of
a run reads the transcript path from the first event of the session.

```ts
describe('a run with no status', () => {
  const nextLook = () => vi.advanceTimersByTimeAsync(LOOK_MS);
  const printed = () => vi.mocked(console.log).mock.calls.flat();
  const commands = () => calls(root).map(({ args }) => args[0]);
  const waitOn = (description: string) =>
    recordEvent(
      home,
      JSON.stringify({
        session_id: FULL_ID,
        hook_event_name: 'Stop',
        background_tasks: [{ description }],
      }),
    );
  const finish = async (ended: Promise<void>) => {
    endTurn(launchArgs(), FULL_ID);
    writeStatus(launchArgs(), `FINISHED ${URL}\n`);
    await nextPoll();
    await ended;
  };

  it('Given a live session, When start polls for the status, Then it reads the listing at each tenth poll and prints nothing', async () => {
    // Arrange
    const sut = start;

    // Act
    const ended = sut(run);
    await vi.advanceTimersByTimeAsync(LOOK_MS - 1);
    const beforeTenth = commands();
    await vi.advanceTimersByTimeAsync(1);
    const atTenth = commands();
    await nextLook();

    // Assert
    expect(beforeTenth).toEqual(['--bg', 'agents']);
    expect(atTenth).toEqual(['--bg', 'agents', 'agents']);
    expect(commands()).toEqual(['--bg', 'agents', 'agents', 'agents']);
    expect(printed()).toEqual([]);
    await finish(ended);
  });

  it.each([
    { given: 'an empty listing', mode: 'gap', line: UNSEEN },
    { given: 'a dead session', mode: 'exited', line: DEAD },
  ])(
    'Given $given for two looks, When start polls for the status, Then it says so once, only reads the listing, journals nothing and still ends the run at the next poll',
    async ({ mode, line }) => {
      // Arrange
      const sut = start;
      const ended = sut(run);
      await launched();
      stubClaude(root, mode, FULL_ID);

      // Act
      await nextLook();
      await nextLook();

      // Assert
      expect(printed()).toEqual([line]);
      expect(commands()).toEqual(['--bg', 'agents', 'agents', 'agents']);
      expect(kinds()).toEqual(['start', 'launch', 'session']);
      expect(vi.getTimerCount()).toBe(1);
      await finish(ended);
      expect(kinds()).toContain('done');
    },
  );

  it('Given a session the listing shows again, When the listing is empty once more, Then start says it again and prints nothing between', async () => {
    // Arrange
    const sut = start;
    const ended = sut(run);
    await launched();

    // Act
    for (const mode of ['gap', 'ok', 'gap']) {
      stubClaude(root, mode, FULL_ID);
      await nextLook();
    }

    // Assert
    expect(printed()).toEqual([UNSEEN, UNSEEN]);
    await finish(ended);
  });

  it('Given a live session that waits on one task then on another, When start polls for the status, Then each task is said once', async () => {
    // Arrange
    const sut = start;
    const ended = sut(run);
    await launched();
    endTurn(launchArgs(), FULL_ID);

    // Act
    for (const description of ['Design', 'Design', 'Plan']) {
      waitOn(description);
      await nextLook();
    }

    // Assert
    expect(printed()).toEqual([
      'toy-T-001-1 waits on a background task: Design',
      'toy-T-001-1 waits on a background task: Plan',
    ]);
    await finish(ended);
  });
});
```

**GUARD — a cut run is looked at no more** (`test/pause.test.ts`). It passes already: the `blocked` line ends the
wait. It keeps the new look from following a session that craftory stopped. The last test, `Given a start that
waits for the hand-off, When the run is cut`, is renamed `…, Then start fails on the blocked item and looks at
the session no more`. From its `// Act` on, up to its two present expectations on `stops()` and `kinds()`, which
stay:

```ts
// Act
sut(claude, home, cloned);
await vi.advanceTimersByTimeAsync(POLL_MS);
await ended;
stubClaude(root, 'exited', FULL_ID);
await vi.advanceTimersByTimeAsync(20 * POLL_MS);

// Assert
expect(calls(root).map(({ args }) => args[0])).toEqual([
  '--bg',
  'agents',
  'stop',
]);
expect(console.log).not.toHaveBeenCalledWith(
  expect.stringContaining('is dead'),
);
```

**GREEN 2** (`src/start.ts`). Import `silenceOf`. `POLLS_PER_LOOK` goes below `POLL_INTERVAL_MS`.

```ts
const POLLS_PER_LOOK = 10;

const silentRun = (
  { home, project }: Start,
  stateDir: string,
): OpenRun | undefined =>
  holdsStatus(stateDir) ? undefined : openRun(home, project.path);

const silentRunAtNextLook = async (
  run: Start,
  stateDir: string,
): Promise<OpenRun | undefined> => {
  let open = silentRun(run, stateDir);
  for (let poll = 0; poll < POLLS_PER_LOOK && open !== undefined; poll += 1) {
    await delay(POLL_INTERVAL_MS);
    open = silentRun(run, stateDir);
  }
  return open;
};

const handedOff = async (run: Start, stateDir: string): Promise<void> => {
  let told: string | undefined;
  let open = await silentRunAtNextLook(run, stateDir);
  while (open !== undefined) {
    const silence = silenceOf(run.claude, run.home, open);
    if (silence !== undefined && silence !== told) console.log(silence);
    told = silence;
    open = await silentRunAtNextLook(run, stateDir);
  }
};
```

No present expectation changes: no present test waits ten polls with an open run.

**REFACTOR.** None.

### Gate

`npm test`: type check, lint, 385 tests, coverage green.

### Commit

`feat(start): say when a silent run waits, is dead or cannot be seen`

import { once } from 'node:events';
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
import type * as Journal from '../src/journal.ts';
import { appendEvent, readJournal, type Transition } from '../src/journal.ts';
import { cutRun } from '../src/pause.ts';
import { recordEvent } from '../src/recorder.ts';
import { type Start, start } from '../src/start.ts';
import { NO_HOLD } from './caffeinate.ts';
import { calls, keepCheck, stubClaude } from './claude.ts';
import { stubGh } from './gh.ts';
import { createAuthor, git, publish, remoteIn } from './git.ts';
import { startProcess } from './process.ts';
import { APPROVALS, CAPS, promptOf } from './scene.ts';
import { writeTranscript } from './session.ts';

type Cut = { readonly line: number; readonly when: 'before' | 'after' };

const FULL_ID = '92888960-5d0c-4b7e-9f43-0c7a3f1f5b11';
// Over the highest pid of macOS and of Linux: no process can have it.
const NO_PROCESS = 99_999_999;
const ITEMS = ['T-001', 'T-002', 'T-003'];
const KILLED = 'craftory is killed';
const NAME = 'toy-T-001-1';
const POLL_MS = 1000;
const MAX_POLLS = 60;
const LATE_MS = 8 * POLL_MS;
const PULL_REQUEST = 'https://example.test/toy/pull/1';
const HAND_OFF_LINES = 14;
const ELECTION_LINE = 11;
const cutting = vi.hoisted(
  (): { cut: Cut | undefined; lines: number; last: string } => ({
    cut: undefined,
    lines: 0,
    last: '',
  }),
);

// Nothing in src catches: a throw at a line leaves what a kill there leaves.
vi.mock('../src/journal.ts', async (original) => {
  const real = await original<typeof Journal>();
  const killAt = (when: Cut['when'], kind: string): void => {
    if (cutting.cut?.when !== when || cutting.cut.line !== cutting.lines)
      return;
    cutting.last = kind;
    throw new Error(KILLED);
  };
  return {
    ...real,
    appendEvent: (journal: string, transition: Transition) => {
      cutting.lines += 1;
      killAt('before', transition.kind);
      real.appendEvent(journal, transition);
      killAt('after', transition.kind);
    },
  };
});

const CUTS = Array.from(
  { length: HAND_OFF_LINES },
  (_, index) => index + 1,
).flatMap((line): readonly Cut[] => [
  { line, when: 'before' },
  { line, when: 'after' },
]);

const STATUS = { kind: 'unknown', line: 'cut' } as const;
const REFUSED = { item: 'T-001', reason: 'cut' } as const;
const OUTCOMES = [
  (path: string): Transition => ({ kind: 'blocked', path, ...REFUSED }),
  (path: string): Transition => ({
    kind: 'capped',
    path,
    tokens: 20,
    ...REFUSED,
  }),
  (path: string): Transition => ({ kind: 'halted', path, ...REFUSED }),
  (path: string): Transition => ({
    kind: 'awaiting-merge',
    path,
    item: 'T-001',
    url: PULL_REQUEST,
  }),
].map((outcome) => ({ outcome, kind: outcome('').kind }));
const CLOSINGS = [
  {
    cause: 'status' as const,
    runIds: 1,
    closing: (path: string): readonly Transition[] => [
      { kind: 'status', path, status: STATUS },
    ],
  },
  {
    cause: 'pause' as const,
    runIds: 0,
    closing: (): readonly Transition[] => [],
  },
];

// A script in the place of claude, sound for the version of the kept check.
const VERSIONED = '#!/bin/sh\n[ "$1" = --version ] && echo 2.1.358 && exit 0\n';

describe('a hand-off', () => {
  let root: string;
  let home: string;
  let run: Start;

  const append = (event: Transition) =>
    appendEvent(join(home, 'journal'), event);
  const journal = () => readJournal(join(home, 'journal'));
  const kinds = () => journal().map(({ kind }) => kind);
  const launchIn = (
    stateDir: string,
    item = 'T-001',
    name = NAME,
    prompt = `/craft:run ${item}`,
  ): Transition => ({
    kind: 'launch',
    path: run.project.path,
    item,
    name,
    prompt,
    flags: [],
    approvals: {},
    stateDir,
  });
  const sessionOf = (name: string, shortId: string): Transition => ({
    kind: 'session',
    path: run.project.path,
    name,
    shortId,
    fullId: FULL_ID,
  });
  const recordTurn = () => {
    recordEvent(
      home,
      JSON.stringify({
        session_id: FULL_ID,
        transcript_path: writeTranscript(root),
      }),
    );
  };
  // The lines of another start come while this command answers.
  const answerLate = (
    command: string,
    answer: string,
    events: readonly Transition[],
  ) => {
    const lines = join(root, 'meanwhile');
    const at = new Date().toISOString();
    writeFileSync(
      lines,
      events.map((event) => `${JSON.stringify({ ...event, at })}\n`).join(''),
    );
    writeFileSync(
      command,
      `${VERSIONED}cat '${lines}' >> '${join(home, 'journal')}'\n: > '${lines}'\necho '${answer}'\n`,
    );
  };
  // A kill can make `claude stop` run again: a stop right after the same stop counts once.
  const spent = () =>
    calls(root)
      .filter(({ args }) => args[0] !== 'agents')
      .map(({ args }) => (args[0] === 'stop' ? args.join(' ') : args.at(-1)))
      .filter(
        (command, index, all) =>
          !command?.startsWith('stop ') || command !== all[index - 1],
      );
  const toEnd = async (started: Promise<void>): Promise<string> => {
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
      await vi.advanceTimersByTimeAsync(POLL_MS);
    return end ?? 'still waiting';
  };

  beforeEach(() => {
    root = realpathSync(mkdtempSync(join(tmpdir(), 'craftory-test-')));
    home = join(root, 'home');
    mkdirSync(home);
    keepCheck(home);
    publish(
      createAuthor(root, 'main'),
      'BACKLOG.md',
      ITEMS.map((id) => `- [ ] **${id}** Item\n  - deps: none\n`).join(''),
    );
    const path = join(root, 'toy');
    git(root, 'clone', remoteIn(root), path);
    vi.useFakeTimers({ toFake: ['Date', 'setTimeout'] });
    vi.spyOn(console, 'log').mockReturnValue();
    run = {
      ...NO_HOLD,
      claude: stubClaude(root, 'faithful', FULL_ID),
      gh: stubGh(root, {
        state: 'MERGED',
        url: PULL_REQUEST,
      }),
      home,
      project: {
        name: 'toy',
        path,
        backlog: 'BACKLOG.md',
        engine: 'craft',
        channel: 'remote-control',
        policy: APPROVALS,
        caps: CAPS,
      },
      item: undefined,
    };
    cutting.cut = undefined;
    for (const item of ITEMS)
      append({ kind: 'accept', path, item, origin: 'cli' });
    cutting.lines = 0;
  });

  afterEach(() => {
    vi.useRealTimers();
    vi.restoreAllMocks();
    rmSync(root, { recursive: true, force: true });
  });

  it.each(CUTS)(
    'Given craftory killed $when line $line of its journal, When it is started again, Then each item has one session, stopped before the next, and the elected item is second',
    async (cut) => {
      // Arrange
      const sut = start;
      cutting.cut = cut;
      const killed = await toEnd(sut(run));
      const kindsBefore = kinds().slice(ITEMS.length).join(' ');
      cutting.cut = undefined;

      // Act
      const ended = await toEnd(sut(run));

      // Assert
      const seen = {
        killed,
        ended,
        spent: spent(),
        statuses: kinds().filter((kind) => kind === 'status').length,
        done: kinds().filter((kind) => kind === 'done').length,
        elections: kinds().filter((kind) => kind === 'election').length,
      };
      expect(seen, `${cutting.last} | ${kindsBefore}`).toEqual({
        killed: KILLED,
        ended: 'ended',
        spent: [
          promptOf('T-001'),
          'stop aaaaaaa1',
          promptOf('T-003'),
          'stop aaaaaaa2',
          promptOf('T-002'),
          'stop aaaaaaa3',
        ],
        statuses: 3,
        done: 3,
        elections: 1,
      });
    },
  );

  it('Given an elected item that is not launched yet, When start is asked for another item, Then that item is built first and the elected one stays accepted', async () => {
    // Arrange
    const sut = start;
    cutting.cut = { line: ELECTION_LINE, when: 'after' };
    await toEnd(sut(run));
    cutting.cut = undefined;

    // Act
    const ended = await toEnd(sut({ ...run, item: 'T-002' }));

    // Assert
    expect(cutting.last).toBe('election');
    expect(ended).toBe('ended');
    expect(spent()).toEqual([
      promptOf('T-001'),
      'stop aaaaaaa1',
      promptOf('T-002'),
      'stop aaaaaaa2',
      promptOf('T-003'),
      'stop aaaaaaa3',
    ]);
  });

  describe('a launch with no session line', () => {
    const LISTED = JSON.stringify([
      { id: '0badc0de', sessionId: 'x' },
      { name: NAME, id: '92888960', sessionId: FULL_ID, pid: NO_PROCESS },
    ]);
    const list = (listing: string) =>
      writeFileSync(
        run.claude,
        `${VERSIONED}echo "$1" >> '${join(root, 'commands')}'\n[ "$1" = agents ] && cat <<'EOF'\n${listing}\nEOF\n`,
      );
    const commands = () =>
      readFileSync(join(root, 'commands'), 'utf8').trimEnd().split('\n');

    beforeEach(() => {
      append(launchIn(join(root, 'run-1')));
    });

    it('Given its session at work, When start is asked twice, Then its session line is written once and nothing is launched', async () => {
      // Arrange
      const sut = start;
      list(LISTED);

      // Act
      const first = await toEnd(sut(run));
      const second = await toEnd(sut(run));

      // Assert
      expect([first, second]).toEqual(['still waiting', 'still waiting']);
      expect(new Set(commands())).toEqual(new Set(['agents']));
      expect(journal().filter(({ kind }) => kind === 'session')).toEqual([
        {
          kind: 'session',
          path: run.project.path,
          name: NAME,
          shortId: '92888960',
          fullId: FULL_ID,
          at: expect.any(String),
        },
      ]);
    });

    it('Given a listing that prints nothing, When start is asked, Then it throws, launches nothing and leaves the hand-off as it is', async () => {
      // Arrange
      const sut = start;
      list('');
      const before = kinds();

      // Act
      const end = await toEnd(sut(run));

      // Assert
      expect(end).toContain('JSON');
      expect(commands()).toEqual(['agents']);
      expect(kinds()).toEqual([...before, 'start']);
    });

    it('Given a session that is listed late, When start looks for it, Then it is found and nothing is launched', async () => {
      // Arrange
      const sut = start;
      list('[]');

      // Act
      const started = sut(run);
      started.catch(() => undefined);
      await vi.advanceTimersByTimeAsync(LATE_MS);
      list(LISTED);
      const end = await toEnd(started);

      // Assert
      expect(end).toBe('still waiting');
      expect(new Set(commands())).toEqual(new Set(['agents']));
      expect(console.log).toHaveBeenCalledWith(
        `${NAME} may have started: looking for it`,
      );
    });

    it('Given another start that settles the hand-off meanwhile, When this one goes on, Then it launches the item', async () => {
      // Arrange
      const sut = start;
      list('[]');

      // Act
      const started = sut(run);
      started.catch(() => undefined);
      await vi.advanceTimersByTimeAsync(LATE_MS);
      append({
        kind: 'settled',
        path: run.project.path,
        stateDir: join(root, 'run-1'),
      });
      stubClaude(root, 'faithful', FULL_ID);
      const end = await toEnd(started);

      // Assert
      expect(end).toBe('ended');
      expect(spent()[0]).toBe(promptOf('T-001'));
    });

    it('Given another start that launches meanwhile, When this one ends its look, Then it launches nothing', async () => {
      // Arrange
      const sut = start;
      list('[]');

      // Act
      const started = sut(run);
      started.catch(() => undefined);
      await vi.advanceTimersByTimeAsync(LATE_MS);
      append(launchIn(join(root, 'run-2')));
      const end = await toEnd(started);

      // Assert
      expect(end).toBe(`an item is building: ${NAME}`);
      expect(new Set(commands())).toEqual(new Set(['agents']));
      expect(kinds()).not.toContain('settled');
    });

    it('Given another start that writes the session line meanwhile, When this one ends its look, Then the line is there once', async () => {
      // Arrange
      const sut = start;
      list('[]');

      // Act
      const started = sut(run);
      started.catch(() => undefined);
      await vi.advanceTimersByTimeAsync(LATE_MS);
      append(sessionOf(NAME, '92888960'));
      list(LISTED);
      const end = await toEnd(started);

      // Assert
      expect(end).toBe('still waiting');
      expect(kinds().filter((kind) => kind === 'session')).toHaveLength(1);
    });

    it('Given another start that ends the run and launches the next item during a listing, When this one finds the session, Then it does not write its line after that launch', async () => {
      // Arrange
      const sut = start;
      const next = 'toy-T-002-2';
      const others = [
        sessionOf(NAME, '92888960'),
        {
          kind: 'settled',
          path: run.project.path,
          stateDir: join(root, 'run-1'),
        } as const,
        launchIn(join(root, 'run-2'), 'T-002', next),
      ];
      const before = kinds();
      answerLate(run.claude, LISTED, others);

      // Act
      const end = await toEnd(sut(run));

      // Assert
      expect(end).toBe(`an item is building: ${next}`);
      expect(kinds()).toEqual([
        ...before,
        'start',
        ...others.map(({ kind }) => kind),
        'backlog',
      ]);
    });

    it('Given a flag of the launch that names another item, When the session never started, Then the item of the launch is built first', async () => {
      // Arrange
      const sut = start;
      append(
        launchIn(
          join(root, 'run-2'),
          'T-003',
          'toy-T-003-1',
          '/craft:run --config T-002 T-003',
        ),
      );

      // Act
      await toEnd(sut(run));

      // Assert
      expect(spent()[0]).toBe(promptOf('T-003'));
    });
  });

  describe('a run that wrote its status', () => {
    let stateDir: string;

    const meanwhile = (...events: readonly Transition[]) =>
      answerLate(
        run.gh,
        JSON.stringify([{ state: 'MERGED', url: PULL_REQUEST }]),
        events,
      );
    const ended = (): readonly Transition[] => {
      const { path } = run.project;
      const status = { kind: 'finished', url: PULL_REQUEST } as const;
      return [
        { kind: 'status', path, status },
        { kind: 'done', path, item: 'T-001' },
      ];
    };

    beforeEach(() => {
      stateDir = join(root, 'run-1');
      mkdirSync(stateDir);
      writeFileSync(join(stateDir, 'status'), `FINISHED ${PULL_REQUEST}\n`);
      append(launchIn(stateDir));
      append(sessionOf(NAME, 'aaaaaaa1'));
      recordTurn();
    });

    it('Given another start that ends the run and launches the next item meanwhile, When this one goes on, Then it stops nothing, launches nothing and journals only what is done', async () => {
      // Arrange
      const sut = start;
      const { path } = run.project;
      const next = 'toy-T-002-2';
      const others: readonly Transition[] = [
        ...ended(),
        { kind: 'stop', path, shortId: 'aaaaaaa1', cause: 'status' },
        { kind: 'settled', path, stateDir },
        launchIn(join(root, 'run-2'), 'T-002', next),
        sessionOf(next, 'aaaaaaa2'),
      ];
      const before = kinds();
      meanwhile(...others);

      // Act
      const end = await toEnd(sut(run));

      // Assert
      expect(end).toBe(`an item is building: ${next}`);
      expect(kinds()).toEqual([
        ...before,
        'start',
        ...others.map(({ kind }) => kind),
        'backlog',
        'cuts',
      ]);
      expect(() => spent()).toThrow('ENOENT');
    });

    it('Given another start that journals the outcome meanwhile, When this one goes on, Then the outcome is there once', async () => {
      // Arrange
      const sut = start;
      meanwhile(...ended());

      // Act
      await toEnd(sut(run));

      // Assert
      expect(
        journal().filter(
          (event) => event.kind === 'done' && event.item === 'T-001',
        ),
      ).toHaveLength(1);
      expect(spent()[0]).toBe('stop aaaaaaa1');
    });

    it('Given an outcome of another item since the launch, When start is asked, Then the run is ended with its own outcome', async () => {
      // Arrange
      const sut = start;
      const { path } = run.project;
      append({ kind: 'done', path, item: 'T-002' });
      const before = kinds();

      // Act
      await toEnd(sut(run));

      // Assert
      expect(kinds().slice(before.length, before.length + 5)).toEqual([
        'start',
        'status',
        'done',
        'stop',
        'settled',
      ]);
    });

    it.each(OUTCOMES)(
      'Given craftory killed after the outcome $kind, When it is started again, Then the run is settled with that one outcome',
      async ({ outcome, kind }) => {
        // Arrange
        const sut = start;
        const { path } = run.project;
        const gh = stubGh(root, { state: 'OPEN', url: PULL_REQUEST });
        append({ kind: 'status', path, status: STATUS });
        append(outcome(path));
        const before = kinds();

        // Act
        await toEnd(sut({ ...run, gh }));

        // Assert
        expect(kinds().slice(before.length, before.length + 3)).toEqual([
          'start',
          'stop',
          'settled',
        ]);
        expect(kinds().filter((other) => other === kind)).toHaveLength(1);
      },
    );

    it('Given craftory killed while the session exits, When it is started again, Then the run is settled only after the exit', async () => {
      // Arrange
      const sut = start;
      const { path } = run.project;
      const { child, pid } = startProcess();
      const listing = JSON.stringify([
        { id: 'aaaaaaa1', sessionId: FULL_ID, pid },
      ]);
      writeFileSync(
        run.claude,
        `#!/bin/sh\n[ "$1" = agents ] && echo '${listing}'\nexit 0\n`,
      );
      for (const event of ended()) append(event);
      append({ kind: 'stop', path, shortId: 'aaaaaaa1', cause: 'status' });

      // Act
      const started = sut(run);
      started.catch(() => undefined);
      await vi.advanceTimersByTimeAsync(LATE_MS);
      const whileAlive = kinds();
      const exit = once(child, 'exit');
      child.kill('SIGKILL');
      await exit;
      await toEnd(started);

      // Assert
      expect(whileAlive).not.toContain('settled');
      expect(kinds()).toContain('settled');
    });
  });

  describe('a run opened again by a retry', () => {
    const SHORT_ID = 'aaaaaaa1';
    let stateDir: string;

    const retried = (): Transition => ({
      kind: 'retry',
      path: run.project.path,
      stateDir,
      origin: 'cli',
    });
    const settled = (): Transition => ({
      kind: 'settled',
      path: run.project.path,
      stateDir,
    });
    const laterRun = (): readonly Transition[] => {
      const { path } = run.project;
      const later = join(root, 'run-2');
      const name = 'toy-T-002-2';
      return [
        launchIn(later, 'T-002', name),
        sessionOf(name, 'aaaaaaa2'),
        { kind: 'done', path, item: 'T-002' },
        { kind: 'settled', path, stateDir: later },
      ];
    };

    beforeEach(() => {
      stateDir = join(root, 'run-1');
      mkdirSync(stateDir);
      append(launchIn(stateDir));
      append(sessionOf(NAME, SHORT_ID));
      recordTurn();
    });

    it.each([
      { place: 'the last one', after: (): readonly Transition[] => [] },
      { place: 'followed by a run of another item', after: laterRun },
    ])(
      'Given a retry of the run that was $place, When start is asked, Then it waits on that run and journals its new end once',
      async ({ after }) => {
        // Arrange
        const sut = start;
        const { path } = run.project;
        append({ kind: 'status', path, status: STATUS });
        append({ kind: 'blocked', path, ...REFUSED });
        append({ kind: 'stop', path, shortId: SHORT_ID, cause: 'status' });
        append(settled());
        for (const event of after()) append(event);
        append(retried());
        append({ kind: 'resume', path, fullId: FULL_ID });
        const before = kinds().length;

        // Act
        const started = sut(run);
        started.catch(() => undefined);
        await vi.advanceTimersByTimeAsync(LATE_MS);
        const whileWaiting = kinds().slice(before);
        writeFileSync(join(stateDir, 'status'), `FINISHED ${PULL_REQUEST}\n`);
        await vi.advanceTimersByTimeAsync(POLL_MS);
        const result = journal().slice(before + 1, before + 5);
        await toEnd(started);

        // Assert
        expect(whileWaiting).toEqual(['start']);
        expect(result.map(({ kind }) => kind)).toEqual([
          'status',
          'done',
          'stop',
          'settled',
        ]);
        expect(result[1]).toMatchObject({ item: 'T-001' });
      },
    );

    it('Given another process that settles the run while its session is looked for, When it is retried, Then the first one does not stop the resumed session', async () => {
      // Arrange
      const sut = start;
      const { path } = run.project;
      append({ kind: 'status', path, status: STATUS });
      append({ kind: 'blocked', path, ...REFUSED });
      const others: readonly Transition[] = [
        { kind: 'stop', path, shortId: SHORT_ID, cause: 'status' },
        settled(),
        retried(),
        { kind: 'resume', path, fullId: FULL_ID, cause: 'retry' },
      ];
      answerLate(run.claude, '[]', others);

      // Act
      await toEnd(sut(run));

      // Assert
      const sinceResume = kinds().slice(kinds().lastIndexOf('resume'));
      expect(sinceResume).not.toContain('stop');
    });

    it('Given another process that settles the run while its session is looked for, When nothing follows, Then the run is stopped and settled once', async () => {
      // Arrange
      const sut = start;
      const { path } = run.project;
      append({ kind: 'status', path, status: STATUS });
      append({ kind: 'blocked', path, ...REFUSED });
      const others: readonly Transition[] = [
        { kind: 'stop', path, shortId: SHORT_ID, cause: 'status' },
        settled(),
      ];
      answerLate(run.claude, '[]', others);

      // Act
      const result = await toEnd(sut(run));

      // Assert
      expect(result).toBe('ended');
      expect(kinds().filter((kind) => kind === 'stop')).toHaveLength(1);
      expect(kinds().filter((kind) => kind === 'settled')).toHaveLength(1);
    });

    it.each([
      {
        ender: 'start',
        closing: (path: string): readonly Transition[] => [
          { kind: 'blocked', path, ...REFUSED },
        ],
        end: () => start(run),
      },
      {
        ender: 'pause --now',
        closing: (): readonly Transition[] => [],
        end: () => cutRun(run.claude, home, run.project),
      },
    ])(
      'Given a $ender that waits for the exit of a session, When another process settles the run and it is retried, Then the first one ends no process and does not settle the retry',
      async ({ closing, end }) => {
        // Arrange
        const sut = end;
        const { child, pid } = startProcess();
        const listing = JSON.stringify([
          { id: SHORT_ID, sessionId: FULL_ID, pid },
        ]);
        writeFileSync(
          run.claude,
          `#!/bin/sh\n[ "$1" = agents ] && echo '${listing}'\nexit 0\n`,
        );
        for (const event of closing(run.project.path)) append(event);

        // Act
        const ending = sut();
        ending.catch(() => undefined);
        await vi.advanceTimersByTimeAsync(POLL_MS);
        append(settled());
        append(retried());
        startProcess({ CRAFT_DRIVER_STATE: stateDir });
        const exit = once(child, 'exit');
        child.kill('SIGKILL');
        await exit;
        const result = await toEnd(ending);

        // Assert
        expect(result).toBe('ended');
        const sinceRetry = kinds().slice(kinds().lastIndexOf('retry'));
        expect(sinceRetry).not.toContain('leftover');
        expect(sinceRetry).not.toContain('settled');
      },
    );
  });

  it.each(CLOSINGS)(
    'Given craftory killed after the stop of a run ended by $cause, When it is started again, Then the process the run left is ended once and $runIds run id is journaled',
    async ({ cause, closing, runIds }) => {
      // Arrange
      const sut = start;
      const { path } = run.project;
      const stateDir = join(root, 'run-1');
      const shortId = 'aaaaaaa1';
      append(launchIn(stateDir));
      append(sessionOf(NAME, shortId));
      recordTurn();
      for (const event of closing(path)) append(event);
      append({ kind: 'blocked', path, item: 'T-001', reason: 'cut' });
      append({ kind: 'stop', path, shortId, cause });
      const left = startProcess({ CRAFT_DRIVER_STATE: stateDir });
      const exit = once(left.child, 'exit');

      // Act
      const end = await toEnd(sut(run));

      // Assert
      expect(end).toBe('ended');
      expect(kinds().filter((kind) => kind === 'run')).toHaveLength(runIds);
      expect(await exit).toEqual([null, 'SIGKILL']);
      expect(kinds().filter((kind) => kind === 'leftover')).toHaveLength(1);
      expect(
        journal().flatMap((event) =>
          event.kind === 'stop' ? [event.cause] : [],
        ),
      ).toEqual([cause, cause]);
    },
  );
});

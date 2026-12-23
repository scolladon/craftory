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
import { type Start, start } from '../src/start.ts';
import { calls, stubClaude } from './claude.ts';
import { stubGh } from './gh.ts';
import { createAuthor, git, publish, remoteIn } from './git.ts';
import { startProcess } from './process.ts';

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
const HAND_OFF_LINES = 12;
const ELECTION_LINE = 9;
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
const CLOSINGS = [
  {
    cause: 'status' as const,
    closing: (path: string): readonly Transition[] => [
      { kind: 'status', path, status: STATUS },
    ],
  },
  { cause: 'pause' as const, closing: (): readonly Transition[] => [] },
];

describe('a hand-off', () => {
  let root: string;
  let home: string;
  let run: Start;

  const append = (event: Transition) =>
    appendEvent(join(home, 'journal'), event);
  const journal = () => readJournal(join(home, 'journal'));
  const kinds = () => journal().map(({ kind }) => kind);
  const launchIn = (stateDir: string): Transition => ({
    kind: 'launch',
    path: run.project.path,
    item: 'T-001',
    name: NAME,
    prompt: '/craft:run T-001',
    flags: [],
    approvals: {},
    stateDir,
  });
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
      claude: stubClaude(root, 'faithful', FULL_ID),
      gh: stubGh(root, {
        state: 'MERGED',
        url: 'https://example.test/toy/pull/1',
      }),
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
        done: kinds().filter((kind) => kind === 'done').length,
        elections: kinds().filter((kind) => kind === 'election').length,
      };
      expect(seen, `${cutting.last} | ${kindsBefore}`).toEqual({
        killed: KILLED,
        ended: 'ended',
        spent: [
          '/craft:run T-001',
          'stop aaaaaaa1',
          '/craft:run T-003',
          'stop aaaaaaa2',
          '/craft:run T-002',
          'stop aaaaaaa3',
        ],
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
      '/craft:run T-001',
      'stop aaaaaaa1',
      '/craft:run T-002',
      'stop aaaaaaa2',
      '/craft:run T-003',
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
        `#!/bin/sh\necho "$1" >> '${join(root, 'commands')}'\n[ "$1" = agents ] && cat <<'EOF'\n${listing}\nEOF\n`,
      );
    const commands = () =>
      readFileSync(join(root, 'commands'), 'utf8').trimEnd().split('\n');

    beforeEach(() => {
      append(launchIn(join(root, 'run-1')));
    });

    it('Given its session at work, When start is asked twice, Then its session line is written once and nothing is launched', async () => {
      // Arrange
      const sut = start;
      const refusal = `an item is building: ${NAME}, no status in ${join(root, 'run-1')}`;
      list(LISTED);

      // Act
      const first = await toEnd(sut(run));
      const second = await toEnd(sut(run));

      // Assert
      expect([first, second]).toEqual([refusal, refusal]);
      expect(commands()).toEqual(['agents']);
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
      expect(end).toContain(`an item is building: ${NAME}`);
      expect(new Set(commands())).toEqual(new Set(['agents']));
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
  });

  it.each(CLOSINGS)(
    'Given craftory killed after the stop of a run ended by $cause, When it is started again, Then the process the run left is ended once',
    async ({ cause, closing }) => {
      // Arrange
      const sut = start;
      const { path } = run.project;
      const stateDir = join(root, 'run-1');
      const session = { shortId: 'aaaaaaa1', fullId: FULL_ID };
      append(launchIn(stateDir));
      append({ kind: 'session', path, name: NAME, ...session });
      for (const event of closing(path)) append(event);
      append({ kind: 'blocked', path, item: 'T-001', reason: 'cut' });
      append({ kind: 'stop', path, shortId: session.shortId, cause });
      const left = startProcess({ CRAFT_DRIVER_STATE: stateDir });
      const exit = once(left.child, 'exit');

      // Act
      await toEnd(sut(run));

      // Assert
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

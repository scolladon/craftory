import { mkdirSync, mkdtempSync, realpathSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { appendEvent, readJournal, type Transition } from '../src/journal.ts';
import { type Start, start } from '../src/start.ts';
import { calls, stubClaude } from './claude.ts';
import { stubGh } from './gh.ts';
import { createAuthor, git, publish, remoteIn } from './git.ts';
import { endTurn, writeElection, writeStatus } from './session.ts';

const FULL_ID = '92888960-5d0c-4b7e-9f43-0c7a3f1f5b11';
const WORKING_ID = `aaaaaaa1${FULL_ID.slice(8)}`;
const ITEMS = ['T-001', 'T-002', 'T-003'];
const POLL_MS = 1000;
const LOOK_MS = 10 * POLL_MS;
const PULL_REQUEST = 'https://example.test/toy/pull/1';
const FINISHED = `FINISHED ${PULL_REQUEST}\n`;

describe('a restart', () => {
  let root: string;
  let home: string;
  let run: Start;

  const append = (event: Transition) =>
    appendEvent(join(home, 'journal'), event);
  const count = (kind: string) =>
    readJournal(join(home, 'journal')).filter((event) => event.kind === kind)
      .length;
  const commands = () => calls(root).map(({ args }) => args);
  const spent = () =>
    commands()
      .filter(([command]) => command !== 'agents')
      .map((args) => (args[0] === 'stop' ? args.join(' ') : args.at(-1)));
  const pass = (duration: number) => vi.advanceTimersByTimeAsync(duration);
  // While start waits, its next timer is all that is left of it: without it, no code of it runs again.
  const kill = () => vi.clearAllTimers();
  const killedAtWork = async () => {
    void start(run);
    await pass(LOOK_MS + POLL_MS);
    kill();
  };
  const endWork = (status: string) => {
    const launch = commands()[0] ?? [];
    endTurn(launch, WORKING_ID);
    writeElection(launch, 'It is urgent.\n', '/craft:run T-003\n');
    writeStatus(launch, status);
  };
  const follow = (started: Promise<void>) => {
    const seen = { end: 'still waiting' };
    started.then(
      () => {
        seen.end = 'ended';
      },
      (error: Error) => {
        seen.end = error.message;
      },
    );
    return seen;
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
      claude: stubClaude(root, 'working', FULL_ID),
      gh: stubGh(root, { state: 'MERGED', url: PULL_REQUEST }),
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
    for (const item of ITEMS)
      append({ kind: 'accept', path, item, origin: 'cli' });
  });

  afterEach(() => {
    vi.useRealTimers();
    vi.restoreAllMocks();
    rmSync(root, { recursive: true, force: true });
  });

  it('Given craftory killed after T-001 was journaled as done, When start is asked for T-001, Then its end is finished and T-001 is not built again', async () => {
    // Arrange
    const sut = start;
    const { path } = run.project;
    await killedAtWork();
    endWork(FINISHED);
    append({
      kind: 'status',
      path,
      status: { kind: 'finished', url: PULL_REQUEST },
    });
    append({ kind: 'done', path, item: 'T-001' });

    // Act
    const closed = follow(sut({ ...run, item: 'T-001' }));
    await pass(LOOK_MS);

    // Assert
    expect(closed.end).toBe('ended');
    expect(spent().slice(0, 3)).toEqual([
      '/craft:run T-001',
      'stop aaaaaaa1',
      '/craft:run T-003',
    ]);
    expect(count('done')).toBe(3);
  });

  it.each(['no item', 'T-001'])(
    'Given T-001 finished after craftory was killed, When start is asked for %s, Then T-001 is not built again and the elected item is next',
    async (asked) => {
      // Arrange
      const sut = start;
      const item = asked === 'no item' ? undefined : asked;
      await killedAtWork();
      endWork(FINISHED);

      // Act
      const restarted = follow(sut({ ...run, item }));
      await pass(LOOK_MS);

      // Assert
      expect(restarted.end).toBe('ended');
      expect(spent()).toEqual([
        '/craft:run T-001',
        'stop aaaaaaa1',
        '/craft:run T-003',
        'stop aaaaaaa2',
        '/craft:run T-002',
        'stop aaaaaaa3',
      ]);
      expect([count('done'), count('election')]).toEqual([3, 1]);
    },
  );
});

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
import { openRun } from '../src/hand-off.ts';
import { appendEvent, readJournal, type Transition } from '../src/journal.ts';
import { cutRun } from '../src/pause.ts';
import { type Start, start } from '../src/start.ts';
import { NO_HOLD } from './caffeinate.ts';
import { answerBefore, calls, keepCheck, stubClaude } from './claude.ts';
import { stubGh } from './gh.ts';
import { createAuthor, git, publish, remoteIn } from './git.ts';
import { APPROVALS, CAPS, promptOf } from './scene.ts';
import { endTurn, writeElection, writeStatus } from './session.ts';

const FULL_ID = '92888960-5d0c-4b7e-9f43-0c7a3f1f5b11';
const WORKING_ID = `aaaaaaa1${FULL_ID.slice(8)}`;
const ITEMS = ['T-001', 'T-002', 'T-003'];
const POLL_MS = 1000;
const LOOK_MS = 5 * POLL_MS;
// The looks at a dead session that its grace period of 90 s holds. The next one resumes it.
const GRACE_LOOKS = 18;
const PULL_REQUEST = 'https://example.test/toy/pull/1';
const FINISHED = `FINISHED ${PULL_REQUEST}\n`;
const NEXT_VERSION = '2.1.359';
const ADOPTED = 'toy-T-001-1 is already building: start waits for its status';
const TOOK_OVER = 'a newer craftory start took over toy';
const LEFT_TO_ITSELF =
  'toy-T-001-1 is dead, with no status, after 2 resumes: claude attach aaaaaaa1 opens it, craftory pause --now cuts it';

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
  const builds = () =>
    spent().filter((command) => command?.startsWith('/craft:run'));
  const resumes = () =>
    commands().filter(([, option]) => option === '--resume').length;
  const printed = () => vi.mocked(console.log).mock.calls.flat();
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
  // The line of a newer start comes while `claude` answers.
  const startDuring = (command: string) => {
    const line = JSON.stringify({
      kind: 'start',
      path: run.project.path,
      origin: 'cli',
      at: new Date().toISOString(),
    });
    const write = `[ "$1" = ${command} ] && echo '${line}' >> '${join(home, 'journal')}'`;
    const stub = readFileSync(run.claude, 'utf8');
    writeFileSync(
      run.claude,
      stub.replace('exec', () => `${write}\nexec`),
    );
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
      claude: stubClaude(root, 'working', FULL_ID),
      gh: stubGh(root, { state: 'MERGED', url: PULL_REQUEST }),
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
      promptOf('T-001'),
      'stop aaaaaaa1',
      promptOf('T-003'),
    ]);
    expect(count('done')).toBe(3);
  });

  it.each([
    ['T-001', [promptOf('T-003'), promptOf('T-002')]],
    ['T-002', [promptOf('T-002'), promptOf('T-003')]],
  ])(
    'Given craftory killed while it waited for the merge of T-001, When start is asked for %s, Then T-001 is not built again and %j are next',
    async (item, next) => {
      // Arrange
      const sut = start;
      stubGh(root, { state: 'OPEN', url: PULL_REQUEST });
      void sut(run);
      await pass(0);
      endWork(FINISHED);
      await pass(LOOK_MS);
      kill();
      stubGh(root, { state: 'MERGED', url: PULL_REQUEST });

      // Act
      const restarted = follow(sut({ ...run, item }));
      await pass(LOOK_MS);

      // Assert
      expect(restarted.end).toBe('ended');
      expect(builds()).toEqual([promptOf('T-001'), ...next]);
    },
  );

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
      expect(printed()).not.toContain(ADOPTED);
      expect(restarted.end).toBe('ended');
      expect(spent()).toEqual([
        promptOf('T-001'),
        'stop aaaaaaa1',
        promptOf('T-003'),
        'stop aaaaaaa2',
        promptOf('T-002'),
        'stop aaaaaaa3',
      ]);
      expect([count('done'), count('election')]).toEqual([3, 1]);
    },
  );

  it.each(['no item', 'T-001'])(
    'Given craftory killed while T-001 works, When start is asked for %s, Then the live session is left alone, its end is handled once and the elected item is next',
    async (asked) => {
      // Arrange
      const sut = start;
      const item = asked === 'no item' ? undefined : asked;
      await killedAtWork();

      // Act
      const restarted = follow(sut({ ...run, item }));
      await pass(LOOK_MS);
      const atWork = { spent: spent(), end: restarted.end };
      endWork(FINISHED);
      await pass(LOOK_MS);

      // Assert
      expect(atWork).toEqual({
        spent: [promptOf('T-001')],
        end: 'still waiting',
      });
      expect(printed().filter((line) => line === ADOPTED)).toHaveLength(1);
      expect(restarted.end).toBe('ended');
      expect(spent()).toEqual([
        promptOf('T-001'),
        'stop aaaaaaa1',
        promptOf('T-003'),
        'stop aaaaaaa2',
        promptOf('T-002'),
        'stop aaaaaaa3',
      ]);
      expect([count('status'), count('done'), count('election')]).toEqual([
        3, 3, 1,
      ]);
    },
  );

  it.each([
    {
      given: 'finished',
      status: FINISHED,
      after: [promptOf('T-002'), promptOf('T-003')],
    },
    {
      given: 'blocked',
      status: 'BLOCKED build: tests are red\n',
      after: [promptOf('T-002')],
    },
    { given: 'halted', status: 'DONE\n', after: [] },
  ])(
    'Given start is asked for T-002 while T-001 works, When T-001 ends as $given, Then T-002 is built next, unless the project is halted',
    async ({ status, after }) => {
      // Arrange
      const sut = start;
      await killedAtWork();
      const restarted = follow(sut({ ...run, item: 'T-002' }));
      await pass(POLL_MS);

      // Act
      endWork(status);
      await pass(LOOK_MS);

      // Assert
      expect(restarted.end).toBe('ended');
      expect(builds()).toEqual([promptOf('T-001'), ...after]);
    },
  );

  it('Given a start that waits again on T-001, When T-001 ends as blocked, Then start tells it, launches nothing and does not throw', async () => {
    // Arrange
    const sut = start;
    await killedAtWork();
    const restarted = follow(sut(run));
    await pass(POLL_MS);

    // Act
    endWork('BLOCKED build: tests are red\n');
    await pass(LOOK_MS);

    // Assert
    expect(restarted.end).toBe('ended');
    expect(spent()).toEqual([promptOf('T-001'), 'stop aaaaaaa1']);
    expect(printed().at(-1)).toContain('T-001 is blocked: BLOCKED build');
  });

  it('Given a start that waits again on T-001, When the owner pauses the project now, Then start tells the pause, launches nothing and does not throw', async () => {
    // Arrange
    const sut = start;
    const { claude, project } = run;
    await killedAtWork();
    const restarted = follow(sut(run));
    await pass(POLL_MS);

    // Act
    append({ kind: 'pause', path: project.path, origin: 'cli' });
    await cutRun(claude, home, project);
    await pass(LOOK_MS);

    // Assert
    expect(restarted.end).toBe('ended');
    expect(spent()).toEqual([promptOf('T-001'), 'stop aaaaaaa1']);
    expect(printed().at(-1)).toContain('toy is paused');
  });

  it('Given a session resumed once then dead, When craftory is killed inside the grace period and started again, Then the period starts again and the earlier resume counts', async () => {
    // Arrange
    const sut = start;
    void sut(run);
    await pass(0);
    stubClaude(root, 'exited', WORKING_ID);
    await pass((2 * GRACE_LOOKS + 1) * LOOK_MS);
    kill();
    const beforeKill = resumes();

    // Act
    void sut(run);
    await pass(GRACE_LOOKS * LOOK_MS);
    const inGrace = resumes();
    await pass(LOOK_MS);
    const afterGrace = resumes();
    await pass((GRACE_LOOKS + 1) * LOOK_MS);

    // Assert
    expect([beforeKill, inGrace, afterGrace, resumes()]).toEqual([1, 1, 2, 2]);
    expect(printed().at(-1)).toBe(LEFT_TO_ITSELF);
  });

  it('Given a dead session and cut modes changed since its launch, When a new start resumes it, Then the resume holds no cut mode, and each item launched after it takes its own', async () => {
    // Arrange
    const sut = start;
    const cutModes = {
      'cut-mode': 'compact',
      'cut-mode-T-001': 'compact',
      'cut-mode-T-003': 'continue',
    };
    await killedAtWork();
    stubClaude(root, 'exited', WORKING_ID);

    // Act
    const seen = follow(sut({ ...run, project: { ...run.project, cutModes } }));
    await pass((GRACE_LOOKS + 1) * LOOK_MS);
    const resumed = commands().filter(([, option]) => option === '--resume');
    stubClaude(root, 'faithful', FULL_ID);
    endWork(FINISHED);
    await pass(4 * LOOK_MS);

    // Assert
    const launched = readJournal(join(home, 'journal')).flatMap((line) =>
      line.kind === 'launch' ? [[line.item, line.flags.at(-1)]] : [],
    );
    expect(seen.end).toBe('ended');
    expect(resumed).toEqual([
      ['--bg', '--resume', WORKING_ID, expect.not.stringContaining('--')],
    ]);
    expect(launched).toEqual([
      ['T-001', 'continue'],
      ['T-003', 'continue'],
      ['T-002', 'compact'],
    ]);
  });

  it('Given a live session and a CLI that runs no hook any more, When start comes, Then it waits for the end of that session, then launches nothing', async () => {
    // Arrange
    const sut = start;
    await killedAtWork();
    stubClaude(root, 'hookless', FULL_ID, undefined, NEXT_VERSION);

    // Act
    const restarted = follow(sut(run));
    await pass(LOOK_MS);
    const atWork = restarted.end;
    endWork(FINISHED);
    await pass(4 * LOOK_MS);

    // Assert
    expect(atWork).toBe('still waiting');
    expect(restarted.end).toBe(
      'toy is halted: claude 2.1.359: no hook ran in a background session',
    );
    expect(count('done')).toBe(1);
    expect(builds()).toEqual([promptOf('T-001')]);
  });

  it('Given a dead session whose grace period is over and a CLI that fails its check, When it would be resumed, Then it is not, and the run stays open', async () => {
    // Arrange
    const sut = start;
    const crashed = follow(sut(run));
    await pass(0);
    const claude = stubClaude(root, 'ok', FULL_ID, undefined, NEXT_VERSION);
    const dead = `[{"id":"aaaaaaa1","sessionId":"${WORKING_ID}","state":"failed"}]`;
    const stub = readFileSync(claude, 'utf8');
    writeFileSync(
      claude,
      stub.replace(
        'exec',
        () => `[ "$1" = agents ] && echo '${dead}' && exit 0\nexec`,
      ),
    );

    // Act
    await pass(24 * LOOK_MS);

    // Assert
    expect(crashed.end).toContain(
      'toy is halted: claude 2.1.359: claude agents does not show the name, sessionId and pid of a session',
    );
    expect([resumes(), count('resume')]).toEqual([0, 0]);
    expect(openRun(home, run.project.path)?.item).toBe('T-001');
  });

  it('Given a dead session that was resumed once and a CLI that fails its check, When its grace period is over, Then the CLI is checked and the session is not resumed', async () => {
    // Arrange
    const sut = start;
    const crashed = follow(sut(run));
    await pass(0);
    const { path } = run.project;
    append({ kind: 'resume', path, fullId: WORKING_ID, cause: 'crash' });
    const dead = `[{"id":"aaaaaaa1","sessionId":"${WORKING_ID}","state":"failed"}]`;
    answerBefore(
      stubClaude(root, 'ok', FULL_ID, undefined, NEXT_VERSION),
      root,
      { agents: { text: dead } },
    );

    // Act
    await pass(24 * LOOK_MS);

    // Assert
    expect(crashed.end).toContain('toy is halted: claude 2.1.359: ');
    expect(resumes()).toBe(0);
  });

  it('Given a dead session that was resumed twice and a CLI that fails its check, When its grace period is over, Then no CLI is checked and start goes on waiting', async () => {
    // Arrange
    const sut = start;
    const crashed = follow(sut(run));
    await pass(0);
    const { path } = run.project;
    for (let resume = 0; resume < 2; resume += 1)
      append({ kind: 'resume', path, fullId: WORKING_ID, cause: 'crash' });
    const dead = `[{"id":"aaaaaaa1","sessionId":"${WORKING_ID}","state":"failed"}]`;
    answerBefore(
      stubClaude(root, 'ok', FULL_ID, undefined, NEXT_VERSION),
      root,
      { agents: { text: dead } },
    );

    // Act
    await pass((GRACE_LOOKS + 1) * LOOK_MS);

    // Assert
    expect(crashed.end).toBe('still waiting');
    expect(commands().filter(([, , name]) => name === 'toy-check')).toEqual([]);
    expect(printed().at(-1)).toBe(LEFT_TO_ITSELF);
  });

  it('Given two starts that wait on one live session, When it ends, Then the older one has ended, and the newer one handles that end once and goes on', async () => {
    // Arrange
    const sut = start;
    const older = follow(sut(run));
    await pass(0);

    // Act
    const newer = follow(sut(run));
    await pass(POLL_MS);
    const atWork = [older.end, newer.end];
    endWork(FINISHED);
    await pass(LOOK_MS);

    // Assert
    expect(atWork).toEqual([TOOK_OVER, 'still waiting']);
    expect(newer.end).toBe('ended');
    expect(builds()).toEqual([
      promptOf('T-001'),
      promptOf('T-003'),
      promptOf('T-002'),
    ]);
    expect([count('status'), count('done'), count('election')]).toEqual([
      3, 3, 1,
    ]);
  });

  it('Given a dead session whose grace period is over, When a newer start comes during the listing, Then the older start does not resume it', async () => {
    // Arrange
    const sut = start;
    const older = follow(sut(run));
    await pass(0);
    stubClaude(root, 'exited', WORKING_ID);
    await pass(GRACE_LOOKS * LOOK_MS);
    startDuring('agents');

    // Act
    await pass(LOOK_MS);

    // Assert
    expect(older.end).toBe(TOOK_OVER);
    expect(resumes()).toBe(0);
  });

  it('Given a start that ends its run, When a newer start comes during the stop, Then the older start does not launch the next item', async () => {
    // Arrange
    const sut = start;
    const older = follow(sut(run));
    await pass(0);
    startDuring('stop');

    // Act
    endWork(FINISHED);
    await pass(LOOK_MS);

    // Assert
    expect(older.end).toBe(TOOK_OVER);
    expect(builds()).toEqual([promptOf('T-001')]);
  });

  it('Given a start that waits, When its run is cut and another start launches the next item before its next poll, Then it does not wait on that item', async () => {
    // Arrange
    const sut = start;
    const { path } = run.project;
    const older = follow(sut(run));
    await pass(0);

    // Act
    append({ kind: 'blocked', path, item: 'T-001', reason: 'cut' });
    append({ kind: 'start', path, origin: 'cli' });
    append({
      kind: 'launch',
      path,
      item: 'T-002',
      name: 'toy-T-002-2',
      prompt: '/craft:run T-002',
      flags: [],
      approvals: {},
      stateDir: join(root, 'run-2'),
    });
    append({
      kind: 'session',
      path,
      name: 'toy-T-002-2',
      shortId: 'aaaaaaa2',
      fullId: `aaaaaaa2${FULL_ID.slice(8)}`,
    });
    await pass(POLL_MS);

    // Assert
    expect(older.end).toBe(TOOK_OVER);
  });
});

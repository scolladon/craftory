import { once } from 'node:events';
import {
  appendFileSync,
  cpSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  realpathSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import {
  afterAll,
  afterEach,
  beforeAll,
  beforeEach,
  describe,
  expect,
  it,
  vi,
} from 'vitest';
import { launchCraft } from '../src/craft.ts';
import { appendEvent, readJournal } from '../src/journal.ts';
import { readEvents, recordEvent } from '../src/recorder.ts';
import { type Start, start } from '../src/start.ts';
import { createStateDir } from '../src/state-dir.ts';
import { NO_HOLD } from './caffeinate.ts';
import { calls, keepCheck, stubClaude } from './claude.ts';
import { ghCalls, stubGh } from './gh.ts';
import { createAuthor, git, publish, remoteIn } from './git.ts';
import { endProcess, startProcess } from './process.ts';
import { CAPS } from './scene.ts';
import {
  endTurn,
  stateDirIn,
  writeStatus,
  writeTranscript,
} from './session.ts';

const TOKEN = 'a-token-of-the-owner';
const FULL_ID = '92888960-5d0c-4b7e-9f43-0c7a3f1f5b11';
const SHORT_ID = '92888960';
const URL = 'https://example.test/toy/pull/1';
const POLL_MS = 1000;
const LOOK_MS = 5 * POLL_MS;
// The looks at a dead session that its grace period of 90 s holds. The next one resumes it.
const GRACE_LOOKS = 18;
// The time that start looks for a launch with no session line.
const SEARCH_MS = 10 * POLL_MS;
const UNSEEN =
  'toy-T-001-1 may be alive or dead: the session listing does not show it';
const NO_PROCESS =
  'toy-T-001-1 may be alive or dead: the session listing shows it with no process';
const DEAD = 'toy-T-001-1 is dead, with no status';
const ESTIMATE =
  'T-001: no estimate: its size in the backlog is not S, M or L; cap 20000000 tokens; no past error yet';
const TOOK_OVER = 'a newer craftory start took over toy';
const LEFT_TO_ITSELF =
  'toy-T-001-1 is dead, with no status, after 2 resumes: claude attach 92888960 opens it, craftory pause --now cuts it';

// A recorded question, its answer, a write and the end of the turn, as events of the session of the stub.
const [ASKED = '', ANSWERED = '', WRITE = '', TURN_ENDED = ''] = readFileSync(
  join(
    import.meta.dirname,
    '..',
    'docs',
    'probes',
    'PB2',
    'events-manual.jsonl',
  ),
  'utf8',
)
  .split('\n')
  .filter((_, index) => [6, 8, 17, 21].includes(index))
  .map((line) => ({ ...JSON.parse(line).payload, session_id: FULL_ID }))
  .map((payload) => JSON.stringify(payload));
// The same write, asked for by a sub-agent.
const SUBAGENT_WRITE = JSON.stringify({
  ...JSON.parse(WRITE),
  agent_id: 'a7e00773686aa29f4',
});
const PERMISSION =
  'toy-T-001-1 waits for the owner on a permission prompt: claude attach 92888960 opens it';
const PROSE =
  'toy-T-001-1 waits for the owner, its turn ended with no status: claude attach 92888960 opens it';
const QUESTION =
  'toy-T-001-1 waits for the owner on a question: claude attach 92888960 opens it';

describe('start', () => {
  let template: string;
  let root: string;
  let home: string;
  let run: Start & { readonly item: string };

  const journal = () => readJournal(join(home, 'journal'));
  const kinds = () => journal().map(({ kind }) => kind);
  const launchArgs = () => calls(root)[0]?.args ?? [];
  const runs = () => readdirSync(join(root, 'home-runs'));
  const sessions = () => kinds().filter((kind) => kind === 'session');
  const launched = () => vi.advanceTimersByTimeAsync(0);
  const nextPoll = () => vi.advanceTimersByTimeAsync(POLL_MS);
  const acceptAnother = () =>
    appendEvent(join(home, 'journal'), {
      kind: 'accept',
      origin: 'cli',
      path: run.project.path,
      item: 'T-002',
    });
  const elect = () =>
    appendEvent(join(home, 'journal'), {
      kind: 'election',
      stateDir: '/home/runs/run-a1',
      rationale: 'The first open item.\n',
      prompt: '/craft:run T-002\n',
      item: 'T-002',
    });

  beforeAll(() => {
    template = mkdtempSync(join(tmpdir(), 'craftory-test-'));
    publish(
      createAuthor(template, 'main'),
      'BACKLOG.md',
      '- [x] **T-000** Ticked\n',
    );
    git(template, 'clone', remoteIn(template), join(template, 'checkout'));
  });

  afterAll(() => {
    rmSync(template, { recursive: true, force: true });
  });

  beforeEach(() => {
    root = realpathSync(mkdtempSync(join(tmpdir(), 'craftory-test-')));
    home = join(root, 'home');
    const checkout = join(root, 'checkout');
    mkdirSync(home);
    keepCheck(home);
    cpSync(join(template, 'checkout'), checkout, { recursive: true });
    vi.useFakeTimers({ toFake: ['Date', 'setTimeout'] });
    vi.spyOn(console, 'log').mockReturnValue();
    run = {
      ...NO_HOLD,
      claude: stubClaude(root, 'ok', FULL_ID),
      gh: stubGh(
        root,
        { state: 'MERGED', url: `${URL}0` },
        { state: 'MERGED', url: URL },
      ),
      home,
      project: {
        name: 'toy',
        path: checkout,
        backlog: 'BACKLOG.md',
        engine: 'craft',
        channel: 'remote-control',
        policy: { push: 'always' },
        caps: CAPS,
      },
      item: 'T-001',
    };
  });

  afterEach(() => {
    vi.unstubAllEnvs();
    vi.useRealTimers();
    vi.restoreAllMocks();
    rmSync(root, { recursive: true, force: true });
  });

  it('Given turn ends with no status, When the status is written at last, Then the run ends there and each transition is journaled', async () => {
    // Arrange
    const sut = start;

    // Act
    const ended = sut(run);
    await launched();
    for (const turn of [1, 2, 3]) {
      endTurn(launchArgs(), FULL_ID);
      await nextPoll();
      expect(readEvents(home)).toHaveLength(turn);
      expect(kinds()).toEqual(['start', 'backlog', 'launch', 'session']);
      expect(vi.getTimerCount()).toBe(1);
    }
    writeStatus(launchArgs(), `FINISHED ${URL}\n`);
    await vi.advanceTimersByTimeAsync(POLL_MS - 1);
    expect(kinds()).toEqual(['start', 'backlog', 'launch', 'session']);
    await vi.advanceTimersByTimeAsync(1);
    await ended;

    // Assert
    expect(journal()).toEqual([
      expect.objectContaining({ kind: 'start' }),
      expect.objectContaining({ kind: 'backlog' }),
      expect.objectContaining({
        kind: 'launch',
        stateDir: join(root, 'home-runs', runs()[0] ?? ''),
      }),
      expect.objectContaining({ kind: 'session', name: 'toy-T-001-1' }),
      expect.objectContaining({
        kind: 'status',
        path: run.project.path,
        status: { kind: 'finished', url: URL },
      }),
      {
        kind: 'done',
        path: run.project.path,
        item: 'T-001',
        at: expect.any(String),
      },
      expect.objectContaining({ kind: 'stop', cause: 'status' }),
      expect.objectContaining({ kind: 'settled' }),
      expect.objectContaining({ kind: 'run', runId: 'reverse-text' }),
      expect.objectContaining({ kind: 'cuts', item: 'T-001' }),
      expect.objectContaining({ kind: 'state', state: 'done' }),
    ]);
  });

  it('Given a token in the environment, When an item is built to its end, Then no file that craftory keeps and no argument of claude holds it', async () => {
    // Arrange
    const sut = start;
    vi.stubEnv('GH_TOKEN', TOKEN);
    stubClaude(root, 'finished', FULL_ID);

    // Act
    const ended = sut(run);
    await nextPoll();
    await ended;

    // Assert
    const kept = [home, join(root, 'home-runs')].flatMap((directory) =>
      readdirSync(directory, { recursive: true, withFileTypes: true })
        .filter((entry) => entry.isFile())
        .map(({ name, parentPath }) => join(parentPath, name)),
    );
    const holders = kept.filter((file) =>
      readFileSync(file, 'utf8').includes(TOKEN),
    );
    expect(kept).toContain(join(home, 'events'));
    expect(calls(root)[0]?.env).toContain('GH_TOKEN');
    expect(holders).toEqual([]);
    expect(JSON.stringify(calls(root))).not.toContain(TOKEN);
  });

  it.each([
    {
      given: 'a window',
      setting: { autoCompactWindow: 200_000 },
      expected: { autoCompactWindow: 200_000 },
    },
    { given: 'no window', setting: {}, expected: {} },
    {
      given: 'a window that no entry gives',
      setting: { autoCompactWindow: 99_999 },
      expected: {},
    },
  ])(
    'Given a project that holds $given, When it is started, Then the start line holds the window its sessions get',
    async ({ setting, expected }) => {
      // Arrange
      const sut = start;
      stubClaude(root, 'finished', FULL_ID);

      // Act
      const ended = sut({ ...run, project: { ...run.project, ...setting } });
      await nextPoll();
      await ended;

      // Assert
      expect(journal()[0]).toStrictEqual({
        kind: 'start',
        path: run.project.path,
        ...expected,
        origin: 'cli',
        at: expect.any(String),
      });
    },
  );

  it.each(['toy', 'other'])(
    'Given an item of toy that is building, When a second start is asked on the same path under the name %s, Then the first one throws, the second one waits and nothing starts',
    async (name) => {
      // Arrange
      const sut = start;
      const replaced = expect(sut(run)).rejects.toThrow(TOOK_OVER);
      await launched();
      const second = {
        ...run,
        project: { ...run.project, name },
        item: 'T-002',
      };

      // Act
      void sut(second);
      await nextPoll();
      await replaced;

      // Assert
      expect(vi.getTimerCount()).toBe(1);
      expect(calls(root)).toHaveLength(2);
      expect(kinds()).toEqual([
        'start',
        'backlog',
        'launch',
        'session',
        'start',
      ]);
      expect(runs()).toHaveLength(1);
    },
  );

  it('Given an item accepted while another builds, When the status is written, Then the end of the run is journaled', async () => {
    // Arrange
    const sut = start;

    // Act
    const ended = sut(run);
    await launched();
    acceptAnother();
    endTurn(launchArgs(), FULL_ID);
    writeStatus(launchArgs(), `FINISHED ${URL}\n`);
    await nextPoll();
    await ended;

    // Assert
    expect(kinds()).toEqual([
      'start',
      'backlog',
      'launch',
      'session',
      'accept',
      'status',
      'done',
      'stop',
      'settled',
      'run',
      'cuts',
      'state',
    ]);
  });

  it('Given an item accepted while another builds, When it is started, Then the first start throws and nothing starts', async () => {
    // Arrange
    const sut = start;
    const replaced = expect(sut(run)).rejects.toThrow(TOOK_OVER);
    await launched();
    acceptAnother();

    // Act
    void sut({ ...run, item: 'T-002' });
    await nextPoll();
    await replaced;

    // Assert
    expect(kinds()).toEqual([
      'start',
      'backlog',
      'launch',
      'session',
      'accept',
      'start',
    ]);
    expect(runs()).toHaveLength(1);
  });

  it('Given a run that ended, When another item is started, Then it is launched', async () => {
    // Arrange
    const sut = start;
    const claude = stubClaude(root, 'finished', FULL_ID);
    await sut({ ...run, claude });

    // Act
    await sut({ ...run, claude, item: 'T-002' });

    // Assert
    expect(sessions()).toHaveLength(2);
  });

  it('Given a run that ended and its election, When another item is started, Then it is launched', async () => {
    // Arrange
    const sut = start;
    const claude = stubClaude(root, 'finished', FULL_ID);
    await sut({ ...run, claude });
    elect();

    // Act
    await sut({ ...run, claude, item: 'T-002' });

    // Assert
    expect(sessions()).toHaveLength(2);
  });

  it('Given an election journaled while an item builds, When another item is started, Then the first start throws and nothing starts', async () => {
    // Arrange
    const sut = start;
    const replaced = expect(sut(run)).rejects.toThrow(TOOK_OVER);
    await launched();
    elect();

    // Act
    void sut({ ...run, item: 'T-002' });
    await nextPoll();
    await replaced;

    // Assert
    expect(kinds()).toEqual([
      'start',
      'backlog',
      'launch',
      'session',
      'election',
      'start',
    ]);
    expect(runs()).toHaveLength(1);
  });

  describe('a run nobody waits for', () => {
    let next: Start;
    let missedArgs: readonly string[];
    let earlier: number;

    beforeEach(async () => {
      stubClaude(root, 'finished', FULL_ID);
      await start({ ...run, item: 'T-000' });
      earlier = journal().length;
      stubClaude(root, 'ok', FULL_ID);
      const stateDir = createStateDir(join(root, 'home-runs'));
      launchCraft({ ...run, stateDir });
      missedArgs = calls(root).at(-2)?.args ?? [];
      stubClaude(root, 'finished', FULL_ID);
      next = { ...run, item: 'T-002' };
    });

    it.each([
      {
        content: `FINISHED ${URL}0\n`,
        status: { kind: 'finished', url: `${URL}0` },
        outcomes: [{ kind: 'done', item: 'T-001' }],
        recorded: [{ kind: 'cuts', item: 'T-001' }],
      },
      {
        content: 'BLOCKED build: tests are red\n',
        status: { kind: 'blocked', phase: 'build', reason: 'tests are red' },
        outcomes: [
          {
            kind: 'blocked',
            item: 'T-001',
            reason: 'BLOCKED build: tests are red',
          },
        ],
        recorded: [],
      },
    ])(
      'Given its status is $content, When another item is started, Then that end is journaled and the item is launched',
      async ({ content, status, outcomes, recorded }) => {
        // Arrange
        const sut = start;
        writeStatus(missedArgs, content);

        // Act
        await sut(next);

        // Assert
        expect(journal().slice(earlier)).toEqual([
          expect.objectContaining({ kind: 'launch' }),
          expect.objectContaining({ kind: 'session', name: 'toy-T-001-2' }),
          expect.objectContaining({ kind: 'start' }),
          expect.objectContaining({ kind: 'status', status }),
          ...outcomes.map((outcome) => expect.objectContaining(outcome)),
          expect.objectContaining({ kind: 'stop' }),
          expect.objectContaining({ kind: 'settled' }),
          expect.objectContaining({ kind: 'run', runId: 'reverse-text' }),
          ...recorded.map((line) => expect.objectContaining(line)),
          expect.objectContaining({ kind: 'launch' }),
          expect.objectContaining({ kind: 'session', name: 'toy-T-002-3' }),
          expect.objectContaining({ kind: 'status' }),
          expect.objectContaining({ kind: 'done', item: 'T-002' }),
          expect.objectContaining({ kind: 'stop' }),
          expect.objectContaining({ kind: 'settled' }),
          expect.objectContaining({ kind: 'run' }),
          expect.objectContaining({ kind: 'cuts', item: 'T-002' }),
          expect.objectContaining({ kind: 'state' }),
        ]);
      },
    );

    it('Given it has no status, When another item is started, Then start waits for it and nothing starts', async () => {
      // Arrange
      const sut = start;

      // Act
      void sut(next);
      await nextPoll();

      // Assert
      expect(vi.getTimerCount()).toBe(1);
      expect(sessions()).toHaveLength(2);
      expect(runs()).toHaveLength(2);
    });

    it('Given its events are gone, When another item is started twice, Then the first throws after the outcome is journaled and the second launches', async () => {
      // Arrange
      const sut = start;
      writeStatus(missedArgs, `FINISHED ${URL}\n`);
      rmSync(join(home, 'events'));

      // Act / Assert
      await expect(sut(next)).rejects.toThrow(
        'no recorded transcript for the session',
      );
      expect(kinds().slice(-2)).toEqual(['stop', 'settled']);
      expect(sessions()).toHaveLength(2);
      await sut(next);
      expect(sessions()).toHaveLength(3);
    });
  });

  it('Given a run of another project nobody waited for, When an item is started in each project, Then the missed run is ended by the start on its own project', async () => {
    // Arrange
    const sut = start;
    const project = {
      ...run.project,
      name: 'other',
      path: join(root, 'other'),
    };
    cpSync(join(template, 'checkout'), project.path, { recursive: true });
    launchCraft({ ...run, project, stateDir: createStateDir(root) });
    endTurn(launchArgs(), FULL_ID);
    writeStatus(launchArgs(), `FINISHED ${URL}\n`);
    stubClaude(root, 'finished', FULL_ID);

    // Act
    await sut({ ...run, item: 'T-002' });
    await sut({ ...run, project, item: 'T-002' });

    // Assert
    const paths = [run.project.path, project.path, project.path];
    expect(journal().filter(({ kind }) => kind === 'done')).toEqual([
      expect.objectContaining({ path: run.project.path, item: 'T-002' }),
      expect.objectContaining({ path: project.path, item: 'T-001' }),
      expect.objectContaining({ path: project.path, item: 'T-002' }),
    ]);
    expect(ghCalls(root).map((call) => call.split(' ')[0])).toEqual(paths);
    expect(
      calls(root)
        .filter(({ args }) => args[0] === 'stop')
        .map(({ args, cwd }) => ({ args, cwd })),
    ).toEqual(paths.map((cwd) => ({ args: ['stop', SHORT_ID], cwd })));
  });

  it('Given a session line written with no path, When an item is started, Then the line matches no project and the item is launched', async () => {
    // Arrange
    const sut = start;
    launchCraft({ ...run, stateDir: createStateDir(root) });
    const [launch, session] = journal();
    const lines = [launch, { ...session, path: undefined }];
    rmSync(join(home, 'journal'));
    for (const line of lines)
      appendFileSync(join(home, 'journal'), `${JSON.stringify(line)}\n`);

    // Act
    const ended = sut({
      ...run,
      claude: stubClaude(root, 'finished', FULL_ID),
    });
    await vi.advanceTimersByTimeAsync(SEARCH_MS);
    await ended;

    // Assert
    expect(kinds()).toEqual([
      'launch',
      'session',
      'start',
      'settled',
      'backlog',
      'launch',
      'session',
      'status',
      'done',
      'stop',
      'settled',
      'run',
      'cuts',
      'state',
    ]);
  });

  it('Given a launch that was refused, When the item is started again, Then it is launched', async () => {
    // Arrange
    const sut = start;
    const refused = stubClaude(root, 'untrusted', FULL_ID);
    await expect(sut({ ...run, claude: refused })).rejects.toThrow(
      'Workspace not trusted.',
    );

    // Act
    const ended = sut({
      ...run,
      claude: stubClaude(root, 'finished', FULL_ID),
    });
    await vi.advanceTimersByTimeAsync(SEARCH_MS);
    await ended;

    // Assert
    expect(kinds()).toEqual([
      'start',
      'backlog',
      'launch',
      'start',
      'settled',
      'launch',
      'session',
      'status',
      'done',
      'stop',
      'settled',
      'run',
      'cuts',
      'state',
    ]);
  });

  it.each([
    {
      given: 'a blocked status',
      content: 'BLOCKED build: tests are red\n',
      status: { kind: 'blocked', phase: 'build', reason: 'tests are red' },
      outcome: 'blocked',
      reason: 'BLOCKED build: tests are red',
    },
    {
      given: 'a yielded status and no prompt to join its run',
      content: 'YIELDED reverse-text build\n',
      status: { kind: 'yielded', runId: 'reverse-text', phase: 'build' },
      outcome: 'blocked',
      reason:
        'yielded, but its resume.prompt does not name the run reverse-text',
    },
    {
      given: 'an unknown verb',
      content: 'DONE\n',
      status: { kind: 'unknown', line: 'DONE' },
      outcome: 'halted',
      reason: 'ended with an unknown status: DONE',
    },
    {
      given: 'the bare verb of a cleanup',
      content: 'FINISHED\n',
      status: { kind: 'cleaned' },
      outcome: 'blocked',
      reason: 'FINISHED',
    },
    {
      given: 'an unknown verb that holds control characters',
      content: '\u001b[31mDONE\u009b0m\n',
      status: { kind: 'unknown', line: '\u001b[31mDONE\u009b0m' },
      outcome: 'halted',
      reason: 'ended with an unknown status: [31mDONE 0m',
    },
    {
      given: 'a malformed status of two lines',
      content: 'BLOCKED build: red\r\nFINISHED',
      status: { kind: 'malformed', content: 'BLOCKED build: red\r\nFINISHED' },
      outcome: 'blocked',
      reason: 'BLOCKED build: red FINISHED',
    },
  ])(
    'Given a run that ends with $given, When its status is read, Then the item is $outcome and start throws the reason',
    async ({ content, status, outcome, reason }) => {
      // Arrange
      const sut = start;

      // Act
      const ended = sut(run);
      const refusal = expect(ended).rejects.toThrow(
        `T-001 is ${outcome}: ${reason}`,
      );
      await launched();
      endTurn(launchArgs(), FULL_ID);
      writeStatus(launchArgs(), content);
      await nextPoll();
      await refusal;

      // Assert
      const { path } = run.project;
      const at = expect.any(String);
      expect(journal().slice(4)).toEqual([
        { kind: 'status', path, status, at },
        { kind: outcome, path, item: 'T-001', reason, at },
        { kind: 'stop', path, shortId: SHORT_ID, cause: 'status', at },
        { kind: 'settled', path, stateDir: expect.any(String), at },
        { kind: 'run', runId: 'reverse-text', at },
        expect.objectContaining({ kind: 'state' }),
      ]);
      expect(calls(root).map(({ args }) => args[0])).toEqual([
        '--bg',
        'agents',
        'agents',
        'stop',
      ]);
    },
  );

  describe('a run with no status', () => {
    const nextLook = () => vi.advanceTimersByTimeAsync(LOOK_MS);
    const printed = () => vi.mocked(console.log).mock.calls.flat();
    const commands = () => calls(root).map(({ args }) => args[0]);
    const waitOn = (description: string) =>
      recordEvent(
        home,
        JSON.stringify({
          session_id: FULL_ID,
          transcript_path: writeTranscript(stateDirIn(launchArgs())),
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

    // What `craftory pause --now` journals, while `claude` runs the given command.
    const cutDuring = (command: string, mode = 'exited') => {
      const claude = stubClaude(root, mode, FULL_ID);
      const cut = JSON.stringify({
        kind: 'blocked',
        path: run.project.path,
        item: 'T-001',
        reason: 'cut',
        at: '2026-01-01T00:00:00.000Z',
      });
      const write = `[ "$1" = '${command}' ] && echo '${cut}' >> '${join(home, 'journal')}'`;
      const stub = readFileSync(claude, 'utf8');
      writeFileSync(
        claude,
        stub.replace('exec', () => `${write}\nexec`),
      );
    };

    it('Given a live session, When start polls for the status, Then it reads the listing at each fifth poll and prints nothing', async () => {
      // Arrange
      const sut = start;

      // Act
      const ended = sut(run);
      await vi.advanceTimersByTimeAsync(LOOK_MS - 1);
      const beforeFifth = commands();
      await vi.advanceTimersByTimeAsync(1);
      const atFifth = commands();
      await nextLook();

      // Assert
      expect(beforeFifth).toEqual(['--bg', 'agents']);
      expect(atFifth).toEqual(['--bg', 'agents', 'agents']);
      expect(commands()).toEqual(['--bg', 'agents', 'agents', 'agents']);
      expect(printed()).toEqual([ESTIMATE]);
      await finish(ended);
    });

    it('Given a live session, When start waits for it during four looks, Then each wait is of one second or more', async () => {
      // Arrange
      const sut = start;
      const ended = sut(run);
      await launched();
      const waits = vi.spyOn(globalThis, 'setTimeout');

      // Act
      for (let look = 0; look < 4; look += 1) await nextLook();

      // Assert
      const delays = waits.mock.calls.map(([, ms]) => ms);
      expect(delays).toHaveLength(20);
      expect(Math.min(...delays.map(Number))).toBeGreaterThanOrEqual(1000);
      await finish(ended);
    });

    it('Given a pull request that is open, When start waits for its merge, Then each wait is of one second or more', async () => {
      // Arrange
      const sut = start;
      stubClaude(root, 'finished', FULL_ID);
      stubGh(root, { state: 'OPEN', url: URL });
      const ended = sut(run);
      await nextPoll();
      const waits = vi.spyOn(globalThis, 'setTimeout');

      // Act
      await vi.advanceTimersByTimeAsync(3 * 60_000);

      // Assert
      const delays = waits.mock.calls.map(([, ms]) => ms);
      expect(delays).toHaveLength(3);
      expect(Math.min(...delays.map(Number))).toBeGreaterThanOrEqual(1000);
      stubGh(root, { state: 'MERGED', url: URL });
      await vi.advanceTimersByTimeAsync(60_000);
      await ended;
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
        expect(printed()).toEqual([ESTIMATE, line]);
        expect(commands()).toEqual(['--bg', 'agents', 'agents', 'agents']);
        expect(kinds()).toEqual(['start', 'backlog', 'launch', 'session']);
        expect(vi.getTimerCount()).toBe(1);
        await finish(ended);
        expect(kinds()).toContain('done');
      },
    );

    describe('a session that dies', () => {
      const lookTimes = async (mode: string, looks: number) => {
        stubClaude(root, mode, FULL_ID);
        for (let look = 0; look < looks; look += 1) await nextLook();
      };
      const resumes = () =>
        calls(root).filter(({ args }) => args[1] === '--resume');

      it('Given a dead session, When the grace period is over, Then it is resumed once by its full id, with a message and no option', async () => {
        // Arrange
        const sut = start;
        const ended = sut(run);
        await launched();

        // Act
        await lookTimes('exited', GRACE_LOOKS);
        const inGrace = resumes().length;
        await lookTimes('exited', 1);
        await lookTimes('ok', GRACE_LOOKS + 1);

        // Assert
        expect(inGrace).toBe(0);
        expect(resumes().map(({ args, cwd }) => ({ args, cwd }))).toEqual([
          {
            args: [
              '--bg',
              '--resume',
              FULL_ID,
              expect.stringMatching(
                /^Your session ended before the run did\. /,
              ),
            ],
            cwd: run.project.path,
          },
        ]);
        expect(journal().at(-1)).toEqual({
          kind: 'resume',
          path: run.project.path,
          fullId: FULL_ID,
          cause: 'crash',
          at: expect.any(String),
        });
        expect(printed()).toEqual([
          ESTIMATE,
          DEAD,
          'toy-T-001-1 is resumed after a crash, 1 of 2',
        ]);
        await finish(ended);
      });

      it.each(['done', 'failed', 'stopped'])(
        'Given a session listed as %s with no process, When the grace period is over, Then it is resumed once',
        async (state) => {
          // Arrange
          const sut = start;
          const ended = sut(run);
          await launched();

          // Act
          await lookTimes(`no pid: ${state}`, GRACE_LOOKS);
          const inGrace = resumes().length;
          await lookTimes(`no pid: ${state}`, 1);

          // Assert
          expect(inGrace).toBe(0);
          expect(resumes()).toHaveLength(1);
          await finish(ended);
        },
      );

      it('Given a session listed as blocked with no process, When start looks for three grace periods, Then it is not resumed and start says it once', async () => {
        // Arrange
        const sut = start;
        const ended = sut(run);
        await launched();
        const journaled = journal();
        const looks = 3 * (GRACE_LOOKS + 1);

        // Act
        await lookTimes('no pid: blocked', looks);

        // Assert
        expect(resumes()).toEqual([]);
        expect(commands()).toEqual([
          '--bg',
          ...Array.from({ length: looks + 1 }, () => 'agents'),
        ]);
        expect(journal()).toEqual(journaled);
        expect(printed()).toEqual([ESTIMATE, NO_PROCESS]);
        await finish(ended);
        expect(kinds()).toContain('done');
      });

      it.each(['ok', 'gap', 'unlisted', 'no pid: working'])(
        'Given a dead session listed as %s inside the grace period, When it is dead again, Then the grace period starts again',
        async (between) => {
          // Arrange
          const sut = start;
          const ended = sut(run);
          await launched();

          // Act
          await lookTimes('exited', GRACE_LOOKS);
          await lookTimes(between, 1);
          await lookTimes('exited', GRACE_LOOKS);

          // Assert
          expect(resumes()).toEqual([]);
          await finish(ended);
        },
      );

      it('Given a session that crashed twice, When it is dead a third time, Then it gets no resume and start says what the owner can do', async () => {
        // Arrange
        const sut = start;
        const ended = sut(run);
        await launched();

        // Act
        await lookTimes('exited', 2 * GRACE_LOOKS + 1);
        const inSecondGrace = resumes().length;
        await lookTimes('exited', 1);
        const afterIt = resumes().length;
        await lookTimes('exited', GRACE_LOOKS + 1);

        // Assert
        expect(inSecondGrace).toBe(1);
        expect(afterIt).toBe(2);
        expect(resumes()).toHaveLength(2);
        expect(printed()).toEqual([
          ESTIMATE,
          DEAD,
          'toy-T-001-1 is resumed after a crash, 1 of 2',
          'toy-T-001-1 is resumed after a crash, 2 of 2',
          LEFT_TO_ITSELF,
        ]);
        expect(vi.getTimerCount()).toBe(1);
        await finish(ended);
        expect(kinds()).toContain('done');
      });

      it('Given a dead session whose grace period is over, When its run is cut while it is looked at, Then it is not resumed', async () => {
        // Arrange
        const sut = start;
        const ended = expect(sut(run)).rejects.toThrow('T-001 is blocked: cut');
        await launched();
        await lookTimes('exited', GRACE_LOOKS);
        cutDuring('agents');

        // Act
        await nextLook();
        await ended;

        // Assert
        expect(resumes()).toEqual([]);
      });

      it('Given a dead session that is resumed, When its run is cut during the resume, Then it is stopped again', async () => {
        // Arrange
        const sut = start;
        const ended = expect(sut(run)).rejects.toThrow('T-001 is blocked: cut');
        await launched();
        await lookTimes('exited', GRACE_LOOKS);
        cutDuring('--bg');

        // Act
        await nextLook();
        await ended;

        // Assert
        expect(resumes()).toHaveLength(1);
        expect(calls(root).at(-1)?.args).toEqual(['stop', SHORT_ID]);
        expect(journal()).toContainEqual(
          expect.objectContaining({
            kind: 'stop',
            shortId: SHORT_ID,
            cause: 'pause',
          }),
        );
      });

      it('Given a resume that starts a copy, When it answers, Then the copy is stopped and the stop is journaled with its cause', async () => {
        // Arrange
        const sut = start;
        const ended = sut(run);
        await launched();

        // Act
        await lookTimes('copied', GRACE_LOOKS + 1);

        // Assert
        expect(commands().slice(-2)).toEqual(['--bg', 'stop']);
        expect(calls(root).at(-1)?.args).toEqual(['stop', 'c0b1c0b1']);
        expect(journal().slice(-2)).toEqual([
          expect.objectContaining({ kind: 'resume' }),
          {
            kind: 'stop',
            path: run.project.path,
            shortId: 'c0b1c0b1',
            cause: 'copy',
            at: expect.any(String),
          },
        ]);
        await finish(ended);
      });
    });

    describe('a session that asks', () => {
      const asks = () => kinds().filter((kind) => kind.startsWith('ask'));

      it('Given a recorded question with no answer, When start looks three times, Then it is journaled and printed at the first look only, and claude is only asked for its listing', async () => {
        // Arrange
        const sut = start;
        const ended = sut(run);
        await launched();
        const since = new Date().toISOString();
        recordEvent(home, ASKED);

        // Act
        await nextLook();
        const atFirst = [...printed()];
        await nextLook();
        await nextLook();

        // Assert
        expect(atFirst).toEqual([ESTIMATE, QUESTION]);
        expect(printed()).toEqual(atFirst);
        expect(journal().slice(4)).toEqual([
          {
            kind: 'ask',
            path: run.project.path,
            fullId: FULL_ID,
            ask: 'question',
            since,
            at: new Date(Date.parse(since) + LOOK_MS).toISOString(),
          },
        ]);
        expect(commands()).toEqual([
          '--bg',
          ...Array.from({ length: 4 }, () => 'agents'),
        ]);
        await finish(ended);
      });

      it('Given a printed question, When one look finds the session not listed and the next one finds it again, Then the question is not printed again', async () => {
        // Arrange
        const sut = start;
        const ended = sut(run);
        await launched();
        recordEvent(home, ASKED);
        await nextLook();

        // Act
        stubClaude(root, 'gap', FULL_ID);
        await nextLook();
        stubClaude(root, 'ok', FULL_ID);
        await nextLook();

        // Assert
        expect(printed()).toEqual([ESTIMATE, QUESTION, UNSEEN]);
        expect(asks()).toEqual(['ask']);
        await finish(ended);
      });

      it('Given a recorded question and a write built as the one of a sub-agent, When start looks once, Then both asks are journaled and printed', async () => {
        // Arrange
        const sut = start;
        const ended = sut(run);
        await launched();
        recordEvent(home, ASKED);
        await vi.advanceTimersByTimeAsync(1);
        recordEvent(home, SUBAGENT_WRITE);

        // Act
        await nextLook();

        // Assert
        expect(asks()).toEqual(['ask', 'ask']);
        expect(printed()).toEqual([ESTIMATE, QUESTION, PERMISSION]);
        await finish(ended);
      });

      it('Given a turn end built with a task in flight and a write built as the one of its sub-agent, When start looks once, Then the wait and the permission prompt are printed, and the prompt is journaled', async () => {
        // Arrange
        const sut = start;
        const ended = sut(run);
        await launched();
        waitOn('Design');
        recordEvent(home, SUBAGENT_WRITE);

        // Act
        await nextLook();

        // Assert
        expect(asks()).toEqual(['ask']);
        expect(printed()).toEqual([
          ESTIMATE,
          'toy-T-001-1 waits on a background task: Design',
          PERMISSION,
        ]);
        await finish(ended);
      });

      it('Given a recorded write with no answer, When start looks, Then a permission prompt is journaled and printed', async () => {
        // Arrange
        const sut = start;
        const ended = sut(run);
        await launched();
        recordEvent(home, WRITE);

        // Act
        await nextLook();

        // Assert
        expect(asks()).toEqual(['ask']);
        expect(printed()).toEqual([ESTIMATE, PERMISSION]);
        await finish(ended);
      });

      it('Given a question that was answered, When start looks, Then its end is journaled and not printed, and the next question is printed', async () => {
        // Arrange
        const sut = start;
        const ended = sut(run);
        await launched();

        // Act
        for (const payload of [ASKED, ANSWERED, ASKED]) {
          recordEvent(home, payload);
          await nextLook();
        }

        // Assert
        expect(asks()).toEqual(['ask', 'ask-ended', 'ask']);
        expect(printed()).toEqual([ESTIMATE, QUESTION, QUESTION]);
        await finish(ended);
      });

      it('Given a pending question, When another start comes, Then it prints the question again and journals no other ask', async () => {
        // Arrange
        const sut = start;
        const older = expect(sut(run)).rejects.toThrow(TOOK_OVER);
        await launched();
        recordEvent(home, ASKED);
        await nextLook();
        vi.mocked(console.log).mockClear();

        // Act
        const ended = sut(run);
        await nextLook();
        await older;

        // Assert
        expect(printed()).toEqual([
          'toy-T-001-1 is already building: start waits for its status',
          QUESTION,
        ]);
        expect(asks()).toEqual(['ask']);
        await finish(ended);
      });

      it.each([
        { given: 'dead', mode: 'exited', line: DEAD },
        { given: 'not listed', mode: 'gap', line: UNSEEN },
        {
          given: 'listed with no process',
          mode: 'no pid: working',
          line: NO_PROCESS,
        },
      ])(
        'Given a session that is $given, When a question comes or is answered, Then no ask is raised and none ends',
        async ({ mode, line }) => {
          // Arrange
          const sut = start;
          const ended = sut(run);
          await launched();
          recordEvent(home, ASKED);
          await nextLook();
          stubClaude(root, mode, FULL_ID);

          // Act
          for (const payload of [ANSWERED, ASKED]) {
            recordEvent(home, payload);
            await nextLook();
          }

          // Assert
          expect(asks()).toEqual(['ask']);
          expect(printed()).toEqual([ESTIMATE, QUESTION, line]);
          await finish(ended);
        },
      );

      it.each([
        { prompt: 'sandbox request', wait: 'on a sandbox request' },
        { prompt: 'dialog open', wait: 'on an open dialog' },
      ])(
        'Given a session listed with the documented value "$prompt", When start looks twice, Then the ask is printed once',
        async ({ prompt, wait }) => {
          // Arrange
          const sut = start;
          const ended = sut(run);
          await launched();
          stubClaude(root, `waiting: ${prompt}`, FULL_ID);

          // Act
          await nextLook();
          await nextLook();

          // Assert
          expect(printed()).toEqual([
            ESTIMATE,
            `toy-T-001-1 waits for the owner ${wait}: claude attach 92888960 opens it`,
          ]);
          expect(asks()).toEqual(['ask']);
          await finish(ended);
        },
      );

      it('Given a recorded turn end and an idle session, When it holds for 60 s, Then start prints it at that look and not before, and once', async () => {
        // Arrange
        const sut = start;
        const ended = sut(run);
        await launched();
        recordEvent(home, TURN_ENDED);
        stubClaude(root, 'idle', FULL_ID);

        // Act
        await vi.advanceTimersByTimeAsync(11 * LOOK_MS);
        const before = [...printed()];
        await nextLook();
        await nextLook();

        // Assert
        expect(before).toEqual([ESTIMATE]);
        expect(printed()).toEqual([ESTIMATE, PROSE]);
        expect(asks()).toEqual(['ask']);
        await finish(ended);
      });

      it('Given a recorded question, When the run is cut while claude lists its sessions, Then no ask is journaled', async () => {
        // Arrange
        const sut = start;
        const ended = expect(sut(run)).rejects.toThrow('T-001 is blocked: cut');
        await launched();
        recordEvent(home, ASKED);
        cutDuring('agents', 'ok');

        // Act
        await nextLook();
        await ended;

        // Assert
        expect(asks()).toEqual([]);
        expect(printed()).not.toContain(QUESTION);
      });
    });

    it('Given a process left by the run, When the item ends, Then it is ended once the session has exited, and journaled', async () => {
      // Arrange
      const sut = start;
      const session = startProcess();
      run = { ...run, claude: stubClaude(root, 'ok', FULL_ID, session.pid) };
      const ended = sut(run);
      await launched();
      const stateDir = join(root, 'home-runs', runs()[0] ?? '');
      const left = startProcess({ CRAFT_DRIVER_STATE: stateDir }, 'left');
      const exit = once(left.child, 'exit');
      const other = startProcess({ CRAFT_DRIVER_STATE: `${stateDir}X` });

      // Act
      endTurn(launchArgs(), FULL_ID);
      writeStatus(launchArgs(), `FINISHED ${URL}\n`);
      await nextPoll();
      await nextPoll();
      const whileItRuns = kinds();
      await endProcess(session);
      await nextPoll();
      await ended;

      // Assert
      expect(whileItRuns).toEqual([
        'start',
        'backlog',
        'launch',
        'session',
        'status',
        'done',
        'stop',
      ]);
      expect(journal().slice(6, 8)).toEqual([
        {
          kind: 'stop',
          path: run.project.path,
          shortId: SHORT_ID,
          cause: 'status',
          at: expect.any(String),
        },
        {
          kind: 'leftover',
          path: run.project.path,
          pid: left.pid,
          command: expect.stringContaining(' left'),
          at: expect.any(String),
        },
      ]);
      expect(await exit).toEqual([null, 'SIGKILL']);
      expect(other.child.signalCode).toBeNull();
    });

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
      expect(printed()).toEqual([ESTIMATE, UNSEEN, UNSEEN]);
      await finish(ended);
    });

    it('Given a live session that waits on one task then on another, When start polls for the status, Then each task is said once', async () => {
      // Arrange
      const sut = start;
      const ended = sut(run);
      await launched();

      // Act
      for (const description of ['Design', 'Design', 'Plan']) {
        waitOn(description);
        await nextLook();
      }

      // Assert
      expect(printed()).toEqual([
        ESTIMATE,
        'toy-T-001-1 waits on a background task: Design',
        'toy-T-001-1 waits on a background task: Plan',
      ]);
      await finish(ended);
    });
  });
});

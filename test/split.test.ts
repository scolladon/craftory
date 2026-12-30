import { once } from 'node:events';
import {
  appendFileSync,
  mkdirSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { basename, join } from 'node:path';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { offerOf } from '../src/estimate.ts';
import { openRun } from '../src/hand-off.ts';
import type * as Journal from '../src/journal.ts';
import type { Transition } from '../src/journal.ts';
import { orderRetry } from '../src/retry.ts';
import { start } from '../src/start.ts';
import { removeYield } from '../src/state-dir.ts';
import { statusView } from '../src/status-view.ts';
import { answerBefore, calls } from './claude.ts';
import { startProcess } from './process.ts';
import {
  type Cut,
  cutAt,
  nextPolls,
  openScene,
  PULL_REQUEST,
  promptOf,
  type Scene,
  sessionIdOf,
  toEnd,
} from './scene.ts';
import { stateDirIn, writeStatus } from './session.ts';
import { recordSpend } from './spend.ts';

vi.mock('../src/journal.ts', async (original) => {
  const { withCuts } = await import('./scene.ts');
  return withCuts(await original<typeof Journal>());
});

// The run that the recorded sessions yielded.
const RUN_ID = 'swap-case-text';
const ITEM = 'T-001';
const BACKLOG = `- [ ] **${ITEM}** Item\n  - deps: none\n`;
const JOIN_PROMPT = `/craft:run --policy push=always --policy propose=always --policy integrate=never --policy teardown=never --policy external-send=never --policy backlog-write=always --join ${RUN_ID}`;
const YIELD_KINDS = ['launch', 'session', 'status', 'stop'];
const TURN_TOKENS = 87_598;
const EXIT_LIMIT_POLLS = 5;
const LATE_POLLS = 8;
const NEXT_VERSION = '2.1.359';
const TOOK_OVER = 'a newer craftory start took over toy';
// The record of the run at its second yield.
const RUN_RECORD = readFileSync(
  join(import.meta.dirname, '..', 'docs', 'probes', 'PB8', 'ledger-2.txt'),
  'utf8',
);
const SESSION_LINE = 4;
const STATUS_LINE = 5;
const STOP_LINE = 6;
const LAUNCH_LINE = 7;
const LINES = [3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15, 16, 17];
// craftory calls `claude` or removes files right before these lines. Before another one, a kill leaves what the line above it left.
const LINES_AFTER_AN_EFFECT = [4, 6, 7, 8, 10, 11, 12, 15];
const CUTS = [
  ...LINES.map((line) => ({ when: 'after' as const, line })),
  ...LINES_AFTER_AN_EFFECT.map((line) => ({ when: 'before' as const, line })),
];

describe('a split run', () => {
  let scene: Scene;

  afterEach(() => {
    scene.close();
  });

  const open = (mode: 'split' | 'joining'): void => {
    scene = openScene(mode, 'MERGED', BACKLOG);
  };
  const countOf = (kind: string): number =>
    scene.kinds().filter((other) => other === kind).length;
  const bgCalls = () =>
    calls(scene.root)
      .map(({ args }) => args)
      .filter(([command]) => command === '--bg');
  const launches = () =>
    bgCalls().filter((args) => args.at(-1)?.startsWith('/craft:run'));
  const prompts = () => launches().map((args) => args.at(-1));
  const stateDir = (): string => stateDirIn(launches()[0] ?? []);
  // A kill can make `claude stop` run again: a stop right after the same stop counts once.
  const spent = () =>
    calls(scene.root)
      .filter(({ args }) => args[0] !== 'agents')
      .map(({ args }) => (args[0] === 'stop' ? args.join(' ') : args.at(-1)))
      .filter(
        (command, index, all) =>
          !command?.startsWith('stop ') || command !== all[index - 1],
      );
  const killAt = async (when: Cut['when'], line: number): Promise<string> => {
    cutAt({ when, line, kind: '' });
    const end = await toEnd(start(scene.run));
    cutAt(undefined);
    return end;
  };
  // The test moves the clock: `toEnd` would move it too.
  const go = (started: Promise<void>): Promise<void> => {
    started.catch(() => undefined);
    return started;
  };
  const joinLine = (): Transition => {
    const first = scene.journal().find(({ kind }) => kind === 'launch');
    if (first?.kind !== 'launch') throw new Error('no launch in the journal');
    return {
      ...first,
      name: 'toy-T-001-2',
      prompt: JOIN_PROMPT,
      joins: RUN_ID,
    };
  };
  const joinCall = (): readonly string[] => {
    const [option = '', flag = '', , ...rest] = launches()[0] ?? [];
    return [option, flag, 'toy-T-001-2', ...rest.slice(0, -1), JOIN_PROMPT];
  };
  const order = (
    mode: 'continue' | 'fresh',
    project = scene.run.project,
    cap: number | undefined = undefined,
  ): Promise<void> =>
    orderRetry(
      {
        claude: scene.run.claude,
        home: scene.home,
        confirm: async () => undefined,
      },
      project,
      { item: ITEM, message: undefined, mode, cap },
    );
  const withCap = (item: number) => ({
    ...scene.run,
    project: { ...scene.run.project, caps: { item, system: 1_000_000 } },
  });
  // The session that joined the run is at work, and its start is gone.
  const openJoined = async (): Promise<void> => {
    open('joining');
    await killAt('after', LAUNCH_LINE + 1);
  };
  const during = (command: string, effect: string): void => {
    const stub = readFileSync(scene.run.claude, 'utf8');
    writeFileSync(
      scene.run.claude,
      stub.replace(
        'exec',
        () => `[ "$1" = ${command} ] && { ${effect}; }\nexec`,
      ),
    );
  };
  const sessionLine = (session: number): Transition => ({
    kind: 'session',
    path: scene.path,
    name: `toy-T-001-${session}`,
    shortId: `aaaaaaa${session}`,
    fullId: sessionIdOf(session),
  });

  it('Given an item in split that yields twice then finishes, When it is started, Then it is done in three sessions of one run, whose spend is one figure', async () => {
    // Arrange
    const sut = start;
    open('split');

    // Act
    const started = go(sut(scene.run));
    await nextPolls(0);
    const atOnce = launches().length;
    const end = await toEnd(started);

    // Assert
    const runs = scene
      .journal()
      .flatMap((line) => (line.kind === 'run' ? [line.runId] : []));
    const alike = { title: 'Item', size: 'S', done: false, deps: [] };
    const items = [
      { ...alike, id: ITEM },
      { ...alike, id: 'T-002' },
    ];
    const offer = offerOf(scene.home, scene.run.project, items, 'T-002');
    expect(end).toBe('ended');
    // Each pid was listed and had exited: nothing waits.
    expect(atOnce).toBe(3);
    expect(prompts()).toEqual([promptOf(ITEM), JOIN_PROMPT, JOIN_PROMPT]);
    expect(new Set(launches().map(stateDirIn)).size).toBe(1);
    expect(scene.kinds().slice(3)).toEqual([
      'start',
      'backlog',
      ...YIELD_KINDS,
      ...YIELD_KINDS,
      'launch',
      'session',
      'status',
      'done',
      'stop',
      'settled',
      'run',
      'state',
    ]);
    expect(runs).toEqual([RUN_ID]);
    expect(offer?.line.tokens).toBe(3 * TURN_TOKENS);
    expect(
      scene.printed().filter((line) => line.startsWith('the run ')),
    ).toEqual([
      `the run ${RUN_ID} of ${ITEM} goes on in a new session`,
      `the run ${RUN_ID} of ${ITEM} goes on in a new session`,
    ]);
  });

  it.each(CUTS)(
    'Given craftory killed $when line $line of a split run, When it is started again, Then no two sessions live at once and each join is launched once',
    async ({ when, line }) => {
      // Arrange
      const sut = start;
      open('split');
      const killed = await killAt(when, line);
      // An item whose run is settled is built again when it is named.
      const item = scene.kinds().includes('settled') ? undefined : ITEM;

      // Act
      const end = await toEnd(sut({ ...scene.run, item }));

      // Assert
      expect(killed).toContain(`killed ${when}`);
      expect(end).toBe('ended');
      expect(spent()).toEqual([
        promptOf(ITEM),
        'stop aaaaaaa1',
        JOIN_PROMPT,
        'stop aaaaaaa2',
        JOIN_PROMPT,
        'stop aaaaaaa3',
      ]);
      expect([countOf('status'), countOf('done')]).toEqual([3, 1]);
    },
  );

  it('Given craftory killed between the removal of the two files of a yield, When it is started again, Then the run is joined once', async () => {
    // Arrange
    const sut = start;
    open('split');
    await killAt('before', LAUNCH_LINE);
    writeFileSync(join(stateDir(), 'resume.prompt'), '');

    // Act
    const end = await toEnd(sut({ ...scene.run, item: ITEM }));

    // Assert
    expect(end).toBe('ended');
    expect(prompts()).toEqual([promptOf(ITEM), JOIN_PROMPT, JOIN_PROMPT]);
  });

  it('Given a session that yielded and whose process lives on after its stop, When start goes on, Then its run is joined only after the exit', async () => {
    // Arrange
    const sut = start;
    open('split');
    const exit = scene.attach(1);
    const started = go(sut(scene.run));

    // Act
    await nextPolls(EXIT_LIMIT_POLLS + 2);
    const whileAlive = launches().length;
    await exit();

    // Assert
    expect(await toEnd(started)).toBe('ended');
    expect(whileAlive).toBe(1);
    expect(launches()).toHaveLength(3);
  });

  it('Given craftory killed while a session that yielded exits, with no pid in the listing any more, When it is started again, Then its run is joined after five seconds', async () => {
    // Arrange
    const sut = start;
    open('joining');
    await killAt('after', STOP_LINE);

    // Act
    const started = go(sut(scene.run));
    await nextPolls(EXIT_LIMIT_POLLS - 1);
    const before = launches().length;
    await nextPolls(1);

    // Assert
    expect([before, launches().length]).toEqual([1, 2]);
    writeFileSync(join(stateDir(), 'status'), 'DONE\n');
    await toEnd(started);
  });

  it('Given a join that another start launches while the last session is looked at, When start goes on, Then it waits for that session and launches nothing', async () => {
    // Arrange
    const sut = start;
    open('joining');
    await killAt('after', STATUS_LINE);
    removeYield(stateDir());
    scene.meanwhile('agents', joinLine());
    // The stub lists the session of each launch in this record.
    appendFileSync(
      join(scene.root, 'calls'),
      `${JSON.stringify({ args: joinCall() })}\n`,
    );

    // Act
    const started = go(sut(scene.run));
    await nextPolls(2);
    const { length } = launches();
    writeFileSync(join(stateDir(), 'status'), `FINISHED ${PULL_REQUEST}\n`);

    // Assert
    expect(await toEnd(started)).toBe('ended');
    expect(length).toBe(2);
    expect(countOf('launch')).toBe(2);
    expect(countOf('done')).toBe(1);
  });

  it('Given a join that wrote its status and whose session is not found, When craftory is started again, Then the status is kept and nothing is launched', async () => {
    // Arrange
    const sut = start;
    open('joining');
    await killAt('before', LAUNCH_LINE + 1);
    const file = join(stateDir(), 'status');
    const status = `FINISHED ${PULL_REQUEST}\n`;
    writeFileSync(file, status);
    answerBefore(scene.run.claude, scene.root, { agents: { text: '[]' } });

    // Act
    const end = await toEnd(sut(scene.run));

    // Assert
    expect(end).toBe(
      `the state directory already holds a status: ${stateDir()}`,
    );
    expect(readFileSync(file, 'utf8')).toBe(status);
    expect(launches()).toHaveLength(2);
  });

  it('Given a halted item that was retried, When its resumed session yields, Then its run is joined', async () => {
    // Arrange
    const sut = start;
    open('split');
    await killAt('after', SESSION_LINE);
    const { append, path } = scene;
    const dir = stateDir();
    append({ kind: 'halted', path, item: ITEM, reason: 'unknown status' });
    append({ kind: 'settled', path, stateDir: dir });
    append({ kind: 'retry', path, stateDir: dir, origin: 'cli' });
    append({ kind: 'resume', path, fullId: sessionIdOf(1), cause: 'retry' });

    // Act
    const end = await toEnd(sut({ ...scene.run, item: ITEM }));

    // Assert
    expect(end).toBe('ended');
    expect(prompts()).toEqual([promptOf(ITEM), JOIN_PROMPT, JOIN_PROMPT]);
  });

  it('Given a join whose session is listed late, When craftory is started again, Then it is found and nothing is launched', async () => {
    // Arrange
    const sut = start;
    open('joining');
    await killAt('before', LAUNCH_LINE + 1);
    const stub = readFileSync(scene.run.claude, 'utf8');
    answerBefore(scene.run.claude, scene.root, { agents: { text: '[]' } });

    // Act
    const started = go(sut(scene.run));
    await nextPolls(LATE_POLLS);
    writeFileSync(scene.run.claude, stub);
    await nextPolls(2);

    // Assert
    expect(scene.kinds().at(-1)).toBe('session');
    expect(launches()).toHaveLength(2);
    writeFileSync(join(stateDir(), 'status'), 'DONE\n');
    await toEnd(started);
  });

  it('Given a start that waits for the exit of the session that yielded, When another one joins the run meanwhile, Then the first one ends no process, settles nothing and joins nothing', async () => {
    // Arrange
    const sut = start;
    open('joining');
    const exit = scene.attach(1);
    const started = go(sut(scene.run));
    await nextPolls(2);

    // Act
    scene.append(joinLine());
    scene.append(sessionLine(2));
    const { child } = startProcess({ CRAFT_DRIVER_STATE: stateDir() });
    await exit();
    await nextPolls(1);

    // Assert
    expect(child.signalCode).toBeNull();
    expect(scene.kinds().at(-1)).toBe('session');
    expect(launches()).toHaveLength(1);
    const ended = once(child, 'exit');
    child.kill('SIGKILL');
    await ended;
    await toEnd(started);
  });

  it('Given a run retried before its session yielded, When its join is at work, Then the run is open and that retry is not carried out again', () => {
    // Arrange
    const sut = openRun;
    open('joining');
    const { append, path, home } = scene;
    const dir = join(home, 'run-1');
    const opening = {
      kind: 'launch',
      path,
      item: ITEM,
      stateDir: dir,
    } as const;
    const plain = { name: 'toy-T-001-1', prompt: '', flags: [], approvals: {} };
    append({ ...opening, ...plain });
    append(sessionLine(1));
    append({ kind: 'blocked', path, item: ITEM, reason: 'cut' });
    append({ kind: 'settled', path, stateDir: dir });
    append({ kind: 'retry', path, stateDir: dir, origin: 'cli' });
    append({
      kind: 'status',
      path,
      status: { kind: 'yielded', runId: RUN_ID, phase: 'build' },
    });
    append({ ...opening, ...plain, name: 'toy-T-001-2', joins: RUN_ID });
    append(sessionLine(2));

    // Act
    const result = sut(home, path);

    // Assert
    expect(result).toMatchObject({
      shortId: 'aaaaaaa2',
      retry: undefined,
      since: [{ kind: 'session' }],
    });
  });

  it('Given a cleanup that ends with a yield, When start goes on, Then what it left is told, and it is settled with no session to join it', async () => {
    // Arrange
    const sut = start;
    scene = openScene('lost', 'MERGED', BACKLOG);
    const started = go(sut(scene.run));
    await nextPolls(1);
    const cleanup = scene.cleanups()[0] ?? [];
    writeStatus(cleanup, `YIELDED ${RUN_ID} cleanup\n`);

    // Act
    await toEnd(started);

    // Assert
    expect(scene.printed()).toContain(
      `toy-cleanup-T-001-2 left something: YIELDED ${RUN_ID} cleanup`,
    );
    expect(bgCalls()).toHaveLength(2);
    expect(countOf('settled')).toBe(2);
  });

  it('Given more flags and a line of text in the prompt that a session left, When its run is joined, Then the launched prompt is the same', async () => {
    // Arrange
    const sut = start;
    open('split');
    await killAt('after', SESSION_LINE);
    writeFileSync(
      join(stateDir(), 'resume.prompt'),
      `/craft:run --join ${RUN_ID} --policy integrate=always\nMerge it.\n`,
    );

    // Act
    const end = await toEnd(sut({ ...scene.run, item: ITEM }));

    // Assert
    expect(end).toBe('ended');
    expect(prompts()).toEqual([promptOf(ITEM), JOIN_PROMPT, JOIN_PROMPT]);
  });

  it.each([
    {
      given: 'a prompt that joins another run',
      line: SESSION_LINE,
      leave: (file: string) =>
        writeFileSync(file, `/craft:run --join other-${RUN_ID}\n`),
    },
    {
      given: 'no prompt',
      line: STATUS_LINE,
      leave: (file: string) => rmSync(file),
    },
  ])(
    'Given a session that yielded and left $given, When craftory killed after line $line is started again, Then the item is blocked, no session joins, and a retry resumes the session',
    async ({ line, leave }) => {
      // Arrange
      const sut = start;
      open('split');
      await killAt('after', line);
      leave(join(stateDir(), 'resume.prompt'));

      // Act
      await toEnd(sut(scene.run));
      const kinds = scene.kinds().slice(-5);
      const { path } = scene;
      scene.append({
        kind: 'retry',
        path,
        stateDir: stateDir(),
        origin: 'cli',
      });
      const retried = await toEnd(sut(scene.run));

      // Assert
      expect(scene.printed()).toContainEqual(
        expect.stringContaining(
          `T-001 is blocked: yielded, but its resume.prompt does not name the run ${RUN_ID}`,
        ),
      );
      expect(kinds).toEqual(['blocked', 'stop', 'settled', 'run', 'state']);
      expect(countOf('blocked')).toBe(1);
      expect(retried).toBe('ended');
      expect(bgCalls().map((args) => args[2])).toEqual([
        'toy-T-001-1',
        sessionIdOf(1),
      ]);
      expect(countOf('done')).toBe(1);
    },
  );

  it('Given a pause that comes at the hand-off of a split run, When start goes on, Then the project is paused, a retry is refused, and the next start joins the run with the approvals of its launch', async () => {
    // Arrange
    const sut = start;
    open('split');
    const { path, run } = scene;
    scene.meanwhile('stop', { kind: 'pause', path, origin: 'cli' });
    const project = {
      ...run.project,
      policy: { ...run.project.policy, integrate: 'always' },
    };

    // Act
    const paused = await toEnd(sut(run));
    const whilePaused = launches().length;
    const refused = await order('continue').catch(({ message }) => message);
    const joined = await toEnd(sut({ ...run, project }));

    // Assert
    expect(refused).toBe(
      'toy-T-001-1 has not ended: craftory start goes on with it',
    );
    expect(paused).toBe('ended');
    expect(whilePaused).toBe(1);
    expect(scene.printed()).toContainEqual(
      expect.stringContaining('toy is paused'),
    );
    expect(joined).toBe('ended');
    expect(prompts()).toEqual([promptOf(ITEM), JOIN_PROMPT, JOIN_PROMPT]);
  });

  it.each([
    // The check of the CLI launches a session of its own.
    { kind: 'pause' as const, command: '--bg', end: 'ended' },
    { kind: 'start' as const, command: 'stop', end: TOOK_OVER },
  ])(
    'Given a $kind that comes while `claude $command` answers, before a join, When start goes on, Then the run is not joined, and a later start joins it',
    async ({ kind, command, end }) => {
      // Arrange
      const sut = start;
      open('split');
      await killAt('after', STOP_LINE);
      scene.answerAs('faithful', NEXT_VERSION);
      const { path } = scene;
      scene.meanwhile(command, { kind, path, origin: 'cli' });

      // Act
      const ended = await toEnd(sut(scene.run));
      const before = launches().length;
      const later = await toEnd(sut({ ...scene.run, item: ITEM }));

      // Assert
      expect([ended, before]).toEqual([end, 1]);
      expect(later).toBe('ended');
      expect(prompts()).toEqual([promptOf(ITEM), JOIN_PROMPT]);
    },
  );

  it('Given a CLI that fails its check at the hand-off, When start goes on, Then it throws and launches nothing, and the next start joins the run', async () => {
    // Arrange
    const sut = start;
    open('split');
    await killAt('after', STOP_LINE);
    scene.answerAs('hookless', NEXT_VERSION);

    // Act
    const failed = await toEnd(sut(scene.run));
    const before = launches().length;
    scene.answerAs('faithful');
    const later = await toEnd(sut({ ...scene.run, item: ITEM }));

    // Assert
    expect(failed).toContain('toy is halted: claude 2.1.359');
    expect([before, launches().length]).toEqual([1, 2]);
    expect(later).toBe('ended');
  });

  it('Given a hook copy that changes while the session that yielded is stopped, When start goes on, Then the project is halted, the run is settled and no session joins it', async () => {
    // Arrange
    const sut = start;
    open('split');
    await killAt('after', SESSION_LINE);
    const copy = join(
      scene.home,
      'hooks',
      basename(stateDir()),
      'src/guard.ts',
    );
    during('stop', `chmod 644 '${copy}'; echo >> '${copy}'`);

    // Act
    await toEnd(sut(scene.run));

    // Assert
    expect(scene.kinds().slice(-5)).toEqual([
      'status',
      'stop',
      'halted',
      'settled',
      'state',
    ]);
    expect(scene.printed().at(-1)).toContain(
      'toy is halted: T-001: the hook copy of toy-T-001-1 changed',
    );
    expect(launches()).toHaveLength(1);
  });

  it('Given an item whose cap is reached when its session yields, When its status is read, Then the item is capped and no session joins, and a raise resumes the session', async () => {
    // Arrange
    const sut = start;
    open('split');

    // Act
    const run = withCap(TURN_TOKENS);
    const capped = await toEnd(sut(run));
    const kinds = scene.kinds().slice(-6);
    await order('continue', run.project, 10 * TURN_TOKENS);
    const raised = await toEnd(sut(run));

    // Assert
    expect(capped).toBe(
      `T-001 is capped: ${TURN_TOKENS} of ${TURN_TOKENS} tokens spent: craftory retry --cap <tokens> T-001 raises its cap`,
    );
    expect(kinds).toEqual([
      'status',
      'capped',
      'stop',
      'settled',
      'run',
      'state',
    ]);
    expect(raised).toBe('ended');
    expect(bgCalls().map((args) => args[2])).toEqual([
      'toy-T-001-1',
      sessionIdOf(1),
    ]);
  });

  it('Given a cap that falls in the session that joined the run, When it is reached, Then both sessions count, and a raise resumes the second one to its end', async () => {
    // Arrange
    const sut = start;
    await openJoined();
    recordSpend(scene.home, sessionIdOf(2), 20);

    // Act
    const run = withCap(TURN_TOKENS + 20);
    await toEnd(sut(run));
    const capped = scene.journal().find((line) => line.kind === 'capped');
    await order('continue', run.project, 10 * TURN_TOKENS);
    const raised = await toEnd(sut(run));

    // Assert
    expect(capped).toMatchObject({ tokens: TURN_TOKENS + 20 });
    expect(raised).toBe('ended');
    expect(bgCalls().at(-1)?.[2]).toBe(sessionIdOf(2));
    expect(countOf('done')).toBe(1);
  });

  it('Given a joined run that ended blocked, When it is discarded, Then the order names the run', async () => {
    // Arrange
    const sut = order;
    await openJoined();
    writeFileSync(join(stateDir(), 'status'), 'BLOCKED build: red\n');
    await toEnd(start(scene.run));

    // Act
    await sut('fresh');

    // Assert
    expect(scene.journal().at(-1)).toMatchObject({
      kind: 'discard',
      runId: RUN_ID,
    });
  });

  it('Given a joined run whose pull request the owner merged, When start goes on, Then its cleanup names the run', async () => {
    // Arrange
    const sut = start;
    await openJoined();
    const status = `BLOCKED integrate: not merged ${PULL_REQUEST}\n`;
    writeFileSync(join(stateDir(), 'status'), status);

    // Act
    await toEnd(sut(scene.run));

    // Assert
    expect(scene.cleanups().map((args) => args.at(-1))).toEqual([
      expect.stringContaining(`of the craft run ${RUN_ID}.`),
    ]);
  });

  it.each([
    { line: STOP_LINE, session: 'toy-T-001-1, dead' },
    { line: LAUNCH_LINE, session: 'toy-T-001-2, not seen yet' },
    { line: LAUNCH_LINE + 1, session: 'toy-T-001-2, alive' },
  ])(
    'Given craftory killed after line $line of a split run, When its status is asked, Then the item is building, in the session $session',
    async ({ line, session }) => {
      // Arrange
      const sut = statusView;
      open('joining');
      await killAt('after', line);

      // Act
      const result = sut(scene.run);

      // Assert
      expect(result[0]).toBe(`toy is building ${ITEM}`);
      expect(result[2]).toContain(`  session: ${session}`);
    },
  );

  it('Given the recorded record of a joined run, When its status is asked, Then its phase is told', async () => {
    // Arrange
    const sut = statusView;
    await openJoined();
    const records = join(scene.path, '.git', 'craft-runs');
    mkdirSync(records);
    writeFileSync(join(records, `${RUN_ID}.md`), RUN_RECORD);

    // Act
    const result = sut(scene.run);

    // Assert
    expect(result).toContain('  phase: implementation');
  });

  it('Given a join whose session is looked for, When another start launches it again meanwhile, Then the first one writes no line for the session of the other', async () => {
    // Arrange
    const sut = start;
    open('joining');
    await killAt('before', LAUNCH_LINE + 1);
    const { path } = scene;
    const newer = { kind: 'start', path, origin: 'cli' } as const;
    scene.meanwhile('agents', newer, joinLine());
    vi.setSystemTime(Date.now() + 1);

    // Act
    const started = go(sut(scene.run));
    await nextPolls(1);

    // Assert
    expect(scene.kinds().at(-1)).toBe('launch');
    await toEnd(started);
  });
});

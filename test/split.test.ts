import { once } from 'node:events';
import { readFileSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { offerOf } from '../src/estimate.ts';
import { openRun } from '../src/hand-off.ts';
import type * as Journal from '../src/journal.ts';
import type { Transition } from '../src/journal.ts';
import { start } from '../src/start.ts';
import { answerBefore, calls } from './claude.ts';
import { startProcess } from './process.ts';
import {
  type Cut,
  cutAt,
  nextPolls,
  openScene,
  promptOf,
  type Scene,
  sessionIdOf,
  toEnd,
} from './scene.ts';
import { stateDirIn, writeStatus } from './session.ts';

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
  const launches = () => bgCalls().filter(([, option]) => option === '--name');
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
  const joinLine = (at = 'toy-T-001-2'): Transition => {
    const first = scene.journal().find(({ kind }) => kind === 'launch');
    if (first?.kind !== 'launch') throw new Error('no launch in the journal');
    return { ...first, name: at, prompt: JOIN_PROMPT, joins: RUN_ID };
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
});

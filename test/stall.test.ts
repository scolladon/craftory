import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { openRun, type Run } from '../src/hand-off.ts';
import type * as Journal from '../src/journal.ts';
import { recordEvent } from '../src/recorder.ts';
import type { ListedSession } from '../src/session-host.ts';
import { stalledBoundary } from '../src/stall.ts';
import { start } from '../src/start.ts';
import { calls } from './claude.ts';
import {
  cutAt,
  nextPolls,
  openScene,
  POLL_MS,
  PULL_REQUEST,
  promptOf,
  RUN_ID,
  type Scene,
  sessionIdOf,
  toEnd,
} from './scene.ts';
import { stateDirIn, writeTranscript } from './session.ts';

vi.mock('../src/journal.ts', async (original) => {
  const { withCuts } = await import('./scene.ts');
  return withCuts(await original<typeof Journal>());
});

const PROBES = join(import.meta.dirname, '..', 'docs', 'probes');
// The recorded run records of craft, and their line that opens a boundary.
const COMPACT = { file: 'F-041/ledger.txt', id: 'slugify-text', line: 30 };
const SPLIT = { file: 'PB8/ledger-1.txt', id: 'swap-case-text', line: 28 };
type Lines = typeof COMPACT;
const linesUpTo = ({ file, id, line }: Lines): string =>
  readFileSync(join(PROBES, file), 'utf8')
    .split('\n')
    .slice(0, line)
    .map((text) => `${text.replaceAll(id, RUN_ID)}\n`)
    .join('');
const payloadAt = (file: string, line: number): object =>
  JSON.parse(
    readFileSync(join(PROBES, file), 'utf8').split('\n')[line - 1] ?? '',
  ).payload;

const ITEM = 'T-001';
const BACKLOG = `- [ ] **${ITEM}** Item\n  - deps: none\n`;
const JOIN_PROMPT = `/craft:run --policy push=always --policy propose=always --policy integrate=never --policy teardown=never --policy external-send=never --policy backlog-write=always --join ${RUN_ID}`;
const MESSAGE =
  'Your run stopped at a boundary between two phases, and nothing continued it. Continue the same run to its end.';
const proseOf = (session: number): string =>
  `toy-T-001-${session} waits for the owner, its turn ended with no status: claude attach aaaaaaa${session} opens it`;
const STALL_MS = 300_000;
const MINUTE_MS = 60_000;
const PROSE_MS = MINUTE_MS;
const LOOK_MS = 5000;
const NEXT_VERSION = '2.1.359';
const TOOK_OVER = 'a newer craftory start took over toy';
// A stop of a session, then its resume.
const SESSION_END = payloadAt('PB3/events-s2.jsonl', 15);
const SESSION_RESUMED = payloadAt('PB3/events-s2.jsonl', 16);
const IDLE: ListedSession = { pid: 4343, status: 'idle' };
const BUSY: ListedSession = { pid: 4343, status: 'busy' };
const STOP = 'stop aaaaaaa1';
// The check of the CLI waits for its own sessions.
const CHECK_POLLS = 30;
const EXIT_POLLS = 3;
const MODES = [
  { mode: 'compact', lines: COMPACT },
  { mode: 'split', lines: SPLIT },
];

describe('a run that stalls at a boundary', () => {
  let scene: Scene;

  afterEach(() => {
    scene.close();
  });

  const bgCalls = () =>
    calls(scene.root)
      .map(({ args }) => args)
      .filter(([command]) => command === '--bg');
  const launches = () =>
    bgCalls().filter((args) => args.at(-1)?.startsWith('/craft:run'));
  // The check of the CLI resumes a session of its own.
  const resumes = () =>
    bgCalls().filter(
      ([, option, id]) => option === '--resume' && id === sessionIdOf(1),
    );
  const stateDir = (): string => stateDirIn(launches()[0] ?? []);
  const countOf = (kind: string): number =>
    scene.kinds().filter((other) => other === kind).length;
  const recordFile = (): string =>
    join(scene.path, '.git', 'craft-runs', `${RUN_ID}.md`);
  const record = (session: number, payload: object): void =>
    recordEvent(
      scene.home,
      JSON.stringify({
        ...payload,
        session_id: sessionIdOf(session),
        transcript_path: writeTranscript(stateDir()),
      }),
    );
  const endTurn = (session: number): void =>
    record(session, { hook_event_name: 'Stop' });
  // The shell runs this right before the stub answers the command.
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
  // The session that this word starts or resumes ends its turn, and leaves no status.
  const stallAgain = (word: string): void => {
    const stub = readFileSync(scene.run.claude, 'utf8');
    const [, command = ''] = stub.split('exec ');
    writeFileSync(
      scene.run.claude,
      stub.replace(
        'exec',
        () =>
          `case "$*" in *' ${word} '*) ${command.trimEnd()}; rm -f '${stateDir()}/status'; exit 0;; esac\nexec`,
      ),
    );
  };
  // The run record of the run that the first session opens holds these lines.
  const open = (lines: Lines): void => {
    scene = openScene('working', 'MERGED', BACKLOG);
    mkdirSync(join(scene.path, '.git', 'craft-runs'));
    writeFileSync(recordFile(), linesUpTo(lines));
  };
  // The test moves the clock: `toEnd` would move it too.
  const launched = async (sut: typeof start, run = scene.run) => {
    const started = sut(run);
    started.catch(() => undefined);
    await nextPolls(0);
    return { end: () => toEnd(started) };
  };
  // The next look comes this long after now.
  const lookAfter = async (delayMs: number): Promise<void> => {
    vi.setSystemTime(Date.now() + delayMs - LOOK_MS);
    await nextPolls(LOOK_MS / POLL_MS);
  };
  const atWork = (): Run => {
    const run = openRun(scene.home, scene.path);
    if (run === undefined) throw new Error('no run is open');
    return run;
  };
  const finish = (): void =>
    writeFileSync(join(stateDir(), 'status'), `FINISHED ${PULL_REQUEST}\n`);
  // What claude was asked, but for the listings.
  const asked = () =>
    calls(scene.root)
      .filter(({ args }) => args[0] !== 'agents')
      .map(({ args }) => (args[0] === 'stop' ? args.join(' ') : args.at(-1)));

  it.each(MODES)(
    'Given a turn that ended at a recorded $mode boundary, When the stall delay is not over, Then nothing is stopped, launched, journaled or printed',
    async ({ lines }) => {
      // Arrange
      const sut = start;
      open(lines);
      const { end } = await launched(sut);
      const [journaled, printed] = [scene.journal(), [...scene.printed()]];
      endTurn(1);

      // Act
      await lookAfter(STALL_MS - 1);

      // Assert
      expect(asked()).toEqual([promptOf(ITEM)]);
      expect(scene.journal()).toEqual(journaled);
      expect(scene.printed()).toEqual(printed);
      finish();
      await end();
    },
  );

  it('Given a turn that ended at a recorded compact boundary, When the stall delay is over, Then the same session is resumed once', async () => {
    // Arrange
    const sut = start;
    open(COMPACT);
    const { end } = await launched(sut);
    const { length } = scene.journal();
    endTurn(1);

    // Act
    await lookAfter(STALL_MS);
    const ended = await end();

    // Assert
    const line = { path: scene.path, cause: 'stall', at: expect.any(String) };
    const fullId = sessionIdOf(1);
    const boundary = 'implementation';
    expect(ended).toBe('ended');
    expect(scene.journal().slice(length, length + 2)).toEqual([
      { ...line, kind: 'stop', shortId: 'aaaaaaa1' },
      { ...line, kind: 'resume', fullId, boundary },
    ]);
    expect(resumes()).toEqual([['--bg', '--resume', fullId, MESSAGE]]);
    expect(launches()).toHaveLength(1);
    expect(scene.printed()).toContain(
      'toy-T-001-1 is resumed: it stalled at the boundary before implementation',
    );
    expect([countOf('done'), countOf('ask')]).toEqual([1, 0]);
  });

  it('Given a stall at a compact boundary and a process that lives on after its stop, When it exits, Then the session is resumed, never before', async () => {
    // Arrange
    const sut = start;
    open(COMPACT);
    const { end } = await launched(sut);
    endTurn(1);
    const endAttached = scene.attach(1);

    // Act
    await lookAfter(STALL_MS);
    await nextPolls(EXIT_POLLS);
    const whileAlive = [countOf('stop'), resumes().length];
    await endAttached();
    await nextPolls(EXIT_POLLS);

    // Assert
    expect(whileAlive).toEqual([1, 0]);
    expect(resumes()).toHaveLength(1);
    await end();
  });

  it('Given a project whose stall delay is one minute, When a turn that ended at a recorded compact boundary holds, Then its session is resumed at one minute and not before', async () => {
    // Arrange
    const sut = start;
    open(COMPACT);
    const project = { ...scene.run.project, stallDelay: 1 };
    const { end } = await launched(sut, { ...scene.run, project });
    endTurn(1);

    // Act
    await lookAfter(MINUTE_MS - 1);
    const before = resumes().length;
    await nextPolls(LOOK_MS / POLL_MS);

    // Assert
    expect([before, resumes().length]).toEqual([0, 1]);
    await end();
  });

  it('Given a turn that ended at a recorded split boundary, When the stall delay is over, Then the session is stopped and one session joins the run', async () => {
    // Arrange
    const sut = start;
    open(SPLIT);
    const { end } = await launched(sut);
    const { length } = scene.journal();
    endTurn(1);

    // Act
    await lookAfter(STALL_MS);
    const ended = await end();

    // Assert
    const status = {
      kind: 'yielded',
      runId: RUN_ID,
      phase: 'implementation',
    };
    const [yielded, stop, launch] = scene.journal().slice(length);
    expect(ended).toBe('ended');
    expect(yielded).toMatchObject({ kind: 'status', status });
    expect(stop).toMatchObject({ kind: 'stop', cause: 'status' });
    expect(launch).toMatchObject({ kind: 'launch', joins: RUN_ID });
    expect(launches().map((args) => args.at(-1))).toEqual([
      promptOf(ITEM),
      JOIN_PROMPT,
    ]);
    expect(new Set(launches().map(stateDirIn)).size).toBe(1);
    expect(resumes()).toEqual([]);
    expect(scene.printed()).toEqual(
      expect.arrayContaining([
        'toy-T-001-1 stops: it stalled at the boundary before implementation',
        `the run ${RUN_ID} of ${ITEM} goes on in a new session`,
      ]),
    );
    expect([countOf('done'), countOf('ask')]).toEqual([1, 0]);
  });

  it.each([
    { given: 'resumed', lines: COMPACT, word: '--resume', session: 1 },
    { given: 'joined', lines: SPLIT, word: '--join', session: 2 },
  ])(
    'Given a run that was $given at its boundary, When its session ends its turn there again, Then the owner is asked once, and nothing else is resumed or launched, also after a restart',
    async ({ lines, word, session }) => {
      // Arrange
      const sut = start;
      open(lines);
      await launched(sut);
      stallAgain(word);
      endTurn(1);
      await lookAfter(STALL_MS);
      const { length } = asked();
      record(session, SESSION_END);
      record(session, SESSION_RESUMED);
      endTurn(session);

      // Act
      await lookAfter(PROSE_MS);
      await lookAfter(STALL_MS);
      const { end } = await launched(sut);
      await lookAfter(STALL_MS);

      // Assert
      expect(asked()).toHaveLength(length);
      expect(countOf('ask')).toBe(1);
      // Each start prints it once.
      expect(
        scene.printed().filter((line) => line === proseOf(session)),
      ).toHaveLength(2);
      finish();
      await end();
    },
  );

  it.each([
    { mode: 'compact', lines: { ...COMPACT, line: 31 } },
    { mode: 'split', lines: { ...SPLIT, file: 'PB8/ledger-2.txt', line: 29 } },
  ])(
    'Given a recorded $mode boundary that was crossed, When the stall delay is over, Then nothing is stopped or launched, and the owner is asked',
    async ({ lines }) => {
      // Arrange
      const sut = start;
      open(lines);
      const { end } = await launched(sut);
      endTurn(1);

      // Act
      await lookAfter(STALL_MS);

      // Assert
      expect(asked()).toEqual([promptOf(ITEM)]);
      expect(scene.printed().at(-1)).toBe(proseOf(1));
      finish();
      await end();
    },
  );

  it.each([
    { when: 'before', line: 1, lines: COMPACT },
    { when: 'after', line: 1, lines: COMPACT },
    { when: 'before', line: 2, lines: COMPACT },
    { when: 'after', line: 2, lines: COMPACT },
    { when: 'before', line: 1, lines: SPLIT },
    { when: 'after', line: 1, lines: SPLIT },
    { when: 'before', line: 2, lines: SPLIT },
    { when: 'after', line: 2, lines: SPLIT },
    { when: 'before', line: 3, lines: SPLIT },
    { when: 'after', line: 3, lines: SPLIT },
    { when: 'before', line: 4, lines: SPLIT },
    { when: 'after', line: 4, lines: SPLIT },
  ] as const)(
    'Given craftory killed $when line $line of the way on from $lines.file, When it is started again, Then the run goes on once and is done once',
    async ({ when, line, lines }) => {
      // Arrange
      const sut = start;
      open(lines);
      const first = await launched(sut);
      endTurn(1);
      cutAt({ when, line, kind: '' });
      await lookAfter(STALL_MS);
      const killed = await first.end();
      cutAt(undefined);

      // Act
      const { end } = await launched(sut);
      const ended = await end();

      // Assert
      expect(killed).toContain(`killed ${when}`);
      expect(ended).toBe('ended');
      expect([launches().length, resumes().length]).toEqual(
        lines === COMPACT ? [1, 1] : [2, 0],
      );
      expect(countOf('done')).toBe(1);
    },
  );

  it.each([
    { given: 'an idle session', listed: IDLE, isStalled: true },
    { given: 'a busy session', listed: BUSY, isStalled: false },
    {
      given: 'a prompt of the owner since',
      listed: IDLE,
      since: payloadAt('PB2/events-manual.jsonl', 5),
      isStalled: false,
    },
    {
      given: 'a stop of the session since',
      listed: IDLE,
      since: SESSION_END,
      isStalled: false,
    },
    {
      given: 'a turn end since, with a task in flight',
      listed: IDLE,
      since: payloadAt('PB12/events-t003.jsonl', 34),
      isStalled: false,
    },
  ])(
    'Given a turn that ended at a boundary and $given, When the stall delay is over, Then it is stalled: $isStalled',
    async ({ listed, since, isStalled }) => {
      // Arrange
      const sut = stalledBoundary;
      open(COMPACT);
      const { end } = await launched(start);
      endTurn(1);
      if (since !== undefined) record(1, since);
      vi.setSystemTime(Date.now() + STALL_MS);

      // Act
      const result = sut(scene.home, scene.run.project, atWork(), listed);

      // Assert
      expect(result !== undefined).toBe(isStalled);
      finish();
      await end();
    },
  );

  it.each(MODES)(
    'Given a $mode boundary that is crossed while the CLI is checked, When start goes on, Then its session is left alone',
    async ({ lines }) => {
      // Arrange
      const sut = start;
      open(lines);
      const { end } = await launched(sut);
      endTurn(1);
      scene.answerAs('working', NEXT_VERSION);
      const crossed = linesUpTo({ ...COMPACT, line: 31 })
        .split('\n')
        .at(-2);
      // The check launches a session of its own.
      during('--bg', `echo '${crossed}' >> '${recordFile()}'`);

      // Act
      await lookAfter(STALL_MS);
      await nextPolls(CHECK_POLLS);

      // Assert
      expect(bgCalls().length).toBeGreaterThan(1);
      expect(asked()).not.toContain(STOP);
      expect([countOf('stop'), countOf('status')]).toEqual([0, 0]);
      finish();
      expect(await end()).toBe('ended');
    },
  );

  it.each(MODES)(
    'Given a stall at a $mode boundary, When the run is cut while the CLI is checked, Then its session is not stopped again, and no status is journaled',
    async ({ lines }) => {
      // Arrange
      const sut = start;
      open(lines);
      const { end } = await launched(sut);
      endTurn(1);
      scene.answerAs('working', NEXT_VERSION);
      const { path } = scene;
      // The check launches a session of its own.
      scene.meanwhile(
        '--bg',
        { kind: 'blocked', path, item: ITEM, reason: 'cut' },
        { kind: 'settled', path, stateDir: stateDir() },
      );

      // Act
      await lookAfter(STALL_MS);
      await end();

      // Assert
      expect(bgCalls().length).toBeGreaterThan(1);
      expect(asked()).not.toContain(STOP);
      expect(countOf('status')).toBe(0);
    },
  );

  it.each(MODES)(
    'Given a stall at a $mode boundary and a CLI that fails its check, When start goes on, Then it throws, and its session is left alone',
    async ({ lines }) => {
      // Arrange
      const sut = start;
      open(lines);
      const { end } = await launched(sut);
      const { length } = scene.journal();
      endTurn(1);
      scene.answerAs('hookless', NEXT_VERSION);

      // Act
      await lookAfter(STALL_MS);
      const ended = await end();

      // Assert
      expect(ended).toContain('toy is halted: claude 2.1.359');
      expect(asked()).not.toContain(STOP);
      expect(scene.kinds().slice(length)).toEqual(['state']);
    },
  );

  it.each([
    { mode: 'compact', lines: COMPACT, command: '--bg', stopped: 0 },
    { mode: 'compact', lines: COMPACT, command: 'stop', stopped: 1 },
    { mode: 'split', lines: SPLIT, command: '--bg', stopped: 0 },
  ])(
    'Given a stall at a $mode boundary, When another start comes while `claude $command` answers, Then the first one throws and does not go on with the run',
    async ({ lines, command, stopped }) => {
      // Arrange
      const sut = start;
      open(lines);
      const { end } = await launched(sut);
      endTurn(1);
      if (command === '--bg') scene.answerAs('working', NEXT_VERSION);
      scene.meanwhile(command, {
        kind: 'start',
        path: scene.path,
        origin: 'cli',
      });

      // Act
      await lookAfter(STALL_MS);
      const ended = await end();

      // Assert
      expect(ended).toBe(TOOK_OVER);
      expect(asked().filter((words) => words === STOP)).toHaveLength(stopped);
      expect([launches().length, resumes().length]).toEqual([1, 0]);
      expect(countOf('status')).toBe(0);
    },
  );

  it('Given a stall at a compact boundary, When the run is cut while its session is stopped, Then it is not resumed', async () => {
    // Arrange
    const sut = start;
    open(COMPACT);
    const { end } = await launched(sut);
    endTurn(1);
    const { path } = scene;
    scene.meanwhile(
      'stop',
      { kind: 'blocked', path, item: ITEM, reason: 'cut' },
      { kind: 'settled', path, stateDir: stateDir() },
    );

    // Act
    await lookAfter(STALL_MS);
    await end();

    // Assert
    expect(asked()).toEqual([promptOf(ITEM), STOP]);
  });

  it('Given a stall at a compact boundary, When a status comes while its session is stopped, Then the status wins and it is not resumed', async () => {
    // Arrange
    const sut = start;
    open(COMPACT);
    const { end } = await launched(sut);
    endTurn(1);
    during('stop', `echo 'FINISHED ${PULL_REQUEST}' > '${stateDir()}/status'`);

    // Act
    await lookAfter(STALL_MS);
    const ended = await end();

    // Assert
    expect(ended).toBe('ended');
    expect(resumes()).toEqual([]);
    expect(countOf('done')).toBe(1);
  });

  it('Given a pause during the wait at a compact boundary, When the stall delay is over, Then the session is resumed, and the pause holds at its end', async () => {
    // Arrange
    const sut = start;
    open(COMPACT);
    const { end } = await launched(sut);
    endTurn(1);
    scene.append({ kind: 'pause', path: scene.path, origin: 'cli' });

    // Act
    await lookAfter(STALL_MS);
    await end();

    // Assert
    expect(resumes()).toHaveLength(1);
    expect(countOf('done')).toBe(1);
    expect(scene.printed().at(-1)).toContain('toy is paused');
  });

  it('Given a pause during the wait at a split boundary, When the stall delay is over, Then the session is stopped, and the next start joins the run', async () => {
    // Arrange
    const sut = start;
    open(SPLIT);
    const { end } = await launched(sut);
    endTurn(1);
    scene.append({ kind: 'pause', path: scene.path, origin: 'cli' });

    // Act
    await lookAfter(STALL_MS);
    await end();
    const whilePaused = asked();
    const later = await launched(sut);
    await later.end();

    // Assert
    expect(whilePaused).toEqual([promptOf(ITEM), STOP]);
    expect(launches().map((args) => args.at(-1))).toEqual([
      promptOf(ITEM),
      JOIN_PROMPT,
    ]);
    expect(countOf('done')).toBe(1);
  });
});

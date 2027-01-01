import {
  appendFileSync,
  existsSync,
  readFileSync,
  writeFileSync,
} from 'node:fs';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { capsFrom } from '../src/caps.ts';
import type * as Journal from '../src/journal.ts';
import type { Transition } from '../src/journal.ts';
import { cutRun } from '../src/pause.ts';
import { type Start, start } from '../src/start.ts';
import { calls } from './claude.ts';
import {
  type Cut,
  cutAt,
  nextPolls,
  openScene,
  PULL_REQUEST,
  type Scene,
  sessionIdOf,
  toEnd,
} from './scene.ts';
import { endTurn, stateDirIn, writeStatus } from './session.ts';
import { recordSpend, recordTranscript } from './spend.ts';

vi.mock('../src/journal.ts', async (original) => {
  const { withCuts } = await import('./scene.ts');
  return withCuts(await original<typeof Journal>());
});

const NAME = 'toy-T-001-1';
const FIRST_ID = sessionIdOf(1);
const CAPS = { item: 10, system: 1_000_000 };
const REASON =
  '20 of 10 tokens spent: craftory retry --cap <tokens> T-001 raises its cap';
const FINISHED = `FINISHED ${PULL_REQUEST}`;
const BROKEN_LINE = '{"said": SECRET}\n';

describe('an item at its cap', () => {
  let scene: Scene;
  let run: Start;

  beforeEach(() => {
    scene = openScene('working');
    run = { ...scene.run, project: { ...scene.run.project, caps: CAPS } };
  });

  afterEach(() => {
    scene.close();
  });

  const firstLaunch = () => scene.launchesOf('T-001')[0] ?? [];
  const stops = () =>
    calls(scene.root).filter(({ args }) => args[0] === 'stop');
  const kindsFromStart = () => scene.kinds().slice(3);
  const countOf = (kind: string): number =>
    scene.kinds().filter((other) => other === kind).length;

  // A promise returned as it is would be awaited with the set-up.
  type Building = { readonly end: Promise<string> };

  const openBuilding = async (): Promise<Building> => {
    const end = toEnd(start(run));
    await nextPolls(0);
    return { end };
  };

  it.each([
    { tokens: 9, stopped: 0 },
    { tokens: 10, stopped: 1 },
  ])(
    'Given a cap of 10 tokens and a session that spent $tokens, When one poll is over, Then it was stopped $stopped times',
    async ({ tokens, stopped }) => {
      // Arrange
      const sut = start;
      const end = toEnd(sut(run));
      await nextPolls(0);
      recordSpend(scene.home, FIRST_ID, tokens);

      // Act
      await vi.advanceTimersByTimeAsync(1000);

      // Assert
      expect(stops()).toHaveLength(stopped);
      expect(countOf('capped')).toBe(stopped);
      writeStatus(firstLaunch(), 'BLOCKED build: tests are red\n');
      await end;
    },
  );

  // As typed: the word itself compares as no number, which stops nothing either.
  const uncapped = (): Start => {
    const caps = { ...CAPS, ...capsFrom(['item-cap=infinite']) };
    return { ...run, project: { ...run.project, caps } };
  };

  it('Given an item with an infinite cap, When its session spends more than the cap held before, Then it is not stopped and the item is not capped', async () => {
    // Arrange
    const sut = start;
    const end = toEnd(sut(uncapped()));
    await nextPolls(0);
    recordSpend(scene.home, FIRST_ID, 20);

    // Act
    await nextPolls(3);

    // Assert
    expect(stops()).toEqual([]);
    writeStatus(firstLaunch(), 'BLOCKED build: tests are red\n');
    expect(await end).toBe('T-001 is blocked: BLOCKED build: tests are red');
    expect(countOf('capped')).toBe(0);
  });

  it('Given a session launched with an infinite cap, When a cap under its spend is set and start comes again, Then the same session is stopped and the item is capped', async () => {
    // Arrange
    const sut = start;
    cutAt({ when: 'after', line: 4, kind: 'session' });
    const killed = await toEnd(sut(uncapped()));
    cutAt(undefined);
    recordSpend(scene.home, FIRST_ID, 20);

    // Act
    const end = await toEnd(sut(run));

    // Assert
    expect(killed).toBe('killed after session');
    expect(end).toBe('ended');
    expect(scene.printed()).toContain(`${NAME} stops: ${REASON}`);
    expect(countOf('capped')).toBe(1);
    expect(countOf('launch')).toBe(1);
  });

  it('Given a session over its cap, When start waits for it, Then the item is capped and settled, start says why, and no other item is launched', async () => {
    // Arrange
    const sut = start;
    recordSpend(scene.home, FIRST_ID, 20);

    // Act
    const end = await toEnd(sut(run));

    // Assert
    expect(end).toBe(`T-001 is capped: ${REASON}`);
    expect(kindsFromStart()).toEqual([
      'start',
      'backlog',
      'launch',
      'session',
      'stop',
      'capped',
      'settled',
      'state',
    ]);
    expect(scene.journal()).toContainEqual(
      expect.objectContaining({ kind: 'stop', cause: 'cap' }),
    );
    expect(scene.journal()).toContainEqual({
      kind: 'capped',
      path: scene.path,
      item: 'T-001',
      tokens: 20,
      reason: REASON,
      at: expect.any(String),
    });
    expect(scene.printed()).toContain(`${NAME} stops: ${REASON}`);
    expect(scene.printed()).toContainEqual(
      expect.stringContaining(`toy is waiting: T-001 is capped: ${REASON}`),
    );
  });

  it('Given a session over its cap whose status is written, When the poll comes, Then the status wins', async () => {
    // Arrange
    const { end } = await openBuilding();
    recordSpend(scene.home, FIRST_ID, 20);

    // Act
    endTurn(firstLaunch(), FIRST_ID);
    writeStatus(firstLaunch(), `${FINISHED}\n`);
    await end;

    // Assert
    expect(kindsFromStart().slice(0, 8)).toEqual([
      'start',
      'backlog',
      'launch',
      'session',
      'status',
      'done',
      'stop',
      'settled',
    ]);
    expect(countOf('capped')).toBe(0);
  });

  it('Given a session that writes its status while claude stops it at its cap, When start goes on, Then the status wins', async () => {
    // Arrange
    const { end } = await openBuilding();
    recordSpend(scene.home, FIRST_ID, 20);
    const status = join(stateDirIn(firstLaunch()), 'status');
    const stub = readFileSync(run.claude, 'utf8');
    writeFileSync(
      run.claude,
      stub.replace(
        'exec',
        () => `[ "$1" = stop ] && echo '${FINISHED}' > '${status}'\nexec`,
      ),
    );

    // Act
    await end;

    // Assert
    expect(kindsFromStart().slice(4, 8)).toEqual([
      'stop',
      'status',
      'done',
      'stop',
    ]);
    expect(countOf('capped')).toBe(0);
  });

  it.each([
    { given: 'no event', setUp: () => undefined },
    {
      given: 'a transcript that is not there',
      setUp: () => recordTranscript(scene.home, FIRST_ID, undefined),
    },
  ])(
    'Given a session with $given, When three polls are over, Then it is not stopped',
    async ({ setUp }) => {
      // Arrange
      const { end } = await openBuilding();
      setUp();

      // Act
      await nextPolls(3);

      // Assert
      expect(stops()).toEqual([]);
      writeStatus(firstLaunch(), 'BLOCKED build: tests are red\n');
      await end;
    },
  );

  it.each([
    {
      given: 'transcript',
      file: () => join(scene.home, `${FIRST_ID}.jsonl`),
      breakIt: () => {
        recordTranscript(scene.home, FIRST_ID, BROKEN_LINE);
      },
    },
    {
      given: 'events file',
      file: () => join(scene.home, 'events'),
      breakIt: () => appendFileSync(join(scene.home, 'events'), BROKEN_LINE),
    },
  ])(
    'Given a broken line in the $given, When the poll comes, Then the session is stopped, the item is blocked, and no text of the line is told',
    async ({ file, breakIt }) => {
      // Arrange
      const { end } = await openBuilding();
      const reason = `the spend of ${NAME} cannot be read: a line of ${file()} is not JSON`;

      // Act
      breakIt();
      const ended = await end;

      // Assert
      expect(ended).toBe(`T-001 is blocked: ${reason}`);
      expect(kindsFromStart().slice(4)).toEqual([
        'stop',
        'blocked',
        'settled',
        'state',
      ]);
      expect(
        JSON.stringify([ended, scene.journal(), scene.printed()]),
      ).not.toContain('SECRET');
    },
  );

  const goingOn = (): Start => ({
    ...run,
    project: { ...run.project, onBlocked: 'next' },
  });

  it('Given a project that goes on after a block, When a session is over its cap, Then no other item is launched', async () => {
    // Arrange
    const sut = start;
    recordSpend(scene.home, FIRST_ID, 20);

    // Act
    const end = await toEnd(sut(goingOn()));

    // Assert
    expect(end).toBe(`T-001 is capped: ${REASON}`);
    expect(countOf('launch')).toBe(1);
    expect(scene.printed()).toContainEqual(
      expect.stringContaining(`toy is waiting: T-001 is capped: ${REASON}`),
    );
  });

  it('Given a project that goes on after a block, When the spend of T-001 cannot be read, Then T-001 is blocked with no status, T-001 is named before each next item is built, and start throws that T-001 is blocked', async () => {
    // Arrange
    const sut = start;
    recordTranscript(scene.home, FIRST_ID, BROKEN_LINE);
    const end = toEnd(sut(goingOn()));
    await nextPolls(0);
    const launch = firstLaunch();
    scene.answerAs('faithful');

    // Act
    const ended = await end;

    // Assert
    expect(ended).toContain(
      `T-001 is blocked: the spend of ${NAME} cannot be read`,
    );
    expect(existsSync(join(stateDirIn(launch), 'status'))).toBe(false);
    expect(
      scene
        .journal()
        .flatMap((line) => (line.kind === 'launch' ? [line.item] : [])),
    ).toEqual(['T-001', 'T-002', 'T-003']);
    expect(
      scene.printed().map((line) => String(line).split(/[:,]/, 1)[0]),
    ).toEqual([
      'T-001',
      `${NAME} stops`,
      'toy goes on without T-001',
      'T-002',
      'toy goes on without T-001',
      'T-003',
      'toy is waiting',
    ]);
  });

  // Another process ended the run, then the owner raised its cap.
  const raisedMeanwhile = (): readonly Transition[] => {
    const { path } = scene;
    const stateDir = stateDirIn(firstLaunch());
    return [
      { kind: 'blocked', path, item: 'T-001', reason: 'cut' },
      { kind: 'settled', path, stateDir },
      { kind: 'retry', path, stateDir, origin: 'cli', cap: 1000 },
    ];
  };

  it.each([
    { command: 'agents', causes: [] },
    { command: 'stop', causes: ['cap'] },
  ])(
    'Given a run ended and retried while `claude $command` answers, When its session is stopped at its cap, Then the retry is not capped',
    async ({ command, causes }) => {
      // Arrange
      const { end } = await openBuilding();
      recordSpend(scene.home, FIRST_ID, 20);
      scene.meanwhile(command, ...raisedMeanwhile());

      // Act
      await nextPolls(1);

      // Assert
      const stopLines = scene.journal().filter((line) => line.kind === 'stop');
      expect(countOf('retry')).toBe(1);
      expect(countOf('capped')).toBe(0);
      expect(stopLines.map(({ cause }) => cause)).toEqual(causes);
      writeStatus(firstLaunch(), 'BLOCKED build: tests are red\n');
      await end;
    },
  );

  it.each([
    { command: 'agents', causes: [] },
    { command: 'stop', causes: ['cap'] },
  ])(
    'Given a newer start that comes while `claude $command` answers, When a session is over its cap, Then the older start gives way and caps nothing',
    async ({ command, causes }) => {
      // Arrange
      const { end } = await openBuilding();
      recordSpend(scene.home, FIRST_ID, 20);
      const { path } = scene;
      scene.meanwhile(command, { kind: 'start', path, origin: 'cli' });

      // Act
      const ended = await end;

      // Assert
      const stopLines = scene.journal().filter((line) => line.kind === 'stop');
      expect(ended).toBe('a newer craftory start took over toy');
      expect(stops()).toHaveLength(causes.length);
      expect(stopLines.map(({ cause }) => cause)).toEqual(causes);
      expect(countOf('capped')).toBe(0);
      expect(countOf('settled')).toBe(0);
    },
  );

  it('Given a session over its cap, When the project is paused now, Then the run is settled once and the item is not capped', async () => {
    // Arrange
    const sut = cutRun;
    const { end } = await openBuilding();
    recordSpend(scene.home, FIRST_ID, 20);

    // Act
    await sut(run.claude, scene.home, run.project);
    await end;

    // Assert
    expect(countOf('settled')).toBe(1);
    expect(countOf('capped')).toBe(0);
  });

  it.each<Cut>([
    { when: 'before', line: 5, kind: 'stop' },
    { when: 'after', line: 5, kind: 'stop' },
    { when: 'before', line: 6, kind: 'capped' },
    { when: 'after', line: 6, kind: 'capped' },
    { when: 'before', line: 7, kind: 'settled' },
    { when: 'after', line: 7, kind: 'settled' },
  ])(
    'Given craftory killed $when the line $kind of a stop at the cap, When it is started again, Then the item is capped and settled once, and nothing is resumed or launched',
    async (cut) => {
      // Arrange
      const sut = start;
      recordSpend(scene.home, FIRST_ID, 20);
      cutAt(cut);
      const killed = await toEnd(sut(run));
      cutAt(undefined);

      // Act
      const end = await toEnd(sut(run));

      // Assert
      const launches = calls(scene.root).filter(
        ({ args }) => args[0] === '--bg',
      );
      const causes = scene
        .journal()
        .flatMap((line) => (line.kind === 'stop' ? [line.cause] : []));
      expect(new Set(causes)).toEqual(new Set(['cap']));
      expect(killed).toBe(`killed ${cut.when} ${cut.kind}`);
      expect(end).toBe('ended');
      expect(countOf('capped')).toBe(1);
      expect(countOf('settled')).toBe(1);
      expect(launches).toHaveLength(1);
      expect(scene.printed()).toContainEqual(
        expect.stringContaining('toy is waiting: T-001 is capped'),
      );
    },
  );
});

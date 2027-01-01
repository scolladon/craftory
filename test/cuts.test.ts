import {
  appendFileSync,
  mkdirSync,
  mkdtempSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { recordCuts } from '../src/cuts.ts';
import { cutsView } from '../src/cuts-view.ts';
import { journalPath } from '../src/home.ts';
import type * as Journal from '../src/journal.ts';
import {
  appendEvent,
  readJournalSoFar,
  type Transition,
} from '../src/journal.ts';
import { spendOf } from '../src/meter.ts';
import { recordEvent } from '../src/recorder.ts';
import { start } from '../src/start.ts';
import { calls } from './claude.ts';
import { NEVER_COMPACT, recordedText } from './recorded.ts';
import {
  cutAt,
  nextPolls,
  openScene,
  PULL_REQUEST,
  RUN_ID,
  type Scene,
  sessionIdOf,
  toEnd,
} from './scene.ts';
import { stateDirIn, writeStatus, writeTranscript } from './session.ts';
import { recordFinished, recordSpend, recordSubAgentSpend } from './spend.ts';

vi.mock('../src/journal.ts', async (original) => {
  const { withCuts } = await import('./scene.ts');
  return withCuts(await original<typeof Journal>());
});

const TOY = '/work/toy';
const OTHER = '/work/other';
const MINUTE_MS = 60_000;
const LAUNCHED_AT = Date.parse('2026-01-01T10:00:00.000Z');
const atMinute = (minute: number): number => LAUNCHED_AT + minute * MINUTE_MS;
const STATUS: Transition = {
  kind: 'status',
  path: TOY,
  status: { kind: 'finished', url: 'https://example.test/1' },
};
const YIELDED: Transition = {
  kind: 'status',
  path: TOY,
  status: { kind: 'yielded', runId: 'toy', phase: 'implementation' },
};

describe('recordCuts', () => {
  let home: string;

  // Each line comes one minute after the one before it.
  const append = (line: Transition): void => {
    vi.setSystemTime(Date.now() + MINUTE_MS);
    appendEvent(journalPath(home), line);
  };
  const toy = () => ({ home, path: TOY, append });
  const itemOf = (id: string, size?: string) => ({
    id,
    size,
    done: true,
    title: 'Item',
    deps: [],
  });
  const record = (...items: readonly ReturnType<typeof itemOf>[]): void =>
    recordCuts(home, { path: TOY, items });
  const cuts = () =>
    readJournalSoFar(journalPath(home)).filter(({ kind }) => kind === 'cuts');
  const startLine = (path: string, autoCompactWindow?: number): void =>
    append({
      kind: 'start',
      path,
      ...(autoCompactWindow === undefined ? {} : { autoCompactWindow }),
      origin: 'cli',
    });
  // A launch of the item A, and its session.
  const launch = (
    name: string,
    stateDir: string,
    flags: readonly string[] = [],
  ): void => {
    append({
      kind: 'launch',
      path: TOY,
      item: 'A',
      name,
      prompt: 'A',
      flags,
      approvals: {},
      stateDir,
    });
    append({ kind: 'session', path: TOY, name, shortId: name, fullId: name });
    recordSpend(home, name, 100);
  };

  beforeEach(() => {
    vi.useFakeTimers({ toFake: ['Date'] });
    home = mkdtempSync(join(tmpdir(), 'craftory-test-'));
  });

  afterEach(() => {
    vi.useRealTimers();
    rmSync(home, { recursive: true, force: true });
  });

  it('Given an item done with no cuts line, When the cuts are recorded, Then one line holds its size, its run and its figures', () => {
    // Arrange
    const sut = record;
    recordFinished(toy(), 'A', 500);

    // Act
    sut(itemOf('B', 'M'), itemOf('A', 'S'));

    // Assert
    expect(cuts()).toStrictEqual([
      {
        kind: 'cuts',
        path: TOY,
        item: 'A',
        size: 'S',
        runs: [{ windows: [null] }],
        sessions: 1,
        tokens: 500,
        subAgents: 0,
        workMs: 2 * MINUTE_MS,
        waitMs: 0,
        at: expect.any(String),
      },
    ]);
  });

  it('Given an item whose cuts are recorded, When they are recorded again, Then no line is added', () => {
    // Arrange
    const sut = record;
    recordFinished(toy(), 'A', 500);
    sut(itemOf('A', 'S'));

    // Act
    sut(itemOf('A', 'S'));

    // Assert
    expect(cuts()).toHaveLength(1);
  });

  it('Given an item recorded and another one done since, When the cuts are recorded, Then only the other one has a new line', () => {
    // Arrange
    const sut = record;
    recordFinished(toy(), 'A', 500);
    sut(itemOf('A', 'S'));
    recordFinished(toy(), 'B', 20);

    // Act
    sut(itemOf('A', 'S'), itemOf('B', 'M'));

    // Assert
    expect(cuts()).toMatchObject([{ item: 'A' }, { item: 'B' }]);
  });

  it('Given an item built and done again since its cuts, When the cuts are recorded, Then a new line counts all its launches', () => {
    // Arrange
    const sut = record;
    recordFinished(toy(), 'A', 500);
    sut(itemOf('A', 'S'));
    launch('toy-A-2', '/runs/run-2');
    append(STATUS);
    append({ kind: 'done', path: TOY, item: 'A' });

    // Act
    sut(itemOf('A', 'S'));

    // Assert
    expect(cuts()).toMatchObject([
      { sessions: 1, tokens: 500 },
      { sessions: 2, tokens: 600 },
    ]);
  });

  it('Given two items done, one that is not and one of another project, When the cuts are recorded, Then the two have a line, each with its own figures', () => {
    // Arrange
    const sut = record;
    recordFinished(toy(), 'B', 20, 1);
    recordFinished({ ...toy(), path: OTHER }, 'C', 7);
    recordFinished(toy(), 'D', 300);
    launch('toy-A-1', '/runs/run-1');
    append({ kind: 'blocked', path: TOY, item: 'A', reason: 'red' });

    // Act
    sut();

    // Assert
    expect(cuts()).toMatchObject([
      {
        item: 'B',
        runs: [{ windows: [null] }, { windows: [null] }],
        sessions: 2,
        tokens: 21,
      },
      { item: 'D', runs: [{ windows: [null] }], sessions: 1, tokens: 300 },
    ]);
  });

  it('Given an item whose cleanup spent tokens, When its cuts are recorded, Then they hold its own sessions alone', () => {
    // Arrange
    const sut = record;
    recordFinished(toy(), 'A', 500);
    const name = 'toy-cleanup-A-2';
    append({
      kind: 'cleanup',
      path: TOY,
      item: 'A',
      name,
      prompt: 'clean',
      stateDir: '/runs/run-2',
      cleans: 'toy-A-1',
    });
    append({ kind: 'session', path: TOY, name, shortId: name, fullId: name });
    recordSpend(home, name, 9);

    // Act
    sut(itemOf('A', 'S'));

    // Assert
    expect(cuts()).toMatchObject([
      { runs: [{ windows: [null] }], sessions: 1, tokens: 500 },
    ]);
  });

  it('Given an item with a session that has no transcript, When its cuts are recorded, Then they hold no token at all', () => {
    // Arrange
    const sut = record;
    recordFinished(toy(), 'A', 500, undefined);

    // Act
    sut(itemOf('A', 'S'));

    // Assert
    const [line] = cuts();
    expect(line).toMatchObject({ sessions: 2 });
    expect(line).not.toHaveProperty('tokens');
    expect(line).not.toHaveProperty('subAgents');
  });

  it('Given an item of two launches, each with a sub-agent, and an ask pending in the first one, When its cuts are recorded, Then they hold the tokens of the sub-agents and the wait of the owner', () => {
    // Arrange
    const sut = record;
    const session = 'toy-A-1';
    launch(session, '/runs/run-1');
    recordSubAgentSpend(home, session, 30);
    const ask = {
      path: TOY,
      fullId: session,
      since: new Date().toISOString(),
    };
    append({ kind: 'ask', ...ask, ask: 'question' });
    append({ kind: 'ask-ended', ...ask });
    append({ kind: 'blocked', path: TOY, item: 'A', reason: 'red' });
    launch('toy-A-2', '/runs/run-2');
    recordSubAgentSpend(home, 'toy-A-2', 5);
    append(STATUS);
    append({ kind: 'done', path: TOY, item: 'A' });

    // Act
    sut(itemOf('A', 'S'));

    // Assert
    expect(spendOf(home, TOY)).toMatchObject([
      { tokens: 130, subAgents: 30 },
      { tokens: 105, subAgents: 5 },
    ]);
    expect(cuts()).toMatchObject([
      {
        tokens: 235,
        subAgents: 35,
        workMs: 6 * MINUTE_MS,
        waitMs: 2 * MINUTE_MS,
      },
    ]);
  });

  it.each([
    {
      given: 'an ask pending for 10 min of it',
      asked: [
        { minute: 10, kind: 'ask' as const, ask: 'question' as const },
        { minute: 20, kind: 'ask-ended' as const },
      ],
      work: '20 min',
      wait: '10 min',
    },
    { given: 'no ask', asked: [], work: '30 min', wait: 'less than 1 min' },
  ])(
    'Given an attempt of 30 min with $given, When its cuts are recorded and viewed, Then it has $work of work and $wait of wait',
    ({ asked, work, wait }) => {
      // Arrange
      const sut = cutsView;
      const fullId = 'toy-A-1';
      const since = new Date(atMinute(10)).toISOString();
      const appendAt = (minute: number, line: Transition): void => {
        vi.setSystemTime(atMinute(minute - 1));
        append(line);
      };
      vi.setSystemTime(atMinute(-1));
      launch(fullId, '/runs/run-1');
      for (const { minute, ...line } of asked)
        appendAt(minute, { ...line, path: TOY, fullId, since });
      appendAt(30, STATUS);
      append({ kind: 'done', path: TOY, item: 'A' });
      record(itemOf('A', 'S'));

      // Act
      const result = sut(home, TOY);

      // Assert
      expect(result).toContain(
        `      sessions: 1, work time: ${work}, waiting for the owner: ${wait}`,
      );
    },
  );

  it.each([
    { given: 'no size', items: [itemOf('A')] },
    { given: 'another word', items: [itemOf('A', 'XL')] },
    { given: 'no such item', items: [itemOf('B', 'S')] },
  ])(
    'Given a backlog that holds $given, When the cuts of the item are recorded, Then they hold no size',
    ({ items }) => {
      // Arrange
      const sut = record;
      recordFinished(toy(), 'A', 500);

      // Act
      sut(...items);

      // Assert
      expect(cuts()).toHaveLength(1);
      expect(cuts()[0]).not.toHaveProperty('size');
    },
  );

  it('Given a run whose window changed before a join, then a fresh one in another mode, When the cuts are recorded, Then each run holds its mode, the window of each launch and what was kept of its boundaries', () => {
    // Arrange
    const sut = record;
    const fresh = join(home, 'run-2');
    startLine(TOY, 200_000);
    startLine(OTHER, 300_000);
    launch('toy-A-1', home, ['--boundaries', 'compact', '--config', 'toy']);
    append(YIELDED);
    startLine(TOY);
    launch('toy-A-2', home, ['--policy', 'push=always']);
    append({ kind: 'blocked', path: TOY, item: 'A', reason: 'red' });
    startLine(TOY, 140_000);
    launch('toy-A-3', fresh, ['--boundaries', 'split']);
    startLine(TOY, 500_000);
    append(STATUS);
    append({ kind: 'done', path: TOY, item: 'A' });
    writeFileSync(join(home, 'run-record.md'), recordedText(NEVER_COMPACT));

    // Act
    sut(itemOf('A', 'S'));

    // Assert
    expect(cuts()).toHaveLength(1);
    expect(cuts()[0]).toHaveProperty('runs', [
      {
        mode: 'compact',
        windows: [200_000, null],
        boundaries: [
          {
            phase: 'implementation',
            outcome: 'not compacted: context 86665 below 120000',
          },
          {
            phase: 'documentation',
            outcome: 'not compacted: context 96553 below 120000',
          },
        ],
      },
      { mode: 'split', windows: [140_000] },
    ]);
  });
});

describe('the cuts of an item that is started', () => {
  const ITEM = 'T-001';
  const BACKLOG = `- [ ] **${ITEM}** Item\n  - size: S\n  - deps: none\n`;
  // A recorded line before the first boundary.
  const BEFORE_BOUNDARIES = 20;
  const LOOK_POLLS = 5;
  const TURN_TOKENS = 87_598;
  const OUTCOMES = [
    {
      phase: 'implementation',
      outcome: 'not compacted: context 86665 below 120000',
    },
    {
      phase: 'documentation',
      outcome: 'not compacted: context 96553 below 120000',
    },
  ];
  // The line of the journal that holds the cuts, for an item done at once.
  const CUTS_LINE = 10;
  const COMPACT_CUTS = {
    kind: 'cuts',
    path: expect.any(String),
    item: ITEM,
    size: 'S',
    runs: [{ mode: 'compact', windows: [140_000], boundaries: OUTCOMES }],
    sessions: 1,
    tokens: TURN_TOKENS,
    subAgents: 0,
    workMs: expect.any(Number),
    waitMs: 0,
    at: expect.any(String),
  };
  let scene: Scene;

  afterEach(() => {
    scene.close();
  });

  const cuts = () => scene.journal().filter(({ kind }) => kind === 'cuts');
  const launched = (): readonly string[] =>
    calls(scene.root).find(({ args }) => args.at(-1)?.startsWith('/craft:'))
      ?.args ?? [];
  const recordFile = (): string =>
    join(scene.path, '.git', 'craft-runs', `${RUN_ID}.md`);
  // The run of a session at work, whose record is there at the first look of craftory.
  const openRun = async (sut: typeof start) => {
    scene = openScene('working', 'MERGED', BACKLOG);
    const project = {
      ...scene.run.project,
      cutModes: { 'cut-mode': 'compact' },
      autoCompactWindow: 140_000,
    };
    const run = { ...scene.run, project };
    const started = sut(run);
    // A test that starts craftory again leaves this one behind.
    started.catch(() => undefined);
    await nextPolls(0);
    mkdirSync(join(scene.path, '.git', 'craft-runs'));
    writeFileSync(
      recordFile(),
      recordedText(NEVER_COMPACT, 1, BEFORE_BOUNDARIES),
    );
    recordEvent(
      scene.home,
      JSON.stringify({
        session_id: sessionIdOf(1),
        transcript_path: writeTranscript(stateDirIn(launched())),
      }),
    );
    await nextPolls(LOOK_POLLS);
    return { run, started };
  };
  // craft writes its last lines, removes its record, and the session writes its status.
  const closeRun = (): void => {
    appendFileSync(
      recordFile(),
      recordedText(NEVER_COMPACT, BEFORE_BOUNDARIES + 1),
    );
    rmSync(recordFile());
    writeStatus(launched(), `FINISHED ${PULL_REQUEST}\n`);
  };

  it('Given a run whose record craft removed at its close, When its item is done, Then its cuts hold the outcomes of that record', async () => {
    // Arrange
    const sut = start;
    const { started } = await openRun(sut);

    // Act
    closeRun();
    const end = await toEnd(started);

    // Assert
    expect(end).toBe('ended');
    expect(cuts()).toStrictEqual([COMPACT_CUTS]);
  });

  it('Given a run looked at once, then closed while no craftory was alive, When craftory is started again, Then the cuts of its item are the same', async () => {
    // Arrange
    const sut = start;
    const { run, started } = await openRun(sut);

    // Act
    const again = sut(run);
    closeRun();
    const end = await toEnd(again);

    // Assert
    expect(end).toBe('ended');
    await expect(started).rejects.toThrow('a newer craftory start took over');
    expect(cuts()).toStrictEqual([COMPACT_CUTS]);
  });

  it('Given an item in split, When it is done, Then its cuts count its three sessions in one run, and their tokens are those of the meter', async () => {
    // Arrange
    const sut = start;
    scene = openScene('split', 'MERGED', BACKLOG);
    const project = { ...scene.run.project, cutModes: { 'cut-mode': 'split' } };

    // Act
    const end = await toEnd(sut({ ...scene.run, project }));

    // Assert
    const spent = spendOf(scene.home, scene.path).map(({ tokens }) => tokens);
    expect(end).toBe('ended');
    expect(spent).toEqual([TURN_TOKENS, TURN_TOKENS, TURN_TOKENS]);
    expect(cuts()).toMatchObject([
      {
        runs: [{ mode: 'split', windows: [null, null, null] }],
        sessions: 3,
        tokens: 3 * TURN_TOKENS,
      },
    ]);
    expect(cuts()[0]).not.toHaveProperty('runs.0.boundaries');
  });

  it.each(['before', 'after'] as const)(
    'Given craftory killed %s the cuts of an item, When it is started again, Then the item has one line of cuts',
    async (when) => {
      // Arrange
      const sut = start;
      scene = openScene('faithful', 'MERGED', BACKLOG);
      cutAt({ when, line: CUTS_LINE, kind: 'cuts' });
      const killed = await toEnd(sut(scene.run));
      cutAt(undefined);

      // Act
      const end = await toEnd(sut(scene.run));

      // Assert
      expect(killed).toBe(`killed ${when} cuts`);
      expect(end).toBe('ended');
      expect(cuts()).toHaveLength(1);
    },
  );
});

import { mkdirSync, rmSync, utimesSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { AskKind } from '../src/asks.ts';
import type { Cap, Caps } from '../src/caps.ts';
import { fetchDefaultBranch } from '../src/default-branch.ts';
import type { Transition } from '../src/journal.ts';
import { printable } from '../src/printable.ts';
import { recordEvent } from '../src/recorder.ts';
import type { Project } from '../src/registry.ts';
import { orderRetry } from '../src/retry.ts';
import { start } from '../src/start.ts';
import { statusView } from '../src/status-view.ts';
import { answerClaude } from './claude.ts';
import { git, publish, remoteIn } from './git.ts';
import { openScene, PULL_REQUEST, RUN_ID, type Scene, toEnd } from './scene.ts';
import { writeTranscript } from './session.ts';
import { recordSpend } from './spend.ts';

const RED = 'BLOCKED build: tests are red';
const SPENT = '3 of 2 tokens spent';
const START = '  ends with: craftory start';
const BUILDING =
  '  ends with: its status; when no craftory start runs, craftory start goes on with it';
const ANY_ORDER = 'craftory retry, accept, skip or park <item>';
const MERGE_END = '  ends with: the pull request merged or closed';
const ACCEPT_ALL = '  ends with: craftory accept or park <item>';
const ALWAYS = { approval: 'always' } as const;
const SMALL_CAPS = { item: 2, system: 2 };
const NO_CAP: Caps = { item: 'infinite', system: 'infinite' };
const THREE_OPEN = 'done 0, open 3, skipped 0, proposed 0';
// T-003 depends on T-001. A `+` in front of an id ticks it.
const backlogOf = (words: string): string =>
  words
    .split(' ')
    .map((word) => {
      const id = word.replace('+', '');
      const deps = id === 'T-003' ? 'T-001' : 'none';
      return `- [${word === id ? ' ' : 'x'}] **${id}** Item\n  - deps: ${deps}\n`;
    })
    .join('');

const stopped = (reason: string, retry: string): readonly string[] => [
  `T-001 is ${reason}`,
  `  ends with: craftory skip or park T-001, or ${retry}`,
];

// The lines of a stopped item, an estimate or a proposed item: those of the head are indented after the first one.
const afterHead = (lines: readonly string[]): readonly string[] => {
  const next = lines.findIndex(
    (line, index) => index > 0 && !line.startsWith('  '),
  );
  return lines.slice(next, -1);
};

describe('statusView', () => {
  let scene: Scene;

  const open = (words = 'T-001 T-002 T-003'): void => {
    scene = openScene('faithful', 'MERGED', backlogOf(words));
  };
  const view = (settings: Partial<Project> = {}): readonly string[] =>
    statusView({
      claude: scene.run.claude,
      home: scene.home,
      project: { ...scene.run.project, ...settings },
    });
  const append = (...events: readonly Transition[]): void => {
    for (const event of events) scene.append(event);
  };
  const order = (
    kind: 'accept' | 'park' | 'skip',
    item: string,
  ): Transition => ({
    kind,
    path: scene.path,
    item,
    origin: 'cli',
  });
  const stateDirOf = (item: string): string => join(scene.root, `run-${item}`);
  const launch = (item: string): readonly Transition[] => [
    {
      kind: 'launch',
      path: scene.path,
      item,
      name: `toy-${item}`,
      prompt: item,
      flags: [],
      approvals: {},
      stateDir: stateDirOf(item),
    },
    {
      kind: 'session',
      path: scene.path,
      name: `toy-${item}`,
      shortId: `short-${item}`,
      fullId: `full-${item}`,
    },
  ];
  const settled = (item: string): Transition => ({
    kind: 'settled',
    path: scene.path,
    stateDir: stateDirOf(item),
  });
  const blocked = (item: string): Transition => ({
    kind: 'blocked',
    path: scene.path,
    item,
    reason: RED,
  });
  const capped = (item: string): Transition => ({
    kind: 'capped',
    path: scene.path,
    item,
    tokens: 3,
    reason: SPENT,
  });
  const awaiting = (item: string): Transition => ({
    kind: 'awaiting-merge',
    path: scene.path,
    item,
    url: PULL_REQUEST,
  });
  const estimate = (
    item: string,
    tokens?: number,
    cap: Cap = 20,
  ): Transition => ({
    kind: 'estimate',
    path: scene.path,
    item,
    cap,
    ...(tokens === undefined ? {} : { tokens }),
  });
  const halted = (item: string): Transition => ({
    kind: 'halted',
    path: scene.path,
    item,
    reason: 'a new verb',
  });
  const done = (item: string): Transition => ({
    kind: 'done',
    path: scene.path,
    item,
  });
  const pause = (): Transition => ({
    kind: 'pause',
    path: scene.path,
    origin: 'cli',
  });
  const retried = (item: string): Transition => ({
    kind: 'retry',
    path: scene.path,
    stateDir: stateDirOf(item),
    origin: 'cli',
  });
  const yielded = (): Transition => ({
    kind: 'status',
    path: scene.path,
    status: { kind: 'yielded', runId: RUN_ID, phase: 'build' },
  });
  const discarded = (item: string, runId?: string): Transition => ({
    kind: 'discard',
    path: scene.path,
    item,
    stateDir: stateDirOf(item),
    origin: 'cli',
    ...(runId === undefined ? {} : { runId }),
  });
  const cleanup = (item: string): Transition => ({
    kind: 'cleanup',
    path: scene.path,
    item,
    name: `toy-cleanup-${item}`,
    prompt: 'clean',
    stateDir: join(scene.root, 'run-cleanup'),
    cleans: stateDirOf(item),
  });
  const cleanupEnded = (
    item: string,
    end: Transition,
  ): readonly Transition[] => [
    cleanup(item),
    {
      kind: 'session',
      path: scene.path,
      name: `toy-cleanup-${item}`,
      shortId: 'short-cleanup',
      fullId: 'full-cleanup',
    },
    end,
    {
      kind: 'settled',
      path: scene.path,
      stateDir: join(scene.root, 'run-cleanup'),
    },
  ];
  const elect = (ended: string, item: string): void => {
    mkdirSync(stateDirOf(ended));
    writeFileSync(join(stateDirOf(ended), 'next.md'), 'It is urgent.\n');
    writeFileSync(
      join(stateDirOf(ended), 'next.prompt'),
      `/craft:run ${item}\n`,
    );
  };
  const run = (item: string, end: Transition): readonly Transition[] => [
    ...launch(item),
    end,
    settled(item),
  ];

  afterEach(() => {
    scene.close();
  });

  it('Given a blocked item and nothing that builds, When the view is read, Then its reason and the orders that work are shown', () => {
    // Arrange
    const sut = view;
    open();
    append(...run('T-001', blocked('T-001')));

    // Act
    const result = sut();

    // Assert
    expect(result).toEqual([
      `toy is waiting: T-001 is blocked: ${RED}`,
      `  ends with: ${ANY_ORDER}`,
      ...stopped(`blocked: ${RED}`, 'craftory retry T-001'),
      'done 0, open 2, skipped 0, proposed 0',
    ]);
  });

  it.each([
    {
      given: 'a blocked item, and T-002 that builds',
      events: () => [...run('T-001', blocked('T-001')), ...launch('T-002')],
      lines: stopped(
        `blocked: ${RED}`,
        'craftory retry T-001 once T-002 has ended',
      ),
    },
    {
      given: 'a capped item, and T-002 that builds',
      events: () => [...run('T-001', capped('T-001')), ...launch('T-002')],
      settings: { caps: SMALL_CAPS },
      lines: stopped(
        `capped: ${SPENT}`,
        'craftory retry --cap <tokens> T-001 once T-002 has ended',
      ),
    },
    {
      given: 'a capped item',
      events: () => run('T-001', capped('T-001')),
      settings: { caps: SMALL_CAPS },
      lines: stopped(`capped: ${SPENT}`, 'craftory retry --cap <tokens> T-001'),
    },
    {
      given: 'a capped item, and a cap of the project that was raised since',
      events: () => run('T-001', capped('T-001')),
      lines: stopped(`capped: ${SPENT}`, 'craftory retry T-001'),
    },
    {
      given: 'a capped item, and an infinite cap of the project since',
      events: () => run('T-001', capped('T-001')),
      settings: { caps: NO_CAP },
      lines: stopped(`capped: ${SPENT}`, 'craftory retry T-001'),
    },
    {
      given: 'a blocked item whose spend reached its cap',
      events: () => {
        recordSpend(scene.home, 'full-T-001', 2);
        return run('T-001', blocked('T-001'));
      },
      settings: { caps: SMALL_CAPS },
      lines: stopped(`blocked: ${RED}`, 'craftory retry --cap <tokens> T-001'),
    },
    {
      given: 'a blocked item, and T-002 whose merge is awaited',
      events: () => [
        ...run('T-001', blocked('T-001')),
        ...run('T-002', awaiting('T-002')),
      ],
      lines: [
        ...stopped(
          `blocked: ${RED}`,
          'craftory retry T-001 once T-002 has ended',
        ),
        `T-002 waits for the merge of ${PULL_REQUEST}`,
        MERGE_END,
      ],
    },
    {
      given: 'a blocked item, and T-002 that has no session yet',
      events: () => [
        ...run('T-001', blocked('T-001')),
        ...launch('T-002').slice(0, 1),
      ],
      lines: stopped(
        `blocked: ${RED}`,
        'craftory retry T-001 once T-002 has ended',
      ),
    },
    {
      given: 'a blocked item whose own run is not settled',
      events: () => [...launch('T-001'), blocked('T-001')],
      lines: stopped(
        `blocked: ${RED}`,
        'craftory retry T-001 once T-001 has ended',
      ),
    },
    {
      given: 'two stopped items, and T-003 that builds',
      events: () => [
        ...run('T-001', blocked('T-001')),
        ...run('T-002', blocked('T-002')),
        ...launch('T-003'),
      ],
      lines: ['T-001', 'T-002'].flatMap((item) => [
        `${item} is blocked: ${RED}`,
        `  ends with: craftory skip or park ${item}, or craftory retry ${item} once T-003 has ended`,
      ]),
    },
    {
      given: 'an item that was blocked twice',
      events: () => [
        ...run('T-001', blocked('T-001')),
        ...run('T-001', blocked('T-001')),
      ],
      lines: stopped(`blocked: ${RED}`, 'craftory retry T-001'),
    },
    {
      given: 'a blocked item that was skipped since',
      events: () => [...run('T-001', blocked('T-001')), order('skip', 'T-001')],
      lines: [],
    },
    {
      given: 'a blocked item that a retry builds again',
      events: () => [...run('T-001', blocked('T-001')), retried('T-001')],
      lines: [],
    },
    {
      given: 'a blocked item that a retry built again until it yielded',
      events: () => [
        ...run('T-001', blocked('T-001')),
        retried('T-001'),
        yielded(),
      ],
      lines: [],
    },
  ])(
    'Given $given, When the view is read, Then the stopped items are shown once, with the orders that work',
    ({ events, settings, lines }) => {
      // Arrange
      const sut = view;
      open();
      append(...events());

      // Act
      const result = sut(settings);

      // Assert
      expect(afterHead(result)).toEqual(lines);
    },
  );

  it.each([
    { given: 'ticked', words: '+T-001 T-002', lines: [] },
    {
      given: 'lost from the backlog',
      words: 'T-002',
      lines: stopped(`blocked: ${RED}`, 'craftory retry T-001'),
    },
  ])(
    'Given a blocked item that is $given, When the view is read, Then its lines are $lines',
    ({ words, lines }) => {
      // Arrange
      const sut = view;
      open(words);
      append(...run('T-001', blocked('T-001')));

      // Act
      const result = sut();

      // Assert
      expect(afterHead(result)).toEqual(lines);
    },
  );

  it.each([
    {
      given: 'a blocked item',
      events: () => run('T-001', blocked('T-001')),
      settings: {},
      cap: undefined,
    },
    {
      given: 'a capped item',
      events: () => run('T-001', capped('T-001')),
      settings: { caps: SMALL_CAPS },
      cap: 4,
    },
  ])(
    'Given $given and nothing that builds, When the retry of the view is typed, Then it is not refused',
    async ({ events, settings, cap }) => {
      // Arrange
      const sut = view;
      open();
      append(...events());
      const listing = [{ sessionId: 'full-T-001', state: 'failed' }];
      const { home } = scene.run;
      const project = { ...scene.run.project, ...settings };
      const claude = answerClaude(scene.root, {
        agents: { text: JSON.stringify(listing) },
      });

      // Act
      const shown = sut(settings).join('\n');
      await orderRetry(
        { claude, home, confirm: async () => undefined },
        project,
        { item: 'T-001', message: undefined, mode: 'continue', cap },
      );

      // Assert
      expect(shown).not.toContain(' has ended');
      expect(scene.kinds().at(-1)).toBe('retry');
    },
  );

  // An escape character in the path of a transcript must not reach the terminal.
  const breakSpend = (fullId: string): string => {
    const file = join(scene.home, `${fullId}\u001b.jsonl`);
    writeFileSync(file, 'SECRET\n');
    recordEvent(
      scene.home,
      JSON.stringify({ session_id: fullId, transcript_path: file }),
    );
    return `a line of ${file.replace('\u001b', ' ')} is not JSON`;
  };

  it.each([
    { given: 'a blocked item', reason: `blocked: ${RED}`, end: blocked },
    { given: 'a capped item', reason: `capped: ${SPENT}`, end: capped },
  ])(
    'Given $given whose transcript cannot be read and T-002 that builds, When the view is read, Then both are shown, with no retry of the item',
    ({ reason, end }) => {
      // Arrange
      const sut = view;
      open();
      append(...run('T-001', end('T-001')), ...launch('T-002'));
      const error = breakSpend('full-T-001');

      // Act
      const result = sut();

      // Assert
      expect(result[0]).toBe('toy is building T-002');
      expect(afterHead(result)).toEqual([
        `T-001 is ${reason}`,
        `  the spend of T-001 cannot be read: ${error}`,
        '  ends with: craftory skip or park T-001',
      ]);
    },
  );

  const acceptedAgain = (): readonly Transition[] => [
    ...run('T-001', blocked('T-001')),
    order('accept', 'T-001'),
  ];

  it.each([
    { given: 'accepted again', events: acceptedAgain },
    {
      given: 'discarded',
      events: () => [...run('T-001', blocked('T-001')), discarded('T-001')],
    },
  ])(
    'Given a next item that was $given and whose transcript cannot be read, When the view is read, Then the project waits, and start and each retry are refused with the same error',
    async ({ events }) => {
      // Arrange
      const sut = view;
      open();
      append(...events());
      const error = breakSpend('full-T-001');
      const { claude, home, project } = scene.run;
      const retry = (mode: 'continue' | 'fresh'): Promise<string> =>
        toEnd(
          orderRetry(
            { claude, home, confirm: async () => undefined },
            project,
            {
              item: 'T-001',
              message: undefined,
              mode,
              cap: undefined,
            },
          ),
        );

      // Act
      const result = sut();
      const refusals = [
        await retry('continue'),
        await retry('fresh'),
        await toEnd(start(scene.run)),
      ];

      // Assert
      expect(result).toEqual([
        `toy is waiting: the spend of T-001 cannot be read: ${error}`,
        '  ends with: craftory skip or park T-001',
        THREE_OPEN,
      ]);
      expect(refusals.map(printable)).toEqual([error, error, error]);
    },
  );

  it.each(['skip', 'park'] as const)(
    'Given a next item whose transcript cannot be read, When the %s that the view names is given, Then start launches T-002',
    async (kind) => {
      // Arrange
      const sut = view;
      open();
      append(...acceptedAgain());
      breakSpend('full-T-001');
      append(order(kind, 'T-001'));

      // Act
      const result = sut();
      await toEnd(start(scene.run));

      // Assert
      expect(result[0]).toBe('toy builds nothing: T-002 is next');
      expect(scene.launchesOf('T-001')).toEqual([]);
      expect(scene.launchesOf('T-002')).toHaveLength(1);
    },
  );

  it.each([
    {
      given: 'a run',
      events: () => launch('T-002'),
      fullId: 'full-T-002',
      name: 'toy-T-002',
      phase: (error: string) => [`  phase: cannot be read: ${error}`],
    },
    {
      given: 'a cleanup',
      events: () => [
        ...run('T-001', done('T-001')),
        ...cleanupEnded('T-001', done('T-001')).slice(0, 2),
      ],
      fullId: 'full-cleanup',
      name: 'toy-cleanup-T-001',
      phase: () => [],
    },
  ])(
    'Given $given that is open and whose transcript cannot be read, When the view is read, Then its session is shown and its spend says so',
    ({ events, fullId, name, phase }) => {
      // Arrange
      const sut = view;
      open();
      append(...events());
      const error = breakSpend(fullId);
      answerClaude(scene.root, {
        agents: { text: JSON.stringify([{ sessionId: fullId, pid: 4343 }]) },
      });

      // Act
      const result = sut();

      // Assert
      expect(result.slice(2, -1)).toEqual([
        expect.stringContaining(`  session: ${name}, alive`),
        ...phase(error),
        `  spend: the spend of ${name} cannot be read: ${error}`,
      ]);
    },
  );

  it.each([
    {
      given: 'no start was ever run',
      events: () => {
        rmSync(join(scene.home, 'cli-check.json'));
        return [];
      },
      lines: ['toy builds nothing: T-001 is next', START],
    },
    {
      given: 'the project is paused',
      events: () => [pause()],
      lines: ['toy is paused: craftory pause', START],
    },
    {
      given: 'an item halted the project',
      events: () => run('T-001', halted('T-001')),
      lines: ['toy is halted: T-001: a new verb', `  ends with: ${ANY_ORDER}`],
    },
    {
      given: 'the first item that is ready is parked',
      events: () => [order('park', 'T-001')],
      lines: ['toy builds nothing: T-002 is next', START],
    },
    {
      given: 'an election names T-002',
      events: () => {
        elect('T-001', 'T-002');
        return run('T-001', order('accept', 'T-001'));
      },
      lines: ['toy builds nothing: T-002 is next', START],
    },
    {
      given: 'only a dependent of a parked item is left',
      events: () => [order('park', 'T-001'), order('skip', 'T-002')],
      lines: [
        'toy is stalled: T-003 depends on T-001 (parked)',
        `  ends with: the dependency ticked, or ${ANY_ORDER}`,
      ],
    },
    {
      given: 'each item is skipped',
      events: () =>
        ['T-001', 'T-002', 'T-003'].map((item) => order('skip', item)),
      lines: [
        'toy is done: every accepted item is done or skipped',
        '  ends with: a new item, accepted',
      ],
    },
    {
      given: 'T-002 builds',
      events: () => launch('T-002'),
      lines: ['toy is building T-002', BUILDING],
    },
    {
      given: 'a pause came while T-002 builds',
      events: () => [...launch('T-002'), pause()],
      lines: ['toy is building T-002', BUILDING],
    },
    {
      given: 'a cleanup of T-001 runs',
      events: () => [...run('T-001', done('T-001')), cleanup('T-001')],
      lines: ['toy is cleaning up after T-001', BUILDING],
    },
  ])(
    'Given $given, When the view is read, Then it opens with $lines',
    ({ events, lines }) => {
      // Arrange
      const sut = view;
      open();
      append(...events());

      // Act
      const result = sut();

      // Assert
      expect(result.slice(0, 2)).toEqual(lines);
    },
  );

  it('Given a blocked item in a project that goes on, When the view is read, Then the next item and the blocked one are shown', () => {
    // Arrange
    const sut = view;
    open();
    append(...run('T-001', blocked('T-001')));

    // Act
    const result = sut({ onBlocked: 'next' });

    // Assert
    expect(result).toEqual([
      'toy builds nothing: T-002 is next',
      START,
      ...stopped(`blocked: ${RED}`, 'craftory retry T-001'),
      'done 0, open 2, skipped 0, proposed 0',
    ]);
  });

  const failCheck = (): void =>
    writeFileSync(
      join(scene.home, 'cli-check.json'),
      JSON.stringify({
        version: '9.9.9',
        failure: { problem: 'no hook\u001b ran', fix: 'claude\u001b install' },
      }),
    );

  it.each([
    {
      given: 'an item is ready',
      events: () => [],
      lines: [
        'toy is halted: claude 9.9.9: no hook  ran',
        '  ends with: claude  install',
      ],
    },
    {
      given: 'the project is paused',
      events: () => [pause()],
      lines: ['toy is paused: craftory pause', START],
    },
    {
      given: 'T-001 builds',
      events: () => launch('T-001'),
      lines: ['toy is building T-001', BUILDING],
    },
  ])(
    'Given a last check of the CLI that failed and $given, When the view is read, Then it opens with $lines',
    ({ events, lines }) => {
      // Arrange
      const sut = view;
      open();
      append(...events());
      failCheck();

      // Act
      const result = sut();

      // Assert
      expect(result.slice(0, 2)).toEqual(lines);
    },
  );

  // An accept gives the item back, and leaves its run open.
  const givenBack = (end: Transition): readonly Transition[] => [
    ...run('T-001', end),
    order('accept', 'T-001'),
  ];
  const STILL_OPEN = [
    'toy is waiting: the run of T-001 is still open',
    '  ends with: craftory retry T-001',
  ];

  it.each([
    {
      given: 'whose run is still open',
      events: () => givenBack(blocked('T-001')),
      settings: {},
      lines: STILL_OPEN,
    },
    {
      given: 'whose spend reached its cap',
      events: () => givenBack(capped('T-001')),
      settings: { caps: SMALL_CAPS },
      lines: [
        'toy is waiting: T-001 spent 3 of 2 tokens',
        '  ends with: craftory retry --cap <tokens> T-001',
      ],
    },
    {
      given: 'whose discarded run is not removed',
      events: () => [
        ...run('T-001', blocked('T-001')),
        discarded('T-001', RUN_ID),
        ...cleanupEnded('T-001', blocked('T-001')),
        order('accept', 'T-001'),
      ],
      settings: {},
      lines: [
        'toy is waiting: what the run of T-001 left is not removed',
        '  ends with: craftory retry T-001',
      ],
    },
  ])(
    'Given an item accepted again $given, When the view is read, Then it names the order of the refusal of start',
    async ({ events, settings, lines }) => {
      // Arrange
      const sut = view;
      open();
      append(...events());
      const project = { ...scene.run.project, ...settings };
      const [reason, order] = lines.map((line) =>
        line.replace(/^.*?(?:toy is waiting|ends with): /, ''),
      );

      // Act
      const result = sut(settings);
      const refusal = await toEnd(start({ ...scene.run, project }));

      // Assert
      expect(result.slice(0, 2)).toEqual(lines);
      expect(refusal).toContain(`${reason}: ${order} `);
    },
  );

  it('Given a next item whose run is still open and an estimate to approve on it, When the view is read, Then the run comes first', () => {
    // Arrange
    const sut = view;
    open();
    append(...givenBack(blocked('T-001')), estimate('T-001', 5));

    // Act
    const result = sut({ estimates: ALWAYS });

    // Assert
    expect(result.slice(0, 2)).toEqual(STILL_OPEN);
  });

  it('Given an estimate to approve on the next item and a last check of the CLI that failed, When the view is read, Then the check comes first', () => {
    // Arrange
    const sut = view;
    open();
    append(estimate('T-001', 5));
    failCheck();

    // Act
    const result = sut({ estimates: ALWAYS });

    // Assert
    expect(result[0]).toBe('toy is halted: claude 9.9.9: no hook  ran');
  });

  it('Given a next item whose run is still open and a last check of the CLI that failed, When the view is read, Then the check comes first', () => {
    // Arrange
    const sut = view;
    open();
    append(...givenBack(blocked('T-001')));
    failCheck();

    // Act
    const result = sut();

    // Assert
    expect(result[0]).toBe('toy is halted: claude 9.9.9: no hook  ran');
  });

  const toApprove = (
    item: string,
    figure: string,
    cap = 'cap 20 tokens',
  ): string => `${item} has an estimate to approve: ${figure}, ${cap}`;
  const approval = (item: string): string =>
    `  ends with: craftory accept ${item} then craftory start ${item}, or craftory skip or park ${item}`;

  const NEXT_IS_DISCARDED = ['toy builds nothing: T-002 is next', START];

  it.each([
    {
      given: 'and T-001 is ready',
      events: () => [...run('T-002', blocked('T-002')), discarded('T-002')],
      settings: {},
      lines: NEXT_IS_DISCARDED,
    },
    {
      given: 'and T-001 is blocked',
      events: () => [
        ...run('T-001', blocked('T-001')),
        ...run('T-002', blocked('T-002')),
        discarded('T-002'),
      ],
      settings: {},
      lines: NEXT_IS_DISCARDED,
    },
    {
      given: 'and what its run left is to be removed',
      events: () => [
        ...run('T-002', blocked('T-002')),
        discarded('T-002', RUN_ID),
      ],
      settings: {},
      lines: NEXT_IS_DISCARDED,
    },
    {
      given: 'and what its run left is removed',
      events: () => [
        ...run('T-002', blocked('T-002')),
        discarded('T-002', RUN_ID),
        ...cleanupEnded('T-002', {
          kind: 'status',
          path: scene.path,
          status: { kind: 'cleaned' },
        }),
      ],
      settings: {},
      lines: NEXT_IS_DISCARDED,
    },
    {
      given: 'and whose cleanup was stopped at its cap',
      events: () => [
        ...run('T-002', blocked('T-002')),
        discarded('T-002', RUN_ID),
        ...cleanupEnded('T-002', {
          kind: 'stop',
          path: scene.path,
          shortId: 'short-cleanup',
          cause: 'cap',
        }),
      ],
      settings: {},
      lines: ['toy builds nothing: T-001 is next', START],
    },
    {
      given: 'and its spend reached its cap',
      events: () => [...run('T-002', capped('T-002')), discarded('T-002')],
      settings: { caps: SMALL_CAPS },
      lines: [
        'toy is waiting: T-002 spent 3 of 2 tokens',
        '  ends with: craftory retry --cap <tokens> T-002',
      ],
    },
    {
      given: 'and its estimate is to approve',
      events: () => [
        ...run('T-002', blocked('T-002')),
        discarded('T-002'),
        estimate('T-002', 5),
      ],
      settings: { estimates: ALWAYS },
      lines: [
        `toy is waiting: ${toApprove('T-002', '5 tokens')}`,
        approval('T-002'),
      ],
    },
    {
      given: 'and the last check of the CLI failed',
      events: () => {
        failCheck();
        return [...run('T-002', blocked('T-002')), discarded('T-002')];
      },
      settings: {},
      lines: [
        'toy is halted: claude 9.9.9: no hook  ran',
        '  ends with: claude  install',
      ],
    },
    {
      given: 'and T-001 is halted',
      events: () => [
        ...run('T-002', blocked('T-002')),
        ...run('T-001', halted('T-001')),
        discarded('T-002'),
      ],
      settings: {},
      lines: ['toy is halted: T-001: a new verb', `  ends with: ${ANY_ORDER}`],
    },
    {
      given: 'and the project is paused',
      events: () => [
        ...run('T-002', blocked('T-002')),
        discarded('T-002'),
        pause(),
      ],
      settings: {},
      lines: ['toy is paused: craftory pause', START],
    },
  ])(
    'Given a discard of T-002 that is pending $given, When the view is read, Then it opens with $lines',
    ({ events, settings, lines }) => {
      // Arrange
      const sut = view;
      open();
      append(...events());

      // Act
      const result = sut(settings);

      // Assert
      expect(result.slice(0, 2)).toEqual(lines);
    },
  );

  it('Given an estimate to approve on the next item, When the view is read, Then the project waits for it', () => {
    // Arrange
    const sut = view;
    open();
    append(estimate('T-001', 5));

    // Act
    const result = sut({ estimates: ALWAYS });

    // Assert
    expect(result).toEqual([
      `toy is waiting: ${toApprove('T-001', '5 tokens')}`,
      approval('T-001'),
      toApprove('T-001', '5 tokens'),
      approval('T-001'),
      THREE_OPEN,
    ]);
  });

  it.each([
    {
      given: 'an estimate to approve on another item',
      events: () => [estimate('T-002', 5)],
      settings: ALWAYS,
      lines: [toApprove('T-002', '5 tokens'), approval('T-002')],
    },
    {
      given: 'an estimate to approve on an item with an infinite cap',
      events: () => [estimate('T-002', 5, 'infinite')],
      settings: ALWAYS,
      lines: [toApprove('T-002', '5 tokens', 'no cap'), approval('T-002')],
    },
    {
      given: 'an item with no figure to approve',
      events: () => [estimate('T-002')],
      settings: ALWAYS,
      lines: [toApprove('T-002', 'no estimate'), approval('T-002')],
    },
    {
      given: 'an estimate under the threshold',
      events: () => [estimate('T-002', 5)],
      settings: { approval: 6 },
      lines: [],
    },
    {
      given: 'an estimate that was approved',
      events: () => [estimate('T-002', 5), order('accept', 'T-002')],
      settings: ALWAYS,
      lines: [],
    },
    {
      given: 'an estimate of an item that was parked',
      events: () => [estimate('T-002', 5), order('park', 'T-002')],
      settings: ALWAYS,
      lines: [],
    },
  ])(
    'Given $given, When the view is read, Then the next item is shown and the estimates are $lines',
    ({ events, settings, lines }) => {
      // Arrange
      const sut = view;
      open();
      append(...events());

      // Act
      const result = sut({ estimates: settings });

      // Assert
      expect(result[0]).toBe('toy builds nothing: T-001 is next');
      expect(afterHead(result)).toEqual(lines);
    },
  );

  describe('a run that is open', () => {
    const NOW = Date.now();
    const FOUR_MINUTES_MS = 240_000;
    const BEFORE = new Date(NOW - FOUR_MINUTES_MS).toISOString();
    const FULL_ID = 'full-T-002';
    const NAME = 'toy-T-002';
    const ATTACH = 'claude attach short-T-002 opens it';
    const UNSPENT =
      '  spend: at least 0 of 20000000 tokens: a session has no transcript';
    const QUESTION = `  ask, for 4 min: ${NAME} waits for the owner on a question: ${ATTACH}`;
    const WAITING = {
      sessionId: FULL_ID,
      pid: 4343,
      status: 'waiting',
      waitingFor: 'input needed',
    };

    const listed = (...sessions: readonly object[]): void => {
      answerClaude(scene.root, { agents: { text: JSON.stringify(sessions) } });
    };
    const asked = (ask: AskKind, since = BEFORE): Transition => ({
      kind: 'ask',
      path: scene.path,
      fullId: FULL_ID,
      ask,
      since,
    });
    const answered = (since: string): Transition => ({
      kind: 'ask-ended',
      path: scene.path,
      fullId: FULL_ID,
      since,
    });
    const record = (payload: object): void =>
      recordEvent(
        scene.home,
        JSON.stringify({ session_id: FULL_ID, ...payload }),
      );
    const writeRecord = (record: string): void => {
      const records = join(scene.path, '.git', 'craft-runs');
      mkdirSync(records);
      writeFileSync(join(records, `${RUN_ID}.md`), record);
    };
    const openRun = (words?: string): void => {
      open(words);
      vi.setSystemTime(NOW);
      append(...launch('T-002'));
      listed(WAITING);
    };

    it('Given a run that waits, a blocked, a skipped, a ticked and a proposed item, When the view is read, Then each line of the journal is in it', () => {
      // Arrange
      const sut = view;
      open('T-001 T-002 T-003 T-004 +T-005 T-009');
      vi.setSystemTime(NOW);
      append(
        order('skip', 'T-004'),
        ...run('T-001', blocked('T-001')),
        ...launch('T-002'),
        asked('question'),
      );
      listed(WAITING);
      record({
        transcript_path: writeTranscript(scene.root),
        hook_event_name: 'UserPromptSubmit',
      });
      writeRecord(`${RUN_ID} build PHASE-START(build): 2026-12-22T21:44:47Z\n`);

      // Act
      const result = sut();

      // Assert
      expect(result).toEqual([
        'toy is building T-002',
        BUILDING,
        `  session: ${NAME}, waiting (input needed) for 4 min: ${ATTACH}`,
        '  phase: build',
        '  spend: 87598 of 20000000 tokens',
        QUESTION,
        ...stopped(
          `blocked: ${RED}`,
          'craftory retry T-001 once T-002 has ended',
        ),
        'proposed: T-009',
        ACCEPT_ALL,
        'done 1, open 2, skipped 1, proposed 1',
      ]);
    });

    it.each([
      {
        given: 'two pending asks',
        events: () => [
          asked('question'),
          asked('dialog', new Date(NOW).toISOString()),
        ],
        lines: [
          QUESTION,
          `  ask, for less than 1 min: ${NAME} waits for the owner on an open dialog: ${ATTACH}`,
        ],
      },
      {
        given: 'an ask that ended',
        events: () => [asked('question'), answered(BEFORE)],
        lines: [],
      },
      {
        given: 'an ask of a run that is closed',
        events: () => [asked('question'), blocked('T-002')],
        lines: [],
      },
    ])(
      'Given $given, When the view is read, Then its asks are $lines',
      ({ events, lines }) => {
        // Arrange
        const sut = view;
        openRun();
        append(...events());

        // Act
        const result = sut();

        // Assert
        expect(result.filter((line) => line.startsWith('  ask'))).toEqual(
          lines,
        );
      },
    );

    it.each([
      {
        given: 'a busy session',
        session: { ...WAITING, status: 'busy' },
        lines: [`  session: ${NAME}, busy: ${ATTACH}`],
      },
      {
        given: 'a session with no process',
        session: { sessionId: FULL_ID, state: 'failed' },
        lines: [
          `  session: ${NAME}, dead`,
          `  silence: ${NAME} is dead, with no status`,
        ],
      },
      {
        given: 'a session with no process that has not ended',
        session: { sessionId: FULL_ID, state: 'blocked' },
        lines: [
          `  session: ${NAME}, unknown`,
          `  silence: ${NAME} may be alive or dead: the session listing shows it with no process`,
        ],
      },
      {
        given: 'a session that is not listed',
        session: {},
        lines: [
          `  session: ${NAME}, unknown`,
          `  silence: ${NAME} may be alive or dead: the session listing does not show it`,
        ],
      },
    ])(
      'Given $given and nothing recorded, When the view is read, Then no time and no phase is shown',
      ({ session, lines }) => {
        // Arrange
        const sut = view;
        openRun();
        listed(session);

        // Act
        const result = sut();

        // Assert
        expect(result.slice(2, -1)).toEqual([...lines, UNSPENT]);
      },
    );

    it('Given a pending ask of a session that is dead, When the view is read, Then the ask is not shown', () => {
      // Arrange
      const sut = view;
      openRun();
      append(asked('question'));
      listed({ sessionId: FULL_ID, state: 'failed' });

      // Act
      const result = sut();

      // Assert
      expect(result.slice(2, -1)).toEqual([
        `  session: ${NAME}, dead`,
        `  silence: ${NAME} is dead, with no status`,
        UNSPENT,
      ]);
    });

    it.each([
      { given: 'is not listed', session: {} },
      {
        given: 'has no process and has not ended',
        session: { sessionId: FULL_ID, state: 'blocked' },
      },
    ])(
      'Given a pending ask of a session that $given, When the view is read, Then the ask is still shown',
      ({ session }) => {
        // Arrange
        const sut = view;
        openRun();
        append(asked('question'));
        listed(session);

        // Act
        const result = sut();

        // Assert
        expect(result).toContain(QUESTION);
      },
    );

    it('Given an idle session with a background task, When the view is read, Then the task it waits on is shown', () => {
      // Arrange
      const sut = view;
      openRun();
      listed({ ...WAITING, status: 'idle' });
      record({
        transcript_path: writeTranscript(scene.root),
        hook_event_name: 'Stop',
        background_tasks: [{ description: 'npm test' }],
      });

      // Act
      const result = sut();

      // Assert
      expect(result[3]).toBe(
        `  silence: ${NAME} waits on a background task: npm test`,
      );
    });

    describe('a silence that was flagged', () => {
      const NOW_AT = new Date(NOW).toISOString();
      const FLAG = `  silence: ${NAME} gives no sign of work: it is stuck or in a long call, ${ATTACH}`;
      // The time of a file is real: the clock of the test does not set it.
      const grownAt = (at: string): string => {
        const transcript = writeTranscript(scene.root);
        utimesSync(transcript, new Date(at), new Date(at));
        return transcript;
      };
      const recordAt = (at: string): void => {
        vi.setSystemTime(at);
        record({
          transcript_path: grownAt(BEFORE),
          hook_event_name: 'PreToolUse',
        });
        vi.setSystemTime(NOW);
      };

      it.each([
        { given: 'no sign since', sign: () => {}, lines: [FLAG] },
        { given: 'an event since', sign: () => recordAt(NOW_AT), lines: [] },
        {
          given: 'a transcript that grew since',
          sign: () => {
            grownAt(NOW_AT);
          },
          lines: [],
        },
      ])(
        'Given a session at work that was flagged and $given, When the view is read, Then its silence is $lines and the journal does not change',
        ({ sign, lines }) => {
          // Arrange
          const sut = view;
          openRun();
          listed({ ...WAITING, status: 'busy' });
          recordAt(BEFORE);
          append({
            kind: 'silent',
            path: scene.path,
            fullId: FULL_ID,
            since: BEFORE,
          });
          sign();
          const journaled = scene.journal();

          // Act
          const result = sut();

          // Assert
          expect(result.filter((line) => line.startsWith('  silence'))).toEqual(
            lines,
          );
          expect(scene.journal()).toEqual(journaled);
        },
      );
    });

    it('Given a listing that prints nothing, When the view is read, Then the session is unknown', () => {
      // Arrange
      const sut = view;
      openRun();
      answerClaude(scene.root, { agents: { text: '' } });

      // Act
      const result = sut();

      // Assert
      expect(result[2]).toBe(`  session: ${NAME}, unknown`);
    });

    it.each([
      {
        given: 'a status that is written',
        end: () => {
          mkdirSync(stateDirOf('T-002'));
          writeFileSync(join(stateDirOf('T-002'), 'status'), `${RED}\n`);
        },
      },
      {
        given: 'a line that closes the run',
        end: () => append(blocked('T-002')),
      },
    ])(
      'Given a session that ended and $given, When the view is read, Then its silence is not shown',
      ({ end }) => {
        // Arrange
        const sut = view;
        openRun();
        listed({ sessionId: FULL_ID, state: 'failed' });
        end();

        // Act
        const result = sut();

        // Assert
        expect(result.slice(2, 4)).toEqual([
          `  session: ${NAME}, dead`,
          UNSPENT,
        ]);
      },
    );

    it('Given a launch with no session line, When the view is read, Then the session is not seen yet and its spend is not zero', () => {
      // Arrange
      const sut = view;
      open();
      append(...launch('T-002').slice(0, 1));

      // Act
      const result = sut();

      // Assert
      expect(result.slice(0, -1)).toEqual([
        'toy is building T-002',
        BUILDING,
        `  session: ${NAME}, not seen yet`,
        UNSPENT,
      ]);
    });

    it('Given a run of a project with infinite caps, When the view is read, Then its spend is shown and the view says that it has no cap', () => {
      // Arrange
      const sut = view;
      openRun();
      recordSpend(scene.home, FULL_ID, 45_114_903);

      // Act
      const result = sut({ caps: NO_CAP });

      // Assert
      expect(result).toContain('  spend: 45114903 tokens, no cap');
    });

    it('Given a cleanup, When the view is read, Then it counts against the system cap and shows no phase', () => {
      // Arrange
      const sut = view;
      open();
      const name = 'toy-cleanup-T-001';
      append(...run('T-001', done('T-001')), cleanup('T-001'), {
        kind: 'session',
        path: scene.path,
        name,
        shortId: 'short',
        fullId: FULL_ID,
      });
      listed({ ...WAITING, status: 'busy' });
      record({ transcript_path: writeTranscript(scene.root) });
      writeRecord(`${RUN_ID} build PHASE-START(build): 2026-12-22T21:44:47Z\n`);

      // Act
      const result = sut();

      // Assert
      expect(result.slice(0, -1)).toEqual([
        'toy is cleaning up after T-001',
        BUILDING,
        `  session: ${name}, busy for less than 1 min: claude attach short opens it`,
        '  spend: 87598 of 1000000 tokens',
      ]);
    });

    it('Given a run that ends while claude answers, When the view is read, Then its end is shown', () => {
      // Arrange
      const sut = view;
      open();
      append(...launch('T-002'));
      scene.meanwhile('agents', blocked('T-002'), settled('T-002'));

      // Act
      const result = sut();

      // Assert
      expect(result[0]).toBe(`toy is waiting: T-002 is blocked: ${RED}`);
    });
  });

  it('Given items in each standing and an id written twice, When the view is read, Then the proposed ones are named and each id is counted once', () => {
    // Arrange
    const sut = view;
    open('T-001 T-002 T-003 T-004 +T-005 T-009 T-009 T-010 +T-011 T-012');
    append(
      order('skip', 'T-004'),
      order('accept', 'T-005'),
      order('park', 'T-012'),
      ...run('T-001', done('T-001')),
      order('accept', 'T-002'),
    );

    // Act
    const result = sut();

    // Assert
    expect(result.slice(2)).toEqual([
      'proposed: T-009, T-010',
      ACCEPT_ALL,
      'done 3, open 2, skipped 1, proposed 2',
    ]);
  });

  it('Given a run that is open, When the view is read, Then the journal and the branch that start fetched stay as they were', () => {
    // Arrange
    const sut = view;
    open();
    append(...run('T-001', blocked('T-001')), ...launch('T-002'));
    fetchDefaultBranch(scene.path);
    const branch = git(scene.path, 'rev-parse', 'refs/craftory/default');
    const before = scene.journal();
    publish(join(scene.root, 'author'), 'BACKLOG.md', backlogOf('T-010'));

    // Act
    const result = sut();

    // Assert
    expect(result).toContain('proposed: T-010');
    expect(scene.journal()).toEqual(before);
    expect(git(scene.path, 'rev-parse', 'refs/craftory/default')).toBe(branch);
  });

  it('Given an item published while T-001 builds, When its run has ended, Then the view shows it as proposed', async () => {
    // Arrange
    const sut = view;
    open('T-001');
    publish(
      join(scene.root, 'author'),
      'BACKLOG.md',
      backlogOf('+T-001 T-010'),
    );
    await toEnd(start({ ...scene.run, item: 'T-001' }));

    // Act
    const result = sut();

    // Assert
    expect(scene.launchesOf('T-010')).toEqual([]);
    expect(result).toEqual([
      'toy is waiting: not accepted yet: T-010',
      ACCEPT_ALL,
      'proposed: T-010',
      ACCEPT_ALL,
      'done 1, open 0, skipped 0, proposed 1',
    ]);
  });

  describe('a project that accepts every item', () => {
    const FIRST = '- [ ] **T-009** Item\n';
    const SECOND = '- [ ] **T-010** Item\n';
    const DEPENDENT = '- [ ] **T-012** Item\n  - deps: T-009\n';
    const stalled = (standing: string): readonly string[] => [
      `toy is stalled: T-012 depends on T-009 (${standing})`,
      `  ends with: the dependency ticked, or ${ANY_ORDER}`,
      'done 0, open 1, skipped 0, proposed 0',
    ];

    it.each([
      {
        given: 'two items with no order',
        backlog: `${FIRST}${SECOND}`,
        events: () => [],
        lines: [
          'toy builds nothing: T-009 is next',
          START,
          'done 0, open 2, skipped 0, proposed 0',
        ],
      },
      {
        given: 'a parked item and one with no order',
        backlog: `${FIRST}${SECOND}`,
        events: () => [order('park', 'T-009')],
        lines: [
          'toy builds nothing: T-010 is next',
          START,
          'done 0, open 1, skipped 0, proposed 0',
        ],
      },
      {
        given: 'an item with no order that depends on a parked one',
        backlog: `${FIRST}${DEPENDENT}`,
        events: () => [order('park', 'T-009')],
        lines: stalled('parked'),
      },
      {
        given: 'an item with no order that depends on an id of no item',
        backlog: DEPENDENT,
        events: () => [],
        lines: stalled('accepted'),
      },
      {
        given: 'an estimate to approve on an item with no order',
        backlog: FIRST,
        events: () => [estimate('T-009', 5)],
        lines: [
          `toy is waiting: ${toApprove('T-009', '5 tokens')}`,
          approval('T-009'),
          toApprove('T-009', '5 tokens'),
          approval('T-009'),
          'done 0, open 1, skipped 0, proposed 0',
        ],
      },
    ])(
      'Given $given, When the view is read, Then no item is shown as proposed',
      ({ backlog, events, lines }) => {
        // Arrange
        const sut = view;
        scene = openScene('faithful', 'MERGED', backlog);
        append(...events());

        // Act
        const result = sut({ autoAccept: 'always', estimates: ALWAYS });

        // Assert
        expect(result).toEqual(lines);
      },
    );
  });

  it('Given a remote that is gone, When the view is read, Then it throws', () => {
    // Arrange
    const sut = view;
    open();
    rmSync(remoteIn(scene.root), { recursive: true });

    // Act / Assert
    expect(() => sut()).toThrow('Command failed: git fetch');
  });
});

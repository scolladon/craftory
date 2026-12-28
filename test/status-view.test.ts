import { mkdirSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { fetchDefaultBranch } from '../src/default-branch.ts';
import type { Transition } from '../src/journal.ts';
import type { Project } from '../src/registry.ts';
import { orderRetry } from '../src/retry.ts';
import { start } from '../src/start.ts';
import { statusView } from '../src/status-view.ts';
import { answerClaude } from './claude.ts';
import { git, publish, remoteIn } from './git.ts';
import { openScene, PULL_REQUEST, type Scene, toEnd } from './scene.ts';

const RED = 'BLOCKED build: tests are red';
const SPENT = '3 of 2 tokens spent';
const START = '  ends with: craftory start';
const BUILDING =
  '  ends with: its status; when no craftory start runs, craftory start goes on with it';
const ANY_ORDER = 'craftory retry, accept, skip or park <item>';
const MERGE_END = '  ends with: the pull request merged or closed';
const ACCEPT_ALL = '  ends with: craftory accept or park <item>';
const ALWAYS = { approval: 'always' } as const;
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
  const estimate = (item: string, tokens?: number): Transition => ({
    kind: 'estimate',
    path: scene.path,
    item,
    cap: 20,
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
  const cleanup = (item: string): Transition => ({
    kind: 'cleanup',
    path: scene.path,
    item,
    name: `toy-cleanup-${item}`,
    prompt: 'clean',
    stateDir: join(scene.root, 'run-cleanup'),
    cleans: stateDirOf(item),
  });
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
      lines: stopped(
        `capped: ${SPENT}`,
        'craftory retry --cap <tokens> T-001 once T-002 has ended',
      ),
    },
    {
      given: 'a capped item',
      events: () => run('T-001', capped('T-001')),
      lines: stopped(`capped: ${SPENT}`, 'craftory retry --cap <tokens> T-001'),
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
  ])(
    'Given $given, When the view is read, Then the stopped items are shown once, with the orders that work',
    ({ events, lines }) => {
      // Arrange
      const sut = view;
      open();
      append(...events());

      // Act
      const result = sut();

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
      cap: undefined,
    },
    {
      given: 'a capped item',
      events: () => run('T-001', capped('T-001')),
      cap: 30_000_000,
    },
  ])(
    'Given $given and nothing that builds, When the retry of the view is typed, Then it is not refused',
    async ({ events, cap }) => {
      // Arrange
      const sut = view;
      open();
      append(...events());
      const listing = [{ sessionId: 'full-T-001' }];
      const { home, project } = scene.run;
      const claude = answerClaude(scene.root, {
        agents: { text: JSON.stringify(listing) },
      });

      // Act
      const shown = sut().join('\n');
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

  it.each([
    {
      given: 'no start was ever run',
      events: () => [],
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

  const toApprove = (item: string, figure: string): string =>
    `${item} has an estimate to approve: ${figure}, cap 20 tokens`;
  const approval = (item: string): string =>
    `  ends with: craftory accept ${item} then craftory start ${item}, or craftory skip or park ${item}`;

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

  it('Given a remote that is gone, When the view is read, Then it throws', () => {
    // Arrange
    const sut = view;
    open();
    rmSync(remoteIn(scene.root), { recursive: true });

    // Act / Assert
    expect(() => sut()).toThrow('Command failed: git fetch');
  });
});

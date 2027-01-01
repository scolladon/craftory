import { rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { Cap } from '../src/caps.ts';
import type { EstimateSettings } from '../src/estimate-settings.ts';
import type * as Journal from '../src/journal.ts';
import type { Transition } from '../src/journal.ts';
import { start } from '../src/start.ts';
import { publish, remoteIn } from './git.ts';
import { type Cut, cutAt, openScene, type Scene, toEnd } from './scene.ts';
import { recordFinished, recordSpend } from './spend.ts';

vi.mock('../src/journal.ts', async (original) => {
  const { withCuts } = await import('./scene.ts');
  return withCuts(await original<typeof Journal>());
});

const SIZES = {
  'F-001': 'S',
  'F-002': 'S',
  'F-003': 'S',
  'F-004': 'S',
  'F-005': 'M',
  'T-001': 'S',
  'T-002': 'M',
  'T-004': 'XL',
};
const sized = (sizes: Readonly<Record<string, string>>): string =>
  Object.entries(sizes)
    .map(([id, size]) => `- [ ] **${id}** Item\n  - size: ${size}\n`)
    .join('');
const BACKLOG = `${sized(SIZES)}- [ ] **T-003** Item\n`;
const CAP = 20_000_000;
const CAPPED = `cap ${CAP} tokens`;
const NO_ERROR = 'no past error yet';
const NOT_SIZED = 'no estimate: its size in the backlog is not S, M or L';

const ORDERS = [
  { kind: 'pause', next: 'T-001' },
  { kind: 'park', item: 'T-001', next: 'T-002' },
  { kind: 'skip', item: 'T-001', next: 'T-002' },
] as const;

describe('the estimate of an item', () => {
  let scene: Scene;

  beforeEach(() => {
    scene = openScene('blocked', 'MERGED', BACKLOG);
  });

  afterEach(() => {
    scene.close();
  });

  const startWith = (
    estimates: EstimateSettings,
    item?: string,
  ): Promise<string> => {
    const project = { ...scene.run.project, estimates };
    return toEnd(start({ ...scene.run, project, item }));
  };
  const estimates = () =>
    scene.journal().flatMap((line) => (line.kind === 'estimate' ? [line] : []));
  const figures = () => estimates().map(({ tokens }) => tokens);
  const finish = (...spends: readonly number[]): void => {
    for (const [index, tokens] of spends.entries())
      recordFinished(scene, `F-00${index + 1}`, tokens);
  };
  const estimated = (item: string, tokens: number): void =>
    scene.append({
      kind: 'estimate',
      path: scene.path,
      item,
      tokens,
      cap: CAP,
    });

  it('Given three finished items of its size, When the next item is started, Then the median of their spend is recorded with the cap before the launch, and is shown', async () => {
    // Arrange
    const sut = startWith;
    finish(30, 10, 20);
    const before = scene.kinds().length;

    // Act
    await sut({ S: 5 });

    // Assert
    expect(scene.kinds().slice(before, before + 7)).toEqual([
      'start',
      'backlog',
      'cuts',
      'cuts',
      'cuts',
      'estimate',
      'launch',
    ]);
    expect(estimates()).toEqual([
      {
        kind: 'estimate',
        path: scene.path,
        item: 'T-001',
        tokens: 20,
        cap: CAP,
        at: expect.any(String),
      },
    ]);
    expect(scene.printed()).toContain(
      `T-001: estimate 20 tokens (median of size S, finished items: 3); ${CAPPED}; ${NO_ERROR}`,
    );
  });

  it.each([
    { spends: [30], median: 30 },
    { spends: [21, 10], median: 16 },
    { spends: [100, 3, 1, 10], median: 7 },
  ])(
    'Given finished items that spent $spends, When the next item of their size is started, Then its estimate is $median',
    async ({ spends, median }) => {
      // Arrange
      const sut = startWith;
      finish(...spends);

      // Act
      await sut({});

      // Assert
      expect(figures()).toEqual([median]);
    },
  );

  it('Given an item launched twice, its cleanup, an item of another size and one of another project, When the next item is started, Then only the two launches are added', async () => {
    // Arrange
    const sut = startWith;
    const { home, path, root } = scene;
    const cleaner = { path, name: 'cleaner' };
    recordFinished(scene, 'F-005', 1000);
    recordFinished({ ...scene, path: root }, 'F-002', 10_000);
    recordFinished(scene, 'F-001', 10, 5);
    scene.append({
      kind: 'cleanup',
      ...cleaner,
      item: 'F-001',
      prompt: 'clean',
      stateDir: 'cleaner',
      cleans: 'toy-F-001-2',
    });
    scene.append({
      kind: 'session',
      ...cleaner,
      shortId: 'cleaner',
      fullId: 'cleaner',
    });
    scene.append({ kind: 'settled', path, stateDir: 'cleaner' });
    recordSpend(home, 'cleaner', 100);

    // Act
    await sut({});

    // Assert
    expect(figures()).toEqual([15]);
    expect(scene.printed()).toContainEqual(
      expect.stringContaining('finished items: 1)'),
    );
  });

  it('Given a finished item and one that was launched and is not finished, When the next item is started, Then only the finished one is in the median', async () => {
    // Arrange
    const sut = startWith;
    const { home, path } = scene;
    const run = { path, item: 'F-001', name: 'open', stateDir: 'open' };
    scene.append({
      kind: 'launch',
      ...run,
      prompt: 'F-001',
      flags: [],
      approvals: {},
    });
    scene.append({
      kind: 'session',
      path,
      name: 'open',
      shortId: 'open',
      fullId: 'open',
    });
    recordSpend(home, 'open', 40);
    scene.append({ kind: 'blocked', path, item: 'F-001', reason: 'red' });
    scene.append({ kind: 'settled', path, stateDir: 'open' });
    recordFinished(scene, 'F-002', 10);

    // Act
    await sut({}, 'T-001');

    // Assert
    expect(figures()).toEqual([10]);
  });

  it.each([
    { place: 'first', spends: [undefined, 10] },
    { place: 'last', spends: [10, undefined] },
  ])(
    'Given a finished item whose $place launch has an unknown spend, When the next item is started, Then it leaves the median',
    async ({ spends }) => {
      // Arrange
      const sut = startWith;
      recordFinished(scene, 'F-001', ...spends);

      // Act
      await sut({ S: 5 });

      // Assert
      expect(figures()).toEqual([5]);
    },
  );

  it('Given finished items with a launch whose spend is unknown, When the next item is started, Then they leave the median and the past error', async () => {
    // Arrange
    const sut = startWith;
    estimated('F-001', 10);
    recordFinished(scene, 'F-001', 10, undefined);
    recordFinished(scene, 'F-002', undefined);
    recordFinished(scene, 'F-003', 30);

    // Act
    await sut({});

    // Assert
    expect(scene.printed()).toContain(
      `T-001: estimate 30 tokens (median of size S, finished items: 1); ${CAPPED}; ${NO_ERROR}`,
    );
  });

  it('Given no finished item of its size and a default, When the item is started, Then the default is recorded and shown', async () => {
    // Arrange
    const sut = startWith;
    finish(30);

    // Act
    await sut({ S: 5, M: 12 }, 'T-002');

    // Assert
    expect(figures()).toEqual([12]);
    expect(scene.printed()).toContain(
      `T-002: estimate 12 tokens (default of size M); ${CAPPED}; ${NO_ERROR}`,
    );
  });

  it.each([
    {
      item: 'T-002',
      shown:
        'no estimate: no finished item of size M, craftory policy estimate-M=<tokens> sets a default',
    },
    { item: 'T-003', shown: NOT_SIZED },
    { item: 'T-004', shown: NOT_SIZED },
    { item: 'T-099', shown: NOT_SIZED },
  ])(
    'Given nothing to estimate $item from, When it is started, Then that is said, no line is written, and it is launched',
    async ({ item, shown }) => {
      // Arrange
      const sut = startWith;

      // Act
      await sut({ S: 5 }, item);

      // Assert
      expect(scene.printed()).toContain(
        `${item}: ${shown}; ${CAPPED}; ${NO_ERROR}`,
      );
      expect(estimates()).toEqual([]);
      expect(scene.launchesOf(item)).toHaveLength(1);
    },
  );

  it.each([
    { estimatesOf: [10], shown: 'past error 30 % (items: 1, worst 30 %)' },
    { estimatesOf: [10, 100], shown: 'past error 20 % (items: 2, worst 30 %)' },
  ])(
    'Given finished items estimated at $estimatesOf, When the next item is started, Then it shows $shown',
    async ({ estimatesOf, shown }) => {
      // Arrange
      const sut = startWith;
      for (const [index, tokens] of estimatesOf.entries())
        estimated(`F-00${index + 1}`, tokens);
      finish(13, 91, 50);

      // Act
      await sut({});

      // Assert
      expect(scene.printed()).toContainEqual(
        expect.stringMatching(/^T-001: estimate /),
      );
      expect(scene.printed()).toContainEqual(
        expect.stringContaining(`; ${CAPPED}; ${shown}`),
      );
    },
  );

  it('Given a finished item of another size, When the next item is started, Then its error counts', async () => {
    // Arrange
    const sut = startWith;
    estimated('F-005', 10);
    recordFinished(scene, 'F-005', 13);

    // Act
    await sut({ S: 5 });

    // Assert
    expect(scene.printed()).toContain(
      `T-001: estimate 5 tokens (default of size S); ${CAPPED}; past error 30 % (items: 1, worst 30 %)`,
    );
  });

  it('Given a finished item estimated twice, When the next item is started, Then its error is the one of the last estimate', async () => {
    // Arrange
    const sut = startWith;
    estimated('F-001', 100);
    estimated('F-001', 10);
    finish(13);

    // Act
    await sut({});

    // Assert
    expect(scene.printed()).toContainEqual(
      expect.stringContaining('past error 30 % (items: 1, worst 30 %)'),
    );
  });

  it('Given an item that was launched, When it is built again, Then no other estimate is recorded nor shown', async () => {
    // Arrange
    const sut = startWith;
    scene.answerAs('faithful');
    await sut({ S: 5 }, 'T-001');
    vi.mocked(console.log).mockClear();

    // Act
    await sut({ S: 6 }, 'T-001');

    // Assert
    const ofItem = estimates().filter(({ item }) => item === 'T-001');
    expect(scene.launchesOf('T-001')).toHaveLength(2);
    expect(ofItem).toHaveLength(1);
    expect(scene.printed()).not.toContainEqual(
      expect.stringMatching(/^T-001: /),
    );
  });

  it.each<Cut>([
    { when: 'before', line: 3, kind: 'estimate' },
    { when: 'after', line: 3, kind: 'estimate' },
    { when: 'before', line: 4, kind: 'launch' },
  ])(
    'Given craftory killed $when the line $kind, When it is started again, Then the same estimate is recorded once and the item is launched once',
    async (cut) => {
      // Arrange
      const sut = startWith;
      cutAt(cut);
      const killed = await sut({ S: 5 });
      cutAt(undefined);

      // Act
      await sut({ S: 5 });

      // Assert
      expect(killed).toBe(`killed ${cut.when} ${cut.kind}`);
      expect(figures()).toEqual([5]);
      expect(scene.launchesOf('T-001')).toHaveLength(1);
    },
  );

  it.each<{
    changed: string;
    settings: EstimateSettings;
    cap: Cap;
    shown: string;
    figures: readonly number[];
  }>([
    {
      changed: 'default',
      settings: { S: 6 },
      cap: CAP,
      shown: CAPPED,
      figures: [5, 6],
    },
    {
      changed: 'cap',
      settings: { S: 5 },
      cap: 21,
      shown: 'cap 21 tokens',
      figures: [5, 5],
    },
    {
      changed: 'cap (now infinite)',
      settings: { S: 5 },
      cap: 'infinite',
      shown: 'no cap',
      figures: [5, 5],
    },
  ])(
    'Given an estimate recorded and never launched, When the $changed changed and the item is started, Then a new line holds it and the cap is shown',
    async ({ settings, cap, shown, figures: expected }) => {
      // Arrange
      const sut = start;
      cutAt({ when: 'after', line: 3, kind: 'estimate' });
      await startWith({ S: 5 });
      cutAt(undefined);
      const { project } = scene.run;
      const caps = { item: cap, system: 1_000_000 };

      // Act
      await toEnd(
        sut({
          ...scene.run,
          project: { ...project, caps, estimates: settings },
        }),
      );

      // Assert
      expect(figures()).toEqual(expected);
      expect(estimates().at(-1)?.cap).toBe(cap);
      expect(scene.printed()).toContainEqual(
        expect.stringContaining(`; ${shown}; `),
      );
    },
  );

  it('Given a remote that is gone, When an item is named, Then start fails before its launch', async () => {
    // Arrange
    const sut = startWith;
    rmSync(remoteIn(scene.root), { recursive: true });

    // Act
    const end = await sut({ S: 5 }, 'T-001');

    // Assert
    expect(end).toContain('git');
    expect(scene.kinds().at(-1)).toBe('start');
  });

  const accept = (item: string): void =>
    scene.append({ kind: 'accept', path: scene.path, item, origin: 'cli' });
  const launched = () =>
    scene
      .journal()
      .flatMap((line) => (line.kind === 'launch' ? [line.item] : []));
  const toldToApprove = (item: string, shown: string): string =>
    `toy is waiting: ${item} has an estimate to approve: ${shown}; ${CAPPED}; ${NO_ERROR}\n  ends with: craftory accept ${item} then craftory start ${item}, or craftory skip or park ${item}`;

  it.each([{ named: undefined }, { named: 'T-001' }])(
    'Given estimates that are always approved and an item accepted before, When start is asked for $named, Then nothing is launched until the item is accepted again',
    async ({ named }) => {
      // Arrange
      const sut = startWith;
      const settings = { S: 5, approval: 'always' } as const;
      const before = scene.kinds().length;

      // Act
      const end = await sut(settings, named);
      const kinds = scene.kinds().slice(before);
      accept('T-001');
      await sut(settings, named);

      // Assert
      expect(end).toBe('ended');
      expect(kinds).toEqual(['start', 'backlog', 'estimate', 'state']);
      expect(scene.printed()).toContain(
        toldToApprove('T-001', 'estimate 5 tokens (default of size S)'),
      );
      expect(figures()).toEqual([5]);
      expect(scene.launchesOf('T-001')).toHaveLength(1);
    },
  );

  it('Given a project that accepts every item and estimates that are always approved, When start is asked twice, Then nothing is launched until an item is accepted, and that one alone is', async () => {
    // Arrange
    const sut = start;
    const backlog = sized({ 'T-008': 'S', 'T-009': 'S' });
    publish(join(scene.root, 'author'), 'BACKLOG.md', backlog);
    const estimates = { S: 5, approval: 'always' } as const;
    const project = {
      ...scene.run.project,
      estimates,
      autoAccept: 'always',
    } as const;
    const before = scene.kinds().length;

    // Act
    await toEnd(sut({ ...scene.run, project }));
    await toEnd(sut({ ...scene.run, project }));
    const kinds = scene.kinds().slice(before);
    accept('T-008');
    scene.answerAs('faithful');
    await toEnd(sut({ ...scene.run, project }));

    // Assert
    expect(kinds).toEqual(['start', 'backlog', 'estimate', 'state', 'start']);
    expect(scene.printed()).toContain(
      toldToApprove('T-008', 'estimate 5 tokens (default of size S)'),
    );
    expect(scene.printed()).toContainEqual(
      expect.stringContaining(
        'toy is waiting: T-009 has an estimate to approve',
      ),
    );
    expect(launched()).toEqual(['T-008']);
  });

  it.each([
    { given: 'one token under it', settings: { M: 9 }, items: ['T-002'] },
    { given: 'at it', settings: { M: 10 }, items: [] },
    { given: 'one token over it', settings: { M: 11 }, items: [] },
    { given: 'that is not there', settings: {}, items: [] },
  ])(
    'Given approvals from a threshold and an estimate $given, When the item is started, Then what is launched is $items',
    async ({ settings, items }) => {
      // Arrange
      const sut = startWith;

      // Act
      await sut({ ...settings, approval: 10 }, 'T-002');

      // Assert
      expect(launched()).toEqual(items);
    },
  );

  it('Given an item with no estimate to approve, When it is started twice, Then one line with no tokens is recorded, and an accept launches it', async () => {
    // Arrange
    const sut = startWith;
    const settings = { approval: 'always' } as const;

    // Act
    await sut(settings, 'T-003');
    await sut(settings, 'T-003');
    const recorded = estimates();
    accept('T-003');
    await sut(settings, 'T-003');

    // Assert
    expect(recorded).toEqual([
      {
        kind: 'estimate',
        path: scene.path,
        item: 'T-003',
        cap: CAP,
        at: expect.any(String),
      },
    ]);
    expect(scene.printed()).toContain(toldToApprove('T-003', NOT_SIZED));
    expect(launched()).toEqual(['T-003']);
  });

  it('Given an estimate to approve, When the default changes before the accept, then after it, Then only the first change makes a new line', async () => {
    // Arrange
    const sut = startWith;
    await sut({ S: 5, approval: 'always' });

    // Act
    await sut({ S: 6, approval: 'always' });
    accept('T-001');
    await sut({ S: 7, approval: 'always' });

    // Assert
    expect(figures()).toEqual([5, 6]);
    expect(launched()).toEqual(['T-001']);
  });

  it('Given an estimate to approve, When it is accepted while the CLI is checked, Then the item is launched', async () => {
    // Arrange
    const sut = startWith;
    const settings = { S: 5, approval: 'always' } as const;
    await sut(settings);
    scene.answerAs('faithful', '2.1.359');
    scene.meanwhile('stop', {
      kind: 'accept',
      path: scene.path,
      item: 'T-001',
      origin: 'cli',
    });

    // Act
    await sut(settings);

    // Assert
    expect(scene.launchesOf('T-001')).toHaveLength(1);
  });

  it('Given an estimate to approve that changed once, When the item is started again with the same default, Then no other line is recorded', async () => {
    // Arrange
    const sut = startWith;
    await sut({ S: 5, approval: 'always' });
    await sut({ S: 6, approval: 'always' });

    // Act
    await sut({ S: 6, approval: 'always' });

    // Assert
    expect(figures()).toEqual([5, 6]);
  });

  it('Given an estimate to approve, When the item is launched with none, Then a line with no tokens replaces it', async () => {
    // Arrange
    const sut = startWith;
    await sut({ S: 5, approval: 'always' });

    // Act
    await sut({});

    // Assert
    expect(figures()).toEqual([5, undefined]);
    expect(launched()).toEqual(['T-001']);
  });

  it('Given an estimate to approve, When the policy moves to never, Then the next start launches the item', async () => {
    // Arrange
    const sut = startWith;
    await sut({ S: 5, approval: 'always' });

    // Act
    await sut({ S: 5, approval: 'never' });

    // Assert
    expect(figures()).toEqual([5]);
    expect(launched()).toEqual(['T-001']);
  });

  it('Given an estimate to approve, When another item under the threshold is started, Then that one is launched', async () => {
    // Arrange
    const sut = startWith;
    const settings = { S: 50, M: 5, approval: 10 };
    await sut(settings);

    // Act
    await sut(settings, 'T-002');

    // Assert
    expect(launched()).toEqual(['T-002']);
  });

  // The line lands at the first read of that setting that follows the backlog line of this start.
  const startedWhileRead = (
    read: 'estimates' | 'caps',
    line: Transition,
  ): Promise<string> => {
    const settings = { ...scene.run.project, estimates: { S: 5 } };
    const project = {
      ...settings,
      get [read]() {
        if (scene.kinds().at(-1) === 'backlog') scene.append(line);
        return settings[read];
      },
    };
    return toEnd(start({ ...scene.run, project }));
  };

  it.each([{ read: 'estimates' }, { read: 'caps' }] as const)(
    'Given another start that begins while the $read are read for the launch, When an item is started, Then this start gives way, and records and launches nothing',
    async ({ read }) => {
      // Arrange
      const sut = startedWhileRead;

      // Act
      const end = await sut(read, {
        kind: 'start',
        path: scene.path,
        origin: 'cli',
      });

      // Assert
      expect(end).toBe('a newer craftory start took over toy');
      expect(estimates()).toEqual([]);
      expect(launched()).toEqual([]);
    },
  );

  it('Given an approved estimate and another start that begins while the spend is read, When the item is started, Then this start gives way and launches nothing', async () => {
    // Arrange
    const sut = startedWhileRead;
    estimated('T-001', 5);
    accept('T-001');

    // Act
    const end = await sut('caps', {
      kind: 'start',
      path: scene.path,
      origin: 'cli',
    });

    // Assert
    expect(end).toBe('a newer craftory start took over toy');
    expect(launched()).toEqual([]);
  });

  it.each(ORDERS)(
    'Given a $kind given while the estimates are read for the launch, When an item is started, Then it is not launched and the order is named',
    async ({ next: _, ...order }) => {
      // Arrange
      const sut = startedWhileRead;

      // Act
      const end = await sut('estimates', {
        ...order,
        path: scene.path,
        origin: 'cli',
      });

      // Assert
      expect(end).toBe(
        `craftory ${order.kind} came before the launch of T-001: craftory start goes on`,
      );
      expect(launched()).toEqual([]);
    },
  );

  it.each(ORDERS)(
    'Given a start that a $kind ended before the launch, When craftory start is given again, Then it launches $next',
    async ({ next, ...order }) => {
      // Arrange
      const sut = start;
      await startedWhileRead('estimates', {
        ...order,
        path: scene.path,
        origin: 'cli',
      });

      // Act
      await toEnd(sut(scene.run));

      // Assert
      expect(launched()).toEqual([next]);
    },
  );

  it.each(ORDERS)(
    'Given an approved estimate and a $kind given while the spend is read, When the item is started, Then it is not launched and the order is named',
    async ({ next: _, ...order }) => {
      // Arrange
      const sut = startedWhileRead;
      estimated('T-001', 5);
      accept('T-001');

      // Act
      const end = await sut('caps', {
        ...order,
        path: scene.path,
        origin: 'cli',
      });

      // Assert
      expect(end).toBe(
        `craftory ${order.kind} came before the launch of T-001: craftory start goes on`,
      );
      expect(launched()).toEqual([]);
    },
  );

  it.each([
    { given: 'a park of another item', kind: 'park', item: 'T-002' },
    { given: 'a skip of another item', kind: 'skip', item: 'T-002' },
    { given: 'an accept of that item', kind: 'accept', item: 'T-001' },
    {
      given: 'a park in another project',
      kind: 'park',
      item: 'T-001',
      path: '/elsewhere',
    },
    {
      given: 'a pause in another project',
      kind: 'pause',
      path: '/elsewhere',
    },
  ] as const)(
    'Given $given while the estimates are read for the launch, When an item is started, Then it is launched',
    async ({ given: _, ...order }) => {
      // Arrange
      const sut = startedWhileRead;

      // Act
      await sut('estimates', { path: scene.path, ...order, origin: 'cli' });

      // Assert
      expect(launched()).toEqual(['T-001']);
    },
  );

  it('Given an item parked then accepted again while another one builds, When its turn comes, Then it is launched', async () => {
    // Arrange
    const sut = startWith;
    const order = { path: scene.path, item: 'T-003', origin: 'cli' } as const;
    scene.answerAs('faithful');
    vi.mocked(console.log).mockImplementation((line) => {
      if (!String(line).startsWith('T-001: estimate')) return;
      scene.append({ kind: 'park', ...order });
      scene.append({ kind: 'accept', ...order });
    });

    // Act
    await sut({ S: 5 });

    // Assert
    expect(launched().slice(0, 2)).toEqual(['T-001', 'T-003']);
  });

  it('Given an events file that is broken and no finished item, When an item is started, Then its default is recorded', async () => {
    // Arrange
    const sut = startWith;
    writeFileSync(join(scene.home, 'events'), 'broken\n');

    // Act
    await sut({ S: 5 }, 'T-001');

    // Assert
    expect(figures()).toEqual([5]);
  });

  it('Given an item whose estimate needs no approval, When it is done, Then the next one waits for the approval of its own', async () => {
    // Arrange
    const sut = startWith;
    scene.answerAs('faithful');

    // Act
    const end = await sut({ S: 5, approval: 10 });

    // Assert
    expect(end).toBe('ended');
    expect(launched()).toEqual(['T-001']);
    expect(estimates().map(({ item }) => item)).toEqual(['T-001', 'T-003']);
  });

  it('Given a project that goes on after a block, When the item after the blocked one has an estimate to approve, Then the project waits and start throws that the first one is blocked', async () => {
    // Arrange
    const sut = start;
    const estimates = { S: 5, M: 20, approval: 10 };
    const project = {
      ...scene.run.project,
      estimates,
      onBlocked: 'next',
    } as const;

    // Act
    const end = await toEnd(sut({ ...scene.run, project }));

    // Assert
    expect(end).toContain('T-001 is blocked');
    expect(launched()).toEqual(['T-001']);
    expect(scene.printed().at(-1)).toContain('toy is waiting: T-002');
  });

  it('Given a size published while an item builds, When the next item of the loop comes, Then its estimate follows that size', async () => {
    // Arrange
    const sut = startWith;
    const author = join(scene.root, 'author');
    const sizes = sized({ ...SIZES, 'T-003': 'L' });
    scene.answerAs('faithful');
    vi.mocked(console.log).mockImplementation((line) => {
      if (String(line).startsWith('T-001: estimate'))
        publish(author, 'BACKLOG.md', sizes);
    });

    // Act
    await sut({ S: 5, L: 9, approval: 9 });

    // Assert
    expect(estimates()).toMatchObject([
      { item: 'T-001', tokens: 5 },
      { item: 'T-003', tokens: 9 },
    ]);
  });

  it.each<Cut>([
    { when: 'before', line: 3, kind: 'estimate' },
    { when: 'after', line: 3, kind: 'estimate' },
    { when: 'before', line: 4, kind: 'state' },
    { when: 'after', line: 4, kind: 'state' },
  ])(
    'Given craftory killed $when the line $kind of an estimate to approve, When it is started again, Then the estimate and the state are each recorded once, and nothing is launched',
    async (cut) => {
      // Arrange
      const sut = startWith;
      const settings = { S: 5, approval: 'always' } as const;
      cutAt(cut);
      const killed = await sut(settings);
      cutAt(undefined);

      // Act
      const end = await sut(settings);

      // Assert
      const recorded = scene
        .kinds()
        .filter((kind) => !['accept', 'start', 'backlog'].includes(kind));
      expect(killed).toBe(`killed ${cut.when} ${cut.kind}`);
      expect(end).toBe('ended');
      expect(recorded).toEqual(['estimate', 'state']);
    },
  );

  it('Given a run launched with no estimate, When estimates are always approved from then on, Then it goes on to its end and none is asked for it', async () => {
    // Arrange
    const sut = startWith;
    const { path } = scene;
    cutAt({ when: 'after', line: 4, kind: 'session' });
    await toEnd(start({ ...scene.run, item: 'T-003' }));
    cutAt(undefined);

    // Act
    await sut({ approval: 'always' });

    // Assert
    const ofItem = estimates().filter(({ item }) => item === 'T-003');
    expect(ofItem).toEqual([]);
    expect(scene.journal()).toContainEqual(
      expect.objectContaining({ kind: 'blocked', path, item: 'T-003' }),
    );
    expect(launched()).toEqual(['T-003']);
  });

  it('Given an item launched with no estimate, then discarded, When estimates are always approved from then on, Then it is built again and none is asked for it', async () => {
    // Arrange
    const sut = startWith;
    const { path } = scene;
    await sut({}, 'T-003');
    const launch = scene.journal().find((line) => line.kind === 'launch');
    const stateDir = launch?.stateDir ?? '';
    const item = 'T-003';
    scene.append({ kind: 'discard', path, item, stateDir, origin: 'cli' });

    // Act
    await sut({ approval: 'always' });

    // Assert
    const ofItem = estimates().filter((line) => line.item === item);
    expect(ofItem).toEqual([]);
    expect(launched()).toEqual([item, item]);
  });
});

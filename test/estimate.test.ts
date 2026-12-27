import { rmSync } from 'node:fs';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { EstimateSettings } from '../src/estimate-settings.ts';
import type * as Journal from '../src/journal.ts';
import { start } from '../src/start.ts';
import { remoteIn } from './git.ts';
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
const BACKLOG = [
  ...Object.entries(SIZES).map(
    ([id, size]) => `- [ ] **${id}** Item\n  - size: ${size}\n`,
  ),
  '- [ ] **T-003** Item\n',
].join('');
const CAP = 20_000_000;
const CAPPED = `cap ${CAP} tokens`;
const NO_ERROR = 'no past error yet';
const NOT_SIZED = 'no estimate: its size in the backlog is not S, M or L';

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
    expect(scene.kinds().slice(before, before + 3)).toEqual([
      'start',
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
    { when: 'before', line: 2, kind: 'estimate' },
    { when: 'after', line: 2, kind: 'estimate' },
    { when: 'before', line: 3, kind: 'launch' },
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

  it.each([
    { changed: 'default', settings: { S: 6 }, cap: CAP, figures: [5, 6] },
    { changed: 'cap', settings: { S: 5 }, cap: 21, figures: [5, 5] },
  ])(
    'Given an estimate recorded and never launched, When the $changed changed and the item is started, Then a new line holds it',
    async ({ settings, cap, figures: expected }) => {
      // Arrange
      const sut = start;
      cutAt({ when: 'after', line: 2, kind: 'estimate' });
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
});

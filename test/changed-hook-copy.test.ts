import {
  appendFileSync,
  chmodSync,
  copyFileSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { basename, join } from 'node:path';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type * as Journal from '../src/journal.ts';
import { cutRun } from '../src/pause.ts';
import { orderRetry } from '../src/retry.ts';
import { start } from '../src/start.ts';
import { calls } from './claude.ts';
import { itemOrder } from './orders.ts';
import {
  type Cut,
  cutAt,
  nextPolls,
  openScene,
  PULL_REQUEST,
  type Scene,
  toEnd,
} from './scene.ts';
import { endTurn, writeStatus } from './session.ts';

vi.mock('../src/journal.ts', async (original) => {
  const { withCuts } = await import('./scene.ts');
  return withCuts(await original<typeof Journal>());
});

const FIRST_ID = 'aaaaaaa1-5d0c-4b7e-9f43-0c7a3f1f5b11';
const GUARD = 'src/guard.ts';
const GUARD_SOURCE = join(import.meta.dirname, '..', GUARD);
const WRITABLE = 0o644;
const UNREADABLE = 0o000;
const MAX_POLLS = 20;
const ITEM_CHANGED = 'the hook copy of toy-T-001-1 changed';
const CLEANUP_CHANGED = 'the hook copy of toy-cleanup-T-001-2 changed';
const HALTED = `T-001 is halted: ${ITEM_CHANGED}`;

describe('a hook copy that changed', () => {
  let scene: Scene;

  afterEach(() => {
    scene.close();
  });

  const openings = () =>
    scene
      .journal()
      .filter((line) => line.kind === 'launch' || line.kind === 'cleanup');

  const guardFile = (): string =>
    join(
      scene.home,
      'hooks',
      basename(openings().at(-1)?.stateDir ?? ''),
      GUARD,
    );

  const changeCopy = (): void => {
    chmodSync(guardFile(), WRITABLE);
    appendFileSync(guardFile(), ' ');
  };

  const kindsAfter = (count: number) => scene.kinds().slice(count);

  const resumes = () =>
    calls(scene.root).filter(({ args }) => args[1] === '--resume');

  const order = (mode: 'continue' | 'fresh', item = 'T-001'): Promise<void> =>
    orderRetry(
      {
        claude: scene.run.claude,
        home: scene.home,
        confirm: async () => undefined,
      },
      scene.run.project,
      { item, message: undefined, cap: undefined, mode },
    );

  const firstLaunch = () => calls(scene.root)[0]?.args ?? [];

  // A promise returned as it is would be awaited with the set-up.
  type Working = { readonly end: Promise<string> };

  // The session of T-001 works, and one turn of it has ended.
  const openWorking = async (): Promise<Working> => {
    scene = openScene('working');
    const end = toEnd(start(scene.run));
    await nextPolls(1);
    endTurn(firstLaunch(), FIRST_ID);
    return { end };
  };

  // craftory is dead while the session of T-001 works.
  const openKilled = async (): Promise<void> => {
    scene = openScene('working');
    cutAt({ when: 'after', line: 4, kind: 'session' });
    await toEnd(start(scene.run));
    cutAt(undefined);
    endTurn(firstLaunch(), FIRST_ID);
  };

  // The cleanup of T-001 works, after a merge or for a discard.
  const openCleaning = async (cause: 'merge' | 'discard'): Promise<Working> => {
    scene = openScene(cause === 'merge' ? 'lost' : 'blocked');
    if (cause === 'discard') {
      await toEnd(start(scene.run));
      scene.answerAs('lost');
      await order('fresh');
    }
    const end = toEnd(start(scene.run));
    for (let poll = 0; poll < MAX_POLLS && openings().length < 2; poll += 1)
      await nextPolls(1);
    await nextPolls(1);
    return { end };
  };

  // What `craftory pause --now` does.
  const pauseNow = (): Promise<void> => {
    scene.append({ kind: 'pause', path: scene.path, origin: 'cli' });
    return cutRun(scene.run.claude, scene.home, scene.run.project);
  };

  it('Given an item that builds, When its copy changes, Then at the next poll the project is halted and the session is stopped', async () => {
    // Arrange
    const { end } = await openWorking();
    const before = scene.kinds().length;

    // Act
    changeCopy();
    await nextPolls(1);

    // Assert
    const { path } = scene;
    const at = expect.any(String);
    expect(scene.journal().slice(before, before + 3)).toEqual([
      { kind: 'halted', path, item: 'T-001', reason: ITEM_CHANGED, at },
      { kind: 'stop', path, shortId: 'aaaaaaa1', cause: 'halt', at },
      { kind: 'settled', path, stateDir: openings()[0]?.stateDir, at },
    ]);
    expect(await end).toBe(HALTED);
    expect(scene.printed()).toContain(
      `toy is halted: T-001: ${ITEM_CHANGED}\n  ends with: craftory retry, accept, skip or park <item>`,
    );
    expect(openings()).toHaveLength(1);
  });

  it.each([
    { how: 'is gone', change: () => rmSync(guardFile()) },
    {
      how: 'can no longer be read',
      change: () => chmodSync(guardFile(), UNREADABLE),
    },
    {
      how: 'holds one more file',
      change: () => writeFileSync(`${guardFile()}.js`, ''),
    },
  ])(
    'Given an item that builds, When its copy $how, Then the project is halted',
    async ({ change }) => {
      // Arrange
      const { end } = await openWorking();

      // Act
      change();

      // Assert
      expect(await end).toBe(HALTED);
    },
  );

  it.each([
    {
      given: 'a launch line with no hash and a copy that changed',
      change: () => {
        const journal = join(scene.home, 'journal');
        const lines = readFileSync(journal, 'utf8');
        writeFileSync(journal, lines.replaceAll(/,"hooks":"[0-9a-f]+"/g, ''));
        changeCopy();
      },
    },
    {
      given: 'a copy whose mode only changed',
      change: () => chmodSync(guardFile(), WRITABLE),
    },
  ])(
    'Given $given, When start polls, Then the session goes on to its end',
    async ({ change }) => {
      // Arrange
      const { end } = await openWorking();

      // Act
      change();
      await nextPolls(2);
      const whileItWorks = scene.kinds().at(-1);
      writeStatus(firstLaunch(), `FINISHED ${PULL_REQUEST}\n`);

      // Assert
      expect(whileItWorks).toBe('session');
      expect(await end).toBe('ended');
      expect(scene.kinds()).not.toContain('halted');
    },
  );

  it('Given a copy that changed, When a status comes in the same second, Then the project is halted and the status is not used', async () => {
    // Arrange
    const { end } = await openWorking();

    // Act
    changeCopy();
    writeStatus(firstLaunch(), `FINISHED ${PULL_REQUEST}\n`);

    // Assert
    expect(await end).toBe(HALTED);
    expect(scene.kinds()).not.toContain('status');
    expect(scene.kinds()).not.toContain('done');
  });

  it.each([
    {
      cause: 'merge',
      told: `T-001 is halted: ${CLEANUP_CHANGED}`,
      recorded: ['cuts'],
    },
    // This start did not build the item: it tells the state, then ends.
    { cause: 'discard', told: 'ended', recorded: [] },
  ] as const)(
    'Given a cleanup that works for a $cause, When its copy changes, Then the project is halted, the cleanup is stopped and nothing else is launched',
    async ({ cause, told, recorded }) => {
      // Arrange
      const { end } = await openCleaning(cause);
      const before = scene.kinds().length;

      // Act
      changeCopy();
      const ended = await end;

      // Assert
      expect(ended).toBe(told);
      expect(kindsAfter(before)).toEqual([
        'halted',
        'stop',
        'settled',
        ...recorded,
        'state',
      ]);
      expect(scene.printed()).toContainEqual(
        expect.stringContaining(`toy is halted: T-001: ${CLEANUP_CHANGED}`),
      );
    },
  );

  it('Given a cleanup whose copy changed, When its status comes in the same second, Then the project is halted and the status is not used', async () => {
    // Arrange
    const { end } = await openCleaning('merge');
    const before = scene.kinds().length;

    // Act
    changeCopy();
    writeStatus(scene.cleanups()[0] ?? [], 'FINISHED\n');
    const result = await end;

    // Assert
    expect(result).toBe(`T-001 is halted: ${CLEANUP_CHANGED}`);
    expect(kindsAfter(before)).toEqual([
      'halted',
      'stop',
      'settled',
      'cuts',
      'state',
    ]);
  });

  it.each([
    { given: 'the session works', leave: () => undefined },
    {
      given: 'the session ended with a status',
      leave: () => writeStatus(firstLaunch(), `FINISHED ${PULL_REQUEST}\n`),
    },
  ])(
    'Given a copy that changed while craftory was dead and $given, When it is started again, Then the project is halted and no session is resumed',
    async ({ leave }) => {
      // Arrange
      const sut = start;
      await openKilled();
      leave();
      changeCopy();

      // Act
      const end = await toEnd(sut(scene.run));

      // Assert
      expect(end).toBe('ended');
      expect(kindsAfter(7)).toEqual([
        'start',
        'halted',
        'stop',
        'settled',
        'state',
      ]);
      expect(resumes()).toEqual([]);
    },
  );

  it.each<Cut>([
    { when: 'before', line: 1, kind: 'halted' },
    { when: 'after', line: 1, kind: 'halted' },
    { when: 'before', line: 2, kind: 'stop' },
    { when: 'after', line: 2, kind: 'stop' },
    { when: 'before', line: 3, kind: 'settled' },
    { when: 'after', line: 3, kind: 'settled' },
  ])(
    'Given craftory killed $when the line $kind of a halt, When it is started again, Then the run is halted once and settled once',
    async (cut) => {
      // Arrange
      const sut = start;
      const { end } = await openWorking();
      cutAt(cut);
      changeCopy();
      const killed = await end;
      cutAt(undefined);

      // Act
      const again = await toEnd(sut(scene.run));

      // Assert
      const kinds = scene.kinds();
      expect(killed).toBe(`killed ${cut.when} ${cut.kind}`);
      expect(again).toBe('ended');
      expect(kinds.filter((kind) => kind === 'halted')).toHaveLength(1);
      expect(kinds.filter((kind) => kind === 'settled')).toHaveLength(1);
      expect(kinds.at(-1)).toBe('state');
      expect(openings()).toHaveLength(1);
    },
  );

  it('Given craftory killed after the line of a halt, When the copy is put back and it is started again, Then the session is stopped, not adopted', async () => {
    // Arrange
    const sut = start;
    const { end } = await openWorking();
    cutAt({ when: 'after', line: 1, kind: 'halted' });
    changeCopy();
    await end;
    cutAt(undefined);
    copyFileSync(GUARD_SOURCE, guardFile());
    const before = scene.kinds().length;

    // Act
    const again = await toEnd(sut(scene.run));

    // Assert
    expect(again).toBe('ended');
    expect(kindsAfter(before)).toEqual(['start', 'stop', 'settled', 'state']);
  });

  it('Given a retry of a blocked item, When its copy changes before the resume, Then no session is resumed and the project is halted', async () => {
    // Arrange
    const sut = start;
    scene = openScene('blocked');
    await toEnd(sut(scene.run));
    await order('continue');
    changeCopy();

    // Act
    const end = await toEnd(sut(scene.run));

    // Assert
    expect(end).toBe('ended');
    expect(resumes()).toEqual([]);
    expect(scene.kinds().slice(-4)).toEqual([
      'halted',
      'stop',
      'settled',
      'state',
    ]);
  });

  type Order = 'continue' | 'fresh' | 'accept' | 'park' | 'skip';

  // What the owner types, then the start that follows.
  const obey = async (given: Order): Promise<string> => {
    if (given === 'continue' || given === 'fresh') await order(given);
    else
      scene.append({
        kind: given,
        path: scene.path,
        item: 'T-001',
        origin: 'cli',
      });
    return toEnd(start(scene.run));
  };

  const steps = (): readonly string[] =>
    openings().map(({ kind, item }) => `${kind} ${item}`);

  const haltItem = async (): Promise<void> => {
    const { end } = await openWorking();
    changeCopy();
    await end;
  };

  const haltCleaning = async (cause: 'merge' | 'discard'): Promise<void> => {
    const { end } = await openCleaning(cause);
    changeCopy();
    await end;
    scene.answerAs('faithful');
  };

  // The run of T-001 elects T-003.
  const AGAIN = [
    'cleanup T-001',
    'launch T-001',
    'launch T-003',
    'launch T-002',
  ];
  const REST = ['launch T-002', 'launch T-003'];
  const OPEN =
    'the run of T-001 is still open: craftory retry T-001 continues it';
  const NOT_REMOVED =
    'what the run of T-001 left is not removed: craftory retry T-001 discards it again';

  it.each<{ given: Order; end: string; next: readonly string[] }>([
    {
      given: 'fresh',
      end: 'ended',
      next: AGAIN,
    },
    { given: 'accept', end: OPEN, next: [] },
    { given: 'skip', end: 'ended', next: REST },
    { given: 'park', end: 'ended', next: REST },
  ])(
    'Given an item halted while it was built, When the owner orders $given, Then start ends with "$end" after $next',
    async ({ given, end, next }) => {
      // Arrange
      const sut = obey;
      await haltItem();

      // Act
      const ended = await sut(given);

      // Assert
      expect(ended).toBe(end);
      expect(steps()).toEqual(['launch T-001', ...next]);
    },
  );

  it.each<{ given: Order; end: string; next: readonly string[] }>([
    { given: 'accept', end: 'ended', next: AGAIN },
    { given: 'skip', end: 'ended', next: ['cleanup T-001', ...REST] },
    { given: 'park', end: 'ended', next: ['cleanup T-001', ...REST] },
  ])(
    'Given an item halted in the cleanup after its merge, When the owner orders $given, Then start ends with "$end" after $next',
    async ({ given, end, next }) => {
      // Arrange
      const sut = obey;
      await haltCleaning('merge');

      // Act
      const ended = await sut(given);

      // Assert
      expect(ended).toBe(end);
      expect(steps()).toEqual(['launch T-001', 'cleanup T-001', ...next]);
    },
  );

  it.each<{ given: Order; end: string; next: readonly string[] }>([
    { given: 'continue', end: 'ended', next: AGAIN },
    { given: 'fresh', end: 'ended', next: AGAIN },
    { given: 'accept', end: NOT_REMOVED, next: [] },
    { given: 'skip', end: 'ended', next: REST },
    { given: 'park', end: 'ended', next: REST },
  ])(
    'Given an item halted in the cleanup of its discard, When the owner orders $given, Then start ends with "$end" after $next',
    async ({ given, end, next }) => {
      // Arrange
      const sut = obey;
      await haltCleaning('discard');

      // Act
      const ended = await sut(given);

      // Assert
      expect(ended).toBe(end);
      expect(steps()).toEqual(['launch T-001', 'cleanup T-001', ...next]);
    },
  );

  const DONE = 'T-001 is done: craftory skip T-001 ends its halt';

  it.each<{
    halted: string;
    halt: () => Promise<void>;
    mode: 'continue' | 'fresh';
    message: string;
  }>([
    {
      halted: 'while it was built',
      halt: haltItem,
      mode: 'continue',
      message: `${ITEM_CHANGED}: craftory retry --fresh T-001 discards its run`,
    },
    {
      halted: 'in the cleanup after its merge',
      halt: () => haltCleaning('merge'),
      mode: 'continue',
      message: DONE,
    },
    {
      halted: 'in the cleanup after its merge',
      halt: () => haltCleaning('merge'),
      mode: 'fresh',
      message: DONE,
    },
  ])(
    'Given an item halted $halted, When a $mode retry is ordered, Then it is refused before its line',
    async ({ halt, mode, message }) => {
      // Arrange
      const sut = order;
      await halt();
      const journaled = scene.journal();

      // Act / Assert
      await expect(sut(mode)).rejects.toThrow(new Error(message));
      expect(scene.journal()).toEqual(journaled);
    },
  );

  it.each(['skip', 'park', 'accept'] as const)(
    'Given an item halted in the cleanup after its merge, When the owner orders %s and the next cleanup is halted too, Then a retry is still refused and the state names skip alone',
    async (given) => {
      // Arrange
      const sut = order;
      await haltCleaning('merge');
      scene.answerAs('lost');
      const end = obey(given);
      for (let poll = 0; poll < MAX_POLLS && openings().length < 3; poll += 1)
        await nextPolls(1);
      changeCopy();
      await end;
      const journaled = scene.journal();

      // Act / Assert
      await expect(sut('continue')).rejects.toThrow(new Error(DONE));
      await expect(sut('fresh')).rejects.toThrow(new Error(DONE));
      expect(scene.journal()).toEqual(journaled);
      expect(scene.printed()).toContain(
        'toy is halted: T-001: the hook copy of toy-cleanup-T-001-3 changed\n  ends with: craftory skip T-001',
      );
    },
  );

  // The openings that came before each telling of what a run left.
  const watchTellings = (
    name = 'toy-T-001-1',
  ): readonly (readonly string[])[] => {
    const tellings: (readonly string[])[] = [];
    vi.mocked(console.log).mockImplementation((line) => {
      if (
        line === `what ${name} left is not removed: no run id in its transcript`
      )
        tellings.push(steps());
    });
    return tellings;
  };

  const haltBeforeAnyEvent = async (): Promise<void> => {
    scene = openScene('working');
    const end = toEnd(start(scene.run));
    await nextPolls(1);
    changeCopy();
    await end;
  };

  it.each<{ given: string; orders: readonly ('accept' | 'park')[] }>([
    { given: 'nothing more', orders: [] },
    { given: 'an accept', orders: ['accept'] },
    { given: 'a park, then an accept', orders: ['park', 'accept'] },
  ])(
    'Given an item halted before its session recorded an event, When a fresh retry and $given are ordered, Then what is left is told once before the item is launched again with no cleanup',
    async ({ orders }) => {
      // Arrange
      const sut = start;
      await haltBeforeAnyEvent();
      await order('fresh');
      for (const kind of orders)
        scene.append(itemOrder(kind, scene.path, 'T-001'));
      const tellings = watchTellings();

      // Act
      const ended = await toEnd(sut(scene.run));

      // Assert
      expect(ended).toBe('ended');
      expect(tellings).toEqual([['launch T-001']]);
      expect(steps()).toEqual([
        'launch T-001',
        'launch T-001',
        'launch T-003',
        'launch T-002',
      ]);
    },
  );

  it('Given a discard with no run id, When another item is launched first, Then what is left is told once, right before the discarded item is launched again', async () => {
    // Arrange
    const sut = start;
    await haltBeforeAnyEvent();
    await order('fresh');
    const tellings = watchTellings();

    // Act
    const ended = await toEnd(sut({ ...scene.run, item: 'T-002' }));

    // Assert
    expect(ended).toBe('ended');
    expect(tellings).toEqual([['launch T-001', 'launch T-002']]);
    expect(steps().slice(0, 3)).toEqual([
      'launch T-001',
      'launch T-002',
      'launch T-001',
    ]);
  });

  // T-002 is blocked, then T-001 is, and nothing of the session of T-001 is recorded.
  const blockBoth = async (): Promise<void> => {
    scene = openScene('blocked', 'CLOSED');
    await toEnd(start({ ...scene.run, item: 'T-002' }));
    const events = join(scene.home, 'events');
    const recorded = readFileSync(events, 'utf8');
    scene.answerAs('refused');
    await toEnd(start({ ...scene.run, item: 'T-001' }));
    writeFileSync(events, recorded);
    scene.answerAs('faithful');
    scene.decide('MERGED');
  };

  it('Given a discard with no run id, When another item is retried after it, Then what is left is told once before the discarded item is launched again', async () => {
    // Arrange
    const sut = start;
    await blockBoth();
    await order('fresh');
    await order('continue', 'T-002');
    const tellings = watchTellings('toy-T-001-2');

    // Act
    const ended = await toEnd(sut(scene.run));

    // Assert
    expect(ended).toBe('ended');
    expect(resumes()).toHaveLength(1);
    expect(tellings).toEqual([['launch T-002', 'launch T-001']]);
    expect(steps().slice(0, 3)).toEqual([
      'launch T-002',
      'launch T-001',
      'launch T-001',
    ]);
  });

  it('Given an item whose copy changed while craftory was dead, When the project is paused now, Then it is halted, not blocked', async () => {
    // Arrange
    const sut = pauseNow;
    await openKilled();
    changeCopy();
    const before = scene.kinds().length;

    // Act
    await sut();

    // Assert
    expect(kindsAfter(before)).toEqual(['pause', 'stop', 'halted', 'settled']);
    expect(scene.journal()).toContainEqual({
      kind: 'halted',
      path: scene.path,
      item: 'T-001',
      reason: ITEM_CHANGED,
      at: expect.any(String),
    });
  });

  it('Given a cleanup whose copy changed, When the project is paused now, Then it is halted', async () => {
    // Arrange
    const sut = pauseNow;
    const { end } = await openCleaning('merge');
    changeCopy();

    // Act
    await sut();
    await end;

    // Assert
    expect(scene.journal()).toContainEqual(
      expect.objectContaining({ kind: 'halted', reason: CLEANUP_CHANGED }),
    );
  });

  it('Given a pause killed after it stopped a cleanup whose copy changed, When start comes again, Then the project is halted and no cleanup is launched', async () => {
    // Arrange
    const sut = start;
    const { end } = await openCleaning('merge');
    changeCopy();
    cutAt({ when: 'after', line: 1, kind: 'stop' });
    await expect(pauseNow()).rejects.toThrow('killed after stop');
    cutAt(undefined);
    await end;

    // Act
    await toEnd(sut(scene.run));

    // Assert
    expect(scene.kinds().filter((kind) => kind === 'halted')).toHaveLength(1);
    expect(scene.kinds().slice(-4)).toEqual([
      'halted',
      'stop',
      'settled',
      'state',
    ]);
    expect(openings()).toHaveLength(2);
  });
});

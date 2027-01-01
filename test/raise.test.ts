import { rmSync, writeFileSync } from 'node:fs';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { capsFrom } from '../src/caps.ts';
import { orderRetry, type RetryOrder } from '../src/retry.ts';
import { type Start, start } from '../src/start.ts';
import { calls } from './claude.ts';
import {
  nextPolls,
  openScene,
  type Scene,
  sessionIdOf,
  toEnd,
} from './scene.ts';
import { writeStatus } from './session.ts';
import { recordSpend, recordTranscript } from './spend.ts';

const NAME = 'toy-T-001-1';
const FIRST_ID = sessionIdOf(1);
const CAPS = { item: 10, system: 1_000_000 };
const RAISED = 1_000_000;
const SPENT =
  'T-001 spent 20 of 10 tokens: craftory retry --cap <tokens> T-001 raises its cap';
const RAISE = 'raise the cap of T-001 from 10 to 1000000 tokens';
const LOST =
  'the session of T-001 is no longer listed: craftory retry --fresh --cap 1000000 T-001 discards its run';
const DISCARD = `discard ${NAME} and build T-001 again`;

describe('the raise of a cap', () => {
  let scene: Scene;
  let run: Start;
  let transcript: string;
  const confirm = vi.fn<(change: string) => Promise<void>>();

  beforeEach(async () => {
    confirm.mockReset();
    scene = openScene('working');
    run = { ...scene.run, project: { ...scene.run.project, caps: CAPS } };
    transcript = recordSpend(scene.home, FIRST_ID, 20);
  });

  afterEach(() => {
    scene.close();
  });

  const capItem = async (): Promise<void> => {
    await toEnd(start(run));
  };
  const retry = (given: Partial<RetryOrder> = {}, asked = run): Promise<void> =>
    orderRetry(
      { claude: run.claude, home: scene.home, confirm },
      asked.project,
      {
        item: 'T-001',
        message: undefined,
        mode: 'continue',
        cap: undefined,
        ...given,
      },
    );
  const startOn = (item?: string): Promise<string> =>
    toEnd(start({ ...run, item }));
  const order = (kind: 'accept' | 'park' | 'skip'): void =>
    scene.append({ kind, path: scene.path, item: 'T-001', origin: 'cli' });
  const launches = () =>
    calls(scene.root)
      .map(({ args }) => args)
      .filter(([command, option]) => command === '--bg' && option === '--name');
  const resumedIds = () =>
    calls(scene.root)
      .map(({ args }) => args)
      .filter(([, option]) => option === '--resume')
      .map(([, , id]) => id);
  const doneItems = () =>
    scene
      .journal()
      .flatMap((line) => (line.kind === 'done' ? [line.item] : []));

  it('Given a capped item, When its cap is raised and start comes, Then one yes is asked, the same session is resumed and the item is done', async () => {
    // Arrange
    const sut = retry;
    await capItem();

    // Act
    await sut({ cap: RAISED, message: 'go on' });
    await startOn();

    // Assert
    expect(confirm.mock.calls).toEqual([[RAISE]]);
    expect(scene.journal()).toContainEqual({
      kind: 'retry',
      path: scene.path,
      stateDir: expect.any(String),
      origin: 'cli',
      message: 'go on',
      cap: RAISED,
      at: expect.any(String),
    });
    expect(resumedIds()).toEqual([FIRST_ID]);
    expect(scene.launchesOf('T-001')).toHaveLength(1);
    expect(doneItems()).toContain('T-001');
  });

  it('Given a capped item, When its cap is raised by a fresh retry, Then one yes covers both changes and the new run is built under the new cap', async () => {
    // Arrange
    const sut = retry;
    await capItem();

    // Act
    await sut({ cap: RAISED, mode: 'fresh' });
    await startOn();

    // Assert
    expect(confirm.mock.calls).toEqual([[`${DISCARD} and ${RAISE}`]]);
    expect(resumedIds()).toEqual([]);
    expect(scene.launchesOf('T-001')).toHaveLength(2);
    expect(doneItems()).toContain('T-001');
  });

  it('Given a capped item, When the owner does not say yes to a raise, Then it throws and nothing is journaled', async () => {
    // Arrange
    const sut = retry;
    await capItem();
    const journaled = scene.journal();
    confirm.mockRejectedValueOnce(new Error('no yes'));

    // Act / Assert
    await expect(sut({ cap: RAISED })).rejects.toThrow('no yes');
    expect(scene.journal()).toEqual(journaled);
  });

  it('Given a line of the project journaled during the answer, When the owner says yes to a raise, Then it is refused', async () => {
    // Arrange
    const sut = retry;
    await capItem();
    confirm.mockImplementationOnce(async () => order('park'));

    // Act / Assert
    await expect(sut({ cap: RAISED })).rejects.toThrow(
      'nothing changed: the project went on before your yes, give the order again',
    );
    expect(scene.kinds()).not.toContain('retry');
  });

  it('Given a session that claude forgets during the answer, When the owner says yes to a raise, Then it is refused, and the fresh retry it names is accepted', async () => {
    // Arrange
    const sut = retry;
    await capItem();
    const journaled = scene.journal();
    confirm.mockImplementationOnce(async () => {
      scene.answerAs('forgotten');
    });

    // Act
    const refused = await toEnd(sut({ cap: RAISED }));
    const journaledSince = scene.journal();
    await sut({ cap: RAISED, mode: 'fresh' });

    // Assert
    expect(refused).toBe(LOST);
    expect(journaledSince).toEqual(journaled);
    expect(scene.kinds().at(-1)).toBe('discard');
  });

  it.each(['continue', 'fresh'] as const)(
    'Given a session that spends the new cap during the answer, When the owner says yes to a raise of mode %s, Then it is refused and nothing is journaled',
    async (mode) => {
      // Arrange
      const sut = retry;
      await capItem();
      const journaled = scene.journal();
      confirm.mockImplementationOnce(async () => {
        recordSpend(scene.home, FIRST_ID, RAISED);
      });

      // Act / Assert
      await expect(sut({ cap: RAISED, mode })).rejects.toThrow(
        new Error('1000000 is not a raise: T-001 spent 1000000 of 10 tokens'),
      );
      expect(scene.journal()).toEqual(journaled);
    },
  );

  it('Given a line of the project journaled while claude answers after the yes, When a raise is ordered, Then it is refused', async () => {
    // Arrange
    const sut = retry;
    await capItem();
    const { path } = scene;
    confirm.mockImplementationOnce(async () =>
      scene.meanwhile('agents', { kind: 'start', path, origin: 'cli' }),
    );

    // Act / Assert
    await expect(sut({ cap: RAISED })).rejects.toThrow(
      'nothing changed: the project went on before your yes, give the order again',
    );
    expect(scene.kinds()).not.toContain('retry');
  });

  it.each([
    {
      given: { cap: 10 },
      message: '10 is not a raise: T-001 spent 20 of 10 tokens',
    },
    {
      given: { cap: 20 },
      message: '20 is not a raise: T-001 spent 20 of 10 tokens',
    },
    { given: {}, message: SPENT },
    { given: { mode: 'fresh' as const }, message: SPENT },
  ])(
    'Given a capped item, When the retry $given is ordered, Then it is refused, nothing is asked and nothing is journaled',
    async ({ given, message }) => {
      // Arrange
      const sut = retry;
      await capItem();
      const journaled = scene.journal();

      // Act / Assert
      await expect(sut(given)).rejects.toThrow(new Error(message));
      expect(confirm).not.toHaveBeenCalled();
      expect(scene.journal()).toEqual(journaled);
    },
  );

  it.each([
    { before: 'nothing', setUp: () => undefined },
    { before: 'an accept', setUp: () => order('accept') },
    { before: 'a park', setUp: () => order('park') },
    {
      before: 'the loss of its transcript',
      setUp: () => rmSync(transcript),
    },
  ])(
    'Given a capped item and $before since, When start is asked for it, Then it is refused, and a raise then builds it',
    async ({ setUp }) => {
      // Arrange
      const sut = startOn;
      await capItem();
      setUp();

      // Act
      const refused = await sut('T-001');
      const launched = launches().length;
      await retry({ cap: RAISED });
      await sut();

      // Assert
      expect(refused).toBe(SPENT);
      expect(launched).toBe(1);
      expect(resumedIds()).toEqual([FIRST_ID]);
      expect(doneItems()).toContain('T-001');
    },
  );

  it.each([
    { before: 'nothing', setUp: () => undefined, end: 'ended' },
    {
      before: 'a pause',
      setUp: () =>
        scene.append({ kind: 'pause', path: scene.path, origin: 'cli' }),
      end: 'ended',
    },
    { before: 'an accept', setUp: () => order('accept'), end: SPENT },
  ])(
    'Given a capped item and $before since, When start is given no item, Then nothing is launched or resumed',
    async ({ setUp, end }) => {
      // Arrange
      const sut = startOn;
      await capItem();
      setUp();

      // Act
      const result = await sut();

      // Assert
      expect(result).toBe(end);
      expect(launches()).toHaveLength(1);
      expect(resumedIds()).toEqual([]);
    },
  );

  it.each(['park', 'skip'] as const)(
    'Given a capped item, When the owner gives the order %s, Then start builds the next item',
    async (kind) => {
      // Arrange
      const sut = startOn;
      await capItem();
      order(kind);

      // Act
      await sut();

      // Assert
      expect(scene.launchesOf('T-001')).toHaveLength(1);
      expect(scene.launchesOf('T-002')).toHaveLength(1);
    },
  );

  it('Given a capped item and a higher cap of the project, When it is retried, Then nothing is asked and the same session is resumed', async () => {
    // Arrange
    const sut = retry;
    await capItem();
    const caps = { ...CAPS, item: RAISED };
    const raised = { ...run, project: { ...run.project, caps } };

    // Act
    await sut({}, raised);
    await toEnd(start(raised));

    // Assert
    expect(confirm).not.toHaveBeenCalled();
    expect(resumedIds()).toEqual([FIRST_ID]);
  });

  // As typed: the word itself compares as no number, which refuses nothing either.
  const uncapped = (): Start => {
    const caps = { ...CAPS, ...capsFrom(['item-cap=infinite']) };
    return { ...run, project: { ...run.project, caps } };
  };

  it('Given a capped item and an infinite cap since, When it is retried, Then nothing is asked, the same session is resumed and the item is done', async () => {
    // Arrange
    const sut = retry;
    await capItem();

    // Act
    await sut({}, uncapped());
    await toEnd(start(uncapped()));

    // Assert
    expect(confirm).not.toHaveBeenCalled();
    expect(resumedIds()).toEqual([FIRST_ID]);
    expect(scene.launchesOf('T-001')).toHaveLength(1);
    expect(doneItems()).toContain('T-001');
  });

  it.each(['continue', 'fresh'] as const)(
    'Given a capped item and an infinite cap since, When its cap is raised by a retry of mode %s, Then it is refused, nothing is asked and nothing is journaled',
    async (mode) => {
      // Arrange
      const sut = retry;
      await capItem();
      const journaled = scene.journal();

      // Act / Assert
      await expect(sut({ cap: RAISED, mode }, uncapped())).rejects.toThrow(
        new Error('T-001 has no cap to raise: give the order without --cap'),
      );
      expect(confirm).not.toHaveBeenCalled();
      expect(scene.journal()).toEqual(journaled);
    },
  );

  it('Given an item that builds, When its cap is raised, Then it is refused and nothing is asked', async () => {
    // Arrange
    const sut = retry;
    rmSync(transcript);
    const end = startOn();
    await nextPolls(1);

    // Act / Assert
    await expect(sut({ cap: RAISED })).rejects.toThrow(
      `${NAME} has not ended: craftory start goes on with it`,
    );
    expect(confirm).not.toHaveBeenCalled();
    writeStatus(launches()[0] ?? [], 'BLOCKED build: tests are red\n');
    await end;
  });

  it('Given a capped item whose session is no longer listed, When its cap is raised, Then the fresh retry it names is accepted', async () => {
    // Arrange
    const sut = retry;
    await capItem();
    scene.answerAs('forgotten');

    // Act
    const refused = await toEnd(sut({ cap: RAISED }));
    const asked = confirm.mock.calls.length;
    await sut({ cap: RAISED, mode: 'fresh' });

    // Assert
    expect(refused).toBe(LOST);
    expect(asked).toBe(0);
    expect(scene.journal().at(-1)).toMatchObject({
      kind: 'discard',
      cap: RAISED,
    });
  });

  it('Given an item blocked by a transcript that cannot be read, When it is mended, Then a plain retry is accepted, and not before', async () => {
    // Arrange
    const sut = retry;
    recordTranscript(scene.home, FIRST_ID, 'SECRET\n');
    await capItem();
    const journaled = scene.journal();
    const message = `a line of ${transcript} is not JSON`;

    // Act
    const refused = await toEnd(sut());
    const journaledSince = scene.journal();
    const started = await startOn('T-001');
    writeFileSync(transcript, '');
    await sut();

    // Assert
    expect(refused).toBe(message);
    expect(journaledSince).toEqual(journaled);
    expect(started).toBe(message);
    expect(scene.kinds().at(-1)).toBe('retry');
  });
});

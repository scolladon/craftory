import { appendFileSync } from 'node:fs';
import { join } from 'node:path';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { type Caps, capsFrom } from '../src/caps.ts';
import type * as Journal from '../src/journal.ts';
import { cutRun } from '../src/pause.ts';
import { type Start, start } from '../src/start.ts';
import {
  type Cut,
  cutAt,
  nextPolls,
  openScene,
  RUN_ID,
  type Scene,
  toEnd,
} from './scene.ts';
import { recordSpend } from './spend.ts';

vi.mock('../src/journal.ts', async (original) => {
  const { withCuts } = await import('./scene.ts');
  return withCuts(await original<typeof Journal>());
});

// The stub gives each session the recorded transcript: one turn of 87,598 tokens.
const UNDER = { item: 20_000_000, system: 87_599 };
const OVER = { item: 20_000_000, system: 87_598 };
const NAME = 'toy-cleanup-T-001-2';
const REASON = `${NAME} spent 87598 of 87598 tokens: craftory policy system-cap=<tokens> raises the cap of the next one`;
const NOT_REMOVED =
  'what the run of T-001 left is not removed: craftory retry T-001 discards it again';

describe('a cleanup at its cap', () => {
  let scene: Scene;

  afterEach(() => {
    scene.close();
  });

  const runWith = (caps: Caps): Start => ({
    ...scene.run,
    project: { ...scene.run.project, caps },
  });

  // The first run of T-001 ended with its pull request closed: the owner discards it.
  const openDiscard = async (): Promise<void> => {
    scene = openScene('lost', 'CLOSED');
    await toEnd(start(runWith(UNDER)));
    scene.decide('MERGED');
    const launch = scene.journal().find((line) => line.kind === 'launch');
    scene.append({
      kind: 'discard',
      path: scene.path,
      item: 'T-001',
      stateDir: launch?.stateDir ?? '',
      runId: RUN_ID,
      origin: 'cli',
    });
  };

  const kindsFromCleanup = (): readonly string[] => {
    const kinds = scene.kinds();
    return kinds.slice(kinds.indexOf('cleanup'));
  };
  const blockedReasons = () =>
    scene
      .journal()
      .flatMap((line) => (line.kind === 'blocked' ? [line.reason] : []));

  it('Given a cleanup after a merge, When it is at its cap, Then it is stopped and told, the next items are built, and no later start launches it again', async () => {
    // Arrange
    const sut = start;
    scene = openScene('lost');
    const run = runWith(OVER);

    // Act
    const first = await toEnd(sut(run));
    const later = [await toEnd(sut(run)), await toEnd(sut(run))];

    // Assert
    expect([first, ...later]).toEqual(['ended', 'ended', 'ended']);
    expect(kindsFromCleanup().slice(0, 6)).toEqual([
      'cleanup',
      'session',
      'stop',
      'settled',
      'cuts',
      'launch',
    ]);
    expect(scene.printed()).toContain(`${NAME} stops: ${REASON}`);
    expect(scene.cleanups()).toHaveLength(1);
    expect(scene.launchesOf('T-003')).toHaveLength(1);
    expect(scene.kinds()).not.toContain('capped');
    expect(blockedReasons()).toEqual([]);
  });

  it('Given an infinite cap on the item, When a cleanup is at the cap of a system session, Then it is stopped and told, and the next items are built', async () => {
    // Arrange
    const sut = start;
    scene = openScene('lost');

    // Act
    const end = await toEnd(sut(runWith({ ...OVER, item: 'infinite' })));

    // Assert
    expect(end).toBe('ended');
    expect(scene.printed()).toContain(`${NAME} stops: ${REASON}`);
    expect(scene.cleanups()).toHaveLength(1);
    expect(scene.launchesOf('T-003')).toHaveLength(1);
    expect(scene.kinds()).not.toContain('capped');
  });

  it('Given an infinite cap on a system session, When a cleanup spends more than the cap held before, Then it is not stopped', async () => {
    // Arrange
    const sut = start;
    scene = openScene('lost');
    // As typed: the word itself compares as no number, which stops nothing either.
    const run = runWith({ ...OVER, ...capsFrom(['system-cap=infinite']) });
    const started = toEnd(sut(run));

    // Act
    await nextPolls(3);

    // Assert
    expect(kindsFromCleanup()).toEqual(['cleanup', 'session']);
    scene.append({ kind: 'pause', path: scene.path, origin: 'cli' });
    await cutRun(run.claude, scene.home, run.project);
    await started;
  });

  it('Given a cleanup after a discard, When it is at its cap, Then its item is blocked with the reason and no later start launches it again', async () => {
    // Arrange
    const sut = start;
    await openDiscard();
    const run = runWith(OVER);

    // Act
    const first = await toEnd(sut(run));
    const later = [await toEnd(sut(run)), await toEnd(sut(run))];

    // Assert
    expect([first, ...later]).toEqual(['ended', 'ended', 'ended']);
    expect(kindsFromCleanup().slice(0, 5)).toEqual([
      'cleanup',
      'session',
      'stop',
      'blocked',
      'settled',
    ]);
    expect(blockedReasons().at(-1)).toBe(REASON);
    expect(scene.kinds()).not.toContain('capped');
    expect(scene.cleanups()).toHaveLength(1);
    expect(scene.launchesOf('T-001')).toHaveLength(1);
  });

  it('Given an item that spent less than its cleanup, When the cleanup is at its cap, Then it is stopped for its own spend', async () => {
    // Arrange
    const sut = start;
    await openDiscard();
    const session = scene.journal().find((line) => line.kind === 'session');
    recordSpend(scene.home, session?.fullId ?? '', 5);

    // Act
    await toEnd(sut(runWith(OVER)));

    // Assert
    expect(blockedReasons().at(-1)).toBe(REASON);
  });

  it('Given a cleanup after a discard, When an event cannot be read, Then its item is blocked with the file and nothing else', async () => {
    // Arrange
    const sut = start;
    await openDiscard();
    const events = join(scene.home, 'events');

    // Act
    const started = toEnd(sut(runWith(UNDER)));
    await nextPolls(0);
    appendFileSync(events, '{"said": SECRET}\n');
    await started;

    // Assert
    expect(blockedReasons().at(-1)).toBe(
      `the spend of ${NAME} cannot be read: a line of ${events} is not JSON`,
    );
  });

  it('Given a cleanup under its cap that a pause cut, When start comes again, Then a new one is launched', async () => {
    // Arrange
    const sut = start;
    scene = openScene('lost');
    const run = runWith(UNDER);
    const started = toEnd(sut(run));
    await nextPolls(1);
    scene.append({ kind: 'pause', path: scene.path, origin: 'cli' });
    await cutRun(run.claude, scene.home, run.project);
    await started;
    scene.answerAs('faithful');

    // Act
    const end = await toEnd(sut(run));

    // Assert
    expect(end).toBe('ended');
    expect(scene.cleanups()).toHaveLength(2);
  });

  it.each<Cut & { readonly end: string; readonly blocked: number }>([
    { when: 'before', line: 5, kind: 'stop', end: 'ended', blocked: 2 },
    { when: 'after', line: 5, kind: 'stop', end: NOT_REMOVED, blocked: 1 },
    { when: 'before', line: 6, kind: 'blocked', end: NOT_REMOVED, blocked: 1 },
    { when: 'after', line: 6, kind: 'blocked', end: 'ended', blocked: 2 },
    { when: 'before', line: 7, kind: 'settled', end: 'ended', blocked: 2 },
    { when: 'after', line: 7, kind: 'settled', end: 'ended', blocked: 2 },
  ])(
    'Given craftory killed $when the line $kind of a cleanup at its cap, When it is started again, Then it ends with "$end" and launches no other cleanup',
    async ({ end, blocked, ...cut }) => {
      // Arrange
      const sut = start;
      await openDiscard();
      cutAt(cut);
      const killed = await toEnd(sut(runWith(OVER)));
      cutAt(undefined);

      // Act
      const result = await toEnd(sut(runWith(OVER)));

      // Assert
      expect(killed).toBe(`killed ${cut.when} ${cut.kind}`);
      expect(result).toBe(end);
      expect(blockedReasons()).toHaveLength(blocked);
      expect(scene.kinds().filter((kind) => kind === 'settled')).toHaveLength(
        2,
      );
      expect(scene.cleanups()).toHaveLength(1);
      expect(scene.launchesOf('T-001')).toHaveLength(1);
    },
  );
});

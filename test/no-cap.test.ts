import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type * as Journal from '../src/journal.ts';
import { orderRetry } from '../src/retry.ts';
import { type Start, start } from '../src/start.ts';
import { calls } from './claude.ts';
import { CAPS, cutAt, openScene, type Scene, toEnd } from './scene.ts';

vi.mock('../src/journal.ts', async (original) => {
  const { withCuts } = await import('./scene.ts');
  return withCuts(await original<typeof Journal>());
});

const REFUSED =
  'toy has no item-cap and no system-cap: craftory policy item-cap=<tokens> system-cap=<tokens> sets them';

describe('a project with no cap', () => {
  let scene: Scene;
  let run: Start;

  beforeEach(() => {
    scene = openScene('blocked');
    const { caps, ...project } = scene.run.project;
    run = { ...scene.run, project };
  });

  afterEach(() => {
    scene.close();
  });

  it('Given an accepted item, When start is asked, Then it is refused with no line in the journal and no call of claude', async () => {
    // Arrange
    const sut = start;
    const journaled = scene.journal();

    // Act / Assert
    await expect(sut(run)).rejects.toThrow(new Error(REFUSED));
    expect(scene.journal()).toEqual(journaled);
    expect(() => calls(scene.root)).toThrow('ENOENT');
  });

  it('Given a record whose item-cap is null, When start is asked, Then it is refused with no line in the journal', async () => {
    // Arrange
    const sut = start;
    const caps = JSON.parse('{"item":null,"system":"infinite"}');
    const journaled = scene.journal();

    // Act / Assert
    await expect(
      sut({ ...run, project: { ...run.project, caps } }),
    ).rejects.toThrow('toy has no item-cap: ');
    expect(scene.journal()).toEqual(journaled);
  });

  it('Given a run launched before the caps, When start is asked, Then it is refused until they are set, then the run goes on', async () => {
    // Arrange
    const sut = start;
    cutAt({ when: 'after', line: 4, kind: 'session' });
    await toEnd(sut(scene.run));
    cutAt(undefined);

    // Act
    const refused = await toEnd(sut(run));
    const kinds = scene.kinds().slice(-2);
    await toEnd(sut({ ...run, project: { ...run.project, caps: CAPS } }));

    // Assert
    expect(refused).toBe(REFUSED);
    expect(kinds).toEqual(['launch', 'session']);
    expect(scene.kinds()).toContain('blocked');
    expect(scene.launchesOf('T-001')).toHaveLength(1);
  });

  it('Given a blocked item, When it is retried, Then it is refused before its line', async () => {
    // Arrange
    const sut = orderRetry;
    await toEnd(start(scene.run));
    const journaled = scene.journal();
    const host = {
      claude: run.claude,
      home: scene.home,
      confirm: async () => undefined,
    };
    const order = {
      item: 'T-001',
      message: undefined,
      mode: 'continue',
      cap: undefined,
    } as const;

    // Act / Assert
    await expect(sut(host, run.project, order)).rejects.toThrow(
      new Error(REFUSED),
    );
    expect(scene.journal()).toEqual(journaled);
  });
});

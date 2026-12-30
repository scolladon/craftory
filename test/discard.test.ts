import { readFileSync, writeFileSync } from 'node:fs';
import { basename, join } from 'node:path';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { itemToRebuild } from '../src/cleanup.ts';
import type * as Journal from '../src/journal.ts';
import type { JournalEvent } from '../src/journal.ts';
import { cutRun } from '../src/pause.ts';
import { start } from '../src/start.ts';
import { calls } from './claude.ts';
import {
  type Cut,
  cutAt,
  nextPolls,
  openScene,
  RUN_ID,
  type Scene,
  toEnd,
} from './scene.ts';
import { stateDirIn, writeStatus } from './session.ts';

vi.mock('../src/journal.ts', async (original) => {
  const { withCuts } = await import('./scene.ts');
  return withCuts(await original<typeof Journal>());
});

const CLEANUP_NAME = 'toy-cleanup-T-001-2';
const NOT_CLEANED = 'BLOCKED cleanup: <reason>';
const NEWER = 'a newer craftory start took over toy';

const promptFor = (branchSuffix: string): string =>
  [
    `The owner discards the craft run ${RUN_ID}. Remove what it left, so that a new run can take the same names.`,
    '1. Remove the worktree with git worktree remove.',
    `2. Keep its commits: rename the local branch to discarded/${RUN_ID}-${branchSuffix}.`,
    '3. Close the pull request of the branch if one is open, then delete the remote branch if there is one.',
    `4. Last, remove the ledger: the files craft-runs/${RUN_ID}.* in the directory that git rev-parse --git-common-dir prints.`,
    '',
    `The branch is <type>/${RUN_ID}: git worktree list shows it with its worktree. Touch nothing of another run. What is already gone is fine.`,
    'Never force the removal of a worktree. When a command refuses, stop there and end blocked. Ask no question: nobody answers.',
    'Your last tool call is one of these two. The reason is one line, with no quote.',
    `printf '%s\\n' 'FINISHED' > "$CRAFT_DRIVER_STATE/status.tmp" && mv "$CRAFT_DRIVER_STATE/status.tmp" "$CRAFT_DRIVER_STATE/status"`,
    `printf '%s\\n' '${NOT_CLEANED}' > "$CRAFT_DRIVER_STATE/status.tmp" && mv "$CRAFT_DRIVER_STATE/status.tmp" "$CRAFT_DRIVER_STATE/status"`,
  ].join('\n');

describe('the discard of a run', () => {
  let scene: Scene;

  afterEach(() => {
    scene.close();
  });

  const firstLaunch = (item = 'T-001') => {
    const launch = scene
      .journal()
      .filter((line) => line.kind === 'launch')
      .find((line) => line.item === item);
    if (launch === undefined) throw new Error('no launch in the journal');
    return launch;
  };

  const appendDiscard = (item = 'T-001'): void =>
    scene.append({
      kind: 'discard',
      path: scene.path,
      item,
      stateDir: firstLaunch(item).stateDir,
      runId: RUN_ID,
      origin: 'cli',
    });

  // The first run of T-001 ended with its pull request closed: the owner discards it.
  const openDiscard = async (mode: string): Promise<void> => {
    scene = openScene(mode, 'CLOSED');
    await toEnd(start(scene.run));
    scene.decide('MERGED');
    appendDiscard();
  };

  // Both pull requests were closed: the owner can discard both runs.
  const openTwoClosed = async (): Promise<void> => {
    scene = openScene('unmerged', 'CLOSED');
    await toEnd(start(scene.run));
    await toEnd(start({ ...scene.run, item: 'T-002' }));
    scene.decide('MERGED');
  };

  const linesFromDiscard = (): readonly JournalEvent[] => {
    const lines = scene.journal();
    return lines.slice(lines.findIndex((line) => line.kind === 'discard'));
  };

  const kindsFromDiscard = () => linesFromDiscard().map(({ kind }) => kind);

  const blockedLines = () =>
    scene.journal().filter((line) => line.kind === 'blocked');

  const resumes = () =>
    calls(scene.root)
      .map(({ args }) => args)
      .filter((args) => args[1] === '--resume');

  // What `craftory pause --now` does.
  const pauseNow = (): Promise<void> => {
    scene.append({ kind: 'pause', path: scene.path, origin: 'cli' });
    return cutRun(scene.run.claude, scene.home, scene.run.project);
  };

  // The session of the cleanup writes its status while `claude stop` ends it.
  const writeStatusOnStop = (content: string): void => {
    const status = join(stateDirIn(scene.cleanups()[0] ?? []), 'status');
    const stub = readFileSync(scene.run.claude, 'utf8');
    writeFileSync(
      scene.run.claude,
      stub.replace(
        'exec',
        () => `[ "$1" = stop ] && echo '${content}' > '${status}'\nexec`,
      ),
    );
  };

  it.each([
    { state: 'a blocked item', mode: 'blocked' },
    { state: 'an item whose pull request was closed', mode: 'unmerged' },
  ])(
    'Given $state, When its run is discarded, Then one system session is launched, and T-001 is launched after its end in a new state directory',
    async ({ mode }) => {
      // Arrange
      const sut = start;
      await openDiscard(mode);
      scene.answerAs('lost');

      // Act
      const started = sut(scene.run);
      await nextPolls(5);
      const whileItWorks = scene.launchesOf('T-001');
      writeStatus(scene.cleanups()[0] ?? [], 'FINISHED\n');
      const end = await toEnd(started);

      // Assert
      const stateDirs = scene
        .journal()
        .flatMap((line) =>
          line.kind === 'launch' && line.item === 'T-001'
            ? [line.stateDir]
            : [],
        );
      expect(whileItWorks).toHaveLength(1);
      expect(end).toBe('ended');
      expect(scene.launchesOf('T-001')).toHaveLength(2);
      expect(new Set(stateDirs).size).toBe(2);
      expect(scene.cleanups()).toHaveLength(1);
      expect(scene.earlyLaunches()).toEqual([]);
      expect(linesFromDiscard()).toContainEqual(
        expect.objectContaining({
          kind: 'stop',
          shortId: 'aaaaaaa1',
          cause: 'discard',
        }),
      );
      expect(kindsFromDiscard().slice(0, 10)).toEqual([
        'discard',
        'start',
        'stop',
        'cleanup',
        'session',
        'status',
        'stop',
        'settled',
        'launch',
        'session',
      ]);
      expect(scene.leftInGit()).toEqual({
        worktrees: 2,
        branch: `+ feat/${RUN_ID}`,
      });
    },
  );

  it('Given a CLI that runs no hook any more, When a run is discarded, Then its old session is not stopped and no cleanup is launched before the CLI is sound', async () => {
    // Arrange
    const sut = start;
    await openDiscard('unmerged');
    scene.answerAs('hookless', '2.1.359');

    // Act
    await toEnd(sut(scene.run));
    const onFailure = kindsFromDiscard();
    scene.answerAs('faithful', '2.1.359');
    const end = await toEnd(sut(scene.run));

    // Assert
    expect(onFailure).toEqual(['discard', 'start', 'state']);
    expect(end).toBe('ended');
    expect(scene.cleanups()).toHaveLength(1);
    expect(scene.launchesOf('T-001')).toHaveLength(2);
  });

  it('Given an item parked while the CLI is checked, When the check has passed, Then its old session is not stopped and nothing of it is cleaned', async () => {
    // Arrange
    const sut = start;
    await openDiscard('unmerged');
    scene.answerAs('faithful', '2.1.359');
    const { path } = scene;
    scene.meanwhile('stop', {
      kind: 'park',
      path,
      item: 'T-001',
      origin: 'cli',
    });

    // Act
    const end = await toEnd(sut(scene.run));

    // Assert
    expect(end).toBe('ended');
    expect(linesFromDiscard()).not.toContainEqual(
      expect.objectContaining({ kind: 'stop', cause: 'discard' }),
    );
    expect(scene.cleanups()).toEqual([]);
  });

  it('Given the item that halted its project, When its run is discarded, Then the halt ends and the item is built again', async () => {
    // Arrange
    const sut = start;
    scene = openScene('blocked', 'CLOSED');
    await toEnd(sut(scene.run));
    scene.decide('MERGED');
    scene.append({
      kind: 'halted',
      path: scene.path,
      item: 'T-001',
      reason: 'WAT',
    });
    appendDiscard();

    // Act
    const end = await toEnd(sut(scene.run));

    // Assert
    expect(end).toBe('ended');
    expect(scene.launchesOf('T-001')).toHaveLength(2);
  });

  it('Given an item whose cut mode changed since its launch, When its run is discarded, Then its new run takes the new mode', async () => {
    // Arrange
    const sut = start;
    await openDiscard('unmerged');
    const cutModes = { 'cut-mode-T-001': 'compact' };
    const project = { ...scene.run.project, cutModes };

    // Act
    const end = await toEnd(sut({ ...scene.run, project }));

    // Assert
    const modes = scene
      .journal()
      .flatMap((line) =>
        line.kind === 'launch' && line.item === 'T-001'
          ? [line.flags.at(-1)]
          : [],
      );
    expect(end).toBe('ended');
    expect(modes).toEqual(['continue', 'compact']);
  });

  it('Given a run to discard, When its system session is launched, Then its prompt keeps the commits under another name and holds no text of the status', async () => {
    // Arrange
    const sut = start;
    await openDiscard('unmerged');

    // Act
    const end = await toEnd(sut(scene.run));

    // Assert
    expect(end).toBe('ended');
    expect(scene.cleanups()[0]?.at(-1)).toBe(
      promptFor(basename(firstLaunch().stateDir)),
    );
  });

  it('Given a cleanup that ends blocked, When start goes on, Then the item is blocked with that reason and nothing is launched until a new discard', async () => {
    // Arrange
    const sut = start;
    await openDiscard('dirty');

    // Act
    const first = await toEnd(sut(scene.run));
    const second = await toEnd(sut(scene.run));
    const beforeNewOrder = {
      cleanups: scene.cleanups().length,
      launches: scene.launchesOf('T-001').length,
      reason: blockedLines().at(-1)?.reason,
    };
    scene.answerAs('blocked');
    appendDiscard();
    const third = await toEnd(sut(scene.run));

    // Assert
    expect([first, second, third]).toEqual(['ended', 'ended', 'ended']);
    expect(scene.printed()).toContain(
      `${CLEANUP_NAME} left something: ${NOT_CLEANED}`,
    );
    expect(beforeNewOrder).toEqual({
      cleanups: 1,
      launches: 1,
      reason: NOT_CLEANED,
    });
    expect(scene.cleanups()).toHaveLength(2);
    expect(scene.launchesOf('T-001')).toHaveLength(2);
  });

  it.each(['blocked', 'unmerged'])(
    'Given a run that ended %s and whose discard failed, When its item is accepted again, Then start refuses to build it over what is left',
    async (mode) => {
      // Arrange
      const sut = start;
      await openDiscard(mode);
      scene.answerAs('dirty');
      await toEnd(sut(scene.run));
      scene.append({
        kind: 'accept',
        path: scene.path,
        item: 'T-001',
        origin: 'cli',
      });

      // Act
      const end = await toEnd(sut(scene.run));

      // Assert
      expect(end).toBe(
        'what the run of T-001 left is not removed: craftory retry T-001 discards it again',
      );
      expect(scene.launchesOf('T-001')).toHaveLength(1);
    },
  );

  it.each([
    {
      sessions: 'finish',
      next: 'blocked',
      order: ['cleanup T-001', 'launch T-002', 'launch T-001', 'launch T-003'],
    },
    {
      sessions: 'are each merged by the owner',
      next: 'refused',
      order: [
        'cleanup T-001',
        'launch T-002',
        'cleanup T-002',
        'launch T-001',
        'cleanup T-001',
        'launch T-003',
        'cleanup T-003',
      ],
    },
  ])(
    'Given a pending discard and runs that $sessions, When start is asked for T-002, Then the cleanup comes first, then T-002, then T-001',
    async ({ next, order }) => {
      // Arrange
      const sut = start;
      await openDiscard('blocked');
      scene.answerAs(next);

      // Act
      const end = await toEnd(sut({ ...scene.run, item: 'T-002' }));

      // Assert
      const steps = linesFromDiscard().flatMap((line) =>
        line.kind === 'cleanup' || line.kind === 'launch'
          ? [`${line.kind} ${line.item}`]
          : [],
      );
      expect(end).toBe('ended');
      expect(steps).toEqual(order);
    },
  );

  it('Given a discarded item that is not the first of the backlog, When start is called, Then it is built right after its cleanup, before the others', async () => {
    // Arrange
    const sut = start;
    scene = openScene('unmerged', 'CLOSED');
    await toEnd(sut({ ...scene.run, item: 'T-002' }));
    scene.decide('MERGED');
    appendDiscard('T-002');

    // Act
    const end = await toEnd(sut(scene.run));

    // Assert
    const launched = linesFromDiscard().flatMap((line) =>
      line.kind === 'launch' ? [line.item] : [],
    );
    expect(end).toBe('ended');
    expect(launched).toEqual(['T-002', 'T-001', 'T-003']);
  });

  it('Given a discard that was not carried out, When another item is retried, Then no cleanup of the first one is launched', async () => {
    // Arrange
    const sut = start;
    await openTwoClosed();
    appendDiscard('T-001');
    scene.append({
      kind: 'retry',
      path: scene.path,
      stateDir: firstLaunch('T-002').stateDir,
      origin: 'cli',
    });

    // Act
    await toEnd(sut(scene.run));

    // Assert
    expect(scene.cleanups()).toEqual([]);
  });

  it('Given a cleanup that was cut, When the cleanup of another item ends well, Then the first run still counts as not cleaned', async () => {
    // Arrange
    const sut = start;
    const { path } = await openTwoClosed().then(() => scene);
    appendDiscard('T-001');
    scene.answerAs('lost');
    const cleaning = sut(scene.run);
    await nextPolls(2);
    const cut = [await toEnd(pauseNow()), await toEnd(cleaning)];
    scene.append({ kind: 'park', path, item: 'T-001', origin: 'cli' });
    scene.answerAs('unmerged');
    appendDiscard('T-002');
    await toEnd(sut(scene.run));
    scene.append({ kind: 'accept', path, item: 'T-001', origin: 'cli' });

    // Act
    const end = await toEnd(sut({ ...scene.run, item: 'T-001' }));

    // Assert
    expect(cut).toEqual(['ended', 'ended']);
    expect(end).toBe(
      'what the run of T-001 left is not removed: craftory retry T-001 discards it again',
    );
    expect(scene.launchesOf('T-001')).toHaveLength(1);
  });

  it('Given a discard not carried out yet, When the item to rebuild is asked for, Then there is none', async () => {
    // Arrange
    const sut = itemToRebuild;
    await openDiscard('unmerged');

    // Act
    const item = sut(scene.home, scene.path);

    // Assert
    expect(item).toBeUndefined();
  });

  it('Given a run that was cleaned, When another item is discarded after it, Then the first run still counts as cleaned', async () => {
    // Arrange
    const sut = start;
    const { path } = await openTwoClosed().then(() => scene);
    appendDiscard('T-001');
    scene.answerAs('lost');
    const cleaning = sut(scene.run);
    await nextPolls(2);
    scene.append({ kind: 'park', path, item: 'T-001', origin: 'cli' });
    writeStatus(scene.cleanups()[0] ?? [], 'FINISHED\n');
    await toEnd(cleaning);
    scene.answerAs('unmerged');
    appendDiscard('T-002');
    scene.append({ kind: 'accept', path, item: 'T-001', origin: 'cli' });

    // Act
    const end = await toEnd(sut({ ...scene.run, item: 'T-001' }));

    // Assert
    expect(end).toBe('ended');
    expect(scene.launchesOf('T-001')).toHaveLength(2);
  });

  it('Given a discard dropped before its cleanup, When the cleanup of another item ends well, Then the first run still counts as not cleaned', async () => {
    // Arrange
    const sut = start;
    const { path } = await openTwoClosed().then(() => scene);
    appendDiscard('T-001');
    scene.append({ kind: 'park', path, item: 'T-001', origin: 'cli' });
    appendDiscard('T-002');
    await toEnd(sut(scene.run));
    scene.append({ kind: 'accept', path, item: 'T-001', origin: 'cli' });

    // Act
    const end = await toEnd(sut({ ...scene.run, item: 'T-001' }));

    // Assert
    expect(end).toBe(
      'what the run of T-001 left is not removed: craftory retry T-001 discards it again',
    );
    expect(scene.launchesOf('T-001')).toHaveLength(1);
  });

  it('Given a cleanup whose status holds control characters, When it ends, Then the reason of the blocked item holds none', async () => {
    // Arrange
    const sut = start;
    await openDiscard('lost');

    // Act
    const started = sut(scene.run);
    await nextPolls(2);
    writeStatus(
      scene.cleanups()[0] ?? [],
      'BLOCKED cleanup: a\u001b[2J file\n',
    );
    await toEnd(started);

    // Assert
    expect(blockedLines().at(-1)?.reason).toBe('BLOCKED cleanup: a [2J file');
  });

  it('Given an old session that Claude Code no longer lists, When its run is discarded, Then it is not stopped and the cleanup is launched', async () => {
    // Arrange
    const sut = start;
    await openDiscard('unmerged');
    scene.answerAs('forgotten');

    // Act
    const end = await toEnd(sut(scene.run));

    // Assert
    expect(end).toBe('ended');
    expect(kindsFromDiscard().slice(0, 3)).toEqual([
      'discard',
      'start',
      'cleanup',
    ]);
    expect(scene.launchesOf('T-001')).toHaveLength(2);
  });

  it('Given a listing that prints nothing at first, When a run is discarded, Then its old session is stopped before the cleanup', async () => {
    // Arrange
    const sut = start;
    await openDiscard('unmerged');
    const looked = join(scene.root, 'looked');
    const stub = readFileSync(scene.run.claude, 'utf8');
    writeFileSync(
      scene.run.claude,
      stub.replace(
        'exec',
        () =>
          `if [ "$1" = agents ] && [ ! -e '${looked}' ]; then : > '${looked}'; exit 0; fi\nexec`,
      ),
    );

    // Act
    await toEnd(sut(scene.run));

    // Assert
    expect(kindsFromDiscard().slice(0, 4)).toEqual([
      'discard',
      'start',
      'stop',
      'cleanup',
    ]);
  });

  it.each(['FINISHED', 'BLOCKED cleanup: a file is left'])(
    'Given an item parked during its cleanup, When the cleanup ends with %s, Then it stays parked and is not built',
    async (status) => {
      // Arrange
      const sut = start;
      await openDiscard('lost');

      // Act
      const started = sut(scene.run);
      await nextPolls(2);
      scene.append({
        kind: 'park',
        path: scene.path,
        item: 'T-001',
        origin: 'cli',
      });
      writeStatus(scene.cleanups()[0] ?? [], `${status}\n`);
      const end = await toEnd(started);

      // Assert
      expect(end).toBe('ended');
      expect(scene.launchesOf('T-001')).toHaveLength(1);
      expect(scene.launchesOf('T-002')).toHaveLength(1);
      expect(blockedLines()).toHaveLength(1);
    },
  );

  it.each([
    { event: 'nothing', arrives: undefined, cleanups: 1, expected: 'ended' },
    { event: 'a pause', arrives: 'pause', cleanups: 0, expected: 'ended' },
    { event: 'a newer start', arrives: 'start', cleanups: 0, expected: NEWER },
  ] as const)(
    'Given an old session that is alive and $event that comes meanwhile, When its process has exited, Then $cleanups cleanup is launched, never before',
    async ({ arrives, cleanups, expected }) => {
      // Arrange
      const sut = start;
      await openDiscard('unmerged');
      const endAttached = scene.attach(1);

      // Act
      const started = sut(scene.run);
      await nextPolls(3);
      const whileAlive = kindsFromDiscard();
      if (arrives !== undefined)
        scene.append({ kind: arrives, path: scene.path, origin: 'cli' });
      await endAttached();
      const end = await toEnd(started);

      // Assert
      expect(whileAlive).toEqual(['discard', 'start', 'stop']);
      expect(end).toBe(expected);
      expect(scene.cleanups()).toHaveLength(cleanups);
    },
  );

  it.each<Cut>([
    { when: 'before', line: 2, kind: 'stop' },
    { when: 'after', line: 2, kind: 'stop' },
    { when: 'after', line: 3, kind: 'cleanup' },
    { when: 'before', line: 4, kind: 'session' },
    { when: 'after', line: 4, kind: 'session' },
    { when: 'after', line: 5, kind: 'status' },
    { when: 'before', line: 7, kind: 'settled' },
    { when: 'after', line: 7, kind: 'settled' },
    { when: 'after', line: 8, kind: 'launch' },
  ])(
    'Given craftory killed $when the line $kind of a discard, When it is started again, Then one cleanup is over before one launch',
    async (cut) => {
      // Arrange
      const sut = start;
      await openDiscard('unmerged');
      cutAt(cut);
      const killed = await toEnd(sut(scene.run));
      cutAt(undefined);

      // Act
      const end = await toEnd(sut(scene.run));

      // Assert
      expect(killed).toBe(`killed ${cut.when} ${cut.kind}`);
      expect(end).toBe('ended');
      expect(scene.cleanups()).toHaveLength(1);
      expect(scene.launchesOf('T-001')).toHaveLength(2);
      expect(scene.launchesOf('T-003')).toHaveLength(1);
      expect(scene.earlyLaunches()).toEqual([]);
    },
  );

  it('Given a cleanup that works, When the project is paused now, Then it is stopped, the item keeps its standing, and the next start launches a new one', async () => {
    // Arrange
    const sut = cutRun;
    await openDiscard('lost');
    const started = start(scene.run);
    await nextPolls(2);
    scene.append({ kind: 'pause', path: scene.path, origin: 'cli' });

    // Act
    const cut = await toEnd(
      sut(scene.run.claude, scene.home, scene.run.project),
    );
    const older = await toEnd(started);
    const blocked = blockedLines().length;
    scene.answerAs('blocked');
    const next = await toEnd(start(scene.run));

    // Assert
    expect([cut, older, next]).toEqual(['ended', 'ended', 'ended']);
    expect(blocked).toBe(1);
    expect(scene.cleanups()).toHaveLength(2);
    expect(scene.launchesOf('T-001')).toHaveLength(2);
  });

  it('Given a pause that was killed after it stopped a cleanup, When start comes again, Then that cleanup is settled and a new one is launched', async () => {
    // Arrange
    const sut = start;
    await openDiscard('lost');
    cutAt({ when: 'after', line: 4, kind: 'session' });
    await toEnd(sut(scene.run));
    cutAt({ when: 'after', line: 1, kind: 'stop' });
    const paused = await toEnd(pauseNow());
    cutAt(undefined);
    scene.answerAs('blocked');

    // Act
    const end = await toEnd(sut(scene.run));

    // Assert
    expect([paused, end]).toEqual(['killed after stop', 'ended']);
    expect(resumes()).toEqual([]);
    expect(scene.cleanups()).toHaveLength(2);
    expect(scene.earlyLaunches()).toEqual([]);
  });

  it('Given a cleanup that was cut and whose process lives on, When the grace period is over, Then its session is not resumed', async () => {
    // Arrange
    const sut = start;
    await openDiscard('lost');
    const started = sut(scene.run);
    await nextPolls(2);
    const endAttached = scene.attach(2);

    // Act
    const cut = pauseNow();
    await nextPolls(120);
    const whileAlive = resumes();
    await endAttached();
    const ends = [await toEnd(cut), await toEnd(started)];

    // Assert
    expect(whileAlive).toEqual([]);
    expect(ends).toEqual(['ended', 'ended']);
  });

  it('Given a cleanup that writes its status while it is stopped, When the project is paused now, Then the status wins and no other cleanup is launched', async () => {
    // Arrange
    const sut = start;
    await openDiscard('lost');
    const started = sut(scene.run);
    await nextPolls(2);
    writeStatusOnStop('FINISHED');

    // Act
    const cut = await toEnd(pauseNow());
    const older = await toEnd(started);
    scene.answerAs('blocked');
    const next = await toEnd(sut(scene.run));

    // Assert
    expect([cut, older, next]).toEqual(['ended', 'ended', 'ended']);
    expect(scene.cleanups()).toHaveLength(1);
    expect(scene.launchesOf('T-001')).toHaveLength(2);
  });
});

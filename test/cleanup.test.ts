import { mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { launchCleanup } from '../src/cleanup.ts';
import { runsPath } from '../src/home.ts';
import type * as Journal from '../src/journal.ts';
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
import { guardCommandIn, settingsIn, writeStatus } from './session.ts';

vi.mock('../src/journal.ts', async (original) => {
  const { withCuts } = await import('./scene.ts');
  return withCuts(await original<typeof Journal>());
});

const CLEANUP_NAME = 'toy-cleanup-T-001-2';
const PROMPT = [
  `The owner merged the pull request of the craft run ${RUN_ID}. Remove its worktree and its local branch.`,
  'First check that this pull request is merged and holds every commit of the local branch. If not, change nothing and end blocked.',
  '1. Remove the worktree with git worktree remove.',
  '2. Delete the local branch.',
  '',
  `The branch is <type>/${RUN_ID}: git worktree list shows it with its worktree. Touch nothing of another run. What is already gone is fine.`,
  'Never force the removal of a worktree. When a command refuses, stop there and end blocked. Ask no question: nobody answers.',
  'Your last tool call is one of these two. The reason is one line, with no quote.',
  `printf '%s\\n' 'FINISHED' > "$CRAFT_DRIVER_STATE/status.tmp" && mv "$CRAFT_DRIVER_STATE/status.tmp" "$CRAFT_DRIVER_STATE/status"`,
  `printf '%s\\n' 'BLOCKED cleanup: <reason>' > "$CRAFT_DRIVER_STATE/status.tmp" && mv "$CRAFT_DRIVER_STATE/status.tmp" "$CRAFT_DRIVER_STATE/status"`,
].join('\n');
const NOT_REMOVED =
  'what toy-T-001-1 left is not removed: no run id in its transcript';

const runToClean = ({ path, root }: Scene) => ({
  path,
  item: 'T-001',
  name: 'toy-T-001-1',
  prompt: '',
  stateDir: join(root, 'run-a1'),
  fullId: '',
  shortId: '',
  at: '',
  session: undefined,
  retry: undefined,
  since: [],
});

describe('the cleanup after a merge by the owner', () => {
  let scene: Scene;

  afterEach(() => {
    scene.close();
  });

  // The session of the merged run keeps its recorded events: only the file they name changes.
  const moveTranscript = (transcript: string): void => {
    const events = join(scene.home, 'events');
    writeFileSync(
      events,
      readFileSync(events, 'utf8').replaceAll(
        /"transcript_path":"[^"]*"/g,
        `"transcript_path":${JSON.stringify(transcript)}`,
      ),
    );
  };

  it('Given a run that ended not merged, When its pull request is merged, Then one system session is launched and the next item waits for its end', async () => {
    // Arrange
    const sut = start;
    scene = openScene('lost', 'OPEN');

    // Act
    const started = sut(scene.run);
    await nextPolls(1);
    const whileOpen = scene.cleanups();
    scene.decide('MERGED');
    await nextPolls(65);
    const whileItWorks = scene.launchesOf('T-002');
    writeStatus(scene.cleanups()[0] ?? [], 'FINISHED\n');
    const end = await toEnd(started);

    // Assert
    expect(whileOpen).toEqual([]);
    expect(whileItWorks).toEqual([]);
    expect(end).toBe('ended');
    expect(scene.cleanups()).toHaveLength(1);
    expect(scene.launchesOf('T-001')).toHaveLength(1);
    expect(scene.launchesOf('T-002')).toHaveLength(1);
    expect(scene.earlyLaunches()).toEqual([]);
    expect(scene.kinds().slice(3, 23)).toEqual([
      'start',
      'backlog',
      'launch',
      'session',
      'status',
      'awaiting-merge',
      'stop',
      'settled',
      'run',
      'state',
      'done',
      'cleanup',
      'session',
      'ask',
      'status',
      'stop',
      'settled',
      'cuts',
      'launch',
      'session',
    ]);
    expect(scene.leftInGit()).toEqual({
      worktrees: 2,
      branch: `+ feat/${RUN_ID}`,
    });
  });

  it('Given a run to clean, When its system session is launched, Then its prompt names the run id and its journal line names the run', async () => {
    // Arrange
    const sut = start;
    scene = openScene('unmerged');

    // Act
    const end = await toEnd(sut(scene.run));

    // Assert
    const lines = scene.journal();
    const launch = lines.find((line) => line.kind === 'launch');
    const cleanup = lines.find((line) => line.kind === 'cleanup');
    expect(end).toBe('ended');
    expect(scene.cleanups()[0]?.at(-1)).toBe(PROMPT);
    expect(cleanup).toEqual({
      kind: 'cleanup',
      path: scene.path,
      item: 'T-001',
      name: CLEANUP_NAME,
      prompt: PROMPT,
      stateDir: expect.any(String),
      cleans: launch?.stateDir,
      hooks: expect.stringMatching(/^[0-9a-f]{64}$/),
      at: expect.any(String),
    });
    expect(cleanup?.stateDir).not.toBe(launch?.stateDir);
    expect(scene.printed()).not.toContainEqual(
      expect.stringContaining('left something'),
    );
  });

  it('Given a project with an auto-compact window, When its cleanup is launched, Then the settings hold it and the cleanup line does not', async () => {
    // Arrange
    const sut = start;
    scene = openScene('unmerged');
    const project = { ...scene.run.project, autoCompactWindow: 200_000 };

    // Act
    await toEnd(sut({ ...scene.run, project }));

    // Assert
    const settings = settingsIn(scene.cleanups()[0] ?? []);
    const cleanup = scene.journal().find((line) => line.kind === 'cleanup');
    expect(settings.autoCompactWindow).toBe(200_000);
    expect(cleanup?.kind).toBe('cleanup');
    expect(cleanup).not.toHaveProperty('autoCompactWindow');
  });

  it('Given a project with no auto-compact window, When its cleanup is launched, Then the settings hold no such key', () => {
    // Arrange
    const sut = launchCleanup;
    scene = openScene('lost');
    const { claude, home, project } = scene.run;
    const stateDir = join(scene.root, 'run-b2');
    mkdirSync(stateDir);
    const run = runToClean(scene);

    // Act
    sut(
      { claude, home, project, stateDir },
      { run, runId: RUN_ID, cause: 'merge' },
    );

    // Assert
    const settings = settingsIn(scene.cleanups()[0] ?? []);
    expect(settings).not.toHaveProperty('autoCompactWindow');
  });

  it('Given a cleanup that ends blocked, When start goes on, Then it is told, the next items are built and no cleanup is tried again', async () => {
    // Arrange
    const sut = start;
    scene = openScene('dirty');

    // Act
    const first = await toEnd(sut(scene.run));
    const second = await toEnd(sut(scene.run));

    // Assert
    expect([first, second]).toEqual(['ended', 'ended']);
    expect(scene.printed()).toContain(
      `${CLEANUP_NAME} left something: BLOCKED cleanup: <reason>`,
    );
    expect(scene.cleanups()).toHaveLength(1);
    expect(scene.launchesOf('T-003')).toHaveLength(1);
    expect(scene.kinds()).not.toContain('blocked');
  });

  it('Given a cleanup whose status holds control characters, When it ends, Then they are not printed', async () => {
    // Arrange
    const sut = start;
    scene = openScene('lost');

    // Act
    const started = sut(scene.run);
    await nextPolls(15);
    writeStatus(
      scene.cleanups()[0] ?? [],
      'BLOCKED cleanup: a\u001b[2J file\n',
    );
    await toEnd(started);

    // Assert
    expect(scene.printed()).toContain(
      `${CLEANUP_NAME} left something: BLOCKED cleanup: a [2J file`,
    );
  });

  it('Given a merged run and a CLI that runs no hook any more, When start goes on, Then no cleanup is launched before the CLI is sound', async () => {
    // Arrange
    const sut = start;
    scene = openScene('unmerged', 'OPEN');
    const started = sut(scene.run);
    started.catch(() => undefined);
    await nextPolls(1);
    scene.answerAs('hookless', '2.1.359');

    // Act
    scene.decide('MERGED');
    const refused = await toEnd(started);
    const onFailure = [scene.cleanups(), scene.launchesOf('T-002')];
    scene.answerAs('faithful', '2.1.359');
    const end = await toEnd(sut(scene.run));

    // Assert
    expect(refused).toBe(
      'toy is halted: claude 2.1.359: no hook ran in a background session',
    );
    expect(onFailure).toEqual([[], []]);
    expect(end).toBe('ended');
    expect(scene.cleanups()).toHaveLength(1);
    expect(scene.launchesOf('T-002')).toHaveLength(1);
    expect(scene.earlyLaunches()).toEqual([]);
  });

  it('Given a cleanup that dies, When the grace period is over, Then its own session is resumed once and the next item follows its end', async () => {
    // Arrange
    const sut = start;
    scene = openScene('crashed');

    // Act
    const end = await toEnd(sut(scene.run));

    // Assert
    const resumes = calls(scene.root)
      .map(({ args }) => args)
      .filter((args) => args[1] === '--resume');
    expect(end).toBe('ended');
    expect(resumes).toHaveLength(1);
    expect(resumes[0]?.[2]).toMatch(/^aaaaaaa2/);
    expect(scene.launchesOf('T-002')).toHaveLength(1);
    expect(scene.earlyLaunches()).toEqual([]);
  });

  // `claude --resume` answers with another id: it runs a copy of the session.
  const answerResumesAsCopy = (): void => {
    const stub = readFileSync(scene.run.claude, 'utf8');
    writeFileSync(
      scene.run.claude,
      stub.replace(
        'exec',
        () =>
          `[ "$2" = --resume ] && echo 'backgrounded · c0b1c0b1 · copy' && exit 0\nexec`,
      ),
    );
  };

  it('Given a cleanup whose resume answers with a copy, When the copy is stopped, Then start still waits for the status of the cleanup', async () => {
    // Arrange
    const sut = start;
    scene = openScene('crashed');
    answerResumesAsCopy();

    // Act
    const started = sut(scene.run);
    await nextPolls(120);
    const stops = scene.journal().filter((line) => line.kind === 'stop');
    const whileItWaits = scene.launchesOf('T-002');
    writeStatus(scene.cleanups()[0] ?? [], 'FINISHED\n');
    const end = await toEnd(started);

    // Assert
    expect(stops.at(-1)?.cause).toBe('copy');
    expect(whileItWaits).toEqual([]);
    expect(end).toBe('ended');
    expect(scene.launchesOf('T-002')).toHaveLength(1);
  });

  it('Given a cleanup that works, When a newer start comes, Then the older one ends and the cleanup is not launched twice', async () => {
    // Arrange
    const sut = start;
    scene = openScene('lost');

    // Act
    const older = toEnd(sut(scene.run));
    await nextPolls(15);
    const newer = sut(scene.run);
    const olderEnd = await older;
    writeStatus(scene.cleanups()[0] ?? [], 'FINISHED\n');
    const newerEnd = await toEnd(newer);

    // Assert
    expect(olderEnd).toBe('a newer craftory start took over toy');
    expect(newerEnd).toBe('ended');
    expect(scene.cleanups()).toHaveLength(1);
    expect(scene.launchesOf('T-002')).toHaveLength(1);
  });

  it('Given a paused project, When its last run is merged, Then the cleanup waits for the next start', async () => {
    // Arrange
    const sut = start;
    scene = openScene('unmerged');
    cutAt({ when: 'after', line: 4, kind: 'session' });
    await toEnd(sut(scene.run));
    cutAt(undefined);

    // Act
    const paused = sut(scene.run);
    scene.append({ kind: 'pause', origin: 'cli', path: scene.path });
    const pausedEnd = await toEnd(paused);
    const whilePaused = scene.cleanups();
    const end = await toEnd(sut(scene.run));

    // Assert
    expect([pausedEnd, end]).toEqual(['ended', 'ended']);
    expect(whilePaused).toEqual([]);
    expect(scene.cleanups()).toHaveLength(1);
  });

  it.each<Cut>([
    { when: 'after', line: 6, kind: 'done' },
    { when: 'after', line: 10, kind: 'cleanup' },
    { when: 'before', line: 11, kind: 'session' },
    { when: 'after', line: 11, kind: 'session' },
    { when: 'after', line: 12, kind: 'status' },
    { when: 'before', line: 14, kind: 'settled' },
    { when: 'after', line: 14, kind: 'settled' },
  ])(
    'Given craftory killed $when the line $kind of a merge, When it is started again, Then one cleanup is over before one launch',
    async (cut) => {
      // Arrange
      const sut = start;
      scene = openScene('unmerged');
      cutAt(cut);
      const killed = await toEnd(sut(scene.run));
      cutAt(undefined);

      // Act
      const end = await toEnd(sut(scene.run));

      // Assert
      expect(killed).toBe(`killed ${cut.when} ${cut.kind}`);
      expect(end).toBe('ended');
      expect(scene.cleanups()).toHaveLength(1);
      expect(scene.launchesOf('T-001')).toHaveLength(1);
      expect(scene.launchesOf('T-002')).toHaveLength(1);
      expect(scene.earlyLaunches()).toEqual([]);
    },
  );

  it.each([
    { fault: 'is gone', transcript: undefined },
    { fault: 'holds no run key', transcript: '{}\n' },
  ])(
    'Given a run merged by the owner whose transcript $fault, When start goes on, Then it says what is not removed, launches no cleanup and builds the next item',
    async ({ transcript }) => {
      // Arrange
      const sut = start;
      scene = openScene('unmerged', 'OPEN');
      const started = sut(scene.run);
      await nextPolls(1);
      const moved = join(scene.root, 'moved.jsonl');
      if (transcript !== undefined) writeFileSync(moved, transcript);
      moveTranscript(moved);

      // Act
      scene.decide('MERGED');
      const end = await toEnd(started);

      // Assert
      expect(end).toBe('ended');
      expect(scene.printed()).toContain(NOT_REMOVED);
      expect(scene.kinds()).not.toContain('cleanup');
      expect(scene.cleanups()).toEqual([]);
      expect(scene.launchesOf('T-002')).toHaveLength(1);
      expect(readdirSync(runsPath(scene.home))).toHaveLength(
        scene.kinds().filter((kind) => kind === 'launch').length,
      );
    },
  );

  it('Given three runs that the owner merged, When start goes on, Then each one has its own cleanup before the next launch', async () => {
    // Arrange
    const sut = start;
    scene = openScene('refused');

    // Act
    const end = await toEnd(sut(scene.run));

    // Assert
    expect(end).toBe('ended');
    expect(scene.cleanups().map((args) => args[2])).toEqual([
      'toy-cleanup-T-001-2',
      'toy-cleanup-T-002-4',
      'toy-cleanup-T-003-6',
    ]);
    expect(scene.earlyLaunches()).toEqual([]);
  });

  it.each([
    { newer: 'goes on', next: [] },
    {
      newer: 'waits for the next merge',
      next: [
        {
          kind: 'awaiting-merge',
          item: 'T-002',
          url: 'https://example.test/toy/pull/2',
        },
      ],
    },
  ])(
    'Given a newer start that sees the merge while gh answers and $newer, When the older one has its answer, Then it writes no second outcome',
    async ({ next }) => {
      // Arrange
      const sut = start;
      scene = openScene('unmerged', 'OPEN');
      const older = toEnd(sut(scene.run));
      await nextPolls(1);
      scene.decide('MERGED');
      const at = new Date().toISOString();
      const { path } = scene;
      const lines = [
        { kind: 'start', origin: 'cli' },
        { kind: 'done', item: 'T-001' },
        ...next,
      ];
      const meanwhile = join(scene.root, 'meanwhile');
      writeFileSync(
        meanwhile,
        lines
          .map((line) => `${JSON.stringify({ ...line, path, at })}\n`)
          .join(''),
      );
      const gh = readFileSync(scene.run.gh, 'utf8');
      writeFileSync(
        scene.run.gh,
        gh.replace(
          'exec',
          () =>
            `cat '${meanwhile}' >> '${join(scene.home, 'journal')}'; : > '${meanwhile}'\nexec`,
        ),
      );

      // Act
      const end = await older;

      // Assert
      expect(end).toBe('a newer craftory start took over toy');
      expect(scene.kinds().filter((kind) => kind === 'done')).toHaveLength(1);
      expect(scene.cleanups()).toEqual([]);
    },
  );

  it('Given a run that craft merged, When it ends, Then no cleanup is launched', async () => {
    // Arrange
    const sut = start;
    scene = openScene('faithful');

    // Act
    const end = await toEnd(sut(scene.run));

    // Assert
    expect(end).toBe('ended');
    expect(scene.cleanups()).toEqual([]);
  });
});

describe('the approvals of a cleanup', () => {
  let scene: Scene;

  afterEach(() => {
    scene.close();
  });

  it.each([
    { cause: 'discard', push: 'always', words: " 'push=always'" },
    { cause: 'discard', push: 'never', words: " 'push=never'" },
    { cause: 'merge', push: 'always', words: '' },
  ] as const)(
    'Given a project with push=$push and all else approved, When the cleanup of a $cause is launched, Then its guard gets the home and these approvals only:$words',
    ({ cause, push, words }) => {
      // Arrange
      const sut = launchCleanup;
      scene = openScene('lost');
      const { claude, home, project } = scene.run;
      const stateDir = join(scene.root, 'run-b2');
      mkdirSync(stateDir);
      const policy = { propose: 'always', integrate: 'always', push };
      const run = runToClean(scene);

      // Act
      sut(
        {
          claude,
          home,
          project: { ...project, policy },
          stateDir,
        },
        { run, runId: RUN_ID, cause },
      );

      // Assert
      const command = guardCommandIn(scene.cleanups()[0] ?? []);
      expect(command.split(`'${home}'`)[1]).toBe(words);
    },
  );
});

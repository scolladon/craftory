import { ChildProcess, spawn } from 'node:child_process';
import { once } from 'node:events';
import { mkdirSync } from 'node:fs';
import { join } from 'node:path';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { registerProject } from '../src/registry.ts';
import { type Start, start } from '../src/start.ts';
import { caffeinated, running, stubCaffeinate, until } from './caffeinate.ts';
import { keepCheck } from './claude.ts';
import {
  nextPolls,
  openScene,
  PULL_REQUEST,
  type Scene,
  sessionIdOf,
  toEnd,
} from './scene.ts';
import { endTurn, writeStatus } from './session.ts';

const ENTRY = join(import.meta.dirname, '..', 'craftory.ts');
const ARGUMENTS = `-i -w ${process.pid}`;
const ABSENT = '/absent/caffeinate';
const FINISHED = `FINISHED ${PULL_REQUEST}\n`;
const NOT_MERGED = `BLOCKED integrate: not merged ${PULL_REQUEST}\n`;
const POLLS_PER_LOOK = 5;
const MERGE_POLLS = 60;

describe('the machine while craftory start runs', () => {
  let scene: Scene;

  const watched = (): Start => ({
    ...scene.run,
    caffeinate: stubCaffeinate(scene.root),
  });

  const endFirstSession = (status: string): void => {
    const launch = scene.launchesOf('T-001')[0] ?? [];
    endTurn(launch, sessionIdOf(1));
    writeStatus(launch, status);
  };

  const isHeld = (): boolean => running(scene.root).length === 1;
  const isFree = (): boolean => running(scene.root).length === 0;

  afterEach(() => scene.close());

  it('Given a session at work, When start waits for its status, Then the system command runs', async () => {
    // Arrange
    const sut = start;
    scene = openScene('working', 'OPEN');

    // Act
    void sut(watched());

    // Assert
    await until(isHeld);
    expect(caffeinated(scene.root).map(({ args }) => args)).toEqual([
      ARGUMENTS,
    ]);
  });

  it('Given a session that waits for the owner, When start has told the ask, Then the same command still runs', async () => {
    // Arrange
    const sut = start;
    scene = openScene('waiting: sandbox request');

    // Act
    void sut(watched());
    await until(isHeld);
    await nextPolls(POLLS_PER_LOOK + 1);

    // Assert
    expect(scene.kinds()).toContain('ask');
    expect(running(scene.root)).toHaveLength(1);
    expect(caffeinated(scene.root)).toHaveLength(1);
  });

  it('Given a session that has ended, When start waits for the merge of its pull request, Then no command runs until the next session', async () => {
    // Arrange
    const sut = start;
    scene = openScene('working', 'OPEN');
    const started = sut(watched());
    await until(isHeld);

    // Act
    endFirstSession(NOT_MERGED);
    await nextPolls(1);

    // Assert
    await until(isFree);
    expect(scene.kinds()).toContain('awaiting-merge');
    await nextPolls(MERGE_POLLS);
    expect(caffeinated(scene.root)).toHaveLength(1);
    scene.decide('MERGED');
    expect(await toEnd(started)).toBe('ended');
    expect(scene.cleanups()).toHaveLength(1);
    expect(caffeinated(scene.root)).toHaveLength(2);
    await until(isFree);
  });

  it('Given three items whose pull requests are merged, When start builds them, Then one command runs from the first session to the end', async () => {
    // Arrange
    const sut = start;
    scene = openScene('working');
    const started = sut(watched());
    await until(isHeld);
    // A command released too soon ends before it can write its record: count the signals too.
    const kill = vi.spyOn(ChildProcess.prototype, 'kill');

    // Act
    endFirstSession(FINISHED);
    const end = await toEnd(started);

    // Assert
    expect(end).toBe('ended');
    expect(scene.launchesOf('T-003')).toHaveLength(1);
    expect(kill).toHaveBeenCalledTimes(1);
    expect(caffeinated(scene.root)).toHaveLength(1);
    await until(isFree);
  });

  it('Given a session at work, When start throws, Then no command runs any more', async () => {
    // Arrange
    const sut = start;
    scene = openScene('working');
    const started = sut(watched());
    await until(isHeld);

    // Act
    scene.append({ kind: 'start', path: scene.path, origin: 'cli' });
    const end = await toEnd(started);

    // Assert
    expect(end).toBe('a newer craftory start took over toy');
    await until(isFree);
  });

  it('Given a session at work, When craftory is killed by a signal it cannot see, Then the command ends', async () => {
    // Arrange
    const sut = ENTRY;
    scene = openScene('working');
    const { root, path, run } = scene;
    const home = join(root, '.craftory');
    mkdirSync(home);
    keepCheck(home);
    registerProject(home, run.project);
    stubCaffeinate(root);
    const child = spawn(process.execPath, [sut, 'start', 'T-001'], {
      cwd: path,
      env: { HOME: root, PATH: `${root}:${process.env.PATH}` },
      stdio: 'ignore',
    });
    await until(isHeld);

    // Act
    child.kill('SIGKILL');
    await once(child, 'exit');

    // Assert
    await until(isFree);
    expect(caffeinated(root).map(({ args }) => args)).toEqual([
      `-i -w ${child.pid}`,
    ]);
  });

  it('Given a project that does not keep the machine awake, When start builds its items, Then the command is never run', async () => {
    // Arrange
    const sut = start;
    scene = openScene('faithful');
    const project = { ...scene.run.project, keepAwake: 'never' } as const;

    // Act
    const end = await toEnd(sut({ ...watched(), project }));

    // Assert
    expect(end).toBe('ended');
    expect(scene.launchesOf('T-003')).toHaveLength(1);
    expect(caffeinated(scene.root)).toEqual([]);
  });

  it('Given a command that does not exist, When start builds its items, Then one line says why the machine may sleep, and each item is built', async () => {
    // Arrange
    const sut = start;
    scene = openScene('working');
    const started = sut({ ...scene.run, caffeinate: ABSENT });
    const told = `the machine may sleep: spawn ${ABSENT} ENOENT`;
    await until(() => scene.printed().includes(told));

    // Act
    endFirstSession(FINISHED);
    const end = await toEnd(started);

    // Assert
    expect(end).toBe('ended');
    expect(scene.launchesOf('T-003')).toHaveLength(1);
    expect(scene.printed().filter((line) => line === told)).toHaveLength(1);
  });
});

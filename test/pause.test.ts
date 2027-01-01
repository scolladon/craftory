import { once } from 'node:events';
import {
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  realpathSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { launchCraft } from '../src/craft.ts';
import { journalPath, runsPath } from '../src/home.ts';
import { appendEvent, readJournal } from '../src/journal.ts';
import { cutRun } from '../src/pause.ts';
import type { Project } from '../src/registry.ts';
import { start } from '../src/start.ts';
import { createStateDir } from '../src/state-dir.ts';
import { NO_HOLD } from './caffeinate.ts';
import { calls, keepCheck, stubClaude } from './claude.ts';
import { stubGh } from './gh.ts';
import { createAuthor, git, publish, remoteIn } from './git.ts';
import { endProcess, startProcess } from './process.ts';
import { CAPS } from './scene.ts';
import { writeStatus } from './session.ts';

const FULL_ID = '92888960-5d0c-4b7e-9f43-0c7a3f1f5b11';
const POLL_MS = 1000;
const REASON = 'cut by craftory pause --now';

describe('cutRun', () => {
  let root: string;
  let home: string;
  let project: Project;

  const projectIn = (name: string): Project => {
    const path = join(root, name);
    mkdirSync(path, { recursive: true });
    return {
      name,
      path,
      backlog: 'BACKLOG.md',
      engine: 'craft',
      channel: 'remote-control',
      policy: {},
      caps: CAPS,
    };
  };

  const launchOn = (target: Project, mode = 'ok'): string => {
    const claude = stubClaude(root, mode, FULL_ID);
    const stateDir = createStateDir(runsPath(home));
    launchCraft({ claude, home, project: target, item: 'T-001', stateDir });
    return claude;
  };

  const stops = () =>
    calls(root)
      .filter(({ args }) => args[0] === 'stop')
      .map(({ args, cwd }) => ({ args, cwd }));
  const kinds = () => readJournal(journalPath(home)).map(({ kind }) => kind);

  beforeEach(() => {
    root = realpathSync(mkdtempSync(join(tmpdir(), 'craftory-test-')));
    home = join(root, 'home');
    mkdirSync(home);
    keepCheck(home);
    mkdirSync(runsPath(home));
    project = projectIn('toy');
    vi.spyOn(console, 'log').mockReturnValue();
  });

  afterEach(() => {
    vi.useRealTimers();
    vi.restoreAllMocks();
    rmSync(root, { recursive: true, force: true });
  });

  it('Given an item that builds, When its run is cut twice, Then the session is stopped once and the item is blocked', async () => {
    // Arrange
    const sut = cutRun;
    const claude = launchOn(project);

    // Act
    await sut(claude, home, project);
    await sut(claude, home, project);

    // Assert
    expect(stops()).toEqual([
      { args: ['stop', '92888960'], cwd: project.path },
    ]);
    expect(kinds()).toEqual([
      'launch',
      'session',
      'stop',
      'blocked',
      'settled',
    ]);
    expect(readJournal(journalPath(home)).at(2)).toEqual({
      kind: 'stop',
      path: project.path,
      shortId: '92888960',
      cause: 'pause',
      at: expect.any(String),
    });
    expect(readJournal(journalPath(home)).at(-2)).toEqual({
      kind: 'blocked',
      path: project.path,
      item: 'T-001',
      reason: REASON,
      at: expect.any(String),
    });
  });

  it('Given a cut that was killed after it stopped the session, When the run is cut again, Then the item is blocked', async () => {
    // Arrange
    const sut = cutRun;
    const claude = launchOn(project);
    appendEvent(journalPath(home), {
      kind: 'stop',
      path: project.path,
      shortId: '92888960',
      cause: 'pause',
    });

    // Act
    await sut(claude, home, project);

    // Assert
    expect(kinds()).toEqual([
      'launch',
      'session',
      'stop',
      'stop',
      'blocked',
      'settled',
    ]);
  });

  it('Given no run, When the project is cut, Then nothing is called and nothing is journaled', async () => {
    // Arrange
    const sut = cutRun;
    const claude = stubClaude(root, 'ok', FULL_ID);

    // Act
    await sut(claude, home, project);

    // Assert
    expect(readdirSync(root)).not.toContain('calls');
    expect(readdirSync(home)).not.toContain('journal');
  });

  it('Given a run whose status is written, When it is cut, Then the status wins', async () => {
    // Arrange
    const sut = cutRun;
    const claude = launchOn(project);
    writeStatus(calls(root)[0]?.args ?? [], 'BLOCKED no access\n');

    // Act
    await sut(claude, home, project);

    // Assert
    expect(stops()).toEqual([]);
    expect(kinds()).toEqual(['launch', 'session']);
  });

  it('Given a session that writes its status while it is stopped, When its run is cut, Then the status wins', async () => {
    // Arrange
    const sut = cutRun;
    launchOn(project);
    const [stateDir = ''] = readdirSync(runsPath(home));
    const status = join(runsPath(home), stateDir, 'status');
    const claude = join(root, 'claude-that-finishes');
    const script = `#!/bin/sh\n[ "$1" != stop ] || echo FINISHED > '${status}'\n`;
    writeFileSync(claude, script, { mode: 0o755 });

    // Act
    await sut(claude, home, project);

    // Assert
    expect(readFileSync(status, 'utf8')).toBe('FINISHED\n');
    expect(kinds()).toEqual(['launch', 'session', 'stop']);
  });

  it('Given a run of another project, When the project is cut, Then that run is left alone', async () => {
    // Arrange
    const sut = cutRun;
    const claude = launchOn(projectIn('other'));

    // Act
    await sut(claude, home, project);

    // Assert
    expect(stops()).toEqual([]);
    expect(kinds()).toEqual(['launch', 'session']);
  });

  it('Given a session that cannot be stopped, When its run is cut, Then it throws and the run stays open', async () => {
    // Arrange
    const sut = cutRun;
    const claude = launchOn(project, 'unstoppable');

    // Act / Assert
    await expect(sut(claude, home, project)).rejects.toThrow('Command failed');
    expect(kinds()).toEqual(['launch', 'session']);
  });

  it('Given a session that is still exiting and a process it left, When its run is cut, Then the item is blocked at once and the process is ended after the exit', async () => {
    // Arrange
    const sut = cutRun;
    launchOn(project);
    const session = startProcess();
    const claude = stubClaude(root, 'ok', FULL_ID, session.pid);
    const [stateDir = ''] = readdirSync(runsPath(home));
    const left = startProcess({
      CRAFT_DRIVER_STATE: join(runsPath(home), stateDir),
    });
    const exit = once(left.child, 'exit');

    // Act
    const cut = sut(claude, home, project);
    const atOnce = kinds();
    await new Promise((resolve) => setImmediate(resolve));
    const whileItExits = kinds();
    await endProcess(session);
    await cut;

    // Assert
    expect(atOnce).toEqual(['launch', 'session', 'stop', 'blocked']);
    expect(whileItExits).toEqual(atOnce);
    expect(readJournal(journalPath(home)).at(-2)).toEqual(
      expect.objectContaining({ kind: 'leftover', pid: left.pid }),
    );
    expect(await exit).toEqual([null, 'SIGKILL']);
  });

  it('Given a start that waits for the hand-off, When the run is cut, Then start fails on the blocked item and looks at the session no more', async () => {
    // Arrange
    const sut = cutRun;
    const path = join(root, 'clone');
    publish(createAuthor(root, 'main'), 'BACKLOG.md', '- [ ] **T-001** Item\n');
    git(root, 'clone', remoteIn(root), path);
    const cloned = { ...project, path };
    const claude = stubClaude(root, 'ok', FULL_ID);
    vi.useFakeTimers({ toFake: ['Date', 'setTimeout'] });
    const ended = expect(
      start({
        ...NO_HOLD,
        claude,
        gh: stubGh(root),
        home,
        project: cloned,
        item: 'T-001',
      }),
    ).rejects.toThrow(`T-001 is blocked: ${REASON}`);
    await vi.advanceTimersByTimeAsync(0);

    // Act
    await sut(claude, home, cloned);
    await vi.advanceTimersByTimeAsync(POLL_MS);
    await ended;
    stubClaude(root, 'exited', FULL_ID);
    await vi.advanceTimersByTimeAsync(20 * POLL_MS);

    // Assert
    expect(calls(root).map(({ args }) => args[0])).toEqual([
      '--bg',
      'agents',
      'agents',
      'stop',
    ]);
    expect(console.log).not.toHaveBeenCalledWith(
      expect.stringContaining('is dead'),
    );
    expect(stops()).toEqual([{ args: ['stop', '92888960'], cwd: path }]);
    expect(kinds()).toEqual([
      'start',
      'backlog',
      'launch',
      'session',
      'stop',
      'blocked',
      'settled',
      'state',
    ]);
  });
});

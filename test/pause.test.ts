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
import { readJournal } from '../src/journal.ts';
import { cutRun } from '../src/pause.ts';
import type { Project } from '../src/registry.ts';
import { start } from '../src/start.ts';
import { createStateDir } from '../src/state-dir.ts';
import { calls, stubClaude } from './claude.ts';
import { stubGh } from './gh.ts';
import { createAuthor, git, publish, remoteIn } from './git.ts';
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
    mkdirSync(runsPath(home));
    project = projectIn('toy');
    vi.spyOn(console, 'log').mockReturnValue();
  });

  afterEach(() => {
    vi.useRealTimers();
    vi.restoreAllMocks();
    rmSync(root, { recursive: true, force: true });
  });

  it('Given an item that builds, When its run is cut twice, Then the session is stopped once and the item is blocked', () => {
    // Arrange
    const sut = cutRun;
    const claude = launchOn(project);

    // Act
    sut(claude, home, project);
    sut(claude, home, project);

    // Assert
    expect(stops()).toEqual([
      { args: ['stop', '92888960'], cwd: project.path },
    ]);
    expect(kinds()).toEqual(['launch', 'session', 'blocked']);
    expect(readJournal(journalPath(home)).at(-1)).toEqual({
      kind: 'blocked',
      path: project.path,
      item: 'T-001',
      reason: REASON,
      at: expect.any(String),
    });
  });

  it('Given no run, When the project is cut, Then nothing is called and nothing is journaled', () => {
    // Arrange
    const sut = cutRun;
    const claude = stubClaude(root, 'ok', FULL_ID);

    // Act
    sut(claude, home, project);

    // Assert
    expect(readdirSync(root)).not.toContain('calls');
    expect(readdirSync(home)).not.toContain('journal');
  });

  it('Given a run whose status is written, When it is cut, Then the status wins', () => {
    // Arrange
    const sut = cutRun;
    const claude = launchOn(project);
    writeStatus(calls(root)[0]?.args ?? [], 'BLOCKED no access\n');

    // Act
    sut(claude, home, project);

    // Assert
    expect(stops()).toEqual([]);
    expect(kinds()).toEqual(['launch', 'session']);
  });

  it('Given a session that writes its status while it is stopped, When its run is cut, Then the status wins', () => {
    // Arrange
    const sut = cutRun;
    launchOn(project);
    const [stateDir = ''] = readdirSync(runsPath(home));
    const status = join(runsPath(home), stateDir, 'status');
    const claude = join(root, 'claude-that-finishes');
    const script = `#!/bin/sh\necho FINISHED > '${status}'\n`;
    writeFileSync(claude, script, { mode: 0o755 });

    // Act
    sut(claude, home, project);

    // Assert
    expect(readFileSync(status, 'utf8')).toBe('FINISHED\n');
    expect(kinds()).toEqual(['launch', 'session']);
  });

  it('Given a run of another project, When the project is cut, Then that run is left alone', () => {
    // Arrange
    const sut = cutRun;
    const claude = launchOn(projectIn('other'));

    // Act
    sut(claude, home, project);

    // Assert
    expect(stops()).toEqual([]);
    expect(kinds()).toEqual(['launch', 'session']);
  });

  it('Given a session that cannot be stopped, When its run is cut, Then it throws and the run stays open', () => {
    // Arrange
    const sut = cutRun;
    const claude = launchOn(project, 'unstoppable');

    // Act / Assert
    expect(() => sut(claude, home, project)).toThrow('Command failed');
    expect(kinds()).toEqual(['launch', 'session']);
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
        claude,
        gh: stubGh(root),
        home,
        project: cloned,
        item: 'T-001',
      }),
    ).rejects.toThrow(`T-001 is blocked: ${REASON}`);
    await vi.advanceTimersByTimeAsync(0);

    // Act
    sut(claude, home, cloned);
    await vi.advanceTimersByTimeAsync(POLL_MS);
    await ended;
    stubClaude(root, 'exited', FULL_ID);
    await vi.advanceTimersByTimeAsync(20 * POLL_MS);

    // Assert
    expect(calls(root).map(({ args }) => args[0])).toEqual([
      '--bg',
      'agents',
      'stop',
    ]);
    expect(console.log).not.toHaveBeenCalledWith(
      expect.stringContaining('is dead'),
    );
    expect(stops()).toEqual([{ args: ['stop', '92888960'], cwd: path }]);
    expect(kinds()).toEqual(['start', 'launch', 'session', 'blocked', 'state']);
  });
});

import { once } from 'node:events';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { endProcess, exited, processesOf } from '../src/processes.ts';
import * as own from './process.ts';

const VARIABLE = 'CRAFT_DRIVER_STATE';
const STATE_DIR = '/home of tests/run-a1B2c3';

describe('processes', () => {
  const started: own.Started[] = [];
  const run = (...given: Parameters<typeof own.startProcess>): own.Started => {
    const one = own.startProcess(...given);
    started.push(one);
    return one;
  };

  afterEach(async () => {
    vi.useRealTimers();
    vi.restoreAllMocks();
    for (const one of started.splice(0)) await own.endProcess(one);
  });

  it('Given a process that runs, When it is ended, Then it is killed', async () => {
    // Arrange
    const sut = endProcess;
    const { child, pid } = run();
    const exit = once(child, 'exit');

    // Act
    sut(pid);

    // Assert
    expect(await exit).toEqual([null, 'SIGKILL']);
  });

  it('Given a process that is gone, When it is ended, Then nothing is thrown', () => {
    // Arrange
    const sut = endProcess;
    const kill = vi.spyOn(process, 'kill').mockImplementation(() => {
      throw new Error('kill ESRCH');
    });

    // Act
    sut(4343);

    // Assert
    expect(kill).toHaveBeenCalledExactlyOnceWith(4343, 'SIGKILL');
  });

  it('Given a process of the run, one of another run, one of another variable, one whose arguments name the directory and one with no sign, When the processes of the run are read, Then only the first is there, with its command and no environment', () => {
    // Arrange
    const sut = processesOf;
    const left = run({ [VARIABLE]: STATE_DIR, SECRET: 'x' }, 'left');
    run({ [VARIABLE]: `${STATE_DIR}X` });
    run({ [`X${VARIABLE}`]: STATE_DIR });
    run({}, `${VARIABLE}=${STATE_DIR}`);
    run();

    // Act
    const result = sut(STATE_DIR);

    // Assert
    expect(result).toEqual([
      { pid: left.pid, command: expect.stringMatching(/60_000\) left$/) },
    ]);
  });

  it('Given a process that runs, When its exit is awaited, Then it is seen within a poll of the exit and not before', async () => {
    // Arrange
    const sut = exited;
    const one = run();
    vi.useFakeTimers({ toFake: ['setTimeout'] });
    const seen = vi.fn();
    const wait = sut(one.pid).then(seen);

    // Act / Assert
    await vi.advanceTimersByTimeAsync(5000);
    expect(seen).not.toHaveBeenCalled();
    await own.endProcess(one);
    await vi.advanceTimersByTimeAsync(100);
    expect(seen).toHaveBeenCalledOnce();
    await wait;
  });

  it('Given no pid, When the exit is awaited, Then nothing is waited for', async () => {
    // Arrange
    const sut = exited;
    vi.useFakeTimers({ toFake: ['setTimeout'] });

    // Act
    await sut(undefined);

    // Assert
    expect(vi.getTimerCount()).toBe(0);
  });
});

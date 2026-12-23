import { once } from 'node:events';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { endProcess } from '../src/processes.ts';
import * as own from './process.ts';

describe('processes', () => {
  const started: own.Started[] = [];
  const run = (...given: Parameters<typeof own.startProcess>): own.Started => {
    const one = own.startProcess(...given);
    started.push(one);
    return one;
  };

  afterEach(async () => {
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
});

import { type ChildProcess, spawn } from 'node:child_process';
import { once } from 'node:events';

const IDLE = 'setTimeout(() => {}, 60_000)';

export type Started = { readonly child: ChildProcess; readonly pid: number };

// By pid, the processes a test may signal. The guard of the tests refuses the others.
export const started = new Map<number, Started>();

export const startProcess = (
  env: Readonly<Record<string, string>> = {},
  ...args: readonly string[]
): Started => {
  const child = spawn(process.execPath, ['-e', IDLE, ...args], {
    env: { PATH: process.env.PATH, ...env },
    stdio: 'ignore',
  });
  if (child.pid === undefined) throw new Error('the process did not start');
  const one = { child, pid: child.pid };
  started.set(child.pid, one);
  return one;
};

export const endProcess = async ({ child }: Started): Promise<void> => {
  if (child.exitCode !== null || child.signalCode !== null) return;
  const exit = once(child, 'exit');
  child.kill('SIGKILL');
  await exit;
};

export const endStarted = async (): Promise<void> => {
  for (const one of started.values()) await endProcess(one);
  started.clear();
};

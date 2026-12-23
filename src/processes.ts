import { execFileSync } from 'node:child_process';
import { delay } from './delay.ts';
import { stateDirSetting } from './session-settings.ts';

type Process = { readonly pid: number; readonly command: string };

const EXIT_POLL_MS = 100;
const WITH_ENVIRONMENT = 'axeww';
const WITHOUT_ENVIRONMENT = 'axww';
const LISTED = /^ *(\d+) (.*)$/gm;

// False when no process has this pid any more. The signal 0 only tests the pid.
const signal = (pid: number, name: 0 | 'SIGKILL'): boolean => {
  try {
    return process.kill(pid, name);
  } catch {
    return false;
  }
};

export const exited = async (pid: number | undefined): Promise<void> => {
  while (pid !== undefined && signal(pid, 0)) await delay(EXIT_POLL_MS);
};

const listed = (selection: string): ReadonlyMap<number, string> => {
  const output = execFileSync('ps', [selection, '-o', 'pid=,command='], {
    encoding: 'utf8',
    maxBuffer: Number.POSITIVE_INFINITY,
  });
  return new Map(
    [...output.matchAll(LISTED)].map(([, pid, line = '']) => [
      Number(pid),
      line,
    ]),
  );
};

// A process that only names the directory in its arguments is not one of the run.
export const processesOf = (stateDir: string): readonly Process[] => {
  const sign = ` ${stateDirSetting(stateDir)} `;
  const full = listed(WITH_ENVIRONMENT);
  return [...listed(WITHOUT_ENVIRONMENT)]
    .map(([pid, command]) => ({ pid, command }))
    .filter(({ pid, command }) =>
      `${full.get(pid)?.slice(command.length)} `.includes(sign),
    );
};

export const endProcess = (pid: number): void => {
  signal(pid, 'SIGKILL');
};

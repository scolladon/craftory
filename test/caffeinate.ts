import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { setImmediate } from 'node:timers/promises';

const RECORD_FILE = 'caffeinate-calls';
const LIMIT_MS = 20_000;

export type Held = { readonly pid: number; readonly args: string };

// For a scene that does not look at the command: it ends at once and leaves no process behind.
export const NO_HOLD = { caffeinate: '/usr/bin/true' } as const;

// As the real one, it ends with the process that -w names. It also ends with the scene, whose start may never end.
export const stubCaffeinate = (root: string): string => {
  const caffeinate = join(root, 'caffeinate');
  const record = join(root, RECORD_FILE);
  writeFileSync(
    caffeinate,
    `#!/bin/sh\necho "$$ $*" >> '${record}'\nwhile [ -e '${record}' ] && kill -0 "$3" 2>/dev/null; do sleep 0.1; done\n`,
    { mode: 0o755 },
  );
  return caffeinate;
};

// The commands that ran, the ended ones included.
export const caffeinated = (root: string): readonly Held[] => {
  const record = join(root, RECORD_FILE);
  if (!existsSync(record)) return [];
  return readFileSync(record, 'utf8')
    .split('\n')
    .slice(0, -1)
    .map((line) => {
      const [pid = '', ...args] = line.split(' ');
      return { pid: Number(pid), args: args.join(' ') };
    });
};

const isRunning = ({ pid }: Held): boolean => {
  try {
    return process.kill(pid, 0);
  } catch (error) {
    if (error instanceof Error && 'code' in error && error.code === 'ESRCH')
      return false;
    throw error;
  }
};

export const running = (root: string): readonly Held[] =>
  caffeinated(root).filter(isRunning);

// A process starts and ends in real time: the clock of the test must not move for it.
export const until = async (isSo: () => boolean): Promise<void> => {
  const limit = performance.now() + LIMIT_MS;
  while (!isSo()) {
    if (performance.now() > limit) throw new Error(`never so: ${isSo}`);
    await setImmediate();
  }
};

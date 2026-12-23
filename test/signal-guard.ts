import { afterEach, expect } from 'vitest';
import { startedPids } from './process.ts';

const kill = process.kill.bind(process);
const refused: number[] = [];

// A wrong match in the code, or a mutant of it, must never reach a process of the machine.
process.kill = (pid, signal) => {
  if (signal === 0 || startedPids.has(pid)) return kill(pid, signal);
  refused.push(pid);
  throw new Error(`the tests did not start the process ${pid}`);
};

afterEach(() => {
  expect(refused.splice(0)).toEqual([]);
});

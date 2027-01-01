import { type ChildProcess, spawn } from 'node:child_process';
import { printable } from './printable.ts';

export type Awake = {
  readonly hold: () => void;
  readonly release: () => void;
};

const causeOf = (error: unknown): string =>
  error instanceof Error ? error.message : String(error);

const tellNotHeld = (error: unknown): void =>
  console.log(printable(`the machine may sleep: ${causeOf(error)}`));

// The command ends by itself when craftory does, whatever ends it.
const started = (caffeinate: string): ChildProcess | undefined => {
  try {
    return spawn(caffeinate, ['-i', '-w', String(process.pid)], {
      stdio: 'ignore',
    }).on('error', tellNotHeld);
  } catch (error) {
    // Node emits an event for some causes, and throws for the others.
    tellNotHeld(error);
    return undefined;
  }
};

export const awakeBy = (caffeinate: string): Awake => {
  let child: ChildProcess | undefined;
  return {
    hold: () => {
      child ??= started(caffeinate);
    },
    release: () => {
      // A signal to a child that did not start reaches the process group of craftory.
      if (child?.pid !== undefined) child.kill();
      child = undefined;
    },
  };
};

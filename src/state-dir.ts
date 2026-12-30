import {
  lstatSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
} from 'node:fs';
import { join } from 'node:path';
import { runsPath } from './home.ts';

const RUN_DIR_PREFIX = 'run-';
const STATUS_FILE = 'status';
const JOIN_FILE = 'resume.prompt';
const RATIONALE_FILE = 'next.md';
const PROMPT_FILE = 'next.prompt';

export type Election = {
  readonly stateDir: string;
  readonly rationale: string;
  readonly prompt: string;
};

const holds = (stateDir: string, file: string): boolean =>
  lstatSync(join(stateDir, file), { throwIfNoEntry: false }) !== undefined;

const read = (stateDir: string, file: string): string =>
  readFileSync(join(stateDir, file), 'utf8');

export const createStateDir = (parent: string): string =>
  mkdtempSync(join(parent, RUN_DIR_PREFIX));

export const newStateDir = (home: string): string => {
  const runs = runsPath(home);
  mkdirSync(runs, { recursive: true });
  return createStateDir(runs);
};

export const holdsStatus = (stateDir: string): boolean =>
  holds(stateDir, STATUS_FILE);

export const readStatus = (stateDir: string): string =>
  read(stateDir, STATUS_FILE);

export const removeStatus = (stateDir: string): void =>
  rmSync(join(stateDir, STATUS_FILE), { force: true });

// What a session that yielded leaves for the one after it.
export const readJoinPrompt = (stateDir: string): string | undefined =>
  holds(stateDir, JOIN_FILE) ? read(stateDir, JOIN_FILE) : undefined;

// The status goes first: left alone, it would read as a yield that names no run.
export const removeYield = (stateDir: string): void => {
  removeStatus(stateDir);
  rmSync(join(stateDir, JOIN_FILE), { force: true });
};

export const readElection = (stateDir: string): Election | undefined => {
  if (!holds(stateDir, PROMPT_FILE)) return undefined;
  return {
    stateDir,
    rationale: read(stateDir, RATIONALE_FILE),
    prompt: read(stateDir, PROMPT_FILE),
  };
};

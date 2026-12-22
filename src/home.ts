import { lstatSync, mkdirSync } from 'node:fs';
import { dirname, join } from 'node:path';

const GIT_ENTRY = '.git';
const OWNER_ONLY_DIR = 0o700;
const JOURNAL_FILE = 'journal';
const RUNS_SUFFIX = '-runs';

export const journalPath = (home: string): string => join(home, JOURNAL_FILE);

export const runsPath = (home: string): string => `${home}${RUNS_SUFFIX}`;

const holdsGitEntry = (dir: string): boolean =>
  lstatSync(join(dir, GIT_ENTRY), { throwIfNoEntry: false }) !== undefined;

const insideWorkTree = (path: string): boolean => {
  if (holdsGitEntry(path)) return true;
  const parent = dirname(path);
  return parent !== path && insideWorkTree(parent);
};

export const openHome = (home: string): void => {
  if (insideWorkTree(home))
    throw new Error(`craftory home is inside a git work tree: ${home}`);
  mkdirSync(home, { recursive: true, mode: OWNER_ONLY_DIR });
};

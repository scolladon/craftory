import { createHash } from 'node:crypto';
import {
  chmodSync,
  copyFileSync,
  type Dirent,
  lstatSync,
  mkdirSync,
  readdirSync,
  readFileSync,
} from 'node:fs';
import { basename, dirname, join, relative } from 'node:path';
import type { Transition } from './journal.ts';

type HookedRun = { readonly stateDir: string; readonly hooks?: string };
type NamedRun = HookedRun & {
  readonly path: string;
  readonly item: string;
  readonly name: string;
};

export const RECORDER_ENTRY = 'record-event.ts';
export const GUARD_ENTRY = 'guard-call.ts';
// The two entries, each file they import, and the manifest that makes them ES modules.
const HOOK_FILES = [
  'package.json',
  RECORDER_ENTRY,
  GUARD_ENTRY,
  'src/recorder.ts',
  'src/guard.ts',
  'src/ai-trace.ts',
  'src/shell-text.ts',
];
const CHECKOUT = join(import.meta.dirname, '..');
const COPIES = 'hooks';
const READ_ONLY = 0o444;
const DIGEST = 'sha256';
const LINE_END = '\n';

export const hookCopyPath = (home: string, stateDir: string): string =>
  join(home, COPIES, basename(stateDir));

export const copyHooks = (home: string, stateDir: string): void => {
  for (const file of HOOK_FILES) {
    const copied = join(hookCopyPath(home, stateDir), file);
    mkdirSync(dirname(copied), { recursive: true });
    copyFileSync(join(CHECKOUT, file), copied);
    chmodSync(copied, READ_ONLY);
  }
};

// Node runs a linked file from its real path, with what it imports there: a link has no content of its own.
const heldAs = (
  copy: string,
  entry: Dirent,
): readonly [string, string | null] => {
  const path = join(entry.parentPath, entry.name);
  return [
    relative(copy, path),
    entry.isFile() ? readFileSync(path, 'latin1') : null,
  ];
};

// A link can lead back into the copy or out of it: the walk of one may never end.
const entriesIn = (directory: string): readonly Dirent[] => {
  if (!lstatSync(directory).isDirectory())
    throw new Error(`not a directory: ${directory}`);
  return readdirSync(directory, { withFileTypes: true }).flatMap((entry) =>
    entry.isDirectory() ? entriesIn(join(directory, entry.name)) : [entry],
  );
};

// The files that are there, not the ones craftory copies today: an older copy may hold others.
export const hookHash = (home: string, stateDir: string): string => {
  const copy = hookCopyPath(home, stateDir);
  const files = entriesIn(copy)
    .map((entry) => JSON.stringify(heldAs(copy, entry)))
    .sort();
  return createHash(DIGEST).update(files.join(LINE_END)).digest('hex');
};

const holdsHash = (home: string, stateDir: string, hash: string): boolean => {
  try {
    return hookHash(home, stateDir) === hash;
  } catch {
    // A copy that is gone, linked or unreadable is not the one of the launch.
    return false;
  }
};

// A run launched before the hooks were copied has no hash: nothing tells a change.
export const isHookCopyChanged = (
  home: string,
  { stateDir, hooks }: HookedRun,
): boolean => hooks !== undefined && !holdsHash(home, stateDir, hooks);

export const changedCopyHalt = (
  home: string,
  run: NamedRun,
): Transition | undefined => {
  if (!isHookCopyChanged(home, run)) return undefined;
  const { path, item, name } = run;
  const reason = `the hook copy of ${name} changed`;
  return { kind: 'halted', path, item, reason };
};

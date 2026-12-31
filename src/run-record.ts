import { execFileSync } from 'node:child_process';
import { existsSync, linkSync, lstatSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { runIdIfAny } from './craft.ts';
import type { Run } from './hand-off.ts';

const COMMON_DIRECTORY = [
  'rev-parse',
  '--path-format=absolute',
  '--git-common-dir',
];
const RECORDS_DIRECTORY = 'craft-runs';
const KEPT_FILE = 'run-record.md';
// Each line opens with the run id and the phase that wrote it. A phase can end after another one began.
const PHASE_START = /^\S+ ([a-z][a-z0-9-]*) PHASE-START\(\1\): \S+$/;
const CROSSED = /^\S+ ([a-z][a-z0-9-]*) BOUNDARY-CROSSED\(\1\): (.+)$/;
const COMPACTED = 'compacted';
const LINE_END = '\n';

// What came of the boundary before this phase, as craft wrote it.
export type Outcome = { readonly phase: string; readonly outcome: string };

const recordFile = (checkout: string, runId: string): string => {
  const directory = execFileSync('git', COMMON_DIRECTORY, {
    cwd: checkout,
    encoding: 'utf8',
  }).trimEnd();
  return join(directory, RECORDS_DIRECTORY, `${runId}.md`);
};

// craft removes the record of a run that it closed. A read of a pipe may never end.
const textOf = (file: string): string | undefined => {
  try {
    return lstatSync(file).isFile() ? readFileSync(file, 'utf8') : undefined;
  } catch {
    // A record that is gone or unreadable says nothing of its run.
    return undefined;
  }
};

export const recordOf = (checkout: string, runId: string): string | undefined =>
  textOf(recordFile(checkout, runId));

export const runRecord = (
  home: string,
  run: Pick<Run, 'path' | 'fullId' | 'at'>,
): string | undefined => {
  const runId = runIdIfAny(home, run);
  return runId === undefined ? undefined : recordOf(run.path, runId);
};

// A second name in the state directory of the run: craft writes in the same file, and removes only its own name.
export const keepRecord = (
  home: string,
  run: Pick<Run, 'path' | 'fullId' | 'at' | 'joins' | 'stateDir' | 'cleans'>,
): void => {
  const kept = join(run.stateDir, KEPT_FILE);
  if (run.cleans !== undefined || existsSync(kept)) return;
  try {
    const runId = runIdIfAny(home, run);
    if (runId !== undefined) linkSync(recordFile(run.path, runId), kept);
  } catch {
    // No record yet, one on another file system, a transcript that cannot be read, or a repository that git refuses.
    // A session can cause each of them: its watch goes on, and the boundaries of the run are told as not recorded.
  }
};

export const readKeptRecord = (stateDir: string): string | undefined =>
  textOf(join(stateDir, KEPT_FILE));

export const outcomesIn = (record: string): readonly Outcome[] =>
  record.split(LINE_END).flatMap((line) => {
    const [, phase = '', outcome] = CROSSED.exec(line) ?? [];
    return outcome === undefined ? [] : [{ phase, outcome }];
  });

export const isCompacted = ({ outcome }: Outcome): boolean =>
  outcome.startsWith(COMPACTED);

export const phaseIn = (record: string): string | undefined =>
  record
    .split(LINE_END)
    .flatMap((line) => PHASE_START.exec(line)?.[1] ?? [])
    .at(-1);

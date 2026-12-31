import { execFileSync } from 'node:child_process';
import { lstatSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { runIdIfAny } from './craft.ts';
import type { Run } from './hand-off.ts';

const COMMON_DIRECTORY = [
  'rev-parse',
  '--path-format=absolute',
  '--git-common-dir',
];
const RECORDS_DIRECTORY = 'craft-runs';
// Each line opens with the run id and the phase that wrote it. A phase can end after another one began.
const PHASE_START = /^\S+ ([a-z][a-z0-9-]*) PHASE-START\(\1\): \S+$/;
const LINE_END = '\n';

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

export const phaseIn = (record: string): string | undefined =>
  record
    .split(LINE_END)
    .flatMap((line) => PHASE_START.exec(line)?.[1] ?? [])
    .at(-1);

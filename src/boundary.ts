import { execFileSync } from 'node:child_process';
import { readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { runIdIfAny } from './craft.ts';
import type { Run } from './hand-off.ts';

const COMMON_DIRECTORY = [
  'rev-parse',
  '--path-format=absolute',
  '--git-common-dir',
];
const RECORDS_DIRECTORY = 'craft-runs';
// The last line of the record. Each line opens with the run id and the phase that wrote it.
const PENDING = /\n\S+ \S+ BOUNDARY\([a-z][a-z0-9-]*\): (?:compact|split)\n$/;

const recordOf = (checkout: string, runId: string): string => {
  const directory = execFileSync('git', COMMON_DIRECTORY, {
    cwd: checkout,
    encoding: 'utf8',
  }).trimEnd();
  return join(directory, RECORDS_DIRECTORY, `${runId}.md`);
};

// craft removes the record of a run that it closed.
export const isAtBoundary = (
  home: string,
  run: Pick<Run, 'path' | 'fullId' | 'at'>,
): boolean => {
  const runId = runIdIfAny(home, run);
  if (runId === undefined) return false;
  const record = recordOf(run.path, runId);
  if (statSync(record, { throwIfNoEntry: false }) === undefined) return false;
  return PENDING.test(readFileSync(record, 'utf8'));
};

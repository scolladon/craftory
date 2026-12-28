import type { Run } from './hand-off.ts';
import { runRecord } from './run-record.ts';

// The last line of the record. Each line opens with the run id and the phase that wrote it.
const PENDING = /\n\S+ \S+ BOUNDARY\([a-z][a-z0-9-]*\): (?:compact|split)\n$/;

// With no record there is no sign of a boundary: the owner is then told of the wait.
export const isAtBoundary = (
  home: string,
  run: Pick<Run, 'path' | 'fullId' | 'at'>,
): boolean => PENDING.test(runRecord(home, run) ?? '');

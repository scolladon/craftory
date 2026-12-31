import { runIdIfAny } from './craft.ts';
import { linesOf, type Run } from './hand-off.ts';
import type { JournalEvent } from './journal.ts';
import { recordOf } from './run-record.ts';

export type Boundary = {
  readonly runId: string;
  // The phase after the boundary.
  readonly phase: string;
  readonly mode: string;
};

type AtBoundary = Pick<Run, 'path' | 'fullId' | 'at' | 'joins'>;

// The last line of the record. Each line opens with the run id and the phase that wrote it.
const PENDING = /\n(\S+) \S+ BOUNDARY\(([a-z][a-z0-9-]*)\): (compact|split)\n$/;

// With no record, or a line of another run, there is no sign of a boundary: the owner is then told of the wait.
const pendingBoundary = (
  home: string,
  run: AtBoundary,
): Boundary | undefined => {
  const runId = runIdIfAny(home, run);
  if (runId === undefined) return undefined;
  const record = recordOf(run.path, runId) ?? '';
  const [, opening, phase, mode] = PENDING.exec(record) ?? [];
  if (opening !== runId || phase === undefined || mode === undefined)
    return undefined;
  return { runId, phase, mode };
};

const yieldedPhase = (event: JournalEvent): string | undefined =>
  event.kind === 'status' && event.status.kind === 'yielded'
    ? event.status.phase
    : undefined;

const wasResumed = (
  lines: readonly JournalEvent[],
  { fullId }: AtBoundary,
  { phase }: Boundary,
): boolean =>
  lines.some(
    (line) =>
      line.kind === 'resume' &&
      line.fullId === fullId &&
      line.boundary === phase,
  );

// Only the last yield counts: a run built again can have the id of the one before it.
const wasJoined = (
  lines: readonly JournalEvent[],
  { joins }: AtBoundary,
  { phase }: Boundary,
): boolean =>
  joins !== undefined &&
  lines.map(yieldedPhase).findLast((yielded) => yielded !== undefined) ===
    phase;

// craftory goes on with the run once at each boundary.
const isPassed = (
  home: string,
  run: AtBoundary,
  boundary: Boundary,
): boolean => {
  const lines = linesOf(home, run.path);
  return wasResumed(lines, run, boundary) || wasJoined(lines, run, boundary);
};

// The boundary where craftory still has to go on with the run, if nothing else does.
export const awaitedBoundary = (
  home: string,
  run: AtBoundary,
): Boundary | undefined => {
  const boundary = pendingBoundary(home, run);
  return boundary === undefined || isPassed(home, run, boundary)
    ? undefined
    : boundary;
};

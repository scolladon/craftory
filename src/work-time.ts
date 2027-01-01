import { CLOSINGS } from './hand-off.ts';
import type { JournalEvent } from './journal.ts';

export type WorkTime = {
  // With the wait in it: the cuts lines already written hold it so. The view takes it out.
  readonly workMs: number;
  // The part of it with an ask pending.
  readonly waitMs: number;
};

type Span = { readonly from: number; readonly to: number };

const ENDS: readonly string[] = [
  ...CLOSINGS,
  'settled',
  'launch',
  'cleanup',
  'retry',
];

const timeOf = ({ at }: JournalEvent): number => Date.parse(at);

// A retry line has no item: its state directory names the run it opens again.
const attemptsOf = (
  lines: readonly JournalEvent[],
  item: string,
): readonly Span[] => {
  const launches = lines
    .filter((line) => line.kind === 'launch')
    .filter((line) => line.item === item);
  const stateDirs = launches.map(({ stateDir }) => stateDir);
  return lines.flatMap((line, index) => {
    const isOpened =
      (line.kind === 'launch' || line.kind === 'retry') &&
      stateDirs.includes(line.stateDir);
    const end = lines.slice(index + 1).find(({ kind }) => ENDS.includes(kind));
    return isOpened && end ? [{ from: timeOf(line), to: timeOf(end) }] : [];
  });
};

const asksIn = (lines: readonly JournalEvent[]): readonly Span[] => {
  const ends = lines.filter((line) => line.kind === 'ask-ended');
  return lines
    .filter((line) => line.kind === 'ask')
    .map(({ fullId, since }) => {
      const end = ends.find(
        (line) => line.fullId === fullId && line.since === since,
      );
      return { from: Date.parse(since), to: end ? timeOf(end) : Infinity };
    });
};

// An ask that no line ends before the attempt does ends with it: the time up to a retry is no wait.
const waitsIn = ({ from, to }: Span, asks: readonly Span[]): readonly Span[] =>
  asks
    .filter((ask) => ask.from >= from)
    .map((ask) => ({ from: ask.from, to: Math.min(ask.to, to) }));

const lengthOf = (spans: readonly Span[]): number =>
  spans.reduce((sum, { from, to }) => sum + to - from, 0);

// The time that at least one of them covers.
const coveredBy = (spans: readonly Span[]): number =>
  spans
    .toSorted((one, other) => one.from - other.from)
    .reduce(
      ({ length, until }, { from, to }) => ({
        length: length + Math.max(0, to - Math.max(from, until)),
        until: Math.max(until, to),
      }),
      { length: 0, until: 0 },
    ).length;

// The lines of one project.
export const workTimeOf = (
  lines: readonly JournalEvent[],
  item: string,
): WorkTime => {
  const attempts = attemptsOf(lines, item);
  const asks = asksIn(lines);
  return {
    workMs: lengthOf(attempts),
    waitMs: coveredBy(attempts.flatMap((attempt) => waitsIn(attempt, asks))),
  };
};

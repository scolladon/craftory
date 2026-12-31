import { isSize, type Size } from './backlog.ts';
import { type CutMode, launchedCutMode } from './cut-mode.ts';
import { linesOf } from './hand-off.ts';
import { journalPath } from './home.ts';
import { appendEvent, type JournalEvent } from './journal.ts';
import { knownSum, spendOf } from './meter.ts';
import { type Outcome, outcomesIn, readKeptRecord } from './run-record.ts';
import type { Scope } from './scheduler.ts';
import { type WorkTime, workTimeOf } from './work-time.ts';

// The journal is JSON: a figure that is undefined is not in the line.
export type RunCuts = {
  // None on a run launched before there were cut modes.
  readonly mode?: CutMode | undefined;
  // One for each launch line of the run. Null is no window.
  readonly windows: readonly (number | null)[];
  // None when the record of the run was not kept: that is not a run with no boundary.
  readonly boundaries?: readonly Outcome[] | undefined;
};

export type ItemCuts = WorkTime & {
  readonly item: string;
  // None when the backlog gives no known size.
  readonly size?: Size | undefined;
  // One for each state directory, in order.
  readonly runs: readonly RunCuts[];
  readonly sessions: number;
  // None when a session has no transcript: that is not zero.
  readonly tokens?: number | undefined;
  readonly subAgents?: number | undefined;
};

type Launch = Extract<JournalEvent, { readonly kind: 'launch' }>;
type Lines = readonly JournalEvent[];

// An item built and done again is recorded again.
const unrecordedIn = (lines: Lines): readonly string[] => {
  const marks = lines.filter(
    (line) => line.kind === 'done' || line.kind === 'cuts',
  );
  const ids = [...new Set(marks.map(({ item }) => item))];
  return ids.filter(
    (id) => marks.findLast(({ item }) => item === id)?.kind === 'done',
  );
};

// Each session of a start gets the window of the project that the start read.
const windowOf = (lines: Lines, launch: Launch): number | null =>
  lines
    .slice(0, lines.indexOf(launch))
    .filter((line) => line.kind === 'start')
    .at(-1)?.autoCompactWindow ?? null;

const runCutsOf = (
  lines: Lines,
  launches: readonly Launch[],
  stateDir: string,
): RunCuts => {
  const own = launches.filter((launch) => launch.stateDir === stateDir);
  const record = readKeptRecord(stateDir);
  return {
    // A join holds no mode: the launch that opened the run does.
    mode: launchedCutMode(own.flatMap(({ flags }) => flags)),
    windows: own.map((launch) => windowOf(lines, launch)),
    boundaries: record === undefined ? undefined : outcomesIn(record),
  };
};

const runsOf = (lines: Lines, item: string): readonly RunCuts[] => {
  const launches = lines
    .filter((line) => line.kind === 'launch')
    .filter((line) => line.item === item);
  const stateDirs = [...new Set(launches.map(({ stateDir }) => stateDir))];
  return stateDirs.map((stateDir) => runCutsOf(lines, launches, stateDir));
};

const spendIn = (
  home: string,
  path: string,
  item: string,
): Pick<ItemCuts, 'sessions' | 'tokens' | 'subAgents'> => {
  const rows = spendOf(
    home,
    path,
    (session) => session.kind === 'launch' && session.item === item,
  );
  return {
    sessions: rows.length,
    tokens: knownSum(rows.map(({ tokens }) => tokens)),
    subAgents: knownSum(rows.map(({ subAgents }) => subAgents)),
  };
};

const cutsOf = (
  home: string,
  { path, items }: Pick<Scope, 'path' | 'items'>,
  item: string,
): ItemCuts => {
  const lines = linesOf(home, path);
  const size = items.find(({ id }) => id === item)?.size;
  return {
    item,
    size: isSize(size) ? size : undefined,
    runs: runsOf(lines, item),
    ...spendIn(home, path, item),
    ...workTimeOf(lines, item),
  };
};

// One line for each item that is done and has none since. Its transcripts are deleted later: the line keeps their figures.
export const recordCuts = (
  home: string,
  scope: Pick<Scope, 'path' | 'items'>,
): void => {
  const { path } = scope;
  for (const item of unrecordedIn(linesOf(home, path)))
    appendEvent(journalPath(home), {
      kind: 'cuts',
      path,
      ...cutsOf(home, scope, item),
    });
};

import { lengthText } from './age.ts';
import { SIZES } from './backlog.ts';
import type { ItemCuts, RunCuts } from './cuts.ts';
import { medianOf } from './estimate.ts';
import { linesOf } from './hand-off.ts';
import { printable } from './printable.ts';
import { isCompacted } from './run-record.ts';

type Lines = readonly string[];

const NO_ITEM = 'no finished item to compare';
const NO_MODE = 'no mode';
const NO_WINDOW = 'none';
const VALUE_SEPARATOR = ' and ';
const ID_SEPARATOR = ', ';

// An item that was built and done again has a line for each time: the last one counts all its launches.
const lastCutsIn = (home: string, path: string): readonly ItemCuts[] => {
  const lines = linesOf(home, path).filter((line) => line.kind === 'cuts');
  return lines.filter(
    (line) => lines.findLast(({ item }) => item === line.item) === line,
  );
};

// In one order: the same values name the same group.
const distinct = (values: readonly string[]): string =>
  [...new Set(values)].toSorted().join(VALUE_SEPARATOR);

const groupOf = ({ runs }: ItemCuts): string => {
  const modes = distinct(runs.map(({ mode }) => mode ?? NO_MODE));
  const windows = distinct(
    runs.flatMap((run) =>
      run.windows.map((tokens) => `${tokens ?? NO_WINDOW}`),
    ),
  );
  return windows === NO_WINDOW ? modes : `${modes}, window ${windows}`;
};

const spendText = ({ tokens, subAgents }: ItemCuts): string =>
  tokens === undefined || subAgents === undefined
    ? 'tokens not known, a session has no transcript'
    : `${tokens} tokens, main thread ${tokens - subAgents}, sub-agents ${subAgents}`;

// In continue, craft writes no boundary: there is nothing to miss.
const boundaryLines = ({ mode, boundaries }: RunCuts): Lines => {
  if (boundaries === undefined)
    return mode === 'continue' ? [] : ['      boundaries: not recorded'];
  const hasNotCompacted = mode === 'compact' && !boundaries.some(isCompacted);
  return [
    ...(hasNotCompacted
      ? ['      not compacted: no boundary compacted this run']
      : []),
    ...boundaries.map(
      ({ phase, outcome }) => `      before ${phase}: ${printable(outcome)}`,
    ),
  ];
};

const itemLines = (cuts: ItemCuts): Lines => {
  const { item, sessions, workMs, waitMs, runs } = cuts;
  return [
    `    ${item}: ${spendText(cuts)}`,
    `      sessions: ${sessions}, work time: ${lengthText(workMs - waitMs)}, waiting for the owner: ${lengthText(waitMs)}`,
    ...runs.flatMap(boundaryLines),
  ];
};

const groupLines = (name: string, items: readonly ItemCuts[]): Lines => {
  const known = items.flatMap(({ tokens }) => tokens ?? []);
  const median = medianOf(known);
  const figure = median === undefined ? 'no median' : `median ${median} tokens`;
  return [
    `  ${name}: ${figure}, items with known tokens: ${known.length}`,
    ...items.flatMap(itemLines),
  ];
};

const sizeLines = (size: string, items: readonly ItemCuts[]): Lines => {
  if (items.length === 0) return [];
  const groups = [...Map.groupBy(items, groupOf)];
  return [
    `size ${size}`,
    ...groups.flatMap(([name, alike]) => groupLines(name, alike)),
  ];
};

const unsizedLines = (items: readonly ItemCuts[]): Lines => {
  if (items.length === 0) return [];
  const ids = items.map(({ item }) => item).join(ID_SEPARATOR);
  return [`not compared, their size in the backlog is not S, M or L: ${ids}`];
};

export const cutsView = (home: string, path: string): Lines => {
  const cuts = lastCutsIn(home, path);
  if (cuts.length === 0) return [NO_ITEM];
  return [
    ...SIZES.flatMap((size) =>
      sizeLines(
        size,
        cuts.filter((item) => item.size === size),
      ),
    ),
    ...unsizedLines(cuts.filter(({ size }) => size === undefined)),
  ];
};

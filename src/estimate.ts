import { type Item, isSize, type Size } from './backlog.ts';
import { capsOf } from './caps.ts';
import { needsApproval } from './estimate-settings.ts';
import { linesOf } from './hand-off.ts';
import { journalPath } from './home.ts';
import { appendEvent, type JournalEvent, type Transition } from './journal.ts';
import { type SessionSpend, spendOf } from './meter.ts';
import { type ProjectState, tell } from './project-state.ts';
import type { Project } from './registry.ts';

type Estimate = Extract<Transition, { readonly kind: 'estimate' }>;

export type Offer = {
  readonly line: Estimate;
  readonly shown: string;
  readonly needsApproval: boolean;
};

// An item with an unknown spend is left out: a part of a spend is not a spend.
type Finished = {
  readonly size: string | undefined;
  readonly spent: number;
  readonly estimated: number | undefined;
};

type Figure = { readonly tokens?: number; readonly source: string };

const DECIDING: readonly string[] = ['estimate', 'accept', 'launch'];

const medianOf = (values: readonly number[]): number | undefined => {
  const sorted = values.toSorted((one, other) => one - other);
  const upper = sorted[Math.floor(sorted.length / 2)];
  const lower = sorted[Math.ceil(sorted.length / 2) - 1];
  if (upper === undefined || lower === undefined) return undefined;
  return Math.round((lower + upper) / 2);
};

const lastEstimate = (
  lines: readonly JournalEvent[],
  item: string,
): Estimate | undefined =>
  lines
    .filter((line) => line.kind === 'estimate')
    .findLast((line) => line.item === item);

// An accept that comes before the estimate approves none: the owner had no figure.
export const pendingEstimate = (
  events: readonly JournalEvent[],
  path: string,
  item: string,
): Estimate | undefined => {
  const last = events.findLast(
    (event) =>
      DECIDING.includes(event.kind) &&
      'path' in event &&
      'item' in event &&
      event.path === path &&
      event.item === item,
  );
  return last?.kind === 'estimate' ? last : undefined;
};

// Undefined when a launch has no transcript, or when none has one.
const knownSpend = (rows: readonly SessionSpend[]): number | undefined => {
  const known = rows.flatMap(({ tokens }) => tokens ?? []);
  if (known.length === 0 || known.length < rows.length) return undefined;
  return known.reduce((sum, tokens) => sum + tokens, 0);
};

const finishedIn = (
  home: string,
  { path }: Project,
  items: readonly Item[],
): readonly Finished[] => {
  const lines = linesOf(home, path);
  const isDone = (id: string): boolean =>
    lines.some((line) => line.kind === 'done' && line.item === id);
  const rows = spendOf(
    home,
    path,
    ({ kind, item }) => kind === 'launch' && isDone(item),
  );
  return items.flatMap(({ id, size }) => {
    const spent = knownSpend(rows.filter(({ item }) => item === id));
    if (spent === undefined) return [];
    return [{ size, spent, estimated: lastEstimate(lines, id)?.tokens }];
  });
};

const defaultOf = ({ estimates = {} }: Project, size: Size): Figure => {
  const tokens = estimates[size];
  if (tokens !== undefined)
    return { tokens, source: `default of size ${size}` };
  return {
    source: `no finished item of size ${size}, craftory policy estimate-${size}=<tokens> sets a default`,
  };
};

const figureOf = (
  project: Project,
  finished: readonly Finished[],
  size: string | undefined,
): Figure => {
  if (!isSize(size))
    return { source: 'its size in the backlog is not S, M or L' };
  const alike = finished.filter((item) => item.size === size);
  const tokens = medianOf(alike.map(({ spent }) => spent));
  if (tokens === undefined) return defaultOf(project, size);
  const source = `median of size ${size}, finished items: ${alike.length}`;
  return { tokens, source };
};

const shownFigure = ({ tokens, source }: Figure): string =>
  tokens === undefined
    ? `no estimate: ${source}`
    : `estimate ${tokens} tokens (${source})`;

const errorOf = (spent: number, estimated: number): number =>
  Math.round((Math.abs(spent - estimated) / estimated) * 100);

const pastError = (finished: readonly Finished[]): string => {
  const errors = finished.flatMap(({ spent, estimated }) =>
    estimated === undefined ? [] : [errorOf(spent, estimated)],
  );
  const median = medianOf(errors);
  if (median === undefined) return 'no past error yet';
  return `past error ${median} % (items: ${errors.length}, worst ${Math.max(...errors)} %)`;
};

// The estimate of an item covers all its launches, as its cap does.
const isLaunched = (lines: readonly JournalEvent[], item: string): boolean =>
  lines.some((line) => line.kind === 'launch' && line.item === item);

const isApproved = (
  lines: readonly JournalEvent[],
  path: string,
  item: string,
): boolean =>
  lastEstimate(lines, item) !== undefined &&
  pendingEstimate(lines, path, item) === undefined;

const newOffer = (
  home: string,
  project: Project,
  items: readonly Item[],
  item: string,
): Offer => {
  const finished = finishedIn(home, project, items);
  const size = items.find(({ id }) => id === item)?.size;
  const figure = figureOf(project, finished, size);
  const cap = capsOf(project).item;
  const { tokens } = figure;
  const given = tokens === undefined ? {} : { tokens };
  return {
    line: { kind: 'estimate', path: project.path, item, ...given, cap },
    shown: `${shownFigure(figure)}; cap ${cap} tokens; ${pastError(finished)}`,
    needsApproval: needsApproval(project.estimates, tokens),
  };
};

export const offerOf = (
  home: string,
  project: Project,
  items: readonly Item[],
  item: string,
): Offer | undefined => {
  const { path } = project;
  const lines = linesOf(home, path);
  if (isLaunched(lines, item) || isApproved(lines, path, item))
    return undefined;
  return newOffer(home, project, items, item);
};

// With no figure and nothing to approve, a line only serves to replace an older one.
const isDue = (
  home: string,
  { line, needsApproval: isAsked }: Offer,
): boolean => {
  const { path, item, tokens, cap } = line;
  const last = lastEstimate(linesOf(home, path), item);
  if (last === undefined) return tokens !== undefined || isAsked;
  return last.tokens !== tokens || last.cap !== cap;
};

export const approvalState = (item: string, shown: string): ProjectState => ({
  state: 'waiting',
  reason: `${item} has an estimate to approve: ${shown}`,
  endedBy: `craftory accept ${item} then craftory start ${item}, or craftory skip or park ${item}`,
});

export const recordOffer = (
  home: string,
  project: Project,
  offer: Offer,
): void => {
  const { line, shown } = offer;
  if (isDue(home, offer)) appendEvent(journalPath(home), line);
  if (offer.needsApproval) tell(home, project, approvalState(line.item, shown));
  else console.log(`${line.item}: ${shown}`);
};

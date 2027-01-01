import { capsOf, limitOf } from './caps.ts';
import { pendingDiscard, type Refusal, refuse } from './cleanup.ts';
import { type HandOff, linesOf, type Run } from './hand-off.ts';
import type { JournalEvent, Transition } from './journal.ts';
import { type SessionSpend, spendOf } from './meter.ts';
import { printable } from './printable.ts';
import type { Project } from './registry.ts';

export type Budget = { readonly spent: number; readonly cap: number };

export type Excess = {
  // None when the spend cannot be read.
  readonly tokens?: number;
  readonly reason: string;
};

// Why a spend is not known: its transcript cannot be read.
export type Unread = { readonly reason: string };

const isReached = ({ spent, cap }: Budget): boolean => spent >= cap;

const raiseOrder = (item: string): string =>
  `craftory retry --cap <tokens> ${item}`;

const RAISE_EFFECT = 'raises its cap';

// The retry that the budget of the item does not refuse.
export const retryOrder = (budget: Budget, item: string): string =>
  isReached(budget) ? raiseOrder(item) : `craftory retry ${item}`;

// A session with no transcript is unknown, not zero: only what is known is compared.
const sumOf = (rows: readonly SessionSpend[]): number =>
  rows.reduce((sum, { tokens = 0 }) => sum + tokens, 0);

// A retry line has no item: its state directory names the launch it opens again.
const raisesOf = (
  lines: readonly JournalEvent[],
  item: string,
): readonly number[] => {
  const stateDirs = lines
    .filter((line) => line.kind === 'launch')
    .filter((line) => line.item === item)
    .map(({ stateDir }) => stateDir);
  return lines
    .filter((line) => line.kind === 'retry' || line.kind === 'discard')
    .filter(({ stateDir }) => stateDirs.includes(stateDir))
    .flatMap(({ cap }) => cap ?? []);
};

// Claude Code removes old transcripts: the line of a stop at the cap keeps its figure.
const cappedTokensOf = (
  lines: readonly JournalEvent[],
  item: string,
): readonly number[] =>
  lines
    .filter((line) => line.kind === 'capped')
    .filter((line) => line.item === item)
    .map(({ tokens }) => tokens);

// The runs before a fresh retry count too, or each fresh retry would have a whole new cap.
const itemRows = (
  home: string,
  path: string,
  item: string,
): readonly SessionSpend[] =>
  spendOf(
    home,
    path,
    (session) => session.kind === 'launch' && session.item === item,
  );

const budgetOf = (
  home: string,
  project: Project,
  item: string,
  rows: readonly SessionSpend[],
): Budget => {
  const lines = linesOf(home, project.path);
  return {
    spent: Math.max(sumOf(rows), ...cappedTokensOf(lines, item)),
    cap: Math.max(limitOf(capsOf(project).item), ...raisesOf(lines, item)),
  };
};

export const itemBudget = (
  home: string,
  project: Project,
  item: string,
): Budget => budgetOf(home, project, item, itemRows(home, project.path, item));

const readOrReason = <Spend>(
  name: string,
  read: () => Spend,
): Spend | Unread => {
  try {
    return read();
  } catch (error) {
    const { message } = error as Error;
    const reason = `the spend of ${name} cannot be read: ${message}`;
    return { reason: printable(reason) };
  }
};

export const itemBudgetIfRead = (
  home: string,
  project: Project,
  item: string,
): Budget | Unread => {
  const rows = readOrReason(item, () => itemRows(home, project.path, item));
  return 'reason' in rows ? rows : budgetOf(home, project, item, rows);
};

const runRows = (
  home: string,
  { path, item, name, cleans }: HandOff,
): readonly SessionSpend[] =>
  cleans === undefined
    ? itemRows(home, path, item)
    : spendOf(home, path, (session) => session.name === name);

const runBudget = (
  home: string,
  project: Project,
  { item, cleans }: HandOff,
  rows: readonly SessionSpend[],
): Budget =>
  cleans === undefined
    ? budgetOf(home, project, item, rows)
    : { spent: sumOf(rows), cap: limitOf(capsOf(project).system) };

const shownSpend = ({ spent, cap }: Budget): string =>
  cap === Number.POSITIVE_INFINITY
    ? `${spent} tokens, no cap`
    : `${spent} of ${cap} tokens`;

export const spendLine = (
  home: string,
  project: Project,
  run: HandOff,
): string => {
  const rows = readOrReason(run.name, () => runRows(home, run));
  if ('reason' in rows) return rows.reason;
  const shown = shownSpend(runBudget(home, project, run, rows));
  const isWhole =
    run.session !== undefined &&
    rows.every(({ tokens }) => tokens !== undefined);
  return isWhole ? shown : `at least ${shown}: a session has no transcript`;
};

export const spentRefusal = (
  budget: Budget,
  item: string,
): Refusal | undefined => {
  if (!isReached(budget)) return undefined;
  const { spent, cap } = budget;
  return {
    reason: `${item} spent ${spent} of ${cap} tokens`,
    endedBy: raiseOrder(item),
    effect: RAISE_EFFECT,
  };
};

export const refuseSpent = (budget: Budget, item: string): void =>
  refuse(spentRefusal(budget, item));

export const refuseNoRaise = (
  { spent, cap: held }: Budget,
  item: string,
  cap: number,
): void => {
  if (held === Number.POSITIVE_INFINITY)
    throw new Error(
      `${item} has no cap to raise: give the order without --cap`,
    );
  if (cap > Math.max(held, spent)) return;
  throw new Error(
    `${cap} is not a raise: ${item} spent ${spent} of ${held} tokens`,
  );
};

const itemExcess = (
  home: string,
  project: Project,
  { item }: Run,
): Excess | undefined => {
  const budget = itemBudget(home, project, item);
  if (!isReached(budget)) return undefined;
  const { spent, cap } = budget;
  const reason = `${spent} of ${cap} tokens spent: ${raiseOrder(item)} ${RAISE_EFFECT}`;
  return { tokens: spent, reason };
};

const cleanupExcess = (
  home: string,
  project: Project,
  run: Run,
): Excess | undefined => {
  const budget = runBudget(home, project, run, runRows(home, run));
  if (!isReached(budget)) return undefined;
  const { spent, cap } = budget;
  const reason = `${run.name} spent ${spent} of ${cap} tokens: craftory policy system-cap=<tokens> raises the cap of the next one`;
  return { tokens: spent, reason };
};

// Undefined under the cap. A session whose spend cannot be read would go on with no cap.
export const excessOf = (
  home: string,
  project: Project,
  run: Run,
): Excess | undefined => {
  const read = run.cleans === undefined ? itemExcess : cleanupExcess;
  return readOrReason(run.name, () => read(home, project, run));
};

// After a merge the item is done: a cleanup that is stopped changes nothing for it.
export const cappedOutcome = (
  home: string,
  { path, item, cleans }: Run,
  { tokens, reason }: Excess,
): Transition | undefined => {
  if (cleans !== undefined && pendingDiscard(home, path) === undefined)
    return undefined;
  if (cleans !== undefined || tokens === undefined)
    return { kind: 'blocked', path, item, reason };
  return { kind: 'capped', path, item, tokens, reason };
};

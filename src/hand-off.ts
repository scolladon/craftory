import { journalPath } from './home.ts';
import { appendEvent, type JournalEvent, readJournalSoFar } from './journal.ts';

type Of<Kind> = Extract<JournalEvent, { readonly kind: Kind }>;

export type HandOff = Omit<Of<'launch'>, 'kind' | 'at'> & {
  readonly session: Of<'session'> | undefined;
  readonly since: readonly JournalEvent[];
};

export type Run = HandOff & {
  readonly shortId: string;
  readonly fullId: string;
};

// The last launch of the project, with the lines of the project after it.
export const lastHandOff = (
  home: string,
  path: string,
): HandOff | undefined => {
  const events = readJournalSoFar(journalPath(home)).filter(
    (event) => 'path' in event && event.path === path,
  );
  const launch = events.findLast((event) => event.kind === 'launch');
  if (launch === undefined) return undefined;
  const since = events.slice(events.indexOf(launch) + 1);
  const session = since.findLast((event) => event.kind === 'session');
  return { ...launch, session, since };
};

const isSettled = ({ since, stateDir }: HandOff): boolean =>
  since.some(
    (event) => event.kind === 'settled' && event.stateDir === stateDir,
  );

export const unsettledRun = (home: string, path: string): Run | undefined => {
  const last = lastHandOff(home, path);
  if (last?.session === undefined || isSettled(last)) return undefined;
  const { shortId, fullId } = last.session;
  return { ...last, shortId, fullId };
};

export const openRun = (home: string, path: string): Run | undefined => {
  const run = unsettledRun(home, path);
  const closed = run?.since.some(
    ({ kind }) => kind === 'status' || kind === 'blocked',
  );
  return closed ? undefined : run;
};

export const settle = (
  home: string,
  { path, stateDir }: Pick<HandOff, 'path' | 'stateDir'>,
): void => appendEvent(journalPath(home), { kind: 'settled', path, stateDir });

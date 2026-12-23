import { journalPath } from './home.ts';
import { appendEvent, readJournalSoFar } from './journal.ts';

export type Run = {
  readonly name: string;
  readonly shortId: string;
  readonly fullId: string;
  readonly path: string;
  readonly item: string;
  readonly stateDir: string;
};

export const openRun = (home: string, path: string): Run | undefined => {
  const events = readJournalSoFar(journalPath(home)).filter(
    (event) => 'path' in event && event.path === path,
  );
  const last = events.findLast(
    ({ kind }) => kind === 'session' || kind === 'status' || kind === 'blocked',
  );
  const launch = events.findLast((event) => event.kind === 'launch');
  if (last?.kind !== 'session' || launch === undefined) return undefined;
  return { ...last, ...launch };
};

export const settle = (
  home: string,
  { path, stateDir }: Pick<Run, 'path' | 'stateDir'>,
): void => appendEvent(journalPath(home), { kind: 'settled', path, stateDir });

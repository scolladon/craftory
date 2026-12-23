import { journalPath } from './home.ts';
import { appendEvent } from './journal.ts';

type EndedRun = { readonly path: string; readonly stateDir: string };

export const settle = (home: string, { path, stateDir }: EndedRun): void =>
  appendEvent(journalPath(home), { kind: 'settled', path, stateDir });

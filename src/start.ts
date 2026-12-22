import { mkdirSync } from 'node:fs';
import { launchCraft } from './craft.ts';
import { journalPath, runsPath } from './home.ts';
import { appendEvent } from './journal.ts';
import type { Project } from './registry.ts';
import { createStateDir, holdsStatus, readStatus } from './state-dir.ts';
import { parseStatus } from './status.ts';

export type Start = {
  readonly claude: string;
  readonly home: string;
  readonly project: Project;
  readonly item: string;
};

const POLL_INTERVAL_MS = 1000;

const nextPoll = (): Promise<void> =>
  new Promise((resolve) => setTimeout(resolve, POLL_INTERVAL_MS));

const recordEnd = (home: string, stateDir: string): void => {
  const status = parseStatus(readStatus(stateDir));
  appendEvent(journalPath(home), { kind: 'status', status });
};

const newStateDir = (home: string): string => {
  const runs = runsPath(home);
  mkdirSync(runs, { recursive: true });
  return createStateDir(runs);
};

const statusWritten = async (stateDir: string): Promise<void> => {
  while (!holdsStatus(stateDir)) await nextPoll();
};

const refuseUnfinished = (content: string): void => {
  if (parseStatus(content).kind !== 'finished')
    throw new Error(`the run did not finish: ${content}`);
};

export const start = async (run: Start): Promise<void> => {
  const { home } = run;
  const stateDir = newStateDir(home);
  launchCraft({ ...run, stateDir });
  await statusWritten(stateDir);
  recordEnd(home, stateDir);
  refuseUnfinished(readStatus(stateDir));
};

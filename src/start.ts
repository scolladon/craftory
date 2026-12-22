import { mkdirSync } from 'node:fs';
import { launchCraft, recordRunId } from './craft.ts';
import { journalPath, runsPath } from './home.ts';
import { appendEvent, readJournalSoFar } from './journal.ts';
import type { Project } from './registry.ts';
import { createStateDir, holdsStatus, readStatus } from './state-dir.ts';
import { parseStatus } from './status.ts';

export type Start = {
  readonly claude: string;
  readonly home: string;
  readonly project: Project;
  readonly item: string;
};

type OpenRun = {
  readonly name: string;
  readonly fullId: string;
  readonly stateDir: string;
};

const POLL_INTERVAL_MS = 1000;

const nextPoll = (): Promise<void> =>
  new Promise((resolve) => setTimeout(resolve, POLL_INTERVAL_MS));

const openRun = (home: string): OpenRun | undefined => {
  const events = readJournalSoFar(journalPath(home));
  const last = events.findLast(
    (event) => event.kind === 'session' || event.kind === 'status',
  );
  const launch = events.findLast((event) => event.kind === 'launch');
  if (last?.kind !== 'session' || launch === undefined) return undefined;
  return { ...last, stateDir: launch.stateDir };
};

const recordEnd = (home: string): void => {
  const run = openRun(home);
  if (run === undefined) return;
  const { name, fullId, stateDir } = run;
  if (!holdsStatus(stateDir))
    throw new Error(`an item is building: ${name}, no status in ${stateDir}`);
  const status = parseStatus(readStatus(stateDir));
  appendEvent(journalPath(home), { kind: 'status', status });
  recordRunId(home, fullId);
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
  recordEnd(home);
  const stateDir = newStateDir(home);
  launchCraft({ ...run, stateDir });
  await statusWritten(stateDir);
  recordEnd(home);
  refuseUnfinished(readStatus(stateDir));
};

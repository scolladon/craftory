import { mkdirSync } from 'node:fs';
import { readItems } from './backlog.ts';
import { launchCraft, recordRunId } from './craft.ts';
import { fetchDefaultBranch, readFromDefaultBranch } from './default-branch.ts';
import { journalPath, runsPath } from './home.ts';
import { appendEvent, readJournalSoFar } from './journal.ts';
import type { Project } from './registry.ts';
import { nextItem, recordElection, type Scope } from './scheduler.ts';
import { type AwaitingMerge, awaitedMerge, standingOf } from './scope.ts';
import { stopSession } from './session-host.ts';
import {
  createStateDir,
  type Election,
  holdsStatus,
  readElection,
  readStatus,
} from './state-dir.ts';
import { deliveryOf, parseStatus, type Status } from './status.ts';
import { type Outcome, outcomeOf } from './vcs-host.ts';

export type Start = {
  readonly claude: string;
  readonly gh: string;
  readonly home: string;
  readonly project: Project;
  readonly item: string | undefined;
};

type OpenRun = {
  readonly name: string;
  readonly shortId: string;
  readonly fullId: string;
  readonly path: string;
  readonly item: string;
  readonly stateDir: string;
};

type End = {
  readonly status: Status;
  readonly delivery?: { readonly kind: Outcome; readonly url: string };
};

const POLL_INTERVAL_MS = 1000;
const MERGE_POLL_INTERVAL_MS = 60_000;

const pause = (duration: number): Promise<void> =>
  new Promise((resolve) => setTimeout(resolve, duration));

const openRun = (home: string, path: string): OpenRun | undefined => {
  const events = readJournalSoFar(journalPath(home)).filter(
    (event) => 'path' in event && event.path === path,
  );
  const last = events.findLast(
    (event) => event.kind === 'session' || event.kind === 'status',
  );
  const launch = events.findLast((event) => event.kind === 'launch');
  if (last?.kind !== 'session' || launch === undefined) return undefined;
  return { ...last, ...launch };
};

const endOf = (gh: string, { name, path, stateDir }: OpenRun): End => {
  if (!holdsStatus(stateDir))
    throw new Error(`an item is building: ${name}, no status in ${stateDir}`);
  const status = parseStatus(readStatus(stateDir));
  const url = deliveryOf(status);
  if (url === undefined) return { status };
  return { status, delivery: { kind: outcomeOf(gh, path, url), url } };
};

const recordEnd = ({ claude, gh, home, project }: Start): void => {
  const run = openRun(home, project.path);
  if (run === undefined) return;
  const { path, item, shortId, fullId } = run;
  const { status, delivery } = endOf(gh, run);
  const journal = journalPath(home);
  appendEvent(journal, { kind: 'status', path, status });
  if (delivery !== undefined) {
    appendEvent(journal, { ...delivery, path, item });
    stopSession(claude, path, shortId);
  }
  recordRunId(home, fullId);
};

const awaitedIn = ({ home, project }: Start): AwaitingMerge | undefined =>
  awaitedMerge(readJournalSoFar(journalPath(home)), project.path);

const lookAtMerge = async (
  run: Start,
  { path, item, url }: AwaitingMerge,
): Promise<void> => {
  const outcome = outcomeOf(run.gh, path, url);
  if (outcome !== 'awaiting-merge')
    return appendEvent(journalPath(run.home), { kind: outcome, path, item });
  await pause(MERGE_POLL_INTERVAL_MS);
  // Another start may have launched an item during the pause: this throws then.
  recordEnd(run);
};

const mergeDecided = async (run: Start): Promise<void> => {
  let merge = awaitedIn(run);
  if (merge === undefined) return;
  console.log(`${merge.item} waits for the merge of ${merge.url}`);
  while (merge !== undefined) {
    await lookAtMerge(run, merge);
    merge = awaitedIn(run);
  }
};

const newStateDir = (home: string): string => {
  const runs = runsPath(home);
  mkdirSync(runs, { recursive: true });
  return createStateDir(runs);
};

const statusWritten = async (stateDir: string): Promise<void> => {
  while (!holdsStatus(stateDir)) await pause(POLL_INTERVAL_MS);
};

const refuseUndone = (
  { home, project }: Start,
  item: string,
  content: string,
): void => {
  if (deliveryOf(parseStatus(content)) === undefined)
    throw new Error(`the run did not finish: ${content}`);
  const events = readJournalSoFar(journalPath(home));
  const standing = standingOf(events, project.path, item);
  if (standing !== 'done')
    throw new Error(`${item} is ${standing}: ${content}`);
};

const freshScope = ({ home, project }: Start): Scope => {
  const { path, backlog } = project;
  fetchDefaultBranch(path);
  const items = readItems(readFromDefaultBranch(path, backlog));
  return { events: readJournalSoFar(journalPath(home)), path, items };
};

const elect = (run: Start, election?: Election): string | undefined => {
  const scope = freshScope(run);
  if (election !== undefined) recordElection(run.home, scope, election);
  return nextItem(scope, election?.prompt);
};

const build = async (
  run: Start,
  item: string,
  stateDir: string,
): Promise<void> => {
  launchCraft({ ...run, item, stateDir });
  await statusWritten(stateDir);
  recordEnd(run);
  await mergeDecided(run);
  refuseUndone(run, item, readStatus(stateDir));
};

export const start = async (run: Start): Promise<void> => {
  recordEnd(run);
  await mergeDecided(run);
  let item = run.item ?? elect(run);
  while (item !== undefined) {
    const stateDir = newStateDir(run.home);
    await build(run, item, stateDir);
    item = elect(run, readElection(stateDir));
  }
};

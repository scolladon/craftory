import { mkdirSync } from 'node:fs';
import { readItems } from './backlog.ts';
import { launchCraft, recordRunId } from './craft.ts';
import { fetchDefaultBranch, readFromDefaultBranch } from './default-branch.ts';
import { journalPath, runsPath } from './home.ts';
import { appendEvent, readJournalSoFar, type Transition } from './journal.ts';
import type { Project } from './registry.ts';
import { nextItem, recordElection, type Scope } from './scheduler.ts';
import {
  type AwaitingMerge,
  awaitedMerge,
  haltedItem,
  standingEvent,
} from './scope.ts';
import { stopSession } from './session-host.ts';
import {
  createStateDir,
  holdsStatus,
  readElection,
  readStatus,
} from './state-dir.ts';
import { deliveryOf, parseStatus, type Status } from './status.ts';
import { outcomeOf } from './vcs-host.ts';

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

type Delivery = {
  readonly path: string;
  readonly item: string;
  readonly url: string;
};

type End = { readonly status: Status; readonly outcome: Transition };

const POLL_INTERVAL_MS = 1000;
const MERGE_POLL_INTERVAL_MS = 60_000;
const CONTROL_CHARACTERS = /\p{Cc}+/gu;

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

// A session writes this text: raw, it could drive the owner's terminal.
const reasonFrom = (text: string): string =>
  text.replace(CONTROL_CHARACTERS, ' ').trim();

const deliveryOutcome = (
  gh: string,
  { path, item, url }: Delivery,
): Transition => {
  const kind = outcomeOf(gh, path, url);
  if (kind === 'done') return { kind, path, item };
  if (kind === 'awaiting-merge') return { kind, path, item, url };
  const reason = reasonFrom(
    `the pull request is closed or not one of the project: ${url}`,
  );
  return { kind, path, item, reason };
};

const endOf = (gh: string, { name, path, item, stateDir }: OpenRun): End => {
  if (!holdsStatus(stateDir))
    throw new Error(`an item is building: ${name}, no status in ${stateDir}`);
  const content = readStatus(stateDir);
  const status = parseStatus(content);
  const url = deliveryOf(status);
  if (url !== undefined)
    return { status, outcome: deliveryOutcome(gh, { path, item, url }) };
  const kind = status.kind === 'unknown' ? 'halted' : 'blocked';
  return { status, outcome: { kind, path, item, reason: reasonFrom(content) } };
};

const recordEnd = ({ claude, gh, home, project }: Start): void => {
  const run = openRun(home, project.path);
  if (run === undefined) return;
  const { path, shortId, fullId } = run;
  const { status, outcome } = endOf(gh, run);
  const journal = journalPath(home);
  appendEvent(journal, { kind: 'status', path, status });
  appendEvent(journal, outcome);
  stopSession(claude, path, shortId);
  recordRunId(home, fullId);
};

const awaitedIn = ({ home, project }: Start): AwaitingMerge | undefined =>
  awaitedMerge(readJournalSoFar(journalPath(home)), project.path);

const lookAtMerge = async (run: Start, merge: AwaitingMerge): Promise<void> => {
  const outcome = deliveryOutcome(run.gh, merge);
  if (outcome.kind !== 'awaiting-merge')
    return appendEvent(journalPath(run.home), outcome);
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

const freshScope = ({ home, project }: Start): Scope => {
  const { path, backlog } = project;
  fetchDefaultBranch(path);
  const items = readItems(readFromDefaultBranch(path, backlog));
  return { events: readJournalSoFar(journalPath(home)), path, items };
};

const refuseStopped = ({ events, path }: Scope, item: string): void => {
  const last = standingEvent(events, path, item);
  if (last?.kind === 'blocked' || last?.kind === 'halted')
    throw new Error(`${item} is ${last.kind}: ${last.reason}`);
};

const itemToBuild = (scope: Scope, prompt?: string): string | undefined =>
  haltedItem(scope.events, scope.path) === undefined
    ? nextItem(scope, prompt)
    : undefined;

const namedItem = ({ home, project, item }: Start): string | undefined => {
  const events = readJournalSoFar(journalPath(home));
  return haltedItem(events, project.path) === undefined ? item : undefined;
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
};

const buildFrom = async (run: Start, first?: string): Promise<void> => {
  let item = first;
  while (item !== undefined) {
    const stateDir = newStateDir(run.home);
    await build(run, item, stateDir);
    const scope = freshScope(run);
    const election = readElection(stateDir);
    if (election !== undefined) recordElection(run.home, scope, election);
    refuseStopped(scope, item);
    item = itemToBuild(scope, election?.prompt);
  }
};

export const start = async (run: Start): Promise<void> => {
  recordEnd(run);
  await mergeDecided(run);
  const item = namedItem(run);
  if (item !== undefined) return buildFrom(run, item);
  return buildFrom(run, itemToBuild(freshScope(run)));
};

import type { Approvals } from './approvals.ts';
import { delay } from './delay.ts';
import { journalPath } from './home.ts';
import { appendEvent, type JournalEvent, readJournalSoFar } from './journal.ts';
import { namedSession } from './session-host.ts';
import { holdsStatus, readElection, readStatus } from './state-dir.ts';
import { deliveryOf, parseStatus } from './status.ts';

type Of<Kind> = Extract<JournalEvent, { readonly kind: Kind }>;

type Opening = Of<'launch'> | Of<'cleanup'>;

export type HandOff = Pick<
  Opening,
  'path' | 'item' | 'name' | 'prompt' | 'stateDir' | 'hooks' | 'at'
> & {
  // Set on a cleanup: the state directory of the run it cleans.
  readonly cleans?: string;
  // These two come from the launch of an item: a cleanup has none.
  readonly approvals?: Approvals;
  readonly joins?: string;
  readonly session: Of<'session'> | undefined;
  readonly retry: Of<'retry'> | undefined;
  readonly since: readonly JournalEvent[];
};

// The hand-off of a session that yielded, with the run that the next session joins.
export type Join = HandOff & {
  readonly approvals: Approvals;
  readonly runId: string;
};

export type Run = HandOff & {
  readonly shortId: string;
  readonly fullId: string;
};

export const isOpening = (event: JournalEvent): event is Opening =>
  event.kind === 'launch' || event.kind === 'cleanup';

// The lines that end the session of a run.
export const CLOSINGS: readonly string[] = [
  'status',
  'blocked',
  'capped',
  'halted',
];
const LOOKS = 10;
const LOOK_INTERVAL_MS = 1000;

export const runOf = (handOff: HandOff): Run | undefined => {
  if (handOff.session === undefined) return undefined;
  const { shortId, fullId } = handOff.session;
  return { ...handOff, shortId, fullId };
};

export const linesOf = (home: string, path: string): readonly JournalEvent[] =>
  readJournalSoFar(journalPath(home)).filter(
    (event) => 'path' in event && event.path === path,
  );

// A retry opens its launch again: the lines of the attempts before it are out of `since`.
// One given before this launch opened the session before it, in the same state directory.
const handOffOf = (
  events: readonly JournalEvent[],
  launch: Opening,
): HandOff => {
  const later = events.slice(events.indexOf(launch) + 1);
  const retry = later
    .filter((event) => event.kind === 'retry')
    .findLast(({ stateDir }) => stateDir === launch.stateDir);
  const session = events
    .filter((event) => event.kind === 'session')
    .findLast(({ name }) => name === launch.name);
  const since = retry ? later.slice(later.indexOf(retry) + 1) : later;
  return { ...launch, session, retry, since };
};

const lastIn = (events: readonly JournalEvent[]): HandOff | undefined => {
  const last = events.findLast(
    (event) => isOpening(event) || event.kind === 'retry',
  );
  const opening = events
    .filter(isOpening)
    .findLast(({ stateDir }) => stateDir === last?.stateDir);
  return opening && handOffOf(events, opening);
};

// The launch, the cleanup or the retry that comes last in the project, with the lines after it.
export const lastHandOff = (home: string, path: string): HandOff | undefined =>
  lastIn(linesOf(home, path));

// The same, with the cleanups left out.
export const lastItemRun = (home: string, path: string): Run | undefined => {
  const last = lastIn(
    linesOf(home, path).filter(({ kind }) => kind !== 'cleanup'),
  );
  return last && runOf(last);
};

export const lastRunOf = (
  home: string,
  path: string,
  item: string,
): Run | undefined => {
  const events = linesOf(home, path);
  const launch = events
    .filter((event) => event.kind === 'launch')
    .findLast((event) => event.item === item);
  return launch && runOf(handOffOf(events, launch));
};

// craft closes its run before it writes a status that names a pull request.
export const isOver = (stateDir: string): boolean =>
  holdsStatus(stateDir) &&
  deliveryOf(parseStatus(readStatus(stateDir))) !== undefined;

const isSettled = ({ since, stateDir }: HandOff): boolean =>
  since.some(
    (event) => event.kind === 'settled' && event.stateDir === stateDir,
  );

export const unsettledHandOff = (
  home: string,
  path: string,
): HandOff | undefined => {
  const last = lastHandOff(home, path);
  return last === undefined || isSettled(last) ? undefined : last;
};

export const unsettledRun = (home: string, path: string): Run | undefined => {
  const last = unsettledHandOff(home, path);
  return last && runOf(last);
};

const yieldedId = (event: JournalEvent): string | undefined =>
  event.kind === 'status' && event.status.kind === 'yielded'
    ? event.status.runId
    : undefined;

// The next session of its run is to launch: this one yielded, or it is a join that nobody saw start.
export const joinAfter = (last: HandOff): Join | undefined => {
  const { approvals, joins, session, since } = last;
  if (approvals === undefined) return undefined;
  const closing = since.findLast(({ kind }) => CLOSINGS.includes(kind));
  const unseen = session === undefined ? joins : undefined;
  const runId = closing === undefined ? unseen : yieldedId(closing);
  return runId === undefined ? undefined : { ...last, approvals, runId };
};

// The sessions of a run share its state directory: the time of the launch line tells them apart.
const isSame = (last: HandOff | undefined, read: HandOff): boolean =>
  last?.stateDir === read.stateDir &&
  last.at === read.at &&
  last.retry?.at === read.retry?.at;

// Since it was read, the run may be settled, then followed by a launch or opened again by a retry.
export const stillUnsettled = (home: string, read: Run): Run | undefined => {
  const last = unsettledRun(home, read.path);
  return isSame(last, read) ? last : undefined;
};

const isCut = (event: JournalEvent): boolean =>
  event.kind === 'stop' && (event.cause === 'pause' || event.cause === 'cap');

// A cut can block no item when it stops a cleanup: its stop line is the only sign.
export const isCutCleanup = ({ cleans, since, stateDir }: HandOff): boolean =>
  cleans !== undefined && !holdsStatus(stateDir) && since.some(isCut);

export const openRun = (home: string, path: string): Run | undefined => {
  const run = unsettledRun(home, path);
  if (run === undefined || isCutCleanup(run)) return undefined;
  const closed = run.since.some(({ kind }) => CLOSINGS.includes(kind));
  return closed ? undefined : run;
};

export const settle = (
  home: string,
  { path, stateDir }: Pick<HandOff, 'path' | 'stateDir'>,
): void => appendEvent(journalPath(home), { kind: 'settled', path, stateDir });

const isUnseen = (home: string, read: HandOff): boolean => {
  const last = unsettledHandOff(home, read.path);
  return isSame(last, read) && last?.session === undefined;
};

// A launch line with no session line: the session may live, or still be starting.
export const findLaunched = async (
  claude: string,
  home: string,
  path: string,
): Promise<void> => {
  const last = unsettledHandOff(home, path);
  if (last === undefined || !isUnseen(home, last)) return;
  console.log(`${last.name} may have started: looking for it`);
  for (let look = 0; look < LOOKS; look += 1) {
    const session = namedSession(claude, path, last.name);
    if (session !== undefined && isUnseen(home, last))
      return appendEvent(journalPath(home), session);
    await delay(LOOK_INTERVAL_MS);
    if (!isUnseen(home, last)) return;
  }
  if (joinAfter(last) === undefined) settle(home, last);
};

// A launch that never started is the next step itself.
export const promptAfter = ({
  item,
  session,
  stateDir,
}: HandOff): string | undefined =>
  session === undefined ? item : readElection(stateDir)?.prompt;

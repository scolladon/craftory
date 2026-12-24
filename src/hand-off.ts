import { delay } from './delay.ts';
import { journalPath } from './home.ts';
import { appendEvent, type JournalEvent, readJournalSoFar } from './journal.ts';
import { namedSession } from './session-host.ts';
import { readElection } from './state-dir.ts';

type Of<Kind> = Extract<JournalEvent, { readonly kind: Kind }>;

export type HandOff = Omit<Of<'launch'>, 'kind' | 'at'> & {
  readonly session: Of<'session'> | undefined;
  readonly retry: Of<'retry'> | undefined;
  readonly since: readonly JournalEvent[];
};

export type Run = HandOff & {
  readonly shortId: string;
  readonly fullId: string;
};

const LOOKS = 10;
const LOOK_INTERVAL_MS = 1000;

// A retry opens its launch again: the lines of the attempts before it are out of `since`.
const handOffOf = (
  events: readonly JournalEvent[],
  launch: Of<'launch'>,
): HandOff => {
  const retry = events
    .filter((event) => event.kind === 'retry')
    .findLast(({ stateDir }) => stateDir === launch.stateDir);
  const session = events
    .filter((event) => event.kind === 'session')
    .findLast(({ name }) => name === launch.name);
  const since = events.slice(events.indexOf(retry ?? launch) + 1);
  return { ...launch, session, retry, since };
};

// The launch or the retry that comes last in the project, with the lines after it.
export const lastHandOff = (
  home: string,
  path: string,
): HandOff | undefined => {
  const events = readJournalSoFar(journalPath(home)).filter(
    (event) => 'path' in event && event.path === path,
  );
  const last = events.findLast(
    (event) => event.kind === 'launch' || event.kind === 'retry',
  );
  const launch = events
    .filter((event) => event.kind === 'launch')
    .findLast(({ stateDir }) => stateDir === last?.stateDir);
  return launch && handOffOf(events, launch);
};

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
  if (last?.session === undefined) return undefined;
  const { shortId, fullId } = last.session;
  return { ...last, shortId, fullId };
};

// Since it was read, the run may be settled, then followed by a launch or opened again by a retry.
export const stillUnsettled = (
  home: string,
  { path, stateDir, retry }: Run,
): Run | undefined => {
  const last = unsettledRun(home, path);
  const isSame = last?.stateDir === stateDir && last.retry?.at === retry?.at;
  return isSame ? last : undefined;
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

const isUnseen = (home: string, { path, stateDir }: HandOff): boolean => {
  const last = unsettledHandOff(home, path);
  return last?.stateDir === stateDir && last.session === undefined;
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
  settle(home, last);
};

// A launch that never started is the next step itself.
export const promptAfter = ({
  item,
  session,
  stateDir,
}: HandOff): string | undefined =>
  session === undefined ? item : readElection(stateDir)?.prompt;

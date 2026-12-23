import { execFileSync, spawnSync } from 'node:child_process';
import { journalPath } from './home.ts';
import {
  appendEvent,
  readJournalSoFar,
  type StopCause,
  type Transition,
} from './journal.ts';
import type { Project } from './registry.ts';
import type { SessionSettings } from './session-settings.ts';

export type Launch = {
  readonly claude: string;
  readonly home: string;
  readonly project: Project;
  readonly name: string;
  readonly prompt: string;
  readonly settings: SessionSettings;
};

export type Liveness = 'alive' | 'dead' | 'unknown';

type StoppedSession = { readonly path: string; readonly shortId: string };
type DeadSession = StoppedSession & { readonly fullId: string };

type ListedSession = {
  readonly id?: string;
  readonly name?: string;
  readonly sessionId?: string;
  readonly pid?: number;
};

const FIRST_SEQUENCE = 1;
const NAME_SEPARATOR = '-';
const BACKGROUNDED = /backgrounded · (\S+)/;
const LISTING = ['agents', '--json', '--all'];
const EMPTY_LISTING = '[]';
const RESUME_MESSAGE =
  'Your session ended before the run did. Check the state of the work, then continue the same run to its end. If you were waiting for an answer from the owner, ask again: do not answer in their place.';

const nextSequence = (journal: string): number =>
  readJournalSoFar(journal).filter(({ kind }) => kind === 'session').length +
  FIRST_SEQUENCE;

export const nextName = (
  home: string,
  { name }: Project,
  purpose: string,
): string =>
  [name, purpose, nextSequence(journalPath(home))].join(NAME_SEPARATOR);

const runClaude = (
  claude: string,
  checkout: string,
  args: readonly string[],
): string =>
  execFileSync(claude, args, {
    cwd: checkout,
    // Explicit utf8 types the output as a string; a Buffer parses to the same value.
    encoding: 'utf8',
  });

const shortIdOf = (output: string): string => {
  const shortId = BACKGROUNDED.exec(output)?.[1];
  if (shortId === undefined)
    throw new Error(`no short id in the launch output: ${output}`);
  return shortId;
};

// Throws when the listing prints nothing: that says nothing of a session.
const sessionsAt = (claude: string, path: string): readonly ListedSession[] =>
  JSON.parse(runClaude(claude, path, LISTING));

export const namedSession = (
  claude: string,
  path: string,
  name: string,
): Transition | undefined => {
  const listed = sessionsAt(claude, path).find(
    (session) => session.name === name,
  );
  if (listed?.id === undefined || listed.sessionId === undefined)
    return undefined;
  const { id, sessionId } = listed;
  return { kind: 'session', path, name, shortId: id, fullId: sessionId };
};

const fullIdOf = (launch: Launch, shortId: string): string => {
  const fullId = sessionsAt(launch.claude, launch.project.path).find(
    ({ id }) => id === shortId,
  )?.sessionId;
  if (fullId === undefined)
    throw new Error(`no listed session has the short id ${shortId}`);
  return fullId;
};

// The listing at times prints nothing while the session lives.
const listedSession = (
  claude: string,
  fullId: string,
): ListedSession | undefined => {
  const { stdout } = spawnSync(claude, LISTING, { encoding: 'utf8' });
  const listed: readonly ListedSession[] = JSON.parse(stdout || EMPTY_LISTING);
  return listed.find(({ sessionId }) => sessionId === fullId);
};

export const pidOf = (claude: string, fullId: string): number | undefined =>
  listedSession(claude, fullId)?.pid;

export const livenessOf = (claude: string, fullId: string): Liveness => {
  const session = listedSession(claude, fullId);
  if (session === undefined) return 'unknown';
  return session.pid === undefined ? 'dead' : 'alive';
};

export const stopSession = (
  claude: string,
  home: string,
  { path, shortId }: StoppedSession,
  cause: StopCause,
): void => {
  runClaude(claude, path, ['stop', shortId]);
  appendEvent(journalPath(home), { kind: 'stop', path, shortId, cause });
};

export const resumeSession = (
  claude: string,
  home: string,
  { path, shortId, fullId }: DeadSession,
): void => {
  appendEvent(journalPath(home), { kind: 'resume', path, fullId });
  const resume = ['--bg', '--resume', fullId, RESUME_MESSAGE];
  const answered = shortIdOf(runClaude(claude, path, resume));
  if (answered === shortId) return;
  // Another id is a copy of the session, which runs beside it with no guard.
  stopSession(claude, home, { path, shortId: answered }, 'copy');
};

export const launchSession = (launch: Launch): void => {
  const { claude, home, name, prompt } = launch;
  const { path } = launch.project;
  const settings = JSON.stringify(launch.settings);
  const args = ['--bg', '--name', name, '--settings', settings, prompt];
  const shortId = shortIdOf(runClaude(claude, path, args));
  const fullId = fullIdOf(launch, shortId);
  const journal = journalPath(home);
  appendEvent(journal, { kind: 'session', path, name, shortId, fullId });
};

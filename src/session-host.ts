import { spawnSync } from 'node:child_process';
import { journalPath } from './home.ts';
import {
  appendEvent,
  type ResumeCause,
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
type Resume = {
  readonly cause: ResumeCause;
  readonly message: string;
  // The phase after the boundary where the session stalled.
  readonly boundary?: string;
};
type DeadSession = StoppedSession & { readonly fullId: string };
type Answer = { readonly stdout: string; readonly stderr: string };
// The note is what claude said of the start on its standard error.
type Started = { readonly shortId: string; readonly note: string };

export type ListedSession = {
  readonly id?: string;
  readonly name?: string;
  readonly sessionId?: string;
  readonly pid?: number;
  // None just after a restart of the supervisor, and none once the session ended.
  readonly status?: string;
  // What a session whose status is `waiting` waits for.
  readonly waitingFor?: string;
  // The work, not the process: a live session can be `done`.
  readonly state?: string;
};

const FIRST_SEQUENCE = 1;
const NAME_SEPARATOR = '-';
const BACKGROUNDED = /backgrounded · (\S+)/;
const LISTING = ['agents', '--json', '--all'];
const ENDED: readonly unknown[] = ['done', 'failed', 'stopped'];

const nextSequence = (journal: string): number =>
  readJournalSoFar(journal).filter(({ kind }) => kind === 'session').length +
  FIRST_SEQUENCE;

export const nextName = (
  home: string,
  { name }: Project,
  purpose: string,
): string =>
  [name, purpose, nextSequence(journalPath(home))].join(NAME_SEPARATOR);

// The standard error still goes to the terminal: the owner sees what claude says of a run.
const answerOf = (
  claude: string,
  checkout: string,
  args: readonly string[],
): Answer => {
  const { error, status, stdout, stderr } = spawnSync(claude, args, {
    cwd: checkout,
    encoding: 'utf8',
  });
  if (error) throw error;
  process.stderr.write(stderr);
  if (status === 0) return { stdout, stderr };
  const command = [claude, ...args].join(' ');
  throw new Error(`Command failed: ${command}${stderr && `\n${stderr}`}`);
};

const runClaude = (
  claude: string,
  checkout: string,
  args: readonly string[],
): string => answerOf(claude, checkout, args).stdout;

const shortIdOf = (output: string): string => {
  const shortId = BACKGROUNDED.exec(output)?.[1];
  if (shortId === undefined)
    throw new Error(`no short id in the launch output: ${output}`);
  return shortId;
};

export const startBackground = (
  claude: string,
  path: string,
  args: readonly string[],
): Started => {
  const { stdout, stderr } = answerOf(claude, path, ['--bg', ...args]);
  return { shortId: shortIdOf(stdout), note: stderr };
};

// Answers the short id of the session it started.
export const background = (
  claude: string,
  path: string,
  args: readonly string[],
): string => startBackground(claude, path, args).shortId;

export const endSession = (
  claude: string,
  path: string,
  shortId: string,
): void => {
  runClaude(claude, path, ['stop', shortId]);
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
export const listedSessions = (
  claude: string,
): readonly ListedSession[] | undefined => {
  const { stdout } = spawnSync(claude, LISTING, { encoding: 'utf8' });
  return stdout ? JSON.parse(stdout) : undefined;
};

export const listedSession = (
  claude: string,
  fullId: string,
): ListedSession | undefined =>
  listedSessions(claude)?.find(({ sessionId }) => sessionId === fullId);

// Unlike the listing of a launch, one that prints nothing gives no entry.
export const listedAs = (
  claude: string,
  shortId: string,
): ListedSession | undefined =>
  listedSessions(claude)?.find(({ id }) => id === shortId);

// Claude Code forgets an old session: `claude stop` fails on it.
export const isUnlisted = (claude: string, fullId: string): boolean => {
  const listed = listedSessions(claude);
  return (
    listed !== undefined &&
    !listed.some(({ sessionId }) => sessionId === fullId)
  );
};

export const pidOf = (claude: string, fullId: string): number | undefined =>
  listedSession(claude, fullId)?.pid;

export const livenessOf = (session: ListedSession | undefined): Liveness => {
  if (session === undefined) return 'unknown';
  if (session.pid !== undefined) return 'alive';
  // The listing can lose the pid of a live session: a resume would start a copy of it.
  return ENDED.includes(session.state) ? 'dead' : 'unknown';
};

export const stopSession = (
  claude: string,
  home: string,
  { path, shortId }: StoppedSession,
  cause: StopCause,
): void => {
  endSession(claude, path, shortId);
  appendEvent(journalPath(home), { kind: 'stop', path, shortId, cause });
};

export const resumeSession = (
  claude: string,
  home: string,
  { path, shortId, fullId }: DeadSession,
  { message, ...why }: Resume,
): void => {
  appendEvent(journalPath(home), { kind: 'resume', path, fullId, ...why });
  const answered = background(claude, path, ['--resume', fullId, message]);
  if (answered === shortId) return;
  // Another id is a copy of the session, which runs beside it with no guard.
  stopSession(claude, home, { path, shortId: answered }, 'copy');
};

// Remote Control takes an optional name: an option must follow it, never the prompt.
export const sessionArgs = (
  name: string,
  settings: SessionSettings,
): readonly string[] => [
  '--name',
  name,
  '--remote-control',
  '--settings',
  JSON.stringify(settings),
];

export const launchSession = (launch: Launch): void => {
  const { claude, home, name, prompt } = launch;
  const { path } = launch.project;
  const args = [...sessionArgs(name, launch.settings), prompt];
  const shortId = background(claude, path, args);
  const fullId = fullIdOf(launch, shortId);
  const journal = journalPath(home);
  appendEvent(journal, { kind: 'session', path, name, shortId, fullId });
};

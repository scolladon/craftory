import { execFileSync, spawnSync } from 'node:child_process';
import { journalPath } from './home.ts';
import { appendEvent, readJournalSoFar } from './journal.ts';
import type { Project } from './registry.ts';
import type { SessionSettings } from './session-settings.ts';

export type Launch = {
  readonly claude: string;
  readonly home: string;
  readonly project: Project;
  readonly purpose: string;
  readonly prompt: string;
  readonly settings: SessionSettings;
};

export type Liveness = 'alive' | 'dead' | 'unknown';

type ListedSession = {
  readonly id?: string;
  readonly sessionId?: string;
  readonly pid?: number;
};

const FIRST_SEQUENCE = 1;
const NAME_SEPARATOR = '-';
const BACKGROUNDED = /backgrounded · (\S+)/;
const LISTING = ['agents', '--json', '--all'];
const EMPTY_LISTING = '[]';

const nextSequence = (journal: string): number =>
  readJournalSoFar(journal).filter(({ kind }) => kind === 'session').length +
  FIRST_SEQUENCE;

const runClaude = (launch: Launch, args: readonly string[]): string =>
  execFileSync(launch.claude, args, {
    cwd: launch.project.path,
    // Explicit utf8 types the output as a string; a Buffer parses to the same value.
    encoding: 'utf8',
  });

const shortIdOf = (output: string): string => {
  const shortId = BACKGROUNDED.exec(output)?.[1];
  if (shortId === undefined)
    throw new Error(`no short id in the launch output: ${output}`);
  return shortId;
};

const fullIdOf = (launch: Launch, shortId: string): string => {
  const listed: readonly ListedSession[] = JSON.parse(
    runClaude(launch, LISTING),
  );
  const fullId = listed.find(({ id }) => id === shortId)?.sessionId;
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
  checkout: string,
  shortId: string,
): void => {
  execFileSync(claude, ['stop', shortId], { cwd: checkout });
};

export const launchSession = (launch: Launch): void => {
  const journal = journalPath(launch.home);
  const name = [
    launch.project.name,
    launch.purpose,
    nextSequence(journal),
  ].join(NAME_SEPARATOR);
  const shortId = shortIdOf(
    runClaude(launch, [
      '--bg',
      '--name',
      name,
      '--settings',
      JSON.stringify(launch.settings),
      launch.prompt,
    ]),
  );
  const fullId = fullIdOf(launch, shortId);
  const { path } = launch.project;
  appendEvent(journal, { kind: 'session', path, name, shortId, fullId });
};

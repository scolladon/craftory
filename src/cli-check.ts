import { spawnSync } from 'node:child_process';
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { delay } from './delay.ts';
import type { Failure } from './preflight.ts';
import { printable } from './printable.ts';
import { exited } from './processes.ts';
import type { Project } from './registry.ts';
import {
  background,
  endSession,
  type ListedSession,
  listedAs,
  sessionArgs,
  startBackground,
} from './session-host.ts';
import { probeSettings } from './session-settings.ts';
import { newStateDir } from './state-dir.ts';

export type Cli = {
  readonly claude: string;
  readonly home: string;
  readonly project: Project;
};

export type CliCheck = { readonly version: string; readonly failure?: Failure };

type Launched = { readonly fullId: string; readonly pid: number };

type SessionIds = { readonly shortId: string; readonly fullId: string };

const LAST_TESTED = '2.1.358';
// On each one, a session was seen to launch, to be listed, to run its hooks with its settings, and to keep them over a resume.
export const TESTED_VERSIONS: readonly string[] = ['2.1.356', LAST_TESTED];
const VERSION = /^\d+\.\d+\.\d+(?=\s|$)/;
const UNKNOWN_VERSION = 'unknown';
const CHECK_FILE = 'cli-check.json';
const SEEN_FILE = 'seen';
const PURPOSE = 'check';
const LINE_END = '\n';
const LOOKS = 40;
const LOOK_INTERVAL_MS = 250;
const INSTALL = `install a tested version: claude install ${LAST_TESTED}, or npm install -g @anthropic-ai/claude-code@${LAST_TESTED} when npm installed it; DISABLE_AUTOUPDATER=1 in the env of ~/.claude/settings.json keeps it`;
const NO_HOOK: Failure = {
  problem: 'no hook ran in a background session',
  fix: `remove allowManagedHooksOnly and disableAllHooks from the managed settings of this machine, or ${INSTALL}`,
};
const NO_ENV: Failure = {
  problem: 'the env of the inline settings does not reach a session',
  fix: INSTALL,
};
const LOST_BY_RESUME: Failure = {
  problem: 'the settings of a session do not survive its resume',
  fix: INSTALL,
};
const REPAIR =
  'look in ~/.claude/sessions for a .json file that does not parse and repair it: the one cause seen so far in this check';

export const versionOf = (claude: string): string => {
  const { status, stdout } = spawnSync(claude, ['--version'], {
    encoding: 'utf8',
  });
  if (status !== 0) return UNKNOWN_VERSION;
  return VERSION.exec(stdout)?.[0] ?? UNKNOWN_VERSION;
};

export const untestedWarning = (claude: string): string | undefined => {
  const version = versionOf(claude);
  if (TESTED_VERSIONS.includes(version)) return undefined;
  return `claude ${version} is not a version craftory was tested on: ${TESTED_VERSIONS.join(', ')}`;
};

const checkPath = (home: string): string => join(home, CHECK_FILE);

export const lastCheck = (home: string): CliCheck | undefined => {
  const file = checkPath(home);
  return existsSync(file) ? JSON.parse(readFileSync(file, 'utf8')) : undefined;
};

// An unreadable version names no CLI: a pass kept for it is no proof for the next launch.
export const hasPassed = (claude: string, home: string): boolean => {
  const version = versionOf(claude);
  const kept = lastCheck(home);
  if (version === UNKNOWN_VERSION || kept?.version !== version) return false;
  return kept.failure === undefined;
};

const lookUntil = async <Seen>(
  look: () => Seen,
  isEnough: (seen: Seen) => boolean,
): Promise<Seen> => {
  let seen = look();
  for (let looks = 1; looks < LOOKS && !isEnough(seen); looks += 1) {
    await delay(LOOK_INTERVAL_MS);
    seen = look();
  }
  return seen;
};

// The hook of the session adds one line at each of its starts.
const startsIn = (directory: string): readonly string[] => {
  const file = join(directory, SEEN_FILE);
  if (!existsSync(file)) return [];
  return readFileSync(file, 'utf8').split(LINE_END).slice(0, -1);
};

const startsUpTo = (
  count: number,
  directory: string,
): Promise<readonly string[]> =>
  lookUntil(
    () => startsIn(directory),
    ({ length }) => length >= count,
  );

const launchedFrom = (
  entry: ListedSession | undefined,
): Launched | undefined => {
  const { name, sessionId, pid } = entry ?? {};
  if (!name || !sessionId || !pid) return undefined;
  return { fullId: sessionId, pid };
};

const lookAtListing = async (
  claude: string,
  shortId: string,
): Promise<Launched | Failure> => {
  // Just after a launch, the entry has no pid yet.
  const entry = await lookUntil(
    () => listedAs(claude, shortId),
    (seen) => launchedFrom(seen) !== undefined,
  );
  const shown = entry === undefined ? 'none' : JSON.stringify(entry);
  const problem = `claude agents does not show the name, sessionId and pid of a session: ${printable(shown)}`;
  return launchedFrom(entry) ?? { problem, fix: INSTALL };
};

const lookAtLaunch = async (
  claude: string,
  shortId: string,
  directory: string,
): Promise<Launched | Failure> => {
  const listed = await lookAtListing(claude, shortId);
  if ('problem' in listed) return listed;
  const [first] = await startsUpTo(1, directory);
  if (first === undefined) return NO_HOOK;
  return first === directory ? listed : NO_ENV;
};

const lookAtResume = async (
  directory: string,
): Promise<Failure | undefined> => {
  const [, second] = await startsUpTo(2, directory);
  return second === directory ? undefined : LOST_BY_RESUME;
};

const copiedFailure = (version: string, note: string): Failure => ({
  problem: `the resume of a session started a copy of it, and claude said: ${printable(note) || 'nothing'}`,
  fix: TESTED_VERSIONS.includes(version) ? REPAIR : `${REPAIR}, or ${INSTALL}`,
});

const thrownFailure = (what: string, error: unknown): Failure => {
  const { message } = error as Error;
  return {
    problem: `${what}: ${printable(message)}`,
    fix: `do what this text says, or ${INSTALL}`,
  };
};

const launch = (
  { claude, project }: Cli,
  directory: string,
): string | Failure => {
  const settings = probeSettings(directory, join(directory, SEEN_FILE));
  const name = `${project.name}-${PURPOSE}`;
  // No prompt: the session waits for one, and never calls the model.
  try {
    return background(claude, project.path, sessionArgs(name, settings));
  } catch (error) {
    return thrownFailure('claude starts no background session', error);
  }
};

const thenStopped = async <Seen>(
  { claude, project }: Cli,
  shortId: string,
  look: () => Promise<Seen>,
): Promise<Seen> => {
  try {
    return await look();
  } finally {
    endSession(claude, project.path, shortId);
  }
};

const failureOfResume = async (
  cli: Cli,
  version: string,
  directory: string,
  { shortId, fullId }: SessionIds,
): Promise<Failure | undefined> => {
  const args = ['--resume', fullId];
  const resumed = startBackground(cli.claude, cli.project.path, args);
  return thenStopped(cli, resumed.shortId, async () =>
    resumed.shortId === shortId
      ? lookAtResume(directory)
      : copiedFailure(version, resumed.note),
  );
};

const probe = async (
  cli: Cli,
  version: string,
): Promise<Failure | undefined> => {
  const directory = newStateDir(cli.home);
  const shortId = launch(cli, directory);
  if (typeof shortId !== 'string') return shortId;
  const first = await thenStopped(cli, shortId, () =>
    lookAtLaunch(cli.claude, shortId, directory),
  );
  if ('problem' in first) return first;
  // Resumed before its process has exited, the session would start a copy.
  await exited(first.pid);
  const ids = { shortId, fullId: first.fullId };
  return failureOfResume(cli, version, directory, ids);
};

// Thrown, an error would leave the pass of an older check for the next launch.
const failureOf = async (
  cli: Cli,
  version: string,
): Promise<Failure | undefined> => {
  try {
    return await probe(cli, version);
  } catch (error) {
    return thrownFailure('the check of the CLI ended with an error', error);
  }
};

export const checkCli = async (cli: Cli): Promise<void> => {
  const { claude, home } = cli;
  // Read first: an update during the check is then seen at the next launch.
  const version = versionOf(claude);
  const failure = await failureOf(cli, version);
  const check: CliCheck = { version, ...(failure && { failure }) };
  writeFileSync(checkPath(home), JSON.stringify(check));
};

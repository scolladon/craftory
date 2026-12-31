import { statSync } from 'node:fs';
import { type Approvals, approvalsOf, entriesOf } from './approvals.ts';
import { autoCompactWindowOf } from './auto-compact-window.ts';
import { cutModeOf, MODE_FLAG } from './cut-mode.ts';
import type { Join, Run } from './hand-off.ts';
import { journalPath } from './home.ts';
import { copyHooks, hookHash } from './hook-copy.ts';
import { appendEvent, type Transition } from './journal.ts';
import { endedLinesOf, transcriptOf } from './recorder.ts';
import type { Project } from './registry.ts';
import { launchSession, nextName } from './session-host.ts';
import { sessionSettings } from './session-settings.ts';
import { holdsStatus } from './state-dir.ts';

export type CraftLaunch = {
  readonly claude: string;
  readonly home: string;
  readonly project: Project;
  readonly item: string;
  readonly stateDir: string;
};

type LaunchedItem = Pick<CraftLaunch, 'project' | 'item'>;

type Host = Pick<CraftLaunch, 'claude' | 'home' | 'project'>;

type Opening = Pick<
  Extract<Transition, { readonly kind: 'launch' }>,
  'item' | 'stateDir' | 'flags' | 'approvals' | 'hooks' | 'joins'
>;

type LaunchedSession = Pick<Run, 'fullId' | 'at' | 'joins'>;

type TranscriptEntry = {
  readonly toolUseResult?: { readonly stdout?: string };
};

const RUN_COMMAND = '/craft:run';
const JOIN_FLAG = '--join';
const JOINED = /--join (\S+)/;
const WORD_SEPARATOR = ' ';
// What craft prints when it opens a run: its id, the time to the second, the path of its ledger.
// The name of a file holds 255 bytes, `.md` included: a longer id names no ledger.
const RUN_KEY =
  /^([a-z0-9][a-z0-9-]{0,251})@(\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2})Z .*\/craft-runs\/\1\.md$/gm;

const policyFlags = (policy: Approvals): readonly string[] =>
  entriesOf(policy).flatMap((entry) => ['--policy', entry]);

const flagsOf = ({ project, item }: LaunchedItem): readonly string[] => [
  ...policyFlags(project.policy),
  MODE_FLAG,
  cutModeOf(project, item),
  ...(project.config === undefined ? [] : ['--config', project.config]),
];

const refuseStale = (stateDir: string): void => {
  if (holdsStatus(stateDir))
    throw new Error(`the state directory already holds a status: ${stateDir}`);
};

const launchRun = (
  { claude, home, project }: Host,
  opening: Opening,
  ending: readonly string[],
): void => {
  const { item, stateDir, flags, approvals } = opening;
  const { path } = project;
  const prompt = [RUN_COMMAND, ...flags, ...ending].join(WORD_SEPARATOR);
  const name = nextName(home, project, item);
  const line = { kind: 'launch', path, name, prompt, ...opening } as const;
  appendEvent(journalPath(home), line);
  const settings = sessionSettings(
    home,
    stateDir,
    entriesOf(approvals),
    autoCompactWindowOf(project),
  );
  launchSession({ claude, home, project, name, prompt, settings });
};

export const launchCraft = (launch: CraftLaunch): void => {
  const { home, project, item, stateDir } = launch;
  refuseStale(stateDir);
  copyHooks(home, stateDir);
  const opening = {
    item,
    stateDir,
    flags: flagsOf(launch),
    approvals: approvalsOf(project.policy),
    hooks: hookHash(home, stateDir),
  };
  launchRun(launch, opening, [item]);
};

// craft takes no other flag than the policy beside the join: its record holds the rest.
export const launchJoin = (host: Host, join: Join): void => {
  const { item, stateDir, approvals, hooks, runId: joins } = join;
  refuseStale(stateDir);
  const opening = {
    item,
    stateDir,
    flags: policyFlags(approvals),
    approvals,
    ...(hooks === undefined ? {} : { hooks }),
    joins,
  };
  launchRun(host, opening, [JOIN_FLAG, joins]);
};

export const joinedRun = (prompt: string): string | undefined =>
  JOINED.exec(prompt)?.[1];

const stdoutOf = ({ toolUseResult }: TranscriptEntry): string =>
  toolUseResult?.stdout ?? '';

// A session can print the key of an older run before it opens its own.
const openedSince = (stdout: string, launchedAt: string): string | undefined =>
  [...stdout.matchAll(RUN_KEY)].find(
    ([, , openedAt = '']) => openedAt >= launchedAt.slice(0, openedAt.length),
  )?.[1];

// Claude Code removes old transcripts: one that is gone names no run.
const runIdIn = (
  transcript: string,
  launchedAt: string,
): string | undefined => {
  if (statSync(transcript, { throwIfNoEntry: false }) === undefined)
    return undefined;
  return endedLinesOf<TranscriptEntry>(transcript)
    .map((entry) => openedSince(stdoutOf(entry), launchedAt))
    .find((runId) => runId !== undefined);
};

// A session that joins a run prints a key older than its own launch.
export const findRunId = (
  home: string,
  { fullId, at, joins }: LaunchedSession,
): string | undefined => {
  if (joins !== undefined) return joins;
  const transcript = transcriptOf(home, fullId);
  if (transcript === undefined)
    throw new Error(`no recorded transcript for the session ${fullId}`);
  return runIdIn(transcript, at);
};

// A session that recorded no event has no transcript to look in.
export const runIdIfAny = (
  home: string,
  session: LaunchedSession,
): string | undefined =>
  session.joins ??
  (transcriptOf(home, session.fullId) === undefined
    ? undefined
    : findRunId(home, session));

export const recordRunId = (home: string, session: LaunchedSession): void => {
  const runId = findRunId(home, session);
  if (runId === undefined) return;
  appendEvent(journalPath(home), { kind: 'run', runId });
};

import { statSync } from 'node:fs';
import { approvalsOf, entriesOf } from './approvals.ts';
import { cutModeOf } from './cut-mode.ts';
import type { Run } from './hand-off.ts';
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

type LaunchedSession = Pick<Run, 'fullId' | 'at'>;

type TranscriptEntry = {
  readonly toolUseResult?: { readonly stdout?: string };
};

const RUN_COMMAND = '/craft:run';
const WORD_SEPARATOR = ' ';
// What craft prints when it opens a run: its id, the time to the second, the path of its ledger.
// The name of a file holds 255 bytes, `.md` included: a longer id names no ledger.
const RUN_KEY =
  /^([a-z0-9][a-z0-9-]{0,251})@(\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2})Z .*\/craft-runs\/\1\.md$/gm;

const flagsOf = ({ project, item }: LaunchedItem): readonly string[] => [
  ...entriesOf(project.policy).flatMap((entry) => ['--policy', entry]),
  '--boundaries',
  cutModeOf(project, item),
  ...(project.config === undefined ? [] : ['--config', project.config]),
];

const refuseStale = (stateDir: string): void => {
  if (holdsStatus(stateDir))
    throw new Error(`the state directory already holds a status: ${stateDir}`);
};

const launchEvent = (
  { home, project, item, stateDir }: CraftLaunch,
  name: string,
  prompt: string,
): Transition => ({
  kind: 'launch',
  path: project.path,
  item,
  name,
  prompt,
  flags: flagsOf({ project, item }),
  approvals: approvalsOf(project.policy),
  stateDir,
  hooks: hookHash(home, stateDir),
});

export const launchCraft = (launch: CraftLaunch): void => {
  const { claude, home, project, item, stateDir } = launch;
  refuseStale(stateDir);
  const prompt = [RUN_COMMAND, ...flagsOf(launch), item].join(WORD_SEPARATOR);
  const name = nextName(home, project, item);
  copyHooks(home, stateDir);
  appendEvent(journalPath(home), launchEvent(launch, name, prompt));
  launchSession({
    claude,
    home,
    project,
    name,
    prompt,
    settings: sessionSettings(home, stateDir, entriesOf(project.policy)),
  });
};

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

export const findRunId = (
  home: string,
  { fullId, at }: LaunchedSession,
): string | undefined => {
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
  transcriptOf(home, session.fullId) === undefined
    ? undefined
    : findRunId(home, session);

export const recordRunId = (home: string, session: LaunchedSession): void => {
  const runId = findRunId(home, session);
  if (runId === undefined) return;
  appendEvent(journalPath(home), { kind: 'run', runId });
};

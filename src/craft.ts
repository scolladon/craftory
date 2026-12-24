import { readFileSync, statSync } from 'node:fs';
import { journalPath } from './home.ts';
import { appendEvent, type Transition } from './journal.ts';
import { readEvents } from './recorder.ts';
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

type TranscriptEntry = {
  readonly toolUseResult?: { readonly stdout?: string };
};

const RUN_COMMAND = '/craft:run';
const WORD_SEPARATOR = ' ';
const LINE_END = '\n';
const RUN_KEY = /^([a-z0-9][a-z0-9-]*)@\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}Z /m;

const flagsOf = ({ policy, config }: Project): readonly string[] => [
  ...Object.entries(policy).flatMap(([action, verdict]) => [
    '--policy',
    `${action}=${verdict}`,
  ]),
  ...(config === undefined ? [] : ['--config', config]),
];

const refuseStale = (stateDir: string): void => {
  if (holdsStatus(stateDir))
    throw new Error(`the state directory already holds a status: ${stateDir}`);
};

const launchEvent = (
  { project, item, stateDir }: CraftLaunch,
  name: string,
  prompt: string,
): Transition => ({
  kind: 'launch',
  path: project.path,
  item,
  name,
  prompt,
  flags: flagsOf(project),
  approvals: project.policy,
  stateDir,
});

export const launchCraft = (launch: CraftLaunch): void => {
  const { claude, home, project, item, stateDir } = launch;
  refuseStale(stateDir);
  const prompt = [RUN_COMMAND, ...flagsOf(project), item].join(WORD_SEPARATOR);
  const name = nextName(home, project, item);
  appendEvent(journalPath(home), launchEvent(launch, name, prompt));
  launchSession({
    claude,
    home,
    project,
    name,
    prompt,
    settings: sessionSettings(home, stateDir),
  });
};

const transcriptOf = (home: string, fullId: string): string => {
  const path = readEvents(home).find(
    ({ payload }) => payload.session_id === fullId,
  )?.payload.transcript_path;
  if (typeof path !== 'string')
    throw new Error(`no recorded transcript for the session ${fullId}`);
  return path;
};

const stdoutOf = (line: string): string => {
  const entry: TranscriptEntry = JSON.parse(line);
  return entry.toolUseResult?.stdout ?? '';
};

// Claude Code removes old transcripts: one that is gone names no run.
const runIdIn = (transcript: string): string | undefined => {
  if (statSync(transcript, { throwIfNoEntry: false }) === undefined)
    return undefined;
  return readFileSync(transcript, 'utf8')
    .split(LINE_END)
    .filter((line) => line !== '')
    .map((line) => RUN_KEY.exec(stdoutOf(line))?.[1])
    .find((runId) => runId !== undefined);
};

export const findRunId = (home: string, fullId: string): string | undefined =>
  runIdIn(transcriptOf(home, fullId));

export const runIdOf = (home: string, fullId: string): string => {
  const runId = findRunId(home, fullId);
  if (runId === undefined)
    throw new Error(`no run id in the transcript of the session ${fullId}`);
  return runId;
};

export const recordRunId = (home: string, fullId: string): void => {
  const runId = findRunId(home, fullId);
  if (runId === undefined) return;
  appendEvent(journalPath(home), { kind: 'run', runId });
};

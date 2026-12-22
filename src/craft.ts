import { readFileSync } from 'node:fs';
import { journalPath } from './home.ts';
import { appendEvent } from './journal.ts';
import { readEvents } from './recorder.ts';
import type { Project } from './registry.ts';
import { launchSession } from './session-host.ts';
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

export const launchCraft = (launch: CraftLaunch): void => {
  const { claude, home, project, item, stateDir } = launch;
  if (holdsStatus(stateDir))
    throw new Error(`the state directory already holds a status: ${stateDir}`);
  const flags = flagsOf(project);
  const prompt = [RUN_COMMAND, ...flags, item].join(WORD_SEPARATOR);
  appendEvent(journalPath(home), {
    kind: 'launch',
    path: project.path,
    item,
    prompt,
    flags,
    approvals: project.policy,
    stateDir,
  });
  launchSession({
    claude,
    home,
    project,
    purpose: item,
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

const runIdIn = (transcript: string): string | undefined =>
  readFileSync(transcript, 'utf8')
    .split(LINE_END)
    .filter((line) => line !== '')
    .map((line) => RUN_KEY.exec(stdoutOf(line))?.[1])
    .find((runId) => runId !== undefined);

export const recordRunId = (home: string, fullId: string): void => {
  const runId = runIdIn(transcriptOf(home, fullId));
  if (runId === undefined) return;
  appendEvent(journalPath(home), { kind: 'run', runId });
};

import { findRunId } from './craft.ts';
import { lastItemRun, linesOf, type Run } from './hand-off.ts';
import { journalPath } from './home.ts';
import { appendEvent } from './journal.ts';
import { printable } from './printable.ts';
import type { Project } from './registry.ts';
import { launchSession, nextName } from './session-host.ts';
import { sessionSettings } from './session-settings.ts';
import { readStatus } from './state-dir.ts';
import { parseStatus, type Status } from './status.ts';

export type Leftovers = {
  readonly run: Run;
  readonly runId: string | undefined;
};
// The leftovers that a session can be told of.
type NamedLeftovers = Leftovers & { readonly runId: string };

type CleanupLaunch = {
  readonly claude: string;
  readonly home: string;
  readonly project: Project;
  readonly stateDir: string;
};

const PURPOSE = 'cleanup';
const NAME_SEPARATOR = '-';
const LINE_END = '\n';

const reportWith = (line: string): string =>
  `printf '%s\\n' '${line}' > "$CRAFT_DRIVER_STATE/status.tmp" && mv "$CRAFT_DRIVER_STATE/status.tmp" "$CRAFT_DRIVER_STATE/status"`;

const mergeSteps = (runId: string): readonly string[] => [
  `The owner merged the pull request of the craft run ${runId}. Remove its worktree and its local branch.`,
  'First check that this pull request is merged and holds every commit of the local branch. If not, change nothing and end blocked.',
  '1. Remove the worktree with git worktree remove.',
  '2. Delete the local branch.',
];

const promptFor = ({ runId }: NamedLeftovers): string =>
  [
    ...mergeSteps(runId),
    '',
    `The branch is <type>/${runId}: git worktree list shows it with its worktree. Touch nothing of another run. What is already gone is fine.`,
    'Never force the removal of a worktree. When a command refuses, stop there and end blocked. Ask no question: nobody answers.',
    'Your last tool call is one of these two. The reason is one line, with no quote.',
    reportWith('FINISHED'),
    reportWith('BLOCKED cleanup: <reason>'),
  ].join(LINE_END);

// The status of the last cleanup of a run. A cleanup that was cut, or never started, has none.
const cleanupStatus = (
  home: string,
  { path, stateDir }: Run,
): Status | undefined => {
  const events = linesOf(home, path);
  const last = events.findLastIndex(
    (event) => event.kind === 'cleanup' && event.cleans === stateDir,
  );
  if (last === -1) return undefined;
  const end = events
    .slice(last)
    .find(({ kind }) => kind === 'status' || kind === 'settled');
  return end?.kind === 'status' ? end.status : undefined;
};

// craft removes what a run left when it merges by itself: the status is then `FINISHED`.
const mergedByOwner = (home: string, path: string): Run | undefined => {
  const run = lastItemRun(home, path);
  const isDone = run?.since.some(
    (event) => event.kind === 'done' && event.item === run.item,
  );
  const end = run?.since.find((event) => event.kind === 'status');
  return isDone && end?.status.kind !== 'finished' ? run : undefined;
};

export const leftoversOf = (
  home: string,
  path: string,
): Leftovers | undefined => {
  const run = mergedByOwner(home, path);
  if (run === undefined || cleanupStatus(home, run) !== undefined)
    return undefined;
  return { run, runId: findRunId(home, run.fullId) };
};

export const tellKept = ({ name }: Run): void =>
  console.log(`what ${name} left is not removed: no run id in its transcript`);

export const tellCleanup = ({ name, stateDir }: Run): void => {
  const content = readStatus(stateDir);
  if (parseStatus(content).kind === 'cleaned') return;
  console.log(`${name} left something: ${printable(content)}`);
};

export const launchCleanup = (
  { claude, home, project, stateDir }: CleanupLaunch,
  leftovers: NamedLeftovers,
): void => {
  const { item, stateDir: cleans } = leftovers.run;
  const { path } = project;
  const prompt = promptFor(leftovers);
  const name = nextName(home, project, [PURPOSE, item].join(NAME_SEPARATOR));
  appendEvent(journalPath(home), {
    kind: 'cleanup',
    path,
    item,
    name,
    prompt,
    stateDir,
    cleans,
  });
  const settings = sessionSettings(home, stateDir);
  launchSession({ claude, home, project, name, prompt, settings });
};

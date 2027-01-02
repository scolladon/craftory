import { basename, join, resolve } from 'node:path';
import { createInterface } from 'node:readline/promises';
import type { Readable, Writable } from 'node:stream';
import { parseArgs } from 'node:util';
import {
  type Ask,
  approvalsFrom,
  approvalsOf,
  askMissing,
  entriesOf,
  isYes,
  LIST_SEPARATOR,
  refuseUnpublishable,
  widenedBy,
} from './approvals.ts';
import {
  type AutoAccept,
  autoAcceptEntryOf,
  autoAcceptFrom,
  autoAcceptOf,
  isAutoAcceptEntry,
  widenedAutoAccept,
} from './auto-accept.ts';
import {
  autoCompactWindowEntriesOf,
  autoCompactWindowFrom,
  autoCompactWindowOf,
  isAutoCompactWindowEntry,
} from './auto-compact-window.ts';
import { findFaults, ITEM_ID } from './backlog.ts';
import {
  type Caps,
  capEntriesOf,
  capsFrom,
  INFINITE,
  isCapEntry,
  shownCap,
  tokensFrom,
  widenedCaps,
  withNoCap,
} from './caps.ts';
import { checkCli, lastCheck, untestedWarning } from './cli-check.ts';
import {
  type CutModes,
  cutModeEntriesOf,
  cutModesFrom,
  isCutModeEntry,
} from './cut-mode.ts';
import { cutsView } from './cuts-view.ts';
import {
  fetchDefaultBranch,
  LOOK_BRANCH,
  readFromDefaultBranch,
} from './default-branch.ts';
import { pendingEstimate } from './estimate.ts';
import {
  type EstimateSettings,
  estimateEntriesOf,
  estimatesFrom,
  isEstimateEntry,
  widenedEstimates,
} from './estimate-settings.ts';
import { journalPath } from './home.ts';
import { init, linesToCommit } from './init.ts';
import { appendEvent, readJournalSoFar } from './journal.ts';
import {
  isKeepAwakeEntry,
  type KeepAwake,
  keepAwakeEntryOf,
  keepAwakeFrom,
  keepAwakeOf,
} from './keep-awake.ts';
import {
  isOnBlockedEntry,
  type OnBlocked,
  onBlockedEntryOf,
  onBlockedFrom,
  onBlockedOf,
  widenedOnBlocked,
} from './on-blocked.ts';
import { cutRun } from './pause.ts';
import { type Failure, failuresOf } from './preflight.ts';
import { printable } from './printable.ts';
import { type Project, readProjects, registerProject } from './registry.ts';
import { type Host, orderRetry, type RetryOrder } from './retry.ts';
import {
  isStallDelayEntry,
  stallDelayEntryOf,
  stallDelayFrom,
  stallDelayOf,
} from './stall-delay.ts';
import { start } from './start.ts';
import { statusView } from './status-view.ts';

export type Invocation = {
  readonly args: readonly string[];
  readonly caffeinate: string;
  readonly claude: string;
  readonly directory: string;
  readonly gh: string;
  readonly input: Readable & { readonly isTTY?: boolean };
  readonly node: string;
  readonly output: Writable;
  readonly userHome: string;
};

const HOME_DIRECTORY = '.craftory';
const BACKLOG_LINT = 'backlog lint';
const PREFLIGHT = 'preflight';
const STATUS = 'status';
const CUTS = 'cuts';
const WORD_SEPARATOR = ' ';
const LINE_END = '\n';
const USAGE = [
  'usage: craftory init [--name <name>] [--path <dir>] [--backlog <file>] [--prd <file>]',
  '                     [--engine <engine>] [--config <name>] [--channel <channel>] [--no-cap]',
  '                     [--policy <action>=<verdict>|item-cap=<tokens>|infinite|system-cap=<tokens>|infinite|',
  '                               estimate-<size>=<tokens>|estimate-approval=always|never|<tokens>|',
  '                               on-blocked=ask|next|accept=ask|always|cut-mode=continue|compact|split|',
  '                               cut-mode-<item>=continue|compact|split|stall-delay=<minutes>|',
  '                               auto-compact-window=<tokens>|keep-awake=always|never]...',
  '       craftory start [<item>]',
  '       craftory accept <item>',
  '       craftory park <item>',
  '       craftory skip <item>',
  '       craftory retry [--fresh] [--cap <tokens>] <item> [<message>]',
  '       craftory pause [--now]',
  '       craftory policy [--no-cap] [<action>=<verdict>|item-cap=<tokens>|infinite|system-cap=<tokens>|infinite|',
  '                        estimate-<size>=<tokens>|estimate-approval=always|never|<tokens>|',
  '                        on-blocked=ask|next|accept=ask|always|cut-mode=continue|compact|split|',
  '                        cut-mode-<item>=continue|compact|split|stall-delay=<minutes>|',
  '                        auto-compact-window=<tokens>|keep-awake=always|never]...',
  '       craftory backlog lint',
  '       craftory preflight',
  '       craftory status',
  '       craftory cuts',
].join(LINE_END);
const NO_CAP_OPTION = { 'no-cap': { type: 'boolean' } } as const;
const PROJECT_OPTIONS = {
  name: { type: 'string' },
  path: { type: 'string', default: '.' },
  backlog: { type: 'string', default: 'BACKLOG.md' },
  prd: { type: 'string' },
  engine: { type: 'string', default: 'craft' },
  config: { type: 'string' },
  channel: { type: 'string', default: 'remote-control' },
  policy: { type: 'string', multiple: true },
  ...NO_CAP_OPTION,
} as const;
const RETRY_OPTIONS = {
  fresh: { type: 'boolean' },
  cap: { type: 'string' },
} as const;
const LIMIT =
  'limit: a session runs as your user. It can change the hooks of craftory between two looks, write in its home, or answer its questions. Only a sandbox of the system prevents it.';
const CAP_LIMIT =
  'limit: a cap and an estimate count what the transcripts hold: 1.8 % under the bill on 21 sessions, 20.8 % on the worst one. The turn in flight is not seen, nor a session with no transcript.';
const NEXT_START = 'applies from the next craftory start';
// The item and the config name are parts of the launched prompt: a space in one would add a flag.
const ITEM_WORD = new RegExp(`^${ITEM_ID.source}$`);
const CONFIG_NAME = /^\w[\w-]*$/;

type Settings = Pick<
  Project,
  | 'policy'
  | 'caps'
  | 'estimates'
  | 'onBlocked'
  | 'autoAccept'
  | 'cutModes'
  | 'stallDelay'
  | 'autoCompactWindow'
  | 'keepAwake'
>;
type SettledProject = Project & {
  readonly caps: Partial<Caps>;
  readonly estimates: EstimateSettings;
  readonly onBlocked: OnBlocked;
  readonly autoAccept: AutoAccept;
  readonly cutModes: CutModes;
  readonly stallDelay: number;
  readonly keepAwake: KeepAwake;
};

const isApprovalEntry = (entry: string): boolean =>
  !isCapEntry(entry) &&
  !isEstimateEntry(entry) &&
  !isOnBlockedEntry(entry) &&
  !isAutoAcceptEntry(entry) &&
  !isCutModeEntry(entry) &&
  !isStallDelayEntry(entry) &&
  !isAutoCompactWindowEntry(entry) &&
  !isKeepAwakeEntry(entry);

const settingsFrom = (entries: readonly string[]): Settings => ({
  policy: approvalsFrom(entries.filter(isApprovalEntry)),
  caps: capsFrom(entries.filter(isCapEntry)),
  estimates: estimatesFrom(entries.filter(isEstimateEntry)),
  ...onBlockedFrom(entries.filter(isOnBlockedEntry)),
  ...autoAcceptFrom(entries.filter(isAutoAcceptEntry)),
  cutModes: cutModesFrom(entries.filter(isCutModeEntry)),
  ...stallDelayFrom(entries.filter(isStallDelayEntry)),
  ...autoCompactWindowFrom(entries.filter(isAutoCompactWindowEntry)),
  ...keepAwakeFrom(entries.filter(isKeepAwakeEntry)),
});

const projectFrom = (args: readonly string[], directory: string): Project => {
  const { values } = parseArgs({ args: [...args], options: PROJECT_OPTIONS });
  const { name, path, policy = [], 'no-cap': noCap, ...settled } = values;
  const { config } = settled;
  if (config !== undefined && !CONFIG_NAME.test(config))
    throw new Error(`not a config name: ${config}`);
  const checkout = resolve(directory, path);
  return {
    name: name ?? basename(checkout),
    path: checkout,
    ...settled,
    ...settingsFrom(noCap ? withNoCap(policy) : policy),
  };
};

const registeredAt = (home: string, directory: string): Project | undefined =>
  readProjects(home).findLast(({ path }) => path === directory);

const projectAt = (home: string, directory: string): Project => {
  const project = registeredAt(home, directory);
  if (project === undefined)
    throw new Error(`no project is registered at ${directory}`);
  return project;
};

const positionalsOf = (args: readonly string[]): readonly string[] =>
  parseArgs({ args: [...args], allowPositionals: true }).positionals;

const policyEntriesFrom = (args: readonly string[]): readonly string[] => {
  const { values, positionals } = parseArgs({
    args: [...args],
    allowPositionals: true,
    options: NO_CAP_OPTION,
  });
  return values['no-cap'] ? withNoCap(positionals) : positionals;
};

const itemFrom = (args: readonly string[]): string => {
  const [item = '', ...others] = positionalsOf(args);
  if (!ITEM_WORD.test(item) || others.length > 0) throw new Error(USAGE);
  return item;
};

const askAtTerminal = async <Answer>(
  { input, output }: Invocation,
  questions: (ask: Ask) => Promise<Answer>,
): Promise<Answer> => {
  const terminal = createInterface({ input, output });
  try {
    return await questions((question) => terminal.question(question));
  } finally {
    terminal.close();
  }
};

const confirm = async (
  invocation: Invocation,
  change: string,
): Promise<void> => {
  const shown = printable(change);
  const answer = invocation.input.isTTY
    ? await askAtTerminal(invocation, (ask) => ask(`${shown}? [y/N] `))
    : '';
  if (!isYes(answer))
    throw new Error(`nothing changed: ${shown} needs your yes at a terminal`);
};

const confirmChanges = async (
  invocation: Invocation,
  changesNow: () => readonly string[],
): Promise<void> => {
  const change = changesNow().join(LIST_SEPARATOR);
  if (change === '') return;
  await confirm(invocation, change);
  // An answer can take hours: the yes holds only for the change it was asked for.
  if (changesNow().join(LIST_SEPARATOR) !== change)
    throw new Error(
      'nothing changed: the project changed before your yes, give the order again',
    );
};

const wideningOf = (before: Project, after: Settings): readonly string[] => {
  const widened = [
    ...widenedBy(before.policy, after.policy),
    ...widenedCaps(before.caps, after.caps),
    ...widenedEstimates(before.estimates, after.estimates),
    ...widenedOnBlocked(before, after),
    ...widenedAutoAccept(before, after),
  ];
  if (widened.length === 0) return [];
  return [`approve ${widened.join(LIST_SEPARATOR)} in ${before.name}`];
};

// A record lost to its name would make the next init of its path a first one, which asks nothing.
const replacedBy = (home: string, project: Project): readonly string[] =>
  readProjects(home)
    .filter(({ name, path }) => name === project.name && path !== project.path)
    .map(({ name, path }) => `replace ${name} at ${path}`);

const changesOf = (home: string, project: Project): readonly string[] => {
  const replaced = replacedBy(home, project);
  const before = registeredAt(home, project.path);
  if (before === undefined) return replaced;
  return [...replaced, ...wideningOf(before, project)];
};

const runInit = async (
  invocation: Invocation,
  args: readonly string[],
): Promise<void> => {
  const asked = projectFrom(args, invocation.directory);
  const given = invocation.input.isTTY
    ? await askAtTerminal(invocation, (ask) => askMissing(ask, asked.policy))
    : asked.policy;
  const policy = approvalsOf(given);
  const project = { ...asked, policy };
  const home = homeOf(invocation);
  refuseUnpublishable(policy);
  await confirmChanges(invocation, () => changesOf(home, project));
  init(home, project);
  console.log(LIMIT);
  console.log(CAP_LIMIT);
  for (const line of linesToCommit(project)) console.log(line);
};

const lintBacklog = ({ path, backlog }: Project): void => {
  fetchDefaultBranch(path, LOOK_BRANCH);
  const faults = findFaults(readFromDefaultBranch(path, backlog, LOOK_BRANCH));
  for (const { line, reason } of faults)
    console.log(`${backlog}:${line}: ${printable(reason)}`);
  if (faults.length > 0) throw new Error(`${backlog} has faulty lines`);
};

const showFailure = ({ problem, fix, lines = [] }: Failure): void => {
  console.log(printable(problem));
  console.log(`  fix: ${printable(fix)}`);
  for (const line of lines) console.log(line);
};

const runPreflight = async (
  { claude, gh, node, userHome }: Invocation,
  home: string,
  project: Project,
): Promise<void> => {
  const warning = untestedWarning(claude);
  if (warning !== undefined) console.log(warning);
  const failures = failuresOf({ claude, gh, node, project, userHome });
  for (const failure of failures) showFailure(failure);
  // Last: it takes seconds, and the rows above are printed before it starts.
  await checkCli({ claude, home, project });
  const failure = lastCheck(home)?.failure;
  if (failure !== undefined) showFailure(failure);
  const count = failures.length + (failure === undefined ? 0 : 1);
  if (count > 0) throw new Error(`preflight: failed checks: ${count}`);
};

const showStatus = (invocation: Invocation, project: Project): void => {
  const { claude } = invocation;
  const home = homeOf(invocation);
  for (const line of statusView({ claude, home, project })) console.log(line);
};

const showCuts = (home: string, { path }: Project): void => {
  for (const line of cutsView(home, path)) console.log(line);
};

const homeOf = ({ userHome }: Invocation): string =>
  join(userHome, HOME_DIRECTORY);

const runStart = (
  invocation: Invocation,
  args: readonly string[],
): Promise<void> => {
  const { caffeinate, claude, directory, gh } = invocation;
  const item = args.length === 0 ? undefined : itemFrom(args);
  const home = homeOf(invocation);
  const project = projectAt(home, directory);
  return start({ caffeinate, claude, gh, home, project, item });
};

const hostOf = (invocation: Invocation): Host => ({
  claude: invocation.claude,
  home: homeOf(invocation),
  confirm: (change) => confirm(invocation, change),
});

const retryFrom = (args: readonly string[]): RetryOrder => {
  const { values, positionals } = parseArgs({
    args: [...args],
    allowPositionals: true,
    options: RETRY_OPTIONS,
  });
  const [item, message, ...others] = positionals;
  if (!item || others.length > 0) throw new Error(USAGE);
  const mode = values.fresh ? 'fresh' : 'continue';
  const cap = values.cap === undefined ? undefined : tokensFrom(values.cap);
  return { item, message, mode, cap };
};

const runRetry = async (
  invocation: Invocation,
  args: readonly string[],
): Promise<void> => {
  const order = retryFrom(args);
  const host = hostOf(invocation);
  const project = projectAt(host.home, invocation.directory);
  await orderRetry(host, project, order);
  return runStart(invocation, []);
};

const acceptanceOf = (
  home: string,
  { name, path }: Project,
  item: string,
): string => {
  const change = `accept ${item} in ${name}`;
  const events = readJournalSoFar(journalPath(home));
  const pending = pendingEstimate(events, path, item);
  if (pending === undefined) return change;
  const { tokens, cap } = pending;
  const figure =
    tokens === undefined ? 'no estimate' : `an estimate of ${tokens} tokens`;
  const limit = cap === INFINITE ? shownCap(cap) : `a cap of ${cap}`;
  return `${change} with ${figure} and ${limit}`;
};

const acceptItem = async (
  invocation: Invocation,
  item: string,
): Promise<void> => {
  const home = homeOf(invocation);
  const project = projectAt(home, invocation.directory);
  const { path } = project;
  await confirmChanges(invocation, () => [acceptanceOf(home, project, item)]);
  appendEvent(journalPath(home), { kind: 'accept', path, item, origin: 'cli' });
};

const orderItem = (
  invocation: Invocation,
  kind: 'park' | 'skip',
  item: string,
): void => {
  const home = homeOf(invocation);
  const { path } = projectAt(home, invocation.directory);
  appendEvent(journalPath(home), { kind, path, item, origin: 'cli' });
};

const orderPause = async (
  invocation: Invocation,
  args: readonly string[],
): Promise<void> => {
  const options = { now: { type: 'boolean' } } as const;
  const { now } = parseArgs({ args: [...args], options }).values;
  const home = homeOf(invocation);
  const project = projectAt(home, invocation.directory);
  const { path } = project;
  appendEvent(journalPath(home), { kind: 'pause', path, origin: 'cli' });
  if (now) await cutRun(invocation.claude, home, project);
};

const writePolicy = (home: string, project: SettledProject): void => {
  const { path, policy, caps, estimates } = project;
  const { onBlocked, autoAccept, cutModes, stallDelay, keepAwake } = project;
  registerProject(home, project);
  appendEvent(journalPath(home), {
    kind: 'policy',
    path,
    approvals: policy,
    caps,
    estimates,
    onBlocked,
    autoAccept,
    cutModes,
    stallDelay,
    ...autoCompactWindowOf(project),
    keepAwake,
    origin: 'cli',
  });
};

const settledBy = (project: Project, given: Settings): SettledProject => ({
  ...project,
  policy: approvalsOf({ ...project.policy, ...given.policy }),
  caps: { ...project.caps, ...given.caps },
  estimates: { ...project.estimates, ...given.estimates },
  onBlocked: given.onBlocked ?? onBlockedOf(project),
  autoAccept: given.autoAccept ?? autoAcceptOf(project),
  cutModes: { ...project.cutModes, ...given.cutModes },
  stallDelay: given.stallDelay ?? stallDelayOf(project),
  ...autoCompactWindowOf(given),
  keepAwake: given.keepAwake ?? keepAwakeOf(project),
});

const setPolicy = async (
  invocation: Invocation,
  entries: readonly string[],
): Promise<void> => {
  const home = homeOf(invocation);
  const given = settingsFrom(entries);
  await confirmChanges(invocation, () => {
    const before = projectAt(home, invocation.directory);
    return wideningOf(before, settledBy(before, given));
  });
  // An entry that the order does not name may have changed during the answer.
  writePolicy(home, settledBy(projectAt(home, invocation.directory), given));
};

const shownEntriesOf = (project: Project): readonly string[] => {
  const { policy, caps, estimates } = project;
  return [
    ...entriesOf(policy),
    ...capEntriesOf(caps),
    ...estimateEntriesOf(estimates),
    onBlockedEntryOf(project),
    autoAcceptEntryOf(project),
    ...cutModeEntriesOf(project),
    stallDelayEntryOf(project),
    keepAwakeEntryOf(project),
    ...autoCompactWindowEntriesOf(project),
  ];
};

const runPolicy = async (
  invocation: Invocation,
  entries: readonly string[],
): Promise<void> => {
  if (entries.length > 0) await setPolicy(invocation, entries);
  const project = projectAt(homeOf(invocation), invocation.directory);
  for (const entry of shownEntriesOf(project)) console.log(entry);
  console.log(LIMIT);
  console.log(CAP_LIMIT);
  if (entries.length > 0) console.log(NEXT_START);
};

export const craftory = async (invocation: Invocation): Promise<void> => {
  const { args: words, directory } = invocation;
  const home = homeOf(invocation);
  const [command, ...args] = words;
  if (command === 'init') return runInit(invocation, args);
  if (command === 'policy')
    return runPolicy(invocation, policyEntriesFrom(args));
  if (command === 'start') return runStart(invocation, args);
  if (command === 'accept') return acceptItem(invocation, itemFrom(args));
  if (command === 'park' || command === 'skip')
    return orderItem(invocation, command, itemFrom(args));
  if (command === 'retry') return runRetry(invocation, args);
  if (command === 'pause') return orderPause(invocation, args);
  if (words.join(WORD_SEPARATOR) === BACKLOG_LINT)
    return lintBacklog(projectAt(home, directory));
  if (words.join(WORD_SEPARATOR) === PREFLIGHT)
    return runPreflight(invocation, home, projectAt(home, directory));
  if (words.join(WORD_SEPARATOR) === STATUS)
    return showStatus(invocation, projectAt(home, directory));
  if (words.join(WORD_SEPARATOR) === CUTS)
    return showCuts(home, projectAt(home, directory));
  throw new Error(USAGE);
};

// The process of the entry, or what stands for it in a test.
type Shell = {
  readonly stderr: Writable;
  exitCode?: NodeJS.Process['exitCode'];
};

const REFUSED = 1;

// Left to Node, an error is shown with a stack that says nothing to the owner.
const tellRefusal =
  (shell: Shell) =>
  (error: unknown): void => {
    const { message } = error as Error;
    shell.stderr.write(`${message}${LINE_END}`);
    shell.exitCode = REFUSED;
  };

export const craftoryIn = (
  shell: Shell,
  invocation: Invocation,
): Promise<void> => craftory(invocation).catch(tellRefusal(shell));

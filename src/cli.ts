import { basename, join, resolve } from 'node:path';
import { parseArgs } from 'node:util';
import { findFaults } from './backlog.ts';
import { fetchDefaultBranch, readFromDefaultBranch } from './default-branch.ts';
import { journalPath } from './home.ts';
import { init, linesToCommit } from './init.ts';
import { appendEvent } from './journal.ts';
import { cutRun } from './pause.ts';
import { printable } from './printable.ts';
import { type Project, readProjects } from './registry.ts';
import { orderRetry } from './retry.ts';
import { start } from './start.ts';

export type Invocation = {
  readonly args: readonly string[];
  readonly claude: string;
  readonly directory: string;
  readonly gh: string;
  readonly userHome: string;
};

const HOME_DIRECTORY = '.craftory';
const BACKLOG_LINT = 'backlog lint';
const WORD_SEPARATOR = ' ';
const LINE_END = '\n';
const USAGE = [
  'usage: craftory init [--name <name>] [--path <dir>] [--backlog <file>] [--prd <file>]',
  '                     [--engine <engine>] [--config <name>] [--channel <channel>]',
  '                     [--policy <action>=<verdict>]...',
  '       craftory start [<item>]',
  '       craftory accept <item>',
  '       craftory park <item>',
  '       craftory skip <item>',
  '       craftory retry [--fresh] <item> [<message>]',
  '       craftory pause [--now]',
  '       craftory backlog lint',
].join(LINE_END);
const PROJECT_OPTIONS = {
  name: { type: 'string' },
  path: { type: 'string', default: '.' },
  backlog: { type: 'string', default: 'BACKLOG.md' },
  prd: { type: 'string' },
  engine: { type: 'string', default: 'craft' },
  config: { type: 'string' },
  channel: { type: 'string', default: 'remote-control' },
  policy: { type: 'string', multiple: true },
} as const;
const RETRY_OPTIONS = { fresh: { type: 'boolean' } } as const;
const APPROVAL_SEPARATOR = '=';
const APPROVAL = /^[^=]+=[^=]+$/;

const approvalOf = (entry: string): readonly [string, string] => {
  if (!APPROVAL.test(entry))
    throw new Error(`not an <action>=<verdict> policy: ${entry}`);
  const index = entry.indexOf(APPROVAL_SEPARATOR);
  return [entry.slice(0, index), entry.slice(index + 1)];
};

const projectFrom = (args: readonly string[], directory: string): Project => {
  const { values } = parseArgs({ args: [...args], options: PROJECT_OPTIONS });
  const { name, path, policy = [], ...settled } = values;
  const checkout = resolve(directory, path);
  return {
    name: name ?? basename(checkout),
    path: checkout,
    ...settled,
    policy: Object.fromEntries(policy.map(approvalOf)),
  };
};

const projectAt = (home: string, directory: string): Project => {
  const project = readProjects(home).findLast(({ path }) => path === directory);
  if (project === undefined)
    throw new Error(`no project is registered at ${directory}`);
  return project;
};

const positionalsOf = (args: readonly string[]): readonly string[] =>
  parseArgs({ args: [...args], allowPositionals: true }).positionals;

const itemFrom = (args: readonly string[]): string => {
  const [item, ...others] = positionalsOf(args);
  if (!item || others.length > 0) throw new Error(USAGE);
  return item;
};

const runInit = (home: string, project: Project): void => {
  init(home, project);
  for (const line of linesToCommit(project)) console.log(line);
};

const lintBacklog = ({ path, backlog }: Project): void => {
  fetchDefaultBranch(path);
  const faults = findFaults(readFromDefaultBranch(path, backlog));
  for (const { line, reason } of faults)
    console.log(`${backlog}:${line}: ${printable(reason)}`);
  if (faults.length > 0) throw new Error(`${backlog} has faulty lines`);
};

const homeOf = ({ userHome }: Invocation): string =>
  join(userHome, HOME_DIRECTORY);

const runStart = (
  invocation: Invocation,
  args: readonly string[],
): Promise<void> => {
  const { claude, directory, gh } = invocation;
  const item = args.length === 0 ? undefined : itemFrom(args);
  const home = homeOf(invocation);
  return start({ claude, gh, home, project: projectAt(home, directory), item });
};

const runRetry = (
  invocation: Invocation,
  args: readonly string[],
): Promise<void> => {
  const { values, positionals } = parseArgs({
    args: [...args],
    allowPositionals: true,
    options: RETRY_OPTIONS,
  });
  const [item, message, ...others] = positionals;
  if (!item || others.length > 0) throw new Error(USAGE);
  const home = homeOf(invocation);
  const project = projectAt(home, invocation.directory);
  orderRetry({ claude: invocation.claude, home }, project, {
    item,
    message,
    mode: values.fresh ? 'fresh' : 'continue',
  });
  return runStart(invocation, []);
};

const orderItem = (
  invocation: Invocation,
  kind: 'accept' | 'park' | 'skip',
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

export const craftory = async (invocation: Invocation): Promise<void> => {
  const { args: words, directory } = invocation;
  const home = homeOf(invocation);
  const [command, ...args] = words;
  if (command === 'init') return runInit(home, projectFrom(args, directory));
  if (command === 'start') return runStart(invocation, args);
  if (command === 'accept' || command === 'park' || command === 'skip')
    return orderItem(invocation, command, itemFrom(args));
  if (command === 'retry') return runRetry(invocation, args);
  if (command === 'pause') return orderPause(invocation, args);
  if (words.join(WORD_SEPARATOR) === BACKLOG_LINT)
    return lintBacklog(projectAt(home, directory));
  throw new Error(USAGE);
};

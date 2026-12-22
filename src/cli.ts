import { basename, join, resolve } from 'node:path';
import { parseArgs } from 'node:util';
import { findFaults } from './backlog.ts';
import { fetchDefaultBranch, readFromDefaultBranch } from './default-branch.ts';
import { journalPath } from './home.ts';
import { init, linesToCommit } from './init.ts';
import { appendEvent } from './journal.ts';
import { type Project, readProjects } from './registry.ts';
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

const itemFrom = (args: readonly string[]): string => {
  const { positionals } = parseArgs({
    args: [...args],
    allowPositionals: true,
  });
  const [item, ...others] = positionals;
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
    console.log(`${backlog}:${line}: ${reason}`);
  if (faults.length > 0) throw new Error(`${backlog} has faulty lines`);
};

export const craftory = async (invocation: Invocation): Promise<void> => {
  const { claude, directory, gh, userHome } = invocation;
  const home = join(userHome, HOME_DIRECTORY);
  const [command, ...args] = invocation.args;
  if (command === 'init') return runInit(home, projectFrom(args, directory));
  if (command === 'start') {
    const item = args.length === 0 ? undefined : itemFrom(args);
    const project = projectAt(home, directory);
    return start({ claude, gh, home, project, item });
  }
  if (command === 'accept' || command === 'park') {
    const item = itemFrom(args);
    const { path } = projectAt(home, directory);
    return appendEvent(journalPath(home), { kind: command, path, item });
  }
  if (invocation.args.join(WORD_SEPARATOR) === BACKLOG_LINT)
    return lintBacklog(projectAt(home, directory));
  throw new Error(USAGE);
};

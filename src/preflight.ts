import { spawnSync } from 'node:child_process';
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { missingApprovals, unpublishable } from './approvals.ts';
import { backlogKey, manifestOf } from './init.ts';
import type { Project } from './registry.ts';
import { NO_API_KEY } from './session-settings.ts';

export type Preflight = {
  readonly claude: string;
  readonly gh: string;
  readonly node: string;
  readonly project: Project;
  readonly userHome: string;
};

export type Failure = {
  readonly problem: string;
  readonly fix: string;
  // Printed as they are: their indentation is part of the YAML.
  readonly lines?: readonly string[];
};

type Answer = {
  readonly started: boolean;
  readonly succeeded: boolean;
  readonly stdout: string;
  readonly text: string;
};

type Plugin = {
  readonly id: string;
  readonly enabled: boolean;
  readonly installPath: string;
  // There for an install of one project only.
  readonly projectPath?: string;
  // There for a plugin read from its own folder: its installPath is then stale.
  readonly readFromFolder?: string;
};

export const NODE_RANGE = '^22.18 || >=24.2';
const ENGINE = 'craft';
const PLUGIN = `${ENGINE}@scolladon`;
const DRIVER_CONTRACT = 'scripts/driver-state.sh';
const FENCE = '---';
const BACKLOG_KEY = /^(["']?)backlog\1\s*:(\s|$)/;
const ADD_KEY = 'add these lines under its first --- line, then commit it';
const UPDATE_CLAUDE = 'claude update, then craftory preflight';
const ADD_ORIGIN =
  'git remote add origin <url>, after git init if this is not a repository';
const LOG_IN =
  'gh auth login, or git remote set-url origin <url> when the login is good';
const SUBSCRIPTION = 'claude.ai';
const LOGIN = /"authMethod":\s*"([^"]*)"/;
const SWITCHED_OFF = /"disableRemoteControl"\s*:\s*true/;
const USE_SUBSCRIPTION =
  'remove apiKeyHelper, ANTHROPIC_AUTH_TOKEN, CLAUDE_CODE_OAUTH_TOKEN and CLAUDE_CODE_USE_* from the shell, ~/.claude/settings.json, .claude/settings.json and .claude/settings.local.json, then claude auth login if another login is still named';

const isSupported = (version: string): boolean => {
  const [major = 0, minor = 0] = version.split('.').map(Number);
  if (major === 22) return minor >= 18;
  if (major === 24) return minor >= 2;
  return major > 24;
};

const nodeFailure = ({ node }: Preflight): Failure | undefined => {
  if (isSupported(node)) return undefined;
  return {
    problem: `Node ${node} is not in ${NODE_RANGE}`,
    fix: 'install Node 24.2 or later',
  };
};

const answerOf = (
  program: string,
  args: readonly string[],
  checkout: string,
): Answer => {
  const { error, status, stdout, stderr } = spawnSync(program, args, {
    cwd: checkout,
    encoding: 'utf8',
  });
  const text = error?.message ?? `${stdout}${stderr}`;
  const started = error === undefined;
  return { started, succeeded: status === 0, stdout, text };
};

const fixOf = ({ started }: Answer, program: string, fix: string): string =>
  started ? fix : `install ${program}`;

const jsonIn = ({ succeeded, stdout }: Answer): unknown => {
  if (!succeeded) return undefined;
  try {
    return JSON.parse(stdout);
  } catch {
    // Not JSON is no answer: the failure shows the text of the CLI.
    return undefined;
  }
};

const trustFailure = ({ claude, project }: Preflight): Failure | undefined => {
  const { path } = project;
  const answer = answerOf(claude, ['workspace-trust', '--json'], path);
  const verdict = jsonIn(answer) as { trusted?: unknown } | null | undefined;
  const trusted = verdict?.trusted;
  if (trusted === true) return undefined;
  if (trusted === false)
    return {
      problem: `Claude Code does not trust ${path}`,
      fix: `run \`claude\` in '${path}' once and accept the trust prompt`,
    };
  return {
    problem: `claude does not say whether it trusts ${path}: ${answer.text}`,
    fix: fixOf(answer, 'claude', UPDATE_CLAUDE),
  };
};

const remoteFailure = ({ gh, project }: Preflight): Failure | undefined => {
  const { path } = project;
  const origin = answerOf('git', ['remote', 'get-url', 'origin'], path);
  if (!origin.succeeded)
    return {
      problem: `git gives no remote origin: ${origin.text}`,
      fix: fixOf(origin, 'git', ADD_ORIGIN),
    };
  const repository = answerOf(gh, ['repo', 'view', '--json', 'url'], path);
  if (repository.succeeded) return undefined;
  return {
    problem: `gh cannot read the repository: ${repository.text}`,
    fix: fixOf(repository, 'gh', LOG_IN),
  };
};

// The listing holds the installs of other projects too, and one for each marketplace.
const craftIn = (
  listing: readonly Plugin[],
  checkout: string,
): Plugin | undefined => {
  const here = listing.filter(
    ({ id, projectPath = checkout }) =>
      id.startsWith(`${ENGINE}@`) && projectPath === checkout,
  );
  return here.find(({ enabled }) => enabled) ?? here[0];
};

const contractFailure = (plugin: Plugin): Failure | undefined => {
  const { id, installPath, readFromFolder } = plugin;
  const script = join(readFromFolder ?? installPath, DRIVER_CONTRACT);
  if (existsSync(script)) return undefined;
  return {
    problem: `${id} has no driver contract: ${script} is missing`,
    fix:
      readFromFolder === undefined
        ? `claude plugin update ${id}`
        : `git -C '${readFromFolder}' pull`,
  };
};

const pluginFailure = (plugin: Plugin | undefined): Failure | undefined => {
  if (plugin === undefined)
    return {
      problem: `the plugin ${ENGINE} is not installed`,
      fix: `claude plugin install ${PLUGIN}, after claude plugin marketplace add scolladon/craft if the marketplace is unknown`,
    };
  const { id, enabled } = plugin;
  if (enabled) return contractFailure(plugin);
  return {
    problem: `${id} is disabled in this project`,
    fix: `claude plugin enable ${id}`,
  };
};

const engineFailure = ({ claude, project }: Preflight): Failure | undefined => {
  const { engine, path } = project;
  if (engine !== ENGINE)
    return {
      problem: `craftory cannot run the engine ${engine}`,
      fix: `craftory init --engine ${ENGINE}, with your other flags given again: it replaces the record`,
    };
  const answer = answerOf(claude, ['plugin', 'list', '--json'], path);
  const listing = jsonIn(answer);
  if (Array.isArray(listing)) return pluginFailure(craftIn(listing, path));
  return {
    problem: `claude cannot list its plugins: ${answer.text}`,
    fix: fixOf(answer, 'claude', UPDATE_CLAUDE),
  };
};

const frontMatterOf = (text: string): readonly string[] | undefined => {
  const [first = '', ...lines] = text.split('\n');
  if (first.trim() !== FENCE) return undefined;
  const end = lines.findIndex((line) => line.trim() === FENCE);
  return end === -1 ? lines : lines.slice(0, end);
};

const textOf = (file: string): string =>
  existsSync(file) ? readFileSync(file, 'utf8') : '';

const manifestFailure = ({ project }: Preflight): Failure | undefined => {
  const manifest = manifestOf(project);
  const frontMatter = frontMatterOf(textOf(join(project.path, manifest)));
  if (frontMatter?.some((line) => BACKLOG_KEY.test(line))) return undefined;
  const problem = `the manifest ${manifest} has no backlog: key`;
  const key = backlogKey(project.backlog);
  if (frontMatter) return { problem, fix: ADD_KEY, lines: key };
  return {
    problem,
    fix: `put these lines at the top of ${manifest}, then commit it`,
    lines: [FENCE, ...key, FENCE],
  };
};

const approvalsFailure = ({ project }: Preflight): Failure | undefined => {
  const missing = missingApprovals(project.policy);
  if (missing.length === 0) return undefined;
  const entries = missing.map((action) => `${action}=always`).join(' ');
  return {
    problem: unpublishable(missing),
    fix: `craftory policy ${entries}, and answer yes at a terminal`,
  };
};

const loginFailure = ({ claude, project }: Preflight): Failure | undefined => {
  const settings = JSON.stringify({ env: NO_API_KEY });
  const args = ['--settings', settings, 'auth', 'status'];
  const answer = answerOf(claude, args, project.path);
  const login = LOGIN.exec(answer.stdout)?.[1];
  if (login === undefined)
    return {
      problem: `claude does not say its login: ${answer.text}`,
      fix: fixOf(answer, 'claude', UPDATE_CLAUDE),
    };
  if (answer.succeeded && login === SUBSCRIPTION) return undefined;
  // The login alone: the whole answer can hold the email of the owner.
  return {
    problem: `Remote Control needs the login ${SUBSCRIPTION}, and claude auth status says ${login}`,
    fix: USE_SUBSCRIPTION,
  };
};

// A `true` in any of them turns the channel off, whatever the others say.
const settingsFilesOf = ({
  project,
  userHome,
}: Preflight): readonly string[] => [
  join(userHome, '.claude/settings.json'),
  join(project.path, '.claude/settings.json'),
  join(project.path, '.claude/settings.local.json'),
];

const switchFailure = (asked: Preflight): Failure | undefined => {
  const files = settingsFilesOf(asked).filter((file) =>
    SWITCHED_OFF.test(textOf(file)),
  );
  if (files.length === 0) return undefined;
  return {
    problem: `Remote Control is turned off in ${files.join(' and ')}`,
    fix: 'remove this key from each file named',
    lines: ['"disableRemoteControl": true'],
  };
};

export const failuresOf = (asked: Preflight): readonly Failure[] =>
  [
    nodeFailure(asked),
    trustFailure(asked),
    remoteFailure(asked),
    engineFailure(asked),
    manifestFailure(asked),
    approvalsFailure(asked),
    loginFailure(asked),
    switchFailure(asked),
  ].filter((failure) => failure !== undefined);

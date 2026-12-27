import { spawnSync } from 'node:child_process';
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { LIST_SEPARATOR, missingApprovals } from './approvals.ts';
import { backlogKey, manifestOf } from './init.ts';
import type { Project } from './registry.ts';

export type Preflight = {
  readonly claude: string;
  readonly gh: string;
  readonly project: Project;
};

export type Failure = {
  readonly problem: string;
  readonly fix: string;
  // Printed as they are: their indentation is part of the YAML.
  readonly lines?: readonly string[];
};

type Answer = {
  readonly succeeded: boolean;
  readonly stdout: string;
  readonly text: string;
};

const FENCE = '---';
const BACKLOG_KEY = /^(["']?)backlog\1\s*:(\s|$)/;
const ADD_KEY =
  'add these lines between its first two --- lines, then commit it';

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
  return { succeeded: status === 0, stdout, text };
};

const trustIn = ({ succeeded, stdout }: Answer): unknown => {
  if (!succeeded) return undefined;
  try {
    return JSON.parse(stdout).trusted;
  } catch {
    // Not JSON is no verdict: the failure shows the text of the CLI.
    return undefined;
  }
};

const trustFailure = ({ claude, project }: Preflight): Failure | undefined => {
  const { path } = project;
  const answer = answerOf(claude, ['workspace-trust', '--json'], path);
  const trusted = trustIn(answer);
  if (trusted === true) return undefined;
  if (trusted === false)
    return {
      problem: `Claude Code does not trust ${path}`,
      fix: `run \`claude\` in ${path} once and accept the trust prompt`,
    };
  return {
    problem: `claude does not say whether it trusts ${path}: ${answer.text}`,
    fix: 'claude update, then craftory preflight',
  };
};

const remoteFailure = ({ gh, project }: Preflight): Failure | undefined => {
  const { path } = project;
  const origin = answerOf('git', ['remote', 'get-url', 'origin'], path);
  if (!origin.succeeded)
    return {
      problem: 'no git remote is named origin',
      fix: 'git remote add origin <url>',
    };
  const repository = answerOf(gh, ['repo', 'view', '--json', 'url'], path);
  if (repository.succeeded) return undefined;
  return {
    problem: `gh cannot read the repository: ${repository.text}`,
    fix: 'gh auth login, or git remote set-url origin <url> when the login is good',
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
    problem: `craftory needs ${missing.join(LIST_SEPARATOR)} approved, or no pull request can exist`,
    fix: `craftory policy ${entries}, and answer yes at a terminal`,
  };
};

export const failuresOf = (asked: Preflight): readonly Failure[] =>
  [
    trustFailure(asked),
    remoteFailure(asked),
    manifestFailure(asked),
    approvalsFailure(asked),
  ].filter((failure) => failure !== undefined);

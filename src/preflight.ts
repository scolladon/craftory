import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { LIST_SEPARATOR, missingApprovals } from './approvals.ts';
import { backlogKey, manifestOf } from './init.ts';
import type { Project } from './registry.ts';

export type Preflight = { readonly project: Project };

export type Failure = {
  readonly problem: string;
  readonly fix: string;
  // Printed as they are: their indentation is part of the YAML.
  readonly lines?: readonly string[];
};

const FENCE = '---';
const BACKLOG_KEY = /^(["']?)backlog\1\s*:(\s|$)/;
const ADD_KEY =
  'add these lines between its first two --- lines, then commit it';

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
  [manifestFailure(asked), approvalsFailure(asked)].filter(
    (failure) => failure !== undefined,
  );

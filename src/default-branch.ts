import { execFileSync } from 'node:child_process';

const DEFAULT_BRANCH = 'refs/craftory/default';

const git = (checkout: string, args: readonly string[]): string =>
  execFileSync('git', args, { cwd: checkout, encoding: 'utf8' });

export const fetchDefaultBranch = (checkout: string): void => {
  git(checkout, [
    'fetch',
    '--quiet',
    '--no-tags',
    '--no-write-fetch-head',
    'origin',
    `+HEAD:${DEFAULT_BRANCH}`,
  ]);
};

export const readFromDefaultBranch = (checkout: string, file: string): string =>
  git(checkout, ['cat-file', 'blob', `${DEFAULT_BRANCH}:${file}`]);

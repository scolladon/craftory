import { execFileSync } from 'node:child_process';

const DEFAULT_BRANCH = 'refs/craftory/default';
// For a command that only looks: two fetches into one ref at once make one of them fail, and that ends a start.
export const LOOK_BRANCH = 'refs/craftory/look';

const git = (checkout: string, args: readonly string[]): string =>
  execFileSync('git', args, { cwd: checkout, encoding: 'utf8' });

export const fetchDefaultBranch = (
  checkout: string,
  ref = DEFAULT_BRANCH,
): void => {
  git(checkout, [
    'fetch',
    '--quiet',
    '--no-tags',
    '--no-write-fetch-head',
    'origin',
    `+HEAD:${ref}`,
  ]);
};

export const readFromDefaultBranch = (
  checkout: string,
  file: string,
  ref = DEFAULT_BRANCH,
): string => git(checkout, ['cat-file', 'blob', `${ref}:${file}`]);

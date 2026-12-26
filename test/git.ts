import { execFileSync } from 'node:child_process';
import { writeFileSync } from 'node:fs';
import { join } from 'node:path';

const IDENTITY = ['-c', 'user.name=Test', '-c', 'user.email=test@example.com'];

export const git = (directory: string, ...args: readonly string[]): string =>
  execFileSync('git', [...IDENTITY, ...args], {
    cwd: directory,
    encoding: 'utf8',
    stdio: 'pipe',
  });

export const remoteIn = (root: string): string => join(root, 'remote.git');

export const createAuthor = (root: string, branch: string): string => {
  const author = join(root, 'author');
  const initialBranch = `--initial-branch=${branch}`;
  git(root, 'init', '--bare', initialBranch, remoteIn(root));
  // A push would start a maintenance in the background, and a clone fails on its lock file.
  git(remoteIn(root), 'config', 'receive.autogc', 'false');
  git(root, 'init', initialBranch, author);
  git(author, 'remote', 'add', 'origin', remoteIn(root));
  return author;
};

export const commitFile = (
  directory: string,
  file: string,
  text: string,
): void => {
  writeFileSync(join(directory, file), text);
  git(directory, 'add', file);
  git(directory, 'commit', '--message', `write ${file}`);
};

export const publish = (author: string, file: string, text: string): void => {
  commitFile(author, file, text);
  git(author, 'push', 'origin', 'HEAD');
};

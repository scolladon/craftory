import {
  existsSync,
  mkdtempSync,
  readFileSync,
  realpathSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import {
  fetchDefaultBranch,
  LOOK_BRANCH,
  readFromDefaultBranch,
} from '../src/default-branch.ts';
import { commitFile, createAuthor, git, publish, remoteIn } from './git.ts';

const FILE = 'BACKLOG.md';

describe('the default branch of the remote', () => {
  let root: string;
  let author: string;
  let checkout: string;

  const fetchAndRead = (): string => {
    fetchDefaultBranch(checkout);
    return readFromDefaultBranch(checkout, FILE);
  };

  const refs = (): string =>
    git(checkout, 'for-each-ref', 'refs/heads', 'refs/remotes', 'refs/tags');

  const diverge = (): void => {
    commitFile(checkout, FILE, 'unpushed\n');
    writeFileSync(join(checkout, FILE), 'dirty\n');
    publish(author, FILE, 'pushed\n');
  };

  beforeEach(() => {
    root = realpathSync(mkdtempSync(join(tmpdir(), 'craftory-test-')));
    author = createAuthor(root, 'trunk');
    commitFile(author, FILE, 'side\n');
    git(author, 'push', 'origin', 'HEAD:refs/heads/main');
    publish(author, FILE, 'first\n');
    checkout = join(root, 'toy');
    git(root, 'clone', remoteIn(root), checkout);
  });

  afterEach(() => {
    rmSync(root, { recursive: true, force: true });
  });

  it('Given a stale checkout with an unpushed commit and a dirty file, When the default branch is fetched, Then the pushed text is read', () => {
    // Arrange
    const sut = fetchAndRead;
    diverge();

    // Act
    const text = sut();

    // Assert
    expect(text).toBe('pushed\n');
  });

  it('Given a dirty checkout and a new tag on the remote, When the default branch is fetched, Then the checkout keeps its refs, its index and its files', () => {
    // Arrange
    const sut = fetchDefaultBranch;
    diverge();
    git(author, 'tag', 'v1');
    git(author, 'push', 'origin', 'v1');
    const refsBefore = refs();
    const statusBefore = git(checkout, 'status', '--porcelain');

    // Act
    sut(checkout);

    // Assert
    expect(refs()).toBe(refsBefore);
    expect(git(checkout, 'status', '--porcelain')).toBe(statusBefore);
    expect(readFileSync(join(checkout, FILE), 'utf8')).toBe('dirty\n');
    expect(existsSync(join(checkout, '.git', 'FETCH_HEAD'))).toBe(false);
  });

  it('Given a pushed commit replaced by a force-push, When the default branch is fetched again, Then the new text is read', () => {
    // Arrange
    const sut = fetchAndRead;
    sut();
    git(author, 'reset', '--hard', 'HEAD~1');
    commitFile(author, FILE, 'replaced\n');
    git(author, 'push', '--force', 'origin', 'HEAD');

    // Act
    const text = sut();

    // Assert
    expect(text).toBe('replaced\n');
  });

  it('Given a branch that was fetched, When a newer one is fetched for a look, Then the look reads the new text and the first ref keeps the old one', () => {
    // Arrange
    const sut = fetchDefaultBranch;
    sut(checkout);
    publish(author, FILE, 'second\n');

    // Act
    sut(checkout, LOOK_BRANCH);

    // Assert
    expect(readFromDefaultBranch(checkout, FILE, LOOK_BRANCH)).toBe('second\n');
    expect(readFromDefaultBranch(checkout, FILE)).toBe('first\n');
  });

  it('Given a remote that is gone after a first fetch, When the default branch is fetched again, Then it throws', () => {
    // Arrange
    const sut = fetchDefaultBranch;
    sut(checkout);
    rmSync(remoteIn(root), { recursive: true });

    // Act / Assert
    expect(() => sut(checkout)).toThrow('Command failed: git fetch');
  });
});

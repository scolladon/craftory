import { execFileSync } from 'node:child_process';
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { init, linesToCommit } from '../src/init.ts';
import { type Project, readProjects } from '../src/registry.ts';

const BACKLOG = 'BACKLOG.md';
const DEFAULT_MANIFEST = '.claude/workflow.md';
const CONFIG = 'toy';
const CONFIG_MANIFEST = '.claude/craft-toy.md';
const GIT_FIXTURE_CONFIG = [
  '-c',
  'user.name=craftory',
  '-c',
  'user.email=craftory@example.invalid',
  '-c',
  'commit.gpgsign=false',
];
const backlogBlock = (manifest: string): readonly string[] => [
  manifest,
  '---',
  'backlog:',
  '  source: file',
  `  ref: ${BACKLOG}`,
  '---',
];

const REPOSITORY_CASES = [
  {
    name: 'no craft manifest',
    committed: [],
    config: undefined,
    expected: backlogBlock(DEFAULT_MANIFEST),
  },
  {
    name: 'a committed default manifest',
    committed: [DEFAULT_MANIFEST],
    config: undefined,
    expected: [],
  },
  {
    name: 'a config name and only the default manifest',
    committed: [DEFAULT_MANIFEST],
    config: CONFIG,
    expected: backlogBlock(CONFIG_MANIFEST),
  },
  {
    name: 'a config name and its committed manifest',
    committed: [CONFIG_MANIFEST],
    config: CONFIG,
    expected: [],
  },
];

const git = (repo: string, args: readonly string[]): string =>
  execFileSync('git', ['-C', repo, ...GIT_FIXTURE_CONFIG, ...args], {
    encoding: 'utf8',
  });

const commitRepository = (repo: string, files: readonly string[]): void => {
  execFileSync('git', ['init', '-q', repo]);
  for (const file of [BACKLOG, ...files]) {
    mkdirSync(dirname(join(repo, file)), { recursive: true });
    writeFileSync(join(repo, file), '');
  }
  git(repo, ['add', '.']);
  git(repo, ['commit', '-q', '-m', 'fixture']);
};

const projectAt = (path: string, config: string | undefined): Project => ({
  name: 'toy',
  path,
  backlog: BACKLOG,
  engine: 'craft',
  ...(config === undefined ? {} : { config }),
  channel: 'remote-control',
  policy: { push: 'always', propose: 'always' },
});

describe('project init', () => {
  let dir: string;
  let repo: string;
  let home: string;

  beforeEach(() => {
    dir = mkdtempSync(join(tmpdir(), 'craftory-test-'));
    repo = join(dir, 'repo');
    home = join(dir, 'home');
  });

  afterEach(() => {
    rmSync(dir, { recursive: true, force: true });
  });

  describe('init', () => {
    it.each(REPOSITORY_CASES)(
      'Given a repository with $name, When the project is initialised, Then it is registered and the repository is unchanged',
      ({ committed, config }) => {
        // Arrange
        const sut = init;
        commitRepository(repo, committed);
        const project = projectAt(repo, config);

        // Act
        sut(home, project);

        // Assert
        expect(readProjects(home)).toEqual([project]);
        expect(git(repo, ['status', '--porcelain', '--ignored'])).toBe('');
      },
    );

    it.each([
      {
        missing: 'push',
        policy: { push: 'never', propose: 'always' },
      },
      {
        missing: 'propose',
        policy: { push: 'always', propose: 'never' },
      },
      { missing: 'push and propose', policy: {} },
    ])(
      'Given a project with $missing not approved, When it is initialised, Then it throws and no home is made',
      ({ missing, policy }) => {
        // Arrange
        const sut = init;
        const project = { ...projectAt(repo, undefined), policy };

        // Act / Assert
        expect(() => sut(home, project)).toThrow(
          `craftory needs ${missing} approved`,
        );
        expect(existsSync(home)).toBe(false);
      },
    );
  });

  describe('linesToCommit', () => {
    it.each(REPOSITORY_CASES)(
      'Given a repository with $name, When the lines to commit are asked, Then they are given and the repository is unchanged',
      ({ committed, config, expected }) => {
        // Arrange
        const sut = linesToCommit;
        commitRepository(repo, committed);
        const project = projectAt(repo, config);

        // Act
        const result = sut(project);

        // Assert
        expect(result).toEqual(expected);
        expect(git(repo, ['status', '--porcelain', '--ignored'])).toBe('');
      },
    );
  });
});

import {
  mkdirSync,
  mkdtempSync,
  realpathSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { failuresOf, type Preflight } from '../src/preflight.ts';
import type { Project } from '../src/registry.ts';
import { git } from './git.ts';

const MANIFEST = '.claude/workflow.md';
const KEY = ['backlog:', '  source: file', '  ref: BACKLOG.md'];
const SOUND_MANIFEST = ['---', ...KEY, '---', ''].join('\n');
const PROBLEM = `the manifest ${MANIFEST} has no backlog: key`;
const KEY_MISSING = {
  problem: PROBLEM,
  fix: 'add these lines between its first two --- lines, then commit it',
  lines: KEY,
};
const FRONT_MATTER_MISSING = {
  problem: PROBLEM,
  fix: `put these lines at the top of ${MANIFEST}, then commit it`,
  lines: ['---', ...KEY, '---'],
};

describe('failuresOf', () => {
  let root: string;
  let checkout: string;

  const project = (changed: Partial<Project> = {}): Project => ({
    name: 'toy',
    path: checkout,
    backlog: 'BACKLOG.md',
    engine: 'craft',
    channel: 'remote-control',
    policy: { push: 'always', propose: 'always' },
    ...changed,
  });

  const asked = (changed: Partial<Preflight> = {}): Preflight => ({
    project: project(),
    ...changed,
  });

  const writeManifest = (text: string, manifest = MANIFEST): void =>
    writeFileSync(join(checkout, manifest), text);

  beforeEach(() => {
    root = realpathSync(mkdtempSync(join(tmpdir(), 'craftory-test-')));
    checkout = join(root, 'toy');
    mkdirSync(join(checkout, '.claude'), { recursive: true });
    git(checkout, 'init');
    writeManifest(SOUND_MANIFEST);
  });

  afterEach(() => {
    rmSync(root, { recursive: true, force: true });
  });

  it('Given a sound project, When it is checked, Then there is no failure', () => {
    // Arrange
    const sut = failuresOf;

    // Act
    const failures = sut(asked());

    // Assert
    expect(failures).toEqual([]);
  });

  it('Given two faults, When the project is checked, Then both are given in the order of the checks', () => {
    // Arrange
    const sut = failuresOf;
    writeManifest('---\nphases:\n---\n');

    // Act
    const failures = sut(asked({ project: project({ policy: {} }) }));

    // Assert
    expect(failures.map(({ problem }) => problem)).toEqual([
      PROBLEM,
      'craftory needs push and propose approved, or no pull request can exist',
    ]);
  });

  describe('manifest', () => {
    it.each([
      { form: 'a block', text: SOUND_MANIFEST },
      {
        form: 'a block with CRLF',
        text: SOUND_MANIFEST.replaceAll('\n', '\r\n'),
      },
      { form: 'a flow value', text: '---\nbacklog: { source: file }\n---\n' },
      { form: 'a double quoted key', text: '---\n"backlog":\n---\n' },
      { form: 'a single quoted key', text: "---\n'backlog':\n---\n" },
      { form: 'a space before the colon', text: '---\nbacklog :\n---\n' },
      { form: 'a key after another', text: '---\nphases:\nbacklog:\n---\n' },
      { form: 'no closing fence', text: '---\nbacklog:\n  source: file' },
    ])(
      'Given a manifest that declares its backlog as $form, When the project is checked, Then there is no failure',
      ({ text }) => {
        // Arrange
        const sut = failuresOf;
        writeManifest(text);

        // Act
        const failures = sut(asked());

        // Assert
        expect(failures).toEqual([]);
      },
    );

    it.each([
      { form: 'another key', text: '---\nphases:\n---\n' },
      { form: 'an empty front matter', text: '---\n---\n' },
      { form: 'a comment', text: '---\n# backlog:\n---\n' },
      { form: 'a nested key', text: '---\nphases:\n  backlog:\n---\n' },
      { form: 'a longer key', text: '---\nbacklogs:\n---\n' },
      {
        form: 'a key that ends with the word',
        text: '---\nmy-backlog:\n---\n',
      },
      { form: 'a key with one quote', text: '---\n"backlog:\n---\n' },
      { form: 'a value stuck to the colon', text: '---\nbacklog:file\n---\n' },
      { form: 'the key in the body', text: '---\nphases:\n---\nbacklog:\n' },
      { form: 'the key in a CRLF body', text: '---\r\n---\r\nbacklog:\r\n' },
    ])(
      'Given a manifest whose front matter holds no backlog key but $form, When the project is checked, Then the failure holds the three lines to add',
      ({ text }) => {
        // Arrange
        const sut = failuresOf;
        writeManifest(text);

        // Act
        const failures = sut(asked());

        // Assert
        expect(failures).toEqual([KEY_MISSING]);
      },
    );

    it.each([
      { form: 'no front matter', text: '# Toy\n' },
      { form: 'the key and no front matter', text: 'backlog:\n---\n' },
      { form: 'nothing', text: '' },
    ])(
      'Given a manifest that holds $form, When the project is checked, Then the failure holds a whole front matter',
      ({ text }) => {
        // Arrange
        const sut = failuresOf;
        writeManifest(text);

        // Act
        const failures = sut(asked());

        // Assert
        expect(failures).toEqual([FRONT_MATTER_MISSING]);
      },
    );

    it('Given no manifest, When the project is checked, Then the failure holds a whole front matter', () => {
      // Arrange
      const sut = failuresOf;
      rmSync(join(checkout, MANIFEST));

      // Act
      const failures = sut(asked());

      // Assert
      expect(failures).toEqual([FRONT_MATTER_MISSING]);
    });

    it('Given a config name and another backlog path, When only the default manifest declares a backlog, Then the failure names the manifest of the config and that path', () => {
      // Arrange
      const sut = failuresOf;
      const named = project({ config: 'cheap', backlog: 'docs/TODO.md' });
      writeManifest('---\nphases:\n---\n', '.claude/craft-cheap.md');

      // Act
      const failures = sut(asked({ project: named }));

      // Assert
      expect(failures).toEqual([
        {
          ...KEY_MISSING,
          problem: 'the manifest .claude/craft-cheap.md has no backlog: key',
          lines: ['backlog:', '  source: file', '  ref: docs/TODO.md'],
        },
      ]);
    });
  });

  describe('approvals', () => {
    it.each([
      {
        policy: { push: 'never', propose: 'always' },
        missing: 'push',
        entries: 'push=always',
      },
      {
        policy: { push: 'always', propose: 'never' },
        missing: 'propose',
        entries: 'propose=always',
      },
      {
        policy: { push: 'never', propose: 'never' },
        missing: 'push and propose',
        entries: 'push=always propose=always',
      },
    ])(
      'Given a project with $missing refused, When it is checked, Then the fix is the policy command that approves it',
      ({ policy, missing, entries }) => {
        // Arrange
        const sut = failuresOf;

        // Act
        const failures = sut(asked({ project: project({ policy }) }));

        // Assert
        expect(failures).toEqual([
          {
            problem: `craftory needs ${missing} approved, or no pull request can exist`,
            fix: `craftory policy ${entries}, and answer yes at a terminal`,
          },
        ]);
      },
    );
  });
});

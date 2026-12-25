import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import {
  type Project,
  readProjects,
  registerProject,
} from '../src/registry.ts';

const CRAFT_PROJECT: Project = {
  name: 'toy',
  path: '/work/toy',
  backlog: 'BACKLOG.md',
  prd: 'docs/PRD.md',
  engine: 'craft',
  config: 'toy',
  channel: 'remote-control',
  policy: { push: 'always', propose: 'always' },
};
const PLAIN_PROJECT: Project = {
  name: 'notes',
  path: '/work/notes',
  backlog: 'TODO.md',
  engine: 'plain',
  channel: 'inbox',
  policy: {},
};
const MOVED_CRAFT_PROJECT: Project = {
  ...CRAFT_PROJECT,
  path: '/work/toy-moved',
};
// An object lists a key like this one before the others, whatever was added last.
const NUMBERED_CRAFT_PROJECT: Project = { ...CRAFT_PROJECT, name: '2048' };

describe('registry', () => {
  let home: string;

  beforeEach(() => {
    home = mkdtempSync(join(tmpdir(), 'craftory-test-'));
  });

  afterEach(() => {
    rmSync(home, { recursive: true, force: true });
  });

  it('Given an empty home, When the projects are read, Then there is none', () => {
    // Arrange
    const sut = readProjects;

    // Act
    const result = sut(home);

    // Assert
    expect(result).toEqual([]);
  });

  it.each([
    {
      name: 'one project',
      registered: [CRAFT_PROJECT],
      expected: [CRAFT_PROJECT],
    },
    {
      name: 'two projects',
      registered: [CRAFT_PROJECT, PLAIN_PROJECT],
      expected: [CRAFT_PROJECT, PLAIN_PROJECT],
    },
    {
      name: 'the same name twice',
      registered: [CRAFT_PROJECT, PLAIN_PROJECT, MOVED_CRAFT_PROJECT],
      expected: [PLAIN_PROJECT, MOVED_CRAFT_PROJECT],
    },
    {
      name: 'one path under a word then a number',
      registered: [CRAFT_PROJECT, PLAIN_PROJECT, NUMBERED_CRAFT_PROJECT],
      expected: [NUMBERED_CRAFT_PROJECT, PLAIN_PROJECT],
    },
  ])(
    'Given $name registered, When the projects are read, Then one record comes back for each name and each path',
    ({ registered, expected }) => {
      // Arrange
      const sut = registerProject;

      // Act
      for (const project of registered) sut(home, project);

      // Assert
      expect(readProjects(home)).toEqual(expected);
    },
  );
});

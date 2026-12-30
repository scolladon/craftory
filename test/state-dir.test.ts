import {
  mkdirSync,
  mkdtempSync,
  readdirSync,
  rmSync,
  statSync,
  symlinkSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { basename, dirname, join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import {
  createStateDir,
  holdsStatus,
  readElection,
  readJoinPrompt,
  readStatus,
  removeYield,
} from '../src/state-dir.ts';

const OWNER_ONLY_MODE = 0o700;
const PERMISSION_BITS = 0o777;
const REAL_STATE_DIR = join(
  import.meta.dirname,
  '..',
  'docs',
  'probes',
  'PB7',
  'state',
);

describe('state dir', () => {
  let parent: string;

  beforeEach(() => {
    parent = mkdtempSync(join(tmpdir(), 'craftory-test-'));
  });

  afterEach(() => {
    rmSync(parent, { recursive: true, force: true });
  });

  describe('createStateDir', () => {
    it('Given a parent, When two runs each get a state dir, Then the dirs differ, sit under the parent and are empty', () => {
      // Arrange
      const sut = createStateDir;

      // Act
      const first = sut(parent);
      const second = sut(parent);

      // Assert
      expect(first).not.toBe(second);
      expect(dirname(first)).toBe(parent);
      expect(dirname(second)).toBe(parent);
      expect(readdirSync(first)).toEqual([]);
      expect(readdirSync(second)).toEqual([]);
    });

    it('Given a parent, When a run gets a state dir, Then its name is the run prefix and six characters', () => {
      // Arrange
      const sut = createStateDir;

      // Act
      const result = sut(parent);

      // Assert
      expect(basename(result)).toMatch(/^run-.{6}$/);
    });

    it('Given a parent, When a run gets a state dir, Then only its owner can use it', () => {
      // Arrange
      const sut = createStateDir;

      // Act
      const result = sut(parent);

      // Assert
      expect(statSync(result).mode & PERMISSION_BITS).toBe(OWNER_ONLY_MODE);
    });

    it('Given a missing parent, When a run gets a state dir, Then it throws ENOENT', () => {
      // Arrange
      const sut = createStateDir;

      // Act / Assert
      expect(() => sut(join(parent, 'missing'))).toThrow(
        expect.objectContaining({ code: 'ENOENT' }),
      );
    });
  });

  describe('holdsStatus', () => {
    it('Given a new state dir, When checked, Then it holds no status', () => {
      // Arrange
      const sut = holdsStatus;
      const stateDir = createStateDir(parent);

      // Act
      const result = sut(stateDir);

      // Assert
      expect(result).toBe(false);
    });

    it('Given a state dir with a status file, When checked, Then it holds a status', () => {
      // Arrange
      const sut = holdsStatus;
      const stateDir = createStateDir(parent);
      writeFileSync(join(stateDir, 'status'), 'FINISHED\n');

      // Act
      const result = sut(stateDir);

      // Assert
      expect(result).toBe(true);
    });

    it('Given a state dir with a dangling status symlink, When checked, Then it holds a status', () => {
      // Arrange
      const sut = holdsStatus;
      const stateDir = createStateDir(parent);
      symlinkSync(join(stateDir, 'nowhere'), join(stateDir, 'status'));

      // Act
      const result = sut(stateDir);

      // Assert
      expect(result).toBe(true);
    });

    it('Given a missing state dir, When checked, Then it holds no status', () => {
      // Arrange
      const sut = holdsStatus;

      // Act
      const result = sut(join(parent, 'missing'));

      // Assert
      expect(result).toBe(false);
    });

    it('Given a state dir path that is a file, When checked, Then it throws ENOTDIR', () => {
      // Arrange
      const sut = holdsStatus;
      const filePath = join(parent, 'a-file');
      writeFileSync(filePath, '');

      // Act / Assert
      expect(() => sut(filePath)).toThrow(
        expect.objectContaining({ code: 'ENOTDIR' }),
      );
    });
  });

  describe('readStatus', () => {
    it('Given a state dir with a status file, When it is read, Then its content is returned as written', () => {
      // Arrange
      const sut = readStatus;
      const stateDir = createStateDir(parent);
      writeFileSync(join(stateDir, 'status'), 'BLOCKED build: é\n');

      // Act
      const result = sut(stateDir);

      // Assert
      expect(result).toBe('BLOCKED build: é\n');
    });
  });

  describe('readJoinPrompt', () => {
    it.each([
      { given: 'a prompt', content: '/craft:run --join é\n' },
      { given: 'no prompt', content: undefined },
    ])(
      'Given a state dir with $given to join, When it is read, Then its content is returned as written, if any',
      ({ content }) => {
        // Arrange
        const sut = readJoinPrompt;
        const stateDir = createStateDir(parent);
        if (content !== undefined)
          writeFileSync(join(stateDir, 'resume.prompt'), content);

        // Act
        const result = sut(stateDir);

        // Assert
        expect(result).toBe(content);
      },
    );
  });

  describe('removeYield', () => {
    it.each([
      { given: 'the two files of a yield', files: ['status', 'resume.prompt'] },
      { given: 'nothing', files: [] },
    ])(
      'Given a state dir with $given, When the yield is removed, Then the directory is empty',
      ({ files }) => {
        // Arrange
        const sut = removeYield;
        const stateDir = createStateDir(parent);
        for (const file of files) writeFileSync(join(stateDir, file), '');

        // Act
        sut(stateDir);

        // Assert
        expect(readdirSync(stateDir)).toEqual([]);
      },
    );

    it('Given a status that cannot be removed, When the yield is removed, Then it throws and the prompt is still there', () => {
      // Arrange
      const sut = removeYield;
      const stateDir = createStateDir(parent);
      mkdirSync(join(stateDir, 'status'));
      writeFileSync(join(stateDir, 'resume.prompt'), '');

      // Act / Assert
      expect(() => sut(stateDir)).toThrow('status');
      expect(readdirSync(stateDir)).toContain('resume.prompt');
    });
  });

  describe('readElection', () => {
    it('Given the state dir of a real run that elected an item, When its election is read, Then the rationale and the prompt are returned as written', () => {
      // Arrange
      const sut = readElection;

      // Act
      const result = sut(REAL_STATE_DIR);

      // Assert
      expect(result).toEqual({
        stateDir: REAL_STATE_DIR,
        rationale: expect.stringMatching(
          /^# Next: T-002 `countWords`\n[\s\S]+ in the main checkout\.\n$/,
        ),
        prompt: '/craft:run T-002\n',
      });
    });

    it('Given a state dir with a status alone, When its election is read, Then there is none', () => {
      // Arrange
      const sut = readElection;
      const stateDir = createStateDir(parent);
      writeFileSync(join(stateDir, 'status'), 'FINISHED\n');

      // Act
      const result = sut(stateDir);

      // Assert
      expect(result).toBeUndefined();
    });
  });
});

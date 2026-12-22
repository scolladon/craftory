import { execFileSync } from 'node:child_process';
import { mkdtempSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { openHome, runsPath } from '../src/home.ts';

const OWNER_ONLY_MODE = 0o700;
const PERMISSION_BITS = 0o777;
const REFUSAL = 'craftory home is inside a git work tree: ';

describe('openHome', () => {
  let dir: string;

  beforeEach(() => {
    dir = mkdtempSync(join(tmpdir(), 'craftory-test-'));
  });

  afterEach(() => {
    rmSync(dir, { recursive: true, force: true });
  });

  it.each([
    { name: 'a missing home', segments: ['home'] },
    {
      name: 'a missing home under a missing parent',
      segments: ['state', 'home'],
    },
  ])(
    'Given $name, When it is opened, Then it is a directory only its owner can use',
    ({ segments }) => {
      // Arrange
      const sut = openHome;
      const home = join(dir, ...segments);

      // Act
      sut(home);

      // Assert
      expect(statSync(home).mode & PERMISSION_BITS).toBe(OWNER_ONLY_MODE);
    },
  );

  it('Given an opened home, When it is opened again, Then it stays a directory', () => {
    // Arrange
    const sut = openHome;
    const home = join(dir, 'home');
    sut(home);

    // Act
    sut(home);

    // Assert
    expect(statSync(home).isDirectory()).toBe(true);
  });

  it('Given a home under a regular file, When it is opened, Then it throws ENOTDIR', () => {
    // Arrange
    const sut = openHome;
    const file = join(dir, 'a-file');
    writeFileSync(file, '');

    // Act / Assert
    expect(() => sut(join(file, 'home'))).toThrow(
      expect.objectContaining({ code: 'ENOTDIR' }),
    );
  });

  it.each([
    { name: 'the root of a work tree', segments: ['home'] },
    { name: 'a folder of a work tree', segments: ['src', 'home'] },
    { name: 'the .git dir of a work tree', segments: ['.git', 'home'] },
  ])(
    'Given a home in $name, When it is opened, Then it throws naming the home and creates nothing',
    ({ segments }) => {
      // Arrange
      const sut = openHome;
      const repo = join(dir, 'repo');
      execFileSync('git', ['init', '-q', repo]);
      const home = join(repo, ...segments);

      // Act / Assert
      expect(() => sut(home)).toThrow(`${REFUSAL}${home}`);
      expect(statSync(home, { throwIfNoEntry: false })).toBeUndefined();
    },
  );
});

describe('runsPath', () => {
  it('Given a home, When the path of its runs is asked, Then it sits beside the home', () => {
    // Arrange
    const sut = runsPath;

    // Act
    const result = sut('/user/.craftory');

    // Assert
    expect(result).toBe('/user/.craftory-runs');
  });
});

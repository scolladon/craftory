import { spawnSync } from 'node:child_process';
import {
  appendFileSync,
  chmodSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  renameSync,
  rmSync,
  statSync,
  symlinkSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import {
  copyHooks,
  hookCopyPath,
  hookHash,
  isHookCopyChanged,
} from '../src/hook-copy.ts';

const CHECKOUT = join(import.meta.dirname, '..');
const HOOK_COPY = join(CHECKOUT, 'src', 'hook-copy.ts');
const CHILD_TIMEOUT_MS = 10_000;
const FILES = [
  'guard-call.ts',
  'package.json',
  'record-event.ts',
  'src/ai-trace.ts',
  'src/guard.ts',
  'src/recorder.ts',
  'src/shell-text.ts',
];
const GUARD = 'src/guard.ts';
const PERMISSIONS = 0o777;
const READ_ONLY = 0o444;
const WRITABLE = 0o644;
const UNREADABLE = 0o000;

describe('the hook copy', () => {
  let root: string;
  let home: string;
  let stateDir: string;
  let copy: string;

  beforeEach(() => {
    root = mkdtempSync(join(tmpdir(), 'craftory-test-'));
    home = join(root, 'home');
    stateDir = join(root, 'home-runs', 'run-a1');
    copy = join(home, 'hooks', 'run-a1');
    mkdirSync(home);
  });

  afterEach(() => {
    rmSync(root, { recursive: true, force: true });
  });

  const filesOf = (directory: string): readonly string[] =>
    readdirSync(directory, { recursive: true, encoding: 'utf8' })
      .filter((file) => statSync(join(directory, file)).isFile())
      .sort();

  const edit = (file: string): void => {
    chmodSync(join(copy, file), WRITABLE);
    appendFileSync(join(copy, file), ' ');
  };

  const replaceByLink = (name: string): void => {
    const moved = join(root, 'moved');
    renameSync(join(copy, name), moved);
    symlinkSync(moved, join(copy, name));
  };

  // A walk that never ends blocks its process: it runs in one that can be killed.
  const isChangedInChild = (hooks: string): string => {
    const script = `import { isHookCopyChanged } from ${JSON.stringify(HOOK_COPY)};
      const [home, stateDir, hooks] = process.argv.slice(1);
      process.stdout.write(String(isHookCopyChanged(home, { stateDir, hooks })));`;
    return spawnSync(
      process.execPath,
      ['--input-type=module', '--eval', script, home, stateDir, hooks],
      { encoding: 'utf8', timeout: CHILD_TIMEOUT_MS, killSignal: 'SIGKILL' },
    ).stdout;
  };

  const CHANGES = [
    { change: 'a byte is added to a file', make: () => edit(GUARD) },
    {
      change: 'a file is renamed',
      make: () => renameSync(join(copy, GUARD), join(copy, 'src/other.ts')),
    },
    {
      change: 'a file is added',
      make: () => writeFileSync(join(copy, 'src', 'package.json'), '{}'),
    },
    {
      change: 'a file is removed',
      make: () => rmSync(join(copy, GUARD)),
    },
    {
      change: 'a link to a file is added',
      make: () => symlinkSync(join(copy, GUARD), join(copy, 'src/linked.ts')),
    },
    {
      change: 'a link to a directory is added',
      make: () => symlinkSync(root, join(copy, 'src', 'linked')),
    },
    {
      change: 'an entry is replaced by a link to the same content',
      make: () => replaceByLink('guard-call.ts'),
    },
    {
      change: 'src is replaced by a link to the same files',
      make: () => replaceByLink('src'),
    },
  ];

  it('Given a home and a state directory, When the hooks are copied, Then the copy is in the home under the name of the state directory and holds each file of the hooks, read-only', () => {
    // Arrange
    const sut = copyHooks;

    // Act
    sut(home, stateDir);

    // Assert
    expect(hookCopyPath(home, stateDir)).toBe(copy);
    expect(filesOf(copy)).toEqual(FILES);
    for (const file of FILES) {
      expect(readFileSync(join(copy, file))).toEqual(
        readFileSync(join(CHECKOUT, file)),
      );
      expect(statSync(join(copy, file)).mode & PERMISSIONS).toBe(READ_ONLY);
    }
  });

  it('Given two copies of the same files, When they are hashed, Then the hash is the same', () => {
    // Arrange
    const sut = hookHash;
    const other = join(root, 'home-runs', 'run-b2');
    copyHooks(home, stateDir);
    copyHooks(home, other);

    // Act
    const hashes = [sut(home, stateDir), sut(home, other)];

    // Assert
    expect(hashes[0]).toMatch(/^[0-9a-f]{64}$/);
    expect(hashes[1]).toBe(hashes[0]);
  });

  it.each(CHANGES)(
    'Given a copy, When $change, Then its hash is another one',
    ({ make }) => {
      // Arrange
      const sut = hookHash;
      copyHooks(home, stateDir);
      const before = sut(home, stateDir);

      // Act
      make();

      // Assert
      expect(sut(home, stateDir)).not.toBe(before);
    },
  );

  it.each([
    ...CHANGES,
    {
      change: 'the whole copy is removed',
      make: () => rmSync(copy, { recursive: true }),
    },
    {
      change: 'the whole copy is replaced by a link to the same files',
      make: () => replaceByLink(''),
    },
    {
      change: 'a file can no longer be read',
      make: () => chmodSync(join(copy, GUARD), UNREADABLE),
    },
  ])(
    'Given the hash of a launch, When $change, Then the copy is changed',
    ({ make }) => {
      // Arrange
      const sut = isHookCopyChanged;
      copyHooks(home, stateDir);
      const hooks = hookHash(home, stateDir);

      // Act
      make();

      // Assert
      expect(sut(home, { stateDir, hooks })).toBe(true);
    },
  );

  it('Given the hash of a launch, When two links to their own directory are added, Then the check ends and the copy is changed', {
    timeout: 2 * CHILD_TIMEOUT_MS,
  }, () => {
    // Arrange
    const sut = isChangedInChild;
    copyHooks(home, stateDir);
    const hooks = hookHash(home, stateDir);
    symlinkSync('.', join(copy, 'src', 'a'));
    symlinkSync('.', join(copy, 'src', 'b'));

    // Act
    const result = sut(hooks);

    // Assert
    expect(result).toBe('true');
  });

  it.each([
    { change: 'nothing changes', make: () => undefined },
    {
      change: 'only the mode of a file changes',
      make: () => chmodSync(join(copy, GUARD), WRITABLE),
    },
  ])(
    'Given the hash of a launch, When $change, Then the copy is not changed',
    ({ make }) => {
      // Arrange
      const sut = isHookCopyChanged;
      copyHooks(home, stateDir);
      const hooks = hookHash(home, stateDir);

      // Act
      make();

      // Assert
      expect(sut(home, { stateDir, hooks })).toBe(false);
    },
  );

  it('Given a copy that an older craftory made with one more file, When it is checked, Then it is not changed', () => {
    // Arrange
    const sut = isHookCopyChanged;
    copyHooks(home, stateDir);
    writeFileSync(join(copy, 'src', 'older.ts'), '');
    const hooks = hookHash(home, stateDir);

    // Act
    const isChanged = sut(home, { stateDir, hooks });

    // Assert
    expect(isChanged).toBe(false);
  });

  it('Given a link to a directory where the copy goes, When the hooks are copied and hashed, Then the refusal names the copy', () => {
    // Arrange
    const sut = hookHash;
    const elsewhere = join(root, 'elsewhere');
    mkdirSync(elsewhere);
    mkdirSync(join(home, 'hooks'));
    symlinkSync(elsewhere, copy);
    copyHooks(home, stateDir);

    // Act
    const hashing = () => sut(home, stateDir);

    // Assert
    expect(hashing).toThrow(`not a directory: ${copy}`);
  });

  it('Given a run launched with no hash and no copy, When it is checked, Then it is not changed', () => {
    // Arrange
    const sut = isHookCopyChanged;

    // Act
    const isChanged = sut(home, { stateDir });

    // Assert
    expect(isChanged).toBe(false);
  });
});

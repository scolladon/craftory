import { spawn } from 'node:child_process';
import { once } from 'node:events';
import {
  existsSync,
  mkdtempSync,
  realpathSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { awakeBy } from '../src/caffeinate.ts';
import { caffeinated, running, stubCaffeinate, until } from './caffeinate.ts';

const ADAPTER = new URL('../src/caffeinate.ts', import.meta.url).href;
const ABSENT = '/absent/caffeinate';
const ARGUMENTS = `-i -w ${process.pid}`;
const MORE_THAN_A_PIPE_HOLDS = 1_048_576;

// Node throws for this one, where it emits an event for an absent one.
const linkToItself = (root: string): string => {
  const link = join(root, 'link');
  symlinkSync(link, link);
  return link;
};

// It makes the file only once both of its outputs have taken all that it writes.
const chatterbox = (root: string, written: string): string => {
  const command = join(root, 'chatterbox');
  const write = `head -c ${MORE_THAN_A_PIPE_HOLDS} /dev/zero`;
  writeFileSync(
    command,
    `#!/bin/sh\n${write}\n${write} >&2\n: > '${written}'\n`,
    {
      mode: 0o755,
    },
  );
  return command;
};

describe('awakeBy', () => {
  let root: string;
  let print: ReturnType<typeof vi.spyOn>;

  beforeEach(() => {
    root = realpathSync(mkdtempSync(join(tmpdir(), 'craftory-test-')));
    print = vi.spyOn(console, 'log').mockReturnValue(undefined);
  });

  afterEach(() => {
    vi.restoreAllMocks();
    rmSync(root, { recursive: true, force: true });
  });

  it('Given a machine that is not held, When it is held twice, Then one command runs, against the idle sleep and for as long as this process', async () => {
    // Arrange
    const sut = awakeBy(stubCaffeinate(root));

    // Act
    sut.hold();
    await until(() => running(root).length > 0);
    sut.hold();

    // Assert
    sut.release();
    await until(() => running(root).length === 0);
    expect(caffeinated(root).map(({ args }) => args)).toEqual([ARGUMENTS]);
    expect(print).not.toHaveBeenCalled();
  });

  it('Given a machine that was held then released, When it is held again, Then a second command runs, alone', async () => {
    // Arrange
    const sut = awakeBy(stubCaffeinate(root));
    sut.hold();
    await until(() => running(root).length === 1);
    sut.release();
    await until(() => running(root).length === 0);

    // Act
    sut.hold();

    // Assert
    await until(() => caffeinated(root).length === 2);
    expect(running(root)).toEqual(caffeinated(root).slice(1));
    sut.release();
    await until(() => running(root).length === 0);
  });

  it('Given a machine that is not held, When it is released, Then nothing is run and it does not throw', () => {
    // Arrange
    const sut = awakeBy(stubCaffeinate(root));

    // Act / Assert
    expect(() => sut.release()).not.toThrow();
    expect(caffeinated(root)).toEqual([]);
  });

  it('Given a command that writes more than a pipe holds, When the machine is held, Then it is never left waiting for a reader', async () => {
    // Arrange
    const written = join(root, 'written');
    const sut = awakeBy(chatterbox(root, written));

    // Act
    sut.hold();

    // Assert
    await until(() => existsSync(written));
    sut.release();
  });

  it('Given a command that does not exist, When the machine is held, Then one line says why it may sleep, with no control character', async () => {
    // Arrange
    const sut = awakeBy(`${ABSENT}\u001b[2J`);

    // Act
    sut.hold();

    // Assert
    await until(() => print.mock.calls.length > 0);
    expect(print.mock.calls).toEqual([
      [`the machine may sleep: spawn ${ABSENT} [2J ENOENT`],
    ]);
  });

  it('Given a command that is a link to itself, When the machine is held, Then it does not throw and one line says why it may sleep', async () => {
    // Arrange
    const sut = awakeBy(linkToItself(root));

    // Act / Assert
    expect(() => sut.hold()).not.toThrow();
    await until(() => print.mock.calls.length > 0);
    expect(print.mock.calls).toEqual([
      [expect.stringMatching(/^the machine may sleep: spawn .*E[A-Z]+$/)],
    ]);
  });

  // In a process group of its own: a signal sent by mistake would end the whole run of the tests.
  it.each([
    ['that does not exist', (): string => ABSENT],
    ['that is a link to itself', linkToItself],
  ])(
    'Given a command %s, When the machine is held then released at once, Then craftory is not signalled',
    async (_, commandIn) => {
      // Arrange
      const sut = `import { awakeBy } from '${ADAPTER}';
      const awake = awakeBy('${commandIn(root)}');
      awake.hold();
      awake.release();`;
      const options = ['--input-type=module', '--eval', sut];

      // Act
      const child = spawn(process.execPath, options, {
        detached: true,
        stdio: 'ignore',
      });
      const end = await once(child, 'exit');

      // Assert
      expect(end).toEqual([0, null]);
    },
  );
});

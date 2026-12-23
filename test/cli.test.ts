import { execFileSync } from 'node:child_process';
import {
  mkdirSync,
  mkdtempSync,
  readdirSync,
  realpathSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { craftory } from '../src/cli.ts';
import { launchCraft } from '../src/craft.ts';
import { runsPath } from '../src/home.ts';
import { readJournal } from '../src/journal.ts';
import { readProjects } from '../src/registry.ts';
import { createStateDir } from '../src/state-dir.ts';
import { calls, stubClaude } from './claude.ts';
import { stubGh } from './gh.ts';
import { createAuthor, git, publish, remoteIn } from './git.ts';

const ENTRY = join(import.meta.dirname, '..', 'craftory.ts');
const ENTRY_TIMEOUT_MS = 4000;
const FULL_ID = '92888960-5d0c-4b7e-9f43-0c7a3f1f5b11';
const MERGED = { state: 'MERGED', url: 'https://example.test/toy/pull/1' };
const DECLARATION = [
  '.claude/workflow.md',
  '---',
  'backlog:',
  '  source: file',
  '  ref: BACKLOG.md',
  '---',
];

describe('craftory', () => {
  let root: string;
  let home: string;
  let checkout: string;
  let author: string;
  let print: ReturnType<typeof vi.spyOn>;

  const invoke = (...args: readonly string[]): Promise<void> =>
    craftory({
      args,
      claude: stubClaude(root, 'finished', FULL_ID),
      directory: checkout,
      gh: stubGh(root, MERGED),
      userHome: root,
    });

  const launchItem = (item: string): void => {
    const claude = stubClaude(root, 'ok', FULL_ID);
    mkdirSync(runsPath(home), { recursive: true });
    for (const project of readProjects(home)) {
      const stateDir = createStateDir(runsPath(home));
      launchCraft({ claude, home, project, item, stateDir });
    }
  };

  const runEntry = (...args: readonly string[]): string =>
    execFileSync(process.execPath, [ENTRY, ...args], {
      cwd: checkout,
      encoding: 'utf8',
      env: { HOME: root, PATH: `${root}:${process.env.PATH}` },
      timeout: ENTRY_TIMEOUT_MS,
    });

  beforeEach(() => {
    root = realpathSync(mkdtempSync(join(tmpdir(), 'craftory-test-')));
    home = join(root, '.craftory');
    checkout = join(root, 'toy');
    author = createAuthor(root, 'main');
    publish(author, 'BACKLOG.md', '- [x] **T-000** Ticked\n');
    git(root, 'clone', remoteIn(root), checkout);
    print = vi.spyOn(console, 'log').mockReturnValue(undefined);
  });

  afterEach(() => {
    vi.restoreAllMocks();
    rmSync(root, { recursive: true, force: true });
  });

  describe('init', () => {
    it('Given a checkout and no flag, When it is initialised, Then it is registered with the defaults and the lines to commit are printed', async () => {
      // Arrange
      const sut = invoke;

      // Act
      await sut('init');

      // Assert
      expect(readProjects(home)).toEqual([
        {
          name: 'toy',
          path: checkout,
          backlog: 'BACKLOG.md',
          engine: 'craft',
          channel: 'remote-control',
          policy: {},
        },
      ]);
      expect(print.mock.calls).toEqual(DECLARATION.map((line) => [line]));
    });

    it('Given every flag, When a project is initialised, Then the record holds them and its path is absolute', async () => {
      // Arrange
      const sut = invoke;

      // Act
      await sut(
        ...['init', '--name', 'other', '--path', '../elsewhere'],
        ...['--backlog', 'TODO.md', '--prd', 'PRD.md', '--engine', 'plain'],
        ...['--config', 'cheap', '--channel', 'slack'],
        ...['--policy', 'push=always', '--policy', 'external-send=never'],
      );

      // Assert
      expect(readProjects(home)).toEqual([
        {
          name: 'other',
          path: join(root, 'elsewhere'),
          backlog: 'TODO.md',
          prd: 'PRD.md',
          engine: 'plain',
          config: 'cheap',
          channel: 'slack',
          policy: { push: 'always', 'external-send': 'never' },
        },
      ]);
    });

    it.each(['push', 'push=', '=always', 'push=always=never'])(
      'Given the policy %s, When a project is initialised, Then it throws and registers nothing',
      async (policy) => {
        // Arrange
        const sut = invoke;

        // Act / Assert
        await expect(sut('init', '--policy', policy)).rejects.toThrow(
          `not an <action>=<verdict> policy: ${policy}`,
        );
        expect(readdirSync(root)).not.toContain('.craftory');
      },
    );
  });

  describe('start', () => {
    it('Given two registered projects, When an item is started in the directory of one, Then craft is launched on it there', async () => {
      // Arrange
      const sut = invoke;
      await sut('init');
      await sut('init', '--name', 'elsewhere', '--path', root);

      // Act
      await sut('start', 'T-001');

      // Assert
      const [launch] = calls(root);
      expect(launch?.cwd).toBe(checkout);
      expect(launch?.args.at(-1)).toBe('/craft:run T-001');
    });

    it('Given one directory registered under two names, When an item is started there, Then the name registered last is used', async () => {
      // Arrange
      const sut = invoke;
      await sut('init');
      await sut('init', '--name', 'cheap', '--config', 'cheap');

      // Act
      await sut('start', 'T-001');

      // Assert
      expect(calls(root)[0]?.args).toContain('cheap-T-001-1');
    });

    it('Given a second item is accepted, When start is given no item, Then craft is launched on that item', async () => {
      // Arrange
      const sut = invoke;
      publish(
        author,
        'BACKLOG.md',
        '- [ ] **T-001** In no order\n- [ ] **T-002** Accepted\n',
      );
      await sut('init');
      await sut('accept', 'T-002');

      // Act
      await sut('start');

      // Assert
      expect(calls(root)[0]?.args.at(-1)).toBe('/craft:run T-002');
    });

    it('Given only the parent directory is registered, When an item is started, Then it throws and names the directory', async () => {
      // Arrange
      const sut = invoke;
      await sut('init', '--path', root);

      // Act / Assert
      await expect(sut('start', 'T-001')).rejects.toThrow(
        `no project is registered at ${checkout}`,
      );
    });
  });

  describe('accept, park and skip', () => {
    it('Given a registered project, When an item is accepted, parked then skipped, Then the journal holds the three orders with the path of the project', async () => {
      // Arrange
      const sut = invoke;
      await sut('init');
      print.mockClear();

      // Act
      await sut('accept', 'T-001');
      await sut('park', 'T-001');
      await sut('skip', 'T-001');

      // Assert
      const at = expect.any(String);
      expect(readJournal(join(home, 'journal'))).toEqual([
        { kind: 'accept', path: checkout, item: 'T-001', origin: 'cli', at },
        { kind: 'park', path: checkout, item: 'T-001', origin: 'cli', at },
        { kind: 'skip', path: checkout, item: 'T-001', origin: 'cli', at },
      ]);
      expect(print).not.toHaveBeenCalled();
    });

    it('Given a directory that is not registered, When an item is accepted, Then it throws and nothing is journaled', async () => {
      // Arrange
      const sut = invoke;
      await sut('init', '--path', root);

      // Act / Assert
      await expect(sut('accept', 'T-001')).rejects.toThrow(
        `no project is registered at ${checkout}`,
      );
      expect(readdirSync(home)).not.toContain('journal');
    });
  });

  describe('pause', () => {
    const at = expect.any(String);

    it.each([
      { args: ['pause'], kinds: ['pause'], stopped: 0 },
      {
        args: ['pause', '--now'],
        kinds: ['pause', 'stop', 'blocked', 'settled'],
        stopped: 1,
      },
    ])(
      'Given an item that builds, When the arguments are $args, Then the orders are journaled and nothing is printed',
      async ({ args, kinds, stopped }) => {
        // Arrange
        const sut = invoke;
        await sut('init');
        launchItem('T-001');
        const journal = join(home, 'journal');
        const before = readJournal(journal).length;
        print.mockClear();

        // Act
        await sut(...args);

        // Assert
        const events = {
          pause: { kind: 'pause', path: checkout, origin: 'cli', at },
          stop: {
            kind: 'stop',
            path: checkout,
            shortId: FULL_ID.slice(0, 8),
            cause: 'pause',
            at,
          },
          blocked: {
            kind: 'blocked',
            path: checkout,
            item: 'T-001',
            reason: 'cut by craftory pause --now',
            at,
          },
          settled: {
            kind: 'settled',
            path: checkout,
            stateDir: expect.any(String),
            at,
          },
        };
        expect(readJournal(journal).slice(before)).toEqual(
          kinds.map((kind) => events[kind as keyof typeof events]),
        );
        expect(
          calls(root).filter((call) => call.args[0] === 'stop'),
        ).toHaveLength(stopped);
        expect(print).not.toHaveBeenCalled();
      },
    );

    it('Given a registered project, When pause is given an item, Then it throws and nothing is journaled', async () => {
      // Arrange
      const sut = invoke;
      await sut('init');

      // Act / Assert
      await expect(sut('pause', 'T-001')).rejects.toThrow(
        'Unexpected argument',
      );
      expect(readdirSync(home)).not.toContain('journal');
    });
  });

  describe('backlog lint', () => {
    it('Given a faulty backlog on the remote and a sound one in the checkout, When it is linted, Then each faulty line is printed with no control character and it throws', async () => {
      // Arrange
      const sut = invoke;
      publish(
        author,
        'TODO.md',
        '- [ ] No\u001b[2J id\n- [ ] **F-1** One\n  - size: XL\n',
      );
      writeFileSync(join(checkout, 'TODO.md'), '- [ ] **F-1** One\n');
      await sut('init', '--backlog', 'TODO.md');
      print.mockClear();

      // Act / Assert
      await expect(sut('backlog', 'lint')).rejects.toThrow(
        'TODO.md has faulty lines',
      );
      expect(print.mock.calls).toEqual([
        ['TODO.md:1: not an item line: - [ ] No [2J id'],
        ['TODO.md:3: unknown size: XL'],
      ]);
    });

    it('Given a sound backlog on the remote, When it is linted, Then nothing is printed', async () => {
      // Arrange
      const sut = invoke;
      publish(author, 'BACKLOG.md', '- [ ] **F-1** One\n');
      await sut('init');
      print.mockClear();

      // Act
      await sut('backlog', 'lint');

      // Assert
      expect(print).not.toHaveBeenCalled();
    });
  });

  it.each([
    [[]],
    [['begin', 'T-001']],
    [['start', 'toy', 'T-001']],
    [['accept']],
    [['accept', 'T-001', 'T-002']],
    [['park']],
    [['park', 'T-001', 'T-002']],
    [['skip']],
    [['skip', 'T-001', 'T-002']],
    [['backlog']],
    [['backlog', 'show']],
    [['backlog', 'lint', 'extra']],
  ])(
    'Given the arguments %j, When craftory runs, Then it throws its usage',
    async (args) => {
      // Arrange
      const sut = invoke;

      // Act / Assert
      await expect(sut(...args)).rejects.toThrow(
        /^usage: craftory init [^\n]+\n {21}\[--engine <engine>\] \[--config <name>\] \[--channel <channel>\]\n {21}\[--policy <action>=<verdict>\]\.\.\.\n {7}craftory start \[<item>\]\n {7}craftory accept <item>\n {7}craftory park <item>\n {7}craftory skip <item>\n {7}craftory pause \[--now\]\n {7}craftory backlog lint$/,
      );
    },
  );

  it('Given a shell, When the entry initialises a project then starts an item, Then the run is journaled to its end', () => {
    // Arrange
    const sut = runEntry;
    stubClaude(root, 'finished', FULL_ID);
    stubGh(root, MERGED);

    // Act
    const printed = sut('init');
    sut('start', 'T-001');

    // Assert
    expect(printed).toBe(`${DECLARATION.join('\n')}\n`);
    expect(readJournal(join(home, 'journal')).map(({ kind }) => kind)).toEqual([
      'start',
      'launch',
      'session',
      'status',
      'done',
      'stop',
      'settled',
      'run',
      'state',
    ]);
  });

  it('Given a directory that is not registered, When the entry starts an item, Then the command exits 1', () => {
    // Arrange
    const sut = runEntry;

    // Act / Assert
    expect(() => sut('start', 'T-001')).toThrow(
      expect.objectContaining({
        status: 1,
        stderr: expect.stringContaining('no project is registered at'),
      }),
    );
  });
});

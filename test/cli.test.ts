import { execFileSync } from 'node:child_process';
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  realpathSync,
  rmSync,
  statSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { PassThrough } from 'node:stream';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { Cap } from '../src/caps.ts';
import { craftory, craftoryIn, type Invocation } from '../src/cli.ts';
import { launchCraft } from '../src/craft.ts';
import {
  fetchDefaultBranch,
  readFromDefaultBranch,
} from '../src/default-branch.ts';
import { runsPath } from '../src/home.ts';
import { appendEvent, readJournal } from '../src/journal.ts';
import { recordEvent } from '../src/recorder.ts';
import { readProjects, registerProject } from '../src/registry.ts';
import { createStateDir } from '../src/state-dir.ts';
import { NO_HOLD, stubCaffeinate } from './caffeinate.ts';
import {
  type Answers,
  answerBefore,
  calls,
  keepCheck,
  stubClaude,
} from './claude.ts';
import { refuseGh, stubGh } from './gh.ts';
import { createAuthor, git, publish, remoteIn } from './git.ts';
import { APPROVALS, promptOf } from './scene.ts';
import { OPENED_AT } from './session.ts';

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
const LIMIT =
  'limit: a session runs as your user. It can change the hooks of craftory between two looks, write in its home, or answer its questions. Only a sandbox of the system prevents it.';
const CAP_LIMIT =
  'limit: a cap and an estimate count what the transcripts hold: 1.8 % under the bill on 21 sessions, 20.8 % on the worst one. The turn in flight is not seen, nor a session with no transcript.';
const REQUIRED = ['--policy', 'push=always', '--policy', 'propose=always'];
const CAPS = { item: 20_000_000, system: 1_000_000 };
const CAP_ENTRIES = ['item-cap=20000000', 'system-cap=1000000'];
const CAP_FLAGS = CAP_ENTRIES.flatMap((entry) => ['--policy', entry]);
const INIT = ['init', ...REQUIRED, ...CAP_FLAGS];
const NO_CAP = { item: 'infinite', system: 'infinite' };
const NO_CAP_ENTRIES = ['item-cap=infinite', 'system-cap=infinite'];
// With REQUIRED, no question is left but the one of a wider approval.
const UNCHANGED = [
  '--policy',
  'external-send=never',
  '--policy',
  'backlog-write=always',
];
const WIDER = ['--policy', 'integrate=always', ...UNCHANGED];
const AS_BEFORE = ['--policy', 'integrate=never', ...UNCHANGED];
const ACCEPTING = ['--policy', 'accept=always', ...AS_BEFORE];
const NOT_YES = [
  { given: 'no terminal', answer: undefined },
  { given: 'a no', answer: 'n' },
  { given: 'an empty answer', answer: '' },
];
const CTRL_C = '\u0003';
const RAW = 't\u009fo\u001b[2Jy';
const SHOWN = 't o [2Jy';

describe('craftory', () => {
  let root: string;
  let home: string;
  let checkout: string;
  let author: string;
  let print: ReturnType<typeof vi.spyOn>;

  const invocation = (...args: readonly string[]): Invocation => ({
    ...NO_HOLD,
    args,
    claude: stubClaude(root, 'finished', FULL_ID),
    directory: checkout,
    gh: stubGh(root, MERGED),
    input: new PassThrough(),
    node: '24.2.0',
    output: new PassThrough(),
    userHome: root,
  });

  const invokeOn =
    (mode: string) =>
    (...args: readonly string[]): Promise<void> =>
      craftory({
        ...invocation(...args),
        claude: stubClaude(root, mode, FULL_ID),
      });

  const invoke = invokeOn('finished');

  // A line written before its question is lost: each answer waits for the question.
  const terminal = (...answers: readonly string[]) => {
    const input = Object.assign(new PassThrough(), { isTTY: true });
    const output = new PassThrough();
    const questions: string[] = [];
    output.on('data', (question: Buffer) => {
      input.write(`${answers[questions.length] ?? ''}\n`);
      questions.push(question.toString());
    });
    return { input, output, questions };
  };

  const confirmedOn =
    (mode: string) =>
    (...args: readonly string[]): Promise<void> =>
      craftory({
        ...invocation(...args),
        claude: stubClaude(root, mode, FULL_ID),
        ...terminal('y'),
      });

  const confirmed = confirmedOn('finished');

  // No answer is no terminal.
  const answered = (
    answer: string | undefined,
    ...args: readonly string[]
  ): Promise<void> =>
    craftory({
      ...invocation(...args),
      ...(answer === undefined ? {} : terminal(answer)),
    });

  const launchItem = (item: string, mode = 'ok'): void => {
    const claude = stubClaude(root, mode, FULL_ID);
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
      // Node 24.2 warns on the standard error that it strips the types: a refusal is compared whole.
      env: {
        HOME: root,
        PATH: `${root}:${process.env.PATH}`,
        NODE_NO_WARNINGS: '1',
      },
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
    mkdirSync(home);
    keepCheck(home);
  });

  afterEach(() => {
    vi.restoreAllMocks();
    rmSync(root, { recursive: true, force: true });
  });

  describe('init', () => {
    it('Given a checkout and the two required approvals, When it is initialised, Then it is registered with the defaults and the lines to commit are printed', async () => {
      // Arrange
      const sut = invoke;

      // Act
      await sut(...INIT);

      // Assert
      expect(readProjects(home)).toEqual([
        {
          name: 'toy',
          path: checkout,
          backlog: 'BACKLOG.md',
          engine: 'craft',
          channel: 'remote-control',
          policy: APPROVALS,
          caps: CAPS,
          estimates: {},
          cutModes: {},
        },
      ]);
      expect(print.mock.calls).toEqual(
        [LIMIT, CAP_LIMIT, ...DECLARATION].map((line) => [line]),
      );
    });

    it.each([
      { given: 'the flag', flags: ['--no-cap'] },
      {
        given: 'the two entries',
        flags: NO_CAP_ENTRIES.flatMap((entry) => ['--policy', entry]),
      },
    ])(
      'Given a path that is not registered and a terminal, When it is initialised with infinite caps by $given, Then nothing is asked about it and the record holds both as infinite, and nothing more',
      async ({ flags }) => {
        // Arrange
        const sut = craftory;
        const { input, output, questions } = terminal();
        const order = invocation('init', ...REQUIRED, ...AS_BEFORE, ...flags);

        // Act
        await sut({ ...order, input, output });

        // Assert
        expect(questions).toEqual([]);
        expect(readProjects(home)).toEqual([
          {
            name: 'toy',
            path: checkout,
            backlog: 'BACKLOG.md',
            engine: 'craft',
            channel: 'remote-control',
            policy: APPROVALS,
            caps: NO_CAP,
            estimates: {},
            cutModes: {},
          },
        ]);
      },
    );

    it.each(NOT_YES)(
      'Given a registered path and $given, When it is initialised again with infinite caps, Then it throws and the record is as before',
      async ({ answer }) => {
        // Arrange
        const sut = answered;
        await invoke(...INIT);
        const before = readProjects(home);
        const order = ['init', ...REQUIRED, ...AS_BEFORE, '--no-cap'];

        // Act / Assert
        await expect(sut(answer, ...order)).rejects.toThrow(
          new Error(
            'nothing changed: approve item-cap=infinite and system-cap=infinite in toy needs your yes at a terminal',
          ),
        );
        expect(readProjects(home)).toEqual(before);
      },
    );

    it('Given every flag, When a project is initialised, Then the record holds them and its path is absolute', async () => {
      // Arrange
      const sut = invoke;

      // Act
      await sut(
        ...['init', '--name', 'other', '--path', '../elsewhere'],
        ...['--backlog', 'TODO.md', '--prd', 'PRD.md', '--engine', 'plain'],
        ...['--config', 'cheap', '--channel', 'slack'],
        ...[...REQUIRED, '--policy', 'integrate=always'],
        ...['--policy', 'backlog-write=never'],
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
          policy: {
            ...APPROVALS,
            integrate: 'always',
            teardown: 'always',
            'backlog-write': 'never',
          },
          caps: {},
          estimates: {},
          cutModes: {},
        },
      ]);
    });

    it.each([
      {
        flags: ['--policy', 'push=ask'],
        message: 'not an approval: push=ask;',
      },
      {
        flags: [...REQUIRED, '--policy', 'item-cap=20M'],
        message: 'not a number of tokens: 20M',
      },
      {
        flags: [...REQUIRED, '--policy', 'estimate-XL=5'],
        message: 'not an estimate: estimate-XL=5;',
      },
      {
        flags: [...REQUIRED, '--config', 'toy --policy integrate=always'],
        message: 'not a config name: toy --policy integrate=always',
      },
      {
        flags: [...REQUIRED, '--config', 'toy.v2'],
        message: 'not a config name: toy.v2',
      },
      {
        flags: ['--policy', 'propose=always'],
        message: 'not registered: craftory needs push approved',
      },
      {
        flags: [],
        message: 'not registered: craftory needs push and propose approved',
      },
    ])(
      'Given the flags $flags and no terminal, When a project is initialised, Then it throws, asks nothing and registers nothing',
      async ({ flags, message }) => {
        // Arrange
        const sut = craftory;
        const output = new PassThrough();

        // Act / Assert
        await expect(
          sut({ ...invocation('init', ...flags), output }),
        ).rejects.toThrow(message);
        expect(output.read()).toBeNull();
        expect(readdirSync(home)).toEqual(['cli-check.json']);
      },
    );

    it('Given a terminal and push from a flag, When the owner answers each question, Then the answers are registered with the default of an empty one', async () => {
      // Arrange
      const sut = craftory;
      const { input, output, questions } = terminal('y', '', 'yes', 'n');
      const flags = ['--policy', 'push=always'];

      // Act
      await sut({ ...invocation('init', ...flags), input, output });

      // Assert
      expect(questions).toEqual([
        'propose: open a pull request? Required [y/N] ',
        'integrate: merge a pull request you did not read? [y/N] ',
        'external-send: send to another service? [y/N] ',
        'backlog-write: tick the item in the backlog? [Y/n] ',
      ]);
      expect(readProjects(home)[0]?.policy).toEqual({
        ...APPROVALS,
        'external-send': 'always',
        'backlog-write': 'never',
      });
      expect(input.isPaused()).toBe(true);
    });

    it('Given a terminal, When the owner refuses propose, Then it throws and registers nothing', async () => {
      // Arrange
      const sut = craftory;
      const { input, output } = terminal('y', 'n');

      // Act / Assert
      await expect(
        sut({ ...invocation('init'), input, output }),
      ).rejects.toThrow('not registered: craftory needs propose approved');
      expect(readdirSync(home)).toEqual(['cli-check.json']);
    });

    it('Given a terminal and the two required approvals, When the owner cancels a question, Then it throws and registers nothing', async () => {
      // Arrange
      const sut = craftory;
      const input = Object.assign(new PassThrough(), { isTTY: true });
      const output = Object.assign(new PassThrough(), { isTTY: true });
      output.once('data', () => input.write(CTRL_C));

      // Act / Assert
      await expect(
        sut({ ...invocation(...INIT), input, output }),
      ).rejects.toThrow('Aborted');
      expect(readdirSync(home)).toEqual(['cli-check.json']);
    });

    it.each(NOT_YES)(
      'Given a registered path and $given, When it is initialised again with a wider approval, Then it throws and the record is as before',
      async ({ answer }) => {
        // Arrange
        const sut = craftory;
        await invoke(...INIT);
        const before = readProjects(home);
        const order = invocation(...INIT, ...WIDER);
        const streams = answer === undefined ? {} : terminal(answer);

        // Act / Assert
        await expect(sut({ ...order, ...streams })).rejects.toThrow(
          new Error(
            'nothing changed: approve integrate=always and teardown=always in toy needs your yes at a terminal',
          ),
        );
        expect(readProjects(home)).toEqual(before);
      },
    );

    it('Given a registered path and a terminal, When it is initialised again with a wider approval, Then one question names what widens and the yes registers it', async () => {
      // Arrange
      const sut = craftory;
      await invoke(...INIT);
      const { input, output, questions } = terminal('y');
      const order = invocation(...INIT, ...WIDER);

      // Act
      await sut({ ...order, input, output });

      // Assert
      expect(questions).toEqual([
        'approve integrate=always and teardown=always in toy? [y/N] ',
      ]);
      expect(readProjects(home)[0]?.policy).toEqual({
        ...APPROVALS,
        integrate: 'always',
        teardown: 'always',
      });
    });

    it('Given a registered path and a terminal, When a wider approval is answered in a second init, Then the last question names what widens and the yes registers it', async () => {
      // Arrange
      const sut = craftory;
      await invoke(...INIT);
      const { input, output, questions } = terminal('y', '', '', 'y');

      // Act
      await sut({ ...invocation(...INIT), input, output });

      // Assert
      expect(questions).toEqual([
        'integrate: merge a pull request you did not read? [y/N] ',
        'external-send: send to another service? [y/N] ',
        'backlog-write: tick the item in the backlog? [Y/n] ',
        'approve integrate=always and teardown=always in toy? [y/N] ',
      ]);
      expect(readProjects(home)[0]?.policy).toEqual({
        ...APPROVALS,
        integrate: 'always',
        teardown: 'always',
      });
    });

    it('Given a registered path and no terminal, When it is initialised again with a narrower approval, Then the record holds it', async () => {
      // Arrange
      const sut = invoke;
      await sut(...INIT);

      // Act
      await sut(...INIT, '--policy', 'backlog-write=never');

      // Assert
      expect(readProjects(home)[0]?.policy).toEqual({
        ...APPROVALS,
        'backlog-write': 'never',
      });
    });

    it('Given a registered path and no terminal, When it is initialised again with a wider approval and no push, Then the missing push is what refuses it', async () => {
      // Arrange
      const sut = invoke;
      await sut(...INIT);
      const flags = ['--policy', 'propose=always', ...WIDER];

      // Act / Assert
      await expect(sut('init', ...flags)).rejects.toThrow(
        'not registered: craftory needs push approved',
      );
    });

    it.each(NOT_YES)(
      'Given a name registered at another path and $given, When a project is initialised with it, Then it throws and the record is as before',
      async ({ answer }) => {
        // Arrange
        const sut = craftory;
        await invoke(...INIT);
        const before = readProjects(home);
        const taking = ['--name', 'toy', '--path', root, ...AS_BEFORE];
        const order = invocation(...INIT, ...taking);
        const streams = answer === undefined ? {} : terminal(answer);

        // Act / Assert
        await expect(sut({ ...order, ...streams })).rejects.toThrow(
          new Error(
            `nothing changed: replace toy at ${checkout} needs your yes at a terminal`,
          ),
        );
        expect(readProjects(home)).toEqual(before);
      },
    );

    it('Given a name registered at another path and a terminal, When a project is initialised with it, Then one question names that path and the yes replaces the record', async () => {
      // Arrange
      const sut = craftory;
      await invoke(...INIT);
      const { input, output, questions } = terminal('y');
      const taking = ['--name', 'toy', '--path', root, ...AS_BEFORE];
      const order = invocation(...INIT, ...taking);

      // Act
      await sut({ ...order, input, output });

      // Assert
      expect(questions).toEqual([`replace toy at ${checkout}? [y/N] `]);
      expect(readProjects(home)).toMatchObject([{ name: 'toy', path: root }]);
    });

    it('Given a registered path and a terminal, When it is initialised again with a higher cap, Then one question names it and the yes registers it', async () => {
      // Arrange
      const sut = craftory;
      await invoke(...INIT);
      const { input, output, questions } = terminal('y');
      const higher = ['--policy', 'item-cap=30000000', ...AS_BEFORE];

      // Act
      await sut({ ...invocation(...INIT, ...higher), input, output });

      // Assert
      expect(questions).toEqual(['approve item-cap=30000000 in toy? [y/N] ']);
      expect(readProjects(home)[0]?.caps).toEqual({
        ...CAPS,
        item: 30_000_000,
      });
    });

    it('Given a registered path with an approval of the estimates, When it is initialised again without it, Then one question names it and the yes registers the record', async () => {
      // Arrange
      const sut = craftory;
      const flags = ['--policy', 'estimate-S=5', '--policy'];
      await invoke(...INIT, ...flags, 'estimate-approval=always');
      const before = readProjects(home)[0]?.estimates;
      const { input, output, questions } = terminal('y');

      // Act
      await sut({ ...invocation(...INIT, ...AS_BEFORE), input, output });

      // Assert
      expect(before).toEqual({ S: 5, approval: 'always' });
      expect(questions).toEqual([
        'approve estimate-approval=never in toy? [y/N] ',
      ]);
      expect(readProjects(home)[0]?.estimates).toEqual({});
    });

    it('Given a registered path and a terminal, When it is initialised again to go on after a blocked item, Then one question names it and the yes registers it', async () => {
      // Arrange
      const sut = craftory;
      await invoke(...INIT);
      const { input, output, questions } = terminal('y');
      const goingOn = ['--policy', 'on-blocked=next', ...AS_BEFORE];

      // Act
      await sut({ ...invocation(...INIT, ...goingOn), input, output });

      // Assert
      expect(questions).toEqual(['approve on-blocked=next in toy? [y/N] ']);
      expect(readProjects(home)[0]?.onBlocked).toBe('next');
    });

    it('Given a project that goes on after a blocked item and no terminal, When it is initialised again without the choice, Then the record holds none', async () => {
      // Arrange
      const sut = invoke;
      await sut(...INIT, '--policy', 'on-blocked=next');
      const before = readProjects(home)[0]?.onBlocked;

      // Act
      await sut(...INIT);

      // Assert
      expect(before).toBe('next');
      expect(readProjects(home)[0]).not.toHaveProperty('onBlocked');
    });

    it.each([
      { given: 'no terminal', isTTY: false },
      { given: 'a terminal', isTTY: true },
    ])(
      'Given a path that is not registered and $given, When it is initialised to accept every item, Then nothing is asked and the record holds it',
      async ({ isTTY }) => {
        // Arrange
        const sut = craftory;
        const { output, questions, ...streams } = terminal();
        const input = Object.assign(streams.input, { isTTY });

        // Act
        await sut({ ...invocation(...INIT, ...ACCEPTING), input, output });

        // Assert
        expect(questions).toEqual([]);
        expect(readProjects(home)[0]?.autoAccept).toBe('always');
      },
    );

    it.each(NOT_YES)(
      'Given a registered path and $given, When it is initialised again to accept every item, Then it throws and the record is as before',
      async ({ answer }) => {
        // Arrange
        const sut = answered;
        await invoke(...INIT);
        const before = readProjects(home);

        // Act / Assert
        await expect(sut(answer, ...INIT, ...ACCEPTING)).rejects.toThrow(
          new Error(
            'nothing changed: approve accept=always in toy needs your yes at a terminal',
          ),
        );
        expect(readProjects(home)).toEqual(before);
      },
    );

    it('Given a registered path and a terminal, When it is initialised again to accept every item, Then one question names it and the yes registers it', async () => {
      // Arrange
      const sut = craftory;
      await invoke(...INIT);
      const { input, output, questions } = terminal('y');

      // Act
      await sut({ ...invocation(...INIT, ...ACCEPTING), input, output });

      // Assert
      expect(questions).toEqual(['approve accept=always in toy? [y/N] ']);
      expect(readProjects(home)[0]?.autoAccept).toBe('always');
    });

    it('Given a name registered at another path and a terminal, When a project is initialised with it to accept every item, Then the question names the replaced record alone', async () => {
      // Arrange
      const sut = craftory;
      await invoke(...INIT);
      const { input, output, questions } = terminal('y');
      const taking = ['--name', 'toy', '--path', root, ...ACCEPTING];

      // Act
      await sut({ ...invocation(...INIT, ...taking), input, output });

      // Assert
      expect(questions).toEqual([`replace toy at ${checkout}? [y/N] `]);
      expect(readProjects(home)).toMatchObject([
        { path: root, autoAccept: 'always' },
      ]);
    });

    it('Given a project that accepts every item and no terminal, When it is initialised again with the setting, then without it, Then the record holds it, then holds none', async () => {
      // Arrange
      const sut = invoke;
      await sut(...INIT, ...ACCEPTING);

      // Act
      await sut(...INIT, ...ACCEPTING);
      const kept = readProjects(home)[0]?.autoAccept;
      await sut(...INIT);

      // Assert
      expect(kept).toBe('always');
      expect(readProjects(home)[0]).not.toHaveProperty('autoAccept');
    });

    it('Given a name registered at another path and a path registered under another name, When one init takes the name and widens the path, Then one question names both changes', async () => {
      // Arrange
      const sut = craftory;
      await invoke(...INIT);
      await invoke(...INIT, '--name', 'other', '--path', root);
      const { input, output, questions } = terminal('y');
      const taking = ['--name', 'toy', '--path', root, ...WIDER];
      const order = invocation(...INIT, ...taking);

      // Act
      await sut({ ...order, input, output });

      // Assert
      expect(questions).toEqual([
        `replace toy at ${checkout} and approve integrate=always and teardown=always in other? [y/N] `,
      ]);
      expect(readProjects(home)).toMatchObject([{ name: 'toy', path: root }]);
    });
  });

  describe('start', () => {
    it('Given two registered projects, When an item is started in the directory of one, Then craft is launched on it there', async () => {
      // Arrange
      const sut = invoke;
      await sut(...INIT);
      await sut(...INIT, '--name', 'elsewhere', '--path', root);

      // Act
      await sut('start', 'T-001');

      // Assert
      const [launch] = calls(root);
      expect(launch?.cwd).toBe(checkout);
      expect(launch?.args.at(-1)).toBe(promptOf('T-001'));
    });

    it('Given an item whose id holds a dot, When it is started, Then craft is launched on it', async () => {
      // Arrange
      const sut = invoke;
      await sut(...INIT);

      // Act
      await sut('start', '31.12');

      // Assert
      expect(calls(root)[0]?.args.at(-1)).toBe(promptOf('31.12'));
    });

    it('Given one directory registered under two names, When an item is started there, Then the name registered last is used', async () => {
      // Arrange
      const sut = invoke;
      await sut(...INIT);
      await sut(...INIT, '--name', 'cheap', '--config', 'cheap');

      // Act
      await sut('start', 'T-001');

      // Assert
      expect(calls(root)[0]?.args).toContain('cheap-T-001-1');
    });

    it('Given one directory under two names and the first registered again, When an item is started there, Then the approvals typed last are passed', async () => {
      // Arrange
      const sut = invoke;
      const merging = ['--policy', 'integrate=always'];
      await sut(...INIT, ...merging);
      await sut(...INIT, ...merging, '--name', 'cheap');
      await sut(...INIT);

      // Act
      await sut('start', 'T-001');

      // Assert
      expect(calls(root)[0]?.args.at(-1)).toBe(promptOf('T-001'));
    });

    it('Given a second item is accepted, When start is given no item, Then craft is launched on that item', async () => {
      // Arrange
      const sut = invoke;
      publish(
        author,
        'BACKLOG.md',
        '- [ ] **T-001** In no order\n- [ ] **T-002** Accepted\n',
      );
      await sut(...INIT);
      await confirmed('accept', 'T-002');

      // Act
      await sut('start');

      // Assert
      expect(calls(root)[0]?.args.at(-1)).toBe(promptOf('T-002'));
    });

    it('Given only the parent directory is registered, When an item is started, Then it throws and names the directory', async () => {
      // Arrange
      const sut = invoke;
      await sut(...INIT, '--path', root);

      // Act / Assert
      await expect(sut('start', 'T-001')).rejects.toThrow(
        `no project is registered at ${checkout}`,
      );
    });
  });

  describe('accept, park and skip', () => {
    it.each(['T-001', '31.12'])(
      'Given a registered project, When %s is accepted, parked then skipped, Then the journal holds the three orders with the path of the project',
      async (item) => {
        // Arrange
        const sut = confirmed;
        await invoke(...INIT);
        print.mockClear();

        // Act
        await sut('accept', item);
        await sut('park', item);
        await sut('skip', item);

        // Assert
        const at = expect.any(String);
        expect(readJournal(join(home, 'journal'))).toEqual([
          { kind: 'accept', path: checkout, item, origin: 'cli', at },
          { kind: 'park', path: checkout, item, origin: 'cli', at },
          { kind: 'skip', path: checkout, item, origin: 'cli', at },
        ]);
        expect(print).not.toHaveBeenCalled();
      },
    );

    it('Given a terminal, When an item is accepted, Then one question names the item and the project', async () => {
      // Arrange
      const sut = craftory;
      await invoke(...INIT);
      const { input, output, questions } = terminal('y');

      // Act
      await sut({ ...invocation('accept', 'T-001'), input, output });

      // Assert
      expect(questions).toEqual(['accept T-001 in toy? [y/N] ']);
    });

    const estimateLine = (
      tokens: number | undefined,
      path = checkout,
      cap: Cap = 30,
    ): void =>
      appendEvent(join(home, 'journal'), {
        kind: 'estimate',
        path,
        item: 'T-001',
        ...(tokens === undefined ? {} : { tokens }),
        cap,
      });

    it.each([
      {
        given: 'an estimate',
        tokens: 7,
        change:
          'accept T-001 in toy with an estimate of 7 tokens and a cap of 30',
      },
      {
        given: 'a missing estimate',
        tokens: undefined,
        change: 'accept T-001 in toy with no estimate and a cap of 30',
      },
    ])(
      'Given $given to approve, When the item is accepted twice, Then the first question alone names it',
      async ({ tokens, change }) => {
        // Arrange
        const sut = craftory;
        await invoke(...INIT);
        estimateLine(tokens);
        const first = terminal('y');
        const second = terminal('y');

        // Act
        await sut({ ...invocation('accept', 'T-001'), ...first });
        await sut({ ...invocation('accept', 'T-001'), ...second });

        // Assert
        expect(first.questions).toEqual([`${change}? [y/N] `]);
        expect(second.questions).toEqual(['accept T-001 in toy? [y/N] ']);
        expect(readJournal(join(home, 'journal'))).toMatchObject([
          { kind: 'estimate' },
          { kind: 'accept', item: 'T-001', origin: 'cli' },
          { kind: 'accept', item: 'T-001', origin: 'cli' },
        ]);
      },
    );

    it.each([
      {
        given: 'an estimate of the same item in another project',
        arrange: () => estimateLine(7, root),
      },
      {
        given: 'an estimate and the launch that followed it',
        arrange: () => {
          estimateLine(7);
          launchItem('T-001');
        },
      },
    ])(
      'Given $given, When the item is accepted, Then its question names no estimate',
      async ({ arrange }) => {
        // Arrange
        const sut = craftory;
        await invoke(...INIT);
        arrange();
        const { input, output, questions } = terminal('y');

        // Act
        await sut({ ...invocation('accept', 'T-001'), input, output });

        // Assert
        expect(questions).toEqual(['accept T-001 in toy? [y/N] ']);
      },
    );

    it('Given an estimate of an item with an infinite cap to approve, When the item is accepted, Then the question says that it has no cap', async () => {
      // Arrange
      const sut = craftory;
      await invoke(...INIT);
      estimateLine(7, checkout, 'infinite');
      const { input, output, questions } = terminal('y');

      // Act
      await sut({ ...invocation('accept', 'T-001'), input, output });

      // Assert
      expect(questions).toEqual([
        'accept T-001 in toy with an estimate of 7 tokens and no cap? [y/N] ',
      ]);
    });

    it('Given an estimate to approve and a park of its item, When the item is accepted, Then the question still names the estimate', async () => {
      // Arrange
      const sut = craftory;
      await invoke(...INIT);
      estimateLine(7);
      await invoke('park', 'T-001');
      const { input, output, questions } = terminal('y');

      // Act
      await sut({ ...invocation('accept', 'T-001'), input, output });

      // Assert
      expect(questions).toEqual([
        'accept T-001 in toy with an estimate of 7 tokens and a cap of 30? [y/N] ',
      ]);
    });

    it('Given an estimate of T-001 to approve, When T-002 is accepted, Then its question names no estimate', async () => {
      // Arrange
      const sut = craftory;
      await invoke(...INIT);
      estimateLine(7);
      const { input, output, questions } = terminal('y');

      // Act
      await sut({ ...invocation('accept', 'T-002'), input, output });

      // Assert
      expect(questions).toEqual(['accept T-002 in toy? [y/N] ']);
    });

    it.each(NOT_YES)(
      'Given an estimate to approve and $given, When the item is accepted, Then it throws and nothing is journaled',
      async ({ answer }) => {
        // Arrange
        const sut = answered;
        await invoke(...INIT);
        estimateLine(7);

        // Act / Assert
        await expect(sut(answer, 'accept', 'T-001')).rejects.toThrow(
          new Error(
            'nothing changed: accept T-001 in toy with an estimate of 7 tokens and a cap of 30 needs your yes at a terminal',
          ),
        );
        expect(readJournal(join(home, 'journal'))).toHaveLength(1);
      },
    );

    it('Given an estimate to approve, When another one is recorded during the answer, Then the yes is refused and no accept is journaled', async () => {
      // Arrange
      const sut = craftory;
      await invoke(...INIT);
      estimateLine(7);
      const { input, output } = terminal('y');
      output.prependOnceListener('data', () => estimateLine(8));

      // Act / Assert
      await expect(
        sut({ ...invocation('accept', 'T-001'), input, output }),
      ).rejects.toThrow(
        new Error(
          'nothing changed: the project changed before your yes, give the order again',
        ),
      );
      expect(
        readJournal(join(home, 'journal')).map(({ kind }) => kind),
      ).toEqual(['estimate', 'estimate']);
    });

    it.each(NOT_YES)(
      'Given $given, When an item is accepted, Then it throws and nothing is journaled',
      async ({ answer }) => {
        // Arrange
        const sut = answered;
        await invoke(...INIT);

        // Act / Assert
        await expect(sut(answer, 'accept', 'T-001')).rejects.toThrow(
          new Error(
            'nothing changed: accept T-001 in toy needs your yes at a terminal',
          ),
        );
        expect(readdirSync(home)).not.toContain('journal');
      },
    );

    it('Given a terminal and a directory that is not registered, When an item is accepted, Then it throws, asks nothing and nothing is journaled', async () => {
      // Arrange
      const sut = craftory;
      await invoke(...INIT, '--path', root);
      const { input, output, questions } = terminal('y');

      // Act / Assert
      await expect(
        sut({ ...invocation('accept', 'T-001'), input, output }),
      ).rejects.toThrow(`no project is registered at ${checkout}`);
      expect(questions).toEqual([]);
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
        await sut(...INIT);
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
      await sut(...INIT);

      // Act / Assert
      await expect(sut('pause', 'T-001')).rejects.toThrow(
        'Unexpected argument',
      );
      expect(readdirSync(home)).not.toContain('journal');
    });
  });

  describe('retry', () => {
    const FIRST_ID = `aaaaaaa1${FULL_ID.slice(8)}`;
    const SECOND_ID = `aaaaaaa2${FULL_ID.slice(8)}`;
    const PULL_REQUEST = MERGED.url;
    const retried = confirmedOn('blocked');
    const journalFile = () => join(home, 'journal');
    const journal = () => readJournal(journalFile());
    const launches = () =>
      calls(root).filter(
        ({ args }) => args[0] === '--bg' && args[1] !== '--resume',
      );
    const resumes = () =>
      calls(root).filter(({ args }) => args[1] === '--resume');
    const stateDirOf = (item: string): string =>
      journal()
        .flatMap((event) =>
          event.kind === 'launch' && event.item === item
            ? [event.stateDir]
            : [],
        )
        .at(-1) ?? '';

    const blockFirstItem = async (): Promise<void> => {
      await expect(retried('start', 'T-001')).rejects.toThrow(
        'T-001 is blocked',
      );
    };
    const writeLastStatus = (status: string): void =>
      writeFileSync(join(stateDirOf('T-001'), 'status'), `${status}\n`);
    const endWith = async (status: string): Promise<void> => {
      await blockFirstItem();
      writeLastStatus(status);
    };

    beforeEach(async () => {
      publish(
        author,
        'BACKLOG.md',
        '- [ ] **T-001** First\n- [ ] **T-002** Second\n',
      );
      await invoke(...INIT);
    });

    it('Given a blocked item, When it is retried with words, Then the order is journaled with them and the item ends done in the same session, launched once', async () => {
      // Arrange
      const sut = retried;
      await blockFirstItem();
      const words = 'The key is in "$HOME"; go on.';

      // Act
      await sut('retry', 'T-001', words);

      // Assert
      expect(journal()).toContainEqual({
        kind: 'retry',
        path: checkout,
        stateDir: stateDirOf('T-001'),
        origin: 'cli',
        message: words,
        at: expect.any(String),
      });
      expect(journal()).toContainEqual(
        expect.objectContaining({ kind: 'done', item: 'T-001' }),
      );
      expect(resumes()).toHaveLength(1);
      expect(resumes()[0]?.args[2]).toBe(FIRST_ID);
      expect(resumes()[0]?.args.at(-1)?.endsWith(`\n\n${words}`)).toBe(true);
      expect(launches()).toHaveLength(1);
    });

    it('Given another item built after the blocked one, When the blocked one is retried without words, Then its own session is resumed', async () => {
      // Arrange
      const sut = retried;
      await blockFirstItem();
      await sut('start', 'T-002');

      // Act
      await sut('retry', 'T-001');

      // Assert
      const orders = journal().filter((event) => event.kind === 'retry');
      expect(orders).toEqual([
        {
          kind: 'retry',
          path: checkout,
          stateDir: stateDirOf('T-001'),
          origin: 'cli',
          at: expect.any(String),
        },
      ]);
      expect(resumes().map(({ args }) => args[2])).toEqual([FIRST_ID]);
      expect(launches()).toHaveLength(2);
    });

    it('Given an item built again after its first run was over, When it is retried, Then the session of its last run is resumed', async () => {
      // Arrange
      const sut = retried;
      await endWith(`FINISHED ${PULL_REQUEST}`);
      await sut('start', 'T-001');
      writeLastStatus('BLOCKED build: tests are red');

      // Act
      await sut('retry', 'T-001');

      // Assert
      expect(resumes().map(({ args }) => args[2])).toEqual([SECOND_ID]);
      expect(launches()).toHaveLength(2);
    });

    it.each([
      {
        state: 'halted',
        setUp: async () => {
          await endWith('PAUSED');
          appendEvent(journalFile(), {
            kind: 'halted',
            path: checkout,
            item: 'T-001',
            reason: 'PAUSED',
          });
        },
      },
      {
        state: 'cut with no status',
        setUp: async () => {
          launchItem('T-001', 'working');
          await retried('pause', '--now');
        },
      },
    ])(
      'Given an item that is $state, When it is retried, Then its session is resumed and it ends done, launched once',
      async ({ setUp }) => {
        // Arrange
        const sut = retried;
        await setUp();

        // Act
        await sut('retry', 'T-001');

        // Assert
        expect(resumes().map(({ args }) => args[2])).toEqual([FIRST_ID]);
        expect(launches()).toHaveLength(1);
        expect(journal()).toContainEqual(
          expect.objectContaining({ kind: 'done', item: 'T-001' }),
        );
      },
    );

    it.each([
      {
        state: 'an item that works',
        setUp: async () => launchItem('T-001'),
        message: 'toy-T-001-1 has not ended: craftory start goes on with it',
      },
      {
        state: 'a retry not carried out yet',
        setUp: async () => {
          await blockFirstItem();
          appendEvent(journalFile(), {
            kind: 'retry',
            path: checkout,
            stateDir: stateDirOf('T-001'),
            origin: 'cli',
          });
        },
        message: 'toy-T-001-1 has not ended: craftory start goes on with it',
      },
      {
        state: 'a merge awaited for T-002',
        setUp: async () => {
          await blockFirstItem();
          appendEvent(journalFile(), {
            kind: 'awaiting-merge',
            path: checkout,
            item: 'T-002',
            url: PULL_REQUEST,
          });
        },
        message: `T-002 waits for the merge of ${PULL_REQUEST}`,
      },
      {
        state: 'an item that was never launched',
        setUp: () => invoke('start', 'T-002'),
        message: 'T-001 has no run to continue',
      },
      {
        state: 'an item that is done',
        setUp: () => invoke('start', 'T-001'),
        message: 'T-001 is done',
      },
    ])(
      'Given $state, When T-001 is retried, Then it throws, journals nothing and calls no claude',
      async ({ setUp, message }) => {
        // Arrange
        const sut = retried;
        await setUp();
        const journaled = journal();
        const called = calls(root);

        // Act / Assert
        await expect(sut('retry', 'T-001')).rejects.toThrow(new Error(message));
        expect(journaled).not.toHaveLength(0);
        expect(journal()).toEqual(journaled);
        expect(calls(root)).toEqual(called);
      },
    );

    const names = () => launches().map(({ args }) => args[2]);
    const kindsOf = (kind: string) =>
      journal().filter((event) => event.kind === kind);
    // The run ends on a closed pull request, in place of a merged one.
    const closePullRequestOf = (item: string): void => {
      const lines = readFileSync(journalFile(), 'utf8').split('\n');
      const isDone = (line: string): boolean =>
        line.includes('"kind":"done"') && line.includes(`"item":"${item}"`);
      writeFileSync(
        journalFile(),
        lines.filter((line) => !isDone(line)).join('\n'),
      );
      appendEvent(journalFile(), {
        kind: 'blocked',
        path: checkout,
        item,
        reason: 'the pull request is closed',
      });
    };
    const appendDiscard = (item: string, runId: string): void =>
      appendEvent(journalFile(), {
        kind: 'discard',
        path: checkout,
        item,
        stateDir: stateDirOf(item),
        runId,
        origin: 'cli',
      });

    it.each([
      {
        order: 'a blocked item is retried afresh',
        setUp: blockFirstItem,
        args: ['retry', '--fresh', 'T-001'],
      },
      {
        order: 'an item whose run ended finished is retried',
        setUp: () => endWith(`FINISHED ${PULL_REQUEST}`),
        args: ['retry', 'T-001'],
      },
      {
        order: 'an item whose run ended not merged is retried',
        setUp: () => endWith(`BLOCKED integrate: not merged ${PULL_REQUEST}`),
        args: ['retry', 'T-001'],
      },
    ])(
      'When $order, Then the discard of its run is journaled, one cleanup is launched, and the item is built again to its end',
      async ({ setUp, args }) => {
        // Arrange
        const sut = retried;
        await setUp();
        const discarded = stateDirOf('T-001');

        // Act
        await sut(...args);

        // Assert
        expect(kindsOf('discard')).toEqual([
          {
            kind: 'discard',
            path: checkout,
            item: 'T-001',
            stateDir: discarded,
            runId: 'reverse-text',
            origin: 'cli',
            at: expect.any(String),
          },
        ]);
        expect(names()).toEqual([
          'toy-T-001-1',
          'toy-cleanup-T-001-2',
          'toy-T-001-3',
        ]);
        expect(resumes()).toHaveLength(0);
        expect(stateDirOf('T-001')).not.toBe(discarded);
        expect(journal()).toContainEqual(
          expect.objectContaining({ kind: 'done', item: 'T-001' }),
        );
      },
    );

    const DISCARD = 'discard toy-T-001-1 and build T-001 again';
    const DISCARDS = [
      {
        order: 'a fresh retry of a blocked item',
        setUp: blockFirstItem,
        args: ['retry', '--fresh', 'T-001'],
      },
      {
        order: 'a plain retry of a run that is over',
        setUp: () => endWith(`FINISHED ${PULL_REQUEST}`),
        args: ['retry', 'T-001'],
      },
      {
        order: 'a plain retry after a failed discard',
        setUp: async () => {
          await blockFirstItem();
          await confirmedOn('dirty')('retry', '--fresh', 'T-001');
        },
        args: ['retry', 'T-001'],
      },
    ];

    it.each(
      DISCARDS.flatMap((discard) =>
        NOT_YES.map((refusal) => ({ ...discard, ...refusal })),
      ),
    )(
      'Given $given, When $order is ordered, Then it throws, journals nothing and calls no claude',
      async ({ setUp, args, answer }) => {
        // Arrange
        const sut = answered;
        await setUp();
        const journaled = journal();
        const called = calls(root);

        // Act / Assert
        await expect(sut(answer, ...args)).rejects.toThrow(
          new Error(`nothing changed: ${DISCARD} needs your yes at a terminal`),
        );
        expect(journal()).toEqual(journaled);
        expect(calls(root)).toEqual(called);
      },
    );

    it.each(DISCARDS)(
      'Given a terminal, When $order is ordered, Then one question names the run that goes',
      async ({ setUp, args }) => {
        // Arrange
        const sut = craftory;
        await setUp();
        const { input, output, questions } = terminal('y');

        // Act
        await sut({ ...invocation(...args), input, output });

        // Assert
        expect(questions).toEqual([`${DISCARD}? [y/N] `]);
      },
    );

    it('Given no terminal, When a blocked item is retried, Then its session is resumed', async () => {
      // Arrange
      const sut = invokeOn('blocked');
      await blockFirstItem();

      // Act
      await sut('retry', 'T-001');

      // Assert
      expect(resumes()).toHaveLength(1);
    });

    it('Given a terminal and a blocked item, When it is retried with a higher cap, Then one question names both caps and the same session is resumed', async () => {
      // Arrange
      const sut = craftory;
      await blockFirstItem();
      const { input, output, questions } = terminal('y');
      const order = invocation('retry', '--cap', '40000000', 'T-001');
      const claude = stubClaude(root, 'blocked', FULL_ID);

      // Act
      await sut({ ...order, claude, input, output });

      // Assert
      expect(questions).toEqual([
        'raise the cap of T-001 from 20000000 to 40000000 tokens? [y/N] ',
      ]);
      expect(kindsOf('retry')).toMatchObject([{ cap: 40_000_000 }]);
      expect(resumes().map(({ args }) => args[2])).toEqual([FIRST_ID]);
    });

    it.each(NOT_YES)(
      'Given a blocked item and $given, When it is retried with a higher cap, Then it throws and nothing is journaled',
      async ({ answer }) => {
        // Arrange
        const sut = craftory;
        await blockFirstItem();
        const journaled = journal();
        const order = invocation('retry', '--cap', '40000000', 'T-001');
        const claude = stubClaude(root, 'blocked', FULL_ID);
        const streams = answer === undefined ? {} : terminal(answer);

        // Act / Assert
        await expect(sut({ ...order, claude, ...streams })).rejects.toThrow(
          new Error(
            'nothing changed: raise the cap of T-001 from 20000000 to 40000000 tokens needs your yes at a terminal',
          ),
        );
        expect(journal()).toEqual(journaled);
      },
    );

    it.each(['20M', '0', '-1', 'infinite'])(
      'Given the cap %s, When a retry is ordered, Then it throws and names it',
      async (cap) => {
        // Arrange
        const sut = invoke;

        // Act / Assert
        await expect(sut('retry', `--cap=${cap}`, 'T-001')).rejects.toThrow(
          new Error(`not a number of tokens: ${cap}`),
        );
      },
    );

    it.each([
      {
        where: 'the project',
        path: () => checkout,
        end: 'nothing changed: the project went on before your yes, give the order again',
        discards: 0,
      },
      {
        where: 'another project',
        path: () => root,
        end: 'ended',
        discards: 1,
      },
    ])(
      'Given a line of $where journaled during the answer, When the owner says yes to a fresh retry, Then it ends with "$end" and $discards discard',
      async ({ path, end, discards }) => {
        // Arrange
        const sut = craftory;
        await blockFirstItem();
        const { input, output } = terminal('y');
        output.prependOnceListener('data', () =>
          appendEvent(journalFile(), {
            kind: 'start',
            path: path(),
            origin: 'cli',
          }),
        );
        const order = invocation('retry', '--fresh', 'T-001');

        // Act
        const ended = await sut({ ...order, input, output }).then(
          () => 'ended',
          (error: Error) => error.message,
        );

        // Assert
        expect(ended).toBe(end);
        expect(kindsOf('discard')).toHaveLength(discards);
      },
    );

    it('Given a blocked item whose session is no longer listed, When it is retried, Then only a fresh retry is accepted', async () => {
      // Arrange
      const sut = confirmedOn('forgotten');
      await blockFirstItem();

      // Act
      const refused = sut('retry', 'T-001');

      // Assert
      await expect(refused).rejects.toThrow(
        'the session of T-001 is no longer listed: craftory retry --fresh T-001 discards its run',
      );
      expect(kindsOf('retry')).toEqual([]);
      await sut('retry', '--fresh', 'T-001');
      expect(names().at(-1)).toBe('toy-T-001-3');
    });

    it('Given a merge that another start waits for while the sessions are listed, When a blocked item is retried, Then it is refused', async () => {
      // Arrange
      const sut = craftory;
      await blockFirstItem();
      const order = invocation('retry', 'T-001');
      const claude = stubClaude(root, 'blocked', FULL_ID);
      const line = JSON.stringify({
        kind: 'awaiting-merge',
        path: checkout,
        item: 'T-002',
        url: PULL_REQUEST,
        at: new Date().toISOString(),
      });
      const stub = readFileSync(claude, 'utf8');
      writeFileSync(
        claude,
        stub.replace(
          'exec',
          () => `echo '${line}' >> '${journalFile()}'\nexec`,
        ),
      );

      // Act
      const refused = sut(order);

      // Assert
      await expect(refused).rejects.toThrow(
        `T-002 waits for the merge of ${PULL_REQUEST}`,
      );
      expect(kindsOf('retry')).toEqual([]);
    });

    it('Given a discard that failed, When the item is retried, Then it is discarded again and not resumed', async () => {
      // Arrange
      const sut = retried;
      await blockFirstItem();
      await confirmedOn('dirty')('retry', '--fresh', 'T-001');

      // Act
      await sut('retry', 'T-001');

      // Assert
      expect(kindsOf('discard')).toHaveLength(2);
      expect(resumes()).toHaveLength(0);
      expect(names()).toEqual([
        'toy-T-001-1',
        'toy-cleanup-T-001-2',
        'toy-cleanup-T-001-3',
        'toy-T-001-4',
      ]);
    });

    const loseTranscript = (): void => {
      const events = join(home, 'events');
      const recorded = readFileSync(events, 'utf8');
      writeFileSync(
        events,
        recorded.replaceAll(
          /"transcript_path":"[^"]*"/g,
          `"transcript_path":${JSON.stringify(join(root, 'gone'))}`,
        ),
      );
    };

    it('Given a discard that failed and a transcript that is gone since, When the item is retried, Then it is discarded again with the same run id', async () => {
      // Arrange
      const sut = retried;
      await blockFirstItem();
      await confirmedOn('dirty')('retry', '--fresh', 'T-001');
      loseTranscript();

      // Act
      await sut('retry', 'T-001');

      // Assert
      const [first, second] = kindsOf('discard');
      expect(second).toMatchObject({ runId: 'reverse-text' });
      expect(first).toMatchObject({ runId: 'reverse-text' });
      expect(names().at(-1)).toBe('toy-T-001-4');
    });

    it('Given a discard of T-001 in the journal, When T-002 is retried afresh, Then its discard holds the run id of T-002', async () => {
      // Arrange
      const sut = retried;
      await blockFirstItem();
      await sut('start', 'T-002');
      closePullRequestOf('T-002');
      appendDiscard('T-001', 'other-run');
      await sut('park', 'T-001');

      // Act
      await sut('retry', '--fresh', 'T-002');

      // Assert
      expect(kindsOf('discard').at(-1)).toMatchObject({
        item: 'T-002',
        runId: 'reverse-text',
      });
    });

    it('Given a terminal and a discard of T-001 not carried out yet, When T-002 is retried afresh, Then it is refused, nothing is asked and T-001 is still discarded', async () => {
      // Arrange
      const sut = craftory;
      await blockFirstItem();
      await retried('start', 'T-002');
      closePullRequestOf('T-002');
      appendDiscard('T-001', 'reverse-text');
      const { input, output, questions } = terminal('y');
      const order = invocation('retry', '--fresh', 'T-002');

      // Act / Assert
      await expect(sut({ ...order, input, output })).rejects.toThrow(
        'the discard of T-001 has not ended: craftory start carries it out, craftory park T-001 drops it',
      );
      expect(questions).toEqual([]);
      expect(kindsOf('discard')).toHaveLength(1);
    });

    it('Given a discard of T-001 held back by the halt of T-002, When T-001 is parked, Then T-002 can be retried afresh', async () => {
      // Arrange
      const sut = retried;
      await blockFirstItem();
      await sut('start', 'T-002');
      closePullRequestOf('T-002');
      appendEvent(journalFile(), {
        kind: 'halted',
        path: checkout,
        item: 'T-002',
        reason: 'PAUSED',
      });
      appendDiscard('T-001', 'reverse-text');

      // Act
      await sut('park', 'T-001');
      await sut('retry', '--fresh', 'T-002');

      // Assert
      expect(names().slice(2)).toEqual(['toy-cleanup-T-002-3', 'toy-T-002-4']);
    });

    it('Given a discard of T-001 not carried out yet, When T-001 is retried afresh again, Then it is discarded and built again', async () => {
      // Arrange
      const sut = retried;
      await blockFirstItem();
      appendDiscard('T-001', 'reverse-text');

      // Act
      await sut('retry', '--fresh', 'T-001');

      // Assert
      expect(names()).toEqual([
        'toy-T-001-1',
        'toy-cleanup-T-001-2',
        'toy-T-001-3',
      ]);
    });

    it('Given a run opened in the second of its launch, When it is retried afresh later, Then the discard holds its run id', async () => {
      // Arrange
      const sut = retried;
      await blockFirstItem();
      const launchedAt = '2026-12-01T10:00:00';
      const launch = journal().find(({ kind }) => kind === 'launch');
      const lines = readFileSync(journalFile(), 'utf8');
      writeFileSync(
        journalFile(),
        lines.replaceAll(launch?.at ?? '', `${launchedAt}.500Z`),
      );
      const transcript = join(stateDirOf('T-001'), 'transcript.jsonl');
      const recorded = readFileSync(transcript, 'utf8');
      writeFileSync(
        transcript,
        recorded.replaceAll(OPENED_AT, `${launchedAt}Z`),
      );

      // Act
      await sut('retry', '--fresh', 'T-001');

      // Assert
      expect(kindsOf('discard')).toMatchObject([{ runId: 'reverse-text' }]);
    });

    const cutWithTranscript = async (transcript: string): Promise<void> => {
      launchItem('T-001', 'working');
      await retried('pause', '--now');
      recordEvent(
        home,
        JSON.stringify({
          session_id: FIRST_ID,
          transcript_path: transcript,
          hook_event_name: 'Stop',
        }),
      );
    };
    const UNREADABLE = 'EISDIR: illegal operation on a directory, read';

    it.each([
      {
        given: 'no run key',
        setUp: () => {
          const transcript = join(root, 'transcript');
          writeFileSync(transcript, '');
          return cutWithTranscript(transcript);
        },
      },
      {
        given: 'a transcript that is gone',
        setUp: () => cutWithTranscript(join(root, 'gone')),
      },
    ])(
      'Given a cut run with $given, When T-001 is retried afresh, Then what is left is told and the item is launched again with no cleanup',
      async ({ setUp }) => {
        // Arrange
        const sut = retried;
        await setUp();

        // Act
        await sut('retry', '--fresh', 'T-001');

        // Assert
        expect(kindsOf('discard')).toHaveLength(1);
        expect(print).toHaveBeenCalledWith(
          'what toy-T-001-1 left is not removed: no run id in its transcript',
        );
        expect(names()).toEqual(['toy-T-001-1', 'toy-T-001-2']);
      },
    );

    it.each([
      {
        given: 'a transcript',
        setUp: () => cutWithTranscript(root),
      },
      {
        given: 'an events file',
        setUp: async () => {
          launchItem('T-001', 'working');
          await retried('pause', '--now');
          mkdirSync(join(home, 'events'));
        },
      },
    ])(
      'Given a terminal and a cut run with $given that cannot be read, When T-001 is retried afresh, Then it throws, asks nothing and journals nothing',
      async ({ setUp }) => {
        // Arrange
        const sut = craftory;
        await setUp();
        const journaled = journal();
        const { input, output, questions } = terminal('y');
        const order = invocation('retry', '--fresh', 'T-001');

        // Act / Assert
        await expect(sut({ ...order, input, output })).rejects.toThrow(
          UNREADABLE,
        );
        expect(questions).toEqual([]);
        expect(journal()).toEqual(journaled);
      },
    );

    it.each([
      {
        refused: 'a done item',
        setUp: () => invoke('start', 'T-001'),
        words: [],
        message: 'T-001 is done',
      },
      {
        refused: 'a message on a blocked item',
        setUp: blockFirstItem,
        words: ['go on'],
        message: 'a new run of T-001 takes no message',
      },
    ])(
      'Given a terminal and $refused, When T-001 is retried afresh, Then it throws, asks nothing, journals nothing and calls no claude',
      async ({ setUp, words, message }) => {
        // Arrange
        const sut = craftory;
        await setUp();
        const journaled = journal();
        const called = calls(root);
        const { input, output, questions } = terminal('y');
        const order = invocation('retry', '--fresh', 'T-001', ...words);

        // Act / Assert
        await expect(sut({ ...order, input, output })).rejects.toThrow(
          new Error(message),
        );
        expect(questions).toEqual([]);
        expect(journaled).not.toHaveLength(0);
        expect(journal()).toEqual(journaled);
        expect(calls(root)).toEqual(called);
      },
    );
  });

  describe('policy', () => {
    const at = expect.any(String);
    const journalFile = () => join(home, 'journal');
    const recordOf = (name: string) =>
      readProjects(home).find((project) => project.name === name);
    const SIX_LINES = [
      ['push=always'],
      ['propose=always'],
      ['integrate=never'],
      ['teardown=never'],
      ['external-send=never'],
      ['backlog-write=always'],
    ];

    it('Given a registered project, When policy is given nothing, Then the six approvals are printed in order and nothing is journaled', async () => {
      // Arrange
      const sut = invoke;
      await sut(...INIT);
      print.mockClear();

      // Act
      await sut('policy');

      // Assert
      expect(print.mock.calls).toEqual([
        ...SIX_LINES,
        ...CAP_ENTRIES.map((entry) => [entry]),
        ['on-blocked=ask'],
        ['accept=ask'],
        ['cut-mode=continue'],
        ['stall-delay=5'],
        ['keep-awake=always'],
        [LIMIT],
        [CAP_LIMIT],
      ]);
      expect(readdirSync(home)).not.toContain('journal');
    });

    it('Given two registered projects, When the policy of one is changed twice, Then only its record changes, the others of its approvals are kept, and each change is journaled and printed', async () => {
      // Arrange
      const sut = invoke;
      await sut(...INIT, '--name', 'elsewhere', '--path', root);
      await sut(...INIT);
      await sut('policy', 'push=never');
      print.mockClear();

      // Act
      await confirmed('policy', 'integrate=always', 'external-send=always');

      // Assert
      const first = { ...APPROVALS, push: 'never' };
      const second = {
        ...first,
        integrate: 'always',
        teardown: 'always',
        'external-send': 'always',
      };
      expect(recordOf('elsewhere')?.policy).toEqual(APPROVALS);
      expect(recordOf('toy')?.policy).toEqual(second);
      expect(readJournal(journalFile())).toEqual(
        [first, second].map((approvals) => ({
          kind: 'policy',
          path: checkout,
          approvals,
          caps: CAPS,
          estimates: {},
          onBlocked: 'ask',
          autoAccept: 'ask',
          cutModes: {},
          stallDelay: 5,
          keepAwake: 'always',
          origin: 'cli',
          at,
        })),
      );
      expect(print.mock.calls).toEqual([
        ['push=never'],
        ['propose=always'],
        ['integrate=always'],
        ['teardown=always'],
        ['external-send=always'],
        ['backlog-write=always'],
        ...CAP_ENTRIES.map((entry) => [entry]),
        ['on-blocked=ask'],
        ['accept=ask'],
        ['cut-mode=continue'],
        ['stall-delay=5'],
        ['keep-awake=always'],
        [LIMIT],
        [CAP_LIMIT],
        ['applies from the next craftory start'],
      ]);
    });

    it.each(NOT_YES)(
      'Given $given, When a policy widens one approval and narrows another, Then it throws and nothing changes',
      async ({ answer }) => {
        // Arrange
        const sut = answered;
        await invoke(...INIT);
        const before = readProjects(home);
        print.mockClear();

        // Act / Assert
        await expect(
          sut(answer, 'policy', 'integrate=always', 'push=never'),
        ).rejects.toThrow(
          new Error(
            'nothing changed: approve integrate=always and teardown=always in toy needs your yes at a terminal',
          ),
        );
        expect(readProjects(home)).toEqual(before);
        expect(readdirSync(home)).not.toContain('journal');
        expect(print).not.toHaveBeenCalled();
      },
    );

    it.each(NOT_YES)(
      'Given a project with no cap and $given, When its caps are set, Then it throws and nothing changes',
      async ({ answer }) => {
        // Arrange
        const sut = answered;
        await invoke('init', ...REQUIRED);
        const before = readProjects(home);

        // Act / Assert
        await expect(sut(answer, 'policy', ...CAP_ENTRIES)).rejects.toThrow(
          new Error(
            'nothing changed: approve item-cap=20000000 and system-cap=1000000 in toy needs your yes at a terminal',
          ),
        );
        expect(readProjects(home)).toEqual(before);
        expect(readdirSync(home)).not.toContain('journal');
      },
    );

    it('Given a project with no cap, When its caps are set, Then one yes is asked, its approvals are kept and the change is journaled', async () => {
      // Arrange
      const sut = craftory;
      await invoke('init', ...REQUIRED);
      const { input, output, questions } = terminal('y');

      // Act
      await sut({ ...invocation('policy', ...CAP_ENTRIES), input, output });

      // Assert
      expect(questions).toEqual([
        'approve item-cap=20000000 and system-cap=1000000 in toy? [y/N] ',
      ]);
      expect(recordOf('toy')).toMatchObject({ policy: APPROVALS, caps: CAPS });
      expect(readJournal(journalFile())).toEqual([
        {
          kind: 'policy',
          path: checkout,
          approvals: APPROVALS,
          caps: CAPS,
          estimates: {},
          onBlocked: 'ask',
          autoAccept: 'ask',
          cutModes: {},
          stallDelay: 5,
          keepAwake: 'always',
          origin: 'cli',
          at,
        },
      ]);
    });

    it.each(
      NOT_YES.flatMap((refusal) => [
        {
          ...refusal,
          order: 'item-cap=infinite',
          change: 'item-cap=infinite',
        },
        {
          ...refusal,
          order: '--no-cap',
          change: 'item-cap=infinite and system-cap=infinite',
        },
      ]),
    )(
      'Given a project with both caps and $given, When the policy is given $order, Then it throws, says why and nothing changes',
      async ({ answer, order, change }) => {
        // Arrange
        const sut = answered;
        await invoke(...INIT);
        const before = readProjects(home);

        // Act / Assert
        await expect(sut(answer, 'policy', order)).rejects.toThrow(
          new Error(
            `nothing changed: approve ${change} in toy needs your yes at a terminal`,
          ),
        );
        expect(readProjects(home)).toEqual(before);
        expect(readdirSync(home)).not.toContain('journal');
      },
    );

    it('Given a project with both caps, When the policy is given --no-cap and a narrower approval, Then one yes is asked, and both infinite caps are registered, journaled and printed', async () => {
      // Arrange
      const sut = craftory;
      await invoke(...INIT);
      const { input, output, questions } = terminal('y');
      const order = invocation('policy', '--no-cap', 'push=never');
      print.mockClear();

      // Act
      await sut({ ...order, input, output });

      // Assert
      const policy = { ...APPROVALS, push: 'never' };
      expect(questions).toEqual([
        'approve item-cap=infinite and system-cap=infinite in toy? [y/N] ',
      ]);
      expect(recordOf('toy')).toMatchObject({ policy, caps: NO_CAP });
      expect(readJournal(journalFile())).toMatchObject([
        { kind: 'policy', approvals: policy, caps: NO_CAP },
      ]);
      expect(print.mock.calls.flat().slice(SIX_LINES.length, -8)).toEqual(
        NO_CAP_ENTRIES,
      );
    });

    it('Given a project with infinite caps and no terminal, When the policy is shown, narrowed, and given --no-cap again, Then nothing is asked and both caps stay infinite', async () => {
      // Arrange
      const sut = invoke;
      await sut('init', ...REQUIRED, '--no-cap');
      print.mockClear();

      // Act
      await sut('policy');
      const shown = print.mock.calls.flat();
      await sut('policy', 'push=never');
      await sut('policy', '--no-cap');

      // Assert
      expect(shown).toEqual(expect.arrayContaining(NO_CAP_ENTRIES));
      expect(recordOf('toy')?.caps).toEqual(NO_CAP);
      expect(readJournal(journalFile())).toMatchObject([
        { kind: 'policy', caps: NO_CAP },
        { kind: 'policy', caps: NO_CAP },
      ]);
    });

    it('Given a project with infinite caps and no terminal, When a number is set, Then it is the cap and the other one stays infinite', async () => {
      // Arrange
      const sut = invoke;
      await sut('init', ...REQUIRED, '--no-cap');

      // Act
      await sut('policy', 'item-cap=5000000');

      // Assert
      expect(recordOf('toy')?.caps).toEqual({ ...NO_CAP, item: 5_000_000 });
    });

    it('Given a project with no cap, When policy is given nothing, Then no cap is printed', async () => {
      // Arrange
      const sut = invoke;
      await sut('init', ...REQUIRED);
      print.mockClear();

      // Act
      await sut('policy');

      // Assert
      expect(print.mock.calls).toEqual([
        ...SIX_LINES,
        ['on-blocked=ask'],
        ['accept=ask'],
        ['cut-mode=continue'],
        ['stall-delay=5'],
        ['keep-awake=always'],
        [LIMIT],
        [CAP_LIMIT],
      ]);
    });

    it('Given a project with both caps and no terminal, When one is lowered, Then it is set and the other one is kept', async () => {
      // Arrange
      const sut = invoke;
      await sut(...INIT);

      // Act
      await sut('policy', 'item-cap=5000000');

      // Assert
      expect(recordOf('toy')?.caps).toEqual({ ...CAPS, item: 5_000_000 });
    });

    it('Given a project whose record has no estimates and no terminal, When they are set in two orders, Then both hold, are printed after the caps, and are journaled', async () => {
      // Arrange
      const sut = invoke;
      await sut(...INIT);
      const [record] = readProjects(home);
      if (record === undefined) throw new Error('no record');
      const { estimates: _, ...old } = record;
      registerProject(home, old);
      await sut('policy', 'estimate-approval=always', 'estimate-M=12000000');
      print.mockClear();

      // Act
      await sut('policy', 'estimate-S=8000000');

      // Assert
      const first = { M: 12_000_000, approval: 'always' };
      const second = { ...first, S: 8_000_000 };
      expect(recordOf('toy')).toMatchObject({ caps: CAPS, estimates: second });
      expect(readJournal(journalFile())).toMatchObject([
        { kind: 'policy', caps: CAPS, estimates: first },
        { kind: 'policy', caps: CAPS, estimates: second },
      ]);
      expect(print.mock.calls.flat().slice(SIX_LINES.length)).toEqual([
        ...CAP_ENTRIES,
        'estimate-S=8000000',
        'estimate-M=12000000',
        'estimate-approval=always',
        'on-blocked=ask',
        'accept=ask',
        'cut-mode=continue',
        'stall-delay=5',
        'keep-awake=always',
        LIMIT,
        CAP_LIMIT,
        'applies from the next craftory start',
      ]);
    });

    it.each(NOT_YES)(
      'Given estimates approved from a threshold and $given, When a default passes under it, Then it throws and nothing changes',
      async ({ answer }) => {
        // Arrange
        const sut = answered;
        await invoke(...INIT, '--policy', 'estimate-approval=10000000');
        const before = readProjects(home);

        // Act / Assert
        await expect(
          sut(answer, 'policy', 'estimate-M=5000000'),
        ).rejects.toThrow(
          new Error(
            'nothing changed: approve estimate-M=5000000 in toy needs your yes at a terminal',
          ),
        );
        expect(readProjects(home)).toEqual(before);
        expect(readdirSync(home)).not.toContain('journal');
      },
    );

    it('Given a project with estimates, When an item is started, Then its prompt holds none', async () => {
      // Arrange
      const sut = invoke;
      await sut(...INIT, '--policy', 'estimate-S=8000000');

      // Act
      await sut('start', 'T-001');

      // Assert
      expect(calls(root)[0]?.args.at(-1)).toBe(promptOf('T-001'));
    });

    it('Given a refused backlog-write and no terminal, When the policy narrows push, Then both are refused', async () => {
      // Arrange
      const sut = invoke;
      await sut(...INIT, '--policy', 'backlog-write=never');

      // Act
      await sut('policy', 'push=never');

      // Assert
      expect(recordOf('toy')?.policy).toEqual({
        ...APPROVALS,
        push: 'never',
        'backlog-write': 'never',
      });
    });

    it('Given an approval and a cap set by another order during the answer, When the owner says yes to a wider policy, Then one question was asked and all the changes are kept', async () => {
      // Arrange
      const sut = craftory;
      await invoke(...INIT);
      const { input, output, questions } = terminal('y');
      const [record] = readProjects(home);
      if (record === undefined) throw new Error('no record');
      const policy = { ...APPROVALS, 'backlog-write': 'never' };
      const caps = { ...CAPS, system: 500_000 };
      output.prependOnceListener('data', () =>
        registerProject(home, { ...record, policy, caps }),
      );

      // Act
      const order = invocation(
        'policy',
        'integrate=always',
        'item-cap=5000000',
      );
      await sut({ ...order, input, output });

      // Assert
      expect(questions).toEqual([
        'approve integrate=always and teardown=always in toy? [y/N] ',
      ]);
      expect(recordOf('toy')?.policy).toEqual({
        ...policy,
        integrate: 'always',
        teardown: 'always',
      });
      expect(recordOf('toy')?.caps).toEqual({ ...caps, item: 5_000_000 });
    });

    it.each(['push=ask', 'nope=always', 'teardown=always'])(
      'Given a terminal and a wider entry then %s, When the policy is changed, Then it throws, asks nothing and nothing changes',
      async (entry) => {
        // Arrange
        const sut = craftory;
        await invoke(...INIT);
        const before = readProjects(home);
        print.mockClear();
        const { input, output, questions } = terminal('y');
        const order = invocation('policy', 'integrate=always', entry);

        // Act / Assert
        await expect(sut({ ...order, input, output })).rejects.toThrow(
          `not an approval: ${entry};`,
        );
        expect(questions).toEqual([]);
        expect(readProjects(home)).toEqual(before);
        expect(readdirSync(home)).not.toContain('journal');
        expect(print).not.toHaveBeenCalled();
      },
    );

    it.each(NOT_YES)(
      'Given $given, When the policy goes on after a blocked item, Then it throws and nothing changes',
      async ({ answer }) => {
        // Arrange
        const sut = answered;
        await invoke(...INIT);
        const before = readProjects(home);

        // Act / Assert
        await expect(sut(answer, 'policy', 'on-blocked=next')).rejects.toThrow(
          new Error(
            'nothing changed: approve on-blocked=next in toy needs your yes at a terminal',
          ),
        );
        expect(readProjects(home)).toEqual(before);
        expect(readdirSync(home)).not.toContain('journal');
      },
    );

    it('Given a terminal, When the policy goes on after a blocked item, Then one yes is asked, and the choice is registered, journaled and printed', async () => {
      // Arrange
      const sut = craftory;
      await invoke(...INIT);
      print.mockClear();
      const { input, output, questions } = terminal('y');

      // Act
      await sut({ ...invocation('policy', 'on-blocked=next'), input, output });

      // Assert
      expect(questions).toEqual(['approve on-blocked=next in toy? [y/N] ']);
      expect(recordOf('toy')).toMatchObject({
        policy: APPROVALS,
        caps: CAPS,
        onBlocked: 'next',
      });
      expect(readJournal(journalFile())).toMatchObject([
        { kind: 'policy', approvals: APPROVALS, onBlocked: 'next' },
      ]);
      expect(print.mock.calls.flat().slice(SIX_LINES.length)).toEqual([
        ...CAP_ENTRIES,
        'on-blocked=next',
        'accept=ask',
        'cut-mode=continue',
        'stall-delay=5',
        'keep-awake=always',
        LIMIT,
        CAP_LIMIT,
        'applies from the next craftory start',
      ]);
    });

    it.each([
      { entry: 'push=never', expected: 'next' },
      { entry: 'on-blocked=ask', expected: 'ask' },
    ])(
      'Given a project that goes on after a blocked item and no terminal, When the policy is given $entry, Then its choice is $expected',
      async ({ entry, expected }) => {
        // Arrange
        const sut = invoke;
        await sut(...INIT, '--policy', 'on-blocked=next');

        // Act
        await sut('policy', entry);

        // Assert
        expect(recordOf('toy')?.onBlocked).toBe(expected);
      },
    );

    it('Given a terminal and a wider entry then an unknown choice, When the policy is changed, Then it throws, asks nothing and nothing changes', async () => {
      // Arrange
      const sut = craftory;
      await invoke(...INIT);
      const before = readProjects(home);
      const { input, output, questions } = terminal('y');
      const order = invocation('policy', 'integrate=always', 'on-blocked=wait');

      // Act / Assert
      await expect(sut({ ...order, input, output })).rejects.toThrow(
        new Error('not ask or next: on-blocked=wait'),
      );
      expect(questions).toEqual([]);
      expect(readProjects(home)).toEqual(before);
      expect(readdirSync(home)).not.toContain('journal');
    });

    it('Given a project that goes on after a blocked item, When an item is started, Then its prompt does not hold the choice', async () => {
      // Arrange
      const sut = invoke;
      await sut(...INIT, '--policy', 'on-blocked=next');

      // Act
      await sut('start', 'T-001');

      // Assert
      expect(calls(root)[0]?.args.at(-1)).toBe(promptOf('T-001'));
    });

    it.each(NOT_YES)(
      'Given $given, When the policy accepts every item, Then it throws and nothing changes',
      async ({ answer }) => {
        // Arrange
        const sut = answered;
        await invoke(...INIT);
        const before = readProjects(home);

        // Act / Assert
        await expect(sut(answer, 'policy', 'accept=always')).rejects.toThrow(
          new Error(
            'nothing changed: approve accept=always in toy needs your yes at a terminal',
          ),
        );
        expect(readProjects(home)).toEqual(before);
        expect(readdirSync(home)).not.toContain('journal');
      },
    );

    it('Given a terminal, When the policy accepts every item and goes on after a blocked one, Then one yes is asked for both, and they are registered, journaled and printed', async () => {
      // Arrange
      const sut = craftory;
      await invoke(...INIT);
      print.mockClear();
      const { input, output, questions } = terminal('y');
      const order = invocation('policy', 'accept=always', 'on-blocked=next');

      // Act
      await sut({ ...order, input, output });

      // Assert
      const settings = { onBlocked: 'next', autoAccept: 'always' };
      expect(questions).toEqual([
        'approve on-blocked=next and accept=always in toy? [y/N] ',
      ]);
      expect(recordOf('toy')).toMatchObject({ policy: APPROVALS, ...settings });
      expect(readJournal(journalFile())).toMatchObject([
        { kind: 'policy', approvals: APPROVALS, ...settings },
      ]);
      expect(print.mock.calls.flat().slice(SIX_LINES.length)).toEqual([
        ...CAP_ENTRIES,
        'on-blocked=next',
        'accept=always',
        'cut-mode=continue',
        'stall-delay=5',
        'keep-awake=always',
        LIMIT,
        CAP_LIMIT,
        'applies from the next craftory start',
      ]);
    });

    it.each([
      { entry: 'push=never', expected: 'always' },
      { entry: 'accept=always', expected: 'always' },
      { entry: 'accept=ask', expected: 'ask' },
    ])(
      'Given a project that accepts every item and no terminal, When the policy is given $entry, Then its setting is $expected',
      async ({ entry, expected }) => {
        // Arrange
        const sut = invoke;
        await sut(...INIT, ...ACCEPTING);

        // Act
        await sut('policy', entry);

        // Assert
        expect(recordOf('toy')?.autoAccept).toBe(expected);
      },
    );

    it('Given a terminal and a wider entry then an unknown way to accept, When the policy is changed, Then it throws, asks nothing and nothing changes', async () => {
      // Arrange
      const sut = craftory;
      await invoke(...INIT);
      const before = readProjects(home);
      const { input, output, questions } = terminal('y');
      const order = invocation('policy', 'integrate=always', 'accept=never');

      // Act / Assert
      await expect(sut({ ...order, input, output })).rejects.toThrow(
        new Error('not ask or always: accept=never'),
      );
      expect(questions).toEqual([]);
      expect(readProjects(home)).toEqual(before);
      expect(readdirSync(home)).not.toContain('journal');
    });

    it('Given a project that accepts every item, When an item is started, Then its prompt does not hold the setting', async () => {
      // Arrange
      const sut = invoke;
      await sut(...INIT, ...ACCEPTING);

      // Act
      await sut('start', 'T-001');

      // Assert
      expect(calls(root)[0]?.args.at(-1)).toBe(promptOf('T-001'));
    });

    it('Given a project with two cut modes set and no terminal, When an order changes one and adds one, Then the mode it does not name is kept, and all are journaled and printed', async () => {
      // Arrange
      const sut = invoke;
      await sut(...INIT);
      await sut('policy', 'cut-mode=compact', 'cut-mode-T-001=continue');
      print.mockClear();

      // Act
      await sut('policy', 'cut-mode-T-001=compact', 'cut-mode-T-002=compact');

      // Assert
      const first = { 'cut-mode': 'compact', 'cut-mode-T-001': 'continue' };
      const second = {
        ...first,
        'cut-mode-T-001': 'compact',
        'cut-mode-T-002': 'compact',
      };
      expect(recordOf('toy')).toMatchObject({
        policy: APPROVALS,
        cutModes: second,
      });
      expect(readJournal(journalFile())).toMatchObject([
        { kind: 'policy', cutModes: first },
        { kind: 'policy', cutModes: second },
      ]);
      expect(print.mock.calls.flat().slice(SIX_LINES.length)).toEqual([
        ...CAP_ENTRIES,
        'on-blocked=ask',
        'accept=ask',
        'cut-mode=compact',
        'cut-mode-T-001=compact',
        'cut-mode-T-002=compact',
        'stall-delay=5',
        'keep-awake=always',
        LIMIT,
        CAP_LIMIT,
        'applies from the next craftory start',
      ]);
    });

    it.each(['cut-mode=auto', 'cut-mode-T-001=auto'])(
      'Given a terminal and a wider entry then %s, When the policy is changed, Then it throws, asks nothing and nothing changes',
      async (entry) => {
        // Arrange
        const sut = craftory;
        await invoke(...INIT);
        const before = readProjects(home);
        const { input, output, questions } = terminal('y');
        const order = invocation('policy', 'integrate=always', entry);

        // Act / Assert
        await expect(sut({ ...order, input, output })).rejects.toThrow(
          `not a cut mode: ${entry}; give cut-mode=continue, compact or split, or cut-mode-<item>=continue, compact or split`,
        );
        expect(questions).toEqual([]);
        expect(readProjects(home)).toEqual(before);
        expect(readdirSync(home)).not.toContain('journal');
      },
    );

    it.each([
      { given: 'compact for all', entry: 'cut-mode=compact', mode: 'compact' },
      {
        given: 'compact for T-001',
        entry: 'cut-mode-T-001=compact',
        mode: 'compact',
      },
      { given: 'split for all', entry: 'cut-mode=split', mode: 'split' },
      {
        given: 'split for T-001',
        entry: 'cut-mode-T-001=split',
        mode: 'split',
      },
    ])(
      'Given a project initialised with the cut mode $given, When T-001 is started, Then its prompt holds $mode',
      async ({ entry, mode }) => {
        // Arrange
        const sut = invoke;
        await sut(...INIT, '--policy', entry);

        // Act
        await sut('start', 'T-001');

        // Assert
        expect(calls(root)[0]?.args.at(-1)).toMatch(
          new RegExp(` --boundaries ${mode} T-001$`),
        );
      },
    );

    it('Given a project and no terminal, When its stall delay is raised, another entry is set, then it is lowered, Then no yes is asked, it is kept by the other order, and each one is journaled and printed', async () => {
      // Arrange
      const sut = invoke;
      await sut(...INIT);
      await sut('policy', 'stall-delay=10');
      await sut('policy', 'push=never');
      const kept = recordOf('toy')?.stallDelay;
      print.mockClear();

      // Act
      await sut('policy', 'stall-delay=1');

      // Assert
      expect(kept).toBe(10);
      expect(recordOf('toy')?.stallDelay).toBe(1);
      expect(readJournal(journalFile())).toMatchObject([
        { kind: 'policy', stallDelay: 10 },
        { kind: 'policy', stallDelay: 10 },
        { kind: 'policy', stallDelay: 1 },
      ]);
      expect(print.mock.calls.flat().slice(SIX_LINES.length)).toEqual([
        ...CAP_ENTRIES,
        'on-blocked=ask',
        'accept=ask',
        'cut-mode=continue',
        'stall-delay=1',
        'keep-awake=always',
        LIMIT,
        CAP_LIMIT,
        'applies from the next craftory start',
      ]);
    });

    it('Given a stall delay typed at init, When the project is registered, Then its record holds it', async () => {
      // Arrange
      const sut = invoke;

      // Act
      await sut(...INIT, '--policy', 'stall-delay=10');

      // Assert
      expect(recordOf('toy')?.stallDelay).toBe(10);
    });

    it('Given a terminal and a wider entry then a stall delay of zero, When the policy is changed, Then it throws, asks nothing and nothing changes', async () => {
      // Arrange
      const sut = craftory;
      await invoke(...INIT);
      const before = readProjects(home);
      const { input, output, questions } = terminal('y');
      const order = invocation('policy', 'integrate=always', 'stall-delay=0');

      // Act / Assert
      await expect(sut({ ...order, input, output })).rejects.toThrow(
        new Error('not a number of minutes from 1 to 9999: stall-delay=0'),
      );
      expect(questions).toEqual([]);
      expect(readProjects(home)).toEqual(before);
      expect(readdirSync(home)).not.toContain('journal');
    });

    it('Given a project and no terminal, When its auto-compact window is set, another entry is set, then it is raised, Then no yes is asked, it is kept by the other order, and each one is journaled and printed', async () => {
      // Arrange
      const sut = invoke;
      await sut(...INIT);
      await sut('policy', 'auto-compact-window=200000');
      await sut('policy', 'push=never');
      const kept = recordOf('toy')?.autoCompactWindow;
      print.mockClear();

      // Act
      await sut('policy', 'auto-compact-window=300000');

      // Assert
      expect(kept).toBe(200_000);
      expect(recordOf('toy')?.autoCompactWindow).toBe(300_000);
      expect(readJournal(journalFile())).toMatchObject([
        { kind: 'policy', autoCompactWindow: 200_000 },
        { kind: 'policy', autoCompactWindow: 200_000 },
        { kind: 'policy', autoCompactWindow: 300_000 },
      ]);
      expect(print.mock.calls.flat().slice(SIX_LINES.length)).toEqual([
        ...CAP_ENTRIES,
        'on-blocked=ask',
        'accept=ask',
        'cut-mode=continue',
        'stall-delay=5',
        'keep-awake=always',
        'auto-compact-window=300000',
        LIMIT,
        CAP_LIMIT,
        'applies from the next craftory start',
      ]);
    });

    it('Given an auto-compact window typed at init, When the project is registered, Then its record holds it', async () => {
      // Arrange
      const sut = invoke;

      // Act
      await sut(...INIT, '--policy', 'auto-compact-window=200000');

      // Assert
      expect(recordOf('toy')?.autoCompactWindow).toBe(200_000);
    });

    it('Given a terminal and a wider entry then an auto-compact window under 100000 tokens, When the policy is changed, Then it throws, asks nothing and nothing changes', async () => {
      // Arrange
      const sut = craftory;
      await invoke(...INIT);
      const before = readProjects(home);
      const { input, output, questions } = terminal('y');
      const entries = ['integrate=always', 'auto-compact-window=99999'];
      const order = invocation('policy', ...entries);

      // Act / Assert
      await expect(sut({ ...order, input, output })).rejects.toThrow(
        new Error(
          'not a number of tokens of at least 100000: auto-compact-window=99999',
        ),
      );
      expect(questions).toEqual([]);
      expect(readProjects(home)).toEqual(before);
      expect(readdirSync(home)).not.toContain('journal');
    });

    it('Given a project and no terminal, When it is set not to keep the machine awake, another entry is set, then it is set back, Then no yes is asked, it is kept by the other order, and each one is journaled and printed', async () => {
      // Arrange
      const sut = invoke;
      await sut(...INIT);
      await sut('policy', 'keep-awake=never');
      await sut('policy', 'push=never');
      const kept = recordOf('toy')?.keepAwake;
      const shown = print.mock.calls.flat().includes('keep-awake=never');
      print.mockClear();

      // Act
      await sut('policy', 'keep-awake=always');

      // Assert
      expect(kept).toBe('never');
      expect(shown).toBe(true);
      expect(recordOf('toy')?.keepAwake).toBe('always');
      expect(readJournal(journalFile())).toMatchObject([
        { kind: 'policy', keepAwake: 'never' },
        { kind: 'policy', keepAwake: 'never' },
        { kind: 'policy', keepAwake: 'always' },
      ]);
      expect(print.mock.calls.flat().slice(SIX_LINES.length)).toEqual([
        ...CAP_ENTRIES,
        'on-blocked=ask',
        'accept=ask',
        'cut-mode=continue',
        'stall-delay=5',
        'keep-awake=always',
        LIMIT,
        CAP_LIMIT,
        'applies from the next craftory start',
      ]);
    });

    it('Given keep-awake=never typed at init, When the project is registered, Then its record holds it', async () => {
      // Arrange
      const sut = invoke;

      // Act
      await sut(...INIT, '--policy', 'keep-awake=never');

      // Assert
      expect(recordOf('toy')?.keepAwake).toBe('never');
    });

    it('Given a terminal and a wider entry then keep-awake=off, When the policy is changed, Then it throws, asks nothing and nothing changes', async () => {
      // Arrange
      const sut = craftory;
      await invoke(...INIT);
      const before = readProjects(home);
      const { input, output, questions } = terminal('y');
      const order = invocation('policy', 'integrate=always', 'keep-awake=off');

      // Act / Assert
      await expect(sut({ ...order, input, output })).rejects.toThrow(
        new Error('not always or never: keep-awake=off'),
      );
      expect(questions).toEqual([]);
      expect(readProjects(home)).toEqual(before);
      expect(readdirSync(home)).not.toContain('journal');
    });

    it('Given a directory that is not registered, When its policy is changed, Then it throws and nothing is journaled', async () => {
      // Arrange
      const sut = invoke;
      await sut(...INIT, '--path', root);

      // Act / Assert
      await expect(sut('policy', 'push=never')).rejects.toThrow(
        `no project is registered at ${checkout}`,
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
      await sut(...INIT, '--backlog', 'TODO.md');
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
      await sut(...INIT);
      print.mockClear();

      // Act
      await sut('backlog', 'lint');

      // Assert
      expect(print).not.toHaveBeenCalled();
    });

    it('Given a backlog that a start fetched, When a newer one is linted, Then the ref of start stays where it was', async () => {
      // Arrange
      const sut = invoke;
      await sut(...INIT);
      fetchDefaultBranch(checkout);
      const before = readFromDefaultBranch(checkout, 'BACKLOG.md');
      publish(author, 'BACKLOG.md', '- [ ] **F-1** One\n');

      // Act
      await sut('backlog', 'lint');

      // Assert
      expect(readFromDefaultBranch(checkout, 'BACKLOG.md')).toBe(before);
    });
  });

  describe('status', () => {
    it('Given a registered project, When its status is asked, Then the view is printed line by line and nothing is journaled', async () => {
      // Arrange
      const sut = invoke;
      publish(author, 'BACKLOG.md', '- [ ] **T-001** Item\n');
      await sut(...INIT);
      print.mockClear();

      // Act
      await sut('status');

      // Assert
      expect(print.mock.calls).toEqual([
        ['toy is waiting: not accepted yet: T-001'],
        ['  ends with: craftory accept or park <item>'],
        ['proposed: T-001'],
        ['  ends with: craftory accept or park <item>'],
        ['done 0, open 0, skipped 0, proposed 1'],
      ]);
      expect(readdirSync(home)).not.toContain('journal');
    });

    it('Given a directory that is not registered, When the status is asked, Then it throws', async () => {
      // Arrange
      const sut = invoke;

      // Act / Assert
      await expect(sut('status')).rejects.toThrow(
        `no project is registered at ${checkout}`,
      );
    });
  });

  describe('cuts', () => {
    it('Given a finished item and one of another project, When the cuts are asked, Then those of the project are printed line by line and nothing is journaled', async () => {
      // Arrange
      const sut = invoke;
      await sut(...INIT);
      const cuts = {
        kind: 'cuts',
        size: 'S',
        runs: [{ mode: 'continue', windows: [null] }],
        sessions: 1,
        tokens: 100,
        subAgents: 30,
        workMs: 360_000,
        waitMs: 0,
      } as const;
      const journal = join(home, 'journal');
      appendEvent(journal, { ...cuts, path: checkout, item: 'T-001' });
      appendEvent(journal, { ...cuts, path: '/work/other', item: 'T-002' });
      const before = readFileSync(journal, 'utf8');
      print.mockClear();

      // Act
      await sut('cuts');

      // Assert
      expect(print.mock.calls).toEqual([
        ['size S'],
        ['  continue: median 100 tokens, items with known tokens: 1'],
        ['    T-001: 100 tokens, main thread 70, sub-agents 30'],
        [
          '      sessions: 1, work time: 6 min, waiting for the owner: less than 1 min',
        ],
      ]);
      expect(readFileSync(journal, 'utf8')).toBe(before);
    });

    it('Given a project with no journal yet, When the cuts are asked, Then there is no item to compare and no journal is made', async () => {
      // Arrange
      const sut = invoke;
      await sut(...INIT);
      print.mockClear();

      // Act
      await sut('cuts');

      // Assert
      expect(print.mock.calls).toEqual([['no finished item to compare']]);
      expect(readdirSync(home)).not.toContain('journal');
    });

    it('Given a directory that is not registered, When the cuts are asked, Then it throws', async () => {
      // Arrange
      const sut = invoke;

      // Act / Assert
      await expect(sut('cuts')).rejects.toThrow(
        `no project is registered at ${checkout}`,
      );
    });
  });

  describe('preflight', () => {
    const answers = (): Answers => {
      const craft = join(root, 'craft');
      mkdirSync(join(craft, 'scripts'), { recursive: true });
      writeFileSync(join(craft, 'scripts/driver-state.sh'), '');
      const entry = {
        id: 'craft@scolladon',
        enabled: true,
        installPath: craft,
      };
      return {
        'workspace-trust': { text: '{"trusted":true}' },
        plugin: { text: JSON.stringify([entry]) },
        '--settings': { text: '{"authMethod":"claude.ai"}' },
      };
    };

    const claudeOn = (mode: string, version?: string): string =>
      answerBefore(
        stubClaude(root, mode, FULL_ID, undefined, version),
        root,
        answers(),
      );

    const ready = (mode = 'faithful', version?: string): Invocation => ({
      ...invocation('preflight'),
      claude: claudeOn(mode, version),
    });

    const preflight = (): Promise<void> => craftory(ready());

    const contents = () =>
      readdirSync(home, { recursive: true, encoding: 'utf8' })
        .map((name) => join(home, name))
        .filter((file) => statSync(file).isFile())
        .map((file) => [file, readFileSync(file, 'utf8')]);

    const writeManifest = (...lines: readonly string[]): void => {
      mkdirSync(join(checkout, '.claude'));
      writeFileSync(join(checkout, '.claude/workflow.md'), lines.join('\n'));
    };

    it('Given a refused push and a manifest with no backlog key, When preflight runs, Then each problem, its fix and the lines to add are printed and it throws the count', async () => {
      // Arrange
      const sut = preflight;
      writeManifest('---', 'phases:', '---');
      await invoke(...INIT);
      await invoke('policy', 'push=never');
      print.mockClear();

      // Act / Assert
      await expect(sut()).rejects.toThrow(
        new Error('preflight: failed checks: 2'),
      );
      expect(print.mock.calls).toEqual([
        ['the manifest .claude/workflow.md has no backlog: key'],
        ['  fix: add these lines under its first --- line, then commit it'],
        ['backlog:'],
        ['  source: file'],
        ['  ref: BACKLOG.md'],
        ['craftory needs push approved, or no pull request can exist'],
        ['  fix: craftory policy push=always, and answer yes at a terminal'],
      ]);
    });

    it('Given a sound project, When preflight runs, Then nothing is printed and only the result of the CLI check is written in the home', async () => {
      // Arrange
      const sut = preflight;
      writeManifest(...DECLARATION.slice(1));
      await invoke(...INIT);
      rmSync(join(home, 'cli-check.json'));
      const before = contents();
      print.mockClear();

      // Act
      await sut();

      // Assert
      expect(print).not.toHaveBeenCalled();
      expect(contents().sort()).toEqual(
        [
          ...before,
          [join(home, 'cli-check.json'), '{"version":"2.1.358"}'],
        ].sort(),
      );
    });

    it('Given a CLI version that is not a tested one and a sound project, When preflight runs, Then one line says so', async () => {
      // Arrange
      const sut = craftory;
      writeManifest(...DECLARATION.slice(1));
      await invoke(...INIT);
      print.mockClear();

      // Act
      await sut(ready('faithful', '2.1.357'));

      // Assert
      expect(print.mock.calls).toEqual([
        [
          'claude 2.1.357 is not a version craftory was tested on: 2.1.356, 2.1.358',
        ],
      ]);
    });

    it('Given a kept pass, a refused push and a CLI that resumes a session as a copy, When preflight runs, Then the copy, with the note of claude, is one more row and the failure replaces the pass', async () => {
      // Arrange
      const sut = craftory;
      writeManifest(...DECLARATION.slice(1));
      await invoke(...INIT);
      await invoke('policy', 'push=never');
      keepCheck(home);
      print.mockClear();
      const problem =
        'the resume of a session started a copy of it, and claude said: note: could not check whether session aaaaaaa1 is running, so this started a copy as c0b1c0b1.';
      const fix =
        'look in ~/.claude/sessions for a .json file that does not parse and repair it: the one cause seen so far in this check';

      // Act / Assert
      await expect(sut(ready('copying'))).rejects.toThrow(
        new Error('preflight: failed checks: 2'),
      );
      expect(print.mock.calls).toEqual([
        ['craftory needs push approved, or no pull request can exist'],
        ['  fix: craftory policy push=always, and answer yes at a terminal'],
        [problem],
        [`  fix: ${fix}`],
      ]);
      expect(
        JSON.parse(readFileSync(join(home, 'cli-check.json'), 'utf8')),
      ).toEqual({ version: '2.1.358', failure: { problem, fix } });
    });

    it('Given a refused push, When preflight runs, Then its row is printed before the check session is launched', async () => {
      // Arrange
      const sut = preflight;
      writeManifest(...DECLARATION.slice(1));
      await invoke(...INIT);
      await invoke('policy', 'push=never');
      const record = join(root, 'calls');
      const isLaunched = () =>
        existsSync(record) && readFileSync(record, 'utf8').includes('--bg');
      const launchedAtRow: boolean[] = [];
      print.mockImplementation(() => {
        launchedAtRow.push(isLaunched());
      });

      // Act / Assert
      await expect(sut()).rejects.toThrow('preflight: failed checks: 1');
      expect(launchedAtRow).toEqual([false, false]);
      expect(isLaunched()).toBe(true);
    });

    it('Given Remote Control turned off in the home of the user, When preflight runs, Then its row names the file and its line is printed as it is', async () => {
      // Arrange
      const sut = preflight;
      writeManifest(...DECLARATION.slice(1));
      await invoke(...INIT);
      const file = join(root, '.claude/settings.json');
      mkdirSync(join(root, '.claude'));
      writeFileSync(file, '{"disableRemoteControl": true}');
      print.mockClear();

      // Act / Assert
      await expect(sut()).rejects.toThrow('preflight: failed checks: 1');
      expect(print.mock.calls).toEqual([
        [`Remote Control is turned off in ${file}`],
        ['  fix: remove this key from each file named'],
        ['"disableRemoteControl": true'],
      ]);
    });

    it('Given a refusal of gh that holds control characters, When preflight runs, Then the problem is printed on one line with none', async () => {
      // Arrange
      const sut = craftory;
      writeManifest(...DECLARATION.slice(1));
      await invoke(...INIT);
      print.mockClear();
      const order = { ...ready(), gh: refuseGh(root, 1, `${RAW}\nagain\n`) };

      // Act / Assert
      await expect(sut(order)).rejects.toThrow('preflight: failed checks: 1');
      expect(print.mock.calls).toEqual([
        [`gh cannot read the repository: ${SHOWN} again`],
        [
          '  fix: gh auth login, or git remote set-url origin <url> when the login is good',
        ],
      ]);
    });

    it('Given a plugin folder whose name holds control characters, When preflight runs, Then the fix is printed with none', async () => {
      // Arrange
      const sut = craftory;
      writeManifest(...DECLARATION.slice(1));
      await invoke(...INIT);
      print.mockClear();
      const entry = {
        id: 'craft@scolladon',
        enabled: true,
        installPath: root,
        readFromFolder: `/${RAW}`,
      };
      const sound = ready();
      const claude = answerBefore(stubClaude(root, 'faithful', FULL_ID), root, {
        ...answers(),
        plugin: { text: JSON.stringify([entry]) },
      });

      // Act / Assert
      await expect(sut({ ...sound, claude })).rejects.toThrow(
        'preflight: failed checks: 1',
      );
      expect(print.mock.calls.at(-1)).toEqual([
        `  fix: git -C '/${SHOWN}' pull`,
      ]);
    });

    it('Given a shell and a sound project, When the entry runs preflight, Then nothing is printed', () => {
      // Arrange
      const sut = runEntry;
      writeManifest(...DECLARATION.slice(1));
      sut(...INIT);
      claudeOn('faithful');
      stubGh(root);

      // Act
      const printed = sut('preflight');

      // Assert
      expect(printed).toBe('');
    });

    it('Given a directory that is not registered, When preflight runs, Then it throws', async () => {
      // Arrange
      const sut = preflight;

      // Act / Assert
      await expect(sut()).rejects.toThrow(
        `no project is registered at ${checkout}`,
      );
    });
  });

  it.each([
    {
      order: 'an accept in a project',
      setUp: () => invoke(...INIT, '--name', RAW),
      args: ['accept', 'T-001'],
      change: `accept T-001 in ${SHOWN}`,
    },
    {
      order: 'a wider policy of a project',
      setUp: () => invoke(...INIT, '--name', RAW),
      args: ['policy', 'external-send=always'],
      change: `approve external-send=always in ${SHOWN}`,
    },
    {
      order: 'an init that replaces a path',
      setUp: () => invoke(...INIT, '--name', 'toy', '--path', `/${RAW}`),
      args: [...INIT, ...AS_BEFORE],
      change: `replace toy at /${SHOWN}`,
    },
    {
      order: 'a fresh retry of a run',
      setUp: async () => {
        await invoke(...INIT, '--name', RAW);
        await expect(invokeOn('blocked')('start', 'T-001')).rejects.toThrow(
          'T-001 is blocked',
        );
      },
      args: ['retry', '--fresh', 'T-001'],
      change: `discard ${SHOWN}-T-001-1 and build T-001 again`,
    },
  ])(
    'Given $order whose name holds control characters, When the owner says no, Then the question and the refusal hold none',
    async ({ setUp, args, change }) => {
      // Arrange
      const sut = craftory;
      await setUp();
      const { input, output, questions } = terminal('n');

      // Act / Assert
      await expect(
        sut({ ...invocation(...args), input, output }),
      ).rejects.toThrow(
        new Error(`nothing changed: ${change} needs your yes at a terminal`),
      );
      expect(questions).toEqual([`${change}? [y/N] `]);
    },
  );

  const TWO_WIDE = ['integrate=always', 'external-send=always'];
  const INIT_TWO_WIDE = [
    ...INIT,
    ...[...TWO_WIDE, 'backlog-write=always'].flatMap((entry) => [
      '--policy',
      entry,
    ]),
  ];

  it.each([
    {
      order: 'an init',
      during: 'an approval it does not name is narrowed',
      args: INIT_TWO_WIDE,
      change: () => ({ policy: APPROVALS }),
    },
    {
      order: 'an init',
      during: 'its name is taken by another path',
      args: INIT_TWO_WIDE,
      change: () => ({ path: root }),
    },
    {
      order: 'a policy',
      during: 'an entry it does not name is narrowed',
      args: ['policy', ...TWO_WIDE],
      change: () => ({ policy: APPROVALS }),
    },
  ])(
    'Given $order that widens, When $during before the yes, Then it throws and the record of the other order stays',
    async ({ args, change }) => {
      // Arrange
      const sut = craftory;
      await invoke(...INIT, '--policy', 'integrate=always');
      const [record] = readProjects(home);
      if (record === undefined) throw new Error('no record');
      const changed = { ...record, ...change() };
      const { input, output, questions } = terminal('y');
      output.prependOnceListener('data', () => registerProject(home, changed));

      // Act / Assert
      await expect(
        sut({ ...invocation(...args), input, output }),
      ).rejects.toThrow(
        new Error(
          'nothing changed: the project changed before your yes, give the order again',
        ),
      );
      expect(questions).toEqual([
        'approve external-send=always in toy? [y/N] ',
      ]);
      expect(readProjects(home)).toEqual([changed]);
      expect(readdirSync(home)).not.toContain('journal');
    },
  );

  it.each([
    { entry: 'item-cap=5', args: ['policy', '--no-cap', 'item-cap=5'] },
    { entry: 'system-cap=5', args: ['policy', 'system-cap=5', '--no-cap'] },
    { entry: 'item-cap=20000000', args: [...INIT, '--no-cap'] },
  ])(
    'Given a registered path and a terminal, When craftory runs on $args, Then it throws, names $entry, asks nothing and nothing changes',
    async ({ entry, args }) => {
      // Arrange
      const sut = craftory;
      await invoke(...INIT);
      const before = readProjects(home);
      const { input, output, questions } = terminal('y');

      // Act / Assert
      await expect(
        sut({ ...invocation(...args), input, output }),
      ).rejects.toThrow(
        new Error(
          `--no-cap sets every cap to infinite: give the order without ${entry}`,
        ),
      );
      expect(questions).toEqual([]);
      expect(readProjects(home)).toEqual(before);
      expect(readdirSync(home)).not.toContain('journal');
    },
  );

  it.each([['start'], ['retry', 'T-001']])(
    'Given the command %s with --no-cap, When craftory runs, Then the option is refused',
    async (...args) => {
      // Arrange
      const sut = invoke;

      // Act / Assert
      await expect(sut(...args, '--no-cap')).rejects.toThrow(
        "Unknown option '--no-cap'",
      );
    },
  );

  it.each([
    [[]],
    [['begin', 'T-001']],
    [['start', 'toy', 'T-001']],
    [['start', '']],
    [['start', 'T-001 --policy integrate=always']],
    [['start', '/T-001']],
    [['accept']],
    [['accept', 'T-001', 'T-002']],
    [['accept', '.31']],
    [['accept', '31.']],
    [['accept', '31..12']],
    [['accept', '31.12 --policy integrate=always']],
    [['park']],
    [['park', 'T-001', 'T-002']],
    [['skip']],
    [['skip', 'T-001', 'T-002']],
    [['retry']],
    [['retry', '--fresh']],
    [['retry', 'T-001', 'the', 'key']],
    [['backlog']],
    [['backlog', 'show']],
    [['backlog', 'lint', 'extra']],
    [['preflight', 'extra']],
    [['status', 'T-001']],
    [['cuts', 'T-001']],
  ])(
    'Given the arguments %j, When craftory runs, Then it throws its usage',
    async (args) => {
      // Arrange
      const sut = invoke;

      // Act / Assert
      await expect(sut(...args)).rejects.toThrow(
        /^usage: craftory init [^\n]+\n {21}\[--engine <engine>\] \[--config <name>\] \[--channel <channel>\] \[--no-cap\]\n {21}\[--policy <action>=<verdict>\|item-cap=<tokens>\|infinite\|system-cap=<tokens>\|infinite\|\n {31}estimate-<size>=<tokens>\|estimate-approval=always\|never\|<tokens>\|\n {31}on-blocked=ask\|next\|accept=ask\|always\|cut-mode=continue\|compact\|split\|\n {31}cut-mode-<item>=continue\|compact\|split\|stall-delay=<minutes>\|\n {31}auto-compact-window=<tokens>\|keep-awake=always\|never\]\.\.\.\n {7}craftory start \[<item>\]\n {7}craftory accept <item>\n {7}craftory park <item>\n {7}craftory skip <item>\n {7}craftory retry \[--fresh\] \[--cap <tokens>\] <item> \[<message>\]\n {7}craftory pause \[--now\]\n {7}craftory policy \[--no-cap\] \[<action>=<verdict>\|item-cap=<tokens>\|infinite\|system-cap=<tokens>\|infinite\|\n {24}estimate-<size>=<tokens>\|estimate-approval=always\|never\|<tokens>\|\n {24}on-blocked=ask\|next\|accept=ask\|always\|cut-mode=continue\|compact\|split\|\n {24}cut-mode-<item>=continue\|compact\|split\|stall-delay=<minutes>\|\n {24}auto-compact-window=<tokens>\|keep-awake=always\|never\]\.\.\.\n {7}craftory backlog lint\n {7}craftory preflight\n {7}craftory status\n {7}craftory cuts$/,
      );
    },
  );

  it('Given a shell, When the entry initialises a project then starts an item, Then the run is journaled to its end', () => {
    // Arrange
    const sut = runEntry;
    stubCaffeinate(root);
    stubClaude(root, 'finished', FULL_ID);
    stubGh(root, MERGED);

    // Act
    const printed = sut(...INIT);
    sut('start', 'T-001');

    // Assert
    expect(printed).toBe(`${[LIMIT, CAP_LIMIT, ...DECLARATION].join('\n')}\n`);
    expect(readJournal(join(home, 'journal')).map(({ kind }) => kind)).toEqual([
      'start',
      'backlog',
      'launch',
      'session',
      'status',
      'done',
      'stop',
      'settled',
      'run',
      'cuts',
      'state',
    ]);
  });

  it('Given a directory that is not registered, When the entry starts an item, Then the command exits 1 and its refusal alone is on the standard error', () => {
    // Arrange
    const sut = runEntry;

    // Act / Assert
    expect(() => sut('start', 'T-001')).toThrow(
      expect.objectContaining({
        status: 1,
        stderr: `no project is registered at ${checkout}\n`,
      }),
    );
  });

  it('Given a shell, When the entry runs with no command, Then the command exits 1 and the usage alone is on the standard error', () => {
    // Arrange
    const sut = runEntry;

    // Act / Assert
    expect(() => sut()).toThrow(
      expect.objectContaining({
        status: 1,
        stderr: expect.stringMatching(
          /^usage: craftory init [\s\S]*\n {7}craftory cuts\n$/,
        ),
      }),
    );
  });

  it('Given a command that refuses, When craftory runs in a shell, Then its refusal alone is written on the standard error and the exit code is 1', async () => {
    // Arrange
    const sut = craftoryIn;
    const shell = { stderr: new PassThrough(), exitCode: undefined };

    // Act
    await sut(shell, invocation('start', 'T-001'));

    // Assert
    expect(String(shell.stderr.read())).toBe(
      `no project is registered at ${checkout}\n`,
    );
    expect(shell.exitCode).toBe(1);
  });

  it('Given a command that succeeds, When craftory runs in a shell, Then nothing is written on the standard error and no exit code is set', async () => {
    // Arrange
    const sut = craftoryIn;
    const shell = { stderr: new PassThrough(), exitCode: undefined };

    // Act
    await sut(shell, invocation(...INIT));

    // Assert
    expect(shell.stderr.read()).toBeNull();
    expect(shell.exitCode).toBeUndefined();
  });

  it('Given a shell with no terminal, When the entry accepts an item, Then the command exits 1 and says why', () => {
    // Arrange
    const sut = runEntry;
    sut(...INIT);

    // Act / Assert
    expect(() => sut('accept', 'T-001')).toThrow(
      expect.objectContaining({
        status: 1,
        stderr: expect.stringContaining(
          'nothing changed: accept T-001 in toy needs your yes at a terminal',
        ),
      }),
    );
  });
});

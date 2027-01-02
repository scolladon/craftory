import {
  appendFileSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  realpathSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  type Cli,
  checkCli,
  lastCheck,
  untestedWarning,
  versionOf,
} from '../src/cli-check.ts';
import { start } from '../src/start.ts';
import { answerClaude, calls, keepCheck, stubClaude } from './claude.ts';
import { endProcess, startProcess } from './process.ts';
import {
  nextPolls,
  openScene,
  PULL_REQUEST,
  type Scene,
  sessionIdOf,
  toEnd,
} from './scene.ts';
import { endTurn, writeStatus } from './session.ts';

const FULL_ID = '92888960-5d0c-4b7e-9f43-0c7a3f1f5b11';
// The ids that the stub gives to its first session.
const SHORT_ID = 'aaaaaaa1';
const SESSION_ID = `${SHORT_ID}${FULL_ID.slice(8)}`;
const COPY_ID = 'c0b1c0b1';
const VERSION = '2.1.358';
const INSTALL =
  'install a tested version: claude install 2.1.358, or npm install -g @anthropic-ai/claude-code@2.1.358 when npm installed it; DISABLE_AUTOUPDATER=1 in the env of ~/.claude/settings.json keeps it';
const NO_HOOK = {
  problem: 'no hook ran in a background session',
  fix: `remove allowManagedHooksOnly and disableAllHooks from the managed settings of this machine, or ${INSTALL}`,
};
const NO_ENV = {
  problem: 'the env of the inline settings does not reach a session',
  fix: INSTALL,
};
const LOST = {
  problem: 'the settings of a session do not survive its resume',
  fix: INSTALL,
};
const REPAIR =
  'look in ~/.claude/sessions for a .json file that does not parse and repair it: the one cause seen so far in this check';
const COPIED = {
  problem: `the resume of a session started a copy of it, and claude said: note: could not check whether session ${SHORT_ID} is running, so this started a copy as ${COPY_ID}.`,
  fix: REPAIR,
};
const UNLISTED =
  'claude agents does not show the name, sessionId and pid of a session';

const NUMBERS = ['2.1.358', '1.0.0', '10.20.30', '2.1', ''];
const GLUED = ['', '', '-', '-beta.1', '+build.7', '.4', 'x', '\u00e9'];
const TAILS = ['', '\n', ' (Claude Code)\n', '\t2.1.358', '\n2.1.358\n'];
const PREFIXES = ['', '', '', 'v', ' ', 'claude '];
const STATUSES = [0, 0, 0, 1];
const SEED = 20_261_227;
const DRAWS = 100;

// The same draws on each run: a failure can be read again.
const drawFrom = (seed: number) => {
  let state = seed;
  return <Value>(values: readonly Value[]): Value => {
    state = (state * 48_271) % 2_147_483_647;
    return values[state % values.length] as Value;
  };
};

// Written with no pattern of src: three numbers and nothing else.
const isPlainVersion = (word: string): boolean => {
  const parts = word.split('.');
  return parts.length === 3 && parts.every((part) => /^[0-9]+$/.test(part));
};

// Forty looks at the listing are forty processes: a shell answers them faster than the stub.
const answerListing = (root: string, claude: string, text: string): void => {
  const answer = join(root, 'listing');
  writeFileSync(answer, text);
  const stub = readFileSync(claude, 'utf8');
  writeFileSync(
    claude,
    stub.replace(
      'exec',
      () => `[ "$1" = agents ] && cat '${answer}' && exit 0\nexec`,
    ),
  );
};

describe('the check of a CLI', () => {
  let root: string;
  let home: string;
  let path: string;

  const cliOn = (mode: string, pid?: number): Cli => ({
    claude: stubClaude(root, mode, FULL_ID, pid),
    home,
    project: {
      name: 'toy',
      path,
      backlog: 'BACKLOG.md',
      engine: 'craft',
      channel: 'remote-control',
      policy: {},
    },
  });
  const listing = (text: string): Cli => {
    const cli = cliOn('faithful');
    answerListing(root, cli.claude, text);
    return cli;
  };
  const commands = () =>
    calls(root)
      .map(({ args }) => args)
      .filter(([command]) => command !== 'agents');
  const stops = () =>
    commands()
      .filter(([command]) => command === 'stop')
      .map(([, id]) => id);

  beforeEach(() => {
    root = realpathSync(mkdtempSync(join(tmpdir(), 'craftory-test-')));
    home = join(root, 'home');
    path = join(root, 'toy');
    mkdirSync(home);
    mkdirSync(path);
    vi.useFakeTimers({ toFake: ['Date', 'setTimeout'] });
  });

  afterEach(() => {
    vi.useRealTimers();
    rmSync(root, { recursive: true, force: true });
  });

  it.each(['faithful', 'late'])(
    'Given a sound CLI in mode %s, When it is checked, Then one session with no prompt is launched, stopped, resumed with no message and stopped, and the pass is kept',
    async (mode) => {
      // Arrange
      const sut = checkCli;

      // Act
      const end = await toEnd(sut(cliOn(mode)));

      // Assert
      expect(end).toBe('ended');
      expect(lastCheck(home)).toEqual({ version: VERSION });
      expect(commands()).toEqual([
        [
          '--bg',
          '--name',
          'toy-check',
          '--remote-control',
          '--settings',
          expect.any(String),
        ],
        ['stop', SHORT_ID],
        ['--bg', '--resume', SESSION_ID],
        ['stop', SHORT_ID],
      ]);
      expect(
        calls(root).every(
          ({ args, cwd }) => args[0] === 'agents' || cwd === path,
        ),
      ).toBe(true);
      expect(existsSync(join(home, 'journal'))).toBe(false);
    },
  );

  it('Given an untrusted checkout, When the CLI is checked, Then the failure holds the text of claude and no session is stopped', async () => {
    // Arrange
    const sut = checkCli;
    const cli = cliOn('untrusted');

    // Act
    const end = await toEnd(sut(cli));

    // Assert
    const command = [cli.claude, ...(commands()[0] ?? [])].join(' ');
    expect(end).toBe('ended');
    expect(lastCheck(home)).toEqual({
      version: VERSION,
      failure: {
        problem: `claude starts no background session: Command failed: ${command} Workspace not trusted. Run \`claude\` in ${path} once and accept the trust prompt, then retry.`,
        fix: `do what this text says, or ${INSTALL}`,
      },
    });
    expect(stops()).toEqual([]);
  });

  it.each([
    { fault: 'nothing', text: '', shown: 'none' },
    { fault: 'no entry of the session', text: '[]', shown: 'none' },
    ...['name', 'sessionId', 'pid'].map((field) => {
      const entry = { id: SHORT_ID, name: 'n', sessionId: SESSION_ID, pid: 1 };
      const shown = JSON.stringify({ ...entry, [field]: undefined });
      return { fault: `no ${field}`, text: `[${shown}]`, shown };
    }),
  ])(
    'Given a listing that shows $fault, When the CLI is checked, Then it is looked at for ten seconds, the failure shows what was listed and the session is stopped',
    async ({ text, shown }) => {
      // Arrange
      const sut = checkCli;
      const started = sut(listing(text));

      // Act
      await vi.advanceTimersByTimeAsync(9749);
      const before = lastCheck(home);
      await vi.advanceTimersByTimeAsync(1);
      await started;

      // Assert
      expect(before).toBeUndefined();
      expect(lastCheck(home)).toEqual({
        version: VERSION,
        failure: { problem: `${UNLISTED}: ${shown}`, fix: INSTALL },
      });
      expect(stops()).toEqual([SHORT_ID]);
    },
  );

  it.each([
    { mode: 'hookless', failure: NO_HOOK, stopped: [SHORT_ID] },
    { mode: 'envless', failure: NO_ENV, stopped: [SHORT_ID] },
    { mode: 'resumed-hookless', failure: LOST, stopped: [SHORT_ID, SHORT_ID] },
    { mode: 'resumed-envless', failure: LOST, stopped: [SHORT_ID, SHORT_ID] },
    { mode: 'copying', failure: COPIED, stopped: [SHORT_ID, COPY_ID] },
  ])(
    'Given a CLI in mode $mode, When it is checked, Then its failure is kept and each session that it started is stopped',
    async ({ mode, failure, stopped }) => {
      // Arrange
      const sut = checkCli;

      // Act
      const end = await toEnd(sut(cliOn(mode)));

      // Assert
      expect(end).toBe('ended');
      expect(lastCheck(home)).toEqual({ version: VERSION, failure });
      expect(stops()).toEqual(stopped);
    },
  );

  it.each([
    { version: '2.1.356', kept: '2.1.356', told: 'the repair', fix: REPAIR },
    { version: '2.1.358', kept: '2.1.358', told: 'the repair', fix: REPAIR },
    {
      version: '2.1.359',
      kept: '2.1.359',
      told: 'the repair or the install',
      fix: `${REPAIR}, or ${INSTALL}`,
    },
    {
      version: 'a CLI',
      kept: 'unknown',
      told: 'the repair or the install',
      fix: `${REPAIR}, or ${INSTALL}`,
    },
  ])(
    'Given a CLI of version $version whose resume answers another id and prints a note, When it is checked, Then the failure holds the note and its fix is $told',
    async ({ version, kept, fix }) => {
      // Arrange
      const sut = checkCli;
      const cli = cliOn('copying');
      stubClaude(root, 'copying', FULL_ID, undefined, version);

      // Act
      const end = await toEnd(sut(cli));

      // Assert
      expect(end).toBe('ended');
      expect(lastCheck(home)).toEqual({
        version: kept,
        failure: { ...COPIED, fix },
      });
    },
  );

  it('Given a resume that answers another id and prints nothing, When the CLI is checked, Then the failure says that claude said nothing and the copy is stopped', async () => {
    // Arrange
    const sut = checkCli;
    const cli = cliOn('faithful');
    const stub = readFileSync(cli.claude, 'utf8');
    const answer = `[ "$2" = --resume ] && echo 'backgrounded · ${COPY_ID} · resumed' && exit 0`;
    writeFileSync(
      cli.claude,
      stub.replace('exec', () => `${answer}\nexec`),
    );

    // Act
    const end = await toEnd(sut(cli));

    // Assert
    expect(end).toBe('ended');
    expect(lastCheck(home)?.failure).toEqual({
      problem:
        'the resume of a session started a copy of it, and claude said: nothing',
      fix: REPAIR,
    });
    expect(stops()).toEqual([SHORT_ID, COPY_ID]);
  });

  it('Given a resume that answers another id and prints two lines with an escape code, When the CLI is checked, Then the failure holds both lines on one line with no control character', async () => {
    // Arrange
    const sut = checkCli;
    const cli = cliOn('faithful');
    const stub = readFileSync(cli.claude, 'utf8');
    const note = `printf 'one\\n\\033[2Jtwo\\n' >&2`;
    const answer = `[ "$2" = --resume ] && ${note} && echo 'backgrounded · ${COPY_ID} · resumed' && exit 0`;
    writeFileSync(
      cli.claude,
      stub.replace('exec', () => `${answer}\nexec`),
    );

    // Act
    const end = await toEnd(sut(cli));

    // Assert
    expect(end).toBe('ended');
    expect(lastCheck(home)?.failure?.problem).toBe(
      'the resume of a session started a copy of it, and claude said: one [2Jtwo',
    );
  });

  it.each(['faithful', 'late'])(
    'Given a session in mode %s whose process lives on after its stop, When the CLI is checked, Then the resume waits for the exit',
    async (mode) => {
      // Arrange
      const sut = checkCli;
      const attached = startProcess();
      const resumes = () =>
        commands().filter(([, option]) => option === '--resume').length;

      // Act
      const started = sut(cliOn(mode, attached.pid));
      await nextPolls(5);
      const whileItLives = [stops().length, resumes()];
      await endProcess(attached);
      const end = await toEnd(started);

      // Assert
      expect(whileItLives).toEqual([1, 0]);
      expect(end).toBe('ended');
      expect(resumes()).toBe(1);
    },
  );

  it.each([
    { start: 'launch', mode: 'hookless' },
    { start: 'resume', mode: 'resumed-hookless' },
  ])(
    'Given a hook that runs 1.5 s after the $start of its session, When the CLI is checked, Then the check waits for it and passes',
    async ({ mode }) => {
      // Arrange
      const sut = checkCli;
      const runs = join(root, 'home-runs');

      // Act
      const started = sut(cliOn(mode));
      await vi.advanceTimersByTimeAsync(1500);
      const directory = join(runs, readdirSync(runs)[0] ?? '');
      appendFileSync(join(directory, 'seen'), `${directory}\n`);
      const end = await toEnd(started);

      // Assert
      expect(end).toBe('ended');
      expect(lastCheck(home)).toEqual({ version: VERSION });
    },
  );

  it('Given a CLI that updates itself during its check, When the check has passed, Then the pass is kept for the version before the update', async () => {
    // Arrange
    const sut = checkCli;

    // Act
    const started = sut(cliOn('late'));
    stubClaude(root, 'late', FULL_ID, undefined, '2.1.359');
    await toEnd(started);

    // Assert
    expect(lastCheck(home)).toEqual({ version: VERSION });
  });

  it('Given a listing that is not JSON, When the CLI is checked, Then the look throws and the session is stopped', async () => {
    // Arrange
    const sut = checkCli;

    // Act
    await toEnd(sut(listing('oops')));

    // Assert
    expect(lastCheck(home)?.failure?.problem).toContain(
      'the check of the CLI ended with an error: ',
    );
    expect(stops()).toEqual([SHORT_ID]);
  });

  it('Given a kept failure, When a sound CLI is checked, Then the pass replaces it and each check has its own directory', async () => {
    // Arrange
    const sut = checkCli;
    await toEnd(sut(cliOn('hookless')));

    // Act
    await toEnd(sut(cliOn('faithful')));

    // Assert
    expect(lastCheck(home)).toEqual({ version: VERSION });
    expect(readdirSync(join(root, 'home-runs'))).toHaveLength(2);
  });

  it.each([
    {
      fault: 'a resume that fails',
      when: '[ "$2" = --resume ] && exit 1',
      told: (claude: string) =>
        `Command failed: ${claude} --bg --resume ${SESSION_ID}`,
    },
    {
      fault: 'a resume that answers no short id',
      when: '[ "$2" = --resume ] && exit 0',
      told: () => 'no short id in the launch output:',
    },
    {
      fault: 'a stop that fails',
      when: '[ "$1" = stop ] && exit 1',
      told: (claude: string) => `Command failed: ${claude} stop ${SHORT_ID}`,
    },
  ])(
    'Given a kept pass and $fault, When the CLI is checked, Then a failure that holds the error replaces the pass',
    async ({ when, told }) => {
      // Arrange
      const sut = checkCli;
      const cli = cliOn('faithful');
      const stub = readFileSync(cli.claude, 'utf8');
      writeFileSync(
        cli.claude,
        stub.replace('exec', () => `${when}\nexec`),
      );
      keepCheck(home);

      // Act
      const end = await toEnd(sut(cli));

      // Assert
      expect(end).toBe('ended');
      expect(lastCheck(home)).toEqual({
        version: VERSION,
        failure: {
          problem: `the check of the CLI ended with an error: ${told(cli.claude)}`,
          fix: `do what this text says, or ${INSTALL}`,
        },
      });
    },
  );

  it('Given a home with no kept result, When the last check is read, Then there is none', () => {
    // Arrange
    const sut = lastCheck;

    // Act
    const result = sut(home);

    // Assert
    expect(result).toBeUndefined();
  });

  it.each([
    { version: '2.1.356', warning: undefined },
    { version: '2.1.358', warning: undefined },
    {
      version: '2.1.357',
      warning:
        'claude 2.1.357 is not a version craftory was tested on: 2.1.356, 2.1.358',
    },
    {
      version: 'a CLI',
      warning:
        'claude unknown is not a version craftory was tested on: 2.1.356, 2.1.358',
    },
  ])(
    'Given a CLI that answers the version $version, When it is compared with the tested ones, Then the warning is $warning',
    ({ version, warning }) => {
      // Arrange
      const sut = untestedWarning;
      const claude = stubClaude(root, 'faithful', FULL_ID, undefined, version);

      // Act
      const result = sut(claude);

      // Assert
      expect(result).toBe(warning);
    },
  );

  it.each([
    { text: '2.1.358 (Claude Code)\n', status: 0, version: '2.1.358' },
    { text: '2.1.358', status: 0, version: '2.1.358' },
    { text: '2.1.358-beta.1 (Claude Code)\n', status: 0, version: 'unknown' },
    { text: '2.1.358+build.7\n', status: 0, version: 'unknown' },
    { text: '2.1.358.4\n', status: 0, version: 'unknown' },
    { text: '1.0.0-', status: 0, version: 'unknown' },
    { text: '2.1.358 (Claude Code)\n', status: 1, version: 'unknown' },
  ])(
    'Given a claude --version that prints $text and exits $status, When its version is read, Then it is $version',
    ({ text, status, version }) => {
      // Arrange
      const sut = versionOf;
      const claude = answerClaude(root, { '--version': { text, status } });

      // Act
      const result = sut(claude);

      // Assert
      expect(result).toBe(version);
    },
  );

  it('Given drawn outputs and exit codes of claude --version, When each version is read, Then it is the whole first word of a success, else unknown', () => {
    // Arrange
    const sut = versionOf;
    const draw = drawFrom(SEED);
    const outputs = Array.from({ length: DRAWS }, () => ({
      text: [PREFIXES, NUMBERS, GLUED, TAILS].map(draw).join(''),
      status: draw(STATUSES),
    }));
    const expected = outputs.map(({ text, status }) => {
      const [word = ''] = text.split(/\s/);
      const isRead = status === 0 && isPlainVersion(word);
      return { text, status, version: isRead ? word : 'unknown' };
    });

    // Act
    const result = outputs.map(({ text, status }) => {
      const claude = answerClaude(root, { '--version': { text, status } });
      return { text, status, version: sut(claude) };
    });

    // Assert
    expect(result).toEqual(expected);
    expect(
      new Set(expected.map(({ version }) => version)).size,
    ).toBeGreaterThan(2);
  });

  it('Given a missing claude, When its version is read, Then it is unknown', () => {
    // Arrange
    const sut = versionOf;

    // Act
    const version = sut(join(root, 'missing'));

    // Assert
    expect(version).toBe('unknown');
  });
});

describe('a start that checks its CLI', () => {
  const NEXT_VERSION = '2.1.359';
  const UNTESTED =
    'claude 2.1.359 is not a version craftory was tested on: 2.1.356, 2.1.358';
  let scene: Scene;

  afterEach(() => {
    scene.close();
  });

  const openUnchecked = (mode: string): void => {
    scene = openScene(mode);
    rmSync(join(scene.home, 'cli-check.json'));
  };
  const checks = () =>
    calls(scene.root).filter(({ args }) => args[2] === 'toy-check').length;
  const launches = () =>
    ['T-001', 'T-002', 'T-003'].map((item) => scene.launchesOf(item).length);
  const warnings = () => scene.printed().filter((line) => line === UNTESTED);

  it.each([
    {
      fault: 'launches no session',
      mode: 'untrusted',
      problem: 'claude starts no background session: Command failed: ',
      fix: `do what this text says, or ${INSTALL}`,
    },
    {
      fault: 'lists no session',
      mode: 'faithful',
      listed: '[]',
      problem: `${UNLISTED}: none`,
      fix: INSTALL,
    },
    { fault: 'runs no hook', mode: 'hookless', ...NO_HOOK },
    { fault: 'gives no env to a hook', mode: 'envless', ...NO_ENV },
    { fault: 'resumes a session as a copy', mode: 'copying', ...COPIED },
  ])(
    'Given a CLI that $fault, When start is called, Then it throws the problem, tells the project as halted with the fix and launches no item',
    async ({ mode, listed, problem, fix }) => {
      // Arrange
      const sut = start;
      openUnchecked(mode);
      if (listed) answerListing(scene.root, scene.run.claude, listed);

      // Act
      const end = await toEnd(sut(scene.run));

      // Assert
      const failure = lastCheck(scene.home)?.failure;
      const reason = `claude 2.1.358: ${failure?.problem}`;
      expect(failure?.problem).toContain(problem);
      expect(end).toBe(`toy is halted: ${reason}`);
      expect(scene.kinds().slice(3)).toEqual(['start', 'backlog', 'state']);
      expect(scene.journal().at(-1)).toMatchObject({
        state: 'halted',
        reason,
        endedBy: fix,
      });
      expect(scene.printed()).toEqual([
        `toy is halted: ${reason}\n  ends with: ${fix}`,
      ]);
      expect(launches()).toEqual([0, 0, 0]);
    },
  );

  it('Given a sound CLI whose version is not a tested one, When start builds three items, Then it is checked once, and a warning comes before each launch', async () => {
    // Arrange
    const sut = start;
    openUnchecked('faithful');
    scene.answerAs('faithful', NEXT_VERSION);

    // Act
    const end = await toEnd(sut(scene.run));

    // Assert
    expect(end).toBe('ended');
    expect(launches()).toEqual([1, 1, 1]);
    expect(checks()).toBe(1);
    expect(warnings()).toHaveLength(3);
  });

  it('Given a sound CLI whose version is a tested one, When start is called twice, Then the second start checks nothing and no warning is printed', async () => {
    // Arrange
    const sut = start;
    openUnchecked('faithful');
    await toEnd(sut(scene.run));

    // Act
    const end = await toEnd(sut({ ...scene.run, item: 'T-001' }));

    // Assert
    expect(end).toBe('ended');
    expect(launches()).toEqual([2, 1, 1]);
    expect(checks()).toBe(1);
    expect(scene.printed()).not.toContainEqual(
      expect.stringContaining('is not a version'),
    );
  });

  it('Given a CLI whose version cannot be read and a pass kept for such a CLI, When start builds three items, Then the CLI is checked again before each launch', async () => {
    // Arrange
    const sut = start;
    scene = openScene('faithful');
    writeFileSync(
      join(scene.home, 'cli-check.json'),
      JSON.stringify({ version: 'unknown' }),
    );
    scene.answerAs('faithful', 'a CLI');

    // Act
    const end = await toEnd(sut(scene.run));

    // Assert
    expect(end).toBe('ended');
    expect(launches()).toEqual([1, 1, 1]);
    expect(checks()).toBe(3);
  });

  it('Given a start refused by a failed check, When the CLI is sound at the next start, Then it is checked again and the items are built', async () => {
    // Arrange
    const sut = start;
    openUnchecked('hookless');
    const refused = await toEnd(sut(scene.run));
    scene.answerAs('faithful');

    // Act
    const end = await toEnd(sut(scene.run));

    // Assert
    expect(refused).toContain('toy is halted');
    expect(end).toBe('ended');
    expect(checks()).toBe(2);
    expect(launches()).toEqual([1, 1, 1]);
  });

  it('Given a CLI that updates itself while an item is built and runs no hook any more, When the item ends, Then it is done and the next item is not launched', async () => {
    // Arrange
    const sut = start;
    scene = openScene('working');
    const started = sut(scene.run);
    started.catch(() => undefined);
    await nextPolls(1);
    const launch = scene.launchesOf('T-001')[0] ?? [];
    scene.answerAs('hookless', NEXT_VERSION);

    // Act
    endTurn(launch, sessionIdOf(1));
    writeStatus(launch, `FINISHED ${PULL_REQUEST}\n`);
    const end = await toEnd(started);

    // Assert
    expect(end).toBe(
      'toy is halted: claude 2.1.359: no hook ran in a background session',
    );
    expect(scene.kinds()).toContain('done');
    expect(launches()).toEqual([1, 0, 0]);
  });

  it.each([
    {
      event: 'a newer start',
      kind: 'start' as const,
      end: 'a newer craftory start took over toy',
    },
    {
      event: 'a pause',
      kind: 'pause' as const,
      end: 'craftory pause came before the launch of T-001: craftory start goes on',
    },
  ])(
    'Given $event that comes during the check, When the check has passed, Then the item is not launched',
    async ({ kind, end }) => {
      // Arrange
      const sut = start;
      openUnchecked('faithful');
      scene.meanwhile('stop', { kind, path: scene.path, origin: 'cli' });

      // Act
      const result = await toEnd(sut(scene.run));

      // Assert
      expect(result).toBe(end);
      expect(launches()).toEqual([0, 0, 0]);
    },
  );
});

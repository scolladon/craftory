import {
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
import { calls, stubClaude } from './claude.ts';
import { endProcess, startProcess } from './process.ts';
import { nextPolls, toEnd } from './scene.ts';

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
const UNLISTED =
  'claude agents does not show the name, sessionId and pid of a session';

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
  // Forty looks at the listing are forty processes: a shell answers them faster than the stub.
  const listing = (text: string): Cli => {
    const cli = cliOn('faithful');
    const answer = join(root, 'listing');
    writeFileSync(answer, text);
    const stub = readFileSync(cli.claude, 'utf8');
    writeFileSync(
      cli.claude,
      stub.replace(
        'exec',
        () => `[ "$1" = agents ] && cat '${answer}' && exit 0\nexec`,
      ),
    );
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
        ['--bg', '--name', 'toy-check', '--settings', expect.any(String)],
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
    { mode: 'copying', failure: LOST, stopped: [SHORT_ID, COPY_ID] },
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

  it('Given a missing claude, When its version is read, Then it is unknown', () => {
    // Arrange
    const sut = versionOf;

    // Act
    const version = sut(join(root, 'missing'));

    // Assert
    expect(version).toBe('unknown');
  });
});

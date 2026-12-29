import {
  mkdirSync,
  mkdtempSync,
  readFileSync,
  realpathSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { failuresOf, type Preflight } from '../src/preflight.ts';
import type { Project } from '../src/registry.ts';
import { type Answers, answerClaude, calls } from './claude.ts';
import { ghCalls, refuseGh, stubGh } from './gh.ts';
import { git } from './git.ts';

const TRUST = 'workspace-trust';
const TRUSTED = '{"trusted":true,"directory":"/toy","root":"/toy"}\n';
const LOGIN = '--settings';
const SUBSCRIPTION = '{"loggedIn":true,"authMethod":"claude.ai"}\n';
const NO_KEY = '{"env":{"ANTHROPIC_API_KEY":""}}';
const LOGIN_CALL = [LOGIN, NO_KEY, 'auth', 'status'];
const LOGIN_FIX =
  'remove apiKeyHelper, ANTHROPIC_AUTH_TOKEN, CLAUDE_CODE_OAUTH_TOKEN and CLAUDE_CODE_USE_* from the shell, ~/.claude/settings.json, .claude/settings.json and .claude/settings.local.json, then claude auth login if another login is still named';
const SWITCHED_OFF = '{\n  "disableRemoteControl": true\n}\n';
const DRIVER_CONTRACT = 'scripts/driver-state.sh';
const CRAFT = 'craft@scolladon';
const MANIFEST = '.claude/workflow.md';
const KEY = ['backlog:', '  source: file', '  ref: BACKLOG.md'];
const SOUND_MANIFEST = ['---', ...KEY, '---', ''].join('\n');
const PROBLEM = `the manifest ${MANIFEST} has no backlog: key`;
const KEY_MISSING = {
  problem: PROBLEM,
  fix: 'add these lines under its first --- line, then commit it',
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

  const folder = (name: string): string => join(root, name);

  // A plugin named `sound` has the driver contract, any other has not.
  const plugin = (changed: object = {}): object => ({
    id: CRAFT,
    scope: 'user',
    enabled: true,
    installPath: folder('sound'),
    projectEnabled: false,
    ...changed,
  });

  const listing = (...plugins: readonly object[]): Answers => ({
    plugin: { text: JSON.stringify(plugins) },
    [LOGIN]: { text: SUBSCRIPTION },
  });

  const answers = (...plugins: readonly object[]): Answers => ({
    [TRUST]: { text: TRUSTED },
    ...listing(...plugins),
  });

  const asked = (changed: Partial<Preflight> = {}): Preflight => ({
    claude: answerClaude(root, answers(plugin())),
    gh: stubGh(root),
    node: '24.2.0',
    project: project(),
    userHome: folder('user'),
    ...changed,
  });

  const settingsFiles = () => ({
    owner: join(folder('user'), '.claude/settings.json'),
    repository: join(checkout, '.claude/settings.json'),
    local: join(checkout, '.claude/settings.local.json'),
  });

  const writeManifest = (text: string, manifest = MANIFEST): void =>
    writeFileSync(join(checkout, manifest), text);

  beforeEach(() => {
    vi.stubEnv('LC_ALL', 'C');
    root = realpathSync(mkdtempSync(join(tmpdir(), 'craftory-test-')));
    checkout = join(root, 'toy');
    mkdirSync(join(checkout, '.claude'), { recursive: true });
    git(checkout, 'init');
    git(checkout, 'remote', 'add', 'origin', 'https://example.test/toy.git');
    writeManifest(SOUND_MANIFEST);
    mkdirSync(join(folder('sound'), 'scripts'), { recursive: true });
    writeFileSync(join(folder('sound'), DRIVER_CONTRACT), '');
    mkdirSync(join(folder('user'), '.claude'), { recursive: true });
  });

  afterEach(() => {
    vi.unstubAllEnvs();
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

  it('Given a fault for each check, When the project is checked, Then each is given in the order of the checks', () => {
    // Arrange
    const sut = failuresOf;
    const untrusted = { [TRUST]: { text: '{"trusted":false}' } };
    git(checkout, 'remote', 'remove', 'origin');
    writeManifest('---\nphases:\n---\n');
    const sound = asked({
      node: '24.1.0',
      project: project({ engine: 'plain', policy: {} }),
    });
    const order = { ...sound, claude: answerClaude(root, untrusted) };
    writeFileSync(settingsFiles().local, SWITCHED_OFF);

    // Act
    const failures = sut(order);

    // Assert
    expect(failures.map(({ problem }) => problem)).toEqual([
      'Node 24.1.0 is not in ^22.18 || >=24.2',
      `Claude Code does not trust ${checkout}`,
      expect.stringContaining('git gives no remote origin'),
      'craftory cannot run the engine plain',
      PROBLEM,
      'craftory needs push and propose approved, or no pull request can exist',
      "claude does not say its login: error: unknown command '--settings'\n",
      `Remote Control is turned off in ${settingsFiles().local}`,
    ]);
  });

  it('Given a sound project, When it is checked, Then claude is asked in the checkout, no session starts and nothing is written there', () => {
    // Arrange
    const sut = failuresOf;
    git(checkout, 'add', '.');
    git(checkout, 'commit', '--message', 'fixture');

    // Act
    sut(asked());

    // Assert
    expect(calls(root)).toEqual([
      { args: [TRUST, '--json'], cwd: checkout },
      { args: ['plugin', 'list', '--json'], cwd: checkout },
      { args: LOGIN_CALL, cwd: checkout },
    ]);
    expect(git(checkout, 'status', '--porcelain', '--ignored')).toBe('');
  });

  describe('node', () => {
    it.each(['22.18.0', '22.22.3', '24.2.0', '25.0.0'])(
      'Given Node %s, When it is checked, Then there is no failure',
      (node) => {
        // Arrange
        const sut = failuresOf;

        // Act
        const failures = sut(asked({ node }));

        // Assert
        expect(failures).toEqual([]);
      },
    );

    it.each(['20.19.0', '22.17.1', '23.11.0', '24.1.0'])(
      'Given Node %s, When it is checked, Then the fix is a version of the range',
      (node) => {
        // Arrange
        const sut = failuresOf;

        // Act
        const failures = sut(asked({ node }));

        // Assert
        expect(failures).toEqual([
          {
            problem: `Node ${node} is not in ^22.18 || >=24.2`,
            fix: 'install Node 24.2 or later',
          },
        ]);
      },
    );
  });

  describe('engine', () => {
    const checkedWith = (...plugins: readonly object[]): Preflight => ({
      ...asked(),
      claude: answerClaude(root, answers(...plugins)),
    });

    it('Given a craft that is not installed beside another plugin, When the project is checked, Then the fix installs it', () => {
      // Arrange
      const sut = failuresOf;
      const other = plugin({ id: 'craftsman@elsewhere' });

      // Act
      const failures = sut(checkedWith(other));

      // Assert
      expect(failures).toEqual([
        {
          problem: 'the plugin craft is not installed',
          fix: 'claude plugin install craft@scolladon, after claude plugin marketplace add scolladon/craft if the marketplace is unknown',
        },
      ]);
    });

    it('Given a disabled craft beside an enabled plugin, When the project is checked, Then the fix enables it', () => {
      // Arrange
      const sut = failuresOf;
      const other = plugin({ id: 'other@scolladon' });

      // Act
      const failures = sut(checkedWith(other, plugin({ enabled: false })));

      // Assert
      expect(failures).toEqual([
        {
          problem: 'craft@scolladon is disabled in this project',
          fix: 'claude plugin enable craft@scolladon',
        },
      ]);
    });

    it('Given an installed craft with no driver contract, When the project is checked, Then the fix updates the plugin', () => {
      // Arrange
      const sut = failuresOf;
      const old = plugin({ installPath: folder('old') });

      // Act
      const failures = sut(checkedWith(old));

      // Assert
      expect(failures).toEqual([
        {
          problem: `craft@scolladon has no driver contract: ${folder('old')}/scripts/driver-state.sh is missing`,
          fix: 'claude plugin update craft@scolladon',
        },
      ]);
    });

    it('Given a craft read from a folder with no driver contract, When only its install path has one, Then the fix updates the folder', () => {
      // Arrange
      const sut = failuresOf;
      const old = plugin({ readFromFolder: folder('old') });

      // Act
      const failures = sut(checkedWith(old));

      // Assert
      expect(failures).toEqual([
        {
          problem: `craft@scolladon has no driver contract: ${folder('old')}/scripts/driver-state.sh is missing`,
          fix: `git -C '${folder('old')}' pull`,
        },
      ]);
    });

    it('Given a craft read from a folder with the driver contract, When its install path has none, Then there is no failure', () => {
      // Arrange
      const sut = failuresOf;
      const paths = {
        installPath: folder('old'),
        readFromFolder: folder('sound'),
      };

      // Act
      const failures = sut(checkedWith(plugin(paths)));

      // Assert
      expect(failures).toEqual([]);
    });

    it('Given a project with another engine, When it is checked, Then the fix is a new init and the plugins are not listed', () => {
      // Arrange
      const sut = failuresOf;

      // Act
      const failures = sut(asked({ project: project({ engine: 'plain' }) }));

      // Assert
      expect(failures).toEqual([
        {
          problem: 'craftory cannot run the engine plain',
          fix: 'craftory init --engine craft, with your other flags given again: it replaces the record',
        },
      ]);
      expect(calls(root).map(({ args }) => args)).toEqual([
        [TRUST, '--json'],
        LOGIN_CALL,
      ]);
    });

    const listedBy = (answered: Answers): Preflight => ({
      ...asked(),
      claude: answerClaude(root, {
        [TRUST]: { text: TRUSTED },
        [LOGIN]: { text: SUBSCRIPTION },
        ...answered,
      }),
      project: project({ policy: {} }),
    });

    it.each([
      {
        given: 'an unknown command',
        answered: {},
        text: "error: unknown command 'plugin'\n",
      },
      {
        given: 'a listing with a failed exit',
        answered: { plugin: { text: '[]', status: 1 } },
        text: '[]',
      },
      {
        given: 'a text that is not JSON',
        answered: { plugin: { text: 'none' } },
        text: 'none',
      },
      {
        given: 'a JSON that is no list',
        answered: { plugin: { text: '{}' } },
        text: '{}',
      },
    ])(
      'Given a claude that answers the plugin listing with $given, When the project is checked, Then its text is one failure among the others',
      ({ answered, text }) => {
        // Arrange
        const sut = failuresOf;

        // Act
        const failures = sut(listedBy(answered));

        // Assert
        expect(failures).toEqual([
          {
            problem: `claude cannot list its plugins: ${text}`,
            fix: 'claude update, then craftory preflight',
          },
          expect.objectContaining({
            problem:
              'craftory needs push and propose approved, or no pull request can exist',
          }),
        ]);
      },
    );

    it('Given no claude on the machine, When the project is checked, Then each failure of claude says to install it', () => {
      // Arrange
      const sut = failuresOf;
      const claude = join(root, 'nowhere');

      // Act
      const failures = sut({ ...asked(), claude });

      // Assert
      expect(failures.map(({ fix }) => fix)).toEqual([
        'install claude',
        'install claude',
        'install claude',
      ]);
    });

    it('Given a disabled craft of another marketplace before an enabled one, When the project is checked, Then there is no failure', () => {
      // Arrange
      const sut = failuresOf;
      const fork = plugin({ id: 'craft@fork', enabled: false });

      // Act
      const failures = sut(checkedWith(fork, plugin()));

      // Assert
      expect(failures).toEqual([]);
    });

    it('Given an old craft installed for another project before the one of the user, When the project is checked, Then there is no failure', () => {
      // Arrange
      const sut = failuresOf;
      const elsewhere = plugin({
        scope: 'project',
        projectPath: folder('other'),
        installPath: folder('old'),
      });

      // Act
      const failures = sut(checkedWith(elsewhere, plugin()));

      // Assert
      expect(failures).toEqual([]);
    });

    it('Given a craft installed for this project only, When it is disabled, Then the fix enables it', () => {
      // Arrange
      const sut = failuresOf;
      const own = { scope: 'project', projectPath: checkout, enabled: false };

      // Act
      const failures = sut(checkedWith(plugin(own)));

      // Assert
      expect(failures.map(({ fix }) => fix)).toEqual([
        'claude plugin enable craft@scolladon',
      ]);
    });
  });

  describe('trust', () => {
    const answeredBy = (trust: Answers): Preflight => ({
      ...asked(),
      claude: answerClaude(root, { ...listing(plugin()), ...trust }),
    });

    it('Given a directory that Claude Code does not trust, When it is checked, Then the fix is to run claude there once', () => {
      // Arrange
      const sut = failuresOf;
      const untrusted = { [TRUST]: { text: '{"trusted":false}' } };

      // Act
      const failures = sut(answeredBy(untrusted));

      // Assert
      expect(failures).toEqual([
        {
          problem: `Claude Code does not trust ${checkout}`,
          fix: `run \`claude\` in '${checkout}' once and accept the trust prompt`,
        },
      ]);
    });

    it.each([
      {
        given: 'an unknown command',
        answers: {},
        text: "error: unknown command 'workspace-trust'\n",
      },
      {
        given: 'a verdict with a failed exit',
        answers: { [TRUST]: { text: TRUSTED, status: 1 } },
        text: TRUSTED,
      },
      ...[
        { given: 'a text that is not JSON', text: 'trusted' },
        { given: 'no verdict', text: '{"directory":"/toy"}' },
        { given: 'a verdict that is a text', text: '{"trusted":"true"}' },
      ].map(({ given, text }) => ({
        given,
        answers: { [TRUST]: { text } },
        text,
      })),
    ])(
      'Given a claude that answers $given, When the trust is checked, Then the failure shows its text and does not say untrusted',
      ({ answers, text }) => {
        // Arrange
        const sut = failuresOf;

        // Act
        const failures = sut(answeredBy(answers));

        // Assert
        expect(failures).toEqual([
          {
            problem: `claude does not say whether it trusts ${checkout}: ${text}`,
            fix: 'claude update, then craftory preflight',
          },
        ]);
      },
    );
  });

  describe('login', () => {
    const answeredBy = (login: Answers): Preflight => ({
      ...asked(),
      claude: answerClaude(root, {
        [TRUST]: { text: TRUSTED },
        plugin: { text: JSON.stringify([plugin()]) },
        ...login,
      }),
    });

    it.each([
      { login: 'none', status: 1 },
      { login: 'oauth_token', status: 0 },
      { login: 'api_key', status: 0 },
      { login: 'api_key_helper', status: 0 },
      { login: 'third_party', status: 0 },
      { login: 'claude.ai', status: 1 },
    ])(
      'Given a claude that exits $status on the login $login, When the project is checked, Then the failure names that login alone',
      ({ login, status }) => {
        // Arrange
        const sut = failuresOf;
        const text = JSON.stringify(
          { email: 'owner@example.test', authMethod: login },
          undefined,
          2,
        );

        // Act
        const failures = sut(answeredBy({ [LOGIN]: { text, status } }));

        // Assert
        expect(failures).toEqual([
          {
            problem: `Remote Control needs the login claude.ai, and claude auth status says ${login}`,
            fix: LOGIN_FIX,
          },
        ]);
      },
    );

    it.each([
      {
        given: 'an unknown command',
        answers: {},
        text: "error: unknown command '--settings'\n",
      },
      {
        given: 'a JSON with no login',
        answers: { [LOGIN]: { text: '{"loggedIn":true}' } },
        text: '{"loggedIn":true}',
      },
    ])(
      'Given a claude that answers $given, When the login is checked, Then the failure shows its text',
      ({ answers, text }) => {
        // Arrange
        const sut = failuresOf;

        // Act
        const failures = sut(answeredBy(answers));

        // Assert
        expect(failures).toEqual([
          {
            problem: `claude does not say its login: ${text}`,
            fix: 'claude update, then craftory preflight',
          },
        ]);
      },
    );

    it('Given an exported API key, When the login is asked under settings that empty it, Then there is no failure', () => {
      // Arrange
      const sut = failuresOf;
      vi.stubEnv('ANTHROPIC_API_KEY', 'exported');
      const order = answeredBy({
        [LOGIN]: { text: '{"authMethod":"api_key"}' },
      });
      const emptied = `[ "$ANTHROPIC_API_KEY" = exported ] && [ "$2" = '${NO_KEY}' ] && echo '{"authMethod":"claude.ai"}' && exit 0`;
      const stub = readFileSync(order.claude, 'utf8');
      writeFileSync(
        order.claude,
        stub.replace('#!/bin/sh', () => `#!/bin/sh\n${emptied}`),
      );

      // Act
      const failures = sut(order);

      // Assert
      expect(failures).toEqual([]);
    });
  });

  describe('switch', () => {
    it.each([
      { files: ['owner'] },
      { files: ['repository'] },
      { files: ['local'] },
      { files: ['owner', 'local'] },
    ] as const)(
      'Given Remote Control turned off in the settings of $files, When the project is checked, Then one failure names each file and the line to remove',
      ({ files }) => {
        // Arrange
        const sut = failuresOf;
        const paths = files.map((file) => settingsFiles()[file]);
        for (const path of paths) writeFileSync(path, SWITCHED_OFF);

        // Act
        const failures = sut(asked());

        // Assert
        expect(failures).toEqual([
          {
            problem: `Remote Control is turned off in ${paths.join(' and ')}`,
            fix: 'remove this key from each file named',
            lines: ['"disableRemoteControl": true'],
          },
        ]);
      },
    );

    it.each([
      '{"disableRemoteControl":true}',
      '{"disableRemoteControl" : true}',
    ])(
      'Given a settings file that spaces the key as %s, When the project is checked, Then it is a failure',
      (text) => {
        // Arrange
        const sut = failuresOf;
        writeFileSync(settingsFiles().repository, text);

        // Act
        const failures = sut(asked());

        // Assert
        expect(failures).toHaveLength(1);
      },
    );

    it.each([
      '{"disableRemoteControl": false}',
      '{"remoteControlAtStartup": false, "disableAllHooks": true}',
    ])(
      'Given a settings file that holds %s, When the project is checked, Then there is no failure',
      (text) => {
        // Arrange
        const sut = failuresOf;
        writeFileSync(settingsFiles().repository, text);

        // Act
        const failures = sut(asked());

        // Assert
        expect(failures).toEqual([]);
      },
    );
  });

  describe('remote', () => {
    it('Given a remote and a login, When the project is checked, Then gh reads the repository of the checkout', () => {
      // Arrange
      const sut = failuresOf;

      // Act
      const failures = sut(asked());

      // Assert
      expect(failures).toEqual([]);
      expect(ghCalls(root)).toEqual([`${checkout} repo view --json url`]);
    });

    it('Given a remote of another name only, When the project is checked, Then the fix adds origin and gh is not called', () => {
      // Arrange
      const sut = failuresOf;
      git(checkout, 'remote', 'rename', 'origin', 'upstream');

      // Act
      const failures = sut(asked());

      // Assert
      expect(failures).toEqual([
        {
          problem:
            "git gives no remote origin: error: No such remote 'origin'\n",
          fix: 'git remote add origin <url>, after git init if this is not a repository',
        },
      ]);
      expect(() => ghCalls(root)).toThrow('ENOENT');
    });

    it.each([
      {
        given: 'no login',
        status: 4,
        text: 'To get started with GitHub CLI, please run: gh auth login\n',
      },
      { given: 'a bad token', status: 1, text: 'HTTP 401: Bad credentials\n' },
      {
        given: 'an unknown repository',
        status: 1,
        text: "GraphQL: Could not resolve to a Repository with the name 'toy'.\n",
      },
    ])(
      'Given a gh that exits $status on $given, When the project is checked, Then the failure shows that text before its fix',
      ({ status, text }) => {
        // Arrange
        const sut = failuresOf;
        const order = asked();
        const gh = refuseGh(root, status, text);

        // Act
        const failures = sut({ ...order, gh });

        // Assert
        expect(failures).toEqual([
          {
            problem: `gh cannot read the repository: ${text}`,
            fix: 'gh auth login, or git remote set-url origin <url> when the login is good',
          },
        ]);
      },
    );

    it('Given a directory that is no repository, When the project is checked, Then the failure shows the text of git', () => {
      // Arrange
      const sut = failuresOf;
      rmSync(join(checkout, '.git'), { recursive: true });

      // Act
      const [failure] = sut(asked());

      // Assert
      expect(failure?.problem).toContain('fatal: not a git repository');
    });

    it('Given no gh on the machine, When the project is checked, Then the fix installs it', () => {
      // Arrange
      const sut = failuresOf;
      const gh = join(root, 'nowhere');

      // Act
      const failures = sut({ ...asked(), gh });

      // Assert
      expect(failures).toEqual([
        {
          problem: `gh cannot read the repository: spawnSync ${gh} ENOENT`,
          fix: 'install gh',
        },
      ]);
    });

    it('Given no git on the machine, When the project is checked, Then the fix installs it', () => {
      // Arrange
      const sut = failuresOf;
      const order = asked();
      vi.stubEnv('PATH', folder('nowhere'));

      // Act
      const failures = sut(order);

      // Assert
      expect(failures).toContainEqual({
        problem: 'git gives no remote origin: spawnSync git ENOENT',
        fix: 'install git',
      });
    });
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
      { form: 'no closing fence', text: '---\nbacklog:' },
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
      { form: 'a longer first line', text: '----\nbacklog:\n---\n' },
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

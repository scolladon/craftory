import { spawnSync } from 'node:child_process';
import {
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { copyHooks } from '../src/hook-copy.ts';
import { readEvents } from '../src/recorder.ts';
import {
  probeSettings,
  type SessionSettings,
  sessionSettings,
} from '../src/session-settings.ts';
import { git } from './git.ts';
import { denialOf, shellCallIn } from './guard-answer.ts';

const ENTRY = join(import.meta.dirname, '..', 'record-event.ts');
const EVENTS: readonly string[] = [
  'InstructionsLoaded',
  'SessionStart',
  'UserPromptSubmit',
  'PreToolUse',
  'PermissionRequest',
  'Notification',
  'PostToolUse',
  'PostToolBatch',
  'Stop',
  'SubagentStop',
  'SessionEnd',
];
const APPROVALS = ['push=always', 'propose=never'];
const PUSH_REFUSED = ['push=never'];
const HOME = '/h';
const STATE_DIR = '/h-runs/run-a1';
const STATE_DIR_NAME = 'run-a1';
const DECOY_DIR = 'my';
const SESSION_START_LINE = 4;
const USER_PROMPT_SUBMIT_LINE = 5;
const MISSING_HOME = 'Error: the craftory home argument is missing';
const MANUAL_FIXTURE = join(
  import.meta.dirname,
  '..',
  'docs',
  'probes',
  'PB2',
  'events-manual.jsonl',
);

const CONTESTED_DIR = join(import.meta.dirname, '..', 'docs', 'probes', 'PB14');
const CONTESTED_FIXTURES = ['events-a.jsonl', 'events-b.jsonl'];
const CONTESTED_BRANCH = '-both-';
const CONTESTED_COUNT = 8;

const manualPayload = (line: number): unknown =>
  JSON.parse(readFileSync(MANUAL_FIXTURE, 'utf8').split('\n')[line - 1] ?? '')
    .payload;

const recorderCommand = (settings: SessionSettings): string =>
  settings.hooks.SessionStart?.[0]?.hooks[0]?.command ?? '';

const guardCommand = (settings: SessionSettings): string =>
  settings.hooks.PreToolUse?.[1]?.hooks[0]?.command ?? '';

// The pushes that a hook of the repository allowed while a guard denied them.
const contestedPushes = (): readonly unknown[] =>
  CONTESTED_FIXTURES.flatMap((file) =>
    readFileSync(join(CONTESTED_DIR, file), 'utf8')
      .split('\n')
      .filter((line) => line !== '')
      .map((line) => JSON.parse(line).payload)
      .filter(
        ({ hook_event_name, tool_input }) =>
          hook_event_name === 'PreToolUse' &&
          tool_input.command.includes(CONTESTED_BRANCH),
      ),
  );

// The hooks run from the copy alone: a file that is not in it fails them.
const copiedSettings = (
  home: string,
  stateDir: string,
  approvals: readonly string[],
): SessionSettings => {
  copyHooks(home, stateDir);
  return sessionSettings(home, stateDir, approvals, {});
};

// The env block of the repository's settings reaches the hooks too.
const envThatExits = (directory: string): Readonly<Record<string, string>> => {
  const module = join(directory, 'exits.cjs');
  writeFileSync(module, 'process.exit(0);');
  return { NODE_OPTIONS: `--require "${module}"` };
};

const runCommand = (
  command: string,
  input: string,
  env: Readonly<Record<string, string>>,
  cwd: string,
) =>
  spawnSync('sh', ['-c', command], {
    input,
    env: { ...env },
    cwd,
    encoding: 'utf8',
  });

describe('sessionSettings', () => {
  it('Given a home and a state directory, When the settings are built, Then they register the recorder with the home on each recorded event, and the guard after it before a tool', () => {
    // Arrange
    const sut = sessionSettings;

    // Act
    const result = sut(HOME, STATE_DIR, APPROVALS, {});

    // Assert
    const recorder = {
      hooks: [
        {
          type: 'command',
          command: `NODE_OPTIONS= '${process.execPath}' '/h/hooks/run-a1/record-event.ts' '/h'`,
          timeout: 10,
        },
      ],
    };
    const guard = {
      matcher: 'Bash|Write|Edit|NotebookEdit',
      hooks: [
        {
          type: 'command',
          command: `NODE_OPTIONS= '${process.execPath}' '/h/hooks/run-a1/guard-call.ts' '/h' 'push=always' 'propose=never'`,
          timeout: 10,
          onFailure: 'block',
        },
      ],
    };
    expect(result).toEqual({
      env: { CRAFT_DRIVER_STATE: STATE_DIR, ANTHROPIC_API_KEY: '' },
      disableAllHooks: false,
      hooks: {
        ...Object.fromEntries(EVENTS.map((event) => [event, [recorder]])),
        PreToolUse: [recorder, guard],
      },
    });
  });

  it.each([
    {
      name: 'a home with shell metacharacters',
      home: '/a;$b`c`',
      word: "'/a;$b`c`'",
      copied: '/a;$b`c`/hooks/run-a1',
    },
    {
      name: 'a home with a single quote',
      home: "/it's h",
      word: "'/it'\\''s h'",
      copied: "/it'\\''s h/hooks/run-a1",
    },
  ])(
    'Given $name, When the settings are built, Then both commands hold each word in single quotes',
    ({ home, word, copied }) => {
      // Arrange
      const sut = sessionSettings;

      // Act
      const result = sut(home, STATE_DIR, APPROVALS, {});

      // Assert
      expect(result.hooks.Stop?.[0]?.hooks[0]?.command).toBe(
        `NODE_OPTIONS= '${process.execPath}' '${copied}/record-event.ts' ${word}`,
      );
      expect(guardCommand(result)).toBe(
        `NODE_OPTIONS= '${process.execPath}' '${copied}/guard-call.ts' ${word} 'push=always' 'propose=never'`,
      );
    },
  );

  it("Given a home and a state directory, When the settings are built, Then they hold craftory's additions only", () => {
    // Arrange
    const sut = sessionSettings;

    // Act
    const result = sut(HOME, STATE_DIR, APPROVALS, {});

    // Assert
    expect(Object.keys(result).sort()).toEqual([
      'disableAllHooks',
      'env',
      'hooks',
    ]);
    expect(Object.keys(result.env)).toEqual([
      'CRAFT_DRIVER_STATE',
      'ANTHROPIC_API_KEY',
    ]);
    const commands = Object.values(result.hooks).flatMap((groups) =>
      groups.flatMap(({ hooks }) => hooks.map(({ command }) => command)),
    );
    expect(new Set(commands)).toEqual(
      new Set([recorderCommand(result), guardCommand(result)]),
    );
  });

  it('Given an auto-compact window, When the settings are built, Then they hold it beside the additions of craftory', () => {
    // Arrange
    const sut = sessionSettings;
    const window = { autoCompactWindow: 200_000 };

    // Act
    const result = sut(HOME, STATE_DIR, APPROVALS, window);

    // Assert
    expect(result.autoCompactWindow).toBe(200_000);
    expect(Object.keys(result).sort()).toEqual([
      'autoCompactWindow',
      'disableAllHooks',
      'env',
      'hooks',
    ]);
  });

  it('Given the settings, When the worktree events are looked up, Then neither is registered', () => {
    // Arrange
    const sut = sessionSettings;

    // Act
    const result = sut(HOME, STATE_DIR, APPROVALS, {});

    // Assert
    expect(Object.keys(result.hooks)).not.toContain('WorktreeCreate');
    expect(Object.keys(result.hooks)).not.toContain('WorktreeRemove');
  });
});

describe('the recorder command', () => {
  let root: string;

  beforeEach(() => {
    root = mkdtempSync(join(tmpdir(), 'craftory-test-'));
  });

  afterEach(() => {
    rmSync(root, { recursive: true, force: true });
  });

  it.each([
    { name: 'SessionStart', line: SESSION_START_LINE },
    { name: 'UserPromptSubmit', line: USER_PROMPT_SUBMIT_LINE },
  ])(
    'Given the $name payload on stdin, When the recorder command runs, Then it exits 0, prints nothing and the payload is recorded',
    ({ line }) => {
      // Arrange
      const settings = copiedSettings(
        root,
        join(root, STATE_DIR_NAME),
        APPROVALS,
      );
      const sut = recorderCommand(settings);
      const payload = manualPayload(line);

      // Act
      const result = runCommand(
        sut,
        JSON.stringify(payload),
        settings.env,
        root,
      );

      // Assert
      expect(result).toMatchObject({ status: 0, stdout: '' });
      expect(readEvents(root).map((event) => event.payload)).toEqual([payload]);
    },
  );

  it.each([
    { name: 'a space', dir: 'my home' },
    { name: 'a single quote', dir: "my'home" },
  ])(
    'Given a home holding $name, When the recorder command runs, Then the payload lands in that home and nowhere else',
    ({ dir }) => {
      // Arrange
      const home = join(root, dir);
      const decoy = join(root, DECOY_DIR);
      mkdirSync(home);
      mkdirSync(decoy);
      const settings = copiedSettings(
        home,
        join(home, STATE_DIR_NAME),
        APPROVALS,
      );
      const sut = recorderCommand(settings);
      const payload = manualPayload(SESSION_START_LINE);

      // Act
      const result = runCommand(
        sut,
        JSON.stringify(payload),
        settings.env,
        root,
      );

      // Assert
      expect(result).toMatchObject({ status: 0, stdout: '' });
      expect(readEvents(home).map((event) => event.payload)).toEqual([payload]);
      expect(readdirSync(root).sort()).toEqual([DECOY_DIR, dir].sort());
      expect(readdirSync(decoy)).toEqual([]);
    },
  );

  it('Given a NODE_OPTIONS that loads a module that exits, When the recorder command runs, Then the payload is recorded', () => {
    // Arrange
    const settings = copiedSettings(
      root,
      join(root, STATE_DIR_NAME),
      APPROVALS,
    );
    const sut = recorderCommand(settings);
    const payload = manualPayload(SESSION_START_LINE);
    const env = { ...settings.env, ...envThatExits(root) };

    // Act
    runCommand(sut, JSON.stringify(payload), env, root);

    // Assert
    expect(readEvents(root).map((event) => event.payload)).toEqual([payload]);
  });

  it.each([
    { name: 'no home argument', suffix: '' },
    { name: 'an empty home argument', suffix: " ''" },
  ])(
    'Given a command with $name, When it runs, Then it exits 1, names the missing argument and writes nothing',
    ({ suffix }) => {
      // Arrange
      const sut = `'${process.execPath}' '${ENTRY}'${suffix}`;
      const payload = manualPayload(SESSION_START_LINE);

      // Act
      const result = runCommand(
        sut,
        JSON.stringify(payload),
        { CRAFT_DRIVER_STATE: join(root, STATE_DIR_NAME) },
        root,
      );

      // Assert
      expect(result).toMatchObject({ status: 1, stdout: '' });
      expect(result.stderr).toContain(MISSING_HOME);
      expect(readdirSync(root)).toEqual([]);
    },
  );
});

describe('the guard command', () => {
  let root: string;

  beforeEach(() => {
    root = mkdtempSync(join(tmpdir(), 'craftory-test-'));
  });

  afterEach(() => {
    rmSync(root, { recursive: true, force: true });
  });

  const settingsWith = (home: string, approvals: readonly string[]) =>
    copiedSettings(home, join(root, STATE_DIR_NAME), approvals);

  it('Given each recorded push that a hook of the repository allowed, When the guard command runs without the approval, Then it answers the deny that won over that allow', () => {
    // Arrange
    const settings = settingsWith(root, PUSH_REFUSED);
    const sut = guardCommand(settings);
    const pushes = contestedPushes();

    // Act
    const results = pushes.map((payload) =>
      runCommand(sut, JSON.stringify(payload), settings.env, root),
    );

    // Assert
    expect(results).toHaveLength(CONTESTED_COUNT);
    for (const { status, stdout } of results) {
      expect(status).toBe(0);
      expect(JSON.parse(stdout)).toEqual({
        hookSpecificOutput: {
          hookEventName: 'PreToolUse',
          permissionDecision: 'deny',
          permissionDecisionReason:
            'craftory denies git push: the project did not approve push',
        },
      });
    }
  });

  it.each([
    { name: 'a space', dir: 'my home' },
    { name: 'a single quote', dir: "my'home" },
  ])(
    'Given a home holding $name and the push approved, When the guard command gets a push, then a write in that home, Then it denies the write only',
    ({ dir }) => {
      // Arrange
      const home = join(root, dir);
      mkdirSync(home);
      const settings = settingsWith(home, APPROVALS);
      const sut = guardCommand(settings);
      git(root, 'init');
      const push = shellCallIn(root, 'git push');
      const write = JSON.stringify({
        tool_name: 'Write',
        tool_input: { file_path: join(home, 'journal') },
      });

      // Act
      const [pushed, written] = [push, write].map((payload) =>
        runCommand(sut, payload, settings.env, root),
      );

      // Assert
      expect(pushed).toMatchObject({ status: 0, stdout: '' });
      expect(written?.stdout).toContain('craftory denies a write in its home');
    },
  );

  it('Given a NODE_OPTIONS that loads a module that exits, When the guard command gets an unapproved push, Then it denies it', () => {
    // Arrange
    const settings = settingsWith(root, PUSH_REFUSED);
    const sut = guardCommand(settings);
    const push = shellCallIn(root, 'git push');
    const env = { ...settings.env, ...envThatExits(root) };

    // Act
    const result = runCommand(sut, push, env, root);

    // Assert
    expect(JSON.parse(result.stdout)).toEqual(
      denialOf('craftory denies git push: the project did not approve push'),
    );
  });

  it('Given an input that is not JSON, When the guard command runs, Then it exits 1 and prints no answer', () => {
    // Arrange
    const settings = settingsWith(root, APPROVALS);
    const sut = guardCommand(settings);

    // Act
    const result = runCommand(sut, 'not json', settings.env, root);

    // Assert
    expect(result).toMatchObject({ status: 1, stdout: '' });
  });
});

describe('probeSettings', () => {
  const DIRECTORY = '/h-runs/run-a1';
  let root: string;

  beforeEach(() => {
    root = mkdtempSync(join(tmpdir(), 'craftory-test-'));
  });

  afterEach(() => {
    rmSync(root, { recursive: true, force: true });
  });

  it('Given a directory, When the settings of a check session are built, Then they hold its env and one hook, on SessionStart', () => {
    // Arrange
    const sut = probeSettings;

    // Act
    const settings = sut(DIRECTORY, '/h-runs/run-a1/seen');

    // Assert
    expect(settings).toEqual({
      env: { CRAFT_DRIVER_STATE: DIRECTORY, ANTHROPIC_API_KEY: '' },
      disableAllHooks: false,
      hooks: {
        SessionStart: [
          {
            hooks: [
              {
                type: 'command',
                command: `printf '%s\\n' "$CRAFT_DRIVER_STATE" >> '/h-runs/run-a1/seen'`,
                timeout: 10,
              },
            ],
          },
        ],
      },
    });
  });

  it('Given a directory whose name holds a quote and a space, When a shell runs the hook with the env, then with none, Then the file holds the directory, then an empty line', () => {
    // Arrange
    const sut = probeSettings;
    const directory = join(root, "my run's");
    const seen = join(directory, 'seen');
    mkdirSync(directory);

    // Act
    const { env, hooks } = sut(directory, seen);
    const command = hooks.SessionStart?.[0]?.hooks[0]?.command ?? '';
    for (const given of [env, {}])
      spawnSync('/bin/sh', ['-c', command], { env: given });

    // Assert
    expect(readFileSync(seen, 'utf8')).toBe(`${directory}\n\n`);
  });
});

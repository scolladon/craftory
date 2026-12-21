import { spawnSync } from 'node:child_process';
import {
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  rmSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { readEvents } from '../src/recorder.ts';
import {
  type SessionSettings,
  sessionSettings,
} from '../src/session-settings.ts';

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
const HOME = '/h';
const STATE_DIR = '/h/run-a1';
const STATE_DIR_NAME = 'run-a1';
const DECOY_DIR = 'my';
const SESSION_START_LINE = 4;
const USER_PROMPT_SUBMIT_LINE = 5;
const CRAFTORY_PREFIX = 'CRAFTORY_';
const MISSING_HOME = 'Error: the craftory home argument is missing';
const MANUAL_FIXTURE = join(
  import.meta.dirname,
  '..',
  'docs',
  'probes',
  'PB2',
  'events-manual.jsonl',
);

const manualPayload = (line: number): unknown =>
  JSON.parse(readFileSync(MANUAL_FIXTURE, 'utf8').split('\n')[line - 1] ?? '')
    .payload;

const recorderCommand = (settings: SessionSettings): string =>
  settings.hooks.SessionStart?.[0]?.hooks[0]?.command ?? '';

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
  it('Given a home and a state directory, When the settings are built, Then they register the recorder with the home on each recorded event', () => {
    // Arrange
    const sut = sessionSettings;

    // Act
    const result = sut(HOME, STATE_DIR);

    // Assert
    expect(result).toEqual({
      env: { CRAFTORY_STATE_DIR: STATE_DIR },
      hooks: Object.fromEntries(
        EVENTS.map((event) => [
          event,
          [
            {
              hooks: [
                {
                  type: 'command',
                  command: `'${process.execPath}' '${ENTRY}' '/h'`,
                  timeout: 10,
                },
              ],
            },
          ],
        ]),
      ),
    });
  });

  it.each([
    {
      name: 'a home with shell metacharacters',
      home: '/a;$b`c`',
      word: "'/a;$b`c`'",
    },
    {
      name: 'a home with a single quote',
      home: "/it's h",
      word: "'/it'\\''s h'",
    },
  ])(
    'Given $name, When the settings are built, Then the command holds each word in single quotes',
    ({ home, word }) => {
      // Arrange
      const sut = sessionSettings;

      // Act
      const result = sut(home, STATE_DIR);

      // Assert
      expect(result.hooks.Stop?.[0]?.hooks[0]?.command).toBe(
        `'${process.execPath}' '${ENTRY}' ${word}`,
      );
    },
  );

  it("Given a home and a state directory, When the settings are built, Then they hold craftory's additions only", () => {
    // Arrange
    const sut = sessionSettings;

    // Act
    const result = sut(HOME, STATE_DIR);

    // Assert
    expect(Object.keys(result)).toEqual(['env', 'hooks']);
    expect(
      Object.keys(result.env).every((name) => name.startsWith(CRAFTORY_PREFIX)),
    ).toBe(true);
    const commands = Object.values(result.hooks).flatMap((groups) =>
      groups.flatMap(({ hooks }) => hooks.map(({ command }) => command)),
    );
    expect(new Set(commands)).toEqual(new Set([recorderCommand(result)]));
  });

  it('Given the settings, When the worktree events are looked up, Then neither is registered', () => {
    // Arrange
    const sut = sessionSettings;

    // Act
    const result = sut(HOME, STATE_DIR);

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
      const settings = sessionSettings(root, join(root, STATE_DIR_NAME));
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
      const settings = sessionSettings(home, join(home, STATE_DIR_NAME));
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
        { CRAFTORY_STATE_DIR: join(root, STATE_DIR_NAME) },
        root,
      );

      // Assert
      expect(result).toMatchObject({ status: 1, stdout: '' });
      expect(result.stderr).toContain(MISSING_HOME);
      expect(readdirSync(root)).toEqual([]);
    },
  );
});

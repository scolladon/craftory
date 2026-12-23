import { join } from 'node:path';

const STATE_DIR_VARIABLE = 'CRAFT_DRIVER_STATE';
const RECORDER_ENTRY = join(import.meta.dirname, '..', 'record-event.ts');
const RECORDER_TIMEOUT_SECONDS = 10;
const RECORDED_EVENTS: readonly string[] = [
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
const QUOTE = "'";
const ESCAPED_QUOTE = `${QUOTE}\\${QUOTE}${QUOTE}`;
const WORD_SEPARATOR = ' ';

type CommandHook = {
  readonly type: 'command';
  readonly command: string;
  readonly timeout: number;
};
type HookGroup = { readonly hooks: readonly CommandHook[] };
export type SessionSettings = {
  readonly env: Readonly<Record<string, string>>;
  readonly hooks: Readonly<Record<string, readonly HookGroup[]>>;
};

// As an environment holds it.
export const stateDirSetting = (stateDir: string): string =>
  `${STATE_DIR_VARIABLE}=${stateDir}`;

const shellWord = (word: string): string =>
  `${QUOTE}${word.replaceAll(QUOTE, ESCAPED_QUOTE)}${QUOTE}`;

const recorderGroup = (home: string): HookGroup => ({
  hooks: [
    {
      type: 'command',
      command: [process.execPath, RECORDER_ENTRY, home]
        .map(shellWord)
        .join(WORD_SEPARATOR),
      timeout: RECORDER_TIMEOUT_SECONDS,
    },
  ],
});

export const sessionSettings = (
  home: string,
  stateDir: string,
): SessionSettings => {
  const recorder = recorderGroup(home);
  return {
    env: { [STATE_DIR_VARIABLE]: stateDir },
    hooks: Object.fromEntries(
      RECORDED_EVENTS.map((event) => [event, [recorder]]),
    ),
  };
};

import { join } from 'node:path';

const STATE_DIR_VARIABLE = 'CRAFT_DRIVER_STATE';
const RECORDER_ENTRY = join(import.meta.dirname, '..', 'record-event.ts');
const GUARD_ENTRY = join(import.meta.dirname, '..', 'guard-call.ts');
const GUARDED_TOOLS = 'Bash|Write|Edit|NotebookEdit';
const HOOK_TIMEOUT_SECONDS = 10;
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
  readonly onFailure?: 'block';
};
type HookGroup = {
  readonly matcher?: string;
  readonly hooks: readonly CommandHook[];
};
export type SessionSettings = {
  readonly env: Readonly<Record<string, string>>;
  readonly disableAllHooks: false;
  readonly hooks: Readonly<Record<string, readonly HookGroup[]>>;
};

// As an environment holds it.
export const stateDirSetting = (stateDir: string): string =>
  `${STATE_DIR_VARIABLE}=${stateDir}`;

const shellWord = (word: string): string =>
  `${QUOTE}${word.replaceAll(QUOTE, ESCAPED_QUOTE)}${QUOTE}`;

const hookOf = (entry: string, args: readonly string[]): CommandHook => ({
  type: 'command',
  command: [process.execPath, entry, ...args]
    .map(shellWord)
    .join(WORD_SEPARATOR),
  timeout: HOOK_TIMEOUT_SECONDS,
});

// Without `onFailure`, Claude Code lets the call go on when the guard crashes or times out.
const guardGroup = (home: string, approvals: readonly string[]): HookGroup => ({
  matcher: GUARDED_TOOLS,
  hooks: [{ ...hookOf(GUARD_ENTRY, [home, ...approvals]), onFailure: 'block' }],
});

export const sessionSettings = (
  home: string,
  stateDir: string,
  approvals: readonly string[],
): SessionSettings => {
  const recorder: HookGroup = { hooks: [hookOf(RECORDER_ENTRY, [home])] };
  const recorded = Object.fromEntries(
    RECORDED_EVENTS.map((event) => [event, [recorder]]),
  );
  return {
    env: { [STATE_DIR_VARIABLE]: stateDir },
    // A settings file of the owner or of the repository can turn every hook off: this ranks above it.
    disableAllHooks: false,
    hooks: { ...recorded, PreToolUse: [recorder, guardGroup(home, approvals)] },
  };
};

import { join } from 'node:path';
import type { AutoCompactWindow } from './auto-compact-window.ts';
import { GUARD_ENTRY, hookCopyPath, RECORDER_ENTRY } from './hook-copy.ts';

const STATE_DIR_VARIABLE = 'CRAFT_DRIVER_STATE';
// The key can also come from the supervisor: only the settings of the session empty it.
export const NO_API_KEY = { ANTHROPIC_API_KEY: '' };
const GUARDED_TOOLS = 'Bash|Write|Edit|NotebookEdit';
export const HOOK_TIMEOUT_SECONDS = 10;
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
// The env of the repository's settings reaches a hook. A module it loads can end the guard with no answer: the call then goes on.
const NO_NODE_OPTIONS = 'NODE_OPTIONS=';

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
export type SessionSettings = AutoCompactWindow & {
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
  command: [
    NO_NODE_OPTIONS,
    ...[process.execPath, entry, ...args].map(shellWord),
  ].join(WORD_SEPARATOR),
  timeout: HOOK_TIMEOUT_SECONDS,
});

// Without `onFailure`, Claude Code lets the call go on when the guard crashes or times out.
const guardGroup = (entry: string, args: readonly string[]): HookGroup => ({
  matcher: GUARDED_TOOLS,
  hooks: [{ ...hookOf(entry, args), onFailure: 'block' }],
});

// Each start of the session adds one line to this file: what its environment holds as the state directory.
const lineTo = (file: string): CommandHook => ({
  type: 'command',
  command: `printf '%s\\n' "$${STATE_DIR_VARIABLE}" >> ${shellWord(file)}`,
  timeout: HOOK_TIMEOUT_SECONDS,
});

export const probeSettings = (
  directory: string,
  seen: string,
): SessionSettings => ({
  env: { [STATE_DIR_VARIABLE]: directory, ...NO_API_KEY },
  disableAllHooks: false,
  hooks: { SessionStart: [{ hooks: [lineTo(seen)] }] },
});

export const sessionSettings = (
  home: string,
  stateDir: string,
  approvals: readonly string[],
  window: AutoCompactWindow,
): SessionSettings => {
  const copy = hookCopyPath(home, stateDir);
  const recorder: HookGroup = {
    hooks: [hookOf(join(copy, RECORDER_ENTRY), [home])],
  };
  const guard = guardGroup(join(copy, GUARD_ENTRY), [home, ...approvals]);
  const recorded = Object.fromEntries(
    RECORDED_EVENTS.map((event) => [event, [recorder]]),
  );
  return {
    ...window,
    env: { [STATE_DIR_VARIABLE]: stateDir, ...NO_API_KEY },
    // A settings file of the owner or of the repository can turn every hook off: this ranks above it.
    disableAllHooks: false,
    hooks: { ...recorded, PreToolUse: [recorder, guard] },
  };
};

import { existsSync, lstatSync, readlinkSync, realpathSync } from 'node:fs';
import { basename, dirname, join, resolve, sep } from 'node:path';
import {
  type Environment,
  refusalOfTrace,
  type ShellCall,
} from './ai-trace.ts';
import { commandsIn, FILLER } from './shell-text.ts';

const MISSING_HOME = 'the craftory home argument is missing';
const UNKNOWN_CALL = 'the call holds no command and no path';

// The flags of git and gh whose value is a word of its own.
const VALUED =
  '(?:[CcR]|-repo|-git-dir|-work-tree|-namespace|-config-env|-attr-source)';
const FLAGS = String.raw`(?: -(?:${VALUED} \S+|(?!${VALUED} )\S+))*`;
const VARIABLES = String.raw`(?:\w+(?:\[\S*\])?\+?=\S* )*`;
// A runner takes the command as its arguments, after its own flags, variables and numbers. It can
// be named by its path: a word that is one is no flag, and no duration.
const RUNNER =
  '(?:(?!-)[^\\s=]*/)?(?:env|command(?! -[vV])|builtin|exec|sudo|doas|nohup|setsid|nice|stdbuf|caffeinate|time|timeout(?: \\$(?!\\S*/\\w+ )\\S*)?|xargs|node|npx|tsx|npm exec)';
const NUMBER = String.raw`\.?\d[\d.]*[smhd]?`;
const RUNNER_WORD = String.raw`(?:\w+=\S*|${NUMBER}|${FILLER})`;
// The flags of the runners whose value is a word. A word is read in one way only: with two, the
// search doubles at each flag.
const RUNNER_FLAG = String.raw`-(?:(?:[aCdDEeghIoRsuU]|-user|-group|-signal|-unset|-chdir|-import) (?!-|${RUNNER_WORD} |${RUNNER} )\S+|\S+)`;
const RUNNERS = `(?:${RUNNER} (?:(?:${RUNNER_FLAG}|${RUNNER_WORD}) )*)*`;
const DIRECTORY = String.raw`(?:[^\s=]*/)?`;
const COMMAND_START =
  '(?:^|(?<= )\\{ )(?:(?:if|then|elif|else|do|while|until|!|\\{) )*';
const COMMAND_END = '(?= |$)';

const running = (command: string): RegExp =>
  new RegExp(
    `${COMMAND_START}${VARIABLES}${RUNNERS}${DIRECTORY}${command}${COMMAND_END}`,
  );

const GUARDED = [
  {
    action: 'push',
    call: 'git push',
    pattern: running(`git${FLAGS} push`),
  },
  {
    action: 'propose',
    call: 'gh pr create',
    pattern: running(`gh${FLAGS} pr${FLAGS} (?:create|new)`),
  },
  {
    action: 'integrate',
    call: 'gh pr merge',
    pattern: running(`gh${FLAGS} pr${FLAGS} merge`),
  },
];

const ORDER = running(String.raw`craftory(?:\.ts)?(?! report${COMMAND_END})`);
const ORDER_REFUSAL = 'craftory denies its own commands in a session';

const HOME_NAMED = 'craftory denies a command that names its home';
const HOME_WRITTEN = 'craftory denies a write in its home';
// A disk that ignores case runs `GIT` too. The case of a flag has a meaning.
const caseless = (line: string): string =>
  line.replace(/(?<=^| )[^ -]\S*/g, (word) => word.toLowerCase());

// What follows the name of the home when it is the start of a longer name.
const LONGER_NAME = /^[\w.-]/;

// A disk that ignores case has one home under each spelling.
const isNamed = (home: string, commands: string): boolean =>
  commands
    .toLowerCase()
    .split(basename(home).toLowerCase())
    .slice(1)
    .some((rest) => !LONGER_NAME.test(rest));

// `realpath` needs a file that exists. A write makes the target of a link that hangs.
const realPathOf = (path: string): string => {
  if (existsSync(path)) return realpathSync.native(path);
  const directory = realPathOf(dirname(path));
  const link = lstatSync(path, { throwIfNoEntry: false });
  return link?.isSymbolicLink()
    ? realPathOf(resolve(directory, readlinkSync(path)))
    : join(directory, basename(path));
};

// A tool can take the `..` out before it follows the links, or after.
const isInside = (home: string, path: string): boolean =>
  [path, resolve(path)].some((written) =>
    `${realPathOf(written)}${sep}`.startsWith(`${realPathOf(home)}${sep}`),
  );

// The line keeps its case: it can name a file.
const guardedIn = (lines: readonly string[]) =>
  GUARDED.flatMap(({ action, call, pattern }) =>
    lines
      .filter((line) => pattern.test(caseless(line)))
      .map((line) => ({ action, call, line })),
  );

const refusalOfGuarded = (
  home: string,
  approvals: readonly string[],
  call: ShellCall,
): string | undefined => {
  const guarded = guardedIn(call.lines);
  const refused = guarded.find(
    ({ action }) => !approvals.includes(`${action}=always`),
  );
  if (refused)
    return `craftory denies ${refused.call}: the project did not approve ${refused.action}`;
  const [first] = guarded;
  const lines = guarded.map(({ line }) => line);
  const reason = first && refusalOfTrace(home, call, lines);
  return reason && `craftory denies ${first.call}: ${reason}`;
};

const refusalOfShell = (
  home: string,
  approvals: readonly string[],
  call: ShellCall,
): string | undefined => {
  if (isNamed(home, call.lines.join('\n'))) return HOME_NAMED;
  if (call.lines.some((line) => ORDER.test(caseless(line))))
    return ORDER_REFUSAL;
  return refusalOfGuarded(home, approvals, call);
};

type GuardedCall = {
  readonly cwd: string;
  readonly tool_input: {
    readonly command?: string;
    readonly file_path?: string;
    readonly notebook_path?: string;
  };
};

const refusalOf = (
  home: string,
  approvals: readonly string[],
  { cwd, tool_input }: GuardedCall,
  environment: Environment,
): string | undefined => {
  const { command, file_path, notebook_path } = tool_input;
  if (command !== undefined)
    return refusalOfShell(home, approvals, {
      directory: cwd,
      command,
      lines: commandsIn(command),
      environment,
    });
  const path = file_path ?? notebook_path;
  if (path === undefined) throw new Error(UNKNOWN_CALL);
  return isInside(home, path) ? HOME_WRITTEN : undefined;
};

const denial = (reason: string): string =>
  JSON.stringify({
    hookSpecificOutput: {
      hookEventName: 'PreToolUse',
      permissionDecision: 'deny',
      permissionDecisionReason: reason,
    },
  });

// An empty answer leaves the call to the permission rules of the owner.
export const answerTo = (
  home: string | undefined,
  approvals: readonly string[],
  payload: string,
  environment: Environment = {},
): string => {
  if (!home) throw new Error(MISSING_HOME);
  const reason = refusalOf(home, approvals, JSON.parse(payload), environment);
  return reason === undefined ? '' : denial(reason);
};

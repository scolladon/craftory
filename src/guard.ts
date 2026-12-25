import { existsSync, lstatSync, readlinkSync, realpathSync } from 'node:fs';
import { basename, dirname, join, resolve, sep } from 'node:path';

const MISSING_HOME = 'the craftory home argument is missing';
const UNKNOWN_CALL = 'the call holds no command and no path';

const ESCAPED = String.raw`\\(?<escaped>[\s\S])`;
const COMMENT = String.raw`(?<=^|\s)#[^\n]*`;
// Here `<<` opens no heredoc: a here-string, and a shift in an arithmetic.
const NO_HEREDOC = String.raw`(?<kept><<<|\(\((?:[^()'"\n]|\([^()'"\n]*\))*\)\))`;
const HEREDOC = String.raw`<<-?[ \t]*(?<mark>['"\\]?)(?<end>[\w.-]+)(?![\w.-])['"]?(?<rest>[^\n]*)\n(?<body>(?:[^\n]*\n)*?)[ \t]*\k<end>(?=[\n)]|$)`;
const QUOTED = String.raw`(?<runs>(?<=sh\b[^\n;&|]{0,80})\s-(?=\w*c)\w+\s*|\beval\s+)?(?:\$'(?<ansi>(?:\\[\s\S]|[^'\\])*)'|'(?<single>[^']*)'|"(?<double>(?:\\[\s\S]|[^"\\])*)")`;
// One pass, from left to right: what opens first hides the others.
const SHELL_TEXT = new RegExp(
  [ESCAPED, COMMENT, NO_HEREDOC, HEREDOC, QUOTED].join('|'),
  'g',
);
const SUBSTITUTION = /(?<!\\)(?:\$\(|`)/;
const PLAIN_CHARACTER = /[\w./-]/;
const PLAIN_WORD = /^[^\s;&|()]*$/;
// A quoted path can hold a space. A sentence seldom starts as a path does.
const PATH = /^[/~.$][^\n]*$/;
const NOT_OF_A_WORD = /[\s;&|()]/g;
const FILLER = '_';
const TEXT = 'TEXT';
const LINE_END = '\n';

const WORD = String.raw`(?:\$\([^)]*\)|[^\s;&|()])+`;
// The flags of git and gh whose value is a word of its own.
const VALUED = '(?:[CcR]|-repo|-git-dir|-work-tree)';
const FLAGS = String.raw`(?:\s+-(?:${VALUED}\s+${WORD}|(?!${VALUED}\s)\S+))*`;
// What can come before the name of a command: variables and redirections.
const LEAD = String.raw`(?:(?:\w+=\S*|\d*[<>]{1,2}\s*[^\s<>]+)\s+)*`;
// A runner takes the command as its arguments, after its own flags, variables and numbers.
const RUNNERS = String.raw`(?:(?:env|command|exec|sudo|nohup|time|timeout|xargs|node|npx)\s+(?:-\S+\s+|\w+=\S*\s+|[\d.]+[smhd]?\s+)*)*`;
const DIRECTORY = String.raw`(?:[^\s=;&|()]*/)?`;
// Where a shell expects a command. Elsewhere the same words are arguments.
const COMMAND_START =
  '(?:^|[\\n;&|(){!`]|\\b(?:if|then|elif|else|do|while|until)\\s)[ \\t]*';
const COMMAND_END = '(?=[\\s;&|<>)`}]|$)';

const running = (command: string): RegExp =>
  new RegExp(
    `${COMMAND_START}${LEAD}${RUNNERS}${DIRECTORY}${command}${COMMAND_END}`,
  );

const GUARDED = [
  {
    action: 'push',
    call: 'git push',
    pattern: running(String.raw`git${FLAGS}\s+push`),
  },
  {
    action: 'propose',
    call: 'gh pr create',
    pattern: running(String.raw`gh${FLAGS}\s+pr${FLAGS}\s+(?:create|new)`),
  },
  {
    action: 'integrate',
    call: 'gh pr merge',
    pattern: running(String.raw`gh${FLAGS}\s+pr${FLAGS}\s+merge`),
  },
];

const ORDER = running(String.raw`craftory(?:\.ts)?(?!\s+report${COMMAND_END})`);
const ORDER_REFUSAL = 'craftory denies its own commands in a session';

const HOME_NAMED = 'craftory denies a command that names its home';
const HOME_WRITTEN = 'craftory denies a write in its home';
// What follows the name of the home when it is the start of a longer name.
const LONGER_NAME = /^[\w.-]/;

type ShellText = Readonly<Record<string, string | undefined>>;

const plain = (character: string): string =>
  PLAIN_CHARACTER.test(character) ? character : FILLER;

const wordOf = (text: string): string => {
  if (PLAIN_WORD.test(text)) return text;
  return PATH.test(text) ? text.replace(NOT_OF_A_WORD, FILLER) : TEXT;
};

// A shell runs the substitutions of a text in double quotes, and of a heredoc.
const substitutionsIn = (text: string): string => {
  const start = text.search(SUBSTITUTION);
  return start < 0 ? '' : commandsIn(text.slice(start));
};

const commandsOfHeredoc = ({ mark, rest = '', body = '' }: ShellText): string =>
  [commandsIn(rest), mark ? '' : substitutionsIn(body)].join(LINE_END);

const commandsOfQuoted = ({
  runs,
  ansi,
  single,
  double,
}: ShellText): string => {
  const text = ansi ?? single ?? double ?? '';
  if (runs !== undefined) return `${LINE_END}${commandsIn(text)}`;
  const [word = ''] = double?.split(SUBSTITUTION) ?? [text];
  return `${wordOf(word)}${substitutionsIn(double ?? '')}`;
};

const commandsOf = (text: ShellText): string => {
  const { escaped, kept, end } = text;
  if (escaped !== undefined) return escaped === LINE_END ? '' : plain(escaped);
  if (kept !== undefined) return kept;
  return end === undefined ? commandsOfQuoted(text) : commandsOfHeredoc(text);
};

// The groups are the last argument that `replace` gives.
const commandsIn = (shell: string): string =>
  shell.replace(SHELL_TEXT, (...found) => commandsOf(found.at(-1)));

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

const isInside = (home: string, path: string): boolean =>
  `${realPathOf(path)}${sep}`.startsWith(`${realPathOf(home)}${sep}`);

const refusalOfShell = (
  home: string,
  approvals: readonly string[],
  shell: string,
): string | undefined => {
  const commands = commandsIn(shell);
  if (isNamed(home, commands)) return HOME_NAMED;
  if (ORDER.test(commands)) return ORDER_REFUSAL;
  const refused = GUARDED.find(
    ({ action, pattern }) =>
      !approvals.includes(`${action}=always`) && pattern.test(commands),
  );
  return (
    refused &&
    `craftory denies ${refused.call}: the project did not approve ${refused.action}`
  );
};

type GuardedCall = {
  readonly tool_input: {
    readonly command?: string;
    readonly file_path?: string;
    readonly notebook_path?: string;
  };
};

const refusalOf = (
  home: string,
  approvals: readonly string[],
  { tool_input }: GuardedCall,
): string | undefined => {
  const { command, file_path, notebook_path } = tool_input;
  if (command !== undefined) return refusalOfShell(home, approvals, command);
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
): string => {
  if (!home) throw new Error(MISSING_HOME);
  const reason = refusalOf(home, approvals, JSON.parse(payload));
  return reason === undefined ? '' : denial(reason);
};

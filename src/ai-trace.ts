import { execFileSync } from 'node:child_process';
import { existsSync, readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';

export type Environment = Readonly<Record<string, string | undefined>>;
// `lines` holds each command that a shell runs in `command`.
export type ShellCall = {
  readonly directory: string;
  readonly command: string;
  readonly lines: readonly string[];
  readonly environment: Environment;
};
type Text = { readonly place: string; readonly text: string };

const PATTERNS_FILE = 'ai-traces';
const LINE_END = '\n';
const PATTERN_FLAGS = 'im';
// What Claude Code adds by itself. A text that only names a trailer holds none of these.
const DEFAULT_PATTERNS = [
  String.raw`Co-Authored-By:.*@anthropic\.com`,
  'Claude-Session: *https?:',
  String.raw`claude\.ai/code/session_\w`,
  String.raw`Generated with \[?Claude Code`,
];
// `--all` is then the HEAD of each worktree: a session pushes from one that is not its directory.
const UNPUSHED = [
  'log',
  '--exclude=refs/*',
  '--all',
  '--not',
  '--remotes',
  '--format=%B',
];
// `-F` can follow the short flags of gh that take no value, as in `-dF f`.
const BODY_FILE = / (?:--body-file[ =]|-[defmrsw]*F[ =]?)(\S+)/g;
const STDIN = '-';
const VARIABLE = /\$\{?(\w+)\}?/g;

// The owner writes this file by hand. It adds to the defaults.
const patternsOf = (home: string): readonly string[] => {
  const file = join(home, PATTERNS_FILE);
  if (!existsSync(file)) return DEFAULT_PATTERNS;
  const own = readFileSync(file, 'utf8')
    .split(LINE_END)
    .map((line) => line.trim())
    .filter((line) => line !== '');
  return [...DEFAULT_PATTERNS, ...own];
};

const unpushedMessages = (directory: string): string =>
  execFileSync('git', ['-C', directory, ...UNPUSHED], { encoding: 'utf8' });

// The last value: a name can be set more than once.
const assignedIn = (command: string, name: string): string | undefined => {
  const assignment = `(?:^|[\\s;&(])${name}=["']?([^\\s;&"')]+)`;
  return [...command.matchAll(new RegExp(assignment, 'g'))].at(-1)?.[1];
};

// A variable that the command sets can hold one of the environment.
const expanded = ({ command, environment }: ShellCall, path: string): string =>
  path
    .replace(VARIABLE, (all, name) => assignedIn(command, name) ?? all)
    .replace(VARIABLE, (all, name) => environment[name] ?? all);

// The files that the guarded lines name. The text of one that the command writes is in the command.
const bodyFilesOf = (
  call: ShellCall,
  guarded: readonly string[],
): readonly string[] =>
  guarded
    .flatMap((line) => [...line.matchAll(BODY_FILE)])
    .flatMap(([, ...file]) => file)
    .filter((file) => file !== STDIN && !call.lines.includes(`> ${file}`))
    .map((file) => resolve(call.directory, expanded(call, file)));

const refusalOfText = (
  patterns: readonly string[],
  { place, text }: Text,
): string | undefined => {
  const trace = patterns
    .map((pattern) => new RegExp(pattern, PATTERN_FLAGS).exec(text)?.[0])
    .find(Boolean);
  return (
    trace &&
    `${place} holds an AI trace, "${trace}". Take it out in a call of its own, then try again`
  );
};

const textsOf = (
  { directory, command }: ShellCall,
  files: readonly string[],
): readonly Text[] => [
  { place: 'the command', text: command },
  { place: 'a commit that is not pushed', text: unpushedMessages(directory) },
  ...files.map((file) => ({ place: file, text: readFileSync(file, 'utf8') })),
];

// Why the guarded lines of a call are refused, or nothing.
export const refusalOfTrace = (
  home: string,
  call: ShellCall,
  guarded: readonly string[],
): string | undefined => {
  const files = bodyFilesOf(call, guarded);
  const missing = files.find((file) => !existsSync(file));
  if (missing !== undefined)
    return `the guard cannot read ${missing}. Write it in a call of its own, then name it by its full path`;
  const patterns = patternsOf(home);
  return textsOf(call, files)
    .map((text) => refusalOfText(patterns, text))
    .find(Boolean);
};

import { execFileSync } from 'node:child_process';
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';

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

// Why a guarded call is refused, or nothing.
export const refusalOfTrace = (
  home: string,
  directory: string,
  command: string,
): string | undefined => {
  const texts: readonly Text[] = [
    { place: 'the command', text: command },
    { place: 'a commit that is not pushed', text: unpushedMessages(directory) },
  ];
  const patterns = patternsOf(home);
  return texts.map((text) => refusalOfText(patterns, text)).find(Boolean);
};

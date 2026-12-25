// One word of a command: `value` as a program gets it, `shown` with no space in it.
type Word = { readonly value: string; readonly shown: string };

type Heredoc = {
  readonly end: string;
  readonly tabbed: boolean;
  readonly quoted: boolean;
};

type Cursor = { readonly text: string; at: number };

type Found = { readonly all: string; readonly inner: string };

type Reading = {
  readonly lines: string[];
  heredocs: Heredoc[];
  words: Word[];
  word: Word | undefined;
  redirected: boolean;
  openCases: number;
};

const LINE_END = '\n';
// Stands for what only a shell can know, as the output of a substitution.
const UNKNOWN = '$';
const FILLER = '_';
const TEXT = 'TEXT';
const EMPTY_WORD: Word = { value: '', shown: '' };

const CUT_LINE = /\\\n/y;
const ESCAPED = /\\([\s\S])/y;
const COMMENT = /#[^\n]*/y;
const BLANKS = /[ \t\r]+/y;
const SEPARATOR = /[;&|]+/y;
const OPENING = /\(/y;
const CLOSING = /\)/y;
const LINE_BREAK = /\n/y;
const TABS = /\t+/y;
const REDIRECTION = /&?(?:>[>&|]?|<<<|<[&>]?)/y;
const HEREDOC =
  /<<-?[ \t]*(?:'([^'\n]*)'|"([^"\n]*)"|\\?([^\s;&|()<>'"\\`]+))/y;
const ARITHMETIC = /\$\(\(((?:[^()'"\n]|\([^()'"\n]*\))*)\)\)/y;
const ARITHMETIC_COMMAND = /\(\(((?:[^()'"\n]|\([^()'"\n]*\))*)\)\)/y;
const SUBSTITUTION = /\$\(/y;
const BACKQUOTED = /`((?:\\[\s\S]|[^\\`])*)`/y;
const SINGLE_QUOTED = /'([^']*)'/y;
const ANSI_QUOTED = /\$'((?:\\[\s\S]|[^\\'])*)'/y;
const DOUBLE_QUOTE = /"/y;
const NO_END = /(?!)/y;
const SPECIAL = /[\\\s;&|()<>'"`$]/g;
const SPECIAL_IN_TEXT = /[\\"`$]/g;

const PLAIN_CHARACTER = /[\w./-]/;
const PLAIN_WORD = /^[^\s;&|()]*$/;
// A quoted path can hold a space. A sentence seldom starts as a path does.
const PATH = /^(?:--?[\w-]+=)?(?:[/~.]|\$[^\s/]*\/)[^\n]*$/;
const NOT_OF_A_WORD = /[\s;&|()]/g;
const DESCRIPTOR = /^\d+$/;
const ESCAPED_IN_TEXT = /[\\"$`]/;

const KEYWORD = /^(?:if|then|elif|else|do|while|until|!|\{)$/;
const EVAL = 'eval';
const SHELL = /(?:^|\/)\w*sh$/;
const SHELL_COMMAND_FLAG = /^-\w*c\w*$/;

const take = (cursor: Cursor, pattern: RegExp): Found | undefined => {
  pattern.lastIndex = cursor.at;
  const found = pattern.exec(cursor.text);
  if (!found) return undefined;
  cursor.at = pattern.lastIndex;
  const [all, ...groups] = found;
  return { all, inner: groups.find((group) => group !== undefined) ?? '' };
};

// At least one character: what no pattern took means nothing to the shell.
const takeUpTo = (cursor: Cursor, special: RegExp): string => {
  const start = cursor.at;
  special.lastIndex = start + 1;
  cursor.at = special.exec(cursor.text)?.index ?? cursor.text.length;
  return cursor.text.slice(start, cursor.at);
};

const shownText = (text: string): string => {
  if (PLAIN_WORD.test(text)) return text;
  return PATH.test(text) ? text.replace(NOT_OF_A_WORD, FILLER) : TEXT;
};

const extend = (reading: Reading, value: string, shown: string): void => {
  const word = reading.word ?? EMPTY_WORD;
  reading.word = { value: word.value + value, shown: word.shown + shown };
};

const endWord = (reading: Reading): void => {
  const { word, redirected, words, lines } = reading;
  if (!word) return;
  if (redirected) lines.push(`> ${word.shown}`);
  else words.push(word);
  reading.word = undefined;
  reading.redirected = false;
};

// The text that `eval` or the `-c` of a shell runs.
const scriptOf = (words: readonly Word[]): string => {
  const values = words.map(({ value }) => value);
  const evalAt = values.indexOf(EVAL);
  if (evalAt >= 0)
    return values
      .slice(evalAt)
      .filter((value) => value !== EVAL)
      .join(' ');
  const shellAt = values.findIndex((value) => SHELL.test(value));
  if (shellAt < 0) return '';
  const args = values.slice(shellAt + 1);
  const flagAt = args.findIndex((value) => SHELL_COMMAND_FLAG.test(value));
  if (flagAt < 0) return '';
  return args.slice(flagAt + 1).find((value) => !value.startsWith('-')) ?? '';
};

const endCommand = (reading: Reading): void => {
  endWord(reading);
  const { words, lines } = reading;
  const name = words.find(({ value }) => !KEYWORD.test(value))?.value;
  if (name === 'case') reading.openCases += 1;
  if (name === 'esac') reading.openCases -= 1;
  lines.push(words.map(({ shown }) => shown || FILLER).join(' '));
  const script = scriptOf(words);
  if (script) lines.push(...commandsIn(script));
  reading.words = [];
};

const commandsOfArithmetic = ({ inner }: Found): string[] =>
  commandsIn(inner.replaceAll('<', ' '));

// The commands of what leaves one unknown value in a word or in a text.
const takeSubstitution = (cursor: Cursor): string[] | undefined => {
  const arithmetic = take(cursor, ARITHMETIC);
  if (arithmetic) return commandsOfArithmetic(arithmetic);
  if (take(cursor, SUBSTITUTION)) return readCommands(cursor);
  const quoted = take(cursor, BACKQUOTED);
  return quoted && commandsIn(quoted.inner.replace(/\\([\\`$])/g, '$1'));
};

const unescapedInText = (character: string): string => {
  if (character === LINE_END) return '';
  return ESCAPED_IN_TEXT.test(character) ? character : `\\${character}`;
};

const readPiece = (cursor: Cursor, lines: string[]): string => {
  const escaped = take(cursor, ESCAPED);
  if (escaped) return unescapedInText(escaped.inner);
  const commands = takeSubstitution(cursor);
  if (!commands) return takeUpTo(cursor, SPECIAL_IN_TEXT);
  lines.push(...commands);
  return UNKNOWN;
};

// A shell runs only the substitutions of a text in double quotes, and of a heredoc.
const readText = (cursor: Cursor, end: RegExp, lines: string[]): string => {
  let value = '';
  while (cursor.at < cursor.text.length && !take(cursor, end))
    value += readPiece(cursor, lines);
  return value;
};

const takeLine = (cursor: Cursor): string => {
  const start = cursor.at;
  const end = cursor.text.indexOf(LINE_END, start);
  cursor.at = end < 0 ? cursor.text.length : end;
  return cursor.text.slice(start, cursor.at);
};

// The body of a heredoc, up to its mark. A `)` can close a substitution after the mark.
const readBody = (cursor: Cursor, { end, tabbed }: Heredoc): string => {
  const body: string[] = [];
  while (cursor.at < cursor.text.length) {
    if (tabbed) take(cursor, TABS);
    const line = takeLine(cursor);
    const isClosing = line.startsWith(`${end})`);
    if (isClosing) cursor.at -= line.length - end.length;
    if (isClosing || line === end) break;
    body.push(line);
    take(cursor, LINE_BREAK);
  }
  return body.join(LINE_END);
};

const readHeredocs = (cursor: Cursor, reading: Reading): void => {
  for (const heredoc of reading.heredocs) {
    const text = readBody(cursor, heredoc);
    if (!heredoc.quoted) readText({ text, at: 0 }, NO_END, reading.lines);
  }
  reading.heredocs = [];
};

type Rule = readonly [
  pattern: RegExp,
  read: (reading: Reading, found: Found, cursor: Cursor) => void,
];

const extendQuoted = (reading: Reading, text: string): void =>
  extend(reading, text, shownText(text));

// In this order: what is longer comes before what starts as it does.
const RULES: readonly Rule[] = [
  [
    ESCAPED,
    (reading, { inner }) =>
      extend(reading, inner, PLAIN_CHARACTER.test(inner) ? inner : FILLER),
  ],
  [BLANKS, endWord],
  [
    LINE_BREAK,
    (reading, _, cursor) => {
      endCommand(reading);
      readHeredocs(cursor, reading);
    },
  ],
  [
    HEREDOC,
    ({ heredocs }, { all, inner }) => {
      const tabbed = all.startsWith('<<-');
      heredocs.push({ end: inner, tabbed, quoted: /['"\\]/.test(all) });
    },
  ],
  [
    REDIRECTION,
    (reading) => {
      if (DESCRIPTOR.test(reading.word?.value ?? '')) reading.word = undefined;
      endWord(reading);
      reading.redirected = true;
    },
  ],
  [SEPARATOR, endCommand],
  [
    ARITHMETIC_COMMAND,
    ({ lines }, found) => lines.push(...commandsOfArithmetic(found)),
  ],
  [
    OPENING,
    (reading, _, cursor) => {
      endCommand(reading);
      reading.lines.push(...readCommands(cursor));
    },
  ],
  [SINGLE_QUOTED, (reading, { inner }) => extendQuoted(reading, inner)],
  [
    ANSI_QUOTED,
    (reading, { inner }) =>
      extendQuoted(reading, inner.replace(/\\([\s\S])/g, '$1')),
  ],
  [
    DOUBLE_QUOTE,
    (reading, _, cursor) =>
      extendQuoted(reading, readText(cursor, DOUBLE_QUOTE, reading.lines)),
  ],
];

const readNext = (cursor: Cursor, reading: Reading): void => {
  if (take(cursor, CUT_LINE)) return;
  if (!reading.word && take(cursor, COMMENT)) return;
  for (const [pattern, read] of RULES) {
    const found = take(cursor, pattern);
    if (found) {
      read(reading, found, cursor);
      return;
    }
  }
  const commands = takeSubstitution(cursor);
  if (commands) reading.lines.push(...commands);
  const text = commands ? UNKNOWN : takeUpTo(cursor, SPECIAL);
  extend(reading, text, text);
};

// A `)` ends a substitution, but not in a `case`: there it ends a pattern.
const isClosed = (cursor: Cursor, reading: Reading): boolean => {
  if (!take(cursor, CLOSING)) return false;
  endCommand(reading);
  return reading.openCases === 0;
};

const readCommands = (cursor: Cursor): string[] => {
  const reading: Reading = {
    lines: [],
    heredocs: [],
    words: [],
    word: undefined,
    redirected: false,
    openCases: 0,
  };
  while (cursor.at < cursor.text.length && !isClosed(cursor, reading))
    readNext(cursor, reading);
  endCommand(reading);
  return reading.lines;
};

// Each command that a shell runs in the text, on a line of its own.
export const commandsIn = (text: string): string[] => {
  const cursor = { text, at: 0 };
  const lines: string[] = [];
  // A `)` that closes nothing ends no more than one command.
  while (cursor.at < text.length) lines.push(...readCommands(cursor));
  return lines;
};

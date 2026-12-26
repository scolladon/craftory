// One word of a command: `value` as a program gets it, `shown` with no space in it.
type Word = { readonly value: string; readonly shown: string };

type Heredoc = {
  readonly end: string;
  readonly tabbed: boolean;
  readonly quoted: boolean;
};

// The heredocs whose body starts at the next line, wherever they were opened.
type Cursor = {
  readonly text: string;
  at: number;
  heredocs: Heredoc[];
  openSubstitutions: number;
};

type Found = { readonly all: string; readonly inner: string };

type Reading = {
  readonly lines: string[];
  words: Word[];
  word: Word | undefined;
  redirection: string | undefined;
  openCases: number;
};

const LINE_END = '\n';
// Stands for what only a shell can know, as the output of a substitution.
const UNKNOWN = '$';
export const FILLER = '_';
const READ_FROM = '<';
const WRITTEN_TO = '>';
const EMPTY_WORD: Word = { value: '', shown: '' };

const CUT_LINE = /\\\n/y;
const ESCAPED = /\\([\s\S])/y;
const COMMENT = /#[^\n]*/y;
const BLANKS = /[ \t]+/y;
const SEPARATOR = /[;&|]+/y;
const OPENING = /\(/y;
const CLOSING = /\)/y;
const LINE_BREAK = /\n/y;
const TABS = /\t+/y;
const REDIRECTION = /&?>[>&|]?|<<<|<[&>]?/y;
const HEREDOC =
  /<<-?[ \t]*((?:\\[^\n]|'[^'\n]*'|"[^"\n]*"|[^\s;&|()<>'"\\`])+)/y;
// A pattern cannot count: brackets nested deeper than this are not read as arithmetic.
const ARITHMETIC_DEPTH = 10;
const arithmeticOf = (depth: number): string => {
  const nested = depth > 0 ? `|\\(${arithmeticOf(depth - 1)}\\)` : '';
  return `(?:[^()'"\\n]${nested})*`;
};
const IN_BRACKETS = `\\(\\((${arithmeticOf(ARITHMETIC_DEPTH)})\\)\\)`;
const ARITHMETIC = new RegExp(`\\$${IN_BRACKETS}`, 'y');
const ARITHMETIC_COMMAND = new RegExp(IN_BRACKETS, 'y');
const SUBSTITUTION = /\$\(/y;
const PROCESS_SUBSTITUTION = /[<>]\(/y;
// With no quote and no other expansion in it. A blank or a `#` in it ends nothing.
const EXPANSION = /\$\{[^{}'"`$\\\n]*\}/y;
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
const PATH = /^(?:-[\w-]+=)?(?:[/~.]|\$[^\s/]*\/)[^\n]*$/;
const NOT_OF_A_WORD = /[\s;&|()]/g;
const DESCRIPTOR = /^\d+$/;
const ESCAPED_IN_TEXT = /[\\"$`]/;

const KEYWORD = /^(?:if|then|elif|else|do|while|until|time|!|\{)$/;
const EVAL = 'eval';
// An `o` in the flags of a shell takes the next word as its value.
const SHELL_OPTION_FLAG = /^[-+]\w*o\w*$/i;
const IS_FLAG = /^[-+]/;
const CONTROL: Readonly<Record<string, string>> = { n: '\n', t: '\t' };
const SHELL = /(?:^|\/)\w*sh$/i;
const SHELL_COMMAND_FLAG = /^-\w*c\w*$/;

const cursorOn = (text: string): Cursor => ({
  text,
  at: 0,
  heredocs: [],
  openSubstitutions: 0,
});

const take = (cursor: Cursor, pattern: RegExp): Found | undefined => {
  pattern.lastIndex = cursor.at;
  const found = pattern.exec(cursor.text);
  if (!found) return undefined;
  cursor.at = pattern.lastIndex;
  const [all, inner = ''] = found;
  return { all, inner };
};

// At least one character: what no pattern took means nothing to the shell.
const takeUpTo = (cursor: Cursor, special: RegExp): string => {
  const start = cursor.at;
  special.lastIndex = start + 1;
  cursor.at = special.exec(cursor.text)?.index ?? cursor.text.length;
  return cursor.text.slice(start, cursor.at);
};

const filled = (text: string): string => text.replace(NOT_OF_A_WORD, FILLER);

const shownText = (text: string): string => {
  if (PLAIN_WORD.test(text)) return text;
  return PATH.test(text) ? filled(text) : FILLER;
};

const extend = (reading: Reading, value: string, shown: string): void => {
  const word = reading.word ?? EMPTY_WORD;
  reading.word = { value: word.value + value, shown: word.shown + shown };
};

const endWord = (reading: Reading): void => {
  const { word, redirection, words, lines } = reading;
  if (!word) return;
  if (redirection) lines.push(`${redirection} ${word.shown}`);
  else words.push(word);
  reading.word = undefined;
  reading.redirection = undefined;
};

const evalScriptOf = (values: readonly string[]): string => {
  const evalAt = values.indexOf(EVAL);
  if (evalAt < 0) return '';
  const script = values.slice(evalAt).filter((value) => value !== EVAL);
  return script.join(' ');
};

const isOptionValue = (args: readonly string[], at: number): boolean =>
  SHELL_OPTION_FLAG.test(args.slice(at - 1, at).join());

const shellScriptOf = (values: readonly string[]): string => {
  const shellAt = values.findIndex((value) => SHELL.test(value));
  if (shellAt < 0) return '';
  const args = values.slice(shellAt + 1);
  const flagAt = args.findIndex((value) => SHELL_COMMAND_FLAG.test(value));
  if (flagAt < 0) return '';
  const isScript = (value: string, at: number): boolean =>
    at > flagAt && !IS_FLAG.test(value) && !isOptionValue(args, at);
  return args.find(isScript) ?? '';
};

const endCommand = (reading: Reading): void => {
  endWord(reading);
  const { words, lines } = reading;
  const name = words.find(({ value }) => !KEYWORD.test(value))?.value;
  if (name === 'case') reading.openCases += 1;
  if (name === 'esac') reading.openCases -= 1;
  lines.push(words.map(({ shown }) => shown || FILLER).join(' '));
  const values = words.map(({ value }) => value);
  lines.push(...commandsIn(evalScriptOf(values)));
  lines.push(...commandsIn(shellScriptOf(values)));
  reading.words = [];
};

const commandsOfArithmetic = ({ inner }: Found): string[] =>
  commandsIn(inner.replaceAll('<<', ' '));

// The body of a heredoc opened before a substitution starts after it.
const readSubstitution = (cursor: Cursor): string[] => {
  const outer = cursor.heredocs;
  cursor.heredocs = [];
  cursor.openSubstitutions += 1;
  const lines = readCommands(cursor);
  cursor.openSubstitutions -= 1;
  cursor.heredocs = [...outer, ...cursor.heredocs];
  return lines;
};

// The commands of what leaves one unknown value in a word or in a text.
const takeSubstitution = (cursor: Cursor): string[] | undefined => {
  const arithmetic = take(cursor, ARITHMETIC);
  if (arithmetic) return commandsOfArithmetic(arithmetic);
  if (take(cursor, SUBSTITUTION)) return readSubstitution(cursor);
  const quoted = take(cursor, BACKQUOTED);
  return quoted && commandsIn(quoted.inner.replace(/\\([\\`$])/g, '$1'));
};

const unescapedInText = (character: string): string => {
  if (character === LINE_END) return '';
  return ESCAPED_IN_TEXT.test(character) ? character : `\\${character}`;
};

const unescapedAnsi = (text: string): string =>
  text.replace(
    /\\([\s\S])/g,
    (_, character: string) => CONTROL[character] ?? character,
  );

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

// Up to the mark. In a substitution, the `)` that closes it can come right after.
const readBody = (cursor: Cursor, { end, tabbed }: Heredoc): string => {
  const start = cursor.at;
  const body: string[] = [];
  while (cursor.at < cursor.text.length) {
    if (tabbed) take(cursor, TABS);
    const line = takeLine(cursor);
    if (line === end) return body.join(LINE_END);
    if (cursor.openSubstitutions > 0 && line.startsWith(`${end})`)) {
      cursor.at -= line.length - end.length;
      return body.join(LINE_END);
    }
    body.push(line);
    take(cursor, LINE_BREAK);
  }
  // With no mark, the `<<` was no heredoc, or a shell complains: what follows is judged.
  cursor.at = start;
  return '';
};

const readHeredocs = (cursor: Cursor, lines: string[]): void => {
  const heredocs = cursor.heredocs;
  cursor.heredocs = [];
  for (const heredoc of heredocs) {
    const body = readBody(cursor, heredoc);
    if (!heredoc.quoted) readText(cursorOn(body), NO_END, lines);
  }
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
  [EXPANSION, (reading, { all }) => extend(reading, all, filled(all))],
  [BLANKS, endWord],
  [
    LINE_BREAK,
    (reading, _, cursor) => {
      endCommand(reading);
      readHeredocs(cursor, reading.lines);
    },
  ],
  [
    HEREDOC,
    (_, { all, inner }, cursor) => {
      const end = inner.replace(/\\(.)|['"]/g, '$1');
      const tabbed = all.startsWith('<<-');
      cursor.heredocs.push({ end, tabbed, quoted: end !== inner });
    },
  ],
  [
    PROCESS_SUBSTITUTION,
    (reading, _, cursor) => {
      reading.lines.push(...readSubstitution(cursor));
      extend(reading, UNKNOWN, UNKNOWN);
    },
  ],
  [
    REDIRECTION,
    (reading, { all }) => {
      if (DESCRIPTOR.test(reading.word?.value ?? '')) reading.word = undefined;
      endWord(reading);
      reading.redirection = all.startsWith(READ_FROM) ? READ_FROM : WRITTEN_TO;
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
    (reading, { inner }) => extendQuoted(reading, unescapedAnsi(inner)),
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
    words: [],
    word: undefined,
    redirection: undefined,
    openCases: 0,
  };
  while (cursor.at < cursor.text.length && !isClosed(cursor, reading))
    readNext(cursor, reading);
  endCommand(reading);
  return reading.lines;
};

// Each command that a shell runs in the text, on a line of its own.
export const commandsIn = (text: string): string[] => {
  const cursor = cursorOn(text);
  const lines: string[] = [];
  // A `)` that closes nothing ends no more than one command.
  while (cursor.at < text.length) lines.push(...readCommands(cursor));
  return lines;
};

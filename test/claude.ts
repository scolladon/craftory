import { readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

const STUB = join(import.meta.dirname, 'claude-stub.ts');
const RECORD_FILE = 'calls';
// Over the highest pid of macOS and of Linux: no process can have it.
const NO_PROCESS = 99_999_999;
const TESTED_VERSION = '2.1.358';

export type Call = {
  readonly args: readonly string[];
  readonly cwd: string;
  readonly env: readonly string[];
};

export type Answers = Readonly<
  Record<string, { readonly text: string; readonly status?: number }>
>;

export const stubClaude = (
  root: string,
  mode: string,
  fullId: string,
  pid = NO_PROCESS,
  version = TESTED_VERSION,
): string => {
  const claude = join(root, 'claude');
  const record = join(root, RECORD_FILE);
  writeFileSync(
    claude,
    `#!/bin/sh\n[ "$1" = --version ] && echo '${version} (Claude Code)' && exit 0\nexec '${process.execPath}' --no-warnings '${STUB}' '${record}' '${mode}' '${fullId}' '${pid}' "$@"\n`,
    { mode: 0o755 },
  );
  return claude;
};

// The result of a check that passed on the version of the stub: nothing is checked then.
export const keepCheck = (home: string): void =>
  writeFileSync(
    join(home, 'cli-check.json'),
    JSON.stringify({ version: TESTED_VERSION }),
  );

const clausesOf = (root: string, answers: Answers): readonly string[] =>
  Object.entries(answers).map(([command, { text, status = 0 }]) => {
    const answer = join(root, `${command}.answer`);
    writeFileSync(answer, text);
    return `${command}) cat '${answer}'; exit ${status};;`;
  });

// The commands of the answers print their text, the others go on to the stub.
export const answerBefore = (
  claude: string,
  root: string,
  answers: Answers,
): string => {
  const stub = readFileSync(claude, 'utf8');
  const clauses = ['case "$1" in', ...clausesOf(root, answers), 'esac', 'exec'];
  writeFileSync(
    claude,
    stub.replace('exec', () => clauses.join('\n')),
  );
  return claude;
};

// Each command prints the text given for it. One with no text fails, as a command that the CLI does not know.
export const answerClaude = (root: string, answers: Answers): string => {
  const claude = join(root, 'claude');
  const script = [
    '#!/bin/sh',
    // A word can be a JSON text: its quotes are escaped in the record.
    String.raw`args=$(for word in "$@"; do printf '"%s",' "$(printf %s "$word" | sed 's/["\\]/\\&/g')"; done)`,
    `printf '{"args":[%s],"cwd":"%s"}\\n' "\${args%,}" "$PWD" >> '${join(root, RECORD_FILE)}'`,
    'case "$1" in',
    ...clausesOf(root, answers),
    'esac',
    `echo "error: unknown command '$1'" >&2`,
    'exit 1',
  ];
  writeFileSync(claude, `${script.join('\n')}\n`, { mode: 0o755 });
  return claude;
};

export const calls = (root: string): readonly Call[] =>
  readFileSync(join(root, RECORD_FILE), 'utf8')
    .split('\n')
    .filter((line) => line !== '')
    .map((line): Call => JSON.parse(line));

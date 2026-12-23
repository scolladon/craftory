import { readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

const STUB = join(import.meta.dirname, 'claude-stub.ts');
const RECORD_FILE = 'calls';
// Over the highest pid of macOS and of Linux: no process can have it.
const NO_PROCESS = 99_999_999;

export type Call = {
  readonly args: readonly string[];
  readonly cwd: string;
  readonly env: readonly string[];
};

export const stubClaude = (
  root: string,
  mode: string,
  fullId: string,
  pid = NO_PROCESS,
): string => {
  const claude = join(root, 'claude');
  const record = join(root, RECORD_FILE);
  writeFileSync(
    claude,
    `#!/bin/sh\nexec '${process.execPath}' '${STUB}' '${record}' '${mode}' '${fullId}' '${pid}' "$@"\n`,
    { mode: 0o755 },
  );
  return claude;
};

export const calls = (root: string): readonly Call[] =>
  readFileSync(join(root, RECORD_FILE), 'utf8')
    .split('\n')
    .filter((line) => line !== '')
    .map((line): Call => JSON.parse(line));

import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { RUN_ID } from './scene.ts';

const PROBES = join(import.meta.dirname, '..', 'docs', 'probes');

// The run records that craft wrote in live runs, each with its run id.
export const COMPACT_ONCE = { file: 'F-041/ledger.txt', id: 'slugify-text' };
export const NEVER_COMPACT = { file: 'PB10/ledger.txt', id: 'swap-case' };
export const SPLIT = { file: 'PB8/ledger-3.txt', id: 'swap-case-text' };

// From the first line to the last one, both counted from 1, under the run id of a test.
export const recordedText = (
  { file, id }: typeof COMPACT_ONCE,
  first = 1,
  last?: number,
): string =>
  readFileSync(join(PROBES, file), 'utf8')
    .trimEnd()
    .split('\n')
    .slice(first - 1, last)
    .map((line) => `${line.replaceAll(id, RUN_ID)}\n`)
    .join('');

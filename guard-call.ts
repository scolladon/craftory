import { readFileSync } from 'node:fs';
import { answerTo } from './src/guard.ts';

const FIRST_ARGUMENT = 2;
const STDIN = 0;

const [home, ...approvals] = process.argv.slice(FIRST_ARGUMENT);
process.stdout.write(
  answerTo(home, approvals, readFileSync(STDIN, 'utf8'), process.env),
);

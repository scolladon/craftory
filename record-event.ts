import { readFileSync } from 'node:fs';
import { recordEvent } from './src/recorder.ts';

const HOME_ARGUMENT = 2;
const STDIN = 0;

recordEvent(process.argv[HOME_ARGUMENT], readFileSync(STDIN, 'utf8'));

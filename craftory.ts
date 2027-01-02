#!/usr/bin/env node
import { homedir } from 'node:os';
import { craftoryIn } from './src/cli.ts';

const FIRST_ARGUMENT = 2;

await craftoryIn(process, {
  args: process.argv.slice(FIRST_ARGUMENT),
  caffeinate: 'caffeinate',
  claude: 'claude',
  directory: process.cwd(),
  gh: 'gh',
  input: process.stdin,
  node: process.versions.node,
  output: process.stdout,
  userHome: homedir(),
});

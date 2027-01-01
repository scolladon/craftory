#!/usr/bin/env node
import { homedir } from 'node:os';
import { craftory } from './src/cli.ts';

const FIRST_ARGUMENT = 2;

await craftory({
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

#!/usr/bin/env node
// Stands for `claude` in craftory: it adds the auto-compact window to the inline settings of a launch, and changes nothing else.
import { spawnSync } from 'node:child_process';
import { appendFileSync } from 'node:fs';
import { join } from 'node:path';

const WINDOW = Number(process.env.PB10_WINDOW);
const REAL = process.env.PB10_CLAUDE ?? 'claude';
if (!Number.isInteger(WINDOW) || WINDOW < 100_000)
  throw new Error(`not a window: ${process.env.PB10_WINDOW}`);

const args = process.argv.slice(2);
const at = args.indexOf('--settings') + 1;
if (args[0] === '--bg' && at > 0) {
  const settings = JSON.parse(args[at] ?? '');
  args[at] = JSON.stringify({ ...settings, autoCompactWindow: WINDOW });
  const { env, disableAllHooks, hooks, ...added } = JSON.parse(args[at] ?? '');
  appendFileSync(
    join(import.meta.dirname, 'launches.jsonl'),
    `${JSON.stringify({ at: new Date().toISOString(), name: args[args.indexOf('--name') + 1], keys: Object.keys(settings), added, prompt: args.at(-1) })}\n`,
  );
}
const { status, error } = spawnSync(REAL, args, { stdio: 'inherit' });
if (error) throw error;
process.exitCode = status ?? 1;

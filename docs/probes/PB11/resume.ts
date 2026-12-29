import { spawnSync } from 'node:child_process';
import { appendFileSync, readFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { join } from 'node:path';
import { setTimeout as sleep } from 'node:timers/promises';

const SRC = join(homedir(), 'workspace/perso/craftory/src');
const TOY = join(homedir(), 'workspace/perso/craftory-toy');
const PROBE = import.meta.dirname;
const HOME = join(PROBE, 'home');
const { journalPath } = await import(`${SRC}/home.ts`);
const { resumeSession, stopSession, listedAs } = await import(
  `${SRC}/session-host.ts`
);

for (const name of Object.keys(process.env))
  if (/^(CLAUDE|ANTHROPIC)/.test(name)) delete process.env[name];
const secret = readFileSync(join(homedir(), '<key file>'), 'utf8').trim();
process.env.ANTHROPIC_API_KEY = secret;
const step = (entry: object) => {
  const line = JSON.stringify({
    at: new Date().toISOString(),
    case: 'g',
    ...entry,
  });
  appendFileSync(join(PROBE, 'steps.jsonl'), `${line}\n`);
  console.log(line);
};

const { shortId, fullId } = readFileSync(journalPath(HOME), 'utf8')
  .trim()
  .split('\n')
  .map((l) => JSON.parse(l))
  .findLast((e) => e.name === 'craftory-toy-PB11-G');
const pidBefore = listedAs('claude', shortId)?.pid;
if (pidBefore !== undefined)
  stopSession('claude', HOME, { path: TOY, shortId }, 'retry');
while (
  spawnSync('ps', ['-p', String(pidBefore)]).status === 0 ||
  listedAs('claude', shortId)?.pid !== undefined
)
  await sleep(500);
await sleep(5_000);
step({ kind: 'stopped', pidBefore });
// Resumed as craftory does it: no settings passed again.
resumeSession(
  'claude',
  HOME,
  { path: TOY, shortId, fullId },
  { cause: 'retry', message: 'Reply with the word RESUMED and nothing else.' },
);
await sleep(12_000);
const listed = listedAs('claude', shortId);
const { stdout } = spawnSync(
  'ps',
  ['-E', '-ww', '-p', String(listed?.pid), '-o', 'command='],
  { encoding: 'utf8' },
);
step({
  kind: 'resumed',
  status: listed?.status,
  newProcess: listed?.pid !== pidBefore,
  sessionHoldsKey: stdout.includes(`ANTHROPIC_API_KEY=${secret}`),
});

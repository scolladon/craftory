import { spawn } from 'node:child_process';
import { appendFileSync, existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { setTimeout as sleep } from 'node:timers/promises';

const SRC = '~/workspace/perso/craftory/src';
const TOY = '~/workspace/perso/craftory-toy';
const PROBE = import.meta.dirname;
const HOME = join(PROBE, 'home');
const HOUR = 3_600_000;
const { openHome, journalPath } = await import(`${SRC}/home.ts`);
const { newStateDir } = await import(`${SRC}/state-dir.ts`);
const { copyHooks } = await import(`${SRC}/hook-copy.ts`);
const { sessionSettings } = await import(`${SRC}/session-settings.ts`);
const { launchSession, listedAs } = await import(`${SRC}/session-host.ts`);

// The launching session's own variables must not reach the probe.
for (const name of Object.keys(process.env))
  if (/^(CLAUDE|ANTHROPIC)/.test(name)) delete process.env[name];

const step = (entry: object) => {
  const line = JSON.stringify({ at: new Date().toISOString(), ...entry });
  appendFileSync(join(PROBE, 'steps.jsonl'), `${line}\n`);
  console.log(line);
};
const lines = (file: string) =>
  existsSync(file)
    ? readFileSync(file, 'utf8').trim().split('\n').filter(Boolean)
    : [];

const due = new Date(
  Math.ceil((Date.now() + 20 * HOUR + 120_000) / 300_000) * 300_000,
);
const dueText = due.toLocaleString('en-GB', {
  timeZone: 'Europe/Paris',
  weekday: 'long',
  day: 'numeric',
  month: 'long',
  hour: '2-digit',
  minute: '2-digit',
});
const cases = [
  { id: 'a', options: ['Apple', 'Pear', 'Plum', 'Fig'], kind: 'fruit' },
  { id: 'b', options: ['Iron', 'Copper', 'Tin', 'Zinc'], kind: 'metal' },
];
openHome(HOME);
step({ kind: 'due', at20h: due.toISOString(), paris: dueText });

const launch = ({ id, options, kind }: (typeof cases)[number]) => {
  const file = join(PROBE, 'answers', `${id}.txt`);
  const stateDir = newStateDir(HOME);
  copyHooks(HOME, stateDir);
  const settings = {
    ...sessionSettings(HOME, stateDir, ['push=never']),
    model: 'sonnet',
  };
  const prompt = [
    'This is a test of a long wait on a question. Do exactly these four steps, in order, and nothing else.',
    `1. Run this Bash command: printf 'before\\n' >> ${file}`,
    `2. Call AskUserQuestion once, with one single-select question: "PB9-${id.toUpperCase()}: which ${kind}? Do not answer before ${dueText}, Paris time." Its header is "PB9-${id.toUpperCase()}" and its options are ${options.join(', ')}. The answer comes many hours later. Wait for it. Never choose yourself.`,
    `3. Run this Bash command, with <answer> replaced by the chosen option: printf 'after %s\\n' '<answer>' >> ${file}`,
    '4. Reply with the word DONE and the chosen option.',
  ].join('\n');
  const name = `craftory-toy-PB9-${id.toUpperCase()}`;
  const project = { name: 'craftory-toy', path: TOY };
  launchSession({
    claude: 'claude',
    home: HOME,
    project,
    name,
    prompt,
    settings,
  });
  const session = lines(journalPath(HOME))
    .map((l) => JSON.parse(l))
    .findLast((e) => e.name === name);
  step({
    kind: 'launched',
    case: id,
    name,
    shortId: session.shortId,
    fullId: session.fullId,
    stateDir,
    prompt,
  });
  return { id, file, ...session };
};
const launched = cases.map(launch);

// Pending: the listing says so, and the step before the question has written its line.
const deadline = Date.now() + 90_000;
const pending = new Set<string>();
while (pending.size < launched.length && Date.now() < deadline) {
  await sleep(2000);
  for (const { id, shortId, file } of launched) {
    if (pending.has(id)) continue;
    const listed = listedAs('claude', shortId) as
      | Record<string, unknown>
      | undefined;
    if (listed?.waitingFor === undefined) continue;
    pending.add(id);
    step({ kind: 'waiting', case: id, listed, file: lines(file) });
  }
}
step({ kind: 'pending', cases: [...pending], expected: launched.length });

const watcher = spawn('caffeinate', ['-is', 'bash', join(PROBE, 'watch.sh')], {
  detached: true,
  stdio: 'ignore',
});
watcher.unref();
step({ kind: 'watch', pid: watcher.pid });

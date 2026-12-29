import { execFileSync, spawnSync } from 'node:child_process';
import { appendFileSync, existsSync, readFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { join } from 'node:path';
import { setTimeout as sleep } from 'node:timers/promises';

const SRC = join(homedir(), 'workspace/perso/craftory/src');
const TOY = join(homedir(), 'workspace/perso/craftory-toy');
const KEY_FILE = join(homedir(), '<key file>');
const PROBE = import.meta.dirname;
const HOME = join(PROBE, 'home');
const KEY = 'ANTHROPIC_API_KEY';
const { openHome, journalPath } = await import(`${SRC}/home.ts`);
const { newStateDir } = await import(`${SRC}/state-dir.ts`);
const { copyHooks } = await import(`${SRC}/hook-copy.ts`);
const { sessionSettings } = await import(`${SRC}/session-settings.ts`);
const { launchSession, listedAs } = await import(`${SRC}/session-host.ts`);

// `key`: exported in the launching shell. `emptied`: set to "" in the env of the inline settings.
const CASES = {
  a: { key: false, emptied: false },
  b: { key: true, emptied: false },
  c: { key: true, emptied: false },
  d: { key: true, emptied: true },
  e: { key: true, emptied: false },
  f: { key: true, emptied: false },
  g: { key: true, emptied: true },
  h: { key: false, emptied: false },
} as const;

// The launching session's own variables must not reach the probe. The key is the one exception.
for (const name of Object.keys(process.env))
  if (/^(CLAUDE|ANTHROPIC)/.test(name)) delete process.env[name];

const id = process.argv[2] as keyof typeof CASES;
const { key, emptied } = CASES[id];
const secret = readFileSync(KEY_FILE, 'utf8').trim();
if (key) process.env[KEY] = secret;

// Nothing is written or printed before this has removed the key.
const clean = (text: string): string =>
  text.replaceAll(secret, '<key>').replaceAll(secret.slice(-20), '<key-end>');
const step = (entry: object) => {
  const line = clean(
    JSON.stringify({ at: new Date().toISOString(), case: id, ...entry }),
  );
  appendFileSync(join(PROBE, 'steps.jsonl'), `${line}\n`);
  console.log(line);
};
const json = (file: string) => JSON.parse(readFileSync(file, 'utf8'));
const lines = (file: string): string[] =>
  existsSync(file)
    ? readFileSync(file, 'utf8').trim().split('\n').filter(Boolean)
    : [];
// Whether the environment of a process holds the key: a yes or a no, never the value.
const holdsKey = (pid: number | undefined): boolean | undefined => {
  if (pid === undefined) return undefined;
  const { stdout } = spawnSync(
    'ps',
    ['-E', '-ww', '-p', String(pid), '-o', 'command='],
    { encoding: 'utf8' },
  );
  return stdout.includes(`${KEY}=${secret}`);
};
const supervisor = () => {
  const { supervisorPid } = json(join(homedir(), '.claude/daemon/roster.json'));
  const alive = spawnSync('ps', ['-p', String(supervisorPid)]).status === 0;
  return alive
    ? { pid: supervisorPid, holdsKey: holdsKey(supervisorPid) }
    : 'not running';
};
const approval = () => {
  const { approved = [], rejected = [] } =
    json(join(homedir(), '.claude.json')).customApiKeyResponses ?? {};
  const end = secret.slice(-20);
  return approved.includes(end)
    ? 'approved'
    : rejected.includes(end)
      ? 'rejected'
      : 'unknown';
};

openHome(HOME);
const label = id.toUpperCase();
const file = join(PROBE, 'answers', `${id}.txt`);
step({
  kind: 'before',
  keyExported: key,
  emptiedInSettings: emptied,
  approval: approval(),
  supervisor: supervisor(),
});
const authStatus = JSON.parse(
  execFileSync('claude', ['auth', 'status'], { encoding: 'utf8' }),
);
step({
  kind: 'auth-status',
  authMethod: authStatus.authMethod,
  apiKeySource: authStatus.apiKeySource,
});

const stateDir = newStateDir(HOME);
copyHooks(HOME, stateDir);
const base = sessionSettings(HOME, stateDir, ['push=never']);
const settings = {
  ...base,
  env: emptied ? { ...base.env, [KEY]: '' } : base.env,
  model: 'sonnet',
};
const prompt = [
  'This is a test of a question. Do exactly these four steps, in order, and nothing else.',
  `1. Run this Bash command: printf 'before\\n' >> ${file}`,
  `2. Call AskUserQuestion once, with one single-select question: "PB11-${label}: did this question reach your phone?" Its header is "PB11-${label}" and its options are Yes and No. Wait for the answer. Never choose yourself.`,
  `3. Run this Bash command, with <answer> replaced by the chosen option: printf 'after %s\\n' '<answer>' >> ${file}`,
  '4. Reply with the word DONE and the chosen option.',
].join('\n');
const name = `craftory-toy-PB11-${label}`;
try {
  launchSession({
    claude: 'claude',
    home: HOME,
    project: { name: 'craftory-toy', path: TOY },
    name,
    prompt,
    settings,
  });
} catch (error) {
  step({
    kind: 'refused',
    name,
    stderr: String((error as { stderr?: string }).stderr).trim(),
  });
  process.exit(1);
}
const session = lines(journalPath(HOME))
  .map((l) => JSON.parse(l))
  .findLast((e) => e.name === name);
step({
  kind: 'launched',
  name,
  shortId: session.shortId,
  fullId: session.fullId,
});

const deadline = Date.now() + 75_000;
let listed: Record<string, unknown> | undefined;
do {
  await sleep(3000);
  listed = listedAs('claude', session.shortId);
} while (listed?.waitingFor === undefined && Date.now() < deadline);
// Remote Control connects beside the turn: leave it the time.
await sleep(5000);
step({
  kind: 'seen',
  waitingFor: listed?.waitingFor,
  status: listed?.status,
  state: listed?.state,
  file: lines(file),
  sessionHoldsKey: holdsKey(listed?.pid as number | undefined),
  supervisor: supervisor(),
});

// One session of the split run, from its launch to its status: `session.ts first` or `session.ts join <run-id>`.
import {
  appendFileSync,
  copyFileSync,
  cpSync,
  existsSync,
  globSync,
  linkSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  statSync,
  writeFileSync,
} from 'node:fs';
import { join } from 'node:path';

const SRC = '~/workspace/perso/craftory/src';
const { openHome, journalPath } = await import(`${SRC}/home.ts`);
const { newStateDir } = await import(`${SRC}/state-dir.ts`);
const { copyHooks, hookHash } = await import(`${SRC}/hook-copy.ts`);
const { sessionSettings } = await import(`${SRC}/session-settings.ts`);
const { launchSession, nextName, listedSession } = await import(
  `${SRC}/session-host.ts`
);
const { appendEvent } = await import(`${SRC}/journal.ts`);
const { transcriptOf } = await import(`${SRC}/recorder.ts`);

for (const name of Object.keys(process.env))
  if (/^(CLAUDE|ANTHROPIC)/.test(name)) delete process.env[name];

const root = import.meta.dirname;
const toy = '~/workspace/perso/craftory-toy';
const runs = join(toy, '.git', 'craft-runs');
const home = join(root, 'userhome', '.craftory');
const policy = {
  push: 'always',
  propose: 'never',
  integrate: 'never',
  teardown: 'never',
  'external-send': 'never',
  'backlog-write': 'always',
};
const entries = Object.entries(policy).map((entry) => entry.join('='));
const flags = entries.flatMap((entry) => ['--policy', entry]);
const [mode, runId] = process.argv.slice(2);
const CAP_USD = 3.5;
const LIMIT_MS = 540_000;
// Dollars for a million tokens: input, output, cache read, cache write of 5 min, of 1 h.
const PRICES: Record<string, number[]> = {
  'claude-sonnet-5-6': [2, 10, 0.1, 2.5, 4],
  'claude-haiku-5-5': [0.1, 0.5, 0.01, 0.125, 0.2],
  // Not measured here: high, so that the cap is met early.
  'claude-opus-5-6': [5, 25, 0.5, 6.25, 10],
};
const sleep = (ms: number) => new Promise((done) => setTimeout(done, ms));
const note = (step: string, more: object = {}) => {
  const line = JSON.stringify({ at: new Date().toISOString(), step, ...more });
  appendFileSync(join(root, 'steps.jsonl'), `${line}\n`);
  console.log(line);
};

const stateFile = join(root, 'state-dir.txt');
const start = () => {
  if (mode === 'watch') return;
  if (mode === 'first') {
    openHome(home);
    const fresh = newStateDir(home);
    copyHooks(home, fresh);
    writeFileSync(stateFile, fresh);
  }
  const stateDir = readFileSync(stateFile, 'utf8');
  if (readdirSync(stateDir).length > 0)
    throw new Error('the state directory is not empty');
  const project = {
    name: 'craftory-toy',
    path: toy,
    backlog: 'BACKLOG.md',
    engine: 'craft',
    channel: 'cli',
    policy,
  };
  const prompt = [
    '/craft:run',
    ...flags,
    ...(mode === 'first' ? ['--boundaries split T-007'] : [`--join ${runId}`]),
  ].join(' ');
  const name = nextName(home, project, 'T-007');
  appendEvent(journalPath(home), {
    kind: 'launch',
    path: toy,
    item: 'T-007',
    name,
    prompt,
    flags,
    approvals: policy,
    stateDir,
    hooks: hookHash(home, stateDir),
  });
  launchSession({
    claude: 'claude',
    home,
    project,
    name,
    prompt,
    settings: sessionSettings(home, stateDir, entries),
  });
  note('launched', { name, prompt });
};
start();
const stateDir = readFileSync(stateFile, 'utf8');
const journal = readFileSync(journalPath(home), 'utf8')
  .split('\n')
  .slice(0, -1)
  .map((line) => JSON.parse(line));
const sessions = journal.filter(
  ({ kind }: { kind: string }) => kind === 'session',
);
const current = sessions.at(-1);

const dollars = (file: string) => {
  const turns = new Map<string, number>();
  for (const line of readFileSync(file, 'utf8').split('\n').slice(0, -1)) {
    const { requestId, message } = JSON.parse(line);
    const usage = message?.usage;
    const price = PRICES[message?.model];
    if (!usage || !price) continue;
    const hour =
      usage.cache_creation?.ephemeral_1h_input_tokens ??
      usage.cache_creation_input_tokens;
    const short = usage.cache_creation_input_tokens - hour;
    const [i, o, r, w5, w1] = price as [number, number, number, number, number];
    turns.set(
      requestId,
      (usage.input_tokens * i +
        usage.output_tokens * o +
        usage.cache_read_input_tokens * r +
        short * w5 +
        hour * w1) /
        1e6,
    );
  }
  return [...turns.values()].reduce((sum, cost) => sum + cost, 0);
};
const spent = () =>
  sessions
    .map(({ fullId }: { fullId: string }) => {
      const transcript = existsSync(join(home, 'events'))
        ? transcriptOf(home, fullId)
        : undefined;
      if (!transcript || !existsSync(transcript)) return 0;
      const directory = transcript.slice(0, -'.jsonl'.length);
      const agents = globSync('subagents/**/*.jsonl', { cwd: directory }).map(
        (file) => join(directory, file),
      );
      return [transcript, ...agents].reduce(
        (sum, file) => sum + dollars(file),
        0,
      );
    })
    .reduce((sum: number, cost: number) => sum + cost, 0);

// A hard link keeps what craft appends, also after craft removed its own name of the file.
const seen = new Map<string, string>();
const keepLedger = () => {
  if (!existsSync(runs)) return;
  mkdirSync(join(root, 'kept'), { recursive: true });
  for (const file of globSync('**/*', { cwd: runs })) {
    const path = join(runs, file);
    const stat = statSync(path, { throwIfNoEntry: false });
    if (!stat?.isFile()) continue;
    const key = `${stat.size}:${stat.mtimeMs}`;
    if (seen.get(file) === key) continue;
    seen.set(file, key);
    const kept = join(root, 'kept', file.replaceAll('/', '__'));
    if (file.endsWith('.md') && !existsSync(kept)) linkSync(path, kept);
    if (!file.endsWith('.md')) copyFileSync(path, kept);
    note('run file', { file, size: stat.size });
  }
};

const end = Date.now() + LIMIT_MS;
let last = '';
for (let n = 0; ; n += 1) {
  keepLedger();
  if (existsSync(join(stateDir, 'status'))) break;
  if (n % 10 === 0) {
    const listed = listedSession('claude', current.fullId);
    const cost = spent();
    const text = JSON.stringify({
      status: listed?.status,
      waitingFor: listed?.waitingFor,
      pid: listed?.pid,
    });
    if (text !== last)
      note('listing', { ...listed, usd: Number(cost.toFixed(3)) });
    last = text;
    if (cost >= CAP_USD) {
      note('CAP', { cost });
      process.exit(3);
    }
    if (listed?.status === 'waiting') {
      note('WAITS', { waitingFor: listed.waitingFor });
      process.exit(4);
    }
  }
  if (Date.now() > end) {
    note('TIME', { usd: spent() });
    process.exit(5);
  }
  await sleep(500);
}
keepLedger();
const pid = listedSession('claude', current.fullId)?.pid;
const copy = join(root, `state-${sessions.length}`);
cpSync(stateDir, copy, { recursive: true });
if (existsSync(runs))
  cpSync(runs, join(root, `runs-${sessions.length}-at-status`), {
    recursive: true,
  });
note('status', {
  status: readFileSync(join(stateDir, 'status'), 'utf8'),
  files: readdirSync(stateDir),
  pid,
  usd: Number(spent().toFixed(3)),
});

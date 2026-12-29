import { execFileSync, spawn, spawnSync } from 'node:child_process';
import { appendFileSync, existsSync, openSync, readFileSync } from 'node:fs';
import { join } from 'node:path';

const root = import.meta.dirname;
const home = join(root, 'userhome', '.craftory');
type Listed = {
  id: string;
  name?: string;
  pid?: number;
  status?: string;
  state?: string;
  cwd?: string;
};
type Line = { kind: string; cause?: string; shortId?: string };
const NAME = /^craftory-toy-T-007-/;
const LIMIT_MS = 480_000;
const sleep = (ms: number) => new Promise((done) => setTimeout(done, ms));
const note = (step: string, more: object = {}) => {
  const line = JSON.stringify({ at: new Date().toISOString(), step, ...more });
  appendFileSync(join(root, 'steps.jsonl'), `${line}\n`);
  console.log(line);
};
const linesOf = (file: string): Line[] =>
  existsSync(file)
    ? readFileSync(file, 'utf8')
        .split('\n')
        .slice(0, -1)
        .map((line) => JSON.parse(line))
    : [];
const journal = () => linesOf(join(home, 'journal'));
const events = () =>
  existsSync(join(home, 'events'))
    ? readFileSync(join(home, 'events'), 'utf8').split('\n').length - 1
    : 0;
const alive = (pid: number) => {
  try {
    return process.kill(pid, 0);
  } catch {
    return false;
  }
};

// The sessions of the item, and any other that lives in the toy: a copy would be one.
const listed = (): Listed[] => {
  const { stdout } = spawnSync('claude', ['agents', '--json', '--all'], {
    encoding: 'utf8',
  });
  if (!stdout) return [];
  return JSON.parse(stdout)
    .filter(
      (s: Listed) =>
        NAME.test(s.name ?? '') || (s.cwd?.includes('craftory-toy') && s.pid),
    )
    .map(({ id, name, pid, status, state, cwd }: Listed) => ({
      id,
      name,
      pid,
      status,
      state,
      cwd,
    }));
};
let last = '';
const look = () => {
  const sessions = listed();
  const live = sessions.filter(({ pid }) => pid !== undefined).length;
  const text = JSON.stringify(sessions);
  appendFileSync(
    join(root, 'looks.jsonl'),
    `${JSON.stringify({ at: new Date().toISOString(), live, sessions, events: events() })}\n`,
  );
  if (text !== last) note('listing', { live, sessions });
  last = text;
  return sessions;
};
const until = async (what: string, test: () => boolean, ms = LIMIT_MS) => {
  const end = Date.now() + ms;
  while (!test()) {
    if (Date.now() > end) throw new Error(`waited too long for ${what}`);
    look();
    await sleep(1000);
  }
};
const craftory = (label: string, ...args: string[]) => {
  const out = openSync(join(root, `${label}.txt`), 'a');
  const child = spawn(
    process.execPath,
    [
      '--no-warnings',
      join(root, '..', 'run.ts'),
      root,
      'claude',
      'gh',
      ...args,
    ],
    { stdio: ['ignore', out, out] },
  );
  const run = { pid: child.pid ?? 0, code: undefined as string | undefined };
  child.on('exit', (code, signal) => {
    run.code = `${signal ?? code}`;
    note(`craftory ${label} exited`, { by: run.code });
  });
  note(`craftory ${label} runs`, { args, pid: run.pid });
  return run;
};
const has = (kind: string, more: (event: Line) => boolean = () => true) =>
  journal().some((e) => e.kind === kind && more(e));

let session: Line | undefined;
try {
  const a = craftory('A', 'start', 'T-007');
  await until('the session line', () => has('session'));
  session = journal().find(({ kind }) => kind === 'session');
  await until('some events', () => events() >= 15);
  const b = craftory('B', 'start');
  await until('the end of A', () => a.code !== undefined, 60_000);
  await sleep(6000);
  look();
  process.kill(b.pid, 'SIGKILL');
  note('craftory B killed with SIGKILL', { events: events() });
  for (let n = 0; n < 12; n += 1) {
    await sleep(1000);
    look();
  }
  note('12 s with no craftory', {
    events: events(),
    sessionAlive: alive(listed()[0]?.pid),
  });
  const c = craftory('C', 'start');
  await until(
    'the adoption',
    () =>
      readFileSync(join(root, 'C.txt'), 'utf8').includes('already building'),
    60_000,
  );
  await sleep(8000);
  const pid = look().find(({ id }) => id === session?.shortId)?.pid;
  if (!pid) throw new Error('no pid to kill');
  const command = execFileSync('ps', ['-o', 'command=', '-p', String(pid)], {
    encoding: 'utf8',
  }).slice(0, 160);
  process.kill(pid, 'SIGKILL');
  note('session killed with SIGKILL', { pid, command, events: events() });
  const atKill = events();
  await until(
    'a session that lives again',
    () =>
      look().some(
        ({ id, pid: now }) => id === session?.shortId && now && now !== pid,
      ),
    200_000,
  );
  note('the session lives again', {
    resumedByCraftory: has('resume', (e) => e.cause === 'crash'),
  });
  await until('events after the resume', () => events() >= atKill + 6, 120_000);
  await sleep(10_000);
  look();
  if (c.code !== undefined) note('C ended before the pause');
  const p = craftory('pause', 'pause', '--now');
  await until(
    'the end of the pause',
    () => p.code !== undefined && c.code !== undefined,
    60_000,
  );
  look();
} catch (error) {
  note('FAILED', { error: (error as Error).message });
  const p = craftory('pause', 'pause', '--now');
  await sleep(15_000);
  note('cut', { by: p.code });
}
const s = craftory('status', 'status');
while (s.code === undefined) await sleep(500);
look();

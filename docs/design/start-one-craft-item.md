# Design — start-one-craft-item

> Brief: F-007 (PRJ-3, HND-1, HND-2, OBS-2). `craftory start` for one project and one item:
> launch, wait for the `status` file, read it, journal each transition. A turn end or an idle
> session never ends the run. The first bin wires `start` and `init`, and prints the lines to
> commit. Evidence: an end-to-end test against the stub (a launch, several turn ends with no
> `status`, then `FINISHED <url>` read and journaled); a second `start` while an item builds
> starts nothing. Not here: see Out of scope.
> Status: settled by R-062 to R-073; revised and pinned again

## Context

- **What exists.** Flat `src/`, every function sync, no bin. Nothing calls `launchCraft`,
  `recordRunId`, `createStateDir`, `holdsStatus`, `parseStatus` or `init` outside the tests.
- **Exports it builds on:**
  - `src/craft.ts`: `launchCraft(launch: CraftLaunch): void`, `CraftLaunch` =
    `{ claude, home, project, item, stateDir }`. It journals `launch`, then `session`.
    `recordRunId(home, fullId): void`: journals `run`, or nothing while the key is absent.
    It throws when the session has no recorded event, and `ENOENT` when no `events` file exists.
  - `src/state-dir.ts`: `createStateDir(parent): string` (the parent must exist),
    `holdsStatus(stateDir): boolean`. `src/status.ts`: `parseStatus(content): Status`.
  - `src/journal.ts`: `appendEvent`, `readJournal` (`ENOENT` when the journal is absent).
    `src/session-host.ts` guards that case itself, in `nextSequence`.
  - `src/init.ts`: `init(home, project): void`, `linesToCommit(project): readonly string[]`.
  - `src/registry.ts`: `readProjects(home)`, empty when nothing is registered.
- **Rules that bind it.** D-1 to D-4. R-002 (no port the tests do not need), R-012 (tests fake
  time, no injected clock), R-016 (journal lines are read with no check), R-017 (the home comes
  from the caller), R-020 (one journal for all projects), R-024, R-025 (this item wires `init`;
  the caller prints), R-032 (no home path read from the environment), R-033 (an entry sits at
  the root, outside `src`), R-043 (the caller gives `claude`), R-045, R-051 (ids are read from
  the journal), R-056, R-058, R-060, and R-062 to R-073 (see Settled).
- **PRD.** S1: the owner runs `craftory start` in a repository. HND-1: a turn end or an idle
  session is never the end. PRJ-2: a run's state directory sits apart from the home. NF-2:
  status written to next session in 30 s. NF-11: no poll more often than once a second. ORD-1:
  `init` and `start` arrive in M1.
- **craft** (`docs/contributing/specs/driver.md`): `status` is hard-linked into place, last, and
  never overwritten. Once seen, it is whole.
- **PB7:** `Stop` fired 5 times, 4 of them while an agent was at work. The run key was printed 4
  to 17 s after the launch. The last `Stop` came 7.7 s after the `status`.

## Requirements

1. R1. `craftory start <item>` takes the project registered at the current directory, makes a new
   state directory apart from the home, launches craft with it, and returns only once the
   directory holds a `status`.
2. R2. No hook event ends the wait.
3. R3. The status read is journaled, whatever it is. A run journals `launch` with its state
   directory, `session`, `status`, then `run` when its key was printed.
4. R4. While an item builds and its state directory holds no `status`, a second `start` throws
   and names the session and that directory. It calls no `claude`, makes no directory and writes
   no journal line.
5. R5. When that directory holds a `status`, the second `start` journals the end that was missed,
   whatever it is, then launches the item it was asked for.
6. R6. A refused launch does not block the next `start`.
7. R7. A run that ends on anything but `FINISHED` makes the command exit 1.
8. R8. `craftory init` registers a project from its flags, stores an absolute path, and prints
   the lines to commit.
9. R9. No test can reach the real `claude` or the real home, even when it forgets an argument.

## Design

```
~/toy $ craftory start T-001
craftory.ts      argv, homedir(), cwd, 'claude'              the entry: no logic
  └ src/cli.ts   home = ~/.craftory; cwd ~/toy → its Project
      └ src/start.ts
          ├ last journal line is a `session`?                its `launch` line gives run-Zz9Yy8/
          │    no `status` there → throw "an item is building: …"
          │    a `status` there  → journal += status, run    the end nobody was there to record
          ├ ~/.craftory-runs/run-a1B2c3/                     new, apart from the home
          ├ launchCraft ─────────────► journal += launch {…, stateDir}, session
          │
          │    session:  Stop   Stop   Stop      status      Stop
          │                                        │
          ├ poll 1 s:  no · no · no · no · no · no · yes     only the file is looked at
          │
          ├ the same record ─────────► journal += {"kind":"status","status":{"kind":"finished","url":…}}
          │                            journal += {"kind":"run","runId":"reverse-text"}
          └ finished → exit 0; anything else → throw → exit 1
```

### Tree

```
craftory.ts            the bin: a shebang and one call                     (new, mode 755)
package.json           + "bin": { "craftory": "craftory.ts" }
src/
  cli.ts               craftory(invocation): commands, flags, printing     (new)
  start.ts             start(run): record or refuse, launch, wait, record  (new)
  journal.ts           launch + stateDir, + { kind: 'status', status }, + readJournalSoFar
  craft.ts             launchCraft journals stateDir
  home.ts              + runsPath(home)
  state-dir.ts         + readStatus(stateDir)
  session-host.ts      nextSequence uses readJournalSoFar
test/
  session.ts           endTurn, writeStatus: what the stub's session does  (new)
  claude-stub.ts       + the mode 'finished'
  start.test.ts, cli.test.ts                                               (new)
```

### `src/start.ts`

```ts
import { mkdirSync } from 'node:fs';
import { launchCraft, recordRunId } from './craft.ts';
import { journalPath, runsPath } from './home.ts';
import { appendEvent, readJournalSoFar } from './journal.ts';
import type { Project } from './registry.ts';
import { createStateDir, holdsStatus, readStatus } from './state-dir.ts';
import { parseStatus } from './status.ts';

export type Start = {
  readonly claude: string;
  readonly home: string;
  readonly project: Project;
  readonly item: string;
};

type OpenRun = {
  readonly name: string;
  readonly fullId: string;
  readonly stateDir: string;
};

const POLL_INTERVAL_MS = 1000;

const nextPoll = (): Promise<void> =>
  new Promise((resolve) => setTimeout(resolve, POLL_INTERVAL_MS));

const openRun = (home: string): OpenRun | undefined => {
  const events = readJournalSoFar(journalPath(home));
  const last = events.at(-1);
  const launch = events.findLast((event) => event.kind === 'launch');
  if (last?.kind !== 'session' || launch === undefined) return undefined;
  return { ...last, stateDir: launch.stateDir };
};

const recordEnd = (home: string): void => {
  const run = openRun(home);
  if (run === undefined) return;
  const { name, fullId, stateDir } = run;
  if (!holdsStatus(stateDir))
    throw new Error(`an item is building: ${name}, no status in ${stateDir}`);
  const status = parseStatus(readStatus(stateDir));
  appendEvent(journalPath(home), { kind: 'status', status });
  recordRunId(home, fullId);
};

const newStateDir = (home: string): string => {
  const runs = runsPath(home);
  mkdirSync(runs, { recursive: true });
  return createStateDir(runs);
};

const statusWritten = async (stateDir: string): Promise<void> => {
  while (!holdsStatus(stateDir)) await nextPoll();
};

const refuseUnfinished = (content: string): void => {
  if (parseStatus(content).kind !== 'finished')
    throw new Error(`the run did not finish: ${content}`);
};

export const start = async (run: Start): Promise<void> => {
  const { home } = run;
  recordEnd(home);
  const stateDir = newStateDir(home);
  launchCraft({ ...run, stateDir });
  await statusWritten(stateDir);
  recordEnd(home);
  refuseUnfinished(readStatus(stateDir));
};
```

### `src/cli.ts`

```ts
import { basename, join, resolve } from 'node:path';
import { parseArgs } from 'node:util';
import { init, linesToCommit } from './init.ts';
import { type Project, readProjects } from './registry.ts';
import { start } from './start.ts';

export type Invocation = {
  readonly args: readonly string[];
  readonly claude: string;
  readonly directory: string;
  readonly userHome: string;
};

const HOME_DIRECTORY = '.craftory';
const LINE_END = '\n';
const USAGE = [
  'usage: craftory init [--name <name>] [--path <dir>] [--backlog <file>] [--prd <file>]',
  '                     [--engine <engine>] [--config <name>] [--channel <channel>]',
  '                     [--policy <action>=<verdict>]...',
  '       craftory start <item>',
].join(LINE_END);
const PROJECT_OPTIONS = {
  name: { type: 'string' },
  path: { type: 'string', default: '.' },
  backlog: { type: 'string', default: 'BACKLOG.md' },
  prd: { type: 'string' },
  engine: { type: 'string', default: 'craft' },
  config: { type: 'string' },
  channel: { type: 'string', default: 'remote-control' },
  policy: { type: 'string', multiple: true },
} as const;
const APPROVAL_SEPARATOR = '=';
const APPROVAL = /^[^=]+=[^=]+$/;

const approvalOf = (entry: string): readonly [string, string] => {
  if (!APPROVAL.test(entry))
    throw new Error(`not an <action>=<verdict> policy: ${entry}`);
  const index = entry.indexOf(APPROVAL_SEPARATOR);
  return [entry.slice(0, index), entry.slice(index + 1)];
};

const projectFrom = (args: readonly string[], directory: string): Project => {
  const { values } = parseArgs({ args: [...args], options: PROJECT_OPTIONS });
  const { name, path, policy = [], ...settled } = values;
  const checkout = resolve(directory, path);
  return {
    name: name ?? basename(checkout),
    path: checkout,
    ...settled,
    policy: Object.fromEntries(policy.map(approvalOf)),
  };
};

const projectAt = (home: string, directory: string): Project => {
  const project = readProjects(home).findLast(({ path }) => path === directory);
  if (project === undefined)
    throw new Error(`no project is registered at ${directory}`);
  return project;
};

const itemFrom = (args: readonly string[]): string => {
  const { positionals } = parseArgs({
    args: [...args],
    allowPositionals: true,
  });
  const [item, ...others] = positionals;
  if (!item || others.length > 0) throw new Error(USAGE);
  return item;
};

const runInit = (home: string, project: Project): void => {
  init(home, project);
  for (const line of linesToCommit(project)) console.log(line);
};

export const craftory = async (invocation: Invocation): Promise<void> => {
  const { claude, directory, userHome } = invocation;
  const home = join(userHome, HOME_DIRECTORY);
  const [command, ...args] = invocation.args;
  if (command === 'init') return runInit(home, projectFrom(args, directory));
  if (command === 'start') {
    const item = itemFrom(args);
    return start({ claude, home, project: projectAt(home, directory), item });
  }
  throw new Error(USAGE);
};
```

### The entry and the small changes

```ts
// craftory.ts
#!/usr/bin/env node
import { homedir } from 'node:os';
import { craftory } from './src/cli.ts';

const FIRST_ARGUMENT = 2;

await craftory({
  args: process.argv.slice(FIRST_ARGUMENT),
  claude: 'claude',
  directory: process.cwd(),
  userHome: homedir(),
});

// src/home.ts
const RUNS_SUFFIX = '-runs';
export const runsPath = (home: string): string => `${home}${RUNS_SUFFIX}`;

// src/state-dir.ts
export const readStatus = (stateDir: string): string =>
  readFileSync(join(stateDir, STATUS_FILE), 'utf8');

// src/journal.ts: the launch member gains its last field
      readonly stateDir: string;

// a fourth member of Transition, and the guard nextSequence had
  | { readonly kind: 'status'; readonly status: Status };

export const readJournalSoFar = (journal: string): readonly JournalEvent[] => {
  if (lstatSync(journal, { throwIfNoEntry: false }) === undefined) return [];
  return readJournal(journal);
};

// src/craft.ts, in launchCraft
  appendEvent(journalPath(home), {
    kind: 'launch',
    prompt,
    flags,
    approvals: project.policy,
    stateDir,
  });

// src/session-host.ts: drops its lstatSync import
const nextSequence = (journal: string): number =>
  readJournalSoFar(journal).filter(({ kind }) => kind === 'session').length +
  FIRST_SEQUENCE;
```

Notes:

- **"Building" is one line.** The last journal line is a `session`. This holds because `run` is
  written after `status`. An item that journals something during a run (F-015) must change it.
- **The state directory comes from the last `launch` line.** `launchCraft` writes `launch`, then
  `session`, so that line belongs to the open session. `launch === undefined` serves the type:
  a `session` always has a `launch` before it.
- **One `recordEnd` for both ends:** the run this `start` waited for, and the one it finds. It
  reads the open run from the journal, never from the caller. The race below relies on that.
- **`status` is journaled before `run`.** `recordRunId` can throw: no recorder, no events file,
  a half-written transcript line. The end of the run is then already recorded, and the error
  still shows.
- **When it throws for a missed run,** that `start` exits 1 and launches nothing. The journal ends
  on `status`, so the same command typed again launches. No catch: the error is seen once.
- **A missed status that is not `finished`** is journaled and not reported: only the run a `start`
  waited for makes it throw.
- **`recordRunId` is called once, at the end.** So the two traps of a caller that polls it do not
  arise: `ENOENT` or a throw right after the launch, when no event is recorded yet, and a second
  `run` line once the key is there.
- **The first look comes before the first pause.** A `status` that is already there costs no wait.
- **The entry's four inputs are required fields** of `Invocation`. A test that forgets `claude`
  or `userHome` does not compile (R9).
- **`init --path` is resolved.** The session host uses the path as a `cwd` later, from another
  directory.
- **`start` compares two strings:** the registered path and `process.cwd()`. No walk up the
  parents, no `realpath`.
- **One item, or the usage.** `start toy T-001` would else launch an item named `toy`.
- **An unknown flag, or a flag with no value,** is refused by `parseArgs` itself.
- **Errors reach the owner as Node prints them:** the message, a stack, exit 1. No catch.

### Edge behaviour

| Case | Behaviour | Why |
|---|---|---|
| `status` there at the first look | read at once | the loop tests first |
| the launch is refused (untrusted checkout) | throws; `launch` alone in the journal, an empty run directory left; the next `start` launches | R6 |
| craftory dies while it waits, session at work | the session goes on; the next `start` throws until the `status` is there | R4 |
| the same, once the session wrote its `status` | the next `start` journals `status` and `run`, then launches | R5 |
| the same, and the session died with no `status` | every `start` throws until the owner writes one: see the command below | F-016 |
| the same, and the state directory was deleted | as a session with no `status`; `mkdir` it first | |
| a second `start` within the second after the `status` | see The race below | |
| craftory dies between the CLI's launch and the `session` line | the session runs, unrecorded; the next `start` launches a second one | F-017 looks the session up by its name |
| two `start` typed within the same launch (a few seconds) | both launch; the ends are then tied to the wrong run | not observed (D-1) |
| the run key was never printed | no `run` line, no error | R-060 |
| the recorder never ran | `status` journaled, then `ENOENT` or a throw, exit 1 | not swallowed |
| the session stops with no `status` while craftory waits | waits until Ctrl-C, or until the owner writes one | F-015, F-016 |
| an ask nobody answers | waits | the run is not over |
| `start` in a directory that is not registered, a subdirectory of a checkout, or another worktree of it | throws `no project is registered at <dir>`, before any launch or journal line | R-072 |
| two project names registered at one directory | the name registered last is used; `init` again on an older name keeps its place | the registry is one object, and a key keeps its place |
| the owner enters a checkout through a symlink | found: `process.cwd()` is the physical path, and `init` with no `--path` stored that same path | pinned |
| `init --path <symlink>` | stored as typed, since `resolve` follows no link; `start` in it throws. `init` from inside the checkout repairs it | not observed (D-1) |
| `claude` not on the `PATH` | throws `spawnSync claude ENOENT`; `launch` alone in the journal | as a refused launch |
| `init` twice with one name | the record is replaced | R-026 |

The command for a session that died with no `status`. The error of `start` names the directory.
First `claude stop <short id>` if the session may still work:

```bash
printf 'BLOCKED build: closed by hand\n' > ~/.craftory-runs/run-a1B2c3/status
```

`parseStatus` reads it as `{"kind":"blocked","phase":"build","reason":"closed by hand"}`. The word
after `BLOCKED` must look like a phase, and the line must end in one newline. Any other content
frees the project too, as `unknown` or `malformed`.

### The race

The first `start` waits on `T-002`. Its `status` lands. A second `start T-003` runs before the
first one's next look, so within 1 s. Pinned, three times out of three:

```
second   T-002 is open, its `status` is there  journal += status, run
         launches T-003                        journal += launch, session
first    wakes; the open run is now T-003      throws "an item is building: toy-T-003-3", exit 1
second   goes on waiting for T-003             journal += status, run
```

- **The journal is right:** one `status` and one `run` for each item, in order.
- **Lost:** the first command's own answer. It exits 1 and names the other item, even when its
  run finished. The outcome is in the journal.
- **No code for it (D-1).** Not observed, and no state is damaged. When the second launch was
  refused, no run is open, and the first `start` ends on its own `status` as usual.
- Two reads within the same few milliseconds could still journal one `status` twice. Not seen.

### Pinned behaviour

2026-12-21 and 2026-12-22, macOS, Node 22.22.3, npm 12.2.3. The real `claude` was not run. Every
probe ran in a throwaway copy. The rows marked † are from the first sketch: what they test
did not change.

| Probe | Result |
|---|---|
| the sketch and its tests, `npm test` | green, 156 tests (31 new), 100 % lines and branches |
| Stryker on the seven files of `src` | 97.53 %. `start.ts` 97.87 %, `cli.ts` 93.85 %, `craft.ts` 98.59 %, `session-host.ts` 97.62 %, the other three 100 %. Survivors: see Test strategy |
| † `vi.useFakeTimers` with `setTimeout` from `node:timers/promises` | **not faked**: the test passes and waits 1004 ms for real. The global `setTimeout` is faked: 1 ms |
| the wait also ends on a `Stop` event (a deliberate fault) | the end-to-end test fails |
| † the bin, 4 s of waiting, one poll a second | 0.07 s of CPU in all, start-up included |
| SIGINT while it waits | Node dies of the signal; the journal holds `launch` and `session` |
| then `start T-002`, no `status` there | `an item is building: toy-T-001-1, no status in <home>-runs/run-WIj2zz`, exit 1, the same journal |
| then the command above, and `start T-002` | the journal gains `status` (`blocked`, `closed by hand`), `run`, `launch`, `session` `toy-T-002-2` |
| `start T-001` in a subdirectory | `no project is registered at <checkout>/sub`, exit 1 |
| `process.cwd()` in a directory entered through a symlink | the physical path; `PWD` holds the link. A name typed in another case (`TOY`) also gives the path on disk, `toy` |
| `path.resolve` on a symlink, then `start` in it | the link's own path is stored; `start` throws and names the physical path |
| † `npm install -g <checkout>` (a link, as `npm link`), then `craftory init` from another directory | runs; no warning; exit 0 |
| † `import.meta.dirname` through a symlink to an entry | the checkout, not the link's directory. So `RECORDER_ENTRY` is `<checkout>/record-event.ts` and `process.execPath` is the Node the shebang found |
| † `npm pack`, then `npm install -g <tarball>` | fails: `ERR_UNSUPPORTED_NODE_MODULES_TYPE_STRIPPING`. Only a linked checkout runs |

### Suggested parts

Two parts. The sketch was built whole, not part by part. A shared query goes with its first
consumer.

| Part | Files | Context |
|---|---|---|
| 1. `start` | `src/journal.ts`, `test/journal.test.ts` | the `launch` member of `Transition` gains `stateDir: string`; `Transition` gains `status`; `readJournalSoFar(journal: string): readonly JournalEvent[]`, tested on a missing journal (`[]`) and on one launch. `readJournal` still throws `ENOENT`. The literals `CRAFT_LAUNCH`, `PLAIN_LAUNCH` and `CRAFT_LAUNCH_LINE` gain the field, before `at` |
| | `src/craft.ts`, `test/craft.test.ts` | `launchCraft` journals `stateDir`, which `CraftLaunch` already holds; the `launch` literal of the `it.each` gains `stateDir: launch.stateDir` |
| | `src/session-host.ts`, `test/session-host.test.ts` | `nextSequence` as above; the literal `LAUNCH` gains `stateDir`, or `tsc` fails |
| | `src/home.ts`, `src/state-dir.ts` and their tests | `runsPath(home: string): string`, `readStatus(stateDir: string): string` |
| | `src/start.ts`, `test/start.test.ts` | `start(run: Start): Promise<void>` |
| | `test/session.ts`, `test/claude-stub.ts` | the fixtures below. `stubClaude(root, mode, fullId)` and `calls(root)` of `test/claude.ts` do not change |
| 2. the bin | `src/cli.ts`, `test/cli.test.ts` | `craftory(invocation: Invocation): Promise<void>` |
| | `craftory.ts`, `package.json`, `test/package-manifest.test.ts` | the entry, committed with mode 755; `bin`; one assertion that `bin.craftory` is `craftory.ts` |

Gate: `npm test`, then
`npx stryker run --mutate src/start.ts,src/cli.ts,src/journal.ts,src/home.ts,src/session-host.ts,src/state-dir.ts,src/craft.ts`.

## Settled

| Choice | Ruling | What a reader still needs |
|---|---|---|
| the home is `~/.craftory`, with no flag | R-062 | toy and real projects share one home and one journal. Tests pass another `userHome`, or `HOME` to a spawned entry |
| an async poll, 1 s, no limit | R-063 | the most NF-11 allows, and 1 s of NF-2's 30. A run can wait hours for an answer; Ctrl-C is the limit |
| building = the last journal line is a `session` | R-064 | a pid lock follows craftory's life, not the item's |
| `launch` holds `stateDir`; the next `start` reads a missed end | R-065 | two craftory never wait on one run; F-018 owns the adoption |
| `recordRunId` once, after the `status` | R-066 | no run id in the journal while the run goes on; F-015 will move the call |
| not `finished` → journaled, thrown, exit 1 | R-067 | the next `start` is allowed: the halt is F-014's. A `finished` prints nothing; its URL is in the journal |
| `{"kind":"status","status":{…}}` | R-068 | F-012 reads `status.url` |
| another project is refused too | R-069 | R-058 ties a run to its session by the order of the lines. F-043 changes that |
| `craftory.ts`, `parseArgs`, logic in `src/cli.ts` | R-070 | the bin runs from a linked checkout only, never from a tarball (pinned) |
| the eight flags of `init`, each optional | R-071 | with no `--policy` the project holds no approval, so craft applies its own defaults, until F-022 asks |
| `start <item>`, the project of the current directory | R-072 | see Edge behaviour for a subdirectory, two names and a symlink |
| `claude` from the `PATH`; runs in `<home>-runs` | R-073 | the first `claude` on the `PATH` wins. R-043 holds in `src/`: the caller still gives the value |

Stated, not ruled:

- `recordRunId` throws for a missed run → that `start` launches nothing; the next one does.
- Two names at one directory → the last registered. It is what the owner typed last, and the
  first would launch with older approvals.
- More than one argument to `start` → the usage.
- `readJournalSoFar` sits beside `readJournal`, whose `ENOENT` a test holds.
- The policy check is in `cli.ts`: `--policy push` would else be dropped with no word.
- `-runs` directories are never deleted.

## Test strategy

London style, real `mkdtemp` directories, the stub `claude`. No real wait: the longest new test
takes 0.6 s, all of it in child processes.

**Who does what.** `test/session.ts` is the stub's session, driven by the arguments the stub
received, so the settings craftory built are what is proven:

```
endTurn(launchArgs, fullId)      runs the settings' own Stop command through /bin/sh, a Stop
                                 payload on stdin: the real recorder writes <home>/events.
                                 The payload's transcript_path is PB7's fixture
writeStatus(launchArgs, line)    writes `status` in the settings' env.CRAFT_DRIVER_STATE
```

Two drivers use it:

- **`test/start.test.ts`, in process.** The stub in mode `ok` launches and exits. The test then
  plays the session between two polls, with `vi.useFakeTimers({ toFake: ['Date', 'setTimeout'] })`
  and `vi.advanceTimersByTimeAsync(1000)`.
- **The stub itself, in the mode `finished`.** During `--bg` it ends a turn, then writes
  `FINISHED`. `start` finds it at its first look. This is what a spawned entry needs, since no
  test can fake its clock.

`test/start.test.ts`:

- The evidence: three times, a turn ends and a poll passes; the events file grows, the journal
  holds `launch` and `session` only, and one timer is pending. Then `FINISHED` is written; at
  999 ms nothing, at 1000 ms the journal holds the four events. R1, R2, R3.
- A second `start` while the first waits: it throws and names the session and its state
  directory; two calls to the stub in all, the same journal, one run directory. R4.
- A run nobody waits for, made by `launchCraft` alone after a first run that ended. Its `status`
  is `FINISHED`, or `BLOCKED`: the eight last events are its own four, then the four of the item
  asked for. R5. No `status`: throws, nothing starts. R4. The events file is gone: the first
  `start` throws `ENOENT` with `status` journaled, the second launches.
- After a run that ended, and after a refused launch: the next `start` launches. R6.
- `it.each` on `BLOCKED`, `YIELDED`, an unknown verb and a malformed line: journaled as parsed,
  the run id recorded, then thrown. R3, R7.

The stub is one file in the test's directory: a second `stubClaude` replaces the first. So a test
writes the mode it needs just before each launch.

`test/cli.test.ts`, `craftory(...)` in process with `console.log` spied:

- `init` with no flag, and with every flag and a relative path: the record in full, the lines
  printed. A policy with no action or no verdict, or two `=`: it throws and makes no home. R8.
- `start` with two registered projects: the stub ran in the checkout of the current directory. R1.
  Two names at that directory: the last one names the session. Only the parent registered: it
  throws and names the directory. `it.each` on argument lists that give the usage, one with two
  arguments to `start`.
- **The entry**, spawned with the running Node and an environment of `HOME` and `PATH` only, both
  the test's directory: `init`, then `start` in the mode `finished`; the printed lines, and the
  four journal kinds. It proves the default home and the `claude` name. R9. Spawned in a directory
  that is not registered: it exits 1. R7. Each spawn has a timeout, since vitest cannot interrupt a
  synchronous call.

### Mutants of the wait

| Mutant | Killed by |
|---|---|
| `while (true)` | the run never settles: the test times out |
| `while (false)`, or no `!` | `recordEnd` finds no `status` and throws at once |
| the pause resolves at once | the loop never yields to the timers: the test times out |
| another interval (Stryker mutates no number) | the check at 999 ms, then at 1000 ms |
| `setTimeout` taken from `node:timers/promises` | the pending timer count is 0; without that check the test passes and waits for real |
| the wait ends on a `Stop` | the pending timer count is 0, and `start` throws |
| `find` in place of `findLast` on the launches | the run nobody waits for: the first run's `status` is read for it |
| no `recordEnd` after the wait | every test that reads the end in the journal |

Survivors on the sketch, 7: three lines of the usage text and its separator (not worth a test);
the known `encoding` one; the known default of `stdoutOf` in `craft.ts`; and
`launch === undefined` made `false`, which serves the type.

No property test: `parseStatus` has its own tests, and nothing else here is parsed.

## Out of scope

- The live run with the real CLI: F-008.
- The PR checked with the VCS host, the next item, a stale state directory refused: F-012.
- Several projects at once: F-043.
- The halt on a blocked item or an unknown verb, `pause`, `skip`: F-014.
- Liveness and the listing: F-015. Stops and the resume after a crash: F-016.
- A crash inside a launch: F-017. A restart that adopts the session: F-018.
- Approvals asked at `init`: F-022.

# Design — start-one-craft-item

> Brief: F-007 (PRJ-3, HND-1, HND-2, OBS-2). `craftory start` for one project and one item:
> launch, wait for the `status` file, read it, journal each transition. A turn end or an idle
> session never ends the run. The first bin wires `start` and `init`, and prints the lines to
> commit. Evidence: an end-to-end test against the stub (a launch, several turn ends with no
> `status`, then `FINISHED <url>` read and journaled); a second `start` while an item builds
> starts nothing. Not here: see Out of scope.
> Status: draft → self-reviewed ×2 (12 open candidates; the body follows the recommendations)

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
  time, no injected clock), R-017 (the home comes from the caller), R-020 (one journal for all
  projects), R-024, R-025 (this item wires `init`; the caller prints), R-032 (no home path read
  from the environment), R-033 (an entry sits at the root, outside `src`), R-043 (the caller
  gives `claude`), R-045, R-051 (ids are read from the journal), R-056, R-058, R-060.
- **PRD.** HND-1: a turn end or an idle session is never the end. PRJ-2: a run's state directory
  sits apart from the home. NF-2: status written to next session in 30 s. NF-11: no poll more
  often than once a second. ORD-1: `init` and `start` arrive in M1.
- **craft** (`docs/contributing/specs/driver.md`): `status` is hard-linked into place, last, and
  never overwritten. Once seen, it is whole.
- **PB7:** `Stop` fired 5 times, 4 of them while an agent was at work. The run key was printed 4
  to 17 s after the launch. The last `Stop` came 7.7 s after the `status`.

## Requirements

1. R1. `craftory start <project> <item>` makes a new state directory apart from the home,
   launches craft with it, and returns only once the directory holds a `status`.
2. R2. No hook event ends the wait.
3. R3. The status read is journaled, whatever it is. A run journals `launch`, `session`,
   `status`, then `run` when its key was printed.
4. R4. While an item builds, a second `start` throws and names the session. It calls no
   `claude`, makes no directory and writes no journal line.
5. R5. A refused launch does not block the next `start`.
6. R6. A run that ends on anything but `FINISHED` makes the command exit 1.
7. R7. `craftory init` registers a project from its flags, stores an absolute path, and prints
   the lines to commit.
8. R8. No test can reach the real `claude` or the real home, even when it forgets an argument.

## Design

```
$ craftory start toy T-001
craftory.ts      argv, homedir(), cwd, 'claude'              the entry: no logic
  └ src/cli.ts   home = ~/.craftory; 'toy' → its Project
      └ src/start.ts
          ├ last journal line is a `session`? → throw "an item is building: toy-T-001-1"
          ├ ~/.craftory-runs/run-a1B2c3/                     new, apart from the home
          ├ launchCraft ─────────────► journal += launch, session
          │
          │    session:  Stop   Stop   Stop      status      Stop
          │                                        │
          ├ poll 1 s:  no · no · no · no · no · no · yes     only the file is looked at
          │
          ├ parseStatus ─────────────► journal += {"kind":"status","status":{"kind":"finished","url":…}}
          ├ recordRunId ─────────────► journal += {"kind":"run","runId":"reverse-text"}
          └ finished → exit 0; anything else → throw → exit 1
```

### Tree

```
craftory.ts            the bin: a shebang and one call                     (new, mode 755)
package.json           + "bin": { "craftory": "craftory.ts" }
src/
  cli.ts               craftory(invocation): commands, flags, printing     (new)
  start.ts             start(run): refuse, launch, wait, record            (new)
  journal.ts           + { kind: 'status', status }, + readJournalSoFar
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

type OpenSession = { readonly name: string; readonly fullId: string };

const POLL_INTERVAL_MS = 1000;

const nextPoll = (): Promise<void> =>
  new Promise((resolve) => setTimeout(resolve, POLL_INTERVAL_MS));

const openSession = (home: string): OpenSession | undefined => {
  const last = readJournalSoFar(journalPath(home)).at(-1);
  return last?.kind === 'session' ? last : undefined;
};

const refuseWhileBuilding = (home: string): void => {
  const building = openSession(home);
  if (building !== undefined)
    throw new Error(`an item is building: ${building.name}`);
};

const newStateDir = (home: string): string => {
  const runs = runsPath(home);
  mkdirSync(runs, { recursive: true });
  return createStateDir(runs);
};

const statusWritten = async (stateDir: string): Promise<void> => {
  while (!holdsStatus(stateDir)) await nextPoll();
};

const recordEnd = (home: string, content: string): void => {
  const session = openSession(home);
  const status = parseStatus(content);
  appendEvent(journalPath(home), { kind: 'status', status });
  if (session !== undefined) recordRunId(home, session.fullId);
  if (status.kind !== 'finished')
    throw new Error(`the run did not finish: ${content}`);
};

export const start = async (run: Start): Promise<void> => {
  const { home } = run;
  refuseWhileBuilding(home);
  const stateDir = newStateDir(home);
  launchCraft({ ...run, stateDir });
  await statusWritten(stateDir);
  recordEnd(home, readStatus(stateDir));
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
  '       craftory start <project> <item>',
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

const registeredProject = (home: string, name: string): Project => {
  const project = readProjects(home).find(
    (registered) => registered.name === name,
  );
  if (project === undefined) throw new Error(`no registered project: ${name}`);
  return project;
};

const runInit = (home: string, project: Project): void => {
  init(home, project);
  for (const line of linesToCommit(project)) console.log(line);
};

const runStart = async (
  home: string,
  claude: string,
  args: readonly string[],
): Promise<void> => {
  const { positionals } = parseArgs({
    args: [...args],
    allowPositionals: true,
  });
  const [name, item] = positionals;
  if (!name || !item) throw new Error(USAGE);
  await start({ claude, home, project: registeredProject(home, name), item });
};

export const craftory = async (invocation: Invocation): Promise<void> => {
  const { claude, directory, userHome } = invocation;
  const home = join(userHome, HOME_DIRECTORY);
  const [command, ...args] = invocation.args;
  if (command === 'init') return runInit(home, projectFrom(args, directory));
  if (command === 'start') return runStart(home, claude, args);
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

// src/journal.ts: a fourth member of Transition, and the guard nextSequence had
  | { readonly kind: 'status'; readonly status: Status };

export const readJournalSoFar = (journal: string): readonly JournalEvent[] => {
  if (lstatSync(journal, { throwIfNoEntry: false }) === undefined) return [];
  return readJournal(journal);
};

// src/session-host.ts: drops its lstatSync import
const nextSequence = (journal: string): number =>
  readJournalSoFar(journal).filter(({ kind }) => kind === 'session').length +
  FIRST_SEQUENCE;
```

Notes:

- **"Building" is one line.** The last journal line is a `session`. This holds because `run` is
  written after `status`. An item that journals something during a run (F-015) must change it.
- **`status` is journaled before `run`.** `recordRunId` can throw: no recorder, no events file,
  a half-written transcript line. The end of the run is then already recorded, the next
  `start` is free, and the error still shows.
- **`recordRunId` is called once, at the end.** So the two traps of a caller that polls it do not
  arise: `ENOENT` or a throw right after the launch, when no event is recorded yet, and a second
  `run` line once the key is there.
- **The first look comes before the first pause.** A `status` that is already there costs no wait.
- **The entry's four inputs are required fields** of `Invocation`. A test that forgets `claude`
  or `userHome` does not compile (R8).
- **`init --path` is resolved.** The session host uses the path as a `cwd` later, from another
  directory.
- **An unknown flag, or a flag with no value,** is refused by `parseArgs` itself.
- **Errors reach the owner as Node prints them:** the message, a stack, exit 1. No catch.

### Edge behaviour

| Case | Behaviour | Why |
|---|---|---|
| `status` there at the first look | read at once | the loop tests first |
| the launch is refused (untrusted checkout) | throws; `launch` alone in the journal, an empty run directory left; the next `start` launches | R5 |
| craftory dies while it waits | the session goes on; the journal ends on `session`; see candidate 3 | F-018 |
| craftory dies between the CLI's launch and the `session` line | the session runs, unrecorded; the next `start` launches a second one | F-017 looks the session up by its name |
| two `start` typed within the same launch (a few seconds) | both launch | not observed (D-1) |
| the run key was never printed | no `run` line, no error | R-060; candidate 5 |
| the recorder never ran | `status` journaled, then `ENOENT` or a throw, exit 1 | not swallowed |
| the session stops with no `status` | waits until Ctrl-C | F-015, F-016 |
| an ask nobody answers | waits | the run is not over |
| `start` with an unknown project | throws and names it, before any launch | |
| `claude` not on the `PATH` | throws `spawnSync claude ENOENT`; `launch` alone in the journal | as a refused launch |
| `init` twice with one name | the record is replaced | R-026 |

### Pinned behaviour

2026-12-21, macOS, Node 22.22.3, npm 12.2.3. The real `claude` was not run. Every probe ran in a
throwaway copy.

| Probe | Result |
|---|---|
| the sketch and its tests, `npm test` | green, 146 tests (21 new), 100 % lines, 72 of 73 branches |
| Stryker on the six files of `src` | 96.46 %. `start.ts` 97.22 %, `cli.ts` 93.55 %, `home.ts` and `state-dir.ts` 100 %. Survivors: see Test strategy |
| `vi.useFakeTimers` with `setTimeout` from `node:timers/promises` | **not faked**: the test passes and waits 1004 ms for real. The global `setTimeout` is faked: 1 ms |
| the wait also ends on a `Stop` event (a deliberate fault) | the end-to-end test fails |
| the bin, 4 s of waiting, one poll a second | 0.07 s of CPU in all, start-up included |
| SIGINT while it waits | Node dies of the signal; the journal holds `launch` and `session` |
| then `start` again | `an item is building: toy-T-001-1`, exit 1 |
| then the session writes its `status`, and `start` again | **still refused**: nobody journaled that status |
| then a `status` line appended to the journal by hand | `start` launches `toy-T-001-2` |
| `npm install -g <checkout>` (a link, as `npm link`), then `craftory init` from another directory | runs; no warning; exit 0 |
| `import.meta.dirname` through a symlink to an entry | the checkout, not the link's directory. So `RECORDER_ENTRY` is `<checkout>/record-event.ts` and `process.execPath` is the Node the shebang found |
| `npm pack`, then `npm install -g <tarball>` | fails: `ERR_UNSUPPORTED_NODE_MODULES_TYPE_STRIPPING`. Only a linked checkout runs |

From PB2 and PB7, on the session listing: `state` is `done` 16 to 33 s after a `Stop` in one run,
`working` 67 to 79 s after one in another, and `done` while an ended session is still there.

### Suggested parts

Two parts. The sketch was built whole, not part by part. A shared query goes with its first
consumer; its own unit tests, and the `bin` assertion, are not in the sketch.

| Part | Files | Context |
|---|---|---|
| 1. `start` | `src/journal.ts`, `test/journal.test.ts` | `Transition` gains `status`; `readJournalSoFar(journal: string): readonly JournalEvent[]`; a test on a missing journal: `[]`. `readJournal` still throws `ENOENT` |
| | `src/session-host.ts` | `nextSequence` as above; its tests do not change |
| | `src/home.ts`, `src/state-dir.ts` and their tests | `runsPath(home: string): string`, `readStatus(stateDir: string): string` |
| | `src/start.ts`, `test/start.test.ts` | `start(run: Start): Promise<void>` |
| | `test/session.ts`, `test/claude-stub.ts` | the fixtures below. `stubClaude(root, mode, fullId)` and `calls(root)` of `test/claude.ts` do not change |
| 2. the bin | `src/cli.ts`, `test/cli.test.ts` | `craftory(invocation: Invocation): Promise<void>` |
| | `craftory.ts`, `package.json`, `test/package-manifest.test.ts` | the entry, committed with mode 755; `bin`; one assertion that `bin.craftory` is `craftory.ts` |

Gate: `npm test`, then
`npx stryker run --mutate src/start.ts,src/cli.ts,src/journal.ts,src/home.ts,src/session-host.ts,src/state-dir.ts`.

## Decision candidates

The first six are the owner's by the brief.

| # | Choice | Alternatives (≤3) | Recommendation | Why |
|---|---|---|---|---|
| 1 | Where the home lives by default. **Completes R-017** | (a) `~/.craftory`, with no flag: the entry passes `homedir()`, `cli.ts` joins the name. (b) the same, plus `--home <dir>`. (c) the platform's own place: `~/Library/Application Support/craftory`, or XDG | (a) | One constant. Tests pass another `userHome`, or `HOME` to a spawned entry. The cost: a toy project and real ones share one home and one journal. (b) adds a flag to every command, to resolve to an absolute path (the recorder runs in another directory), and nobody has asked for it. (c) needs a branch per platform (NF-8). `CRAFTORY_HOME` stays refused (R-032, D-3) |
| 2 | How `start` waits | (a) async poll, 1 s, no limit. (b) `fs.watch` on the state directory, plus a first look. (c) sync poll, with the pause given as an argument | (a) | One `lstat` a second: the most NF-11 allows, and 1 s of NF-2's 30. No limit, since a run can wait hours for an answer; Ctrl-C is the limit. Tests fake `setTimeout`, with no seam. The cost: `start` is the first async function. (b) detects at once, which nobody needs, and a missed event waits for ever, so it needs a poll beside it. (c) keeps all sync, and needs an injected pause that R-012 refused for the clock. A longer interval (5 s) saves nothing that was measured |
| 3 | How a second `start` knows an item is building | (a) the journal: its last line is a `session`. (b) a lock file with craftory's pid. (c) the listing, `claude agents --json --all` | (a) | See the table below. (b) follows craftory's life, not the item's: after a crash it frees the project while the session still works. (c) needs a meaning for `state`, and PB2 and PB7 saw `working` and `done` both after a turn end; F-015 owns that |
| 4 | How the owner gets unstuck after a crash or Ctrl-C while it waits | (a) by hand: one line appended to the journal. (b) the `launch` event also holds `stateDir`; the next `start` first journals a status that was missed, then goes on. (c) `start` on the open item waits for it again | (a) | D-1, and F-018 owns the adoption. **Its cost is real:** F-018 comes after the MVP line, so until then every Ctrl-C blocks `start` for good, even once the PR is merged, and the run's `FINISHED` is never journaled. (b) is a field and about 6 lines (estimate, not built): the project frees itself once the status is there, and the owner of a dead session writes that `status` file himself. Take (b) if you expect to press Ctrl-C before F-018: lines written without the field cannot be fixed later (D-1's counter-case). (c) is F-018, and lets two craftory wait on one run |
| 5 | When `recordRunId` is called | (a) once, after the status is journaled. (b) at each poll until the id is there. (c) once, before the status is journaled | (a) | The key was printed long before, so one call is enough. If it never appears there is no `run` line and nothing else changes: the status decides. The cost: the journal has no run id while the run goes on, nor after a crash; F-015 reads the run record during a run and will move the call. (b) reads the whole events file and transcript each second, and must tell "not yet" from a fault. (c) reads in order, but a throw loses the status and leaves the project stuck |
| 6 | What `start` does on `blocked`, `yielded`, `unknown`, `malformed` | (a) journals it, throws `the run did not finish: <line>`, exit 1. (b) journals it, prints it, exit 0. (c) one exit code per kind | (a) | One `if`. A script sees the difference. The next `start` is allowed: the halt is F-014's. A `FINISHED` prints nothing and exits 0; the URL is in the journal. The costs: a stack trace for a normal outcome, and a silent success. (b) hides a blocked run from a script. (c) has no reader |
| 7 | The shape of the status event | (a) `{"kind":"status","status":{"kind":"finished","url":…}}`. (b) `{"kind":"status","line":"FINISHED …"}`. (c) the status itself: `{"kind":"finished","url":…}` | (a) | One new kind, and F-012 reads `status.url`. (b) is parsed again by each reader. (c) is the shortest, and adds five kinds, of which `blocked` and `finished` will read like item states (F-013, F-014) |
| 8 | What a second `start` on **another** project does | (a) it is refused too: one item at a time in the home. (b) it starts; `launch` or `session` gains `project`. **(b) re-opens R-046, and R-058 with it** | (a) | No new field. R-058 ties a run to its session by the order of the lines, which breaks as soon as two items build. F-043 delivers parallel projects. The cost: lines written before F-043 carry no project |
| 9 | The bin | (a) `craftory.ts` at the root, `node:util` `parseArgs`, logic in `src/cli.ts`. (b) `src/cli.ts` is the bin. (c) hand-written parsing | (a) | R-033 and D-4 as they stand. `parseArgs` is built in and refuses an unknown flag. (b) mixes the entry and the logic, and a spawned test shows Stryker nothing. (c) is more code. The cost of a `.ts` bin: it runs from a linked checkout only, never from a tarball (pinned); the package is private |
| 10 | The flags of `init` | (a) all eight, each with a default: `--name` (the directory's name), `--path` (`.`), `--backlog` (`BACKLOG.md`), `--prd` (none), `--engine` (`craft`), `--config` (none), `--channel` (`remote-control`), `--policy <action>=<verdict>`, repeated (none). (b) only `--config` and `--policy`; the rest fixed. (c) all eight required | (a) | PRJ-1 lists the eight. `craftory init --policy push=always` is enough for a usual checkout. With no `--policy` the project holds no approval, so craft applies its own defaults, until F-022 asks. (b) saves five lines of a table and cannot register a second name or file. (c) is long to type |
| 11 | How `start` picks the project | (a) by name: `craftory start toy T-001`. (b) from the current directory: `craftory start T-001`. (c) both | (a) | One lookup by the registry's key, from any directory. (b) is shorter to type and must match a subdirectory or a symlink to a registered path. (c) is both costs |
| 12 | Where `claude` and the run directories come from. **The first half re-opens what R-043 refused, for the bin only** | (a) the entry gives the name `claude`, which the OS finds on the `PATH`; runs live in `<home>-runs`. (b) `init --claude <path>` stores an absolute path; same runs. (c) as (a), with the runs in the OS temporary directory | (a) | R-043 holds in `session-host.ts`: the caller still gives the value, and the lookup is `execvp`'s. The cost: the first `claude` on the `PATH` wins, and this machine has two installs. (b) is exact, and goes stale when the CLI moves. The home itself cannot hold the runs (PRJ-2). (c) loses a `status` when the OS cleans up |

What each source of candidate 3 says, case by case:

| Case | (a) journal | (b) lock with a pid | (c) listing |
|---|---|---|---|
| craftory waits | refused | refused | refused while `state` is `working` |
| Ctrl-C or crash, session at work | refused: right | pid dead: **a second session starts** | refused: right |
| Ctrl-C or crash, then the session ends | refused: wrong, until a line is added | starts: right | depends on `state`: `working` was seen after a turn end |
| a refused launch | starts | starts, if the lock is removed on a throw | starts |
| two `start` within one launch | both launch | one launches | both launch |
| to get unstuck | the line below | delete the file, if the pid was reused | `claude stop <short id>` |

The line, pinned. First `claude stop <short id>` if the session still works:

```bash
echo '{"kind":"status","status":{"kind":"unknown","line":"closed by hand"},"at":"2026-12-21T22:00:00.000Z"}' >> ~/.craftory/journal
```

Stated, not asked: `status` before `run` in the journal; `readJournalSoFar` beside `readJournal`,
whose `ENOENT` a test holds; the policy check in `cli.ts`, since `--policy push` would else be
dropped with no word; `-runs` directories are never deleted.

## Test strategy

London style, real `mkdtemp` directories, the stub `claude`. No real wait: the longest new test
takes 0.4 s, all of it in child processes.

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
- A second `start` while the first waits: it throws and names the session; two calls to the stub
  in all, the same journal, one run directory. R4.
- After a run that ended, and after a refused launch: the next `start` launches. R5.
- `it.each` on `BLOCKED`, `YIELDED`, an unknown verb and a malformed line: journaled as parsed,
  the run id recorded, then thrown. R3, R6.

`test/cli.test.ts`, `craftory(...)` in process with `console.log` spied:

- `init` with no flag, and with every flag and a relative path: the record in full, the lines
  printed. A policy with no action or no verdict, or two `=`: it throws and makes no home. R7.
- `start` with two registered projects: the stub ran in the second's checkout. An unknown name.
  `it.each` on argument lists that give the usage.
- **The entry**, spawned with the running Node and an environment of `HOME` and `PATH` only, both
  the test's directory: `init`, then `start` in the mode `finished`; the printed lines, and the
  four journal kinds. It proves the default home, the `claude` name and the `await`. R8.

### Mutants of the wait

| Mutant | Killed by |
|---|---|
| `while (true)` | the run never settles: the test times out |
| `while (false)`, or no `!` | `readStatus` throws `ENOENT` at once |
| the pause resolves at once | the loop never yields to the timers: the test times out |
| another interval (Stryker mutates no number) | the check at 999 ms, then at 1000 ms |
| `setTimeout` taken from `node:timers/promises` | the pending timer count is 0; without that check the test passes and waits for real |
| the wait ends on a `Stop` | the first `kinds` check, or `ENOENT` |

Survivors on the sketch, 7: three lines of the usage text and its separator (not worth a test);
the known `encoding` one; an array with a non-event in place of `[]`, which has no `kind`; and
`if (session !== undefined)` made `true`. That guard serves the type, and one real case: the owner
closed the run by hand while `start` still waited.

No property test: `parseStatus` has its own tests, and nothing else here is parsed.

## Out of scope

- The live run with the real CLI: F-008.
- The PR checked with the VCS host, the next item, a stale state directory refused: F-012.
- Several projects at once: F-043.
- The halt on a blocked item or an unknown verb, `pause`, `skip`: F-014.
- Liveness and the listing: F-015. Stops and the resume after a crash: F-016.
- A crash inside a launch: F-017. A restart that adopts the session: F-018.
- Approvals asked at `init`: F-022.

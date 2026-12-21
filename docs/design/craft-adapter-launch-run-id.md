# Design — craft-adapter-launch-run-id

> Brief: F-006 (HND-2, HND-8). The craft adapter: launch `/craft:run` with the project's
> `--policy` flags, `--config` when there is one, and the item id; pass `CRAFT_DRIVER_STATE`
> through the settings env only; record the run id from the run key in the session's
> transcript. Evidence: tests against the stub on the prompt, the settings and the
> environment of a launch; PB7's transcript fixture gives its run id. Not here:
> `--boundaries` and the join prompt (M5), approvals asked at `init` and the `=never` flags
> (F-022), the bin, `start` and the wait for a status (F-007).
> Status: draft → self-reviewed ×2 (9 open candidates; the body follows the recommendations)

## Context

- **What exists.** Flat `src/`, no `bin`, no runtime dependency. This design adds one file,
  `src/craft.ts`, and changes a few lines in four.
- **Exports it builds on:**
  - `src/session-host.ts`: `launchSession(launch: Launch): void`, `Launch` =
    `{ claude, home, project, purpose, prompt, settings }`. It appends the `session` event
    and keeps the journal's file name private (`JOURNAL_FILE`).
  - `src/session-settings.ts`: `sessionSettings(home, stateDir): SessionSettings`,
    `{ env: { CRAFTORY_STATE_DIR }, hooks }`.
  - `src/journal.ts`: `Transition` (`launch` with `prompt`, `flags`, `approvals`: no writer
    yet; `session`), `appendEvent(journal, transition)`, `readJournal(journal)`.
  - `src/recorder.ts`: `readEvents(home)`, each `{ at, payload }`; `payload` is
    `Record<string, unknown>` and carries `session_id` and `transcript_path`.
  - `src/registry.ts`: `Project`, with `policy` a flat map and `config?` (R-027).
  - `src/state-dir.ts`: `createStateDir(parent)`. The caller calls it, not this item.
- **Rules that bind it.** D-1 (smallest code), D-2 (a command returns nothing), D-3 and its
  counter-case (the settings env carries what another program must read there). R-002,
  R-042 (no port before a test needs one), R-014 (`flags` are the argv tokens), R-015 (the
  journal functions take a path), R-017 and R-038 (home functions take the home and join a
  fixed name), R-035, R-036 (the env variable and its test), R-045 (only `session` events
  count in a name's number), R-046, R-048 (environment unchanged), R-051, R-052.
- **PRD.** HND-2: `CRAFT_DRIVER_STATE` through the settings env, never exported. HND-8: a
  new state directory per run; the run id comes from the run key in the transcript. SCH-3:
  the prompt is built from ids and craftory's own policy. HND-5: a hand-off is journaled
  before it is carried out. HND-6, OBS-2: every launch is in the journal with its prompt,
  flags and approvals. SAF-7: craftory adds its settings and removes none.
- **craft.** `docs/contributing/specs/driver.md`, "Activation": an absolute path to an
  existing, writable directory; an export in a shell that starts the background service
  leaks into every later session. `skills/run/SKILL.md` step 0a: `--policy` and `--config`
  are read anywhere in the input; the rest is the brief.
- **PB7** (`docs/probes/PB7.md`, CLI 2.1.354): the prompt shape, the settings env reaching
  the Bash tool, one `transcript_path` for the whole run.

## Requirements

1. R1. A launch's prompt is `/craft:run`, one `--policy <action>=<verdict>` per entry of the
   project's policy in its own order, `--config <name>` when the project has one, then the
   item id, joined by single spaces.
2. R2. A launch's settings are `sessionSettings(home, stateDir)`, whose `env` is exactly
   `{ CRAFT_DRIVER_STATE: <stateDir> }`.
3. R3. craftory puts no `CRAFT_DRIVER_STATE` in the environment of the launch.
4. R4. A launch leaves two journal lines: `launch` (prompt, flags, approvals), then
   `session`. A launch that fails leaves the first one only, and throws.
5. R5. The run id is the id of the first run key that opens a line of a tool's stdout in the
   session's transcript. It is journaled as `{"kind":"run","runId":…,"at":…}`.
6. R6. A transcript with no run key yet leaves the journal untouched. A session with no
   recorded event throws, and names the session.

## Design

```
caller (a test now, `start` in F-007)
  launchCraft({ claude, home, project, item: 'T-001', stateDir: '<state>' })
    │  flags    ['--policy','push=always','--config','toy']
    │  prompt   '/craft:run --policy push=always --config toy T-001'
    ├─ <home>/journal += {"kind":"launch","prompt":…,"flags":[…],"approvals":{"push":"always"},"at":…}
    └─ launchSession({ purpose: 'T-001', prompt, settings: sessionSettings(home, '<state>') })
         claude --bg --name toy-T-001-1 --settings '{"env":{"CRAFT_DRIVER_STATE":"<state>"},"hooks":…}' '<prompt>'
         <home>/journal += {"kind":"session",…,"fullId":"92888960-…","at":…}

  recordRunId(home, '92888960-…')                                     later, when the caller asks
    ├─ <home>/events   first payload with session_id 92888960-…  → transcript_path
    ├─ <transcript>    toolUseResult.stdout, line by line of the JSONL
    │                    reverse-text@2026-12-21T19:45:12Z <ledger path>
    │                    └── run id ─┘
    └─ <home>/journal += {"kind":"run","runId":"reverse-text","at":…}
```

### `src/` tree

```
src/
  craft.ts             launchCraft, recordRunId, type CraftLaunch       (new)
  home.ts              + journalPath(home)
  journal.ts           Transition: + { kind: 'run', runId }             (type only)
  session-host.ts      uses journalPath, drops its JOURNAL_FILE
  session-settings.ts  the constant's value: CRAFT_DRIVER_STATE         (candidate 1)
test/
  claude.ts            stubClaude, calls: moved out of session-host.test.ts   (new)
  claude-stub.ts       + the names of its environment variables in the record
  craft.test.ts        (new)
```

### `src/craft.ts`

```ts
import { readFileSync } from 'node:fs';
import { journalPath } from './home.ts';
import { appendEvent } from './journal.ts';
import { readEvents } from './recorder.ts';
import type { Project } from './registry.ts';
import { launchSession } from './session-host.ts';
import { sessionSettings } from './session-settings.ts';

export type CraftLaunch = {
  readonly claude: string;
  readonly home: string;
  readonly project: Project;
  readonly item: string;
  readonly stateDir: string;
};

type TranscriptEntry = {
  readonly toolUseResult?: { readonly stdout?: string };
};

const RUN_COMMAND = '/craft:run';
const WORD_SEPARATOR = ' ';
const LINE_END = '\n';
const RUN_KEY = /^([a-z0-9][a-z0-9-]*)@\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}Z /m;

const flagsOf = ({ policy, config }: Project): readonly string[] => [
  ...Object.entries(policy).flatMap(([action, verdict]) => [
    '--policy',
    `${action}=${verdict}`,
  ]),
  ...(config === undefined ? [] : ['--config', config]),
];

export const launchCraft = (launch: CraftLaunch): void => {
  const { claude, home, project, item, stateDir } = launch;
  const flags = flagsOf(project);
  const prompt = [RUN_COMMAND, ...flags, item].join(WORD_SEPARATOR);
  appendEvent(journalPath(home), {
    kind: 'launch',
    prompt,
    flags,
    approvals: project.policy,
  });
  launchSession({
    claude,
    home,
    project,
    purpose: item,
    prompt,
    settings: sessionSettings(home, stateDir),
  });
};

const transcriptOf = (home: string, fullId: string): string => {
  const path = readEvents(home).find(
    ({ payload }) => payload.session_id === fullId,
  )?.payload.transcript_path;
  if (typeof path !== 'string')
    throw new Error(`no recorded transcript for the session ${fullId}`);
  return path;
};

const stdoutOf = (line: string): string => {
  const entry: TranscriptEntry = JSON.parse(line);
  return entry.toolUseResult?.stdout ?? '';
};

const runIdIn = (transcript: string): string | undefined =>
  readFileSync(transcript, 'utf8')
    .split(LINE_END)
    .filter((line) => line !== '')
    .map((line) => RUN_KEY.exec(stdoutOf(line))?.[1])
    .find((runId) => runId !== undefined);

export const recordRunId = (home: string, fullId: string): void => {
  const runId = runIdIn(transcriptOf(home, fullId));
  if (runId === undefined) return;
  appendEvent(journalPath(home), { kind: 'run', runId });
};
```

### The other files

```ts
// src/home.ts
const JOURNAL_FILE = 'journal';
export const journalPath = (home: string): string => join(home, JOURNAL_FILE);

// src/journal.ts, a third member of Transition; no runtime change
  | { readonly kind: 'run'; readonly runId: string };

// src/session-host.ts
const journal = journalPath(launch.home);

// src/session-settings.ts
const STATE_DIR_VARIABLE = 'CRAFT_DRIVER_STATE';
```

Notes:

- **`journalPath` is in `home.ts`.** Two files now need `<home>/journal`. The journal
  functions still take a path (R-015).
- **`approvals` is `project.policy`** as registered, whatever its verdicts. Which verdicts a
  project holds is F-022's matter.
- **An absent action gets no flag.** craft then applies its own manifest or default.
- **No quoting in the prompt.** craft splits it on spaces. Actions, verdicts, config names and
  item ids hold none today.
- **`project.engine` is not read.** One engine exists; the caller picks the function.
- **The transcript path** is taken from the first recorded event of the session. In PB7 all
  217 payloads carry the one `SessionStart` gave, so no filter on the event name is needed:
  a spike with that filter left its mutant alive.
- **Typed with no runtime check**, as R-016 does. A `toolUseResult` that is a string (a failed
  call) has no `stdout`, so it counts as empty.
- **Calling `recordRunId` twice** journals the run twice. The caller calls it once per run.

### Which text is the run key

Only `toolUseResult.stdout` is read: what a command printed. The `tool_use` that names
`craft-runs`, a prompt and an agent's report are never looked at.

PB7 and the brief say the key **opens** the stdout. That is true of PB7's run and not of every
run. The model may put other commands before `run-ledger.sh open` in the same Bash call:

```
ls: .claude/craft-memory.md: No such file or directory
some-topic@2026-12-06T21:52:03Z <repo>/.git/craft-runs/some-topic.md
```

Measured read-only on the owner's machine, on every session transcript that holds a
successful `run-ledger.sh open` with its `resolve` append: 90 runs.

| Rule | Right | No key | Wrong run |
|---|---|---|---|
| the key opens the stdout | 78 | 12 | 0 |
| **the first key that opens a line of the stdout** | **90** | 0 | 0 |
| the same, with `/craft-runs/<same id>.md` after it | 90 | 0 | 0 |

- **The first match counts.** A run opens its ledger in its resolve step, before it does any
  work. A key printed later can be another run's: a session that tests craft prints some.
- **The third rule adds nothing** to the second, so its extra pattern is left out.
- The run id grammar and the UTC stamp are craft's own (`RUN_KEY_PATTERN` in its
  `scripts/run-ledger.sh`).

### Edge behaviour

| Case | Behaviour | Why |
|---|---|---|
| empty policy, no config | `/craft:run T-001`, `flags: []` | R1 |
| the launch fails (untrusted checkout) | throws; the journal holds `launch` and no `session` | R4, candidate 4 |
| the key is not printed yet, or craft stopped before `open` | nothing journaled, no throw | the first 17 s of PB7's run were so; candidate 8 |
| no recorded event for the session | throws, names the session | the recorder did not run: a real fault |
| no `events` file, or no transcript file | `ENOENT` | not swallowed |
| the last transcript line is half written | `JSON.parse` throws | not observed; no code (D-1) |
| `CRAFT_DRIVER_STATE` already in craftory's own environment | it reaches the launch | R-048; not observed; candidate 9 |
| a state directory that already holds a `status` | launched | F-012 |

### Pinned behaviour

2026-12-21, macOS, Node 22. The real `claude` was not run.

| Probe | Result |
|---|---|
| the sketch and its tests in a throwaway copy, `npm test` | green, 124 tests (12 new), 100 % lines and branches |
| Stryker on the four files with runtime changes | `craft.ts` 98.59 %, `home.ts` 100 %, `session-host.ts` 97.87 %, `session-settings.ts` 100 %. Two survivors: `?? ''` against another string that holds no key, and the known `encoding` one. Both equivalent |
| `recordRunId` on PB7's 217 recorded events and the run's full transcript | `{"kind":"run","runId":"reverse-text",…}` |
| the full transcript of PB7's run | one run key, on line 96, the fixture's line 2 byte for byte |
| `process.env.CRAFT_DRIVER_STATE = stateDir` added to `launchCraft` | the environment test fails, as it must |
| the tests run with `CRAFT_DRIVER_STATE` exported | pass with `vi.stubEnv(…, undefined)`; the environment test fails without it |

From the Claude Code docs (`settings.md`, `model-config.md`, read 2026-12-21), not pinned here:
`--settings` ranks above the project's and the owner's settings files; `--model` ranks above
the `model` key; a repository can set `model` in its `.claude/settings.json`.

### Suggested part

One part. Gate: `npm test`, then
`npx stryker run --mutate src/craft.ts,src/home.ts,src/session-host.ts,src/session-settings.ts`.

| Files | Context |
|---|---|
| `src/home.ts`, `src/session-host.ts` | move `JOURNAL_FILE`, add `journalPath(home: string): string`; `join` leaves `session-host.ts` |
| `src/journal.ts` | the third member of `Transition` |
| `src/session-settings.ts`, `test/session-settings.test.ts` | the constant; `CRAFTORY_STATE_DIR` in two places; the name-prefix assertion becomes `Object.keys(result.env)` equal to `['CRAFT_DRIVER_STATE']`, and `CRAFTORY_PREFIX` goes |
| `test/claude-stub.ts` | the record gains `env: Object.keys(process.env)`. Names only: the values can be secrets |
| `test/claude.ts`, `test/session-host.test.ts` | `stubClaude(root, mode, fullId): string` and `calls(root): readonly Call[]`, moved; the argv test maps each call to `{ args, cwd }` |
| `src/craft.ts`, `test/craft.test.ts` | as above and below |

## Decision candidates

The first three are the owner's by the brief.

| # | Choice | Alternatives (≤3) | Recommendation | Why |
|---|---|---|---|---|
| 1 | The state directory's variable. **Re-opens R-035 and R-036 if (a) or (c)** | (a) rename: `sessionSettings` sets `CRAFT_DRIVER_STATE` only. (b) carry both: `sessionSettings` keeps `CRAFTORY_STATE_DIR`, `craft.ts` adds craft's. (c) `sessionSettings` sets no variable; each engine adds its own | (a) | Nothing in `src` reads `CRAFTORY_STATE_DIR` and the PRD never names it. Its only foreseen reader is the plain engine's `craftory report` (HND-3, M9), which writes the same files and can read the same name. (a) is one constant and a stricter test. Its cost: a craft name in a file every engine uses. (b) keeps both rulings and costs a merge of `env` for a variable with no reader. (c) is the cleanest split and changes a signature |
| 2 | The session's model | (a) none: the settings files decide. (b) a `model` key in the inline settings, from a new optional `model` in the project record; PB7 proved the key; **re-opens R-036**. (c) `--model` in `launchSession`, from the same new field; PB2 used the flag | (a) | The evidence names no model, and SAF-7 leaves the project's settings in charge. A cheap toy run needs no code: commit `"model": "sonnet"` in the toy's `.claude/settings.json` (documented, not pinned with `--bg`). Its cost: until that is done, F-008's live run is on the owner's default, `fable`. If a value is wanted in craftory, take (c): it leaves the settings additions-only. A constant would impose one model on every project |
| 3 | Where the Engine port sits. **(b) and (c) re-open R-002** | (a) no port: `launchCraft` and `recordRunId` in `src/craft.ts`, which owns the flags, the prompt, the `launch` event and the run key. (b) an `Engine` type in `src/engine.ts`, with craft as its one value. (c) the same, plus a choice by `project.engine` | (a) | The tests swap `claude`, never the engine. The type would have one implementation until M9, and its shape would be a guess. The cost: the backlog says "the Engine port", and M9 extracts it |
| 4 | Who writes the `launch` event, and when | (a) `launchCraft`, before the session starts. (b) `launchCraft`, after `launchSession` returns. (c) `launchSession`, both events at once | (a) | A craftory that dies in between leaves a trace of the launch, not a session nobody recorded (HND-5, OBS-2). The cost: a refused launch leaves a `launch` with no `session`. R-045 already ignores it in the numbering. (b) journals only launches that worked. (c) puts flags and approvals in the session host |
| 5 | Which text is the run key. **Differs from the form the brief gives** | (a) the first key that opens a line of a tool's stdout. (b) the first key that opens the stdout. (c) craft's own `run-ledger.sh locate --transcript` | (a) | 90 of 90 observed runs, against 78 for (b), whose 12 misses would leave the run with no id. (c) needs the path of craft's checkout and looks only among the runs still open |
| 6 | What the run event holds | (a) kind `run`, `runId` only. (b) kind `run`, `runId` and the session's `fullId` | (a) | The evidence names the run id only. The order of the lines ties it to its session while one item builds at a time. The cost: several projects at once (F-043) need (b), and lines written before then lack the field |
| 7 | Which session's transcript is read | (a) the caller gives the full id. (b) the last `session` event in the journal. (c) the caller gives the transcript path | (a) | It holds with several sessions in the journal. The caller has to read the journal for the id (R-051). (b) saves that read and is wrong as soon as another session starts. (c) hands the event lookup to F-007 |
| 8 | The key is not there | (a) `recordRunId` journals nothing and returns. (b) it throws. (c) no command: a query answers the id or `undefined`, and the caller journals it | (a) | It is a normal state: every run starts so, and a run that stops at `resolve` stays so. The journal shows whether the id is known. (b) makes F-007 catch an error on a normal path. (c) leaves "records the run id" to F-007 |
| 9 | "The environment of the launch holds none" | (a) prove craftory adds none: the stub records the names of its variables, the test clears an inherited one first. (b) also remove an inherited one in `launchSession`; **re-opens R-048** for this one name | (a) | No export has been observed: PB7's launcher had none. The cost: a craftory started where the variable is exported passes it on, and if that launch starts the background service, it leaks into every later session, silently. (b) is one `env` option and one test. Take it if the evidence is meant to hold for an inherited value too |

Stated, not asked: the order policy, config, item id (PB7's shape; craft reads flags anywhere);
`journalPath` in `home.ts`; the transcript as the source, since HND-8 and the evidence name it.

## Test strategy

London style against the stub, as `test/session-host.test.ts`: real `mkdtemp` directories, a
fake `Date`, literals of the test's own. No test runs the real CLI or reads the real home.

`test/craft.test.ts`, `launchCraft`:

- `it.each` on a project with a policy, with a policy and a config name, with an empty policy:
  the last argument of the first call is the expected prompt, written out; the journal equals
  the `launch` event, then the `session` event. R1, R4.
- The settings and the environment: the `--settings` argument parses to
  `sessionSettings(home, stateDir)`, and its `env` equals `{ CRAFT_DRIVER_STATE: stateDir }`.
  The names the stub recorded hold `PATH`, so the record is real, and not
  `CRAFT_DRIVER_STATE`. `beforeEach` calls `vi.stubEnv('CRAFT_DRIVER_STATE', undefined)`: these
  tests will run inside driven sessions. R2, R3.
- An untrusted checkout: it throws the CLI's text; the journal holds `launch` only. R4.

`recordRunId`, each with `SessionStart` payloads recorded through `recordEvent`:

- `it.each` on transcripts that must all give `reverse-text`: the two lines of PB7's fixture;
  the fixture's stdout after a line of other output; another run's key printed later; another
  run's key inside a line, before; another run's key in a prompt, before. Another session, with
  another run, is recorded first each time. R5.
- The fixture's line 1 alone, which names `craft-runs` and holds no key: no journal. R6.
- Events of another session only: it throws and names the session. R6.

No property test: one pattern, no parser and serialiser pair.

## Out of scope

- The bin, `start`, the wait for a status, when `recordRunId` is called: F-007.
- The live launch with the real CLI: F-008.
- A launch refused on a stale state directory: F-012.
- Approvals asked at `init`, the `=never` flags: F-022.
- `--boundaries`, the join prompt: M5.
- The plain engine, and the port it may call for: M9.

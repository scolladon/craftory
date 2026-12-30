# Design — cut-mode-default-override

> Brief: F-044 (CUT-2, CUT-3, CUT-4). The cut mode of an item is `continue` or `compact`: a project default and a
> per-item override, set by the owner. With nothing set it is `continue`. An override can be changed, not removed.
> craftory passes the mode as `--boundaries <mode>`.
> Status: revised against rulings R-315..R-323, no open candidate

## Context

- **What exists.** `flagsOf` in `src/craft.ts` gives the `--policy` pairs, then `--config`. `launchCraft` puts them in
  the prompt and on the launch line. No `--boundaries` is passed, so a run takes the mode of craft's manifest, else `compact`.
- **What is missing.** The setting, for the project and for one item, and the flag.
- **The pattern to follow.** A setting of the project is an entry of `craftory policy`, with a file of its own:
  `src/caps.ts`, `src/estimate-settings.ts`, `src/on-blocked.ts`. The PRD defines the policy as "What is approved, the
  caps and the cut mode. Held by craftory, set by the owner."
- **Prior design.** `on-blocked-ask-or-next.md`: C1 (an entry of `policy`), C3 (from the next `start`), C9 (the default is printed).
- **Rulings kept.** R-002, R-003, R-055, R-056, R-113, R-190, R-194, R-222, R-235, R-286, R-288, R-294.
- **Lessons.** 003: a value in a launched prompt is one word, see "One word in the prompt". 007: the lines of craft
  quoted here are recorded ones. 008: the unknown reads as the narrow answer (C9).

## Requirements

1. R1. With nothing set, the launched prompt holds `--boundaries continue`.
2. R2. `craftory policy cut-mode=compact` sets the default of the project. `init --policy` takes the same entry.
3. R3. `craftory policy cut-mode-T-001=compact` sets the mode of T-001. It wins over the default of the project.
4. R4. `craftory policy` prints the default of the project, always, and each override.
5. R5. The launch line of the journal holds the mode, in `flags` and in `prompt`.
6. R6. A change of the mode during a run changes neither its retry nor its resume. A new run takes the mode set then.
7. R7. `split` is refused with its reason, for the project and for an item. Nothing changes then.
8. R8. No value of the record but `continue` and `compact` reaches the prompt.

## Design

The text follows the ruling of each candidate.

```
craftory policy cut-mode=compact cut-mode-T-001=continue
        │
        ▼
<home>/projects.json   "cutModes": { "cut-mode": "compact", "cut-mode-T-001": "continue" }
        │  read by the next craftory start
        ▼
mode of an item = its override ──none──► the default of the project ──none──► continue

  T-001 ─► /craft:run --policy … --boundaries continue T-001
  T-002 ─► /craft:run --policy … --boundaries compact T-002
```

The other entries and the limits are left out. The refusal of `default` is written from the table of refusals. The rest is
output of the prototype of the first version.

```
$ craftory policy                                               nothing set
cut-mode=continue

$ craftory policy cut-mode=compact cut-mode-T-001=continue
cut-mode=compact
cut-mode-T-001=continue
applies from the next craftory start

$ craftory policy cut-mode-T-001=default
Error: not a cut mode: cut-mode-T-001=default; give cut-mode=continue or compact, or cut-mode-<item>=continue or compact

$ craftory policy cut-mode-T-001=split
Error: split is refused: craftory does not start the next session of a split run, so its item would end blocked: cut-mode-T-001=split
```

### The setting: `src/cut-mode.ts`, new

```ts
export type CutMode = 'continue' | 'compact';
// Each entry of the policy by its name: `cut-mode` for the project, `cut-mode-<item>` for one item.
export type CutModes = Readonly<Record<string, string>>;
type Setting = Pick<Project, 'cutModes'>;

const ENTRY = /^(cut-mode(?:-\w[\w-]*)?)=(\w+)$/;

export const isCutModeEntry = (entry: string): boolean => …               // starts with `cut-mode`
export const cutModesFrom = (entries: readonly string[]): CutModes => …   // {} with none; the last of each name wins
export const cutModeOf = (setting: Setting, item: string): CutMode => …   // override, default, continue
export const cutModeEntriesOf = (setting: Setting): readonly string[] => … // the default first, then the overrides
```

- One map, merged as the caps are: `{ ...project.cutModes, ...given.cutModes }`.
- The values are `continue` and `compact`, for the project and for an item. No entry removes an override: the owner sets
  the other mode (R-320).
- A value of the record that is not a mode is passed over by `cutModeOf`, and `cutModeEntriesOf` does not print it.
- The id has the form of an item (`\w[\w-]*`). It is not looked for in the backlog: `accept`, `park` and `skip` do not
  either. A wrong id changes the mode of no item. It stays in the record, and `craftory policy` shows it.

### Refusals

Each comes before any question and any line: `settingsFrom` runs first.

| Typed | Message |
|---|---|
| `cut-mode=split`, `cut-mode-T-001=split` | `split is refused: craftory does not start the next session of a split run, so its item would end blocked: <entry>` |
| `cut-mode=auto`, `cut-mode=`, `cut-mode`, `cut-mode=default`, `cut-mode-T-001=default`, a value or an id with a space | `not a cut mode: <entry>; give cut-mode=continue or compact, or cut-mode-<item>=continue or compact` |

`default` is no word of the setting: it is refused as any other unknown one.

The reason for `split` is what the code does today: `undelivered` in `src/start.ts` makes an item blocked on any
status that delivers nothing and is known, and `YIELDED swap-case-text implementation` (`docs/probes/PB8/`) is one.

### A value that craftory did not check

| Where | What happens |
|---|---|
| `split`, or any other text, typed by hand in `projects.json` | It is passed over: the default of the project, else `continue`. `craftory policy` prints the mode in force |
| `pipeline.boundaries: split` in craft's manifest | The flag wins, pinned below. A manifest can no longer make a run yield |

### `src/craft.ts`

| Symbol, line today | Change |
|---|---|
| `flagsOf` (34) | takes the launch, not the project: `({ project, item }: CraftLaunch)`. `'--boundaries', cutModeOf(project, item)` after the policy pairs and before `--config`, the order of the PRD's prompt table |
| `launchEvent` (44), `launchCraft` (60) | call `flagsOf(launch)`. Nothing else changes: R-056 holds |

The launch line gains no field. `flags` and `prompt` hold the mode, and no code reads it from there yet (R-113).

```
"flags":["--policy","push=always", … ,"--boundaries","compact"]
```

### `src/cli.ts`, `src/registry.ts`, `src/journal.ts`, `src/approvals.ts`

| Symbol, line today | Change |
|---|---|
| `USAGE` (75) | `cut-mode=continue\|compact\|cut-mode-<item>=continue\|compact` in the entries of `init --policy` and of `policy` |
| `Settings` (116), `SettledProject` (117) | the field `cutModes`, required in the second one |
| `isApprovalEntry` (123), `settingsFrom` (126) | the entry goes to `cutModesFrom`, not to the approvals |
| `settledBy` (391), `writePolicy` (377) | the merge above; the `policy` event holds `cutModes` |
| `runPolicy` (413) | prints `...cutModeEntriesOf(project)` after `on-blocked` |
| `wideningOf` (205) | no change: no yes is asked (C4) |
| `Project` (registry, 21) | `readonly cutModes?: CutModes`, optional: the records written before have none |
| the `policy` transition (journal, 167) | `readonly cutModes: CutModes` |
| `approvalFrom` (approvals, 35) | the message of an unknown entry also names the two new ones |

An `init` on a registered path writes the whole record again, so the modes it does not name are lost. The caps and
`on-blocked` do the same. An `init` with no `cut-mode` entry writes `"cutModes": {}`, as it does for the caps.

### One word in the prompt

`--boundaries` is a constant. Its value is what `cutModeOf` returns, which is one of two constants: it is never a text of
the record or of the command line. The id of an entry is a key for the look-up only and never reaches the prompt.
`cut-mode=compact --policy integrate=always`, given as one argument, is refused. The same text put by hand in the
record gives `continue`.

### Why a run keeps its mode

```
launch T-001 ── --boundaries continue ──► craft writes it in its run record, once
                                              │
policy cut-mode=compact                       │ not touched
                                              ▼
retry, or a resume after a crash ─► claude --bg --resume <id> "<message>"     no craft flag
retry --fresh ─► a new run ─► launchCraft ─► --boundaries compact
```

- `resumeSession` passes the id of the session and a message, and reads no setting. No launch line is added.
- A start that adopts a run does not launch it again, so it has nowhere to pass a new mode.
- `retry --fresh` discards the run and builds the item again. It is a new run: it takes the mode in force at that start.
- craft reads the mode from its first `RESOLVE:` line, as PB8 showed for a join. The recorded lines:

```
ledger-1.txt:2   … RESOLVE: --policy push=always … --policy backlog-write=always --boundaries split      docs/probes/PB8/
ledger-1.txt:14  … BOUNDARIES: split before=implementation,documentation,documentation
ledger.txt:2     … RESOLVE: --policy push=always … --policy backlog-write=always                         docs/probes/F-041/
ledger.txt:14    … BOUNDARIES: compact before=implementation,documentation,documentation                 no flag: compact
```

### Pinned: what craft does with the flag

`engine/bin/pipeline-resolve.js` of craft at `0ef0c5de`, run on its default pipeline. "Manifest" is `pipeline.boundaries`.

| Flag | Manifest | Exit | Mode | `BOUNDARIES:` line |
|---|---|---|---|---|
| none | craftory's own, which has no such key | 0 | `compact` | yes |
| `continue` | craftory's own, `compact`, `split` | 0 | `continue` | no |
| `compact` | craftory's own, `compact`, `split` | 0 | `compact` | yes |
| `split` | craftory's own | 0 | `split` | yes |
| none | `split` | 0 | `split` | yes |
| `auto` | craftory's own | 2 | `boundaries must be one of continue, compact, split: "auto"` | no |

craft strips the flag anywhere in the prompt, at most one occurrence (`skills/run/resolve.md`, step 0a). craftory writes one.

### Edge behaviour

| Case | What happens |
|---|---|
| The mode is changed while `start` builds T-001 | That `start` launches T-002 with the old mode. `craftory pause`, then `start`, applies it sooner |
| `retry T-001` after a change | T-001 keeps its mode. The items launched after it by the same start take the new one |
| `cut-mode=compact cut-mode=continue` in one order | The last one holds |
| An override equal to the default | It is kept and printed. It holds when the default changes |
| The owner wants T-001 to follow the default again | No `policy` entry does it. The owner sets the mode of the default on T-001, and sets it again if the default changes |
| A run launched before this change | It had no flag, so it stays in craft's `compact`. Its resume does too |
| A cleanup session | It is not a craft run: no flag |

### Tried

These figures come from the prototype of the first version, in a throwaway copy. That version accepted
`cut-mode-<item>=default`, which R-320 refuses. They were not measured again. It was 99 lines in, 17 out, 55 of them in
`src/cut-mode.ts`. It passed the type check and the lint of `src`.

| Case | Seen on the stub |
|---|---|
| T-001 blocked under `continue`, then `cut-mode=compact`, then `retry` | One launch of T-001, `--boundaries continue`; then `--resume`, with no flag; T-002 and T-003 with `compact` |
| The same with `retry --fresh` | The second launch of T-001 holds `--boundaries compact` |
| T-001 dead, a new `start` with `compact` | One launch, `--boundaries continue`; then `--resume`, with no flag |
| The entries of the examples and of the refusals, on the real command | As written above, but for `cut-mode-T-001=default` and the end of the `not a cut mode` message, which R-320 changed |

## Decision candidates

| # | Choice | Alternatives (≤3) | Recommendation | Why |
|---|---|---|---|---|
| C1 | Where the project default is stored, and which command sets it | (a) A field `cutModes` of the project record, set by `craftory policy cut-mode=<mode>` and `init --policy` · (b) An option of `start` · (c) `pipeline.boundaries` in craft's manifest | (a) | The PRD puts the cut mode in the policy. `on-blocked`, the caps and the estimates are there. (b) must be typed at each `start`, and the `start` inside `retry` would lose it. (c) is a file of the repository, which a session can change. Level: contract. Trade-off: source-of-cut-mode -> project-record. Basis: R-235, R-286, BRIEF(the policy holds the cut mode). Settled: R-315. |
| C2 | Where the per-item override is stored | (a) In the same field of the project record · (b) An order in the journal, as `accept` and `park` · (c) A field `cut-mode:` under the item in the backlog | (a) | It is a setting that holds until it is changed, as the default is: one place, one reader, one merge. (b) needs a new event and a reader; its gain is that a running `start` would see it at the next item, which R-194 already gave up. (c) needs a commit on the default branch, and a session writes in that file: the PRD has the owner pick. Level: contract. Trade-off: source-of-an-item-setting -> project-record. Basis: DOCTRINE(D-1), R-194, BRIEF(held by craftory and set by the owner). Settled: R-316. |
| C3 | Which command sets the override | (a) `craftory policy cut-mode-<item>=<mode>` · (b) A new command, `craftory cut <item> <mode>` · (c) An option of `accept` or of `start <item>` | (a) | It has the form of `estimate-<size>=<tokens>`, and `policy` shows the default and the overrides together. (b) is one letter from `craftory cuts`, which the PRD keeps for the comparison. (c) `accept` also changes the scope and asks for a yes; `start <item>` misses the items that the loop picks. Level: contract. Trade-off: form-of-an-item-setting -> policy-entry. Basis: R-246, R-286, DOCTRINE(D-1). Settled: R-317. |
| C4 | Does a change need the yes of the owner | (a) No, in either direction · (b) Yes, for `continue` to `compact` · (c) Yes, for each change | (a) | ORD-5 asks for a yes when an order widens what is approved or built. A mode widens neither, and the item cap still bounds the spend. The guard denies `craftory policy` inside a session. Level: story. Trade-off: policy-that-widens-nothing -> not-asked. Basis: R-222, BRIEF(an order that widens what is approved or built). Settled: R-318. |
| C5 | When a change takes effect | (a) At the next `start`, for the runs launched from then on · (b) At the next item of a running `start` | (a) | One `start` works from one record, read once, and the command already prints it. Level: story. Trade-off: change-during-a-start -> next-start. Basis: PRECEDENT(R-288), DOCTRINE(D-1). Settled: R-319. |
| C6 | How an override is removed | (a) The value `default` · (b) No removal: the owner sets the other mode · (c) An empty value, `cut-mode-T-001=` | (b) | The owner ruled against the first recommendation, which was (a). No need for a removal was seen yet. The cost: an item stays pinned when the default changes, and `policy` still prints it. (c) looks like a typing error, and the other entries refuse an empty value. Level: contract. Trade-off: removing-an-override -> not-yet. Ruled: against the recommendation. Settled: R-320. |
| C7 | What `policy` prints with nothing set | (a) `cut-mode=continue`, and a line for each override · (b) Nothing | (a) | It has a default, and the owner sees which mode holds. Level: story. Trade-off: record-with-no-cut-mode -> default-shown. Basis: R-294, BRIEF(it is continue when nothing is set). Settled: R-321. |
| C8 | How the mode is on the launch line | (a) In `flags` and `prompt`, as every flag · (b) A field `cutMode` too | (a) | The line already holds the mode, so nothing is lost for F-048. No code reads a field of its own today. Level: contract. Trade-off: field-no-code-reads -> left-out. Basis: DOCTRINE(D-1), BRIEF(journals it with the launch). Settled: R-322. |
| C9 | A value of the record that is not a mode, such as `split` typed by hand | (a) It is passed over: the default of the project, else `continue` · (b) `start` refuses | (a) | It is what `on-blocked` does. `continue` is the default the owner ruled, and a run in it never yields. Level: story. Trade-off: record-that-holds-an-unknown-value -> default. Basis: R-187, PATTERN(src/on-blocked.ts), BRIEF(the default mode is continue). Settled: R-323. |

## Test strategy

Vitest, Given/When/Then, `sut`, the existing stubs, no live session. The gate is the type check, the lint and the tests.
The first red test: a project with nothing set, then the launched prompt holds `--boundaries continue`.

One line per clause of the evidence:

| Clause | Test |
|---|---|
| With nothing set, `--boundaries continue` | `test/craft.test.ts`, the table `LAUNCHES`: each present row gains the flag, in the prompt and in `flags` |
| The default and the override each change it, and the override wins | `LAUNCHES`, new rows: the default alone; the override alone; both, in the two directions; an override of another item. One row with a config name: the flag is before `--config` |
| A mode changed during a run changes not its retry | `test/retry.test.ts`: T-001 blocked under `continue`, `orderRetry`, then `start` with a project in `compact`. One launch line of T-001, with `continue`. The resume holds no `--boundaries`. T-002 is launched with `compact` |
| … nor its resume | `test/restart.test.ts`: a session that died, a new `start` with a project in `compact`. One launch line, with `continue`. The resume holds no `--boundaries` |
| A new run takes the mode set then | `test/discard.test.ts`: `retry --fresh`, then the second launch line of T-001 holds `compact` |
| `split` is refused with its reason | `test/cut-mode.test.ts`: the project and the item. `test/cli.test.ts`: `policy integrate=always cut-mode=split` at a terminal: no question, the record and the journal unchanged |

| File | What else it proves |
|---|---|
| `test/cut-mode.test.ts`, new | The entries: none, each value, two of one name, two items, `auto`, an empty value, no `=`, an id or a value that holds ` --policy integrate=always`. `cut-mode-T-001=default` and `cut-mode=default` are refused as `cut-mode-T-001=auto` is, with the same message. The entries printed. Property, with `test/seeded.ts`: whatever the record holds, `cutModeOf` gives `continue` or `compact`, and `compact` only when the first known value is `compact` |
| `test/cli.test.ts` | `policy` sets both with no terminal: the record, the event, the lines printed. A second order keeps the entries it does not name. `init --policy cut-mode=compact`. Then `start`: the prompt holds the mode |

Existing tests that change, counted on the prototype of the first version and not again. 249 fail at first. With
`--boundaries continue` added to `POLICY_FLAGS` in `test/scene.ts`, 42 are left, all on a fixed text:

| File | Count | On |
|---|---|---|
| `test/cli.test.ts` | 28 | 20 on the usage, 8 on what `init` registers and what `policy` prints or journals |
| `test/approvals.test.ts` | 10 | one message |
| `test/craft.test.ts` | 3 | the rows of `LAUNCHES` |
| `test/scheduler.test.ts` | 1 | a prompt written whole |

Helpers: `openScene`, `promptOf`, `launchesOf`, `toEnd` and `nextPolls` in `test/scene.ts`; `calls` and `stubClaude` in
`test/claude.ts`; `invoke`, `terminal` and `recordOf` in `test/cli.test.ts`. `promptOf` gives the prompt of `continue`:
a launch in `compact` is read from the `flags` of its launch line. No new stub mode.

What the stub cannot show: that craft keeps its mode after a resume. PB8 shows it for a join, not for a resumed session.

Mutation runs on the changed lines, one `--mutate` with all the ranges, never `src/processes.ts`.

## Out of scope

- The removal of an override: no need seen yet (R-320). The owner sets the other mode.
- `split`, `YIELDED` and the join: F-045. It removes the refusal and adds the mode.
- `auto`: M11, once the modes are measured.
- A boundary that stalls: F-046. The auto-compact window: F-047.
- The record of the cuts and `craftory cuts`: F-048. It can read the mode from `flags`.
- The mode in `craftory status`: the PRD asks for it with `auto` only (CUT-8).
- An override for an id that is not in the backlog is not refused: no such error was seen (D-1).

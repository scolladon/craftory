# Design — auto-compact-window-setting

> Brief: F-047 (CUT-7). A project setting gives the auto-compact window. craftory passes it in the inline settings of each
> session it starts. With none set, it passes nothing.
> Status: self-reviewed ×2

## Context

- **What exists.** `sessionSettings` in `src/session-settings.ts` builds the inline settings: `env`, `disableAllHooks`, `hooks`. Two
  functions call it: `launchRun` (`src/craft.ts`), for an item and for a join, and `launchCleanup` (`src/cleanup.ts`).
- **What is missing.** The setting, and the key `autoCompactWindow` in those settings. PB10 showed that this key is enough:
  no flag, no variable.
- **The pattern to follow.** `src/stall-delay.ts`: a number, an entry of `craftory policy`, a field of the project record.
- **Prior design.** `stalled-boundary-continue-or-join.md` (C6 to C8), `cut-mode-default-override.md` (C4 to C7), `split-cut-join.md`.
- **Rulings kept.** R-002, R-003, R-040, R-054, R-113, R-194, R-318, R-320, R-330, R-354 to R-356. D-1, D-3.
- **R-203 gets one key more.** It names three keys of the inline settings. The brief adds a fourth, only when a window is set.
- **Lessons.** 008: a value that is not known reads as none. 002, 006 and 009 do not apply: no order line, no new call to `claude`, no view.

## Requirements

1. R1. `craftory policy auto-compact-window=<tokens>` sets the window of the project. `init --policy` takes the same entry.
2. R2. The settings of an item session and of a cleanup session then hold `"autoCompactWindow": <tokens>`.
3. R3. With none set, the settings hold no such key. The journal and `craftory policy` name no window.
4. R4. A window that Claude Code would pass over in silence is refused, and nothing changes.
5. R5. A run keeps its window: a joining session gets the one of the first launch.
6. R6. No value of the record but a number of tokens of at least 100000 reaches a session.

## Design

The text assumes the recommended option of each candidate.

```
craftory policy auto-compact-window=200000
      │
      ▼
projects.json  "autoCompactWindow": 200000
      │  read by the next craftory start
      ├──► item T-001 ─► launch line { …, "autoCompactWindow": 200000 } ─► --settings { "autoCompactWindow": 200000, "env": … }
      │                        │
      │                        └──► join of T-001: the window of this line, whatever the project holds now
      │
      └──► cleanup of T-001 ─────────────────────────────────────────────► --settings { "autoCompactWindow": 200000, "env": … }

none set ─► no key: not in the record, not on the line, not in --settings
```

```
$ craftory policy auto-compact-window=200000
…
cut-mode=continue
stall-delay=5
auto-compact-window=200000
…
applies from the next craftory start

$ craftory policy auto-compact-window=50000
Error: not a number of tokens of at least 100000: auto-compact-window=50000
```

### Pinned: what Claude Code does with the value

CLI 2.1.358, 2026-12-31, in a throwaway directory. `claude -p --setting-sources project --settings '<json>' /context` answers with no model
call: cost 0. The size is the one its `Tokens` line shows. This is `-p`, not `--bg`. For `--bg`, PB10 saw a window of 140000 at work.

| `autoCompactWindow` | Size shown | Exit, error text |
|---|---|---|
| none | 1m or 400k, from one call to the next | 0, none |
| `100000` | 100k | 0, none |
| `200000` | 200k | 0, none |
| `500000` | 500k | 0, none |
| `1000000`, `1000001`, `2000000`, `5000000` | 1m | 0, none |
| `99999`, `50000`, `null`, `150000.5`, `"200000"` | as none | 0, **none** |

- **A window under 100000 is passed over in silence.** The owner would believe in a bound that is not there. So craftory refuses it.
- **Above the window of the model**, the documentation says that Claude Code caps the value. It bounds nothing more, and it is not refused:
  craftory does not know the model (R-054).
- A hook and an `env` entry beside a bad value still worked (`99999`, `1000001`, `"200000"`). So a bad window does not turn the guard off.

What wins when another place holds a window, with 200000 inline and 300000 in the other place:

| The other place | Size shown |
|---|---|
| `autoCompactWindow` in the project's settings file | 200k: the inline one wins |
| `modelSettings.<model>.autoCompactWindow` in the project's settings file | 200k, twice: the inline one wins |
| The variable `CLAUDE_CODE_AUTO_COMPACT_WINDOW` | 300k: the variable wins |

### The setting: `src/auto-compact-window.ts`, new

```ts
export type AutoCompactWindow = Pick<Project, 'autoCompactWindow'>;

const PREFIX = 'auto-compact-window=';
// Claude Code passes over a window under 100000 and says nothing.
const TOKENS = /^[1-9]\d{5,14}$/;

export const isAutoCompactWindowEntry = (entry: string): boolean;                         // starts with the prefix
export const autoCompactWindowFrom = (entries: readonly string[]): AutoCompactWindow;     // {} with none; the last one wins, each is checked
export const autoCompactWindowOf = (setting: AutoCompactWindow): AutoCompactWindow;       // the one key, or {} for none or an unknown value
export const autoCompactWindowEntriesOf = (setting: AutoCompactWindow): readonly string[]; // one entry, or []
```

- Six digits with no leading zero is 100000 or more: the pattern is the whole check. 15 digits at most, as `tokensFrom` in `src/caps.ts`.
- `autoCompactWindowOf` answers an object, not a number: each caller spreads it, and "none" needs no branch.
- It answers that key alone. So a whole project given to it never spreads into the settings.

| Typed | Result |
|---|---|
| `auto-compact-window=200000` | kept. No yes is asked |
| `=99999`, `=0`, `=`, `=200k`, `=1e6`, `=200000.5`, `=-200000`, `=0200000`, `=none` | `not a number of tokens of at least 100000: <entry>`, before any question and any line |
| two entries in one order | the last one holds |
| nothing | `craftory policy` prints no such line |

### The settings and the launches

| Symbol, line today | Change |
|---|---|
| `SessionSettings` (`src/session-settings.ts`, 38) | `AutoCompactWindow & { … }` |
| `sessionSettings` (82) | a fourth parameter, `window: AutoCompactWindow`, with no default: the type check finds each caller. `...window` comes first in the object |
| `Opening` (`src/craft.ts`, 26) | also picks `autoCompactWindow` |
| `launchCraft` (76) | `...autoCompactWindowOf(project)` in its opening |
| `launchJoin` (91) | `...autoCompactWindowOf(join)` in its opening |
| `launchRun` (61) | `sessionSettings(home, stateDir, entriesOf(approvals), autoCompactWindowOf(opening))` |
| `launchCleanup` (`src/cleanup.ts`, 255) | `sessionSettings(home, stateDir, approvals, autoCompactWindowOf(project))` |
| `HandOff` (`src/hand-off.ts`, 13) | `readonly autoCompactWindow?: number`. `handOffOf` already spreads the launch line, and `Join` extends it |

`probeSettings` does not change: the check of the CLI is not a session of a project.

### The record, the journal and the command

| Symbol, line today | Change |
|---|---|
| `Project` (`src/registry.ts`, 29) | `readonly autoCompactWindow?: number`, in tokens |
| the kinds `launch` (`src/journal.ts`, 31) and `policy` (177) | `readonly autoCompactWindow?: number`. Absent with none |
| `USAGE` (`src/cli.ts`, 95) | `auto-compact-window=<tokens>` ends the entries of `init --policy` and of `policy` |
| `Settings` (139), `isApprovalEntry` (158), `settingsFrom` (166) | as `stall-delay`. `SettledProject` does not change: there is no default to fill in |
| `writePolicy` (421) | `...autoCompactWindowOf(project)` |
| `settledBy` (439) | `...autoCompactWindowOf(given)`. `...project` already keeps the one that was set |
| `shownEntriesOf` (464) | `...autoCompactWindowEntriesOf(project)`, last |
| `wideningOf` (248) | no change |
| `approvalFrom` (`src/approvals.ts`, 31) | the message ends `…, stall-delay=<minutes>, or auto-compact-window=<tokens>; teardown follows integrate` |

### Edge behaviour

| Case | What happens |
|---|---|
| The window changes while `start` runs | That `start` keeps the old one. The next `start` launches with the new one |
| It changes, or is first set, between a yield and its join | The join gets what the first launch had: the old window, or none |
| `retry --fresh` | A new run: the window of the project at that start |
| A cleanup after a change | It is not a part of the run: the window of the project at that start |
| A launch line written before this change | It has no window, and its run had none: its join gets none |
| `"autoCompactWindow": null`, `50000` or `"200000"` typed by hand in `projects.json` | Read as none: no key is passed, and `craftory policy` prints no line |
| `init` again on a registered path, with no such entry | The whole record is written again, as for every setting: the window is gone |

### Known costs

- **A window under about 153000 stops `compact` boundaries from compacting**: it fires before craft's floor of 120000 (PB10).
  It is not refused and no command says it. F-048 shows such a run as not compacted.
- **A window near 100000 can win nothing.** It fires at 67000, and a session just compacted held about 70000 (PB10). Computed, not run.
- **An exported `CLAUDE_CODE_AUTO_COMPACT_WINDOW` wins** over the setting. No such case was seen, so it is not checked.
- **A resumed session.** `resumeSession` passes no `--settings`. Whether the window of the launch outlives a resume was never recorded.

### The pages to change

| Page | Change |
|---|---|
| `docs/PRD.md`, CUT-7 | the entry `auto-compact-window=<tokens>`, at least 100000; none by default, and then nothing is passed; fixed for the run; from the next `craftory start`; no yes |
| `BACKLOG.md`, `docs/RULINGS.md` | F-047 ticked with the link to this page; the rows of this page |

### Tried

A throwaway copy holds this code. The type check and the lint of `src` pass.

| Check | Seen |
|---|---|
| `src` | 85 lines added, 8 removed, in 9 files, 1 of them new (40 lines) |
| 200000, an item then its cleanup | the key in both. With none set, in neither |
| 200000, a `split` run cut at its yield, then a start with 300000 | each join of T-001 has 200000; T-002 and T-003 have 300000 |
| The same, with none at first | each join of T-001 has none; T-002 has 300000 |
| The entries of the table of refusals | as written |
| Existing tests | 34 of 2791 fail, all on a fixed text: 24 on the usage in `test/cli.test.ts`, 10 on the message in `test/approvals.test.ts` |
| Type check of `test` | 8 calls of `sessionSettings` lack the fourth argument: 5 in `session-settings.test.ts`, 2 in `craft.test.ts`, 1 in `session-host.test.ts` |
| Mutation, a real session | not run |

## Decision candidates

| # | Choice | Alternatives (≤3) | Recommendation | Why |
|---|---|---|---|---|
| C1 | The form of the setting | (a) `auto-compact-window=<tokens>`, an entry of `policy` and of `init --policy`, in a field of the project record · (b) The same in thousands, `200k` · (c) An option of `start` | (a) | The other entries that count tokens take plain digits. (b) adds a second form to parse. (c) must be typed at each `start`. Level: contract. Trade-off: form-of-a-project-setting -> policy-entry. Basis: R-354, R-315, PATTERN(src/caps.ts), BRIEF(a project setting). |
| C2 | The range that is accepted | (a) 100000 and more, up to 15 digits · (b) Any number of tokens · (c) 100000 to 1000000 | (a) | Pinned: under 100000 the value is passed over and nothing says so. Above the window of the model Claude Code caps it, and (c) would freeze in craftory a size that belongs to the model. Level: contract. Trade-off: window-claude-code-passes-over -> refused. Basis: PRINCIPLE(a clear refusal beats a silent wrong result), DOCTRINE(D-1), R-054. |
| C3 | The window of a joining session | (a) The one of the first launch, kept on the launch line · (b) The one of the project at the join | (a) | (b) saves a few lines, but one run could then have two windows, and PB5 compares runs by their window. The field is read by the code, so R-113 holds. Level: contract. Trade-off: policy-changed-during-a-run -> fixed-for-the-run. Basis: PRECEDENT(R-330), R-336. |
| C4 | When a change takes effect | (a) From the next `craftory start` · (b) At the next launch of a running `start` | (a) | One `start` works from one record, and the command already prints it. Level: story. Trade-off: change-during-a-start -> next-start. Basis: PRECEDENT(R-194), R-288, R-319. |
| C5 | Whether a change asks for a yes | (a) No, in either direction · (b) Yes when the window gets larger | (a) | It widens neither what is approved nor what is built, and the caps still bound the spend. Level: story. Trade-off: policy-that-widens-nothing -> not-asked. Basis: PRECEDENT(R-318), R-355. |
| C6 | What `craftory policy` prints with none set | (a) Nothing · (b) `auto-compact-window=none` | (a) | craftory has no default here, unlike the modes and the delay, and the caps with none set print nothing. (b) shows an entry that the command refuses. Level: story. Trade-off: setting-with-no-default -> not-shown. Basis: PATTERN(`capEntriesOf` in src/caps.ts), DOCTRINE(D-1). |
| C7 | How a window goes back to none | (a) No entry does it: `init` again on the path, which writes the whole record · (b) The value `none` | (a) | The same question was ruled for the cut mode of an item. The cost: `init` drops the other settings that it does not name. PB5 needs one run with a window among four: that run goes last, and no removal is needed. Level: contract. Trade-off: removing-an-override -> not-yet. Basis: PRECEDENT(R-320), DOCTRINE(D-1). |
| C8 | A value of the record that craftory did not write | (a) Read as none · (b) `start` refuses | (a) | None is what holds with nothing set, and Claude Code would pass over most of these values. Level: story. Trade-off: record-that-holds-an-unknown-value -> default. Basis: PRECEDENT(R-356), R-337. |
| C9 | The window on the line of a cleanup | (a) Not there · (b) The same field as on a launch line | (a) | No code reads it: a cleanup is never joined. Level: contract. Trade-off: field-no-code-reads -> left-out. Basis: PRECEDENT(R-113), DOCTRINE(D-1). |
| C10 | How the window reaches `sessionSettings` | (a) A required fourth parameter · (b) An optional one · (c) The caller adds the key to the result | (a) | With (b) a caller that forgets it compiles, and its session has no window. (c) writes the key in two places. Level: mechanics. Trade-off: window-of-the-settings -> required-argument. Basis: PRINCIPLE(types before runtime checks), DOCTRINE(D-3), R-040. |

## Test strategy

Vitest, Given/When/Then, `sut`, the existing stubs. No live run. The gate is the type check, the lint and the tests.

First red test, in `test/craft.test.ts`: `Given a project with an auto-compact window, When craft is launched, Then the settings hold it`.

| Clause of the evidence | Test |
|---|---|
| The window is in the settings of an item session | `test/craft.test.ts`, `launchCraft`: the settings of the stub's call hold `autoCompactWindow: 200000`, and so does the launch line |
| … and of a cleanup session | `test/cleanup.test.ts`: `openScene('lost', 'OPEN')`, a project with a window, then `decide('MERGED')`. The settings of `scene.cleanups()[0]` hold it |
| With none set, no such key | the same two, with no window: `not.toHaveProperty('autoCompactWindow')`, on the settings and on the launch line |

| File | What else it proves |
|---|---|
| `test/auto-compact-window.test.ts`, new | On the model of `test/stall-delay.test.ts`. The entries: none, 100000, 200000, 15 digits, two of them, each refusal of the table, 16 digits, a bad one before a sound one. The record: a sound value; `undefined`, `null`, 99999, 200000.5, `"200000"`, `[200000]`, `true` give `{}`. A whole project gives that key alone. The entry printed, or none |
| `test/craft.test.ts`, `launchJoin` | The window of `due`, with another one in the project: the settings and the line hold the one of `due`. With none in `due` and one in the project: none |
| `test/split.test.ts` | One case: a run cut after its yield, then a start whose project holds another window. The join has the first one: this proves that `HandOff` carries it |
| `test/session-settings.test.ts` | With a window, the keys are the three of today and `autoCompactWindow`. With `{}`, the three |
| `test/cli.test.ts` | On the model of the `stall-delay` cases: set at a `policy` with no terminal, kept by another order, changed; the record, the `policy` lines and the text printed. Set at `init`. `integrate=always auto-compact-window=99999` at a terminal: no question, nothing changes. The existing cases with none set stay as they are: no new line, no new field |
| `test/cli.test.ts`, `test/approvals.test.ts` | the usage and the message |

Helpers: `settingsIn` in `test/session.ts` is not exported yet: export it for the cleanup and the split tests. `calls` and `stubClaude` of
`test/claude.ts`; `openScene`, `cutAt`, `nextPolls` and `toEnd` of `test/scene.ts`; `invoke`, `terminal` and `recordOf` of `test/cli.test.ts`.
The 8 calls of `sessionSettings` in the tests take `{}`.

What the stub cannot show: that the session compacts at the window. PB10 showed it, and PB5 will at 200000.

Mutation runs on the changed lines only.

## Out of scope

- A window for one item: the brief asks for one of the project.
- The value `none` (C7): no need seen yet.
- A warning when the window and the mode `compact` work against each other: F-048 reports what each boundary did.
- The window in the record of the cuts: F-048. It can read it from the launch line.
- The variable that wins over the setting, and the window of a resumed session: no such case was seen.
- The window in `craftory status`: the brief does not ask for it.

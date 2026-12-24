# Design — journal-events-state-rebuild

> Brief: F-002 (OBS-2). An append-only journal, one event per transition, stamped in UTC,
> and a reader that rebuilds craftory's state from it. A launch event holds its prompt, its
> flags and its approvals.
> Status: draft → self-reviewed ×3

## Context

- **Second code in the repo.** `src/` holds `status.ts` (pure) and `state-dir.ts`
  (`node:fs` sync). This design adds one file next to them.
- **Binding rules.** `docs/DOCTRINE.md` D-1: the smallest code that makes the evidence
  pass; a case that has not happened waits. `docs/RULINGS.md` R-002 (flat `src/`, a port
  only when a test must swap a dependency it cannot run), R-003 (plain string fields),
  R-009 (sync fs, scoped to `src/state-dir.ts`; this doc extends it to the journal under
  D-1). No recommendation below re-opens a ruling.
- **PRD.** OBS-2 (`docs/PRD.md` line 607): "append-only, one event per transition, in UTC.
  It is enough to rebuild craftory's state and to audit every launch: prompt, flags,
  approvals." §16 (line 804) leaves the journal format to design. SUP-1 (line 521) reads
  the journal on start; that is F-018. §10 lists a `Clock` port; R-002 defers it until a
  test cannot control time (candidate 3 shows a test can).
- **What "craftory's state" is today.** No other feature exists. The only transition the
  evidence names is a launch. So the smallest state that makes "the state rebuilt equals
  the state that wrote it" testable is the ordered list of launch events (candidate 1).
  No session, hand-off, project or item state is invented here.
- **Runtime and gate.** Same as F-001: Node type stripping, `erasableSyntaxOnly`, imports
  end in `.ts`. `npm test` = `tsc --noEmit` + `biome check` + `vitest run --coverage`
  (80 % lines). Stryker breaks under 80.
- **Test style.** Follow `test/state-dir.test.ts`: a real temp dir per test, `it.each`
  tables, Given/When/Then titles, `// Arrange / Act / Assert` bodies, a `sut` variable,
  named constants for expected values.

## Requirements

1. R1. `appendEvent(journal, transition)` adds exactly one line at the end of the file at
   `journal`. Bytes already in the file are never changed. A missing file is created.
2. R2. Each line is one JSON object: the transition's fields plus `at`, the instant of the
   append as an ISO 8601 UTC string (`YYYY-MM-DDTHH:mm:ss.sssZ`). The journal sets `at`;
   the caller cannot.
3. R3. A launch transition holds `prompt`, `flags` and `approvals`, and reads back with all
   three as written: a multi-line, non-ASCII prompt included.
4. R4. `readJournal(journal)` returns the events in append order. For any sequence of
   appends, it equals the list of events those appends wrote.
5. R5. Filesystem errors are rethrown, never swallowed: a missing directory on append, a
   missing file on read. Nothing in `journal.ts` catches.

## Design

### `src/` tree

```
src/
  status.ts       (exists)
  state-dir.ts    (exists)
  journal.ts      appendEvent, readJournal, types Transition, JournalEvent   (node:fs sync)
test/
  journal.test.ts
```

One concept, one file (R-002). No port: time is controlled with vitest fake timers, and
the fs is a real temp dir.

### Flow

```mermaid
flowchart LR
  C[caller: a launch] -->|"appendEvent(journal, transition)"| S["stamp at = new Date().toISOString()"]
  S --> L["JSON.stringify(event) + '\n'"]
  L -->|appendFileSync, flag a| F[(journal file)]
  F -->|readFileSync utf8| SP["split on '\n', drop empty lines"]
  SP --> P[JSON.parse each line]
  P --> R["readonly JournalEvent[] = the state"]
```

Example. One append of a craft launch at 2026-12-21 10:30 Paris (09:30 UTC) writes:

```
{"kind":"launch","prompt":"/craft:run --policy push=always --policy integrate=never F-013","flags":["--policy","push=always","--policy","integrate=never"],"approvals":{"push":"always","integrate":"never"},"at":"2026-12-21T09:30:00.000Z"}
```

`readJournal` gives back that object, in a one-element list.

### `src/journal.ts`

```ts
import { appendFileSync, readFileSync } from 'node:fs';

export type Transition = {
  readonly kind: 'launch';
  readonly prompt: string;
  readonly flags: readonly string[];
  readonly approvals: Readonly<Record<string, string>>;
};

export type JournalEvent = Transition & { readonly at: string };

const LINE_END = '\n';

export const appendEvent = (journal: string, transition: Transition): void => {
  const event: JournalEvent = { ...transition, at: new Date().toISOString() };
  appendFileSync(journal, `${JSON.stringify(event)}${LINE_END}`);
};

export const readJournal = (journal: string): readonly JournalEvent[] =>
  readFileSync(journal, 'utf8')
    .split(LINE_END)
    .filter((line) => line !== '')
    .map((line): JournalEvent => JSON.parse(line));
```

Notes:

- `at` is spread last, so an object that reaches `appendEvent` with an extra `at` (TypeScript
  allows excess properties on a non-literal) cannot override the journal's stamp. The spike
  put `at` first; the order changes the line's key order only, and no mutant depends on it.
- `appendFileSync` with no options uses flag `'a'` (`O_APPEND`). Passing `{ flag: 'a' }`
  explicitly would add a string literal mutant and nothing else.
- `filter` drops the empty string after the last `\n` and makes an empty file read as `[]`.
  It keeps a torn last line, so `JSON.parse` throws on it (pinned below). `slice(0, -1)`
  would drop a torn last line silently: a swallowed error.
- `JSON.stringify` escapes every control character, so a prompt with `\n` stays on one line.
  U+2028 stays raw, which is safe because the split is on `\n` only.
- Each function has one statement or two, nesting 0.

### Edge behaviour: in or out

| Case | In F-002? | Behaviour | Why |
|---|---|---|---|
| second append | in | earlier bytes untouched, one line added | the evidence |
| journal file missing on append | in | created by `appendFileSync` | the first append of any journal; free |
| journal directory missing on append | in | throws `ENOENT` | no swallow (R5); free |
| journal file missing on read | in, as no swallow only | throws `ENOENT` | the test proves nothing catches it. What a first start on a fresh home does is F-003/F-018 (D-1) |
| torn last line (kill mid-write) | out, no test | throws `SyntaxError` (pinned) | not observed (D-1). The failure is loud, not silent. The recovery waits for M6 (R-154) |
| blank line in the middle | out | skipped by `filter` | craftory never writes one; no code is added for it |
| a line of valid JSON with the wrong shape | out | returned as typed | craftory is the only writer (candidate 7) |
| file permissions | out | `0644` under umask `022` | the home's owner-only mode is F-003 (PRJ-2) |
| concurrent writers | out | not handled | one craftory per project; no evidence asks |

### Pinned Node behaviour

Pinned on 2026-12-21 (UTC), Node v22.22.3, umask `022`, each case in its own `mktemp -d`.

| Call | Result |
|---|---|
| `appendFileSync(p, 'a\n')`, `p` missing | creates `p` = `"a\n"`, mode `644` |
| then `appendFileSync(p, 'b\n')` | `"a\nb\n"` |
| `appendFileSync(<missing dir>/j, …)` | throws `ENOENT` |
| `appendFileSync(<a dir>, …)` | throws `EISDIR` |
| `readFileSync(<missing>, 'utf8')` | throws `ENOENT` |
| `JSON.stringify({prompt:'l1\nl2\t\0\u2028é😀\ud800'})` | no raw `\n`; `\n`, `\t`, `\u0000`, `\ud800` escaped; U+2028, `é`, `😀` raw; re-stringify of the parse is byte-equal |
| `JSON.parse('{"__proto__":{"x":1}}')` | own property `__proto__`; `Object.prototype` untouched |
| `JSON.parse('{"kind":"lau')` | throws `SyntaxError` |
| `''.split('\n')` / `'a\n'.split('\n')` | `['']` / `['a', '']` |
| `new Date(Date.UTC(2026,11,21,9,30)).toISOString()` with `TZ=Europe/Paris` | `2026-12-21T09:30:00.000Z` (local string: `10:30 GMT+0100`) |
| spike `readJournal` on `<line>\n<torn>` | throws `SyntaxError` |
| spike `readJournal` on `''` | `[]` |

### Spike

The recommended choices (1A 2A 3A 4A 5A 6A 7A) were built in a throwaway copy of this
repo, with the tests below:

- `npm test`: green, 63 tests (6 new), 100 % lines.
- `stryker run --mutate src/journal.ts`: 100 % (13 mutants killed, none survived).
- `vi.useFakeTimers({ toFake: ['Date'] })` plus `vi.setSystemTime` pins `new Date()` in
  vitest 5.1.2, so no clock parameter is needed.

## Decision candidates

| # | Choice | Alternatives (≤3) | Recommendation | Why |
|---|---|---|---|---|
| 1 | What "craftory's state" is, and how it is rebuilt | **A** the state is the ordered list of journal events; `readJournal` returns it; no fold code. **B** a pure fold `rebuildState(events)` into `{ launches: readonly JournalEvent[] }`, one `case`. **C** the writer keeps an in-memory state and a shared `apply(state, event)` reducer that both writer and reader use | **A** | D-1. Only a launch exists, and nothing yet derives a value from launches. B's fold is an identity with a wrapper; C adds a reducer for a later need. The evidence still holds: the list the appends wrote equals the list read back. The fold arrives with the first item whose test needs a derived value (F-007, where a second `start` on a project whose item builds starts nothing). This is a judgment call: owner's choice. |
| 2 | Event format on disk | **A** JSON lines: one `JSON.stringify` object per line, `\n`-terminated. **B** one JSON array, the file rewritten on each event. **C** one text line per event, tab-separated fields | **A** | A is append-only by construction and costs one `stringify` and one `parse`. B rewrites earlier bytes, which breaks the evidence. C needs its own escaping for a multi-line prompt (plain engine, PRD §6 Engines table) and for lists. |
| 3 | UTC timestamp source | **A** the journal stamps `new Date().toISOString()`; tests pin time with `vi.useFakeTimers({ toFake: ['Date'] })` and `vi.setSystemTime`. **B** the caller passes `at`. **C** inject a clock: `appendEvent(journal, transition, now: () => Date)` | **A** | "In UTC" is then the journal's guarantee, not each caller's. The spike shows a test controls `Date` with no seam, so R-002 gives no port. B spreads the UTC rule over every caller. C is the §10 `Clock` port before a test needs it. |
| 4 | Event discriminant | **A** a `kind: 'launch'` field now. **B** no discriminant until a second event exists | **A** | The evidence names "a launch event", and OBS-2 says one event per transition, so the reader must tell kinds apart. Journals persist: adding `kind` later leaves old lines without it. It costs one field and no branch. |
| 5 | Shape of `flags` and `approvals` | **A** `flags: readonly string[]`, the argv tokens as launched; `approvals: Readonly<Record<string, string>>`, action → verdict (`{ push: 'always' }`). **B** as A, but `approvals: readonly string[]` of `action=verdict`. **C** no `flags`/`approvals` fields: both are read off `prompt` when audited | **A** | SAF-1 makes an approval per action, so a map reads as the data it is. Plain launches have approvals but no flags (PRD §6), so the two stay separate and the journal never derives one from the other. B makes an audit split strings. C fails the evidence ("holds its prompt, its flags and its approvals") and cannot hold a plain launch's approvals. Values stay plain strings (R-003). |
| 6 | Where the journal file lives | **A** the caller passes the file path. **B** the caller passes a directory; the journal joins a fixed name (`journal.jsonl`). **C** a module constant or an env variable | **A** | The craftory home is F-003. A matches `createStateDir(parent)` (R-007: the caller gives the location). B fixes a file name before the home layout exists. C is a setting for a later need. |
| 7 | Typing of a line read back | **A** trust it: `JSON.parse` result typed as `JournalEvent`, no check. **B** a runtime shape check per line that throws on a mismatch | **A** | craftory is the only writer of its journal. A foreign or wrong-shaped line has not been seen (D-1), and B adds a branch per field to keep alive under Stryker. Tension: `JSON.parse` returns `any`, and the owner's guardrails refuse `any` escapes; the annotation is the single trust boundary. Revisit when a bad line is seen. |

Settled, not candidates: `src/journal.ts` flat (R-002); plain string fields (R-003); sync
`node:fs` (D-1, as R-009 for state dirs); torn line, missing file on read and file mode
wait (D-1, see the edge table).

## Test strategy

No collaborators means no test doubles. `test/journal.test.ts` uses a real directory from
`mkdtempSync(join(tmpdir(), 'craftory-test-'))` in `beforeEach`, with
`journal = join(dir, 'journal')`, and `vi.useFakeTimers({ toFake: ['Date'] })`. `afterEach`
calls `vi.useRealTimers()` and `rmSync(dir, { recursive: true, force: true })`. It never
touches the repo.

Constants: `FIRST_INSTANT = '2026-12-21T09:30:00.000Z'`,
`SECOND_INSTANT = '2026-12-21T09:31:05.250Z'`, `CRAFT_LAUNCH` (the example above),
`PLAIN_LAUNCH` (`prompt: 'Brief: é 😀\n\nProtocol:\n\treport when done\u2028'`, `flags: []`,
`approvals: {}`).

### `describe('appendEvent')`

| Given / When | Then | Proves / kills |
|---|---|---|
| a file holding `'earlier bytes\n'`, time set to `FIRST_INSTANT`; `CRAFT_LAUNCH` appended | the file is exactly `'earlier bytes\n'` + the example line + `\n` | only appended (earlier bytes untouched, even when not journal lines); one line per transition; the on-disk format; `at` in UTC; the `LINE_END`, template and object literal mutants |
| a missing journal directory; appended | throws with `code: 'ENOENT'` | no swallow |

### `describe('readJournal')`

`it.each`, each row a list of `{ at, transition }`. Arrange sets the time to each `at`
before its `appendEvent`; the expected value is the rows mapped to `{ ...transition, at }`;
`expect(sut(journal)).toEqual(expected)`.

| Row | Proves |
|---|---|
| `CRAFT_LAUNCH` at `FIRST_INSTANT` | a launch holds its prompt, flags and approvals |
| `PLAIN_LAUNCH` at `FIRST_INSTANT` | a multi-line, non-ASCII prompt with empty flags and approvals round-trips on one line |
| `CRAFT_LAUNCH` at `FIRST_INSTANT`, then `PLAIN_LAUNCH` at `SECOND_INSTANT` | append order kept; the state rebuilt equals the state that wrote it; the `filter` mutants |

Each row starts with no journal file, so the rows also prove that the first append creates
it (R1).

Plus: a missing journal; read → throws with `code: 'ENOENT'` (no swallow).

Expected outcome, shown by the spike: 100 % lines and a Stryker score of 100. If the dry
run dies with "Worker exited unexpectedly", read the owner's Stryker rule (`stryker.md` in
the user-level rules) first.

No property test. The table covers the three shapes a launch takes, and the pinned
`JSON.stringify` row shows the escaping the round trip relies on.

## Out of scope

- The craftory home, its layout, the journal's file name and its permissions: F-003.
- Reading the journal on start, adopting sessions: F-018 (SUP-1). Recovering a torn line: M6 (R-154).
- The event recorder hook and its event files: F-004.
- Every transition other than a launch (stops, hand-offs, asks, orders, elections): the
  item that first journals each one adds its `kind`.
- Building the launch prompt and its `--policy` flags: F-006, F-022. F-002 stores what the
  caller gives.
- A derived state (current item, project state): the first item whose test needs it
  (candidate 1).
- A CLI entry point or `bin`: no evidence needs one yet.

# Design — status-contract-run-state

> Brief: F-001 (HND-1, HND-8). A pure parser of craft's one-line `status` file, where an
> unknown verb is a result of its own. A new, empty state directory per run, created under
> a parent the caller gives. A check that reports a directory already holding a `status`.
> Status: draft → self-reviewed ×3

## Context

- **First code in the repo.** There is no `src/` yet. This doc proposes the tree; later runs
  follow it.
- **Binding rules.** `docs/DOCTRINE.md` D-1 and `docs/RULINGS.md` R-001: build the smallest
  code that makes the evidence pass, and leave out cases nobody has seen. PRD §10
  (`docs/PRD.md` line 647) sketches a hexagonal design. Under D-1 the owner keeps a seam
  only where a test needs one (candidate 1).
- **Runtime.** Node type stripping with no build step (`package.json` engines
  `^22.18 || >=24.2`). `tsconfig.json` sets `erasableSyntaxOnly`, `verbatimModuleSyntax`,
  `exactOptionalPropertyTypes` and `noUncheckedIndexedAccess`. So: no `enum`, no
  `namespace`, no parameter properties, and imports end in `.ts`.
- **Gate.** `npm test` runs `tsc --noEmit`, then `biome check`, then
  `vitest run --coverage` (80 % lines over `src/**/*.ts`, tests in `test/**/*.test.ts`).
  `stryker.config.json` mutates `src/**/*.ts` and breaks under 80. The CI mutation job
  starts with the first file under `src/`.
- **Test style.** See `test/package-manifest.test.ts`: `describe`/`it` from vitest, titles
  in Given/When/Then, an AAA body, a `sut` variable, and named constants for the expected
  values.
- **External contract.** `../craft/docs/contributing/specs/driver.md`, sections "Status
  grammar", "State dir layout" and "Write order and atomicity". The writer is
  `../craft/engine/src/driver-state.js` (pure grammar) and
  `../craft/engine/src/driver-state-main.js` (I/O). This design reads only `status`.
  `next.md`, `next.prompt` and `resume.prompt` are out of scope.

## Requirements

1. R1. `parseStatus(content)` maps each line craft's writer can produce to `finished`,
   `blocked` or `yielded`, with its fields exactly as written.
2. R2. A line whose verb is not `FINISHED`, `BLOCKED` or `YIELDED` gives
   `{ kind: 'unknown', line }`. It never reads as an end and it is never dropped. The full
   line is kept.
3. R3. A known verb whose arguments break the grammar, or content that is not exactly one
   `\n`-terminated line, gives `{ kind: 'malformed', content }`, with the raw content kept.
4. R4. `parseStatus` is total: it never throws, and it does no I/O.
5. R5. `createStateDir(parent)` makes a new, empty directory directly under `parent` and
   returns its path. Two calls give two different directories. F-001 never creates,
   chooses or checks `parent`: that is the craftory home's job (F-003).
6. R6. `holdsStatus(stateDir)` is `true` when an entry named `status` exists in `stateDir`,
   and `false` otherwise. A symlink counts as an entry, as it does for the writer.
7. R7. Filesystem errors other than "no such entry" are rethrown, never swallowed.

## Design

### Proposed `src/` tree (recommendation of candidate 1)

```
src/
  status.ts       parseStatus + type Status        (pure)
  state-dir.ts    createStateDir, holdsStatus      (node:fs)
test/
  status.test.ts
  state-dir.test.ts
  package-manifest.test.ts   (exists)
```

Rule for later runs: one file per concept, kept flat. A port (a TypeScript `type` of
functions) appears only when a test must swap a real dependency it cannot run, such as
`claude --bg` or `gh`. A folder appears only when a group of files needs one.

### Parser flow

```mermaid
flowchart TD
  C[content] --> F{ends with \n and holds no other \n?}
  F -- no --> M[malformed: content]
  F -- yes --> S[split line on the first space: verb, rest]
  S --> V{verb}
  V -- FINISHED --> PF{rest matches URL}
  V -- BLOCKED --> PB{"split rest on first ': ' → phase, reason<br/>phase matches PHASE and reason not empty"}
  V -- YIELDED --> PY{"split rest on first ' ' → runId, phase<br/>both match"}
  V -- other, including empty --> U[unknown: line]
  PF -- yes --> OF[finished]
  PB -- yes --> OB[blocked]
  PY -- yes --> OY[yielded]
  PF & PB & PY -- no --> M
```

Example: `"BLOCKED build: a: b\n"` → `{ kind: 'blocked', phase: 'build', reason: 'a: b' }`.
Only the first `": "` splits, so a reason can hold `": "`. `PHASE` has no colon, so that
split is never ambiguous.

### `src/status.ts`

```ts
export type Status =
  | { readonly kind: 'finished'; readonly url: string }
  | { readonly kind: 'blocked'; readonly phase: string; readonly reason: string }
  | { readonly kind: 'yielded'; readonly runId: string; readonly phase: string }
  | { readonly kind: 'unknown'; readonly line: string }
  | { readonly kind: 'malformed'; readonly content: string };

export const parseStatus = (content: string): Status => …
```

Private parts:

- Constants: `LINE_END = '\n'`, `SPACE = ' '`, `REASON_SEPARATOR = ': '`.
- `URL = /^https?:\/\/[\x21-\x7e]+$/`, `PHASE = /^[a-z][a-z0-9-]*$/`,
  `RUN_ID = /^[a-z0-9][a-z0-9-]*$/`. These are byte-for-byte the writer's regexes
  (`driver-state.js` lines 13–15).
- `splitOnce(text, separator): readonly [string, string]`. When the separator is missing,
  the second part is `''`, not `undefined`. Every "argument missing" case then fails the
  same regex or the same empty check, with no `undefined` branch. In the spike, a version
  with `undefined` left one surviving mutant; this version left none.
- `parseVerb(verb, rest, line)` uses a `switch`, not a lookup object. With an object, a
  verb such as `constructor` would hit `Object.prototype`. A known verb's helper returns
  `Status | undefined`, and `undefined` becomes `malformed` in `parseStatus`. The
  `default` branch returns `unknown`.

Every function stays under 20 lines, with nesting of 1 or less.

### `src/state-dir.ts`

```ts
import { lstatSync, mkdtempSync } from 'node:fs';
import { join } from 'node:path';

const RUN_DIR_PREFIX = 'run-';
const STATUS_FILE = 'status';

export const createStateDir = (parent: string): string =>
  mkdtempSync(join(parent, RUN_DIR_PREFIX));

export const holdsStatus = (stateDir: string): boolean =>
  lstatSync(join(stateDir, STATUS_FILE), { throwIfNoEntry: false }) !== undefined;
```

```
parent/                 (given; F-003 owns it)
  run-r1PE9c/           createStateDir → new, empty, mode 0700
  run-bB0SgV/           second run → its own directory
    status              holdsStatus → true
```

Error semantics: a missing `parent` throws `ENOENT` from `mkdtempSync`. A `stateDir` that
is a file throws `ENOTDIR` from `lstatSync`. A missing `stateDir` returns `false`: no entry
means no `status`. Nothing is caught.

"Used by that run only" comes from uniqueness: no other caller is given the path. F-001
has no lock, because no evidence asks for one.

### Pinned external behaviour

Pinned on 2026-12-21 (UTC) by running `../craft/scripts/driver-state.sh` (craft 2.1.0, commit
`adc779d`, Node v22.22.3), each case in its own `mktemp -d` state dir. Bytes were read
back with `od -c` and code points counted with `[...s].length`.

| Writer call | Exit | `status` bytes |
|---|---|---|
| `finished https://example.test/org/repo/pull/70` | 0 | `FINISHED https://example.test/org/repo/pull/70\n` |
| `finished http://x.test/a` | 0 | `FINISHED http://x.test/a\n` |
| `finished "https://x.test/a b"` / `https://x.test/é` / `ftp://x.test/a` | 2 | none |
| `blocked integrate "not merged feat/x"` | 0 | `BLOCKED integrate: not merged feat/x\n` |
| `blocked build "  a<TAB>b<LF>c  d  "` | 0 | `BLOCKED build: a b c d\n` |
| `blocked build "a: b"` | 0 | `BLOCKED build: a: b\n` |
| `blocked build "a<NEL>b"` / `"a<ZWSP>b"` | 0 | `BLOCKED build: a b\n` |
| `blocked build` + stdin `line1\nline2\n` | 0 | `BLOCKED build: line1 line2\n` |
| `blocked build <300 × x>` | 0 | reason = 240 code points |
| `blocked build <241 × U+1F600>` | 0 | reason = 240 code points (480 UTF-16 units) |
| `blocked build "<239 × x> yz"` | 0 | reason = 239 code points (cut at 240, then trailing space trimmed) |
| `blocked build "   "` | 2 | none (`empty reason`) |
| `blocked Build …` / `blocked 1build …` | 2 | none |
| `yielded r-1 build --prompt <f>` | 0 | `YIELDED r-1 build\n`, plus `resume.prompt` |
| `yielded 0abc ship --prompt <f>` | 0 | `YIELDED 0abc ship\n` |
| `yielded -abc ship --prompt <f>` | 2 | none |
| any verb while `status` exists (one written by craft, or pre-seeded `junk`) | 4 | unchanged |

What the reader can rely on:

- Exactly one line, always ending in `\n`.
- No control, format or line-separator character in a reason.
- No leading or trailing space in a reason, and no whitespace run.
- A reason is 1 to 240 code points long.
- `status` is published by hard link, so a reader never sees a partial file.
- `status` is never overwritten.

Node behaviour, pinned on v22.22.3 in a temp dir:

| Call | Result |
|---|---|
| `mkdtempSync(join(parent,'run-'))` twice | `run-` + 6 random characters, two different names, mode `700`, empty |
| `mkdtempSync` under a missing parent | throws `ENOENT` |
| `lstatSync(<dir>/status, {throwIfNoEntry:false})`, no entry | `undefined` |
| same, `<dir>` missing | `undefined` |
| same, `<dir>` is a file | throws `ENOTDIR` |
| same, `status` is a dangling symlink | a `Stats` object (`isSymbolicLink()` true); `statSync` would throw `ENOENT` |

### Spike

The recommended choices (1A 2A 3A 4A 5A 6A 7A 8A) were built in a throwaway copy of this
repo with the test tables below:

- `npm test`: green, 52 tests, 100 % lines.
- `stryker run`: 100 % (86 mutants killed, none survived).
- `node` with type stripping imports both modules with no build step.

An earlier async variant (`fs/promises`, try/catch on `ENOENT`) left 2 surviving mutants on
the error guard (`error instanceof Error && 'code' in error`). That guard is equivalent,
because fs errors are always `Error`s. Candidate 7 comes from this.

## Decision candidates

| # | Choice | Alternatives (≤3) | Recommendation | Why |
|---|---|---|---|---|
| 1 | `src/` layout (followed by later runs) | **A** flat modules: `src/status.ts`, `src/state-dir.ts`; a port only when a test must swap a dependency it cannot run. **B** hexagonal now: `src/core/status.ts`, `src/ports/state-store.ts`, `src/adapters/fs-state-store.ts`. **C** a folder per PRD area with no ports: `src/hand-off/status.ts`, `src/hand-off/state-dir.ts` | **A** | D-1/R-001. Neither module has a collaborator a test must replace: the parser is pure, and the fs tests run on a real temp dir. A port here is an abstraction for a later need. PRD §10's ports (SessionHost, VcsHost…) arrive with the items whose tests need them. Moving a file into a folder later is a cheap rename. |
| 2 | Parser result shape | **A** discriminated union `finished \| blocked \| yielded \| unknown \| malformed`, never throws. **B** union for the three verbs plus `unknown`; malformed throws. **C** as A, but `malformed` also carries a reason code (`'framing' \| 'url' \| 'phase' \| …`) | **A** | A malformed file is an expected outcome, not a programming error. The union forces each caller to handle every kind (types over runtime checks). R2 and R3 say "a result of its own, never dropped", and a throw is easy to drop. No consumer needs C's code yet (D-1). |
| 3 | Reader strictness on `reason` | **A** accept as written: any non-empty text after `"<phase>: "`, a whitespace-only reason included. **B** treat as `malformed` any reason the writer would not write: control, format or line-separator characters, a whitespace run, a leading or trailing space, or more than 240 code points. **C** re-sanitise and truncate like the writer | **A** | craft is the only writer, and the pin shows it always sanitises. A bad reason has not been seen (D-1), and B adds a 240-code-point boundary plus three character classes to keep alive under Stryker. C silently rewrites what the engine said. Cost of A: a reason that holds e.g. ESC reaches the owner as written. Revisit if one is ever seen. |
| 4 | Framing strictness | **A** exactly one trailing `\n` and no other `\n`, otherwise `malformed`. A `\r` before the `\n` stays in the line: it fails the URL, PHASE and RUN_ID regexes, and under 3A it stays inside a reason. **B** accept a missing final `\n`. **C** read the first line, ignore the rest | **A** | Matches the pinned bytes. The hard-link publish means a reader never sees a partial file, so a missing `\n` or a second line means a foreign writer. C would drop data, which R2's spirit forbids. A costs no more code than B. |
| 5 | State dir naming and creation | **A** `mkdtempSync(join(parent, 'run-'))` gives `run-XXXXXX`. **B** a directory named after the run id. **C** a caller-supplied name (e.g. item id + UTC stamp) with `mkdir` failing on `EEXIST` | **A** | B is not possible: craft's run id is known only after launch, from the transcript (F-006). A is atomic, unique, empty and mode `0700` for free, matching the home's owner-only rule (PRJ-3). C adds a naming input that no test needs. |
| 6 | How "already holds a `status`" is reported | **A** `holdsStatus(stateDir): boolean` via `lstat`, where a symlink counts. **B** `readStatus(stateDir): Status \| { kind: 'absent' }`, which reads and parses. **C** `existsSync(join(stateDir,'status'))` | **A** | A is the smallest form of the evidence. It is a query, so it fits CQS, and it agrees with the writer, which checks with `lstat` (pinned: a dangling symlink counts). C follows symlinks and reports a dangling `status` as absent, which disagrees with craft. B joins reading to parsing before any caller needs that (polling is F-012/F-014 territory). |
| 7 | Sync vs async fs | **A** `node:fs` sync: `mkdtempSync`, `lstatSync(…, { throwIfNoEntry: false })`. **B** `node:fs/promises` with try/catch on `ENOENT` | **A** | `throwIfNoEntry` exists only on the sync call. It removes the error check and its two equivalent mutants (spike). Each call is a single local fs operation, and no event-loop blocking has been seen (D-1). B is the move when the daemon shows one. |
| 8 | Field types | **A** plain `string` fields (`url`, `phase`, `runId`, state dir path). **B** branded types (`type RunId = string & { readonly brand: 'RunId' }`, …), which are type-only and allowed under `erasableSyntaxOnly` | **A** | This is a real tension. The owner's global rules list primitive obsession as a smell, but D-1 refuses an abstraction for a later need. The regex check already happens in the parser, and no caller can confuse these strings yet. Owner's call. |

## Test strategy

No collaborators means no test doubles. `status.test.ts` is pure table tests.
`state-dir.test.ts` uses a real directory from `mkdtempSync(join(tmpdir(), 'craftory-test-'))`
in `beforeEach`, removed with `rmSync(…, { recursive: true, force: true })` in
`afterEach`. It never touches the repo. Each `it`/`it.each` title is Given/When/Then, the
body is AAA, and the function under test sits in `sut`.

### `test/status.test.ts`: `describe('parseStatus')`

Read as (`expect(result).toEqual(expected)`):

| Input | Expected | Kills |
|---|---|---|
| `FINISHED https://example.test/org/repo/pull/70\n` | finished, url | — |
| `FINISHED http://x.test/a\n` | finished | `s?` → `s` |
| `FINISHED https://x.test/~!\n` | finished | class bounds `\x21`/`\x7e` |
| `BLOCKED integrate: not merged feat/x\n` | blocked | — |
| `BLOCKED build-2: a: b\n` | blocked, reason `a: b` | first-`": "` split; `-`/digit in PHASE |
| `BLOCKED build: <241 × U+1F600>\n` | blocked, reason as written | no length cap (3A) |
| `YIELDED r-1 build\n` | yielded | — |
| `YIELDED 0abc ship\n` | yielded | RUN_ID may start with a digit |

Unknown (`{ kind: 'unknown', line: content.slice(0, -1) }`): `DONE https://x.test/a\n`,
`finished https://x.test/a\n` (verbs are case-sensitive), `DONE\n`, `\n`.

Malformed (`{ kind: 'malformed', content }`):

- **Framing:** `''`, `FINISHED https://x.test/a` (no `\n`),
  `FINISHED https://x.test/a\nBLOCKED build: x\n`, `FINISHED https://x.test/a\n\n`.
- **FINISHED:** `FINISHED\n`, `FINISHED \n`, `FINISHED https://\n` (`+`), `FINISHED ftp://x.test/a\n`,
  `FINISHED xhttps://x.test/a\n` (`^`), `FINISHED https://x.test/a b\n` (`$`),
  `FINISHED https://x.test/é\n`, `FINISHED https://x.test/a\r\n`.
- **BLOCKED:** `BLOCKED\n`, `BLOCKED build\n`, `BLOCKED build:x\n`, `BLOCKED build: \n` (empty
  reason), `BLOCKED Build: x\n`, `BLOCKED 1build: x\n`, `BLOCKED bu_ild: x\n`,
  `BLOCKED xbuild_: x\n` (PHASE `$`), `BLOCKED : x\n`.
- **YIELDED:** `YIELDED\n`, `YIELDED r-1\n`, `YIELDED r-1 \n`, `YIELDED r-1  build\n`,
  `YIELDED r-1 build x\n`, `YIELDED -r1 build\n`, `YIELDED R1 build\n`, `YIELDED r_1 build\n`,
  `YIELDED r1_ build\n` (RUN_ID `$`), `YIELDED r-1 1build\n`, `YIELDED r-1 build_\n`.

### `test/state-dir.test.ts`: `describe('state dir')`

| Given / When | Then |
|---|---|
| a parent; two runs get a state dir | two different paths, both with `dirname === parent`, both `readdirSync` → `[]` |
| a parent; one run gets a state dir | `basename` matches `/^run-.{6}$/` (kills the prefix literal mutant) |
| a parent; one run gets a state dir | `statSync(dir).mode & 0o777` is `0o700` |
| a missing parent | throws with `code: 'ENOENT'` |
| a new state dir; checked | `false` |
| a state dir holding `status`; checked | `true` |
| a state dir whose `status` is a dangling symlink; checked | `true` |
| a path that is a file; checked | throws with `code: 'ENOTDIR'` (no swallow) |

Expected outcome, shown by the spike: 100 % lines and a Stryker score of 100. If the dry
run dies with "Worker exited unexpectedly", read the owner's Stryker rule (`stryker.md` in the user-level rules) first.

No property tests. The parser has no paired writer in this repo to round-trip against. The
writer pin above is the oracle, and the table holds its outputs.

## Out of scope

- Reading the run id from a transcript: F-006.
- Halting the project on an unknown verb: F-014. F-001 only returns `unknown`.
- Refusing a launch on a stale directory: F-012. F-001 only reports `holdsStatus`.
- Where the craftory home lives and its permissions: F-003. `createStateDir` takes the parent
  as input.
- Sessions, probes and the journal: F-002 and the M1 probes.
- `next.md`, `next.prompt` and `resume.prompt`: no F-001 evidence reads them.
- Removing `status` to resume a yielded run (HND-7): a later hand-off item.
- A CLI entry point or `bin`: no evidence needs one yet.

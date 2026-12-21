# Design — home-project-registry-init

> Brief: F-003 (PRJ-1, PRJ-2, PRJ-3). The craftory home, outside every git work tree, with
> owner-only permissions. `init` registers a project (name, path, backlog file, PRD file when
> there is one, default engine, craft config name when there is one, channel, policy), changes
> no file of the repository and gives the lines the owner must commit. Several projects sit
> side by side.
> Status: draft → self-reviewed ×3 → revised against rulings R-017..R-028 (no open candidate)

## Context

- **Third code in the repo.** `src/` holds `status.ts` (pure), `state-dir.ts` and
  `journal.ts` (`node:fs` sync). This design adds three files next to them. No `bin` in
  `package.json`, no runtime dependency.
- **Current exports this design builds next to (none of them changes):**
  - `src/state-dir.ts`: `createStateDir(parent: string): string` (mkdtemp, returns the path:
    D-2's counter-case, a command that returns the handle it made), `holdsStatus(stateDir: string): boolean`
    (the `lstatSync(…, { throwIfNoEntry: false }) !== undefined` idiom, R-008).
  - `src/journal.ts`: `appendEvent(journal: string, transition: Transition): void`,
    `readJournal(journal: string): readonly JournalEvent[]`, types `Transition`
    (`kind: 'launch'`, `prompt`, `flags`, `approvals`), `JournalEvent`.
  - `src/status.ts`: `parseStatus(content: string): Status`.
- **Binding rules.** `docs/DOCTRINE.md` D-1: the smallest code that makes the evidence pass;
  counter-case R-013 for fields of a persisted format the evidence names. `docs/RULINGS.md`
  R-002 (flat `src/`, a port only when a test must swap a dependency it cannot run), R-003
  (plain string fields), R-009 (sync fs; extended here under D-1), R-014 (approvals are a map
  action → verdict, plain strings), R-015 (the caller gives the journal path; this item says
  where the home puts it, `journal.ts` keeps its signature), R-010 (no fold until an item
  derives a value). D-2: a command returns nothing; a query answers. R-017..R-028 settle
  this design's twelve candidates; the design below follows them.
- **PRD.** PRJ-1..3 (`docs/PRD.md` lines 279-287). Neighbours that set the boundary: SAF-1
  (line 537: approvals are data in the home, `init` asks — the asking is F-022), SAF-6
  (line 557: same OS user, the home is reachable; mode bits stop other users only), I3
  (craftory changes no repository), I8 (every step is safe to redo), BKL-1 (line 298: the
  backlog is declared in the craft manifest, `backlog: { source: file, ref: <file> }`), E23
  (line 76: craft reads its input as a backlog id only when the manifest declares
  `backlog:`). §16 (line 803) leaves the layout of the home to design.
- **craft's manifest file.** `.claude/workflow.md` by default. With `--config <name>` craft
  reads `./.claude/craft-<name>.md` (or `~/.claude/craft-<name>.md`) instead and never falls
  back (`../craft/docs/guides/customizing.md` lines 297-312, `../craft/skills/run/SKILL.md`
  lines 81-94). So the file that must declare `backlog:` depends on the config name. This
  repo's own `.claude/workflow.md` is a filled example.
- **Runtime and gate.** Node type stripping, `erasableSyntaxOnly`, `exactOptionalPropertyTypes`,
  imports end in `.ts`. `npm test` = `tsc --noEmit` + `biome check` + `vitest run --coverage`
  (80 % lines). CI (`.github/workflows/ci.yml`, ubuntu, Node 22.18.0 / 22.x / 24.2.0 / 24.x)
  runs the same, then `stryker run` (break 80, mutates `src/**/*.ts`). Part gate:
  `npx stryker run --mutate src/<file>.ts`.
- **Test style.** Copy `test/state-dir.test.ts` and `test/journal.test.ts`: a real dir from
  `mkdtempSync(join(tmpdir(), 'craftory-test-'))` in `beforeEach`, `rmSync(…, { recursive: true, force: true })`
  in `afterEach`, `it.each` tables with `$name`, Given/When/Then titles, `// Arrange / Act / Assert`,
  a `sut` variable, named constants (`OWNER_ONLY_MODE = 0o700`, `PERMISSION_BITS = 0o777`
  already exist in `test/state-dir.test.ts`), `toThrow(expect.objectContaining({ code }))`
  for fs errors. No mock of `node:fs`.

## Requirements

1. R1. `openHome(home)` refuses, by throwing, a `home` path that lies inside a git work tree,
   and then creates nothing. Otherwise it makes the directory (and missing parents) and
   returns. A second call on the same home succeeds.
2. R2. A home created by `openHome` has permission bits `0700`, under the umask `022` of the
   dev machine and of CI.
3. R3. `registerProject(home, project)` stores the project record in the home.
   `readProjects(home)` returns every registered project, in registration order (integer-like
   names aside, see the edge table), each equal
   to the record given. Two projects with different names sit side by side.
4. R4. `init(home, project)` opens the home, registers the project, and returns nothing.
   `linesToCommit(project)` returns the lines the owner must commit: the manifest file's
   path and its `backlog:` front matter when that file does not exist in the repository,
   else no line. The caller prints them (R-025).
5. R5. Neither `init` nor `linesToCommit` changes a file of the repository at `project.path`:
   `git status --porcelain --ignored` is empty before and after, on a repository with and
   without a manifest.
6. R6. Filesystem errors are rethrown, never swallowed (a home under a regular file throws
   `ENOTDIR`).

## Design

### `src/` tree

```
src/
  status.ts      (exists)
  state-dir.ts   (exists)
  journal.ts     (exists, unchanged)
  home.ts        openHome                                   (node:fs sync)
  registry.ts    registerProject, readProjects, type Project (node:fs sync)
  init.ts        init, linesToCommit                         (composes home + registry; one lstat in the repo)
test/
  home.test.ts  registry.test.ts  init.test.ts
```

One concept per file (R-002). No port: the fs is a real temp dir, git is the real binary in
a temp dir, and nothing needs a swap.

### Home layout (R-017, R-019, R-020)

```
<home>/              0700   default ~/.craftory once a CLI exists; tests: <mkdtemp>/home
  projects.json      the registry: one JSON object, project name → record
  journal            JSON lines (R-011); location fixed here, created by its first appender (F-007)
```

### Flow

```mermaid
flowchart LR
  C["caller (test now, CLI later)"] -->|"init(home, project)"| H{"openHome: a .git entry<br/>in home or an ancestor?"}
  H -- yes --> X["throw Error: craftory home is inside a git work tree: &lt;home&gt;"]
  H -- no --> M["mkdirSync(home, recursive, 0o700)"]
  M --> R["registerProject: read projects.json or {},<br/>set [name] = project, write whole"]
  R --> V["return (void)"]
  C -->|"linesToCommit(project)"| Q{"project.path/&lt;manifest&gt; exists?"}
  Q -- yes --> E["[]"]
  Q -- no --> L["lines to commit"]
  E --> P["caller prints"]
  L --> P
```

Example. `init('<tmp>/home', toy)` with `toy = { name: 'toy', path: '<tmp>/repo', backlog: 'BACKLOG.md', engine: 'craft', channel: 'remote-control', policy: { push: 'always', propose: 'always' } }`
returns nothing. Then `linesToCommit(toy)` on a repository with no `.claude/workflow.md`
returns:

```
.claude/workflow.md
---
backlog:
  source: file
  ref: BACKLOG.md
---
```

After `init`, `<tmp>/home/projects.json` holds
`{"toy":{"name":"toy","path":"<tmp>/repo","backlog":"BACKLOG.md","engine":"craft","channel":"remote-control","policy":{"push":"always","propose":"always"}}}`.
With `config: 'ci'` the first line is `.claude/craft-ci.md`. When that file exists,
`linesToCommit` returns `[]`. The repository's `git status --porcelain --ignored` stays empty in all cases.

### `src/home.ts`

```ts
import { lstatSync, mkdirSync } from 'node:fs';
import { dirname, join } from 'node:path';

const GIT_ENTRY = '.git';
const OWNER_ONLY_DIR = 0o700;

const holdsGitEntry = (dir: string): boolean =>
  lstatSync(join(dir, GIT_ENTRY), { throwIfNoEntry: false }) !== undefined;

const insideWorkTree = (path: string): boolean => {
  if (holdsGitEntry(path)) return true;
  const parent = dirname(path);
  return parent !== path && insideWorkTree(parent);
};

export const openHome = (home: string): void => {
  if (insideWorkTree(home))
    throw new Error(`craftory home is inside a git work tree: ${home}`);
  mkdirSync(home, { recursive: true, mode: OWNER_ONLY_DIR });
};
```

Notes:

- The walk starts at `home` itself, so a missing home is fine: `lstat` of a missing entry
  returns `undefined`. It stops at the root, where `dirname('/') === '/'`.
- `lstat` sees a `.git` file too (linked worktrees and submodules; pinned below), and a
  `.git` symlink.
- `recursive: true` makes the second `init` a no-op instead of `EEXIST` (pinned), and creates
  a missing parent such as `~/.local/state` if the default ever moves there. Every directory
  it creates gets `0700` (pinned).
- The umask only clears bits, so `0700 & ~umask` never widens. No `chmod`, no umask code.
- An existing home keeps its mode: `mkdirSync` on an existing dir changes nothing (pinned).
  R-022 keeps it so.

### `src/registry.ts`

```ts
import { lstatSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

export type Project = {
  readonly name: string;
  readonly path: string;
  readonly backlog: string;
  readonly prd?: string;
  readonly engine: string;
  readonly config?: string;
  readonly channel: string;
  readonly policy: Readonly<Record<string, string>>;
};

type Registry = Readonly<Record<string, Project>>;

const REGISTRY_FILE = 'projects.json';

const registryPath = (home: string): string => join(home, REGISTRY_FILE);

const readRegistry = (home: string): Registry => {
  const file = registryPath(home);
  if (lstatSync(file, { throwIfNoEntry: false }) === undefined) return {};
  return JSON.parse(readFileSync(file, 'utf8'));
};

export const readProjects = (home: string): readonly Project[] =>
  Object.values(readRegistry(home));

export const registerProject = (home: string, project: Project): void => {
  const registry: Registry = { ...readRegistry(home), [project.name]: project };
  writeFileSync(registryPath(home), JSON.stringify(registry));
};
```

Notes:

- The missing-file branch is the first `init` on a fresh home; it is not a swallowed error.
- `{ ...old, [name]: project }` replaces a record of the same name in place (R-026)
  and keeps insertion order, so `readProjects` lists projects in registration order.
- The `JSON.parse` annotation is the same trust boundary R-016 accepts for the journal:
  craftory alone writes the registry.
- No trailing newline: the spike showed a `LINE_END` constant here is a surviving mutant,
  since nothing reads lines.

### `src/init.ts`

```ts
import { lstatSync } from 'node:fs';
import { join } from 'node:path';
import { openHome } from './home.ts';
import { type Project, registerProject } from './registry.ts';

const DEFAULT_MANIFEST = '.claude/workflow.md';

const manifestOf = (project: Project): string =>
  project.config === undefined
    ? DEFAULT_MANIFEST
    : `.claude/craft-${project.config}.md`;

const backlogDeclaration = (manifest: string, backlog: string): string[] => [
  manifest,
  '---',
  'backlog:',
  '  source: file',
  `  ref: ${backlog}`,
  '---',
];

export const init = (home: string, project: Project): void => {
  openHome(home);
  registerProject(home, project);
};

export const linesToCommit = (project: Project): readonly string[] => {
  const manifest = manifestOf(project);
  if (
    lstatSync(join(project.path, manifest), { throwIfNoEntry: false }) !==
    undefined
  )
    return [];
  return backlogDeclaration(manifest, project.backlog);
};
```

`init` is a command and `linesToCommit` a query (D-2, R-025); the caller prints the lines.
`init` writes in the home alone, and the home is refused inside any work tree, so no write
can land in the repository. `linesToCommit` touches no file: one `lstat` of the manifest
path in the repository.

### Edge behaviour: in or out

| Case | In F-003? | Behaviour | Why |
|---|---|---|---|
| home missing, parent exists | in | created `0700` | first `init` |
| home and its parent missing | in | both created `0700` | `recursive`; free |
| home exists (second `init`) | in | no-op, registry updated | two projects side by side |
| home inside a work tree, a folder of it, or its `.git` dir | in | throws, nothing created | the evidence |
| home under a regular file | in, as no swallow only | throws `ENOTDIR` | R6 |
| same project name registered twice | in | the later record replaces the earlier (R-026) | free with a keyed object; I8 |
| a project named like an integer (`2024`) | out | listed before the others: JS orders integer-like keys first | order is not in the evidence; not observed |
| repo without the manifest / with it, with and without a config name | in | `linesToCommit` gives the lines / `[]` | the evidence |
| manifest exists but has no `backlog:` key | out | `linesToCommit` gives `[]` | preflight checks the key (PRJ-4, M3); R-021 |
| project with engine `plain` | out | `linesToCommit` still gives the craft lines | not observed (D-1) |
| home path given relative | out | the walk stops at `.` and misses ancestors | callers pass `homedir()`-based or `mkdtemp` paths |
| home reached through a symlink into a repo | out | not refused (lexical walk) | not observed (D-1) |
| `GIT_DIR` / `GIT_WORK_TREE` / `core.worktree` pointing elsewhere | out | ignored | a session works in a checkout with a `.git` entry |
| existing home with wider bits | out | left as is (R-022) | not observed |
| `push`/`propose` not approved | out | registered as given | refusing it is F-022 (SAF-1) |
| `project.path` not a repository, or not trusted | out | registered as given | PRJ-4, PRJ-5 |
| two `init` at once | out | last write wins | one owner at one desk |

### Pinned behaviour

Pinned on 2026-12-21 (UTC), macOS, Node v22.22.3, git 2.56.1, each case in its own
`mktemp -d`.

`git rev-parse --is-inside-work-tree`, run with that directory as cwd:

| Where | stdout | exit |
|---|---|---|
| a dir outside any repo | stderr `fatal: not a git repository (or any of the parent directories): .git` | 128 |
| a repo root / a folder of it | `true` | 0 |
| the repo's `.git` dir / a folder in it | `false` | 0 |
| `git -C <missing dir>` | stderr `fatal: cannot change to '<dir>': No such file or directory` | 128 |
| a linked worktree (its `.git` is a file, `-rw-r--r--`) | `true` | 0 |
| a dir outside any repo, with `GIT_DIR=<repo>/.git` in the env | `true` | 0 |

From Node, `execFileSync('git', ['rev-parse', '--is-inside-work-tree'], { cwd })`: outside a
repo throws with `status: 128`, `code: undefined`; a missing binary or a missing `cwd`
throws with `status: null`, `code: 'ENOENT'`.

`node:fs` and `node:os` (permission bits, octal):

| Call | umask 022 | umask 077 | umask 002 |
|---|---|---|---|
| `mkdirSync(p, { mode: 0o700 })` | 700 | 700 | 700 |
| `mkdirSync('a/b/c', { recursive: true, mode: 0o700 })`, all three new | 700 each | 700 each | 700 each |
| `writeFileSync(f, x, { mode: 0o600 })`, new file | 600 | 600 | 600 |
| `writeFileSync(f, x)`, new file | 644 | 600 | 664 |
| `writeFileSync` with `mode: 0o600` over an existing `0644` file | 644 (mode ignored) | — | 644 |
| `mkdirSync(existing 0755 dir, { recursive: true, mode: 0o700 })` | stays 755, returns `undefined` | — | stays 755 |
| `mkdirSync(existing dir, { mode: 0o700 })` | throws `EEXIST` | `EEXIST` | `EEXIST` |
| `os.homedir()` with `HOME=<x>` in the env | `<x>` | | |

Runtime:

| Probe | Result |
|---|---|
| a package whose `bin` is `src/cli.ts` (shebang `#!/usr/bin/env node`), run as `node src/cli.ts` | runs |
| same, installed globally from its `npm pack` tarball (copied under `node_modules`) | throws `ERR_UNSUPPORTED_NODE_MODULES_TYPE_STRIPPING` |
| same, installed globally from its folder (`npm install -g <dir>`, a symlink) | runs |
| `process.umask(0o022)` in a test, under `npx stryker run` | the dry run fails: `Setting process.umask() is not supported in workers` (plain `vitest` uses `forks` and accepts it) |

### Spike

The ruled shape (R-017..R-028: no file mode, `init` void, `linesToCommit` a query) was
built in a throwaway copy of the repo, with the sketches above and the tests below. Re-run
on 2026-12-21 (UTC), macOS, umask `022`; it replaces a first spike on the pre-ruling shape.

- `npm test`: green, 82 tests (19 new: home 7, registry 4, init 8), 100 % lines.
- `stryker run --mutate src/home.ts`: 100 % (19 killed, 3 timeouts; a rerun gave 18 and 4).
  A timeout counts as detected. The rerun named them: `parent !== path` → `true` (the walk
  never stops at the root, a real loop), and three that are not loops (`!== undefined` →
  `false`, the `if` body emptied, `recursive` → `false`), so the count varies with worker
  speed.
- `stryker run --mutate src/registry.ts`: 92.31 % (12 killed, 1 survived). The survivor is
  `readFileSync(file, 'utf8')` → `readFileSync(file, "")`: it returns a Buffer, and
  `JSON.parse` turns it back into the same UTF-8 string. Equivalent; above break 80.
- `stryker run --mutate src/init.ts`: 100 % (21 killed, 2 timeouts; a rerun gave 22 and 1,
  the `'backlog:'` literal emptied, not a loop). A timeout counts as detected.

### Suggested parts

| Part | Files | Context block |
|---|---|---|
| 1 | `src/home.ts`, `test/home.test.ts` | new export `openHome(home: string): void`; idiom from `holdsStatus` in `src/state-dir.ts`; constants `OWNER_ONLY_MODE`, `PERMISSION_BITS` as in `test/state-dir.test.ts`; fixture `execFileSync('git', ['init', '-q', repo])` from `node:child_process` |
| 2 | `src/registry.ts`, `test/registry.test.ts` | new exports `type Project`, `registerProject(home: string, project: Project): void`, `readProjects(home: string): readonly Project[]`; the home is a bare `mkdtemp` dir (no `openHome` needed) |
| 3 | `src/init.ts`, `test/init.test.ts` | new exports `init(home: string, project: Project): void` and `linesToCommit(project: Project): readonly string[]`; imports `openHome` (part 1), `registerProject`, `Project` (part 2); `init` tests assert with `readProjects` (part 2) and `git -C <repo> status --porcelain --ignored`; `linesToCommit` tests assert the returned lines and the same empty status |

Each part's gate: `npm test`, then `npx stryker run --mutate src/<file>.ts`. If the dry run
dies with "Worker exited unexpectedly", read the owner's Stryker rule (`stryker.md` in the
user-level rules) first.

## Decision candidates

All twelve are settled. The Ruling column records the outcome; the alternatives stay for the trail.

| # | Choice | Alternatives (≤3) | Recommendation | Why | Ruling |
|---|---|---|---|---|---|
| 1 | Where the home lives; how tests override it | **A** every function takes `home: string`; the default `join(homedir(), '.craftory')` is computed by the CLI when it lands (candidate 8, R-024); a test that spawns the CLI later sets `HOME` (pinned: `homedir()` honours it). **B** a `homePath()` that reads `CRAFTORY_HOME`, default `~/.craftory`. **C** an XDG state dir (`$XDG_STATE_HOME/craftory`, else `~/.local/state/craftory`) | **A** | Same posture as R-015 and R-007: the caller gives the location; R-015 refused an env variable for the journal. Tests pass a `mkdtemp` path and never reach the real home. B adds a setting no test needs: `HOME` already redirects a child process. C is a Linux convention and more code; macOS has no XDG default. | R-017: A |
| 2 | How "outside every git work tree" is detected | **A** walk the lexical path from `home` up to `/`, refuse when any level holds a `.git` entry (`lstat`). **B** `git rev-parse --is-inside-work-tree` run from the nearest existing ancestor; exit 128 = outside. **C** both | **A** | A needs no subprocess and handles a missing home by itself. B must still find an existing ancestor (git cannot `cd` into a missing dir, pinned), must tell exit 128 from a missing binary (pinned), answers `true` outside any repo when `GIT_DIR` is set (pinned), and answers `false` inside `.git`, so a home in `<repo>/.git` would pass; A refuses it. A misses symlinked paths and `core.worktree`: not observed (D-1). | R-018: A |
| 3 | Registry on disk; is registering a journal event | **A** `<home>/projects.json`: one JSON object keyed by project name, rewritten whole; not journaled. **B** one file per project, `<home>/projects/<name>.json`. **C** a `kind: 'register'` journal event; projects = the register events of the journal | **A** | PRJ-2 separates policy from state; the registry is policy, the journal is transitions. A is one read and one write. B turns a name into a path segment, so it needs a name check against `../`. C adds a kind to `Transition` and makes F-006 and F-023 fold the journal to find a project's policy: the first fold R-010 defers. No evidence asks to journal a registration. | R-019: A |
| 4 | Where the home puts the journal (left to F-003 by R-015) | **A** `<home>/journal`, one for the home; recorded in the layout now, created by its first appender (F-007). **B** `<home>/<project-name>/journal`, one per project. **C** F-003 records nothing; F-007 decides | **A** | R-010: craftory's state is one ordered list. A keeps it one file. B puts the name in a path (same check as 3B) and splits the order. No code lands here: a path helper with no caller would be dead code. Cost: F-007's launch events then need a project field (R-013 counter-case, added before any real journal exists). | R-020: A |
| 5 | What "the lines the owner must commit" are | **A** the manifest craft will read (`.claude/craft-<config>.md` with a config name, else `.claude/workflow.md`) is absent → its path and the `backlog:` front matter; present → no line. **B** as A, plus a present manifest with no `backlog:` line → the lines to add (a text scan of the front matter). **C** always the path and the block | **A** | PRJ-1 says "if any". A covers the fresh repository with one `lstat`. B parses a file craft owns; preflight already checks the key (PRJ-4, M3). C asks the owner to commit lines that may already be there. | R-021: A |
| 6 | Owner-only mode and an existing wider home | **A** `mkdirSync(home, { recursive: true, mode: 0o700 })`; an existing home is left as is. **B** as A, plus `chmodSync(home, 0o700)` on every open (repairs it). **C** as A, plus refuse a home whose bits are wider than `0700` | **A** | The umask cannot widen `0700` (pinned), so no umask code. A home craftory made is already `0700`. B and C handle a case no one has seen, each with a test to keep its mutant dead. | R-022: A |
| 7 | Mode of files in the home | **A** none: files take the umask default (`644` under `022`); the `0700` dir already stops other users. **B** `{ mode: 0o600 }` on each file craftory creates in the home | **A** | The evidence is "the home is readable by its owner only", and a `0700` dir is. B costs one option per write and one test each; it matters only once a file leaves the home, which has not happened. Owner's call: the brief's context names `0600 files`. | R-023: A |
| 8 | `init` as a CLI now, or a function only | **A** function only; the first `bin` and argv parsing land with the first item that runs craftory live (F-008 runs `init` and `start` on the toy repository). **B** `bin` now: `src/cli.ts` with `node:util` `parseArgs`, tested by spawning `node src/cli.ts`. **C** `bin` now: an in-process `main(argv): number` plus a shebang file | **A** | The evidence is met by tests on the function. B: a spawned child runs outside Stryker's in-process runner, so `cli.ts` mutants are not reached by the run (hunch: one `npx stryker run --mutate src/cli.ts` on a spike shows it). C: the shebang file is a line no test covers. Both meet the pinned trap: a `.ts` `bin` installed from a tarball fails type stripping; only a linked install runs. | R-024: A |
| 9 | `init`'s output | **A** `init(home, project): readonly string[]` returns the lines; the caller prints them. **B** `init(home, project, print: (line: string) => void): void`. **C** no `init`: the caller composes `openHome`, `registerProject` and a query `linesToCommit(project)` | **A** | A is one call to test and to wrap. It bends CQS as `createStateDir` already does (a command that returns what it made). B adds a callback parameter for one caller. C moves the composition, and the evidence "init changes no file", into a caller that does not exist yet. | R-025: against the recommendation, and neither A nor C as written: `init(home, project): void` stays a command, the query `linesToCommit(project)` sits beside it in `init.ts`, and the caller prints (D-2) |
| 10 | Same name registered twice | **A** the later record replaces the earlier. **B** refused with a thrown error | **A** | A is free with the keyed object and makes `init` safe to redo (I8). B adds a branch and a test for a case not observed. | R-026: A |
| 11 | Shape of the project record | **A** `prd?` and `config?` optional and omitted when absent; `engine`, `channel` plain strings; `policy: Readonly<Record<string, string>>`, action → verdict, as given by the caller. **B** as A, but `policy: { approvals: Record<string, string> }`, so caps and the cut mode join later beside it. **C** as A, but `prd` and `config` are `string \| null`, always present | **A** | R-003, R-014. Under `exactOptionalPropertyTypes` an omitted key round-trips through JSON exactly; `null` is a second "absent" value. B shapes the record for M3 and M5. R-013's counter-case covers fields the evidence names, and caps are not named; the registry is rewritten whole on each `init`, so a later reshape is a re-`init`, not a lost line. Before F-022, policy is whatever the caller passes. | R-027: A |
| 12 | How a refused home is signalled | **A** `throw new Error('craftory home is inside a git work tree: <home>')`. **B** a result union (`{ kind: 'opened' } \| { kind: 'refused' }`), as `parseStatus` returns | **A** | A refusal stops `init`; a throw stops it with no branch in the caller, and the message names the path. `parseStatus` returns a union because an unknown verb is data to keep (R-004); a refused home is not. | R-028: A |

Settled before this design, never candidates: three flat files (R-002); plain string fields
(R-003); sync `node:fs` (D-1, as R-009); `journal.ts` unchanged (R-015); no fold (R-010).

## Test strategy

No collaborators, so no test doubles. Each file gets a real `mkdtemp` dir in `beforeEach`,
removed in `afterEach`. No test reaches `homedir()`; every home is under the `mkdtemp` dir.
Git fixtures use `execFileSync('git', ['init', '-q', repo])`; commits pass
`-c user.name=… -c user.email=…`, since CI has no git identity.

### `test/home.test.ts` — `describe('openHome')`

| Given / When | Then | Proves / kills |
|---|---|---|
| `it.each`: a missing home; a missing home under a missing parent; opened | bits `& 0o777` are `0o700` | R1, R2; the `mode` and `recursive` mutants |
| an opened home; opened again | still a directory, no throw | second `init`; `recursive` |
| `it.each`: a home at a work tree root, in a folder of it, in its `.git` dir; opened | throws the message naming the home; `statSync(home, { throwIfNoEntry: false })` is `undefined` | the evidence; the walk and its stop condition; check before create |
| a home under a regular file; opened | throws `ENOTDIR` | R6 |

### `test/registry.test.ts` — `describe('registry')`

| Given / When | Then | Proves |
|---|---|---|
| an empty home; read | `[]` | the missing-file branch |
| `it.each`: one project; two projects (a craft one with `prd`, `config` and approvals, a plain one without them); the same name twice; registered, then read | `toEqual` the expected list, in order | R3, "side by side", optional fields omitted, R-026 |

### `test/init.test.ts` — `describe('init')` and `describe('linesToCommit')`

Fixture: a git repo with a committed `BACKLOG.md`; `home = join(dir, 'home')`. One table of
four repository cases feeds both `it.each`:

| Row | `linesToCommit` returns |
|---|---|
| no craft manifest | `.claude/workflow.md` and the block |
| a committed `.claude/workflow.md` | `[]` |
| a config name `toy`, only `.claude/workflow.md` committed | `.claude/craft-toy.md` and the block |
| a config name `toy` and a committed `.claude/craft-toy.md` | `[]` |

- `init`, per row: `git -C <repo> status --porcelain --ignored` is `''` after the call
  (nothing new, changed or ignored in the repository; the fixture leaves it `''` before) and
  `readProjects(home)` equals `[project]`. This is the evidence "init changes no file of the
  repository".
- `linesToCommit`, per row: the returned lines above, and the same status is `''` after the
  call. The query alone leaves the repository untouched too; the assertion holds R5 for it.

Trap: mode assertions depend on the umask. Under umask `077` the `mode` mutants survive,
since the default is already `0700`. A test cannot pin the umask: `process.umask()` throws in
Stryker's workers (pinned). The dev machine and the spike ran under `022`. Hunch, unverified:
GitHub's ubuntu runner also runs under `022`; a `umask` step in the mutation job would show it.

No property test: no parser or round trip with a free-form input is added; JSON round trip
is the platform's.

## Out of scope

- `init` asking for each approval and refusing a project without `push`/`propose`: F-022.
- The guard that denies a write in the home: F-023.
- The `bin`, argv parsing and the default home path: R-024. Printing `linesToCommit`'s
  lines is the caller's job (R-025); that caller lands with the `bin`.
- Writing the journal: its location is fixed here, its first appender is F-007.
- Preflight (the manifest's `backlog:` key, the channel, trust): PRJ-4, PRJ-5.
- The scope ledger, the inbox, the event recorder, sessions, probes: their items.
- Validating `path`, `engine` or `channel` values: no evidence asks.

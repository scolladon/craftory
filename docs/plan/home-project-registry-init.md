# Plan — home-project-registry-init

> Source: design doc `docs/design/home-project-registry-init.md` · Rulings `R-017, R-018, R-019, R-020, R-021, R-022, R-023, R-024, R-025, R-026, R-027, R-028`
> The plan is the implementation script AND the knowledge handoff. Part agents start
> with zero context: whatever a part block omits is paid later as agent rediscovery.
> `plan-lint.sh` enforces the schema below — the plan phase cannot close without it.

## Sizing rules

- Every part costs a full agent lifecycle (spin-up, zero-context rebuild, gate) — it
  must earn it. No standalone test-only parts for FEATURE code: coverage/interop/property
  tests fold into the implementation part whose code they exercise. EXCEPTION:
  test-infra-only and docs-only parts (tooling config, test helpers, fixtures,
  harness/ADV/property suites, docs/prose) with no `src/` delta ARE standalone — they
  have no implementation part to fold into.
- A part that would be a pure test pass over already-landed code merges into its
  neighbour.
- A part should land in ~100 tool calls. More than ~5 RED→GREEN cycles, or more than 6
  files in its `### Context` block, is two parts. What counts is a backticked path:
  backtick the files the part CREATES or EDITS, and write read-only reference paths in
  plain text.

Three parts, one per concept file, in order. Each ships one source file and its test
file, two RED→GREEN cycles, and lands as its own commit. Part 3 imports parts 1 and 2,
so the parts are sequential in one working tree.

```
Part 1  src/home.ts      openHome                      <- nothing
Part 2  src/registry.ts  Project, registerProject,     <- nothing
                         readProjects
Part 3  src/init.ts      init, linesToCommit           <- home.ts, registry.ts
```

Example of the end state: `init('<tmp>/home', toy)` returns nothing and writes
`<tmp>/home/projects.json` = `{"toy":{...}}`; `linesToCommit(toy)` on a repository with no
`.claude/workflow.md` returns `['.claude/workflow.md', '---', 'backlog:', '  source: file',
'  ref: BACKLOG.md', '---']`; the repository's `git status --porcelain --ignored` stays `''`.

## Shared constraints (every part)

- **Repo state.** src/ holds status.ts, state-dir.ts and journal.ts. This plan adds
  src/home.ts, src/registry.ts and src/init.ts next to them. Do not touch the existing
  three, nor their tests, nor package.json (no `bin`: init is a function only), nor the
  configs.
- **Doctrine.** docs/DOCTRINE.md D-1: the smallest code that makes the evidence pass. D-2:
  a command returns nothing, a query answers (`init` returns `void`, `linesToCommit`
  answers). Write each module exactly as its Context block gives it; add no option, guard,
  catch, chmod, umask call, file mode or helper beyond it.
- **Runtime.** Node type stripping, no build step. tsconfig.json sets erasableSyntaxOnly,
  verbatimModuleSyntax, exactOptionalPropertyTypes, noUncheckedIndexedAccess,
  allowImportingTsExtensions. So: no enum, no namespace, no parameter properties; relative
  imports end in `.ts`; a type-only import uses an inline `type` (`import { type Project,
  readProjects } from '../src/registry.ts';`). Under exactOptionalPropertyTypes an optional
  key is left out, never set to `undefined` (see `projectAt` in part 3).
- **Layout (R-002).** Flat: one file per concept directly under src/. No port, no folder,
  no barrel/index file.
- **Public surface decision.** Every new export is a module export, public to the rest of
  the package: `openHome` (part 1); `Project`, `registerProject`, `readProjects` (part 2);
  `init`, `linesToCommit` (part 3). Internal (not exported): `GIT_ENTRY`,
  `OWNER_ONLY_DIR`, `holdsGitEntry`, `insideWorkTree`, `Registry`, `REGISTRY_FILE`,
  `registryPath`, `readRegistry`, `DEFAULT_MANIFEST`, `manifestOf`, `backlogDeclaration`.
  The package is private: no bin, no barrel, no API report, no README API section, no
  registry of commands. The only downstream surface gates are tsc, Biome, vitest coverage
  (80 % lines over src/) and the CI Stryker job (.github/workflows/ci.yml runs
  `npm run mutation`, i.e. `stryker run` over src/**/*.ts; stryker.config.json breaks under
  80). Nothing else to pre-pay.
- **Test style.** Copy test/state-dir.test.ts and test/journal.test.ts. Lines to copy:

      import { afterEach, beforeEach, describe, expect, it } from 'vitest';

      const OWNER_ONLY_MODE = 0o700;
      const PERMISSION_BITS = 0o777;

      beforeEach(() => {
        dir = mkdtempSync(join(tmpdir(), 'craftory-test-'));
      });

      afterEach(() => {
        rmSync(dir, { recursive: true, force: true });
      });

      it('Given …, When …, Then …', () => {
        // Arrange
        const sut = openHome;

        // Act
        …

        // Assert
        expect(statSync(result).mode & PERMISSION_BITS).toBe(OWNER_ONLY_MODE);
      });

      // a throw: one combined comment
      // Act / Assert
      expect(() => sut(filePath)).toThrow(
        expect.objectContaining({ code: 'ENOTDIR' }),
      );

      // a table: it.each([{ name: '…', … }])('Given $name, When …, Then …', ({ … }) => { … })

  Expected values are named constants at the top of the file. No test doubles: no module
  here has a collaborator a test cannot run. No mock of node:fs; real mkdtemp dirs, the
  real git binary.
- **Never the real home.** Every home path sits under the test's mkdtemp dir. No test calls
  `homedir()`. The tests rely on the OS temp dir having no `.git` entry on its path (true
  on macOS `/var/folders/…` and on CI's `/tmp`).
- **Git fixtures.** `execFileSync('git', ['init', '-q', repo])` from node:child_process.
  Commits pass `-c user.name=… -c user.email=… -c commit.gpgsign=false`: CI has no git
  identity, and the owner's global git config signs commits (the spike's init tests took
  2.6 s with signing and 0.5 s without; a locked signing agent would fail them).
- **Umask.** Never call `process.umask()` in a test: it throws in Stryker's workers
  ("Setting process.umask() is not supported in workers", pinned in the design). Mode
  assertions rely on the umask `022` of the dev machine (checked: `umask` prints `022`)
  and of CI.
- **Mutation.** Assert with exact equality (`toBe`, `toEqual` on whole lists). The design
  spike, re-run during planning with exactly the code and tests below (Node v22.22.3, git
  2.56.1, umask 022), scored: home.ts 100 % (22 mutants: 21 killed, 1 timeout; the count of
  timeouts varies with worker speed and a timeout counts as detected), registry.ts 92.31 %
  (one equivalent survivor, see part 2), init.ts 100 % (20 killed, 3 timeouts). `npm test`
  was green with 82 tests at 100 % lines. If `npx stryker run` dies with "Worker exited
  unexpectedly", read the owner's user-level Stryker rule (stryker.md under the user's
  Claude rules folder) before theorising. A survivor other than the one named in part 2
  means a missing row or a loose assertion: fix the test, not the code.
- **Hygiene.** No suppression comments of any flavour, no try/catch anywhere (errors
  propagate: the design's R6), no provenance refs (ruling, design, PRD or backlog ids) in
  source or test, titles included. Functions under 20 lines, nesting 0 or 1, named
  constants instead of magic literals, no comment that says what.
- **Formatting.** Biome: single quotes, space indent. Run
  `npx biome check --write <the part's two files>` before the gate. The code below is
  already in Biome's format, except where a part says otherwise.
- **Commits.** One conventional commit per part, one line, no body, no AI trace (no
  trailer, no session link, no agent name). Commit only the part's two files.

## Decision candidates

None open. R-017..R-028 settle the design's twelve candidates. Planning surfaced no new
load-bearing choice. Two readings of the design, made explicit so no part re-opens them:

- The design's refusal row "a home at a work tree root" is read as a home *directly under*
  the root (`<repo>/home`), not the root itself: the same row asserts "nothing created",
  which cannot hold for a path that already exists.
- The design's "home under a regular file throws ENOTDIR" holds, but the error comes from
  the walk's first `lstatSync(<file>/home/.git)`, not from `mkdirSync`: `throwIfNoEntry:
  false` only turns ENOENT into `undefined`. Same code, same assertion; no divergence from
  the sketch.

One addition to the design's fixture: `-c commit.gpgsign=false` on fixture commits (see
Shared constraints, Git fixtures). Test-only, no source change.

## Part 1 — open the craftory home outside every git work tree

### Context

Files this part CREATES:

- `src/home.ts` — exports `openHome(home: string): void`. Imports lstatSync, mkdirSync
  from node:fs; dirname, join from node:path.
- `test/home.test.ts` — one top-level `describe('openHome')`.

Read-only references (plain text, do not edit): design doc
docs/design/home-project-registry-init.md sections "src/home.ts", "Edge behaviour",
"Pinned behaviour", "Test strategy"; src/state-dir.ts `holdsStatus` for the lstat idiom
(`lstatSync(join(stateDir, STATUS_FILE), { throwIfNoEntry: false }) !== undefined`, R-008);
test/state-dir.test.ts for `OWNER_ONLY_MODE`, `PERMISSION_BITS` and the ENOTDIR assertion;
docs/RULINGS.md R-017, R-018, R-022, R-023, R-028.

Final module, the whole file:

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

Why each detail, so nobody "improves" it:

- The walk is lexical (R-018): it starts at `home` itself, so a missing home is fine
  (`lstat` of a missing entry gives `undefined`), and stops at the root, where
  `dirname('/') === '/'`. No `git rev-parse` subprocess: it answers `false` inside `.git`
  and `true` anywhere when `GIT_DIR` is set (pinned in the design).
- `lstat`, not `existsSync`: a `.git` file (linked worktree, submodule) or symlink counts.
- The check runs before `mkdirSync`, so a refused home creates nothing (R-028).
- `recursive: true` makes a second open a no-op instead of EEXIST and creates missing
  parents, each `0700`. An existing home keeps its mode (R-022). No chmod, no umask code:
  the umask only clears bits, so `0700` never widens.
- The error is a plain `Error` whose message names the home (R-028), not a result union.

Test constants and fixture (top of test/home.test.ts):

    import { execFileSync } from 'node:child_process';
    import { mkdtempSync, rmSync, statSync, writeFileSync } from 'node:fs';
    import { tmpdir } from 'node:os';
    import { join } from 'node:path';
    import { afterEach, beforeEach, describe, expect, it } from 'vitest';
    import { openHome } from '../src/home.ts';

    const OWNER_ONLY_MODE = 0o700;
    const PERMISSION_BITS = 0o777;
    const REFUSAL = 'craftory home is inside a git work tree: ';

    describe('openHome', () => {
      let dir: string;

      beforeEach(() => {
        dir = mkdtempSync(join(tmpdir(), 'craftory-test-'));
      });

      afterEach(() => {
        rmSync(dir, { recursive: true, force: true });
      });
      …
    });

Each home path is `join(dir, ...segments)` (outside a repo) or `join(repo, ...segments)`
with `repo = join(dir, 'repo')` after `execFileSync('git', ['init', '-q', repo])`.
`statSync(home, { throwIfNoEntry: false })` returns `undefined` for a missing path.

### TDD steps

1. **RED 1 — a home is created owner-only.** Add
   `it.each([{ name: 'a missing home', segments: ['home'] }, { name: 'a missing home under
   a missing parent', segments: ['state', 'home'] }])` titled
   `'Given $name, When it is opened, Then it is a directory only its owner can use'`.
   Arrange `const sut = openHome; const home = join(dir, ...segments);`, Act `sut(home);`,
   Assert `expect(statSync(home).mode & PERMISSION_BITS).toBe(OWNER_ONLY_MODE);`. Kills the
   `mode` and `recursive` mutants (without `mode` the bits are `755` under umask 022;
   without `recursive` row 2 throws ENOENT).
   Expected failure: src/home.ts does not exist — vitest cannot resolve
   '../src/home.ts' and tsc reports the missing module.
2. **GREEN 1.** Create src/home.ts with `OWNER_ONLY_DIR` and an `openHome` whose body is
   only the `mkdirSync(home, { recursive: true, mode: OWNER_ONLY_DIR })` line (import
   mkdirSync only).
3. **GUARD — opened twice.** `'Given an opened home, When it is opened again, Then it stays
   a directory'`: Arrange `sut(home)` once, Act `sut(home)`, Assert
   `expect(statSync(home).isDirectory()).toBe(true)`. Passes after GREEN 1: `recursive:
   true` makes `mkdirSync` on an existing dir a no-op (pinned).
4. **GUARD — under a regular file.** `'Given a home under a regular file, When it is
   opened, Then it throws ENOTDIR'`: Arrange `const file = join(dir, 'a-file');
   writeFileSync(file, '');`, Act / Assert `expect(() => sut(join(file, 'home'))).toThrow(
   expect.objectContaining({ code: 'ENOTDIR' }))`. Passes after GREEN 1: `mkdirSync`
   throws ENOTDIR and nothing catches it. After GREEN 2 the walk's first `lstatSync` throws
   it instead; the test stays green.
5. **RED 2 — a home inside a work tree is refused.** Add
   `it.each([{ name: 'the root of a work tree', segments: ['home'] }, { name: 'a folder of
   a work tree', segments: ['src', 'home'] }, { name: 'the .git dir of a work tree',
   segments: ['.git', 'home'] }])` titled `'Given a home in $name, When it is opened, Then
   it throws naming the home and creates nothing'`. Arrange
   `const repo = join(dir, 'repo'); execFileSync('git', ['init', '-q', repo]); const home =
   join(repo, ...segments);`. Act / Assert
   `expect(() => sut(home)).toThrow(`${REFUSAL}${home}`);` then
   `expect(statSync(home, { throwIfNoEntry: false })).toBeUndefined();`. Row 1 finds `.git`
   one level up, row 2 two levels up, row 3 at `<repo>` while the home sits inside `.git`
   (the case git rev-parse would miss).
   Expected failure: `openHome` creates the directory and returns, so vitest reports
   "expected [Function] to throw an error" for every row.
6. **GREEN 2.** Add `GIT_ENTRY`, `holdsGitEntry`, `insideWorkTree`, the lstatSync, dirname
   and join imports, and the guarded throw, exactly as in Context.
7. **REFACTOR.** Nothing to extract. Check: the file matches Context byte for byte after
   Biome, no try/catch, `openHome` is the only export. Run the gate; Stryker is expected at
   100 % (22 mutants). The timeouts it reports (`parent !== path` → `true` is a real
   infinite walk; others vary with worker speed) count as detected.

### Gate

    npx biome check --write src/home.ts test/home.test.ts
    npm test
    npx stryker run --mutate src/home.ts

`npm test` = tsc --noEmit + biome check + vitest run --coverage (80 % lines). The Stryker
score must be at least 80 (break); expected 100. If the dry run dies with "Worker exited
unexpectedly", read the owner's user-level stryker.md rule first. Never commit on a red
gate.

### Commit

    feat: open the craftory home outside every git work tree

## Part 2 — register projects in the home's registry

### Context

Files this part CREATES:

- `src/registry.ts` — exports `type Project`, `registerProject(home: string, project:
  Project): void`, `readProjects(home: string): readonly Project[]`. Imports lstatSync,
  readFileSync, writeFileSync from node:fs; join from node:path. Does not import home.ts.
- `test/registry.test.ts` — one top-level `describe('registry')`.

Read-only references (plain text, do not edit): design doc sections "src/registry.ts",
"Home layout", "Edge behaviour", "Test strategy"; src/journal.ts `readJournal` for the
accepted `JSON.parse` boundary (R-016); src/state-dir.ts `holdsStatus` for the lstat
idiom; docs/RULINGS.md R-019, R-023, R-026, R-027.

Final module, the whole file:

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

Why each detail, so nobody "improves" it:

- One JSON object keyed by name, rewritten whole (R-019); not a journal event.
- `{ ...old, [name]: project }` replaces a same-name record in place (R-026) and keeps
  insertion order, so `readProjects` lists in registration order. Integer-like names sort
  first in JS objects: out of scope (design edge table), no test.
- The missing-file branch is a fresh home, not a swallowed error. Any other fs error
  propagates.
- `JSON.parse` returns `any`, assigned to `Registry` with no runtime check: the trust
  boundary R-016 accepts, since craftory alone writes the file. tsc accepts it as written
  (checked in the spike).
- No file mode (R-023): the `0700` home already keeps other users out. No trailing newline:
  nothing reads lines, and a `LINE_END` constant would be a surviving mutant.
- The registry works on any existing directory; it does not call `openHome` (init.ts
  composes them in part 3). Tests use a bare mkdtemp dir as the home.
- `prd` and `config` are optional keys left out when absent (R-027): under
  exactOptionalPropertyTypes the omitted key round-trips through JSON exactly.

Test constants and fixture (top of test/registry.test.ts):

    import { mkdtempSync, rmSync } from 'node:fs';
    import { tmpdir } from 'node:os';
    import { join } from 'node:path';
    import { afterEach, beforeEach, describe, expect, it } from 'vitest';
    import {
      type Project,
      readProjects,
      registerProject,
    } from '../src/registry.ts';

    const CRAFT_PROJECT: Project = {
      name: 'toy',
      path: '/work/toy',
      backlog: 'BACKLOG.md',
      prd: 'docs/PRD.md',
      engine: 'craft',
      config: 'toy',
      channel: 'remote-control',
      policy: { push: 'always', propose: 'always' },
    };
    const PLAIN_PROJECT: Project = {
      name: 'notes',
      path: '/work/notes',
      backlog: 'TODO.md',
      engine: 'plain',
      channel: 'inbox',
      policy: {},
    };
    const MOVED_CRAFT_PROJECT: Project = {
      ...CRAFT_PROJECT,
      path: '/work/toy-moved',
    };

    describe('registry', () => {
      let home: string;

      beforeEach(() => {
        home = mkdtempSync(join(tmpdir(), 'craftory-test-'));
      });

      afterEach(() => {
        rmSync(home, { recursive: true, force: true });
      });
      …
    });

The `path` values are data only (never touched on disk), so a fixed string is fine.

### TDD steps

1. **RED 1 — an empty home has no project.** `'Given an empty home, When the projects are
   read, Then there is none'`: Arrange `const sut = readProjects;`, Act
   `const result = sut(home);`, Assert `expect(result).toEqual([]);`.
   At this step the test file imports `readProjects` only; the three project constants and
   the `registerProject` and `type Project` imports arrive with RED 2.
   Expected failure: src/registry.ts does not exist — vitest cannot resolve
   '../src/registry.ts' and tsc reports the missing module.
2. **GREEN 1.** Create src/registry.ts with `Project`, `Registry`, `REGISTRY_FILE`,
   `registryPath`, `readRegistry` and `readProjects` exactly as in Context (import
   lstatSync and readFileSync). `readRegistry` lands whole here: RED 1 covers the
   missing-file branch; RED 2's rows exercise and pin the parse branch.
3. **RED 2 — registered projects come back.** Add
   `it.each([{ name: 'one project', registered: [CRAFT_PROJECT], expected: [CRAFT_PROJECT]
   }, { name: 'two projects', registered: [CRAFT_PROJECT, PLAIN_PROJECT], expected:
   [CRAFT_PROJECT, PLAIN_PROJECT] }, { name: 'the same name twice', registered:
   [CRAFT_PROJECT, PLAIN_PROJECT, MOVED_CRAFT_PROJECT], expected: [MOVED_CRAFT_PROJECT,
   PLAIN_PROJECT] }])` titled `'Given $name registered, When the projects are read, Then
   each record comes back in registration order'`. Arrange `const sut = registerProject;`,
   Act `for (const project of registered) sut(home, project);`, Assert
   `expect(readProjects(home)).toEqual(expected);`. Row 2 proves side by side and the
   omitted optional keys; row 3 proves replace-in-place (R-026) and kills the
   `=== undefined` → `true` mutant (a registry always read as `{}` would keep one project).
   Expected failure: `registerProject` is not exported — tsc reports the missing export and
   each row fails with "sut is not a function".
4. **GREEN 2.** Add writeFileSync to the import and `registerProject` exactly as in Context.
5. **REFACTOR.** Nothing to extract. Check: the file matches Context after Biome, no
   try/catch, no file mode, exports are exactly the three. Run the gate. Stryker is expected
   at 92.31 % (12 killed, 1 survived). The one survivor is equivalent and accepted:
   `readFileSync(file, 'utf8')` → `readFileSync(file, "")` returns a Buffer, and
   `JSON.parse` turns it back into the same UTF-8 string. Do not add a test or change the
   code for it. Any other survivor is a missing row.

### Gate

    npx biome check --write src/registry.ts test/registry.test.ts
    npm test
    npx stryker run --mutate src/registry.ts

The Stryker score must be at least 80 (break); expected 92.31. If the dry run dies with
"Worker exited unexpectedly", read the owner's user-level stryker.md rule first. Never
commit on a red gate.

### Commit

    feat: register projects in the home's registry

## Part 3 — init a project and give the lines to commit

### Context

Depends on parts 1 and 2 being committed in this working tree (src/home.ts exports
`openHome(home: string): void`; src/registry.ts exports `type Project`,
`registerProject(home: string, project: Project): void`,
`readProjects(home: string): readonly Project[]`).

Files this part CREATES:

- `src/init.ts` — exports `init(home: string, project: Project): void` (a command) and
  `linesToCommit(project: Project): readonly string[]` (a query). Imports lstatSync from
  node:fs, join from node:path, `openHome` from './home.ts', `type Project` and
  `registerProject` from './registry.ts'.
- `test/init.test.ts` — one top-level `describe('project init')` holding the fixture and
  two nested describes, `describe('init')` and `describe('linesToCommit')`.

Read-only references (plain text, do not edit): design doc sections "src/init.ts", "Flow",
"Edge behaviour", "Test strategy"; this repo's .claude/workflow.md for the front matter
craft reads; docs/RULINGS.md R-021, R-024, R-025; docs/DOCTRINE.md D-2.

Final module, the whole file:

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

Why each detail, so nobody "improves" it:

- `init` returns nothing and `linesToCommit` is a separate query; the caller prints (D-2,
  R-025). No print callback, no bin, no argv parsing (R-024).
- The manifest craft reads is `.claude/craft-<config>.md` with a config name, else
  `.claude/workflow.md`; craft never falls back from one to the other (R-021).
- An existing manifest gives `[]` even when it lacks `backlog:`: preflight checks that key
  later (R-021, design edge table). An engine `plain` project still gets the craft lines:
  not observed, no branch (D-1).
- `init` writes only in the home, and `openHome` refuses a home inside any work tree, so
  no write lands in the repository. `linesToCommit` does one `lstat` in the repository and
  writes nothing.

Test constants, helpers and fixture (top of test/init.test.ts, Biome-formatted):

    import { execFileSync } from 'node:child_process';
    import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
    import { tmpdir } from 'node:os';
    import { dirname, join } from 'node:path';
    import { afterEach, beforeEach, describe, expect, it } from 'vitest';
    import { init, linesToCommit } from '../src/init.ts';
    import { type Project, readProjects } from '../src/registry.ts';

    const BACKLOG = 'BACKLOG.md';
    const DEFAULT_MANIFEST = '.claude/workflow.md';
    const CONFIG = 'toy';
    const CONFIG_MANIFEST = '.claude/craft-toy.md';
    const GIT_FIXTURE_CONFIG = [
      '-c',
      'user.name=craftory',
      '-c',
      'user.email=craftory@example.invalid',
      '-c',
      'commit.gpgsign=false',
    ];
    const backlogBlock = (manifest: string): readonly string[] => [
      manifest,
      '---',
      'backlog:',
      '  source: file',
      `  ref: ${BACKLOG}`,
      '---',
    ];

    const REPOSITORY_CASES = [
      {
        name: 'no craft manifest',
        committed: [],
        config: undefined,
        expected: backlogBlock(DEFAULT_MANIFEST),
      },
      {
        name: 'a committed default manifest',
        committed: [DEFAULT_MANIFEST],
        config: undefined,
        expected: [],
      },
      {
        name: 'a config name and only the default manifest',
        committed: [DEFAULT_MANIFEST],
        config: CONFIG,
        expected: backlogBlock(CONFIG_MANIFEST),
      },
      {
        name: 'a config name and its committed manifest',
        committed: [CONFIG_MANIFEST],
        config: CONFIG,
        expected: [],
      },
    ];

    const git = (repo: string, args: readonly string[]): string =>
      execFileSync('git', ['-C', repo, ...GIT_FIXTURE_CONFIG, ...args], {
        encoding: 'utf8',
      });

    const commitRepository = (repo: string, files: readonly string[]): void => {
      execFileSync('git', ['init', '-q', repo]);
      for (const file of [BACKLOG, ...files]) {
        mkdirSync(dirname(join(repo, file)), { recursive: true });
        writeFileSync(join(repo, file), '');
      }
      git(repo, ['add', '.']);
      git(repo, ['commit', '-q', '-m', 'fixture']);
    };

    const projectAt = (path: string, config: string | undefined): Project => ({
      name: 'toy',
      path,
      backlog: BACKLOG,
      engine: 'craft',
      ...(config === undefined ? {} : { config }),
      channel: 'remote-control',
      policy: { push: 'always', propose: 'always' },
    });

    describe('project init', () => {
      let dir: string;
      let repo: string;
      let home: string;

      beforeEach(() => {
        dir = mkdtempSync(join(tmpdir(), 'craftory-test-'));
        repo = join(dir, 'repo');
        home = join(dir, 'home');
      });

      afterEach(() => {
        rmSync(dir, { recursive: true, force: true });
      });

      describe('init', () => { … });

      describe('linesToCommit', () => { … });
    });

Notes on the fixture: the repository and the home are siblings under the mkdtemp dir, so
the home is outside the work tree and `projects.json` never shows in the repository's
status. A freshly committed fixture has `git status --porcelain --ignored` = `''` (no
untracked, changed or ignored file). `projectAt` spreads `config` in only when given:
`config: undefined` would not type-check under exactOptionalPropertyTypes. The `-c` flags
on `git status` are harmless. tsc accepts the `REPOSITORY_CASES` table as written
(checked in the spike).

### TDD steps

1. **RED 1 — init registers and leaves the repository unchanged.** In `describe('init')`,
   `it.each(REPOSITORY_CASES)` titled `'Given a repository with $name, When the project is
   initialised, Then it is registered and the repository is unchanged'`, destructuring
   `({ committed, config })`. Arrange `const sut = init; commitRepository(repo, committed);
   const project = projectAt(repo, config);`, Act `sut(home, project);`, Assert
   `expect(readProjects(home)).toEqual([project]);` then
   `expect(git(repo, ['status', '--porcelain', '--ignored'])).toBe('');`. The missing
   `home` also proves `init` opens it (without `openHome`, `registerProject` throws ENOENT).
   At this step the test file imports `init` only from '../src/init.ts'; the
   `linesToCommit` import arrives with RED 2.
   Expected failure: src/init.ts does not exist — vitest cannot resolve '../src/init.ts'
   and tsc reports the missing module.
2. **GREEN 1.** Create src/init.ts with the openHome and registry imports and `init` only.
3. **RED 2 — the lines to commit.** In `describe('linesToCommit')`,
   `it.each(REPOSITORY_CASES)` titled `'Given a repository with $name, When the lines to
   commit are asked, Then they are given and the repository is unchanged'`, destructuring
   `({ committed, config, expected })`. Arrange `const sut = linesToCommit;
   commitRepository(repo, committed); const project = projectAt(repo, config);`, Act
   `const result = sut(project);`, Assert `expect(result).toEqual(expected);` then the same
   empty-status assertion. Rows 1 and 3 kill the literal and `manifestOf` mutants; rows 2
   and 4 kill the `!== undefined` mutants; row 3 proves craft never falls back to the
   default manifest.
   Expected failure: `linesToCommit` is not exported — tsc reports the missing export and
   each row fails with "sut is not a function".
4. **GREEN 2.** Add the lstatSync and join imports, `DEFAULT_MANIFEST`, `manifestOf`,
   `backlogDeclaration` and `linesToCommit` exactly as in Context.
5. **REFACTOR.** Nothing to extract. Check: the file matches Context after Biome, no
   try/catch, exports are exactly `init` and `linesToCommit`, `init` returns `void`. Run
   the gate; Stryker is expected at 100 % (about 20 killed and 3 timeouts; a timeout counts
   as detected).

### Gate

    npx biome check --write src/init.ts test/init.test.ts
    npm test
    npx stryker run --mutate src/init.ts

The Stryker score must be at least 80 (break); expected 100. If the dry run dies with
"Worker exited unexpectedly", read the owner's user-level stryker.md rule first. Then the
phase gate `npm test` must be green with every part landed (expected 82 tests, 100 %
lines). Never commit on a red gate.

### Commit

    feat: init a project and give the lines to commit

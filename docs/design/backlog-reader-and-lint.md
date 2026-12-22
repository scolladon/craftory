# Design — backlog-reader-and-lint

> Brief: F-009 (BKL-1, BKL-2, BKL-3). A reader of the backlog file, with no model: id, checkbox,
> title, and the optional fields dependencies, engine, size and done-check. `craftory backlog
> lint` names each faulty line. The file is read from the default branch as the VCS host has it,
> after a fetch.
> Status: self-reviewed ×2

## Context

- **What exists.** `src/cli.ts` dispatches `init` and `start`; `projectAt(home, directory)` gives
  the registered project; a thrown error makes the command exit 1. A `Project` holds `path` and
  `backlog` (default `BACKLOG.md`). Nothing reads a backlog or calls git.
- **The live case.** `docs/probes/F-008.md`, finding 6: after a run the toy's `main` stayed one
  commit behind the host. Seen again for this design: the checkout shows T-002 open, the host
  shows it ticked.
- **Rules that bind it.** D-1 (smallest code), D-2 and R-025 (a command returns nothing; a query
  answers), R-002 (flat `src`, no port the tests do not need), R-003 (plain strings), R-049
  (`execFileSync`), R-050 (a tool's own error is thrown as is), R-070 (`parseArgs`), R-072 (the
  project registered at the current directory).
- **The files read today.** `BACKLOG.md` has 60 item lines: 52 with all four fields, and M5 to M12
  with none. The toy has 5. craft ticks a line with one of two suffixes: ` — [design](…)` here,
  ` ([design](…))` in the toy.

## Requirements

1. R1. Each item line gives an id, a done flag and a title. Its fields are read when present.
2. R2. A line ticked by craft, with either suffix, still parses.
3. R3. `craftory backlog lint` names each faulty line by its number and the reason, and exits 1.
   With no fault it prints nothing and exits 0.
4. R4. The text comes from the default branch of the remote, after a fetch. A dirty working tree,
   an unpushed commit and a stale local branch are not seen.
5. R5. Reading changes no file of the checkout, no local or remote-tracking branch, no index and
   no `FETCH_HEAD`.
6. R6. A failed fetch throws. An older copy is never read in its place.
7. R7. This repository's `BACKLOG.md` has no fault.

## Design

The design below assumes the recommended option of each candidate (C1 to C7).

```
~/toy $ craftory backlog lint
src/cli.ts              cwd ~/toy → its Project { path, backlog: 'BACKLOG.md' }
  ├ src/default-branch.ts
  │    fetchDefaultBranch(path)              host's HEAD ──► refs/craftory/default
  │    readFromDefaultBranch(path, backlog)  the file at that ref, as text
  └ src/backlog.ts
       findFaults(text)                      pure

    - [x] **T-001** Reverse ([design](x.md))     line 1   an item, done
      - size: XL                                 line 2   BACKLOG.md:2: unknown size: XL
    - [ ] T-002 Count                            line 3   BACKLOG.md:3: not an item line: - [ ] T-002 Count
                                                          exit 1
```

### The syntax

```
- [ ] **<id>** <title>          an open item; [x] is a done one
  - size: S|M|L
  - deps: none | <id>[, <id>]...
  - engine: craft|plain
  - Evidence: <text>            the done-check
```

- **An id** starts with a letter, a digit or `_`, then holds letters, digits, `_` and `-`. It goes
  into a prompt and a comma separates ids in `deps`, so an id holds neither a space nor a comma,
  and does not start with `-`.
- **A title** is the rest of the line, craft's suffix included.
- **A field** is an indented `- <name>: <value>` line. It belongs to the nearest checkbox line
  above it. Fields under a faulty item line therefore never land on the item before.
- **`deps`** absent and `deps: none` both give an empty list.
- **Every other line is prose**: `covers`, `Delivers`, `Not here`, `Record`, tables, headings, and
  a bullet that quotes an item line, such as line 32 of `BACKLOG.md`.

### What is faulty

| Line | Reason printed |
|---|---|
| A list line that opens with a checkbox and is not an item line: no bold id, no title, `[X]`, `[~]`, `[]`, an indented one | `not an item line: <the line>` |
| An item line whose id an earlier line holds | `duplicate id: F-7` |
| A `deps` entry that no item line holds; `F-7 F-8` and an empty value fall here too | `unknown dependency: F-99` |
| A `size` that is not `S`, `M` or `L` | `unknown size: XL` |
| An `engine` that is not `craft` or `plain` | `unknown engine: Craft` |

**Not checked** (D-1, none was seen): a misspelt field name (`dep:`), a missing field, a field given
twice (the last one counts), an item that depends on itself, a cycle, an item line inside a code
fence, a `* [ ]` list. A file with CRLF line ends is not supported: each of its item lines is
reported as not an item line.

### `src/backlog.ts` (new)

```ts
export type Item = {
  readonly id: string;
  readonly done: boolean;
  readonly title: string;
  readonly deps: readonly string[];
  readonly size?: string | undefined;
  readonly engine?: string | undefined;
  readonly doneCheck?: string | undefined;
};
export type Fault = { readonly line: number; readonly reason: string };

const CHECKBOX = /^\s*- \[.?\]/;
const ITEM = /^- \[([ x])\] \*\*(\w[\w-]*)\*\* (.+)$/;
const FIELD = /^\s+- (size|deps|engine|Evidence):\s*(.*)$/;

export const readItems = (text: string): readonly Item[] => …
export const findFaults = (text: string): readonly Fault[] => …
```

Two pure queries on the text. Neither throws. `line` counts from 1. `readItems` leaves out a faulty
item line and keeps a faulty field value as written; `findFaults` is what tells. A line can carry
several faults, one per unknown dependency.

### `src/default-branch.ts` (new)

```ts
const DEFAULT_BRANCH = 'refs/craftory/default';

// git fetch --quiet --no-tags --no-write-fetch-head origin +HEAD:refs/craftory/default
export const fetchDefaultBranch = (checkout: string): void => …
// git cat-file blob refs/craftory/default:<file>
export const readFromDefaultBranch = (checkout: string, file: string): string => …
```

A command and a query (D-2). Both run `git` from the PATH with `execFileSync` in the checkout. The
remote is `origin`. git's own error is thrown: no remote, no network, no such file.

### `src/cli.ts`

```ts
const lintBacklog = ({ path, backlog }: Project): void => {
  fetchDefaultBranch(path);
  const faults = findFaults(readFromDefaultBranch(path, backlog));
  for (const { line, reason } of faults)
    console.log(`${backlog}:${line}: ${reason}`);
  if (faults.length > 0) throw new Error(`${backlog} has faulty lines`);
};
```

`USAGE` gains `craftory backlog lint`. `backlog` with anything but the one word `lint` throws the
usage.

### `BACKLOG.md`

No item changes. "How to read this file" gains the syntax: the values of each field, and that
`Evidence` is the done-check. Its line on checkbox lines says that every list line that opens with
a checkbox is read as an item. That includes M5 to M12: the reader gives them as open items with no
dependency. Keeping them out of a build is for the scope ledger (F-010), not the reader.

### Pinned behaviour

git 2.56.1, macOS, in throwaway clones of a local bare repository. FETCH is the command above.

| Case | Seen |
|---|---|
| FETCH with a dirty file and an unpushed local commit | The remote's text is read. The file, `main` and `origin/main` do not move |
| FETCH after a force-push on the remote | exit 0, the new text; no tag fetched, no `FETCH_HEAD` file |
| The host renames its default branch, `main` to `trunk` | FETCH reads `trunk`. After a plain `git fetch origin`, `origin/HEAD` still names `main`: the old text |
| `origin/HEAD` unset | `origin/HEAD:<file>` exits 128 until a fetch sets it again. FETCH does not use it |
| `git fetch origin HEAD`, then `git fetch origin main` by another process, then read `FETCH_HEAD` | The second fetch's text. `FETCH_HEAD` is shared in one checkout, and separate in each linked worktree |
| `git ls-remote --symref origin HEAD` | `ref: refs/heads/main	HEAD` and the commit. One more network call, not needed |
| FETCH from a linked worktree, from a depth-1 clone | exit 0, the right text |
| `git fetch --prune origin`, `git push --all --dry-run` | The ref stays; it is not pushed |
| FETCH with an unreachable remote | exit 128. The ref still holds the older text, so the throw is what keeps R6 |
| `cat-file` of a missing file | exit 128, `fatal: path 'NOPE.md' does not exist in 'refs/craftory/default'` |
| The remote's HEAD names a branch that does not exist | exit 128, `couldn't find remote ref HEAD` |
| 20 FETCH at once when the ref must move | 1 exits 0, 19 exit 1 with `cannot lock ref`. Two craftory commands at once can fail aloud; a rerun works. No retry (D-1) |
| Live, in a fresh clone of the toy at the stale commit | 1.6 s. T-002 is open in the clone's file and ticked at the ref |

Not pinned: an older git, a remote with another name, a git that asks for a password.

The code above was built in a throwaway copy of the repository: type check, lint, the existing CLI
tests and a run of the command against a local remote pass. `findFaults` gives no fault on this
`BACKLOG.md` and none on the toy's.

## Decision candidates

| # | Choice | Alternatives (≤3) | Recommendation | Why |
|---|---|---|---|---|
| C1 | Which lines are faulty | (a) The five of the table; `[~]` is faulty · (b) The five, plus a field name outside a closed list · (c) The five, with `[~]` read as open | (a) | D-1. No `[~]` and no misspelt name was seen. The cost: `dep: F-003` is read as no dependency, with no word. (b) closes that, and makes each new prose field a change of the code |
| C2 | The done-check | (a) The `Evidence` line · (b) A new `done-check:` field | (a) | Each of the 57 items with fields, here and in the toy, has one. (b) writes the same text twice |
| C3 | Where the file's path comes from | (a) The registered project's `backlog` · (b) `backlog.ref` of the manifest, read at the same ref | (a) | R-027, D-1. `init` writes the manifest's declaration from this value. (b) needs a front matter parser. The cost: a repository whose manifest already names another file needs `init --backlog <file>`; F-030 is the item that checks the key |
| C4 | How the default branch is fetched and read | (a) `HEAD` of `origin` into a ref of craftory's own, `refs/craftory/default` · (b) `git fetch origin HEAD`, then `FETCH_HEAD` · (c) `git fetch origin`, then `origin/HEAD` | (a) | (b) shares one file with a session's `git pull` in the same checkout, both ways. (c) reads the old branch after a rename. The cost of (a): one hidden ref in the owner's repository |
| C5 | What the lint reads | (a) The default branch only; a test of this repository lints its own working file · (b) The default branch, or a working file named as an argument · (c) The working tree | (a) | BKL-3. In craftory, `npm test` checks an edit before the push and CI checks it in the PR. In another repository the author learns of a fault after the merge; (b) waits for that need (D-1) |
| C6 | How faults are told | (a) `<file>:<line>: <reason>` on stdout, one per fault, then a thrown error: exit 1 · (b) One thrown error that holds every line, on stderr | (a) | The lines can be piped, and stay apart from Node's stack trace. The exit code follows R-067 |
| C7 | craft's suffix in the title | (a) Kept in the title · (b) Cut off | (a) | Two suffix shapes exist and nothing matches on a title. (b) guesses where a title ends |

## Test strategy

Vitest, Given/When/Then, `sut`. Real git, no stub and no network (R-002).

- **`test/backlog.test.ts`**, pure:
  - An open item with all its fields; one with none; both ticked suffixes.
  - `deps` with none, one and two ids; a dependency on an item lower in the file.
  - Fields under a faulty item line do not reach the item before it.
  - One fixture holds every row of the fault table, beside sound items, a plain bullet that quotes
    an item line and a `- [link](url)` bullet. The whole list of `{ line, reason }` is asserted, so
    a sound line that is named fails too.
  - This repository's `BACKLOG.md`, read from the working tree: no fault, and at least one item, so
    an empty read cannot pass.
- **`test/default-branch.test.ts`**, in a `mkdtemp` directory: a bare repository as `origin`, a
  clone that pushes, and the checkout under test.
  - A commit pushed by the other clone is read, while the checkout holds a dirty file and an
    unpushed commit. The file and `main` are then unchanged, and no `FETCH_HEAD` exists.
  - The default branch is not called `main`; a second branch holds another text.
  - A pushed commit replaced by a force-push is read.
  - A remote removed after a first good fetch: the fetch throws.
- **`test/cli.test.ts`**:
  - A sound file: nothing printed, resolves.
  - A faulty file on the remote with a sound working tree: the lines are printed, then it throws.
  - `backlog`, `backlog show` and `backlog lint extra` throw the usage.
- **Test git calls** pass `-c user.name`, `-c user.email` and `-c commit.gpgsign=false`, and name the
  branch at `git init`: CI has no identity, and a developer's settings must not matter.
- **Property lens.** Not added: the fixture covers each branch of three small patterns.

## Out of scope

- The scope ledger, and which items are open to build: F-010.
- The next item and unmet dependencies: F-011.
- The check of the manifest's `backlog:` key: F-030.
- Linting a working file from the CLI, unless C5 (b) is chosen.
- A retry when two fetches meet: not seen in use.
- What a scheduler does with a faulty backlog: no scheduler exists.

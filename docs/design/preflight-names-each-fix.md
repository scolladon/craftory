# Design — preflight-names-each-fix

> Brief: F-030 (PRJ-4, PRJ-5). `craftory preflight` checks what a run needs before the first launch, and names the fix of each failure.
> An untrusted directory is refused, with the command that trusts it.
> Status: self-reviewed ×2

## Context

- **What exists.** `init` refuses a project without `push` or `propose` (`refuseUnpublishable` in `src/approvals.ts`), and gives the manifest lines to commit when the file is absent (`linesToCommit` in `src/init.ts`).
  Any other fault of the setup shows at the launch or later, as the error of `git`, `gh` or `claude`.
- **What is missing.** `policy` accepts a refused `push` (R-191). A manifest with no `backlog:` key gives no line (R-021). Nothing looks at the plugin.
- **Rulings kept.** R-050 (no trust check before a launch), R-072 (the project of the current directory), R-076 (the backlog path of the record), R-079 (print each fault, then throw), R-191, R-221 (the yes).
- **R-021** refuses a scan of the manifest in `init`. It still holds there: `linesToCommit` does not change. The brief asks for the scan in `preflight`.
- **Lessons used.** 002: each fix was tried in its state, or the limit is said. 004: the reader of the manifest was compared with the one of craft.
  001 does not apply: `preflight` writes nothing and acts on no run.

## Requirements

1. R1. Each failure prints its problem and its fix. All failures are printed in one call, then the exit is 1.
2. R2. With no failure, nothing is printed and the exit is 0.
3. R3. A manifest with no `backlog:` key fails with the lines to add. The `ref` is the backlog path of the record.
4. R4. A directory that Claude Code does not trust fails, with the command that trusts it.
5. R5. A project whose `push` or `propose` was refused by `policy` fails.
6. R6. `preflight` starts no session, and writes nothing in the home or in the project.

## Design

```
 craftory preflight ─► the project registered here
        │
        ├─ node       process.versions.node
        ├─ trust      claude workspace-trust --json
        ├─ remote     git remote get-url origin ──there──► gh repo view --json url
        ├─ engine     claude plugin list --json ─► craft@… enabled? ─► scripts/driver-state.sh there?
        ├─ manifest   .claude/workflow.md of the checkout
        └─ approvals  the policy of the record
        │
        ├─ no failure ─► prints nothing, exit 0
        └─ failures ───► each one with its fix, then throws: exit 1
```

### An example

A project where `policy push=never` was given, with a manifest that has no `backlog:` key:

```
the manifest .claude/workflow.md has no backlog: key
  fix: add these lines under its first --- line, then commit it
backlog:
  source: file
  ref: BACKLOG.md
craftory needs push approved, or no pull request can exist
  fix: craftory policy push=always, and answer yes at a terminal
Error: preflight: failed checks: 2
```

### The checks and their fixes

| State | Problem printed | Fix printed |
|---|---|---|
| Node out of the range | `Node 24.1.0 is not in ^22.18 \|\| >=24.2` | `install Node 24.2 or later` |
| Not trusted | `Claude Code does not trust <path>` | ``run `claude` in '<path>' once and accept the trust prompt`` |
| Trust not known (C3) | `claude does not say whether it trusts <path>: <its text>` | `claude update, then craftory preflight` |
| No `origin` from git | `git gives no remote origin: <its text>` | `git remote add origin <url>, after git init if this is not a repository` |
| `gh repo view` fails | `gh cannot read the repository: <its text>` | `gh auth login, or git remote set-url origin <url> when the login is good` |
| `engine` of the record is not `craft` | `craftory cannot run the engine plain` | `craftory init --engine craft, with your other flags given again: it replaces the record` |
| `claude plugin list --json` fails, or gives no list | `claude cannot list its plugins: <its text>` | `claude update, then craftory preflight` |
| `git`, `gh` or `claude` cannot be started | The one of its check | `install git`, `install gh`, `install claude` |
| craft not installed | `the plugin craft is not installed` | `claude plugin install craft@scolladon, after claude plugin marketplace add scolladon/craft if the marketplace is unknown` |
| craft disabled for the project | `craft@scolladon is disabled in this project` | `claude plugin enable craft@scolladon` |
| No driver contract | `craft@scolladon has no driver contract: <folder>/scripts/driver-state.sh is missing` | `claude plugin update craft@scolladon`. Read from its folder: `git -C '<folder>' pull` |
| Manifest with a front matter and no key | `the manifest <file> has no backlog: key` | `add these lines under its first --- line, then commit it`, then the 3 lines |
| Manifest absent, or with no front matter | The same | `put these lines at the top of <file>, then commit it`, then the 5 lines of `init` |
| `push`, `propose` or both not `always` | `craftory needs push and propose approved, or no pull request can exist` | `craftory policy push=always propose=always, and answer yes at a terminal` |

Each fix is run in the directory of the project, where `preflight` was run. The text of `git`, `gh` and `claude` goes through `printable`: another program writes it.
The manifest lines do not: `printable` trims, and the indentation is part of the YAML.

### The code

```ts
// src/preflight.ts, new
export type Preflight = {
  readonly claude: string;
  readonly gh: string;
  readonly node: string;            // process.versions.node
  readonly project: Project;
};
export type Failure = { readonly problem: string; readonly fix: string; readonly lines?: readonly string[] };

export const NODE_RANGE = '^22.18 || >=24.2';
export const failuresOf = (asked: Preflight): readonly Failure[]     // a query

// src/cli.ts
const runPreflight = (invocation: Invocation): void => { … };        // prints, then throws
```

- One private function for each check. Each gives a `Failure` or nothing, and `failuresOf` keeps the failures in the order of the figure. There is no list to register a check in: F-031 and F-034 add a line.
- `Invocation` gets `node`, given by `craftory.ts`, as `gh` and `claude` are (D-3).
- `git`, `gh` and `claude` run with `spawnSync` in the checkout: a failure is an answer there, so it hides no other one.
- `preflight` takes no argument. With one, the usage is thrown, as for `backlog lint`.

**What moves in the reused code**

| File | Change |
|---|---|
| `src/init.ts` | `manifestOf` is exported. `backlogKey(backlog)` gives the 3 lines, and `backlogDeclaration` is built on it. What `linesToCommit` returns does not change |
| `src/approvals.ts` | `missingApprovals(policy)` and `unpublishable(missing)` are taken out of `refuseUnpublishable`, which calls them. Only `init` says "not registered", which is false here |
| `src/cli.ts`, `craftory.ts` | The command, `USAGE`, `node` |

`start.ts`, `retry.ts`, `session-host.ts`, `vcs-host.ts` and `default-branch.ts` do not change.

### Node

```ts
const isSupported = (version: string): boolean => {
  const [major = 0, minor = 0] = version.split('.').map(Number);
  if (major === 22) return minor >= 18;
  if (major === 24) return minor >= 2;
  return major > 24;
};
```

Below 22.18 Node does not strip types: `craftory.ts` does not load, and Node's own error shows. What the check catches in real use is a later Node outside the range, such as 24.1.

### Trust, measured on CLI 2.1.358

`claude workspace-trust --json` starts no session, exits 0 in both cases, and answers in 0.5 s. It is there on 2.1.330 too.

| Directory | `trusted` |
|---|---|
| A trusted repository, a subdirectory of it, a worktree of it | `true` |
| An unknown git repository, a parent directory, the home directory | `false` |

- `trusted: true` passes. `trusted: false` is refused.
- Anything else is a failure of its own: a command that fails, an answer that is not JSON, no `trusted` field. The text of the CLI is shown. It does not pass, and it does not say "not trusted".
- No CLI command grants trust. Running `claude` there once does (`docs/probes/PB2.md`).

### The engine, measured on CLI 2.1.358

In a throwaway `CLAUDE_CONFIG_DIR` and a throwaway repository. `claude plugin list --json` answers in 0.45 s and starts no session. An entry of craft has an `id` that starts with `craft@`. The listing holds the installs of other projects too: kept are the entries with no `projectPath` or with the path of this project, and among them the first enabled one, else the first.

| State | What the listing says | Fix tried | Result |
|---|---|---|---|
| Not installed, marketplace unknown | No entry | `plugin install craft@scolladon` | exit 1, asks for `marketplace add` |
| | | `plugin marketplace add`, then the install | exit 0 |
| Not installed, marketplace known | No entry | `plugin install craft@scolladon` | exit 0 |
| Same, the marketplace being a local folder | No entry | `plugin install craft --marketplace scolladon/craft` | **exit 1**: not named for this reason |
| Disabled at user, project or local scope | `enabled: false` | `plugin enable craft@scolladon` | exit 0, finds the scope itself, `enabled: true` |
| Same | | `plugin enable … --scope local` | Works on nothing more: no scope is named |
| Disabled at user and project scope | `enabled: false` | `plugin enable craft@scolladon`, once | `enabled: true` |
| Installed before the driver contract, from GitHub | `installPath` with no `scripts/driver-state.sh` | `plugin update craft@scolladon` | exit 0, refreshes the marketplace itself; the file is there |
| Same, read from a local folder | `readFromFolder` with no such file | `plugin update craft@scolladon` | **exit 0 and nothing changes**: the folder must be updated |

- `enabled` is the value of the merged settings for the directory. `projectEnabled` is one layer of them, and is not read.
- The folder is `readFromFolder` when it is there, else `installPath`, which is stale in the first case.
- **The driver contract** is the file `scripts/driver-state.sh` in that folder. craft ships its side of the contract there. The check proves that this craft knows the contract, not that it respects it: a run proves that.
- For an old install from GitHub, the record of the plugin was set back by hand, since an install always takes the newest commit.

### The remote and the login, measured on gh 2.108.0

`git remote get-url origin` comes first: `start` fetches from `origin`, and `gh` accepts a remote of any name. When it fails, `gh` is not called, and the text of git is shown.
Then `gh repo view --json url` proves the login and the repository in one call of 0.5 s.

| State | exit | Text of `gh` | Which part of the fix |
|---|---|---|---|
| Good | 0 | | |
| No login | 4 | `… please run: gh auth login` | The login |
| A bad token | 1 | `HTTP 401: Bad credentials … Try authenticating with: gh auth login -h github.com` | The login |
| A host `gh` does not know | 1 | `… please use gh auth login` | The login |
| A repository that is not there, or not visible | 1 | `Could not resolve to a Repository with the name …` | The url |
| No network | 1 | `Post "https://api.github.com/graphql": …` | None: the text says it |

One fix line serves all, with the text of `gh` before it. No text is matched.

### The manifest

The file is the one of the checkout: `.claude/workflow.md`, or `.claude/craft-<config>.md`. craft reads it there, from the working tree, before it makes a worktree. So an edit that is not committed passes.

```ts
const FENCE = '---';
const BACKLOG_KEY = /^(["']?)backlog\1\s*:(\s|$)/;
```

The front matter opens when the first line, trimmed, is `---`, and goes to the next such line, or to the end. The key is there when one of its lines matches `BACKLOG_KEY`.

Compared with craft's own functions (`extractFrontmatter` and `parseManifestContent`, craft `e2350d4`) on generated manifests, with LF and CRLF:

| Forms | Manifests both can read | Differences |
|---|---|---|
| Block, flow, quoted key, `backlog :`, a comment, an anchor, a nested `backlog`, block texts, keys that hold the word, the key in the body, no closing fence, no front matter (taken as no key) | 229515 | 0 |
| The same, with a reader broken on purpose (`backlog:{…}` taken as a key) | 229684 | 6860: the search does find a fault |
| The unusual forms below added | 232441 | Only in them |

| Unusual form | Verdict | Effect |
|---|---|---|
| A root that is indented or written `{backlog: …}`, `? backlog`, `!!str backlog:` | Said missing | A false failure |
| A quoted text or a flow value that goes on at column 0 with `backlog:` | Said there | A false pass |
| No `---`, the whole file being YAML with `backlog:` | Said missing | A false failure |

None was seen in a manifest. They wait (D-1).

### The limits

- `backlog:` with nothing under it passes. craft's manifest lint refuses it.
- The `ref` of a manifest is not compared with the backlog of the record.
- A front matter that craft cannot parse passes when a line of it matches: the comparison above covers only manifests that both can read.
- A no-break space beside the colon passes: `\s` takes it, YAML does not.
- With several enabled entries for craft, the folder of the first one is looked at.
- `projectPath` is compared as text: the CLI writes the physical path, also when it is run through a symlink.
- `gh repo view` chooses its repository among the remotes: with a remote named `upstream`, a bad `origin` passes. Giving it the url would lose the ssh host aliases that `gh` resolves from remotes.
- craft reads a manifest with no `---` whole, as YAML. `preflight` says that its key is missing, and the front matter of the fix would then hide its other keys.
- What a CLI with no `workspace-trust` command answers was not measured. `--json` is not an option of `claude` itself, so an error is expected, and it falls in "trust not known".
- `claude update` does not help if a newer CLI removed the command. F-031 declares the versions.
- A project that is not registered gets the error of the other commands.
- Cost: 1.5 s for the four calls, one after the other.

## Decision candidates

| # | Choice | Alternatives (≤3) | Recommendation | Why |
|---|---|---|---|---|
| C1 | Whether `start` runs preflight | (a) A command only · (b) `start` runs it first and refuses · (c) `start` runs it and only warns | (a) | The brief and the PRD name a command, and no evidence line asks for `start`. (b) puts a trust check before the launch, which R-050 refused, adds 1.5 s, and could leave an open run with nobody to adopt it because of a fault it does not need fixed. With (a) an open run sees nothing. F-031 says that its own checks refuse to start: it wires those, and decides then for an open run. The cost: an owner who does not run it learns of a fault from the launch, as today. Trade-off: preflight-at-start -> command-only. Basis: R-050, BRIEF(`craftory preflight`), PRD(ORD-1), DOCTRINE(D-1) |
| C2 | How failures are shown | (a) All of them, each with its fix, then a throw: exit 1; nothing and exit 0 when all pass · (b) Stop at the first · (c) An exit code for each check | (a) | It is how `backlog lint` works. (b) makes the owner run it once per fault, at 1.5 s each. One exit code per kind was refused for statuses (R-067). Trade-off: showing-several-faults -> all-then-throw. Basis: PATTERN(`lintBacklog` in src/cli.ts), R-079, R-067 |
| C3 | How trust is known | (a) `claude workspace-trust --json`; an answer that is not `true` or `false` is a failure of its own · (b) Read `hasTrustDialogAccepted` in `~/.claude.json` · (c) Read the refusal of a `claude --bg` | (a) | The command is not documented, and can go with a version. The key is documented, but only for setting it by hand. (b) must find the git root, map a worktree to its main checkout, and follow `CLAUDE_CONFIG_DIR`: three rules of Claude Code to write again. If (a) breaks, preflight fails and shows the text; if (b) drifts, it gives a wrong verdict in silence. (c) starts a session when the directory is trusted. Trade-off: sign-of-trust -> the-cli-says-it. Basis: PRECEDENT(failed-guard -> blocks, R-197), LESSON(004), BRIEF(PRJ-5), DOCTRINE(D-1) |
| C4 | Whether that replaces R-050 | (a) No: R-050 stays for the launch, and the check is in the command only · (b) Yes: the launch checks trust too | (a) | R-050 is on `src/session-host.ts`. The CLI already refuses the launch, with the same fix in its text. Trade-off: trust-at-the-launch -> the-cli-refuses. Basis: R-050, C1 |
| C5 | What "enabled, with its driver contract" means | (a) `enabled` of craft in `claude plugin list --json`, then the file `scripts/driver-state.sh` in the folder it is read from · (b) Read the settings files and the plugin cache · (c) A lowest version of craft | (a) | The listing is documented and merges the settings. (b) merges them again, and the cache is stale for a plugin read from its folder. (c) needs a figure to keep up to date, and the version of a folder says little between two releases. The cost: the file proves that the contract is there, not that it is kept. Trade-off: sign-of-the-driver-contract -> its-script. Basis: the pick of C3, BRIEF(the engine enabled with its driver contract), DOCTRINE(D-1) |
| C6 | A project whose engine is not `craft` | (a) A failure that names `init --engine craft` · (b) Look for a plugin of that name · (c) Skip the check | (a) | `start` launches `/craft:run` whatever the record says: nothing reads the field. In (b) the fix would be to install a plugin `plain`, which is not one. (c) passes a project that then runs with an engine it did not choose. The plain engine (M9) removes this line. The cost: the fix replaces the record, and says so. Trade-off: engine-craftory-cannot-run -> refused. Basis: LESSON(002), PATTERN(`launchCraft` in src/craft.ts), BRIEF(each fix works in that state) |
| C7 | Which manifest is read | (a) The working tree of the checkout · (b) The default branch, after a fetch | (a) | It is the one craft reads when a session starts. (b) passes a checkout that is behind and has no key, and the run then finds none. `docs/probes/F-008.md` warns of the backlog in the working tree: craftory reads that file from the default branch, and still does. The cost: an edit that is not committed passes. Trade-off: manifest-that-counts -> the-one-craft-reads. Basis: PATTERN(`holdsManifest` in src/init.ts), LESSON(004), DOCTRINE(D-1) |
| C8 | How the key is read | (a) One expression on the lines of the front matter, compared with craft's reader · (b) A YAML dependency · (c) Run craft's own manifest lint | (a) | There is no runtime dependency today, and one key does not pay for the first. (c) ties craftory to a path inside craft that is not in the driver contract. No difference on 229515 generated manifests of the usual forms. The cost: the unusual forms listed above. Trade-off: reading-one-key -> line-expression. Basis: LESSON(004), PATTERN(`src/backlog.ts` reads its file by lines), DOCTRINE(D-1) |
| C9 | How the remote and the login are checked | (a) `git remote get-url origin`, then `gh repo view --json url` with the text of `gh` shown · (b) `gh auth status` · (c) `git ls-remote origin` too | (a) | (b) fails for an account of another host, and says nothing of the repository. (c) would also catch a bad git key, which was never seen. The cost: one fix line for several states of `gh`; its text tells which. Trade-off: sign-of-a-login -> repository-read. Basis: R-092, R-050 (the text of the CLI is shown), DOCTRINE(D-1) |
| C10 | How the Node range is checked | (a) A small function for this range, its text held equal to `package.json` by a test · (b) A reader of any range · (c) The `semver` package | (a) | The range has moved with craft only. (b) writes a parser for one input, (c) adds the first dependency. The cost: a change of the range changes the function too, and the test says so. Trade-off: checking-a-version -> fixed-function. Basis: PATTERN(`CRAFT_NODE_RANGE` in test/package-manifest.test.ts), DOCTRINE(D-1) |

No row asks the owner: none reverses a ruling, and `preflight` changes nothing outside.

## Test strategy

Vitest, Given/When/Then, `sut`. Mutation on the changed lines. No live session.
The first red test: a manifest with a front matter and no `backlog:` key gives a failure that holds the three lines, with the backlog path of the record.

A stub `claude` for this file answers `plugin list --json` and `workspace-trust --json` from two fixture texts, and records its calls. A stub `gh` gives an exit code and a text. `git` is real, on a throwaway repository. The fixtures hold the shapes measured above.

| File | What it proves |
|---|---|
| `test/preflight.test.ts`, new | **The evidence.** One fixture for each row of "The checks and their fixes", with the exact problem and fix. A sound project gives no failure |
| | Two faults at once give two failures, in order. With no `origin`, `gh` is not called |
| | Trust: `true`, `false`, exit 1, a text that is not JSON, no `trusted` field |
| | Engine: a folder without the script beside an `installPath` that has it, and the reverse; `enabled: false` with an entry of another plugin that is enabled; another engine makes no call to the plugin listing; a listing that fails or is no list; a program that cannot be started; the entry of another project or of another marketplace |
| | Manifest: each usual form of the comparison; CRLF; a comment; a nested key; the key after the closing `---`; no front matter; an empty file; no file; a config name; another backlog path |
| | Node: 22.17, 22.18, 23.11, 24.1, 24.2, 25.0 |
| | The calls recorded by the stub hold no `--bg`, and `git status` is clean after |
| `test/cli.test.ts` | `preflight` prints each failure, its fix and the raw lines, then throws the count. A sound project prints nothing. After `policy push=never`, the fix names `craftory policy push=always`. An extra argument gives the usage |
| | A control character in the text of `gh` is not printed raw |
| `test/package-manifest.test.ts` | `NODE_RANGE` is the range of `package.json` |

`test/init.test.ts` and `test/approvals.test.ts` stay as they are and must stay green: what `init` prints and refuses does not move. The usage text in `test/cli.test.ts` gets one line, and its invocation gets `node`.

## Out of scope

- The CLI version, its capability checks, and the refusal of `start` on them: F-031.
- The channel and the Remote Control flag: F-034.
- A list where later items register a check: two more lines need none.
- Doing the fix for the owner: `preflight` only names it.
- The plain engine: M9.

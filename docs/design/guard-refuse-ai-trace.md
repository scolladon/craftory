# Design — guard-refuse-ai-trace

> Brief: F-024 (SAF-4, E15). The guard refuses a push or a PR whose commits, title or body hold a session link
> or an AI trailer. The patterns are a setting.
> Status: self-reviewed ×2, no open candidate

## Context

- **What exists.** `answerTo(home, approvals, payload)` judges each shell command of a session. It knows a push, a
  `gh pr create` and a `gh pr merge` (R-196), and denies the ones that are not approved. It reads no git.
- **What is missing.** An approved push or PR goes out whatever it holds.
- **`commandsIn` cannot serve alone.** It takes quoted texts and heredoc bodies out, and a PR body is one of them.
- **Rulings kept.** R-196 (what a guarded call is), R-197 (a failed guard blocks), R-198 (a discard's push), R-199 (no session
  writes in the home), R-202 (JSON deny, or silence), D-1, D-3, D-4.

## Requirements

1. R1. A push is refused when a commit not yet pushed holds a trace.
2. R2. A PR is refused when its title, its body or its body file holds a trace.
3. R3. A clean push or PR passes. So does a text that only names a trailer.
4. R4. A pattern added in the settings is applied.
5. R5. A body file that cannot be read is refused, and the reason says what to do.
6. R6. A discard's deletion of the remote branch passes. A call that is not guarded runs no git.

## Design

```
 Bash "cd ../toy-wt && git push && gh pr create -t T --body-file $J/pr.md"        cwd: the main checkout
        │
        ├─ approved? ── no ──► deny, as today
        ▼ yes
   three texts, one search
        ├─ the raw command ............................ -m, --title, --body, heredocs
        ├─ git log of what no remote holds ............ the HEAD of each worktree
        └─ the file of --body-file .................... $J found in the command, then in the environment
        │
        ├─ a pattern matches ──► deny: "craftory denies git push: a commit that is not pushed holds an AI trace, "…".
        │                               Take it out in a call of its own, then try again"
        ├─ no file there ──────► deny: "… the guard cannot read <path>. Write it in a call of its own, …"
        └─ nothing ────────────► prints nothing

   patterns = 4 defaults + <home>/ai-traces, one regular expression a line
```

"In a call of its own" matters: the hook runs before the command. `git commit --amend … && git push` is judged on the old
commit, and is denied again.

### The files

| File | Change |
|---|---|
| `src/ai-trace.ts`, new, about 95 lines | The patterns and the three texts. Two queries, below |
| `src/guard.ts`, +25 lines | A runner can be named by its path (`/usr/bin/env git push`). Splits `refusalOfShell`: the approvals first, then `refusalOfTrace` on a guarded call. `answerTo` gets `environment` as a fourth argument, `{}` by default. The payload type gets `cwd` |
| `src/shell-text.ts` | The line of a redirection keeps its direction: `< f` when the command reads `f`, `> f` when it writes it |
| `guard-call.ts`, +1 | Passes `process.env` (D-3, D-4) |

```ts
type Environment = Readonly<Record<string, string | undefined>>;
// The body files that the guarded calls name, as absolute paths.
bodyFilesOf(directory, command, commands, calls, environment): readonly string[]
// Why the call is refused, or nothing.
refusalOfTrace(home, directory, command, files): string | undefined
```

The implementation may group these arguments in one type. `session-settings.ts`, `craft.ts`, `cleanup.ts` and `registry.ts`
do not change. So the hook command and the settings do not either.

### The patterns (C1, C2)

Case does not count, and `^` is the start of a line (flags `im`).

| Default | What it stops |
|---|---|
| `Co-Authored-By:.*@anthropic\.com` | the default commit trailer. A human co-author passes |
| `Claude-Session: *https?:` | the session trailer |
| `claude\.ai/code/session_\w` | the session link, alone in a body |
| `Generated with \[?Claude Code` | the default line of a PR body, with or without its link |

The forms come from the Claude Code docs (settings reference: `attribution.commit`, `attribution.pr`, `attribution.sessionUrl`).
No anchor at a line start: in a command, a trailer can follow a quote (`-m "Co-Authored-By: …"`). The mail, the address and
the product name do the work of the anchor.

| Looked for in | Size | Hits |
|---|---|---|
| all commit messages of this repository | 42 commits | 0 |
| all commit messages of craft and of the toy | 748 and 17 commits | 0 |
| the shell commands of past sessions that are guarded calls | 138 of 5,616 | 0 |

So no false denial there. These sessions ran with the attribution turned off: the zeros say nothing about misses. The words
`Generated with` alone hit 4 of the 138, and each one was a search for traces before a push. That is why the pattern is longer.

**The setting.** `<home>/ai-traces` is a text file that the owner writes by hand. Empty lines are ignored. It adds to the defaults. It is read at each guarded call,
so a change applies at once. No session can write it (R-199).

### The commits of a push (C3)

```
git -C <cwd of the payload> log --exclude=refs/* --all --not --remotes --format=%B
```

`--all` reads the refs and the HEAD of every worktree (git docs, `--single-worktree`). With the refs excluded, only the HEADs stay.
`--not --remotes` takes out what a remote-tracking ref already holds.

Why not the HEAD of the directory: in the 5,616 commands the recorded `cwd` is never the worktree. A session does `cd <worktree> && git push`, and
the worktree is outside its directory, so Claude Code sets the directory back (tools reference, "What persists between commands").

| Tried on git 2.56.1, from the main checkout | Commits read |
|---|---|
| nothing to push; a repository with no commit | none |
| a commit in another worktree, also with a detached HEAD | that commit |
| a branch checked out nowhere, a stash | none |
| the worktree is removed and its branch renamed, as a discard does | none |
| the directory is no repository | exit 128: the call is blocked (R-197) |

**Time.** The git call takes 10 to 20 ms. The guard takes 54 ms on `ls` and about 60 ms on a push. The timeout is 10 s.

### The text of a PR (C4, C5)

| Form, in the 44 `gh pr create` seen | Count | Where the text is read |
|---|---|---|
| a body file named by a variable set in the command | 17 | the file |
| a body file with a full path | 15 | the file |
| a body file under `$CLAUDE_JOB_DIR` | 6 | the file. A hook has this variable too (PB7) |
| `--body`, inline or by `$(cat <<E …)` | 6 | the command |
| `--fill`, `--body-file -` | 0 | the commits, the command |

- `commandsIn` keeps a path, so the file name is read from the line of the call. A `-F` elsewhere in the command does not count.
  Each body file of the line is read. `-dF f`, `-dFf` and `-F=f` count too.
- A variable of the path takes its last value in the command, then the one of the environment.
- Four of these files are written by the same command (`cat > f <<E`). When the lines hold `> f`, the file is not read: its new text is in the
  command, and the old one no longer counts. A file that the command only reads (`wc -c < f`) is read.
- With no variable read, 21 of 44 PRs would be refused once. In PB12 a refused push ended the run `BLOCKED`, so a needless denial can cost a run.
- `gh pr merge` gets the same check, since it is a guarded call. That adds no line.

### Edge behaviour

| Case | What happens |
|---|---|
| `git commit -m "… trailer …" && git push` | Denied by the raw command. The commit does not exist yet. 18 of 84 pushes had this shape |
| `--body-file -` with a heredoc | The text is in the command |
| A commit that says what a `Co-Authored-By:` trailer is | Passes |
| A command that holds a full trace for another reason, then pushes (`grep 'Generated with Claude Code' f && git push`) | Denied. In two calls it passes. None seen |
| Another worktree of the project holds a trace not pushed | Each guarded call is denied until it is clean. craftory builds one item at a time in a project |
| A discard | Its worktree goes first, then the remote branch: passes. The branch it keeps, `discarded/…`, is not read |
| A pattern that is no regular expression | Each guarded call is blocked, with the error of Node. The others pass |
| A repository with no remote-tracking ref | Its whole history is judged. Past 1 MiB of messages the call is blocked |
| A payload with no `cwd` | `git -C` gets no path and throws: blocked |
| Not approved and with a trace | The approval is the reason given |

| Caught | Not caught: a stated limit (SAF-6) |
|---|---|
| a commit of any worktree of the repository | a push of a branch checked out nowhere, or of a tag's message |
| `cd <worktree> && git push`, `git -C <worktree> push` | a push from another repository than the session's (`cd ../other && git push`) |
| `-t`, `-b`, `-F`, `--fill`, a heredoc | a body file made by a program in the same command, when it is named after `>`; the old lines of a file it adds to with `>>`; `cat f \| gh pr create -F -` |
| `git commit -m … && git push` | `git commit -F f && git push`: none of the 84 pushes |
| `gh pr merge --body` | `gh pr edit`, `gh api`, the web page (C6) |
| | a commit with a trace that is already on the remote |
| `-F f` | a file that the shell puts in the body: `--body "$(cat f)"`, `-F - < f` |
| `wc -c < f && gh pr create -F f` | a body file that the command writes after the call: `gh pr create -F f && : > f` |
| `F=a; F=b; gh pr create -F $F` | a variable set again after the call, in a subshell (`F=a; (F=b); gh pr create -F $F` reads `b`), between a write and the call (`F=a; cat > $F; F=b`), or a ` F=` in a text |
| `cd x && gh pr create -F <full path>` | `cd x && gh pr create -F pr.md` when the directory of the session holds a clean `pr.md` too: that one is read. With none there, the call is refused |

A body file whose path holds a space is refused, as `commandsIn` changes the space. The reason asks for a full path, and one with no space works.
So is `gh pr create -rFrank`: `-r` and `-m` take a value there, and none in `gh pr merge`.

### Tried

A throwaway copy holds this code. It passes the type check on `src` and the lint. The entry was run on a real repository with a
worktree and a bare remote: 28 calls gave the verdicts of the tables above. With no approval, the old and the new guard give the same answer on the
5,616 commands. With every approval, only 7 answers differ: PRs whose body file no longer exists today.

## Decision candidates

| # | Choice | Alternatives (≤3) | Recommendation | Why |
|---|---|---|---|---|
| C1 | Where the pattern setting lives, and how it reaches the guard | (a) A file in the home, `ai-traces`, read by the guard · (b) A key in the project's record, passed as arguments of the hook · (c) A flag of `init` and a command | (a) | The guard already gets the home, so (a) touches no other file. (b) changes the record, both callers and the hook command, and must tell a pattern from an approval. An `init` typed again would also drop a key written by hand. (c) is a command nobody asked for. No precedent of a file edited by hand was found; a home file is where PRJ-2 puts policy. The cost of (a): one list for all projects, and a change applies at once, where an approval waits for the next start (R-194). SAF-3 fixes the approvals only. Trade-off: trace-patterns-setting -> file-in-the-home. Basis: DOCTRINE(D-1), DOCTRINE(D-3), PRD(PRJ-2), R-199 |
| C2 | The default patterns, and what the setting does to them | (a) Four defaults, the setting adds · (b) The setting replaces them · (c) No default | (a) | With (b), one line added by hand drops the four others in silence. (c) stops nothing until the owner writes a file. Nobody asked to remove a default. Trade-off: setting-over-default-patterns -> adds. Basis: BRIEF(a pattern added in the settings is applied), DOCTRINE(D-1) |
| C3 | Which commits a push is judged on | (a) The HEAD of each worktree, less what a remote holds · (b) Every local branch, less what a remote holds · (c) The directory and the branch read from the command | (a) | (a) is one git call and reads no word of the command. (b) also reads `discarded/…`: after one discard of a commit with a trace, every push of the project is refused until the owner deletes that branch. (c) is exact, but `cd "$W"`, `-C` and refspecs need a reader of their own. The cost of (a): another worktree can refuse a push, and a branch checked out nowhere is not read. Trade-off: commits-of-a-push -> worktree-heads-not-on-a-remote. Basis: DOCTRINE(D-1), R-171, R-198 |
| C4 | Where the title and the body are read | (a) The raw command, whole, and the body file · (b) The values of each flag, extracted | (a) | (a) covers `-t`, `-b`, heredocs, and a commit made by the same command. It had no false denial on 138 calls. (b) needs a change in `shell-text.ts` and misses that commit. Trade-off: text-of-a-pull-request -> raw-command. Basis: DOCTRINE(D-1), docs/lessons/004 |
| C5 | A body file the guard cannot read | (a) Refuse, once the variables of the command and of the environment are read · (b) Refuse, with no variable read · (c) Let it pass | (a) | A trace left out can be fixed, a published one cannot: (c) is out. (b) saves about 15 lines and refuses 21 of the 44 PRs once. The environment is an argument of `answerTo`. Trade-off: body-file-not-readable -> refused. Basis: instruction(omission is recoverable, publication is not), R-197, DOCTRINE(D-3), docs/probes/PB12.md |
| C6 | Whether `gh pr merge` and `gh pr edit` count | (a) `merge` counts, `edit` does not · (b) Both · (c) Neither | (a) | `merge` is already a guarded call, and leaving it out would cost a condition. `edit` is not one: SAF-2 does not list it, and the evidence does not ask for it. It was seen 2 times in 5,616 commands. (b) is one more entry of about 5 lines in `GUARDED`, if a trace ever goes out that way. Trade-off: other-writes-to-a-pull-request -> guarded-calls-only. Basis: DOCTRINE(D-1), instruction(the smallest code that passes the item's evidence) |

## Test strategy

Vitest, Given/When/Then, `sut`. Each test has a home and a repository of its own. `npm test`, then mutation on the changed lines of `src`.
The first red test: a commit with a co-author trailer, not pushed, and `git push` approved: denied, and the reason names the commit.

| File | What it proves |
|---|---|
| `test/ai-trace.test.ts`, new | Through `answerTo`, on a real repository. R1: the trailer in the checkout, in a worktree by `cd` and by `-C`, already pushed, in the same command. R2: each default in a title, a body, a heredoc and a body file; a path that is full, relative, by a variable of the command, by one of the environment, by both. R3: a clean push, a human co-author, a text that names a trailer. R4: a pattern of the file, an empty line, a broken one. R5: a missing file, a file the command writes. R6: a discard's deletion with the trace on `discarded/…`; `ls` outside a repository |
| `test/guard.test.ts` | `shellCall` gets a `cwd`: an empty repository. No verdict changes. One test of the entry reads a body file named by a variable of its environment |
| `test/session-settings.test.ts` | Its approved push gets a `cwd` that is a repository |

Reuse `createAuthor`, `commitFile`, `publish` and `git` of `test/git.ts`, and `shellCall` and `denialOf`, now in `test/guard.test.ts`. On the draft, once `shellCall` has its
`cwd`, 2 of 1,417 tests fail: the two approved pushes of `session-settings`, for want of a `cwd`.

`shell-text.ts` changes, so lesson 004 applies: a random search takes the verdict of `bash` with a stub `gh`, and the old and new verdicts are
compared on past commands.

## Out of scope

- The read-only, hashed copy of the hooks (F-025), the owner's confirmation (F-026), the live refusal (F-032).
- A command that shows or sets the patterns, and patterns for one project: nobody asked for one.
- The traces of other AI tools: the owner can add a line.
- The content of the files that are pushed: SAF-4 names the commits, the title and the body.

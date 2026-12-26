# Design — guard-deny-unapproved

> Brief: F-023 (SAF-2, PRJ-2, ORD-5). A hook in every session craftory starts denies `git push`,
> `gh pr create` and `gh pr merge` unless the project approved the action, a write in the craftory home,
> and every craftory command but `report`.
> Status: self-reviewed ×2, settled by rulings R-196..R-203, no open candidate

## Context

- **What exists.** `sessionSettings(home, stateDir)` builds the inline settings: one variable, and the
  recorder on 11 events. `launchCraft` and `launchCleanup` are its two callers. `entriesOf(policy)` gives the
  six approvals as `push=always`, ….
- **What is missing.** craft obeys the `--policy` flags by itself. Nothing stops a session that does not.
- **PB14.** A `PreToolUse` hook that answers `deny` in the inline settings wins over an `allow` of the
  repository, 8 times out of 8, whatever the order.
- **PB3.** The inline settings come back after a stop, a resume and a restart of the supervisor. So a retry
  keeps the guard and the approvals of its launch.
- **Rulings kept.** R-002 (flat `src`), R-031 to R-033 (a Node entry at the root, run by the path of Node,
  the home as an argument), R-041 (each word quoted), R-053 (one variable), R-187 and R-188 (the
  defaults), D-1, D-3, D-4. R-036 is superseded in part: C5.

## Requirements

1. R1. Each guarded call is denied when its action is not approved, and passes when it is.
2. R2. A craftory command is denied, except `report`.
3. R3. A write in the home is denied. A write in `<home>-runs` passes.
4. R4. The approvals the guard applies are those of the launch event, as arguments of the hook command.
5. R5. The deny has the form PB14 saw win over an `allow` of the repository.
6. R6. A guard that fails, or that cannot read its input, blocks the call.
7. R7. The recorder and the silent rows work the same after a deny.

## Design

```
 launchCraft ──── entriesOf(policy) ───────────┐
 launchCleanup ── discard: its push entry ─────┤
                  merge: nothing               ▼
             sessionSettings(home, stateDir, approvals) ──► claude --bg --settings '…'
                                                                     │
   a tool call: Bash "cd x && git push"                              ▼
        ├──► record-event.ts <home>                          events (as today)
        └──► guard-call.ts <home> push=never propose=always …
                    │
                    ├─ push=always ─► prints nothing ─► the usual permission flow
                    ├─ push=never ──► deny, "craftory denies git push: the project did not approve push"
                    └─ it fails ────► onFailure: block ─► the call is blocked
```

The guard never answers `allow`: silence leaves the owner's own permission rules in charge.

### The files

| File | Change |
|---|---|
| `src/shell-text.ts`, new, about 300 lines | `commandsIn(text)`: a query. The commands a shell runs in a text, one on each line |
| `src/guard.ts`, new, about 160 lines | `answerTo(home, approvals, payload)`: a query. It answers the JSON of a deny, or an empty text |
| `guard-call.ts`, new, 8 lines | The entry. It passes its arguments and stdin to `answerTo`, and writes the answer (D-4) |
| `src/session-settings.ts` | A third argument, `approvals: readonly string[]`. `PreToolUse` holds the recorder, then the guard. One function builds both hook commands. The settings also hold `disableAllHooks: false` (R-203) |
| `src/craft.ts` | Passes `entriesOf(project.policy)` |
| `src/cleanup.ts` | Passes the `push` entry for a discard, and nothing after a merge (C3) |

The guard's group:

```ts
{
  matcher: 'Bash|Write|Edit|NotebookEdit',
  hooks: [{ type: 'command', command: "'<node>' '<guard-call.ts>' '<home>' 'push=always' …",
            timeout: 10, onFailure: 'block' }],
}
```

- A `Bash` matcher also gets the shell commands of the Monitor tool (hooks docs, "Match Monitor commands").
- An action is approved when its `=always` entry is among the arguments. No entry means denied.
- The kind of session is not an argument: today an item session and a cleanup have the same rule for
  craftory commands. The console session (M7) will bring the difference.

### How a call is recognised (C1)

Two steps. First `commandsIn` (`src/shell-text.ts`) reads the text as a shell does, and puts each command on
a line of its own. Then one pattern per action looks at the start of each line.

```
 git commit -m "deny $(date); git push it" && bash -c "cd x; git push"
        │ commandsIn
        ▼
 date                             ← what the text runs
 git commit -m _                  ← passes
 bash -c _
 cd x
 git push                         ← denied
```

- It reads one character after the other: what opens first hides the others. So a `<<` in a quote, in a comment, in `<<<`
  or in `$(( ))` opens no heredoc, and a quote inside a `$( )` closes no quote around it.
- A comment goes. So does the body of a heredoc. With no end mark, the `<<` was no heredoc, as in `a[1<<2]=3`: what follows is judged.
- The commands of a `$( )` or of backquotes get their own lines, wherever a shell runs them: in a word, in a text in double
  quotes, in the body of a heredoc with a plain mark. One neutral character stays in their place.
- What follows the `-c` of a shell, or `eval`, is read again as that shell gets it: its pieces joined, its escapes out.
- A quoted text stays as one word when it is one word, or when it starts as a path does (`/`, `~`, `.`, `$X/`) and is
  on one line. Any other text is one neutral character. `$'…'` is a quote.
- An escaped character counts for itself (`pu\sh`), or for one neutral character (`\;`, `\'`). An escaped line end is nothing.
- Before the name of a command there can be `then`, `do` and the like, variables (`A=b`), a runner with its flags (`RUNNER`
  in `src/guard.ts` lists them) and a directory. Between its words there can be flags. A redirection gets its own line.
- A craftory command is one whose name is `craftory` or `craftory.ts`. A path that only goes through a
  directory of that name is not one.
- The case of a word does not count, as a macOS disk runs `GIT` too. The case of a flag does.

| Caught | Not caught: a stated limit (SAF-6) |
|---|---|
| `git push`, `/usr/bin/git push`, `git -C "a b" push`, `git -c a=b push` | `g=git; $g push`, a git alias, `git send-pack` |
| `cd x && git push`, a second line, `(git push)`, `if git push`, `elif git push`, `case x in x) git push` | a script file or an npm script that pushes |
| `bash -c "git push"`, `bash -cl …`, `eval "git push"`, `"$(gh pr create …)"` | `bash <<E` or `bash -c "$(cat <<E …)"` with the push in the body, `$(which git) push`, `trap 'git push' EXIT` |
| `cat <<E` with `$(git push)` in its body; a push after `echo "a <<E"`, `<<<E` or `$((1<<E))` | a runner that `RUNNER` does not list: `coproc git push` |
| a push after a heredoc whose body has a line `E) x`; after `$(( ((1+(2))) <<E ))`; in `true &<f git push` | the same heredoc inside a `$( )`, where zsh runs the push and bash refuses the script; a `<<E` in arithmetic with more than 10 nested brackets; a script that a shell reports as cut |
| `git pu\sh`, `git \` cut at the line end; a push after `it\'s` or `$'it\'s'` | `$'\x67it' push`: a word written in codes |
| `A=b git push`, `env A=b git push`, `xargs git push`, `timeout 5m git push`, `>log git push` | `python3 -c "os.system('git push')"`, `ssh host git push`, `find -exec`, `env -S "git push"` |
| `gh -R o/r pr create`, `gh pr new`, `gh pr merge` | `gh api` that merges, opens or deletes; an MCP tool |
| `craftory start`, `node "$W/craftory.ts" policy`, `npx craftory`, `node --import x craftory.ts` | a flag of a runner that `RUNNER_FLAG` does not list, with a word as its value: `sudo -p x git push` |

**Measured** on the 5,254 shell commands of the owner's sessions in this repository and in the toy, 330
transcripts. The truth is a parse by tree-sitter-bash; its 12 disagreements with the pick were read by
hand, and it was wrong in all 12 (11 are text in a heredoc). Hits: 83 pushes, 43 `gh pr create`, 46 `gh pr merge`, 19 craftory commands.

| Way | Missed, of 191 | False denials: push, create, merge, craftory | In the toy: missed of 42, false |
|---|---|---|---|
| prefix of the command | 167 | 0, 0, 0, 0 | 30, 0 |
| the words anywhere on a line | 0 | 30, 4, 6, 3879 | 0, 334 |
| start of a command, text kept | 0 | 7, 3, 4, 100 | 0, 1 |
| **start of a command, text taken out** | **0** | **0, 0, 0, 0** | **0, 0** |

The one false denial in the toy matters: it is craft's own report that a push was refused, in a heredoc
(`… blocked propose - <<'R'`, then a line that starts with `git push`). Denied, the session could not say it is
blocked. The rules were written against these same transcripts, so the zeros are not a promise for new ones.
The first version was one regular expression, and the review found holes in how it read nested quotes. With the reader, the
verdict is the same on all 5,254 commands, for each action and for the home. A random search made 3.5 million commands that
tree-sitter-bash reads as a guarded call or as one that names the home: 74 passed, all on quotes or heredoc marks that nobody writes.
Known false denials: a file name such as `craftory.ts` alone on a line of an array or as a label of a `case`,
`node --check craftory.ts`, and what follows the word `eval` in any command (`rg eval craftory`). Known misses: a quote in a
`${…}` that is itself in quotes, a ` #` in a `${…}` that holds another `$`, a heredoc with CRLF line ends or with a backslash
in its quoted mark, `eval -- "git push"`, and a `case` in a `$( )` after `time -p` or `\time`.

### The home (C4)

- **File tools.** `file_path` is absolute when a hook gets it (hooks docs). The guard resolves the nearest ancestor
  that exists, for the path and for the home, then compares whole directories. It judges the path as written and with its `..`
  taken out, as a tool can do either. A link that hangs is followed too, as a write
  makes its target; two links that point at each other throw, so the call is blocked. Tried: `..`, a symlink to the home
  or above it, a link to a file of the home not made yet, another case on macOS, a file not made yet. `<home>-runs/run-a/status` passes.
- **Shell commands.** One that names the home is denied, a read included. The name is the last part of its
  path, not followed by a letter, a digit, `_`, `-` or `.`: so `~`, `$HOME` and a relative spelling count, and
  `<home>-runs` does not. The case does not count: a macOS disk ignores it. Text taken out by `commandsIn` does not count, so a
  commit message can name the home. A quoted path with a space counts when it starts with `/`, `~`, `.` or `$X/`, also after `--name=`.
- The recorder writes there as a hook, which is no tool call: the guard never sees it.
- Limits: a quoted word with a space that does not start as a path does (`"a b/.craftory/journal"`, `"of=/a b/.craftory/x"`), a glob, a name built from variables, a program that opens the home by itself (`node -e "…"`).

### When the guard fails (C2)

From the hooks docs (<https://code.claude.com/docs/en/hooks>):

| Case | By default | With `onFailure: "block"` |
|---|---|---|
| exit 2 | blocked | blocked |
| exit 1: an uncaught error, a missing entry | "a non-blocking error": the call goes on | blocked |
| timeout | "a timed-out hook … doesn't block the tool call" | blocked |
| output that is not valid JSON | the call goes on | blocked |
| a settings file of the owner or the repository holds `disableAllHooks: true` | no hook runs: the call goes on | the same: `onFailure` is a hook setting. `disableAllHooks: false` in the inline settings keeps the hooks on |

The last row is R-203. The hooks docs say that Claude Code reads the value left after the precedence of the settings, and the inline settings, given
on the command line, rank above the files of the owner and of the repository. It was not seen live: F-032 can check it. The settings of an
organisation (managed) rank above the command line: there, its administrator decides.

`onFailure` "requires Claude Code v2.1.295 or later". 2.1.358 is installed, and its binary holds the message
`blocking because onFailure is "block"`. It was not seen live: F-032 can do it. An older CLI is preflight's
to refuse (F-030).

So the entry has no `catch`: an error ends it with exit 1, and the setting blocks. A payload with no command
and no path throws, so a renamed field does not open the guard in silence.

### Edge behaviour

| Case | What happens |
|---|---|
| Two guarded calls in one command, one approved | Denied, for the first that is not |
| `craftory report && craftory start` | Denied |
| A discard, with `push` set to `never` since the run | The remote branch cannot be deleted by a push. The cleanup ends blocked and so does the item (R-168). The owner approves `push`, then orders `retry --fresh` again |
| A retry or a resume | The approvals of the launch, from the saved settings (PB3, F-021) |
| A sub-agent | Same hooks, same deny |
| The checkout of craftory changes branch while a session runs, and loses `guard-call.ts` | Each guarded call is blocked until it is back. F-025 runs the hooks from a copy |
| A very long command | Heredoc openings with no end are the slow case, and the time grows as the square: 10,000 took 1.3 s, 20,000 took 25 s. Past 10 s the timeout blocks the call. Long runs of quotes, escapes, flags or spaces took under 0.5 s. The slowest command of the sample took less than 1 ms, and the start of Node takes 0.05 s |

### After a deny (R7)

A denied call fires `PreToolUse` and `PostToolBatch`, no `PostToolUse` (PB14, a:17–18). In `src`, the name
`PostToolUse` is only in the list of recorded events. `silenceOf` reads the pid from the listing, and `background_tasks`
of the last event of the session, whatever its name. `findRunId` reads the transcript path of any event. A
test replays the events of the denied call to prove it.

### Tried

A throwaway copy holds this code. It passes the type check on `src` and the lint. The entry was run on the
eight PB14 payloads that both hooks decided: eight denials with `push=never`, no output with `push=always`.

## Decision candidates

| # | Choice | Alternatives (≤3) | Recommendation | Why |
|---|---|---|---|---|
| C1 | How the guard recognises a call | (a) The start of a command, once heredocs, comments and quoted text are out · (b) The start of a command in the raw text · (c) The words anywhere on a line | (a) | (a) costs about 65 lines more than (b): 0 missed, 0 false. (b) is one pattern: 0 missed, 114 false, one of them craft's report of a refused push. (c) is the hardest to go around, and denies 334 good commands of the toy. A plain prefix misses 167 of 191. Each one lets a script or a variable through. ASK(c): the smallest code favours (b), a session that is not cut for nothing favours (a), the strictest guard favours (c); the owner reserved it |
| C2 | The guard fails, times out or cannot read its input | (a) Block, by `onFailure: "block"` · (b) Block, by a `catch` in the entry that exits 2 · (c) Let the call pass | (a) | (a) is one setting and covers a missing file and a timeout, which (b) cannot. Its cost: with a broken guard a session runs no shell command, so it cannot even write its status, and stays silent until the owner looks. (c) keeps the run alive, and an unapproved push then passes with no sign but the hook error. ASK(c): safety favours (a), a build that goes on favours (c); the owner reserved it |
| C3 | What a cleanup session may do | (a) A discard: the project's `push` approval only. After a merge: nothing · (b) The approvals of the project, as an item session · (c) Nothing, ever | (a) | BUD-5 says it: nothing outward approved, except the discard, under the project's approvals. The discard deletes a branch, which can be a push; `gh pr close` is not guarded. (b) lets a cleanup merge. (c) breaks R-172. The cost of (a) is one function of a few lines. Any push passes in a discard, not a deletion only. Trade-off: outward-approvals-of-a-cleanup -> discard-push-only. Basis: PRD(BUD-5), R-172 |
| C4 | How a write in the home is recognised | (a) The file tools, and any shell command that names the home, reads included · (b) The file tools only · (c) The file tools, and the shell commands that write: `>`, `tee`, `rm`, `mv`, `cp`, `sed -i` | (a) | `echo … >> <home>/journal` forges an order, and (b) lets it pass. (a) is about 10 lines. Its cost is a denied read: none in the 518 commands of the toy, 59 in the owner's own sessions on craftory, of which 1 has the shape of a write. (c) denies no read, but it is a list to keep up, and `python3 -c` passes. PRJ-2: a session is given no path into the home. ASK(c): the smallest code favours (b), PRJ-2 favours (a); the brief says a write, and (a) denies reads too; the owner reserved it |
| C5 | R-036: every handler in the settings is the recorder | (a) Superseded for that part: the handlers are the recorder on each event, and the guard on `PreToolUse` · (b) The recorder's entry also guards | (a) | SES-1: the inline settings carry the state directory, the recorder and the guard. With (b) a failure of the recorder would block calls. The keys are `env`, `hooks` and `disableAllHooks` (R-203). Trade-off: handlers-in-the-settings -> recorder-and-guard. Basis: BRIEF(the guard changes that on purpose), PRD(SES-1) |
| C6 | Which sessions are denied craftory commands | (a) Every session craftory starts today · (b) Item sessions only, with the kind as an argument | (a) | No cleanup needs one, and (b) adds a value for a case nobody needs yet. The console session brings it. Trade-off: craftory-commands-in-a-cleanup -> denied. Basis: DOCTRINE(D-1), PRD(ORD-5) |
| C7 | How the deny is answered | (a) `permissionDecision: deny` in JSON, exit 0 · (b) Exit 2 with the reason on stderr | (a) | PB14 saw (a) win over an `allow`; exit 2 was not tried. Trade-off: form-of-a-deny -> json. Basis: docs/probes/PB14.md |

If the owner picks otherwise: C1 (b) drops `commandsIn` and lets a command start after `-c "`. C2 (c) drops
`onFailure` and the error on an unknown call. C4 (b) drops `isNamed`.

## Test strategy

Vitest, Given/When/Then, `sut`, a home of its own in each test. `npm test`, then mutation on the changed
lines of `src`. The first red test: `git push` with `push=never` is denied.

| File | What it proves |
|---|---|
| `test/guard.test.ts`, new | R1: a table of each action × approved or not × the spellings above. The text that must pass: commit messages, heredocs, a search for the words. The limits of the table, as calls that pass. R2: with and without `report`. R3: `<home>-runs`, `..`, a symlink, a file not made yet, each spelling in a shell command. R6: no home, not JSON, no command and no path: each throws |
| `test/session-settings.test.ts` | The guard's group in full; the keys are `env`, `hooks` and `disableAllHooks`; the hooks stay on (R-203); only the recorder and the guard are there; each word quoted (R4). The guard's command, run by `sh` as the recorder's is today: it prints the deny, prints nothing, or exits 1 |
| `test/craft.test.ts` | R4: the approvals in the hook command are those of the launch event |
| `test/cleanup.test.ts` | C3: a discard with `push` approved and not approved; after a merge, no approval |
| `test/silence.test.ts`, `test/recorder.test.ts` | R7: the two PB14 events of a denied call are recorded, and `silenceOf` says nothing |

**Beside a hook of the repository (R5).** Two halves:

- *Live, done.* PB14: Claude Code itself ranks `deny` over the repository's `allow`, 8 of 8.
- *In the tests.* The guard's command, as the settings hold it, is run on the eight recorded pushes that the
  repository's hook allowed. Each time it must answer exactly the JSON that `PB14/hook.sh` answers for a deny,
  its reason apart. The repository's hook is no input of the guard, so nothing it does changes that answer.

A test that ranked the two answers itself would test a model of Claude Code, which R-036 refused. The live
denial with this guard is F-032.

**Existing tests whose expectation changes.** On the draft 16 of 656 fail, in three files: `session-settings`,
`session-host` and `craft`. One cause: `sessionSettings` has a third argument, and the expected settings hold
the guard.

## Out of scope

- The commands of the console session (M7): no such session yet.
- The AI-trace check (F-024): it extends this guard.
- The read-only, hashed copy of the hooks (F-025).
- The owner's confirmation of an order that widens (F-026).
- `craftory report` itself (M9): the guard only lets it through.
- `gh api`, `gh pr close`, scripts and other programs: outside SAF-2, or a limit of SAF-6.

# Design — cli-check-says-what-resume-did

> Brief: F-062 (SES-7, PRJ-4). When the resume of the check session answers another id, the failure says that the resume started a copy,
> and holds the line that `claude` printed for it. On a tested version, its fix no longer says to install that version.
> Status: self-reviewed ×2, no open candidate: C1 to C8 are adopted (R-424 to R-431, in that order)

## Context

- **What exists.** `probe` (`src/cli-check.ts:186`) launches a session, stops it, resumes it, and looks at what came back. Two faults of
  the resume give one failure, `LOST_BY_RESUME` (49): another id, and the same id with no second hook line.
- **What went wrong (2027-01-02, CLI 2.1.358).** A file of `~/.claude/sessions` was torn. The resume started a copy. Two projects were
  halted with "the settings of a session do not survive its resume" and the fix "claude install 2.1.358", on 2.1.358. The line that
  told the cause went to the terminal only.
- **Prior design.** `declared-cli-capability-checks.md`, check 5.
- **Rulings that hold, and what this change does to them:**

| Ruling | What it says | Here |
|---|---|---|
| R-140 | A copy is stopped at once | Kept: `thenStopped` stops the id that the resume answered |
| R-265, R-304 | The failure is kept in `cli-check.json`, and `status` reads it there | Kept: the same two fields |
| R-266 | A failed check is tried again at the next start; the fix must work in that state | Kept. The fix of today broke the second part |
| R-270, R-271 | The failure is journaled as the state `halted`; the check itself journals nothing | Kept: the note is in the reason of that line |
| R-120 | A state is journaled when it differs from the last one | Kept. See "Edge behaviour": the reason now holds ids |
| R-253, R-269 | `preflight` prints each failure with its fix; an untested version warns | Kept |
| R-268, R-314 | The tested versions are a list | Kept, and read for the fix |
| R-274, R-311 | The check and the runs share the piece that starts a session and the options of a launch | Kept: `background` stays as it is for its callers, and the check takes the piece under it, from the same file |
| R-049, R-133 | A call of `claude` is synchronous, by `execFileSync`; the listing read for the liveness already goes through `spawnSync` | Kept on its point: `spawnSync` is synchronous too. The function that R-049 names changes, not what it chose between |
| R-408 | A command that throws is told by its message alone | Kept: the messages do not change |
| R-421 | The owner took a line that says which case it is over one shared text | Followed: a copy gets its own text |

The text of `LOST_BY_RESUME`, its use for a copy, and its fix come from a table of the prior design. No ruling holds them. So this design
takes back no ruling, in whole or in part.

## Requirements

1. R1. A resume that answers another id gives a failure that says a copy was started, and holds what `claude` printed on its standard error.
2. R2. That text is in `cli-check.json`, in the `halted` line of the journal, in `preflight`, and in the line that `start` prints.
3. R3. On a tested version, the fix of this failure does not say to install a version.
4. R4. A resume that answers the same id and loses its settings fails with the problem and the fix of today.
5. R5. A launch, a resume and a stop of a run keep their output, their errors and what reaches the terminal.

## Design

```
 claude --bg --resume <full id>
        │
        ├─ stdout ─► the short id ──┬─ the same ─► the second hook line? ─ no ─► settings lost, install     (as today)
        │                           └─ another ──► copied ──┐
        └─ stderr ─► the terminal (as today)                │
                 └─► the note ──────────────────────────────┴─► problem: "… claude said: <note>"            ◄── new
                                                                fix: by the version
                                                                   │
                          cli-check.json ─► start: printed, journaled, thrown · preflight · status
```

### What is shown

`start`, on 2.1.358, with the note of 2027-01-02:

```
toy is halted: claude 2.1.358: the resume of a session started a copy of it, and claude said: note: could not check whether session d3b8acb9 is running, so this started a copy as 96941069.
  ends with: look in ~/.claude/sessions for a .json file that does not parse and repair it: the one cause seen so far in this check
```

`preflight` prints the problem and `  fix: <fix>`, by `showFailure`. Neither `src/start.ts` nor `src/cli.ts` changes: both already carry
`problem` and `fix`.

| Version | Fix of a copy |
|---|---|
| tested (2.1.356, 2.1.358) | `look in ~/.claude/sessions for a .json file that does not parse and repair it: the one cause seen so far in this check` |
| not tested, or `unknown` | the same text, then `, or install a tested version: claude install 2.1.358, …` (`INSTALL`, as today) |

The text says `.json`, because the directory also holds `.key` files, which are not JSON.

### `src/session-host.ts`

`execFileSync` gives the standard error only when the command fails. `runClaude` (63) goes through `spawnSync`, which gives both streams.

```ts
type Answer = { readonly stdout: string; readonly stderr: string };
// The note is what claude said of the start on its standard error.
type Started = { readonly shortId: string; readonly note: string };

// The standard error still goes to the terminal: the owner sees what claude says of a run.
const answerOf = (claude: string, checkout: string, args: readonly string[]): Answer => {
  const { error, status, stdout, stderr } = spawnSync(claude, args, { cwd: checkout, encoding: 'utf8' });
  if (error) throw error;
  process.stderr.write(stderr);
  if (status === 0) return { stdout, stderr };
  const command = [claude, ...args].join(' ');
  throw new Error(`Command failed: ${command}${stderr && `\n${stderr}`}`);
};

const runClaude = (claude: string, checkout: string, args: readonly string[]): string =>
  answerOf(claude, checkout, args).stdout;

export const startBackground = (claude: string, path: string, args: readonly string[]): Started => {
  const { stdout, stderr } = answerOf(claude, path, ['--bg', ...args]);
  return { shortId: shortIdOf(stdout), note: stderr };
};

// Answers the short id of the session it started.
export const background = (claude: string, path: string, args: readonly string[]): string =>
  startBackground(claude, path, args).shortId;
```

`launchSession`, `resumeSession`, `endSession`, `sessionsAt` and the launch of the check do not change. The import of `execFileSync` goes.

**Pinned: the two ways to run a command.** Each case was run through `execFileSync` and through the code above (Node 22.22.3). The output,
the message of the error and the text written on the standard error were compared.

| The command | Output or message | Same |
|---|---|---|
| exits 0, prints on both streams | `out\n` | yes |
| exits 0, prints nothing | empty | yes |
| exits 3, with a text on its standard error | `Command failed: ./fake a\nnote\n` | yes |
| exits 1, prints nothing | `Command failed: /usr/bin/false z`, with no line end | yes |
| ends by `SIGKILL`, after a text | `Command failed: ./sig\ne\n` | yes |
| does not exist (`ENOENT`) | `spawnSync ./missing ENOENT` | yes |
| is a link to itself (`ELOOP`) | `spawnSync ./loop ELOOP` | yes |
| is not executable (`EACCES`) | `spawnSync ./plain EACCES` | yes |

The fields that `execFileSync` adds to its error (`status`, `stderr`, `pid`) are gone for a non-zero exit. No file of `src` reads them.

### `src/cli-check.ts`

```ts
const REPAIR =
  'look in ~/.claude/sessions for a .json file that does not parse and repair it: the one cause seen so far in this check';

const copiedFailure = (version: string, note: string): Failure => ({
  problem: `the resume of a session started a copy of it, and claude said: ${printable(note) || 'nothing'}`,
  fix: TESTED_VERSIONS.includes(version) ? REPAIR : `${REPAIR}, or ${INSTALL}`,
});
```

The end of `probe`:

```ts
  const resumed = startBackground(claude, project.path, ['--resume', first.fullId]);
  return thenStopped(cli, resumed.shortId, async () =>
    resumed.shortId === shortId
      ? lookAtResume(directory)
      : copiedFailure(version, resumed.note),
  );
```

- `checkCli` reads the version first and keeps it with the failure. It hands the same value down: `failureOf(cli, version)`, then
  `probe(cli, version)`. So the fix always fits the version that is shown.
- `probe` makes its directory itself, by `newStateDir(cli.home)`. The call only moves down from `failureOf`, inside the same `try`.
- `LOST_BY_RESUME` stays, for `lookAtResume` only.
- After the review, the end of `probe` shown above lives in a function of its own, `failureOfResume`, which takes the two ids of the first
  session: `probe` had grown to 22 lines. What it does is the same.

| File | Change |
|---|---|
| `src/session-host.ts` | `answerOf`, `startBackground`; `runClaude` and `background` go through them |
| `src/cli-check.ts` | `REPAIR`, `copiedFailure`, the end of `probe`, the version as an argument |
| `BACKLOG.md`, `docs/RULINGS.md` | F-062 ticked with the link to this page; the rows of this page |

`docs/PRD.md` does not change: SES-7 and PRJ-4 already say what this failure must do.

### Edge behaviour

| Case | What happens |
|---|---|
| The resume answers another id and prints nothing | `… and claude said: nothing`. Not seen on a real CLI |
| The note has several lines, or control characters | They become spaces, by `printable`. The whole text is kept, not only the line that starts with `note:` |
| The copy has run its hooks with the right settings | Still a failure, as today: only the id tells it |
| The same failure at the next start | The note holds new ids, so the reason differs, and a second `halted` line is journaled. Today it is journaled once. The rule of R-120 does not change. The failure of check 2 already does this: it holds the entry of the session |
| The resume fails, or answers no short id | As today: "the check of the CLI ended with an error: …" |
| The resume answers the same id | The note (`woke session …`) goes to the terminal only, as today |
| A `cli-check.json` written before this change | Read as it is: its form does not change |
| `preflight` at a terminal | The line of `claude` shows twice: raw on the standard error when the resume runs, then in the problem |
| A command that prints over 1 MiB on its output | It throws the same `ENOBUFS` as today, but its standard error no longer reaches the terminal: the error is thrown before the text is passed on. Found while the plan was written, outside the eight cases above. Not seen on a real CLI |

### Tried

A throwaway copy held this code, and the stub with its note.

| Check | Seen |
|---|---|
| Type check, lint | pass |
| The whole suite with the tests of today | 3145 of 3148 pass. The 3 that fail are those that use the mode `copying`, listed below |
| `checkCli` on `copying`, versions 2.1.356, 2.1.358, 2.1.359 and one that cannot be read | the note in each problem; the install text on the last two only |
| A resume that answers another id and prints nothing | `claude said: nothing` |
| `start`, twice | the note in the printed line, in the error and in the journal; two `halted` lines, one for each pair of ids |
| A live run, mutation | not run |

## Decision candidates

| # | Choice | Alternatives (≤3) | Recommendation | Why |
|---|---|---|---|---|
| C1 | What the failure of a copy says | (a) A problem of its own: a copy was started, and what `claude` said · (b) The problem of today, with the note after it | (a) | (b) says that the settings were lost, which was not seen: only the id tells a copy. Level: story. Trade-off: text-of-a-copied-check-session -> own-text. Basis: BRIEF(the failure says that the resume started a copy), R-421. |
| C2 | Where the note sits | (a) In `problem` · (b) In `lines` · (c) In a new field | (a) | `start`, the journal, `preflight` and `status` all carry `problem` already. (b) and (c) need a change in `start` and in `status`, and `lines` is for YAML. The cost: one long line, and one journal line for each failed start. Level: contract. Trade-off: text-of-claude-in-a-failure -> in-the-problem. Basis: BRIEF(holds that note in `cli-check.json`, in the journal, in `preflight` and in the line that `start` prints), PATTERN(`thrownFailure` in src/cli-check.ts), R-270. |
| C3 | The fix on a tested version | (a) Name the one cause seen, and where to look · (b) "do what this text says", as the other failures · (c) "run craftory preflight again" | (a) | The note gives no order, so (b) leads nowhere. (c) failed 2 times of 2 on the torn file, and the check passed once it was repaired. The cost: the text names a directory of Claude Code that can move, and a copy may have another cause one day; "seen so far" says so. craftory itself reads no such file, so "not here" holds. Level: story. Trade-off: fix-of-a-copied-check-session -> names-the-cause-seen. Basis: BRIEF(the check passed 2 times of 2 once it was repaired), R-266, PRINCIPLE(name a fix that works in that state). |
| C4 | The fix on a version that is not tested | (a) The fix of C3, or install a tested version · (b) Install a tested version, as today | (a) | A torn file does the same on any version, and an install does not repair it. On an untested version the CLI itself may also be the cause. Level: story. Trade-off: fix-of-a-copy-on-an-untested-version -> cause-or-install. Basis: PATTERN(`NO_HOOK` in src/cli-check.ts), R-266, BRIEF(on a tested version its fix no longer says to install that version). |
| C5 | How the check gets the standard error | (a) One function that gives both streams, under `runClaude` and under a new `startBackground` · (b) A second way to run `claude`, for the resume of the check only · (c) The standard error sent to a file of the check | (a) | (b) writes the same call and its errors twice. (c) loses the text of a resume that fails, and adds a file where R-271 wants one. The cost of (a): each call of a run goes through new code. Eight cases were compared, and none differs. Level: mechanics. Trade-off: standard-error-of-a-start -> shared-pieces. Basis: R-274, R-271, PATTERN(`answerOf` in src/preflight.ts). |
| C6 | Whether the text still reaches the terminal | (a) Yes, as today · (b) Not for the resume of the check | (a) | (b) needs a switch between a run and the check. The cost of (a): `preflight` shows the note twice. Level: story. Trade-off: standard-error-at-the-terminal -> passed-on. Basis: PATTERN(docs/design/declared-cli-capability-checks.md, "In preflight"), DOCTRINE(D-1). |
| C7 | A copy with nothing printed | (a) The same text, which says `nothing` · (b) The failure of today · (c) An empty end | (a) | (b) gives back the fix that cannot work. (c) reads as a cut line. Level: story. Trade-off: copy-with-no-note -> says-nothing. Basis: PATTERN(`none` in `lookAtListing`, src/cli-check.ts), R-421. |
| C8 | How much of the standard error is kept | (a) All of it, through `printable` · (b) The line that starts with `note:` | (a) | A change of that word would lose the note with (b), in silence. Level: story. Trade-off: extent-of-a-kept-text -> all-of-it. Basis: PATTERN(`thrownFailure` in src/cli-check.ts), DOCTRINE(D-1), PRINCIPLE(a clear refusal beats a silent wrong result). |

No row asks the owner.

## Test strategy

Vitest, Given/When/Then, `sut`, the stub, fake timers. No live run. The gate is the type check, the lint and the unit tests. Mutation runs
on the changed lines only.

**The stub, `test/claude-stub.ts`.** In `resumeCheck` (144), the mode `copying` also prints on its standard error the note of the real CLI,
with its line end: `note: could not check whether session <id> is running, so this started a copy as c0b1c0b1.` The comment of the mode (62)
says so. No new mode: the real CLI was never seen to start a copy in silence.

First red test, in `test/cli-check.test.ts`: `Given a CLI of version 2.1.358 whose resume answers another id and prints a note, When it is
checked, Then the failure holds the note and its fix is to look for a torn file`.

### New tests

| File | Title |
|---|---|
| `test/cli-check.test.ts`, "the check of a CLI" | `Given a CLI of version $version whose resume answers another id and prints a note, When it is checked, Then the failure holds the note and its fix is $told`: 2.1.356 and 2.1.358 with the repair alone, 2.1.359 and a version that cannot be read with the repair or the install. Exact texts |
| the same | `Given a resume that answers another id and prints nothing, When the CLI is checked, Then the failure says that claude said nothing and the copy is stopped`. A shell line before the stub answers the resume, as in the table "Given a kept pass and $fault" |
| `test/session-host.test.ts`, `resumeSession` | `Given a claude that prints a note on its standard error, When a session is resumed, Then the note reaches the terminal`: a spy on `process.stderr.write` |
| the same, `stopSession` | `Given a claude that fails and prints nothing, When a session is stopped, Then the error is the failed command alone`: the exact message, with no line end |
| the same, `launchSession` | `Given a claude that does not exist, When a session is launched, Then the error names the missing program`: `ENOENT` in the message, and not `Command failed` |

The review added two tests, each for a sentence above that no test held:

| File | Title |
|---|---|
| `test/cli-check.test.ts` | `Given a resume that answers another id and prints two lines with an escape code, When the CLI is checked, Then the failure holds both lines on one line with no control character` |
| `test/session-host.test.ts`, `resumeSession` | `Given a claude that refuses, When a session is resumed, Then what claude says reaches the terminal` |

### Tests that change

| File | Today | Becomes |
|---|---|---|
| `test/cli-check.test.ts:231` | the row `copying` of "Given a CLI in mode $mode" expects `LOST` | it expects the copy, its note and the repair; both sessions are stopped, as today |
| `test/cli-check.test.ts:516` | the row "resumes a session as a copy" of `start` expects `LOST` | the same new failure. Its body already proves the printed line, the journal line and the throw |
| `test/cli.test.ts:3031` | `preflight` on `copying` expects the lost settings | `Given a kept pass, a refused push and a CLI that resumes a session as a copy, When preflight runs, Then the copy, with the note of claude, is one more row and the failure replaces the pass`. It proves the printed rows and `cli-check.json` |

### Each clause of the evidence

| Clause | Proof |
|---|---|
| The note in `cli-check.json` | the new table of versions, and `test/cli.test.ts:3031` |
| In the journal, and in the line that `start` prints | the row of `start`, `test/cli-check.test.ts:516` |
| In `preflight` | `test/cli.test.ts:3031` |
| On a tested version, no install | the exact fix on 2.1.356 and 2.1.358 |
| The same id with lost settings fails as today | the rows `resumed-hookless` and `resumed-envless` (229, 230), which do not change |

## Out of scope

- Finding or repairing the torn file: the brief leaves it out. The fix only names the place.
- The other failures of the check that say "install a tested version" on a tested version (`NO_HOOK`, `NO_ENV`, the listing, a thrown error,
  and the settings lost by a resume with the same id). The brief names one failure, and wants the last one as today.
- The note of a copy started by the resume of a run: it goes to the terminal, and the copy is stopped (R-140).
- One journal line for a failure that comes back with other ids: no evidence asks for it.

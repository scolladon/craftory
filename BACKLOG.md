# craftory — Backlog & Roadmap

> craftory keeps a project's build going until its backlog is done: it starts one Claude Code
> background session, watches it, reads what it leaves behind, and starts the next one.
>
> SoT — *intent:* `docs/PRD.md` (v0.5) · *architecture:* `docs/PRD.md` §10, a sketch, until a design doc lands
> · *decisions:* `docs/PRD.md` §16, every row ruled · *spikes:* the two reports named in `docs/PRD.md` §2

## Status — the gate passed, M6 sliced

| Phase | What | State |
|---|---|---|
| M0 | Bootstrap: repository, test command, CI | ✅ done |
| M1 | Walking skeleton, on a toy repository | ✅ done |
| M2 | The loop, on a toy repository | ✅ done |
| M3 | Safety and budget, on a toy repository | ✅ done |
| M4 | Asks over Remote Control, and the status view | ✅ done |
| Gate | I1 to I8 shown on the toy repository; the first real project starts here: craftory itself (D6) | ✅ done |
| M5 | Cuts | 🚧 PB8, PB10 and F-044 to F-052 done; PB5 runs on F-053 to F-056 of M6 |
| M6 | Resilience | 🚧 F-053 to F-055, F-061 and F-062 done; F-056, F-063 and F-057 can start; PB4 and PB6 need the owner |
| M7 to M12 | Orders, plain engine, lifecycle, measured cuts, acceptance | ⬜ parked, one line each |

> ✅ M0 is done. `npm test` passes locally and in CI on `main`, on Node 22.18.0, 22.x, 24.2.0 and 24.x:
> <https://github.com/scolladon/craftory/actions/runs/50648715782>. The mutation step is skipped
> until a source file exists: it starts to bind with F-001.

> **MVP first** (owner, 2026-12-20). The MVP is every item down to F-013, probes PB3 and PB12
> aside: `init` and `start` build a backlog item after item, with no hand-off typed. The items
> below F-013 harden it and come after. Every run follows `docs/DOCTRINE.md` D-1: the smallest
> code that makes the item's evidence pass; a case that has not happened waits.

## How to read this file

- An item is one line: `- [ ] **<id>** <title>`. craft ticks that line and nothing else.
- Every list line that opens with a checkbox is read as an item, M7 to M12 included. An id holds letters, digits, `_` and `-`, does not start with `-`, and is used once. It may hold dots, each between two of these characters, as in `31.12`.
- Under it, one indented line each: `covers` (PRD requirement ids and hand-off rows), `size` (`S`, `M` or `L`), `deps` (`none`, or the ids of items of this file, separated by commas), `engine` (`craft` or `plain`), then the brief: what is delivered, the evidence that shows it done, and what is left to a later item.
- `craftory backlog lint` reads the id, the checkbox, the title, `size`, `deps`, `engine` and `Evidence`, which is the done-check. Each field may be left out. Every other line is prose.
- `F-nnn` is an item: one run, one PR. `PBn` is a probe of PRD §12: plain work, its record lands by PR. `Mn` is a parked milestone.
- A probe heads its milestone. An item that needs its result names it in `deps`. An item with no probe in its `deps` can start before the probe ends: F-001 is the first craft run.
- A clause that needs a later milestone lands with that one (PRD §13). Until then craftory journals the event and prints it on the CLI. The brief names it under "Not here".
- The first real project is craftory itself (D6). Its first item is F-044, started by hand by the owner, with `item-cap=45000000` and `system-cap=1000000` (owner, 2026-12-29).
- `craftory accept` takes the `craft` items only: `start` does not read the `engine` of an item, so it would launch a `plain` one as a craft run (until M9).
- M7 to M12 are parked, one line each. Each is sliced into items when it is reached: its slicing depends on probes that have not run.

## Candidate phases

### M1 — Walking skeleton, on a toy repository

- [x] **PB2** Probe: hook events in a `--bg` session on the current CLI
  - covers: SES-1, SES-3, ASK-6
  - size: S
  - deps: none
  - engine: plain
  - Delivers: a record of the hook events a `--bg` session fires on the installed CLI, with the payload of each.
  - Evidence: the recorder sees `SessionStart`, `Stop`, `PermissionRequest`, `Notification`, and an event that carries the answer to a question given at the desk. A missing one is named. The record lands by PR.
  - Record: `docs/probes/PB2.md`, on CLI 2.1.353: all five seen, none missing. The payloads are in `docs/probes/PB2/`.
- [x] **PB7** Probe: craft's own worktree beside Claude Code's background isolation
  - covers: SES-1
  - size: M
  - deps: none
  - engine: plain
  - Delivers: the toy repository (a remote, a test command, a small backlog, the craft manifest) and one driven toy run on it.
  - Evidence: the run writes only in craft's worktree. The record lands by PR, with the toy repository's URL.
  - Record: `docs/probes/PB7.md`, on CLI 2.1.354: partial. Until its PR was merged the run wrote only in craft's worktree; after the merge it fast-forwarded `main` and left two untracked files in the main checkout. The toy repository is <https://github.com/scolladon/craftory-toy>. The payloads are in `docs/probes/PB7/`.
- [x] **F-001** Status contract and run state directory — [design](docs/design/status-contract-run-state.md)
  - covers: HND-1, HND-8
  - size: S
  - deps: none
  - engine: craft
  - Delivers: the pure core of the hand-off. A parser of the one-line `status` file, in craft's grammar: `FINISHED <url>`, `BLOCKED <phase>: <reason>`, `YIELDED <run-id> <phase>`. An unknown verb is a result of its own: never an end, never dropped. A state directory per run: new, empty, used by that run only, apart from the craftory home.
  - Evidence: unit tests on each line of craft's grammar (`../craft/docs/contributing/specs/driver.md`), on malformed lines and on an unknown verb; two runs get two directories; a directory that already holds a `status` is reported as such. No session and no probe result is needed.
  - Not here: the run id read from a transcript (F-006); the halt on an unknown verb (F-014); the launch refused on a stale directory (F-012).
- [x] **F-002** Journal: append-only events, state rebuilt from them — [design](docs/design/journal-events-state-rebuild.md)
  - covers: OBS-2
  - size: S
  - deps: none
  - engine: craft
  - Delivers: an append-only journal, one event per transition, in UTC, and a reader that rebuilds craftory's state from it.
  - Evidence: unit tests: an event is only ever appended; the state rebuilt from a journal equals the state that wrote it; a launch event holds its prompt, its flags and its approvals.
- [x] **F-003** craftory home, project registry and `init` — [design](docs/design/home-project-registry-init.md)
  - covers: PRJ-1, PRJ-2, PRJ-3
  - size: M
  - deps: F-002
  - engine: craft
  - Delivers: the craftory home, outside every git work tree, with owner-only permissions. `craftory init` registers a project: name, path, backlog file, PRD file when there is one, default engine, craft config name when there is one, channel, policy. Several projects can be registered.
  - Evidence: tests: `init` changes no file of the repository and prints the lines the owner must commit; a home inside a git work tree is refused; the home is readable by its owner only; two projects are registered side by side.
  - Not here: `init` asking for each approval (F-022); the guard that denies a write in the home (F-023); the `craftory` bin that runs `init` and prints the lines (F-007).
- [x] **F-004** Event recorder and inline session settings — [design](docs/design/event-recorder-inline-settings.md)
  - covers: SES-1, SAF-7
  - size: M
  - deps: PB2, F-003
  - engine: craft
  - Delivers: the event recorder, a hook that writes each hook event in the craftory home. The settings craftory passes inline to a session: the state directory and the recorder, on top of the settings the session loads by itself.
  - Evidence: tests replay the payloads PB2 captured and find each one in the recorded events; the inline settings hold craftory's additions only, and none replaces or removes a setting of the owner or of the repository.
  - Not here: the guard in those settings (F-023).
- [x] **F-005** Session host: a named background session, its short id and its full id — [design](docs/design/session-host-background-launch.md)
  - covers: SES-1, SES-2
  - size: M
  - deps: F-004
  - engine: craft
  - Delivers: the session host, `launchSession`, one function given the path of `claude` (no port while the tests run the stub): one launch is one fresh background session in the project's main checkout, with the inline settings and a name made of the project, the item or the system purpose, and a sequence number. The stub `claude` that the hermetic tests run against (NF-10).
  - Evidence: tests against the stub: one launch starts one session; its name, its short id and its full id are in the journal. No test reaches the real CLI.
- [x] **F-006** craft adapter: launch prompt, state directory through the settings env, run id — [design](docs/design/craft-adapter-launch-run-id.md)
  - covers: HND-2, HND-8
  - size: M
  - deps: PB7, F-001, F-005
  - engine: craft
  - Delivers: the craft adapter, `launchCraft` and `recordRunId`, two functions in `src/craft.ts` (no Engine port until a second engine calls for one). It launches `/craft:run` with the `--policy` flags of the project's registered policy, `--config` when the project has a craft config name, and the item id. It passes `CRAFT_DRIVER_STATE` through the settings env, never through an exported variable. It records the run id from the run key craft prints in the session's transcript.
  - Evidence: tests against the stub: the prompt and the settings of a launch are the expected ones; the environment of the launch holds no `CRAFT_DRIVER_STATE`; a transcript fixture taken from PB7's run gives its run id.
  - Not here: `--boundaries` and the join prompt (M5); the approvals asked at `init` and the `=never` flags (F-022).
- [x] **F-007** `start`: one craft item from launch to a read `FINISHED` — [design](docs/design/start-one-craft-item.md)
  - covers: PRJ-3, HND-1, HND-2, OBS-2
  - size: M
  - deps: F-003, F-006
  - engine: craft
  - Delivers: `craftory start <item>` for the project registered at the current directory: it launches the item, waits for the `status` file, reads it, and journals each transition. When craftory was stopped during a wait, the next `start` journals the `status` it missed, then launches. A turn end or an idle session is never read as the end of the run. The first `bin`: it wires `start`, and `init`, which F-003 left a function, and prints the lines to commit.
  - Evidence: a hermetic end-to-end test against the stub: a launch, several turn ends with no `status`, then `FINISHED <url>` read and journaled; a second `start` on the same project while an item builds starts nothing.
  - Not here: several projects building in parallel (F-043).
- [x] **F-008** M1 exit: one live toy craft item, from launch to a read `FINISHED`
  - covers: PRJ-1, SES-1, SES-2, HND-1, HND-2, HND-8, SAF-7, OBS-2
  - size: S
  - deps: F-007
  - engine: plain
  - Delivers: the live run that ends M1, on the toy repository, with the real CLI.
  - Evidence: the journal of the run, from the launch to the read `FINISHED`; the merged toy PR; the session's name as `claude agents` shows it. The record lands by PR.
  - Record: `docs/probes/F-008.md`, on CLI 2.1.355: done. `start` read `FINISHED` and journaled it with the run id; the toy PR is <https://github.com/scolladon/craftory-toy/pull/2>. The journal is in `docs/probes/F-008/`.

**Surface gate:** one toy craft item goes from launch to a read `FINISHED`.

### M2 — The loop, on a toy repository

- [x] **PB3** Probe: continuing a session on the current CLI
  - covers: HND-7, SES-5, SAF-3
  - size: S
  - deps: PB2
  - engine: plain
  - Delivers: a record of what a stop, then a resume by full id with a message, does on the installed CLI, and of what a supervisor restart does.
  - Evidence: the resume keeps the session id; after that resume and after a supervisor restart a deny hook still denies, events are still recorded and the state directory is still active. A point that fails is named. The record lands by PR.
  - Record: `docs/probes/PB3.md`, on CLI 2.1.356: pass, on one condition. The resume must wait until the session's process has exited; sent earlier, it starts a copy with no guard, no recorder and no state directory. The evidence is in `docs/probes/PB3/`.
- [x] **PB12** Probe: a retry of a blocked item
  - covers: HND-7
  - size: M
  - deps: PB3, PB7
  - engine: plain
  - Delivers: a record of the two retries of a blocked toy craft run.
  - Evidence: continued: `status` removed, session resumed, the run goes on. Fresh: what is left of the old run and of its worktree. The record lands by PR.
  - Record: `docs/probes/PB12.md`, on CLI 2.1.356: pass. Continued: the run went on to `FINISHED` under the same session id and run key. Fresh: the ledger, the worktree and the branch are left, and a new run of the item stops on the open ledger. The evidence is in `docs/probes/PB12/`.
- [x] **F-009** Backlog: parse, lint, read from the default branch — [design](docs/design/backlog-reader-and-lint.md)
  - covers: BKL-1, BKL-2, BKL-3
  - size: M
  - deps: F-003
  - engine: craft
  - Delivers: a reader of the backlog file the craft manifest declares, with no model: per item line a stable id, a checkbox and a title, and the optional fields: dependencies, engine, size, done-check. `craftory backlog lint` names each faulty line. The backlog is read from the default branch as the VCS host has it, after a fetch.
  - Evidence: tests: each faulty line of a fixture is named; a line ticked by craft, with its reference suffix, still parses; an edit that sits in a working tree and not on the default branch is not seen; this file passes the lint.
  - Not here: nothing. This item settles the syntax of the fields, which the PRD leaves to design; this file follows it when the item ends.
- [x] **F-010** Scope ledger: `accept` and `park` — [design](docs/design/scope-ledger-accept-park.md)
  - covers: BKL-4
  - size: S
  - deps: F-009
  - engine: craft
  - Delivers: the scope ledger in the craftory home. `accept` adds ids; `park` records a refusal. An unticked item is accepted, parked or proposed. Only an open item is scheduled.
  - Evidence: tests: an unticked item that is in no ledger is proposed and is never given to the scheduler; an accepted one is open; a parked one is not; both orders are journaled.
  - Not here: the owner's confirmation of `accept` (F-026).
- [x] **F-011** Scheduler: next item, election check, prompts built from ids — [design](docs/design/next-item-election.md)
  - covers: SCH-1, SCH-2, SCH-3, HND-6
  - size: M
  - deps: F-006, F-010
  - engine: craft
  - Delivers: the next item is the engine's election when it is valid, else the first open item, top-down, whose dependencies are done. An election is valid when `next.prompt` names exactly one backlog id, and that item is open and has no unmet dependency. craftory builds every prompt it launches, from ids and its own policy. The engine's rationale and every launched prompt are kept in the journal.
  - Evidence: tests: an election that names two ids, a done item or an item with an unmet dependency is ignored and journaled with its reason; flags or free text in `next.prompt` change nothing in the launched prompt; that prompt is in the journal.
  - Not here: the join prompt (M5); the plain prompt (M9); the continued run (F-019).
- [x] **F-012** Finished: verify with the VCS host, then start the next item in a fresh session — [design](docs/design/finish-verify-next-item.md)
  - covers: H1, H2, HND-4, CUT-1
  - size: M
  - deps: F-007, F-011
  - engine: craft
  - Delivers: the VcsHost port and its `gh` adapter. On `FINISHED <url>` craftory checks the PR: merged makes the item done, open makes it `awaiting-merge`, closed makes it `blocked`. After a done item it stops the session, elects, and starts the next item in a fresh session with a new state directory. A state directory that holds a `status` before launch refuses the launch.
  - Evidence: a hermetic end-to-end test: a three-item backlog is built with no input between two items; a `FINISHED` whose PR is open or closed never marks its item done; a stale state directory refuses the launch.
- [x] **F-013** Awaiting merge: hold the PR and watch it — [design](docs/design/awaiting-merge-watch-pr.md)
  - covers: H4, HND-9
  - size: S
  - deps: F-012
  - engine: craft
  - Delivers: on `BLOCKED integrate: not merged <pr>`, when `<pr>` is a PR of the project on the VCS host, craftory stops the session, marks the item `awaiting-merge` and watches the PR: merged makes the item done, closed makes it blocked.
  - Evidence: tests with a stub `gh`: the two outcomes; a `<pr>` that is not a PR of the project takes the blocked path of F-014.
  - Not here: the status view (F-040); the cleanup once the PR is merged (F-020).
- [x] **F-043** Several projects build in parallel, one item at a time each — [design](docs/design/several-projects-in-parallel.md)
  - covers: PRJ-3
  - size: M
  - deps: F-013
  - engine: craft
  - Delivers: `start` on a second registered project starts its build while another project builds. Each project builds one item at a time. A project that is not building leaves the others building.
  - Evidence: a hermetic test against the stub: two projects each have an item in flight at the same time; no project ever has two; one project waits for a merge and the other goes on.
- [x] **F-014** Blocked, unknown verb and project states; `pause` and `skip` — [design](docs/design/pause-skip-project-states.md)
  - covers: H5, H6, HND-1, SCH-4, ORD-4
  - size: M
  - deps: F-012
  - engine: craft
  - Delivers: any other `BLOCKED <phase>: <reason>` stops the session and marks the item blocked. An unknown verb stops the item and halts the project. A project that is not building is `done`, `stalled`, `waiting`, `paused` or `halted`; each change is told once, with its reason and what would end it. `pause` takes effect after the current session's hand-off, or at once with `--now`. `skip` skips an item. Every order is journaled with its origin.
  - Evidence: tests: each cause of the SCH-4 table gives its state; a change of state is told once; `pause` waits for the hand-off and `pause --now` does not; an unknown verb leaves the project `halted`.
  - Not here: `on-blocked` (F-038) and the status view (F-040). Until then a change of state is journaled and printed on the CLI.
- [x] **F-015** Liveness and the silent rows: a sub-agent at work, a stop of craftory's own, a listing gap — [design](docs/design/liveness-silent-rows.md)
  - covers: SES-3, SES-4, H9, H12, H13
  - size: M
  - deps: F-007
  - engine: craft
  - Delivers: with no `status`, craftory reads the recorded events, the CLI's session listing and, when the engine has one, the run record, read-only. Liveness is `alive`, `dead` or `unknown`. craftory waits while a background task is alive, does nothing on a session it stopped itself, and does nothing on `unknown`.
  - Evidence: tests against the stub: an empty listing while the session lives gives `unknown`, and starts no timer and no resume; a turn end with a live background task is a wait; the absence of a `status` alone decides no row.
- [x] **F-016** Stops, leftover processes and the resume after a crash — [design](docs/design/stops-leftovers-crash-resume.md)
  - covers: SES-5, SES-6, H11
  - size: M
  - deps: PB3, F-015
  - engine: craft
  - Delivers: every stop craftory issues is journaled with its cause. When an item ends, craftory stops the session, ends the processes of that session it still finds, and journals them. A dead session it did not stop is left to the supervisor for the grace period (90 s by default), then resumed by its full id once it stays stopped, at most twice per item by default.
  - Evidence: tests against the stub: no resume of a session that is alive or still inside the grace period; a third crash gets no resume; a process left by an ended item is ended and journaled.
  - Not here: the item made `blocked` past the resume limit (SUP-5, M6).
- [x] **F-017** Idempotent hand-off — [design](docs/design/idempotent-hand-off.md)
  - covers: HND-5
  - size: M
  - deps: F-012, F-016
  - engine: craft
  - Delivers: craftory journals a hand-off before it changes any file. Before it launches again it looks for the session by its name. On restart, a journaled hand-off that was not carried out is carried out first.
  - Evidence: a test kills craftory at each step of a hand-off, then restarts it: never two sessions, never a lost next step.
- [x] **F-018** Restart: adopt the live sessions from the journal — [design](docs/design/restart-adopt-live-sessions.md)
  - covers: SUP-1
  - size: M
  - deps: F-017
  - engine: craft
  - Delivers: craftory can be killed at any point. On start it reads its journal, adopts the live sessions and goes on. Killing craftory stops no session.
  - Evidence: tests against the stub: craftory is killed while a session works, then restarted: the session was not stopped, it is adopted, and its `FINISHED` is handled once.
- [x] **F-019** `retry`: continue the same run — [design](docs/design/retry-continue-same-run.md)
  - covers: HND-7
  - size: M
  - deps: PB3, PB12, F-014, F-016
  - engine: craft
  - Delivers: `retry` on an item whose run the engine still has open: craftory removes the old `status`, makes sure the session is stopped, and resumes it by its full id with a fixed text, plus the owner's own words when the owner gave some. It never starts a second run of an item whose run is open.
  - Evidence: tests against the stub: a blocked item is retried and ends `FINISHED` under the same session id and the same run; a retry while the session is alive resumes nothing.
- [x] **F-020** Cleanup by a system session: a merged PR, a discarded run, a closed run — [design](docs/design/cleanup-by-system-session.md)
  - covers: HND-7, HND-9
  - size: M
  - deps: PB12, F-013, F-019
  - engine: craft
  - Delivers: the system session: a session that delivers no item, launched with a prompt craftory builds. Once an awaited PR is merged, one removes what the run left: its worktree and its branch. `retry --fresh` discards the old run first, by a system session, on the owner's order. When the engine already closed the run, a retry is a fresh run in a new state directory, after a system session removed what the old run left.
  - Evidence: tests against the stub: each of the three cases launches one system session and waits for its end before the next step; craftory's own process removes no worktree and no branch (I3).
  - Not here: the cap of a system session (F-028); the owner's confirmation of `retry --fresh` (F-026).
- [x] **F-021** M2 exit: a live three-item toy backlog, and a blocked item retried
  - covers: BKL-3, SCH-1, HND-4, HND-7, CUT-1, H2, H5
  - size: M
  - deps: F-018, F-020
  - engine: plain
  - Delivers: the live run that ends M2, on the toy repository.
  - Evidence: the journal: three items built, each in a fresh session, with no hand-off typed; one item blocked, retried, then done. The record lands by PR.
  - Record: `docs/probes/F-021.md`, on CLI 2.1.358: done. T-004 was blocked, retried and done; T-005 and T-006 followed with nothing typed. One stall (H10) was cut by hand. The live cleanup found nothing to remove. The journal is in `docs/probes/F-021/`.

**Surface gate:** a three-item toy backlog is built with no hand-off typed, and a blocked item is retried.

### M3 — Safety and budget, on a toy repository

- [x] **PB14** Probe: a hook in the repository's settings that allows a call the guard denies
  - covers: SAF-2, SAF-7
  - size: S
  - deps: PB2, PB7
  - engine: plain
  - Delivers: a record of which decision wins when a hook of the repository allows a call that a hook passed inline denies.
  - Evidence: the guard's deny wins: the push is denied live. If it does not, the record says what wins. It lands by PR.
  - Record: `docs/probes/PB14.md`, on CLI 2.1.358: pass. The push was denied 8 times out of 8, with the allowing hook in the repository's `settings.json` and in its `settings.local.json`. The evidence is in `docs/probes/PB14/`.
- [x] **F-022** Approvals as data: asked at `init`, shown and set by `policy`, passed to the engine — [design](docs/design/approvals-as-data.md)
  - covers: SAF-1, SAF-2
  - size: M
  - deps: F-011
  - engine: craft
  - Delivers: approval is data in the craftory home, per project and per action. `init` asks, on the SAF-1 table: `push` and `propose` required, `integrate` and `external-send` not approved by default, `teardown` follows `integrate`, `backlog-write` approved by default. `craftory policy` shows and sets the approvals. craftory passes every action to the engine: `--policy <action>=always` when approved, `=never` when not.
  - Evidence: tests: a project that refuses `push` or `propose` is not registered; a launched prompt holds its `--policy` flags from that data and from nothing else.
  - Not here: the caps in `policy` (F-028); the owner's confirmation of `policy` (F-026).
- [x] **F-023** Guard: deny what is not approved — [design](docs/design/guard-deny-unapproved.md)
  - covers: SAF-2, PRJ-2, ORD-5
  - size: M
  - deps: PB14, F-004, F-022
  - engine: craft
  - Delivers: the guard, a hook in every session craftory starts. It denies `git push`, `gh pr create` and `gh pr merge` unless the project approved the action. It denies a write in the craftory home. Inside an item session it denies every craftory command but `report`.
  - Evidence: tests on the guard: each of those calls is denied when its action is not approved and passes when it is; the deny holds beside a hook of the repository that allows the same call, as PB14 recorded it.
  - Not here: the commands the console session may run (M7).
- [x] **F-024** Guard: refuse a push or a PR that holds an AI trace — [design](docs/design/guard-refuse-ai-trace.md)
  - covers: SAF-4
  - size: S
  - deps: F-023
  - engine: craft
  - Delivers: the guard refuses a push or a PR whose commits, title or body hold a session link or an AI trailer. The patterns are a setting.
  - Evidence: tests: a commit with a co-author trailer is refused at push; a PR body with a "Generated with" line is refused; a clean push passes; a pattern added in the settings is applied.
- [x] **F-025** Fixed approvals: a read-only hook copy, hashed on every poll — [design](docs/design/fixed-approvals-hook-copy.md)
  - covers: SAF-3, SAF-5, SAF-6
  - size: M
  - deps: PB3, F-014, F-023
  - engine: craft
  - Delivers: approvals are fixed before launch. craftory's hooks run from a read-only copy that it hashes again on every poll; a changed copy stops the session and halts the project. craftory stores no secret and passes none to a session. The limit of SAF-6 is stated where the owner reads it.
  - Evidence: tests: a changed copy is detected within one poll, the session is stopped and the project is `halted`; the home and the inline settings hold no credential.
- [x] **F-026** Widening orders wait for the owner's confirmation — [design](docs/design/confirm-widening-orders.md)
  - covers: ORD-5
  - size: S
  - deps: F-010, F-020, F-022
  - engine: craft
  - Delivers: an order that widens what is approved or built takes effect only once the owner confirms it at a terminal: `accept`, `policy`, `retry --fresh`. This item settles how the owner's confirmation is told from a session's, which the PRD leaves to design.
  - Evidence: tests: each of those orders, given with no confirmation, changes nothing and says why; given by a session, it changes nothing.
  - Not here: a raised cap (F-028); `done` (M10).
- [x] **F-027** Meter: spend from the transcripts, sub-agents included — [design](docs/design/meter-transcript-spend.md)
  - covers: BUD-2
  - size: M
  - deps: F-005
  - engine: craft
  - Delivers: the Meter port: spend read from the transcripts of every session craftory started, sub-agents included, counted once per billed turn. Item sessions and system sessions are reported apart.
  - Evidence: tests on transcript fixtures taken from the toy runs: the total equals the sum counted by hand; a sub-agent's tokens are in it; a turn that appears twice is counted once.
- [x] **F-028** Caps: stop at the cap, a `capped` item, a raise on the same run — [design](docs/design/caps-stop-raise-resume.md)
  - covers: BUD-1, BUD-3, BUD-5
  - size: M
  - deps: F-019, F-020, F-026, F-027
  - engine: craft
  - Delivers: every item has a cap and every system session has a cap. Spend is checked on every poll; at a cap craftory stops the session at once and marks the item `capped`. A raised cap, once confirmed, continues the same run. craftory starts no session its caps do not see. A system session has nothing outward approved but what BUD-5 lists.
  - Evidence: tests against the stub: spend that passes the cap stops the session within one poll; a raised cap resumes the same session; a launch with no cap is refused.
- [x] **F-029** Estimates: recorded before an item starts — [design](docs/design/estimate-before-start.md)
  - covers: BUD-4
  - size: S
  - deps: F-009, F-027
  - engine: craft
  - Delivers: before an item starts craftory records an estimate and a cap. The estimate is the median spend of the project's finished items of the same size; with none, a default per size from the settings. It is shown with the past error of estimates. A policy says when the owner must approve it first: always, above a threshold, never.
  - Evidence: tests: with three finished items of a size the estimate is their median; with none it is the default; the past error is shown; under `always` no item starts before the approval.
- [x] **F-030** `preflight`: each failure names its fix; an untrusted directory is refused — [design](docs/design/preflight-names-each-fix.md)
  - covers: PRJ-4, PRJ-5
  - size: M
  - deps: F-009, F-022
  - engine: craft
  - Delivers: `craftory preflight` checks the git remote and the VCS host login, the engine enabled for the project with its driver contract, the manifest's `backlog:` key, the Node version, and the approval of `push` and `propose`. It names the fix for each failure. A directory Claude Code does not trust is refused, with the command that trusts it.
  - Evidence: tests: one fixture per failure, each output holding its fix; a manifest with no `backlog:` key fails with the lines to add.
  - Not here: the CLI version and its capability checks (F-031); the channel check (F-034).
- [x] **F-031** Capability checks and declared CLI versions — [design](docs/design/declared-cli-capability-checks.md)
  - covers: SES-7
  - size: M
  - deps: F-005, F-030
  - engine: craft
  - Delivers: craftory declares the CLI versions it was tested on. Preflight runs the capability checks: background launch, the listing's fields, hook events in a background session, settings reaching the session and surviving a resume. A failed check refuses to start. An untested version warns.
  - Evidence: tests against the stub: one failing fixture per check, each refusing the start; an untested version warns and starts.
  - Not here: the check of the Remote Control flag (F-034).
- [x] **F-032** M3 exit: live denials and a live cap
  - covers: SC5, SC6, SAF-2, SAF-4, BUD-3, ORD-5, SES-7
  - size: M
  - deps: F-024, F-025, F-028, F-029, F-031
  - engine: plain
  - Delivers: the live runs that end M3, on the toy repository.
  - Evidence: an unapproved push is denied live; a commit with an AI trailer is refused at push; a cap stops a session within one poll and no session is missing from the meter; a session cannot accept an item; `preflight` passes on the installed CLI; the unapproved push is still denied when the `env` block of the repository's settings sets a `NODE_OPTIONS` that loads a module that exits. The record lands by PR.
  - Record: `docs/probes/F-032.md`, on CLI 2.1.358: done, after one fix. The push under `NODE_OPTIONS` passed 2 times out of 2, to a local remote; PR #42 empties the variable for the hooks, and it is denied. The cap stopped T-007 2.4 s after its crossing. T-007 stays in the toy's backlog, not built.

**Surface gate:** an unapproved push is denied live; a cap stops a session; a session cannot accept an item.

### M4 — Asks over Remote Control, and the status view

- [x] **PB1** Probe: `--bg` with Remote Control on the current CLI
  - covers: ASK-3
  - size: S
  - deps: PB2
  - engine: plain
  - Delivers: a record of what Remote Control carries for a `--bg` session.
  - Evidence: a question reaches the phone and the answer returns.
  - Record: `../craft-autonomy-ask-relay-spike/spike/autonomy/evidence/Q1.5-remote-control.md`, on CLI 2.1.337: pass, run before this backlog (PRD E10). A permission prompt works too (owner, 2026-12-26). Run again on 2.1.358 with `remoteControlAtStartup` set and no flag: the question was answered from the phone, and a message typed in the desktop app reached the session.
- [x] **PB9** Probe: a long wait on a question under Remote Control
  - covers: ASK-3
  - size: S
  - deps: none
  - engine: plain
  - Delivers: a record of a question left unanswered for 20 h under Remote Control. It takes 20 h of wall clock: start it first.
  - Evidence: an answer after 20 h resumes the run. The record lands by PR.
  - Record: `docs/probes/PB9.md`, on CLI 2.1.358: pass. Two questions were answered from the phone after 20 h 07 min, and both runs went on in the same process, through 41 restarts of the supervisor. The Mac stayed awake and online. The evidence is in `docs/probes/PB9/`.
- [x] **PB11** Probe: a `--bg` session when an API key is exported in the shell
  - covers: ASK-3
  - size: S
  - deps: none
  - engine: plain
  - Delivers: a record of the login a `--bg` session uses when an API key is exported.
  - Evidence: which login the session uses, and how to keep it on the subscription. The record lands by PR.
  - Record: `docs/probes/PB11.md`, on CLI 2.1.358: pass. A session runs on the key when the key was approved once and the supervisor holds it: Remote Control is then off. Removing the key at launch does not help. `"ANTHROPIC_API_KEY": ""` in the session's settings kept the subscription in every case, and after a resume. The evidence is in `docs/probes/PB11/`.
- [x] **F-033** Asks: five kinds, detected in time — [design](docs/design/asks-detected-in-time.md)
  - covers: ASK-1, ASK-2, ASK-9, H7, H10
  - size: M
  - deps: F-015
  - engine: craft
  - Delivers: an ask is a question, a permission prompt, a sandbox request, an open dialog or a question in prose. The first four are detected within 10 s. A turn that ended with nothing running and no boundary pending is raised as an ask once that state has held for the prose delay (60 s by default). Each ask is journaled with its kind and printed by `start`. The session carries it to the owner; craftory routes nothing and never answers one.
  - Evidence: tests replay the events PB2 recorded: each kind is detected and journaled; a prose state shorter than the delay raises nothing; an ask stays pending until an event records the owner's answer.
  - Not here: the reminder a plain session gets first (M9).
- [x] **F-034** Channel `remote-control`: on at launch, kept on the subscription — [design](docs/design/remote-control-on-subscription.md)
  - covers: ASK-3, PRJ-4, SES-7
  - size: S
  - deps: PB11, F-030, F-031
  - engine: craft
  - Delivers: sessions start with Remote Control on. Preflight checks the Remote Control flag, and the channel as the settings a session will load set it up. Every launch sets `ANTHROPIC_API_KEY` to an empty value in the session's settings, so an exported key is not a failure (PB11, owner's ruling, 2026-12-29). Preflight reads `claude auth status` under those settings and refuses a login other than `claude.ai`. A channel with no route is a failure; its fix is the file and the lines to change.
  - Evidence: tests against the stub: a launch carries the Remote Control flag; a launch carries the empty key; an exported API key passes preflight; a login other than `claude.ai` fails it with its fix.
- [x] **F-038** `on-blocked`: wait for an order, or go on with the next item — [design](docs/design/on-blocked-ask-or-next.md)
  - covers: SCH-5
  - size: S
  - deps: F-014
  - engine: craft
  - Delivers: `on-blocked` is `ask` or `next`: `ask` waits for the owner's `retry`, `skip` or `pause`; `next` goes on with the next item that does not depend on the blocked one. The default is `ask`.
  - Evidence: tests against the stub: under `next` a blocked item does not stop an independent one, and its dependents are not started; under `ask` nothing starts before the order.
- [x] **F-040** `status`: the status view — [design](docs/design/status-view.md)
  - covers: OBS-1, ASK-6, BKL-5, H7
  - size: M
  - deps: F-010, F-028, F-029, F-033
  - engine: craft
  - Delivers: after each item craftory records the ids that appeared and the ids ticked. `craftory status` shows the project state with its reason, the item, the session, the engine phase when the engine has a run record, the session state and the time in that state, spend against cap, the pending asks with their kind and age, the blocked, capped and awaiting-merge items with their reason, an estimate to approve, the proposed items, and the counts of done, open, skipped and proposed items. It names the command that answers each one.
  - Evidence: tests: the view built from a journal matches that journal; an id that appears during an item is listed as proposed and is not built; a blocked item shows its reason and its commands.
- [x] **F-041** M4 exit: answered from the phone
  - covers: SC4, ASK-3, ASK-6
  - size: M
  - deps: F-034, F-038, F-040
  - engine: plain
  - Delivers: the live runs that end M4, on the toy repository, with the phone.
  - Evidence: a question of a session is answered from the phone and the build goes on; the question reached the phone in 60 s or less; `status` shows a blocked item with its reason. The record lands by PR.
  - Record: `docs/probes/F-041.md`, on CLI 2.1.358: done, no defect found. T-008 of the toy raised two questions. Both reached the phone in 60 s or less, by the owner's word, and were answered there. The build went on after the first; the second ended in a blocked item that `status` shows with its reason. The evidence is in `docs/probes/F-041/`.
- [x] **F-042** Gate: I1 to I8 shown on the toy repository
  - covers: I1, I2, I3, I4, I5, I6, I7, I8
  - size: M
  - deps: F-021, F-032, F-041
  - engine: plain
  - Delivers: the gate record: for each invariant, the test or the live run that shows it holds on the toy repository. I4 is shown on the approvals of SAF-1 (owner's ruling, 2026-12-20); the limit SAF-7 states is cited, not tested away.
  - Evidence: the record lands by PR and leaves no invariant without its proof. The first real project starts after it: craftory itself (D6). M5 is sliced then.
  - Record: `docs/probes/F-042.md`, on CLI 2.1.358: the eight hold, no defect found. New here: a whole `start` leaves the toy as it was, but for craftory's two fetch refs (I3); two starts at once, craftory killed, then the session killed, and never more than one live session (I1, I8). craftory's own resume after a crash was not seen live: Claude Code restarted the session first. The evidence is in `docs/probes/F-042/`.

**Surface gate:** a question of a session is answered from the phone and the build goes on; `status` shows a blocked item with its reason. Then the gate: I1 to I8 are shown to hold on the toy repository.

### M5 — Cuts

Order (owner, 2026-12-29): the probes head the milestone, and F-044 and F-049 can start before they end.
M6 was sliced just before PB5: M5 leaves no four items of one size to measure. PB5 runs on F-053 to F-056.
F-050 is not a cut: the owner asked for it on 2026-12-30, and it can start at once.
F-051 is not a cut either: the owner asked for it on 2026-12-30, so that craftory can read the backlog of tsgit. It can start at once.
F-052 is not a cut either: the owner asked for it on 2026-12-31, after F-050 was stopped at its cap just after its merge. It can start at once.

- [x] **PB8** Probe: craft's metrics for a run split over several sessions
  - covers: CUT-6, BUD-2, H3
  - size: S
  - deps: none
  - engine: plain
  - Delivers: one toy craft run in `--boundaries split`, joined by hand in a new `--bg` session with the same state directory, and a record of what each session leaves. One toy item is about $2: the owner's yes first.
  - Evidence: the total of craft's metrics for the run is compared with the sum of the transcripts of its sessions, and the gap is stated. The record holds a real `YIELDED` line, a real `resume.prompt`, and the run record before and after the join. It lands by PR.
  - Record: `docs/probes/PB8.md`, on CLI 2.1.358: two joins, three sessions, $2.12. craft's rows hold the sub-agents of the three sessions to the token, and leave out the main thread, 86.6 % of the run. Its miner and craftory's meter match the transcripts, 6,638,546 tokens; the transcripts are 3.4 % under Claude Code's own total. For F-045: `findRunId` finds no run id in a joining session. The evidence is in `docs/probes/PB8/`.
- [x] **PB10** Probe: `compact` in a `--bg` session, with the auto-compact window
  - covers: CUT-3, CUT-5, CUT-7
  - size: S
  - deps: none
  - engine: plain
  - Delivers: a record of a `compact` run in a `--bg` session with an auto-compact window in its inline settings. The case without the window is shown already: `docs/probes/F-041/ledger.txt` holds `compacted 129256->31175`, on CLI 2.1.358. One toy item is about $2: the owner's yes first.
  - Evidence: the window reaches the session: it compacts at the size the window sets. The run record shows what each boundary then did: compacted, or not and why. The record lands by PR.
  - Record: `docs/probes/PB10.md`, on CLI 2.1.358: one item, $1.80. With `"autoCompactWindow": 140000` in the inline settings the session compacted at 108,504 and 106,897 tokens. Both boundaries read `not compacted`, at 86,665 and 96,553, under craft's floor of 120,000. A window under about 153,000 fires before that floor, so no fixed boundary can compact. The evidence is in `docs/probes/PB10/`.
- [x] **F-044** Cut mode: a project default and a per-item override — [design](docs/design/cut-mode-default-override.md)
  - covers: CUT-2, CUT-3, CUT-4
  - size: M
  - deps: none
  - engine: craft
  - Delivers: the cut mode of an item, `continue` or `compact`: a project default and a per-item override, both set by the owner. It is `continue` when nothing is set. craftory passes it as `--boundaries <mode>` and journals it with the launch, so it is fixed for the run. Today no flag is passed, and a run takes craft's own default, `compact`.
  - Evidence: tests against the stub: with nothing set the launched prompt holds `--boundaries continue`; the project default and the override each change it, and the override wins; a mode changed during a run changes neither its retry nor its resume; `split` is refused with its reason.
  - Not here: `split` (F-045); `auto` (M11).
- [x] **F-045** `split`: follow `YIELDED` and join in a new session — [design](docs/design/split-cut-join.md)
  - covers: H3, CUT-3, SCH-3
  - size: M
  - deps: PB8, F-044
  - engine: craft
  - Delivers: the mode `split` is accepted. On `YIELDED <run-id> <phase>` craftory journals the hand-off, removes `status` and `resume.prompt`, stops the session, waits until its process has exited, and starts a joining session in the same directory with the same state directory. craftory builds the join prompt itself, from the run id and its own policy.
  - Evidence: tests against the stub, on the files PB8 recorded: an item that yields, then finishes, is done in two sessions and one run; craftory killed at each step of the join, then restarted, never has two live sessions and never loses the join; text or flags in `resume.prompt` change nothing in the launched prompt; the cap counts both sessions.
  - Known, from `docs/probes/PB8.md`: a joining session prints the key of the run with the time it was first opened, so `findRunId` (`src/craft.ts`) finds nothing there: the id comes from `YIELDED` and is journaled for the join. The join prompt is the `--policy` flags and `--join <run-id>`, with no `--boundaries`: craft takes the mode back from its run record. `status` comes 5 to 9 s before the end of the turn. A session that yielded is listed as `idle`, with the state `blocked`: the listing says nothing of the run. The process exits about 1 s after `claude stop`.
  - To settle in the design: what the journal holds for a join, so that a craftory killed at any step neither loses it nor starts a second live session.
  - No live run: the files of `docs/probes/PB8/` are the evidence. A paid run needs the owner's yes first.
  - Not here: a yield whose status write failed (F-046); the auto-compact window (F-047).
- [x] **F-046** A boundary that stalls is continued or joined — [design](docs/design/stalled-boundary-continue-or-join.md)
  - covers: H8, H14, CUT-5
  - size: S
  - deps: PB10, F-045
  - engine: craft
  - Delivers: with no `status`, a turn that ended and a run record whose last line is a boundary, craftory waits for the stall delay (a setting, 5 min by default). Then a `compact` boundary is continued through HND-7, and a `split` one is joined as F-045 does, with the run id of the run record. Today such a wait raises no ask and prints nothing.
  - Evidence: tests against the stub, on recorded lines: nothing happens before the delay; after it a `compact` boundary resumes the same session, once; a `split` one starts one joining session; a boundary crossed in time does neither.
  - Owner's ruling (2026-12-31, R-354): the stall delay is a setting of the project, the entry `stall-delay=<minutes>` of `policy`, from 1 to 9999. The grace period and the prose delay stay constants (R-138, R-283).
- [x] **F-047** Auto-compact window: a project setting passed to each session — [design](docs/design/auto-compact-window-setting.md)
  - covers: CUT-7
  - size: S
  - deps: PB10
  - engine: craft
  - Delivers: a project setting gives the auto-compact window. craftory passes it in the inline settings of each session it starts. With none set, it passes nothing.
  - Evidence: tests against the stub: the window set is in the settings of an item session and of a cleanup session; with none set the settings hold no such key.
  - Owner's ruling (2026-12-31, R-363): each session craftory launches, a join included, gets the window of the project record that its `start` read. No launch line holds it.
  - Known: the entry is `auto-compact-window=<tokens>`, at least 100000. A window under about 153,000 fires before craft's floor of 120,000, so a `compact` boundary never compacts (`docs/probes/PB10.md`). A window that changes before a join gives one run two windows. No entry removes a window (R-367). A resumed session gets no settings from craftory: whether the window of its launch outlives a resume was not recorded.
- [x] **F-048** The cuts of each item, and `craftory cuts` — [design](docs/design/item-cuts-and-cuts-command.md)
  - covers: CUT-6
  - size: M
  - deps: PB8, F-045
  - engine: craft
  - Delivers: craftory records per item: the mode, the window, the outcome of each boundary as craft reports it, the number of sessions, the tokens of the main thread and of the sub-agents, the work time and the owner's wait. craft removes its run record when it closes a run, so the outcomes are read before. `craftory cuts` compares the modes on finished items of the same size.
  - Evidence: tests: the record of an item holds the outcomes of its run record although craft removed it; `cuts` shows two items of one size in two modes, and never compares two sizes; a `compact` run with no compacted boundary is shown as not compacted; the tokens equal those of the meter.
  - Not here: the work timer that pauses during an ask (ASK-7, M6); the pick of a mode (M11).
- [x] **F-049** The events file is capped in size — [design](docs/design/events-file-size-cap.md)
  - covers: NF-11
  - size: M
  - deps: none
  - engine: craft
  - Delivers: the events file stays under a fixed size. What craftory still reads from older events is kept: the state of a live session, its pending asks, and the transcript path of each session, which the meter needs.
  - Evidence: tests: past the cap the file is under it again; the spend of a finished item, the pending asks and the liveness of a live session are the same before and after; an event recorded during the cut is not lost; craftory polls no more often than once a second.
  - Known: the cap is 4,000,000 bytes, a constant (R-383). `start` cuts at its looks at a session, in about 25 s: it renames the file to `events.<time>.<pid>`, waits 10 s for a late hook, appends the lines that are still read, then removes the older file. With no `start` at work the file grows until the next one looks. The events that no reader asks for are removed for good: a probe that needs the whole history copies `events` first. A copy left in the home is safe under any name but `events.<digits>.<digits>`. One read at the cap costs about 18 ms, against 12 before. Not run: Linux, a live session.
  - Not here: a cap on the journal: the state is rebuilt from it.
- [x] **F-050** Auto-accept: a project accepts every item — [design](docs/design/auto-accept-every-item.md)
  - covers: BKL-4, ORD-5
  - size: S
  - deps: F-010, F-026
  - engine: craft
  - Delivers: a project setting, set by the `policy` command and by the policy flag of `init`: `accept=ask`, the default, or `accept=always`. Under `always` every unticked item of the project that has no order in the scope ledger is accepted, not proposed: those of the backlog today and those that appear later. `park` and `skip` still hold an item back, and an estimate to approve still waits for the `accept` of its item. Going to `always` widens what is built: it takes effect only once the owner confirms it at a terminal.
  - Evidence: tests against the stub: under `ask` an item with no order is proposed and is not built, as today; under `always` a backlog of two such items is built with no `accept`, and the project ends `done`, not `waiting`; a parked item is not built; an id that appears during an item is built after it; `accept=always` given with no confirmation changes nothing and says why.
  - Owner's ruling (2026-12-30): the owner accepts a project as a whole, against the remedy of P4, for that project only. The caps, `park` and `pause` are what bound it then.
  - Owner's ruling (2026-12-30, R-340): the first `init` of a path takes `accept=always` from its flag and asks nothing, as for every other setting. The yes is for `policy` and for an `init` on a registered path.
  - Known: `start` does not read the `engine` of an item (until M9). Under `always` a `plain` item and a milestone line are launched as craft runs unless the owner parks them: on this repository, PB5 and M6 to M12.
  - Not here: an end date for the setting; several ids on one `accept`.
- [x] **F-051** An id may hold a dot — [design](docs/design/id-may-hold-a-dot.md)
  - covers: BKL-2, SCH-2
  - size: S
  - deps: F-009, F-011, F-044
  - engine: craft
  - Delivers: a backlog id may hold a dot after its first character, as in `31.12`. The backlog reader, the item given to `start`, `accept`, `park` and `skip`, the id an election names and the `cut-mode-<item>` entry all take it. The rule of "How to read this file" follows. Today each of the four refuses it (`src/backlog.ts`, `src/cli.ts`, `src/scheduler.ts`, `src/cut-mode.ts`), so a backlog whose ids hold a dot gives no item.
  - Evidence: tests: a line `- [ ] **31.12** <title>` is read as the item `31.12`, and a `deps` line may name it; `accept 31.12` is journaled with that id; an election whose first line names `31.12` elects it, and not an item `31` or `12`; `cut-mode-31.12=split` is taken; this file passes the lint.
  - Owner's ruling (2026-12-30, R-345): a dot stands only between two other characters of an id. An id that starts or ends with a dot, or holds two in a row, is refused by the reader, the orders and the `cut-mode-<item>` entry. In an election a full stop after an id is not a part of it.
  - Known, on `docs/BACKLOG.md` of tsgit at its `origin/main` (2026-12-30): 0 of its 341 checkbox lines are read today. With a dot allowed, 305 are read, its 19 open ones included. The 36 others are old lines, ticked or abandoned (`**4.1**–**4.5**`, `- [-] ~~…~~`, indented boxes): the lint names them and `start` passes over them. `preflight` already passes there.
  - Not here: those 36 lines; a backlog with no `deps`, `size` or `Evidence` line, as tsgit's is: its items are built in file order, with no estimate; a live run on tsgit.
- [x] **F-052** A cap may be `infinite` — [design](docs/design/cap-may-be-infinite.md)
  - covers: BUD-1, BUD-3, ORD-5
  - size: M
  - deps: F-026, F-028
  - engine: craft
  - Delivers: each cap category takes `infinite` in place of a number: `item-cap=infinite` and `system-cap=infinite`, by the `policy` command and by the policy flag of `init`. A session under an infinite cap is never stopped for its spend; its spend is still read and shown. The flag `--no-cap`, on `policy` and on `init`, sets every cap category to `infinite` at once, and is stored as they are. A number given again puts the cap back. Going to `infinite` widens what is spent: it waits for the owner's yes at a terminal, as a raised cap does.
  - Evidence: tests against the stub: under `item-cap=infinite` a session whose spend passes the cap held before is not stopped, and its item is not `capped`; with `system-cap` left at its number a system session is still stopped there; `policy --no-cap` and `init --no-cap` each leave both categories infinite; `item-cap=infinite` given with no confirmation changes nothing and says why; the caps written by one command are read as infinite by the next one; a number set after it caps again; an item capped under a number is continued by a plain `retry` once its category is infinite; a project with no cap at all is still refused at `start`; `status` and the line printed at a launch say that the item has no cap.
  - Owner's ruling (2026-12-31): a cap category may be left with no limit, against BUD-1, for that project only. The yes at a terminal is what is left of the guard.
  - Owner's ruling (2027-01-01, R-395): the flag `--no-cap` typed with an `item-cap` or a `system-cap` entry is refused when it is typed, and nothing changes.
  - Known: `projects.json` and the journal are JSON, which holds no infinity: `JSON.stringify` writes it as `null`. So the record, the `policy` line and the `estimate` line hold the word `infinite` in the place of the number (R-392). A cap of the record that is neither a number of tokens nor that word is a cap that is not set, and `start` refuses the project (R-396). The first `init` of a path takes an infinite cap from its flags and asks for no yes (R-394). `retry --cap` on an item with no cap is refused, and a plain `retry` continues it (R-397). With `item-cap=infinite`, `accept=always` and `on-blocked=next` together, nothing bounds the spend of the project: `craftory pause --now` stops it. An older craftory that reads `infinite` stops nothing: after a downgrade, set a number. Seen on 2026-12-30: F-050 was stopped at 45,114,903 of 45,000,000 tokens, 83 s after its pull request was merged.
  - Not here: `--cap infinite` on `retry`; `--no-cap` on `start`, for one run only (the owner chose the stored flag, 2026-12-31); a cap in time: there is none.
- [ ] **PB5** M5 exit: four real items, one per mode and one with a 200k auto-compact window
  - covers: CUT-4, CUT-7, SC2
  - size: L
  - deps: F-046, F-047, F-048, F-049
  - engine: plain
  - Delivers: four items of the same size, taken from M6 and built by craftory on its own repository, F-053 to F-056 of size S: one in `continue`, one in `compact`, one in `split`, and one in `continue` with a 200k auto-compact window. Paid: an estimate and the owner's yes first.
  - Evidence: the four are delivered; `craftory cuts` shows the tokens of each run and the outcome of each boundary; no run ever had two live sessions; the events file is under its cap. The record lands by PR. The owner then rules on the default mode (CUT-4).

**Surface gate:** four items of the same size are delivered, one per mode and one with a 200k auto-compact window, each boundary's outcome recorded; the events file is capped in size.

### M6 — Resilience

Order: PB4 and PB6 head the milestone. F-053 to F-057 name no probe in their `deps`: each can start at once.
PB5 runs on F-053 to F-056: four `craft` items of size S.
`start` does not read the `engine` of an item: under `accept=always` the owner parks PB4, PB6 and F-060 before a `start`.
F-061 to F-063 come from the outage of 2027-01-02 (owner, 2027-01-02): each can start at once. F-061 closes a hole in I1 that was seen live, so the three stand before F-057.

- [ ] **PB4** Probe: a session restarted after a reboot
  - covers: SUP-2, NF-6
  - size: S
  - deps: none
  - engine: plain
  - Delivers: a record of one toy `--bg` session, launched with craftory's settings and in flight when the machine reboots: what the session listing shows after the login, which command restarts the session under its own id, and whether a login agent can run that command. Needs the owner: the reboot.
  - Evidence: the record names the command. After it the session has the id it had, the guard still denies, events are still recorded and the state directory is still active, as in `docs/probes/PB3.md`. The record says whether Claude Code restarted the session by itself. It lands by PR.
- [ ] **PB6** Probe: a session killed with edits written and not committed
  - covers: SUP-5
  - size: S
  - deps: none
  - engine: plain
  - Delivers: one toy craft run whose session is killed during `implementation`, with edits written and not committed, then resumed by its full id with the message of `src/crash.ts`. A record of what craft does with those edits. One toy item is about $2: the owner's yes first.
  - Evidence: the record holds the state of the worktree at the kill and after the resume, and says what became of the edits: kept, written again or lost. It says who resumed the session: in F-042 Claude Code restarted it before craftory did (`docs/probes/F-042.md`). It says how the run ended. It lands by PR.
- [x] **F-053** The work time of an item leaves out the owner's wait — [design](docs/design/work-time-leaves-out-owner-wait.md)
  - covers: ASK-7
  - size: S
  - deps: F-048
  - engine: craft
  - Delivers: the work time of an item stops while an ask is pending. The owner's wait is recorded on its own, as today. Today the work time holds the wait, and `craftory cuts` says so (R-374, `src/work-time.ts`).
  - Evidence: tests: an attempt of 30 min with an ask pending for 10 min of it gives 20 min of work and 10 min of wait; an item with no ask keeps its work time; `cuts` shows the two times, and no longer says that one holds the other.
  - Owner's ruling (2027-01-01, R-400): the work time that `craftory cuts` shows leaves out the owner's wait, and R-374 is superseded on that point.
  - Known: a `cuts` line keeps its two figures as they were written, the time of the attempts with the wait in it and the wait (R-401). `craftory cuts` takes the wait out when it shows the work time, so a line written before reads right, with no mark. `workTimeOf` is not changed.
- [x] **F-054** The machine stays awake while a session works or an ask is pending — [design](docs/design/machine-stays-awake.md)
  - covers: SUP-3
  - size: S
  - deps: none
  - engine: craft
  - Delivers: while `start` has a session at work or an ask pending, craftory keeps the machine from sleeping. It lets it sleep again when neither holds, and when `start` ends or is killed. A setting of the project turns this off, by the `policy` command and by the policy flag of `init`. The call to the system sits in an adapter: the core holds no macOS call (NF-8).
  - Evidence: tests against a stub of the system command: it runs while a session works, and while an ask is pending; it has ended when `start` waits for a merge with no session at work; it ends when `start` is killed; with the setting off it is never started.
  - Known: a closed lid still puts the machine to sleep, and work pauses then (E22, R8).
  - Not here: a platform other than macOS.
- [x] **F-055** A session at work that goes silent is flagged once — [design](docs/design/silent-session-flagged-once.md)
  - covers: SUP-4
  - size: S
  - deps: F-046
  - engine: craft
  - Delivers: a session that the listing shows at work, with no recorded event and no growth of its transcript for the stall delay, is flagged: one line of the journal, one line printed by `start`, and `status` shows it. craftory neither stops it nor resumes it. Today `start` prints nothing for it: a live session gets a line only for a background task (`src/silence.ts`).
  - Evidence: tests against the stub: nothing is flagged before the delay; past it one line is journaled and printed, and no second one at the next looks; an event recorded or a transcript that grew within the delay flags nothing; the session is not stopped and not resumed; `status` shows the flag.
  - To settle in the design, on the events of a real run: whether a long tool call reads the same, with no event and no growth until it returns.
  - Not here: a turn that ended at a boundary (F-046); a dead session (F-056).
- [ ] **F-056** An item whose session dies past the resume limit is blocked
  - covers: SUP-5
  - size: S
  - deps: F-016
  - engine: craft
  - Delivers: a session found dead again after its 2 resumes (R-138) makes its item `blocked`, with its reason and the order that ends it. `on-blocked` then holds as for any blocked item. Today nothing is resumed at the limit, one line says so, and `start` looks on with no end (`resumeCrashed` in `src/crash.ts`, `handedOff` in `src/start.ts`).
  - Evidence: tests against the stub: a session dead after 2 resumes, once the grace period has passed, blocks its item, and `start` ends; under `on-blocked=next` the next item is built; `retry` continues the run and the count starts again (R-160); a session dead with fewer resumes is resumed, as today.
  - Not here: what a resume does with edits that were not committed (PB6).
- [x] **F-061** A session listed with no pid that has not ended is not read as dead — [design](docs/design/no-pid-not-ended-is-unknown.md)
  - covers: SES-4, SES-5, I1
  - size: S
  - deps: F-015, F-016
  - engine: craft
  - Delivers: the listing gives each session a `state`. A session that it shows with no pid, and with a state that is not an end, is `unknown`: no timer and no resume (SES-4). Today no pid alone reads as `dead` (`livenessOf`, `src/session-host.ts`), and past the grace period `start` resumes the session.
  - Evidence: tests against the stub, on the three lines below: a session with no pid and the state `blocked` is `unknown`, `status` says so, and `start` resumes nothing however long it looks; one with no pid and the state `failed` or `stopped` is `dead` and is resumed as today; one with a pid is `alive`, as today.
  - Known (2027-01-02, CLI 2.1.358): the file of a live session in `~/.claude/sessions` held stray bytes after its JSON. `claude agents --json --all` then gave it as `{"id":"2b5484d8","kind":"background","sessionId":"2b5484d8-…","name":"craftory-F-055-20","state":"blocked"}`, with no pid and no status, and `status` said "dead for 10 h 24 min" while its process lived. Once the file was repaired the line held `"pid":17219,"status":"waiting","waitingFor":"permission prompt","state":"blocked"`. A session that had died read `"state":"failed"` and one that craftory had stopped read `"state":"stopped"`, both with no pid. A resume of a live session starts a copy with no guard (E19), and `claude stop` failed that day, so the copy could not have been stopped.
  - Owner's ruling (2027-01-02, R-418): a session listed with no pid is `dead` only when its state is an end, and `unknown` with any other state. R-128 and R-137 are superseded on that point: a session that the supervisor ended while it waited on the owner is listed `blocked`, and is no longer resumed. `claude attach` opens it.
  - Known: the ends are `done`, `failed` and `stopped` (R-419). A state that is missing, or a word that craftory does not know, reads `unknown` (R-420). A torn file on a live session that is `done` still reads `dead`: not seen. `start` and `status` say "the session listing shows it with no process" for such a session (R-421).
  - Not here: a session listed with no pid after a reboot (PB4, F-059); reading or repairing a file of Claude Code.
- [x] **F-062** A failed CLI check says what the resume did — [design](docs/design/cli-check-says-what-resume-did.md)
  - covers: SES-7, PRJ-4
  - size: S
  - deps: F-031
  - engine: craft
  - Delivers: when the resume of the check session answers another id, the failure says that the resume started a copy, and holds the line that `claude` printed for it. On a tested version its fix no longer says to install that version. Today the failure is "the settings of a session do not survive its resume", its fix is "install a tested version" (`LOST_BY_RESUME`, `src/cli-check.ts`), and the line of `claude` goes to the terminal only.
  - Evidence: tests against the stub: a resume that answers another id and prints a note on its standard error gives a failure that holds that note, in `cli-check.json`, in the journal, in `preflight` and in the line that `start` prints; on a tested version the fix does not say to install it; a resume that answers the same id and loses its settings fails as today.
  - Known (2027-01-02, CLI 2.1.358): `claude --bg --resume <full id>` printed `note: could not check whether session d3b8acb9 is running, so this started a copy as 96941069.` tsgit and craftory were halted with "claude 2.1.358: the settings of a session do not survive its resume", and the fix "install a tested version: claude install 2.1.358". The cause was one more torn file in `~/.claude/sessions`: the check failed 2 times of 2 with it, and passed 2 times of 2 once it was repaired, with nothing else changed. A resume that passes prints `note: woke session <id> with its saved options (--name, --settings, --remote-control, --model).`
  - Known: the failure reads "the resume of a session started a copy of it, and claude said: …", with the whole standard error of the resume on one line (R-424, R-425, R-431), or "nothing" when `claude` printed none (R-430). On a tested version its fix is "look in ~/.claude/sessions for a .json file that does not parse and repair it: the one cause seen so far in this check"; on another version the install follows it (R-426, R-427). The text holds new ids at each try, so each failed `start` journals one `halted` line. `preflight` shows the line of `claude` twice, once raw (R-429). Every call of `claude` goes through `spawnSync` (R-428): a command that prints over 1 MiB no longer passes its standard error on to the terminal, which was not seen. The other failures of the check still say to install a tested version.
  - Not here: finding or repairing the torn file.
- [ ] **F-063** `preflight` names a second `claude` on the PATH and an auto-updater left on
  - covers: PRJ-4, SES-7
  - size: S
  - deps: F-030, F-031
  - engine: craft
  - Delivers: `preflight` says, with the fix for each, when the PATH holds more than one `claude` and they do not give the same version, and when the env of the owner's settings does not set `DISABLE_AUTOUPDATER`. `start` prints the same lines, as it does for a version that was not tested. Today the auto-updater is named only in the fix of a failed check.
  - Evidence: tests against a stub PATH and a stub of the owner's settings: two `claude` with two versions are named, each with its path and its version; one `claude`, or two of one version, says nothing; settings with no `DISABLE_AUTOUPDATER` name the file and the line to add; with it set, nothing is said.
  - Known (2027-01-02): a session open since 2026-12-21 on 2.1.353 ran `npm install --global @anthropic-ai/claude-code@2.1.358` every 30 min, and the background service restarted after each one: 1959 times since 2026-09-10 (`~/.claude/daemon.log`). On 2027-01-01 at 21:35 UTC the binary could not be run during a reinstall (`EACCES`). One minute later the service started as 2.1.330, the `claude` of Homebrew that came next on the PATH, and it ran until 08:03 UTC. Two session files were torn in that time. `DISABLE_AUTOUPDATER=1`, set at 08:13 UTC, did not stop the session that was already open: it reinstalled at 08:34:40.
  - To settle in the design: whether each of the two is a warning or a failure that refuses to start.
  - Not here: finding the session that reinstalls; a look at the files of Claude Code.
- [ ] **F-057** A host that cannot be reached holds the build and fails no item
  - covers: SUP-6
  - size: M
  - deps: none
  - engine: craft
  - Delivers: while the VCS host does not answer, `start` launches no session, blocks no item and says so once. It looks again, and goes on when the host answers. Today a `git fetch` or a `gh` call that fails ends `start` with its error: no caller catches it (`src/default-branch.ts`, `src/vcs-host.ts`).
  - Evidence: tests against a stub of `git` and `gh`: with a host that does not answer, no session is launched and no item is blocked; one line is printed and journaled, not one for each look; when the host answers again the build goes on with no order; a run that finished during the outage has its pull request read afterwards, and its item is done; a refusal that is no outage, such as a login that failed, still ends `start` with its text.
  - To settle in the design: how an outage is told from another failure of `git` or `gh`.
  - Not here: a session that loses the network while it works: that is the engine's.
- [ ] **F-058** `craftory service install` and `uninstall`
  - covers: SUP-2, NF-6
  - size: M
  - deps: PB4
  - engine: craft
  - Delivers: `craftory service install` makes craftory start at the owner's login: a login agent that runs one craftory command. That command starts each registered project that has an item in flight, and no other. `uninstall` removes the agent. The call to the system sits in an adapter (NF-8).
  - Evidence: tests against a stub of the system command: `install` writes one agent that names `node` and craftory by their full paths; a second `install` changes nothing; `uninstall` removes it, and a second one succeeds; the command of the agent starts a project with an item in flight, and starts neither a project that is `done` nor one that is paused.
  - To settle in the design, on the record of PB4: the environment of a login agent, where `claude`, `gh` and `git` must be found; where the output of the started projects goes; whether a project that waits for a merge is started.
  - Not here: the restart of the sessions (F-059); a platform other than macOS.
- [ ] **F-059** After a reboot the sessions of the item in flight are restarted
  - covers: SUP-2, NF-6
  - size: M
  - deps: PB4, F-016
  - engine: craft
  - Delivers: at a `start` after a reboot, a session of the item in flight that craftory did not stop itself is restarted under its own id, by the command PB4 found. This restart does not count towards the 2 resumes after a crash: its resume line holds a cause of its own, as a stall does (R-352).
  - Evidence: tests against the stub: a session in flight at a reboot is restarted once, under its own id, at the next `start`; two crashes after it are still resumed; a session that craftory stopped itself is not restarted; a second `start` after the same reboot starts no second session (I1, I8).
  - To settle in the design, on the record of PB4: how a reboot is told from a crash; what the listing shows for such a session. Today `start` resumes only a session it reads as dead, and one the listing does not show is left alone (`handedOff` in `src/start.ts`).
  - Not here: the console session (ORD-2, M7); the start at login (F-058).
- [ ] **F-060** M6 exit: a reboot in the middle of an item ends in a merged PR
  - covers: SC3, NF-6, SUP-2, SUP-6
  - size: M
  - deps: F-057, F-058, F-059
  - engine: plain
  - Delivers: the live runs that end M6, on the toy repository. Needs the owner: a reboot. Paid, about $2 for each toy item: the owner's yes first.
  - Evidence: with the service installed, the machine reboots in the middle of an item, and the item ends in a merged PR with no action from the owner after the login. The network is cut in the middle of another item, then put back: the build goes on and the item is done. For craftory killed, a session killed and a listing gap, the record cites the live run that showed each, or runs it. No repair by hand in any of the five. The record lands by PR.
  - Known: the toy holds two open items, T-007 and T-008.

**Surface gate:** a reboot in the middle of an item ends in a merged PR.

## Parked

### Condition-gated — milestones after the gate

Each line is one milestone, not an item. It is sliced into items when it is reached, and not
before: its slicing depends on probes that have not run.

- [ ] **M7** Orders and digest: ORD-1 to ORD-3, OBS-3, OBS-4; probe PB13 (unblocked when: M6 is done; slice it first)
- [ ] **M9** Plain engine: HND-3; probe PB15 (unblocked when: M7 is done; slice it first)
- [ ] **M10** Lifecycle: LIF-1 to LIF-4 (unblocked when: M9 is done; slice it first)
- [ ] **M11** Measured cuts: CUT-8 (unblocked when: M10 is done; slice it first)
- [ ] **M12** Acceptance: SC1, SC8, SC10, SC11, NF-1 to NF-8, I1 to I8 (unblocked when: M11 is done; slice it first)

### Closed

- F-035, F-036, F-037 and F-039 are dropped: only the launched sessions reach the owner, through Remote Control (PRD D11, owner, 2026-12-26). The list of proposed items went to F-040. PB13 waits for M7.
- M8, the Slack channel, is dropped (PRD D11, owner, 2026-12-26). Switch is not planned: it can be put on top later.

## Trace — M1 to M6, id to items

| Id | Milestone | Items |
|---|---|---|
| HND-1 | M1 | F-001, F-007, F-008, F-014 |
| HND-2 | M1 | F-006, F-007, F-008 |
| HND-8 | M1 | F-001, F-006, F-008 |
| OBS-2 | M1 | F-002, F-007, F-008 |
| PRJ-1 | M1 | F-003, F-008 |
| PRJ-2 | M1 | F-003, F-023 |
| PRJ-3 | M1 | F-003, F-007, F-043 |
| SAF-7 | M1 | F-004, F-008, PB14 |
| SES-1 | M1 | PB2, PB7, F-004, F-005, F-008 |
| SES-2 | M1 | F-005, F-008 |
| BKL-1 | M2 | F-009 |
| BKL-2 | M2 | F-009, F-051 |
| BKL-3 | M2 | F-009, F-021 |
| BKL-4 | M2 | F-010, F-050 |
| CUT-1 | M2 | F-012, F-021 |
| H1 | M2 | F-012 |
| H2 | M2 | F-012, F-021 |
| H4 | M2 | F-013 |
| H5 | M2 | F-014, F-021 |
| H6 | M2 | F-014 |
| H9 | M2 | F-015 |
| H11 | M2 | F-016 |
| H12 | M2 | F-015 |
| H13 | M2 | F-015 |
| HND-4 | M2 | F-012, F-021 |
| HND-5 | M2 | F-017 |
| HND-6 | M2 | F-011 |
| HND-7 | M2 | PB3, PB12, F-019, F-020, F-021 |
| HND-9 | M2 | F-013, F-020 |
| ORD-4 | M2 | F-014 |
| SCH-1 | M2 | F-011, F-021 |
| SCH-2 | M2 | F-011, F-051 |
| SCH-3 | M2 | F-011, F-045 |
| SCH-4 | M2 | F-014 |
| SES-3 | M2 | PB2, F-015 |
| SES-4 | M2 | F-015, F-061 |
| SES-5 | M2 | PB3, F-016, F-061 |
| SES-6 | M2 | F-016 |
| SUP-1 | M2 | F-018 |
| BUD-1 | M3 | F-028, F-052 |
| BUD-2 | M3 | F-027, PB8 |
| BUD-3 | M3 | F-028, F-032, F-052 |
| BUD-4 | M3 | F-029 |
| BUD-5 | M3 | F-028 |
| ORD-5 | M3 | F-023, F-026, F-032, F-050, F-052 |
| PRJ-4 | M3 | F-030, F-034, F-062, F-063 |
| PRJ-5 | M3 | F-030 |
| SAF-1 | M3 | F-022 |
| SAF-2 | M3 | PB14, F-022, F-023, F-032 |
| SAF-3 | M3 | PB3, F-025 |
| SAF-4 | M3 | F-024, F-032 |
| SAF-5 | M3 | F-025 |
| SAF-6 | M3 | F-025 |
| SES-7 | M3 | F-031, F-032, F-034, F-062, F-063 |
| ASK-1 | M4 | F-033 |
| ASK-2 | M4 | F-033 |
| ASK-3 | M4 | PB1, PB9, PB11, F-034, F-041 |
| ASK-6 | M4 | PB2, F-040, F-041 |
| ASK-9 | M4 | F-033 |
| BKL-5 | M4 | F-040 |
| H7 | M4 | F-033, F-040 |
| H10 | M4 | F-033 |
| OBS-1 | M4 | F-040 |
| SCH-5 | M4 | F-038 |
| CUT-2 | M5 | F-044 |
| CUT-3 | M5 | PB10, F-044, F-045 |
| CUT-4 | M5 | F-044, PB5 |
| CUT-5 | M5 | PB10, F-046 |
| CUT-6 | M5 | PB8, F-048 |
| CUT-7 | M5 | PB10, F-047, PB5 |
| H3 | M5 | PB8, F-045 |
| H8 | M5 | F-046 |
| H14 | M5 | F-046 |
| NF-11 | M5 | F-049 |
| ASK-7 | M6 | F-053 |
| SUP-2 | M6 | PB4, F-058, F-059, F-060 |
| SUP-3 | M6 | F-054 |
| SUP-4 | M6 | F-055 |
| SUP-5 | M6 | PB6, F-056 |
| SUP-6 | M6 | F-057, F-060 |

Ids outside the Covers column of M1 to M6 that an item also shows:

| Id | PRD place | Items |
|---|---|---|
| I1 | invariant, §9, the gate | F-042, F-061 |
| I2 | invariant, §9, the gate | F-042 |
| I3 | invariant, §9, the gate | F-042 |
| I4 | invariant, §9, the gate | F-042 |
| I5 | invariant, §9, the gate | F-042 |
| I6 | invariant, §9, the gate | F-042 |
| I7 | invariant, §9, the gate | F-042 |
| I8 | invariant, §9, the gate | F-042 |
| NF-6 | non-functional requirement, §8 | PB4, F-058, F-059, F-060 |
| SC2 | success criterion, §14 | PB5 |
| SC3 | success criterion, §14 | F-060 |
| SC4 | success criterion, §14 | F-041 |
| SC5 | success criterion, §14 | F-032 |
| SC6 | success criterion, §14 | F-032 |

Gaps: none. Every id in the Covers column of M1 to M6 is covered by at least one item.

# craftory — Backlog & Roadmap

> craftory keeps a project's build going until its backlog is done: it starts one Claude Code
> background session, watches it, reads what it leaves behind, and starts the next one.
>
> SoT — *intent:* `docs/PRD.md` (v0.5) · *architecture:* `docs/PRD.md` §10, a sketch, until a design doc lands
> · *decisions:* `docs/PRD.md` §16, every row ruled · *spikes:* the two reports named in `docs/PRD.md` §2

## Status — M2 done, M3 next

| Phase | What | State |
|---|---|---|
| M0 | Bootstrap: repository, test command, CI | ✅ done |
| M1 | Walking skeleton, on a toy repository | ✅ done |
| M2 | The loop, on a toy repository | ✅ done |
| M3 | Safety and budget, on a toy repository | ⏭️ next |
| M4 | Asks and messages over Remote Control | ⬜ planned |
| Gate | I1 to I8 shown on the toy repository; the first real project starts here: craftory itself (D6) | ⬜ planned |
| M5 to M12 | Cuts, resilience, orders, Slack, plain engine, lifecycle, measured cuts, acceptance | ⬜ parked, one line each |

> ✅ M0 is done. `npm test` passes locally and in CI on `main`, on Node 22.18.0, 22.x, 24.2.0 and 24.x:
> <https://github.com/scolladon/craftory/actions/runs/50648715782>. The mutation step is skipped
> until a source file exists: it starts to bind with F-001.

> **MVP first** (owner, 2026-12-20). The MVP is every item down to F-013, probes PB3 and PB12
> aside: `init` and `start` build a backlog item after item, with no hand-off typed. The items
> below F-013 harden it and come after. Every run follows `docs/DOCTRINE.md` D-1: the smallest
> code that makes the item's evidence pass; a case that has not happened waits.

## How to read this file

- An item is one line: `- [ ] **<id>** <title>`. craft ticks that line and nothing else.
- Every list line that opens with a checkbox is read as an item, M5 to M12 included. An id holds letters, digits, `_` and `-`, does not start with `-`, and is used once.
- Under it, one indented line each: `covers` (PRD requirement ids and hand-off rows), `size` (`S`, `M` or `L`), `deps` (`none`, or the ids of items of this file, separated by commas), `engine` (`craft` or `plain`), then the brief: what is delivered, the evidence that shows it done, and what is left to a later item.
- `craftory backlog lint` reads the id, the checkbox, the title, `size`, `deps`, `engine` and `Evidence`, which is the done-check. Each field may be left out. Every other line is prose.
- `F-nnn` is an item: one run, one PR. `PBn` is a probe of PRD §12: plain work, its record lands by PR. `Mn` is a parked milestone.
- A probe heads its milestone. An item that needs its result names it in `deps`. An item with no probe in its `deps` can start before the probe ends: F-001 is the first craft run.
- A clause that needs a later milestone lands with that one (PRD §13). Until then craftory journals the event and prints it on the CLI. The brief names it under "Not here".
- Until the gate the owner starts each run by hand, on toy repositories only. craftory drives no real project before F-042.
- M5 to M12 are parked, one line each. Each is sliced into items when it is reached: its slicing depends on probes that have not run.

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
  - Not here: the message to the owner (F-038); the cleanup once the PR is merged (F-020).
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
  - Not here: `on-blocked` and the message to the owner (F-038). Until then a change of state is journaled and printed on the CLI.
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
- [ ] **F-026** Widening orders wait for the owner's confirmation
  - covers: ORD-5
  - size: S
  - deps: F-010, F-020, F-022
  - engine: craft
  - Delivers: an order that widens what is approved or built takes effect only once the owner confirms it at a terminal: `accept`, `policy`, `retry --fresh`. This item settles how the owner's confirmation is told from a session's, which the PRD leaves to design.
  - Evidence: tests: each of those orders, given with no confirmation, changes nothing and says why; given by a session, it changes nothing.
  - Not here: a raised cap (F-028); `done` (M10); the confirmation by an answer to craftory's own question (F-038).
- [ ] **F-027** Meter: spend from the transcripts, sub-agents included
  - covers: BUD-2
  - size: M
  - deps: F-005
  - engine: craft
  - Delivers: the Meter port: spend read from the transcripts of every session craftory started, sub-agents included, counted once per billed turn. Item sessions and system sessions are reported apart.
  - Evidence: tests on transcript fixtures taken from the toy runs: the total equals the sum counted by hand; a sub-agent's tokens are in it; a turn that appears twice is counted once.
- [ ] **F-028** Caps: stop at the cap, a `capped` item, a raise on the same run
  - covers: BUD-1, BUD-3, BUD-5
  - size: M
  - deps: F-019, F-020, F-026, F-027
  - engine: craft
  - Delivers: every item has a cap and every system session has a cap. Spend is checked on every poll; at a cap craftory stops the session at once and marks the item `capped`. A raised cap, once confirmed, continues the same run. craftory starts no session its caps do not see. A system session has nothing outward approved but what BUD-5 lists.
  - Evidence: tests against the stub: spend that passes the cap stops the session within one poll; a raised cap resumes the same session; a launch with no cap is refused.
  - Not here: the question to the owner, raise, skip or pause (F-038).
- [ ] **F-029** Estimates: recorded before an item starts
  - covers: BUD-4
  - size: S
  - deps: F-009, F-027
  - engine: craft
  - Delivers: before an item starts craftory records an estimate and a cap. The estimate is the median spend of the project's finished items of the same size; with none, a default per size from the settings. It is shown with the past error of estimates. A policy says when the owner must approve it first: always, above a threshold, never.
  - Evidence: tests: with three finished items of a size the estimate is their median; with none it is the default; the past error is shown; under `always` no item starts before the approval.
  - Not here: the approval asked by message (F-038).
- [ ] **F-030** `preflight`: each failure names its fix; an untrusted directory is refused
  - covers: PRJ-4, PRJ-5
  - size: M
  - deps: F-009, F-022
  - engine: craft
  - Delivers: `craftory preflight` checks the git remote and the VCS host login, the engine enabled for the project with its driver contract, the manifest's `backlog:` key, the Node version, and the approval of `push` and `propose`. It names the fix for each failure. A directory Claude Code does not trust is refused, with the command that trusts it.
  - Evidence: tests: one fixture per failure, each output holding its fix; a manifest with no `backlog:` key fails with the lines to add.
  - Not here: the CLI version and its capability checks (F-031); the channel check (F-034).
- [ ] **F-031** Capability checks and declared CLI versions
  - covers: SES-7
  - size: M
  - deps: F-005, F-030
  - engine: craft
  - Delivers: craftory declares the CLI versions it was tested on. Preflight runs the capability checks: background launch, the listing's fields, hook events in a background session, settings reaching the session and surviving a resume. A failed check refuses to start. An untested version warns.
  - Evidence: tests against the stub: one failing fixture per check, each refusing the start; an untested version warns and starts.
  - Not here: the check of the Remote Control flag (F-034).
- [ ] **F-032** M3 exit: live denials and a live cap
  - covers: SC5, SC6, SAF-2, SAF-4, BUD-3, ORD-5, SES-7
  - size: M
  - deps: F-024, F-025, F-028, F-029, F-031
  - engine: plain
  - Delivers: the live runs that end M3, on the toy repository.
  - Evidence: an unapproved push is denied live; a commit with an AI trailer is refused at push; a cap stops a session within one poll and no session is missing from the meter; a session cannot accept an item; `preflight` passes on the installed CLI; the unapproved push is still denied when the `env` block of the repository's settings sets a `NODE_OPTIONS` that loads a module that exits. The record lands by PR.

**Surface gate:** an unapproved push is denied live; a cap stops a session; a session cannot accept an item.

### M4 — Asks and messages over Remote Control

- [ ] **PB1** Probe: `--bg` with Remote Control on the current CLI
  - covers: ASK-3, ASK-5
  - size: S
  - deps: PB2
  - engine: plain
  - Delivers: a record of what Remote Control carries for a `--bg` session on the installed CLI.
  - Evidence: a question, a permission prompt and a sandbox request each reach the phone or are shown to be missing; the answer returns and is in a recorded event. The record lands by PR.
- [ ] **PB9** Probe: a long wait on a question under Remote Control
  - covers: ASK-3
  - size: S
  - deps: PB1
  - engine: plain
  - Delivers: a record of a question left unanswered for 20 h under Remote Control. It takes 20 h of wall clock: start it first.
  - Evidence: an answer after 20 h resumes the run. The record lands by PR.
- [ ] **PB11** Probe: a `--bg` session when an API key is exported in the shell
  - covers: ASK-3
  - size: S
  - deps: none
  - engine: plain
  - Delivers: a record of the login a `--bg` session uses when an API key is exported.
  - Evidence: which login the session uses, and how to keep it on the subscription. The record lands by PR.
- [ ] **PB13** Probe: a system session started with the owner's settings only
  - covers: ASK-6, ORD-5
  - size: S
  - deps: PB1
  - engine: plain
  - Delivers: a record of a session started with the owner's settings only (D9), in a repository whose settings hold a planted hook.
  - Evidence: its question reaches the phone and the answer is in a recorded event; the planted hook does not run in it. The record lands by PR.
- [ ] **F-033** Asks: five kinds, detected in time
  - covers: ASK-1, ASK-2, ASK-9, H7, H10
  - size: M
  - deps: PB1, F-015
  - engine: craft
  - Delivers: an ask is a question, a permission prompt, a sandbox request, an open dialog or a question in prose. The first four are detected within 10 s. A turn that ended with nothing running and no boundary pending is raised as an ask once that state has held for the prose delay (60 s by default). Each ask is journaled with its kind. craftory never answers one.
  - Evidence: tests replay the events PB1 and PB2 recorded: each kind is detected and journaled; a prose state shorter than the delay raises nothing; an ask stays pending until an event records the owner's answer.
  - Not here: the reminder a plain session gets first (M9).
- [ ] **F-034** Channel `remote-control`: on at launch, refused on an API key
  - covers: ASK-3, PRJ-4, SES-7
  - size: S
  - deps: PB1, PB11, F-030, F-031
  - engine: craft
  - Delivers: sessions start with Remote Control on. Preflight checks the Remote Control flag, and the channel as the settings a session will load set it up. It refuses this channel when a session would run on an API key. A channel with no route is a failure; its fix is the file and the lines to change.
  - Evidence: tests against the stub: a launch carries the Remote Control flag; a fixture with an exported API key fails preflight with the fix PB11 recorded.
- [ ] **F-035** craftory's own messages: a system session that asks
  - covers: ASK-6
  - size: M
  - deps: PB13, F-020, F-028, F-034
  - engine: craft
  - Delivers: a message of craftory is a system session that asks through the project's channel and loads the owner's settings only (D3, D9). A message that needs a decision offers at most four options. craftory reads the owner's choice from the recorded event of the question, never from what a session reports. It stores no Slack token and no push credential.
  - Evidence: tests against the stub: a message with five options is refused; the choice is read from the recorded event, and a different claim in the session's text is ignored; the message session loads no setting of the repository.
- [ ] **F-036** Routes, and the ask that has none
  - covers: ASK-5, ASK-10, H7
  - size: M
  - deps: F-033, F-035
  - engine: craft
  - Delivers: the route of each kind of ask on the `remote-control` channel, from the ASK-5 table. An ask is unrouted when its kind goes to the desk, when the channel is down, or when the settings the session loaded do not set the channel up. craftory then tells the owner: the item, the session, the kind of ask and its text, why no route carried it, the command that answers it at the desk, and the file and the lines that would route it or avoid it next time. It makes no such change itself. When its own messages do not pass, it tells by a notification on the machine (D10).
  - Evidence: tests: one case per cause of the ASK-10 table, each message holding the change to make; with the channel down the notification fires; the ask stays pending.
  - Not here: the `slack` column (M8); the status view half of the last resort (F-040).
- [ ] **F-037** Waits: the work timer, the owner's wait, the reminders
  - covers: ASK-7, ASK-8, H7
  - size: S
  - deps: PB9, F-033, F-035
  - engine: craft
  - Delivers: while an ask is pending the work timer is paused, and the owner's wait is recorded on its own. An ask unanswered after a delay is told again, once per window. The delay and the window are settings.
  - Evidence: tests with a fake clock: work time leaves the wait out; one reminder per window and none after the answer; a 20 h wait is handled as PB9 recorded it.
- [ ] **F-038** The owner's decisions by message: blocked, capped, estimate, widening orders
  - covers: SCH-5, SCH-4, BUD-3, BUD-4, ORD-5
  - size: M
  - deps: F-014, F-026, F-028, F-029, F-035
  - engine: craft
  - Delivers: `on-blocked` is `ask` or `next`: `ask` asks the owner retry, skip or pause; `next` goes on with the next item that does not depend on the blocked one; the default is `ask`. The clauses that waited for messages land: each change of project state is told through the channel, a capped item asks raise, skip or pause, an estimate is approved by message, and a widening order is confirmed by an answer to craftory's own question.
  - Evidence: tests against the stub: under `next` a blocked item does not stop an independent one; each decision is read from its recorded event and applied once; a change of state is told once.
- [ ] **F-039** Proposals: recorded after each item, put to the owner as one batch
  - covers: BKL-5
  - size: S
  - deps: F-010, F-035
  - engine: craft
  - Delivers: after each item craftory records the ids that appeared and the ids ticked. Proposed items are put to the owner as one batch, when no open item is left. The build of open items does not wait for it.
  - Evidence: tests: an id that appears during an item is proposed and is not built; while an open item is left no batch is sent; the batch is sent once and the owner's choice fills the ledger.
- [ ] **F-040** `status`: the status view
  - covers: OBS-1, ASK-10
  - size: M
  - deps: F-028, F-036, F-037
  - engine: craft
  - Delivers: `craftory status` shows the project state, the item, the session, the engine phase when the engine has a run record, the session state and the time in that state, spend against cap, the pending asks with their age and their route or the lack of one, the blocked, capped and awaiting-merge items with their reason, and the counts of done, open, skipped and proposed items.
  - Evidence: tests: the view built from a journal matches that journal; an unrouted ask shows as unrouted, with its reason.
- [ ] **F-041** M4 exit: answered from the phone
  - covers: SC4, ASK-3, ASK-6, ASK-10
  - size: M
  - deps: F-038, F-039, F-040
  - engine: plain
  - Delivers: the live runs that end M4, on the toy repository, with the phone.
  - Evidence: a question and a craftory message are answered from the phone and the build goes on; the question reached the phone in 60 s or less; an ask with no route is told with the change that routes it. The record lands by PR.
- [ ] **F-042** Gate: I1 to I8 shown on the toy repository
  - covers: I1, I2, I3, I4, I5, I6, I7, I8
  - size: M
  - deps: F-021, F-032, F-041
  - engine: plain
  - Delivers: the gate record: for each invariant, the test or the live run that shows it holds on the toy repository. I4 is shown on the approvals of SAF-1 (owner's ruling, 2026-12-20); the limit SAF-7 states is cited, not tested away.
  - Evidence: the record lands by PR and leaves no invariant without its proof. The first real project starts after it: craftory itself (D6). M5 is sliced then.

**Surface gate:** a question and a craftory message are answered from the phone and the build goes on; an ask with no route is told with the change that routes it. Then the gate: I1 to I8 are shown to hold on the toy repository.

## Parked

### Condition-gated — milestones after the gate

Each line is one milestone, not an item. It is sliced into items when it is reached, and not
before: its slicing depends on probes that have not run.

- [ ] **M5** Cuts: CUT-2 to CUT-7, H3, H8, H14; probes PB8 and PB10, and PB5 as its exit (unblocked when: F-042 is done; slice it first)
- [ ] **M6** Resilience: SUP-2 to SUP-6; probes PB4 and PB6 (unblocked when: M5 is done; slice it first)
- [ ] **M7** Orders and digest: ORD-1 to ORD-3, OBS-3, OBS-4 (unblocked when: M6 is done; slice it first)
- [ ] **M8** Slack channel: ASK-4 (unblocked when: M7 is done; slice it first)
- [ ] **M9** Plain engine: HND-3 (unblocked when: M8 is done; slice it first)
- [ ] **M10** Lifecycle: LIF-1 to LIF-4 (unblocked when: M9 is done; slice it first)
- [ ] **M11** Measured cuts: CUT-8 (unblocked when: M10 is done; slice it first)
- [ ] **M12** Acceptance: SC1, SC8, SC10, SC11, NF-1 to NF-8, NF-11, I1 to I8 (unblocked when: M11 is done; slice it first)

### Closed

- None.

## Trace — M1 to M4, id to items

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
| BKL-2 | M2 | F-009 |
| BKL-3 | M2 | F-009, F-021 |
| BKL-4 | M2 | F-010 |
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
| SCH-2 | M2 | F-011 |
| SCH-3 | M2 | F-011 |
| SCH-4 | M2 | F-014, F-038 |
| SES-3 | M2 | PB2, F-015 |
| SES-4 | M2 | F-015 |
| SES-5 | M2 | PB3, F-016 |
| SES-6 | M2 | F-016 |
| SUP-1 | M2 | F-018 |
| BUD-1 | M3 | F-028 |
| BUD-2 | M3 | F-027 |
| BUD-3 | M3 | F-028, F-032, F-038 |
| BUD-4 | M3 | F-029, F-038 |
| BUD-5 | M3 | F-028 |
| ORD-5 | M3 | F-023, F-026, F-032, PB13, F-038 |
| PRJ-4 | M3 | F-030, F-034 |
| PRJ-5 | M3 | F-030 |
| SAF-1 | M3 | F-022 |
| SAF-2 | M3 | PB14, F-022, F-023, F-032 |
| SAF-3 | M3 | PB3, F-025 |
| SAF-4 | M3 | F-024, F-032 |
| SAF-5 | M3 | F-025 |
| SAF-6 | M3 | F-025 |
| SES-7 | M3 | F-031, F-032, F-034 |
| ASK-1 | M4 | F-033 |
| ASK-2 | M4 | F-033 |
| ASK-3 | M4 | PB1, PB9, PB11, F-034, F-041 |
| ASK-5 | M4 | PB1, F-036 |
| ASK-6 | M4 | PB2, PB13, F-035, F-041 |
| ASK-7 | M4 | F-037 |
| ASK-8 | M4 | F-037 |
| ASK-9 | M4 | F-033 |
| ASK-10 | M4 | F-036, F-040, F-041 |
| BKL-5 | M4 | F-039 |
| H7 | M4 | F-033, F-036, F-037 |
| H10 | M4 | F-033 |
| OBS-1 | M4 | F-040 |
| SCH-5 | M4 | F-038 |

Ids outside the Covers column of M1 to M4 that an item also shows:

| Id | PRD place | Items |
|---|---|---|
| I1 | invariant, §9, the gate | F-042 |
| I2 | invariant, §9, the gate | F-042 |
| I3 | invariant, §9, the gate | F-042 |
| I4 | invariant, §9, the gate | F-042 |
| I5 | invariant, §9, the gate | F-042 |
| I6 | invariant, §9, the gate | F-042 |
| I7 | invariant, §9, the gate | F-042 |
| I8 | invariant, §9, the gate | F-042 |
| SC4 | success criterion, §14 | F-041 |
| SC5 | success criterion, §14 | F-032 |
| SC6 | success criterion, §14 | F-032 |

Gaps: none. Every id in the Covers column of M1 to M4 is covered by at least one item.

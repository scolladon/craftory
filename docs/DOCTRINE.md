# Doctrine

Principles distilled from the owner's rulings. The decisions phase cites an entry as
`DOCTRINE(D-<n>)` when it adopts a recommendation the entry covers.

## D-1 — Make it work first; a case that has not happened waits
- **Trigger:** A design, a plan or a review proposes handling, an abstraction or a setting for a case that has not been observed.
- **Rule:** Build the smallest code that makes the item's evidence pass. Leave the case out and fix it when it happens.
- **Evidence:** R-001, R-048, R-113, R-153, R-279, R-320, R-322, R-329, R-363
- **Counter-cases:** R-013 — a field of a format persisted on disk that the evidence already names is added now, because lines written without it cannot be fixed later; R-041 — a path put in a shell command is quoted now, because an unquoted one can fail silently and write outside the home; R-149 — the state directory is written on the launch event, because a run whose launch line lacks it can never be adopted, nor have its missed status read; R-120 — the state of the project, with what start waits for, is printed now, because without it a wait looks like a build and nobody merges the PR; R-262 — start checks the CLI now, because a session on a CLI that lost its hooks has no guard and no cap, and nothing says so; R-277 — the look is made twice as often now, because the computed worst case is over a limit that the requirements state; R-330 — the approvals of a join are those of the first launch of its run, because the brief of the join asks for the same policy flags

## D-2 — A command returns nothing; a query answers
- **Trigger:** A design, a plan or a review proposes a function that changes state and also returns a value it derives.
- **Rule:** Split it. The command returns void; a query returns the value. Both stay in the concept's file.
- **Evidence:** R-025
- **Counter-cases:** R-007 — a command that makes a thing returns its handle (createStateDir returns the path mkdtemp chose), since the caller cannot learn it otherwise

## D-3 — A value reaches a process as an argument, not through the environment
- **Trigger:** A design, a plan or a review proposes that craftory's code read a path or a setting from an environment variable.
- **Rule:** The caller passes it as an argument. The settings env carries only a value another program must read there.
- **Evidence:** R-032
- **Counter-cases:** R-306 — the run's state directory and the emptied API key go through the settings env, since the engine and Claude Code can read them nowhere else

## D-4 — A process entry holds no logic
- **Trigger:** A design, a plan or a review proposes a file that runs as a process: a hook, a bin, a script.
- **Rule:** The entry reads its inputs and calls one function of src. The logic lives in src, where coverage and mutation see it.
- **Evidence:** R-031, R-033
- **Counter-cases:** R-047 — the stub claude is a test double, not an entry of craftory: its branches stay under test, type-checked and linted, and the tests that use it assert what it decides

## D-5 — The line that closes a run says craftory stopped it
- **Trigger:** A design, a plan or a review proposes a way to know whether craftory stopped a session itself.
- **Rule:** Read it from the journal: a run closed by a status or a blocked event was stopped by craftory, an open run was not. The stop event records the cause; it does not decide.
- **Evidence:** R-129, R-135
- **Counter-cases:** none

## D-6 — A silent row is printed when it changes
- **Trigger:** A design, a plan or a review proposes what start shows while no status is there.
- **Rule:** Print one line when the row changes, and nothing while it stays. A line that also spends money or needs the owner is always printed.
- **Evidence:** R-130, R-139
- **Counter-cases:** none

## D-7 — A run that ended has its session stopped, each time its end is done
- **Trigger:** A design, a plan or a review proposes a condition on stopping the session of a run that ended.
- **Rule:** Stop it always. A second stop of a stopped session succeeds and changes nothing, so no check comes before it. On a crashed session it was not measured.
- **Evidence:** R-127, R-146
- **Counter-cases:** none

## D-8 — An item whose end was cut is not built again
- **Trigger:** A design, a plan or a review proposes when a start that names an item builds it, after a kill.
- **Rule:** The end of a run goes from its status to the merge of its pull request. If a part of it was left to do at the start, that start finishes it and does not build the item again.
- **Evidence:** R-156, R-157
- **Counter-cases:** none

## D-9 — A failed cleanup stops only the item that waits for it
- **Trigger:** A design, a plan or a review proposes what follows a cleanup session that did not finish, whatever stopped it.
- **Rule:** Tell it, and never launch it again without an order. After a merge the item stays done and the loop goes on. After a discard the item is blocked, since its new run needs the names.
- **Evidence:** R-168, R-239
- **Counter-cases:** none

## D-10 — The first init of a path asks for no yes
- **Trigger:** A design, a plan or a review proposes that the first init of a path ask for the owner's yes for a setting given by a flag.
- **Rule:** The first init of a path registers what its flags hold and asks for no yes, since no record exists yet that the order could widen. The yes guards a change of a project that is already registered.
- **Evidence:** R-340 (tested)
- **Counter-cases:** none

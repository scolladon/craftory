---
backlog:
  source: file
  ref: BACKLOG.md
phases:
  validation:
    harness:
      techniques:
        - id: mutation
          probe: "test -f stryker.config.json && npx --no-install stryker --version"
          run: "npm run mutation -- --incremental --concurrency 4"
          mode: triage
          run-style: background
          scope: per-hunk
          commit-prefix: test
---

# craftory — craft manifest

Declares the backlog. A craft run then reads an id such as `F-001` as a backlog entry, ticks
its line in the PR and, when it is driven, elects the next entry (PRD E23, BKL-1).

## Mutation testing

The validation phase runs it locally, on the changed lines only. CI runs it only on a pull
request that has the `mutation` label, for a contribution from outside.

- Add one `--mutate "<file>:<start>-<end>,<file>:<start>-<end>"` to `run`: one range for each
  changed hunk of `src`. A second `--mutate` flag drops the first. No changed line in `src`: no run.
- Never put `src/processes.ts` in the ranges, and never run `npm run mutation` without
  `--mutate`. A mutant of `processesOf` matches every process of the user, and one guard of the
  tests is then all that stops the signals. When that file changes, say in the PR that it was not
  mutated, and ask the owner whether to put the label.
- `--incremental` keeps the results in `reports/`. A second run in the same worktree then tests
  only what changed since the first.
- The score of a few lines says little: triage each survivor. Kill it with a test, or prove that
  it changes nothing.

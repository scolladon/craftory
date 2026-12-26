---
subjects:
  - src/shell-text.ts
  - src/guard.ts
phases: [implementation, review, validation]
kind: trap
trigger: code reads a language it does not own, as the guard reads shell
evidence:
  - src/shell-text.ts:169
  - test/guard.test.ts:225
  - test/guard.test.ts:132
  - test/guard.test.ts:80
source: { run: guard-deny-unapproved, phase: review, date: 2026-12-25 }
status: active
supersedes: []
last-verified: 2026-12-26
---
# 004 — Check a reader against the real parser

## Context

The guard looks for `git push` in a shell command. The first version was one regular expression. It gave the right verdict
on 5,254 real commands, and a push in nested quotes still passed. The reader that replaced it passed 3.5 million
generated commands, and let a push through after `diff <(a) <(b) &&`, which the regular expression had denied: the
generator never made a `<( )`. A later run found one more: `true &<log git push` hid the push, because the reader took `&<` for
one redirection. No past command holds that form.

## Lesson

Tests written by hand and commands from past sessions hold only the forms someone thought of. So does a generator.
A fix in a reader breaks forms that worked before.

## How to apply

- Generate commands at random and take the verdict of a real parser as the truth (tree-sitter-bash, or `bash` with a stub `git`).
- List the constructs of the language first, and check that the generator makes each one.
- Before a fix is committed, compare the verdicts of the old and the new version on the same inputs, and read each difference.
- Replay the commands of past sessions: they show the false denials.
- Run the search once on a reader broken on purpose. If it finds nothing there, it proves nothing.

## Evidence

- `readSubstitution` in `src/shell-text.ts` reads `<( )` as one word of its command.
- `test/guard.test.ts`: the case `diff <(a) <(b) && git push` fails without it.
- `WRAPPERS` in `test/guard.test.ts` puts each spelling of a push in a substitution, in a text and in a `-c`.
- `REDIRECTION` in `src/shell-text.ts`: `&` belongs to `>` only. `test/guard.test.ts`: the case `true &<log git push` fails without it.

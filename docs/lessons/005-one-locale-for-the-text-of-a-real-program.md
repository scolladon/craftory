---
subjects:
  - test/preflight.test.ts
phases: [implementation, review]
kind: trap
trigger: a test runs the real git, or another real program, and compares the text it prints
evidence:
  - test/preflight.test.ts:83
  - test/preflight.test.ts:490
  - test/preflight.test.ts:539
source: { run: preflight-names-each-fix, phase: review, date: 2026-12-27 }
status: active
supersedes: []
last-verified: 2026-12-27
---
# 005 — Give one locale to a real program whose text is compared

## Context

`preflight` shows the text of `git`, and its tests run the real `git`. Two of them compared that text in English. They passed
here and in the full gate, and failed with a French locale: `git` translates its messages. The second cycle of the review found it.

## Lesson

The text of a real program depends on the locale of the machine. A green gate on one machine does not show it.

## How to apply

- Before each test that compares such a text, set the locale: `vi.stubEnv('LC_ALL', 'C')`.
- Prove it once: run the file with `LC_ALL=fr_FR.UTF-8 LANGUAGE=fr`.
- In `src`, do not match that text: read the exit code, and show the text to the owner.

## Evidence

- `test/preflight.test.ts`: the cases that hold `No such remote` and `not a git repository` fail under a French locale
  without the line that sets `LC_ALL`.

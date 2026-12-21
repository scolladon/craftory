# Rulings

What is settled, what was refused, for which paths. One line per ruling, append-only.

- R-001 [] Minimalist code, MVP first: build what makes the item work; a case that has not happened is fixed when it happens. Refused: Handling a case before it is observed · Abstractions and settings for a later need.
- R-002 [src/**] Keep src flat, one file per concept; a port appears only when a test must swap a dependency it cannot run, a folder only when a group of files needs one. Refused: Hexagonal core, ports and adapters before a test needs a seam · A folder per PRD area.
- R-003 [src/**] Fields stay plain strings until a caller can confuse two values. Refused: Branded types for url, phase, run id and paths.
- R-004 [src/status.ts] The status parser returns a union of finished, blocked, yielded, unknown and malformed, and never throws. Refused: Throwing on a malformed line · A malformed reason code. Adopted: DOCTRINE(D-1).
- R-005 [src/status.ts] The status reader accepts any non-empty reason as written. Refused: Treating a reason craft would not write as malformed · Re-sanitising the reason. Adopted: DOCTRINE(D-1).
- R-006 [src/status.ts] A status file is exactly one line ending in one newline, else malformed. Refused: Accepting a missing final newline · Reading the first line and ignoring the rest. Adopted: DOCTRINE(D-1).
- R-007 [src/state-dir.ts] A run state directory is made by mkdtemp under a parent the caller gives, named run-XXXXXX. Refused: A directory named after the run id · A caller-supplied name. Adopted: DOCTRINE(D-1).
- R-008 [src/state-dir.ts] An existing status is reported by a boolean query that uses lstat, so a symlink counts. Refused: Reading and parsing the status · existsSync, which follows symlinks. Adopted: no trade-off.
- R-009 [src/state-dir.ts] State directory fs calls are sync until event-loop blocking is seen. Refused: fs/promises with a try/catch on ENOENT. Adopted: DOCTRINE(D-1).
- R-010 [src/journal.ts] craftory's state is the ordered list of journal events; the reader returns it and no fold exists until an item derives a value from it. Refused: A pure rebuildState fold that returns its input · A reducer shared by writer and reader.
- R-011 [src/journal.ts] The journal is JSON lines: one JSON object per event, ending in one newline, only ever appended. Refused: One JSON array rewritten per event · Tab-separated text lines. Adopted: no trade-off.
- R-012 [src/journal.ts] The journal stamps each event with new Date().toISOString(); tests pin time with fake timers. Refused: The caller passes the instant · An injected clock. Adopted: DOCTRINE(D-1).
- R-013 [src/journal.ts] Each journal event carries a kind discriminant from the first event on; a launch is kind launch. Refused: No discriminant until a second event exists.
- R-014 [src/journal.ts] A launch event holds flags as the argv tokens launched and approvals as a map from action to verdict, values plain strings. Refused: Approvals as action=verdict strings · Reading flags and approvals off the prompt. Adopted: no trade-off.
- R-015 [src/journal.ts] The caller gives the journal file path. Refused: A directory joined with a fixed file name · A module constant or an env variable. Adopted: DOCTRINE(D-1).
- R-016 [src/journal.ts] A journal line read back is typed as a journal event with no runtime check; that JSON.parse annotation is the one accepted any boundary, since craftory alone writes the journal. Refused: A runtime shape guard that throws on a mismatch.
- R-017 [src/home.ts, src/registry.ts, src/init.ts] Every home function takes the home path from its caller; no default location exists until a CLI computes one, and tests pass a mkdtemp path. Refused: A homePath() that reads CRAFTORY_HOME with a default under the user home · An XDG state directory. Adopted: DOCTRINE(D-1).
- R-018 [src/home.ts] A home is inside a git work tree when the home path or one of its lexical ancestors holds a .git entry, seen by lstat. Refused: git rev-parse --is-inside-work-tree run from the nearest existing ancestor · Both checks. Adopted: DOCTRINE(D-1).
- R-019 [src/registry.ts] The registry is the file projects.json in the home: one JSON object keyed by project name, rewritten whole on each registration; registering is not a journal event. Refused: One file per project · A register journal event, with the projects read from the journal.
- R-020 [src/home.ts, src/journal.ts] The home holds one journal for all projects, in a file named journal at its root; the first appender creates it. Refused: One journal per project · Leaving the location to the first appender.

---
backlog:
  source: file
  ref: BACKLOG.md
---

# craftory — craft manifest

Declares the backlog. A craft run then reads an id such as `F-001` as a backlog entry, ticks
its line in the PR and, when it is driven, elects the next entry (PRD E23, BKL-1).

# Doctrine

Principles distilled from the owner's rulings. The decisions phase cites an entry as
`DOCTRINE(D-<n>)` when it adopts a recommendation the entry covers.

## D-1 — Make it work first; a case that has not happened waits
- **Trigger:** A design, a plan or a review proposes handling, an abstraction or a setting for a case that has not been observed.
- **Rule:** Build the smallest code that makes the item's evidence pass. Leave the case out and fix it when it happens.
- **Evidence:** R-001
- **Counter-cases:** R-013 — a field of a format persisted on disk that the evidence already names is added now, because lines written without it cannot be fixed later

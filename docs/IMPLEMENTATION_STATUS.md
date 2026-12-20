# Implementation status

## Implemented and tested (native Node.js ESM)
- Independent replica records with local value, clocks, histories and queue indexes.
- Validated deterministic event transitions: writes, delivery, drop, duplicate, partitions, heal, crash, restart and virtual clock.
- Canonical state serialization and SHA-256 hashing.
- Deterministic schedule replay.
- BFS and DFS with state deduplication, depth and state budgets, paths and counters.
- Three replica booking demonstration explores concurrent disconnected acceptance and checks at most one confirmed booking.
- Nine built-in Node test cases cover the above engine behaviors.

## Verified runtime / constraints
- Uses Node.js native modules and `node --test`; no dependencies needed.
- Registry installation remains unavailable (`ENOTFOUND`). TypeScript/React/Vite migration is pending registry access.
- No Partial Order Reduction, minimizer, persistence or frontend is implemented.

## Next
- Improve network delivery eligibility/latency scheduling, booking operation semantics and failure reports; then implement counterexample minimization and CLI replay/export.

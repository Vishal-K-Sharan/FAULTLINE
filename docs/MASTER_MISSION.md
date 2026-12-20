# FAULTLINE Master Mission

FAULTLINE is a local deterministic adversarial testing laboratory for distributed software. The product mission is to model multiple independent replicas, virtual time, unreliable directed networks, partitions, crashes and recovery; explore bounded schedules with BFS/DFS and state deduplication; check safety, consistency and bounded liveness properties; preserve/minimize/replay counterexamples; and expose actual engine results through a CLI and later a React/TypeScript/Vite/React Flow workbench.

Engineering requirements: correctness and reproducibility first; no fabricated output; no false claims about consensus, Partial Order Reduction, exhaustive correctness or external adapters; bounded resource usage; native Node.js fallback while registries are unavailable; preserve Git history; test and commit verified milestones; document actual completed and incomplete behavior. Long-term scope includes genuine Yjs/Automerge adapters, strict TypeScript migration, benchmarks, Windows setup documentation, CI, and release readiness.

Current focus is reliable messaging: network-routed acknowledgements, retry/backoff races, idempotency, crash-aware queues and recovery, fully integrated explorer transitions and CLI scenarios. See IMPLEMENTATION_STATUS.md and CONTINUATION.md for actual status.

# FAULTLINE

FAULTLINE is a local distributed-systems testing laboratory. It helps engineers explore how independently owned replica state behaves under different event schedules, network delays, partitions, message failures, retries, crashes, and recovery. Its booking example shows how two disconnected clients can confirm an exclusive reservation and violate an application safety invariant.

## Implemented capabilities

- Independent replica state and deterministic event replay.
- Virtual network links with latency, loss, partitions, message delivery and reordering.
- Replica-local reliable messaging state, acknowledgements, retry deadlines, deduplication, crash queues, and explicit recovery transitions.
- Bounded BFS and DFS exploration with canonical state fingerprints and duplicate-state elimination.
- Booking safety invariant checking and counterexample minimization.
- Native Node.js CLI demonstrations and an engine-backed browser workbench.
- Workbench run history, replay controls, and JSON/Markdown evidence downloads for the selected run.

Exploration and reliability behavior are bounded simulation results. FAULTLINE does not prove correctness outside the schedules and limits it checked.

## Architecture

The project uses native Node.js ES modules. `packages/engine` contains state, network, reliability, exploration, replay, and investigation code. `packages/examples` contains the booking model. `apps/cli` runs demonstrations. `apps/web` serves a dependency-free HTML/CSS/JavaScript workbench and JSON HTTP API. The workbench calls the existing engine and retains recent runs in memory for that server process.

## Windows 11 setup

Install Node.js 24 LTS or another supported recent Node.js release. No npm packages are required for the native implementation. Open PowerShell and run:

```powershell
Set-Location Z:\projects\FAULTLINE
node --version
```

The project uses native Node.js modules and does not require `npm install`.

## Tests

Run the complete built-in test suite:

```powershell
Set-Location Z:\projects\FAULTLINE
node --test
```

## CLI demonstrations

Run the booking invariant exploration, counterexample minimization, deterministic replay, and corrected strategy:

```powershell
node apps/cli/src/main.js
```

Run the reliability scenarios:

```powershell
node apps/cli/src/reliability.js
```

## Start the workbench

From the project root:

```powershell
node apps/web/server.js
```

Open [http://127.0.0.1:4173](http://127.0.0.1:4173). Set a different local port with `$env:PORT = '4174'` before starting the server.

## Use the booking scenarios

1. Select **Run defective**. The engine explores the offline booking execution and should report the real violation of `confirmed_bookings(equipment, timeslot) <= 1`.
2. Open **Failure investigation** to inspect invariant evidence, involved replicas, and the original schedule.
3. Use **Replay original** or **Replay minimized** in the Replay laboratory. Step, scrub, reset, and play the schedule while the replica state is recomputed by the replay engine.
4. Use **Download JSON** or **Download Markdown** to save evidence for the currently selected run. The export includes only data recorded or derived from that run. For a corrected run it states that no counterexample was found in the checked execution; it does not claim exhaustive proof.
5. Select **Run corrected** to run the server-authoritative policy. Disconnected clients may accept provisionally, but confirmation waits for the coordinator, so confirmation availability is reduced while disconnected.
6. Load an earlier run from **Recent executions**. The selected run determines the displayed evidence and export content.

## Current limitations

- State-space exploration is bounded by configured depth/state budgets and is not exhaustive proof.
- Workbench run history is held in memory and is cleared when the server process stops.
- Live partition injection and exploration cancellation are unavailable. The defective scenario records its partition and recovery events as part of the actual schedule.
- The workbench is native HTML, CSS, JavaScript, and Node.js HTTP; it does not use React, Vite, or React Flow.
- The simulator is not a production distributed transport and does not establish exactly-once delivery. At-most-once processing depends on deduplication state; retry behavior models at-least-once attempts, and idempotent application effects remain a separate property.
- Recovery and conflict handling model explicit policies, not consensus or general replica reconciliation.
- There are no genuine Yjs or Automerge adapters, TypeScript migration, or persistent run database in this implementation.

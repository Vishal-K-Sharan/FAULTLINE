# Implementation status

## Workbench V1 evidence exports and completion pass
- Added visible Download JSON and Download Markdown controls bound to the currently selected in-memory execution. Loads from recent history update the selected ID before export.
- Added validated `/api/results/:id/export?format=json|markdown` routes with attachment content types and safe run-derived filenames. Unknown IDs return 404; unsupported formats return 400.
- Evidence is assembled from recorded engine run data: run ID/timestamp/mode, invariant/verdict, exploration statistics, original schedule, minimized schedule and minimization data when present, final-state fingerprint, and failure ID/invariant/affected replicas/first observed event/fingerprints/facts/inference when present. Corrected runs explicitly state that no counterexample was found in the checked execution.
- Added HTTP integration coverage for both export formats and both defective and corrected runs, plus invalid formats/run IDs and UI control wiring.
- Replaced the malformed README with Windows PowerShell setup, test, CLI, workbench, usage, architecture, and limitations instructions. Documented the native Node.js stack accurately.
- Verification: `node --test` 56 passed; `node --check apps/web/server.js` and `node --check apps/web/public/app.js` passed; both booking and reliability CLI demonstrations completed. CLI-generated tracked booking reports were restored, leaving no random generated report changes.
- Browser smoke-test limitation: the existing Brave browser could not reach `127.0.0.1:4173` (ERR_CONNECTION_TIMED_OUT) although in-process HTTP integration tests pass. Browser-side download interaction remains unverified in this environment.

## Reliability follow-up correctness fixes
- Recovery action enumeration inspects receiver dedup metadata and emits `reject-conflicts` only when no conflict exists; conflicting peers produce explicit `prefer-peer` and `prefer-target` alternatives. Explorer-generated recovery schedules therefore do not throw on the default rejecting policy.
- Processing a durable inbox packet removes its ID from active and durable inbox lists. A crash/restart after processing does not restore stale queue entries.
- DATA packet `lifecycle` is updated alongside `outcome` during arrival, unavailable durable/volatile queueing, rejection, durable restoration and processing.
- Regression tests exercise conflict handling through `explore()` actions, inbox cleanup across a subsequent crash/restart, and lifecycle/outcome agreement.
- Verification: `node --test` 54 passed; both CLIs and syntax checks passed.

## Per-replica reliability architecture (current feature branch)
- Removed the global `state.reliable.messages/attempts/acks/processed/outstanding` registry. Reliable packets are in the existing network packet collection `state.messages`; protocol state is owned by each `state.replicas[id].protocol`.
- Sender ownership: `protocol.outbound` stores logical records, retry count/backoff, deadlines, acknowledgement state, attempt IDs, and the sender's durable outbound copy. Timeout and retry transitions resolve the record only from the named sender replica.
- Receiver ownership: `protocol.inbox`, `processed`, `processingHistory`, `pendingAcks`, and matching durable copies. DATA arrival adds a receiver-local inbox entry. Processing consumes that entry, applies a configured effect, writes a receiver-owned dedup witness, and creates an ACK network packet.
- Packets carry the fields needed by the receiver after transit. Receiver processing does not inspect sender-local retry/ack state. ACK arrival only updates the addressed sender's local outbound record; ACK packets cannot enter the application-processing transition.
- DATA/ACK packets use unique sender-scoped logical keys and attempt IDs. ACKs use the actual directed reverse link with configured latency/loss. Partitioned or disabled directed pairs lose newly transmitted packets; retries still follow virtual deadlines and use the current topology.
- Crash/restart restores durable outbound state, inbox entries, processing records and pending ACK metadata, and the durable application snapshot. Volatile metadata is discarded. A DATA packet arriving while a destination is crashed follows its configured `unavailablePolicy` (`durable`, `volatile`, or drop); volatile queued packets are marked lost on the subsequent crash/restart boundary. ACK packets arriving while the sender is down queue durably by default and are consumed after restart.
- Reliability state is included in canonical state fingerprints. BFS/DFS use explicit local timeout, retry, arrival, process, ACK and recovery-sync transitions. Recovery sync is opt-in as a transition; current policies are `reject-conflicts`, `prefer-peer`, and `prefer-target` for receiver dedup records.
- Semantics: retries provide at-least-once delivery attempts; receiver dedup can provide at-most-once processing while its record persists; durable application effects plus durable dedup are written together in this model; idempotent application behavior is separate. This is not a claim of exactly-once delivery.
- Regression coverage includes the ten requested crash/retry/duplicate/recovery/partition/multi-sender scenarios, ACK and time-boundary behavior, canonical hashing, replay, BFS/DFS, retry exhaustion and disabled dedup producing a real explored duplicate effect. `node --test`: 53 passed. `node --check` and both booking/reliability CLIs are run for this milestone.
- Limits: this is a deterministic bounded simulator, not a production transport. Recovery synchronization currently merges receiver dedup witnesses only; it does not replicate peer sender retry state or guarantee consensus over conflicting application snapshots. Reliable packet records remain globally visible to the simulator for exploration, but replicas do not query that collection to decide protocol transitions.

## Implemented and verified
- Native Node.js ESM engine: validated deterministic events, isolated replica records, virtual clock, queued messages, delivery/drop/duplication, partitions/heal, crash/restart.
- Canonical state serialization and SHA-256 fingerprints; BFS/DFS exploration with deduplication, bounded depth/state counts, and paths.
- Counterexample delta debugging, candidate replay budgets, target property preservation, JSON load/export and Markdown reports. Minimization reports do not claim global minimality.
- Booking states LOCAL_ACCEPTED, PENDING, CONFIRMED and REJECTED. Defective offline path demonstrates two local confirmations for the same equipment/time slot. Corrected server-authoritative policy leaves offline requests pending, then confirms the first processed eligible request and rejects conflicting requests.
- CLI runs exploration, displays original/minimized traces, replays the reduced failure, writes reports, and runs corrected policy.
- 18 built-in Node tests pass, including booking and end-to-end report round trip.

## Trade-off
Server authority preserves exclusive booking consistency but sacrifices confirmation availability while disconnected. Provisional local acceptance is not a reservation guarantee.

## Incomplete / limitations
- Engine message delivery remains an explicit event; `at` timestamps are recorded but not enforced by scheduler eligibility.
- Coordinator ordering is deterministic input order; no consensus/failover protocol is modeled.
- No Partial Order Reduction, generic invariant DSL, persistent run database, adapters, TypeScript/React/Vite UI, or cancellation/time budget.
- Registry DNS failure prevented dependency installation; current scripts use native Node.js only.

## Verification
- `node --test`: 18 passed, 0 failed.
- `node apps/cli/src/main.js`: executed; reports generated under reports/.

## Advanced virtual network (partial, tested)
- Network configuration now records seeded deterministic latency bounds; message timestamps are assigned using virtual time and seeded state.
- Delivery is rejected until the message timestamp is eligible. Ties retain message IDs/queue order; explicit message-index deliveries allow alternate eligible order exploration.
- Tests cover minimum latency, virtual clock boundaries, reproducible simultaneous arrivals and explorer delivery order. Full randomized loss policy and connectivity topology remain incomplete; loss currently uses explicit drop events, and partitions are pairwise blocks.
- Latest verification: node --test 21 passed; node apps/cli/src/main.js executed.

## Directed virtual network update
- Network links are directed and configurable with enabled state, latency bounds and loss probability; default topology is fully connected.
- Seeded per-send draws select integer latency and loss; network loss/unreachable outcomes are recorded in state history. Link settings and PRNG state participate in canonical hashes.
- setLink supports link disable/recovery and per-link configuration. Existing explicit drop/duplicate and pairwise partitions remain.
- 
ode --test: 23 passed, 0 failed. Full CLI booking demonstration executed.
- Remaining for full Milestone A: scheduler does not yet enumerate time-advance transitions automatically; crash-time network arrival is not separated from application processing; no explicit arrival/retry/ack protocol; pairwise partitions are retained rather than arbitrary groups.

## Network scheduler and lifecycle increment (partial)
- Added enabledNetworkActions: when no due message exists it jumps virtual time to the nearest delivery deadline; then it exposes separate arrive and process transitions.
- Messages transition IN_TRANSIT -> QUEUED_FOR_PROCESSING -> removed on processing. Existing deliver remains as compatibility shorthand.
- Added generic multi-group directed partition helper and tested five-replica 2/3 grouping plus link recovery.
- 25 Node tests pass; booking CLI runs.
- Not complete: no acknowledgement/retry protocol; crash policies/volatile queues and lifecycle hashing need further work; action enumeration must be used by scenarios/explorer callers explicitly; scheduler doesn't yet produce local operations concurrently with timers.

## Explorer network integration
- BFS/DFS now automatically combine scenario local transitions with network deadline, arrival and application-processing transitions from enabledNetworkActions.
- Bounded integration test confirms explored counterexample path includes both arrival and processing after virtual time advancement.
- Latest run: node --test 26 tests passed; booking CLI executed.
- Acknowledgements, retry protocol, per-message attempt history, crashed-destination queue policies and recovery synchronization are still not implemented.

## State fingerprint correction
- Explorer integration exposed that canonicalState omitted message lifecycle metadata, causing arrival transitions to deduplicate against in-transit states. Canonical message serialization now includes the complete message record, and the explorer regression test exercises the full deadline/arrival/process sequence.
- 
ode --test: 26 passed, 0 failed. Existing regenerated report changes were only random report IDs; copies preserved at Z:\projects\booking-report-regenerated.* and tracked reports restored before tests.

## Reliability foundation (in progress)
- Added a native deterministic reliability layer with stable logical message IDs, distinct attempt records, virtual acknowledgement deadlines, retry exhaustion/backoff state, and receiver duplicate suppression keyed by message or idempotency key.
- Explorer now enumerates reliability timeouts, arrivals and processing when reliable state is present. Relevant state is included in canonical fingerprints.
- Regression coverage currently verifies processing and attempt identity basics. This is not a complete ACK protocol: ACK attempts/arrival, retry timing correctness, loss injection, crash queue policies, and recovery remain incomplete and must not be claimed.
- node --test: 27 passed.

## Acknowledgement transport increment (in progress)
- Added separate acknowledgement records with their own virtual arrival time and status. Successful processing creates an acknowledgement; acknowledgement arrival marks the original logical message acknowledged and removes it from outstanding state.
- Lost acknowledgements leave the logical message outstanding; timeout retries append a new attempt while preserving the logical message ID. Receiver message-ID deduplication prevents duplicate effects when configured.
- Tests cover successful ack delivery and lost-ack retry. node --test: 29 passed; CLI booking demonstration executed.
- At that historical checkpoint, ACK delivery did not yet use configured network links; later reliable-network integration superseded the explicit `ackLatency` field with reverse-link latency.

## Reliable network integration increment
- Reliable DATA and ACK attempts now consult the directed link, latency range and seeded PRNG; link loss/unavailability is retained in each attempt outcome. Acknowledgements use separate attempt records and virtual arrival deadlines.
- Receiver processing is blocked while replica is offline; configured drop/volatile/durable policy is applied on arrival in the reliable layer.
- Tests verify successful acknowledgement, lost acknowledgement retry, stable logical ID and actual configured link loss. Full suite: 30 passing. Booking CLI executed; generated random-ID report copies preserved outside repository and tracked snapshots restored.
- Remaining: retry attempt action currently needs stricter prevention of retransmitting LOST attempts and ack duplication, durable/volatile recovery is not fully wired to replica restart, and several requested CLI demos remain unimplemented.

## Retry and crash-queue increment
- Retry backoff now schedules a distinct virtual retry-send transition; late acknowledgements clear outstanding state and make retry transitions invalid/cancelled.
- Reliable attempts use directed link configuration and seeded loss/latency draws. Acknowledgements are separate network attempts, not instantaneous updates.
- Added drop/volatile/durable unavailable-destination handling; durable queued message becomes processable after restart, volatile queues are cleared on crash.
- Added reliability CLI (pnpm demo:reliability or 
ode apps/cli/src/reliability.js). Verified output shows processed operation, lost ack, scheduled retry and new attempt ID.
- 
ode --test: 31 passed. Booking CLI executed; random generated reports preserved outside repository and source-controlled snapshots restored.
- Remaining: duplicate-ack and late-ack race coverage, retry cancellation under exact boundary order, lifecycle state validation and crash/recovery integration with standard message layer need further work.

## Retry race hardening
- Duplicate acknowledgements are idempotent. Acknowledgement arrival clears outstanding state and suppresses a retry-send transition that was already scheduled.
- Added a regression test for late acknowledgement after timeout scheduling and duplicate acknowledgement replay.
- node --test: 32 passed.
- Reliability remains incomplete: the main actions helper does not yet enumerate recovery queue restoration robustly; network arrivals into reliable attempts are separate from the legacy state.messages system; persistent snapshots and full CLI scenarios are not complete.

## Recovery integration increment (partial)
- Replica snapshots now retain lifecycle, durable/volatile queues and durable state; crash clears volatile queues, restart changes lifecycle, and durable reliable attempts become processable after recovery.
- Reliability explorer exposes crash/restart transitions alongside network and retry actions.
- CLI reliability demonstration now reports retry exhaustion; booking CLI still executes the counterexample pipeline.
- Verified node --test: 33 passed. Both CLI scripts executed.
- Not complete: recovery synchronization is not a protocol, volatile/durable queues are only represented for reliability attempts, and shared standard/reliable message pipeline and reliability failure minimization remain incomplete.

## Crash queue regression
- Crash clears volatile queued reliable attempts by recording LOST_VOLATILE_QUEUE; restart does not reprocess them. Durable queue recovery remains covered by existing test.
- Current complete suite: 34 passing Node tests. Reliability and booking CLIs both executed.
- Remaining subsystem gaps: reliability remains a parallel message model rather than a unified legacy queue; CLI does not yet run all requested success/retry/crash cases; crash/recovery synchronization and minimization for reliability failures remain incomplete.

## Durable snapshot recovery and CLI paths
- Replica snapshots now restore alue from the last explicit durable snapshot on restart; unsnapshotted writes are discarded after crash.
- Reliability CLI now executes actual successful ACK, lost-ACK retry/retry exhaustion, and durable queued recovery paths from engine state.
- 
ode --test: 35 passed. Booking CLI ran and generated report snapshots were preserved externally then restored (random IDs/fingerprints only).
- Remaining: unified reliable/legacy lifecycle, full reliability counterexample pipeline, broad crash/retry schedule exploration and full roadmap remain incomplete.

## Reliability failure explorer integration
- reliable-send is now a replayable engine event, allowing BFS to discover duplicate application effects from retry schedules; regression test captures, minimizes and replays the invariant failure.
- Reliable action enumeration now suppresses timeout/retry actions for acknowledged or expired messages and does not offer processing while receiver is crashed.
- node --test: 36 passed. Reliability and booking CLIs executed; generated booking report IDs/fingerprints preserved externally, tracked fixtures restored.
- Remaining: message architecture still has a distinct reliability overlay; full reliability CLI scenario matrix and DFS equivalence test remain; recovery synchronization and product milestones beyond reliability are not complete.

## Property classification foundation
- Added explicit safety, consistency and bounded-liveness property descriptors with evidence. Bounded liveness requires declared assumptions and a bound; it does not claim unbounded proof.
- node --test: 38 passed. Reliability and booking CLI runs passed in preceding verified milestone.

## Shared reliable attempt queue
- Reliable data and ACK delivery attempts are now also represented in the common state.messages network queue with shared attempt identifiers and lifecycle/outcome fields; generic network action enumeration skips these records to prevent duplicate execution while reliability transitions own processing.
- Fixed ACK physical attempt identity being overwritten by its related data attempt, and fixed forced ACK loss status so lost acknowledgements cannot arrive.
- Regression test checks shared queue representation and unique attempt identity. node --test: 39 passed. Reliability and booking CLIs executed; generated report copies preserved outside repo and fixtures restored.
- Still incomplete: reliability remains a sidecar registry; crash/recovery synchronization, full demo matrix, full engine unification and remaining product roadmap need work.

## Recovery synchronization increment
- Recovered replicas can now enumerate reliable-recovery-sync transitions against online peers; synchronization copies the peer's durable snapshot and records a recovery event in replica history.
- Shared reliable attempt records remain in common message queue, and reliability failures can be discovered/minimized/replayed in tests.
- 
ode --test: 40 passed; reliability and booking CLI demonstrations executed. Generated booking reports preserved externally and tracked snapshots restored.
- Still incomplete: sync is a simplified single-peer snapshot copy, does not merge pending/outstanding/dedupe metadata, CLI demonstrations do not yet cover full scenario matrix, and adapters/TypeScript/workbench/benchmarks/release tasks remain.

## Explicit recovery conflict policies
- Durable snapshots carry localClock versions. Recovery sync defaults to rejecting divergent snapshots; callers/explorer must select source-wins or newer-version-wins explicitly.
- Sync unions durable/in/out queues and records selected policy. Reliable state, outstanding and attempts remain globally shared in the simulation state; this is not a replicated metadata protocol.
- Added divergence rejection and newer-version resolution tests. 
ode --test: 41 passed. Both CLI demonstrations executed; generated reports preserved externally and tracked report fixtures restored.
- Remaining: proper merge of per-replica pending operations, ACK/retry/dedupe state, crash during sync, full reliability demonstration matrix and remaining master roadmap.

## Demonstrable local workbench (interim)
- Added dependency-free native Node HTTP workbench at apps/web; backend calls the real booking explorer, investigation/minimizer, corrected booking strategy and replay APIs.
- Screens include dashboard metrics, replica topology, invariant result, actual timeline, original/minimized counterexample, replay step/play/pause/reset and corrected scenario.
- React/Vite not installed locally; no registry retries. Startup command: node apps/web/server.js then open http://127.0.0.1:4173. Package script: pnpm web.
- Must verify browser/API controls before claiming acceptance; React migration remains pending.


- Browser verification note: server printed its listen address, but in-app browser and shell HTTP probes timed out to loopback from this sandbox. The exported workbench run model was verified by automated integration tests; host-browser rendering remains unverified here.

## Workbench interaction audit (latest)
- Replaced the fake partition toggle with an explicit unavailable notice. The current workbench cannot inject a live partition; the defective booking execution itself contains recorded partition/heal events.
- Wired dashboard navigation, actual engine runs for defective and corrected booking, new-run reset, recent execution loading, session statistics refresh, failure evidence loading, timeline event selection, replica-state inspection, original/minimized replay, play/pause, forward/back, scrub and reset.
- Added `/api/stats`, `/api/results`, `/api/results/:id`, `/api/replicas/:id`, `/api/failures/:id`, validated `/api/run` modes and bounded/validated `/api/replay`. Static files are explicitly allowlisted; arbitrary filesystem paths are not served.
- The corrected scenario is explored by the engine along its coordinator schedule; its displayed state/failure counts come from the resulting engine exploration. No fixed UI statistics or success events are injected.
- Added workbench route integration coverage, including actual defective violation and minimized replay, corrected replay and invariant pass, failure/replica retrieval, static route isolation and malformed-request rejection. UI target/wiring test covers every fixed control. Latest `node --test`: 45 passed.
- `node apps/cli/src/main.js` and `node apps/cli/src/reliability.js` both executed successfully. The booking CLI regenerated random-ID report fixtures; those generated changes are not part of this UI milestone.
- Browser automation could not connect to `127.0.0.1:4173` from the agent browser (connection refused then timeout); a PowerShell host loopback probe also timed out. The same HTTP server routes pass in-process `fetch` integration tests. Browser visual/control acceptance is therefore not claimed. Startup remains `node apps/web/server.js`; partition injection and cancellation are unavailable and are identified as such.

## Reliability ACK/time correctness repair (feature branch)
- ACK network attempts remain visible in the shared `state.messages` and reliable attempt records, but reliable action enumeration now offers only `reliable-ack-arrive` for ACKs. Direct `reliable-arrive` and `reliable-process` calls reject ACK-kind attempts, preventing ACK payloads from being applied as application data.
- A completed ACK records terminal `status`, `outcome`, and `lifecycle` as `ACKNOWLEDGED`; it is no longer scheduler-eligible. Existing late/duplicate ACK idempotency and retry cancellation remain.
- `reliableStep` independently checks DATA arrival time, ACK arrival time, message timeout deadline and retry-send time. Equality at each deadline is permitted; earlier execution throws. `replay` inherits these guards by applying `step` per event.
- Removed `ackLatency` from the reliable-message options/state. ACK latency comes solely from the directed reverse network link configuration and seeded network behavior.
- Added regressions for ACK-only transition enumeration, sender-value immutability, terminal ACK state, explorer absence of false ACK-induced application effects, direct premature event rejection, exact deadline boundaries, replay validation, reverse-link ACK latency, and successful retry duplicate suppression.
- Latest verification: `node --check` on reliability.js, engine.js, network.js, and tests/engine.test.js; `node --test`: 48 passed. `node apps/cli/src/main.js` and `node apps/cli/src/reliability.js` both executed successfully. Their generated booking report fixture changes were restored.
- This repair is on `fix/reliability-ack-lifecycle`; commit and push to origin as a feature branch after complete diff review. No frontend files were changed.

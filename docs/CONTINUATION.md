# Continuation

## Reliability follow-up checkpoint (post-03316f1)
- Fixed recovery action generation so known metadata conflicts expose only explicit non-rejecting policy choices; regression runs the actual explorer with generated sync actions and verifies it completes.
- Durable DATA inbox IDs are removed from active and durable state after processing. Added crash/restart check proving no stale inbox is restored.
- DATA packet outcome/lifecycle are synchronized for arrival, queue, reject, restore, and process transitions.
- Verification: `node --check` passed for the changed engine and test files. `node --test`: 54 passed, 0 failed. Both CLI demonstrations executed successfully; report fixtures were restored. Next: final diff check, commit and push to this feature branch.

## Per-replica reliability architecture — committed checkpoint
- Starting checkpoint is merge commit `ac3affca0d864bb2e1972ee8274634c52118b0e7` on `feat/per-replica-reliability-state`; repository was clean before implementation.
- Replaced shared reliable registry with replica-owned sender outbound state and receiver inbox/dedup/processing/ACK state. Reliable DATA/ACK are packets in the network queue. Receiver processing reads only DATA packet fields and receiver-local state; ACK receipt changes only its sender's local outbound record.
- Added persistence-aware crash restore, explicit durable inbox restoration, volatile queue loss, ACK queueing through sender restart, retry clocks, and network partition-aware transmission. Recovery sync explicitly resolves conflicting dedup records using reject/prefer-peer/prefer-target.
- Added deterministic regression coverage for crashes before ACK, processing before receiver crash, retry after processing, duplicate DATA after restart, ACK after sender restart, volatile/durable dedup, conflicting recovery metadata, partitions and concurrent senders. Added bounded explorer evidence for duplicate effects when dedup is disabled and BFS/DFS integration coverage.
- Final verification: `node --check` passed on `reliability.js`, `engine.js`, the reliability CLI, and both engine test files. `node --test`: 53 passed, 0 failed. `node apps/cli/src/main.js` and `node apps/cli/src/reliability.js` both executed successfully; generated booking report fixtures were restored.
- Implementation commit: `03316f1551028507981442999e3f95fdcd6ae0d2` (`feat(engine): move reliability state into replicas`). Working tree was clean after commit.
- Push was attempted with `git push -u origin HEAD` and failed: `Could not resolve host: github.com`. The local commit is preserved. Exact next action: retry pushing this branch when GitHub DNS/network access works, then verify the upstream. Do not push to master.
- Limitations to disclose: bounded deterministic model; no exactly-once claim; synchronization currently transfers dedup witnesses, not peer outbound retries or consensus application state. External GitHub DNS previously failed, so verify before push.

Current verified checkpoint: 7ccfb54 plus uncommitted network.js trailing blank line (preserved from before this session).

Latest work: duplicate acknowledgements are now idempotent; acknowledgement arrival clears outstanding state and disables a scheduled retry. Added a late-ack/retry cancellation regression test.

Verification: `node --test` passed 32 tests.

Next concrete work: implement reliable-network crash recovery policies as explicit scheduler transitions; add BFS/DFS integration test for late ack versus timeout and durable/volatile queue outcomes; make the reliability CLI run successful ACK, retry exhaustion, crash/recovery demonstrations; run full CLIs and reports, then commit only changed files excluding the pre-existing network.js whitespace diff unless intentionally reviewed.

## Latest continuation (after db6ed51)
- Added replica lifecycle fields and canonical fingerprint coverage for lifecycle and durable/volatile queues.
- Reliable attempts use network links; retry-send is deferred to virtual retryAt; duplicate ACKs are idempotent; recovery can process durable queued messages after restart.
- Reliability CLI now includes retry exhaustion. Tests: node --test 33 passed. Both reliability and booking CLIs executed; generated booking reports saved externally and tracked fixtures restored.
- Known gaps: network.js pre-existing trailing blank line remains uncommitted. Reliability layer remains an overlay, not fully unified with legacy messages. Recovery sync, ACK retry/duplicate scenario coverage, failure minimization for reliability, complete CLI modes and the broader MVP roadmap remain.
- Next: add explicit late-ack schedule tests through BFS and durable/volatile crash transition exploration, then refactor reliability attempts into shared network message queue.

## Latest checkpoint after db6ed51
- Added volatile queue loss on crash and regression test; durable queue processing after restart remains tested.
- node --test: 34 passed. Both CLIs executed. Generated booking output preserved externally and tracked report fixtures restored.
- Current pre-existing packages/engine/src/network.js modification is only an extra trailing blank line and remains untouched/uncommitted.
- Next task: unify reliable attempts and legacy messages under one lifecycle/message queue, then implement reliability-specific failure exploration + minimization/replay and full CLI scenarios. Do not claim subsystem complete until that is done.

## Latest checkpoint after 8cdd274
- Removed the network.js whitespace-only diff safely; no logic changes were present.
- Added explicit durable snapshot event, crash/restart restoration, and test proving unsnapshotted writes are lost.
- Reliability CLI executes successful ACK and durable recovery in addition to retry exhaustion/lost ACK. node --test: 35 pass; booking CLI executed and generated report files restored after preserving external copies.
- Next: unify reliable and legacy messages, then reliability counterexample integration and exhaustive CLI scenario coverage. Master roadmap remains beyond this point.

## Reliability explorer checkpoint
- Added replayable reliable-send event, with BFS discovery of duplicate processing and integrated investigateFailure minimization/replay test.
- Fixed stale timeout enumeration to require outstanding registry entry; blocked reliable processing while destination is crashed.
- Tests: node --test 36 passed. Both CLIs executed; report outputs preserved externally and tracked fixtures restored.
- Next: unify reliable attempts and legacy state.messages, complete all crash/durable queue recovery transition tests and reliability CLI scenario matrix. Then continue invariant/model-checking, adapters, TypeScript/UI, benchmark/release roadmap.

## Model checking follow-on
- Added property metadata helpers for safety/consistency and explicit bounded-liveness checks with assumptions and bound reporting. 38 tests pass.
- Next after reliability integration: connect property descriptors into explorer failure records; then validate conservative POR against unreduced BFS/DFS, add benchmark harness, and proceed to adapters/UI only when dependency access permits.

## Shared queue integration checkpoint
- Reliable data and ack attempts enter common state.messages as protocol-tagged records; legacy network enumerator skips these and reliable scheduler executes them. Ack physical attempt IDs no longer collide with data attempts.
- ACK loss status fixed; regression coverage verifies lost ack and unique shared attempt IDs.
- Tests 39 pass. Reliability and booking CLIs executed. Runtime report outputs preserved externally, tracked report fixtures restored.
- Next: finish full message registry unification (remove sidecar duplication), formal recovery sync and reliability demo matrix; then advance remaining master roadmap.

## Recovery sync progress
- Added eliable-recovery-sync transition generated for recovered replicas and online peers. It copies durable application snapshot and records event; test validates transition and state.
- Verified 
ode --test: 40 passed. Ran reliability and booking CLIs. Runtime reports copied externally and tracked snapshots restored.
- Next: sync pending queues/outstanding ACK/dedupe records safely; implement scenario-driven reliability CLI (crash before/after arrival, late ack, duplicate ack); wire failure export for reliability. Continue full mission after.

## Recovery conflict policy checkpoint
- Added durable snapshot version and explicit policies: reject-divergent default, source-wins, newer-version-wins. Explorer emits newer-version-wins transitions explicitly; pending queues are unioned.
- Tests: 41 passed. Both CLIs ran; reports preserved externally and tracked fixtures restored.
- Limitation: reliable registry is globally shared rather than replicated per-node, so sync doesn't merge per-replica ACK/retry/dedup metadata. Next integrate per-replica protocol state and model crash during synchronization, then reliability CLI matrix, then continue roadmap.

## Visual MVP checkpoint
- Added dependency-free Node HTTP UI in apps/web with dark responsive dashboard, topology, invariant/timeline, minimization, replay controls and corrected booking run, all backed by existing engine APIs.
- Startup: node apps/web/server.js (or pnpm web), then http://127.0.0.1:4173.
- node --test: 42 pass; node --check server.js and app.js pass; reliability and booking CLIs executed. Workbench model integration test verifies actual defective/minimized/replay and corrected results.
- Live HTTP/browser probe timed out from this environment's sandbox even though server reported listening; host browser visual acceptance is not verified. React/Vite/React Flow unavailable locally and not installed.
- Next: verify from host browser if possible, then improve reliability demo controls/HTTP integration, add platform docs/CI/benchmarks and continue master roadmap. Do not claim full visual acceptance until browser can load it.

## Workbench interaction audit checkpoint
- Functionalized the dependency-free UI controls: run defective/corrected, clear current run, refresh server session statistics, load recent runs, switch sections, fetch failure evidence, select timeline events, inspect replay-derived replica state, replay original/minimized, play/pause, step backward/forward, scrub and reset.
- Backend routes now validate run mode and replay payloads, cap replay schedules, return explicit 400/404/405 errors, expose session stats/results/replicas/failures, and serve only `/`, `/index.html`, `/app.js`, `/style.css`.
- Live partition injection and cancellation are unavailable and marked so; the defective scenario includes actual partition/heal events. Corrected scenario count is derived from an engine exploration of its recorded coordinator schedule. Defective original trace ordering is now partition → both local accepts → first confirmation → heal → conflicting confirmation; minimized trace still preserves the violation.
- Added end-to-end HTTP route and static control-wiring tests. `node --check apps/web/server.js`, `node --check apps/web/public/app.js`, and `node --test` pass (45 tests). Both `node apps/cli/src/main.js` and `node apps/cli/src/reliability.js` ran successfully. Random booking report output from the CLI should be restored before commit if it differs only in generated report IDs/fingerprints.
- Browser automation and host loopback probes cannot reach `127.0.0.1:4173` in this environment (refused/timed out). In-process Node HTTP integration tests do pass. Do not claim browser-verified acceptance. Exact remaining action: run `node apps/web/server.js` on the host and verify controls in the user's browser when that browser is reachable; no frontend tests currently require external packages.

## Reliability correctness repair checkpoint
- Branch: `fix/reliability-ack-lifecycle`, based on 6fc0418.
- ACK attempts remain shared/network-visible but are excluded from DATA arrival/process actions; direct use of those handlers rejects ACK-kind attempts. ACK completion sets status/outcome/lifecycle to ACKNOWLEDGED and removes scheduler eligibility.
- Virtual-time checks now live in reliableStep for DATA arrival, ACK arrival, timeout, and retry-send. Replay goes through these checks.
- Removed ackLatency from reliable options/state; reverse-link virtual network latency is the sole ACK latency source.
- Regression coverage currently passes: ACK lifecycle and sender immutability; reverse-link ACK arrival transition; ACK cannot create explorer duplicate effect; premature and exact-boundary DATA/ACK/deadline/retry events; replay rejection; lost-ACK retry and duplicate suppression.
- `node --check` on the four requested JS files passes; `node --test`: 48 passed. Both CLI demos executed successfully. Generated reports restored.
- Next: final full diff review, commit on this feature branch, push `HEAD` to `origin` using `git push -u origin HEAD`, and verify remote branch/upstream. Do not merge or push directly to master.
# Current continuation (Workbench V1 completion)

- Branch: `feat/workbench-v1-completion`; starting checkpoint: `f6b58a24c12ec5fa8ff38f248552593d3450b58d`.
- Implemented selected-run JSON/Markdown evidence export, validation, frontend buttons, export regression tests, and complete README. Reliability/engine source was not changed.
- Verified: `node --test` 56/56; changed JS syntax checks; booking CLI; reliability CLI. Generated tracked reports restored.
- Browser smoke test was attempted with the existing Brave window. It reported `ERR_CONNECTION_TIMED_OUT` for `127.0.0.1:4173`; browser interaction/download could not be verified. In-process HTTP tests do verify API responses and export payloads.
- Exact next action after local commit: attempt `git push -u origin HEAD` if DNS/network is available, then verify upstream status. Do not add features or change engine architecture.

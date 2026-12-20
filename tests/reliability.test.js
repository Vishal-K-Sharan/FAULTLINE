import test from 'node:test';
import assert from 'node:assert/strict';
import { createState, step, replay, hashState, explore, setLink } from '../packages/engine/src/engine.js';
import { sendReliable, reliableActions } from '../packages/engine/src/reliability.js';

const key = (sender, id) => JSON.stringify([sender, id]);
const record = (s, sender, id) => s.replicas[sender].protocol.outbound[key(sender, id)];
const advance = (s, time) => s.clock < time ? step(s, { type: 'tick', amount: time - s.clock }) : s;
const arrive = (s, packet) => { s = advance(s, packet.arrivalAt); return step(s, { type: packet.kind === 'ACK' ? 'reliable-ack-arrive' : 'reliable-arrive', attemptId: packet.attemptId }); };
const process = (s, packet) => step(s, { type: 'reliable-process', attemptId: packet.attemptId });
const sentAndArrived = (s, options) => { s = sendReliable(s, options); return arrive(s, s.messages.at(-1)); };
const dataPackets = s => s.messages.filter(m => m.protocol === 'reliable' && m.kind === 'DATA');
const ackPacket = s => s.messages.find(m => m.protocol === 'reliable' && m.kind === 'ACK');

test('DATA and ACK use packets while sender and receiver metadata remain replica-local', () => {
  let s = sentAndArrived(createState(['sender', 'receiver']), { id: 'one', from: 'sender', to: 'receiver', payload: 2 });
  const data = dataPackets(s)[0];
  assert.equal(data.outcome, 'ARRIVED'); assert.equal(data.lifecycle, data.outcome);
  assert.equal(s.replicas.sender.protocol.inbox.length, 0);
  assert.deepEqual(s.replicas.receiver.protocol.inbox, [data.attemptId]);
  s = process(s, data);
  const ack = ackPacket(s);
  assert.ok(ack);
  assert.equal(s.replicas.receiver.protocol.processed[key('sender', 'one')].attemptId, data.attemptId);
  assert.equal(record(s, 'sender', 'one').status, 'IN_TRANSIT');
  assert.equal(s.replicas.sender.protocol.pendingAcks.length, 0);
  assert.equal(record(s, 'sender', 'one').attemptIds.includes(ack.attemptId), false);
});

test('ACK uses reverse directed-link latency and completes sender-owned record only at arrival', () => {
  let s = setLink(createState(['a', 'b'], 10), 'b', 'a', { minLatency: 3, maxLatency: 3 });
  s = sentAndArrived(s, { id: 'ack', from: 'a', to: 'b', payload: 1, ackTimeout: 10 });
  s = process(s, dataPackets(s)[0]); const ack = ackPacket(s);
  assert.equal(ack.arrivalAt, 3); assert.equal(record(s, 'a', 'ack').acknowledged, false);
  assert.equal(s.replicas.a.value, 10);
  assert.throws(() => step(s, { type: 'reliable-ack-arrive', attemptId: ack.attemptId }), /before its virtual arrival time/);
  s = arrive(s, ack);
  assert.equal(record(s, 'a', 'ack').status, 'ACKNOWLEDGED');
  assert.equal(s.messages.find(m => m.attemptId === ack.attemptId).lifecycle, 'ACKNOWLEDGED');
  assert.equal(s.replicas.a.value, 10);
});

test('ACK never enters application processing and exploration sees no ACK payload side effect', () => {
  let s = sentAndArrived(createState(['a', 'b'], 10), { id: 'ack-is-control', from: 'a', to: 'b', payload: 2, ackTimeout: 8 });
  s = process(s, dataPackets(s)[0]); const ack = ackPacket(s);
  assert.throws(() => step(s, { type: 'reliable-process', attemptId: ack.attemptId }), /invalid data processing/);
  assert.equal(s.replicas.a.value, 10);
  const initial = createState(['a', 'b'], 10);
  const result = explore({ initial,
    actions: state => state.history.length === 0 ? [{ type: 'reliable-send', message: { id: 'explored-ack', from: 'a', to: 'b', payload: 2, ackTimeout: 1, maxRetries: 1 } }] : [],
    property: state => state.replicas.a.value === 10,
    maxDepth: 8, maxStates: 600, algorithm: 'bfs' });
  assert.equal(result.failures.length, 0);
});

test('step and replay reject premature DATA arrival, ACK arrival, timeout and retry', () => {
  let s = sendReliable(createState(['a', 'b'], null, { minLatency: 2, maxLatency: 2 }), { id: 'bound', from: 'a', to: 'b', payload: 1, ackTimeout: 4, maxRetries: 1, initialDelay: 3 });
  const data = s.messages[0]; assert.throws(() => step(s, { type: 'reliable-arrive', attemptId: data.attemptId }), /before its virtual arrival time/);
  assert.throws(() => replay(createState(['a', 'b'], null, { minLatency: 2, maxLatency: 2 }), [
    { type: 'reliable-send', message: { id: 'r', from: 'a', to: 'b', payload: 1 } },
    { type: 'reliable-arrive', attemptId: 'a:r:1:DATA' }
  ]), /before its virtual arrival time/);
  s = arrive(s, data); s = process(s, data); const ack = ackPacket(s);
  assert.throws(() => step(s, { type: 'reliable-ack-arrive', attemptId: ack.attemptId }), /before its virtual arrival time/);
  s = advance(s, record(s, 'a', 'bound').deadline - 1);
  assert.throws(() => step(s, { type: 'reliable-timeout', replica: 'a', logicalKey: key('a', 'bound') }), /before its virtual deadline/);
  s = advance(s, record(s, 'a', 'bound').deadline); s = step(s, { type: 'reliable-timeout', replica: 'a', logicalKey: key('a', 'bound') });
  assert.throws(() => step(s, { type: 'reliable-retry-send', replica: 'a', logicalKey: key('a', 'bound') }), /before its virtual retry time/);
  s = advance(s, record(s, 'a', 'bound').retryAt); s = step(s, { type: 'reliable-retry-send', replica: 'a', logicalKey: key('a', 'bound') });
  assert.equal(dataPackets(s).length, 2);
});

test('late and duplicate ACKs are idempotent and cancel an already scheduled retry', () => {
  let s = setLink(createState(['a', 'b']), 'b', 'a', { minLatency: 3, maxLatency: 3 });
  s = sentAndArrived(s, { id: 'ack-dup', from: 'a', to: 'b', payload: 1, ackTimeout: 1, maxRetries: 1, initialDelay: 5 });
  s = process(s, dataPackets(s)[0]); const ack = ackPacket(s);
  s = advance(s, record(s, 'a', 'ack-dup').deadline); s = step(s, { type: 'reliable-timeout', logicalKey: key('a', 'ack-dup'), replica: 'a' });
  assert.equal(record(s, 'a', 'ack-dup').status, 'RETRY_SCHEDULED');
  s = arrive(s, ack); const terminalHash = hashState(s);
  s = step(s, { type: 'reliable-ack-arrive', attemptId: ack.attemptId });
  assert.equal(record(s, 'a', 'ack-dup').status, 'ACKNOWLEDGED');
  assert.equal(reliableActions(s).some(a => a.type === 'reliable-timeout' || a.type === 'reliable-retry-send'), false);
  assert.ok(terminalHash.length === 64);
});

test('sender crash after DATA preserves durable local retry metadata; timers pause until restart', () => {
  let s = sendReliable(createState(['a', 'b']), { id: 'sender-crash', from: 'a', to: 'b', payload: 1, ackTimeout: 2, maxRetries: 1 });
  assert.ok(reliableActions(s).some(action => action.type === 'crash' && action.replica === 'a'));
  const data = dataPackets(s)[0]; s = step(s, { type: 'crash', replica: 'a' });
  assert.ok(reliableActions(s).some(action => action.type === 'restart' && action.replica === 'a'));
  assert.ok(s.messages.some(m => m.attemptId === data.attemptId));
  assert.equal(reliableActions(s).some(a => a.type === 'reliable-timeout' && a.replica === 'a'), false);
  s = step(s, { type: 'restart', replica: 'a' });
  s = advance(s, record(s, 'a', 'sender-crash').deadline);
  assert.equal(record(s, 'a', 'sender-crash').status, 'IN_TRANSIT');
  assert.ok(reliableActions(s).some(a => a.type === 'reliable-timeout' && a.replica === 'a'));
});

test('receiver processing then crash preserves durable dedup witness and outgoing ACK packet', () => {
  let s = sentAndArrived(createState(['a', 'b']), { id: 'after-process', from: 'a', to: 'b', payload: 4 });
  const data = dataPackets(s)[0]; s = process(s, data); const ack = ackPacket(s);
  s = step(s, { type: 'crash', replica: 'b' });
  assert.equal(s.replicas.b.protocol.processed[key('a', 'after-process')].attemptId, data.attemptId);
  assert.ok(s.replicas.b.protocol.durable.pendingAcks.includes(ack.attemptId));
  assert.ok(s.messages.some(m => m.attemptId === ack.attemptId));
  s = step(s, { type: 'restart', replica: 'b' });
  assert.equal(s.replicas.b.protocol.processed[key('a', 'after-process')].logicalKey, key('a', 'after-process'));
  assert.ok(s.replicas.b.protocol.pendingAcks.includes(ack.attemptId));
});

test('timeout retry after first processing delivers again but durable dedup applies effect once', () => {
  let s = sentAndArrived(createState(['a', 'b']), { id: 'retry', from: 'a', to: 'b', payload: 3, ackLoss: true, ackTimeout: 2, maxRetries: 1 });
  const first = dataPackets(s)[0]; s = process(s, first);
  s = advance(s, record(s, 'a', 'retry').deadline); s = step(s, { type: 'reliable-timeout', logicalKey: key('a', 'retry'), replica: 'a' });
  s = advance(s, record(s, 'a', 'retry').retryAt); s = step(s, { type: 'reliable-retry-send', logicalKey: key('a', 'retry'), replica: 'a' });
  const retry = dataPackets(s).find(m => m.attemptId !== first.attemptId); s = arrive(s, retry); s = process(s, retry);
  assert.equal(s.replicas.b.value, 3); assert.equal(s.replicas.b.protocol.processingHistory.at(-1).duplicate, true);
  const ackIds = s.messages.filter(m => m.kind === 'ACK').map(m => m.attemptId);
  assert.equal(new Set(ackIds).size, ackIds.length);
});

test('duplicate DATA after receiver restart is suppressed by durable dedup state', () => {
  let s = sentAndArrived(createState(['a', 'b']), { id: 'dup-restart', from: 'a', to: 'b', payload: 5, ackLoss: true, ackTimeout: 2, maxRetries: 1 });
  const first = dataPackets(s)[0]; s = process(s, first); s = step(s, { type: 'crash', replica: 'b' }); s = step(s, { type: 'restart', replica: 'b' });
  s = advance(s, record(s, 'a', 'dup-restart').deadline); s = step(s, { type: 'reliable-timeout', logicalKey: key('a', 'dup-restart'), replica: 'a' });
  s = advance(s, record(s, 'a', 'dup-restart').retryAt); s = step(s, { type: 'reliable-retry-send', logicalKey: key('a', 'dup-restart'), replica: 'a' });
  const retry = dataPackets(s).find(m => m.attemptId !== first.attemptId); s = arrive(s, retry); s = process(s, retry);
  assert.equal(s.replicas.b.value, 5); assert.equal(s.replicas.b.protocol.processingHistory.at(-1).duplicate, true);
});

test('ACK received while sender crashed is durably queued and consumed after restart', () => {
  let s = sentAndArrived(createState(['a', 'b']), { id: 'ack-restart', from: 'a', to: 'b', payload: 1, ackTimeout: 20 });
  s = process(s, dataPackets(s)[0]); const ack = ackPacket(s); s = step(s, { type: 'crash', replica: 'a' });
  s = advance(s, ack.arrivalAt); s = step(s, { type: 'reliable-ack-arrive', attemptId: ack.attemptId });
  assert.equal(s.messages.find(m => m.attemptId === ack.attemptId).outcome, 'QUEUED_DURABLE');
  s = step(s, { type: 'restart', replica: 'a' }); s = step(s, { type: 'reliable-ack-arrive', attemptId: ack.attemptId });
  assert.equal(record(s, 'a', 'ack-restart').status, 'ACKNOWLEDGED');
});

test('ACK still in transit arrives normally after the sender restarts', () => {
  let s = setLink(createState(['a', 'b']), 'b', 'a', { minLatency: 3, maxLatency: 3 });
  s = sentAndArrived(s, { id: 'ack-in-flight', from: 'a', to: 'b', payload: 1, ackTimeout: 10 });
  s = process(s, dataPackets(s)[0]); const ack = ackPacket(s);
  s = step(s, { type: 'crash', replica: 'a' }); s = step(s, { type: 'restart', replica: 'a' });
  s = arrive(s, ack); assert.equal(record(s, 'a', 'ack-in-flight').status, 'ACKNOWLEDGED');
  assert.equal(s.messages.find(packet => packet.attemptId === ack.attemptId).outcome, 'ACKNOWLEDGED');
});

test('volatile dedup records are lost on crash while durable records survive', () => {
  let durable = sentAndArrived(createState(['a', 'b']), { id: 'durable-dedup', from: 'a', to: 'b', payload: 1 });
  durable = process(durable, dataPackets(durable)[0]); durable = step(durable, { type: 'crash', replica: 'b' }); durable = step(durable, { type: 'restart', replica: 'b' });
  assert.ok(durable.replicas.b.protocol.processed[key('a', 'durable-dedup')]);
  let volatile = sentAndArrived(createState(['a', 'b']), { id: 'volatile-dedup', from: 'a', to: 'b', payload: 1, dedupPersistence: 'volatile' });
  volatile = process(volatile, dataPackets(volatile)[0]); volatile = step(volatile, { type: 'crash', replica: 'b' }); volatile = step(volatile, { type: 'restart', replica: 'b' });
  assert.equal(volatile.replicas.b.protocol.processed[key('a', 'volatile-dedup')], undefined);
});

test('durable queued DATA is restored explicitly; volatile queue is lost on crash', () => {
  let s = sendReliable(createState(['a', 'b']), { id: 'durable-queue', from: 'a', to: 'b', payload: 1, unavailablePolicy: 'durable' });
  s = step(s, { type: 'crash', replica: 'b' }); const d = dataPackets(s)[0]; s = arrive(s, d);
  const queued = s.messages.find(m => m.attemptId === d.attemptId); assert.equal(queued.outcome, 'QUEUED_DURABLE');
  assert.equal(queued.lifecycle, queued.outcome);
  s = step(s, { type: 'restart', replica: 'b' }); s = step(s, reliableActions(s).find(a => a.type === 'reliable-restore-inbox'));
  const restored = s.messages.find(m => m.attemptId === d.attemptId); assert.equal(restored.outcome, 'ARRIVED'); assert.equal(restored.lifecycle, restored.outcome);
  s = process(s, d); assert.equal(s.replicas.b.value, 1);
  const processed = s.messages.find(m => m.attemptId === d.attemptId);
  assert.equal(processed.outcome, 'PROCESSED'); assert.equal(processed.lifecycle, processed.outcome);
  assert.deepEqual(s.replicas.b.protocol.inbox, []); assert.deepEqual(s.replicas.b.protocol.durable.inbox, []);
  s = step(s, { type: 'crash', replica: 'b' }); s = step(s, { type: 'restart', replica: 'b' });
  assert.deepEqual(s.replicas.b.protocol.inbox, []); assert.deepEqual(s.replicas.b.protocol.durable.inbox, []);
  assert.equal(reliableActions(s).some(a => a.type === 'reliable-restore-inbox' || (a.type === 'reliable-process' && a.attemptId === d.attemptId)), false);
  let v = sendReliable(createState(['a', 'b']), { id: 'volatile-queue', from: 'a', to: 'b', payload: 1, unavailablePolicy: 'volatile' });
  v = step(v, { type: 'crash', replica: 'b' }); v = arrive(v, dataPackets(v)[0]); v = step(v, { type: 'crash', replica: 'b' });
  assert.equal(dataPackets(v)[0].outcome, 'LOST_VOLATILE_QUEUE');
  assert.equal(dataPackets(v)[0].lifecycle, dataPackets(v)[0].outcome);
  let rejected = sendReliable(createState(['a', 'b']), { id: 'reject-queue', from: 'a', to: 'b', payload: 1, unavailablePolicy: 'drop' });
  rejected = step(rejected, { type: 'crash', replica: 'b' }); rejected = arrive(rejected, dataPackets(rejected)[0]);
  assert.equal(dataPackets(rejected)[0].outcome, 'REJECTED'); assert.equal(dataPackets(rejected)[0].lifecycle, 'REJECTED');
});

test('two restarted replicas reject conflicting dedup records unless a policy is explicit', () => {
  let s = createState(['a', 'b']);
  s.replicas.a.protocol.durable.processed.record = { logicalKey: 'left', at: 1 };
  s.replicas.b.protocol.durable.processed.record = { logicalKey: 'right', at: 2 };
  s = step(s, { type: 'crash', replica: 'a' }); s = step(s, { type: 'crash', replica: 'b' });
  s = step(s, { type: 'restart', replica: 'a' }); s = step(s, { type: 'restart', replica: 'b' });
  const event = { type: 'reliable-recovery-sync', replica: 'a', peer: 'b', policy: 'reject-conflicts' };
  assert.throws(() => step(s, event), /conflicting processed-message metadata/);
  s = step(s, { ...event, policy: 'prefer-peer' }); assert.equal(s.replicas.a.protocol.processed.record.logicalKey, 'right');
});

test('explorer-generated recovery actions resolve known conflicts without throwing', () => {
  const initial = sendReliable(createState(['a', 'b']), { id: 'sync-explore', from: 'a', to: 'b', payload: 1 });
  initial.replicas.a.lifecycle = 'RUNNING_AFTER_RECOVERY';
  initial.replicas.b.lifecycle = 'RUNNING_AFTER_RECOVERY';
  initial.replicas.a.protocol.processed.shared = { logicalKey: 'left', at: 1 };
  initial.replicas.b.protocol.processed.shared = { logicalKey: 'right', at: 2 };
  const generated = reliableActions(initial).filter(action => action.type === 'reliable-recovery-sync');
  assert.ok(generated.length > 0);
  assert.ok(generated.every(action => action.policy !== 'reject-conflicts'));
  const result = explore({ initial, actions: () => [], maxDepth: 1, maxStates: 100 });
  assert.ok(result.transitions >= generated.length);
});

test('partitions leave sender retry clocks active and multiple senders own colliding logical IDs independently', () => {
  let s = createState(['a', 'b', 'r']); s = step(s, { type: 'partition', a: 'a', b: 'r' }); s = step(s, { type: 'partition', a: 'b', b: 'r' });
  s = sendReliable(s, { id: 'same', from: 'a', to: 'r', payload: 1, maxRetries: 1, ackTimeout: 2 });
  s = sendReliable(s, { id: 'same', from: 'b', to: 'r', payload: 2, maxRetries: 1, ackTimeout: 2 });
  assert.equal(dataPackets(s).every(packet => packet.outcome === 'LOST'), true);
  s = advance(s, 2); const timeouts = reliableActions(s).filter(a => a.type === 'reliable-timeout');
  assert.deepEqual(new Set(timeouts.map(a => a.replica)), new Set(['a', 'b']));
  assert.notEqual(record(s, 'a', 'same').key, record(s, 'b', 'same').key);
});

test('independent senders using the same idempotency key do not collide at a shared receiver', () => {
  let s = sendReliable(createState(['a', 'b', 'r']), { id: 'same', from: 'a', to: 'r', payload: 1, dedup: 'key', idempotencyKey: 'request-1' });
  s = sendReliable(s, { id: 'same', from: 'b', to: 'r', payload: 2, dedup: 'key', idempotencyKey: 'request-1' });
  for (const data of dataPackets(s)) { s = arrive(s, data); const current = s.messages.find(packet => packet.attemptId === data.attemptId); s = process(s, current); }
  assert.equal(s.replicas.r.value, 3); assert.equal(s.replicas.r.protocol.processingHistory.filter(item => !item.duplicate).length, 2);
});

test('partition heal permits a later retry to traverse the network', () => {
  let s = createState(['a', 'b']); s = step(s, { type: 'partition', a: 'a', b: 'b' });
  s = sendReliable(s, { id: 'partition-retry', from: 'a', to: 'b', payload: 1, maxRetries: 1, ackTimeout: 1, initialDelay: 1 });
  assert.equal(dataPackets(s)[0].outcome, 'LOST'); s = step(s, { type: 'heal', a: 'a', b: 'b' });
  s = advance(s, record(s, 'a', 'partition-retry').deadline); s = step(s, { type: 'reliable-timeout', logicalKey: key('a', 'partition-retry'), replica: 'a' });
  s = advance(s, record(s, 'a', 'partition-retry').retryAt); s = step(s, { type: 'reliable-retry-send', logicalKey: key('a', 'partition-retry'), replica: 'a' });
  assert.equal(dataPackets(s).at(-1).outcome, 'IN_TRANSIT');
});

test('bounded explorer can discover real duplicate application effects when receiver dedup is disabled', () => {
  const initial = createState(['a', 'b']);
  const actions = state => state.history.length === 0 ? [{ type: 'reliable-send', message: { id: 'no-dedup', from: 'a', to: 'b', payload: 1, dedup: 'none', ackLoss: true, ackTimeout: 1, initialDelay: 1, maxRetries: 1 } }] : [];
  const property = state => (state.replicas.b.value ?? 0) <= 1;
  const result = explore({ initial, actions, property, maxDepth: 10, maxStates: 2000, algorithm: 'bfs' });
  const failure = result.failures.find(item => item.state.replicas.b.value > 1);
  assert.ok(failure); assert.equal(property(replay(initial, failure.path)), false);
  assert.equal(hashState(replay(initial, failure.path)), hashState(failure.state));
});

test('canonical fingerprints and deterministic replay include local protocol state', () => {
  const initial = createState(['a', 'b']); const sent = sendReliable(initial, { id: 'hash', from: 'a', to: 'b', payload: 1 });
  assert.notEqual(hashState(initial), hashState(sent));
  const again = replay(initial, [{ type: 'reliable-send', message: { id: 'hash', from: 'a', to: 'b', payload: 1 } }]); assert.equal(hashState(sent), hashState(again));
  const modified = structuredClone(sent); modified.replicas.b.protocol.processed.local = { logicalKey: 'changed' }; assert.notEqual(hashState(sent), hashState(modified));
});

test('BFS and DFS enumerate sender-local reliability transitions', () => {
  const initial = createState(['a', 'b']); const actions = s => s.history.length === 0 ? [{ type: 'reliable-send', message: { id: 'explore', from: 'a', to: 'b', payload: 1, ackLoss: true, maxRetries: 1, ackTimeout: 1, initialDelay: 1 } }] : [];
  for (const algorithm of ['bfs', 'dfs']) { const found = explore({ initial, actions, maxDepth: 7, maxStates: 300, algorithm }); assert.ok(found.transitions > 0); assert.ok(found.statesExplored > 1); }
});

test('network loss and ACK lifecycle do not rely on globally shared reliability registries', () => {
  const s = sendReliable(createState(['a', 'b'], null, { lossProbability: 1 }), { id: 'lost', from: 'a', to: 'b', payload: 1 });
  assert.equal(s.reliable, undefined); assert.equal(s.messages[0].outcome, 'LOST');
  assert.ok(s.replicas.a.protocol.outbound[key('a', 'lost')]); assert.equal(s.replicas.b.protocol.inbox.length, 0);
});

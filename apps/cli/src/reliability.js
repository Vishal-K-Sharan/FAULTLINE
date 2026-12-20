import { createState, step } from '../../../packages/engine/src/engine.js';
import { sendReliable, reliableActions } from '../../../packages/engine/src/reliability.js';

const logicalKey = (from, id) => JSON.stringify([from, id]);
const outbound = (state, from, id) => state.replicas[from].protocol.outbound[logicalKey(from, id)];
const advanceTo = (state, time) => state.clock < time ? step(state, { type: 'tick', amount: time - state.clock }) : state;
const arriveData = (state, packet) => {
  state = advanceTo(state, packet.arrivalAt);
  return step(state, { type: 'reliable-arrive', attemptId: packet.attemptId });
};
const processData = (state, packet) => step(state, { type: 'reliable-process', attemptId: packet.attemptId });
const dataPackets = state => state.messages.filter(packet => packet.protocol === 'reliable' && packet.kind === 'DATA');

let state = sendReliable(createState(['sender', 'receiver'], null, { minLatency: 1, maxLatency: 1 }), {
  id: 'cli-op', from: 'sender', to: 'receiver', payload: 1, ackTimeout: 3, maxRetries: 1, ackLoss: true
});
console.log('Per-replica reliability demonstration:');
console.log('Sender-owned record:', JSON.stringify(outbound(state, 'sender', 'cli-op')));
const first = dataPackets(state)[0]; state = arriveData(state, first); state = processData(state, first);
console.log('Receiver processed:', state.replicas.receiver.value, 'dedup owner:', state.replicas.receiver.id,
  'ACK is a network packet:', state.messages.some(packet => packet.kind === 'ACK'));
state = advanceTo(state, outbound(state, 'sender', 'cli-op').deadline);
state = step(state, { type: 'reliable-timeout', replica: 'sender', logicalKey: logicalKey('sender', 'cli-op') });
console.log('Retry scheduled at virtual time:', outbound(state, 'sender', 'cli-op').retryAt);
state = advanceTo(state, outbound(state, 'sender', 'cli-op').retryAt);
state = step(state, reliableActions(state).find(action => action.type === 'reliable-retry-send'));
const retry = dataPackets(state).find(packet => packet.attemptId !== first.attemptId);
state = arriveData(state, retry); state = processData(state, retry);
console.log('After retransmission: delivery attempts =', dataPackets(state).length,
  'receiver processing records =', state.replicas.receiver.protocol.processingHistory.length,
  'duplicate suppressed =', state.replicas.receiver.protocol.processingHistory.at(-1).duplicate,
  'application value =', state.replicas.receiver.value);

let recovery = sendReliable(createState(['sender', 'receiver']), {
  id: 'durable-cli', from: 'sender', to: 'receiver', payload: 2, unavailablePolicy: 'durable'
});
recovery = step(recovery, { type: 'crash', replica: 'receiver' });
recovery = arriveData(recovery, dataPackets(recovery)[0]);
recovery = step(recovery, { type: 'restart', replica: 'receiver' });
recovery = step(recovery, reliableActions(recovery).find(action => action.type === 'reliable-restore-inbox'));
recovery = step(recovery, reliableActions(recovery).find(action => action.type === 'reliable-process'));
console.log('Durable inbox recovery:', recovery.replicas.receiver.lifecycle,
  'processed value =', recovery.replicas.receiver.value,
  'durable processed records =', Object.keys(recovery.replicas.receiver.protocol.durable.processed).length);

let exhausted = sendReliable(createState(['sender', 'receiver'], null, { lossProbability: 1 }), {
  id: 'exhaust', from: 'sender', to: 'receiver', payload: 1, maxRetries: 1, initialDelay: 1, ackTimeout: 1
});
for (let count = 0; count < 8 && outbound(exhausted, 'sender', 'exhaust').status !== 'EXPIRED'; count++) {
  const next = reliableActions(exhausted);
  const timeout = next.find(action => action.type === 'reliable-timeout');
  const retrySend = next.find(action => action.type === 'reliable-retry-send');
  const tick = next.find(action => action.type === 'tick');
  if (timeout) exhausted = step(exhausted, timeout);
  else if (retrySend) exhausted = step(exhausted, retrySend);
  else if (tick) exhausted = step(exhausted, tick);
  else break;
}
console.log('Retry exhaustion:', outbound(exhausted, 'sender', 'exhaust').status,
  'delivery attempt packets =', dataPackets(exhausted).length);

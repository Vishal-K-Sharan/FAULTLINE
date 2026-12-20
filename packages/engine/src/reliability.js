/**
 * Replica-local reliable messaging. Network packets live in state.messages;
 * protocol knowledge lives only on its owning replica. The explorer can inspect
 * all replicas, but protocol transitions resolve records from the local owner.
 */
const clone = value => structuredClone(value);
const setPacketOutcome = (packet, outcome) => { packet.outcome = outcome; packet.lifecycle = outcome; };
const proto = replica => replica.protocol ??= {
  outbound: {}, inbox: [], processed: {}, processingHistory: [], pendingAcks: [],
  durable: { outbound: {}, inbox: [], processed: {}, processingHistory: [], pendingAcks: [] }
};
const ownerKey = (from, id) => JSON.stringify([from, id]);
const localOutbound = (state, key, owner) => state.replicas[owner]?.protocol?.outbound?.[key];
const persist = (replica, section, key, value, durable) => {
  const p = proto(replica);
  if (durable) {
    if (section === 'array') {
      const list = p.durable[key];
      if (!list.some(item => item.id === value.id)) list.push(clone(value));
      else p.durable[key] = list.map(item => item.id === value.id ? clone(value) : item);
    } else p.durable[key][section] = clone(value);
  }
};

/** Create a sender-owned outbound record and an in-flight DATA packet. */
export function sendReliable(state, options) {
  const { id, from, to, payload } = options;
  if (!state.replicas[from] || !state.replicas[to] || from === to) throw Error('invalid reliable endpoints');
  if (typeof id !== 'string' || !id || !Number.isFinite(payload)) throw Error('invalid reliable message');
  if (!state.replicas[from].online) throw Error('sender is offline');
  const key = ownerKey(from, id), sender = state.replicas[from], p = proto(sender);
  if (p.outbound[key]) throw Error('duplicate sender logical message id');
  const s = clone(state), local = proto(s.replicas[from]);
  const record = {
    key, id, from, to, payload, idempotencyKey: options.idempotencyKey ?? id,
    status: 'CREATED', retries: 0, maxRetries: options.maxRetries ?? 0,
    ackTimeout: options.ackTimeout ?? 3, backoff: options.backoff ?? 'fixed',
    initialDelay: options.initialDelay ?? 1, maxDelay: options.maxDelay ?? 16,
    retryAt: null, deadline: null, acknowledged: false,
    persistence: options.persistence ?? 'durable', unavailablePolicy: options.unavailablePolicy ?? 'durable',
    dedupPersistence: options.dedupPersistence ?? 'durable', effectPersistence: options.effectPersistence ?? 'durable',
    dedup: options.dedup ?? 'message', ackLoss: options.ackLoss ?? false,
    version: 1, attemptIds: []
  };
  local.outbound[key] = record;
  if (record.persistence === 'durable') local.durable.outbound[key] = clone(record);
  transmit(s, record, 'DATA');
  s.history.push({ type: 'reliable-send', message: clone(options), logicalKey: key });
  return s;
}

function transmit(state, record, kind, ackFor = null) {
  const from = kind === 'DATA' ? record.from : record.to;
  const to = kind === 'DATA' ? record.to : record.from;
  const link = state.network?.links?.[`${from}>${to}`], enabled = link?.enabled !== false;
  let random = state.network?.randomState ?? 1;
  random >>>= 0; random ^= random << 13; random ^= random >>> 17; random ^= random << 5;
  if (state.network) state.network.randomState = random >>> 0;
  const min = link?.minLatency ?? 0, max = link?.maxLatency ?? min;
  const latency = min + (max > min ? ((random >>> 0) % (max - min + 1)) : 0);
  const partitioned = state.partitions.some(partition => [partition.a, partition.b].sort().join('|') === [from, to].sort().join('|'));
  const lost = !enabled || partitioned || ((random >>> 0) / 4294967296) < (link?.lossProbability ?? 0);
  const number = record.retries + 1;
  const attemptId = kind === 'ACK'
    ? `${encodeURIComponent(record.from)}:${encodeURIComponent(record.id)}:ACK:${encodeURIComponent(ackFor ?? 'initial')}`
    : `${encodeURIComponent(record.from)}:${encodeURIComponent(record.id)}:${number}:DATA`;
  const packet = {
    id: state.messages.reduce((n, item) => Math.max(n, item.id ?? 0), 0) + 1,
    attemptId, logicalKey: record.key, messageId: record.id, from, to, kind,
    value: kind === 'DATA' ? clone(record.payload) : null,
    sentAt: state.clock, at: state.clock + latency, arrivalAt: state.clock + latency,
    actualArrival: null, outcome: lost ? 'LOST' : 'IN_TRANSIT', lifecycle: lost ? 'LOST' : 'IN_TRANSIT',
    link: `${from}>${to}`, latencyDecision: latency, lossDecision: lost, protocol: 'reliable'
  };
  if (kind === 'DATA') Object.assign(packet, {
    idempotencyKey: record.idempotencyKey, dedupMode: record.dedup,
    dedupPersistence: record.dedupPersistence, effectPersistence: record.effectPersistence,
    unavailablePolicy: record.unavailablePolicy, ackLoss: record.ackLoss
  });
  state.messages.push(packet);
  if (kind === 'DATA') {
    record.attemptIds.push(attemptId);
    record.deadline = state.clock + record.ackTimeout;
    record.retryAt = null;
    record.status = lost ? 'IN_TRANSIT' : 'IN_TRANSIT';
    record.version++;
    if (record.persistence === 'durable') proto(state.replicas[record.from]).durable.outbound[record.key] = clone(record);
  }
  return packet;
}

/** Return enabled local-protocol and virtual deadline transitions. */
export function reliableActions(state) {
  const actions = [], deadlines = [];
  const hasReliableState = state.messages.some(packet => packet.protocol === 'reliable') || Object.values(state.replicas).some(replica => Object.keys(replica.protocol?.outbound ?? {}).length > 0);
  if (!hasReliableState) return actions;
  for (const replica of Object.values(state.replicas)) {
    actions.push(replica.online ? { type: 'crash', replica: replica.id } : { type: 'restart', replica: replica.id });
    if (replica.online && replica.lifecycle === 'RUNNING_AFTER_RECOVERY') {
      for (const peer of Object.values(state.replicas)) if (peer.id !== replica.id && peer.online) {
        const current = proto(replica).processed, remote = proto(peer).processed;
        const conflicts = Object.keys(current).some(key => remote[key] && JSON.stringify(current[key]) !== JSON.stringify(remote[key]));
        const policies = conflicts ? ['prefer-peer', 'prefer-target'] : ['reject-conflicts'];
        for (const policy of policies) actions.push({ type: 'reliable-recovery-sync', replica: replica.id, peer: peer.id, policy });
      }
    }
    const p = proto(replica);
    for (const packet of state.messages) {
      if (packet.protocol !== 'reliable' || packet.to !== replica.id) continue;
      if (packet.outcome === 'IN_TRANSIT') {
        if (packet.arrivalAt <= state.clock) {
          if (packet.kind === 'DATA' || replica.online) actions.push(packet.kind === 'ACK'
            ? { type: 'reliable-ack-arrive', attemptId: packet.attemptId }
            : { type: 'reliable-arrive', attemptId: packet.attemptId });
          else actions.push({ type: 'reliable-ack-arrive', attemptId: packet.attemptId });
        } else deadlines.push(packet.arrivalAt);
      } else if (packet.kind === 'DATA' && packet.outcome === 'QUEUED_DURABLE' && replica.online) {
        actions.push({ type: 'reliable-restore-inbox', attemptId: packet.attemptId });
      } else if (packet.kind === 'ACK' && packet.outcome === 'QUEUED_DURABLE' && replica.online) {
        actions.push({ type: 'reliable-ack-arrive', attemptId: packet.attemptId });
      }
    }
    if (!replica.online) continue;
    for (const attemptId of p.inbox) {
      const packet = state.messages.find(item => item.attemptId === attemptId);
      if (packet?.kind === 'DATA' && packet.outcome === 'ARRIVED') actions.push({ type: 'reliable-process', attemptId });
    }
    for (const record of Object.values(p.outbound)) {
      if (record.acknowledged || record.status === 'EXPIRED') continue;
      if (record.status === 'RETRY_SCHEDULED') {
        if (record.retryAt <= state.clock) actions.push({ type: 'reliable-retry-send', logicalKey: record.key, replica: replica.id });
        else deadlines.push(record.retryAt);
      } else if (record.deadline <= state.clock) actions.push({ type: 'reliable-timeout', logicalKey: record.key, replica: replica.id });
      else deadlines.push(record.deadline);
    }
  }
  if (deadlines.length) {
    const next = Math.min(...deadlines);
    if (next > state.clock) actions.push({ type: 'tick', amount: next - state.clock });
  }
  return actions;
}

/** Apply one reliable transition, mutating only the participating local state and packet. */
export function reliableStep(state, event) {
  if (event.type === 'reliable-send') return sendReliable(state, event.message);
  const s = clone(state), packet = s.messages.find(item => item.attemptId === event.attemptId);
  if (event.type === 'reliable-arrive') {
    if (!packet || packet.protocol !== 'reliable' || packet.kind !== 'DATA' || packet.outcome !== 'IN_TRANSIT') throw Error('invalid data arrival');
    if (s.clock < packet.arrivalAt) throw Error('data arrival is before its virtual arrival time');
    const receiver = s.replicas[packet.to], p = proto(receiver);
    packet.actualArrival = s.clock;
    if (!receiver.online) {
      const outcome = packet.unavailablePolicy;
      if (outcome === 'durable' || outcome === 'volatile') {
        p.inbox.push(packet.attemptId); setPacketOutcome(packet, outcome === 'durable' ? 'QUEUED_DURABLE' : 'QUEUED_VOLATILE');
        if (outcome === 'durable') persist(receiver, 'array', 'inbox', { id: packet.attemptId }, true);
      } else setPacketOutcome(packet, 'REJECTED');
    } else {
      setPacketOutcome(packet, 'ARRIVED'); p.inbox.push(packet.attemptId);
    }
  } else if (event.type === 'reliable-process') {
    if (!packet || packet.kind !== 'DATA' || packet.outcome !== 'ARRIVED') throw Error('invalid data processing');
    const receiver = s.replicas[packet.to];
    if (!receiver.online || !proto(receiver).inbox.includes(packet.attemptId)) throw Error('receiver does not own this inbox entry');
    const p = proto(receiver);
    const dedupKey = packet.dedupMode === 'key' ? JSON.stringify([packet.from, packet.idempotencyKey]) : packet.logicalKey;
    const duplicate = packet.dedupMode !== 'none' && Boolean(p.processed[dedupKey]);
    if (!duplicate) {
      receiver.value = (receiver.value ?? 0) + packet.value;
      if (packet.effectPersistence === 'durable') receiver.durableState = clone(receiver.value);
      p.processed[dedupKey] = { logicalKey: packet.logicalKey, attemptId: packet.attemptId, at: s.clock };
      p.processingHistory.push({ logicalKey: packet.logicalKey, attemptId: packet.attemptId, duplicate: false, at: s.clock });
      if (packet.dedupPersistence !== 'volatile') p.durable.processed[dedupKey] = clone(p.processed[dedupKey]);
    } else p.processingHistory.push({ logicalKey: packet.logicalKey, attemptId: packet.attemptId, duplicate: true, at: s.clock });
    p.inbox = p.inbox.filter(id => id !== packet.attemptId);
    p.durable.inbox = p.durable.inbox.filter(item => item.id !== packet.attemptId);
    setPacketOutcome(packet, 'PROCESSED'); packet.duplicate = duplicate;
    if (packet.dedupPersistence !== 'volatile') p.durable.processingHistory = clone(p.processingHistory);
    const ack = transmit(s, { from: packet.from, to: packet.to, id: packet.messageId, key: packet.logicalKey, attemptIds: [] }, 'ACK', packet.attemptId);
    ack.relatedAttemptId = packet.attemptId;
    if (packet.ackLoss && ack.outcome !== 'LOST') { ack.outcome = 'LOST'; ack.lifecycle = 'LOST'; ack.lossDecision = true; }
    p.pendingAcks.push(ack.attemptId);
    if (packet.dedupPersistence !== 'volatile') p.durable.pendingAcks = clone(p.pendingAcks);
  } else if (event.type === 'reliable-ack-arrive') {
    if (!packet || packet.kind !== 'ACK' || packet.protocol !== 'reliable') throw Error('invalid acknowledgement');
    if (packet.outcome === 'ACKNOWLEDGED') packet.duplicate = true;
    else {
      if (!['IN_TRANSIT', 'QUEUED_DURABLE'].includes(packet.outcome) || (packet.outcome === 'IN_TRANSIT' && s.clock < packet.arrivalAt)) throw Error(s.clock < packet.arrivalAt ? 'acknowledgement arrival is before its virtual arrival time' : 'invalid acknowledgement');
      const sender = s.replicas[packet.to], p = proto(sender), record = p.outbound[packet.logicalKey];
      if (!sender.online) {
        const policy = record?.unavailablePolicy ?? 'durable';
        if (policy === 'durable') { packet.outcome = 'QUEUED_DURABLE'; packet.lifecycle = 'QUEUED_DURABLE'; if (!p.durable.inbox.some(item => item.id === packet.attemptId)) p.durable.inbox.push({ id: packet.attemptId }); }
        else if (policy === 'volatile') { packet.outcome = 'QUEUED_VOLATILE'; packet.lifecycle = 'QUEUED_VOLATILE'; p.inbox.push(packet.attemptId); }
        else { packet.outcome = 'REJECTED'; packet.lifecycle = 'REJECTED'; }
      } else {
        if (!record) { packet.actualArrival = s.clock; packet.outcome = 'UNMATCHED'; packet.lifecycle = 'UNMATCHED'; }
        else {
          packet.actualArrival = s.clock; packet.outcome = 'ACKNOWLEDGED'; packet.lifecycle = 'ACKNOWLEDGED';
          record.acknowledged = true; record.status = 'ACKNOWLEDGED'; record.retryAt = null; record.version++;
        }
        p.inbox = p.inbox.filter(id => id !== packet.attemptId);
        p.durable.inbox = p.durable.inbox.filter(item => item.id !== packet.attemptId);
        if (record?.persistence === 'durable') p.durable.outbound[packet.logicalKey] = clone(record);
      }
    }
  } else if (event.type === 'reliable-restore-inbox') {
    if (!packet || packet.kind !== 'DATA' || packet.outcome !== 'QUEUED_DURABLE' || !s.replicas[packet.to].online) throw Error('invalid durable inbox restoration');
    setPacketOutcome(packet, 'ARRIVED');
  } else if (event.type === 'reliable-timeout') {
    const record = localOutbound(s, event.logicalKey, event.replica);
    if (!record || record.from !== event.replica || !s.replicas[record.from].online || record.acknowledged || record.status === 'RETRY_SCHEDULED') throw Error('invalid timeout');
    if (s.clock < record.deadline) throw Error('timeout is before its virtual deadline');
    if (record.retries >= record.maxRetries) { record.status = 'EXPIRED'; record.version++; }
    else {
      record.retries++;
      const delay = Math.min(record.maxDelay, record.initialDelay * (record.backoff === 'exponential' ? 2 ** (record.retries - 1) : 1));
      record.retryAt = s.clock + delay; record.status = 'RETRY_SCHEDULED'; record.version++;
    }
    if (record.persistence === 'durable') proto(s.replicas[record.from]).durable.outbound[record.key] = clone(record);
  } else if (event.type === 'reliable-retry-send') {
    const record = localOutbound(s, event.logicalKey, event.replica);
    if (!record || !s.replicas[record.from].online || record.acknowledged || record.status !== 'RETRY_SCHEDULED') throw Error('retry was cancelled');
    if (s.clock < record.retryAt) throw Error('retry send is before its virtual retry time');
    transmit(s, record, 'DATA');
  } else if (event.type === 'reliable-recovery-sync') {
    const target = s.replicas[event.replica], peer = s.replicas[event.peer];
    if (!target?.online || target.lifecycle !== 'RUNNING_AFTER_RECOVERY' || !peer?.online || target.id === peer.id) throw Error('invalid recovery synchronization');
    const tp = proto(target), pp = proto(peer), policy = event.policy ?? 'reject-conflicts';
    if (!['reject-conflicts', 'prefer-peer', 'prefer-target'].includes(policy)) throw Error('unknown synchronization policy');
    const conflicts = Object.keys(tp.processed).filter(key => pp.processed[key] && JSON.stringify(tp.processed[key]) !== JSON.stringify(pp.processed[key]));
    if (conflicts.length && policy === 'reject-conflicts') throw Error('conflicting processed-message metadata');
    for (const [key, value] of Object.entries(pp.processed)) {
      if (!tp.processed[key] || policy === 'prefer-peer') tp.processed[key] = clone(value);
    }
    tp.durable.processed = clone(tp.processed);
    target.history.push({ type: 'recovery-sync', peer: peer.id, policy, conflicts, at: s.clock });
  } else throw Error('unsupported reliability event');
  s.history.push(clone(event));
  return s;
}

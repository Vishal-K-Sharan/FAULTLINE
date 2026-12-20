import http from 'node:http';
import { readFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import path from 'node:path';
import { exploreBuggyBooking, correctedBooking, initialBookingState, bookingInvariant } from '../../packages/examples/src/booking.js';
import { investigateFailure } from '../../packages/engine/src/investigation.js';
import { replay, hashState, explore } from '../../packages/engine/src/engine.js';

const root = path.join(path.dirname(fileURLToPath(import.meta.url)), 'public');
const history = [];
let nextId = 1;
const totals = { runs: 0, statesExplored: 0, failures: 0 };

export function run(mode = 'defective') {
  if (mode === 'corrected') {
    const state = correctedBooking();
    const initial = initialBookingState();
    const result = explore({ initial, actions: current => { const event = state.history[current.history.length]; return event ? [event] : []; }, property: bookingInvariant, maxDepth: state.history.length, maxStates: state.history.length + 1 });
    return { mode, violated: !bookingInvariant(state), state, events: state.history, statistics: { statesExplored: result.statesExplored, failures: result.failures.length, termination: result.termination }, initial, original: state.history, minimized: [], fingerprint: hashState(state) };
  }
  if (mode !== 'defective') throw new TypeError('mode must be defective or corrected');
  const { initial, result, property } = exploreBuggyBooking();
  const found = result.failures[0];
  if (!found) throw new Error('booking invariant failure not found');
  const failure = investigateFailure({ initial, schedule: found.path, invariantId: 'booking-exclusive-equipment-timeslot', description: 'confirmed_bookings(equipment, timeslot) <= 1', property });
  const state = replay(initial, failure.schedule);
  return { mode, violated: true, state, events: failure.schedule, statistics: { statesExplored: result.statesExplored, failures: result.failures.length, termination: result.termination }, initial, original: failure.schedule, minimized: failure.minimizedSchedule, minimization: failure.minimization, failure, fingerprint: hashState(state) };
}

function evidenceFor(result) {
  return {
    runId: result.id,
    timestamp: result.createdAt,
    mode: result.mode,
    invariant: { id: 'booking-exclusive-equipment-timeslot', description: 'confirmed_bookings(equipment, timeslot) <= 1' },
    verdict: result.violated ? 'VIOLATION' : 'PASS',
    statistics: result.statistics,
    originalSchedule: result.original ?? result.events ?? [],
    minimizedSchedule: result.minimization ? (result.minimized ?? []) : null,
    minimization: result.minimization ?? null,
    finalStateFingerprint: result.fingerprint ?? hashState(result.state),
    failure: result.failure ? {
      id: result.failure.id,
      invariant: result.failure.invariant,
      affectedReplicas: result.failure.affectedReplicas,
      firstViolationEventIndex: result.failure.firstViolationEventIndex,
      firstViolationEvent: Number.isInteger(result.failure.firstViolationEventIndex) ? (result.original ?? [])[result.failure.firstViolationEventIndex] ?? null : null,
      relevantFingerprints: result.failure.fingerprints,
      facts: result.failure.facts,
      inference: result.failure.inference
    } : null,
    note: result.violated ? undefined : 'No counterexample was found in the checked execution.'
  };
}

export function evidenceMarkdown(evidence) {
  const lines = [
    '# FAULTLINE execution evidence', '',
    `- Run ID: ${evidence.runId}`,
    `- Timestamp: ${evidence.timestamp}`,
    `- Mode: ${evidence.mode}`,
    `- Invariant: ${evidence.invariant.description}`,
    `- Verdict: ${evidence.verdict}`,
    `- States explored: ${evidence.statistics.statesExplored}`,
    `- Failures found: ${evidence.statistics.failures}`,
    `- Termination: ${evidence.statistics.termination}`,
    `- Final state fingerprint: ${evidence.finalStateFingerprint}`
  ];
  if (evidence.failure) {
    lines.push('', '## Failure details', '', `- Failure ID: ${evidence.failure.id}`, `- Affected replicas: ${(evidence.failure.affectedReplicas ?? []).join(', ') || 'not recorded'}`, `- First violation event index: ${evidence.failure.firstViolationEventIndex}`, '', '### First violation event', '', '```json', JSON.stringify(evidence.failure.firstViolationEvent, null, 2), '```', '', '### Relevant fingerprints', '', '```json', JSON.stringify(evidence.failure.relevantFingerprints, null, 2), '```', '', '### Recorded facts and inferred explanation', '', 'Recorded facts:', '', '```json', JSON.stringify(evidence.failure.facts, null, 2), '```', '', 'Inferred explanation:', '', '```json', JSON.stringify(evidence.failure.inference, null, 2), '```');
  } else {
    lines.push('', evidence.note);
  }
  lines.push('', '## Original schedule', '', '```json', JSON.stringify(evidence.originalSchedule, null, 2), '```');
  if (evidence.minimizedSchedule !== null) lines.push('', '## Minimized schedule', '', '```json', JSON.stringify(evidence.minimizedSchedule, null, 2), '```');
  if (evidence.minimization) lines.push('', '## Minimization', '', '```json', JSON.stringify(evidence.minimization, null, 2), '```');
  return lines.join('\n') + '\n';
}

function json(res, status, value) {
  const body = JSON.stringify(value);
  res.writeHead(status, { 'content-type': 'application/json; charset=utf-8', 'content-length': Buffer.byteLength(body), 'cache-control': 'no-store' });
  res.end(body);
}

async function readJson(req, limit = 2_000_000) {
  let raw = '';
  for await (const chunk of req) {
    raw += chunk;
    if (raw.length > limit) throw Object.assign(new Error('request body too large'), { status: 413 });
  }
  try { return JSON.parse(raw || '{}'); } catch { throw Object.assign(new Error('request body must be valid JSON'), { status: 400 }); }
}

export function createWorkbenchServer() {
  return http.createServer(async (req, res) => {
    try {
      const url = new URL(req.url, 'http://127.0.0.1');
      if (req.method === 'GET' && url.pathname === '/api/health') return json(res, 200, { ready: true });
      if (req.method === 'GET' && url.pathname === '/api/stats') return json(res, 200, { ...totals, recent: history.length });
      if (req.method === 'GET' && url.pathname === '/api/results') return json(res, 200, { results: history.slice(-10).reverse().map(({ id, mode, violated, statistics, createdAt }) => ({ id, mode, violated, statistics, createdAt })) });
      if (req.method === 'GET' && url.pathname.startsWith('/api/results/')) {
        const remainder = url.pathname.slice('/api/results/'.length);
        const exportMatch = remainder.match(/^([a-zA-Z0-9-]+)\/export$/);
        if (exportMatch) {
          const format = url.searchParams.get('format');
          if (!['json', 'markdown'].includes(format)) return json(res, 400, { error: 'format must be json or markdown' });
          const result = history.find(x => x.id === exportMatch[1]);
          if (!result) return json(res, 404, { error: 'result not found' });
          const evidence = evidenceFor(result);
          const body = format === 'json' ? JSON.stringify(evidence, null, 2) + '\n' : evidenceMarkdown(evidence);
          const extension = format === 'json' ? 'json' : 'md';
          const contentType = format === 'json' ? 'application/json; charset=utf-8' : 'text/markdown; charset=utf-8';
          res.writeHead(200, { 'content-type': contentType, 'content-length': Buffer.byteLength(body), 'content-disposition': `attachment; filename="faultline-${result.id}.${extension}"`, 'cache-control': 'no-store' });
          return res.end(body);
        }
        const result = history.find(x => x.id === remainder);
        return result ? json(res, 200, result) : json(res, 404, { error: 'result not found' });
      }
      if (req.method === 'GET' && url.pathname === '/api/run') {
        const mode = url.searchParams.get('mode') ?? 'defective';
        if (!['defective', 'corrected'].includes(mode)) return json(res, 400, { error: 'mode must be defective or corrected' });
        const result = { id: `run-${nextId++}`, createdAt: new Date().toISOString(), ...run(mode) };
        history.push(result);
        totals.runs++;
        totals.statesExplored += result.statistics.statesExplored;
        totals.failures += result.statistics.failures;
        if (history.length > 20) history.shift();
        return json(res, 200, result);
      }
      if (req.method === 'GET' && url.pathname.startsWith('/api/replicas/')) {
        const result = history.find(x => x.id === url.pathname.slice('/api/replicas/'.length));
        return result ? json(res, 200, { replicas: result.state.replicas, fingerprint: hashState(result.state) }) : json(res, 404, { error: 'result not found' });
      }
      if (req.method === 'GET' && url.pathname.startsWith('/api/failures/')) {
        const result = history.find(x => x.id === url.pathname.slice('/api/failures/'.length));
        return result ? json(res, 200, { failure: result.failure ?? null, original: result.original, minimized: result.minimized, minimization: result.minimization ?? null }) : json(res, 404, { error: 'result not found' });
      }
      if (req.method === 'POST' && url.pathname === '/api/replay') {
        const body = await readJson(req);
        if (!body.initial || typeof body.initial !== 'object' || !body.initial.replicas || typeof body.initial.replicas !== 'object' || Array.isArray(body.initial.replicas) || !Array.isArray(body.schedule) || body.schedule.length > 20000 || !Number.isSafeInteger(body.index) || body.index < 0 || body.index > body.schedule.length) return json(res, 400, { error: 'initial state, schedule (up to 20,000 events), and an in-range integer index are required' });
        try {
          const state = replay(body.initial, body.schedule.slice(0, body.index));
          return json(res, 200, { state, index: body.index, fingerprint: hashState(state) });
        } catch (error) { return json(res, 400, { error: `invalid replay: ${error.message}` }); }
      }
      if (req.method === 'GET') {
        const assets = new Map([['/', ['index.html', 'text/html; charset=utf-8']], ['/index.html', ['index.html', 'text/html; charset=utf-8']], ['/app.js', ['app.js', 'text/javascript; charset=utf-8'],], ['/style.css', ['style.css', 'text/css; charset=utf-8']]]);
        const asset = assets.get(url.pathname);
        if (!asset) return json(res, 404, { error: 'route not found' });
        const body = await readFile(path.join(root, asset[0]));
        res.writeHead(200, { 'content-type': asset[1], 'content-length': body.length, 'cache-control': 'no-store' });
        return res.end(body);
      }
      return json(res, 405, { error: 'method not allowed' });
    } catch (error) {
      if (!res.headersSent) json(res, error.status ?? 500, { error: error.message });
      else res.destroy(error);
    }
  });
}

const port = Number(process.env.PORT ?? 4173);
const server = createWorkbenchServer();
if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) server.listen(port, '127.0.0.1', () => console.log(`FAULTLINE workbench listening at http://127.0.0.1:${port}`));

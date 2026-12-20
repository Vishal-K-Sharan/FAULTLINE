const $ = id => document.getElementById(id);
const ui = { result: null, initial: null, original: [], minimized: [], schedule: [], index: 0, timer: null, busy: false };

async function request(url, options) {
  const response = await fetch(url, options);
  const value = await response.json();
  if (!response.ok) throw new Error(value.error || `Request failed (${response.status})`);
  return value;
}
function notice(message, kind = 'info') { const box = $('notice'); box.textContent = message; box.className = `notice ${kind}`; }
function clearNotice() { $('notice').className = 'notice hidden'; }
function setBusy(busy) {
  ui.busy = busy;
  for (const id of ['run', 'runCorrected', 'newRun', 'refresh']) $(id).disabled = busy;
  $('downloadJson').disabled = busy || !ui.result; $('downloadMarkdown').disabled = busy || !ui.result;
  $('run').textContent = busy ? '◌ Exploring…' : '▶ Run defective';
  $('runCorrected').textContent = busy ? '◌ Running…' : 'Run corrected';
}
function escaped(value) { return String(value).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]); }
function stopPlayback() { if (ui.timer) clearInterval(ui.timer); ui.timer = null; $('play').textContent = '▶ Play'; }
function showEmpty() {
  ui.result = null; ui.initial = null; ui.original = []; ui.minimized = []; ui.schedule = []; ui.index = 0;
  for (const id of ['states', 'failures', 'minEvents', 'originalCount', 'minCount']) $(id).textContent = '—';
  $('removed').textContent = 'run simulation to inspect'; $('removeText').textContent = 'Counterexample details appear after exploration.';
  $('eventCount').textContent = '0 EVENTS'; $('events').className = 'events empty'; $('events').textContent = 'No execution yet. Start a simulation to populate the timeline.';
  $('eventDetail').textContent = 'No event selected.'; $('state').textContent = 'No state loaded.'; $('resultText').textContent = 'Run the scenario to ask the engine to explore schedules.';
  $('involved').textContent = ''; $('verdict').textContent = 'NOT RUN'; $('verdict').className = 'badge muted'; $('preserved').textContent = 'WAITING'; $('preserved').className = 'badge muted'; $('replayStatus').textContent = 'Ready';
  $('failureJson').textContent = 'No failure evidence loaded.'; $('stepLabel').textContent = 'Step 0'; $('scrub').value = 0; $('scrub').max = 0;
  $('replayOriginal').disabled = true; $('replayMin').disabled = true;
  $('selectedRun').textContent = 'No execution selected'; $('downloadJson').disabled = true; $('downloadMarkdown').disabled = true;
}
async function loadRecent() {
  const { results } = await request('/api/results');
  const host = $('recentRuns');
  if (!results.length) { host.className = 'recentRuns empty'; host.textContent = 'No executions recorded in this server session.'; return; }
  host.className = 'recentRuns';
  host.innerHTML = results.map(r => `<button class="recentRun" data-run="${escaped(r.id)}"><b>${escaped(r.mode)}</b><span>${r.violated ? 'VIOLATION' : 'PASS'} · ${r.statistics.statesExplored} states</span><small>${escaped(new Date(r.createdAt).toLocaleTimeString())}</small></button>`).join('');
  host.querySelectorAll('[data-run]').forEach(button => button.addEventListener('click', () => loadResult(button.dataset.run)));
}
async function loadStats() {
  const stats = await request('/api/stats');
  $('states').textContent = stats.statesExplored;
  $('failures').textContent = stats.failures;
}
async function loadResult(id) {
  if (ui.busy) return;
  try { const result = await request('/api/results/' + encodeURIComponent(id)); await displayResult(result); await loadStats(); notice(`Loaded recorded execution ${result.id}.`, 'success'); }
  catch (error) { notice(`Could not load execution: ${error.message}`, 'error'); }
}
async function run(mode) {
  if (ui.busy) return;
  stopPlayback(); clearNotice(); setBusy(true); $('resultText').textContent = `Running the ${mode} scenario in the engine…`;
  try { const result = await request('/api/run?mode=' + encodeURIComponent(mode)); await displayResult(result); notice(`${mode === 'defective' ? 'Exploration completed' : 'Corrected scenario completed'} from engine run ${result.id}.`, result.violated ? 'error' : 'success'); await Promise.all([loadRecent(), loadStats()]); }
  catch (error) { $('resultText').textContent = `Simulation failed: ${error.message}`; notice(`Simulation failed: ${error.message}`, 'error'); }
  finally { setBusy(false); }
}
async function displayResult(result) {
  ui.result = result; ui.initial = result.initial; ui.original = result.original ?? result.events ?? []; ui.minimized = result.minimized ?? []; ui.schedule = [...ui.original]; ui.index = 0;
  $('selectedRun').textContent = `Selected: ${result.id} · ${result.mode}`; $('downloadJson').disabled = false; $('downloadMarkdown').disabled = false;
  $('states').textContent = result.statistics.statesExplored; $('failures').textContent = result.statistics.failures; $('verdict').textContent = result.violated ? 'VIOLATION FOUND' : 'PASS'; $('verdict').className = 'badge ' + (result.violated ? 'danger' : 'success');
  $('resultText').textContent = result.violated ? 'The engine found conflicting confirmed bookings for the same exclusive equipment and time slot.' : 'The authoritative coordinator confirmed one request and rejected the competing booking.';
  $('involved').textContent = result.violated ? 'Affected replicas · ' + (result.failure?.affectedReplicas?.join(' · ') || 'not reported') : 'No conflicting confirmed bookings';
  $('originalCount').textContent = ui.original.length; $('minCount').textContent = result.minimization ? ui.minimized.length : '—'; $('minEvents').textContent = result.minimization ? ui.minimized.length : '—';
  $('removed').textContent = result.minimization ? `${result.minimization.eventsRemoved} events removed` : 'not minimized';
  $('removeText').textContent = result.minimization ? `Invariant preserved · ${result.minimization.candidateReplays} candidate replays · bounded minimization` : 'Corrected strategy passed the checked invariant; no counterexample was minimized.';
  $('preserved').textContent = result.violated ? 'INVARIANT PRESERVED' : 'PASS'; $('preserved').className = 'badge ' + (result.violated ? 'success' : 'muted');
  $('eventCount').textContent = `${ui.schedule.length} EVENTS`;
  $('replayOriginal').disabled = ui.original.length === 0; $('replayMin').disabled = !result.minimization || ui.minimized.length === 0;
  $('failureJson').textContent = JSON.stringify({ id: result.id, invariant: result.failure?.invariant, affectedReplicas: result.failure?.affectedReplicas ?? [], original: ui.original, minimized: ui.minimized, minimization: result.minimization ?? null }, null, 2);
  updateTopology(result.state); renderEvents(); await renderReplay(); $('replayStatus').textContent = result.violated ? 'Reproducible' : 'Pass';
}
async function downloadEvidence(format) {
  if (!ui.result || ui.busy) return;
  const button = format === 'json' ? $('downloadJson') : $('downloadMarkdown');
  const originalLabel = button.textContent;
  button.disabled = true; button.textContent = 'Preparing…';
  try {
    const response = await fetch(`/api/results/${encodeURIComponent(ui.result.id)}/export?format=${encodeURIComponent(format)}`);
    if (!response.ok) {
      let message = `Export failed (${response.status})`;
      try { message = (await response.json()).error ?? message; } catch {}
      throw new Error(message);
    }
    const blob = await response.blob();
    const name = response.headers.get('content-disposition')?.match(/filename="([a-zA-Z0-9._-]+)"/)?.[1] ?? `faultline-${ui.result.id}.${format === 'json' ? 'json' : 'md'}`;
    const objectUrl = URL.createObjectURL(blob); const link = document.createElement('a'); link.href = objectUrl; link.download = name; link.click(); setTimeout(() => URL.revokeObjectURL(objectUrl), 1000);
    notice(`${format.toUpperCase()} evidence downloaded for ${ui.result.id}.`, 'success');
  } catch (error) { notice(`Could not export selected execution: ${error.message}`, 'error'); }
  finally { button.disabled = !ui.result; button.textContent = originalLabel; }
}
function updateTopology(state) {
  const partitions = state?.partitions ?? [];
  $('networkStatus').textContent = partitions.length ? `Partitioned · ${partitions.map(p => `${p.a} ↔ ${p.b}`).join(', ')}` : state ? 'Connected · no active partition' : 'Awaiting an execution';
  $('networkDot').className = 'dot ' + (partitions.length ? 'red' : 'green');
  document.querySelectorAll('.node').forEach(node => {
    const replica = state?.replicas?.[node.dataset.replica];
    node.classList.toggle('offline', replica ? !replica.online : false);
    const lifecycle = replica?.lifecycle ?? 'replica · offline capable';
    node.querySelector('span').textContent = replica ? `${lifecycle} · clock ${replica.localClock}` : lifecycle;
  });
}
function renderEvents() {
  const host = $('events');
  if (!ui.schedule.length) { host.className = 'events empty'; host.textContent = 'No events in this execution.'; return; }
  host.className = 'events';
  host.innerHTML = ui.schedule.map((event, i) => `<button class="event ${i === ui.index - 1 ? 'selected' : ''}" data-index="${i}"><span class="num">${String(i + 1).padStart(2, '0')}</span><span><b>${escaped(event.type)}</b><small>${escaped([event.replica ?? event.a ?? '', event.b ? `↔ ${event.b}` : '', event.requestId ?? '', event.equipment ?? '', event.timeslot ?? ''].filter(Boolean).join(' · '))}</small></span><em>event ${i + 1}</em></button>`).join('');
  host.querySelectorAll('.event').forEach(button => button.addEventListener('click', async () => { ui.index = Number(button.dataset.index) + 1; $('eventDetail').textContent = JSON.stringify(ui.schedule[ui.index - 1], null, 2); await renderReplay(); renderEvents(); }));
}
async function renderReplay() {
  if (!ui.result) return;
  $('scrub').max = ui.schedule.length; $('scrub').value = ui.index; $('stepLabel').textContent = `Step ${ui.index} / ${ui.schedule.length}`;
  try {
    const response = await request('/api/replay', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ initial: ui.initial, schedule: ui.schedule, index: ui.index }) });
    $('state').textContent = JSON.stringify({ clock: response.state.clock, replicas: response.state.replicas, bookings: response.state.bookings, fingerprint: response.fingerprint }, null, 2); updateTopology(response.state);
    if (ui.index > 0) $('eventDetail').textContent = JSON.stringify(ui.schedule[ui.index - 1], null, 2);
  } catch (error) { $('state').textContent = `Replay failed: ${error.message}`; notice(`Replay failed: ${error.message}`, 'error'); }
}
function navigate(section) {
  document.querySelectorAll('.tab').forEach(tab => tab.classList.toggle('active', tab.dataset.tab === section));
  document.querySelectorAll('[data-nav]').forEach(button => button.classList.toggle('active', button.dataset.nav === section));
  $('replayPanel').classList.toggle('hidden', section !== 'replay'); $('failurePanel').classList.toggle('hidden', section !== 'failure');
  if (section === 'replay') $('replayPanel').scrollIntoView({ behavior: 'smooth', block: 'nearest' });
  if (section === 'failure') $('failurePanel').scrollIntoView({ behavior: 'smooth', block: 'nearest' });
}
async function showFailure() {
  navigate('failure');
  if (!ui.result) { $('failureJson').textContent = 'No failure evidence yet. Run the defective booking scenario first.'; return; }
  try { const report = await request('/api/failures/' + encodeURIComponent(ui.result.id)); $('failureJson').textContent = report.failure ? JSON.stringify(report, null, 2) : 'The selected execution passed the invariant. There is no failure counterexample for this run.'; }
  catch (error) { notice(`Could not load failure evidence: ${error.message}`, 'error'); }
}
function selectSchedule(which) {
  if (!ui.result) { notice('Run a scenario before starting replay.', 'error'); return; }
  stopPlayback(); ui.schedule = [...(which === 'minimized' ? ui.minimized : ui.original)]; ui.index = 0;
  $('replayMeta').textContent = which === 'minimized' ? 'Replaying minimized counterexample from engine report' : 'Replaying original engine execution';
  $('eventDetail').textContent = 'No event selected.'; $('eventCount').textContent = `${ui.schedule.length} EVENTS`; navigate('replay'); renderEvents(); renderReplay();
}
function setIndex(value) { ui.index = Math.max(0, Math.min(ui.schedule.length, value)); $('eventDetail').textContent = ui.index ? JSON.stringify(ui.schedule[ui.index - 1], null, 2) : 'No event selected.'; renderReplay(); renderEvents(); }

document.querySelectorAll('.tab').forEach(button => button.addEventListener('click', () => button.dataset.tab === 'failure' ? showFailure() : navigate(button.dataset.tab)));
document.querySelectorAll('[data-nav]').forEach(button => button.addEventListener('click', () => button.dataset.nav === 'overview' ? navigate('overview') : button.dataset.nav === 'failure' ? showFailure() : navigate('replay')));
$('run').addEventListener('click', () => run('defective'));
$('runCorrected').addEventListener('click', () => run('corrected'));
$('downloadJson').addEventListener('click', () => downloadEvidence('json'));
$('downloadMarkdown').addEventListener('click', () => downloadEvidence('markdown'));
$('newRun').addEventListener('click', () => { if (ui.busy) return; stopPlayback(); navigate('overview'); clearNotice(); showEmpty(); updateTopology(null); notice('Ready for a new simulation. Previous runs remain available under Recent executions.', 'success'); });
$('refresh').addEventListener('click', async () => { try { await Promise.all([loadRecent(), loadStats()]); notice('Execution history and simulation statistics refreshed from the workbench server.', 'success'); } catch (error) { notice(`Could not refresh results: ${error.message}`, 'error'); } });
$('showFailure').addEventListener('click', showFailure);
$('backOverview').addEventListener('click', () => navigate('overview'));
$('replayOriginal').addEventListener('click', () => selectSchedule('original'));
$('replayMin').addEventListener('click', () => selectSchedule('minimized'));
$('forward').addEventListener('click', () => setIndex(ui.index + 1));
$('back').addEventListener('click', () => setIndex(ui.index - 1));
$('reset').addEventListener('click', () => { stopPlayback(); setIndex(0); });
$('scrub').addEventListener('input', event => setIndex(Number(event.target.value)));
$('play').addEventListener('click', () => {
  if (ui.timer) { stopPlayback(); return; }
  if (!ui.result) { notice('Run a scenario before starting replay.', 'error'); return; }
  if (ui.index >= ui.schedule.length) setIndex(0);
  $('play').textContent = 'Ⅱ Pause';
  ui.timer = setInterval(() => { if (ui.index >= ui.schedule.length) { stopPlayback(); return; } setIndex(ui.index + 1); }, 650);
});
Promise.all([loadRecent(), loadStats()]).catch(error => notice(`Could not load workbench data: ${error.message}`, 'error'));

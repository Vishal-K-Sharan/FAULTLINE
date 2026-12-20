import { createHash, randomUUID } from 'node:crypto';
import { replay, hashState } from './engine.js';

/** Delta-debug a schedule. Result is 1-minimal only when the budget completes. */
export function minimizeCounterexample({initial,schedule,property,maxAttempts=1000}) {
  const original=[...schedule];
  if(property(replay(initial,original))) throw new Error('original schedule does not violate target invariant');
  let current=original, attempts=0, granularity=2;
  while(current.length>=2&&attempts<maxAttempts){const size=Math.ceil(current.length/granularity);let reduced=false;
    for(let start=0;start<current.length&&attempts<maxAttempts;start+=size){const candidate=current.filter((_,i)=>i<start||i>=start+size);attempts++;let reproduces=false;try{reproduces=!property(replay(initial,candidate));}catch{reproduces=false;}if(reproduces){current=candidate;granularity=Math.max(2,granularity-1);reduced=true;break;}}
    if(!reduced){if(granularity>=current.length)break;granularity=Math.min(current.length,granularity*2);}
  }
  const budgetExhausted=attempts>=maxAttempts;
  return {schedule:current,originalLength:original.length,minimizedLength:current.length,eventsRemoved:original.length-current.length,candidateReplays:attempts,budgetExhausted,globallyMinimal:false,oneMinimal:!budgetExhausted&&current.length<2};
}
export function investigateFailure({initial,schedule,invariantId,description,property,seed=null}) {
  const originalState=replay(initial,schedule);if(property(originalState))throw new Error('schedule does not violate invariant');
  const minimized=minimizeCounterexample({initial,schedule,property});const failed=replay(initial,minimized.schedule);
  let prefix=initial,firstViolation=null;for(let i=0;i<schedule.length;i++){prefix=replay(initial,schedule.slice(0,i+1));if(!property(prefix)){firstViolation=i;break;}}
  const affectedReplicas=[...new Set([...Object.keys(failed.replicas).filter(id=>!Object.is(failed.replicas[id].value,initial.replicas[id]?.value)||!failed.replicas[id].online),...Object.values(failed.bookings??{}).filter(b=>b.status==='CONFIRMED').map(b=>b.replica)])];
  return {id:randomUUID(),invariant:{id:invariantId,description},affectedReplicas,initial,schedule:[...schedule],minimizedSchedule:minimized.schedule,seed,firstViolationEventIndex:firstViolation,fingerprints:{initial:hashState(initial),originalFailure:hashState(originalState),minimizedFailure:hashState(failed)},minimization:minimized,replay:{deterministic:true,engine:'FAULTLINE native deterministic event replay'},facts:{eventCount:schedule.length,finalClock:failed.clock},inference:{rootCause:'Concurrent state changes were accepted before communication could reconcile them.',confidence:'inferred'}};
}
export function exportJson(failure){return JSON.stringify({format:'faultline-failure-v1',failure},null,2);}
export function loadReproduction(json){const data=JSON.parse(json);if(data.format!=='faultline-failure-v1'||!data.failure?.initial||!Array.isArray(data.failure.minimizedSchedule))throw new Error('unsupported or invalid reproduction');return data.failure;}
export function failureMarkdown(f){return `# FAULTLINE failure ${f.id}\n\n- Invariant: **${f.invariant.id}** — ${f.invariant.description}\n- Affected replicas: ${f.affectedReplicas.join(', ')||'none'}\n- First violation event index: ${f.firstViolationEventIndex}\n- Events: ${f.schedule.length} original, ${f.minimizedSchedule.length} minimized (${f.minimization.eventsRemoved} removed)\n- Candidate replays: ${f.minimization.candidateReplays}; globally minimal: no\n- Initial fingerprint: \`${f.fingerprints.initial}\`\n- Failure fingerprint: \`${f.fingerprints.originalFailure}\`\n\n## Original history\n\n\`\`\`json\n${JSON.stringify(f.schedule,null,2)}\n\`\`\`\n\n## Minimized history\n\n\`\`\`json\n${JSON.stringify(f.minimizedSchedule,null,2)}\n\`\`\`\n\n## Recorded facts and inferred explanation\n\nRecorded event history and fingerprints are engine facts. Root cause: ${f.inference.rootCause} (${f.inference.confidence}).\n\n## Deterministic reproduction\n\nLoad this JSON report and replay failure.minimizedSchedule from failure.initial.\n`;}




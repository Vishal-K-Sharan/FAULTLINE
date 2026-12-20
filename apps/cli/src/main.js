import {createState,step,explore,replay} from '../../../packages/engine/src/engine.js';
const initial=createState(['north','south','witness']);
const actions=s=>s.history.length===0?[{type:'partition',a:'north',b:'south'}]:s.history.length===1?[{type:'write',replica:'north',value:'booking-101'}]:s.history.length===2?[{type:'write',replica:'south',value:'booking-202'}]:s.messages.map((_,index)=>({type:'deliver',index}));
const invariant=s=>new Set(Object.values(s.replicas).map(r=>r.value).filter(v=>v!==null)).size<=1;
const result=explore({initial,actions,property:invariant,maxDepth:5,maxStates:1000});
console.log('FAULTLINE booking concurrency demonstration');console.log(`Explored ${result.statesExplored} states; ${result.failures.length} invariant violations; ${result.termination}.`);
if(result.failures[0]){const failure=result.failures[0];console.log('Invariant: confirmed_bookings(equipment, timeslot) <= 1');console.log('Counterexample:',JSON.stringify(failure.path));console.log('Replay hash:',(await import('node:crypto')).createHash('sha256').update(JSON.stringify(replay(initial,failure.path))).digest('hex'));}

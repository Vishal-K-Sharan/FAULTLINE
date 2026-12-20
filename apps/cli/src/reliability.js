import {createState,step} from '../../../packages/engine/src/engine.js';
import {sendReliable,reliableActions} from '../../../packages/engine/src/reliability.js';
let s=sendReliable(createState(['sender','receiver'],null,{minLatency:1,maxLatency:1}),{id:'cli-op',from:'sender',to:'receiver',payload:1,ackTimeout:3,maxRetries:1,dedup:'message',ackLoss:true});
console.log('Reliable delivery example (engine state):');console.log('Initial attempt:',JSON.stringify(s.reliable.attempts[0]));
s=step(s,{type:'tick',amount:1});s=step(s,reliableActions(s).find(a=>a.type==='reliable-arrive'));s=step(s,reliableActions(s).find(a=>a.type==='reliable-process'));
console.log('Receiver after processing:',s.replicas.receiver.value,'ack outcome:',s.reliable.acks[0].status);
s=step(s,{type:'tick',amount:2});s=step(s,reliableActions(s).find(a=>a.type==='reliable-timeout'));console.log('Retry scheduled:',s.reliable.messages['cli-op'].status,'at',s.reliable.messages['cli-op'].retryAt);
s=step(s,{type:'tick',amount:1});s=step(s,reliableActions(s).find(a=>a.type==='reliable-retry-send'));console.log('Attempts:',JSON.stringify(s.reliable.attempts.map(a=>({id:a.attemptId,logical:a.messageId,outcome:a.outcome}))));

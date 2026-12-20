import {createState,step,explore} from '../../../packages/engine/src/engine.js';
const ids=['a','b','c']; const initial=createState(ids); const actions=()=>[{type:'write',replica:'a',value:1,delay:1},{type:'write',replica:'b',value:2,delay:1},{type:'tick',amount:1},{type:'deliver',index:0}];
const result=explore({initial,actions,property:s=>new Set(Object.values(s.replicas).map(r=>r.value)).size===1,maxDepth:5}); console.log(JSON.stringify(result,null,2));

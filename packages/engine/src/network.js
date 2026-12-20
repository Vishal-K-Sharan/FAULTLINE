/** Enumerate enabled deterministic network/scheduler transitions from a state. */
export function enabledNetworkActions(state) {
  const actions=[];
  for(let index=0;index<state.messages.length;index++){
    const m=state.messages[index];if(m.protocol==='reliable')continue;
    if(m.lifecycle==='ARRIVED'||m.lifecycle==='QUEUED_FOR_PROCESSING') actions.push({type:'process',index});
    else if(state.clock>=m.at) actions.push({type:'arrive',index});
  }
  const deadlines=state.messages.filter(m=>m.lifecycle!=='ARRIVED'&&m.at>state.clock).map(m=>m.at);
  if(deadlines.length) actions.push({type:'tick',amount:Math.min(...deadlines)-state.clock});
  return actions;
}

/** Topology helper for a directed multi-group partition. */
export function partitionGroups(state,groups){
  const groupOf=new Map();groups.forEach((g,i)=>g.forEach(id=>groupOf.set(id,i)));
  if(groupOf.size!==Object.keys(state.replicas).length) throw new Error('partition must assign every replica exactly once');
  const next=structuredClone(state);
  for(const key of Object.keys(next.network.links)){const [a,b]=key.split('>');next.network.links[key].enabled=groupOf.get(a)===groupOf.get(b);}
  next.history.push({type:'partition-groups',groups:structuredClone(groups)});
  return next;
}



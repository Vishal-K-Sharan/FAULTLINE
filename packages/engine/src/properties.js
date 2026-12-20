/** Property definitions keep classification and environmental assumptions explicit. */
export function safetyProperty({id,description,check,evidence=state=>({clock:state.clock})}){return{ id,description,class:'safety',check,evidence};}
export function consistencyProperty({id,description,check,evidence=state=>({clock:state.clock})}){return{ id,description,class:'consistency',check,evidence};}
export function checkState(property,state){const ok=property.check(state);return{propertyId:property.id,class:property.class,violated:!ok,evidence:ok?null:property.evidence(state)};}
/** Bounded liveness reports only a violation when the caller's explicit bound and assumptions are met. */
export function checkBoundedLiveness({id,description,states,goal,assumptions,bound}){const reached=states.slice(0,bound+1).some(goal);return{id,description,class:'bounded-liveness',violated:!reached,complete:states.length>bound,assumptions,bound,evidence:reached?null:{observedStates:Math.min(states.length,bound+1)}};}

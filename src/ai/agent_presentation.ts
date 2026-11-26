/** Evaluated only in AgentWorld. DOM IDs are labels, never ownership proof. */
export const AGENT_PRESENTATION_SOURCE = `(() => {
  const key = Symbol.for('oyvyo.agent.presentation.v1');
  if (globalThis[key]) return globalThis[key];
  const roles = new Map();
  const captures = new Map();
  const hidden = new WeakMap();
  let minimumRevision = 0;
  const validRevision = revision => Number.isSafeInteger(revision) && revision >= 0;
  const kinds = new Set(['markers','cursor','spinner','styles','ripple']);
  const visibleKinds = new Set(['markers','cursor','ripple']);
  const release = (node, restore) => {
    const state = hidden.get(node);
    if (!state) return;
    if (--state.count > 0) return;
    hidden.delete(node);
    if (restore && node.isConnected) {
      if (state.value) node.style.setProperty('visibility',state.value,state.priority);
      else node.style.removeProperty('visibility');
    }
  };
  const forget = node => {
    for (const capture of captures.values()) if (capture.nodes.delete(node)) release(node,false);
  };
  const prune = nodes => { for (const node of nodes) if (!node.isConnected) { nodes.delete(node);forget(node); } };
  const hide = (node,nodes) => {
    if (nodes.has(node)) return;
    let state=hidden.get(node);
    if (!state) { state={value:node.style.getPropertyValue('visibility'),priority:node.style.getPropertyPriority('visibility'),count:0};hidden.set(node,state); }
    state.count++;nodes.add(node);node.style.setProperty('visibility','hidden','important');
  };
  const api = Object.freeze({
    register(kind,node) {
      if (!kinds.has(kind) || node.ownerDocument!==document) throw new Error('Invalid presentation registration');
      let nodes=roles.get(kind);if (!nodes) {nodes=new Set();roles.set(kind,nodes);}prune(nodes);
      if (nodes.size>=64 && !nodes.has(node)) {const old=nodes.values().next().value;old.remove();nodes.delete(old);forget(old);}
      nodes.add(node);
      if (visibleKinds.has(kind)) for (const capture of captures.values()) hide(node,capture.nodes);
      return node;
    },
    get(kind) {const nodes=roles.get(kind);if (!nodes)return null;prune(nodes);return nodes.values().next().value||null;},
    clear(kind) {const nodes=roles.get(kind);if(!nodes)return;for(const node of nodes){node.remove();forget(node);}nodes.clear();},
    retireCapturesBefore(revision) {
      if (!validRevision(revision)) throw new Error('Invalid presentation revision');
      minimumRevision = Math.max(minimumRevision,revision);
      let retired = 0;
      for (const [token,capture] of captures) if (capture.revision < minimumRevision) {
        captures.delete(token);for (const node of capture.nodes) release(node,true);retired++;
      }
      return retired;
    },
    beginCapture(token,revision) {
      if(!validRevision(revision)||revision<minimumRevision||typeof token!=='string'||!token||token.length>128||captures.has(token)||captures.size>=4)throw new Error('Invalid presentation capture');
      const capture=new Set();captures.set(token,{nodes:capture,revision});
      for(const kind of visibleKinds){const nodes=roles.get(kind);if(nodes){prune(nodes);for(const node of nodes)hide(node,capture);}}
      return capture.size;
    },
    restoreCapture(token) {const capture=captures.get(token);if(!capture)return false;captures.delete(token);for(const node of capture.nodes)release(node,true);return true;}
  });
  Object.defineProperty(globalThis,key,{value:api});return api;
})()`;

import { isExplicit } from './native-names.js';
// Recover information that SnapX source cannot represent. Only consider a
// replaced stack after excluding roots that the bridge already reused by ID.
// A fresh field name always wins over old metadata.
export function compileBound(B, target, vm, compile) {
  const blocks = target.blocks;
  const old = {...blocks._blocks};
  const roots = blocks.getScripts().slice();
  const comments = {...target.comments};
  const stage = vm.runtime.getTargetForStage();
  const broadcasts = new Set(Object.keys(stage?.variables || {}));
  const result = compile();
  const next = blocks._blocks;
  const unmatched = roots.filter(id => old[id] && !next[id]);
  const fresh = blocks.getScripts().filter(id => next[id] && !old[id]);
  const visit = new Set();
  const removedBroadcasts = new Set();
  const kinds = { VARIABLE: '', LIST: 'list', BROADCAST_OPTION: 'broadcast_msg' };
  const numeric = new Set(['math_number','math_integer','math_positive_number','math_whole_number','math_angle']);
  function restoreField(a,b) {
    for (const [key,type] of Object.entries(kinds)) {
      if ((key === 'VARIABLE' || key === 'LIST') && isExplicit(b)) continue;
      const prior = a.fields?.[key], field = b.fields?.[key];
      if (!prior?.id || !field || field.value !== prior.value || field.id === prior.id) continue;
      const binding = target.variables[prior.id] || stage?.variables[prior.id];
      if (binding?.type === type && binding.name === prior.value) b.fields[key] = {...prior};
    }
  }
  function recoverComment(a,b) {
    const prior = comments[a.comment];
    if (!prior || prior.blockId !== a.id) return;
    const current = target.comments[b.comment];
    if (current) {
      for (const key of ['x','y','width','height','minimized']) current[key] = prior[key];
    } else if (!b.shadow && !b.topLevel && !target.comments[a.comment] &&
               old[a.parent]?.inputs && Object.values(old[a.parent].inputs).some(s => s.block === a.id)) {
      // Nested reporter notes are not printed into the text representation.
      const copy = Object.assign(Object.create(Object.getPrototypeOf(prior)), prior, {blockId:b.id});
      target.comments[a.comment] = copy;
      b.comment = a.comment;
    }
  }
  function restoreSlot(a,b,key) {
    const x = a.inputs[key], y = b.inputs[key];
    if (!x || !y) return;
    const hidden = old[x.shadow], overlay = next[y.block];
    if (!hidden?.shadow || !overlay || hidden.next || Object.keys(hidden.inputs||{}).length) return;
    if (x.block === x.shadow) {
      if (y.block !== y.shadow || !overlay.shadow || !numeric.has(hidden.opcode) ||
          !numeric.has(overlay.opcode)) return;
      const raw = hidden.fields.NUM?.value;
      if (raw === undefined || String(raw) !== String(overlay.fields.NUM?.value)) return;
      // Preserve numeric input subtypes, except for a deliberate quoted edit.
      overlay.opcode = hidden.opcode;
      return;
    }
    if (y.block === y.shadow || overlay.shadow) return;
    const replacement = next[y.shadow];
    if (replacement && (!replacement.shadow || replacement.parent !== b.id || Object.keys(replacement.inputs||{}).length)) return;
    if (!replacement && next[hidden.id]) return;
    if (replacement?.fields?.BROADCAST_OPTION) removedBroadcasts.add(replacement.fields.BROADCAST_OPTION.id);
    const id = replacement?.id || hidden.id;
    // These are leaf shadows. Keep the new parent link and never share an ID
    // with a different input, including when neighboring reporters coincide.
    next[id] = {...hidden, id, parent:b.id, topLevel:false};
    y.shadow = id;
  }
  // Align by visible command before falling back to positional matching.
  // Insertions must not move the old binding to the newly inserted command.
  function chain(graph, start) {
    const items = [], seen = new Set();
    for (let b = start; b && !seen.has(b.id); b = graph[b.next]) {
      items.push(b);
      seen.add(b.id);
    }
    return items;
  }
  function label(block,graph) {
    const fields = Object.values(block.fields||{}).map(f=>f.value);
    const inputs = Object.entries(block.inputs||{}).filter(([k])=>!k.startsWith('SUBSTACK'))
      .map(([k,s])=>[k,graph[s.block]?.opcode,Object.values(graph[s.block]?.fields||{}).map(f=>f.value)]);
    return JSON.stringify([block.opcode,block.mutation?.proccode,fields,inputs]);
  }
  const work = [];
  function align(left,right) {
    const a = chain(old,left), b = chain(next,right);
    const index = new Map(), used = new Set();
    for (const item of a) {
      const key = label(item,old);
      if (!index.has(key)) index.set(key,[]);
      index.get(key).push(item);
    }
    const pending = [];
    // Identical opcodes in an unchanged sequence represent individual slots:
    // two expressions becoming equal should not swap their hidden arguments.
    const same = a.length === b.length && a.every((v,i)=>v.opcode === b[i].opcode);
    const permuted = same && a.map(v=>label(v,old)).sort().join('\n') === b.map(v=>label(v,next)).sort().join('\n');
    for (const [i,item] of b.entries()) {
      const match = same && !permuted ? a[i] : index.get(label(item,next))?.shift();
      if (!match) { pending.push([i,item]); continue; }
      used.add(match.id);
      work.push([match,item]);
    }
    for (const [i,item] of pending) {
      const prior = a[i];
      if (prior && prior.opcode === item.opcode && !used.has(prior.id)) work.push([prior,item]);
    }
  }
  const byHat = (graph, ids) => {
    const groups = new Map();
    for (const id of ids) {
      const key = label(graph[id],graph);
      if (!groups.has(key)) groups.set(key,[]);
      groups.get(key).push(id);
    }
    return groups;
  };
  const prior = byHat(old,unmatched), changed = byHat(next,fresh);
  for (const [key,ids] of changed) {
    const candidates = prior.get(key);
    for (const [i,id] of ids.entries()) {
      const b = next[id];
      const k = candidates?.length === ids.length ? candidates[i] : unmatched.length === 1 && fresh.length === 1 ? unmatched[0] : null;
      if (!k) continue;
      const a = old[k];
      if (a.opcode !== b.opcode && !(a.opcode.startsWith('event_when') && b.opcode.startsWith('event_when'))) continue;
      if (Number.isFinite(a.x) && Number.isFinite(a.y)) { b.x = a.x; b.y = a.y; }
      if (a.opcode === b.opcode) work.push([a,b]);
      align(old[a.next],next[b.next]);
    }
  }
  while (work.length) {
    const [a,b] = work.pop();
    if (!a || !b || visit.has(b.id) || a.opcode !== b.opcode || a.shadow || b.shadow) continue;
    visit.add(b.id);
    restoreField(a,b);
    recoverComment(a,b);
    for (const key of Object.keys(a.inputs||{})) {
      const slot = b.inputs[key];
      if (!slot) continue;
      restoreSlot(a,b,key);
      const x = old[a.inputs[key].block], y = next[slot.block];
      if (key.startsWith('SUBSTACK')) align(x,y);
      else if (x && y) work.push([x,y]);
    }
  }
  for (const id of removedBroadcasts) {
    if (!id || broadcasts.has(id) || stage?.variables[id]?.type !== 'broadcast_msg') continue;
    const used = vm.runtime.targets.some(t => Object.values(t.blocks._blocks).some(b => b.fields?.BROADCAST_OPTION?.id === id));
    if (!used) stage.deleteVariable(id);
  }
  return result;
}

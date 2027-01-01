// Serialize ambiguous Scratch identifiers as a single token. The common
// case keeps the short form, e.g. [分数] and 定义 前进(步数).
export function identifier(value) {
  return /^[\p{L}\p{N}_?？ ]+$/u.test(value) && value.trim() === value ? value : JSON.stringify(value);
}
export function decode(value) {
  const token = value.trim();
  if (token.startsWith('"') && token.endsWith('"')) return JSON.parse(token);
  return token;
}
export function declaration(line, kind) {
  if (!line.replace(/^私有\s*/, "").startsWith(kind)) return null;
  const m = line.match(/^(?:私有\s*)?(?:变量|列表)\s*:?\s*("(?:[^"\\]|\\.)*")\s*=\s*([\s\S]+)$/u);
  return m && [m[0],decode(m[1]),m[2]];
}
// Later sprites have not necessarily been created in a fresh VM yet.
const menuTargets = new WeakMap();
export function withMenuTargets(vm, names, compile) {
  menuTargets.set(vm, names);
  try { return compile(); } finally { menuTargets.delete(vm); }
}
function menuTarget(vm, name) {
  if (menuTargets.get(vm)?.has(name)) return true;
  return vm?.runtime?.targets?.some(t => t.isOriginal && !t.isStage && t.getName() === name);
}
// Scratch signatures may differ only in the place or kind of a slot. Use
// the same deterministic name in the definition and every corresponding call.
// VM blocks are mutable in place. Share lookups only for one synchronous
// traversal, never across edits or even across two reads of the same role.
const traversals = new WeakMap();
export function withProcedures(blocks, read, target, vm) {
  if (!blocks || traversals.has(blocks)) return read();
  traversals.set(blocks, {target, stage: vm?.runtime?.getTargetForStage?.()});
  try { return read(); } finally { traversals.delete(blocks); }
}
function procedures(blocks) {
  const current = traversals.get(blocks) || {};
  if (!current.definitions) {
    current.definitions = new Map();
    current.codes = new Set();
    for (const b of Object.values(blocks)) {
      if (b.opcode !== 'procedures_prototype' || !b.mutation?.proccode) continue;
      const code = b.mutation.proccode;
      current.codes.add(code);
      // Match the original first top-level definition, including its warp flag.
      if (blocks[b.parent]?.topLevel && !current.definitions.has(code)) current.definitions.set(code, b);
    }
  }
  return current;
}
export function definition(blocks, code) {
  return procedures(blocks).definitions.get(code);
}
export function procName(B, blocks, code) {
  const current = procedures(blocks);
  if (!current.aliases) {
    const groups = new Map();
    for (const signature of current.codes) {
      const base = B.normalizeProcBaseName(signature);
      if (!groups.has(base)) groups.set(base, []);
      groups.get(base).push(signature);
    }
    current.aliases = new Map();
    for (const [base, siblings] of groups) {
      if (siblings.length < 2) continue;
      let suffix = 1;
      for (const signature of siblings.sort()) {
        while (groups.has(base + '_' + suffix)) suffix++;
        current.aliases.set(signature, base + '_' + suffix++);
      }
    }
  }
  return current.aliases.get(code) ?? B.normalizeProcBaseName(code);
}
export function nativeNote(line) {
  return /^\s*(?:@|\/\*|独立积木|原注释:)/.test(line) ? '// 原注释:' + JSON.stringify(line) : line.startsWith('//') ? line : '// ' + line;
}
export function decodeNote(line) {
  const body = line.replace(/^\/\/ ?/, '');
  if (body.startsWith('原注释:"')) {
    try { return JSON.parse(body.slice(4)); } catch { /* typed note */ }
  }
  return body;
}

// Scratch stores a variable ID, not just the displayed name. Qualify only
// collisions; quoted names such as "舞台.miss" remain literal identifiers.
const explicitBindings = new WeakSet();
export const isExplicit = block => explicitBindings.has(block) || explicitBindings.has(block.fields?.LIST);
export function variableToken(blocks, block, name, reporter = false, type = '') {
  const context = traversals.get(blocks);
  const {target, stage} = context || {};
  if (stage && target && target !== stage) {
    context.shared ??= new Map();
    if (!context.shared.has(type)) {
      const names = owner => Object.values(owner.variables || {}).filter(v => v.type === type).map(v => v.name);
      const global = new Set(names(stage));
      context.shared.set(type, new Set(names(target).filter(n => global.has(n))));
    }
    const id = block.fields?.[type ? 'LIST' : 'VARIABLE']?.id;
    if (context.shared.get(type).has(name) && (stage.variables[id] || target.variables[id])) {
      const prefix = stage.variables[id] ? '舞台.' : '角色.';
      return prefix + (/^[\p{L}\p{N}_]+$/u.test(name) ? name : JSON.stringify(name));
    }
  }
  return reporter ? identifier(name) : JSON.stringify(name);
}
export const scopedRefPattern = /^(舞台|角色)\.([\p{L}\p{N}_]+|"(?:[^"\\]|\\.)*")$/u;
export function scopedVariable(target, vm, token, block, type = '') {
  const match = scopedRefPattern.exec(token.trim());
  if (!match) return;
  const owner = match[1] === '舞台' ? vm.runtime.getTargetForStage() : !target.isStage && target;
  const name = decode(match[2]);
  const found = Object.values(owner?.variables || {}).find(v => v.type === type && v.name === name);
  if (!found) throw Error('找不到' + (type ? '列表 ' : '变量 ') + token + '，请先在对应的舞台或角色中声明');
  explicitBindings.add(block);
  return found;
}

// Inspect the source token before decoding: "舞台.L" is a literal list name.
export const listArgument = new Map([
  ...['清空列表','显示列表','隐藏列表','列表内容','列表长度','列表包含'].map(k => [k,0]),
  ...['加入列表','列表添加','添加到列表','删除列表项','从列表删除','替换列表项','替换列表','列表项','查找列表编号'].map(k => [k,1]),
  ['插入列表项',2],
]);
export function listField(B, target, vm, source, name, detached = false) {
  const field = {name:'LIST', variableType:'list'};
  const index = listArgument.get(source.split('(',1)[0]);
  const token = index === undefined ? name : B.extractArg(source, index, '');
  if (/^(舞台|角色)\./.test(token) && !scopedRefPattern.test(token)) throw Error('列表作用域格式错误：' + token);
  const list = scopedVariable(target, vm, token, field, 'list') || B.getOrCreateList(target, name, vm, detached);
  return Object.assign(field, {id:list.id, value:list.name});
}

export function normalizeStopOption(value, stage) {
  const rawOption = value.trim();
  const option = /^\.(全部|此脚本|其他脚本)$/.test(rawOption) ? rawOption.slice(1) : rawOption;
  if (['','全部','全部脚本','所有','所有脚本','all'].includes(option)) return 'all';
  if (['当前脚本','这个脚本','该脚本','此脚本','this script'].includes(option)) return 'this script';
  if (['其他脚本','该角色的其他脚本','当前角色的其他脚本','舞台的其他脚本',
    'other scripts in sprite','other scripts in stage'].includes(option)) {
    return stage ? 'other scripts in stage' : 'other scripts in sprite';
  }
  throw Object.assign(Error('无法识别停止选项「' + option + '」，请用全部、当前脚本或其他脚本'), {code:'E_STOP_OPTION'});
}
export const stopsOthers = option => option === 'other scripts in sprite' || option === 'other scripts in stage';
export function canHaveNext(block) {
  return block.opcode !== 'control_forever' && block.opcode !== 'control_delete_this_clone' &&
    (block.opcode !== 'control_stop' || stopsOthers(block.fields.STOP_OPTION?.value));
}
export function menuValue(vm, name, kind) {
  if (menuTarget(vm, name)) return name;
  if (kind === 'clone') return ['自身','自己','myself'].includes(name) ? '_myself_' : name;
  if (['鼠标','鼠标指针'].includes(name)) return '_mouse_';
  if (kind === 'motion' && ['随机','随机位置'].includes(name)) return '_random_';
  if (kind === 'touch' && ['边缘','舞台边缘'].includes(name)) return '_edge_';
  return name;
}

import { definition, withProcedures } from './native-names.js';
// Desktop-only fallback for VM opcodes without a handwritten SnapX translation.
// Names identify opcodes, not block IDs. A live VM supplies schemas and the
// original graph supplies dynamic fields, menu shadows and extension mutations.
const prefix = '扩展.';
const branches = ['SUBSTACK', 'SUBSTACK2'];
const nameOf = (op) =>
  prefix +
  (/^[A-Za-z0-9_]+$/.test(op) ? op : '$' + Array.from(op, (c) => c.codePointAt(0).toString(16)).join('_'));
const decode = (token) => {
  if (!token.startsWith('$')) return token;
  try {
    const op = token
      .slice(1)
      .split('_')
      .map((n) => String.fromCodePoint(parseInt(n, 16)))
      .join('');
    if (nameOf(op) === prefix + token) return op;
  } catch {
    /* invalid encoded name */
  }
  return '';
};

// Keep source offsets in UTF-16 (the same units as the editor). Ignore quoted
// text, variable names and comments, and pair nested calls independently.
export function nativeCalls(source) {
  if (!source.includes(prefix)) return [];
  const result = [];
  let comment = false;
  const pattern = /扩展\.(\$?[a-zA-Z0-9_]+)\s*\(/y;
  for (const [row, line] of source.split('\n').entries()) {
    if (!comment && !line.includes(prefix) && !line.includes('/*')) continue;
    const stack = [];
    let quote = '',
      square = 0;
    for (let i = 0; i < line.length; i++) {
      const ch = line[i],
        next = line[i + 1];
      if (comment) {
        if (ch === '*' && next === '/') {
          comment = false;
          i++;
        }
      } else if (quote) {
        if (ch === '\\') i++;
        else if (ch === quote) quote = '';
      } else if (square) {
        if (ch === ']') square--;
        else if (ch === '[') square++;
      } else if (ch === '[') square++;
      else if (ch === '"' || ch === "'" || ch === '“') quote = ch === '“' ? '”' : ch;
      else if (ch === '#' || (ch === '/' && next === '/')) break;
      else if (ch === '/' && next === '*') {
        comment = true;
        i++;
      } else if (ch === '(') stack.push(null);
      else if (ch === ')') {
        const item = stack.pop();
        if (item) {
          item.end = i + 1;
          item.args = line.slice(item.open + 1, i);
        }
      } else if (ch === '扩') {
        pattern.lastIndex = i;
        const found = pattern.exec(line);
        if (!found) continue;
        const item = {
          op: decode(found[1]),
          name: prefix + found[1],
          line: row + 1,
          column: i + 1,
          open: pattern.lastIndex - 1,
          end: -1,
          args: '',
          standalone: !line.slice(0, i).trim(),
        };
        result.push(item);
        stack.push(item);
        i = item.open;
      }
    }
  }
  return result;
}
function wholeCall(text) {
  if (!text.startsWith(prefix)) return;
  const item = nativeCalls(text)[0];
  return item?.end === text.length ? item : undefined;
}
const slots = (b) => [
  ...Object.keys(b.inputs || {})
    .filter((n) => !branches.includes(n))
    .sort()
    .map((name) => ({ name, field: false })),
  ...Object.keys(b.fields || {})
    .sort()
    .map((name) => ({ name, field: true })),
];
function argument(B, b, blocks, spec) {
  const name = spec.name;
  if (spec.field) return JSON.stringify(b.fields[name].value ?? '');
  const slot = b.inputs[name];
  if (!Array.isArray(slot)) {
    if (!slot.block) return '空槽()';
    const child = blocks[slot.block];
    if (!child) throw Error('积木 ' + b.opcode + ' 缺少输入 ' + name);
    if (child.shadow && Object.keys(child.fields).length === 1 && !child.opcode.startsWith('math_'))
      return JSON.stringify(Object.values(child.fields)[0].value ?? '');
  }
  return String(B.getInputValue(b, name, blocks) ?? '空槽()');
}
// A native project may contain a call whose exact signature no longer exists.
// Keep the original mutation and argument slots. Never bind to a similar name.
const orphanPrefix = 'snapx_missing_proc_';
function nativeKey(b, blocks) {
  const code = b.mutation?.proccode;
  if (b.opcode !== 'procedures_call' || !code) return b.opcode;
  if (definition(blocks, code)) return b.opcode;
  return orphanPrefix + Array.from(code, c => c.codePointAt(0).toString(16)).join('_');
}
export function missingCall(B, block, blocks) {
  if (nativeKey(block, blocks) !== block.opcode) return nativeText(B, block, blocks);
}
export function nativeText(B, block, blocks) {
  if (!block?.opcode || block.opcode === 'procedures_prototype') return null;
  return (
    nameOf(nativeKey(block, blocks)) +
    '(' +
    slots(block)
      .map((s) => argument(B, block, blocks, s))
      .join(', ') +
    ')'
  );
}
export function nativeStack(B, line, block, blocks, indent, target, suffix) {
  if (!branches.some((n) => block.inputs?.[n])) return line + suffix;
  const body = (n) => B.blockStackToDsl(B.getSubstackBlockId(block, n), blocks, indent + '    ', target);
  let text = line + ' {' + suffix + '\n' + body('SUBSTACK') + '\n' + indent + '}';
  if (block.inputs.SUBSTACK2) text += ' 否则 {\n' + body('SUBSTACK2') + '\n' + indent + '}';
  return text;
}
function catalog(vm, requested) {
  const map = new Map();
  const rt = vm?.runtime;
  for (const category of rt?._blockInfo || []) {
    for (const entry of category.blocks || []) {
      const op = entry.json?.type;
      if (!requested.has(op) || !entry.info?.opcode) continue;
      const info = entry.info;
      const params = Object.entries(info.arguments || {})
        .map(([name, arg]) => ({
          name,
          field: !!entry.json.args0?.some((a) => a.name === name && a.type.startsWith('field_')),
          type: arg.type,
          menu: arg.menu,
        }))
        .sort((a, b) => Number(a.field) - Number(b.field) || (a.name < b.name ? -1 : 1));
      map.set(op, { params, label: typeof info.text === 'string' ? info.text : op, kind: info.blockType });
    }
  }
  for (const t of rt?.targets || []) {
    if (t.isOriginal === false) continue;
    const blocks = t.blocks?._blocks || {};
    withProcedures(blocks, () => {
      for (const b of Object.values(blocks)) {
        const key = nativeKey(b, blocks);
        if (!requested.has(key)) continue;
        const desc = map.get(key) || {};
        if (key.startsWith(orphanPrefix)) desc.missing = b.mutation?.proccode;
        desc.shapes ??= new Map();
        desc.shapes.set(slots(b).length, slots(b));
        map.set(key, desc);
      }
    });
  }
  return map;
}
const executable = (vm, op) =>
  typeof vm?.runtime?._primitives?.[op] === 'function' || !!vm?.runtime?._hats?.[op];
const pendingMusic = (vm, op) =>
  op.startsWith('music_') && vm?.extensionManager?.isExtensionLoaded?.('music') === false;
function diagnose(B, vm, catalog, call) {
  const { op, name, line, column, args, end } = call;
  const meta = catalog.get(op);
  const values = B.splitArgs(args, true);
  const params = meta?.shapes?.get(values.length) ?? meta?.params ?? meta?.shapes?.values().next().value;
  const names = params?.map((p) => p.name).join('、');
  const make = (message, error = false) => ({
    message,
    line,
    column,
    length: name.length,
    severity: error ? 'error' : 'warning',
    code: error ? 'E_NATIVE_BLOCK' : 'W_NATIVE_BLOCK',
    can_convert_to_sb3: !error,
  });
  if (end < 0) return make(name + ' 缺少右括号', true);
  if (!meta && pendingMusic(vm, op)) return make(name + '：编译时加载内置音乐扩展，再核对积木名称和参数。');
  if (!op || (!meta && vm))
    return make('无法识别 ' + name + '。请检查名称，或先在积木视图加载对应扩展。', true);
  if (params && (values.length !== params.length || values.some((v) => !v)))
    return make(
      name +
        ' 需要 ' +
        params.length +
        ' 个参数' +
        (names ? '（' + names + '）' : '') +
        '，当前传入 ' +
        values.filter(Boolean).length +
        ' 个。',
      true,
    );
  if (!call.standalone && ['command', 'hat', 'event', 'conditional', 'loop'].includes(meta?.kind))
    return make(name + ' 不能作为输入值，请单独写一行。', true);
  if (meta?.missing) return make('原作品中找不到过程「' + meta.missing + '」的定义，已保留原调用和参数。请在对应角色中补齐定义。', !call.standalone);
  const label = meta?.label || op;
  const action = !vm
    ? '打开作品后检查运行支持。'
    : executable(vm, op)
      ? '按原积木执行。'
      : '运行环境未注册此积木，已保留原始数据。请加载对应扩展。';
  return make(
    '「' +
      label +
      '」暂无专用语法，已自动命名为 ' +
      name +
      '。' +
      (names ? '参数：' + names + '。' : '') +
      action,
  );
}
export function nativeIssues(B, text, vm) {
  const calls = nativeCalls(text);
  if (!calls.length) return [];
  const meta = catalog(vm, new Set(calls.map((c) => c.op)));
  return calls.map((c) => diagnose(B, vm, meta, c));
}
export async function validateNative(B, vm, text) {
  if (!text.includes(prefix)) return;
  const calls = nativeCalls(text);
  if (!calls.length) return;
  // Never infer an extension URL from source. Music ships with Scratch itself.
  if (calls.some((c) => pendingMusic(vm, c.op))) {
    await vm.extensionManager.loadExtensionURL('music');
    if (!vm.extensionManager.isExtensionLoaded('music')) throw Error('内置音乐扩展无法加载，已保留草稿');
  }
  const meta = catalog(vm, new Set(calls.map((c) => c.op)));
  for (const call of calls) {
    const issue = diagnose(B, vm, meta, call);
    if (issue.severity === 'error') throw Object.assign(Error(issue.message), issue);
  }
}

// One session per changed target. Keep original graphs read-only. In particular,
// a block's old parent and next must never leak into the newly compiled stack.
const sessions = new WeakMap();
export function compileNativeSection(B, target, body, vm, compile) {
  if (!body?.includes(prefix) && !body?.includes('未知')) return compile();
  const backup = target._backupBlocks,
    procedures = target._procedureMap;
  const old = target.blocks._blocks,
    roots = target.blocks._scripts,
    comments = target.comments;
  const context = { old, comments, pool: new Map(), meta: new Map(), used: new Set(), reserved: new Set() };
  sessions.set(target, context);
  try {
    const calls = nativeCalls(body);
    const wanted = new Set(calls.map((c) => c.op));
    context.meta = catalog(vm, wanted);
    withProcedures(old, () => {
      const seen = new Set();
      const todo = [...roots].reverse();
      while (todo.length) {
        const id = todo.pop(),
          b = old[id];
        if (!b || seen.has(id)) continue;
        seen.add(id);
        const key = nativeKey(b, old);
        if (wanted.has(key)) {
          if (!context.pool.has(key)) context.pool.set(key, []);
          context.pool.get(key).push({ b, text: nativeText(B, b, old) });
        }
        if (b.next) todo.push(b.next);
        for (const s of Object.values(b.inputs).reverse()) if (s.block) todo.push(s.block);
      }
    });
    const result = compile();
    // A specialized slot in the legacy compiler may have parsed a call as a
    // literal or an empty input. Check the generated graph before committing it.
    if (calls.length) {
      const written = nativeCalls(B.targetBlocksToDsl(target, vm));
      const remaining = new Map();
      for (const { op } of written) remaining.set(op, (remaining.get(op) || 0) + 1);
      for (const { op, name } of calls) {
        if (!remaining.get(op))
          throw Error('无法在当前输入位置写入 ' + name + '，已保留原积木，请在积木视图核对');
        remaining.set(op, remaining.get(op) - 1);
      }
    }
    return result;
  } catch (e) {
    target._backupBlocks = backup;
    target._procedureMap = procedures;
    target.blocks._blocks = old;
    target.blocks._scripts = roots;
    target.comments = comments;
    target.blocks.resetCache?.();
    throw e;
  } finally {
    sessions.delete(target);
  }
}
export function reserveNative(target, scripts, key, unchanged) {
  const state = sessions.get(target);
  if (!state) return;
  const counts = new Map();
  for (const script of scripts) {
    const k = key(script.nodes),
      i = counts.get(k) || 0;
    const root = unchanged.get(k)?.[i];
    counts.set(k, i + 1);
    if (!root) continue;
    const pending = [root];
    while (pending.length) {
      const id = pending.pop(),
        b = state.old[id];
      if (!b || state.reserved.has(id)) continue;
      state.reserved.add(id);
      pending.push(b.next);
      for (const slot of Object.values(b.inputs)) pending.push(slot.block, slot.shadow);
    }
  }
}
function copyComment(target, old, fresh, uid) {
  const c = sessions.get(target).comments?.[old.comment];
  if (!c || fresh.comment) return;
  fresh.comment = uid('cmt');
  target.comments[fresh.comment] = { ...c, id: fresh.comment, blockId: fresh.id };
}
function cloneInput(target, parent, slot, uid) {
  const state = sessions.get(target),
    ids = new Map();
  function copy(id, owner) {
    if (id == null) return null;
    if (ids.has(id)) return ids.get(id);
    const src = state.old[id];
    if (!src) throw Error('原积木的输入已缺失，请检查积木视图');
    const fresh = {
      ...src,
      id: uid('arg'),
      parent: owner,
      topLevel: false,
      fields: structuredClone(src.fields),
      inputs: {},
    };
    delete fresh.comment;
    if (src.mutation) fresh.mutation = structuredClone(src.mutation);
    copyComment(target, src, fresh, uid);
    ids.set(id, fresh.id);
    state.used.add(id);
    fresh.next = copy(src.next, fresh.id);
    for (const [name, s] of Object.entries(src.inputs))
      fresh.inputs[name] = { ...s, block: copy(s.block, fresh.id), shadow: copy(s.shadow, fresh.id) };
    target.blocks.createBlock(fresh);
    return fresh.id;
  }
  return { ...slot, block: copy(slot.block, parent), shadow: copy(slot.shadow, parent) };
}
function literal(value) {
  if (/^-?\d+(?:\.\d+)?(?:e[+-]?\d+)?$/i.test(value)) return value;
  if (/^"(?:[^"\\]|\\.)*"$/.test(value)) return JSON.parse(value);
  if (value === '数字("")') return '';
}
function fill(B, target, vm, block, item, stmt, uid, owner, input) {
  const state = sessions.get(target);
  if (!state) throw Error('请在已加载的工程中使用 ' + item.name);
  const args = B.splitArgs(item.args, true),
    op = item.op;
  const candidates = (state.pool.get(op) || []).filter((x) => slots(x.b).length === args.length);
  const signature = item.name + '(' + args.join(', ') + ')';
  const available = candidates.filter((x) => !state.used.has(x.b.id) && !state.reserved.has(x.b.id));
  const select = (list) =>
    list.find(
      (x) => x.text === signature && (!owner || state.old[x.b.parent]?.inputs[input]?.block === x.b.id),
    ) ||
    list.find((x) => x.text === signature) ||
    list[0];
  const original = (select(available) || select(candidates))?.b;
  const desc = state.meta.get(op);
  const params = original ? slots(original) : desc?.params;
  if (
    stmt?.type === 'compound' &&
    !branches.some((n) => original?.inputs[n]) &&
    !['loop', 'conditional'].includes(desc?.kind)
  )
    throw Error(item.name + ' 不接受代码分支，请去掉花括号');
  if (!params || params.length !== args.length)
    throw Error('无法确定 ' + item.name + ' 的参数，请先在积木视图添加该积木');
  if (!original && !executable(vm, op)) throw Error('请先加载 ' + item.name + ' 所需的扩展');
  if (owner && original && !desc?.kind && (original.next || branches.some((n) => original.inputs[n])))
    throw Error(item.name + ' 不能作为输入值，请单独写一行');
  if (original) {
    state.used.add(original.id);
    if (original.mutation) block.mutation = structuredClone(original.mutation);
    block.fields = structuredClone(original.fields);
    copyComment(target, original, block, uid);
  }
  if (desc?.missing && (!original || owner)) throw Error('缺失定义的调用只能保留在原角色中');
  block.opcode = original?.opcode ?? op;
  for (const [i, spec] of params.entries()) {
    const { name, field } = spec,
      arg = args[i];
    const same = original && arg === argument(B, original, state.old, spec);
    const simple = literal(arg);
    if (field) {
      if (same) continue;
      if (simple === undefined || original?.fields[name]?.id)
        throw Error(item.name + ' 的 ' + name + ' 请在积木下拉框中修改');
      block.fields[name] = { ...block.fields[name], name, value: simple };
      continue;
    }
    const slot = original?.inputs[name];
    if (same) {
      block.inputs[name] = cloneInput(target, block.id, slot, uid);
      continue;
    }
    const shadow = state.old[slot?.shadow];
    if (arg === '空槽()') {
      block.inputs[name] = { name, block: null, shadow: null };
    } else if (
      shadow &&
      simple !== undefined &&
      Object.keys(shadow.fields).length === 1 &&
      !Object.keys(shadow.inputs).length &&
      !(shadow.opcode.startsWith('math_') && arg.startsWith('"')) &&
      !(shadow.opcode === 'text' && !arg.startsWith('"'))
    ) {
      const s = (block.inputs[name] = cloneInput(target, block.id, { ...slot, block: slot.shadow }, uid));
      Object.values(target.blocks._blocks[s.block].fields)[0].value = simple;
    } else {
      if (!original && spec.menu) throw Error('请先在积木视图添加 ' + item.name + ' 以确定下拉菜单');
      B.compileExpressionInput(target, block, name, arg, spec.type === 'string', vm);
      const made = block.inputs[name];
      if (!made?.block) throw Error(item.name + ' 无法编译参数 ' + name);
      if (shadow && !made.shadow)
        made.shadow = cloneInput(target, block.id, { ...slot, block: null }, uid).shadow;
    }
  }
  if (stmt?.type === 'compound') {
    for (const [i, name] of branches.entries()) {
      if (i && !stmt.hasElse) continue;
      const lines = i ? stmt.elseSubLines : stmt.subLines;
      const child = B.buildBlockChain(target, lines, 0, 0, block.id, vm);
      block.inputs[name] = { name, block: child, shadow: null };
    }
  } else if (original && branches.some((n) => original.inputs[n]))
    throw Error(item.name + ' 缺少分支，请保留花括号');
  if (owner) {
    const oldSlot = state.old[original?.parent]?.inputs?.[input];
    const s = (owner.inputs[input] = { name: input, block: block.id, shadow: null });
    if (oldSlot?.block === original?.id && oldSlot?.shadow && oldSlot.shadow !== original.id)
      s.shadow = cloneInput(target, owner.id, { ...oldSlot, block: null }, uid).shadow;
  }
}
export function nativeStatement(B, block, text, stmt, target, vm, uid) {
  const item = wholeCall(text);
  if (!item) {
    if (text.startsWith(prefix) || /^未知(?:\s|\{|$)/.test(text))
      throw Error('无法还原积木，请检查名称和括号，或从原工程重新导入');
    return false;
  }
  fill(B, target, vm, block, item, stmt, uid);
  return true;
}
export function nativeExpression(B, raw, target, owner, name, vm, uid) {
  const item = wholeCall(raw);
  if (!item) return false;
  const block = {
    id: uid('rep'),
    fields: {},
    inputs: {},
    parent: owner.id,
    next: null,
    shadow: false,
    topLevel: false,
  };
  fill(B, target, vm, block, item, null, uid, owner, name);
  target.blocks.createBlock(block);
  return true;
}

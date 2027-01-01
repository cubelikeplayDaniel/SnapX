import {canHaveNext, decode, listArgument, normalizeStopOption, scopedRefPattern, stopsOthers} from './native-names.js';

// Desktop-only checks on the original source, before the permissive SB3 reader
// lowers it. Never infer an omitted input from a falsy expression.
const arity = new Map([
  ...['改变x','改变y','将x坐标增加','将y坐标增加','将x坐标设为','将y坐标设为'].map(name => [name,[1]]),
  ['移动', [1]], ['移到', [1, 2]], ['设置x', [1]], ['设置y', [1]],
  ['等待', [1]], ['说', [1, 2]], ['广播', [1]], ['广播并等待', [1]],
]);
const motion = /^(?:将[xy]坐标(?:增加|设为)|改变[xy]|移动|移到|设置x|设置y|右转|左转|面向|移到随机位置|碰到边缘就反弹|显示|隐藏)\s*\(/;
const event = /^(?:绿旗被点击|按下键|角色被点击|舞台被点击|收到消息|收到广播|作为克隆体启动|克隆启动|克隆体启动|背景换成|背景切换到|响度|计时器|视频运动|大于|点击角色|点击舞台|点击绿旗|克隆体启动时|扩展\.)/;
// Keep original columns; quoted delimiters, comment text and URLs are data.
function scan(text) {
  let comment = false;
  const result = [];
  let lineStart = 0;
  while (lineStart <= text.length) {
    const newline = text.indexOf('\n', lineStart);
    const lineEnd = newline < 0 ? text.length : newline;
    let raw = text.slice(lineStart, lineEnd);
    if (raw.endsWith('\r')) raw = raw.slice(0, -1);
    const valueParts = [], maskParts = [];
    const append = (value, mask = value) => {
      if (value) valueParts.push(value);
      if (mask) maskParts.push(mask);
    };
    let i = 0;
    while (i < raw.length) {
      if (comment) {
        const close = raw.indexOf('*/', i);
        if (close < 0) { append(' '.repeat(raw.length - i)); i = raw.length; break; }
        append(' '.repeat(close + 2 - i));
        i = close + 2;
        comment = false;
        continue;
      }
      const two = raw.slice(i, i + 2);
      if ((two === '//' || two === '/*') &&
          /^(?:定义|调用)\s+$/.test(raw.slice(0, i).trimStart()) &&
          /^\S+?\s*\(/.test(raw.slice(i))) {
        // Native names such as /// are valid. Consume the name only, so an
        // actual comment after the arguments is still stripped normally.
        const name = raw.slice(i).match(/^[^\s(]+/)[0];
        append(name, '_'.repeat(name.length));
        i += name.length;
        continue;
      }
      if (two === '//') break;
      if (two === '/*') {
        append('  ');
        i += 2;
        comment = true;
        continue;
      }
      const c = raw[i];
      if (c === '"' || c === "'") {
        const quote = c;
        let end = i + 1;
        while (end < raw.length) {
          if (raw[end] === '\\') { end += Math.min(2, raw.length - end); continue; }
          if (raw[end] === quote) { end++; break; }
          end++;
        }
        append(raw.slice(i, end), '_'.repeat(end - i));
        i = end;
        continue;
      }
      const runStart = i;
      i++;
      while (i < raw.length) {
        const next = raw.slice(i, i + 2);
        const nextChar = raw[i];
        if (next === '//' || next === '/*' || nextChar === '"' || nextChar === "'") break;
        i++;
      }
      append(raw.slice(runStart, i));
    }
    const value = valueParts.join('');
    const mask = maskParts.join('');
    const trimmedValue = value.trim();
    const trimmedMask = mask.trim();
    result.push({ raw, value: trimmedValue, mask: trimmedMask,
      column: mask.length - mask.trimStart().length + 1 });
    if (newline < 0) break;
    lineStart = newline + 1;
  }
  return result;
}
// Imported Scratch projects may already contain an unreachable tail. The
// compiler reuses an identical script verbatim. Exempt only that occurrence,
// never an edit to the same stack or a second copy pasted by the author.
function originalCaps(B, target, vm) {
  const counts = new Map();
  if (!Object.values(target?.blocks?._blocks || {}).some(b => b.next && !canHaveNext(b))) return counts;
  for (const {nodes} of B.parseScripts(B.targetBlocksToDsl(target, vm))) {
    const key = scriptKey(nodes);
    counts.set(key, (counts.get(key) || 0) + 1);
  }
  return counts;
}
const scriptKey = rows => JSON.stringify(rows.map(row => row.trim()).filter(Boolean));
export function validateSource(B, text, diagnostics, vm) {
  const namesOf = t => new Set(Object.values(t?.variables || {}).filter(v => v.type === '').map(v => v.name));
  const countOf = (t, type) => {
    const map = new Map();
    for (const v of Object.values(t?.variables || {})) {
      if ((v.type || '') !== type) continue;
      map.set(v.name, (map.get(v.name) || 0) + 1);
    }
    return map;
  };
  const globals = namesOf(vm?.runtime?.getTargetForStage?.());
  let locals = new Set();
  let existingTarget = null;
  let declaredCounts = new Map();
  const stack = [], types = new Set(), signatures = new Set(), constants = new Set();
  let stage = false, closed = '';
  const loose = new Set();
  let originals;
  const sourceRows = scan(text);
  const rows = sourceRows.map(row => row.raw);
  // Resolve forward declarations within each sprite, never across siblings.
  const procedures = new Map();
  const lists = new Map(), stageLists = new Set();
  const vars = new Map(), stageVars = new Set();
  let scope = 0, preDepth = 0, preVarBlock = 0, preListBlock = 0;
  const skipStack = [];
  for (const [i, row] of sourceRows.entries()) {
    if (/^(舞台|角色)(?:\s|\{)/.test(row.mask)) {
      procedures.set(scope = i, new Set());
      lists.set(scope, row.mask.startsWith('舞台') ? stageLists : new Set());
      vars.set(scope, row.mask.startsWith('舞台') ? stageVars : new Set());
    }
    // Bracketed Scratch names may contain arbitrary braces and brackets.
    // Remove the whole name before counting structural delimiters.
    const structuralMask = row.mask.replace(/\[[^\n]*\](?=\s*=)/g, '[]');
    const opens = (structuralMask.match(/\{/g) || []).length;
    const closes = (structuralMask.match(/\}/g) || []).length;
    const atTargetTop = preDepth === 1 && !row.mask.startsWith('}');
    if (preVarBlock > 0) {
      if (!row.mask.startsWith('}')) {
        const entry = /^(?:\[([^\]]+)\]|"(?:[^"\\]|\\.)*"|'[^']*'|([^\s:=]+))\s*[:=]/.exec(row.value);
        if (entry) {
          try {
            const raw = entry[1] ?? (row.value.startsWith('"') ? decode(row.value.match(/^"(?:[^"\\]|\\.)*"/)[0]) : entry[2]);
            if (raw) vars.get(scope)?.add(raw);
          } catch { /* malformed entry */ }
        }
      }
      preVarBlock = Math.max(0, preVarBlock + opens - closes);
    } else if (preListBlock > 0) {
      if (!row.mask.startsWith('}')) {
        const entry = /^(?:\[([^\]]+)\]|"(?:[^"\\]|\\.)*"|'[^']*'|([^\s:=]+))\s*[:=]/.exec(row.value);
        if (entry) {
          try {
            const raw = entry[1] ?? (row.value.startsWith('"') ? decode(row.value.match(/^"(?:[^"\\]|\\.)*"/)[0]) : entry[2]);
            if (raw) lists.get(scope)?.add(raw);
          } catch { /* malformed entry */ }
        }
      }
      preListBlock = Math.max(0, preListBlock + opens - closes);
    } else if (atTargetTop) {
      if (/^(?:(?:可见|隐藏)\s+)?(?:私有\s*)?变量\s*\{$/.test(row.mask) && opens > closes) preVarBlock = opens - closes;
      else if (/^(?:(?:可见|隐藏)\s+)?(?:私有\s*)?列表\s*\{$/.test(row.mask) && opens > closes) preListBlock = opens - closes;
    }
    preDepth = Math.max(0, preDepth + opens - closes);
    const list = /^(?:(?:可见|隐藏)\s+)?(?:私有\s*)?列表\s*:?\s*(\[[^\]]+\]|"(?:[^"\\]|\\.)*"|[^\s=]+)\s*=\s*\[/.exec(row.value);
    if (list && atTargetTop) {
      try {
        const raw = list[1].startsWith('[') ? list[1].slice(1, -1).trim() : decode(list[1]);
        lists.get(scope)?.add(raw);
      } catch { /* malformed declaration */ }
    }
    const vdecl = /^(?:(?:可见|隐藏)\s+)?(?:私有\s*)?变量\s*:?\s*(\[[^\]]+\]|"(?:[^"\\]|\\.)*"|[^\s=]+)\s*=/.exec(row.value);
    if (vdecl && atTargetTop) {
      try {
        const raw = vdecl[1].startsWith('[') ? vdecl[1].slice(1, -1).trim() : decode(vdecl[1]);
        vars.get(scope)?.add(raw);
      } catch { /* malformed declaration */ }
    }
    if (/^(?:不刷新\s+)?定义\s/.test(row.mask)) {
      const def = B.parseProcedureHeader(row.value.replace(/\s*\{$/, ''));
      if (def) procedures.get(scope)?.add(def.funcName);
    }
  }
  for (const [index, row] of sourceRows.entries()) {
    let { value, mask, column } = row;
    const structuralMask = mask.replace(/\[[^\n]*\](?=\s*=)/g, '[]');
    if (!mask) continue;
    const line = index + 1;
    if (skipStack.length > 0) {
      let mismatched = false;
      for (const ch of structuralMask) {
        if (ch === '{' || ch === '[') skipStack.push(ch);
        else if (ch === '}' || ch === ']') {
          const want = ch === '}' ? '{' : '[';
          if (skipStack.at(-1) === want) skipStack.pop();
          else { mismatched = true; break; }
        }
      }
      if (mismatched) {
        diagnostics.push({line, column, code: 'E_UNCLOSED_BLOCK', severity: 'error', can_convert_to_sb3: false,
          message: '多行声明块括号未正确闭合（缺少对应的 ' + (skipStack.at(-1) === '[' ? ']' : '}') + '）'});
        skipStack.length = 0;
      } else {
        continue;
      }
    }
    // `变量 [name] = ...` and `列表 [name] = ...` use brackets for a
    // declaration name. Treat only an actual `{` declaration block as a
    // multi-line section; otherwise a bracketed name can swallow the rest of
    // the target and make every following script look nested.
    const isDeclarationBlock = /^(?:(?:可见|隐藏)\s+)?(?:造型列表|背景列表|造型|背景|声音)\s*[:\[]?\s*[\[{]/.test(mask) ||
      /^(?:(?:可见|隐藏)\s+)?(?:私有\s*)?(?:变量|列表)\s*(?::\s*)?\{/.test(mask);
    if (stack.length === 1 && isDeclarationBlock && !/=\s*\[/.test(mask)) {
      const openDelims = [];
      for (const ch of mask) {
        if (ch === '{' || ch === '[') openDelims.push(ch);
        else if (ch === '}' || ch === ']') {
          const want = ch === '}' ? '{' : '[';
          if (openDelims.at(-1) === want) openDelims.pop();
        }
      }
      if (openDelims.length > 0) skipStack.push(...openDelims);
      continue;
    }
    const issue = (code, message) => diagnostics.push({line, column, code, message, severity:'error', can_convert_to_sb3:false});
    if (mask.startsWith('}')) {
      const frame = stack.pop();
      closed = frame?.kind || '';
      if (frame?.afterCap) {
        originals ??= originalCaps(B,existingTarget,vm);
        const key = scriptKey(rows.slice(frame.start,index + 1));
        if (originals.get(key)) originals.set(key,originals.get(key) - 1);
        else diagnostics.push(...frame.afterCap);
      }
      value = value.slice(1).trim(); mask = mask.slice(1).trim();
      if (!mask) continue;
      if (!mask.startsWith('否则')) issue('E_AFTER_BRACE','结束括号后请另起一行，角色外不能添加动作');
    }
    const parent = stack.at(-1);
    const header = mask.endsWith('{');
    const kind = mask.split(/[\s({:：]/)[0];
    const top = /^(舞台|角色)(?:\s|\{)/.test(mask);
    const whileLoop = /^当\s*\(.*\)\s*重复\s*\{/.test(mask);
    const script = !whileLoop && /^(当|定义|不刷新\s+定义|备用)(?:\s|\{)/.test(mask);
    const decl = value.match(/^(变量|列表|常量|背景|造型|声音|大小|坐标|方向|可见|旋转方式|音量|可拖拽)\s*[:：]\s*(.*)$/)
      || value.match(/^(?:(?:可见|隐藏)\s+)?(?:私有\s*)?(变量|列表|常量)\s+(.*)$/);
    const declarationLine = /^(?:(?:可见|隐藏)\s+)?(?:私有\s*)?(?:变量|列表|常量|背景|造型|声音|大小|坐标|方向|可见|旋转方式|音量|可拖拽)(?:\s|:|：|$)/.test(mask);
    if (!declarationLine && (/\{\s*[^\s}]/.test(structuralMask) || /[^\s{]\s*\}/.test(structuralMask)))
      issue('E_INLINE_BODY','动作和结束括号请各写一行，单行代码块会丢失动作');
    const wide = mask.search(/[（），“”‘’]/);
    if (wide >= 0 && !/^定义\s/.test(mask)) diagnostics.push({line, column:column + wide, length:1,
      code:'E_FULLWIDTH', severity:'error', can_convert_to_sb3:false,
      message:'请使用半角括号、逗号和直引号，例如 说("你好")。字符串内的中文标点无需修改。'});
    if (top) {
      scope = index;
      originals = null;
      stage = kind === '舞台';
      const title = stage ? '' : value.slice(2,-1).trim();
      existingTarget = stage
        ? vm?.runtime?.getTargetForStage?.() || null
        : vm?.runtime?.targets?.find(t => t.isOriginal && !t.isStage && (t.getName() === title || JSON.stringify(t.getName()) === title)) || null;
      locals = stage ? new Set() : namesOf(existingTarget);
      declaredCounts = new Map();
      types.clear(); signatures.clear(); constants.clear();
    } else if (script && stack.length !== 1) issue('E_NESTED_SCRIPT','事件、过程和备用脚本只能直接写在角色或舞台内');
    if (stack.length === 1 && !decl && !/^(?:可见|隐藏|私有)\s+(?:变量|列表)\s/.test(mask) && /^[\w\u4e00-\u9fff]+\s*[:：]/.test(mask) &&
        !/^(?:宽度|高度|初始位置|初始大小|初始方向|可见性|图层|原注释|注释|背景|造型|造型列表|背景列表|声音|音量)\s*[:：]/.test(mask))
      issue('E_PROPERTY','未知的初始属性：' + kind + '；声明变量请写 变量: "名称" = 值');
    const keyboard = value.match(/^当\s+按下键\(\s*"([^"\\]*)"\s*\)\s*\{/);
    if (keyboard && Array.from(keyboard[1]).length !== 1 &&
        !/^(?:any|space|enter|(?:up|down|left|right) arrow|backspace|delete|shift|control|alt|escape|tab|caps lock|home|end|page up|page down|insert|f(?:[1-9]|1[0-2])|空格|任意|回车|上移键|下移键|左移键|右移键)$/i.test(keyboard[1]))
      issue('E_KEY','无法识别按键「'+keyboard[1]+'」，例如 space 或 left arrow');
    if (/^当\s+/.test(mask)) {
      const name = mask.slice(1).trim();
      if ((!event.test(name) && !whileLoop && !/^\(.*>.*\)\s*\{/.test(name)) || /^绿旗被点击\s*\(/.test(name)) issue('E_EVENT','无法识别事件，请检查事件名称和参数');
      if (stage && /克隆/.test(name.split('(')[0])) issue('E_STAGE','舞台不能使用克隆事件');
    }
    if (/^否则/.test(mask) && ((closed !== '如果' && !closed.startsWith('扩展.')) || !/^否则\s*(?:\{|如果(?:\s|\()[\s\S]*\{)/.test(mask)))
      issue('E_ELSE','否则必须紧跟如果，且须以 { 或 如果 ... { 开始');
    closed = '';
    const isTopLevelBlockDecl = /^(?:函数|结构|记录(?:列表)?|未知|造型|背景|声音|造型列表|背景列表|(?:(?:可见|隐藏)\s+)?(?:私有\s*)?(?:变量|列表))(?:\s|\{|:|：)/.test(mask);
    if (stack.length === 1 && !top && !script && !decl && !mask.startsWith('@') &&
        !(header && isTopLevelBlockDecl) &&
        !/^(?:造型列表|背景列表|宽度|高度|初始位置|初始大小|初始方向|可见性|图层|原注释|注释)\s*[:：]/.test(mask)) {
      issue('E_TOP_LEVEL_ACTION', '动作必须写在事件、定义或备用块内（例如 当 绿旗被点击 { ... }），不能直接写在角色或舞台顶层');
    }
    if (decl) {
      const [, type, body] = decl;
      if (stack.length !== 1) issue('E_DECL_SCOPE','声明只能写在角色或舞台内，不能放进脚本');
      if (['变量','列表','常量'].includes(type)) {
        const match = body.match(/^("(?:[^"\\]|\\.)*"|[^\s=]+)\s*(?:=\s*(.*))?$/);
        let name = match?.[1];
        if (name?.startsWith('"')) { try { name = JSON.parse(name); } catch { name = match[1].slice(1, -1); } }
        if (match && !name) issue('E_NAME','声明名称不能为空');
        if (match && match[2] === '') issue('E_INITIAL','等号后缺少初始值；空文本请写 ""');
        if (name) {
          const key = type + ':' + name;
          const seen = (declaredCounts.get(key) || 0) + 1;
          declaredCounts.set(key, seen);
          const vmType = type === '列表' ? 'list' : '';
          const allowed = type === '常量' ? 1 : Math.max(1, countOf(existingTarget, vmType).get(name) || 0);
          if (seen > allowed) issue('E_DUPLICATE','重复声明：' + name);
          types.add(key);
          if (type === '常量') constants.add(name);
        }
        if (type === '列表' && /(?:\[|,)\s*,|,\s*\]/.test(mask)) issue('E_LIST_HOLE','列表漏填了一项，空文本请写 ""');
      } else if (['大小','坐标','方向','音量'].includes(type)) {
        if (types.has(type)) issue('E_DUPLICATE','重复声明初始' + type);
        types.add(type);
        if (type !== '坐标' && (!body || !Number.isFinite(Number(body)))) issue('E_INITIAL',type + '必须是数值');
      }
    }
    const constant = mask.match(/^常量\s+([^=\s]+)/);
    if (constant) constants.add(constant[1]);
    let params;
    if ((kind === '定义' || /^不刷新\s+定义\s/.test(mask)) && header) {
      const def = B.parseProcedureHeader(value.slice(0,-1).trim());
      if (def) {
        params = new Set(def.args);
        const key = def.explicitProccode ?? JSON.stringify([def.funcName,def.args.length]);
        if (signatures.has(key)) issue('E_DUP_PROC','过程签名重复：' + def.funcName);
        if (params.size !== def.args.length) issue('E_DUP_PARAM','过程的形参不能重名');
        signatures.add(key);
      }
    }
    if (stack.length >= 2 && !script && !decl) {
      const jump = mask.match(/^(退出重复|跳出重复|跳出循环|退出循环|继续循环|break|continue)\s*(\(.*\))?$/);
      if (jump && !(jump[2] && procedures.get(scope)?.has(jump[1]))) {
        issue('E_LOOP_JUMP','暂不支持「' + jump[1] + '」。退出循环请用 重复直到 (条件) { … }；跳过本轮剩余动作可用 如果 包住它们。');
        continue;
      }
      if (/^(?:(?:显示变量|隐藏变量|改变)\(\s*(?:""\s*\)|,)|(?:设\s+)?\+?=)/.test(value))
        issue('E_EMPTY_VARIABLE','请先在事件外声明变量，例如 变量: 得分 = 0，再填写变量名');
      if (!stage && globals.size && locals.size) {
        const collisions = new Map();
        const short = value.match(/^(?:设\s+)?([\w一-龥☁]+)\s*(?:\+=|=)/);
        const action = value.match(/^(?:设置|改变|显示|隐藏)变量\(\s*("(?:[^"\\]|\\.)*"|[\w一-龥☁]+)\s*[,)]/);
        let direct = short?.[1] || action?.[1];
        if (direct?.startsWith('"')) { try { direct = JSON.parse(direct); } catch { direct = null; } }
        if (direct && globals.has(direct) && locals.has(direct)) collisions.set(direct,value.indexOf(direct));
        // Locate brackets in the mask, then decode only their original contents.
        for (const m of mask.matchAll(/(?<![\p{L}\p{N}_])\[([^\[\]]+)\]/gu)) {
          const token = value.slice(m.index + 1, m.index + m[0].length - 1).trim();
          if (scopedRefPattern.test(token)) continue;
          try {
            const name = decode(token);
            if (globals.has(name) && locals.has(name)) collisions.set(name, m.index + 1 + Number(token.startsWith('"')));
          } catch { /* incomplete quoted identifier */ }
        }
        // Check unscoped bare identifiers in expression positions (after (, =, +, -, *, /, <, >, comma)
        // Skip strings and scoped references by scanning mask.
        const noScoped = mask.replace(/(?:舞台|角色)\.[\p{L}\p{N}_]+/gu, s=>' '.repeat(s.length));
        for (const m of noScoped.matchAll(/[=(+\-*/<>!,&|]\s*([\p{L}_☁][\p{L}\p{N}_☁]*)(?![\p{L}\p{N}_☁]|\s*[(:：.\[])/gu)) {
          const name = m[1], offset = m.index + m[0].length - name.length;
          if (value.startsWith(name,offset) && globals.has(name) && locals.has(name)) collisions.set(name,offset);
        }
        for (const [name,idx] of collisions) {
          const key = /^[\p{L}\p{N}_]+$/u.test(name) ? name : JSON.stringify(name);
          const col = idx >= 0 ? column + idx : column;
          diagnostics.push({line, column: col, length: name.length, code:'W_VARIABLE_SCOPE', severity:'warning',can_convert_to_sb3:true,
            message:'舞台和当前角色都有「' + name + '」。请明确指定 舞台.' + key + ' 或 角色.' + key + '。所有克隆体共同计数请写 改变变量(舞台.' + key + ', 1)。'});
        }
      }
      const broken = mask.match(/^(?:设\s+)?([^\s+=]+)\s*(\+\s+=)/);
      if (broken) {
        const offset = broken[0].length - broken[2].length;
        diagnostics.push({line, column:column+offset, length:broken[2].length, code:'E_SPLIT_ASSIGN',
          message:'加赋值符号中间不能有空格，请写 ' + value.slice(0,offset).trimEnd() + ' += ' + value.slice(broken[0].length).trim(),
          severity:'error',can_convert_to_sb3:false});
        continue;
      }
      const spare = stack[1].kind === '备用';
      if (spare) loose.add(line);
      if (!spare && !header && !/^(?:设\s+)?\[[^\]]+\]\s*(?:\+=|-=|=(?!=))/.test(mask) && /^(?:[\w\u4e00-\u9fff]+|\[[^\]]+\]|\(.*\))$/.test(mask) && !/^(?:显示|隐藏|清空|停止全部|删除此克隆体|删除克隆|图章|落笔|抬笔|碰到边缘就反弹|等待|停止所有声音)$/.test(mask))
        issue('E_ACTION','这里需要可执行的动作；独立的值请放进备用脚本');
      if (/^返回(?:\s|\()/.test(mask) && stack[1].kind !== '函数') issue('E_RETURN','返回只能写在函数中');
      if (stage && !spare && motion.test(mask)) issue('E_STAGE','舞台不支持该角色动作');
      if (parent?.terminal) {
        const deleted = parent.terminal === 'delete';
        const message = deleted ? '删除此克隆体() 会结束这个克隆体的脚本，不能再连接动作。请把计分等动作移到删除之前。'
          : parent.terminal === 'forever' ? '无限循环后不能继续连接动作' : '停止脚本后不能继续连接动作';
        (stack[1].afterCap ??= []).push({line,column,code:deleted ? 'E_AFTER_DELETE' : 'E_AFTER_STOP',
          message,severity:'error',can_convert_to_sb3:false});
      }
      if (/^(?:删除此克隆体|删除克隆)(?:\s*\(\s*\))?$/.test(mask)) parent.terminal = 'delete';
      if (/^停止(?:\s*\(|\s|全部$|$)/.test(value)) {
        try {
          const option = normalizeStopOption(B.extractStringArg(value,0,''), stage);
          if (!stopsOthers(option)) parent.terminal = true;
        } catch (error) { issue(error.code, error.message); }
      }
      if (/^(?:forever|重复\s*(?:无限(?:\s*次)?|执行|执行无限次)?)\s*\{$/.test(mask)) parent.terminal = 'forever';
      if (/空槽\s*\(\s*\)|(?:舞台|角色)\./.test(mask)) {
        if (/(?:舞台|角色)\.[\p{L}\p{N}_]+\s*\[/u.test(mask) ||
            /^(?:加入列表|列表添加|删除列表项?|清空列表|插入列表项?|替换列表项?|显示列表|隐藏列表|插入|替换)\s.*(?:舞台|角色)\./.test(mask))
          issue('E_LIST_SCOPE','请使用带括号的列表指令，例如 列表项(1, 舞台.L)');
        // Track nested calls in the mask, where quoted commas and parentheses are opaque.
        const calls = [];
        for (const m of mask.matchAll(/[(),]/g)) {
          if (m[0] === '(') {
            const prefix = mask.slice(0,m.index).trimEnd();
            const name = prefix.match(/[^\s(),=+*/<>!&|%-]+$/u)?.[0];
            if (name === '空槽' && /^\(\s*\)/.test(mask.slice(m.index))) {
              const owner = calls.at(-1);
              const branch = !owner && /^空槽\(\)$/.test(mask) && ['如果','否则'].includes(parent.kind);
              if (!branch && !owner?.supportsEmpty) issue('E_EMPTY_SLOT','普通输入不能使用空槽()，请填写数字或文本，例如 0 或 ""');
            }
            const supportsEmpty = name === '如果' || name?.startsWith('扩展.') || /^调用\s+[^()]+$/.test(prefix) || procedures.get(scope)?.has(name);
            calls.push({slot:listArgument.get(name), arg:0, start:m.index + 1, supportsEmpty});
            continue;
          }
          const call = calls.at(-1);
          if (!call) continue;
          if (call.slot === call.arg) {
            const token = B.stripOuterParens(value.slice(call.start,m.index).trim());
            if (/^(舞台|角色)\./.test(token)) {
              const match = scopedRefPattern.exec(token);
              const global = match?.[1] === '舞台';
              const owner = global ? vm?.runtime?.getTargetForStage?.() : !stage && existingTarget;
              const declared = global ? stageLists : !stage && lists.get(scope);
              let name;
              try { if (match) name = decode(match[2]); } catch { /* incomplete name */ }
              if (!name || !(declared?.has(name) || countOf(owner,'list').has(name)))
                issue('E_LIST_SCOPE','找不到列表 ' + token + '，请先在对应的舞台或角色中声明');
            }
          }
          if (m[0] === ')') calls.pop();
          else { call.arg++; call.start = m.index + 1; }
        }
      }
      const assignment = mask.match(/^(?:设\s+)?((?:舞台|角色)\.[\p{L}\p{N}_☁]+|\[[^\]]+\]|[\p{L}_☁][\p{L}\p{N}_☁]*(?:\[[^\]]+\])?)\s*([+\-*/%]?=)(?!=)/u);
      if (assignment) {
        const [, rawName, op] = assignment;
        const name = rawName.startsWith('[') && rawName.endsWith(']') ? rawName.slice(1, -1).trim() : rawName;
        if (!rawName.startsWith('[') && (constants.has(name) || stack[1].params?.has(name))) issue('E_READONLY',name + ' 是常量或形参，不能直接赋值');
        if (op !== '=' && ((op !== '+=' && op !== '-=') || /^(?:x坐标|y坐标|方向|大小)$/.test(name))) issue('E_ASSIGN_OP','不支持此复合赋值，请用普通赋值或对应的运动指令');
        const isBuiltin = /^(?:x坐标|y坐标|方向|大小|音量|__snapx_return)$/.test(name);
        const isScoped = /^(?:舞台|角色)\./.test(name);
        const isListIndex = /\[/.test(rawName) && !rawName.startsWith('[');
        if (!decl && !isBuiltin && !isScoped && !isListIndex && !constants.has(name) && !stack[1].params?.has(name)) {
          const declaredHere = (vars.get(scope)?.has(name)) || stageVars.has(name) || globals.has(name) || locals.has(name) || lists.get(scope)?.has(name) || stageLists.has(name);
          if (!declaredHere && !/^设\s/.test(mask)) {
            issue('E_UNDECLARED_VAR', `未声明变量「${name}」，请先在事件外写：变量 ${name} = 0`);
          }
        }
      }
      if (/(?:\(|,)\s*,|,\s*\)/.test(mask)) issue('E_ARGUMENT_HOLE','参数缺失，请填写数字或文本');
      if (!/\+\+$|--$/.test(mask) && /[+*/%\-]\s*(?:\)|,|$)/.test(mask)) issue('E_EXPRESSION','运算符后缺少表达式');
      if (/[(,=]\s*(?:移动|设置x|设置y|移到|等待|说|广播|调用\s+[^()]+)\s*\(/.test(mask)) issue('E_ACTION_VALUE','动作没有返回值，不能用作输入');
      const call = mask.match(/^([^()\s]+)\s*\((.*)\)$/);
      if (call && arity.has(call[1])) {
        const count = call[2].trim() ? B.splitArgs(call[2],true).length : 0;
        if (!arity.get(call[1]).includes(count)) issue('E_ARGUMENT_COUNT',call[1] + ' 需要 ' + arity.get(call[1]).join(' 或 ') + ' 个参数');
      }
    }
    if (header) stack.push({kind: /^否则\s+如果(?:\s|\()/.test(mask) ? '如果' : (kind === '不刷新' ? '定义' : kind),params,start:index});
  }
  if (stack[1]?.afterCap) diagnostics.push(...stack[1].afterCap);
  const scopedLines = new Set();
  for (const [i, row] of sourceRows.entries()) {
    if (/^(?:设\s+)?(?:舞台|角色)\.(?:[\p{L}\p{N}_]+|"(?:[^"\\]|\\.)*")\s*(?:\+=|=)/u.test(row.value)) {
      scopedLines.add(i + 1);
    }
  }
  const filtered = diagnostics.filter(d => !(scopedLines.has(d.line) &&
    (d.code === 'E008_NESTED_TARGET' || d.code === 'E010_MISSING_OPENING_BRACE')));
  const suffixLines = new Set(filtered.filter(d => d.code === 'E020_COMMAND_SUFFIX').map(d => d.line));
  const deduped = filtered.filter(d => d.code !== 'E_EXPRESSION' || !suffixLines.has(d.line));
  const specific = new Set(deduped.filter(d => d.severity==='error' && d.code!=='E002_UNKNOWN_COMMAND').map(d=>d.line));
  return deduped.filter(d=>d.code!=='E002_UNKNOWN_COMMAND' || !(specific.has(d.line) || (loose.has(d.line) && /^\s*[xy]坐标\(\)\s*$/.test(rows[d.line-1]))));
}

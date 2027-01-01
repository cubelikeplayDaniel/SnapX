export function readSpriteHeader(line: string): { name: string; token: string } | undefined {
  const match = /^角色\s+("(?:\\.|[^"\\])*"|“[^”]+”|'[^']+'|[^({\s][^({]*?)\s*(?:\([^)]*\))?\s*\{/.exec(line);
  if (!match) return;
  const token = match[1];
  let name = token;
  if (token.startsWith('"')) {
    try { name = JSON.parse(token); } catch { return; }
  } else if (token.startsWith('“') || token.startsWith("'")) name = token.slice(1, -1).trim();
  return name ? { name, token } : undefined;
}

// Keep UTF-16 columns while hiding comments and literal contents separately.
// Both navigation views use this scan so punctuation inside a name stays data.
export function navigationLines(source: string) {
  let block = false;
  return source.split('\n').map((raw) => {
    let text = '', code = '', quote = '';
    for (let i = 0; i < raw.length; i++) {
      const ch = raw[i], pair = raw.slice(i, i + 2);
      if (block) {
        text += ' '; code += ' ';
        if (pair === '*/') { block = false; i++; text += ' '; code += ' '; }
      } else if (quote) {
        text += ch; code += ' ';
        if (ch === '\\' && i + 1 < raw.length) { text += raw[++i]; code += ' '; }
        else if (ch === quote) quote = '';
      } else if (pair === '//') {
        text += ' '.repeat(raw.length - i); code += ' '.repeat(raw.length - i);
        break;
      } else if (pair === '/*') {
        block = true; i++; text += '  '; code += '  ';
      } else {
        if (ch === '"' || ch === "'" || ch === '“') quote = ch === '“' ? '”' : ch;
        text += ch; code += quote ? '_' : ch;
      }
    }
    return { text, code };
  });
}

export function navigationName(token: string): string | undefined {
  const text = token.trim();
  if (text.startsWith('"')) {
    try { return JSON.parse(text); } catch { return; }
  }
  if (/^'[^']*'$|^“[^”]*”$/.test(text)) return text.slice(1, -1).trim();
  if (/^["'“]/.test(text)) return;
  return text;
}

export function navigationCalls(line: { text: string; code: string }) {
  const calls: { name: string; start: number; args: { text: string; start: number; end: number }[] }[] = [];
  for (const match of line.code.matchAll(/[a-zA-Z_\u3400-\u9fff][a-zA-Z_0-9\u3400-\u9fff]*\s*\(/g)) {
    const open = match.index! + match[0].length - 1;
    const args: { text: string; start: number; end: number }[] = [];
    let depth = 0, start = open + 1;
    for (let i = start; i < line.code.length; i++) {
      const ch = line.code[i];
      if (!depth && (ch === ',' || ch === ')')) {
        const raw = line.text.slice(start, i), text = raw.trim();
        const offset = start + raw.search(/\S|$/);
        args.push({ text, start: offset, end: offset + text.length });
        if (ch === ')') { calls.push({ name: match[0].slice(0, -1).trim(), start: match.index!, args }); break; }
        start = i + 1;
      } else if ('([{'.includes(ch)) depth++;
      else if (')]}'.includes(ch)) depth--;
    }
  }
  return calls;
}

// The index follows unsaved source. Runtime observations never feed back into the document.
export type WorkFile = {
  id: string;
  name: string | null;
  path: string;
  text: string;
  saved: string | undefined;
  added?: boolean;
  synced: string;
  conflict: boolean;
  vmId?: string;
};
export type Place = { file: WorkFile; line: number; column?: number; length?: number; text: string; label: string; kind: string; name: string };
export function sourceIndex(files: WorkFile[], mode: 'outline' | 'messages' | 'search', filter: string) {
  const rows: Place[] = [],
    needle = filter.trim().toLowerCase();
  // Literal matching on the original string keeps Monaco's UTF-16 columns intact.
  const pattern = mode === 'search' && needle
    ? new RegExp(filter.trim().replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'giu') : undefined;
  let count = 0;
  for (const file of files) {
    let name = file.name || '舞台';
    const lines = file.text.split('\n');
    const source = navigationLines(file.text);
    for (let i = 0; i < lines.length; i++) {
      const text = lines[i].trim();
      if (!text) continue;
      const row = source[i], code = row.code.trim(), clean = row.text.trim();
      if (/^角色\s/.test(code)) name = readSpriteHeader(clean)?.name || name;
      else if (/^舞台\s*[{(]/.test(code)) name = '舞台';
      let label = text,
        kind = '匹配';
      if (mode === 'search') {
        if (!pattern) continue;
        const raw = lines[i];
        for (const match of raw.matchAll(pattern)) {
          count++;
          if (rows.length >= 300) continue;
          const at = match.index!, length = match[0].length;
          const left = Math.max(0, at - 5), right = Math.min(raw.length, at + length + 48);
          label = (left ? '…' : '') + raw.slice(left, right).trim() + (right < raw.length ? '…' : '');
          rows.push({file, line: i + 1, column: at + 1, length, text, label, kind, name});
        }
        continue;
      } else {
        if (mode === 'outline') {
          const symbol = /^(舞台|角色|当|备用|函数|定义|列表|变量)(?=[\s:{：])/.exec(code);
          if (!symbol) continue;
          kind = symbol[1];
          label = clean.replace(/\s*\{\s*$/, '');
        } else {
          const event = navigationCalls(row).find((call) =>
            /^(收到消息|接收到消息|广播并等待|广播)$/.test(call.name) &&
            /^(?:当\s*)?$/.test(row.code.slice(0, call.start).trim()),
          );
          if (!event) continue;
          kind = event.name.includes('收到') ? '接收' : event.name === '广播' ? '发送' : '等待';
          label = event.args.map((arg) => navigationName(arg.text) || arg.text).join(', ');
        }
      }
      if (needle && ![name, label, kind, file.path].some((v) => v.toLowerCase().includes(needle))) continue;
      count++;
      if (rows.length < 300) rows.push({ file, line: i + 1, text, label, kind, name });
    }
  }
  if (mode === 'messages') rows.sort((x, y) => x.label.localeCompare(y.label));
  return { rows, count };
}
// Compare one contiguous edit window, retaining exact blank lines and literal values.
export function changedLines(before: string, after: string) {
  const a = before.split('\n'),
    b = after.split('\n');
  let first = 0,
    lastA = a.length,
    lastB = b.length;
  while (first < lastA && first < lastB && a[first] === b[first]) first++;
  while (lastA > first && lastB > first && a[lastA - 1] === b[lastB - 1]) {
    lastA--;
    lastB--;
  }
  return { line: first + 1, before: a.slice(first, lastA), after: b.slice(first, lastB) };
}
export function valueOf(value: unknown): string {
  if (Array.isArray(value))
    return (
      '[' + value.slice(0, 8).map(valueOf).join(', ') + (value.length > 8 ? ' …' : '') + '] · ' + value.length
    );
  return typeof value === 'string'
    ? JSON.stringify(value.length > 160 ? value.slice(0, 160) + '…' : value)
    : String(value);
}

// Collapse contiguous keystrokes in the view only. The version log remains exact.
export function groupedHistory(entries: { id: string; version: number; actor: string }[]) {
  const rows: { id: string; version: number; first: number; actor: string }[] = [];
  for (const item of entries) {
    const prev = rows.at(-1);
    if (
      prev &&
      prev.id === item.id &&
      prev.actor === 'human' &&
      item.actor === 'human' &&
      prev.version + 1 === item.version
    )
      prev.version = item.version;
    else rows.push({ ...item, first: item.version });
  }
  return rows.reverse();
}

// TurboWarp may keep just the event hat on the stack while executing compiled code.
export function sampledOpcode(thread: any): string {
  const id = thread.stack?.at(-1);
  if (!id || id === thread.topBlock) return '当前位置未知';
  return thread.target?.blocks?.getBlock(id)?.opcode || '当前位置未知';
}

// Resolve static dropdowns only against the project to which the file belongs.
// A missing asset can be added later; never block execution or rewrite the literal.
export function menuWarnings(text: string, targets: any[]) {
  const live = targets.filter(t => t.isOriginal);
  const stage = live.find(t => t.isStage);
  if (!stage) return [];
  const roles = new Map(live.filter(t => !t.isStage).map(t => [t.getName(), t]));
  const lines = navigationLines(text);
  const warnings: {line:number;column:number;length:number;message:string;severity:string;code:string}[] = [];
  let owner: any;
  for (const [i, row] of lines.entries()) {
    const code = row.code.trim();
    if (/^舞台\s*[{(]/.test(code)) { owner = stage; continue; }
    if (/^角色\s/.test(code)) { owner = roles.get(readSpriteHeader(row.text.trim())?.name); continue; }
    if (!owner) continue;
    for (const call of navigationCalls(row)) {
      if (call.args.length !== 1 || !(call.name === '碰到' ||
        (call.start === row.code.search(/\S/) && /^(?:切换造型|换成造型|切换背景|换成背景|播放声音(?:并等待|等待播完)?|移到|面向角色|克隆|创建克隆)$/.test(call.name)))) continue;
      const arg = call.args[0];
      if (!/^(?:"(?:\\.|[^"\\])*"|'[^']*'|“[^”]*”)$/.test(arg.text)) continue;
      const name = navigationName(arg.text);
      if (!name || (call.name !== '碰到' && Number.isFinite(Number(name)))) continue;
      const kind = call.name.includes('造型') ? '造型' : call.name.includes('背景') ? '背景'
        : call.name.includes('声音') ? '声音' : '角色';
      if (kind === '角色') {
        if (call.name === '碰到') {
          if (roles.has(name) || /^(_edge_|边缘|舞台边缘|鼠标|鼠标指针|_mouse_)$/.test(name)) continue;
        } else if (roles.has(name) || /^(_mouse_|_random_|_myself_|_stage_|鼠标指针|鼠标|随机位置|随机|自己|舞台)$/.test(name)) continue;
      } else {
        if (kind === '背景' && /^(next backdrop|previous backdrop|random backdrop|上一个背景|下一个背景|随机背景)$/.test(name)) continue;
        const assets = kind === '背景' ? stage.getCostumes() : kind === '造型' ? owner.getCostumes() : owner.getSounds();
        if (assets.some((a: any) => a.name === name)) continue;
      }
      warnings.push({line:i+1,column:arg.start+1,length:arg.end-arg.start,code:'W_MENU_REFERENCE',severity:'warning',
        message:`找不到${kind}「${name}」，请核对名称或添加${kind}`});
    }
  }
  return warnings;
}

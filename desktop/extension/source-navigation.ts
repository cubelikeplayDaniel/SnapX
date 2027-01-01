import { invalidSpriteName } from './sprite-name';
import * as m from '@theia/monaco-editor-core';
import { navigationCalls, navigationLines, navigationName, readSpriteHeader } from './tool-data';

type SymbolKind = 'role' | 'message' | 'variable' | 'list' | 'procedure' | 'data';
type Entry = { name: string; kind: SymbolKind; definition: boolean; scope?: 'stage' | 'local'; uri: m.Uri; range: m.Range };
const identifier = /[a-zA-Z_\u3400-\u9fff][a-zA-Z_0-9\u3400-\u9fff]*/g;
// Static name arguments, using the compiler's argument order.
const nameArguments: Record<string, [SymbolKind, number]> = {
  设置变量: ['variable', 0], 改变变量: ['variable', 0], 显示变量: ['variable', 0],
  隐藏变量: ['variable', 0], 变量增加: ['variable', 0],
  加入列表: ['list', 1], 列表添加: ['list', 0], 删除列表项: ['list', 1],
  从列表删除: ['list', 0], 清空列表: ['list', 0], 插入列表项: ['list', 2],
  替换列表项: ['list', 1], 列表项: ['list', 1], 查找列表编号: ['list', 1],
  列表长度: ['list', 0], 列表包含: ['list', 0], 列表内容: ['list', 0],
  显示列表: ['list', 0], 隐藏列表: ['list', 0],
  收到消息: ['message', 0], 接收到消息: ['message', 0],
  广播: ['message', 0], 广播并等待: ['message', 0],
  移到: ['role', 0], 面向: ['role', 0], 碰到: ['role', 0], 到的距离: ['role', 0],
  克隆: ['role', 0], 创建克隆体: ['role', 0],
};
function entries(model: m.editor.ITextModel) {
  const items: Entry[] = [];
  let depth = 0, stage = false;
  const bindings: { depth: number; names: Set<string> }[] = [];
  for (const [i, row] of navigationLines(model.getLinesContent().join('\n')).entries()) {
    const { text, code } = row;
    const occupied: [number, number][] = [];
    const add = (name: string | undefined, kind: SymbolKind, definition: boolean, start: number, end: number) => {
      if (!name) return;
      occupied.push([start, end]);
      items.push({ name, kind, definition, uri: model.uri, range: new m.Range(i + 1, start + 1, i + 1, end + 1) });
    };
    if (/^\s*舞台\s*[{(]/.test(code)) stage = true;
    if (/^\s*角色\s/.test(code)) {
      const header = readSpriteHeader(text.trim());
      if (header) {
        const start = text.indexOf(header.token, text.indexOf('角色') + 2);
        add(header.name, 'role', true, start, start + header.token.length);
      }
      // Header names and inline attributes are not variable reads.
      depth += (code.match(/\{/g) || []).length - (code.match(/\}/g) || []).length;
      continue;
    }
    const declaration = /^(\s*(?:私有\s*)?(变量|列表)\s*[:：]?\s*)(.+?)\s*=/d.exec(text);
    if (declaration && /^\s*(?:私有\s*)?(变量|列表)(?=[\s:：])/.test(code)) {
      const [start, end] = declaration.indices![3];
      add(navigationName(declaration[3]), declaration[2] === '列表' ? 'list' : 'variable', true, start, end);
    }
    const proc = /^(\s*(?:定义|函数)\s+)([^({]+?)\s*\(([^()]*)\)/d.exec(text);
    const localNames = new Set(bindings.filter((scope) => scope.depth <= depth).flatMap((scope) => [...scope.names]));
    let bodyStart = 0;
    if (proc && /^\s*(定义|函数)\s/.test(code)) {
      const [start, end] = proc.indices![2];
      add(proc[2].trim(), 'procedure', true, start, end);
      proc[3].split(',').map((name) => name.trim()).filter(Boolean).forEach((name) => localNames.add(name));
      bodyStart = proc[0].length;
    }
    const local = /^\s*局部\s+([a-zA-Z_\u3400-\u9fff][a-zA-Z_0-9\u3400-\u9fff]*)\s*=/d.exec(code);
    if (local) occupied.push(local.indices![1]);
    // Desktop scoped variable references: 舞台.miss / 角色.miss / 舞台."my score"
    for (const match of text.matchAll(/(舞台|角色)\.([\p{L}\p{N}_]+|"(?:[^"\\]|\\.)*")/gu)) {
      const start = match.index!, end = start + match[0].length;
      if (code.slice(start, start + 2).trim() !== match[1] || occupied.some(([a, b]) => start >= a && start < b)) continue;
      const scope = match[1] === '舞台' ? 'stage' : 'local';
      const name = navigationName(match[2]);
      if (!name) continue;
      occupied.push([start, end]);
      items.push({ name, kind: 'variable', definition: false, scope, uri: model.uri, range: new m.Range(i + 1, start + 1, i + 1, end + 1) } as Entry);
    }
    // [name] is the explicit variable form. A list subscript is scanned as an
    // expression, so its numeric index can never become a symbol.
    for (const match of code.matchAll(/\[([^\[\]]+)\]/gd)) {
      if (/[a-zA-Z_0-9\u3400-\u9fff]$/.test(code.slice(0, match.index))) continue;
      const name = match[1].trim();
      if (!name || !Number.isNaN(Number(name)) || name.includes('_') && /^_+$/.test(name)) continue;
      const start = match.indices![1][0] + match[1].indexOf(name);
      // Restrict this legacy form to a name, not an array literal or expression.
      if (/[,()+*/%=<>!]/.test(name)) continue;
      add(name, 'variable', false, start, start + name.length);
    }
    for (const call of navigationCalls(row)) {
      if (call.start < bodyStart || occupied.some(([start, end]) => call.start >= start && call.start < end)) continue;
      const spec = nameArguments[call.name], arg = spec && call.args[spec[1]];
      if (arg && /^["'“]/.test(arg.text)) {
        add(navigationName(arg.text), spec[0], /^(收到消息|接收到消息)$/.test(call.name), arg.start, arg.end);
      } else if (arg && spec[0] === 'variable' && /^(舞台|角色)\./.test(arg.text)) {
        // Already indexed by the scoped-variable pass above.
      }
      if (code[call.start - 1] === '@' || /调用\s+$/.test(code.slice(0, call.start)))
        add(call.name, 'procedure', false, call.start, call.start + call.name.length);
      else if (!spec) add(call.name, 'procedure', false, call.start, call.start + call.name.length);
    }
    for (const match of code.matchAll(identifier)) {
      const start = match.index!, end = start + match[0].length;
      if (start < bodyStart || occupied.some(([a, b]) => start >= a && start < b) || localNames.has(match[0])) continue;
      // Attribute names, keywords and command names have their own syntax.
      if (/^\s*[:：(]/.test(code.slice(end)) || /[a-zA-Z_0-9\u3400-\u9fff]/.test(code[start - 1] || '')) continue;
      add(match[0], /^\s*\[/.test(code.slice(end)) ? 'list' : 'data', false, start, end);
    }
    if (proc && code.includes('{')) bindings.push({ depth: depth + 1, names: localNames });
    if (local) bindings.push({ depth, names: new Set([local[1]]) });
    depth += (code.match(/\{/g) || []).length - (code.match(/\}/g) || []).length;
    while (bindings.length && bindings[bindings.length - 1].depth > depth) bindings.pop();
  }
  return { items, stage };
}
const cache = new WeakMap<m.editor.ITextModel, { v: number; data: ReturnType<typeof entries> }>();
function index(model: m.editor.ITextModel) {
  let entry = cache.get(model);
  const v = model.getVersionId();
  if (!entry || entry.v !== v) {
    entry = { v, data: entries(model) };
    cache.set(model, entry);
  }
  return entry.data;
}
export function locations(model: m.editor.ITextModel, pos: m.Position) {
  const group: m.editor.ITextModel[] = (window as any).snapxProject?.models?.() || [];
  if (!group.includes(model)) return;
  const all = group.flatMap((doc) => index(doc).items);
  const sameUri = (a: m.Uri, b: m.Uri) => a.toString() === b.toString();
  const stage = group.find((doc) => index(doc).stage)?.uri;
  const definition = (entry: Entry, kind: SymbolKind) => {
    const defs = all.filter((item) => item.definition && item.kind === kind && item.name === entry.name);
    if (entry.scope === 'stage') return defs.find((item) => stage && sameUri(item.uri, stage));
    if (entry.scope === 'local') return defs.find((item) => (!stage || !sameUri(item.uri, stage)) && sameUri(item.uri, entry.uri));
    return defs.find((item) => sameUri(item.uri, entry.uri)) || defs.find((item) => stage && sameUri(item.uri, stage));
  };
  const resolved = all.flatMap((entry) => {
    if (entry.kind === 'data') {
      const def = definition(entry, 'variable') || definition(entry, 'list');
      return def ? [{ ...entry, kind: def.kind }] : [];
    }
    if (entry.kind === 'procedure' && !entry.definition && !all.some((item) =>
      item.definition && item.kind === 'procedure' && item.name === entry.name && sameUri(item.uri, entry.uri))) return [];
    return [entry];
  });
  const at = resolved.find((entry) => sameUri(entry.uri, model.uri) &&
    entry.range.startLineNumber === pos.lineNumber && pos.column >= entry.range.startColumn && pos.column < entry.range.endColumn);
  if (!at) return;
  let matches = resolved.filter((entry) => entry.kind === at.kind && entry.name === at.name);
  if (at.kind === 'procedure') matches = matches.filter((entry) => sameUri(entry.uri, at.uri));
  if (at.kind === 'variable' || at.kind === 'list') {
    const owner = (entry: Entry) => definition(entry, entry.kind)?.uri || (entry.scope === 'local' ? entry.uri : stage || entry.uri);
    matches = matches.filter((entry) => sameUri(owner(entry), owner(at)));
  }
  return { at, matches };
}
export function registerSourceNavigation() {
  m.languages.registerDefinitionProvider('snapx', {
    provideDefinition(model, p) {
      const l = locations(model, p);
      return l?.matches.filter((e) =>
        l.at.kind === 'message' && l.at.definition ? !e.definition : e.definition,
      );
    },
  });
  m.languages.registerReferenceProvider('snapx', {
    provideReferences(model, p, ctx) {
      return locations(model, p)?.matches.filter((e) => ctx.includeDeclaration || !e.definition);
    },
  });
  m.languages.registerRenameProvider('snapx', {
    resolveRenameLocation(model, p) {
      const hit = locations(model, p)?.at;
      return hit?.kind === 'role' && hit.definition ? { range: hit.range, text: hit.name } : undefined;
    },
    provideRenameEdits(model, p, name) {
      const hit = locations(model, p)?.at;
      const reject = (rejectReason: string) => ({ edits: [], rejectReason });
      if (hit?.kind !== 'role' || !hit.definition) return reject('请在角色声明处改名');
      const project = (window as any).snapxProject.list();
      const value = renameValue(name);
      const error = rejectName(project, value);
      if (error) return reject(error);
      // Only change the declaration. SplitProject.compile delegates the binding and menus to Scratch.
      return {
        edits: [
          {
            resource: model.uri,
            versionId: model.getVersionId(),
            textEdit: { range: hit.range, text: roleToken(model, hit.range, value) },
          },
        ],
      };
    },
  });
}

export function showReferences(
  model: m.editor.ITextModel,
  pos: m.Position,
  open: (file: m.Uri, line: number) => Promise<void>,
) {
  const result = locations(model, pos);
  if (!result?.matches.length) return false;
  const d = document.createElement('dialog');
  d.className = 'sx-review sx-locations';
  const title = document.createElement('h3');
  title.textContent = result.at.name + ' · ' + result.matches.length + ' 处声明和引用';
  d.append(title);
  const models: m.editor.ITextModel[] = (window as any).snapxProject.models();
  const root = document.createElement('div');
  root.style.cssText = 'display:grid;gap:3px;max-height:54vh;overflow:auto';
  d.append(root);
  const lookup = new Map(models.map((m) => [m.uri, m]));
  for (const hit of result.matches) {
    const doc = lookup.get(hit.uri);
    if (!doc) continue;
    const line = hit.range.startLineNumber,
      version = doc.getVersionId();
    const b = document.createElement('button');
    b.className = 'theia-button';
    b.style.cssText = 'text-align:left;margin:0;overflow:hidden;white-space:nowrap;text-overflow:ellipsis';
    b.textContent =
      (hit.definition ? '声明' : '引用') +
      '   ' +
      hit.uri.path.split('/').pop() +
      ':' +
      line +
      '     ' +
      doc.getLineContent(line).trim().slice(0, 240);
    b.onclick = async () => {
      if (doc.isDisposed() || doc.getVersionId() !== version) {
        title.textContent = '源码已更改，请重新查找';
        return;
      }
      try {
        d.close();
        await open(hit.uri, line);
      } catch (e) {
        title.textContent = String(e);
        if (!d.open) {
          document.body.append(d);
          d.showModal();
        }
      }
    };
    root.append(b);
  }
  const close = document.createElement('button');
  close.className = 'theia-button';
  close.textContent = '关闭';
  close.onclick = () => d.close();
  d.append(close);
  d.onclose = () => d.remove();
  document.body.append(d);
  d.showModal();
  return true;
}

function rejectName(project: any, name: string) {
  if (
    !name ||
    name !== name.trim() ||
    /[{}\r\n]/.test(name) ||
    invalidSpriteName(name) ||
    project.units.some((u: any) => u.name === name)
  )
    return '角色名无效或已被占用';
  if (project.units.some((u: any) => u.draft || u.conflict)) return '请先处理未同步的草稿或冲突';
  return '';
}
export function renameRole(editor: m.editor.ICodeEditor, model: m.editor.ITextModel, pos: m.Position) {
  const hit = locations(model, pos),
    project = (window as any).snapxProject;
  if (hit?.at.kind !== 'role' || !hit.at.definition) return false;
  const v = model.getVersionId(),
    d = document.createElement('dialog');
  d.className = 'sx-review sx-rename';
  const f = document.createElement('form');
  const name = document.createElement('input');
  name.className = 'theia-input';
  name.value = hit.at.name;
  name.setAttribute('aria-label', '新角色名');
  const h = document.createElement('h3');
  h.textContent = '重命名角色 · ' + hit.at.name;
  const hint = document.createElement('p');
  hint.textContent = '同步更新角色和积木中的角色引用。';
  const ok = document.createElement('button'),
    cancel = document.createElement('button');
  ok.type = 'submit';
  ok.textContent = '重命名';
  cancel.textContent = '取消';
  cancel.type = 'button';
  ok.className = cancel.className = 'theia-button';
  name.addEventListener('keydown', (e) => {
    if (e.key === 'Enter' && !e.isComposing && e.keyCode !== 229) {
      e.preventDefault();
      e.stopPropagation();
      f.requestSubmit(ok);
    }
  });
  cancel.onclick = () => d.close();
  f.onsubmit = (e) => {
    e.preventDefault();
    const input = name.value;
    const value = renameValue(input);
    if (!value) {
      hint.textContent = '角色名无效';
      return;
    }
    if (value === hit.at.name) {
      d.close();
      return;
    }
    if (
      model.isDisposed() ||
      model !== editor.getModel() ||
      model.getVersionId() !== v ||
      project !== (window as any).snapxProject
    ) {
      hint.textContent = '源文件已变更，请重新选择角色';
      return;
    }
    const error = rejectName(project.list(), value);
    if (error) {
      hint.textContent = error;
      name.focus();
      return;
    }
    model.pushStackElement();
    model.pushEditOperations([], [{ range: hit.at.range, text: roleToken(model, hit.at.range, value) }], () => null);
    model.pushStackElement();
    d.close();
  };
  f.append(h, name, hint, cancel, ok);
  d.append(f);
  d.onclose = () => {
    d.remove();
    if (editor.getModel() === model) editor.focus();
  };
  document.body.append(d);
  d.showModal();
  name.select();
  return true;
}

function roleToken(model: m.editor.ITextModel, range: m.Range, name: string) {
  const current = model.getValueInRange(range).trim();
  return /^['"“]/.test(current) || /[\s(){}'"\\]|\/\//.test(name) ? JSON.stringify(name) : name;
}
function renameValue(input: string) {
  const value = input.trim();
  if (value.startsWith('"')) {
    try { return JSON.parse(value) as string; } catch { return ''; }
  }
  if (/^“[^”]*”$|^'[^']*'$/.test(value)) return value.slice(1, -1).trim();
  return value;
}

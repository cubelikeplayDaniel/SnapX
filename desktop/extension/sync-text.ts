import { readSpriteHeader } from './language/snapx-sprite-header';

// Slice by actual target headers. Keep the preamble, names with spaces, relative
// order, and exact bytes of every section outside the affected sprite.
export function sections(text: string) {
  const starts: { index: number; header: string; isStage: boolean }[] = [];
  let depth = 0;
  let inLineComment = false;
  let inBlockComment = false;
  let quote: string | undefined;
  let atLineStart = true;
  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    const next = text[i + 1];
    if (inLineComment) {
      if (ch === '\n') { inLineComment = false; atLineStart = true; }
      continue;
    }
    if (inBlockComment) {
      if (ch === '*' && next === '/') { inBlockComment = false; i++; }
      else if (ch === '\n') atLineStart = true;
      continue;
    }
    if (quote) {
      if (ch === '\\' && i + 1 < text.length) { i++; continue; }
      if (ch === quote) quote = undefined;
      else if (ch === '\n') { quote = undefined; atLineStart = true; }
      continue;
    }
    if (ch === '/' && next === '/') { inLineComment = true; i++; atLineStart = false; continue; }
    if (ch === '/' && next === '*') { inBlockComment = true; i++; atLineStart = false; continue; }
    if (ch === '"' || ch === "'") { quote = ch; atLineStart = false; continue; }
    if (ch === '“') { quote = '”'; atLineStart = false; continue; }
    if (atLineStart && depth === 0 && (ch === '舞台'[0] || ch === '角色'[0])) {
      const m = /^(舞台(?=[ \t]*[({])|角色[ \t]+[^\r\n]*)/.exec(text.slice(i));
      if (m) {
        let lineStart = i; while (lineStart > 0 && (text[lineStart - 1] === ' ' || text[lineStart - 1] === '\t')) lineStart--; starts.push({ index: lineStart, header: m[1], isStage: m[1] === '舞台' });
        atLineStart = false;
        continue;
      }
    }
    if (ch === '{') { depth++; atLineStart = false; }
    else if (ch === '}') { if (depth > 0) depth--; atLineStart = false; }
    else if (ch === '\n') atLineStart = true;
    else if (ch !== ' ' && ch !== '\t' && ch !== '\r') atLineStart = false;
  }
  if (!starts.length) return;
  const parts = new Map<string, string>([['prefix', text.slice(0, starts[0].index)]]);
  for (const [i, match] of starts.entries()) {
    const name = match.isStage ? 'stage' : readSpriteHeader(match.header)?.name;
    if (!name) return;
    const key = match.isStage ? 'stage' : 'sprite:' + name;
    if (parts.has(key)) return;
    parts.set(key, text.slice(match.index, starts[i + 1]?.index));
  }
  return parts;
}

// The decompiler inserts blank lines and implicit metadata like coordinates.
// Those are not competing edits. Only adapt separators when the actual scripts
// match byte-for-byte. Never trim literal slots, expressions, or comments.
function scripts(section: string) {
  const end = section.lastIndexOf('\n}') + 1;
  if (!end || !/^\}[ \t\r\n]*$/.test(section.slice(end))) return;
  const body = section.slice(0, end);
  const first = body.search(/^    (?:当[ \t]+|备用[ \t]*\{)/m);
  const prefix = first < 0 ? body : body.slice(0, first);
  if (prefix.includes('/*') || /^\s*(?:函数|定义|记录|自定义)\s/m.test(prefix)) return;
  const stacks = first < 0 ? [] : body.slice(first).split(/(?=^    (?:当[ \t]+|备用[ \t]*\{))/m);
  return { prefix, stacks, tail: section.slice(end) };
}
const content = (s: string) => s.replace(/(?:\r?\n[ \t]*)+$/, '');

// Recognize only an exact permutation of complete, canonical stacks, as was
// produced by the old SB3 key-order bug. Do not compare user source or ignore
// changed statements, notes, headers, or declarations.
export function sameCanonicalStacksInDifferentOrder(before: string, after: string) {
  if (before === after) return false;
  const split = (text: string) => {
    const lines = text.split('\n');
    const stacks: string[] = [];
    const first = lines.findIndex(line => /^    (?:当 |定义 |备用 \{)/.test(line));
    if (first < 0) return;
    let i = first;
    for (;;) {
      while (lines[i] === '') i++;
      if (!/^    (?:当 |定义 |备用 \{)/.test(lines[i] || '')) break;
      const end = lines.indexOf('    }', i + 1);
      if (end < 0 || lines.slice(i + 1, end).some(line => line && !line.startsWith('        '))) return;
      stacks.push(lines.slice(i, end + 1).join('\n'));
      i = end + 1;
    }
    // Comments between stacks (including opaque multiline text) are not
    // reorderable. The only allowed remainder is canonical floating notes.
    const tail = lines.slice(i);
    if (tail.some(line => /^    (?:当 |定义 |备用 \{)/.test(line))) return;
    return { prefix: lines.slice(0, first).join('\n'), stacks, tail: tail.join('\n') };
  };
  const a = split(before), b = split(after);
  if (!a || !b || a.prefix !== b.prefix || a.tail !== b.tail || a.stacks.length !== b.stacks.length) return false;
  if (!a.stacks.some((s, i) => s !== b.stacks[i])) return false;
  a.stacks.sort();
  b.stacks.sort();
  return a.stacks.every((s, i) => s === b.stacks[i]);
}
function projectStacks(base: string, source: string, remote: string) {
  const b = scripts(base),
    s = scripts(source),
    r = scripts(remote);
  if (
    !b ||
    !s ||
    !r ||
    !b.stacks.length ||
    b.stacks.length !== s.stacks.length ||
    b.prefix !== r.prefix ||
    b.tail !== r.tail ||
    b.stacks.some((v, i) => content(v) !== content(s.stacks[i]))
  )
    return;
  const body = r.stacks
    .map((v, i) => {
      if (i === r.stacks.length - 1 || !s.stacks[i]) return v;
      return content(v) + s.stacks[i].slice(content(s.stacks[i]).length);
    })
    .join('');
  return s.prefix + body + s.tail;
}
// A synchronized pair already describes the same scripts, even when a
// user wrote them without the decompiler's indentation, separators or sugar.
// Only splice a unique, contiguous edit between unchanged canonical lines.
// Never infer row correspondence across generated code, comments or stacks
// with different structure. Keep all untouched source lines byte for byte.
function projectScriptSplice(base: string, source: string, remote: string) {
  if ([base, source, remote].some(t => /\/\*|\/\/|^\s*(?:函数|定义|记录|自定义)\s/m.test(t))) return;
  const rows = (text: string) => text.split('\n').map((line, i) => ({
    i, code: line.trim(), indent: line.match(/^[ \t]*/)![0], line: line.replace(/\r$/, ''),
  })).filter(x => x.code);
  const b = rows(base), s = rows(source), r = rows(remote);
  if (b.length !== s.length || b.length < 3 || !r.length) return;
  const shape = (code: string) => /^(?:当\s|备用\s*\{|\})/.test(code) ? code : code.endsWith('{') ? '{' : '-';
  if (b.some((x, i) => shape(x.code) !== shape(s[i].code))) return;
  const first = b.findIndex(x => /^(?:当\s|备用\s*\{)/.test(x.code));
  if (first < 0) return;
  let a = 0, z = 0;
  const n = Math.min(b.length, r.length);
  while (a < n && b[a].line === r[a].line) a++;
  while (z < n - a && b[b.length-1-z].line === r[r.length-1-z].line) z++;
  if (a === n && b.length === r.length) return source;
  if (a <= first || !z) return;
  const end = b.length-z, next = r.length-z;
  // Only whole simple statements; ambiguous repeated neighbours, structural
  // changes and edits of an abbreviated expression use the normal projector.
  const removed = b.slice(a,end), added = r.slice(a,next);
  if (removed.some((x,i) => x.code !== s[a+i].code) ||
      [...removed,...added].some(x => !/^[^{}]+\)$/.test(x.code))) return;
  if (!removed.length && added[added.length-1].line === b[a-1].line ||
      !added.length && removed[removed.length-1].line === r[a-1].line) return;
  const anchor = b[a].code === '}' && !removed.length ? a-1 : a;
  const shifted = added.map(x => x.indent.length - b[anchor].indent.length);
  if (shifted.some(d => d !== 0 && d !== 4)) return;
  const eol = source.includes('\r\n') ? '\r\n' : '\n';
  const indent = s[anchor].indent;
  const lines = source.split('\n');
  if (removed.length && s[end-1].i-s[a].i+1 !== removed.length) return;
  lines.splice(s[a].i, removed.length, ...added.map((x,i) => indent +
    (shifted[i] ? (indent.includes('\t') ? '\t' : '    ') : '') + x.code + eol.slice(0,-1)));
  return lines.join('\n');
}
export function projectEdits(api: any, base: string, source: string, remote: string): string {
  if (base === remote) return source;
  const b = sections(base),
    s = sections(source),
    r = sections(remote);
  if (b && s && r) {
    for (const [key, old] of b) {
      const next = r.get(key),
        prev = s.get(key);
      if (!next || !prev || key === 'prefix' || old === next || old === prev) continue;
      // A short source may omit default costumes/backdrops. When only that
      // list changes, materialize the whole ordered list without introducing
      // unrelated implicit metadata or replacing scripts and comments.
      const media = key === 'stage' ? /^    背景: .+\n/gm : /^    造型: .+\n/gm;
      const declarations = next.match(media);
      if (declarations && !/^[ \t]*(?:造型|背景)\s*[:：]/m.test(prev) &&
          old.replace(media, '') === next.replace(media, '') && !prev.includes('/*') &&
          /^[^\n]+\{[ \t]*\r?\n/.test(prev)) {
        b.set(key, prev);
        r.set(key, prev.replace(/^[^\n]+\n/, header => header + declarations.join('')));
        continue;
      }
      const result = projectStacks(old, prev, next) ?? projectScriptSplice(old, prev, next);
      if (result !== undefined) {
        b.set(key, prev);
        r.set(key, result);
      }
    }
    base = [...b.values()].join('');
    remote = [...r.values()].join('');
  }
  return api.projectBlocks(base, source, remote);
}
export function singleRename(before: string, after: string, names: Map<string, string>) {
  const prev = sections(before),
    next = sections(after);
  if (!prev || !next || prev.size !== next.size) return;
  const from = [...prev.keys()].filter((k) => !next.has(k)),
    to = [...next.keys()].filter((k) => !prev.has(k));
  if (from.length !== 1 || to.length !== 1 || !from[0].startsWith('sprite:') || !to[0].startsWith('sprite:'))
    return;
  const oldName = from[0].slice(7),
    newName = to[0].slice(7);
  const id = [...names].find(([, name]) => name === oldName)?.[0];
  if (id) return { id, oldName, newName };
}
export class SyncConflict extends Error {
  // Only ignore final file separators after a complete closing brace.
  // No whitespace inside a script, string or empty slot is normalized.
  get identical() {
    return this.source === this.blocks || (/\}[\r\n]*$/.test(this.source) &&
      this.source.replace(/[\r\n]+$/, '') === this.blocks.replace(/[\r\n]+$/, ''));
  }
  readonly line: number;
  readonly left: string;
  readonly right: string;
  readonly source: string;
  readonly blocks: string;
  constructor(source: string, blocks: string) {
    const l = source.split('\n'),
      r = blocks.split('\n');
    let a = 0,
      b = 0;
    const n = Math.min(l.length, r.length);
    while (a < n && l[a] === r[a]) a++;
    while (b < n - a && l[l.length - 1 - b] === r[r.length - 1 - b]) b++;
    super('第 ' + (a + 1) + ' 行 · 查看差异');
    this.source = source;
    this.blocks = blocks;
    this.line = a + 1;
    const preview = (lines: string[]) => {
      const part = lines.slice(a, lines.length-b);
      if (!part.length) return '（无此行）';
      return part.map(line => !line ? '（空行）' : /^[ \t\r]+$/.test(line) ?
        line.replace(/ /g, '·').replace(/\t/g, '→').replace(/\r/g, '␍') : line).join('\n');
    };
    this.left = preview(l);
    this.right = preview(r);
  }
}
// Called only after the ID-aware merge refused. Preserve unrelated sections on
// both sides, and use the actual document offset, never a section-local number.
export function alternatives(
  api: any,
  base: string,
  source: string,
  remote: string,
  oldFlags: any,
  newFlags: any,
) {
  const b = sections(base),
    s = sections(source),
    r = sections(remote);
  if (
    !b ||
    !s ||
    !r ||
    b.size !== s.size ||
    b.size !== r.size ||
    [...b.keys()].some((k) => !s.has(k) || !r.has(k))
  )
    return new SyncConflict(source, remote);
  const left: string[] = [],
    right: string[] = [];
  for (const [key, l] of s) {
    const a = b.get(key)!,
      v = r.get(key)!;
    try {
      const result = api.mergeSnapX(a, l, v, oldFlags, newFlags);
      left.push(result);
      right.push(result);
    } catch (e) {
      const orig = a.split('\n'),
        local = l.split('\n'),
        blocks = v.split('\n');
      const known = new Set(orig);
      const stable =
        orig.length === local.length &&
        orig.length === blocks.length &&
        orig.every((x, i) => [local[i], blocks[i]].every((y) => x === y || !known.has(y)));
      if (stable && /行存在同步冲突/.test(e.message)) {
        for (let i = 0; i < orig.length; i++) {
          try {
            const joined = api.mergeSnapX(orig[i], local[i], blocks[i]);
            local[i] = blocks[i] = joined;
          } catch {
            /* display the differing lines */
          }
        }
      }
      left.push(local.join('\n'));
      right.push(blocks.join('\n'));
    }
  }
  return new SyncConflict(left.join(''), right.join(''));
}

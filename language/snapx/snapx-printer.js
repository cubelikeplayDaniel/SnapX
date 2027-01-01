/**
 * SnapX 中文 Swift 风格规范打印器（阶段 2/3）
 * 严格词法边界版：
 * - 字符串字面量（"..." / '...'）与显式数据符号（[...]）按原子 token 保护，绝不在其内部做任何正则替换
 * - 严格区分独立数据符号 `[var]` 与列表下标 `L[i]` / `[list][i]`（绝不把 `L[i]` 拼成 `Li`）
 * - `属性("prop", obj)` 按真实括号深度与引号边界解析，并用 `Object.hasOwn` 防止原型链污染（如 `constructor`）
 * - `=` -> `==`、冗余括号剥离均只作用于引号与方括号之外的顶层语法位置，绝不破坏 `非(a == b)`、`[a=b]` 或字符串内容
 * - 保留 `空槽()`、`[不刷新屏幕]`（转为前置 `不刷新 定义`）、字符串数据（如 `"0"`/`"true"`）与注释
 */

import {formatCanonicalEnum} from './snapx-menus.js';

const IDENT = /^[a-zA-Z_\u3400-\u9fff][a-zA-Z_0-9\u3400-\u9fff]*$/;
const PROPERTY_MAP = new Map([
    ['x position', '.x坐标'],
    ['y position', '.y坐标'],
    ['direction', '.方向'],
    ['costume #', '.造型编号'],
    ['costume name', '.造型名称'],
    ['backdrop #', '.背景编号'],
    ['backdrop name', '.背景名称'],
    ['size', '.大小'],
    ['volume', '.音量']
]);

function readQuotedEnd(str, start) {
    const quote = str[start];
    let i = start + 1;
    while (i < str.length) {
        const ch = str[i];
        if (ch === '\\' && i + 1 < str.length) { i += 2; continue; }
        if (ch === quote) return i + 1;
        i++;
    }
    return str.length;
}

function readBracketEnd(str, start) {
    let depth = 0;
    let i = start;
    while (i < str.length) {
        const ch = str[i];
        if (ch === '"' || ch === "'") { i = readQuotedEnd(str, i); continue; }
        if (ch === '[') depth++;
        else if (ch === ']') {
            depth--;
            if (depth === 0) return i + 1;
        }
        i++;
    }
    return str.length;
}

function readMatchingParenEnd(str, openIdx) {
    let depth = 0;
    let i = openIdx;
    while (i < str.length) {
        const ch = str[i];
        if (ch === '"' || ch === "'") { i = readQuotedEnd(str, i); continue; }
        if (ch === '[') { i = readBracketEnd(str, i); continue; }
        if (ch === '(') depth++;
        else if (ch === ')') {
            depth--;
            if (depth === 0) return i + 1;
        }
        i++;
    }
    return -1;
}

function isPrevSubscriptReceiver(out) {
    // True when the token immediately preceding `[` is an identifier, `]`, or `)` — meaning `[...]` is an index, NOT a standalone `[var]`.
    if (!out) return false;
    const prev = out[out.length - 1];
    return /[a-zA-Z0-9_\u3400-\u9fff\])]/.test(prev);
}

function stripSingleOuterParens(text) {
    let raw = text.trim();
    while (raw.startsWith('(') && raw.endsWith(')')) {
        const end = readMatchingParenEnd(raw, 0);
        if (end !== raw.length) break;
        raw = raw.slice(1, -1).trim();
    }
    return raw;
}

function splitTopLevelArgs(inner) {
    const args = [];
    let cur = '';
    let pDepth = 0;
    let bDepth = 0;
    for (let i = 0; i < inner.length;) {
        const ch = inner[i];
        if (ch === '"' || ch === "'") {
            const end = readQuotedEnd(inner, i);
            cur += inner.slice(i, end);
            i = end;
            continue;
        }
        if (ch === '[') {
            const end = readBracketEnd(inner, i);
            cur += inner.slice(i, end);
            i = end;
            continue;
        }
        if (ch === '(') pDepth++;
        else if (ch === ')') pDepth--;
        if (ch === ',' && pDepth === 0 && bDepth === 0) {
            args.push(cur.trim());
            cur = '';
            i++;
            continue;
        }
        cur += ch;
        i++;
    }
    if (cur.trim() || args.length) args.push(cur.trim());
    return args;
}

function parseQuoted(raw) {
    const t = raw.trim();
    if (t.length >= 2 && t.startsWith('"') && t.endsWith('"') && readQuotedEnd(t, 0) === t.length) {
        try { return {ok: true, value: JSON.parse(t)}; } catch { return {ok: true, value: t.slice(1, -1)}; }
    }
    return {ok: false, value: t};
}

function splitLineComment(line) {
    for (let i = 0; i < line.length - 1;) {
        const ch = line[i];
        if (ch === '"' || ch === "'") { i = readQuotedEnd(line, i); continue; }
        if (ch === '[') { i = readBracketEnd(line, i); continue; }
        if (ch === '/' && line[i + 1] === '/') {
            const rawBody = line.slice(0, i);
            const gap = rawBody.slice(rawBody.trimEnd().length);
            return [rawBody.trimEnd(), gap + line.slice(i)];
        }
        i++;
    }
    return [line, ''];
}

function rewriteCallsLexical(str, shadowedNames) {
    let out = '';
    for (let i = 0; i < str.length;) {
        const ch = str[i];
        if (ch === '"' || ch === "'") {
            const end = readQuotedEnd(str, i);
            out += str.slice(i, end);
            i = end;
            continue;
        }
        if (ch === '[') {
            const end = readBracketEnd(str, i);
            const rawBracket = str.slice(i, end);
            if (isPrevSubscriptReceiver(out)) {
                // List subscript `L[expr]` or `[list][expr]`: normalize inside index, NEVER collapse brackets!
                const inner = rawBracket.slice(1, -1);
                out += `[${normalizeExpr(inner, shadowedNames)}]`;
            } else {
                // Standalone explicit data reference `[var]`: drop brackets ONLY if plain identifier & unshadowed
                const inner = rawBracket.slice(1, -1).trim();
                if (IDENT.test(inner) && !shadowedNames.has(inner)) out += inner;
                else out += rawBracket;
            }
            i = end;
            continue;
        }
        // Check known call expressions at identifier boundary
        const prevChar = out.length ? out[out.length - 1] : '';
        const atWordStart = !prevChar || !/[a-zA-Z0-9_\u3400-\u9fff]/.test(prevChar);
        if (atWordStart) {
            const rest = str.slice(i);
            // 1. 属性("prop", obj) -> 读取属性(obj, .prop|"prop") using balanced parens
            if (rest.startsWith('属性(')) {
                const closeEnd = readMatchingParenEnd(str, i + 2);
                if (closeEnd !== -1) {
                    const inner = str.slice(i + 3, closeEnd - 1);
                    const args = splitTopLevelArgs(inner);
                    if (args.length === 2) {
                        const pp = parseQuoted(args[0]);
                        if (pp.ok) {
                            const propOut = PROPERTY_MAP.has(pp.value) ? PROPERTY_MAP.get(pp.value) : JSON.stringify(pp.value);
                            const op = parseQuoted(args[1]);
                            const objOut = (op.ok && op.value === '_stage_') ? '.舞台' : normalizeExpr(args[1], shadowedNames);
                            out += `读取属性(${objOut}, ${propOut})`;
                            i = closeEnd;
                            continue;
                        }
                    }
                }
            }
            // 2. Menu-enum reporter calls
            let matchedMenu = false;
            for (const [fnName, menuId] of [
                ['按下键', 'keyOption'],
                ['碰到', 'touchingTarget'],
                ['当前时间', 'currentTime'],
                ['造型', 'costumeInfo'],
                ['背景', 'costumeInfo']
            ]) {
                if (rest.startsWith(fnName + '(')) {
                    const closeEnd = readMatchingParenEnd(str, i + fnName.length);
                    if (closeEnd !== -1) {
                        const inner = str.slice(i + fnName.length + 1, closeEnd - 1).trim();
                        const p = parseQuoted(inner);
                        if (p.ok) {
                            const en = formatCanonicalEnum(menuId, p.value);
                            if (en) {
                                out += `${fnName}(${en})`;
                                i = closeEnd;
                                matchedMenu = true;
                                break;
                            }
                        }
                        out += `${fnName}(${normalizeExpr(inner, shadowedNames)})`;
                        i = closeEnd;
                        matchedMenu = true;
                        break;
                    }
                }
            }
            if (matchedMenu) continue;
        }
        out += ch;
        i++;
    }
    return out;
}

function replaceComparisonEquals(str) {
    let out = '';
    for (let i = 0; i < str.length;) {
        const ch = str[i];
        if (ch === '"' || ch === "'") {
            const end = readQuotedEnd(str, i);
            out += str.slice(i, end);
            i = end;
            continue;
        }
        if (ch === '[') {
            // Preserve `=` inside `[a=b]` verbatim!
            const end = readBracketEnd(str, i);
            out += str.slice(i, end);
            i = end;
            continue;
        }
        if (ch === '=' && str[i - 1] !== '=' && str[i - 1] !== '!' && str[i - 1] !== '<' && str[i - 1] !== '>' &&
            str[i + 1] !== '=') {
            out += '==';
            i++;
            continue;
        }
        out += ch;
        i++;
    }
    return out;
}

function splitTopLevelByKeywords(str, keywords) {
    // Splits str on top-level occurrences of keywords (outside quotes, parens, brackets)
    const parts = [];
    const seps = [];
    let start = 0;
    let pDepth = 0;
    for (let i = 0; i < str.length;) {
        const ch = str[i];
        if (ch === '"' || ch === "'") { i = readQuotedEnd(str, i); continue; }
        if (ch === '[') { i = readBracketEnd(str, i); continue; }
        if (ch === '(') { pDepth++; i++; continue; }
        if (ch === ')') { pDepth--; i++; continue; }
        if (pDepth === 0) {
            let matchedKw = null;
            for (const kw of keywords) {
                if (str.startsWith(kw, i)) {
                    const prev = i > 0 ? str[i - 1] : ' ';
                    const next = i + kw.length < str.length ? str[i + kw.length] : ' ';
                    if (/\s|\)/.test(prev) && /\s|\(/.test(next)) {
                        matchedKw = kw;
                        break;
                    }
                }
            }
            if (matchedKw) {
                parts.push(str.slice(start, i).trim());
                seps.push(matchedKw);
                i += matchedKw.length;
                start = i;
                continue;
            }
        }
        i++;
    }
    parts.push(str.slice(start).trim());
    return {parts, seps};
}

function isTopLevelComparisonOrPredicate(clause) {
    // Only strip outer parens of a clause when it is strictly a single comparison (`a == b`, `a < b`, ...)
    // or a direct `碰到(...)` / `按下键(...)` call — NEVER `非(...)` or anything containing quotes-sensitive hacks.
    if (!clause.startsWith('(') || !clause.endsWith(')')) return false;
    if (readMatchingParenEnd(clause, 0) !== clause.length) return false;
    const inner = clause.slice(1, -1).trim();
    if (/^(?:碰到|按下键)\(/.test(inner)) {
        const openIdx = inner.indexOf('(');
        if (readMatchingParenEnd(inner, openIdx) === inner.length) return true;
    }
    // Check for top-level comparison operator and NO top-level `且`/`或`/`&&`/`||`
    let pDepth = 0;
    let hasCmp = false;
    for (let i = 0; i < inner.length;) {
        const ch = inner[i];
        if (ch === '"' || ch === "'") { i = readQuotedEnd(inner, i); continue; }
        if (ch === '[') { i = readBracketEnd(inner, i); continue; }
        if (ch === '(') { pDepth++; i++; continue; }
        if (ch === ')') { pDepth--; i++; continue; }
        if (pDepth === 0) {
            if (inner.startsWith('且', i) || inner.startsWith('或', i) || inner.startsWith('&&', i) || inner.startsWith('||', i)) {
                return false;
            }
            if (inner.startsWith('==', i) || inner.startsWith('!=', i) || inner.startsWith('<=', i) || inner.startsWith('>=', i)) {
                hasCmp = true;
                i += 2;
                continue;
            }
            if (ch === '<' || ch === '>') hasCmp = true;
        }
        i++;
    }
    return hasCmp;
}

function stripSafeClauseParens(str) {
    // Only unwrap outer parens on top-level clauses joined by `且`/`或`, never touching `非(...)` or string contents.
    const {parts, seps} = splitTopLevelByKeywords(str, ['且', '或']);
    if (parts.length === 1) return str;
    const cleaned = parts.map(p => isTopLevelComparisonOrPredicate(p) ? p.slice(1, -1).trim() : p);
    let out = cleaned[0];
    for (let i = 0; i < seps.length; i++) {
        out += ` ${seps[i]} ${cleaned[i + 1]}`;
    }
    return out;
}

function normalizeExpr(expr, shadowedNames = new Set()) {
    let s = String(expr ?? '').trim();
    if (!s) return s;
    s = rewriteCallsLexical(s, shadowedNames);
    s = replaceComparisonEquals(s);
    s = stripSingleOuterParens(s);
    s = stripSafeClauseParens(s);
    return s;
}

function formatVarLhs(name, shadowedNames) {
    if (IDENT.test(name) && !shadowedNames.has(name)) return name;
    return `[${name}]`;
}

function formatStatementLine(code, shadowedNames) {
    let t = code.trim();
    if (!t) return t;

    let m;
    if ((m = /^当 按下键\(\s*("(?:[^"\\]|\\.)*")\s*\)\s*\{$/.exec(t))) {
        const p = parseQuoted(m[1]);
        const en = p.ok ? formatCanonicalEnum('keyOption', p.value) : null;
        return `当 按下键(${en || m[1]}) {`;
    }
    if ((m = /^当 \((LOUDNESS|TIMER) > (.+)\)\s*\{$/.exec(t))) {
        const who = m[1] === 'LOUDNESS' ? '响度' : '计时器';
        return `当 ${who} > ${normalizeExpr(m[2], shadowedNames)} {`;
    }
    if ((m = /^如果\s+(.+?)\s*\{$/.exec(t)) || (m = /^如果(\(.+\))\s*\{$/.exec(t))) {
        return `如果 ${normalizeExpr(m[1], shadowedNames)} {`;
    }
    if ((m = /^重复直到\s*(.+?)\s*\{$/.exec(t))) {
        return `重复直到 ${normalizeExpr(m[1], shadowedNames)} {`;
    }
    if ((m = /^重复\s*(.+?)\s*\{$/.exec(t)) && !/^(?:无限(?:次)?|执行(?:无限次)?)?$/.test(m[1].trim())) {
        return `重复 ${normalizeExpr(m[1], shadowedNames)} {`;
    }

    const stmtMenu = (fnName, menuId) => {
        if (!t.startsWith(fnName + '(')) return null;
        const end = readMatchingParenEnd(t, fnName.length);
        if (end !== t.length) return null;
        const args = splitTopLevelArgs(t.slice(fnName.length + 1, -1));
        if (!args.length) return null;
        const p = parseQuoted(args[0]);
        if (!p.ok) return null;
        const en = formatCanonicalEnum(menuId, p.value);
        if (!en) return null;
        const rest = args.slice(1).map(a => normalizeExpr(a, shadowedNames));
        return `${fnName}(${[en, ...rest].join(', ')})`;
    };
    for (const [fn, menu] of [
        ['停止', 'stopOption'],
        ['设置特效', 'graphicEffect'],
        ['改变特效', 'graphicEffect'],
        ['设置旋转方式', 'rotationStyle'],
        ['设置拖动模式', 'dragMode'],
        ['设置音效', 'soundEffect'],
        ['改变音效', 'soundEffect'],
        ['设置画笔参数', 'penParam'],
        ['改变画笔参数', 'penParam'],
        ['克隆', 'cloneTarget'],
        ['移到', 'gotoTarget']
    ]) {
        const r = stmtMenu(fn, menu);
        if (r) return r;
    }

    if ((m = /^移到最\(\s*"(front|back)"\s*\)$/.exec(t))) {
        return m[1] === 'front' ? '移到最前()' : '移到最后()';
    }
    if ((m = /^移动图层\(\s*"(forward|backward)"\s*,\s*(.+)\)$/.exec(t))) {
        const n = normalizeExpr(m[2], shadowedNames);
        return m[1] === 'forward' ? `图层前移(${n})` : `图层后移(${n})`;
    }

    if (t.startsWith('设置变量(') && readMatchingParenEnd(t, '设置变量'.length) === t.length) {
        const args = splitTopLevelArgs(t.slice('设置变量('.length, -1));
        if (args.length === 2) {
            const nameP = parseQuoted(args[0]);
            if (nameP.ok) {
                return `${formatVarLhs(nameP.value, shadowedNames)} = ${normalizeExpr(args[1], shadowedNames)}`;
            }
        }
    }
    if (t.startsWith('改变变量(') && readMatchingParenEnd(t, '改变变量'.length) === t.length) {
        const args = splitTopLevelArgs(t.slice('改变变量('.length, -1));
        if (args.length === 2) {
            const nameP = parseQuoted(args[0]);
            if (nameP.ok) {
                const rhsRaw = args[1].trim();
                const rhsNum = Number(rhsRaw);
                if (rhsRaw.startsWith('-') && Number.isFinite(rhsNum) && rhsNum < 0) {
                    return `${formatVarLhs(nameP.value, shadowedNames)} -= ${Math.abs(rhsNum)}`;
                }
                return `${formatVarLhs(nameP.value, shadowedNames)} += ${normalizeExpr(rhsRaw, shadowedNames)}`;
            }
        }
    }

    if ((m = /^变量:\s*("(?:[^"\\]|\\.)*")\s*=\s*(.+?)(?:\s*\[(可见|隐藏)\])?$/.exec(t))) {
        const np = parseQuoted(m[1]);
        if (np.ok) {
            const prefix = m[3] ? `${m[3]} ` : '';
            const lhs = IDENT.test(np.value) ? np.value : `[${np.value}]`;
            return `${prefix}变量 ${lhs} = ${m[2].trim()}`;
        }
    }

    if ((m = /^定义\s+(.+?)\s*\[不刷新屏幕\]\s*\{$/.exec(t))) {
        return `不刷新 定义 ${m[1].trim()} {`;
    }

    const callOpen = t.indexOf('(');
    if (callOpen > 0 && readMatchingParenEnd(t, callOpen) === t.length) {
        const fn = t.slice(0, callOpen);
        if (/^(?:设置x|设置y|改变x|改变y|移动|右转|左转|面向|设置大小|改变大小|说|思考|等待|等待直到|设置画笔颜色|设置画笔粗细|设置音量|改变音量)$/.test(fn)) {
            const args = splitTopLevelArgs(t.slice(callOpen + 1, -1)).map(a => normalizeExpr(a, shadowedNames));
            return `${fn}(${args.join(', ')})`;
        }
    }

    return t;
}

/**
 * 将现有 SnapX DSL 文本格式化为中文 Swift 规范形式（只做词法安全的规范打印，不改动原始字符串、变量名或运算语义）。
 */
function extractProcParamNames(header) {
    let i = 0;
    const prefix = /^(?:不刷新\s+)?定义\s+/.exec(header);
    if (!prefix) return null;
    i = prefix[0].length;
    // Skip quoted or unquoted procedure name until the parameter list '('
    while (i < header.length) {
        const ch = header[i];
        if (ch === '"' || ch === "'") { i = readQuotedEnd(header, i); continue; }
        if (ch === '[') { i = readBracketEnd(header, i); continue; }
        if (ch === '(') {
            const end = readMatchingParenEnd(header, i);
            if (end === -1) return null;
            const inner = header.slice(i + 1, end - 1);
            return inner.split(',').map(s => s.trim()).filter(Boolean);
        }
        i++;
    }
    return null;
}

export function formatToSwiftCanonical(source) {
    const lines = String(source ?? '').split('\n');
    const out = [];
    let braceDepth = 0;
    let procDepth = -1;
    let activeArgs = new Set();
    let inBlockComment = false;

    for (const rawLine of lines) {
        if (inBlockComment) {
            out.push(rawLine);
            if (rawLine.includes('*/')) inBlockComment = false;
            continue;
        }
        const trimmedRaw = rawLine.trim();
        if (trimmedRaw.startsWith('/*')) {
            out.push(rawLine);
            if (!trimmedRaw.includes('*/')) inBlockComment = true;
            continue;
        }
        const [body, comment] = splitLineComment(rawLine);
        const indentMatch = /^([ \t]*)/.exec(body);
        const indent = indentMatch ? indentMatch[1] : '';
        const trimmed = body.trim();

        if (trimmed.endsWith('{') && /^(?:不刷新\s+)?定义\s/.test(trimmed)) {
            const parsedArgs = extractProcParamNames(trimmed);
            if (parsedArgs) {
                activeArgs = new Set(parsedArgs);
                procDepth = braceDepth;
            }
        }

        const nextBody = trimmed ? (indent + formatStatementLine(trimmed, activeArgs)) : body;
        out.push(comment ? `${nextBody}${comment}` : nextBody);

        for (let i = 0; i < trimmed.length;) {
            const ch = trimmed[i];
            if (ch === '"' || ch === "'") { i = readQuotedEnd(trimmed, i); continue; }
            if (ch === '[') { i = readBracketEnd(trimmed, i); continue; }
            if (ch === '{') braceDepth++;
            else if (ch === '}') braceDepth--;
            i++;
        }
        if (procDepth >= 0 && braceDepth <= procDepth) {
            procDepth = -1;
            activeArgs = new Set();
        }
    }
    return out.join('\n');
}

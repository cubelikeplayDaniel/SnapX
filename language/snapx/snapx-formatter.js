/**
 * SnapX 高保真代码格式化器 (SnapX Formatter)
 * 功能特性：
 * 1. 运算符两侧标准空格 ( = , == , != , < , <= , > , >= , + , - , * , / , % , 与 , 或 )
 * 2. 标点符号规范化：逗号后强制单空格 (, )，属性冒号后强制单空格 (: )
 * 3. 结构体与控制块规整：当 绿旗被点击 { , 如果 (条件) { , } 否则 {
 * 4. 纯净缩进管理：统一 4 空格层级缩进，去除行尾空格，限制连续空行至多 1 行
 * 5. 无损保护：字符串内部、行内注释与多行注释保持原样，不受格式化破坏
 */

import { sanitizeChineseCodePunctuation } from './snapx-indent.js';

/**
 * 格式化单行代码中的操作符与标点符号空格（保护字符串与注释）
 */
function formatLineSpacing(line) {
    if (!line) return '';
    // A native list declaration may contain millions of items on one line.
    // Brackets here delimit the initializer, not a variable symbol; preserve
    // the payload and normalize only the declaration's first unquoted `=`.
    if (/^(?:(?:可见|隐藏)\s+)?(?:私有\s*)?列表\s*[:：]?\s+/.test(line)) {
        let quote = '';
        for (let i = 0; i < line.length; i++) {
            const ch = line[i];
            if (quote) {
                if (ch === '\\') i++;
                else if (ch === quote) quote = '';
            } else if (ch === '"' || ch === "'") quote = ch;
            else if (ch === '=') return line.slice(0, i).trimEnd() + ' = ' + line.slice(i + 1).trimStart();
        }
    }
    // Unquoted Scratch names are data, not arithmetic or logical expressions.
    const header = line.match(/^((?:不刷新\s+)?(?:角色|定义|调用))\s+([^"'“({][^({]*?)(\s*)(?=[({])/);
    if (header) {
        const tail = line.slice(header[0].length);
        const separator = tail.startsWith('{') ? ' ' : header[3];
        return header[1] + ' ' + header[2] + separator + formatLineSpacing(tail);
    }
    const assignment = line.match(/^(\[[^\]]+\]|[a-zA-Z_一-龥☁][a-zA-Z0-9_一-龥☁]*)\s*(\+=|-=|=(?!=))\s*/);
    if (assignment) {
        const rhs = line.slice(assignment[0].length);
        return assignment[1] + ' ' + assignment[2] + (rhs ? ' ' + formatExpression(rhs) : '');
    }
    return formatExpression(line);
}

function formatExpression(line) {
    if (!/["'“\[]|[eE][+-]/.test(line)) return formatOutsideStrings(line);

    // A bracketed Scratch name can contain spaces and operator characters.
    // Preserve it and exponent signs through both spacing passes.
    const literals = [];
    // Match only openers: repeated regex alternatives overflow V8's stack on large strings.
    // Mask the marker itself too, so source data cannot collide with placeholders.
    const token = /["'“\uE000]|\[[^\[\]"“”]*\]|\d[eE][+-](?=\d)|\d\.[eE][+-](?=\d)/g;
    const parts = [];
    let start = 0;
    let match;
    while ((match = token.exec(line))) {
        const ch = match[0];
        if (ch === '"' || ch === "'" || ch === '“') {
            const close = ch === '“' ? '”' : ch;
            let end = token.lastIndex;
            while (end < line.length) {
                const c = line[end++];
                if (c === close) break;
                if (c === '\\' && end < line.length) end++;
            }
            token.lastIndex = end;
        }
        parts.push(line.slice(start, match.index), '\uE000' + literals.length + '\uE000');
        literals.push(line.slice(match.index, token.lastIndex));
        start = token.lastIndex;
    }
    parts.push(line.slice(start));
    return formatOutsideStrings(parts.join('')).replace(/\uE000(\d+)\uE000/g,
        (_, index) => literals[index]);
}

function isEscapedQuote(s, pos) { let n = 0; for (let k = pos - 1; k >= 0 && s[k] === '\\'; k--) n++; return n % 2 === 1; }
function formatOutsideStrings(line) {

    // 1. 拆分行内注释 (// 或 /*)
    let commentPart = '';
    let codePart = line;

    let inDoubleQuote = false;
    let inSingleQuote = false;
    let inChineseQuote = false;

    for (let i = 0; i < line.length; i++) {
        const ch = line[i];
        const prev = i > 0 ? line[i - 1] : '';

        if (ch === '"' && !isEscapedQuote(line, i) && !inSingleQuote && !inChineseQuote) {
            inDoubleQuote = !inDoubleQuote;
        } else if (ch === "'" && !isEscapedQuote(line, i) && !inDoubleQuote && !inChineseQuote) {
            inSingleQuote = !inSingleQuote;
        } else if (ch === '“' && !inDoubleQuote && !inSingleQuote) {
            inChineseQuote = true;
        } else if (ch === '”' && inChineseQuote) {
            inChineseQuote = false;
        } else if (!inDoubleQuote && !inSingleQuote && !inChineseQuote) {
            if (ch === '/' && line[i + 1] === '/') {
                // 特殊情况排除：过程调用或空前缀
                const before = line.substring(0, i).trim();
                if (before === '调用' || before === '定义' || before.endsWith(' 调用') || before.endsWith(' 定义')) {
                    continue;
                }
                codePart = line.substring(0, i);
                commentPart = line.substring(i);
                break;
            }
        }
    }

    // 2. 在代码部分进行 Token 扫描与空格规整
    let formattedCode = '';
    inDoubleQuote = false;
    inSingleQuote = false;
    inChineseQuote = false;

    let idx = 0;
    const len = codePart.length;

    while (idx < len) {
        const ch = codePart[idx];
        const prev = idx > 0 ? codePart[idx - 1] : '';

        // 字符串字面量直接原样吞吐
        if (ch === '"' && !isEscapedQuote(codePart, idx) && !inSingleQuote && !inChineseQuote) {
            inDoubleQuote = !inDoubleQuote;
            formattedCode += ch;
            idx++;
            continue;
        }
        if (ch === "'" && !isEscapedQuote(codePart, idx) && !inDoubleQuote && !inChineseQuote) {
            inSingleQuote = !inSingleQuote;
            formattedCode += ch;
            idx++;
            continue;
        }
        if (ch === '“' && !inDoubleQuote && !inSingleQuote) {
            inChineseQuote = true;
            formattedCode += ch;
            idx++;
            continue;
        }
        if (ch === '”' && inChineseQuote) {
            inChineseQuote = false;
            formattedCode += ch;
            idx++;
            continue;
        }

        if (inDoubleQuote || inSingleQuote || inChineseQuote) {
            formattedCode += ch;
            idx++;
            continue;
        }

        // 逗号处理：逗号后补一个空格（如果后面不是空格或闭括号）
        // 行内块注释 /* ... */ 原样保留
        if (ch === '/' && codePart[idx + 1] === '*') {
            const closeIdx = codePart.indexOf('*/', idx + 2);
            const endIdx = closeIdx === -1 ? len : closeIdx + 2;
            while (formattedCode.endsWith(' ')) {
                formattedCode = formattedCode.slice(0, -1);
            }
            if (formattedCode.length > 0 && !formattedCode.endsWith('\n')) {
                formattedCode += ' ';
            }
            formattedCode += codePart.slice(idx, endIdx);
            idx = endIdx;
            if (idx < len && codePart[idx] !== ' ' && codePart[idx] !== ',' && codePart[idx] !== ';' && codePart[idx] !== ')' && codePart[idx] !== '}') {
                formattedCode += ' ';
            }
            continue;
        }

        if (ch === ',') {
            // 清除逗号前面的多余空格
            while (formattedCode.endsWith(' ')) {
                formattedCode = formattedCode.slice(0, -1);
            }
            formattedCode += ', ';
            idx++;
            // 跳过原本逗号后面的空白
            while (idx < len && codePart[idx] === ' ') {
                idx++;
            }
            continue;
        }

        // 冒号处理 (如 坐标: (0, 0), 背景: "背景1", 增加: 1)
        if (ch === ':') {
            while (formattedCode.endsWith(' ')) {
                formattedCode = formattedCode.slice(0, -1);
            }
            formattedCode += ': ';
            idx++;
            while (idx < len && codePart[idx] === ' ') {
                idx++;
            }
            continue;
        }

        // 双字符二元运算符 (==, !=, <=, >=, ->)
        if (idx + 1 < len) {
            const twoChar = codePart.substr(idx, 2);
            if (twoChar === '==' || twoChar === '!=' || twoChar === '<=' || twoChar === '>=' || twoChar === '->' || twoChar === '+=' || twoChar === '-=' || twoChar === '&&' || twoChar === '||') {
                while (formattedCode.endsWith(' ')) {
                    formattedCode = formattedCode.slice(0, -1);
                }
                formattedCode += ` ${twoChar} `;
                idx += 2;
                while (idx < len && codePart[idx] === ' ') {
                    idx++;
                }
                continue;
            }
        }

        // 单字符赋值与比较符 (=, <, >)
        if (ch === '=' || ch === '<' || ch === '>') {
            while (formattedCode.endsWith(' ')) {
                formattedCode = formattedCode.slice(0, -1);
            }
            formattedCode += ` ${ch} `;
            idx++;
            while (idx < len && codePart[idx] === ' ') {
                idx++;
            }
            continue;
        }

        // 算术运算符 (+, *, /, %)
        if (ch === '+' || ch === '*' || ch === '/' || ch === '%') {
            while (formattedCode.endsWith(' ')) {
                formattedCode = formattedCode.slice(0, -1);
            }
            formattedCode += ` ${ch} `;
            idx++;
            while (idx < len && codePart[idx] === ' ') {
                idx++;
            }
            continue;
        }

        // 负号 / 减号处理 (区分负数与减法)
        if (ch === '-') {
            const trimmedBefore = formattedCode.trim();
            const lastChar = trimmedBefore.length > 0 ? trimmedBefore[trimmedBefore.length - 1] : '';
            // 如果减号前是运算符、逗号、冒号、左括号、左中括号，则为负数前缀，紧跟数字
            const isUnaryNegative = lastChar === '' || lastChar === '(' || lastChar === '[' || lastChar === ',' || lastChar === ':' || lastChar === '=' || lastChar === '<' || lastChar === '>' || lastChar === '+' || lastChar === '*' || lastChar === '/' || lastChar === '&' || lastChar === '|' || lastChar === '!';
            if (isUnaryNegative) {
                while (formattedCode.endsWith(' ') && formattedCode.length > 0 && !['(', '[', ',', ':', '=', '<', '>', '+', '*', '/', '&', '|'].includes(formattedCode.trim().slice(-1))) {
                    formattedCode = formattedCode.slice(0, -1);
                }
                formattedCode += '-';
                idx++;
                while (idx < len && codePart[idx] === ' ') {
                    idx++;
                }
                continue;
            } else {
                while (formattedCode.endsWith(' ')) {
                    formattedCode = formattedCode.slice(0, -1);
                }
                formattedCode += ' - ';
                idx++;
                while (idx < len && codePart[idx] === ' ') {
                    idx++;
                }
                continue;
            }
        }

        // 左大括号前保证有空格 (如 `当 绿旗被点击 {` 或 `如果 (条件) {`)
        if (ch === '{') {
            while (formattedCode.endsWith(' ')) {
                formattedCode = formattedCode.slice(0, -1);
            }
            if (formattedCode.length > 0 && !formattedCode.endsWith('\n')) {
                formattedCode += ' ';
            }
            formattedCode += '{';
            idx++;
            continue;
        }

        formattedCode += ch;
        idx++;
    }

    // 3. 清理多余连续空格 (非字符串内)
    let cleanedCode = formattedCode.replace(/ {2,}/g, ' ');

    // 4. 优化特定中文关键词与逻辑运算符前后的空格
    cleanedCode = cleanedCode
        .replace(/如果\s*\(/g, '如果 (')
        .replace(/}\s*否则\s*{/g, '} 否则 {')
        .replace(/}\s*否则如果/g, '} 否则如果')
        .replace(/}\s*否则\s+如果/g, '} 否则 如果')
        .replace(/重复\s*无限\s*次\s*{/g, '重复 无限 次 {')
        .replace(/重复\s*(\d+|\$\{\d+:[^\}]+\})\s*次\s*{/g, '重复 $1 次 {')
        .replace(/当\s*绿旗被点击\s*{/g, '当 绿旗被点击 {')
        .replace(/当\s*角色被点击\s*{/g, '当 角色被点击 {')
        .replace(/当\s*作为克隆体启动\s*{/g, '当 作为克隆体启动 {')
        .replace(/([^\s\(\[\{,:=+\-*\/%])\s*(与|且|或)\s*([^\s\)\]\},:=+\-*\/%])/g, '$1 $2 $3')
        .replace(/ {2,}/g, ' ');

    // 5. 拼接注释
    if (commentPart) {
        return `${cleanedCode.trimEnd()} ${commentPart.trimStart()}`;
    }

    return cleanedCode.trimEnd();
}

/**
 * 结构体换行规整器：在字符串与注释外，将多语句或紧凑代码块的 {, }, ;, 以及语句间逗号拆分为标准换行结构
 */
function splitStructureBlocks(text) {
    const parts = [];
    let start = 0;
    function replaceAt(index, value) {
        parts.push(text.slice(start, index), value);
        start = index + 1;
    }
    let inDoubleQuote = false;
    let inSingleQuote = false;
    let inChineseQuote = false;
    let inLineComment = false;
    let inBlockComment = false;
    let parenDepth = 0;
    let bracketDepth = 0;

    for (let i = 0; i < text.length; i++) {
        const ch = text[i];
        const prev = i > 0 ? text[i - 1] : '';
        const next = i + 1 < text.length ? text[i + 1] : '';

        // 注释状态处理
        if (inLineComment) {
            if (ch === '\n') {
                inLineComment = false;
            }
            continue;
        }
        if (inBlockComment) {
            if (prev === '*' && ch === '/') {
                inBlockComment = false;
            }
            continue;
        }

        if (!bracketDepth && !inDoubleQuote && !inSingleQuote && !inChineseQuote) {
            if (ch === '/' && next === '/') {
                inLineComment = true;
                continue;
            }
            if (ch === '/' && next === '*') {
                inBlockComment = true;
                continue;
            }
        }

        // 字符串状态处理
        if (ch === '"' && !isEscapedQuote(text, i) && !inSingleQuote && !inChineseQuote) {
            inDoubleQuote = !inDoubleQuote;
            continue;
        }
        if (ch === "'" && bracketDepth === 0 && !isEscapedQuote(text, i) && !inDoubleQuote && !inChineseQuote) {
            inSingleQuote = !inSingleQuote;
            continue;
        }
        if (ch === '“' && !inDoubleQuote && !inSingleQuote) {
            inChineseQuote = true;
            continue;
        }
        if (ch === '”' && inChineseQuote) {
            inChineseQuote = false;
            continue;
        }

        if (inDoubleQuote || inSingleQuote || inChineseQuote) {
            continue;
        }

        // 括号深度跟踪
        if (ch === '(') parenDepth++;
        if (ch === ')' && parenDepth > 0) parenDepth--;
        if (ch === '[') bracketDepth++;
        if (ch === ']' && bracketDepth > 0) bracketDepth--;

        // 结构体与分号换行规整
        if (bracketDepth === 0 && ch === '{') {
            replaceAt(i, next === '\n' ? ' {' : ' {\n');
            continue;
        }
        if (bracketDepth === 0 && ch === '}') {
            replaceAt(i, (prev === '\n' || prev === '') ? '}\n' : '\n}\n');
            continue;
        }
        if (!bracketDepth && ch === ';') {
            replaceAt(i, '\n');
            continue;
        }

        // 顶层或代码块中位于括号外的逗号（分隔不同属性或语句时换行）
        if (ch === ',' && parenDepth === 0 && bracketDepth === 0) {
            let nextCode = i + 1;
            while (nextCode < text.length && /\s/.test(text[nextCode])) nextCode++;
            const isStatementStart = ['背景','造型','坐标','大小','方向','变量','列表','当','移到','移动','说','思考',
                '如果','重复','等待','换成','播放','停止','广播','清空','删除','设置','改变']
                .some(prefix => text.startsWith(prefix, nextCode));
            if (isStatementStart) {
                replaceAt(i, '\n');
                continue;
            }
        }
    }

    if (!start) return text;
    parts.push(text.slice(start));
    return parts.join('');
}

/**
 * SnapX 全量代码格式化主函数
 * @param {string} code 待格式化的源码
 * @returns {string} 格式化后的工整代码
 */
export function formatSnapXCode(code) {
    if (!code) return '';

    // 1. 中文全角标点标准化与结构体换行展开
    const sanitized = sanitizeChineseCodePunctuation(code);
    const structured = splitStructureBlocks(sanitized);
    const rawLines = structured.split('\n');

    let depth = 0;
    const formattedLines = [];
    let inMultiLineComment = false;
    let prevLineWasBlank = false;

    for (let i = 0; i < rawLines.length; i++) {
        let line = rawLines[i];
        let trimmed = line.trim();

        // 连续空行压缩为最多 1 行
        if (!trimmed) {
            if (!prevLineWasBlank && formattedLines.length > 0) {
                formattedLines.push('');
                prevLineWasBlank = true;
            }
            continue;
        }

        // The splitter may insert a blank line after a closing brace. Never cross a comment.
        if (!inMultiLineComment && /^(?:否则\s*\{|否则\s*如果)/.test(trimmed)) {
            const last = formattedLines.length - 1;
            const closing = formattedLines[last] === '' ? last - 1 : last;
            if (closing >= 0 && formattedLines[closing].trim() === '}') {
                formattedLines.length = closing;
                depth++; // The merged line consumes this closing brace again below.
                trimmed = '} ' + trimmed;
            }
        }

        prevLineWasBlank = false;

        // 多行注释 /* ... */ 处理
        if (inMultiLineComment) {
            formattedLines.push('    '.repeat(depth) + trimmed);
            if (trimmed.includes('*/')) {
                inMultiLineComment = false;
            }
            continue;
        }
        if (trimmed.startsWith('/*')) {
            formattedLines.push('    '.repeat(depth) + trimmed);
            if (!trimmed.includes('*/')) {
                inMultiLineComment = true;
            }
            continue;
        }

        // 纯注释行保持当前缩进
        if (trimmed.startsWith('//') || trimmed.startsWith('#')) {
            formattedLines.push('    '.repeat(depth) + trimmed);
            continue;
        }

        // 计算当前行的闭合减少 (如 } 或 } 否则 {)
        if (trimmed.startsWith('}') || trimmed.startsWith('）') || trimmed.startsWith('】')) {
            depth = Math.max(0, depth - 1);
            // 闭合括号前不留空行
            while (formattedLines.length > 0 && formattedLines[formattedLines.length - 1].trim() === '') {
                formattedLines.pop();
            }
        }

        // 格式化当前行的运算符与标点空格
        const formattedSpaced = formatLineSpacing(trimmed);

        // 添加缩进
        formattedLines.push('    '.repeat(depth) + formattedSpaced);

        // 计算当前行末尾引入的缩进增加 (剔除末尾行内注释后检查 { )
        const codeOnly = formattedSpaced.replace(/\/\*.*\*\/|\/\/.*$/, '').trim();
        if (codeOnly.endsWith('{') || codeOnly.endsWith('（') || codeOnly.endsWith('【')) {
            depth++;
        }
    }

    // 在顶层角色/舞台之间自动插入一个空行，提升可读性
    const resultLines = [];
    for (let i = 0; i < formattedLines.length; i++) {
        const line = formattedLines[i];
        if (i > 0 && (line.startsWith('角色 ') || line.startsWith('舞台 ')) && resultLines[resultLines.length - 1] !== '') {
            resultLines.push('');
        }
        resultLines.push(line);
    }

    return resultLines.join('\n').trim() + '\n';
}

export default formatSnapXCode;

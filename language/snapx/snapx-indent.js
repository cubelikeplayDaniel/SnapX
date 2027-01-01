const CHINESE_CHAR_MAP = {
    '（': '(',
    '）': ')',
    '，': ',',
    '；': ';',
    '：': ':',
    '｛': '{',
    '｝': '}',
    '【': '[',
    '】': ']'
};

export function sanitizeChineseCodePunctuation(str) {
    if (!str) return str;
    const parts = [];
    let start = 0;
    let quote = '';
    let bracketDepth = 0;
    let comment = false;

    for (let i = 0; i < str.length; i++) {
        const char = str[i];
        if (char === '\n') { comment = false; quote = ''; bracketDepth = 0; }
        if (comment) continue;
        let replacement;
        if (quote) {
            if (char === '\\' && i + 1 < str.length) { i++; continue; }
            if (char !== quote) continue;
            replacement = quote === '”' || quote === '’' ? '"' : quote;
            quote = '';
        } else {
            if (!bracketDepth && str.startsWith('//', i)) { comment = true; continue; }
            replacement = /[！-～]/.test(char) ? String.fromCharCode(char.charCodeAt(0) - 0xfee0) :
                char === '　' ? ' ' : CHINESE_CHAR_MAP[char] || char;
            if (replacement === '[') bracketDepth++;
            if (replacement === ']' && bracketDepth) bracketDepth--;
            if (char === '“' || char === '‘') {
                quote = char === '“' ? '”' : '’';
                replacement = '"';
            } else if (replacement === '"' || (replacement === "'" && !bracketDepth)) {
                quote = replacement;
            }
        }
        if (replacement !== char) {
            parts.push(str.slice(start, i), replacement);
            start = i + 1;
        }
    }
    if (!start) return str;
    parts.push(str.slice(start));
    return parts.join('');
}

export function adjustPastedIndentation(pastedText, textBefore, textAfter) {
    if (!pastedText) return '';
    const rawLines = pastedText.replace(/\r\n/g, '\n').replace(/\r/g, '\n').split('\n');
    if (rawLines.length <= 1) {
        return sanitizeChineseCodePunctuation(pastedText);
    }

    const lastNewLine = textBefore.lastIndexOf('\n');
    const linePrefix = lastNewLine === -1 ? textBefore : textBefore.substring(lastNewLine + 1);
    const cursorIndentMatch = linePrefix.match(/^(\s*)/);
    const cursorIndent = cursorIndentMatch ? cursorIndentMatch[1] : '';
    const isCursorAtStartOfLine = linePrefix.trim() === '';

    // 计算插入点所在代码块的基准嵌套深度 (Base Block Depth)
    let blockLevel = 0;
    let inQuote = false;
    let quoteChar = '';
    for (let i = 0; i < textBefore.length; i++) {
        const ch = textBefore[i];
        if ((ch === '"' || ch === "'" || ch === '“' || ch === '”') && (i === 0 || textBefore[i - 1] !== '\\')) {
            if (!inQuote) {
                inQuote = true;
                quoteChar = ch;
            } else if (quoteChar === ch || (quoteChar === '“' && ch === '”')) {
                inQuote = false;
            }
        } else if (!inQuote) {
            if (ch === '{') blockLevel++;
            else if (ch === '}') blockLevel = Math.max(0, blockLevel - 1);
        }
    }

    const expectedBlockIndent = '    '.repeat(blockLevel);
    const baseTargetIndent = isCursorAtStartOfLine ? (cursorIndent || expectedBlockIndent) : expectedBlockIndent;

    // 检查粘贴文本中非空行的最小起始缩进
    let minSourceIndent = Infinity;
    let hasVariableIndents = false;
    let firstIndent = null;
    for (const line of rawLines) {
        if (line.trim().length > 0) {
            const m = line.match(/^(\s*)/);
            const indLen = m ? m[1].length : 0;
            if (indLen < minSourceIndent) {
                minSourceIndent = indLen;
            }
            if (firstIndent === null) {
                firstIndent = indLen;
            } else if (indLen !== firstIndent) {
                hasVariableIndents = true;
            }
        }
    }
    if (minSourceIndent === Infinity) minSourceIndent = 0;

    let internalRelLevel = 0;
    const adjustedLines = rawLines.map((line, idx) => {
        const trimmed = line.trim();
        if (trimmed.length === 0) return '';
        const sanitized = sanitizeChineseCodePunctuation(trimmed);

        // 如果粘贴的文本原先具备相对缩进差，保持相对缩进
        const leadingSpaceMatch = line.match(/^(\s*)/);
        const sourceIndentLen = leadingSpaceMatch ? leadingSpaceMatch[1].length : 0;
        const relativeSourceIndentLen = Math.max(0, sourceIndentLen - minSourceIndent);

        if (hasVariableIndents && relativeSourceIndentLen > 0) {
            const relSpaces = ' '.repeat(relativeSourceIndentLen);
            if (idx === 0 && !isCursorAtStartOfLine) {
                return sanitized;
            }
            return baseTargetIndent + relSpaces + sanitized;
        }

        // 如果粘贴文本无缩进或缩进平铺，根据内部语法块自动计算层级嵌套
        if (trimmed.startsWith('}') || trimmed.startsWith('否则') || trimmed.startsWith('} 否则') || trimmed === '/') {
            internalRelLevel = Math.max(0, internalRelLevel - 1);
        }

        const lineIndent = baseTargetIndent + '    '.repeat(internalRelLevel);
        let resultLine = lineIndent + sanitized;
        if (idx === 0 && !isCursorAtStartOfLine) {
            resultLine = sanitized;
        }

        if (trimmed.endsWith('{') || trimmed.startsWith('/@')) {
            internalRelLevel++;
        }

        return resultLine;
    });

    return adjustedLines.join('\n');
}

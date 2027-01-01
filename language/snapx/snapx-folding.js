/**
 * @fileoverview SnapX 高精度代码折叠引擎与 Monaco FoldingRangeProvider
 * 遵循用户规范与现代 IDE 标准体验：
 * 1. 结构化大括号匹配：支持舞台、角色、事件、控制流（如果/否则/循环）、函数定义的嵌套折叠；
 * 2. 自定义折叠标记：支持 SnapX 专有 /@折叠名 ... / 与 //@折叠名 ... //，以及标准 // #region ... // #endregion；
 * 3. 多行块注释：支持 /* ... * / 的折叠；
 * 4. 字符串与注释安全隔离：字符串与单行注释中的大括号绝不误触发折叠；
 * 5. 兼容保留 SnapXFoldingManager 行内下拉标交互，与 Monaco 原生 Gutter 折叠协同工作。
 */

/**
 * 计算 SnapX 源代码的全部有效折叠区间
 * @param {string} code 源代码文本
 * @param {object} [monaco] Monaco 全局对象（可选，用于生成标准 FoldingRangeKind）
 * @returns {Array<{start: number, end: number, kind?: any}>}
 */
function computeSnapXFoldingRanges (code, monaco) {
    if (!code || typeof code !== 'string') return [];
    const lines = code.split('\n');
    const ranges = [];
    const braceStack = [];
    const regionStack = [];

    let inBlockComment = false;
    let blockCommentStart = 0;

    const RegionKind = monaco && monaco.languages && monaco.languages.FoldingRangeKind ?
        monaco.languages.FoldingRangeKind.Region : { value: 'region' };
    const CommentKind = monaco && monaco.languages && monaco.languages.FoldingRangeKind ?
        monaco.languages.FoldingRangeKind.Comment : { value: 'comment' };

    for (let lineIdx = 0; lineIdx < lines.length; lineIdx++) {
        const lineNum = lineIdx + 1;
        const rawLine = lines[lineIdx];
        const trimmed = rawLine.trim();

        // 1. 处理跨行多行注释 /* ... */
        if (inBlockComment) {
            const endCommentIdx = rawLine.indexOf('*/');
            if (endCommentIdx !== -1) {
                inBlockComment = false;
                if (lineNum > blockCommentStart) {
                    ranges.push({
                        start: blockCommentStart,
                        end: lineNum,
                        kind: CommentKind
                    });
                }
            }
            continue;
        }

        // 2. 自定义区域折叠识别 (Region Markers)
        // 支持 /@标签名 与 //@标签名
        if (trimmed.startsWith('/@') || trimmed.startsWith('//@')) {
            const isClosing = trimmed.startsWith('/@end') || trimmed.startsWith('//@end') ||
                              trimmed === '@end' || trimmed.startsWith('@end ');
            if (!isClosing) {
                regionStack.push({
                    line: lineNum,
                    type: 'slash',
                    label: trimmed.replace(/^\/{1,2}@/, '').trim()
                });
            }
        }

        if (trimmed === '/' || trimmed === '//' || trimmed === '@end' || trimmed.startsWith('@end ') ||
            trimmed.startsWith('/@end') || trimmed.startsWith('//@end') ||
            /^(?:\/\/)?\s*#?endregion\b/i.test(trimmed)) {
            for (let r = regionStack.length - 1; r >= 0; r--) {
                const matched = regionStack.splice(r, 1)[0];
                if (lineNum > matched.line) {
                    ranges.push({
                        start: matched.line,
                        end: lineNum,
                        kind: RegionKind
                    });
                }
                break;
            }
            continue;
        }

        // 支持 // #region 标签名 与 // #endregion
        if (/^\/\/\s*#?region\b/i.test(trimmed)) {
            regionStack.push({
                line: lineNum,
                type: 'region',
                label: trimmed
            });
            continue;
        }

        if (/^\/\/\s*#?endregion\b/i.test(trimmed)) {
            for (let r = regionStack.length - 1; r >= 0; r--) {
                if (regionStack[r].type === 'region') {
                    const matched = regionStack.splice(r, 1)[0];
                    if (lineNum > matched.line) {
                        ranges.push({
                            start: matched.line,
                            end: lineNum,
                            kind: RegionKind
                        });
                    }
                    break;
                }
            }
            continue;
        }

        // 3. 逐字符扫描行内有效大括号、注释与字符串
        let inString = false;
        let stringChar = '';

        for (let col = 0; col < rawLine.length; col++) {
            const ch = rawLine[col];
            const nextCh = col + 1 < rawLine.length ? rawLine[col + 1] : '';

            // 处理字符串字面量 (忽略字符串内的一切标点)
            if (inString) {
                if (ch === '\\') {
                    col++; // 跳过转义字符
                } else if (ch === stringChar) {
                    inString = false;
                }
                continue;
            }

            if (ch === '"' || ch === "'" || ch === '“') {
                inString = true;
                stringChar = (ch === '“') ? '”' : ch;
                continue;
            }

            // 处理单行注释 //
            if (ch === '/' && nextCh === '/') {
                break; // 忽略本行后续所有字符
            }

            // 处理多行注释开始 /*
            if (ch === '/' && nextCh === '*') {
                const inlineCloseIdx = rawLine.indexOf('*/', col + 2);
                if (inlineCloseIdx !== -1) {
                    col = inlineCloseIdx + 1;
                    continue;
                } else {
                    inBlockComment = true;
                    blockCommentStart = lineNum;
                    break;
                }
            }

            // 遇到开括号 {
            if (ch === '{') {
                braceStack.push({ line: lineNum, col });
            } else if (ch === '}') {
                if (braceStack.length > 0) {
                    const open = braceStack.pop();
                    if (lineNum > open.line) {
                        ranges.push({
                            start: open.line,
                            end: lineNum
                        });
                    }
                }
            }
        }
    }

    // 4. 排序、去重与规整
    // 先按 start 升序，end 降序
    ranges.sort((a, b) => {
        if (a.start !== b.start) return a.start - b.start;
        return b.end - a.end;
    });

    const finalRanges = [];
    const seenStarts = new Map(); // startLine -> range

    for (const r of ranges) {
        if (r.start >= r.end) continue;
        if (!seenStarts.has(r.start)) {
            seenStarts.set(r.start, r);
            finalRanges.push(r);
        } else {
            const existing = seenStarts.get(r.start);
            if (r.end > existing.end) {
                existing.end = r.end;
                if (r.kind) existing.kind = r.kind;
            }
        }
    }

    // 确保按 start 行号严格升序排列
    finalRanges.sort((a, b) => a.start - b.start);

    return finalRanges;
}

/**
 * 向 Monaco 注册 SnapX 折叠范围提供器
 * @param {object} monaco Monaco 全局对象
 * @returns {object|null} disposable
 */
let registeredDisposable = null;
function registerSnapXFoldingProvider (monaco) {
    if (!monaco || !monaco.languages || !monaco.languages.registerFoldingRangeProvider) {
        return null;
    }
    if (registeredDisposable) {
        // 已注册过，避免重复注册
        return registeredDisposable;
    }

    registeredDisposable = monaco.languages.registerFoldingRangeProvider('snapx', {
        provideFoldingRanges: function (model) {
            if (!model) return [];
            const code = model.getValue();
            return computeSnapXFoldingRanges(code, monaco);
        }
    });

    return registeredDisposable;
}

module.exports = { computeSnapXFoldingRanges, registerSnapXFoldingProvider };

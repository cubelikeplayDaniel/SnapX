// Compile-time sugar only. Existing native for-each and ordinary DSL stay intact.
export function expandRanges(code, sourceLines) {
    if (!code.includes('$') && !/^\s*(?:常量|循环)\s+/m.test(code)) return code;
    const lines = code.split('\n');
    const constants = new Map();
    let serial = 0;
    const fail = (i, message) => {
        const error = new Error(message);
        error.line = i + 1;
        throw error;
    };
    const token = /"(?:\\.|[^"\\])*"|'(?:\\.|[^'\\])*'|\/\/.*|\[[^\[\]]*\]|\$([a-zA-Z_\u3400-\u9fff][a-zA-Z_0-9\u3400-\u9fff]*)/g;
    const declaration = /^\s*常量\s+([a-zA-Z_\u3400-\u9fff][a-zA-Z_0-9\u3400-\u9fff]*)\s*=\s*(-?\d+(?:\.\d+)?|"(?:\\.|[^"\\])*")\s*(?:\/\/.*)?$/;
    lines.forEach((line, i) => {
        if (!/^\s*常量\s+/.test(line)) return;
        const match = line.match(declaration);
        if (!match) fail(i, '常量需要名称和数字或双引号文本');
        if (constants.has(match[1])) fail(i, '重复声明常量：' + match[1]);
        constants.set(match[1], match[2]);
        lines[i] = '';
    });
    return lines.map((line, i) => {
        if (sourceLines) sourceLines.push(i);
        if (/^\s*(?:设\s+)?\$[^\s=]+\s*[-+*/%]?=/.test(line)) fail(i, '不能改写常量');
        // Sprite headers and native [name] reporters contain literal Scratch names.
        if (/^\s*角色\s+/.test(line)) return line;
        const substitute = (part, name, offset, text) => {
            if (part.startsWith('[') && /[a-zA-Z_0-9\u3400-\u9fff]$/.test(text.slice(0, offset))) {
                return '[' + part.slice(1, -1).replace(token, substitute) + ']';
            }
            if (!name) return part;
            if (!constants.has(name)) fail(i, '未声明常量：' + name);
            return constants.get(name);
        };
        const expanded = line.replace(token, substitute);
        if (!/^\s*循环\s+/.test(expanded)) return expanded;
        const range = expanded.match(/^(\s*)循环\s+([a-zA-Z_\u3400-\u9fff][a-zA-Z_0-9\u3400-\u9fff]*)\s+从\s+(.+?)\s+到\s+(.+?)\s*\{\s*(\/\/.*)?$/);
        if (!range) fail(i, '范围循环格式：循环 i 从 1 到 10 步长 1 {');
        const [, indent, name, first, bounds, comment] = range;
        const [last, by = '1', extra] = bounds.split(/\s+步长\s+/);
        const step = Number(by);
        if (extra !== undefined || !Number.isSafeInteger(step) || step === 0 || /\s步长$/.test(last)) {
            fail(i, '步长必须是非零整数或整数常量');
        }
        const prefix = [];
        let start = first;
        let end = last;
        // Capture both bounds left to right before assigning a referenced counter.
        if (last.match(/[a-zA-Z_\u3400-\u9fff][a-zA-Z_0-9\u3400-\u9fff]*/g)?.includes(name)) {
            let stem;
            do { stem = '范围边界' + (++serial); } while (code.includes(stem));
            start = stem + '起';
            end = stem + '止';
            prefix.push(indent + '局部 ' + start + ' = ' + first, indent + '局部 ' + end + ' = ' + last);
            if (sourceLines) sourceLines.push(i, i);
        }
        // Native repeat evaluates its count once. Increment before the body so
        // the final value remains the last visited index, not one step beyond.
        if (sourceLines) sourceLines.push(i, i);
        return [...prefix, indent + name + ' = (' + start + ') - (' + step + ')',
            // Leave the counter visible to the local-variable lowering pass.
            indent + '重复(向下取整(((' + end + ') - ' + name + ') / (' + step + '))) { ' + (comment || ''),
            indent + '    ' + name + ' += ' + step].join('\n');
    }).join('\n');
}

// Canonicalise only identifier[index]. Scratch's [variable] and quoted
// names are opaque, even if their contents resemble another expression.
export function lowerSubscripts(text, statement = false) {
    if (!text.includes('[')) return text;
    let out = '';
    for (let i = 0; i < text.length;) {
        const start = i;
        const quote = text[i];
        if (quote === '"' || quote === "'") {
            i++;
            while (i < text.length) {
                if (text[i] === '\\') i += 2;
                else if (text[i++] === quote) break;
            }
            out += text.slice(start, i);
            continue;
        }
        if (text[i] !== '[') {
            out += text[i++];
            continue;
        }
        const rawMatch = out.match(/(\[[^\]]+\]|[a-zA-Z_\u3400-\u9fff][a-zA-Z_0-9\u3400-\u9fff]*)$/)?.[1];
        const name = rawMatch ? (rawMatch.startsWith('[') ? rawMatch.slice(1, -1).trim() : rawMatch) : undefined;
        let depth = 1;
        let quoted = '';
        for (i++; i < text.length && depth; i++) {
            const ch = text[i];
            if (quoted) {
                if (ch === '\\') i++;
                else if (ch === quoted) quoted = '';
            } else if (ch === '"' || ch === "'") quoted = ch;
            else if (ch === '[') depth++;
            else if (ch === ']') depth--;
        }
        const index = text.slice(start + 1, i - 1).trim();
        if (!name || depth || !index || name === '非') {
            out += text.slice(start, i);
            continue;
        }
        const args = lowerSubscripts(index) + ', ' + JSON.stringify(name);
        const assignment = statement && out === rawMatch && text.slice(i).match(/^\s*=(?!=)\s*(.+)$/);
        if (assignment) return '替换列表项(' + args + ', ' + lowerSubscripts(assignment[1]) + ')';
        out = out.slice(0, -rawMatch.length) + '列表项(' + args + ')';
    }
    return out;
}

export function lowerListAssignment(line) {
    if (!/^(?:\[[^\]]+\]|[a-zA-Z_\u3400-\u9fff][a-zA-Z_0-9\u3400-\u9fff]*)\[/.test(line)) return line;
    const lowered = lowerSubscripts(line, true);
    return lowered.startsWith('替换列表项(') ? lowered : line;
}

export function formatSpriteName(name, quoted = false) {
    return quoted || /[\s()"'{}\\“”]|\/\/|\/\*/.test(name) ? JSON.stringify(name) : name;
}

// Read a whole quoted token before looking for the optional argument list.
export function readSpriteHeader(line) {
    const match = line.match(/^角色\s+("(?:\\.|[^"\\])*"|“[^”]+”|'[^']+'|[^"“'\s({][^({\n]*?)\s*(?:\(([^)]*)\))?\s*\{/);
    if (!match) return null;
    const token = match[1];
    let name = token.trim();
    if (token.startsWith('"')) {
        try { name = JSON.parse(token); } catch { return null; }
    } else if (/^[“']/.test(token)) {
        name = token.slice(1,-1).trim();
    }
    return name ? {name, token, inlineArgs: (match[2] || '').trim()} : null;
}

export function parseSpriteHeader(line) {
    const header = readSpriteHeader(line);
    return header && {name:header.name, inlineArgs:header.inlineArgs};
}

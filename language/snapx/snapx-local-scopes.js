// These procedures are created by this lowering pass, with globally fresh names.
// User procedures (including ones imported from an older SB3) keep their ABI.
const reporters = /(?:布尔)?形参\(("(?:\\.|[^"\\])*")\)|"(?:\\.|[^"\\])*"|'(?:\\.|[^'\\])*'|\/\/.*/g;
const atomic = /^(?:-?\d+(?:\.\d+)?|"(?:\\.|[^"\\])*"|'(?:\\.|[^'\\])*'|形参\("(?:\\.|[^"\\])*"\))$/;
const words = /"(?:\\.|[^"\\])*"|'(?:\\.|[^'\\])*'|\/\/.*|\[[^\]]*\]|[a-zA-Z_\u3400-\u9fff][a-zA-Z_0-9\u3400-\u9fff]*/g;

function bareParameters(text, params) {
    // Bare original formals still resolve in the generated procedure's frame.
    // Be conservative about their position in a statement. [n] is explicitly
    // a Scratch variable and must never become an argument through capture.
    return (text.match(words) || []).filter(word => params.includes(word));
}

function parameters(text, replace) {
    return text.replace(reporters, (token, name) => name === undefined ? token : replace(JSON.parse(name), token));
}

function readCall(line, names) {
    const match = line.match(/^(\s*)调用 (__snapx_scope_\d+)\(/);
    if (!match || !names.has(match[2])) return null;
    const args = [];
    const stack = [];
    let quote = '';
    let start = match[0].length;
    for (let i = start; i < line.length; i++) {
        const c = line[i];
        if (quote) {
            if (c === '\\') i++;
            else if (c === quote) quote = '';
        } else if (c === '"' || c === "'") quote = c;
        else if (c === '(' || c === '[') stack.push(c === '(' ? ')' : ']');
        else if (c === ')' && !stack.length) {
            const value = line.slice(start, i).trim();
            if (!value && args.length) return null;
            if (value) args.push(value);
            const tail = line.slice(i + 1);
            if (!/^\s*(?:\/\/.*)?$/.test(tail)) return null;
            return {indent: match[1], name: match[2], args, tail};
        } else if (c === ')' || c === ']') {
            if (stack.pop() !== c) return null;
        } else if (c === ',' && !stack.length) {
            const value = line.slice(start, i).trim();
            if (!value) return null;
            args.push(value);
            start = i + 1;
        } else if (c === '/' && line[i + 1] === '/') return null;
    }
    return null;
}

const writeCall = call => `${call.indent}调用 ${call.name}(${call.args.join(', ')})${call.tail}`;

export function compactLocalScopes(source, names) {
    if (!names.size) return source;
    const lines = source.split('\n');
    const scopes = new Map();
    const opaque = new Set();
    let current = null;
    let depth = 0;
    for (const [i, line] of lines.entries()) {
        const header = line.match(/^\s*定义 (__snapx_scope_\d+)\(([^()]*)\)(.*) \{$/);
        if (header && names.has(header[1])) {
            current = {start: i, params: header[2].split(',').map(p => p.trim()).filter(Boolean),
                warp: header[3], end: null};
            scopes.set(header[1], current);
            depth = 0;
        }
        if (current) {
            const structure = line.replace(/"(?:\\.|[^"\\])*"|'(?:\\.|[^'\\])*'|\/\/.*/g, '');
            depth += (structure.match(/\{/g) || []).length - (structure.match(/\}/g) || []).length;
            if (!depth) {
                current.end = i;
                current = null;
            }
        }
    }
    for (const [i, line] of lines.entries()) {
        const call = readCall(line, scopes);
        for (const word of line.match(words) || []) {
            const scope = scopes.get(word);
            if (scope && i !== scope.start && call?.name !== word) opaque.add(word);
        }
    }
    // Fixed point removes arguments that were only forwarding into another
    // dead slot. An unused actual with observable evaluation must still run.
    let changed;
    do {
        changed = false;
        const incoming = new Map([...scopes.keys()].map(name => [name, []]));
        for (const [i, line] of lines.entries()) {
            const call = readCall(line, scopes);
            if (call) incoming.get(call.name).push({i, call});
        }
        for (const [name, scope] of scopes) {
            if (opaque.has(name) || scope.end === null) continue;
            const calls = incoming.get(name);
            const used = new Set();
            for (let i = scope.start + 1; i < scope.end; i++) {
                parameters(lines[i], p => { used.add(p); return ''; });
                for (const p of bareParameters(lines[i], scope.params)) used.add(p);
            }
            const keep = scope.params.map((p, j) => used.has(p) ||
                calls.some(({call}) => call.args.length !== scope.params.length || !atomic.test(call.args[j])));
            if (keep.every(Boolean)) continue;
            scope.params = scope.params.filter((p, j) => keep[j]);
            lines[scope.start] = `    定义 ${name}(${scope.params.join(', ')})${scope.warp} {`;
            for (const {i, call} of calls) {
                call.args = call.args.filter((arg, j) => keep[j]);
                lines[i] = writeCall(call);
            }
            changed = true;
        }
    } while (changed);

    // A scope whose whole body is a call only binds its arguments. Compose
    // those calls when the binding cannot duplicate, discard or reorder work.
    do {
        changed = false;
        for (const [name, scope] of scopes) {
            if (opaque.has(name) || scope.end === null) continue;
            const body = lines.slice(scope.start + 1, scope.end).filter(line => line.trim());
            if (body.some(line => bareParameters(line, scope.params).length || line.includes('布尔形参('))) continue;
            const next = body.length === 1 && readCall(body[0], scopes);
            const empty = body.length === 0;
            if (!empty && (!next || next.name === name || next.tail.trim() ||
                next.args.length !== scopes.get(next.name).params.length ||
                scope.warp !== scopes.get(next.name).warp)) continue;
            let remaining = false;
            for (const [i, line] of lines.entries()) {
                const call = readCall(line, scopes);
                if (!call || call.name !== name) continue;
                if (call.args.length !== scope.params.length) { remaining = true; continue; }
                const values = new Map(scope.params.map((p, j) => [p, call.args[j]]));
                let safe = call.args.every(arg => atomic.test(arg));
                if (!safe && next && next.args.every(arg => atomic.test(arg))) {
                    const evaluated = scope.params.filter((p, j) => !atomic.test(call.args[j]));
                    const forwarded = [];
                    for (const arg of next.args) parameters(arg, p => {
                        if (evaluated.includes(p)) forwarded.push(p);
                        return '';
                    });
                    safe = evaluated.join(',') === forwarded.join(',');
                }
                if (!safe) { remaining = true; continue; }
                lines[i] = empty ? call.indent + call.tail.trimStart() : writeCall({...call,
                    name: next.name, args: next.args.map(arg => parameters(arg, (p, token) => values.get(p) ?? token))});
                changed = true;
            }
            if (!remaining) {
                for (let i = scope.start; i <= scope.end; i++) lines[i] = '';
                scopes.delete(name);
                changed = true;
            }
        }
    } while (changed);
    // A parameterless original procedure may just delegate to a parameterless
    // scope after its dead initial bindings were removed. Move that scope's
    // body back into the original procedure. Both frames have identical name
    // resolution and warp behavior; require a single, fully understood caller.
    const callerCounts = new Map([...scopes.keys()].map(name => [name,
        lines.filter(text => readCall(text, scopes)?.name === name).length]));
    for (const [i, line] of lines.entries()) {
        const header = line.match(/^\s*定义 (?!__snapx_scope_)(.+?)\(\)(.*) \{$/);
        if (!header) continue;
        let at = i + 1;
        while (at < lines.length && !lines[at].trim()) at++;
        const call = readCall(lines[at] || '', scopes);
        if (!call || call.args.length || call.tail.trim()) continue;
        let end = at + 1;
        while (end < lines.length && !lines[end].trim()) end++;
        if (lines[end]?.trim() !== '}') continue;
        const scope = scopes.get(call.name);
        if (opaque.has(call.name) || scope.end === null || scope.params.length || scope.warp !== header[2]) continue;
        if (callerCounts.get(call.name) !== 1) continue;
        lines[at] = lines.slice(scope.start + 1, scope.end).join('\n');
        for (let j = scope.start; j <= scope.end; j++) lines[j] = '';
        scopes.delete(call.name);
    }
    return lines.join('\n');
}

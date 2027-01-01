import {lowerSubscripts} from './snapx-subscript.js';
import {expandFunctions} from './snapx-functions.js';
import {compactLocalScopes} from './snapx-local-scopes.js';

// Each binding passes its value to the rest of the procedure as a native
// argument. Waiting or calling another procedure cannot overwrite the frame.
export function expandLocals(source, onUpdate) {
    const mapping = [];
    const expanded = expandFunctions(source, mapping, onUpdate);
    try {
        return lowerLocals(expanded, onUpdate && ((i, value) => {
            if (!value.startsWith('__snapx_arg_')) onUpdate(mapping[i] ?? i, value);
        }));
    } catch (error) {
        if (mapping.length && error.line) error.line = mapping[error.line - 1] + 1;
        throw error;
    }
}

function lowerLocals(source, onUpdate) {
    if (!/^\s*局部\s+/m.test(source)) return source;
    const lines = source.split('\n');
    const out = [];
    const id = /^[a-zA-Z_\u3400-\u9fff][a-zA-Z_0-9\u3400-\u9fff]*$/;
    const strings = /"(?:\\.|[^"\\])*"|'(?:\\.|[^'\\])*'|\/\/.*|\[[^\]]*\]|[a-zA-Z_\u3400-\u9fff][a-zA-Z_0-9\u3400-\u9fff]*/g;
    let depth = 0;
    let proc = null;
    let serial = 0;
    const scopes = new Set();
    const fresh = () => {
        let name;
        do { name = '__snapx_scope_' + (++serial); } while (source.includes(name));
        return name;
    };
    const structure = lines.map(line => line.trim().replace(/"(?:\\.|[^"\\])*"|'(?:\\.|[^'\\])*'|\/\/.*/g, '').trim());
    const assignment = /^([a-zA-Z_\u3400-\u9fff][a-zA-Z_0-9\u3400-\u9fff]*)\s*([+*/%-]?)=\s*(.+)$/;
    const branches = [];
    let declarations = 0;
    let cleanup = [];
    let isSprite = false;
    const callers = new Map();
    const definitions = lines.map(line => line.trim().match(/^定义\s+(.+?)\(/)?.[1].trim()).filter(Boolean);
    let stops = [];
    let frame = null;
    // Leave native conditionals intact unless a branch changes the caller's frame.
    const branchInfo = start => {
        let level = 1;
        let alternate = false;
        const changes = new Set();
        for (let j = start + 1; j < lines.length; j++) {
            const s = structure[j];
            if (level === 1 && /^}\s*否则\s*\{$/.test(s)) alternate = true;
            const name = lines[j].trim().match(assignment)?.[1];
            if (proc.locals.has(name)) changes.add(name);
            level += (s.match(/\{/g) || []).length - (s.match(/\}/g) || []).length;
            if (!level) return changes.size && {alternate, end: j, changes};
        }
        return false;
    };
    const argument = p => '形参(' + JSON.stringify(p) + ')';
    const call = (name, extra) => '调用 ' + name + '(' + proc.params.map(argument).concat(extra || []).join(', ') + ')';
    const define = name => {
        scopes.add(name);
        return '    定义 ' + name + '(' + proc.params.join(', ') + ')' + proc.warp + ' {';
    };
    const fail = (i, message) => { throw Object.assign(new Error(message), {line: i + 1}); };
    for (const [i, line] of lines.entries()) {
        const trimmed = line.trim();
        const structural = structure[i];
        if (depth === 0 && structural.endsWith('{')) {
            declarations = out.length + 1;
            cleanup = [];
            isSprite = structural.startsWith('角色');
            callers.clear();
            stops = [];
        }
        // An interrupted thread cannot return its row. Reset only this target's
        // generated lists before its original green-flag scripts start.
        if (depth === 1 && structural === '}' && cleanup.length) {
            // Declarations are prepended while lowering. Resolve each stop only
            // after all loops on this target (including later scripts) are known.
            for (const {offset, keep, indent, owner} of stops) {
                const index = offset + cleanup.length;
                // Walk backwards from this stop, including indirect and recursive callers.
                const reachable = new Set(owner ? [owner] : []);
                for (const name of reachable) {
                    for (const edge of callers.get(name) || []) {
                        if (edge.owner) reachable.add(edge.owner);
                        if (edge.frame) {
                            keep.add(edge.frame.free);
                            for (const list of edge.frame.slots.values()) keep.add(list);
                        }
                    }
                }
                const clear = cleanup.filter(list => !keep.has(list))
                    .map(list => `${indent}清空列表(${list})`);
                out[index] = [out[index], ...clear].join('\n');
            }
            // Clones copy sprite lists but not the threads that own their rows.
            const reset = cleanup.map(list => `        清空列表(${list})`);
            out.splice(declarations + cleanup.length, 0, '    当 绿旗被点击 {', ...reset, '    }',
                ...(isSprite ? ['    当 作为克隆体启动 {', ...reset, '    }'] : []));
        }
        // Event hats have no arguments. The first binding moves only the tail
        // into a native procedure, keeping the original event and its prefix.
        if (depth === 1 && /^当\s+.*\{$/.test(structural)) {
            const restarts = /^当\s+(?:(?:收到消息|背景换成)\s*\(|(?:角色|舞台)被点击\s*\{)/.test(structural);
            proc = {params: [], warp: '', locals: new Set(), restarts};
        } else if (depth === 1 && structural.startsWith('定义 ')) {
            const match = structural.match(/^定义\s+(.+?)\(([^()]*)\)\s*(\[不刷新屏幕\])?\s*\{$/);
            proc = match && {owner: match[1].trim(), params: match[2].split(',').map(s=>s.trim()).filter(Boolean),
                warp: match[3] ? ' [不刷新屏幕]' : '', locals: new Set()};
        }
        const bind = trimmed.match(/^局部\s+(\S+?)\s*=\s*(.+)$/);
        const write = trimmed.match(assignment);
        const update = write && proc?.locals.has(write[1]);
        const read = (text, statement = false) => {
            if (!proc?.locals.size) return text;
            const indent = text.match(/^\s*/)[0];
            const comment = text.match(/"(?:\\.|[^"\\])*"|'(?:\\.|[^'\\])*'|\/\/.*/g)?.find(token => token.startsWith('//')) || '';
            const body = text.slice(indent.length, text.length - comment.length);
            const lowered = lowerSubscripts(body, statement);
            return indent + lowered.replace(strings, (word, at) => {
                if (!proc.locals.has(word) || lowered[at + word.length] === '(') return word;
                if (frame?.slots.has(word)) return frame.get(word);
                return '形参(' + JSON.stringify(word) + ')';
            }) + comment;
        };
        const direct = depth === 2 + branches.length;
        const repeat = !frame && direct && proc?.locals.size && /^重复(?:直到)?\s*\(.*\)\s*\{$/.test(structural) && branchInfo(i);
        const info = !frame && direct && proc?.locals.size && /^如果\s*\(.*\)\s*\{$/.test(structural) && branchInfo(i);
        const active = branches[branches.length - 1];
        if (repeat) {
            const body = fresh();
            const join = fresh();
            const slot = fresh();
            const index = argument(slot);
            const free = JSON.stringify(fresh());
            const slots = new Map([...repeat.changes].map(p => [p, JSON.stringify(fresh())]));
            const get = p => `列表项(${index}, ${slots.get(p)})`;
            frame = {slots, index, free, get, join, end: repeat.end};
            // Claim a stable row before the first yield. Never shift another live call's row.
            out.splice(declarations, 0, ...[free, ...slots.values()].map(list => `    列表: ${list} = []`));
            cleanup.push(free, ...slots.values());
            // Restarting this hat interrupts its previous loop before it can return its row.
            // A shared procedure, in contrast, can still have concurrent callers.
            if (proc.restarts) {
                for (const list of [free, ...slots.values()]) out.push(`        清空列表(${list})`);
            }
            const last = `列表长度(${free})`;
            out.push(`        如果 (${last} > 0) {`, '            ' + call(body, `列表项(${last}, ${free})`),
                '        } 否则 {');
            for (const list of slots.values()) out.push(`            加入列表("", ${list})`);
            out.push('            ' + call(body, `列表长度(${slots.values().next().value})`), '        }', '    }');
            proc.params.push(slot);
            out.push(define(body), `        如果 (${last} > 0) {`, `            删除列表项(${last}, ${free})`, '        }');
            for (const [p,list] of slots) out.push(`        替换列表项(${index}, ${list}, ${argument(p)})`);
            out.push(read(line));
        } else if (frame && i === frame.end) {
            out.push(line);
            proc.params.pop();
            const args = proc.params.map(p => frame.slots.has(p) ? frame.get(p) : argument(p));
            out.push(`        加入列表(${frame.index}, ${frame.free})`,
                `        调用 ${frame.join}(${args.join(', ')})`, '    }', define(frame.join));
            frame = null;
        } else if (info) {
            const yes = fresh();
            const join = fresh();
            const no = info.alternate ? fresh() : join;
            branches.push({join, no, end: info.end});
            out.push('        ' + read(trimmed), '            ' + call(yes), '        } 否则 {',
                '            ' + call(no), '        }', '    }', define(yes));
        } else if (active && direct && (i === active.end || /^}\s*否则\s*\{$/.test(structural))) {
            const done = i === active.end;
            out.push('        ' + call(active.join), '    }', define(done ? active.join : active.no));
            if (done) branches.pop();
        } else if (/^局部\s+/.test(trimmed) || update) {
            if (!proc || (!direct && !frame) || (bind && depth !== 2)) fail(i, '请在事件或自定义积木顶层声明局部变量，赋值支持顶层、条件分支及重复循环');
            if (!bind && !update) fail(i, '局部声明格式：局部 名称 = 表达式');
            const name = bind ? bind[1] : write[1];
            if (!id.test(name) || proc.params.some(p => !id.test(p))) fail(i, '局部变量需要普通名称和数值或文本形参');
            if (bind && proc.params.includes(name)) fail(i, '重复的局部名称：' + name);
            const rhs = bind ? bind[2] : write[3];
            const note = rhs.match(/"(?:\\.|[^"\\])*"|'(?:\\.|[^'\\])*'|\/\/.*/g)?.find(token => token.startsWith('//')) || '';
            let value = read(rhs.slice(0, rhs.length - note.length).trim());
            if (!value) fail(i, '局部变量缺少表达式');
            if (update && onUpdate) onUpdate(i, name + ' = ' + value);
            if (update && write[2]) value = read(name) + ' ' + write[2] + ' (' + value + ')';
            if (frame) {
                out.push(`            替换列表项(${frame.index}, ${frame.slots.get(name)}, ${value}) ${note}`);
                continue;
            }
            const next = fresh();
            if (bind) proc.params.push(name);
            const args = proc.params.map(p => p === name ? value : '形参(' + JSON.stringify(p) + ')');
            out.push('        调用 ' + next + '(' + args.join(', ') + ')' + (note ? ' ' + note : ''), '    }',
                define(next));
            proc.locals.add(name);
        } else {
            // A direct stop bypasses the loop's normal return. Stopping other
            // scripts must not release the current thread's live row.
            if (frame && /^停止\s*\(\s*(["'])(?:当前脚本|this script)\1\s*\)\s*(?:\/\/.*)?$/.test(trimmed)) {
                out.push(`${line.match(/^\s*/)[0]}加入列表(${frame.index}, ${frame.free})`);
            }
            // Even a procedure with no locals can relay a call from a live loop.
            const callee = trimmed.replace(/^调用\s+/, '').split('(', 1)[0].trim();
            if (proc && definitions.includes(callee)) {
                if (!callers.has(callee)) callers.set(callee, []);
                callers.get(callee).push({owner: proc.owner, frame});
            }
            if (proc && /^停止\s*\(\s*(["'])(?:其他脚本|other scripts in (?:sprite|stage))\1\s*\)\s*(?:\/\/.*)?$/.test(trimmed)) {
                stops.push({owner: proc.owner, offset: out.length - cleanup.length, indent: line.match(/^\s*/)[0],
                    keep: new Set(frame ? [frame.free, ...frame.slots.values()] : [])});
            }
            out.push(read(line, true));
        }
        depth += (structural.match(/\{/g) || []).length - (structural.match(/\}/g) || []).length;
        if (depth < 2) proc = null;
    }
    return compactLocalScopes(out.join('\n'), scopes);
}

import {expandRecords} from './snapx-records.js';
import {formatSpriteName, readSpriteHeader} from './snapx-sprite-header.js';

export function spriteNames(vm) {
    return new Map(vm.runtime.targets.filter(t => !t.isStage && t.isOriginal !== false).map(t => [t.id, t.getName()]));
}

export function renameHeaders(code, before, after) {
    const names = new Map();
    for (const [id, name] of before) {
        if (after.has(id) && after.get(id) !== name) names.set(name, after.get(id));
    }
    if (!names.size) return code;
    return code.replace(/^([ \t]*角色[ \t]+)[^\r\n]*/gm, (all, prefix) => {
        const header = readSpriteHeader(all.trimStart());
        if (!header) return all;
        const name = names.get(header.name);
        if (!name) return all;
        return prefix + formatSpriteName(name, /^["“']/.test(header.token)) +
            all.slice(prefix.length + header.token.length);
    });
}

// A VM declaration may be implicit in source. Map field edits by statement,
// not by the line numbers of the generated declarations above it.
// Structural comparisons ignore trailing notes, but edits use the original
// line. A quoted URL or an escaped quote must not truncate the condition.
function structureText(line) {
    const text = line.trim();
    if (!text.includes('//')) return text;
    let quote = '';
    for (let i = 0; i < text.length; i++) {
        const c = text[i];
        if (quote) {
            if (c === '\\') i++;
            else if (c === quote) quote = '';
        } else if (c === '"' || c === "'") quote = c;
        else if (c === '/' && text[i + 1] === '/') return text.slice(0,i).trimEnd();
    }
    return text;
}

// Blockly can re-emit a trailing note immediately above the same header.
// Restore only the exact original pair, never discard a changed note.
export function alignHeaderNotes(base, remote) {
    if (base === remote || !base.includes('//')) return remote;
    // Compare corresponding headers, not every occurrence of the same note.
    // A preceding note on a different sprite must not change this one.
    const before = base.split('\n');
    const after = remote.split('\n');
    const restored = [];
    let cursor = 0;
    for (const line of before) {
        if (cursor >= after.length) return remote;
        const candidate = after[cursor];
        if (line !== candidate && candidate.trimStart().startsWith('//')) {
            const header = structureText(line);
            const indent = line.match(/^\s*/)[0];
            const note = line.slice(indent.length + header.length).trimStart();
            if (header.endsWith('{') && note.startsWith('//') && candidate === indent + note &&
                after[cursor + 1] === indent + header) {
                restored.push(line);
                cursor += 2;
                continue;
            }
        }
        restored.push(candidate);
        cursor++;
    }
    // Unrelated insertions or deletions require the normal structural merge.
    return cursor === after.length ? restored.join('\n') : remote;
}

function eventCalls(lines, prefix, arity) {
    const events = new Map();
    const scopes = new Map();
    let current = null;
    for (let i = 0; i < lines.length; i++) {
        const text = structureText(lines[i]);
        const definition = /^定义\s+(__snapx_scope_\d+)\s*\(/.exec(text);
        if (definition || /^当\s+.*\{$/.test(text)) {
            current = {header: text, calls: [], depth: 1};
            const table = definition ? scopes : events;
            const key = definition ? definition[1] : text;
            table.set(key, table.has(key) ? null : current.calls);
            continue;
        }
        if (!current || !text) continue;
        const invoke = /^调用\s+(__snapx_scope_\d+)\s*\(/.exec(text);
        if (invoke) current.calls.push({scope:invoke[1]});
        if (text.startsWith(prefix)) {
            const call = callParts(text);
            if (!call || call.args.length !== arity || current.depth !== 1) current.calls.push({ambiguous:true});
            else current.calls.push({i, call});
        }
        if (text.startsWith('}')) current.depth--;
        if (text.endsWith('{')) current.depth++;
        if (!current.depth) current = null;
    }
    // Lowered functions run in generated procedures. Follow their calls rather
    // than assigning a definition to the event that precedes it in the file.
    const owners = new Map();
    for (const [header, body] of events) {
        if (!body) continue;
        const pending = body.slice().reverse();
        const seen = new Set();
        const calls = [];
        let invalid = false;
        while (pending.length) {
            const item = pending.pop();
            if (item.ambiguous) invalid = true;
            else if (item.scope) {
                if (seen.has(item.scope)) continue;
                seen.add(item.scope);
                const nested = scopes.get(item.scope);
                if (!nested) invalid = true;
                else for (let n = nested.length - 1; n >= 0; n--) pending.push(nested[n]);
            } else {
                if (owners.has(item.i)) {
                    events.set(owners.get(item.i),null);
                    invalid = true;
                }
                owners.set(item.i,header);
                calls.push(item);
            }
        }
        events.set(header,invalid ? null : calls);
    }
    return events;
}

function projectLiteralSlots(base, source, before, after, row, nextLines, scopes) {
    const old = callParts(before);
    const next = callParts(after);
    if (!old || !next || old.prefix !== next.prefix || old.tail !== next.tail ||
        old.args.length !== next.args.length || old.args.length < 2) return null;
    // Index each command once per section. Resolve the entire event before
    // emitting edits, so an earlier replacement cannot change later matches.
    const key = old.prefix + old.args.length;
    if (!scopes.has(key)) {
        const positions = new Map();
        const sequence = lines => eventCalls(lines, old.prefix, old.args.length);
        const localGroups = sequence(source);
        const remoteGroups = sequence(nextLines);
        for (const [header, originals] of sequence(base)) {
            const locals = localGroups.get(header);
            const remotes = remoteGroups.get(header);
            if (!originals || !locals || !remotes || originals.length !== locals.length ||
                originals.length !== remotes.length) continue;
            const aligned = originals.every(({i, call}, k) => i === remotes[k].i &&
                locals[k].call.args.every((arg,j) => arg.trimStart().startsWith('@') ||
                    arg.trim() === call.args[j].trim()));
            if (aligned) originals.forEach(({i}, k) => positions.set(i, locals[k].i));
        }
        scopes.set(key, positions);
    }
    let pos = scopes.get(key).get(row);
    if (pos === undefined) {
        // Headerless snippets have no event ownership. Require a unique match.
        if (base.some(line=>/^当\s+/.test(line.trimStart()))) return null;
        const matches = line => {
            if (!line.trimStart().startsWith(old.prefix)) return false;
            const call = callParts(line.trimStart());
            return call && call.args.length === old.args.length && old.args.every((arg,i) =>
                arg === next.args[i] || arg.trim() === call.args[i].trim());
        };
        if (base.filter(matches).length !== 1 || source.filter(matches).length !== 1) return null;
        pos = source.findIndex(matches);
    }
    const local = callParts(source[pos].trimStart());
    if (!local || local.args.length !== old.args.length || !local.args.some(arg=>arg.trimStart().startsWith('@'))) return null;
    if (local.args.some((arg,i) => !arg.trimStart().startsWith('@') && arg.trim() !== old.args[i].trim())) return null;
    const literal = /^(?:-?\d+(?:\.\d+)?|"(?:\\.|[^"\\])*")$/;
    for (let j = 0; j < old.args.length; j++) {
        if (old.args[j] === next.args[j]) continue;
        const value = next.args[j].trim();
        if (!literal.test(old.args[j].trim()) || !literal.test(value) ||
            local.args[j].trim() !== old.args[j].trim()) return null;
        local.args[j] = local.args[j].replace(/\S(?:.*\S)?/, () => value);
    }
    return [pos, source[pos].match(/^\s*/)[0] + local.prefix + local.args.join(',') + local.suffix];
}

function projectFields(base, source, next) {
    if (base.length !== next.length) return null;
    // Keep direct statement matches inside their enclosing branch. Only
    // structural braces at line boundaries participate; literals are opaque.
    const owners = lines => {
        const stack = [];
        let owner = '';
        return lines.map(line => {
            const text = structureText(line);
            if (!text) return owner;
            const closes = text.startsWith('}');
            const opens = text.endsWith('{');
            const prior = closes ? stack.pop() : null;
            if (opens) {
                const label = closes && prior ? `${prior.label} 否则` : text;
                stack.push({label, parent:closes && prior ? prior.parent : owner});
                const parent = stack[stack.length-1].parent;
                if (/^当\s+/.test(text)) owner = text;
                else if (parent) owner = `${parent}\0${label}`;
            } else if (prior) owner = prior.parent;
            return owner;
        });
    };
    const nativeOwners = owners(base);
    const sourceOwners = owners(source);
    const remoteOwners = owners(next);
    // Identical statements in other events are not duplicates. Keep the
    // unscoped index for declarations and generated procedure bodies.
    const eventKey = (owner, text) => /^当\s+/.test(owner) ? `${owner}\0${text}` : text;
    const unique = new Map();
    base.forEach((line,i) => {
        const key = eventKey(nativeOwners[i],line.trim());
        unique.set(key,unique.has(key) ? -1 : i);
    });
    const scopes = new Map();
    const edits = [];
    const index = new Map();
    const assignments = new Map();
    source.forEach((line, i) => {
        let key = line.trim();
        const assignment = assignmentParts(key);
        if (assignment) {
            const {name, op, args, tail} = assignment;
            const kind = (op === '+=' || op === '-=') ? '改变变量' : '设置变量';
            const value = op === '-=' ? (Number.isFinite(Number(args[0])) ? String(-Number(args[0])) : `(0 - (${args[0]}))`) : args[0];
            key = `${kind}(${JSON.stringify(name)}, ${value})${tail}`;
            assignments.set(i, assignment);
        }
        const scoped = eventKey(sourceOwners[i],key);
        index.set(scoped, index.has(scoped) ? -1 : i);
    });
    for (let i = 0; i < base.length; i++) {
        if (base[i] === next[i]) continue;
        const key = base[i].trim();
        const scoped = eventKey(nativeOwners[i],key);
        const pos = index.get(scoped);
        // A project can keep the entire asset category in its manifest only.
        // Its generated declaration must not prevent matching the actual calls.
        if (pos === undefined) {
            const patch = projectLiteralSlots(base, source, key, next[i].trim(), i, next, scopes);
            if (patch) {
                edits.push(patch);
                continue;
            }
            const kind = /^(声音|造型|背景): /.exec(key)?.[1];
            if (kind && next[i].trim().startsWith(`${kind}: `) &&
                !source.some(line => new RegExp(`^\\s*${kind}[:：\\s]`).test(line) || /\/\/\s*@(sound|costume|backdrop)\b/.test(line))) continue;
        }
        if (pos === undefined || pos < 0 || unique.get(scoped) !== i) return null;
        if (nativeOwners[i] !== remoteOwners[i] && /^当\s+/.test(nativeOwners[i])) return null;
        const indent = source[pos].match(/^\s*/)[0];
        let text = next[i].trim();
        if (assignments.has(pos)) {
            const call = callParts(text);
            const {left,right} = assignments.get(pos);
            if (call && call.args.length === 2 && /^(改变变量|设置变量)\($/.test(call.prefix) &&
                /^"[\w一-龥]+"$/.test(call.args[0])) {
                const op = call.prefix === '改变变量(' ? '+=' : '=';
                text = call.args[0].slice(1,-1) + left + op + right + call.args[1].trimStart() + call.tail;
            }
        }
        edits.push([pos, indent + text]);
    }
    for (const [pos, text] of edits) source[pos] = text;
    return source.join('\n');
}

// Headers have already been reconciled by VM id. Keep the user's section order
// and spelling even when the VM inserts a duplicate next to its original.
function sections(text) {
    const parts = new Map();
    const headers = [...text.matchAll(/^[ \t]*(舞台(?=[ \t]*[({])|角色[ \t]+[^\r\n]*)/gm)];
    if (!headers.length) return null;
    parts.set('prefix', text.slice(0, headers[0].index));
    for (let i = 0; i < headers.length; i++) {
        const line = headers[i][1];
        const sprite = line === '舞台' ? null : readSpriteHeader(line);
        if (line !== '舞台' && !sprite) return null;
        const key = sprite ? `sprite:${sprite.name}` : 'stage';
        if (parts.has(key)) return null;
        parts.set(key, text.slice(headers[i].index, headers[i + 1]?.index ?? text.length));
    }
    return parts;
}

// Match the compiler's actual storage/procedure names, including collision suffixes.
function recordEdits(base, synced, remote) {
    const origins = [];
    const expanded = expandRecords(synced, null, origins).split('\n');
    const source = synced.split('\n');
    const native = base.split('\n');
    const after = remote.split('\n');
    if (native.length !== after.length) return [synced, remote];
    const literal = /^(?:"(?:\\.|[^"\\])*"|-?\d+(?:\.\d+)?)$/;
    const candidates = new Map();
    expanded.forEach((line, i) => {
        const pos = origins[i];
        const text = source[pos];
        const append = /^\s*[\w一-龥]+\.追加\s*\(/.exec(text);
        const write = /^(\s*__snapx_record_[\w一-龥]+)\[(.+)\]\s*=\s*(.+)$/.exec(line);
        let key, patch;
        if (append && line.trim().startsWith('调用 __snapx_record_')) {
            key = line.trim();
            const args = callParts('f(' + text.slice(append[0].length));
            if (!args) return;
            patch = next => {
                const old = callParts(key.slice(3));
                const fresh = callParts(next.slice(3));
                if (!next.startsWith('调用 ') || !old || !fresh || old.prefix !== fresh.prefix ||
                    old.args.length !== fresh.args.length || args.args.length !== old.args.length) return null;
                for (let j = 0; j < old.args.length; j++) {
                    if (old.args[j] === fresh.args[j]) continue;
                    const value = fresh.args[j].trim();
                    if (args.args[j].trim() !== old.args[j].trim() || !literal.test(value) || !literal.test(old.args[j].trim())) return null;
                    args.args[j] = args.args[j].replace(old.args[j].trim(), () => value);
                }
                return append[0] + args.args.join(',') + args.suffix;
            };
        } else if (write && text !== line && literal.test(write[3]) && text.endsWith(write[3])) {
            const address = write[2].replace(/^\(向下取整\((\d+)\) - 1\) \* (\d+) \+ (\d+)$/, '(((floor($1) - 1) * $2) + $3)');
            const prefix = `替换列表项(${address}, ${JSON.stringify(write[1].trim())}, `;
            const value = write[3];
            key = prefix + (value.startsWith('"') ? value : JSON.stringify(value)) + ')';
            patch = next => {
                if (!next.startsWith(prefix) || !next.endsWith(')')) return null;
                const replacement = next.slice(prefix.length, -1);
                if (!literal.test(replacement)) return null;
                return text.slice(0, -value.length) + replacement;
            };
        } else return;
        candidates.set(key, candidates.has(key) ? null : {pos, patch});
    });
    native.forEach((line, i) => {
        if (line === after[i]) return;
        const candidate = candidates.get(line.trim());
        if (!candidate || native.filter(s => s.trim() === line.trim()).length !== 1) return;
        const result = candidate.patch(after[i].trim());
        if (result === null) return;
        source[candidate.pos] = result;
        after[i] = line;
    });
    return [source.join('\n'), after.join('\n')];
}

// Blockly can move an attached comment above its block on workspace refresh.
// Only restore inline placement when the source has the same attachment.
function alignComments(text, source, baseline) {
    const lines = text.split('\n');
    const result = [];
    for (const line of lines) {
        const prior = result[result.length - 1];
        const call = prior?.trimStart().startsWith('//') && callParts(line);
        if (call && !call.tail.trim()) {
            const joined = line.trimEnd() + ' ' + prior.trim();
            // A second workspace edit changes the text, not the attachment.
            const oldLine = baseline?.[result.length - 1];
            const old = oldLine && source.has(oldLine.trim()) && callParts(oldLine);
            if (source.has(joined.trim()) || (old && old.prefix === call.prefix &&
                old.tail.trim() === prior.trim() && old.args.length === call.args.length)) {
                result[result.length - 1] = joined;
                continue;
            }
        }
        result.push(line);
    }
    return result.join('\n');
}

function projectSection(base, synced, remote) {
    // Restoring a deleted sprite moves it to the end, changing its separator.
    if (base.trimEnd() === remote.trimEnd()) return synced;
    if (base === synced || base === remote) return base === remote ? synced : remote;
    if (synced.includes('//')) {
        const attached = new Set();
        for (const line of synced.split('\n')) {
            const a = assignmentParts(line);
            if (a?.tail.trim().startsWith('//')) {
                const kind = a.op === '+=' ? '改变变量' : '设置变量';
                attached.add(`${kind}(${JSON.stringify(a.name)}, ${a.args[0]}) ${a.tail.trim()}`);
            } else if (callParts(line)?.tail.trim()) attached.add(line.trim());
        }
        if (attached.size) {
            base = alignComments(base,attached);
            remote = alignComments(remote,attached,base.split('\n'));
            if (base === remote) return synced;
        }
    }
    return projectFields(base.split('\n'), synced.split('\n'), remote.split('\n')) ?? mergeSnapX(base, synced, remote);
}

export function projectBlocks(base, synced, remote) {
    remote = alignHeaderNotes(base,remote);
    if (base === remote) return synced;
    if (/^\s*记录(?:列表)?\s+/m.test(synced) && remote.includes('__snapx_record_')) {
        [synced, remote] = recordEdits(base, synced, remote);
        if (base === remote) return synced;
    }
    const before = sections(base);
    const source = sections(synced);
    const after = sections(remote);
    if (!before || !source || !after) return projectSection(base, synced, remote);
    for (const [key, old] of before) {
        if (!after.has(key)) {
            source.delete(key);
        } else if (source.has(key)) {
            source.set(key, projectSection(old, source.get(key), after.get(key)));
        } else if (after.get(key) !== old) {
            source.set(key, after.get(key));
        }
    }
    for (const [key, text] of after) {
        if (!before.has(key)) {
            if (source.has(key)) throw new Error(`角色名称冲突：${key.slice(7)}`);
            source.set(key, text);
        }
    }
    let result = '';
    for (const part of source.values()) {
        if (part && result && !result.endsWith('\n')) result += '\n';
        result += part;
    }
    return result;
}

// Match the DSL's one-line branch separators without inventing block IDs.
const branchElse = Symbol('else');
const branchEnd = Symbol('end');
const controls = new Set(['control_repeat', 'control_forever', 'control_repeat_until', 'control_if', 'control_if_else']);

function eventChain(hat, blocks) {
    const ids = [hat.id];
    const seen = new Set(ids);
    function visit(id, parent, depth) {
        if (depth > 256) return false;
        while (id) {
            const block = blocks[id];
            if (!block || seen.has(id) || block.parent !== parent) return false;
            seen.add(id);
            ids.push(id);
            if (controls.has(block.opcode)) {
                if (!visit(block.inputs.SUBSTACK?.block, id, depth + 1)) return false;
                if (block.opcode === 'control_if_else') {
                    ids.push(branchElse);
                    if (!visit(block.inputs.SUBSTACK2?.block, id, depth + 1)) return false;
                }
                ids.push(branchEnd);
            } else if (Object.keys(block.inputs).some(k => k.startsWith('SUBSTACK'))) return false;
            parent = id;
            id = block.next;
        }
        return true;
    }
    return visit(hat.next, hat.id, 0) ? ids : null;
}

function eventHeader(block) {
    if (block.opcode === 'event_whenflagclicked') return '当 绿旗被点击 {';
    if (block.opcode === 'event_whenkeypressed') return '当 按下键(' + JSON.stringify(block.fields.KEY_OPTION.value) + ') {';
    if (block.opcode === 'event_whenbroadcastreceived') return '当 收到消息(' + JSON.stringify(block.fields.BROADCAST_OPTION.value) + ') {';
    return null;
}

// Keep separate chains: object enumeration order need not match source order.
export function flagStacks(vm) {
    const stacks = new Map();
    for (const target of vm.runtime.targets) {
        if (target.isOriginal === false) continue;
        const blocks = target.blocks._blocks;
        const chains = new Map();
        for (const hat of Object.values(blocks)) {
            const header = eventHeader(hat);
            if (!header) continue;
            const ids = eventChain(hat, blocks);
            if (ids) chains.set(hat.id, {ids, header});
        }
        if (chains.size) stacks.set(target.isStage ? 'stage' : 'sprite:' + target.getName(), {target, chains});
    }
    return stacks;
}

function mergeStackDeletion(text, draft, remote, before, after) {
    if (!before || !after || before.target !== after.target || before.chains.size !== after.chains.size) return null;
    let removed, chain, header;
    for (const [id, entry] of before.chains) {
        const ids = entry.ids;
        const current = after.chains.get(id);
        if (!current || current.header !== entry.header) return null;
        const next = current.ids;
        const index = ids.findIndex((value,i) => value !== next[i]);
        if (index < 0 && ids.length === next.length) continue;
        if (removed !== undefined || index < 1 || ids.length !== next.length + 1 ||
            next.some((value,i) => value !== ids[i < index ? i : i+1])) return null;
        removed = index;
        chain = ids;
        header = entry.header;
    }
    if (removed === undefined || typeof chain[removed] !== 'string') return null;
    const length = chain.length;
    const lines = text.split('\n');
    const local = draft.split('\n');
    if (lines.length !== local.length) return null;
    const hats = [];
    lines.forEach((line,i) => { if (line.trim() === header) hats.push(i); });
    if (hats.length !== [...before.chains.values()].filter(entry => entry.header === header).length) return null;
    const remoteLines = remote.split('\n');
    const changed = lines.findIndex((line,i) => line !== remoteLines[i]);
    const hat = hats.filter(i => i < changed && changed <= i + length && lines[i + length]?.trim() === '}').pop();
    if (hat === undefined) return null;
    const pos = hat + removed;
    if (lines[pos] !== lines[pos-1] && lines[pos] !== lines[pos+1]) return null;
    for (let i = 0; i < lines.length; i++) {
        const token = chain[i - hat];
        if (token === branchEnd || token === branchElse) {
            if (lines[i] !== local[i] || lines[i].trim() !== (token === branchEnd ? '}' : '} 否则 {')) return null;
        } else if (i <= hat || i >= hat + length || i === pos || lines[i].trimEnd().endsWith('{')) {
            if (lines[i] !== local[i]) return null;
        } else {
            const call = /^\s*([\w一-龥]+)\(.*\)\s*$/;
            const name = call.exec(lines[i])?.[1];
            if (!name || name !== call.exec(local[i])?.[1]) return null;
        }
    }
    lines.splice(pos,1);
    if (lines.join('\n') !== remote) return null;
    local.splice(pos,1);
    return local.join('\n');
}

// Treat a move as one edit, not an unrelated deletion and insertion.
function mergeEventMoves(lines, local, next, before, after) {
    const owners = new Map();
    for (const [hat, chain] of before.chains) {
        for (const id of chain.ids) if (typeof id === 'string') owners.set(id,hat);
    }
    const affected = new Set();
    for (const [hat, chain] of after.chains) {
        for (const id of chain.ids) {
            if (owners.has(id) && owners.get(id) !== hat) {
                affected.add(owners.get(id));
                affected.add(hat);
            }
        }
    }
    if (!affected.size) return null;
    const conflict = () => { throw new Error('同步冲突：跨事件移动的积木与草稿无法一一对应'); };
    if (lines.length !== local.length) conflict();
    const source = new Map();
    const ranges = [];
    for (const hat of affected) {
        const old = before.chains.get(hat);
        const current = after.chains.get(hat);
        if (!old || !current || old.header !== current.header) conflict();
        const start = lines.findIndex(line=>line.trim() === old.header);
        const end = start + old.ids.length;
        if (start < 0 || lines.some((line,i)=>i !== start && line.trim() === old.header) ||
            lines[end]?.trim() !== '}' || local[start] !== lines[start] || local[end] !== lines[end]) conflict();
        const body = new Set(lines.slice(start+1,end));
        let depth = 0;
        let group;
        for (let i = start+1; i < end; i++) {
            const id = old.ids[i-start];
            // A control and its branches travel as one unit. The repeated
            // closing tokens have no independent Scratch block identity.
            if (!depth) {
                if (typeof id !== 'string' || source.has(id)) conflict();
                group = {start:i, tokens:[]};
                source.set(id,group);
            }
            group.tokens.push(id);
            if (id === branchEnd || id === branchElse) {
                if (!depth || lines[i] !== local[i] || lines[i].trim() !== (id === branchEnd ? '}' : '} 否则 {')) conflict();
                if (id === branchEnd) depth--;
                continue;
            }
            if (lines[i].trimEnd().endsWith('{')) {
                if (local[i] !== lines[i]) conflict();
                depth++;
                continue;
            }
            const a = callParts(lines[i]);
            const b = callParts(local[i]);
            if (!a || !b || a.prefix !== b.prefix ||
                a.args.length !== b.args.length || (lines[i] !== local[i] && body.has(local[i]))) conflict();
        }
        if (depth) conflict();
        ranges.push({start,end,ids:current.ids.slice(1)});
    }
    const merged = local.slice();
    const expected = lines.slice();
    for (const {start,end,ids} of ranges.sort((a,b)=>b.start-a.start)) {
        const indices = [];
        while (indices.length < ids.length) {
            const offset = indices.length;
            const id = ids[offset];
            const group = source.get(id);
            if (!group || group.tokens.some((token,i)=>token !== ids[offset+i])) conflict();
            source.delete(id);
            for (let i = 0; i < group.tokens.length; i++) indices.push(group.start+i);
        }
        expected.splice(start+1,end-start-1,...indices.map(i=>lines[i]));
        merged.splice(start+1,end-start-1,...indices.map(i=>local[i]));
    }
    if (source.size || expected.join('\n') !== next.join('\n')) conflict();
    return merged.join('\n');
}

// Removing only the new IDs must restore the exact baseline, including trivia.
function mergeInsertions(lines, local, next, before, after) {
    if (next.length <= lines.length || before.chains.size !== after.chains.size) return null;
    const added = new Set();
    for (const [hat, old] of before.chains) {
        const chain = after.chains.get(hat);
        if (!chain || chain.header !== old.header) return null;
        if (chain.ids.length === old.ids.length && chain.ids.every((v,i)=>v === old.ids[i])) continue;
        if (chain.ids.length <= old.ids.length) return null;
        const start = next.findIndex(line=>line.trim() === old.header);
        if (start < 0 || next.some((line,i)=>i !== start && line.trim() === old.header) ||
            next[start+chain.ids.length]?.trim() !== '}') return null;
        const known = new Set(old.ids);
        let cursor = 0;
        for (const [i,id] of chain.ids.entries()) {
            if (id === old.ids[cursor]) cursor++;
            else if (!known.has(id) && typeof id === 'string' && callParts(next[start+i])) added.add(start+i);
            else return null;
        }
        if (cursor !== old.ids.length) return null;
    }
    if (added.size !== next.length-lines.length || next.filter((_,i)=>!added.has(i)).some((line,i)=>line !== lines[i])) return null;
    // Draft-only comments and blank lines belong to the following statement,
    // not to a duplicate inserted immediately before it in the workspace.
    const merged = [];
    let cursor = 0;
    for (const [i,line] of next.entries()) {
        if (added.has(i)) {
            merged.push(line);
            continue;
        }
        while (cursor < local.length && local[cursor] !== line && /^\s*(?:\/\/|$)/.test(local[cursor])) {
            merged.push(local[cursor++]);
        }
        if (cursor >= local.length) return null;
        const edit = local[cursor++];
        if (line !== edit) {
            const a = callParts(line);
            const b = callParts(edit);
            if (!a || !b || a.prefix !== b.prefix || a.args.length !== b.args.length) return null;
        }
        merged.push(edit);
    }
    for (; cursor < local.length; cursor++) {
        if (!/^\s*(?:\/\/|$)/.test(local[cursor])) return null;
        merged.push(local[cursor]);
    }
    return merged.join('\n');
}

// A permutation of identical statements is invisible to the text diff.
function mergeStackOrder(text, draft, remote, before, after) {
    if (!before || before.target !== after?.target || text === draft) return null;
    const lines = text.split('\n');
    const local = draft.split('\n');
    const next = remote.split('\n');
    const moved = mergeEventMoves(lines,local,next,before,after);
    if (moved !== null) return moved;
    const inserted = mergeInsertions(lines,local,next,before,after);
    if (inserted !== null) return inserted;
    let reordered = false;
    for (const [id, {header, ids}] of before.chains) {
        const current = after.chains.get(id);
        if (!current || current.header !== header || current.ids.length !== ids.length ||
            ids.every((v,i) => current.ids[i] === v)) continue;
        const positions = new Map(ids.map((v,i) => [v,i]));
        if (!current.ids.every(v => positions.has(v))) continue;
        const conflict = () => { throw new Error('同步冲突：积木顺序变化，无法唯一定位草稿'); };
        const start = lines.findIndex(line => line.trim() === header);
        if (start < 0 || lines.some((line,i) => i !== start && line.trim() === header) ||
            lines[start + ids.length]?.trim() !== '}' ||
            lines.length !== local.length || lines.length !== next.length ||
            local[start] !== lines[start] || next[start] !== lines[start]) conflict();
        const original = lines.slice(start, start + ids.length);
        const edits = local.slice(start, start + ids.length);
        for (let i = 1; i < ids.length; i++) {
            // Delimiters repeat across nested controls; looking them up by ID would
            // always select the last occurrence. Keep the control skeleton fixed.
            const token = ids[i];
            if (token === branchEnd || token === branchElse || original[i].trimEnd().endsWith('{')) {
                if (current.ids[i] !== token || edits[i] !== original[i] || next[start+i] !== original[i] ||
                    (token === branchEnd && original[i].trim() !== '}') ||
                    (token === branchElse && original[i].trim() !== '} 否则 {')) conflict();
                continue;
            }
            if (typeof current.ids[i] !== 'string') conflict();
            const from = positions.get(current.ids[i]);
            const base = callParts(original[from]);
            const edit = callParts(edits[from]);
            if (!base || !edit || base.prefix !== edit.prefix || base.args.length !== edit.args.length ||
                original[from] !== next[start+i] || (edits[from] !== original[from] && original.includes(edits[from]))) conflict();
            lines[start+i] = original[from];
            local[start+i] = edits[from];
        }
        reordered = true;
    }
    return reordered ? mergeLines(lines.join('\n'),local.join('\n'),remote) : null;
}

export function mergeSnapX(baseText, local, remote, oldStacks, newStacks) {
    if (local === baseText || local === remote) return remote;
    if (remote === baseText && (!oldStacks || !newStacks)) return local;
    const before = sections(baseText);
    const draft = sections(local);
    const after = sections(remote);
    if (before && draft && after) {
        for (const [key, original] of before) {
            if (!after.has(key) && draft.has(key) && draft.get(key) !== original) {
                throw new Error(`同步冲突：${key.slice(7)} 已从积木区删除，代码草稿仍有修改`);
            }
        }
        if (before.size === draft.size && [...before.keys()].every(key => draft.has(key))) {
            const result = [];
            for (const [key, text] of after) {
                if (!before.has(key)) result.push(text);
                else result.push(mergeStackOrder(before.get(key), draft.get(key), text,
                    oldStacks?.get(key), newStacks?.get(key)) ?? mergeStackDeletion(before.get(key), draft.get(key), text,
                    oldStacks?.get(key), newStacks?.get(key)) ?? mergeLines(before.get(key), draft.get(key), text));
            }
            return result.join('');
        }
    }
    return mergeLines(baseText, local, remote);
}

// Retain the original separators and never split a quoted or nested argument.
function callParts(line, assignment = false) {
    const match = /^([ \t]*[\w一-龥]+\()([^\r\n]*)(\r?\n?)$/.exec(line);
    if (!match) return null;
    const args = [];
    const stack = [];
    let quote = '', start = 0;
    const body = assignment ? match[2] + ')' : match[2];
    for (let i = 0; i < body.length; i++) {
        const c = body[i];
        if (quote) {
            if (c === '\\') i++;
            else if (c === quote) quote = '';
        } else if (c === '"' || c === "'") quote = c;
        else if (c === '(' || c === '[') stack.push(c === '(' ? ')' : ']');
        else if (c === ')' || c === ']') {
            if (c === ')' && !stack.length) {
                if (assignment && i !== body.length-1) return null;
                const tail = body.slice(i+1);
                if (!/^[ \t]*(?:\/\/.*)?$/.test(tail)) return null;
                args.push(body.slice(start,i));
                return {prefix: match[1], args, tail, ending: match[3], suffix: body.slice(i) + match[3]};
            }
            if (stack.pop() !== c) return null;
        } else if (c === '/' && body[i + 1] === '/') {
            if (!assignment || stack.length) return null;
            const value = body.slice(start,i).trimEnd();
            args.push(value);
            return {args, tail: body.slice(start+value.length,-1)};
        }
        else if (c === ',' && !stack.length) {
            args.push(body.slice(start, i));
            start = i + 1;
        }
    }
    return null;
}

function assignmentParts(line) {
    const match = /^([ \t]*)(\[[^\]]+\]|[\w一-龥]+)([ \t]*)(\+=|-=|=)(?![=])([ \t]*)([^\r\n]+)(\r?\n?)$/.exec(line);
    if (!match) return null;
    const [,indent,rawName,left,op,right,rhs,ending] = match;
    const name = rawName.startsWith('[') ? rawName.slice(1, -1).trim() : rawName;
    const parts = callParts('f(' + rhs, true);
    if (!parts || parts.args.length !== 1 || !parts.args[0].trim()) return null;
    const value = parts.args[0].trimEnd();
    return {name,left,op,right,ending,prefix:indent+rawName+left+op+right,args:[value],tail:rhs.slice(value.length),close:''};
}

const statementParts = line => callParts(line) || assignmentParts(line);

function mergeCall(original, local, remote, depth = 0) {
    if (depth >= 64) return null;
    const [base, left, right] = [original, local, remote].map(line => depth ? callParts(line) : statementParts(line));
    if (!base || [left, right].some(part => !part || part.prefix !== base.prefix ||
        part.ending !== base.ending || part.args.length !== base.args.length)) return null;
    for (let i = 0; i < base.args.length; i++) {
        if (right.args[i] === base.args[i] || right.args[i] === left.args[i]) continue;
        const value = left.args[i] === base.args[i] ? right.args[i] :
            mergeCall(base.args[i], left.args[i], right.args[i], depth + 1);
        if (value === null) return null;
        left.args[i] = value;
    }
    if (left.tail !== right.tail && left.tail !== base.tail && right.tail !== base.tail) return null;
    const tail = left.tail === base.tail ? right.tail : left.tail;
    return left.prefix + left.args.join(',') + (left.close ?? ')') + tail + left.ending;
}

function mergeLines(baseText, local, remote) {
    if (local === baseText || local === remote) return remote;
    if (remote === baseText) return local;
    if (baseText.length + local.length + remote.length > 5_000_000) {
        throw new Error('工程文本过大，暂缓自动合并以保护现有修改');
    }
    const dmp = new DiffMatchPatch.diff_match_patch();
    dmp.Diff_Timeout = 0.25;
    const lines = text => text.match(/[^\n]*\n|[^\n]+$/g) || [];
    const changes = text => {
        const encoded = dmp.diff_linesToChars_(baseText, text);
        const diffs = dmp.diff_main(encoded.chars1, encoded.chars2, false);
        dmp.diff_charsToLines_(diffs, encoded.lineArray);
        const hunks = [];
        let cursor = 0;
        let current = null;
        for (const [op, chunk] of diffs) {
            const count = lines(chunk).length;
            if (op === DiffMatchPatch.DIFF_EQUAL) {
                if (current) hunks.push(current);
                current = null;
                cursor += count;
            } else {
                if (!current) current = {start: cursor, end: cursor, text: ''};
                if (op === DiffMatchPatch.DIFF_DELETE) {
                    cursor += count;
                    current.end = cursor;
                } else current.text += chunk;
            }
        }
        if (current) hunks.push(current);
        // Only split runs whose calls have a unique, stable positional match.
        return hunks.flatMap(hunk => {
            const count = hunk.end - hunk.start;
            if (count < 2) return [hunk];
            const edited = lines(hunk.text);
            if (edited.length !== count) return [hunk];
            const seen = new Set();
            for (let i = 0; i < count; i++) {
                const old = statementParts(base[hunk.start + i]);
                const next = statementParts(edited[i]);
                if (!old || !next || old.prefix !== next.prefix || old.ending !== next.ending ||
                    old.args.length !== next.args.length || seen.has(old.prefix)) return [hunk];
                seen.add(old.prefix);
            }
            return edited.map((text, i) => ({start: hunk.start + i, end: hunk.start + i + 1, text}));
        });
    };
    const base = lines(baseText);
    const left = changes(local);
    const right = changes(remote);
    // Deleting one of several identical statements has multiple valid diff alignments.
    // An edit to any possible survivor cannot be assigned by line number alone.
    const checkDeletion = (deletions, edits) => {
        for (const deletion of deletions) {
            if (deletion.text || deletion.end <= deletion.start) continue;
            let {start, end} = deletion;
            const size = end - start;
            while (start > 0 && base[start - 1] === base[start - 1 + size]) start--;
            while (end < base.length && base[end] === base[end - size]) end++;
            if (start === deletion.start && end === deletion.end) continue;
            for (const edit of edits) {
                if (edit.start === deletion.start && edit.end === deletion.end && !edit.text) continue;
                if (edit.start < end && edit.end > start) {
                    throw new Error('同步冲突：连续重复的语句被删除或移动，无法确定另一处修改对应哪一条');
                }
            }
        }
    };
    checkDeletion(left, right);
    checkDeletion(right, left);
    const merged = [];
    for (const hunk of [...left, ...right].sort((a, b) => a.start - b.start || a.end - b.end)) {
        const duplicate = merged.find(existing => existing.start === hunk.start && existing.end === hunk.end && existing.text === hunk.text);
        if (duplicate) continue;
        const conflict = merged.find(existing => {
            if (existing.start === existing.end && hunk.start === hunk.end) return existing.start === hunk.start;
            if (existing.start === existing.end) return existing.start > hunk.start && existing.start < hunk.end;
            if (hunk.start === hunk.end) return hunk.start > existing.start && hunk.start < existing.end;
            return Math.max(existing.start, hunk.start) < Math.min(existing.end, hunk.end);
        });
        if (conflict) {
            if (conflict.start === hunk.start && conflict.end === hunk.end && hunk.end === hunk.start + 1) {
                const call = mergeCall(base[hunk.start], conflict.text, hunk.text);
                if (call !== null) {
                    conflict.text = call;
                    continue;
                }
            }
            throw new Error(`第 ${Math.min(conflict.start, hunk.start) + 1} 行存在同步冲突，双方修改已保留`);
        }
        merged.push(hunk);
    }
    merged.sort((a, b) => a.start - b.start || a.end - b.end);
    const result = [];
    let cursor = 0;
    for (const hunk of merged) {
        result.push(...base.slice(cursor, hunk.start));
        result.push(...lines(hunk.text));
        cursor = hunk.end;
    }
    result.push(...base.slice(cursor));
    return result.join('');
}
import DiffMatchPatch from 'diff-match-patch';


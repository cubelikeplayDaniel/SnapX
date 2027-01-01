import {lowerListAssignment, lowerSubscripts} from './snapx-subscript.js';

// Bind actual arguments once, using the same native call frames as local variables.
const identifier = /^[a-zA-Z_\u3400-\u9fff][a-zA-Z_0-9\u3400-\u9fff]*$/;
const assignment = /^([a-zA-Z_\u3400-\u9fff][a-zA-Z_0-9\u3400-\u9fff]*)\s*([+*/%-]?)=\s*(.+)$/;
const tokens = /"(?:\\.|[^"\\])*"|'(?:\\.|[^'\\])*'|\/\/.*|\[[^\]]*\]|@?[a-zA-Z_\u3400-\u9fff][a-zA-Z_0-9\u3400-\u9fff]*|\s+|./g;

// An `@` inside a string, comment, or a literal variable/list name is data.
// Only an actual `@name(` call should activate function expansion. The old
// broad source.includes-style check made large serialized values enter this
// pass and let lowerSubscripts rewrite their contents.
function hasFunctionReference(text) {
    for (let i = 0; i < text.length;) {
        const ch = text[i];
        if (ch === '"' || ch === "'") {
            i++;
            while (i < text.length) {
                if (text[i] === '\\') i += 2;
                else if (text[i++] === ch) break;
            }
            continue;
        }
        if (ch === '/' && text[i + 1] === '/') break;
        if (ch === '@') {
            let j = i + 1;
            while (j < text.length && /[a-zA-Z_\u3400-\u9fff0-9]/.test(text[j])) j++;
            while (j < text.length && /\s/.test(text[j])) j++;
            if (j > i + 1 && text[j] === '(') return true;
            i = j;
            continue;
        }
        i++;
    }
    return false;
}

export function expandFunctions(source, mapping = [], onUpdate) {
    if (!/^\s*函数\s+/m.test(source) && !hasFunctionReference(source)) return source;
    const functions = new Map();
    const lines = source.split('\n');
    const output = [];
    let serial = 0;
    const fail = (line, message) => { throw Object.assign(new Error(message), {line:line + 1}); };
    // Normalize only the gap between a function reference and its argument list.
    // Strings and comments are single tokens and remain byte-for-byte intact.
    const tokenize = line => (line.match(tokens) || []).filter((t,j,all) =>
        !(all[j+1] === '(' && /^\s+$/.test(t) && all[j-1]?.startsWith('@')));
    const parts = line => tokenize(line).filter(t => !t.startsWith('//'));
    const expression = text => parts(lowerSubscripts(text));
    lines.forEach((line, i) => {
        if (!/^\s*函数\s+/.test(line)) return;
        const match = parts(line).join('').trim().match(/^函数\s+(\S+?)\s*\(([^()]*)\)\s*(?:=\s*(.+)|\{)$/);
        if (!match || !identifier.test(match[1])) fail(i, '函数格式：函数 平方(x) = x * x');
        const [,name,params,expr] = match;
        const names = params.trim() ? params.split(',').map(s=>s.trim()) : [];
        if (functions.has(name)) fail(i, '函数重复定义：' + name);
        if (names.some(p=>!identifier.test(p)) || new Set(names).size !== names.length) fail(i, '函数形参无效或重复');
        let body;
        let cursor = i;
        const localNames = new Set(names);
        if (!expr) {
            const take = () => {
                while (++cursor < lines.length) {
                    const text = parts(lines[cursor]).join('').trim();
                    lines[cursor] = '';
                    if (text) return text;
                }
                fail(i, '函数缺少结束括号：' + name);
            };
            // Keep a sequence and one shared suffix after each branch. A branch
            // may return, fall through, or update bindings declared by its parent.
            const block = scope => {
                const statements = [];
                let fallsThrough = true;
                let text = take();
                while (!text.startsWith('}')) {
                    if (!fallsThrough) fail(cursor, '返回后不能再写语句');
                    const line = cursor;
                    const binding = text.match(/^局部\s+(\S+?)\s*=\s*(.+)$/);
                    const write = text.match(assignment);
                    const result = text.match(/^返回\s+(.+)$/);
                    const branch = text.match(/^如果\s*\((.+)\)\s*\{$/);
                    if (binding) {
                        const [,key,value] = binding;
                        if (!identifier.test(key) || scope.has(key)) fail(line, '函数局部名称无效或重复：' + key);
                        statements.push({kind:'local', key, expr:expression(value), scope:new Set(scope.keys()), line});
                        scope.set(key, true);
                        localNames.add(key);
                    } else if (write) {
                        const [,key,operator,value] = write;
                        if (!scope.has(key)) fail(line, '函数只能给已声明且在作用域内的局部变量赋值：' + key);
                        if (!scope.get(key)) fail(line, '函数形参只读：' + key);
                        statements.push({kind:'assign', key, operator, expr:expression(value), scope:new Set(scope.keys()), line});
                        if (onUpdate) onUpdate(line, key + ' = ' + value);
                    } else if (result) {
                        statements.push({kind:'return', expr:expression(result[1]), scope:new Set(scope.keys()), line});
                        fallsThrough = false;
                    } else if (branch) {
                        const condition = expression(branch[1]);
                        const yes = block(new Map(scope));
                        let no = {statements:[], fallsThrough:true, returns:false};
                        if (/^}\s*否则\s*\{$/.test(yes.end)) {
                            no = block(new Map(scope));
                            if (no.end !== '}') fail(cursor, '否则分支缺少结束括号');
                        } else if (yes.end !== '}') fail(cursor, '如果分支缺少结束括号');
                        statements.push({kind:'if', condition, yes, no, scope:new Set(scope.keys()), line,
                            returns:yes.returns || no.returns, fallsThrough:yes.fallsThrough || no.fallsThrough});
                        fallsThrough = yes.fallsThrough || no.fallsThrough;
                    } else {
                        fail(line, '函数不支持此语句，只允许局部声明、局部赋值、如果和返回：' + text);
                    }
                    text = take();
                }
                return {statements, fallsThrough, end:text, line:cursor,
                    returns:statements.some(node => node.kind === 'return' || node.returns)};
            };
            body = block(new Map(names.map(key => [key, false])));
            if (body.end !== '}') fail(cursor, '函数结束括号无效：' + name);
            if (body.fallsThrough) fail(cursor, '函数存在未返回值的执行路径：' + name);
        } else body = {statements:[{kind:'return', expr:expression(expr), scope:new Set(names), line:i}], fallsThrough:false};
        const fn = {name, names, body, localNames, start:i, end:cursor};
        functions.set(name, fn);
        lines[i] = '';
    });
    const readCall = (items, index, line) => {
        const name = items[index].slice(1);
        const fn = functions.get(name);
        if (!fn) fail(line, '未定义函数：' + name);
        const args = [];
        let depth = 0;
        let start = index + 2;
        for (let j=start;j<items.length;j++) {
            const ch = items[j];
            if (!depth && (ch === ',' || ch === ')')) {
                const arg = items.slice(start,j);
                if (arg.join('').trim()) args.push(arg);
                else if (ch === ',' || args.length) fail(line,'函数缺少实参：' + name);
                if (ch === ')') {
                    if (args.length !== fn.names.length) fail(line,`函数参数数量错误：${name} 需要 ${fn.names.length} 个，收到 ${args.length} 个`);
                    return {name,fn,args,end:j};
                }
                start = j+1;
            } else if (ch === '(') depth++;
            else if (ch === ')') depth--;
        }
        fail(line,'函数缺少右括号：' + name);
    };
    // Validate definitions before inlining, including uncalled functions and nested arguments.
    const checked = new Set();
    const active = new Set();
    const check = fn => {
        if (checked.has(fn)) return;
        active.add(fn);
        const visit = block => {
            for (const node of block.statements) {
                const items = node.expr || node.condition;
                for (let j = 0; j < items.length; j++) {
                    if (!items[j].startsWith('@') || items[j+1] !== '(') continue;
                    const callee = readCall(items,j,node.line).fn;
                    if (active.has(callee)) fail(node.line,'表达式函数不能递归：' + [...active,callee].map(item => item.name).join(' → '));
                    check(callee);
                }
                if (node.kind === 'if') {
                    visit(node.yes);
                    visit(node.no);
                }
            }
        };
        visit(fn.body);
        active.delete(fn);
        checked.add(fn);
    };
    for (const fn of functions.values()) {
        const validate = block => {
            for (const node of block.statements) {
                const items = node.expr || node.condition;
                for (let j = 0; j < items.length; j++) {
                    const token = items[j];
                    const next = items.slice(j + 1).find(t => t.trim());
                    const previous = items.slice(0, j).reverse().find(t => t.trim());
                    if (next !== '(' && previous !== '$' && previous !== '.' &&
                        fn.localNames.has(token) && !node.scope.has(token)) {
                        fail(node.line, '函数局部变量尚未声明或不在作用域内：' + token);
                    }
                }
                if (node.kind === 'if') {
                    validate(node.yes);
                    validate(node.no);
                }
            }
        };
        validate(fn.body);
        check(fn);
    }
    let level = 0;
    let beforeBlock = 0;
    const refresh = new Map();
    lines.forEach((line, i) => {
        const emit = (s, line = i) => { output.push(s); mapping.push(line); };
        const assignments = [];
        const until = /^\s*重复直到\s*\(/.test(line);
        const structure = parts(line).filter(t => t === '{' || t === '}');
        if (structure[0] === '}' && refresh.has(level)) {
            for (const assignment of refresh.get(level)) emit(assignment);
            refresh.delete(level);
        }
        if (level === 2) beforeBlock = output.length;
        let conditionalDepth = 0;
        const statement = (s, line = i) => {
            emit(s, line);
            if (until) assignments.push(s);
        };
        const temporary = (value, line = i) => {
            let temp;
            do { temp = '__snapx_arg_' + (++serial); } while (source.includes(temp));
            if (level > 2 || until || conditionalDepth) {
                output.splice(beforeBlock, 0, '        局部 ' + temp + ' = ""');
                mapping.splice(beforeBlock++, 0, line);
                statement('        ' + temp + ' = ' + value, line);
            } else emit('        局部 ' + temp + ' = ' + value, line);
            return temp;
        };
        const expand = (items, env, line = i, inFunction = false) => {
            let result = '';
            for (let j=0;j<items.length;j++) {
                const t = items[j];
                if (t.startsWith('@') && items[j+1] === '(') {
                    const {fn,args,end} = readCall(items,j,line);
                    j = end;
                    const bindings = new Map();
                    args.forEach((arg,k) => {
                        const value = expand(arg, env, line, inFunction);
                        bindings.set(fn.names[k],temporary(value, line));
                    });
                    if (fn.body.statements.length === 1 && fn.body.statements[0].kind === 'return') {
                        result += '(' + expand(fn.body.statements[0].expr, bindings, fn.body.statements[0].line, true) + ')';
                        continue;
                    }
                    const dest = temporary('""');
                    // A flag is needed only for a partial return before a shared
                    // suffix. Guard that suffix once instead of copying it into
                    // every leaf of the preceding conditional tree.
                    const needsGuard = block => block.statements.some((node, index) => node.kind === 'if' &&
                        ((node.returns && node.fallsThrough && index < block.statements.length - 1) ||
                        needsGuard(node.yes) || needsGuard(node.no)));
                    const returned = needsGuard(fn.body) ? temporary('0') : null;
                    const lower = (block, scope, start = 0) => {
                        for (let k = start; k < block.statements.length; k++) {
                            const node = block.statements[k];
                            const evaluate = expr => expand(expr, scope, node.line, true);
                            if (node.kind === 'local') {
                                scope.set(node.key, temporary(evaluate(node.expr), node.line));
                            } else if (node.kind === 'assign') {
                                const value = evaluate(node.expr);
                                statement('        ' + scope.get(node.key) + ' = ' +
                                    (node.operator ? scope.get(node.key) + ' ' + node.operator + ' (' + value + ')' : value), node.line);
                            } else if (node.kind === 'return') {
                                statement('        ' + dest + ' = ' + evaluate(node.expr), node.line);
                                if (returned) statement('        ' + returned + ' = 1');
                            } else {
                                statement('        如果 (' + evaluate(node.condition) + ') {', node.line);
                                conditionalDepth++;
                                lower(node.yes, new Map(scope));
                                if (node.no.statements.length) {
                                    statement('        } 否则 {');
                                    lower(node.no, new Map(scope));
                                }
                                conditionalDepth--;
                                statement('        }');
                                if (node.returns && node.fallsThrough && k < block.statements.length - 1) {
                                    statement('        如果 (' + returned + ' = 0) {');
                                    conditionalDepth++;
                                    lower(block, scope, k + 1);
                                    conditionalDepth--;
                                    statement('        }');
                                    return;
                                }
                            }
                        }
                    };
                    lower(fn.body, bindings);
                    result += dest;
                } else {
                    const next = items.slice(j + 1).find(token => token.trim());
                    const previous = items.slice(0, j).reverse().find(token => token.trim());
                    if (next !== '(' && previous !== '$' && previous !== '.') {
                        if (env.has(t)) {
                            result += env.get(t);
                            continue;
                        }
                        // A function never captures locals from its caller. Bare
                        // free names keep their native target-variable meaning.
                        if (inFunction && identifier.test(t) && !['真','假','非','不','且','或','与'].includes(t)) {
                            result += '[' + t + ']';
                            continue;
                        }
                    }
                    result += t;
                }
            }
            return result;
        };
        const hasCall = hasFunctionReference(line);
        const normalized = hasCall ? line.match(/^\s*/)[0] + lowerSubscripts(lowerListAssignment(line.trimStart())) : line;
        emit(hasCall ? expand(tokenize(normalized),new Map()) : line);
        for (const brace of structure) level += brace === '{' ? 1 : -1;
        if (assignments.length) refresh.set(level, assignments);
    });
    return output.join('\n');
}

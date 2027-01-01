const id = /^[a-zA-Z_\u3400-\u9fff][a-zA-Z_0-9\u3400-\u9fff]*$/;
const token = /"(?:\\.|[^"\\])*"|'(?:\\.|[^'\\])*'|\/\/.*|[a-zA-Z_\u3400-\u9fff][a-zA-Z_0-9\u3400-\u9fff]*|./g;

// One flat native list per instance. Generate row procedures only where used.
export function expandRecords(source, onRecord, sourceLines) {
    if (!/^\s*(?:结构|记录(?:列表)?)\s+/m.test(source)) return source;
    const types = new Map();
    const records = new Map();
    const allocated = new Set();
    const fail = (i, message) => { throw Object.assign(new Error(message), {line:i+1}); };
    const lines = source.split('\n');
    const declarations = new Set();
    lines.forEach((line,i) => {
        if (!/^\s*结构\s+/.test(line)) return;
        const m = line.match(/^\s*结构\s+(\S+?)\s*\(([^()]*)\)\s*(?:\/\/.*)?$/);
        if (!m || !id.test(m[1])) fail(i,'结构格式：结构 航标(东, 北)');
        if (types.has(m[1])) fail(i,'结构名或字段无效、重复');
        const fields = [];
        const names = new Set();
        for (const declaration of m[2].split(',')) {
            const parts = declaration.split(':').map(s => s.trim());
            const [name, type] = parts;
            if (!id.test(name) || names.has(name) || parts.length > 2) fail(i,'结构名或字段无效、重复');
            names.add(name);
            if (parts.length === 1) {
                fields.push(name);
                continue;
            }
            const nested = types.get(type);
            if (!nested) fail(i,'请先声明字段 ' + name + ' 引用的结构：' + type);
            if (fields.length + nested.length > 200000) fail(i,'结构展开后超出原生列表容量');
            for (const key of nested) fields.push(name + '.' + key);
        }
        types.set(m[1],fields);
        lines[i]='';
    });
    lines.forEach((line,i) => {
        if (!/^\s*记录(?:列表)?\s+/.test(line)) return;
        const m = line.match(/^(\s*)记录(列表)?\s+([^\s:]+)\s*:\s*(\S+?)\s*=\s*(\[(?:"(?:\\.|[^"\\])*"|[^"\/])*\])\s*(?:\/\/.*)?$/);
        if (!m || !id.test(m[3])) fail(i,'记录格式：记录 起点: 航标 = [0, 0]');
        const [,indent,many,name,type,json] = m;
        const fields = types.get(type);
        if (!fields) fail(i,'未知结构：'+type);
        if (records.has(name)) fail(i,'重复记录：'+name);
        let data;
        try { data=JSON.parse(json); } catch (_) { fail(i,'记录初值必须是 JSON 数组'); }
        const rows = many ? data : [data];
        const flat = [];
        for (const row of rows) {
            if (!Array.isArray(row) || row.length!==fields.length || row.some(v=>typeof v!=='string' && !Number.isFinite(v))) {
                fail(i,'记录需要 '+fields.length+' 个数字或文本字段');
            }
            for (const value of row) flat.push(value);
        }
        let storage = '__snapx_record_'+name;
        while (source.includes(storage) || allocated.has(storage)) storage += '_';
        allocated.add(storage);
        records.set(name,{fields,many,storage});
        if (onRecord) onRecord({name, type, storage, fields, many, rows, line:i, json});
        declarations.add(i);
        lines[i] = indent+'列表: '+JSON.stringify(storage)+' = '+JSON.stringify(flat);
    });
    const helpers = new Map();
    const origins = new Map();
    let depth = 0;
    return lines.map((line,i) => {
        if (sourceLines) sourceLines.push(i);
        if (declarations.has(i)) return line;
        const items = line.match(token) || [];
        const action = line.match(/^(\s*)([a-zA-Z_\u3400-\u9fff][\w\u3400-\u9fff]*)\.(追加|删除|清空)\s*\(/);
        if (action) {
            if (depth < 2) fail(i, '记录操作只能放在脚本内');
            const [,indent,name,op] = action;
            const record = records.get(name);
            if (!record) return line; // 普通列表成员操作，交由列表编译器处理
            if (!record.many) fail(i, '需要记录列表：'+name);
            if (op === '清空') {
                const suffix = line.slice(action[0].length).match(/^\s*\)(\s*(?:\/\/.*)?)$/);
                if (!suffix) fail(i, name + '.清空 不接受参数');
                return indent + '清空列表(' + JSON.stringify(record.storage) + ')' + suffix[1];
            }
            const append = op === '追加';
            const width = record.fields.length;
            const args = [];
            let level = 1;
            let start = items.indexOf('(')+1;
            let end = start;
            for (;end<items.length;end++) {
                const part = items[end];
                if (part === '(' || part === '[') level++;
                if (part === ')' || part === ']') level--;
                if (!level || (level === 1 && part === ',')) {
                    args.push(lowerFields(items.slice(start,end),i).trim());
                    if (!level) break;
                    start = end+1;
                }
            }
            const tail = items.slice(end+1).join('');
            const count = append ? width : 1;
            if (items[end] !== ')' || !/^\s*(?:\/\/.*)?$/.test(tail) || args.length !== count || args.some(a=>!a)) {
                fail(i, `${name}.${op} 需要 ${count} 个参数`);
            }
            let proc = record.storage+'_'+op;
            while (source.includes(proc)) proc += '_';
            if (!helpers.has(proc)) {
                origins.set(proc, i);
                const list = JSON.stringify(record.storage);
                const params = Array.from({length:count},(_,n)=>'p'+n);
                const length = `列表长度(${list})`;
                const guard = append ? `${length} < ${200001-width}` :
                    `(形参("p0") > 0) 且 (形参("p0") * ${width} <= ${length})`;
                const body = record.fields.map((_,n)=>append ?
                    `            加入列表(形参("p${n}"), ${list})` :
                    `            删除列表项((形参("p0") - 1) * ${width} + 1, ${list})`);
                helpers.set(proc,[`    定义 ${proc}(${params.join(', ')}) [不刷新屏幕] {`,
                    `        如果 ((${length} % ${width} = 0) 且 (${guard})) {`,
                    ...body,'        }','    }'].join('\n'));
            }
            return `${indent}调用 ${proc}(${append ? args.join(', ') : `向下取整(${args[0]})`})${tail}`;
        }
        for (const item of items) {
            if (item === '{') depth++;
            if (item === '}') depth--;
        }
        if (!depth && helpers.size) {
            if (sourceLines) {
                sourceLines.pop();
                for (const [proc, body] of helpers) {
                    for (const part of body.split('\n')) sourceLines.push(origins.get(proc));
                }
                sourceLines.push(i);
            }
            const result = [...helpers.values(),line].join('\n');
            helpers.clear();
            return result;
        }
        return lowerFields(items, i);
    }).join('\n');

    function lowerFields(items, i) {
        let result = '';
        for (let j=0;j<items.length;j++) {
            const record = records.get(items[j]);
            if (!record || !['[','.'].includes(items[j+1])) { result+=items[j]; continue; }
            if (record.many && items[j+1] === '.' && items[j+2] === '记录数') {
                result += `向下取整(列表长度(${JSON.stringify(record.storage)}) / ${record.fields.length})`;
                j += 2;
                continue;
            }
            let index = '';
            if (items[j+1]==='[') {
                let depth = 1;
                const start = j + 2;
                j++;
                while (++j<items.length) {
                    if (items[j]==='[') depth++;
                    if (items[j]===']' && --depth===0) break;
                }
                index = lowerFields(items.slice(start, j), i);
                if (depth || !index.trim()) fail(i,'记录下标无效');
            }
            if (Boolean(record.many)!==Boolean(index) || items[j+1]!=='.') fail(i,'记录列表需要下标，单条记录直接访问字段');
            let field = items[j+2];
            while (items[j+3] === '.' && id.test(items[j+4] || '')) {
                field += '.' + items[j+4];
                j += 2;
            }
            const offset = record.fields.indexOf(field)+1;
            if (!offset) fail(i,'未知字段：'+field);
            // Scratch floors a numeric list index. Apply that to the row, not the flattened address.
            const address = index ? '(向下取整('+index+') - 1) * '+record.fields.length+' + '+offset : String(offset);
            result += record.storage+'['+address+']';
            j+=2;
        }
        return result;
    }
}

// A monitor edit changes a single cell, not the other live values in the VM.
export function patchRecordCell(source, storage, index, value, length, baseline = source, resolveConflict) {
    if (!Number.isInteger(index) || index < 0 || typeof value !== 'string') return source;
    let previous;
    if (baseline !== source) {
        expandRecords(baseline, record => {
            if (storage === record.storage) previous = record;
        });
        if (!previous) return source;
    }
    let result = source;
    let found = false;
    expandRecords(source, record => {
        // The allocator can reuse a storage name for a different declaration after reordering.
        if (previous ? previous.name !== record.name : storage !== record.storage) return;
        found = true;
        const width = record.fields.length;
        const row = record.rows[Math.floor(index / width)];
        if (!row || length !== record.rows.length * width) throw new Error('原生列表与记录长度不一致，无法回写该项');
        if (previous) {
            if (previous.type !== record.type || previous.many !== record.many || previous.rows.length !== record.rows.length ||
                previous.fields.length !== width || previous.fields.some((field,i) => field !== record.fields[i])) {
                throw new Error('记录结构已修改，请同步后再编辑列表');
            }
            const current = row[index % width];
            const original = previous.rows[Math.floor(index / width)][index % width];
            if (current !== original && current !== value) {
                const message = `第 ${Math.floor(index / width)+1} 条记录的“${record.fields[index % width]}”有两处修改。\n源码：${JSON.stringify(current)}\n列表：${JSON.stringify(value)}`;
                if (!resolveConflict) throw new Error(message);
                if (!resolveConflict(message)) {
                    result = null;
                    return;
                }
            }
        }
        // JSON.parse and the field checks above guarantee only strings and numbers.
        // Keep the original spelling of every other cell, including escapes and exponents.
        const cells = /"(?:\\.|[^"\\])*"|-?\d+(?:\.\d+)?(?:[eE][+-]?\d+)?/g;
        let cell;
        for (let i = 0; i <= index; i++) cell = cells.exec(record.json);
        const edited = record.json.slice(0, cell.index) + JSON.stringify(value) + record.json.slice(cells.lastIndex);
        const lines = source.split('\n');
        lines[record.line] = lines[record.line].replace(record.json, () => edited);
        result = lines.join('\n');
    });
    if (previous && !found) throw new Error('记录已删除或改名，请同步后再编辑列表');
    return result;
}

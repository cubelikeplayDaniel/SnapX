/**
 * SnapX 正规前端：Lexer + Recursive-Descent Parser + Scope/Semantic Checker
 * 单一真相源，同时服务：
 * - SnapXDiagnostics（网页端与桌面端静态诊断）
 * - desktop-validation.js（桌面端增强校验，接入 VM 全局符号）
 * - SnapXAstBridge（编译前拒绝非法语法/表达式/菜单枚举/未声明变量，绝不把 `1 == 2` 编成 `set "1" = "= 2"`）
 *
 * 设计原则：
 * 1. 严格区分 Token 类型（字符串、数字、前导点枚举、方括号符号、标识符、双字符运算符等）
 * 2. 完整表达式递归下降解析（支持优先级：`||/或` -> `&&/且/与` -> `!/非` -> `==/!=/</>/<=/>=` -> `+/-` -> `* / %` -> 一元 `+/-` -> 后缀 `[]`/`.` -> 原子/调用）
 * 3. 严格语义检查：顶层目标、作用域内外、参数个数与类型、封闭/混合枚举、声明去重、未声明变量/列表、已知命令/过程调用、不可达语句
 * 4. 兼容所有既有 SnapX 合法历史写法（含 Mandelbrot / GOI / 全部 31 个 snapx-*.test.js），但不放过明显胡言乱语
 */

import {resolveMenuValue, listCanonicalMenuLabels} from './snapx-menus.js';

// 内建命令（语句）与合法参数个数（null 表示允许变参或由桥接器特判）
export const COMMAND_ARITY = new Map([
    ['移动', [1]], ['右转', [1]], ['左转', [1]], ['转动', [1]],
    ['移到', [1, 2]], ['滑行到', [2, 3]], ['滑行', [2, 3]],
    ['面向角色', [1]], ['面向方向', [1]], ['面向', [1]],
    ['改变x', [1]], ['设置x', [1]], ['改变y', [1]], ['设置y', [1]],
    ['将x坐标增加', [1]], ['将x坐标设为', [1]], ['将y坐标增加', [1]], ['将y坐标设为', [1]],
    ['碰到边缘就反弹', [0]], ['设置旋转方式', [1]],
    ['说', [1, 2]], ['思考', [1, 2]],
    ['换成造型', [1]], ['切换造型', [1]], ['下一个造型', [0]],
    ['换成背景', [1]], ['切换背景', [1]], ['下一个背景', [0]], ['换成背景并等待', [1]],
    ['显示', [0]], ['隐藏', [0]],
    ['设置大小', [1]], ['改变大小', [1]],
    ['设置特效', [2]], ['改变特效', [2]], ['清除图形特效', [0]],
    ['移到最', [1]], ['移到最前', [0]], ['移到最后', [0]],
    ['图层前移', [1]], ['图层后移', [1]], ['移动图层', [2]], ['移到第', [1]],
    ['播放声音', [1]], ['播放声音等待播完', [1]], ['播放声音并等待', [1]], ['停止所有声音', [0]],
    ['设置音量', [1]], ['改变音量', [1]], ['设置音效', [2]], ['改变音效', [2]], ['清除音效', [0]],
    ['等待', [1]], ['等待帧', [0, 1]], ['停止', [0, 1]],
    ['克隆', [1]], ['创建克隆', [0, 1]], ['克隆自己', [0]],
    ['删除此克隆体', [0]], ['删除克隆', [0]],
    ['增加计数器', [0]], ['清空计数器', [0]],
    ['询问并等待', [1]], ['询问', [1]], ['重置计时器', [0]],
    ['设置拖动模式', [1]],
    ['全部擦除', [0]], ['清空画笔', [0]], ['清空', [0]],
    ['落笔', [0]], ['抬笔', [0]], ['图章', [0]], ['盖章', [0]],
    ['设置画笔颜色', [1]], ['设置画笔参数', [2]], ['改变画笔参数', [2]],
    ['改变画笔透明度', [1]], ['设置画笔粗细', [1]], ['改变画笔粗细', [1]],
    ['设置画笔色调', [1]], ['改变画笔色调', [1]], ['设置画笔亮度', [1]], ['改变画笔亮度', [1]],
    ['广播', [1]], ['广播并等待', [1]],
    ['设置变量', [2]], ['改变变量', [2]], ['显示变量', [1]], ['隐藏变量', [1]],
    ['加入列表', [2]], ['列表添加', [2]], ['删除列表项', [2]], ['从列表删除', [2]],
    ['清空列表', [1]], ['插入列表项', [3]], ['替换列表项', [3]],
    ['显示列表', [1]], ['隐藏列表', [1]]
]);

// 内建 Reporter（返回值函数/常量）及参数个数
export const REPORTER_ARITY = new Map([
    ['字符数', [1]], ['字符', [2]], ['连接', [2]], ['包含', [2]],
    ['绝对值', [1]], ['平方根', [1]], ['向下取整', [1]], ['向上取整', [1]], ['四舍五入', [1]],
    ['sin', [1]], ['cos', [1]], ['tan', [1]], ['asin', [1]], ['acos', [1]], ['atan', [1]],
    ['ln', [1]], ['log', [1]], ['e^', [1]], ['10^', [1]], ['sqrt', [1]], ['abs', [1]], ['floor', [1]], ['ceiling', [1]],
    ['随机数', [2]], ['数字', [1]], ['普通数字', [1]], ['文本框', [1]], ['空槽', [0]],
    ['列表项', [2]], ['列表长度', [1]], ['列表包含', [2]], ['查找列表编号', [2]], ['列表内容', [1]],
    ['碰到', [1]], ['碰到颜色', [1]], ['颜色碰到颜色', [2]], ['到', [1]],
    ['回答', [0]], ['按下键', [1]], ['按键按下', [1]], ['鼠标按下', [0]],
    ['鼠标x坐标', [0]], ['鼠标y坐标', [0]], ['响度', [0]], ['计时器', [0]],
    ['属性', [2]], ['读取属性', [2]], ['当前时间', [1]], ['2000年以来的天数', [0]], ['用户名', [0]],
    ['x坐标', [0]], ['y坐标', [0]], ['方向', [0]], ['造型', [1]], ['背景', [1]],
    ['大小', [0]], ['音量', [0]], ['计数器', [0]],
    ['形参', [1]], ['布尔形参', [1]],
    // 兼容逻辑函数调用写法
    ['非', [1]], ['且', [2]], ['与', [2]], ['或', [2]]
]);

// 允许不带括号直接写一行的零参命令（兼容旧语法与部分测试）
export const BARE_ZERO_ARG_COMMANDS = new Set([
    '显示', '隐藏', '清空', '全部擦除', '清空画笔', '停止全部',
    '删除此克隆体', '删除克隆', '图章', '盖章', '落笔', '抬笔',
    '碰到边缘就反弹', '停止所有声音', '下一个造型', '下一个背景',
    '清除图形特效', '清除音效', '重置计时器', '克隆自己',
    '增加计数器', '清空计数器', '移到最前', '移到最后'
]);

// 允许写在表达式里的无括号零参 Reporter
export const BARE_REPORTERS = new Set([
    'x坐标', 'y坐标', '方向', '大小', '音量', '鼠标x坐标', '鼠标y坐标',
    '鼠标按下', '计时器', '响度', '回答', '用户名', '2000年以来的天数',
    '造型编号', '造型名称', '背景编号', '背景名称', '计数器',
    '真', '假', 'true', 'false', 'Infinity', 'NaN'
]);

// 列表成员方法 -> [是否仅语句/是否可作表达式, 参数个数]
export const LIST_MEMBER_ARITY = new Map([
    ['追加', {stmt: true, expr: false, arity: [1]}],
    ['插入', {stmt: true, expr: false, arity: [2]}],
    ['删除', {stmt: true, expr: false, arity: [1]}],
    ['清空', {stmt: true, expr: false, arity: [0]}],
    ['包含', {stmt: false, expr: true, arity: [1]}],
    ['查找', {stmt: false, expr: true, arity: [1]}],
    ['长度', {stmt: false, expr: true, arity: null}], // 属性
    ['内容', {stmt: false, expr: true, arity: null}]  // 属性
]);

// 允许的封闭枚举菜单映射
const CLOSED_MENU_RULES = new Map([
    ['设置特效', {arg: 0, menu: 'graphicEffect', label: '图形特效'}],
    ['改变特效', {arg: 0, menu: 'graphicEffect', label: '图形特效'}],
    ['停止', {arg: 0, menu: 'stopOption', label: '停止选项'}],
    ['设置旋转方式', {arg: 0, menu: 'rotationStyle', label: '旋转方式'}],
    ['设置拖动模式', {arg: 0, menu: 'dragMode', label: '拖动模式'}],
    ['设置音效', {arg: 0, menu: 'soundEffect', label: '声音特效'}],
    ['改变音效', {arg: 0, menu: 'soundEffect', label: '声音特效'}],
    ['设置画笔参数', {arg: 0, menu: 'penParam', label: '画笔参数'}],
    ['改变画笔参数', {arg: 0, menu: 'penParam', label: '画笔参数'}],
    ['当前时间', {arg: 0, menu: 'currentTime', label: '当前时间项'}],
    ['造型', {arg: 0, menu: 'costumeInfo', label: '造型信息'}],
    ['背景', {arg: 0, menu: 'costumeInfo', label: '背景信息'}]
]);

// 混合菜单（支持 .枚举 或 字符串/变量；若传 .枚举 或非法字面量则严检）
const MIXED_MENU_RULES = new Map([
    ['克隆', {arg: 0, menu: 'cloneTarget', label: '克隆目标'}],
    ['移到', {arg: 0, menu: 'gotoTarget', label: '移动目标', onlyWhenSingleArg: true}],
    ['碰到', {arg: 0, menu: 'touchingTarget', label: '碰撞目标'}],
    ['按下键', {arg: 0, menu: 'keyOption', label: '按键'}],
    ['按键按下', {arg: 0, menu: 'keyOption', label: '按键'}]
]);

const KEYWORDS = new Set([
    '舞台', '角色', '当', '定义', '函数', '返回', '如果', '否则', '重复', '重复直到',
    '等待直到', '循环', '从', '到', '步长', '备用', '未知', '结构', '记录', '记录列表',
    '变量', '列表', '常量', '可见', '隐藏', '私有', '不刷新', '设', '且', '与', '或', '非',
    '真', '假', '无限', '次', '从'
]);

const VALID_SINGLE_KEYS = new Set([
    'any', 'space', 'enter', 'up arrow', 'down arrow', 'left arrow', 'right arrow',
    'backspace', 'delete', 'shift', 'control', 'alt', 'escape', 'tab', 'caps lock',
    'home', 'end', 'page up', 'page down', 'insert',
    'f1', 'f2', 'f3', 'f4', 'f5', 'f6', 'f7', 'f8', 'f9', 'f10', 'f11', 'f12',
    '空格', '任意', '任意键', '回车', '上移键', '下移键', '左移键', '右移键', '上箭头', '下箭头', '左箭头', '右箭头'
]);

// ============================================================
// 1. Lexer（词法分析器，保留精确 1-based column 与 length）
// ============================================================
export function tokenizeLine(rawLine, lineNum = 1) {
    const tokens = [];
    const errors = [];
    const s = String(rawLine || '');
    const n = s.length;
    let i = 0;

    while (i < n) {
        const ch = s[i];
        // 空白
        if (ch === ' ' || ch === '\t' || ch === '\r') { i++; continue; }
        // 注释
        if (ch === '#') break;
        if (ch === '/' && s[i + 1] === '/') {
            // 原生过程名允许以 // 开头（定义 //foo() 或 调用 //foo()）
            const before = s.slice(0, i).trim();
            if (before === '定义' || before === '调用' || before.endsWith(' 定义')) {
                const start = i;
                while (i < n && !/[\s({]/.test(s[i])) i++;
                tokens.push({type: 'ident', value: s.slice(start, i), col: start + 1, len: i - start});
                continue;
            }
            break;
        }
        if (ch === '/' && s[i + 1] === '*') {
            const close = s.indexOf('*/', i + 2);
            if (close === -1) break;
            i = close + 2;
            continue;
        }

        // 字符串
        if (ch === '"' || ch === "'" || ch === '“') {
            const endChar = ch === '“' ? '”' : ch;
            const start = i;
            i++;
            let closed = false;
            while (i < n) {
                const c = s[i];
                if (c === '\\' && i + 1 < n) { i += 2; continue; }
                if (c === endChar) { i++; closed = true; break; }
                i++;
            }
            if (!closed) {
                errors.push({
                    line: lineNum, column: start + 1, length: Math.max(1, i - start),
                    severity: 'error', code: 'E004_UNCLOSED_STRING',
                    message: '字符串引号未闭合', can_convert_to_sb3: false
                });
            }
            const raw = s.slice(start, i);
            let value = raw.slice(1, closed ? -1 : undefined);
            if (ch === '"' && closed) {
                try { value = JSON.parse(raw); } catch { /* keep raw slice */ }
            }
            tokens.push({type: 'string', value, raw, quote: ch, col: start + 1, len: i - start});
            continue;
        }

        // 颜色字面量 #rrggbb / #rgb
        if (ch === '#' && /^[0-9a-fA-F]{3,6}\b/.test(s.slice(i + 1))) {
            const m = s.slice(i).match(/^#[0-9a-fA-F]{3,6}/);
            tokens.push({type: 'color', value: m[0], col: i + 1, len: m[0].length});
            i += m[0].length;
            continue;
        }

        // 方括号：严格区分独立数据符号 `[name]` 与列表下标 `L[expr]`
        if (ch === '[') {
            const prev = tokens.at(-1);
            const isSubscript = Boolean(prev && ((prev.type === 'ident' && !KEYWORDS.has(prev.value)) || prev.type === 'bracketSymbol' || prev.value === ')' || prev.value === ']'));
            if (!isSubscript) {
                const start = i;
                let j = i + 1;
                let found = false;
                while (j < n) {
                    if (s[j] === ']') { found = true; break; }
                    if (s[j] === '\\' && j + 1 < n) { j += 2; continue; }
                    j++;
                }
                if (found) {
                    const inner = s.slice(start + 1, j);
                    tokens.push({type: 'bracketSymbol', value: inner.trim(), raw: s.slice(start, j + 1), col: start + 1, len: j + 1 - start});
                    i = j + 1;
                    continue;
                }
            }
            tokens.push({type: 'punct', value: '[', col: i + 1, len: 1});
            i++;
            continue;
        }

        // Scratch 内建数字开头标识符：2000年以来的天数
        if (s.startsWith('2000年以来的天数', i)) {
            tokens.push({type: 'ident', value: '2000年以来的天数', col: i + 1, len: 10});
            i += 10;
            continue;
        }
        // 数字（含科学计数法 1e-5、0x...）
        if (/\d/.test(ch) || (ch === '.' && /\d/.test(s[i + 1] || ''))) {
            const m = s.slice(i).match(/^(?:0x[0-9a-fA-F]+|0b[01]+|0o[0-7]+|\d+(?:\.\d+)?(?:[eE][+-]?\d+)?|\.\d+(?:[eE][+-]?\d+)?)/);
            if (m) {
                if (m[0] === '10' && /^\s*\^/.test(s.slice(i + 2))) {
                    const tail = s.slice(i + 2).match(/^\s*\^/)[0];
                    tokens.push({type: 'ident', value: '10^', col: i + 1, len: 2 + tail.length});
                    i += 2 + tail.length;
                    continue;
                }
                tokens.push({type: 'number', value: m[0], col: i + 1, len: m[0].length});
                i += m[0].length;
                continue;
            }
        }

        // 前导点枚举 `.虚像` / 成员点 `.追加`
        if (ch === '.') {
            const prev = tokens.at(-1);
            const isMemberDot = Boolean(prev && (prev.type === 'ident' || prev.type === 'bracketSymbol' || prev.value === ')' || prev.value === ']'));
            const m = s.slice(i + 1).match(/^[a-zA-Z_\u3400-\u9fff][a-zA-Z0-9_\u3400-\u9fff]*/);
            if (m && !isMemberDot) {
                tokens.push({type: 'enum', value: '.' + m[0], name: m[0], col: i + 1, len: 1 + m[0].length});
                i += 1 + m[0].length;
                continue;
            }
            tokens.push({type: 'punct', value: '.', col: i + 1, len: 1});
            i++;
            continue;
        }

        // 多字符运算符
        const three = s.slice(i, i + 3);
        if (three === '===' || three === '!==') {
            tokens.push({type: 'op', value: three, col: i + 1, len: 3});
            i += 3;
            continue;
        }
        const two = s.slice(i, i + 2);
        if (['==', '!=', '<=', '>=', '+=', '-=', '*=', '/=', '%=', '&&', '||', '++', '--', '->'].includes(two)) {
            tokens.push({type: 'op', value: two, col: i + 1, len: 2});
            i += 2;
            continue;
        }

        // 单字符运算符与标点
        if ('=<>+-*/%!&|'.includes(ch)) {
            tokens.push({type: 'op', value: ch, col: i + 1, len: 1});
            i++;
            continue;
        }
        if ('{}()[],:;@'.includes(ch)) {
            tokens.push({type: 'punct', value: ch, col: i + 1, len: 1});
            i++;
            continue;
        }

        // 全角非法标点（代码位置）
        if ('（），。；：？！【】“”‘’'.includes(ch)) {
            errors.push({
                line: lineNum, column: i + 1, length: 1,
                severity: 'error', code: 'E_FULLWIDTH',
                message: `请使用半角标点符号（检测到「${ch}」），字符串内的中文标点无需修改`,
                can_convert_to_sb3: false
            });
            i++;
            continue;
        }

        // 标识符（支持中文、字母、数字、_、☁，以及 Scratch 常见特殊字符结尾如 `?`）
        if (/[a-zA-Z_\u3400-\u9fff☁]/.test(ch)) {
            const start = i;
            i++;
            while (i < n && /[a-zA-Z0-9_\u3400-\u9fff☁]/.test(s[i])) i++;
            // Scratch 布尔变量/形参名可能以 ? 结尾
            if (s[i] === '?' && (s[i + 1] === undefined || /[\s),=<>+\-*/%&|{]/.test(s[i + 1]))) i++;
            // 特殊函数 `e^` / `10^`
            const word = s.slice(start, i);
            if ((word === 'e' || word === '10') && /^\s*\^/.test(s.slice(i))) {
                const m = s.slice(i).match(/^\s*\^/)[0];
                tokens.push({type: 'ident', value: word + '^', col: start + 1, len: i - start + m.length});
                i += m.length;
                continue;
            }
            tokens.push({type: 'ident', value: word, col: start + 1, len: i - start});
            continue;
        }

        // 其它未知非法字符（如 $ ^ ~ \ `）
        if (ch === '$') {
            const m = s.slice(i + 1).match(/^[a-zA-Z_\u3400-\u9fff][a-zA-Z0-9_\u3400-\u9fff]*/);
            if (m) {
                tokens.push({type: 'constRef', value: m[0], col: i + 1, len: 1 + m[0].length});
                i += 1 + m[0].length;
                continue;
            }
        }
        errors.push({
            line: lineNum, column: i + 1, length: 1,
            severity: 'error', code: 'E_UNEXPECTED_CHAR',
            message: `无法识别的字符「${ch}」`, can_convert_to_sb3: false
        });
        i++;
    }

    return {tokens, errors};
}

// ============================================================
// 2. Recursive-Descent Expression Parser（真实语法树/严格校验）
// ============================================================
export function parseExpressionTokens(tokens, start = 0, {line = 1, allowEmpty = false, params = null} = {}) {
    let pos = start;
    const errors = [];
    const calls = []; // 收集表达式里的所有函数调用节点 {name, args, tok}
    const members = []; // 收集成员访问 {owner, member, args|null, tok}
    const idents = []; // 收集独立标识符 {name, tok}

    const peek = () => tokens[pos];
    const eat = () => tokens[pos++];
    const err = (tok, code, message) => {
        const col = tok?.col ?? (tokens.at(-1) ? tokens.at(-1).col + tokens.at(-1).len : 1);
        const len = tok?.len ?? 1;
        errors.push({line, column: col, length: len, severity: 'error', code, message, can_convert_to_sb3: false});
    };

    function parseOr() {
        let left = parseAnd();
        while (peek() && ((peek().type === 'op' && peek().value === '||') || (peek().type === 'ident' && peek().value === '或'))) {
            const op = eat();
            const right = parseAnd();
            left = {kind: 'binary', op: op.value, left, right, tok: op};
        }
        return left;
    }

    function parseAnd() {
        let left = parseNot();
        while (peek() && ((peek().type === 'op' && peek().value === '&&') || (peek().type === 'ident' && (peek().value === '且' || peek().value === '与')))) {
            const op = eat();
            const right = parseNot();
            left = {kind: 'binary', op: op.value, left, right, tok: op};
        }
        return left;
    }

    function parseNot() {
        const t = peek();
        if (t && ((t.type === 'op' && t.value === '!') || (t.type === 'ident' && t.value === '非'))) {
            eat();
            // 兼容 `非(expr)` 与 `!expr`
            const operand = parseNot();
            return {kind: 'unary', op: t.value, operand, tok: t};
        }
        return parseCompare();
    }

    function parseCompare() {
        let left = parseAdd();
        while (peek() && peek().type === 'op' && ['==', '!=', '=', '<', '>', '<=', '>=', '===', '!=='].includes(peek().value)) {
            const op = eat();
            if (op.value === '===' || op.value === '!==') {
                err(op, 'E021_STRICT_EQ', `Scratch 不支持严格比较 '${op.value}'，请改用 '==' 或 '!='`);
            }
            const right = parseAdd();
            left = {kind: 'binary', op: op.value, left, right, tok: op};
        }
        return left;
    }

    function parseAdd() {
        let left = parseMul();
        while (peek() && peek().type === 'op' && (peek().value === '+' || peek().value === '-')) {
            const op = eat();
            const right = parseMul();
            left = {kind: 'binary', op: op.value, left, right, tok: op};
        }
        return left;
    }

    function parseMul() {
        let left = parseUnary();
        while (peek() && peek().type === 'op' && (peek().value === '*' || peek().value === '/' || peek().value === '%')) {
            const op = eat();
            const right = parseUnary();
            left = {kind: 'binary', op: op.value, left, right, tok: op};
        }
        return left;
    }

    function parseUnary() {
        const t = peek();
        if (t && t.type === 'op' && (t.value === '+' || t.value === '-')) {
            eat();
            const operand = parseUnary();
            return {kind: 'unary', op: t.value, operand, tok: t};
        }
        return parsePostfix();
    }

    function parseArgList(openTok) {
        const args = [];
        if ((peek()?.type === 'punct' && peek().value === ')')) { eat(); return args; }
        while (pos < tokens.length) {
            if (peek()?.type === 'punct' && peek().value === ',') {
                args.push({kind: 'empty', tok: peek()});
                eat();
                continue;
            }
            const arg = parseOr();
            args.push(arg);
            if ((peek()?.type === 'punct' && peek().value === ',')) {
                eat();
                if ((peek()?.type === 'punct' && peek().value === ')')) {
                    args.push({kind: 'empty', tok: peek()});
                    eat();
                    break;
                }
                continue;
            }
            if ((peek()?.type === 'punct' && peek().value === ')')) { eat(); return args; }
            err(peek() || openTok, 'E_EXPR_SYNTAX', peek() ? `参数之间缺少逗号或右括号，意外遇到「${peek().value}」` : '缺少右括号 )');
            // 尽量同步到 ) 或结尾
            while (pos < tokens.length && !(peek().type === 'punct' && (peek().value === ')' || peek().value === ','))) pos++;
            if ((peek()?.type === 'punct' && peek().value === ',')) { eat(); continue; }
            if ((peek()?.type === 'punct' && peek().value === ')')) { eat(); return args; }
            break;
        }
        return args;
    }

    function parsePostfix() {
        let node = parsePrimary();
        while (peek()) {
            if (peek().type === 'punct' && peek().value === '[') {
                const open = eat();
                const index = parseOr();
                if (peek()?.type === 'punct' && peek().value === ']') eat();
                else err(open, 'E005_UNMATCHED_BRACKET', '缺少右方括号 ]');
                node = {kind: 'index', target: node, index, tok: open};
            } else if (peek().type === 'punct' && peek().value === '.') {
                const dot = eat();
                const prop = peek();
                if (!prop || prop.type !== 'ident') {
                    err(prop || dot, 'E_EXPR_SYNTAX', '点号后缺少成员或属性名称');
                    break;
                }
                eat();
                let args = null;
                if ((peek()?.type === 'punct' && peek().value === '(')) {
                    const open = eat();
                    args = parseArgList(open);
                }
                const m = {kind: 'member', owner: node, member: prop.value, args, tok: prop};
                members.push(m);
                node = m;
            } else {
                break;
            }
        }
        return node;
    }

    function parsePrimary() {
        const t = peek();
        if (!t) {
            err(null, 'E_EXPRESSION', '缺少表达式');
            return {kind: 'error'};
        }
        if (t.type === 'number' || t.type === 'string' || t.type === 'color' || t.type === 'enum' || t.type === 'constRef') {
            eat();
            return {kind: t.type, value: t.value, raw: t.raw ?? t.value, tok: t};
        }
        if (t.type === 'bracketSymbol') {
            eat();
            idents.push({name: t.value, tok: t, bracketed: true});
            return {kind: 'bracketSymbol', value: t.value, tok: t};
        }
        if (t.type === 'punct' && t.value === '@') {
            eat();
            const fn = peek();
            if (!fn || fn.type !== 'ident') {
                err(fn || t, 'E_EXPR_SYNTAX', '@ 后缺少函数名称');
                return {kind: 'error'};
            }
            eat();
            let args = [];
            if ((peek()?.type === 'punct' && peek().value === '(')) args = parseArgList(eat());
            const call = {kind: 'funcCall', name: fn.value, args, tok: fn};
            calls.push(call);
            return call;
        }
        if (t.type === 'punct' && t.value === '(') {
            const open = eat();
            const inner = parseOr();
            if ((peek()?.type === 'punct' && peek().value === ')')) eat();
            else err(open, 'E005_UNMATCHED_PAREN', '缺少右圆括号 )');
            return inner;
        }
        if (t.type === 'ident') {
            // TurboWarp built-in multi-word reporters: `is compiled?`, `is TurboWarp?`
            if (t.value === 'is' && (peek() === t) && (tokens[pos + 1]?.value === 'compiled?' || tokens[pos + 1]?.value === 'TurboWarp?')) {
                const second = tokens[pos + 1];
                pos += 2;
                const nm = `is ${second.value}`;
                idents.push({name: nm, tok: t});
                return {kind: 'ident', name: nm, tok: t};
            }
            if (params && params.size > 0 && tokens[pos + 1]?.type === 'ident') {
                let bestLen = 0, bestName = null;
                for (let k = 2; k <= 5 && pos + k <= tokens.length; k++) {
                    const slice = tokens.slice(pos, pos + k);
                    if (!slice.every(x => x.type === 'ident')) break;
                    const candidate = slice.map(x => x.value).join(' ');
                    if (params.has(candidate)) { bestLen = k; bestName = candidate; }
                }
                if (bestLen > 0) {
                    pos += bestLen;
                    idents.push({name: bestName, tok: t});
                    return {kind: 'ident', name: bestName, tok: t};
                }
            }
            eat();
            // 特殊带空格函数：`10^`
            if (t.value === '10' && peek()?.value === '^') {
                eat();
            }
            // 函数/Reporter 调用
            if ((peek()?.type === 'punct' && peek().value === '(')) {
                const open = eat();
                const args = parseArgList(open);
                if (t.value === '到' && peek()?.value === '的距离') eat();
                const call = {kind: 'call', name: t.value, args, tok: t};
                calls.push(call);
                return call;
            }
            idents.push({name: t.value, tok: t});
            return {kind: 'ident', name: t.value, tok: t};
        }
        // `++` / `--` 或其他误出现的运算符
        err(t, 'E_EXPRESSION', `表达式中意外出现「${t.value ?? t.raw ?? t.type}」`);
        eat();
        return {kind: 'error', tok: t};
    }

    if (pos >= tokens.length) {
        if (!allowEmpty) err(null, 'E_EXPRESSION', '缺少表达式');
        return {ast: null, nextPos: pos, errors, calls, members, idents};
    }

    const ast = parseOr();
    return {ast, nextPos: pos, errors, calls, members, idents};
}

// ============================================================
// 3. 语义校验工具（供 Desktop & Web & Compiler 共同调用）
// ============================================================
function argToRawToken(arg) {
    if (!arg) return '';
    if (arg.kind === 'enum') return arg.value;
    if (arg.kind === 'string') return arg.raw ?? JSON.stringify(arg.value);
    if (arg.kind === 'number') return String(arg.value);
    if (arg.kind === 'ident') return arg.name;
    if (arg.kind === 'bracketSymbol') return `[${arg.value}]`;
    return '';
}

export function validateCallArgs(name, args, tok, line, ctx) {
    const out = [];
    const {
        sprites = new Set(),
        lists = new Set(),
        vars = new Set(),
        procs = new Set(),
        allowUnknownTarget = false
    } = ctx || {};
    const push = (code, message, severity = 'error', targetTok = tok) => {
        out.push({
            line, column: targetTok?.col || 1, length: targetTok?.len || Math.max(1, name.length),
            severity, code, message, can_convert_to_sb3: false
        });
    };

    // 封闭枚举严检
    const closedRule = CLOSED_MENU_RULES.get(name);
    if (closedRule && args[closedRule.arg]) {
        const a = args[closedRule.arg];
        if (a.kind === 'enum' || a.kind === 'string' || a.kind === 'number') {
            const raw = argToRawToken(a);
            const r = resolveMenuValue(closedRule.menu, raw, {strictClosed: true});
            if (!r.recognized) {
                push('E024_INVALID_ENUM', `未知${closedRule.label} '${raw}'，可选：${listCanonicalMenuLabels(closedRule.menu).join('、')}`, 'error', a.tok);
            }
        }
    }

    // 混合枚举（克隆/移到/碰到/按下键）
    const mixedRule = MIXED_MENU_RULES.get(name);
    if (mixedRule && (!mixedRule.onlyWhenSingleArg || args.length === 1) && args[mixedRule.arg]) {
        const a = args[mixedRule.arg];
        if (a.kind === 'enum') {
            const r = resolveMenuValue(mixedRule.menu, a.value);
            if (!r.recognized) {
                push('E024_INVALID_ENUM', `未知${mixedRule.label}枚举 '${a.value}'，可选：${listCanonicalMenuLabels(mixedRule.menu).join('、')}`, 'error', a.tok);
            }
        } else if (mixedRule.menu === 'keyOption' && a.kind === 'string') {
            const val = String(a.value || '');
            if (Array.from(val).length !== 1 && !VALID_SINGLE_KEYS.has(val.toLowerCase())) {
                push('E_KEY', `无法识别按键「${val}」，特殊键请用 ${listCanonicalMenuLabels('keyOption').join('、')} 或单字符如 "a"`, 'error', a.tok);
            }
        } else if (mixedRule.menu === 'cloneTarget') {
            if (a.kind === 'number') {
                push('E024_INVALID_ENUM', `克隆() 不能传数字 '${a.value}'，请用 .自己 或角色名字符串`, 'error', a.tok);
            } else if (a.kind === 'string' && !allowUnknownTarget) {
                const v = String(a.value || '');
                if (v === '自己' || v === '自身') {
                    push('E024_INVALID_ENUM', `克隆自己请写规范枚举 克隆(.自己)（不要写引号 "${v}"）`, 'error', a.tok);
                } else if (v !== '_myself_' && sprites.size > 0 && !sprites.has(v)) {
                    push('E_UNKNOWN_SPRITE', `找不到角色「${v}」，克隆目标请写 .自己 或已存在的角色名`, 'error', a.tok);
                }
            }
        } else if (mixedRule.menu === 'touchingTarget' && a.kind === 'string' && !allowUnknownTarget) {
            const v = String(a.value || '');
            if (v !== '_mouse_' && v !== '_edge_' && v !== '边缘' && v !== '舞台边缘' && v !== '鼠标指针' && sprites.size > 0 && !sprites.has(v)) {
                push('E_UNKNOWN_SPRITE', `找不到角色「${v}」，碰到目标请写 .舞台边缘、.鼠标指针 或已存在的角色名`, 'error', a.tok);
            }
        }
    }

    // `移动("你好啊")` 等显式数字槽拒绝明显非数字字符串字面量
    const numericArgIndex = new Map([
        ['移动', [0]], ['右转', [0]], ['左转', [0]], ['等待', [0]],
        ['改变x', [0]], ['设置x', [0]], ['改变y', [0]], ['设置y', [0]],
        ['设置大小', [0]], ['改变大小', [0]], ['设置音量', [0]], ['改变音量', [0]],
        ['设置画笔粗细', [0]], ['改变画笔粗细', [0]], ['图层前移', [0]], ['图层后移', [0]],
        ['面向方向', [0]]
    ]);
    const idxList = numericArgIndex.get(name);
    if (idxList) {
        for (const idx of idxList) {
            const a = args[idx];
            if (a && a.kind === 'string') {
                const s = String(a.value);
                if (s !== '' && !Number.isFinite(Number(s))) {
                    push('E_TYPE_MISMATCH', `${name}() 的第 ${idx + 1} 个参数需要数字，不能传文本 "${s}"`, 'error', a.tok);
                }
            }
        }
    }

    // 未声明列表成员调用 / 表达式
    if (name === '加入列表' || name === '列表长度' || name === '清空列表') {
        void lists;
    }
    void vars;
    void procs;
    return out;
}

/**
 * 严格校验单条脚本体语句（不包含 `{` / `}` 块头管理，只校验语义与表达式语法）。
 * 用于：
 * - Desktop (`desktop-validation.js`) 与 Web (`snapx-diagnostics.js`)
 * - 编译器（拒绝明显胡言乱语而不是静默编成 `set "1" = "= 2"`）
 */
function flattenMemberName(node) {
    if (!node) return null;
    if (node.kind === 'ident') return node.name;
    if (node.kind === 'bracketSymbol') return node.value;
    if (node.kind === 'member' && !node.args) {
        const base = flattenMemberName(node.owner);
        return base ? base + '.' + node.member : null;
    }
    return null;
}
export function validateScriptLine(rawLine, lineNum, ctx = {}) {
    const {
        sprites = new Set(),
        vars = new Set(),
        lists = new Set(),
        procs = new Set(),
        params = new Set(),
        constants = new Set(),
        isSpare = false,
        inFunction = false,
        strictUnknownVars = false,
        strictSprites = false
    } = ctx;

    const cleanedLine = String(rawLine || '').replace(/\s*\[(?:不刷新屏幕|warp:\s*(?:null|"true"|"false"))\]\s*(?=\{?$)/, '');
    if (/^\s*调用\s+/.test(cleanedLine)) {
        const m = cleanedLine.match(/^\s*调用\s+(.+?)\((.*)\)\s*$/);
        if (!m) {
            return /^\s*调用\s+\S+/.test(cleanedLine) ? [] : [{
                line: lineNum, column: 1, length: 2, severity: 'error',
                code: 'E_EXPR_SYNTAX', message: '调用后缺少过程名称', can_convert_to_sb3: false
            }];
        }
        const argsTok = tokenizeLine(m[2], lineNum);
        const callOut = [...argsTok.errors];
        const segments = [];
        let start = 0, depth = 0;
        for (let i = 0; i <= argsTok.tokens.length; i++) {
            const token = argsTok.tokens[i];
            if (token && (token.value === '(' || token.value === '[')) depth++;
            else if (token && (token.value === ')' || token.value === ']')) depth--;
            if (i === argsTok.tokens.length || (token.value === ',' && depth === 0)) {
                segments.push(argsTok.tokens.slice(start, i));
                start = i + 1;
            }
        }
        // Explicit procedure calls retain empty native input sockets.
        for (const segment of segments) {
            if (!segment.length) continue;
            const r = parseExpressionTokens(segment, 0, {line: lineNum, params});
            callOut.push(...r.errors);
            for (const c of r.calls) {
                if (!REPORTER_ARITY.has(c.name) && !c.name.startsWith('扩展.') && !procs.has(c.name) && c.kind !== 'funcCall') {
                    callOut.push({line: lineNum, column: c.tok?.col || 1, length: c.tok?.len || 1, severity: 'error',
                        code: 'E_UNKNOWN_REPORTER', message: `未知函数或读值积木「${c.name}()」`, can_convert_to_sb3: false});
                }
            }
        }
        return callOut;
    }
    const {tokens, errors: lexErrors} = tokenizeLine(cleanedLine, lineNum);
    const out = [...lexErrors];
    if (!tokens.length) return out;

    const first = tokens[0];
    const last = tokens.at(-1);

    // 剥离末尾 `{`（如果是控制块头）
    const isBlockHeader = last.type === 'punct' && last.value === '{';
    const bodyTokens = isBlockHeader ? tokens.slice(0, -1) : tokens;
    if (!bodyTokens.length) return out;

    const pushErr = (tok, code, message) => {
        out.push({
            line: lineNum, column: tok?.col || first.col, length: tok?.len || Math.max(1, rawLine.trim().length),
            severity: 'error', code, message, can_convert_to_sb3: false
        });
    };

    const checkExprResult = (res, {inCondition = false} = {}) => {
        out.push(...res.errors);
        for (const ident of res.idents || []) {
            if (!ident.bracketed) continue;
            if (vars.has(ident.name) || params.has(ident.name) || constants.has(ident.name) || lists.has(ident.name)) continue;
            if (res.members.some(member => flattenMemberName(member.owner) === ident.name)) continue;
            if (BARE_REPORTERS.has(ident.name) || ident.name === 'is compiled?' || ident.name === 'is TurboWarp?') continue;
            if (strictUnknownVars) pushErr(ident.tok, 'E_UNDECLARED_VAR', `未声明变量「${ident.name}」，请先声明后再使用`);
        }
        if (inCondition && res.ast?.kind === 'ident' && !BARE_REPORTERS.has(res.ast.name) &&
            res.ast.name !== 'is compiled?' && res.ast.name !== 'is TurboWarp?' &&
            !vars.has(res.ast.name) && !params.has(res.ast.name) && !constants.has(res.ast.name) && strictUnknownVars) {
            pushErr(res.ast.tok, 'E_UNDECLARED_VAR', `条件中的变量「${res.ast.name}」未声明，请使用比较表达式或先声明变量`);
        }
        for (const c of res.calls) {
            // 嵌套在表达式里的调用必须是已知 Reporter / 扩展 / 用户函数（绝不能放行 `移动(瞎写(1))`）
            const isKnown = REPORTER_ARITY.has(c.name) || c.name.startsWith('扩展.') || procs.has(c.name) || c.kind === 'funcCall';
            if (!isKnown) {
                pushErr(c.tok, 'E_UNKNOWN_REPORTER', `未知函数或读值积木「${c.name}()」，请检查名称`);
            } else if (REPORTER_ARITY.has(c.name)) {
                const allowed = REPORTER_ARITY.get(c.name);
                if (!allowed.includes(c.args.length)) {
                    pushErr(c.tok, 'E_ARGUMENT_COUNT', `${c.name}() 需要 ${allowed.join(' 或 ')} 个参数，当前传了 ${c.args.length} 个`);
                }
            }
            out.push(...validateCallArgs(c.name, c.args, c.tok, lineNum, {
                sprites, lists, vars, procs, allowUnknownTarget: !strictSprites
            }));
        }
        for (const m of res.members) {
            const ownerName = m.owner?.kind === 'ident' ? m.owner.name : (m.owner?.kind === 'bracketSymbol' ? m.owner.value : null);
            const isScopedVar = ownerName === '舞台' || ownerName === '角色';
            const dottedName = !m.args ? flattenMemberName(m) : null;
            if (isScopedVar || (dottedName && (vars.has(dottedName) || params.has(dottedName)))) continue;
            const info = LIST_MEMBER_ARITY.get(m.member);
            if (!info) {
                pushErr(m.tok, 'E_UNKNOWN_MEMBER', `未知列表成员「.${m.member}」，可用：.追加、.插入、.删除、.清空、.长度、.包含、.查找、.内容`);
            } else if (info.arity && (!m.args || !info.arity.includes(m.args.length))) {
                pushErr(m.tok, 'E_ARGUMENT_COUNT', `.${m.member}() 需要 ${info.arity.join(' 或 ')} 个参数`);
            }
            if (ownerName && (strictUnknownVars || lists.size > 0) && !lists.has(ownerName)) {
                pushErr(m.owner.tok, 'E_LIST_SCOPE', `找不到列表「${ownerName}」，请先在舞台或角色内声明：列表 ${ownerName} = []`);
            }
        }
    };

    // 1. 控制流块头：`如果 <cond> {` / `} 否则 如果 <cond> {` / `重复 <count> [次] {` / `重复直到 <cond> {` / `等待直到 <cond>`
    if (first.value === '}' && bodyTokens[1]?.value === '否则') {
        const rest = bodyTokens.slice(2);
        if (rest.length === 0) return out;
        if (rest[0]?.value === '如果') {
            const cond = parseExpressionTokens(rest, 1, {line: lineNum, params});
            checkExprResult(cond, {inCondition: true});
            if (cond.nextPos < rest.length) pushErr(rest[cond.nextPos], 'E_EXPR_SYNTAX', `条件后存在多余内容「${rest[cond.nextPos].value}」`);
            return out;
        }
    }
    if ((first.value === '循环' || first.value === '对于' || first.value === '遍历') && isBlockHeader) { return out; }
    if (first.value === '当' && isBlockHeader && bodyTokens.at(-1)?.value === '重复') {
        const cond = parseExpressionTokens(bodyTokens.slice(1, -1), 0, {line: lineNum, params});
        checkExprResult(cond, {inCondition: true});
        return out;
    }
    if (first.value === '如果' && !isBlockHeader && bodyTokens.some(tk => tk.type === 'punct' && tk.value === '{') && bodyTokens.at(-1)?.value === '}') {
        return out;
    }
    if (first.value === '如果' || first.value === '重复直到' || first.value === '等待直到') {
        if (first.value !== '等待直到' && !isBlockHeader) {
            pushErr(first, 'E010_MISSING_OPENING_BRACE', `'${first.value}' 语句缺少起始括号 '{'`);
            return out;
        }
        const cond = parseExpressionTokens(bodyTokens, 1, {line: lineNum, params});
        checkExprResult(cond, {inCondition: true});
        if (cond.nextPos < bodyTokens.length) pushErr(bodyTokens[cond.nextPos], 'E_EXPR_SYNTAX', `条件后存在多余内容「${bodyTokens[cond.nextPos].value}」`);
        return out;
    }
    if (first.value === '重复' && isBlockHeader) {
        let rest = bodyTokens.slice(1);
        // `重复 {` 或 `重复 无限 次 {` 或 `重复无限次 {`
        if (rest.length === 0 || (rest.length === 1 && rest[0].value === '无限') ||
            (rest.length === 2 && rest[0].value === '无限' && rest[1].value === '次')) {
            return out;
        }
        if (rest.at(-1)?.value === '次') rest = rest.slice(0, -1);
        if (!rest.length) {
            pushErr(first, 'E016_INVALID_REPEAT_PARAM', `'重复 ... 次' 缺少重复次数（例如 重复 10 次 {）`);
            return out;
        }
        const expr = parseExpressionTokens(rest, 0, {line: lineNum, params});
        checkExprResult(expr);
        if (expr.nextPos < rest.length) pushErr(rest[expr.nextPos], 'E_EXPR_SYNTAX', `重复次数后存在多余内容「${rest[expr.nextPos].value}」`);
        if (expr.ast?.kind === 'string') {
            const s = String(expr.ast.value);
            if (s === '' || !Number.isFinite(Number(s))) {
                pushErr(expr.ast.tok, 'E_TYPE_MISMATCH', `重复次数需要非负数字，不能写文本 "${s}"`);
            }
        } else if (expr.ast?.kind === 'unary' && expr.ast.op === '-' && expr.ast.operand?.kind === 'number') {
            pushErr(expr.ast.tok, 'E016_INVALID_REPEAT_PARAM', '重复次数不能为负数');
        }
        return out;
    }

    // 2. `返回 <expr>`
    if (first.value === '返回') {
        if (!inFunction) {
            pushErr(first, 'E023_INVALID_RETURN', `'返回' 仅可在返回值函数（函数 名称(...) { ... }）中使用`);
            return out;
        }
        const expr = parseExpressionTokens(bodyTokens, 1, {line: lineNum, params});
        checkExprResult(expr);
        if (expr.nextPos < bodyTokens.length) pushErr(bodyTokens[expr.nextPos], 'E_EXPR_SYNTAX', `返回表达式后存在多余内容「${bodyTokens[expr.nextPos].value}」`);
        return out;
    }

    // 3. `调用 proc(...)`
    if (first.value === '定义' || first.value === '函数' || (first.value === '不刷新' && bodyTokens[1]?.value === '定义')) { return out; }
    if (first.value === '调用') {
        if (bodyTokens.length < 2) {
            pushErr(first, 'E_EXPR_SYNTAX', '调用后缺少过程名称');
            return out;
        }
        const openIdx = bodyTokens.findIndex(t => t.value === '(');
        if (openIdx !== -1) {
            const res = parseExpressionTokens(bodyTokens, openIdx - 1, {line: lineNum});
            out.push(...res.errors);
            for (const c of res.calls.slice(1)) {
                if (!REPORTER_ARITY.has(c.name) && !c.name.startsWith('扩展.') && !procs.has(c.name)) {
                    pushErr(c.tok, 'E_UNKNOWN_REPORTER', `未知函数或读值积木「${c.name}()」`);
                }
            }
        }
        return out;
    }

    if (first.value === '设' && bodyTokens[1]?.value === '变量' && bodyTokens.some(t => t.type === 'op' && t.value === '=')) return out;
    if (first.value === '局部') return out;
    // 4. `x++` / `x--` / `x *= 2` 等不支持操作
    if (bodyTokens.length === 2 && bodyTokens[1].type === 'op' && (bodyTokens[1].value === '++' || bodyTokens[1].value === '--')) {
        const op = bodyTokens[1].value;
        pushErr(first, 'E020_UNSUPPORTED_INC_DEC', `不支持自增/自减 '${bodyTokens[0].value}${op}'，请改用 '${op === '++' ? '+= 1' : '-= 1'}'`);
        return out;
    }

    // 5. 赋值语句：`[设] <lhs> (=|+=|-=|*=|/=|%=) <rhs>`
    //    严防 `1 == 2` 或 `a = b = c` 被误当赋值！
    let lhsStart = 0;
    const hasSetPrefix = first.value === '设' && bodyTokens.length >= 3;
    if (hasSetPrefix) lhsStart = 1;
    const assignIdx = (() => {
        let pD = 0, bD = 0;
        for (let k = lhsStart; k < bodyTokens.length; k++) {
            const t = bodyTokens[k];
            if (t.value === '(') pD++;
            else if (t.value === ')') pD--;
            else if (t.value === '[') bD++;
            else if (t.value === ']') bD--;
            else if (pD === 0 && bD === 0 && t.type === 'op' && ['=', '+=', '-=', '*=', '/=', '%='].includes(t.value)) return k;
        }
        return -1;
    })();
    if (assignIdx > lhsStart) {
        const lhsTokens = bodyTokens.slice(lhsStart, assignIdx);
        const opTok = bodyTokens[assignIdx];
        const rhsTokens = bodyTokens.slice(assignIdx + 1);
        const validSimpleLhs =
            (lhsTokens.length === 1 && (lhsTokens[0].type === 'ident' || lhsTokens[0].type === 'bracketSymbol')) ||
            (lhsTokens.length === 3 && (lhsTokens[0].value === '舞台' || lhsTokens[0].value === '角色') && lhsTokens[1].value === '.' && (lhsTokens[2].type === 'ident' || lhsTokens[2].type === 'string')) ||
            (lhsTokens.length >= 4 && (lhsTokens[0].type === 'ident' || lhsTokens[0].type === 'bracketSymbol') && lhsTokens[1].value === '[' && lhsTokens.at(-1).value === ']');
        if (!validSimpleLhs) {
            pushErr(opTok, 'E_INVALID_ASSIGN_TARGET', '赋值左侧必须是合法的变量名或列表元素（例如 得分 = 3 或 列表[1] = 3）');
            return out;
        }
        if (lhsTokens.length === 1 && lhsTokens[0].type === 'ident' && KEYWORDS.has(lhsTokens[0].value)) {
            pushErr(lhsTokens[0], 'E_INVALID_ASSIGN_TARGET', `不能用关键字「${lhsTokens[0].value}」作为变量名`);
            return out;
        }
        if (['*=', '/=', '%='].includes(opTok.value)) {
            pushErr(opTok, 'E021_UNSUPPORTED_COMPOUND_ASSIGN', `不支持复合赋值 '${opTok.value}'，请改写为 '变量 = 变量 ${opTok.value[0]} 表达式'`);
            return out;
        }
        if (!rhsTokens.length) {
            pushErr(opTok, 'E_EXPRESSION', '赋值右侧缺少表达式');
            return out;
        }
        // 禁止连续赋值 `a = b = c`
        let pD = 0, bD = 0;
        for (const rt of rhsTokens) {
            if (rt.value === '(') pD++;
            else if (rt.value === ')') pD--;
            else if (rt.value === '[') bD++;
            else if (rt.value === ']') bD--;
            else if (pD === 0 && bD === 0 && rt.type === 'op' && ['=', '+=', '-='].includes(rt.value)) {
                pushErr(rt, 'E_CHAIN_ASSIGN', '不支持连续赋值，请拆成两行写');
                return out;
            }
        }
        const lhsName = lhsTokens.length === 1 ? lhsTokens[0].value : null;
        if (lhsName && strictUnknownVars && !/^(?:x坐标|y坐标|方向|大小|音量|__snapx_return)$/.test(lhsName)) {
            if (!vars.has(lhsName) && !params.has(lhsName) && !constants.has(lhsName) && !lists.has(lhsName)) {
                pushErr(lhsTokens[0], 'E_UNDECLARED_VAR', `未声明变量「${lhsName}」，请先在事件外写：变量 ${lhsName} = 0`);
            }
        }
        const rhs = parseExpressionTokens(rhsTokens, 0, {line: lineNum, params});
        checkExprResult(rhs);
        if (rhs.nextPos < rhsTokens.length) pushErr(rhsTokens[rhs.nextPos], 'E_EXPR_SYNTAX', `表达式后存在多余内容「${rhsTokens[rhs.nextPos].value}」`);
        return out;
    }

    // 6. 列表成员语句：`L.追加(1)` / `L.清空()` / `L.插入(1, 2)` / `L.删除(1)`
    if ((first.type === 'ident' || first.type === 'bracketSymbol') && bodyTokens[1]?.value === '.') {
        const expr = parseExpressionTokens(bodyTokens, 0, {line: lineNum, params});
        checkExprResult(expr);
        if (expr.ast?.kind !== 'member') {
            pushErr(first, 'E_ACTION', '无效的成员调用语句');
        } else {
            const info = LIST_MEMBER_ARITY.get(expr.ast.member);
            if (info && !info.stmt && !isSpare) {
                pushErr(expr.ast.tok, 'E_ACTION', `「.${expr.ast.member}」是读值属性/判断，不能单独作为动作语句`);
            }
        }
        if (expr.nextPos < bodyTokens.length) pushErr(bodyTokens[expr.nextPos], 'E_EXPR_SYNTAX', `语句后存在多余内容「${bodyTokens[expr.nextPos].value}」`);
        return out;
    }

    // 6b. 显式空分支占位 `空槽()`（Scratch 原生空 substack 保真）
    if (first.value === '空槽' && bodyTokens.length === 3 && bodyTokens[1].value === '(' && bodyTokens[2].value === ')') return out;
    // 7. 普通命令调用：`移动(10)` / `克隆(.自己)` / `扩展.foo(...)`
    if (first.type === 'ident' && bodyTokens[1]?.value === '(') {
        const expr = parseExpressionTokens(bodyTokens, 0, {line: lineNum, params});
        out.push(...expr.errors);
        const topCall = expr.ast;
        if (!topCall || topCall.kind !== 'call') {
            pushErr(first, 'E_ACTION', '无效的动作调用');
            return out;
        }
        if (expr.nextPos < bodyTokens.length) {
            pushErr(bodyTokens[expr.nextPos], 'E020_COMMAND_SUFFIX', `调用末尾存在多余内容「${bodyTokens[expr.nextPos].value}」，请删除`);
        }
        const isKnownCmd = COMMAND_ARITY.has(topCall.name) || topCall.name.startsWith('扩展.') || procs.has(topCall.name) || topCall.name === '调用';
        if (!isKnownCmd) {
            if (REPORTER_ARITY.has(topCall.name) && !isSpare) {
                pushErr(topCall.tok, 'E_ACTION', `「${topCall.name}()」是读值积木，不能单独作为动作；请放进赋值或参数里`);
            } else if (!isSpare) {
                pushErr(topCall.tok, 'E002_UNKNOWN_COMMAND', `未知命令或过程「${topCall.name}()」`);
            }
        } else if (COMMAND_ARITY.has(topCall.name)) {
            const allowed = COMMAND_ARITY.get(topCall.name);
            if (!allowed.includes(topCall.args.length)) {
                pushErr(topCall.tok, 'E_ARGUMENT_COUNT', `${topCall.name}() 需要 ${allowed.join(' 或 ')} 个参数，当前传了 ${topCall.args.length} 个`);
            }
        }
        out.push(...validateCallArgs(topCall.name, topCall.args, topCall.tok, lineNum, {
            sprites, lists, vars, procs, allowUnknownTarget: !strictSprites
        }));
        // 检查参数内的子表达式（跳过最外层命令本身）
        for (const c of expr.calls) {
            if (c === topCall) continue;
            const isKnown = REPORTER_ARITY.has(c.name) || c.name.startsWith('扩展.') || procs.has(c.name) || c.kind === 'funcCall';
            if (!isKnown) pushErr(c.tok, 'E_UNKNOWN_REPORTER', `未知函数或读值积木「${c.name}()」`);
            else if (REPORTER_ARITY.has(c.name)) {
                const allowed = REPORTER_ARITY.get(c.name);
                if (!allowed.includes(c.args.length)) pushErr(c.tok, 'E_ARGUMENT_COUNT', `${c.name}() 需要 ${allowed.join(' 或 ')} 个参数`);
            }
            out.push(...validateCallArgs(c.name, c.args, c.tok, lineNum, {
                sprites, lists, vars, procs, allowUnknownTarget: !strictSprites
            }));
        }
        for (const m of expr.members) {
            const ownerName = m.owner?.kind === 'ident' ? m.owner.name : (m.owner?.kind === 'bracketSymbol' ? m.owner.value : null);
            const dottedName2 = !m.args ? flattenMemberName(m) : null;
            if (ownerName === '舞台' || ownerName === '角色' || (dottedName2 && (vars.has(dottedName2) || params.has(dottedName2)))) continue;
            const info = LIST_MEMBER_ARITY.get(m.member);
            if (!info) pushErr(m.tok, 'E_UNKNOWN_MEMBER', `未知列表成员「.${m.member}」`);
            else if (info.arity && (!m.args || !info.arity.includes(m.args.length))) {
                pushErr(m.tok, 'E_ARGUMENT_COUNT', `.${m.member}() 需要 ${info.arity.join(' 或 ')} 个参数`);
            } else if (ownerName && (strictUnknownVars || lists.size > 0) && !lists.has(ownerName)) {
                pushErr(m.owner.tok, 'E_LIST_SCOPE', `找不到列表「${ownerName}」`);
            }
        }
        return out;
    }

    // 8. 零参裸命令（`显示` / `隐藏` / `落笔` ...）
    if (bodyTokens.length === 1 && first.type === 'ident' && BARE_ZERO_ARG_COMMANDS.has(first.value)) {
        return out;
    }

    // 9. `备用 { ... }` 内允许独立合法表达式
    if (isSpare) {
        const expr = parseExpressionTokens(bodyTokens, 0, {line: lineNum, params});
        checkExprResult(expr);
        return out;
    }

    // 10. 已知命令漏括号（如 `移动 10`）
    if (first.type === 'ident' && COMMAND_ARITY.has(first.value) && bodyTokens.length >= 2) {
        pushErr(first, 'E_MISSING_PARENS', `调用「${first.value}」需要圆括号，例如 ${first.value}(${bodyTokens.slice(1).map(t => t.raw ?? t.value).join(', ')})`);
        return out;
    }

    // 11. 其余一律拒绝（绝不放过 `1 == 2`、`asdfasdf`、`设计一下这个游戏`、`let x = 1`、`1 + 2`、`""` 等）
    pushErr(first, 'E_ACTION', `无法识别的语句「${rawLine.trim().slice(0, 32)}」`);
    return out;
}

/**
 * 轻量整段源码分析（供诊断器与编译器共用）：
 * 收集每作用域的变量/列表/过程/角色符号表，逐行运行词法+递归下降+语义检查。
 * @param {string} source
 * @param {object} [opts]
 */
export function validateProgram(source, opts = {}) {
    const {
        externalSprites = null,
        externalVars = null,
        externalLists = null,
        strictUnknownVars = true,
        strictSprites = true,
        skipLines = null
    } = opts;
    const lines = String(source || '').split(/\r?\n/);
    const diagnostics = [];
    const sprites = new Set(externalSprites || []);
    const stageVars = new Set(externalVars?.stage || []);
    const stageLists = new Set(externalLists?.stage || []);
    const targetVars = new Map();
    const targetLists = new Map();
    const targetProcs = new Map();
    const allTargets = new Set();

    // Pass 1: 收集全局角色、舞台/角色变量、列表、过程/函数签名
    let scope = -1;
    let preDepth = 0;
    let preVarBlock = 0;
    let preListBlock = 0;
    let inBlkCmt = false;
    for (let i = 0; i < lines.length; i++) {
        let t = lines[i].trim();
        if (!t) continue;
        if (inBlkCmt) { if (t.includes('*/')) inBlkCmt = false; continue; }
        if (t.startsWith('/*')) { if (!t.includes('*/')) inBlkCmt = true; continue; }
        if (t.startsWith('//') || t.startsWith('#')) continue;
        const {tokens} = tokenizeLine(t, i + 1);
        const opens = tokens.filter(tk => tk.type === 'punct' && tk.value === '{').length;
        const closes = tokens.filter(tk => tk.type === 'punct' && tk.value === '}').length;
        const isStage = tokens[0]?.value === '舞台' && preDepth === 0;
        const isSprite = tokens[0]?.value === '角色' && preDepth === 0;
        if (isStage || isSprite) {
            scope = i;
            if (!targetVars.has(scope)) targetVars.set(scope, isStage ? stageVars : new Set());
            if (!targetLists.has(scope)) targetLists.set(scope, isStage ? stageLists : new Set());
            if (!targetProcs.has(scope)) targetProcs.set(scope, new Set());
            if (isSprite) {
                const sp = /^角色\s+(?:"([^"]+)"|([^\s{]+(?:\s+[^\s{]+)*))\s*\{/.exec(t);
                if (sp) {
                    const nm = (sp[1] || sp[2]).trim();
                    sprites.add(nm);
                    allTargets.add(nm);
                }
            }
        } else if (preDepth === 1 && !t.startsWith('}') && scope >= 0) {
            if (preVarBlock > 0) {
                const m = /^(?:\[([^\]]+)\]|"(?:[^"\\]|\\.)*"|'[^']*'|([^\s:=]+))\s*[:=]/.exec(t);
                if (m) {
                    let raw = m[1] ?? (t.startsWith('"') ? JSON.parse(t.match(/^"(?:[^"\\]|\\.)*"/)[0]) : m[2]);
                    if (raw) targetVars.get(scope)?.add(raw);
                }
                preVarBlock = Math.max(0, preVarBlock + opens - closes);
            } else if (preListBlock > 0) {
                const m = /^(?:\[([^\]]+)\]|"(?:[^"\\]|\\.)*"|'[^']*'|([^\s:=]+))\s*[:=]/.exec(t);
                if (m) {
                    let raw = m[1] ?? (t.startsWith('"') ? JSON.parse(t.match(/^"(?:[^"\\]|\\.)*"/)[0]) : m[2]);
                    if (raw) targetLists.get(scope)?.add(raw);
                }
                preListBlock = Math.max(0, preListBlock + opens - closes);
            } else {
                const vd = /^(?:(?:可见|隐藏)\s+)?(?:私有\s*)?变量\s*:?\s*(?:\[([^\]]+)\]|"([^"]+)"|'([^']+)'|([^\s=]+))\s*=/.exec(t);
                if (vd) targetVars.get(scope)?.add((vd[1] || vd[2] || vd[3] || vd[4]).trim());
                const ld = /^(?:(?:可见|隐藏)\s+)?(?:私有\s*)?列表\s*:?\s*(?:\[([^\]]+)\]|"([^"]+)"|'([^']+)'|([^\s=]+))\s*=/.exec(t);
                if (ld) targetLists.get(scope)?.add((ld[1] || ld[2] || ld[3] || ld[4]).trim());
                const cd = /^常量\s+("([^"]+)"|[^\s=]+)\s*=/.exec(t);
                if (cd) targetVars.get(scope)?.add((cd[2] || cd[1]).trim());
                const pr = /^(?:不刷新\s+)?(?:定义|函数)\s+(?:"([^"]+)"|([^\s(]+))/.exec(t);
                if (pr) targetProcs.get(scope)?.add((pr[1] || pr[2]).trim());
                if (/^(?:(?:可见|隐藏)\s+)?(?:私有\s*)?变量\s*\{$/.test(t)) preVarBlock = Math.max(0, opens - closes);
                if (/^(?:(?:可见|隐藏)\s+)?(?:私有\s*)?列表\s*\{$/.test(t)) preListBlock = Math.max(0, opens - closes);
            }
        }
        preDepth = Math.max(0, preDepth + opens - closes);
    }

    // Pass 2: 逐行严格语法 + 语义校验
    const stack = [];
    const skipStack = [];
    scope = -1;
    let curParams = new Set();
    let curTargetName = null;
    let curIsStage = false;
    let lastClosedKind = '';
    inBlkCmt = false;

    for (let i = 0; i < lines.length; i++) {
        const lineNum = i + 1;
        if (skipLines?.has(lineNum)) continue;
        let t = lines[i].trim();
        if (!t) continue;
        if (inBlkCmt) { if (t.includes('*/')) inBlkCmt = false; continue; }
        if (t.startsWith('/*')) { if (!t.includes('*/')) inBlkCmt = true; continue; }
        if (t.startsWith('//') || t.startsWith('#') || t.startsWith('@')) continue;
        const _lineEndsBrace = tokenizeLine(t, lineNum).tokens.at(-1)?.value === '{';

        if (skipStack.length > 0) {
            const {tokens} = tokenizeLine(t, lineNum);
            let bad = false;
            for (const tk of tokens) {
                if (tk.type === 'punct' && (tk.value === '{' || tk.value === '[')) skipStack.push(tk.value);
                else if (tk.type === 'punct' && (tk.value === '}' || tk.value === ']')) {
                    const want = tk.value === '}' ? '{' : '[';
                    if (skipStack.at(-1) === want) skipStack.pop();
                    else { bad = true; break; }
                }
            }
            if (bad) {
                diagnostics.push({line: lineNum, column: 1, length: 1, severity: 'error', code: 'E_UNCLOSED_BLOCK',
                    message: '多行声明块括号未正确闭合', can_convert_to_sb3: false});
                skipStack.length = 0;
            } else {
                continue;
            }
        }

        if (t === '}') {
            const popped = stack.pop();
            lastClosedKind = popped || '';
            if (popped === 'proc' || popped === 'func') curParams = new Set();
            continue;
        }
        if (t.startsWith('} 否则') || t.startsWith('}否则')) {
            if (stack.at(-1) !== 'if') {
                diagnostics.push({line: lineNum, column: Math.max(1, lines[i].indexOf('否则') + 1), length: 2, severity: 'error',
                    code: 'E_ELSE', message: '否则必须紧跟如果（不能重复或单独出现）', can_convert_to_sb3: false});
            }
            if (!_lineEndsBrace) {
                diagnostics.push({line: lineNum, column: Math.max(1, lines[i].indexOf('否则') + 1), length: 2, severity: 'error',
                    code: 'E010_MISSING_OPENING_BRACE', message: "'否则' 语句缺少起始括号 '{'", can_convert_to_sb3: false});
            }
            const poppedElse = stack.pop();
            void poppedElse;
            if (_lineEndsBrace) stack.push(/否则\s*如果/.test(t) ? 'if' : 'else');
            if (stack.length >= 2) {
                const vars = new Set([...stageVars, ...(targetVars.get(scope) || []), ...(externalVars?.target?.get(curTargetName) || [])]);
                const lists = new Set([...stageLists, ...(targetLists.get(scope) || []), ...(externalLists?.target?.get(curTargetName) || [])]);
                const procs = targetProcs.get(scope) || new Set();
                diagnostics.push(...validateScriptLine(lines[i], lineNum, {
                    sprites, vars, lists, procs, params: curParams,
                    isSpare: stack[1] === 'spare',
                    inFunction: stack[1] === 'func',
                    strictUnknownVars,
                    strictSprites
                }));
            }
            continue;
        }

        if (stack.length === 0) {
            const isStage = /^舞台(?:\s|\{|$)/.test(t);
            const isSprite = /^角色(?:\s|\{|$)/.test(t);
            if (isStage || isSprite) {
                scope = i;
                if (isSprite) {
                    const sp = /^角色\s+(?:"([^"]+)"|([^\s{]+(?:\s+[^\s{]+)*))\s*\{/.exec(t);
                    curTargetName = sp ? (sp[1] || sp[2]).trim() : null;
                } else curTargetName = null;
                curIsStage = isStage;
                if (/\{\s*[^\s}]/.test(t)) {
                    diagnostics.push({line: lineNum, column: Math.max(1, lines[i].indexOf('{') + 1), length: 1, severity: 'error',
                        code: 'E_INLINE_BODY', message: '动作和结束括号请各写一行，单行代码块不能直接包含语句', can_convert_to_sb3: false});
                }
                stack.push(isStage ? 'stage' : 'sprite');
            }
            continue;
        }

        if (stack.length === 1) {
            if (/^(?:(?:可见|隐藏)\s+)?(?:造型列表|背景列表|变量|私有\s*变量|私有\s*列表|列表|造型|背景|声音)\s*[:\[]?\s*[\[{]/.test(t) && !/=\s*\[/.test(t)) {
                const {tokens} = tokenizeLine(t, lineNum);
                const openDelims = [];
                for (const tk of tokens) {
                    if (tk.type === 'punct' && (tk.value === '{' || tk.value === '[')) openDelims.push(tk.value);
                    else if (tk.type === 'punct' && (tk.value === '}' || tk.value === ']')) {
                        const want = tk.value === '}' ? '{' : '[';
                        if (openDelims.at(-1) === want) openDelims.pop();
                    }
                }
                if (openDelims.length > 0) skipStack.push(...openDelims);
                continue;
            }
            if (/^(?:(?:可见|隐藏)\s+)?(?:私有\s*)?变量\s*:?\s*(?:\[[^\]]+\]|"[^"]+"|'[^']+'|[^\s=]+)\s*=?$/.test(t)) {
                diagnostics.push({line: lineNum, column: Math.max(1, lines[i].indexOf(t) + 1), length: t.length,
                    severity: 'error', code: 'E_INITIAL',
                    message: '变量声明缺少初始值（例如 变量 得分 = 0）', can_convert_to_sb3: false});
                continue;
            }
            if (/^(?:当|定义|不刷新\s+定义|函数|备用|未知|记录|记录列表|结构)(?:\s|\{|$)/.test(t)) {
                if (/^(?:不刷新\s+)?定义\s/.test(t)) {
                    const m = t.match(/\(([^)]*)\)/);
                    curParams = new Set(m && m[1].trim() ? m[1].split(',').map(x => x.trim().replace(/^布尔\s+/, '')).filter(Boolean) : []);
                    stack.push('proc');
                } else if (/^函数\s/.test(t)) {
                    const m = t.match(/\(([^)]*)\)/);
                    curParams = new Set(m && m[1].trim() ? m[1].split(',').map(x => x.trim()).filter(Boolean) : []);
                    if (_lineEndsBrace) stack.push('func');
                } else if (_lineEndsBrace) {
                    if (/^当\s+/.test(t) && !/^当\s+(?:绿旗被点击|按下键|按下\[|角色被点击|舞台被点击|收到消息|收到广播|作为克隆体启动|克隆启动|克隆体启动|背景换成|背景切换到|响度|计时器|视频运动|大于|点击角色|点击舞台|点击绿旗|克隆体启动时|扩展\.|\(.*>.*\))/.test(t)) {
                        diagnostics.push({line: lineNum, column: Math.max(1, lines[i].indexOf(t) + 1), length: t.length, severity: 'error',
                            code: 'E_EVENT', message: '无法识别事件，请检查事件名称和参数', can_convert_to_sb3: false});
                    }
                    stack.push(t.startsWith('备用') ? 'spare' : (t.startsWith('未知') ? 'unknown' : (t.startsWith('当') ? 'hat' : 'meta')));
                }
                continue;
            }
            const isValidTopDecl = /^(?:(?:可见|隐藏)\s+)?(?:私有\s*)?(?:变量|列表|常量|背景|造型|造型列表|背景列表|声音|大小|坐标|方向|可见|可见性|可拖拽|旋转方式|音量|图层|宽度|高度|初始位置|初始大小|初始方向|原注释|注释|x|y|尺寸)(?:\s*[:：]|\s+)/.test(t);
            if (!isValidTopDecl) {
                diagnostics.push({line: lineNum, column: Math.max(1, lines[i].indexOf(t) + 1), length: t.length,
                    severity: 'error', code: 'E_TOP_LEVEL_ACTION',
                    message: '动作必须写在事件、定义或备用块内（例如 当 绿旗被点击 { ... }），不能直接写在角色或舞台顶层',
                    can_convert_to_sb3: false});
            }
            continue;
        }

        // stack.length >= 2: 脚本内部严格语法与语义校验
        if (stack[1] === 'unknown' || stack[1] === 'meta') {
            if (_lineEndsBrace) stack.push('blk');
            continue;
        }
        const vars = new Set([...stageVars, ...(targetVars.get(scope) || []), ...(externalVars?.target?.get(curTargetName) || [])]);
        const lists = new Set([...stageLists, ...(targetLists.get(scope) || []), ...(externalLists?.target?.get(curTargetName) || [])]);
        const procs = targetProcs.get(scope) || new Set();
        if (curIsStage && stack[1] !== 'spare' && /^(?:将[xy]坐标(?:增加|设为)|改变[xy]|移动|移到|设置x|设置y|右转|左转|面向|移到随机位置|碰到边缘就反弹|显示|隐藏)\s*\(/.test(t)) {
            diagnostics.push({line: lineNum, column: Math.max(1, lines[i].indexOf(t) + 1), length: t.length, severity: 'error',
                code: 'E_STAGE', message: '舞台不支持该角色动作', can_convert_to_sb3: false});
        }
        if (stack.at(-1) === 'afterDelete' && stack[1] !== 'spare') {
            diagnostics.push({line: lineNum, column: Math.max(1, lines[i].indexOf(t) + 1), length: t.length, severity: 'error',
                code: 'E_AFTER_DELETE', message: '删除此克隆体() 会结束该克隆体的脚本，后面不能继续连接动作', can_convert_to_sb3: false});
        }
        diagnostics.push(...validateScriptLine(lines[i], lineNum, {
            sprites, vars, lists, procs, params: curParams,
            isSpare: stack[1] === 'spare',
            inFunction: stack[1] === 'func',
            strictUnknownVars,
            strictSprites
        }));
        if (/^(?:删除此克隆体|删除克隆)(?:\s*\(\s*\))?$/.test(t)) stack[stack.length - 1] = 'afterDelete';
        if (_lineEndsBrace) stack.push(/^如果(?:\s|\()/.test(t) ? 'if' : 'blk');
    }
    return diagnostics;
}

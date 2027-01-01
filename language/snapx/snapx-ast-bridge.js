import {lowerListAssignment, lowerSubscripts} from './snapx-subscript.js';
import {expandRanges} from './snapx-range.js';
import {expandRecords} from './snapx-records.js';
import {expandLocals} from './snapx-locals.js';
import {formatSpriteName, parseSpriteHeader} from './snapx-sprite-header.js';
import {resolveMenuValue, listCanonicalMenuLabels} from './snapx-menus.js';
import {SNAPX_CORE_SCHEMA} from './snapx-schema.js';
import {formatToSwiftCanonical} from './snapx-printer.js';
import {validateProgram} from './snapx-frontend.js';
/**
 * SnapX Studio <-> Scratch VM / ScratchBlocks 双向全量高保真 AST 转换与编译引擎
 * 完整覆盖 Scratch 3.0 / TurboWarp 全部积木全集与 16 套官方项目/示例游戏：
 * 1. 运动 (Motion): 移动, 右转, 左转, 转动, 移到, 滑行, 面向, 改变x/y, 设置x/y, 设 x坐标 =, 碰到边缘就反弹, 旋转方式, 坐标与方向侦测
 * 2. 外观 (Looks): 说, 思考, 换造型/背景, 切换造型/背景, 下一个造型/背景, 改变/设置大小, 改变/设置特效, 清除图形特效, 显示, 隐藏, 图层移动, 造型/背景/大小侦测
 * 3. 声音 (Sound): 播放声音, 播放声音等待播完, 停止所有声音, 改变/设置音效, 清除音效, 改变/设置音量, 音量侦测
 * 4. 事件 (Events): 绿旗, 按键, 角色被点击, 舞台被点击, 背景换成, 响度/计时器大于, 收到消息, 广播, 广播并等待
 * 5. 控制 (Control): 等待, 等待帧, 重复, 重复直到, 无限重复, 如果, 如果否则, 等待直到, 当...重复, 停止, 创建克隆, 克隆, 删除克隆, 克隆体启动, 遍历循环, 计数器
 * 6. 侦测 (Sensing): 碰到, 碰到边缘, 碰到颜色, 颜色碰到颜色, 距离, 到鼠标的距离, 询问并等待, 询问, 回答, 按键按下, 被按住, 被按下, 鼠标按下, 鼠标坐标, 拖动模式, 响度, 计时器, 重置计时器, 角色属性, 当前时间, 2000年天数, 用户名
 * 7. 运算 (Operators): +, -, *, /, 随机数, >, <, =, ==, !=, >=, <=, 与, 且, 或, 非, 连接, 字符, 第几个字符, 字符数, 字符串长度, 包含, 求余, 四舍五入, 平方根, 数学函数 (sqrt, sin, cos, abs, floor, ceiling 等)
 * 8. 变量与列表 (Data): 设 变量 = 值, 变量 = 值, 设置/改变/显示/隐藏变量, 加入列表, 列表添加, 删除列表项, 从列表删除, 清空列表, 插入列表项, 替换列表项, 列表项, 查找列表编号, 列表长度, 列表包含, 显示/隐藏列表
 * 9. 自定义积木 (Procedures): 定义函数(含参数与不刷新屏幕选项), 调用函数, 过程调用, 形参/布尔形参提取与回编译
 * 10. 画笔扩展 (Pen): 全部擦除, 图章, 盖章, 落笔, 抬笔, 设置/改变画笔颜色/参数/色调/亮度/粗细/透明度
 */

function afterHasCode(line, openIdx) {
    const rest = line.slice(openIdx + 1).trim();
    return Boolean(rest) && !rest.startsWith('//') && !rest.startsWith('/*');
}
function expandSingleLineCompound(line) {
    // Only split `{` and `}` outside quotes and brackets when it's a complete single-line block
    const out = [];
    let cur = '';
    for (let i = 0; i < line.length;) {
        const ch = line[i];
        if (ch === '"' || ch === "'") {
            let j = i + 1;
            while (j < line.length) {
                if (line[j] === '\\' && j + 1 < line.length) { j += 2; continue; }
                if (line[j] === ch) { j++; break; }
                j++;
            }
            cur += line.slice(i, j);
            i = j;
            continue;
        }
        if (ch === '[') {
            let d = 1, j = i + 1;
            while (j < line.length && d > 0) {
                if (line[j] === '[') d++;
                else if (line[j] === ']') d--;
                j++;
            }
            cur += line.slice(i, j);
            i = j;
            continue;
        }
        if (ch === '{') {
            cur += ' {';
            out.push(cur.trim());
            cur = '';
            i++;
            continue;
        }
        if (ch === '}') {
            if (cur.trim()) out.push('    ' + cur.trim());
            cur = '}';
            // Peek ahead for `} 否则` on the same line
            let k = i + 1;
            while (k < line.length && /\s/.test(line[k])) k++;
            if (line.startsWith('否则', k)) {
                cur = '} ';
                i = k;
                continue;
            }
            out.push('}');
            cur = '';
            i++;
            continue;
        }
        cur += ch;
        i++;
    }
    if (cur.trim()) out.push(cur.trim());
    return out.length > 1 ? out : null;
}
function generateId(prefix = 'b') {
    return `${prefix}_${Math.random().toString(36).slice(2, 10)}_${Date.now().toString(36)}`;
}

function xmlEscape(unsafe) {
    if (typeof unsafe !== 'string') {
        if (unsafe === null || unsafe === undefined) return '';
        unsafe = String(unsafe);
    }
    return unsafe.replace(/[<>&'"]/g, c => {
        switch (c) {
        case '<': return '&lt;';
        case '>': return '&gt;';
        case '&': return '&amp;';
        case '\'': return '&apos;';
        case '"': return '&quot;';
        default: return c;
        }
    });
}

function commentToXML() {
    const isPinned = this.blockId !== null && this.blockId !== undefined;
    return `<comment id="${this.id}" x="${this.x || 0}" y="${this.y || 0}" w="${this.width || 200}" h="${this.height || 100}" pinned="${isPinned}" minimized="${!!this.minimized}">${xmlEscape(this.text || '')}</comment>`;
}

function variableToXML(isLocal) {
    const local = (isLocal === true || this.isLocal === true);
    return `<variable type="${this.type || ''}" id="${this.id}" islocal="${local}" iscloud="${!!this.isCloud}">${xmlEscape(this.name || '')}</variable>`;
}

// 颜色映射字典（支持中文标准颜色名）
const CHINESE_COLOR_MAP = {
    '红': '#FF0000',
    '红色': '#FF0000',
    '橙': '#FF7F00',
    '橙色': '#FF7F00',
    '黄': '#FFFF00',
    '黄色': '#FFFF00',
    '绿': '#00FF00',
    '绿色': '#00FF00',
    '青': '#00FFFF',
    '青色': '#00FFFF',
    '蓝': '#0000FF',
    '蓝色': '#0000FF',
    '紫': '#8B00FF',
    '紫色': '#8B00FF',
    '黑': '#000000',
    '黑色': '#000000',
    '白': '#FFFFFF',
    '白色': '#FFFFFF'
};

function normalizeColorValue(col) {
    if (typeof col === 'string') {
        const raw = col.trim();
        const clean = SnapXAstBridge.isSingleStringLiteral(raw) ? raw.slice(1, -1).trim() : raw;
        if (Object.prototype.hasOwnProperty.call(CHINESE_COLOR_MAP, clean)) return CHINESE_COLOR_MAP[clean];
        if (/^#[0-9a-f]{6}$/i.test(clean)) return clean;
        if (/^[+-]?\d+$/.test(clean)) {
            const num = Number(clean);
            const hex = (num & 0xFFFFFF).toString(16).padStart(6, '0');
            return `#${hex}`;
        }
        return raw;
    }
    if (typeof col === 'number') {
        const hex = (col & 0xFFFFFF).toString(16).padStart(6, '0');
        return `#${hex}`;
    }
    return '#4C97FF';
}

const BUILT_IN_REPORTERS = new Set([
    '字符数', '字符', '连接', '包含', '绝对值', '平方根', '向下取整', '向上取整', '四舍五入',
    'sin', 'cos', 'tan', 'asin', 'acos', 'atan', 'ln', 'log', 'e^', '10^', 'sqrt', 'abs', 'floor', 'ceiling',
    '列表项', '列表长度', '列表包含', '查找列表编号', '列表内容',
    '碰到', '碰到颜色', '颜色碰到颜色', '到', '回答', '按下键', '鼠标按下', '鼠标x坐标', '鼠标y坐标', '响度', '计时器', '属性', '当前时间', '2000年以来的天数', '用户名',
    'x坐标', 'y坐标', '方向', '造型', '背景', '大小', '音量'
]);

const BUILT_IN_COMMANDS = new Set([
    '移动', '右转', '左转', '转动', '移到', '滑行到', '滑行', '面向角色', '面向方向', '面向', '改变x', '设置x', '设',
    '改变y', '设置y', '碰到边缘就反弹', '设置旋转方式', '说', '思考', '换成造型', '切换造型', '下一个造型',
    '换成背景', '切换背景', '下一个背景', '换成背景并等待', '显示', '隐藏', '设置大小', '改变大小', '设置特效',
    '改变特效', '清除图形特效', '移到最', '移动图层', '移到第', '播放声音', '播放声音等待播完', '停止所有声音',
    '设置音量', '改变音量', '设置音效', '改变音效', '清除音效', '等待', '等待帧', '等待直到', '停止', '创建克隆',
    '克隆', '克隆自己', '删除此克隆体', '删除克隆', '增加计数器', '清空计数器', '询问并等待', '询问', '重置计时器',
    '设置拖动模式', '全部擦除', '落笔', '抬笔', '图章', '盖章', '设置画笔颜色', '设置画笔参数', '改变画笔参数',
    '改变画笔透明度', '设置画笔粗细', '改变画笔粗细', '设置画笔色调', '改变画笔色调', '设置画笔亮度', '改变画笔亮度',
    '广播', '广播并等待', '设置变量', '改变变量', '显示变量', '隐藏变量', '加入列表', '列表添加', '删除列表项',
    '从列表删除', '清空列表', '插入列表项', '替换列表项', '显示列表', '隐藏列表', '调用'
]);

// Track fallback creation without persisting compiler metadata in Scratch projects.
const implicitVariables = new WeakSet();

const isQuotedMediaName = rawArg => /^(?:"(?:[^"\\]|\\.)*"|'(?:[^'\\]|\\.)*'|“[^”]*”)$/.test(rawArg.trim());

export class SnapXAstBridge {
    // A command call consumes its complete argument group. Unlike a reporter,
    // it cannot be the left operand of an expression. Check the source before
    // lowering or touching the VM so editors and direct builds reject it alike.
    static commandSuffixDiagnostics(source) {
        const issues = [];
        let comment = false;
        const text = String(source);
        let row = 0;
        let lineStart = 0;
        while (lineStart <= text.length) {
            const newline = text.indexOf('\n', lineStart);
            const lineEnd = newline < 0 ? text.length : newline;
            const line = text.slice(lineStart, lineEnd);
            if (!comment && /^\s*#/.test(line)) {
                if (newline < 0) break;
                lineStart = newline + 1;
                row++;
                continue;
            }
            const codeParts = [];
            let segmentStart = 0;
            let quote = '';
            let brackets = 0;
            for (let i = 0; i < line.length; i++) {
                const ch = line[i], next = line[i + 1];
                if (comment) {
                    if (ch === '*' && next === '/') {
                        codeParts.push('  ');
                        i++;
                        segmentStart = i + 1;
                        comment = false;
                    }
                } else if (quote) {
                    if (ch === '\\' && next !== undefined) i++;
                    else if (ch === quote) quote = '';
                } else if (brackets) {
                    if (ch === ']') brackets--;
                    else if (ch === '[') brackets++;
                    else if ('"\'“”'.includes(ch)) quote = ch === '“' ? '”' : ch === '”' ? '“' : ch;
                } else if (ch === '/' && next === '*') {
                    codeParts.push(line.slice(segmentStart, i), '  ');
                    i++;
                    segmentStart = i + 1;
                    comment = true;
                } else if (ch === '/' && next === '/') {
                    codeParts.push(line.slice(segmentStart, i));
                    segmentStart = line.length;
                    break;
                } else {
                    if (ch === '[') brackets++;
                    if ('"\'“”'.includes(ch)) quote = ch === '“' ? '”' : ch === '”' ? '“' : ch;
                }
            }
            if (!comment) codeParts.push(line.slice(segmentStart));
            const code = codeParts.join('');
            const call = code.match(/^\s*([^\s()]+)\s*\(/);
            if (call && BUILT_IN_COMMANDS.has(call[1]) && call[1] !== '调用') {
                let depth = 1;
                brackets = 0;
                quote = '';
                for (let i = call[0].length; i < code.length; i++) {
                    const ch = code[i];
                    if (quote) {
                        if (ch === '\\') i++;
                        else if (ch === quote) quote = '';
                    } else if ('"\'“”'.includes(ch)) {
                        quote = ch === '“' ? '”' : ch === '”' ? '“' : ch;
                    } else if (ch === '[') brackets++;
                    else if (ch === ']') brackets--;
                    else if (brackets) continue;
                    else if (ch === '(') depth++;
                    else if (ch === ')' && --depth === 0) {
                        const tail = code.slice(i + 1);
                        if (tail.trim()) issues.push({
                            line: row + 1, column: i + 2 + tail.search(/\S/),
                            severity: 'error', code: 'E020_COMMAND_SUFFIX', can_convert_to_sb3: false,
                            message: '指令「' + call[1] + '」右括号后有多余内容：' + tail.trim() + '；计算请写在参数括号内'
                        });
                        break;
                    }
                }
            }
            if (newline < 0) break;
            lineStart = newline + 1;
            row++;
        }
        return issues;
    }

    static checkImplicitReads(vm) {
        const writes = new Set();
        const reads = new Map();
        const stage = vm.runtime.getTargetForStage();
        for (const target of vm.runtime.targets) {
            for (const block of Object.values(target.blocks._blocks)) {
                const id = block.fields?.VARIABLE?.id || block.fields?.LIST?.id;
                if (!id) continue;
                const variable = target.variables[id] || stage.variables[id];
                if (!implicitVariables.has(variable)) continue;
                if (['data_variable', 'data_showvariable', 'data_showlist',
                    'data_listcontents', 'data_itemoflist', 'data_itemnumoflist',
                    'data_lengthoflist', 'data_listcontainsitem', 'data_replaceitemoflist',
                    'data_deleteoflist'].includes(block.opcode)) {
                    if (!reads.has(variable)) reads.set(variable, new Map());
                    const targets = reads.get(variable);
                    const mutation = ['data_replaceitemoflist', 'data_deleteoflist'].includes(block.opcode);
                    if (!targets.has(target) || !mutation) targets.set(target, mutation);
                }
                // Only append and insert can populate an initially empty list.
                if (['data_setvariableto', 'data_changevariableby', 'control_for_each',
                    'data_addtolist', 'data_insertatlist'].includes(block.opcode)) {
                    writes.add(variable);
                }
            }
        }
        const diagnostics = [];
        for (const [variable, targets] of reads) {
            if (writes.has(variable)) continue;
            const list = variable.type === 'list';
            const message = list ? '读取了未声明且未添加内容的列表「' + variable.name + '」，请检查拼写或先声明列表' :
                '读取了未声明且未赋值的变量「' + variable.name + '」，请检查拼写或先声明变量';
            for (const [target, mutation] of targets) {
                diagnostics.push({target: target.getName(), isStage: target.isStage,
                    kind: list ? 'list' : 'variable', name: variable.name, mutation,
                    message: mutation ? '无法替换或删除未声明且未添加内容的列表「' + variable.name + '」，请检查拼写或先声明列表' : message});
            }
        }
        if (diagnostics.length) {
            const message = diagnostics.map(d => d.target + '：' + d.message).join('\n');
            throw Object.assign(new Error(message), {code: 'E_IMPLICIT_READS', diagnostics});
        }
    }

    static lowerSource(source) {
        const records = [];
        const ranges = [];
        const code = expandRecords(source, undefined, records);
        let checkingLocals = false;
        try {
            const expanded = expandRanges(code, ranges);
            checkingLocals = true;
            return expandLocals(expanded);
        } catch (error) {
            if (Number.isInteger(error.line)) {
                const index = error.line - 1;
                const row = checkingLocals ? (ranges[index] ?? index) : index;
                error.line = (records[row] ?? row) + 1;
            }
            throw error;
        }
    }

    /**
     * 将 Scratch VM 的全部 Target 序列化为规范、整洁的第一公民 SnapX 中文 DSL 代码
     * @param {VM} vm - Scratch VM 实例
     * @returns {string} 完整的 SnapX DSL 源码
     */
    /**
     * 将 Scratch VM 的全部 Target 序列化为规范、纯净的第一公民 SnapX 中文 DSL 代码 (无多余噪音)
     * @param {VM} vm - Scratch VM 实例
     * @returns {string} 完整的 SnapX DSL 源码
     */
    static projectToDsl(vm, {compactLists = false, initial, style = 'legacy'} = {}) {
        if (!vm || !vm.runtime) return "";
        const targets = (vm.runtime.targets || []).filter(t => t.isOriginal !== false);
        const lines = [];
        // Keep serialized initial values, never references to mutable runtime lists.
        const snapshot = (object, read) => {
            if (!initial) return read();
            if (!initial.has(object)) initial.set(object, read());
            return initial.get(object);
        };
        const writeList = (name, items) => {
            // 编辑器与 VM 共享列表；存档仍需完整的初始值。
            if (compactLists && (items.length > 100000 || items.some(item =>
                typeof item === 'string' && item.length > 1000000))) {
                lines.push(`    // 列表 ${JSON.stringify(name)} 共 ${items.length} 项，保留当前工程数据`);
            } else {
                lines.push(`    列表: ${JSON.stringify(name)} = ${JSON.stringify(items)}`);
            }
        };

        const stage = vm.runtime.getTargetForStage();
        const stageWidth = vm.runtime.stageWidth || 480;
        const stageHeight = vm.runtime.stageHeight || 360;

        const stageDsl = stage ? SnapXAstBridge.targetBlocksToDsl(stage, vm) : "";
        const stageCostumes = stage ? (stage.getCostumes() || []) : [];
        const hasCustomStageCostumes = stageCostumes.some(c => c.name !== 'backdrop1');

        if (stage) {
            lines.push("舞台 {");
            if (stageWidth !== 480) lines.push(`    宽度: ${stageWidth}`);
            if (stageHeight !== 360) lines.push(`    高度: ${stageHeight}`);
            stageCostumes.forEach((c, cIdx) => {
                const cleanName = c.name;
                if (c.standardFileName) {
                    lines.push(`    背景: ${JSON.stringify(cleanName)} ("${c.standardFileName}")`);
                } else if (c.md5ext) {
                    lines.push(`    背景: ${JSON.stringify(cleanName)} ("${c.md5ext}")`);
                } else {
                    lines.push(`    背景: ${JSON.stringify(cleanName)}`);
                }
            });

            // 序列化舞台预设全局变量 (Global Variables)
            const stageVars = stage?.variables ? Object.values(stage.variables) : [];
            const stageScalarVars = stageVars.filter(v => v && !v.type && !Array.isArray(v.value));
            stageScalarVars.forEach(v => {
                const vName = Array.isArray(v) ? v[0] : (v.name || '');
                const vVal = Array.isArray(v) ? v[1] : (v.value !== undefined ? v.value : 0);
                if (vName) {
                    lines.push(`    变量: ${JSON.stringify(vName)} = ${snapshot(v, () => JSON.stringify(vVal))}`);
                }
            });

            // 序列化舞台预设非空列表 (Lists)
            const stageListVars = stageVars.filter(v => v && (v.type === 'list' || Array.isArray(v.value)));
            if (stageListVars.length > 0) {
                stageListVars.forEach(l => {
                    const listName = l.name || (Array.isArray(l) ? l[0] : '');
                    const listVal = Array.isArray(l.value) ? l.value : (Array.isArray(l) ? l[1] : []);
                    if (listName) {
                        writeList(listName, snapshot(l, () => listVal.length > 100000 ? listVal : listVal.slice()));
                    }
                });
            } else if (stage?.lists) {
                Object.values(stage.lists).forEach(l => {
                    const listName = Array.isArray(l) ? l[0] : (l.name || '');
                    const listVal = Array.isArray(l) ? l[1] : (l.value || []);
                    if (listName) {
                        writeList(listName, listVal);
                    }
                });
            }
            if (stageDsl) {
                if (lines[lines.length - 1] !== '舞台 {') lines.push("");
                lines.push(stageDsl);
            }

            // 统一在舞台最后输出 Scratch 画布注释
            const stageComments = stage?.comments ? Object.values(stage.comments) : [];
            if (stageComments.length > 0) {
                if (lines[lines.length - 1] !== '舞台 {') lines.push("");
                stageComments.forEach(c => {
                    if (c && c.text && c.text.trim()) {
                        const trimmed = c.text.trim();
                        if (trimmed.includes('\n')) {
                            lines.push(`    /*\n    ${trimmed.split('\n').join('\n    ')}\n    */`);
                        } else {
                            lines.push(`    // ${trimmed}`);
                        }
                    }
                });
            }
            lines.push("}\n");
        }

        targets.forEach(target => {
            if (target.isStage) return;
            const spriteName = target.getName();
            const spriteNameFormatted = formatSpriteName(spriteName);
            lines.push(`角色 ${spriteNameFormatted} {`);

            // 仅在非默认属性时输出元属性，避免无用代码冗余
            const [posX, posY, size, direction] = snapshot(target, () => [
                target.x ?? 0, target.y ?? 0,
                target.size ?? 100, target.direction ?? 90
            ]);

            if (posX !== 0 || posY !== 0) {
                lines.push(`    坐标: (${posX}, ${posY})`);
            }
            if (size !== 100) {
                lines.push(`    大小: ${size}`);
            }
            if (direction !== 90) {
                lines.push(`    方向: ${direction}`);
            }

            const costumes = target.getCostumes() || [];
            costumes.forEach((c, cIdx) => {
                if (typeof c.name === 'string') {
                    const cleanName = c.name;
                    if (c.standardFileName) {
                        lines.push(`    造型: ${JSON.stringify(cleanName)} ("${c.standardFileName}")`);
                    } else if (c.md5ext) {
                        lines.push(`    造型: ${JSON.stringify(cleanName)} ("${c.md5ext}")`);
                    } else {
                        lines.push(`    造型: ${JSON.stringify(cleanName)}`);
                    }
                }
            });

            const sounds = target.getSounds ? target.getSounds() || [] : [];
            sounds.forEach((s, sIdx) => {
                if (typeof s.name === 'string') {
                    const cleanName = s.name;
                    if (s.standardFileName) {
                        lines.push(`    声音: ${JSON.stringify(cleanName)} ("${s.standardFileName}")`);
                    } else if (s.md5ext) {
                        lines.push(`    声音: ${JSON.stringify(cleanName)} ("${s.md5ext}")`);
                    } else {
                        lines.push(`    声音: ${JSON.stringify(cleanName)}`);
                    }
                }
            });

            // 序列化角色局部变量 (Local Variables)
            const targetVars = target?.variables ? Object.values(target.variables) : [];
            const targetScalarVars = targetVars.filter(v => v && !v.type && !Array.isArray(v.value));
            targetScalarVars.forEach(v => {
                const vName = Array.isArray(v) ? v[0] : (v.name || '');
                const vVal = Array.isArray(v) ? v[1] : (v.value !== undefined ? v.value : 0);
                if (vName) {
                    lines.push(`    变量: ${JSON.stringify(vName)} = ${snapshot(v, () => JSON.stringify(vVal))}`);
                }
            });

            // 序列化角色预设非空列表 (Lists)
            const targetListVars = targetVars.filter(v => v && (v.type === 'list' || Array.isArray(v.value)));
            if (targetListVars.length > 0) {
                targetListVars.forEach(l => {
                    const listName = l.name || (Array.isArray(l) ? l[0] : '');
                    const listVal = Array.isArray(l.value) ? l.value : (Array.isArray(l) ? l[1] : []);
                    if (listName) {
                        writeList(listName, snapshot(l, () => listVal.length > 100000 ? listVal : listVal.slice()));
                    }
                });
            } else if (target?.lists) {
                Object.values(target.lists).forEach(l => {
                    const listName = Array.isArray(l) ? l[0] : (l.name || '');
                    const listVal = Array.isArray(l) ? l[1] : (l.value || []);
                    if (listName) {
                        writeList(listName, listVal);
                    }
                });
            }

            const spriteDsl = SnapXAstBridge.targetBlocksToDsl(target, vm);
            if (spriteDsl) {
                if (lines[lines.length - 1] !== `角色 ${spriteNameFormatted} {`) {
                    lines.push("");
                }
                lines.push(spriteDsl);
            }

            lines.push("}\n");
        });

        const __dslOut = lines.join("\n").trim() + "\n"; return style === 'swift' ? formatToSwiftCanonical(__dslOut) : __dslOut;
    }

    /**
     * 将单个 Target 的 Blocks 树转换为纯净 DSL 字符串 (彻底移除 @位置 等 GUI 画布无用坐标)
     */
    static targetBlocksToDsl(target, vm) {
        if (!target || !target.blocks) return "";
        const blocks = target.blocks._blocks;
        const scripts = target.blocks.getScripts();
        const dslSegments = [];

        scripts.forEach(rootBlockId => {
            const rootBlock = blocks[rootBlockId];
            if (!rootBlock || rootBlock.shadow) return;

            const isHat = rootBlock.opcode.startsWith('event_when') ||
                          rootBlock.opcode === 'control_start_as_clone' ||
                          rootBlock.opcode === 'procedures_definition';

            if (isHat) {
                const scriptCode = SnapXAstBridge.blockStackToDsl(rootBlockId, blocks, "    ", target);
                if (scriptCode) {
                    dslSegments.push(scriptCode);
                }
            } else {
                // 非事件积木块/独立堆栈：保留 备用 { ... } 容器包装，明确独立堆栈边界，确保积木块保持连贯相连
                const scriptCode = SnapXAstBridge.blockStackToDsl(rootBlockId, blocks, "        ", target);
                if (scriptCode) {
                    dslSegments.push(`    备用 {\n${scriptCode}\n    }`);
                }
            }
        });

        // 导出未挂载到积木上的独立工作区注释 (Floating Comments)
        const spriteComments = target?.comments ? Object.values(target.comments) : [];
        const unattachedComments = spriteComments.filter(c => c && c.text && (!c.blockId || !blocks[c.blockId]));
        if (unattachedComments.length > 0) {
            unattachedComments.forEach(c => {
                const trimmed = c.text.trim();
                if (trimmed.startsWith('//') || trimmed.startsWith('/*')) {
                    dslSegments.push(`    ${trimmed}`);
                } else if (trimmed.includes('\n')) {
                    dslSegments.push(`    /*\n    ${trimmed.split('\n').join('\n    ')}\n    */`);
                } else {
                    dslSegments.push(`    // ${trimmed}`);
                }
            });
        }

        return dslSegments.join("\n\n");
    }

    /**
     * 判断字符串是否为单一闭合的字符串字面量（避免将 "a" 包含 "b" 或 "x" == "y" 误判为普通字符串）
     */
    static isSingleStringLiteral(raw) {
        if (!raw || raw.length < 2) return false;
        const first = raw[0];
        const last = raw[raw.length - 1];
        if ((first === '"' && last === '"') || (first === "'" && last === "'") || (first === '“' && last === '”')) {
            const closeQuote = first === '“' ? '”' : first;
            let bsCount = 0;
            for (let i = 1; i < raw.length - 1; i++) {
                if (raw[i] === '\\') {
                    bsCount++;
                    continue;
                }
                if (raw[i] === closeQuote && bsCount % 2 === 0) {
                    return false;
                }
                bsCount = 0;
            }
            return true;
        }
        return false;
    }

    /**
     * 准确解析单行代码中的大括号及方括号计数与首个顶层开放大括号位置（严格忽略字符串字面量和注释中的字符）
     */
    static getLineBraceInfo(line, includeBrackets = false) {
        if (!line) return { openBraceIndex: -1, openCount: 0, closeCount: 0 };
        let inQuote = false;
        let quoteChar = '';
        let openBraceIndex = -1;
        let openCount = 0;
        let closeCount = 0;

        for (let i = 0; i < line.length; i++) {
            const ch = line[i];
            if (inQuote) {
                if (ch === quoteChar) {
                    let bsCount = 0;
                    let k = i - 1;
                    while (k >= 0 && line[k] === '\\') {
                        bsCount++;
                        k--;
                    }
                    if (bsCount % 2 === 0) {
                        inQuote = false;
                    }
                }
            } else {
                if (ch === '"' || ch === "'" || ch === '“' || ch === '”') {
                    inQuote = true;
                    quoteChar = ch === '“' ? '”' : ch;
                } else if (ch === '/' && line[i + 1] === '/') {
                    const before = line.substring(0, i).trim();
                    const after = line.substring(i);
                    if (before === '调用' || before === '定义' || before.endsWith(' 调用') || before.endsWith(' 定义') || (before === '' && /^\/+\s*\(/.test(after))) {
                        while (i < line.length && line[i] === '/') i++;
                        i--;
                        continue;
                    }
                    break;
                } else if (ch === '/' && line[i + 1] === '*') {
                    const endIdx = line.indexOf('*/', i + 2);
                    if (endIdx !== -1) {
                        i = endIdx + 1;
                        continue;
                    } else {
                        break;
                    }
                } else if (ch === '{' || (includeBrackets && ch === '[')) {
                    if (openBraceIndex === -1 && ch === '{') openBraceIndex = i;
                    openCount++;
                } else if (ch === '}' || (includeBrackets && ch === ']')) {
                    closeCount++;
                }
            }
        }
        return { openBraceIndex, openCount, closeCount };
    }

    /**
     * 剥离单行代码末尾的行内注释（保护字符串字面量内部的 // 与 /*）
     */
    static stripTrailingComment(line) {
        if (!line) return { text: '', comment: null };
        let inQuote = false;
        let quoteChar = '';
        for (let i = 0; i < line.length; i++) {
            const ch = line[i];
            if (inQuote) {
                if (ch === quoteChar) {
                    let bsCount = 0;
                    let k = i - 1;
                    while (k >= 0 && line[k] === '\\') {
                        bsCount++;
                        k--;
                    }
                    if (bsCount % 2 === 0) {
                        inQuote = false;
                    }
                }
            } else {
                if (ch === '"' || ch === "'" || ch === '“' || ch === '”') {
                    inQuote = true;
                    quoteChar = ch === '“' ? '”' : ch;
                } else if (ch === '/' && line[i + 1] === '/') {
                    const before = line.substring(0, i).trim();
                    const after = line.substring(i);
                    // 1. 如果前面紧跟 "调用" 或 "定义" (如 "调用 //(arg)", "定义 ///(c)")，属于特殊自定义过程名称，不视为注释
                    if (before === '调用' || before === '定义' || before.endsWith(' 调用') || before.endsWith(' 定义')) {
                        while (i < line.length && line[i] === '/') i++;
                        i--;
                        continue;
                    }
                    // 2. 如果行首以 //(...) 或 ///(...) 开头且为调用表达式，不视为注释
                    if (before === '' && /^\/+\s*\(/.test(after)) {
                        while (i < line.length && line[i] === '/') i++;
                        i--;
                        continue;
                    }
                    return { text: line.substring(0, i).trim(), comment: line.substring(i + 2).trim() };
                } else if (ch === '/' && line[i + 1] === '*') {
                    const endIdx = line.indexOf('*/', i + 2);
                    if (endIdx !== -1) {
                        const cmt = line.substring(i + 2, endIdx).trim();
                        const rest = line.substring(0, i) + line.substring(endIdx + 2);
                        return { text: rest.trim(), comment: cmt };
                    } else {
                        return { text: line.substring(0, i).trim(), comment: line.substring(i + 2).trim() };
                    }
                }
            }
        }
        return { text: line.trim(), comment: null };
    }

    /**
     * 规范化自定义积木基础名称（去除 %s/%b/%n 占位符与标点符号，统一用于匹配定义与调用）
     */
    static normalizeProcBaseName(proccode) {
        if (!proccode) return '函数';
        const slashMatch = String(proccode).match(/^(\/+)/);
        const slashPrefix = slashMatch ? slashMatch[1] : '';
        if (slashPrefix && /^[\/\s%snba]+$/.test(String(proccode))) {
            return slashPrefix;
        }
        let clean = String(proccode)
            .replace(/%[snba]/g, '')
            .replace(/[\(\)\[\]\{\}<>=!+*~^#\-:;]/g, '_')
            .replace(/[,，]/g, ' ')
            .replace(/\s+/g, ' ')
            .trim();
        return clean || slashPrefix || '函数';
    }

    /**
     * 安全提取积木字段值 (兼容 Scratch 3.0 VM 对象与 SB3 数组持久化格式)
     */
    static getFieldValue(block, fieldName, defaultVal = '') {
        if (!block || !block.fields) return defaultVal;
        const field = block.fields[fieldName];
        if (!field) return defaultVal;
        if (Array.isArray(field)) {
            return field[0] !== undefined && field[0] !== null ? String(field[0]) : defaultVal;
        }
        if (typeof field === 'object') {
            return field.value !== undefined && field.value !== null ? String(field.value) : defaultVal;
        }
        if (typeof field === 'string' || typeof field === 'number') {
            return String(field);
        }
        return defaultVal;
    }

    /**
     * 安全提取子分支/堆栈 Block ID (兼容 VM inputs.SUBSTACK.block 与 SB3 inputs.SUBSTACK = [2, "id"])
     */
    static getSubstackBlockId(block, inputName) {
        if (!block || !block.inputs) return null;
        const input = block.inputs[inputName];
        if (!input) return null;
        if (typeof input === 'object' && !Array.isArray(input)) {
            return input.block || null;
        }
        if (Array.isArray(input)) {
            if (typeof input[1] === 'string') return input[1];
            if (input[1] && typeof input[1] === 'object' && input[1].id) return input[1].id;
        }
        return null;
    }

    /**
     * 递归遍历积木堆栈生成 DSL (完整保留行前注释、多行注释与行尾注释)
     */
    static blockStackToDsl(blockId, blocks, indent = "    ", target = null) {
        if (!blockId || !blocks[blockId]) return "";
        const block = blocks[blockId];
        const opcode = block.opcode;
        let dsl = "";

        // 提取当前积木的注释
        let leadingComments = [];
        let trailingComment = "";
        if (block._snapxComment) {
            leadingComments = block._snapxComment.leadingComments || [];
            trailingComment = block._snapxComment.trailingComment || "";
        } else if (block.comment && target?.comments && target.comments[block.comment]) {
            const c = target.comments[block.comment];
            if (typeof c?.text === 'string') {
                const lines = c.text.split('\n');
                leadingComments = lines.map(l => (l.startsWith('//') || l.startsWith('/*')) ? l : `// ${l}`);
            }
        } else if (target?.comments) {
            const found = Object.values(target.comments).find(c => c && c.blockId === block.id);
            if (typeof found?.text === 'string') {
                const lines = found.text.split('\n');
                leadingComments = lines.map(l => (l.startsWith('//') || l.startsWith('/*')) ? l : `// ${l}`);
            }
        }

        const leadingPrefix = leadingComments.length > 0 ? leadingComments.map(c => `${indent}${c}\n`).join('') : '';
        let trailingSuffix = '';
        if (trailingComment) {
            const rawComment = trailingComment.trim();
            trailingSuffix = (rawComment.startsWith('//') || rawComment.startsWith('/*')) ? ` ${rawComment}` : ` // ${rawComment}`;
        }

        // 1. 自定义积木定义 (Procedures Definition)
        if (opcode === 'procedures_definition') {
            const customBlockInput = SnapXAstBridge.getSubstackBlockId(block, 'custom_block');
            const protoBlock = customBlockInput ? blocks[customBlockInput] : null;
            let procHeader = '定义 函数()';
            if (protoBlock && protoBlock.mutation) {
                const proccode = protoBlock.mutation.proccode || 'my block';
                const argNames = JSON.parse(protoBlock.mutation.argumentnames || '[]');
                const warp = protoBlock.mutation.warp === 'true' || protoBlock.mutation.warp === true;
                const formattedArgs = argNames.join(', ');
                const cleanProcName = SnapXAstBridge.normalizeProcBaseName(proccode);
                const defaultSimpleProccode = `${cleanProcName} ${argNames.map(a => (a.endsWith('?') || a.includes('?')) ? '%b' : '%s').join(' ')}`.trim();
                const hasCustomProccode = (proccode !== defaultSimpleProccode && proccode !== cleanProcName);
                const proccodeAttr = hasCustomProccode ? ` [proccode: ${JSON.stringify(proccode)}]` : '';
                const warpAttr = warp ? ' [不刷新屏幕]' : '';
                procHeader = `定义 ${cleanProcName}(${formattedArgs})${proccodeAttr}${warpAttr}`;
            }
            const nextCode = SnapXAstBridge.blockStackToDsl(block.next, blocks, indent + "    ", target);
            dsl = `${leadingPrefix}${indent}${procHeader} {${trailingSuffix}\n${nextCode}\n${indent}}`;
            return dsl;
        }

        // 2. 事件头 (Hat Blocks)
        if (opcode === 'event_whenflagclicked') {
            const nextCode = SnapXAstBridge.blockStackToDsl(block.next, blocks, indent + "    ", target);
            return `${leadingPrefix}${indent}当 绿旗被点击 {${trailingSuffix}\n${nextCode}\n${indent}}`;
        }
        if (opcode === 'event_whenthisspriteclicked') {
            const nextCode = SnapXAstBridge.blockStackToDsl(block.next, blocks, indent + "    ", target);
            return `${leadingPrefix}${indent}当 角色被点击 {${trailingSuffix}\n${nextCode}\n${indent}}`;
        }
        if (opcode === 'event_whenstageclicked') {
            const nextCode = SnapXAstBridge.blockStackToDsl(block.next, blocks, indent + "    ", target);
            return `${leadingPrefix}${indent}当 舞台被点击 {${trailingSuffix}\n${nextCode}\n${indent}}`;
        }
        if (opcode === 'control_start_as_clone') {
            const nextCode = SnapXAstBridge.blockStackToDsl(block.next, blocks, indent + "    ", target);
            return `${leadingPrefix}${indent}当 作为克隆体启动 {${trailingSuffix}\n${nextCode}\n${indent}}`;
        }
        if (opcode === 'event_whenbroadcastreceived') {
            const msg = SnapXAstBridge.getFieldValue(block, 'BROADCAST_OPTION', '消息1');
            const nextCode = SnapXAstBridge.blockStackToDsl(block.next, blocks, indent + "    ", target);
            return `${leadingPrefix}${indent}当 收到消息(${JSON.stringify(msg)}) {${trailingSuffix}\n${nextCode}\n${indent}}`;
        }
        if (opcode === 'event_whenkeypressed') {
            const key = SnapXAstBridge.getFieldValue(block, 'KEY_OPTION', 'space');
            const nextCode = SnapXAstBridge.blockStackToDsl(block.next, blocks, indent + "    ", target);
            return `${leadingPrefix}${indent}当 按下键(${JSON.stringify(key)}) {${trailingSuffix}\n${nextCode}\n${indent}}`;
        }
        if (opcode === 'event_whenbackdropswitchesto') {
            const backdrop = SnapXAstBridge.getFieldValue(block, 'BACKDROP', 'backdrop1');
            const nextCode = SnapXAstBridge.blockStackToDsl(block.next, blocks, indent + "    ", target);
            return `${leadingPrefix}${indent}当 背景换成(${JSON.stringify(backdrop)}) {${trailingSuffix}\n${nextCode}\n${indent}}`;
        }
        if (opcode === 'event_whengreaterthan') {
            const menu = SnapXAstBridge.getFieldValue(block, 'WHENGREATERTHANMENU',
                SnapXAstBridge.getFieldValue(block, 'WHENE_GREATER_THAN_MENU', 'LOUDNESS'));
            const val = SnapXAstBridge.getInputValue(block, 'VALUE', blocks) || '10';
            const nextCode = SnapXAstBridge.blockStackToDsl(block.next, blocks, indent + "    ", target);
            return `${leadingPrefix}${indent}当 (${menu} > ${val}) {${trailingSuffix}\n${nextCode}\n${indent}}`;
        }

        // 3. 控制流 (C-Blocks)
        if (opcode === 'control_repeat') {
            const times = SnapXAstBridge.getInputValue(block, 'TIMES', blocks) || '10';
            const subCode = SnapXAstBridge.blockStackToDsl(SnapXAstBridge.getSubstackBlockId(block, 'SUBSTACK'), blocks, indent + "    ", target);
            const nextCode = SnapXAstBridge.blockStackToDsl(block.next, blocks, indent, target);
            dsl = `${leadingPrefix}${indent}重复(${times}) {${trailingSuffix}\n${subCode}\n${indent}}`;
            return nextCode ? `${dsl}\n${nextCode}` : dsl;
        }
        if (opcode === 'control_forever') {
            const subCode = SnapXAstBridge.blockStackToDsl(SnapXAstBridge.getSubstackBlockId(block, 'SUBSTACK'), blocks, indent + "    ", target);
            const nextCode = SnapXAstBridge.blockStackToDsl(block.next, blocks, indent, target);
            dsl = `${leadingPrefix}${indent}重复 {${trailingSuffix}\n${subCode}\n${indent}}`;
            return nextCode ? `${dsl}\n${nextCode}` : dsl;
        }
        if (opcode === 'control_if' || opcode === 'control_if_else') {
            const empty = name => block.inputs[name]?.block === null && !block.inputs[name].shadow;
            const cond = empty('CONDITION') ? '空槽()' : SnapXAstBridge.getInputValue(block, 'CONDITION', blocks) || '假';
            const branch = name => empty(name) ? indent + '    空槽()' : SnapXAstBridge.blockStackToDsl(
                SnapXAstBridge.getSubstackBlockId(block, name), blocks, indent + '    ', target);
            const nextCode = SnapXAstBridge.blockStackToDsl(block.next, blocks, indent, target);
            dsl = leadingPrefix + indent + '如果 (' + cond + ') {' + trailingSuffix + '\n' + branch('SUBSTACK') + '\n' + indent + '}';
            if (opcode === 'control_if_else') dsl += ' 否则 {\n' + branch('SUBSTACK2') + '\n' + indent + '}';
            return nextCode ? dsl + '\n' + nextCode : dsl;
        }
        if (opcode === 'control_repeat_until') {
            const cond = SnapXAstBridge.getInputValue(block, 'CONDITION', blocks) || '假';
            const subCode = SnapXAstBridge.blockStackToDsl(SnapXAstBridge.getSubstackBlockId(block, 'SUBSTACK'), blocks, indent + "    ", target);
            const nextCode = SnapXAstBridge.blockStackToDsl(block.next, blocks, indent, target);
            dsl = `${leadingPrefix}${indent}重复直到 (${cond}) {${trailingSuffix}\n${subCode}\n${indent}}`;
            return nextCode ? `${dsl}\n${nextCode}` : dsl;
        }
        if (opcode === 'control_while') {
            const cond = SnapXAstBridge.getInputValue(block, 'CONDITION', blocks) || '假';
            const subCode = SnapXAstBridge.blockStackToDsl(SnapXAstBridge.getSubstackBlockId(block, 'SUBSTACK'), blocks, indent + "    ", target);
            const nextCode = SnapXAstBridge.blockStackToDsl(block.next, blocks, indent, target);
            dsl = `${leadingPrefix}${indent}当 (${cond}) 重复 {${trailingSuffix}\n${subCode}\n${indent}}`;
            return nextCode ? `${dsl}\n${nextCode}` : dsl;
        }
        if (opcode === 'control_for_each') {
            const varName = SnapXAstBridge.getFieldValue(block, 'VARIABLE', 'i');
            const val = SnapXAstBridge.getInputValue(block, 'VALUE', blocks) || '10';
            const subCode = SnapXAstBridge.blockStackToDsl(SnapXAstBridge.getSubstackBlockId(block, 'SUBSTACK'), blocks, indent + "    ", target);
            const nextCode = SnapXAstBridge.blockStackToDsl(block.next, blocks, indent, target);
            dsl = `${leadingPrefix}${indent}对于 [${varName}] 从 1 到 (${val}) {${trailingSuffix}\n${subCode}\n${indent}}`;
            return nextCode ? `${dsl}\n${nextCode}` : dsl;
        }
        if (opcode === 'control_all_at_once') {
            const subCode = SnapXAstBridge.blockStackToDsl(SnapXAstBridge.getSubstackBlockId(block, 'SUBSTACK'), blocks, indent + "    ", target);
            const nextCode = SnapXAstBridge.blockStackToDsl(block.next, blocks, indent, target);
            dsl = `${leadingPrefix}${indent}同时执行 {${trailingSuffix}\n${subCode}\n${indent}}`;
            return nextCode ? `${dsl}\n${nextCode}` : dsl;
        }

        // 4. 普通语句积木与未知/扩展积木
        const line = SnapXAstBridge.opcodeToDslLine(block, blocks);
        if (!line) {
            return SnapXAstBridge.blockStackToDsl(block.next, blocks, indent, target);
        }

        if (line.startsWith('未知 {') || line.startsWith('未知{')) {
            const subId = SnapXAstBridge.getSubstackBlockId(block, 'SUBSTACK');
            const subCode = subId ? SnapXAstBridge.blockStackToDsl(subId, blocks, indent + "    ", target) : "";
            dsl = `${leadingPrefix}${indent}${line}${trailingSuffix}`;
            if (subCode) {
                dsl += ` {\n${subCode}\n${indent}}`;
            }
            const nextCode = SnapXAstBridge.blockStackToDsl(block.next, blocks, indent, target);
            return nextCode ? `${dsl}\n${nextCode}` : dsl;
        }

        dsl = `${leadingPrefix}${indent}${line}${trailingSuffix}`;
        const nextCode = SnapXAstBridge.blockStackToDsl(block.next, blocks, indent, target);
        return nextCode ? `${dsl}\n${nextCode}` : dsl;
    }

    /**
     * 将单个普通 Command 积木转换为 SnapX DSL 单行语句
     */
    static opcodeToDslLine(block, blocks, {legacySlotKey = false} = {}) {
        if (block.opcode === 'argument_reporter_string_number' || block.opcode === 'argument_reporter_boolean') {
            return SnapXAstBridge.expressionBlockToDsl(block, blocks);
        }
        const opcode = block.opcode;

        // 自定义积木调用 (Procedures Call)
        if (opcode === 'procedures_call') {
            if (block.mutation) {
                const proccode = block.mutation.proccode || 'my block';
                const argIds = JSON.parse(block.mutation.argumentids || '[]');
                const funcName = SnapXAstBridge.normalizeProcBaseName(proccode);
                const argsList = argIds.map(argId => {
                    const slot = block.inputs[argId];
                    if (slot && (Array.isArray(slot) ? slot[1] === null && !slot[2] : slot.block === null && !slot.shadow)) {
                        // 旧版源码把未连接的布尔参数写成 0；只在增量匹配时兼容它。
                        return legacySlotKey ? '0' : '空槽()';
                    }
                    return SnapXAstBridge.getInputValue(block, argId, blocks) || '0';
                });
                const call = `调用 ${funcName}(${argsList.join(', ')})`;
                const value = block.mutation.warp;
                if (value === undefined) return call;
                // 旧工程的调用标记可能与定义不同，只有这种情况才输出额外信息。
                const definition = Object.values(blocks).find(b => b.opcode === 'procedures_prototype' &&
                    b.mutation?.proccode === proccode && blocks[b.parent]?.topLevel);
                const inherited = String(definition?.mutation.warp ?? false);
                if (String(value) === inherited) return call;
                if (value === null) return call + ' [warp: null]';
                return ['true', 'false', 'null'].includes(String(value)) ?
                    call + ' [warp: ' + JSON.stringify(String(value)) + ']' : call;
            }
            return '调用 函数()';
        }

        switch (opcode) {
            // 运动 (Motion)
            case 'motion_movesteps': {
                const steps = SnapXAstBridge.getInputValue(block, 'STEPS', blocks) || '10';
                return `移动(${steps})`;
            }
            case 'motion_turnright': {
                const degrees = SnapXAstBridge.getInputValue(block, 'DEGREES', blocks) || '15';
                return `右转(${degrees})`;
            }
            case 'motion_turnleft': {
                const degrees = SnapXAstBridge.getInputValue(block, 'DEGREES', blocks) || '15';
                return `左转(${degrees})`;
            }
            case 'motion_gotoxy': {
                const x = SnapXAstBridge.getInputValue(block, 'X', blocks) || '0';
                const y = SnapXAstBridge.getInputValue(block, 'Y', blocks) || '0';
                return `移到(${x}, ${y})`;
            }
            case 'motion_goto': {
                const target = SnapXAstBridge.getInputValue(block, 'TO', blocks) || JSON.stringify(SnapXAstBridge.getFieldValue(block, 'TO', '_random_'));
                return `移到(${target})`;
            }
            case 'motion_glideto': {
                const secs = SnapXAstBridge.getInputValue(block, 'SECS', blocks) || '1';
                const target = SnapXAstBridge.getInputValue(block, 'TO', blocks) || JSON.stringify(SnapXAstBridge.getFieldValue(block, 'TO', '_random_'));
                return `滑行到(${target}, ${secs})`;
            }
            case 'motion_glidesecstoxy': {
                const secs = SnapXAstBridge.getInputValue(block, 'SECS', blocks) || '1';
                const x = SnapXAstBridge.getInputValue(block, 'X', blocks) || '0';
                const y = SnapXAstBridge.getInputValue(block, 'Y', blocks) || '0';
                return `滑行(${secs}, ${x}, ${y})`;
            }
            case 'motion_pointindirection': {
                const dir = SnapXAstBridge.getInputValue(block, 'DIRECTION', blocks) || '90';
                return `面向(${dir})`;
            }
            case 'motion_pointtowards': {
                const target = SnapXAstBridge.getInputValue(block, 'TOWARDS', blocks) || JSON.stringify(SnapXAstBridge.getFieldValue(block, 'TOWARDS', '_mouse_'));
                const command = SnapXAstBridge.isSingleStringLiteral(target) ? '面向' : '面向角色';
                return `${command}(${target})`;
            }
            case 'motion_changexby': {
                const dx = SnapXAstBridge.getInputValue(block, 'DX', blocks) || '10';
                return `改变x(${dx})`;
            }
            case 'motion_setx': {
                const x = SnapXAstBridge.getInputValue(block, 'X', blocks) || '0';
                return `设置x(${x})`;
            }
            case 'motion_changeyby': {
                const dy = SnapXAstBridge.getInputValue(block, 'DY', blocks) || '10';
                return `改变y(${dy})`;
            }
            case 'motion_sety': {
                const y = SnapXAstBridge.getInputValue(block, 'Y', blocks) || '0';
                return `设置y(${y})`;
            }
            case 'motion_ifonedgebounce':
                return '碰到边缘就反弹()';
            case 'motion_setrotationstyle': {
                const style = SnapXAstBridge.getFieldValue(block, 'STYLE', 'all around');
                return `设置旋转方式(${JSON.stringify(style)})`;
            }

            // 外观 (Looks)
            case 'looks_say': {
                const msg = SnapXAstBridge.getInputValue(block, 'MESSAGE', blocks) || '""';
                return `说(${msg})`;
            }
            case 'looks_sayforsecs': {
                const msg = SnapXAstBridge.getInputValue(block, 'MESSAGE', blocks) || '""';
                const secs = SnapXAstBridge.getInputValue(block, 'SECS', blocks) || '2';
                return `说(${msg}, ${secs})`;
            }
            case 'looks_think': {
                const msg = SnapXAstBridge.getInputValue(block, 'MESSAGE', blocks) || '""';
                return `思考(${msg})`;
            }
            case 'looks_thinkforsecs': {
                const msg = SnapXAstBridge.getInputValue(block, 'MESSAGE', blocks) || '""';
                const secs = SnapXAstBridge.getInputValue(block, 'SECS', blocks) || '2';
                return `思考(${msg}, ${secs})`;
            }
            case 'looks_switchcostumeto': {
                const costume = SnapXAstBridge.getInputValue(block, 'COSTUME', blocks) || JSON.stringify(SnapXAstBridge.getFieldValue(block, 'COSTUME', 'costume1'));
                return `换成造型(${costume})`;
            }
            case 'looks_nextcostume':
                return '下一个造型()';
            case 'looks_switchbackdropto': {
                const backdrop = SnapXAstBridge.getInputValue(block, 'BACKDROP', blocks) || JSON.stringify(SnapXAstBridge.getFieldValue(block, 'BACKDROP', 'backdrop1'));
                return `换成背景(${backdrop})`;
            }
            case 'looks_nextbackdrop':
                return '下一个背景()';
            case 'looks_switchbackdroptoandwait': {
                const backdrop = SnapXAstBridge.getInputValue(block, 'BACKDROP', blocks) || JSON.stringify(SnapXAstBridge.getFieldValue(block, 'BACKDROP', 'backdrop1'));
                return `换成背景并等待(${backdrop})`;
            }
            case 'looks_changesizeby': {
                const change = SnapXAstBridge.getInputValue(block, 'CHANGE', blocks) || '10';
                return `改变大小(${change})`;
            }
            case 'looks_setsizeto': {
                const size = SnapXAstBridge.getInputValue(block, 'SIZE', blocks) || '100';
                return `设置大小(${size})`;
            }
            case 'looks_changeeffectby': {
                const effect = SnapXAstBridge.getFieldValue(block, 'EFFECT', 'COLOR');
                const change = SnapXAstBridge.getInputValue(block, 'CHANGE', blocks) || '25';
                return `改变特效(${JSON.stringify(effect)}, ${change})`;
            }
            case 'looks_seteffectto': {
                const effect = SnapXAstBridge.getFieldValue(block, 'EFFECT', 'COLOR');
                const val = SnapXAstBridge.getInputValue(block, 'VALUE', blocks) || '0';
                return `设置特效(${JSON.stringify(effect)}, ${val})`;
            }
            case 'looks_cleargraphiceffects':
                return '清除图形特效()';
            case 'looks_show':
                return '显示()';
            case 'looks_hide':
                return '隐藏()';
            case 'looks_gotofrontback': {
                const fb = SnapXAstBridge.getFieldValue(block, 'FRONT_BACK', 'front');
                return `移到最(${JSON.stringify(fb)})`;
            }
            case 'looks_goforwardbackwardlayers': {
                const fb = SnapXAstBridge.getFieldValue(block, 'FORWARD_BACKWARD', 'forward');
                const num = SnapXAstBridge.getInputValue(block, 'NUM', blocks) || '1';
                return `移动图层(${JSON.stringify(fb)}, ${num})`;
            }

            // 声音 (Sound)
            case 'sound_play': {
                const snd = SnapXAstBridge.getInputValue(block, 'SOUND_MENU', blocks) || JSON.stringify(SnapXAstBridge.getFieldValue(block, 'SOUND_MENU', '喵'));
                return `播放声音(${snd})`;
            }
            case 'sound_playuntildone': {
                const snd = SnapXAstBridge.getInputValue(block, 'SOUND_MENU', blocks) || JSON.stringify(SnapXAstBridge.getFieldValue(block, 'SOUND_MENU', '喵'));
                return `播放声音等待播完(${snd})`;
            }
            case 'sound_stopallsounds':
                return '停止所有声音()';
            case 'sound_changeeffectby': {
                const effect = SnapXAstBridge.getFieldValue(block, 'EFFECT', 'PITCH');
                const val = SnapXAstBridge.getInputValue(block, 'VALUE', blocks) || '10';
                return `改变音效(${JSON.stringify(effect)}, ${val})`;
            }
            case 'sound_seteffectto': {
                const effect = SnapXAstBridge.getFieldValue(block, 'EFFECT', 'PITCH');
                const val = SnapXAstBridge.getInputValue(block, 'VALUE', blocks) || '100';
                return `设置音效(${JSON.stringify(effect)}, ${val})`;
            }
            case 'sound_cleareffects':
                return '清除音效()';
            case 'sound_changevolumeby': {
                const val = SnapXAstBridge.getInputValue(block, 'VOLUME', blocks) || '-10';
                return `改变音量(${val})`;
            }
            case 'sound_setvolumeto': {
                const val = SnapXAstBridge.getInputValue(block, 'VOLUME', blocks) || '100';
                return `设置音量(${val})`;
            }

            // 控制 (Control)
            case 'control_wait': {
                const secs = SnapXAstBridge.getInputValue(block, 'DURATION', blocks) || '1';
                return `等待(${secs})`;
            }
            case 'control_wait_until': {
                const cond = SnapXAstBridge.getInputValue(block, 'CONDITION', blocks) || '假';
                return `等待直到(${cond})`;
            }
            case 'control_stop': {
                const opt = SnapXAstBridge.getFieldValue(block, 'STOP_OPTION', 'all');
                return `停止(${JSON.stringify(opt)})`;
            }
            case 'control_create_clone_of': {
                const target = SnapXAstBridge.getInputValue(block, 'CLONE_OPTION', blocks) || JSON.stringify(SnapXAstBridge.getFieldValue(block, 'CLONE_OPTION', '_myself_'));
                return `克隆(${target})`;
            }
            case 'control_delete_this_clone':
                return '删除此克隆体()';
            case 'control_incr_counter':
                return '增加计数器()';
            case 'control_clear_counter':
                return '清空计数器()';

            // 侦测 (Sensing)
            case 'sensing_askandwait': {
                const question = SnapXAstBridge.getInputValue(block, 'QUESTION', blocks) || '"你叫什么名字？"';
                return `询问并等待(${question})`;
            }
            case 'sensing_resettimer':
                return '重置计时器()';
            case 'sensing_setdragmode': {
                const mode = SnapXAstBridge.getFieldValue(block, 'DRAG_MODE', 'draggable');
                return `设置拖动模式(${JSON.stringify(mode)})`;
            }

            // 变量与列表 (Data)
            case 'data_setvariableto': {
                const varName = SnapXAstBridge.getFieldValue(block, 'VARIABLE', '变量');
                const val = SnapXAstBridge.getInputValue(block, 'VALUE', blocks) || '0';
                return `设置变量(${JSON.stringify(varName)}, ${val})`;
            }
            case 'data_changevariableby': {
                const varName = SnapXAstBridge.getFieldValue(block, 'VARIABLE', '变量');
                const val = SnapXAstBridge.getInputValue(block, 'VALUE', blocks) || '1';
                return `改变变量(${JSON.stringify(varName)}, ${val})`;
            }
            case 'data_showvariable': {
                const varName = SnapXAstBridge.getFieldValue(block, 'VARIABLE', '变量');
                return `显示变量(${JSON.stringify(varName)})`;
            }
            case 'data_hidevariable': {
                const varName = SnapXAstBridge.getFieldValue(block, 'VARIABLE', '变量');
                return `隐藏变量(${JSON.stringify(varName)})`;
            }
            case 'data_addtolist': {
                const item = SnapXAstBridge.getInputValue(block, 'ITEM', blocks) || '""';
                const listName = SnapXAstBridge.getFieldValue(block, 'LIST', '列表');
                return `加入列表(${item}, ${JSON.stringify(listName)})`;
            }
            case 'data_deleteoflist': {
                const idx = SnapXAstBridge.getInputValue(block, 'INDEX', blocks) || '1';
                const listName = SnapXAstBridge.getFieldValue(block, 'LIST', '列表');
                return `删除列表项(${idx}, ${JSON.stringify(listName)})`;
            }
            case 'data_deletealloflist': {
                const listName = SnapXAstBridge.getFieldValue(block, 'LIST', '列表');
                return `清空列表(${JSON.stringify(listName)})`;
            }
            case 'data_insertatlist': {
                const item = SnapXAstBridge.getInputValue(block, 'ITEM', blocks) || '""';
                const idx = SnapXAstBridge.getInputValue(block, 'INDEX', blocks) || '1';
                const listName = SnapXAstBridge.getFieldValue(block, 'LIST', '列表');
                return `插入列表项(${item}, ${idx}, ${JSON.stringify(listName)})`;
            }
            case 'data_replaceitemoflist': {
                const idx = SnapXAstBridge.getInputValue(block, 'INDEX', blocks) || '1';
                const item = SnapXAstBridge.getInputValue(block, 'ITEM', blocks) || '""';
                const listName = SnapXAstBridge.getFieldValue(block, 'LIST', '列表');
                return `替换列表项(${idx}, ${JSON.stringify(listName)}, ${item})`;
            }
            case 'data_showlist': {
                const listName = SnapXAstBridge.getFieldValue(block, 'LIST', '列表');
                return `显示列表(${JSON.stringify(listName)})`;
            }
            case 'data_hidelist': {
                const listName = SnapXAstBridge.getFieldValue(block, 'LIST', '列表');
                return `隐藏列表(${JSON.stringify(listName)})`;
            }

            // 广播 (Events)
            case 'event_broadcast':
            case 'event_broadcastandwait': {
                const msg = SnapXAstBridge.getInputValue(block, 'BROADCAST_INPUT', blocks) ??
                    JSON.stringify(SnapXAstBridge.getFieldValue(block, 'BROADCAST_OPTION', '消息1'));
                return (opcode === 'event_broadcast' ? '广播' : '广播并等待') + '(' + msg + ')';
            }

            // 画笔扩展 (Pen Extension)
            case 'pen_clear':
                return '全部擦除()';
            case 'pen_stamp':
                return '图章()';
            case 'pen_penDown':
                return '落笔()';
            case 'pen_penUp':
                return '抬笔()';
            case 'pen_setPenColorToColor': {
                const col = SnapXAstBridge.getInputValue(block, 'COLOR', blocks) || '"#4C97FF"';
                return `设置画笔颜色(${col})`;
            }
            case 'pen_changePenColorParamBy':
            case 'pen_setPenColorParamTo': {
                const change = block.opcode === 'pen_changePenColorParamBy';
                const input = block.inputs?.COLOR_PARAM;
                const menu = blocks?.[input?.block || input?.shadow || input?.[1]];
                const param = menu && menu.opcode !== 'pen_menu_colorParam' ?
                    SnapXAstBridge.getInputValue(block, 'COLOR_PARAM', blocks) :
                    JSON.stringify(SnapXAstBridge.getFieldValue(menu || block, 'colorParam', 'color'));
                const val = SnapXAstBridge.getInputValue(block, 'VALUE', blocks) || (change ? '10' : '50');
                return `${change ? '改变' : '设置'}画笔参数(${param}, ${val})`;
            }
            case 'pen_changePenHueBy': {
                const val = SnapXAstBridge.getInputValue(block, 'HUE', blocks) || '10';
                return `改变画笔色调(${val})`;
            }
            case 'pen_setPenHueToNumber': {
                const val = SnapXAstBridge.getInputValue(block, 'HUE', blocks) || '50';
                return `设置画笔色调(${val})`;
            }
            case 'pen_changePenShadeBy': {
                const val = SnapXAstBridge.getInputValue(block, 'SHADE', blocks) || '10';
                return `改变画笔亮度(${val})`;
            }
            case 'pen_setPenShadeToNumber': {
                const val = SnapXAstBridge.getInputValue(block, 'SHADE', blocks) || '50';
                return `设置画笔亮度(${val})`;
            }
            case 'pen_changePenSizeBy': {
                const val = SnapXAstBridge.getInputValue(block, 'SIZE', blocks) || '1';
                return `改变画笔粗细(${val})`;
            }
            case 'pen_setPenSizeTo': {
                const size = SnapXAstBridge.getInputValue(block, 'SIZE', blocks) || '1';
                return `设置画笔粗细(${size})`;
            }

            default: {
                // 若为孤立放置在工作区的独立表达式/侦测/运算/形参积木
                const expr = SnapXAstBridge.expressionBlockToDsl(block, blocks);
                if (expr) {
                    return expr;
                }
                if (opcode === 'procedures_prototype') {
                    return null;
                }
                return `未知 { 操作码: "${opcode}", id: "${block.id}" }`;
            }
        }
    }

    /**
     * 递归解析输入槽与表达式积木 (数学、逻辑、侦测、变量、列表项、形参)
     */
    static getInputValue(block, inputName, blocks) {
        if (!block || !block.inputs || !block.inputs[inputName]) return null;
        const input = block.inputs[inputName];
        if (inputName === 'COLOR' || inputName === 'COLOR2') {
            const value = Array.isArray(input) ? input[1] : input.block || input.shadow;
            const kind = Array.isArray(value) ? value[0] : blocks?.[value]?.opcode;
            if (kind === 10 || kind === 'text') {
                const text = Array.isArray(value) ? value[1] : blocks[value].fields.TEXT.value;
                return `文本框(${JSON.stringify(text)})`;
            }
        }
        // 旧项目可能用普通数字框代替整数、角度等专用输入框。
        if (block.opcode) {
            const value = Array.isArray(input) ? input[1] : input.block || input.shadow;
            const numeric = Array.isArray(value) ? value[0] === 4 : blocks?.[value]?.opcode === 'math_number';
            if (numeric && SnapXAstBridge.defaultNumberOpcode(block.opcode, inputName) !== 'math_number') {
                const num = Array.isArray(value) ? value[1] : blocks[value].fields.NUM.value;
                return '普通数字(' + JSON.stringify(String(num)) + ')';
            }
        }
        // 列表项默认编译成文本，显式保留原生数字框的原文。
        if (inputName === 'ITEM' && ['data_addtolist', 'data_insertatlist', 'data_replaceitemoflist'].includes(block.opcode)) {
            const value = Array.isArray(input) ? input[1] : input.block || input.shadow;
            const number = Array.isArray(value) ? (value[0] === 4 ? value[1] : undefined) :
                (blocks?.[value]?.opcode === 'math_number' ? blocks[value].fields.NUM.value : undefined);
            if (number !== undefined) return '数字(' + JSON.stringify(String(number)) + ')';
        }

        // 1. SB3 序列化数组格式: [1, [4, "10"]] 或 [2, "blockId"] 或 [3, "blockId", [4, "10"]]
        if (Array.isArray(input)) {
            const valEntry = input[1];
            if (Array.isArray(valEntry)) {
                const primType = valEntry[0];
                const primVal = valEntry[1];
                if (primType >= 4 && primType <= 8) {
                    return primVal === '' ? '数字("")' : String(primVal ?? '0');
                }
                if (primType === 9) return JSON.stringify(String(primVal || '#4C97FF'));
                if (primType === 10) {
                    const str = String(primVal !== undefined && primVal !== null ? primVal : '');
                    return JSON.stringify(str);
                }
                if (primType === 11) return JSON.stringify(String(primVal || '消息1'));
                if (primType === 12) return `[${primVal || '变量'}]`;
                if (primType === 13) return `[${primVal || '列表'}]`;
            }

            let targetBlockId = null;
            if (typeof valEntry === 'string') {
                targetBlockId = valEntry;
            } else if (typeof input[1] === 'string') {
                targetBlockId = input[1];
            }

            if (targetBlockId && blocks && blocks[targetBlockId]) {
                return SnapXAstBridge.expressionBlockToDsl(blocks[targetBlockId], blocks);
            }

            // [3, "targetId", [4, "10"]] 影子回退
            if (input.length >= 3 && Array.isArray(input[2])) {
                return SnapXAstBridge.getInputValue({inputs: {[inputName]: [1, input[2]]}}, inputName, blocks);
            }
            return null;
        }

        // 2. VM 运行时对象格式: { block: "id", shadow: "id" }
        const targetBlockId = input.block || input.shadow;
        if (!targetBlockId) return null;
        const targetBlock = blocks ? blocks[targetBlockId] : null;
        if (!targetBlock) return null;

        return SnapXAstBridge.expressionBlockToDsl(targetBlock, blocks);
    }

    /**
     * 将单个表达式积木转换为 SnapX DSL 表达式字符串
     */
    static expressionBlockToDsl(targetBlock, blocks) {
        if (!targetBlock) return null;
        const opcode = targetBlock.opcode;

        // 1. 常量字面量
        if (opcode === 'math_number' || opcode === 'math_whole_number' || opcode === 'math_positive_number' || opcode === 'math_integer' || opcode === 'math_angle' || opcode === 'math_number_positive') {
            // 空数字框必须生成非空源码，否则上层会套用缺省值。
            const num = SnapXAstBridge.getFieldValue(targetBlock, 'NUM', '0');
            return num === '' ? '数字("")' : num;
        }
        if (opcode === 'text') {
            const val = SnapXAstBridge.getFieldValue(targetBlock, 'TEXT', '');
            return JSON.stringify(val);
        }
        if (opcode === 'colour_picker') {
            return JSON.stringify(SnapXAstBridge.getFieldValue(targetBlock, 'COLOUR', '#4C97FF'));
        }
        if (opcode === 'event_broadcast_menu') {
            return JSON.stringify(SnapXAstBridge.getFieldValue(targetBlock, 'BROADCAST_OPTION', '消息1'));
        }
        if (opcode === 'looks_costume') {
            return JSON.stringify(SnapXAstBridge.getFieldValue(targetBlock, 'COSTUME', 'costume1'));
        }
        if (opcode === 'looks_backdrops') {
            return JSON.stringify(SnapXAstBridge.getFieldValue(targetBlock, 'BACKDROP', 'backdrop1'));
        }
        if (opcode === 'sound_sounds_menu') {
            return JSON.stringify(SnapXAstBridge.getFieldValue(targetBlock, 'SOUND_MENU', '喵'));
        }
        if (opcode === 'sensing_touchingobjectmenu') {
            return JSON.stringify(SnapXAstBridge.getFieldValue(targetBlock, 'TOUCHINGOBJECTMENU', '_mouse_'));
        }
        if (opcode === 'sensing_distancetomenu') {
            return JSON.stringify(SnapXAstBridge.getFieldValue(targetBlock, 'DISTANCETOMENU', '_mouse_'));
        }
        if (opcode === 'sensing_keyoptions') {
            return JSON.stringify(SnapXAstBridge.getFieldValue(targetBlock, 'KEY_OPTION', 'space'));
        }
        if (opcode === 'sensing_of_object_menu') {
            return JSON.stringify(SnapXAstBridge.getFieldValue(targetBlock, 'OBJECT', '_stage_'));
        }
        if (opcode === 'control_create_clone_of_menu') {
            return JSON.stringify(SnapXAstBridge.getFieldValue(targetBlock, 'CLONE_OPTION', '_myself_'));
        }
        if (opcode === 'motion_goto_menu' || opcode === 'motion_glideto_menu') {
            return JSON.stringify(SnapXAstBridge.getFieldValue(targetBlock, 'TO', '_random_'));
        }
        if (opcode === 'motion_pointtowards_menu') {
            return JSON.stringify(SnapXAstBridge.getFieldValue(targetBlock, 'TOWARDS', '_mouse_'));
        }

        // 2. 变量与列表读取
        if (opcode === 'data_variable') {
            return `[${SnapXAstBridge.getFieldValue(targetBlock, 'VARIABLE', '变量')}]`;
        }
        if (opcode === 'data_listcontents') {
            const listName = SnapXAstBridge.getFieldValue(targetBlock, 'LIST', '列表');
            return `列表内容(${JSON.stringify(listName)})`;
        }
        if (opcode === 'data_itemoflist') {
            const idx = SnapXAstBridge.getInputValue(targetBlock, 'INDEX', blocks) || '1';
            const listName = SnapXAstBridge.getFieldValue(targetBlock, 'LIST', '列表');
            return `列表项(${idx}, ${JSON.stringify(listName)})`;
        }
        if (opcode === 'data_itemnumoflist') {
            const item = SnapXAstBridge.getInputValue(targetBlock, 'ITEM', blocks) || '""';
            const listName = SnapXAstBridge.getFieldValue(targetBlock, 'LIST', '列表');
            return `查找列表编号(${item}, ${JSON.stringify(listName)})`;
        }
        if (opcode === 'data_lengthoflist') {
            const listName = SnapXAstBridge.getFieldValue(targetBlock, 'LIST', '列表');
            return `列表长度(${JSON.stringify(listName)})`;
        }
        if (opcode === 'data_listcontainsitem') {
            const item = SnapXAstBridge.getInputValue(targetBlock, 'ITEM', blocks) || '""';
            const listName = SnapXAstBridge.getFieldValue(targetBlock, 'LIST', '列表');
            return `列表包含(${JSON.stringify(listName)}, ${item})`;
        }

        // 3. 自定义积木形参读取
        if (opcode === 'argument_reporter_string_number' || opcode === 'argument_reporter_boolean') {
            const name = SnapXAstBridge.getFieldValue(targetBlock, 'VALUE', 'arg');
            const boolean = opcode === 'argument_reporter_boolean';
            // 备用脚本和脱离定义的形参不能由函数作用域推断类型。
            let root = targetBlock;
            const seen = new Set();
            while (blocks?.[root.parent] && !seen.has(root.id)) {
                seen.add(root.id);
                root = blocks[root.parent];
            }
            const proto = blocks?.[root.inputs?.custom_block?.block];
            const declared = JSON.parse(proto?.mutation?.argumentnames || '[]').includes(name);
            if (!targetBlock.topLevel && ((declared && boolean === (name.includes('?') || name.endsWith('？'))) ||
                (boolean && ['is compiled?', 'warp?', 'is TurboWarp?'].includes(name)))) return name;
            return (boolean ? '布尔形参(' : '形参(') + JSON.stringify(name) + ')';
        }

        // 4. 二元运算
        if (opcode === 'operator_add') {
            const num1 = SnapXAstBridge.getInputValue(targetBlock, 'NUM1', blocks) || '0';
            const num2 = SnapXAstBridge.getInputValue(targetBlock, 'NUM2', blocks) || '0';
            return `(${num1} + ${num2})`;
        }
        if (opcode === 'operator_subtract') {
            const num1 = SnapXAstBridge.getInputValue(targetBlock, 'NUM1', blocks) || '0';
            const num2 = SnapXAstBridge.getInputValue(targetBlock, 'NUM2', blocks) || '0';
            return `(${num1} - ${num2})`;
        }
        if (opcode === 'operator_multiply') {
            const num1 = SnapXAstBridge.getInputValue(targetBlock, 'NUM1', blocks) || '0';
            const num2 = SnapXAstBridge.getInputValue(targetBlock, 'NUM2', blocks) || '0';
            return `(${num1} * ${num2})`;
        }
        if (opcode === 'operator_divide') {
            const num1 = SnapXAstBridge.getInputValue(targetBlock, 'NUM1', blocks) || '0';
            const num2 = SnapXAstBridge.getInputValue(targetBlock, 'NUM2', blocks) || '1';
            return `(${num1} / ${num2})`;
        }
        if (opcode === 'operator_lt') {
            const op1 = SnapXAstBridge.getInputValue(targetBlock, 'OPERAND1', blocks) || '0';
            const op2 = SnapXAstBridge.getInputValue(targetBlock, 'OPERAND2', blocks) || '0';
            return `(${op1} < ${op2})`;
        }
        if (opcode === 'operator_equals') {
            const op1 = SnapXAstBridge.getInputValue(targetBlock, 'OPERAND1', blocks) || '0';
            const op2 = SnapXAstBridge.getInputValue(targetBlock, 'OPERAND2', blocks) || '0';
            return `(${op1} = ${op2})`;
        }
        if (opcode === 'operator_gt') {
            const op1 = SnapXAstBridge.getInputValue(targetBlock, 'OPERAND1', blocks) || '0';
            const op2 = SnapXAstBridge.getInputValue(targetBlock, 'OPERAND2', blocks) || '0';
            return `(${op1} > ${op2})`;
        }
        if (opcode === 'operator_and' || opcode === 'operator_or') {
            const op1 = SnapXAstBridge.getInputValue(targetBlock, 'OPERAND1', blocks) || '假';
            const op2 = SnapXAstBridge.getInputValue(targetBlock, 'OPERAND2', blocks) || '假';
            return '(' + op1 + (opcode === 'operator_and' ? ' 与 ' : ' 或 ') + op2 + ')';
        }
        if (opcode === 'operator_not') {
            const op = SnapXAstBridge.getInputValue(targetBlock, 'OPERAND', blocks) || '假';
            return `(非 ${op})`;
        }

        // 5. 字符串与数学运算
        if (opcode === 'operator_random') {
            const from = SnapXAstBridge.getInputValue(targetBlock, 'FROM', blocks) || '1';
            const to = SnapXAstBridge.getInputValue(targetBlock, 'TO', blocks) || '10';
            return `随机数(${from}, ${to})`;
        }
        if (opcode === 'operator_join') {
            const s1 = SnapXAstBridge.getInputValue(targetBlock, 'STRING1', blocks) || '""';
            const s2 = SnapXAstBridge.getInputValue(targetBlock, 'STRING2', blocks) || '""';
            return `连接(${s1}, ${s2})`;
        }
        if (opcode === 'operator_letter_of') {
            const l = SnapXAstBridge.getInputValue(targetBlock, 'LETTER', blocks) || '1';
            const s = SnapXAstBridge.getInputValue(targetBlock, 'STRING', blocks) || '""';
            return `字符(${l}, ${s})`;
        }
        if (opcode === 'operator_length') {
            const str = SnapXAstBridge.getInputValue(targetBlock, 'STRING', blocks) || '""';
            return `字符数(${str})`;
        }
        if (opcode === 'operator_contains') {
            const s1 = SnapXAstBridge.getInputValue(targetBlock, 'STRING1', blocks) || '""';
            const s2 = SnapXAstBridge.getInputValue(targetBlock, 'STRING2', blocks) || '""';
            return `包含(${s1}, ${s2})`;
        }
        if (opcode === 'operator_mod') {
            const num1 = SnapXAstBridge.getInputValue(targetBlock, 'NUM1', blocks) || '0';
            const num2 = SnapXAstBridge.getInputValue(targetBlock, 'NUM2', blocks) || '1';
            return `(${num1} % ${num2})`;
        }
        if (opcode === 'operator_round') {
            const num = SnapXAstBridge.getInputValue(targetBlock, 'NUM', blocks) || '0';
            return `四舍五入(${num})`;
        }
        if (opcode === 'operator_mathop') {
            const op = SnapXAstBridge.getFieldValue(targetBlock, 'OPERATOR', 'sqrt');
            const num = SnapXAstBridge.getInputValue(targetBlock, 'NUM', blocks) || '9';
            return `${op}(${num})`;
        }

        // 6. 侦测返回值 (Sensing Reporters)
        if (opcode === 'sensing_touchingobject') {
            const obj = SnapXAstBridge.getInputValue(targetBlock, 'TOUCHINGOBJECTMENU', blocks) || JSON.stringify(SnapXAstBridge.getFieldValue(targetBlock, 'TOUCHINGOBJECTMENU', '_mouse_'));
            return `碰到(${obj})`;
        }
        if (opcode === 'sensing_touchingcolor') {
            const col = SnapXAstBridge.getInputValue(targetBlock, 'COLOR', blocks) || '"#000000"';
            return `碰到颜色(${col})`;
        }
        if (opcode === 'sensing_coloristouchingcolor') {
            const c1 = SnapXAstBridge.getInputValue(targetBlock, 'COLOR', blocks) || '"#000000"';
            const c2 = SnapXAstBridge.getInputValue(targetBlock, 'COLOR2', blocks) || '"#FFFFFF"';
            return `颜色碰到颜色(${c1}, ${c2})`;
        }
        if (opcode === 'sensing_distanceto') {
            const obj = SnapXAstBridge.getInputValue(targetBlock, 'DISTANCETOMENU', blocks) || JSON.stringify(SnapXAstBridge.getFieldValue(targetBlock, 'DISTANCETOMENU', '_mouse_'));
            return `到(${obj})的距离`;
        }
        if (opcode === 'sensing_answer') return '回答()';
        if (opcode === 'sensing_keypressed') {
            const key = SnapXAstBridge.getInputValue(targetBlock, 'KEY_OPTION', blocks) || JSON.stringify(SnapXAstBridge.getFieldValue(targetBlock, 'KEY_OPTION', 'space'));
            return `按下键(${key})`;
        }
        if (opcode === 'sensing_mousedown') return '鼠标按下()';
        if (opcode === 'sensing_mousex') return '鼠标x坐标()';
        if (opcode === 'sensing_mousey') return '鼠标y坐标()';
        if (opcode === 'sensing_loudness') return '响度()';
        if (opcode === 'sensing_timer') return '计时器()';
        if (opcode === 'sensing_of') {
            const prop = SnapXAstBridge.getFieldValue(targetBlock, 'PROPERTY', 'x position');
            const obj = SnapXAstBridge.getInputValue(targetBlock, 'OBJECT', blocks) || JSON.stringify(SnapXAstBridge.getFieldValue(targetBlock, 'OBJECT', '_stage_'));
            return `属性(${JSON.stringify(prop)}, ${obj})`;
        }
        if (opcode === 'sensing_current') {
            const menu = SnapXAstBridge.getFieldValue(targetBlock, 'CURRENTMENU', 'YEAR');
            return `当前时间(${JSON.stringify(menu)})`;
        }
        if (opcode === 'sensing_dayssince2000') return '2000年以来的天数()';
        if (opcode === 'sensing_username') return '用户名()';

        // 7. 运动与外观与声音侦测
        if (opcode === 'motion_xposition') return 'x坐标()';
        if (opcode === 'motion_yposition') return 'y坐标()';
        if (opcode === 'motion_direction') return '方向()';
        if (opcode === 'looks_costumenumbername') {
            const menu = SnapXAstBridge.getFieldValue(targetBlock, 'NUMBER_NAME', 'number');
            return `造型(${JSON.stringify(menu)})`;
        }
        if (opcode === 'looks_backdropnumbername') {
            const menu = SnapXAstBridge.getFieldValue(targetBlock, 'NUMBER_NAME', 'number');
            return `背景(${JSON.stringify(menu)})`;
        }
        if (opcode === 'looks_size') return '大小()';
        if (opcode === 'sound_volume') return '音量()';

        return null;
    }

    /**
     * 检查目标 Target 或 Stage 上是否已存在指定名称的变量
     */
    static hasVariable(target, name, vm = null) {
        if (!name) return false;
        const cleanName = name.replace(/^\[|\]$/g, '').trim();
        const stage = (vm && vm.runtime) ? vm.runtime.getTargetForStage() : null;
        if (target?.lookupVariableByNameAndType && target.lookupVariableByNameAndType(cleanName, '')) return true;
        if (target && target.variables) {
            for (const tv of Object.values(target.variables)) {
                if (!tv?.type && (Array.isArray(tv) ? tv[0] : tv?.name) === cleanName) return true;
            }
        }
        if (stage && stage !== target) {
            if (stage.lookupVariableByNameAndType && stage.lookupVariableByNameAndType(cleanName, '')) return true;
            if (stage.variables) {
                for (const sv of Object.values(stage.variables)) {
                    if (!sv?.type && (Array.isArray(sv) ? sv[0] : sv?.name) === cleanName) return true;
                }
            }
        }
        return false;
    }

    /**
     * 检查目标 Target 或 Stage 上是否已存在指定名称的列表
     */
    static hasList(target, name, vm = null) {
        if (!name) return false;
        const cleanName = name.replace(/^\[|\]$/g, '').trim();
        const stage = (vm && vm.runtime) ? vm.runtime.getTargetForStage() : null;
        if (target?.lookupVariableByNameAndType && target.lookupVariableByNameAndType(cleanName, 'list')) return true;
        if (target && target.lists) {
            for (const tl of Object.values(target.lists)) {
                if ((Array.isArray(tl) ? tl[0] : tl?.name) === cleanName) return true;
            }
        }
        if (target && target.variables) {
            for (const tv of Object.values(target.variables)) {
                const isList = tv?.type === 'list' || Array.isArray(tv?.value) || Array.isArray(tv);
                if ((Array.isArray(tv) ? tv[0] : tv?.name) === cleanName && isList) return true;
            }
        }
        if (stage && stage !== target) {
            if (stage.lookupVariableByNameAndType && stage.lookupVariableByNameAndType(cleanName, 'list')) return true;
            if (stage.lists) {
                for (const sl of Object.values(stage.lists)) {
                    if ((Array.isArray(sl) ? sl[0] : sl?.name) === cleanName) return true;
                }
            }
            if (stage.variables) {
                for (const sv of Object.values(stage.variables)) {
                    const isList = sv?.type === 'list' || Array.isArray(sv?.value) || Array.isArray(sv);
                    if ((Array.isArray(sv) ? sv[0] : sv?.name) === cleanName && isList) return true;
                }
            }
        }
        return false;
    }

    /**
     * 确保目标 Target 或 Stage 上存在指定变量并返回其对象引用
     */
    static getOrCreateVariable(target, name, vm = null) {
        if (!name) return { id: generateId('var'), name: '变量', type: '' };
        const cleanName = name.replace(/^\[|\]$/g, '').trim();
        const stage = (vm && vm.runtime) ? vm.runtime.getTargetForStage() : null;

        // 1. 局部变量优先查找
        let v = target?.lookupVariableByNameAndType ? target.lookupVariableByNameAndType(cleanName, '') : null;
        if (!v && target && target.variables) {
            for (const [id, tv] of Object.entries(target.variables)) {
                const tvName = Array.isArray(tv) ? tv[0] : tv?.name;
                if (!tv?.type && tvName === cleanName) {
                    v = { id, name: cleanName, type: '' };
                    break;
                }
            }
        }

        // 2. 舞台全局变量查找
        if (!v && stage && stage !== target) {
            if (stage.lookupVariableByNameAndType) {
                v = stage.lookupVariableByNameAndType(cleanName, '');
            }
            if (!v && stage.variables) {
                for (const [id, sv] of Object.entries(stage.variables)) {
                    const svName = Array.isArray(sv) ? sv[0] : sv?.name;
                    if (!sv?.type && svName === cleanName) {
                        v = { id, name: cleanName, type: '' };
                        break;
                    }
                }
            }
        }

        if (v && v.id) {
            const vName = v.name || (Array.isArray(v) ? v[0] : cleanName);
            return { id: v.id, name: vName, type: '' };
        }

        // 3. Scratch 3.0 / TurboWarp 规范：未显式声明为私有的变量默认存入 Stage 作为全局变量
        const holder = stage || target;
        const id = generateId('var');
        if (holder && holder.createVariable) {
            holder.createVariable(id, cleanName, '', false);
            if (holder.variables?.[id]) implicitVariables.add(holder.variables[id]);
        }
        return { id, name: cleanName, type: '' };
    }

    /**
     * 确保目标 Target 或 Stage 上存在指定列表并返回其对象引用
     */
    static getOrCreateList(target, name, vm = null, detached = false) {
        if (!name) return { id: generateId('list'), name: '列表', type: 'list' };
        const cleanName = name.replace(/^\[|\]$/g, '').trim();
        const stage = (vm && vm.runtime) ? vm.runtime.getTargetForStage() : null;

        // 1. 局部列表优先查找
        let l = target?.lookupVariableByNameAndType ? target.lookupVariableByNameAndType(cleanName, 'list') : null;
        if (!l && target && target.lists) {
            for (const [id, tl] of Object.entries(target.lists)) {
                const tlName = Array.isArray(tl) ? tl[0] : tl?.name;
                if (tlName === cleanName) {
                    l = { id, name: cleanName, type: 'list' };
                    break;
                }
            }
        }
        if (!l && target && target.variables) {
            for (const [id, tv] of Object.entries(target.variables)) {
                const tvName = Array.isArray(tv) ? tv[0] : tv?.name;
                const isList = tv?.type === 'list' || Array.isArray(tv?.value) || Array.isArray(tv);
                if (tvName === cleanName && isList) {
                    l = { id, name: cleanName, type: 'list' };
                    break;
                }
            }
        }

        // 2. 舞台全局列表查找
        if (!l && stage && stage !== target) {
            if (stage.lookupVariableByNameAndType) {
                l = stage.lookupVariableByNameAndType(cleanName, 'list');
            }
            if (!l && stage.lists) {
                for (const [id, sl] of Object.entries(stage.lists)) {
                    const slName = Array.isArray(sl) ? sl[0] : sl?.name;
                    if (slName === cleanName) {
                        l = { id, name: cleanName, type: 'list' };
                        break;
                    }
                }
            }
            if (!l && stage.variables) {
                for (const [id, sv] of Object.entries(stage.variables)) {
                    const svName = Array.isArray(sv) ? sv[0] : sv?.name;
                    const isList = sv?.type === 'list' || Array.isArray(sv?.value) || Array.isArray(sv);
                    if (svName === cleanName && isList) {
                        l = { id, name: cleanName, type: 'list' };
                        break;
                    }
                }
            }
        }

        if (l && l.id) {
            const lName = l.name || (Array.isArray(l) ? l[0] : cleanName);
            return { id: l.id, name: lName, type: 'list' };
        }

        // 散落的读取积木可能来自另一个角色，不能据此向舞台添加列表。
        if (detached) return { id: cleanName, name: cleanName, type: 'list' };

        // 3. Scratch 3.0 / TurboWarp 规范：未显式声明为私有的列表默认存入 Stage 作为全局列表
        const holder = stage || target;
        const id = generateId('list');
        if (holder && holder.createVariable) {
            holder.createVariable(id, cleanName, 'list', false);
            if (holder.variables?.[id]) implicitVariables.add(holder.variables[id]);
        }
        return { id, name: cleanName, type: 'list' };
    }

    /**
     * 确保 Stage 或 Target 上存在指定广播消息变量并返回其对象引用
     */
    static getOrCreateBroadcast(target, vm, name) {
        if (!name) return { id: generateId('broad'), name: '消息1', type: 'broadcast_msg' };
        const cleanName = name.replace(/^["'“]|["'”]$/g, '').trim();
        const stage = (vm && vm.runtime) ? vm.runtime.getTargetForStage() : target;
        const holder = stage || target;
        if (!holder) return { id: generateId('broad'), name: cleanName, type: 'broadcast_msg' };
        const declared = Object.values(holder.variables || {}).find(variable =>
            variable.type === 'broadcast_msg' && variable.name === cleanName);
        const b = declared || (holder.lookupBroadcastByInputValue ? holder.lookupBroadcastByInputValue(cleanName) : null);
        if (!b || !b.id) {
            const id = generateId('broad');
            if (holder.createVariable) {
                holder.createVariable(id, cleanName, 'broadcast_msg', false);
            }
            return { id, name: cleanName, type: 'broadcast_msg' };
        }
        const bName = b.name || (Array.isArray(b) ? b[0] : cleanName);
        return { id: b.id, name: bName, type: 'broadcast_msg' };
    }

    /**
     * 将 SnapX 中文 DSL 源码完整解析并应用到 Scratch VM Targets 积木区，保留角色资源与多角色完整性
     * @param {VM} vm - Scratch VM 实例
     * @param {string} dslCode - SnapX 中文 DSL 源码
     */
    static async applyDslToProject(vm, dslCode, {previous, initial, prepared} = {}) {
        const suffix = SnapXAstBridge.commandSuffixDiagnostics(dslCode)[0] ||
            (prepared && SnapXAstBridge.commandSuffixDiagnostics(prepared)[0]);
        if (suffix) throw Object.assign(new Error('源码语法错误：第 ' + suffix.line +
            ' 行，第 ' + suffix.column + ' 列：' + suffix.message), {
            line: suffix.line, column: suffix.column, code: suffix.code, detail: suffix.message
        });
        dslCode = prepared ?? SnapXAstBridge.lowerSource(dslCode);
        // 全量前端硬门禁：除旧测试/历史工程可能存在的隐式变量与跨文件目标外，所有 error 级语法/语义错误一律在编译前拒绝，绝不生成错误积木
        const extSprites = vm?.runtime?.targets?.filter(t => t.isOriginal !== false && !t.isStage).map(t => t.getName()) || [];
        const extStage = vm?.runtime?.getTargetForStage?.();
        const extStageVars = extStage ? Object.values(extStage.variables || {}).filter(v => v.type === '').map(v => v.name) : [];
        const extStageLists = extStage ? Object.values(extStage.variables || {}).filter(v => v.type === 'list').map(v => v.name) : [];
        const extTargetVars = new Map();
        const extTargetLists = new Map();
        for (const t of vm?.runtime?.targets || []) {
            if (t.isOriginal === false || t.isStage) continue;
            extTargetVars.set(t.getName(), Object.values(t.variables || {}).filter(v => v.type === '').map(v => v.name));
            extTargetLists.set(t.getName(), Object.values(t.variables || {}).filter(v => v.type === 'list').map(v => v.name));
        }
        const feDiags = validateProgram(dslCode, {
            externalSprites: extSprites.length ? extSprites : null,
            externalVars: { stage: extStageVars, target: extTargetVars },
            externalLists: { stage: extStageLists, target: extTargetLists },
            strictUnknownVars: true,
            strictSprites: true
        });
        const hardErr = feDiags.find(d => d.severity === 'error');
        if (hardErr) throw Object.assign(new Error('源码语法错误：第 ' + hardErr.line +
            ' 行，第 ' + hardErr.column + ' 列：' + hardErr.message), {
            line: hardErr.line, column: hardErr.column, code: hardErr.code, detail: hardErr.message
        });
        if (previous) previous = SnapXAstBridge.lowerSource(previous);
        if (!vm || !vm.runtime || typeof dslCode !== 'string' || !dslCode.trim()) {
            throw new TypeError('编译需要有效的 Scratch VM 和非空 SnapX 代码');
        }

        // 自动检测并挂载所需官方扩展（如画笔扩展），避免执行未加载扩展原语时崩溃
        if (dslCode.includes('落笔') || dslCode.includes('全部擦除') || dslCode.includes('抬笔') || dslCode.includes('图章') || dslCode.includes('画笔')) {
            if (vm.extensionManager && typeof vm.extensionManager.isExtensionLoaded === 'function') {
                if (!vm.extensionManager.isExtensionLoaded('pen') && typeof vm.extensionManager.loadExtensionURL === 'function') {
                    try {
                        await vm.extensionManager.loadExtensionURL('pen');
                    } catch (e) {
                        // 允许在无头测试环境中安全忽略
                    }
                }
            }
        }

        // 同步确保存在默认舞台与默认角色 Target，满足纯 VM 单元测试、CLI 自动化与无头运行环境
        let stageTarget = vm.runtime.getTargetForStage();

        if (!stageTarget && typeof vm.loadProject === 'function') {
            try {
                const emptyProject = {
                    targets: [
                        {
                            isStage: true,
                            name: "舞台",
                            variables: {},
                            lists: {},
                            broadcasts: {},
                            blocks: {},
                            comments: {},
                            currentCostume: 0,
                            costumes: [{
                                assetId: "cd21514d0531e18de4e585e29e7145fe",
                                name: "背景1",
                                dataFormat: "svg",
                                rotationCenterX: 240,
                                rotationCenterY: 180
                            }],
                            sounds: [],
                            volume: 100,
                            layerOrder: 0
                        },
                        {
                            isStage: false,
                            name: "角色1",
                            variables: {},
                            lists: {},
                            broadcasts: {},
                            blocks: {},
                            comments: {},
                            currentCostume: 0,
                            costumes: [{
                                assetId: "bcf454cbd866ee35a45ced7ffc4e1494",
                                name: "造型1",
                                dataFormat: "svg",
                                rotationCenterX: 48,
                                rotationCenterY: 50
                            }],
                            sounds: [],
                            volume: 100,
                            visible: true,
                            x: 0,
                            y: 0,
                            size: 100,
                            direction: 90,
                            draggable: false,
                            rotationStyle: "all around"
                        }
                    ],
                    monitors: [],
                    extensions: [],
                    meta: { semver: "3.0.0" }
                };
                await vm.loadProject(JSON.stringify(emptyProject));
            } catch (e) {}
        }

        const stage = vm.runtime.getTargetForStage();
        const targetSections = SnapXAstBridge.parseTargetSections(dslCode);
        const prior = previous ? SnapXAstBridge.parseTargetSections(previous) : [];
        SnapXAstBridge.checkSpritePermutation(prior,targetSections);
        const reserved = new Set(targetSections.filter(s => !s.isStage).map(s => s.name));
        // 保证舞台 (Stage) 最优先初始化，确保 Stage 全局变量/全局列表在各角色编译前已完全注入
        targetSections.sort((a, b) => (b.isStage ? 1 : 0) - (a.isStage ? 1 : 0));
        const usedTargetIds = new Set();

        for (const section of targetSections) {
            let target = null;
            if (section.isStage) {
                target = stage;
            } else {
                target = vm.runtime.targets.find(t => !t.isStage && t.isOriginal !== false && !usedTargetIds.has(t.id) && t.getName() === section.name);
                if (!target) {
                    // 如果名字不匹配，优先寻找未使用的默认 Sprite
                    target = vm.runtime.targets.find(t => !t.isStage && t.isOriginal !== false && !reserved.has(t.getName()) && !usedTargetIds.has(t.id));
                    if (target && target.sprite) {
                        target.sprite.name = section.name;
                    }
                }
            }

            if (!target && !section.isStage) {
                // 如果仍没有对应 Target，创建一个拥有独立 Sprite 的新角色
                const templateTarget = vm.runtime.targets.find(t => !t.isStage) || stage;
                if (templateTarget && typeof templateTarget.duplicate === 'function') {
                    try {
                        target = await templateTarget.duplicate();
                        if (target) {
                            if (target.sprite) target.sprite.name = section.name;
                            if (typeof vm.runtime.addTarget === 'function') vm.runtime.addTarget(target);
                            if (typeof vm.runtime.fireTargetWasCreated === 'function') vm.runtime.fireTargetWasCreated(target);
                        }
                    } catch (e) {
                        target = null;
                    }
                }

                if (!target && templateTarget && templateTarget.sprite) {
                    try {
                        const SpriteConstructor = templateTarget.sprite.constructor;
                        const newSprite = new SpriteConstructor(null, vm.runtime);
                        newSprite.name = section.name;
                        newSprite.costumes = (templateTarget.sprite.costumes_ || []).map(c => Object.assign({}, c));
                        newSprite.sounds = (templateTarget.sprite.sounds || []).map(s => Object.assign({}, s));
                        target = newSprite.createClone();
                        target.isOriginal = true;
                        if (typeof vm.runtime.addTarget === 'function') vm.runtime.addTarget(target);
                        if (typeof vm.runtime.fireTargetWasCreated === 'function') vm.runtime.fireTargetWasCreated(target);
                    } catch (e) {
                        if (typeof templateTarget.sprite.createClone === 'function') {
                            target = templateTarget.sprite.createClone();
                            if (target) {
                                if (target.sprite) target.sprite.name = section.name;
                                if (typeof vm.runtime.addTarget === 'function') vm.runtime.addTarget(target);
                            }
                        }
                    }
                }
            }

            if (!target) continue;
            usedTargetIds.add(target.id);
            const old = prior.find(s => s.isStage === section.isStage && s.name === section.name);
            if (old && JSON.stringify(old) === JSON.stringify(section)) continue;
            if (initial && (!old || ['x', 'y', 'size', 'direction'].some(k => old[k] !== section[k]))) initial.delete(target);

            // 应用元属性
            const changeX = section.x !== undefined && section.x !== old?.x;
            const changeY = section.y !== undefined && section.y !== old?.y;
            if ((changeX || changeY) && !section.isStage && typeof target.setXY === 'function') {
                target.setXY(changeX ? section.x : target.x, changeY ? section.y : target.y);
            }
            if ((!old || old.size !== section.size) && section.size !== undefined && !section.isStage && typeof target.setSize === 'function') {
                target.setSize(section.size);
            }
            if ((!old || old.direction !== section.direction) && section.direction !== undefined && !section.isStage && typeof target.setDirection === 'function') {
                target.setDirection(section.direction);
            }

            // 保留与精准同步造型资源 (Costumes)
            // 保护原有底层 asset、assetId 与 WebGL skinId 引用，同时按 DSL 声明精准同步造型名称 (name)
            if (section.costumes && section.costumes.length > 0 && target.sprite) {
                const existingCostumes = target.getCostumes() || [];
                if (existingCostumes.length === 0 && target.sprite.costumes_) {
                    target.sprite.costumes_ = section.costumes.map(c => ({ name: c.name, dataFormat: 'png' }));
                } else if (existingCostumes.length > 0) {
                    section.costumes.forEach((sc, idx) => {
                        if (existingCostumes[idx] && typeof sc.name === 'string') {
                            existingCostumes[idx].name = sc.name;
                        }
                    });
                }
            }

            // 保留与精准同步声音资源 (Sounds)
            if (section.sounds && section.sounds.length > 0 && target.sprite) {
                const existingSounds = (target.getSounds ? target.getSounds() : []) || [];
                if (existingSounds.length === 0 && target.sprite.sounds) {
                    target.sprite.sounds = section.sounds.map(s => ({ name: s.name, dataFormat: 'mp3' }));
                } else if (existingSounds.length > 0) {
                    section.sounds.forEach((ss, idx) => {
                        if (existingSounds[idx] && typeof ss.name === 'string') {
                            existingSounds[idx].name = ss.name;
                        }
                    });
                }
            }

            // 原生工程可能在同一角色内保存多个同名对象。声明和导出按同一顺序逐个匹配。
            const declaredIds = new Set();
            const restoreDeclaration = (name, type, value, before) => {
                const existing = Object.values(target.variables || {}).find(v =>
                    v.name === name && v.type === type && !declaredIds.has(v.id));
                const id = existing ? existing.id : generateId(type || 'var');
                if (!existing) target.createVariable(id, name, type, false);
                declaredIds.add(id);
                if (existing && before && before.name === name && JSON.stringify(type ? before.value : before.val) === JSON.stringify(value)) return;
                if (initial) initial.delete(target.variables[id]);
                if (value !== undefined) target.variables[id].value = value;
            };
            // 初始化变量 (Variables)
            if (section.variables && section.variables.length > 0) {
                section.variables.forEach((v, i) => {
                    restoreDeclaration(v.name, '', v.val, old?.variables?.[i]);
                    if (typeof v.visible === 'boolean') {
                        const varObj = Object.values(target.variables || {}).find(item => item.name === v.name && item.type === '');
                        if (varObj) SnapXAstBridge.setMonitorVisibility(vm.runtime, target, varObj, v.visible);
                    }
                });
            }

            // 初始化与恢复预设列表 (Lists)
            if (section.lists && section.lists.length > 0) {
                section.lists.forEach((l, i) => {
                    restoreDeclaration(l.name, 'list', l.value, old?.lists?.[i]);
                    if (typeof l.visible === 'boolean') {
                        const listObj = Object.values(target.variables || {}).find(item => item.name === l.name && item.type === 'list');
                        if (listObj) SnapXAstBridge.setMonitorVisibility(vm.runtime, target, listObj, l.visible);
                    }
                });
            }

            // 编译积木树与构建带关联注释的积木节点
            SnapXAstBridge.compileSectionBlocks(target, section.body, vm);
        }

        // Removing a target declaration from source must remove its original
        // sprite too; otherwise re-decompilation resurrects the deleted code.
        const previousNames = new Set(prior.filter(s => !s.isStage).map(s => s.name));
        for (const target of [...vm.runtime.targets]) {
            if (!target.isStage && target.isOriginal !== false && !usedTargetIds.has(target.id) &&
                previousNames.has(target.getName())) {
                vm.deleteSprite(target.id);
            }
        }

        // 全局防御性注入：确保所有 Target 的 comments, variables, lists 均具有合法的 toXML 方法，彻底杜绝 c.toXML is not a function
        if (vm?.runtime?.targets) {
            for (const t of vm.runtime.targets) {
                if (t.comments) {
                    for (const c of Object.values(t.comments)) {
                        if (c && typeof c.toXML !== 'function') {
                            c.toXML = commentToXML;
                        }
                    }
                }
                if (t.variables) {
                    for (const v of Object.values(t.variables)) {
                        if (v && typeof v.toXML !== 'function') {
                            v.toXML = variableToXML;
                        }
                    }
                }
                if (t.lists) {
                    for (const l of Object.values(t.lists)) {
                        if (l && typeof l.toXML !== 'function') {
                            l.toXML = variableToXML;
                        }
                    }
                }
            }
        }

        // 3. 刷新工作区和 Target 状态
        if (!vm.editingTarget && vm.runtime?.targets?.length > 0) {
            if (typeof vm.setEditingTarget === 'function') {
                vm.setEditingTarget(vm.runtime.targets[0].id);
            } else {
                vm.editingTarget = vm.runtime.targets[0];
            }
        }
        SnapXAstBridge.ensureDataMonitors(vm.runtime);
        if (typeof vm.refreshWorkspace === 'function') vm.refreshWorkspace();
        if (vm.editingTarget && typeof vm.emitWorkspaceUpdate === 'function') vm.emitWorkspaceUpdate();
        if (typeof vm.emitTargetsUpdate === 'function') vm.emitTargetsUpdate(true);
        if (typeof vm.runtime?.emitProjectChanged === 'function') vm.runtime.emitProjectChanged();
    }

    static ensureDataMonitors(runtime) {
        const monitors = runtime?.monitorBlocks;
        if (!monitors?.changeBlock || !runtime.getMonitorState) return;
        const stage = runtime.getTargetForStage();
        for (const target of runtime.targets) {
            if (target.isOriginal === false) continue;
            for (const block of Object.values(target.blocks?._blocks || {})) {
                const list = block.opcode === 'data_showlist';
                if (!list && block.opcode !== 'data_showvariable') continue;
                const key = list ? 'LIST' : 'VARIABLE';
                const id = block.fields[key]?.id;
                if (!id || runtime.getMonitorState().has(id)) continue;
                const owner = stage.variables[id] ? stage : target;
                const variable = owner.variables[id];
                if (!variable) continue;
                // The native show primitive toggles an existing checkbox. Headless
                // builds have no toolbox to supply it. Serialize it initially hidden.
                if (!monitors.getBlock(id)) monitors.createBlock({
                    id, opcode: list ? 'data_listcontents' : 'data_variable', inputs: {},
                    fields: {[key]: {id, name: key, value: variable.name, variableType: variable.type}},
                    topLevel: true, next: null, parent: null, shadow: false, x: 0, y: 0,
                    isMonitored: false, targetId: owner.isStage ? null : owner.id
                });
                for (const value of [true, false]) monitors.changeBlock({id, element: 'checkbox', value}, runtime);
                // Headless exports serialize unset coordinates as (0, 0). Reserve
                // space for hidden monitors too, without moving imported ones.
                const state = runtime.getMonitorState();
                if (!state.has(id) || !runtime.requestUpdateMonitor) continue;
                const size = m => ({width: m.width || 150, height: m.height ||
                    (m.mode === 'list' ? 200 : m.mode === 'slider' ? 48 : 28)});
                const {width, height} = size(state.get(id));
                const occupied = [];
                for (const m of state.valueSeq()) {
                    if (m.id !== id && Number.isFinite(m.x) && Number.isFinite(m.y)) {
                        occupied.push({x:m.x, y:m.y, ...size(m)});
                    }
                }
                let placed = false;
                for (let x = 5; !placed && x + width <= 480; x += width + 5) {
                    for (let y = 5; y + height <= 360; y += 32) {
                        if (occupied.some(r => x < r.x + r.width && x + width > r.x &&
                            y < r.y + r.height && y + height > r.y)) continue;
                        runtime.requestUpdateMonitor({id, x, y});
                        placed = true;
                        break;
                    }
                }
            }
        }
    }

    static setMonitorVisibility(runtime, owner, variable, visible) {
        const monitors = runtime?.monitorBlocks;
        if (!monitors?.changeBlock || !runtime.getMonitorState || !variable?.id) return;
        const id = variable.id;
        const isList = variable.type === 'list';
        const fieldKey = isList ? 'LIST' : 'VARIABLE';
        if (!monitors.getBlock(id)) monitors.createBlock({
            id, opcode: isList ? 'data_listcontents' : 'data_variable', inputs: {},
            fields: {[fieldKey]: {id, name: fieldKey, value: variable.name, variableType: variable.type || ''}},
            topLevel: true, next: null, parent: null, shadow: false, x: 0, y: 0,
            isMonitored: false, targetId: owner?.isStage ? null : owner?.id
        });
        monitors.changeBlock({id, element: 'checkbox', value: Boolean(visible)}, runtime);
        if (visible && runtime.requestUpdateMonitor) {
            const state = runtime.getMonitorState();
            const cur = state.has(id) ? state.get(id) : null;
            if (cur && (cur.x === 0 || cur.x == null) && (cur.y === 0 || cur.y == null)) {
                const occupied = [];
                for (const m of state.valueSeq()) {
                    if (m.id !== id && Number.isFinite(m.x) && Number.isFinite(m.y)) {
                        occupied.push({x: m.x, y: m.y, width: m.width || 150, height: m.height || 28});
                    }
                }
                for (let x = 5; x + 150 <= 480; x += 155) {
                    let placed = false;
                    for (let y = 5; y + 28 <= 360; y += 32) {
                        if (occupied.some(r => x < r.x + r.width && x + 150 > r.x && y < r.y + r.height && y + 28 > r.y)) continue;
                        runtime.requestUpdateMonitor({id, x, y});
                        placed = true;
                        break;
                    }
                    if (placed) break;
                }
            }
        }
    }

    static checkTargetDeclarations(sections) {
        if (sections.filter(section => section.isStage).length > 1) {
            const error = new Error('舞台重复声明：请把舞台变量和事件合并到同一个舞台段中。');
            error.code = 'E_DUPLICATE_STAGE';
            throw error;
        }
        const sprites = sections.filter(s => !s.isStage);
        const names = new Set();
        for (const {name} of sprites) {
            if (names.has(name)) {
                const error = new Error('角色重复声明：' + name + '。请为每个角色使用不同的名字。');
                error.code = 'E_DUPLICATE_SPRITE';
                throw error;
            }
            names.add(name);
        }
    }

    // Match complete sections by their original positions. Reordering whole sections
    // changes their bodies too; only reject closed cycles of header-only edits.
    static checkSpritePermutation(previous, next) {
        SnapXAstBridge.checkTargetDeclarations(next);
        if (!previous.length) return;
        const sprites = next.filter(s => !s.isStage);
        const names = new Set(sprites.map(s => s.name));
        // Compare survivors so adding or removing another sprite cannot hide a swap.
        const originals = previous.filter(s => !s.isStage);
        const oldNames = new Set(originals.map(s => s.name));
        if (originals.length !== oldNames.size) return;
        // Unmatched declarations otherwise consume the next free sprite in VM order.
        const removed = [...oldNames].filter(name => !names.has(name));
        const added = [...names].filter(name => !oldNames.has(name));
        if (removed.length && added.length && (removed.length > 1 || added.length > 1)) {
            const error = new Error('无法确认角色与素材的对应关系：' + removed.join('、') +
                ' → ' + added.join('、') + '。请一次只改一个角色名，等同步完成再增删或改名。');
            error.code = 'E_AMBIGUOUS_RENAME';
            throw error;
        }
        const before = originals.filter(s => names.has(s.name));
        const after = sprites.filter(s => oldNames.has(s.name));
        if (before.length < 2) return;
        const moves = new Map();
        before.forEach((s,i) => {
            if (s.name === after[i].name) return;
            const body = JSON.stringify({...s,name:null});
            if (body === JSON.stringify({...after[i],name:null})) {
                moves.set(s.name,{name:after[i].name,body});
            }
        });
        const visited = new Set();
        for (const first of moves.keys()) {
            if (visited.has(first)) continue;
            const cycle = [];
            let current = first;
            while (moves.has(current) && !visited.has(current)) {
                visited.add(current);
                cycle.push(current);
                current = moves.get(current).name;
            }
            if (current !== first || new Set(cycle.map(n => moves.get(n).body)).size < 2) continue;
            const error = new Error('角色声明名互换：' + cycle.concat(first).join(' → ') +
                '。请撤销名称交换；要调整顺序请移动完整角色段，要改名请在角色面板使用临时名称分步修改。');
            error.code = 'E_SPRITE_PERMUTATION';
            throw error;
        }
    }

    static parseTargetSections(dslCode) {
        const sections = [];
        const lines = dslCode.split('\n');
        let currentSection = null;
        let braceDepth = 0;

        for (let i = 0; i < lines.length; i++) {
            const rawLine = lines[i];
            const line = rawLine.trim();

            if (braceDepth === 0) {
                if ((line.startsWith("舞台") || line.startsWith('舞台 "') || line.startsWith('舞台{') || line.startsWith('舞台 {')) && line.includes("{")) {
                    currentSection = { isStage: true, name: "Stage", bodyLines: [] };
                    braceDepth = 1;
                    continue;
                }
                const spriteMatch = parseSpriteHeader(line);
                if (spriteMatch) {
                    currentSection = { isStage: false, ...spriteMatch, bodyLines: [] };
                    braceDepth = 1;
                    continue;
                }
            } else {
                const info = SnapXAstBridge.getLineBraceInfo(line);
                braceDepth += info.openCount - info.closeCount;

                if (braceDepth === 0) {
                    if (currentSection) {
                        sections.push(SnapXAstBridge.processSectionBody(currentSection));
                        currentSection = null;
                    }
                } else if (currentSection) {
                    currentSection.bodyLines.push(rawLine);
                }
            }
        }

        if (currentSection) {
            sections.push(SnapXAstBridge.processSectionBody(currentSection));
        }

        return sections;
    }

    static processSectionBody(section) {
        const lines = section.bodyLines;
        section.body = lines.join('\n');
        section.costumes = [];
        section.sounds = [];
        section.variables = [];
        section.lists = [];
        section.comments = [];

        // 提取并解耦保留用户注释 (Comments)
        let inBlockComment = false;
        let currentBlockComment = [];

        for (let i = 0; i < lines.length; i++) {
            const raw = lines[i];
            const t = raw.trim();
            if (!t) continue;

            if (t.startsWith('/@') || t === '/') continue;

            if (inBlockComment) {
                if (t.includes('*/')) {
                    const part = t.substring(0, t.indexOf('*/')).trim();
                    if (part) currentBlockComment.push(part);
                    section.comments.push(currentBlockComment.join('\n'));
                    currentBlockComment = [];
                    inBlockComment = false;
                } else {
                    currentBlockComment.push(t);
                }
                continue;
            }

            if (t.startsWith('/*')) {
                if (t.includes('*/')) {
                    const inner = t.substring(2, t.indexOf('*/')).trim();
                    if (inner) section.comments.push(inner);
                } else {
                    inBlockComment = true;
                    currentBlockComment = [];
                    const afterOpen = t.substring(2).trim();
                    if (afterOpen) currentBlockComment.push(afterOpen);
                }
                continue;
            }

            if (/^\/\/ 列表 "(?:[^"\\]|\\.)*" 共 \d+ 项，保留当前工程数据$/.test(t)) continue;
            if (t.startsWith('//') && !t.startsWith('//@') && !/^\/+\s*\(/.test(t) && !t.startsWith('// @')) {
                const cmtText = t.substring(2).trim();
                if (cmtText && !cmtText.startsWith('@pos') && !cmtText.startsWith('@size') && !cmtText.startsWith('@dir') && !cmtText.startsWith('独立积木')) {
                    section.comments.push(cmtText);
                }
            } else if (t.startsWith('#')) {
                const cmtText = t.substring(1).trim();
                if (cmtText) {
                    section.comments.push(cmtText);
                }
            } else {
                // 提取行末尾随行内注释 (如 移动(10) // 注释)
                const cmtResult = SnapXAstBridge.stripTrailingComment(t);
                if (cmtResult.comment && !cmtResult.comment.startsWith('@pos') && !cmtResult.comment.startsWith('@size') && !cmtResult.comment.startsWith('@dir') && !cmtResult.comment.startsWith('独立积木')) {
                    section.comments.push(cmtResult.comment);
                }
            }
        }

        // 1. 处理行内头部参数 (如: 角色 Sprite1(100, 0) { 或 角色 Sprite1(x=100, y=0, 大小=80) {)
        if (section.inlineArgs) {
            const args = section.inlineArgs;
            const xyMatch = args.match(/^(-?\d+(?:\.\d+)?(?:e[+-]?\d+)?)\s*,\s*(-?\d+(?:\.\d+)?(?:e[+-]?\d+)?)/i);
            if (xyMatch) {
                section.x = parseFloat(xyMatch[1]);
                section.y = parseFloat(xyMatch[2]);
            }
            const xMatch = args.match(/(?:x|坐标x)\s*[:=]\s*(-?\d+(?:\.\d+)?(?:e[+-]?\d+)?)/i);
            if (xMatch) section.x = parseFloat(xMatch[1]);
            const yMatch = args.match(/(?:y|坐标y)\s*[:=]\s*(-?\d+(?:\.\d+)?(?:e[+-]?\d+)?)/i);
            if (yMatch) section.y = parseFloat(yMatch[1]);
            const sizeMatch = args.match(/(?:大小|size)\s*[:=]\s*(\d+(?:\.\d+)?(?:e[+-]?\d+)?)/i);
            if (sizeMatch) section.size = parseFloat(sizeMatch[1]);
            const dirMatch = args.match(/(?:方向|direction)\s*[:=]\s*(-?\d+(?:\.\d+)?(?:e[+-]?\d+)?)/i);
            if (dirMatch) section.direction = parseFloat(dirMatch[1]);
        }

        let inNestedBlock = null; // 'variables', 'costumes', etc.
        let nestedDepth = 0;

        for (let i = 0; i < lines.length; i++) {
            const line = lines[i];
            const t = line.trim();
            if (!t) continue;

            // 1. 结构化块变量定义: 变量 { ... } 或 私有 变量 { ... }
            if (t.startsWith('变量 {') || t.startsWith('私有 变量 {') || t.startsWith('变量{') || t.startsWith('私有 变量{')) {
                inNestedBlock = 'variables';
                const info = SnapXAstBridge.getLineBraceInfo(t);
                nestedDepth = info.openCount - info.closeCount;
                continue;
            }

            // 2. 结构化块造型定义: 造型列表: [ ... ] 或 背景列表: [ ... ]
            if (t.startsWith('造型列表:') || t.startsWith('背景列表:') || t.startsWith('造型列表 [') || t.startsWith('背景列表 [')) {
                inNestedBlock = 'costumes';
                nestedDepth = 1;
                continue;
            }

            if (inNestedBlock) {
                if (inNestedBlock === 'variables') {
                    const kvMatch = t.match(/^([^\s:]+)\s*:\s*(.+)/);
                    if (kvMatch) {
                        section.variables.push({
                            name: kvMatch[1].trim(),
                            val: kvMatch[2].replace(/["']/g, '').trim()
                        });
                    }
                } else if (inNestedBlock === 'costumes') {
                    const nameMatch = t.match(/名称\s*:\s*["“']([^"”']+)["”']/);
                    const fileMatch = t.match(/文件\s*:\s*["“']([^"”']+)["”']/);
                    if (nameMatch) {
                        section.costumes.push({
                            name: nameMatch[1],
                            assetId: fileMatch ? fileMatch[1] : ''
                        });
                    }
                }

                const info = SnapXAstBridge.getLineBraceInfo(t, true);
                nestedDepth += info.openCount - info.closeCount;
                if (nestedDepth <= 0) {
                    inNestedBlock = null;
                    nestedDepth = 0;
                }
                continue;
            }

            // 3. 规范属性：坐标: (x, y) 或 x: 151 / y: 84 或 初始位置: (x, y) 或 旧版 // @pos(x, y)
            const coordMatch = t.match(/(?:^(?:坐标|初始位置)\s*:|\/\/\s*@pos)\s*\(\s*(-?\d+(?:\.\d+)?(?:[eE][+-]?\d+)?)\s*,\s*(-?\d+(?:\.\d+)?(?:[eE][+-]?\d+)?)\s*\)/) ||
                               t.match(/^坐标\s*:\s*(-?\d+(?:\.\d+)?(?:[eE][+-]?\d+)?)\s*,\s*(-?\d+(?:\.\d+)?(?:[eE][+-]?\d+)?)/);
            if (coordMatch && section.x === undefined) {
                section.x = parseFloat(coordMatch[1]);
                section.y = parseFloat(coordMatch[2]);
            }

            // 4. 规范属性：大小: 100 或 初始大小: 100 或 旧版 // @size(100)
            const sizeMatch = t.match(/^(?:大小|初始大小)\s*:\s*(\d+(?:\.\d+)?(?:[eE][+-]?\d+)?)/) || t.match(/\/\/\s*@size\s*\(\s*(\d+(?:\.\d+)?)\s*\)/);
            if (sizeMatch && section.size === undefined) {
                section.size = parseFloat(sizeMatch[1]);
            }

            // 5. 规范属性：方向: 90 或 初始方向: 90 或 旧版 // @direction(90)
            const dirMatch = t.match(/^(?:方向|初始方向)\s*:\s*(-?\d+(?:\.\d+)?(?:[eE][+-]?\d+)?)/) || t.match(/\/\/\s*@direction\s*\(\s*(-?\d+(?:\.\d+)?)\s*\)/);
            if (dirMatch && section.direction === undefined) {
                section.direction = parseFloat(dirMatch[1]);
            }

            // 6. 造型与背景声明：造型: "站立" ("player_idle.png") 或 背景: "背景1" ("舞台_背景1.svg") 或 造型 "站立" "player_idle.png" 或 // @costume(...)
            let costumeMatch = t.match(/^(?:造型|背景)\s*:?\s*(?:"([^"\\]*(?:\\.[^"\\]*)*)"|'([^'\\]*(?:\\.[^'\\]*)*)'|“([^”]+)”|([^\s\(\)]+))(?:\s*\(\s*(?:"([^"\\]*(?:\\.[^"\\]*)*)"|'([^'\\]*(?:\\.[^'\\]*)*)'|“([^”]+)”|([^\s\(\)]+))\s*\))?/);
            if (!costumeMatch) {
                costumeMatch = t.match(/\/\/\s*@costume\s*\(\s*(?:"([^"\\]*(?:\\.[^"\\]*)*)"|'([^'\\]*(?:\\.[^'\\]*)*)'|“([^”]+)”|([^\s,\)]+))(?:\s*,\s*(?:"([^"\\]*(?:\\.[^"\\]*)*)"|'([^'\\]*(?:\\.[^'\\]*)*)'|“([^”]+)”|([^\s\(\)]+)))?\s*\)/);
            }
            if (costumeMatch) {
                let name = costumeMatch[1] ?? costumeMatch[2] ?? costumeMatch[3] ?? costumeMatch[4] ?? '';
                if (costumeMatch[1] !== undefined) {
                    try {
                        name = JSON.parse('"' + name + '"');
                    } catch (e) {
                        // Preserve literal backslashes in legacy names.
                    }
                }
                const assetId = costumeMatch[5] ?? costumeMatch[6] ?? costumeMatch[7] ?? costumeMatch[8] ?? '';
                if (typeof name === 'string') {
                    section.costumes.push({ name, assetId });
                }
            }

            // 6.1 声音声明：声音: "pop" ("83a9787d4cb6f3b7632b4ddfebf74367.wav")
            let soundMatch = t.match(/^(?:声音)\s*:?\s*(?:"([^"\\]*(?:\\.[^"\\]*)*)"|'([^'\\]*(?:\\.[^'\\]*)*)'|“([^”]+)”|([^\s\(\)]+))(?:\s*\(\s*(?:"([^"\\]*(?:\\.[^"\\]*)*)"|'([^'\\]*(?:\\.[^'\\]*)*)'|“([^”]+)”|([^\s\(\)]+))\s*\))?/);
            if (!soundMatch) {
                soundMatch = t.match(/\/\/\s*@sound\s*\(\s*(?:"([^"\\]*(?:\\.[^"\\]*)*)"|'([^'\\]*(?:\\.[^'\\]*)*)'|“([^”]+)”|([^\s,\)]+))(?:\s*,\s*(?:"([^"\\]*(?:\\.[^"\\]*)*)"|'([^'\\]*(?:\\.[^'\\]*)*)'|“([^”]+)”|([^\s\(\)]+)))?\s*\)/);
            }
            if (soundMatch) {
                let name = soundMatch[1] ?? soundMatch[2] ?? soundMatch[3] ?? soundMatch[4] ?? '';
                if (soundMatch[1] !== undefined) {
                    try {
                        name = JSON.parse('"' + name + '"');
                    } catch (e) {
                        // Preserve literal backslashes in legacy names.
                    }
                }
                const assetId = soundMatch[5] ?? soundMatch[6] ?? soundMatch[7] ?? soundMatch[8] ?? '';
                if (typeof name === 'string') {
                    section.sounds.push({ name, assetId });
                }
            }

            // 7. 变量单行声明：变量: "CAMERA X" = 0 或 变量 得分 = 100 或 私有 变量 "speed x" = 0
            const tNoComment = SnapXAstBridge.stripTrailingComment(t).text || t;
            const varDeclMatch = tNoComment.match(/^(?:(可见|隐藏)\s+)?(?:变量|私有\s*变量)\s*:?\s*(?:\[([^\]]+)\]|["“']?([^"”'=]+)["”']?)\s*=\s*(.+)/);
            if (varDeclMatch) {
                let valStr = varDeclMatch[4].trim();
                let visible = varDeclMatch[1] ? (varDeclMatch[1] === '可见') : undefined;
                const visMatch = valStr.match(/\s*\[\s*(可见|隐藏)\s*\]\s*$/);
                if (visMatch) {
                    visible = visMatch[1] === '可见';
                    valStr = valStr.slice(0, visMatch.index).trim();
                }
                if ((valStr.startsWith('"') && valStr.endsWith('"')) || (valStr.startsWith("'") && valStr.endsWith("'")) || (valStr.startsWith('“') && valStr.endsWith('”'))) {
                    valStr = valStr.startsWith('"') ? JSON.parse(valStr) : valStr.slice(1, -1);
                } else if (valStr === 'true' || valStr === 'false') {
                    valStr = valStr === 'true';
                } else if (Number.isFinite(Number(valStr))) {
                    valStr = Number(valStr);
                }
                const entry = { name: (varDeclMatch[2] || varDeclMatch[3]).trim(), val: valStr };
                if (visible !== undefined) entry.visible = visible;
                section.variables.push(entry);
            }

            // 8. 列表单行声明：列表: "fix" = [0, 1, -1, ...] 或 列表 "fix" = [0, 1, -1, ...]
            // JSON 字符串中的 U+2028、U+2029 是合法数据，不能在这里截断列表。
            const listDeclMatch = tNoComment.match(/^(?:(可见|隐藏)\s+)?(?:列表|私有\s*列表)\s*:?\s*(?:\[([^\]]+)\]|["“']?([^"”'=]+)["”']?)\s*=\s*(\[[\s\S]*\])/);
            if (listDeclMatch) {
                try {
                    const listName = (listDeclMatch[2] || listDeclMatch[3]).trim();
                    const listItems = JSON.parse(listDeclMatch[4]);
                    const entry = { name: listName, value: listItems };
                    if (listDeclMatch[1]) entry.visible = listDeclMatch[1] === '可见';
                    section.lists.push(entry);
                } catch (e) {
                    // 保底忽略异常格式
                }
            }
        }

        // Omitted properties belong to the scene. New targets get their VM defaults.

        return section;
    }

    static parseScripts(bodyText) {
        const scripts = [];
        const lines = bodyText.split('\n');
        let currentNodes = [];
        let currentPos = null;
        let braceDepth = 0;
        let skipNestedDepth = 0;
        let inBlockComment = false;

        for (let i = 0; i < lines.length; i++) {
            const rawLine = lines[i];
            const line = rawLine.trim();
            if (!line) continue;

            // 真实多行注释块 (/* ... */) 过滤
            if (inBlockComment) {
                if (line.includes('*/')) {
                    inBlockComment = false;
                }
                continue;
            }

            if (line.startsWith('/*')) {
                if (!line.includes('*/')) {
                    inBlockComment = true;
                }
                continue;
            }

            // 处理跳过多行声明块（例如：造型列表: [ ... ], 变量 { ... }, 私有 变量 { ... }）
            if (skipNestedDepth > 0) {
                const info = SnapXAstBridge.getLineBraceInfo(line, true);
                skipNestedDepth += info.openCount - info.closeCount;
                continue;
            }

            if (line.startsWith('造型列表:') || line.startsWith('背景列表:') ||
                line.startsWith('变量 {') || line.startsWith('私有 变量 {') ||
                line.startsWith('变量{') || line.startsWith('私有 变量{')) {
                const info = SnapXAstBridge.getLineBraceInfo(line, true);
                skipNestedDepth = info.openCount - info.closeCount;
                if (skipNestedDepth <= 0) skipNestedDepth = 0;
                continue;
            }

            // 跳过单行属性与变量/列表声明
            if (line.startsWith('宽度:') || line.startsWith('高度:') || line.startsWith('坐标:') ||
                line.startsWith('大小:') || line.startsWith('方向:') || line.startsWith('造型:') ||
                line.startsWith('造型 ') || line.startsWith('背景:') || line.startsWith('背景 ') ||
                line.startsWith('声音:') || line.startsWith('声音 ') || line.startsWith('音量:') || line.startsWith('音量 ') ||
                line.startsWith('初始位置:') || line.startsWith('初始大小:') || line.startsWith('初始方向:') ||
                line.startsWith('可见:') || line.startsWith('可见性:') || line.startsWith('可拖拽:') ||
                line.startsWith('旋转方式:') || line.startsWith('图层:') || line.startsWith('图层 ') ||
                line.startsWith('变量:') || line.startsWith('变量 ') ||
                line.startsWith('可见 变量') || line.startsWith('隐藏 变量') ||
                line.startsWith('私有 变量:') || line.startsWith('私有 变量 ') ||
                line.startsWith('列表:') || line.startsWith('列表 ') ||
                line.startsWith('可见 列表') || line.startsWith('隐藏 列表') ||
                line.startsWith('私有 列表:') || line.startsWith('私有 列表 ')) {
                continue;
            }
            // 兼容旧版注释式属性
            if (braceDepth === 0 && /^\/\/ 列表 "(?:[^"\\]|\\.)*" 共 \d+ 项，保留当前工程数据$/.test(line)) continue;
            if (line.startsWith('// @costume') || line.startsWith('// @size') || line.startsWith('// @direction')) {
                continue;
            }

            // 积木块元位置注解 @位置(x, y) 或旧版 // @pos(x, y)
            const posMatch = line.match(/^@(?:积木)?位置\s*\(\s*(-?\d+)\s*,\s*(-?\d+)\s*\)/) ||
                             line.match(/^\/\/\s*@pos\s*\(\s*(-?\d+)\s*,\s*(-?\d+)\s*\)/);
            if (posMatch) {
                currentPos = { x: parseInt(posMatch[1]), y: parseInt(posMatch[2]) };
                continue;
            }

            const isNewScriptHeader = (line.startsWith('当 ') || line.startsWith('当') || line.startsWith('定义 ') || line.startsWith('备用 ') || line.startsWith('备用{') || line === '备用 {' || line.startsWith('未知 ') || line.startsWith('未知{') || line.startsWith('未知 {'));
            if (isNewScriptHeader && braceDepth === 0) {
                const onlyComments = currentNodes.length > 0 && currentNodes.every(n => {
                    const t = n.trim();
                    return t.startsWith('//') || t.startsWith('/*') || t.startsWith('#');
                });
                if (currentNodes.length > 0 && !onlyComments) {
                    scripts.push({ posX: currentPos?.x, posY: currentPos?.y, nodes: currentNodes });
                    currentNodes = [];
                    currentPos = null;
                }
            }

            currentNodes.push(rawLine);
            const info = SnapXAstBridge.getLineBraceInfo(line);
            braceDepth += info.openCount - info.closeCount;

            if (info.closeCount > 0 && braceDepth === 0 && currentNodes.length > 0) {
                scripts.push({ posX: currentPos?.x, posY: currentPos?.y, nodes: currentNodes });
                currentNodes = [];
                currentPos = null;
            }
        }

        if (currentNodes.length > 0) {
            scripts.push({ posX: currentPos?.x, posY: currentPos?.y, nodes: currentNodes });
        }

        return scripts;
    }

    static compileSectionBlocks(target, bodyText, vm) {
        // An empty section explicitly removes the last script from this target.
        if (!target || typeof bodyText !== 'string') return;

        // 备份原有 blocks 以便回退未知/扩展积木，避免直接删除
        const backupBlocks = Object.assign({}, target.blocks?._blocks || {});
        const backupRoots = target.blocks.getScripts().slice();
        // 只保留编辑前就不属于脚本的积木，不能把用户删掉的脚本当作孤立数据。
        const detached = new Set(Object.keys(backupBlocks));
        const pendingIds = backupRoots.slice();
        while (pendingIds.length) {
            const id = pendingIds.pop();
            if (!detached.delete(id)) continue;
            const block = backupBlocks[id];
            pendingIds.push(block.next);
            for (const input of Object.values(block.inputs)) pendingIds.push(input.block, input.shadow);
        }
        const comments = target.comments || {};
        delete target._usedUnchangedIds;
        const unchanged = new Map();
        const unchangedCanonical = new Map();
        const scriptKey = nodes => JSON.stringify(nodes.map(line => line.trim()).filter(Boolean));
        const guardStrings = text => {
            const out = [];
            for (let i = 0; i < text.length;) {
                const ch = text[i];
                if (ch === '"' || ch === "'") {
                    let j = i + 1;
                    while (j < text.length) {
                        if (text[j] === '\\' && j + 1 < text.length) { j += 2; continue; }
                        if (text[j] === ch) { j++; break; }
                        j++;
                    }
                    const before = text.slice(Math.max(0, i - 24), i);
                    const isAttrFirst = /(?:读取)?属性\(\s*$/.test(before);
                    const isAttrSecond = /(?:读取)?属性\([^,)]+,\s*$/.test(before);
                    const isVarOrMenuHead = isAttrFirst || isAttrSecond ||
                        /(?:设置变量|改变变量|停止|按下键|碰到|移到|克隆|设置特效|改变特效|设置旋转方式|设置拖动模式|设置音效|改变音效|设置画笔参数|改变画笔参数|移到最|移动图层|当前时间|造型|背景)\(\s*$/.test(before) ||
                        /变量:\s*$/.test(before);
                    if (!isVarOrMenuHead) out.push(text.slice(i, j));
                    i = j;
                    continue;
                }
                i++;
            }
            return out;
        };
        const canonicalScriptKey = nodes => {
            const joined = nodes.join('\n');
            const canon = formatToSwiftCanonical(joined);
            return JSON.stringify([guardStrings(joined), scriptKey(canon.split('\n'))]);
        };
        for (const id of backupRoots) {
            const root = backupBlocks[id];
            if (!root || root.shadow) continue;
            const hat = root.opcode.startsWith('event_when') || root.opcode === 'control_start_as_clone' ||
                root.opcode === 'procedures_definition';
            const code = SnapXAstBridge.blockStackToDsl(id, backupBlocks, '    ', target);
            if (!code) continue;
            const lines = (hat ? code : '备用 {\n' + code + '\n}').split('\n');
            const key = scriptKey(lines);
            if (!unchanged.has(key)) unchanged.set(key, []);
            unchanged.get(key).push(id);
            const cKey = canonicalScriptKey(lines);
            if (!unchangedCanonical.has(cKey)) unchangedCanonical.set(cKey, []);
            unchangedCanonical.get(cKey).push(id);
        }
        // 独立画布注释不属于任何脚本，重建脚本时保留其原始文本和布局。
        target.comments = Object.fromEntries(Object.entries(comments).filter(([, comment]) =>
            comment && (!comment.blockId || !backupBlocks[comment.blockId])));

        target.blocks._blocks = {};
        target.blocks._scripts = [];
        if (typeof target.blocks.resetCache === 'function') {
            target.blocks.resetCache();
        }

        target._backupBlocks = backupBlocks;

        const scriptBlocks = SnapXAstBridge.parseScripts(bodyText);
        const signatures = nodes => formatToSwiftCanonical(nodes.join('\n')).split('\n')
            .map(line => line.trim()).filter(line => /^(?:不刷新\s+)?定义\s/.test(line)).sort();
        const previousSignatures = signatures([...unchanged.keys()].flatMap(key => JSON.parse(key)));
        const nextSignatures = signatures(scriptBlocks.flatMap(script => script.nodes));
        if (JSON.stringify(previousSignatures) !== JSON.stringify(nextSignatures)) {
            unchanged.clear();
            unchangedCanonical.clear();
        }

        // 预扫描当前 Target 的所有自定义积木 (Procedures) 定义，建立全局签名查找表
        const procedureMap = new Map();
        const searchBackup = Object.assign({}, target._backupBlocks || {}, target.blocks?._blocks || {});
        for (const script of scriptBlocks) {
            if (script.nodes && script.nodes.length > 0) {
                const firstLine = script.nodes.find(line => !/^\s*(?:\/\/|#)/.test(line))?.trim() || '';
                if (SnapXAstBridge.isProcedureHeader(firstLine)) {
                    const headerRaw = firstLine.slice(0, firstLine.indexOf('{') !== -1 ? firstLine.indexOf('{') : firstLine.length).trim();
                    const header = SnapXAstBridge.stripTrailingComment(headerRaw).text;
                    const parsedProc = SnapXAstBridge.parseProcedureHeader(header);
                    const funcName = parsedProc.funcName || 'my block';
                    const args = parsedProc.args;
                    const warp = parsedProc.warp;

                    let matchedProto = null;
                    for (const b of Object.values(searchBackup)) {
                        if (b && b.opcode === 'procedures_prototype' && b.mutation) {
                            const bProccode = b.mutation.proccode || '';
                            const bArgNames = JSON.parse(b.mutation.argumentnames || '[]');
                            const cleanBName = SnapXAstBridge.normalizeProcBaseName(bProccode);
                            if ((cleanBName === funcName || cleanBName === SnapXAstBridge.normalizeProcBaseName(funcName) || bProccode === funcName) && bArgNames.length === args.length) {
                                matchedProto = b;
                                break;
                            }
                        }
                    }
                    if (!matchedProto && vm?.runtime?.targets) {
                        for (const t of vm.runtime.targets) {
                            const tBlocks = Object.assign({}, t._backupBlocks || {}, t.blocks?._blocks || {});
                            for (const b of Object.values(tBlocks)) {
                                if (b && b.opcode === 'procedures_prototype' && b.mutation) {
                                    const bProccode = b.mutation.proccode || '';
                                    const bArgNames = JSON.parse(b.mutation.argumentnames || '[]');
                                    const cleanBName = SnapXAstBridge.normalizeProcBaseName(bProccode);
                                    if ((cleanBName === funcName || cleanBName === SnapXAstBridge.normalizeProcBaseName(funcName) || bProccode === funcName) && bArgNames.length === args.length) {
                                        matchedProto = b;
                                        break;
                                    }
                                }
                            }
                            if (matchedProto) break;
                        }
                    }

                    const proccode = parsedProc.explicitProccode || (matchedProto ? matchedProto.mutation.proccode : `${funcName} ${args.map(a => (a.endsWith('?') || a.includes('?')) ? '%b' : '%s').join(' ')}`.trim());
                    let argumentids = matchedProto ? matchedProto.mutation.argumentids : JSON.stringify(args.map((_, idx) => `arg_${idx}`));
                    let argIds = JSON.parse(argumentids || '[]');
                    if (argIds.length !== args.length) {
                        argIds = args.map((_, idx) => `arg_${idx}`);
                        argumentids = JSON.stringify(argIds);
                    }
                    const argumentdefaults = matchedProto ? matchedProto.mutation.argumentdefaults : JSON.stringify(args.map(a => (a.endsWith('?') || a.includes('?')) ? 'false' : ''));

                    const procInfo = {
                        funcName,
                        args,
                        warp,
                        proccode,
                        argumentids,
                        argIds,
                        argumentdefaults
                    };
                    const sigKey = `${funcName}#${args.length}`;
                    procedureMap.set(sigKey, procInfo);
                    if (!procedureMap.has(funcName)) {
                        procedureMap.set(funcName, procInfo);
                    }
                    const normName = SnapXAstBridge.normalizeProcBaseName(funcName);
                    if (normName && normName !== funcName) {
                        const normSigKey = `${normName}#${args.length}`;
                        procedureMap.set(normSigKey, procInfo);
                        if (!procedureMap.has(normName)) {
                            procedureMap.set(normName, procInfo);
                        }
                    }
                    if (matchedProto?.mutation?.proccode) {
                        const cleanMatched = SnapXAstBridge.normalizeProcBaseName(matchedProto.mutation.proccode);
                        if (cleanMatched && cleanMatched !== funcName) {
                            const matchedSigKey = `${cleanMatched}#${args.length}`;
                            procedureMap.set(matchedSigKey, procInfo);
                            if (!procedureMap.has(cleanMatched)) {
                                procedureMap.set(cleanMatched, procInfo);
                            }
                        }
                    }
                }
            }
        }
        target._procedureMap = procedureMap;

        let defaultPosX = 40;
        let defaultPosY = 40;

        for (const script of scriptBlocks) {
            const posX = script.posX !== undefined ? script.posX : defaultPosX;
            const posY = script.posY !== undefined ? script.posY : defaultPosY;

            const usedIds = target._usedUnchangedIds || (target._usedUnchangedIds = new Set());
            const takeFrom = (map, k) => {
                const list = map.get(k);
                while (list && list.length) {
                    const cand = list.shift();
                    if (!usedIds.has(cand)) { usedIds.add(cand); return cand; }
                }
                return undefined;
            };
            const original = takeFrom(unchanged, scriptKey(script.nodes)) ?? takeFrom(unchangedCanonical, canonicalScriptKey(script.nodes));
            if (original) {
                const pending = [original];
                while (pending.length) {
                    const id = pending.pop();
                    const block = backupBlocks[id];
                    if (!block || target.blocks._blocks[id]) continue;
                    if (id === original && script.posX !== undefined) {
                        block.x = posX;
                        block.y = posY;
                    }
                    target.blocks.createBlock(block);
                    if (block.next) pending.push(block.next);
                    for (const input of Object.values(block.inputs)) {
                        if (input.block) pending.push(input.block);
                        if (input.shadow && !backupBlocks[input.shadow]?.topLevel) pending.push(input.shadow);
                    }
                }
            } else {
                SnapXAstBridge.buildBlockChain(target, script.nodes, posX, posY, null, vm);
            }

            // 动态根据脚本语句数量与嵌套复杂度计算高度，保证不同脚本堆栈清晰排版不重叠
            const estimatedHeight = Math.max(160, (script.nodes ? script.nodes.length : 3) * 52 + 60);
            defaultPosY += estimatedHeight + 45;
            if (defaultPosY > 1200) {
                defaultPosX += 400;
                defaultPosY = 40;
            }
        }
        for (const id of detached) {
            if (!target.blocks._blocks[id]) target.blocks.createBlock(backupBlocks[id]);
        }
        // 部分原生注释只有 blockId，积木本身没有 comment 引用。
        for (const [id, comment] of Object.entries(comments)) {
            if (comment?.blockId && target.blocks._blocks[comment.blockId] === backupBlocks[comment.blockId] &&
                backupBlocks[comment.blockId]) target.comments[id] = comment;
        }
        SnapXAstBridge.restoreNativeInputs(target, backupBlocks, backupRoots);
    }

    static restoreNativeInputs(target, backup, backupRoots) {
        // 顶层影子没有对应的源码行，但原工程的空槽可能仍然引用它。
        const blocks = target.blocks._blocks;
        const queues = new Map();
        // VM 的创建顺序不代表脚本顺序。按事件、定义和输入位置区分相同调用。
        const covered = new Map();
        const visit = (all, roots, side, accept) => {
            const seen = new Set();
            const rootCounts = new Map();
            for (const id of roots) {
                const root = all[id];
                if (!root || root.shadow) continue;
                const scope = root.opcode === 'procedures_definition' ?
                    all[root.inputs.custom_block?.block]?.mutation?.proccode :
                    [root.opcode, Object.values(root.fields || {}).map(f => f.value)];
                const signature = JSON.stringify(scope);
                const occurrence = rootCounts.get(signature) || 0;
                rootCounts.set(signature, occurrence + 1);
                const pending = [{block: root, path: String(occurrence), index: 0}];
                while (pending.length) {
                    const {block, path, index} = pending.pop();
                    if (!block || seen.has(block.id)) continue;
                    seen.add(block.id);
                    if (all[block.next]) pending.push({block: all[block.next], path, index: index + 1});
                    for (const name of Object.keys(block.inputs).sort().reverse()) {
                        const child = all[block.inputs[name].block];
                        if (child) pending.push({block: child, path: path + '/' + index + ':' + block.opcode + ':' + name, index: 0});
                        // A connected reporter hides the dropdown, so the source alone
                        // cannot reconstruct its selection. Include exposed dropdowns
                        // to preserve the selection when a reporter is first attached.
                        const menu = all[block.inputs[name].shadow];
                        if (child && (!child.shadow || child === menu) && menu?.shadow && menu.parent === block.id &&
                            menu.fields?.[name] && ['TO', 'TOWARDS', 'OBJECT', 'CLONE_OPTION',
                                'TOUCHINGOBJECTMENU', 'DISTANCETOMENU', 'KEY_OPTION',
                                'COSTUME', 'BACKDROP', 'SOUND_MENU'].includes(name)) {
                            const key = JSON.stringify([scope, block.opcode, name, menu.opcode]);
                            if (!covered.has(key)) covered.set(key, {before: [], after: []});
                            covered.get(key)[side].push({field: menu.fields[name], exposed: child === menu, position: path + '/' + index,
                                expression: SnapXAstBridge.getInputValue(block, name, all)});
                        }
                        if (child?.shadow && child.fields.NUM && child.opcode.startsWith('math_')) {
                            accept(JSON.stringify([scope, block.opcode, name, child.fields.NUM.value]), child);
                        }
                    }
                    const key = keyFor(block, all, scope);
                    if (key) accept(key, block);
                }
            }
        };
        const keyFor = (block, all, scope) => {
            if (!block.mutation || !['procedures_call', 'procedures_prototype'].includes(block.opcode)) return null;
            const line = block.opcode === 'procedures_call' ?
                SnapXAstBridge.opcodeToDslLine(block, all, {legacySlotKey: true}) : '';
            return JSON.stringify([scope, block.opcode, block.mutation.proccode, block.mutation.argumentids, line]);
        };
        for (const old of Object.values(backup)) {
            if (old.topLevel && old.shadow && !blocks[old.id]) target.blocks.createBlock(old);
        }
        visit(backup, backupRoots, 'before', (key, old) => {
            if (!queues.has(key)) queues.set(key, []);
            queues.get(key).push(old);
        });
        visit(blocks, target.blocks.getScripts(), 'after', (key, block) => {
            const old = queues.get(key)?.shift();
            if (!old) return;
            if (block.shadow && block.fields.NUM && old.fields.NUM) block.opcode = old.opcode;
            for (const [name, slot] of Object.entries(old.inputs)) {
                // 只恢复缺失的空槽，不覆盖用户新接入的表达式。
                if (slot.block !== null || block.inputs[name]) continue;
                if (slot.shadow && !blocks[slot.shadow]) {
                    const shadow = backup[slot.shadow];
                    if (!shadow?.shadow || shadow.parent !== old.id) continue;
                    target.blocks.createBlock({...shadow, parent: block.id});
                }
                block.inputs[name] = {...slot};
            }
        });
        // Reserve exact matches before considering a changed reporter. A new
        // input must not steal the menu of an unchanged neighbour.
        for (const {before, after} of covered.values()) {
            // Reserve unchanged slots first, including the second of two equal
            // reporters. Otherwise an earlier edit can take its neighbour's menu.
            const byPosition = new Map(before.map(item => [item.position, item]));
            const moved = [];
            for (const item of after) {
                const old = byPosition.get(item.position);
                if (item.exposed) {
                    // An explicit selection in the new source always wins.
                    if (old?.exposed) byPosition.delete(item.position);
                    continue;
                }
                if (old && old.expression === item.expression) {
                    Object.assign(item.field, old.field);
                    byPosition.delete(item.position);
                } else moved.push(item);
            }
            const byExpression = new Map();
            for (const item of byPosition.values()) {
                if (item.exposed) continue;
                if (!byExpression.has(item.expression)) byExpression.set(item.expression, []);
                byExpression.get(item.expression).push(item);
            }
            const unmatched = [];
            for (const item of moved) {
                const old = byExpression.get(item.expression)?.shift();
                if (old) {
                    Object.assign(item.field, old.field);
                    byPosition.delete(old.position);
                } else unmatched.push(item);
            }
            if (before.length !== after.length) continue;
            const unresolved = [];
            for (const item of unmatched) {
                const old = byPosition.get(item.position);
                if (!old) {
                    unresolved.push(item);
                    continue;
                }
                Object.assign(item.field, old.field);
                byPosition.delete(item.position);
            }
            if (unresolved.length === 1 && byPosition.size === 1) {
                const remaining = byPosition.values().next().value;
                if (!remaining.exposed) Object.assign(unresolved[0].field, remaining.field);
            }
        }
    }

    static buildBlockChain(target, rawLines, startX = 40, startY = 40, parentId = null, vm = null) {
        if (!rawLines || rawLines.length === 0) return null;

        const statements = SnapXAstBridge.extractStatements(rawLines);
        let firstBlockId = null;
        let prevBlockId = null;

        for (let idx = 0; idx < statements.length; idx++) {
            const stmt = statements[idx];
            const blockId = generateId('blk');

            if (!firstBlockId) firstBlockId = blockId;

            const blockData = {
                id: blockId,
                opcode: '',
                inputs: {},
                fields: {},
                next: null,
                topLevel: prevBlockId === null && parentId === null,
                parent: prevBlockId || parentId,
                shadow: false,
                x: prevBlockId === null && parentId === null ? startX : undefined,
                y: prevBlockId === null && parentId === null ? startY : undefined
            };

            SnapXAstBridge.populateBlockData(blockData, stmt, target, vm);

            if (blockData.opcode) {
                target.blocks.createBlock(blockData);

                if (prevBlockId && target.blocks._blocks[prevBlockId]) {
                    target.blocks._blocks[prevBlockId].next = blockId;
                }
                prevBlockId = blockId;
            }
        }

        return firstBlockId;
    }

    static extractStatements(lines) {
        const statements = [];
        let pendingLeadingComments = [];
        let i = 0;
        while (i < lines.length) {
            const rawLine = lines[i];
            const line = lowerListAssignment(rawLine.trim());
            if (!line) {
                i++;
                continue;
            }

            // 注释行提取 (保留特殊过程调用如 //(...) 或 ///(...))
            if (line.startsWith('//') || line.startsWith('/*') || line.startsWith('#') || (line.startsWith('/') && !line.startsWith('//(') && !line.startsWith('///('))) {
                if (!/^\/+\s*\(/.test(line)) {
                    pendingLeadingComments.push(line);
                    i++;
                    continue;
                }
            }

            if (line === '}' || line === '{') {
                i++;
                continue;
            }

            const braceInfo = SnapXAstBridge.getLineBraceInfo(line);

            // 单行完整闭合的复合语句（如 `如果 a == 1 { r = "1" } 否则 如果 a == 2 { r = "2" } 否则 { r = "3" }`）
            if (braceInfo.openBraceIndex !== -1 && braceInfo.closeCount === braceInfo.openCount && afterHasCode(line, braceInfo.openBraceIndex)) {
                const expanded = expandSingleLineCompound(line);
                if (expanded) {
                    const inner = SnapXAstBridge.extractStatements(expanded);
                    if (inner.length > 0 && pendingLeadingComments.length > 0) {
                        inner[0].leadingComments = [...pendingLeadingComments, ...(inner[0].leadingComments || [])];
                        pendingLeadingComments = [];
                    }
                    statements.push(...inner);
                    i++;
                    continue;
                }
            }

            // 复合语句 (含大括号)
            if (braceInfo.openBraceIndex !== -1) {
                const beforeBrace = line.slice(0, braceInfo.openBraceIndex).trim();
                const afterBrace = line.slice(braceInfo.openBraceIndex + 1).trim();

                const strippedBefore = SnapXAstBridge.stripTrailingComment(beforeBrace);
                const strippedAfter = SnapXAstBridge.stripTrailingComment(afterBrace);

                const header = strippedBefore.text;
                const trailingComment = strippedAfter.comment || (afterBrace.startsWith('//') || afterBrace.startsWith('/*') ? afterBrace : '') || strippedBefore.comment;

                // 如果是“备用 { ... }”容器，直接提取内部语句并平铺到主链上，使其在积木区成为一个完整相连的独立脚本
                if (header === '备用' || header.startsWith('备用')) {
                    let subLines = [];
                    let depth = braceInfo.openCount - braceInfo.closeCount;
                    i++;

                    while (i < lines.length && depth > 0) {
                        const subLine = lines[i];
                        const subTrim = subLine.trim();
                        const subBrace = SnapXAstBridge.getLineBraceInfo(subTrim);

                        if (depth + subBrace.openCount - subBrace.closeCount === 0) {
                            depth += subBrace.openCount - subBrace.closeCount;
                            i++;
                            break;
                        }

                        subLines.push(subLine);
                        depth += subBrace.openCount - subBrace.closeCount;
                        i++;
                    }

                    const innerStmts = SnapXAstBridge.extractStatements(subLines);
                    if (innerStmts.length > 0 && pendingLeadingComments.length > 0) {
                        innerStmts[0].leadingComments = [
                            ...(pendingLeadingComments),
                            ...(innerStmts[0].leadingComments || [])
                        ];
                        pendingLeadingComments = [];
                    }
                    statements.push(...innerStmts);
                    continue;
                }

                let subLines = [];
                let elseSubLines = [];
                let hasElse = false;
                let depth = braceInfo.openCount - braceInfo.closeCount;
                i++;

                while (i < lines.length && depth > 0) {
                    const subLine = lines[i];
                    const subTrim = subLine.trim();
                    const subBrace = SnapXAstBridge.getLineBraceInfo(subTrim);

                    if (depth === 1 && subBrace.openCount > 0) {
                        const elseIfMatch = /^(?:\}\s*)?否则\s*(如果(?:\s|\()[\s\S]*)$/.exec(subTrim);
                        if (elseIfMatch) {
                            hasElse = true;
                            let elifDepth = subBrace.openCount;
                            elseSubLines.push(elseIfMatch[1]);
                            i++;
                            while (i < lines.length && elifDepth > 0) {
                                const elLine = lines[i];
                                const elTrim = elLine.trim();
                                const elBrace = SnapXAstBridge.getLineBraceInfo(elTrim);
                                const nextElseIf = elifDepth === 1 && elBrace.openCount > 0
                                    ? /^(?:\}\s*)?否则\s*(如果(?:\s|\()[\s\S]*)$/.exec(elTrim)
                                    : null;
                                const nextElse = elifDepth === 1 && elBrace.openCount > 0
                                    ? /^(?:\}\s*)?否则\s*\{/.test(elTrim)
                                    : false;
                                if (nextElseIf || nextElse) {
                                    elseSubLines.push(elLine);
                                    elifDepth += elBrace.openCount - elBrace.closeCount;
                                    i++;
                                    continue;
                                }
                                elseSubLines.push(elLine);
                                elifDepth += elBrace.openCount - elBrace.closeCount;
                                i++;
                            }
                            depth = 0;
                            break;
                        }
                        if (/^(?:\}\s*)?否则\s*\{/.test(subTrim)) {
                            hasElse = true;
                            depth += subBrace.openCount - subBrace.closeCount;
                            i++;
                            continue;
                        }
                    }

                    if (depth + subBrace.openCount - subBrace.closeCount === 0) {
                        depth += subBrace.openCount - subBrace.closeCount;
                        i++;
                        break;
                    }

                    if (hasElse) {
                        elseSubLines.push(subLine);
                    } else {
                        subLines.push(subLine);
                    }

                    depth += subBrace.openCount - subBrace.closeCount;
                    i++;
                }

                statements.push({
                    type: 'compound',
                    header,
                    subLines,
                    hasElse,
                    elseSubLines,
                    leadingComments: pendingLeadingComments.length > 0 ? [...pendingLeadingComments] : undefined,
                    trailingComment: trailingComment || undefined
                });
                pendingLeadingComments = [];
            } else {
                const clean = SnapXAstBridge.stripTrailingComment(line);
                if (clean.text) {
                    statements.push({
                        type: 'simple',
                        text: clean.text,
                        leadingComments: pendingLeadingComments.length > 0 ? [...pendingLeadingComments] : undefined,
                        trailingComment: clean.comment || undefined
                    });
                    pendingLeadingComments = [];
                }
                i++;
            }
        }
        return statements;
    }

    static populateBlockData(block, stmt, target, vm = null) {
        if (stmt.leadingComments || stmt.trailingComment) {
            block._snapxComment = {
                leadingComments: stmt.leadingComments || [],
                trailingComment: stmt.trailingComment || ''
            };
            if (target) {
                if (!target.comments) target.comments = {};
                const cmtText = [
                    ...(stmt.leadingComments || []),
                    stmt.trailingComment ? stmt.trailingComment : ''
                ].filter(Boolean).map(line => line.replace(/^\/\/ ?/, '')).join('\n');
                if (cmtText || stmt.leadingComments?.length || stmt.trailingComment) {
                    const cmtId = generateId('cmt');
                    block.comment = cmtId;
                    target.comments[cmtId] = {
                        id: cmtId,
                        blockId: block.id,
                        text: cmtText,
                        x: (block.x || 100) + 200,
                        y: block.y || 100,
                        width: 200,
                        height: 100,
                        minimized: false
                    };
                }
            }
        }

        const stmtHeader = stmt.type === 'compound' ? stmt.header : stmt.text;

        // 0. 未知积木与未识别扩展积木 (回退复用原积木数据结构，避免被删除)
        if (stmtHeader.startsWith('未知') || stmtHeader.includes('未知 {') || stmtHeader.includes('未知{')) {
            const idMatch = stmtHeader.match(/id\s*:\s*["']?([^"',\}]+)/);
            const opMatch = stmtHeader.match(/操作码\s*:\s*["']?([^"',\}]+)/);
            const origId = idMatch ? idMatch[1] : null;
            const opcode = opMatch ? opMatch[1] : 'unknown_extension';

            if (origId && target._backupBlocks && target._backupBlocks[origId]) {
                const orig = target._backupBlocks[origId];
                Object.assign(block, orig);
                block.id = origId;
            } else {
                block.opcode = opcode;
            }

            if (stmt.type === 'compound' && stmt.subLines && stmt.subLines.length > 0) {
                const subBranchId = SnapXAstBridge.buildBlockChain(target, stmt.subLines, 0, 0, block.id, vm);
                if (subBranchId) {
                    block.inputs.SUBSTACK = { name: 'SUBSTACK', block: subBranchId, shadow: null };
                }
            }
            return;
        }

        if (stmt.type === 'compound') {
            const header = stmt.header;

            // 1. 自定义积木定义 (Procedures Definition)
            if (SnapXAstBridge.isProcedureHeader(header)) {
                block.opcode = 'procedures_definition';
                const protoId = generateId('proto');
                const parsedProc = SnapXAstBridge.parseProcedureHeader(header);
                const funcName = parsedProc.funcName || 'my block';
                const normFunc = SnapXAstBridge.normalizeProcBaseName(funcName);
                const sigKey = `${funcName}#${parsedProc.args.length}`;
                const normSigKey = `${normFunc}#${parsedProc.args.length}`;
                const procInfo = target._procedureMap?.get(sigKey) || target._procedureMap?.get(normSigKey) || target._procedureMap?.get(funcName) || target._procedureMap?.get(normFunc);

                const args = procInfo ? procInfo.args : parsedProc.args;
                const warp = procInfo ? procInfo.warp : parsedProc.warp;
                const proccode = procInfo ? procInfo.proccode : `${funcName} ${args.map(a => (a.endsWith('?') || a.includes('?')) ? '%b' : '%s').join(' ')}`.trim();
                const argumentids = procInfo ? procInfo.argumentids : JSON.stringify(args.map((_, idx) => `arg_${idx}`));
                const argIds = procInfo ? procInfo.argIds : args.map((_, idx) => `arg_${idx}`);
                const argumentdefaults = procInfo ? procInfo.argumentdefaults : JSON.stringify(args.map(a => (a.endsWith('?') || a.includes('?')) ? 'false' : ''));

                const protoBlock = {
                    id: protoId,
                    opcode: 'procedures_prototype',
                    inputs: {},
                    fields: {},
                    next: null,
                    topLevel: false,
                    parent: block.id,
                    shadow: true,
                    mutation: {
                        tagName: 'mutation',
                        children: [],
                        proccode,
                        argumentids,
                        argumentnames: JSON.stringify(args),
                        argumentdefaults,
                        warp: warp ? 'true' : 'false'
                    }
                };

                const typePlaceholders = (proccode.match(/%[snba]/g) || []);

                argIds.forEach((argId, idx) => {
                    const typeChar = typePlaceholders[idx] || '%s';
                    const isBool = typeChar === '%b' || (args[idx] && (args[idx].endsWith('?') || args[idx].includes('?')));
                    const argRepId = generateId('arg_proto');
                    target.blocks.createBlock({
                        id: argRepId,
                        opcode: isBool ? 'argument_reporter_boolean' : 'argument_reporter_string_number',
                        inputs: {},
                        fields: { VALUE: { name: 'VALUE', value: args[idx] } },
                        next: null,
                        topLevel: false,
                        parent: protoId,
                        shadow: true
                    });
                    protoBlock.inputs[argId] = {
                        name: argId,
                        block: argRepId,
                        shadow: argRepId
                    };
                });

                target.blocks.createBlock(protoBlock);
                block.inputs.custom_block = {
                    name: 'custom_block',
                    block: protoId,
                    shadow: protoId
                };
            }
            // 2. 控制块 (优先处理 如果/重复，防止 如果 (按下键(...)) 被误判为事件头)
            else if (header.startsWith('如果')) {
                const restAfterIf = header.replace(/^如果\s*/, '').trim();
                const condMatch = restAfterIf ? [restAfterIf, SnapXAstBridge.stripOuterParens(restAfterIf)] : null;
                const cond = condMatch ? condMatch[1].trim() : '真';
                block.opcode = stmt.hasElse ? 'control_if_else' : 'control_if';
                if (cond === '空槽()') {
                    block.inputs.CONDITION = {name: 'CONDITION', block: null, shadow: null};
                } else {
                    SnapXAstBridge.compileExpressionInput(target, block, 'CONDITION', cond, false, vm);
                }
                for (const [key, name] of [['subLines', 'SUBSTACK'], ['elseSubLines', 'SUBSTACK2']]) {
                    const lines = stmt[key];
                    if (!lines || !lines.some(line => line.trim() === '空槽()')) continue;
                    // 嵌套分支的标记交给对应的子语句处理。
                    let depth = 0;
                    stmt[key] = lines.filter(line => {
                        if (!depth && line.trim() === '空槽()') {
                            block.inputs[name] = {name, block: null, shadow: null};
                            return false;
                        }
                        const info = SnapXAstBridge.getLineBraceInfo(line.trim());
                        depth += info.openCount - info.closeCount;
                        return true;
                    });
                }
            } else if (/^重复\s*直到(?:\s|\()/.test(header)) {
                block.opcode = 'control_repeat_until';
                const cond = header.replace(/^重复\s*直到\s*/, '');
                SnapXAstBridge.compileExpressionInput(target, block, 'CONDITION',
                    SnapXAstBridge.stripOuterParens(cond) || '假', false, vm);
            } else if (header.startsWith('重复')) {
                // Classify the instruction, never keywords embedded in the count.
                const count = header.slice(2).trim();
                if (!count || /^(?:无限(?:次)?|执行|执行无限次)$/.test(count)) {
                    block.opcode = 'control_forever';
                } else {
                    block.opcode = 'control_repeat';
                    const times = SnapXAstBridge.stripOuterParens(count.replace(/次$/, '').trim());
                    SnapXAstBridge.compileExpressionInput(target, block, 'TIMES', times, false, vm);
                }
            } else if (header.startsWith('对于') || header.startsWith('遍历')) {
                block.opcode = 'control_for_each';
                let varName = 'i';
                let val = '10';
                const bracketVar = header.match(/^(?:对于|遍历)\s*\[([^\]]+)\]/);
                if (bracketVar) {
                    varName = bracketVar[1];
                    const toIdx = header.indexOf('到', bracketVar[0].length);
                    if (toIdx !== -1) {
                        val = header.slice(toIdx + 1).trim();
                        if (val.endsWith('{')) val = val.slice(0, -1).trim();
                    }
                } else {
                    varName = SnapXAstBridge.extractStringArg(header, 0, 'i');
                    val = SnapXAstBridge.extractArg(header, 1, '10');
                }
                const varObj = SnapXAstBridge.getOrCreateVariable(target, varName, vm);
                block.fields.VARIABLE = { name: 'VARIABLE', id: varObj.id, value: varObj.name, variableType: '' };
                SnapXAstBridge.compileExpressionInput(target, block, 'VALUE', val, false, vm);
            } else if (header.startsWith('对变量')) {
                block.opcode = 'control_for_each';
                const varName = SnapXAstBridge.extractStringArg(header, 0, 'i');
                const toIdx = header.indexOf('到');
                let val = '10';
                if (toIdx !== -1) {
                    val = header.slice(toIdx + 1).trim();
                    if (val.endsWith('{')) val = val.slice(0, -1).trim();
                }
                const varObj = SnapXAstBridge.getOrCreateVariable(target, varName, vm);
                block.fields.VARIABLE = { name: 'VARIABLE', id: varObj.id, value: varObj.name, variableType: '' };
                SnapXAstBridge.compileExpressionInput(target, block, 'VALUE', val, false, vm);
            } else if (header.startsWith('同时执行')) {
                block.opcode = 'control_all_at_once';
            }
            // 3. 事件头 (严格要求以 当 开头)
            else if (header.startsWith('当') || header.startsWith('当 ') || header.startsWith('当(')) {
                // Names inside event arguments can themselves contain event keywords.
                const eventName = header.split(/[(\["'“]/, 1)[0];
                if (eventName.includes('绿旗')) {
                    block.opcode = 'event_whenflagclicked';
                } else if (eventName.includes('角色被点击')) {
                    block.opcode = 'event_whenthisspriteclicked';
                } else if (eventName.includes('舞台被点击')) {
                    block.opcode = 'event_whenstageclicked';
                } else if (eventName.includes('克隆体启动')) {
                    block.opcode = 'control_start_as_clone';
                } else if (eventName.includes('收到')) {
                    block.opcode = 'event_whenbroadcastreceived';
                    let msg = '消息1';
                    const bracketMsg = header.match(/\[([^\]]+)\]/);
                    if (/收到消息\s*\(/.test(header)) {
                        msg = SnapXAstBridge.extractStringArg(header, 0, '消息1');
                    } else {
                        const parenMsg = header.match(/收到消息\s*\(\s*["'“]?([^"'”\)]+)["'”]?\s*\)/) || header.match(/收到\s*["'“]([^"'”]+)["'”]/);
                        if (bracketMsg) {
                            msg = bracketMsg[1].trim();
                        } else if (parenMsg) {
                            msg = parenMsg[1].trim();
                        } else {
                            msg = SnapXAstBridge.extractStringArg(header, 0, '消息1');
                        }
                    }
                    // Legacy hats can refer to a message by name without a stage variable.
                    const original = target._backupBlocks && Object.values(target._backupBlocks).find(candidate =>
                        candidate.opcode === 'event_whenbroadcastreceived' &&
                        candidate.fields?.BROADCAST_OPTION?.value === msg && !candidate.fields.BROADCAST_OPTION.id);
                    if (original) {
                        block.fields.BROADCAST_OPTION = {...original.fields.BROADCAST_OPTION};
                    } else {
                        const bObj = SnapXAstBridge.getOrCreateBroadcast(target, vm, msg);
                        block.fields.BROADCAST_OPTION = { name: 'BROADCAST_OPTION', id: bObj.id, value: bObj.name, variableType: 'broadcast_msg' };
                    }
                } else if (eventName.includes('按下') && (eventName.includes('键') || header.includes('['))) {
                    block.opcode = 'event_whenkeypressed';
                    const bracketKey = header.match(/按下键?\s*\[([^\]]+)\]/);
                    const rawKey = bracketKey ? bracketKey[1] : SnapXAstBridge.extractArg(header, 0, 'space');
                    const resolvedKey = resolveMenuValue('keyOption', rawKey);
                    if (resolvedKey.dotSyntax && !resolvedKey.recognized) {
                        throw new Error(`未知按键枚举「${rawKey.trim()}」，普通字母/数字请写引号（如 "w"），特殊键可选：${listCanonicalMenuLabels('keyOption').join('、')}`);
                    }
                    block.fields.KEY_OPTION = { name: 'KEY_OPTION', value: resolvedKey.recognized ? resolvedKey.native : SnapXAstBridge.extractStringArg(header, 0, 'space') };
                } else if (eventName.includes('背景换成') || eventName.includes('切换背景')) {
                    block.opcode = 'event_whenbackdropswitchesto';
                    const backdrop = SnapXAstBridge.extractStringArg(header, 0, 'backdrop1');
                    block.fields.BACKDROP = { name: 'BACKDROP', value: backdrop };
                } else if (/\)\s*重复\s*$/.test(header)) {
                    block.opcode = 'control_while';
                    const cond = SnapXAstBridge.extractArg(header, 0, '真');
                    SnapXAstBridge.compileExpressionInput(target, block, 'CONDITION', cond, false, vm);
                } else if (header.includes('>')) {
                    block.opcode = 'event_whengreaterthan';
                    // Only the outer closing parenthesis ends the threshold expression.
                    const threshold = /^当\s*(?:\(\s*)?([^\s>(]+)\s*>\s*(.*?)\s*\)?\s*$/.exec(header);
                    const rawMenu = threshold ? threshold[1] : 'LOUDNESS';
                    const wgtMap = {'响度': 'LOUDNESS', '计时器': 'TIMER', 'LOUDNESS': 'LOUDNESS', 'TIMER': 'TIMER'};
                    if (!wgtMap[rawMenu]) throw new Error(`「当 ${rawMenu} > ...」不受 Scratch 原生支持，仅支持 响度 或 计时器`);
                    const menu = wgtMap[rawMenu];
                    const val = threshold ? threshold[2].trim() : '10';
                    block.fields.WHENGREATERTHANMENU = { name: 'WHENGREATERTHANMENU', value: menu };
                    SnapXAstBridge.compileExpressionInput(target, block, 'VALUE', val, false, vm);
                }
            }

            // 处理复合语句子块
            const isHat = block.opcode.startsWith('event_when') || block.opcode === 'control_start_as_clone' || block.opcode === 'procedures_definition';
            if (stmt.subLines && stmt.subLines.length > 0) {
                const prevActiveArgs = target._activeProcArgs;
                if (block.opcode === 'procedures_definition') {
                    const parsedProc = SnapXAstBridge.parseProcedureHeader(header);
                    target._activeProcArgs = parsedProc.args || [];
                }
                const subHeadId = SnapXAstBridge.buildBlockChain(target, stmt.subLines, 0, 0, block.id, vm);
                if (block.opcode === 'procedures_definition') {
                    target._activeProcArgs = prevActiveArgs;
                }
                if (subHeadId) {
                    if (isHat) {
                        block.next = subHeadId;
                    } else {
                        block.inputs.SUBSTACK = { name: 'SUBSTACK', block: subHeadId, shadow: null };
                    }
                    if (target.blocks._blocks[subHeadId]) target.blocks._blocks[subHeadId].parent = block.id;
                }
            }

            if (stmt.hasElse && stmt.elseSubLines && stmt.elseSubLines.length > 0) {
                const subHead2Id = SnapXAstBridge.buildBlockChain(target, stmt.elseSubLines, 0, 0, block.id, vm);
                if (subHead2Id) {
                    block.inputs.SUBSTACK2 = { name: 'SUBSTACK2', block: subHead2Id, shadow: null };
                    if (target.blocks._blocks[subHead2Id]) target.blocks._blocks[subHead2Id].parent = block.id;
                }
            }
            return;
        }

        // 简单语句
        const text = stmt.text.trim();
        if (SnapXAstBridge.readExplicitArgument(block, text)) return;
        if (!text || text === '}' || text === '{') return;

        // 1. 自定义积木显式调用
        if (text.startsWith('调用 ')) {
            return SnapXAstBridge.compileProcedureCall(target, block, text, vm);
        }

        // 2. 运动 (Motion)
        if (text.startsWith('移动(') || text.startsWith('移动 ')) {
            block.opcode = 'motion_movesteps';
            const val = SnapXAstBridge.extractArg(text, 0, '10');
            SnapXAstBridge.compileExpressionInput(target, block, 'STEPS', val, false, vm);
        } else if (text.startsWith('右转(') || text.startsWith('右转 ') || text.startsWith('转动(') || text.startsWith('转动 ')) {
            block.opcode = 'motion_turnright';
            const val = SnapXAstBridge.extractArg(text, 0, '15');
            SnapXAstBridge.compileExpressionInput(target, block, 'DEGREES', val, false, vm);
        } else if (text.startsWith('左转(') || text.startsWith('左转 ')) {
            block.opcode = 'motion_turnleft';
            const val = SnapXAstBridge.extractArg(text, 0, '15');
            SnapXAstBridge.compileExpressionInput(target, block, 'DEGREES', val, false, vm);
        } else if (text.startsWith('移到 x:') || text.startsWith('移到 x :') || text.startsWith('移到(') || text.startsWith('移到 ')) {
            const matchXY = text.match(/移到\s*x:\s*(.+?)\s*y:\s*(.+)/i);
            if (matchXY) {
                block.opcode = 'motion_gotoxy';
                SnapXAstBridge.compileExpressionInput(target, block, 'X', matchXY[1].trim(), false, vm);
                SnapXAstBridge.compileExpressionInput(target, block, 'Y', matchXY[2].trim(), false, vm);
            } else if (text.startsWith('移到(')) {
                const args = SnapXAstBridge.getArgumentsList(text);
                if (args.length === 1) {
                    block.opcode = 'motion_goto';
                    const rawGoto = SnapXAstBridge.extractArg(text, 0, '_random_');
                    const resolvedGoto = resolveMenuValue('gotoTarget', rawGoto);
                    const targetName = resolvedGoto.recognized ? resolvedGoto.native : SnapXAstBridge.extractStringArg(text, 0, '_random_');
                    const menuId = generateId('gotomenu');
                    target.blocks.createBlock({
                        id: menuId,
                        opcode: 'motion_goto_menu',
                        inputs: {},
                        fields: { TO: { name: 'TO', value: targetName } },
                        next: null,
                        topLevel: false,
                        parent: block.id,
                        shadow: true
                    });
                    SnapXAstBridge.connectTargetMenu(target, block, 'TO', menuId,
                        resolvedGoto.dotSyntax ? '' : rawGoto, '_random_', vm);
                } else {
                    block.opcode = 'motion_gotoxy';
                    SnapXAstBridge.compileExpressionInput(target, block, 'X', args[0] || '0', false, vm);
                    SnapXAstBridge.compileExpressionInput(target, block, 'Y', args[1] || '0', false, vm);
                }
            } else {
                block.opcode = 'motion_goto';
                const targetName = SnapXAstBridge.extractStringArg(text, 0, '_random_');
                const menuId = generateId('gotomenu');
                target.blocks.createBlock({
                    id: menuId,
                    opcode: 'motion_goto_menu',
                    inputs: {},
                    fields: { TO: { name: 'TO', value: targetName } },
                    next: null,
                    topLevel: false,
                    parent: block.id,
                    shadow: true
                });
                SnapXAstBridge.connectTargetMenu(target, block, 'TO', menuId,
                    SnapXAstBridge.extractArg(text, 0, ''), '_random_', vm);
            }
        } else if (text.startsWith('滑行') || text.startsWith('滑行到(')) {
            const matchSecsXY = text.match(/滑行\s*(.+?)\s*秒\s*(?:到)?\s*x:\s*(.+?)\s*y:\s*(.+)/i);
            if (matchSecsXY) {
                block.opcode = 'motion_glidesecstoxy';
                SnapXAstBridge.compileExpressionInput(target, block, 'SECS', matchSecsXY[1].trim(), false, vm);
                SnapXAstBridge.compileExpressionInput(target, block, 'X', matchSecsXY[2].trim(), false, vm);
                SnapXAstBridge.compileExpressionInput(target, block, 'Y', matchSecsXY[3].trim(), false, vm);
            } else if (text.startsWith('滑行到(')) {
                block.opcode = 'motion_glideto';
                const targetName = SnapXAstBridge.extractStringArg(text, 0, '_random_');
                const secs = SnapXAstBridge.extractArg(text, 1, '1');
                const menuId = generateId('glidemenu');
                target.blocks.createBlock({
                    id: menuId,
                    opcode: 'motion_glideto_menu',
                    inputs: {},
                    fields: { TO: { name: 'TO', value: targetName } },
                    next: null,
                    topLevel: false,
                    parent: block.id,
                    shadow: true
                });
                SnapXAstBridge.compileExpressionInput(target, block, 'SECS', secs, false, vm);
                SnapXAstBridge.connectTargetMenu(target, block, 'TO', menuId,
                    SnapXAstBridge.extractArg(text, 0, ''), '_random_', vm);
            } else if (text.startsWith('滑行(')) {
                block.opcode = 'motion_glidesecstoxy';
                const args = SnapXAstBridge.getArgumentsList(text);
                SnapXAstBridge.compileExpressionInput(target, block, 'SECS', args[0] || '1', false, vm);
                SnapXAstBridge.compileExpressionInput(target, block, 'X', args[1] || '0', false, vm);
                SnapXAstBridge.compileExpressionInput(target, block, 'Y', args[2] || '0', false, vm);
            }
        } else if (text.startsWith('面向方向(') || text.startsWith('面向方向 ')) {
            block.opcode = 'motion_pointindirection';
            const val = SnapXAstBridge.extractArg(text, 0, '90');
            SnapXAstBridge.compileExpressionInput(target, block, 'DIRECTION', val, false, vm);
        } else if (text.startsWith('面向角色(') || text.startsWith('面向(') || text.startsWith('面向 ')) {
            const explicitTarget = text.startsWith('面向角色(');
            // 智能统合判断：如果是目标/菜单(如 "_mouse_", "鼠标", "Sprite1") -> motion_pointtowards；若是角度/数字/表达式(如 90, -180, [dir]) -> motion_pointindirection
            const rawArg = SnapXAstBridge.extractArg(text, 0, '90');
            const strArg = SnapXAstBridge.extractStringArg(text, 0, '');
            const isQuoted = /^["'“]/.test(rawArg.trim());
            const knownTargets = ['_mouse_', '鼠标', '鼠标指针', '_random_', '随机', '随机位置'];

            if (explicitTarget || isQuoted || knownTargets.includes(strArg) || (isNaN(Number(rawArg)) && !/[+\-*/=><()]/.test(rawArg) && !rawArg.startsWith('[') && !rawArg.includes('('))) {
                block.opcode = 'motion_pointtowards';
                let targetName = strArg || rawArg.replace(/["']/g, '');
                if (targetName === '鼠标' || targetName === '鼠标指针') targetName = '_mouse_';
                if (targetName === '随机' || targetName === '随机位置') targetName = '_random_';
                const menuId = generateId('pointmenu');
                target.blocks.createBlock({
                    id: menuId,
                    opcode: 'motion_pointtowards_menu',
                    inputs: {},
                    fields: { TOWARDS: { name: 'TOWARDS', value: targetName } },
                    next: null,
                    topLevel: false,
                    parent: block.id,
                    shadow: true
                });
                SnapXAstBridge.connectTargetMenu(target, block, 'TOWARDS', menuId,
                    explicitTarget ? rawArg : '', '_mouse_', vm);
            } else {
                block.opcode = 'motion_pointindirection';
                SnapXAstBridge.compileExpressionInput(target, block, 'DIRECTION', rawArg, false, vm);
            }
        } else if (text.startsWith('改变x(') || text.startsWith('改变x ')) {
            block.opcode = 'motion_changexby';
            const val = SnapXAstBridge.extractArg(text, 0, '10');
            SnapXAstBridge.compileExpressionInput(target, block, 'DX', val, false, vm);
        } else if (text.startsWith('设置x(') || text.startsWith('设置x ') || text.startsWith('设 x坐标 =') || text.startsWith('x坐标 =')) {
            block.opcode = 'motion_setx';
            const val = text.includes('=') ? text.split('=')[1].trim() : SnapXAstBridge.extractArg(text, 0, '0');
            SnapXAstBridge.compileExpressionInput(target, block, 'X', val, false, vm);
        } else if (text.startsWith('改变y(') || text.startsWith('改变y ')) {
            block.opcode = 'motion_changeyby';
            const val = SnapXAstBridge.extractArg(text, 0, '10');
            SnapXAstBridge.compileExpressionInput(target, block, 'DY', val, false, vm);
        } else if (text.startsWith('设置y(') || text.startsWith('设置y ') || text.startsWith('设 y坐标 =') || text.startsWith('y坐标 =')) {
            block.opcode = 'motion_sety';
            const val = text.includes('=') ? text.split('=')[1].trim() : SnapXAstBridge.extractArg(text, 0, '0');
            SnapXAstBridge.compileExpressionInput(target, block, 'Y', val, false, vm);
        } else if (text.startsWith('碰到边缘就反弹(') || text.startsWith('碰到边缘就反弹')) {
            block.opcode = 'motion_ifonedgebounce';
        } else if (text.startsWith('设置旋转方式(') || text.startsWith('设置旋转方式 ') || text.startsWith('设置旋转方式"')) {
            block.opcode = 'motion_setrotationstyle';
            const rawStyle = SnapXAstBridge.extractArg(text, 0, 'all around');
            const resolvedStyle = resolveMenuValue('rotationStyle', rawStyle, {strictClosed: true});
            if (!resolvedStyle.recognized) {
                throw new Error(`未知旋转方式「${resolvedStyle.native}」，可选：${listCanonicalMenuLabels('rotationStyle').join('、')}`);
            }
            block.fields.STYLE = { name: 'STYLE', value: resolvedStyle.native };
        }

        // 3. 外观 (Looks)
        else if (text.startsWith('说(')) {
            const args = SnapXAstBridge.getArgumentsList(text);
            const msg = args[0] || '你好！';
            if (args.length > 1) {
                block.opcode = 'looks_sayforsecs';
                const secs = SnapXAstBridge.extractArg(text, 1, '2');
                SnapXAstBridge.compileExpressionInput(target, block, 'MESSAGE', msg, true, vm);
                SnapXAstBridge.compileExpressionInput(target, block, 'SECS', secs, false, vm);
            } else {
                block.opcode = 'looks_say';
                SnapXAstBridge.compileExpressionInput(target, block, 'MESSAGE', msg, true, vm);
            }
        } else if (text.startsWith('思考(')) {
            const args = SnapXAstBridge.getArgumentsList(text);
            const msg = args[0] || '嗯...';
            if (args.length > 1) {
                block.opcode = 'looks_thinkforsecs';
                const secs = SnapXAstBridge.extractArg(text, 1, '2');
                SnapXAstBridge.compileExpressionInput(target, block, 'MESSAGE', msg, true, vm);
                SnapXAstBridge.compileExpressionInput(target, block, 'SECS', secs, false, vm);
            } else {
                block.opcode = 'looks_think';
                SnapXAstBridge.compileExpressionInput(target, block, 'MESSAGE', msg, true, vm);
            }
        } else if (text.startsWith('换成造型(') || text.startsWith('切换造型(')) {
            block.opcode = 'looks_switchcostumeto';
            const rawArg = SnapXAstBridge.extractArg(text, 0, 'costume1');
            const cName = SnapXAstBridge.extractStringArg(text, 0, rawArg);
            const quoted = isQuotedMediaName(rawArg);
            const isExpr = !quoted && (rawArg.startsWith('[') || rawArg.includes('(') ||
                (isNaN(Number(rawArg)) && !target.getCostumes?.().some(c => c.name === rawArg)));

            const menuId = generateId('costume_menu');
            target.blocks.createBlock({
                id: menuId,
                opcode: 'looks_costume',
                inputs: {},
                fields: { COSTUME: { name: 'COSTUME', value: cName } },
                next: null,
                topLevel: false,
                parent: block.id,
                shadow: true
            });

            if (isExpr) {
                SnapXAstBridge.compileExpressionInput(target, block, 'COSTUME', rawArg, true, vm);
                if (block.inputs.COSTUME) {
                    block.inputs.COSTUME.shadow = menuId;
                }
            } else {
                block.inputs.COSTUME = { name: 'COSTUME', block: menuId, shadow: menuId };
            }
        } else if (text.startsWith('下一个造型(') || text.startsWith('下一个造型')) {
            block.opcode = 'looks_nextcostume';
        } else if (text.startsWith('换成背景(') || text.startsWith('切换背景(')) {
            block.opcode = 'looks_switchbackdropto';
            const rawArg = SnapXAstBridge.extractArg(text, 0, 'backdrop1');
            const bName = SnapXAstBridge.extractStringArg(text, 0, rawArg);
            const isExpr = !isQuotedMediaName(rawArg) && isNaN(Number(rawArg));

            const menuId = generateId('backdrop_menu');
            target.blocks.createBlock({
                id: menuId,
                opcode: 'looks_backdrops',
                inputs: {},
                fields: { BACKDROP: { name: 'BACKDROP', value: bName } },
                next: null,
                topLevel: false,
                parent: block.id,
                shadow: true
            });

            if (isExpr) {
                SnapXAstBridge.compileExpressionInput(target, block, 'BACKDROP', rawArg, true, vm);
                if (block.inputs.BACKDROP) {
                    block.inputs.BACKDROP.shadow = menuId;
                }
            } else {
                block.inputs.BACKDROP = { name: 'BACKDROP', block: menuId, shadow: menuId };
            }
        } else if (text.startsWith('换成背景并等待(')) {
            block.opcode = 'looks_switchbackdroptoandwait';
            const rawArg = SnapXAstBridge.extractArg(text, 0, 'backdrop1');
            const bName = SnapXAstBridge.extractStringArg(text, 0, rawArg);
            const isExpr = !isQuotedMediaName(rawArg) && isNaN(Number(rawArg));

            const menuId = generateId('backdrop_menu');
            target.blocks.createBlock({
                id: menuId,
                opcode: 'looks_backdrops',
                inputs: {},
                fields: { BACKDROP: { name: 'BACKDROP', value: bName } },
                next: null,
                topLevel: false,
                parent: block.id,
                shadow: true
            });

            if (isExpr) {
                SnapXAstBridge.compileExpressionInput(target, block, 'BACKDROP', rawArg, true, vm);
                if (block.inputs.BACKDROP) {
                    block.inputs.BACKDROP.shadow = menuId;
                }
            } else {
                block.inputs.BACKDROP = { name: 'BACKDROP', block: menuId, shadow: menuId };
            }
        } else if (text.startsWith('下一个背景(') || text.startsWith('下一个背景')) {
            block.opcode = 'looks_nextbackdrop';
        } else if (text === '显示' || text === '显示()' || text.startsWith('显示()') || (text.startsWith('显示(') && !text.startsWith('显示变量(') && !text.startsWith('显示列表('))) {
            block.opcode = 'looks_show';
        } else if (text === '隐藏' || text === '隐藏()' || text.startsWith('隐藏()') || (text.startsWith('隐藏(') && !text.startsWith('隐藏变量(') && !text.startsWith('隐藏列表('))) {
            block.opcode = 'looks_hide';
        } else if (text.startsWith('设置大小(')) {
            block.opcode = 'looks_setsizeto';
            const s = SnapXAstBridge.extractArg(text, 0, '100');
            SnapXAstBridge.compileExpressionInput(target, block, 'SIZE', s, false, vm);
        } else if (text.startsWith('改变大小(')) {
            block.opcode = 'looks_changesizeby';
            const c = SnapXAstBridge.extractArg(text, 0, '10');
            SnapXAstBridge.compileExpressionInput(target, block, 'CHANGE', c, false, vm);
        } else if (text.startsWith('设置特效(')) {
            block.opcode = 'looks_seteffectto';
            const rawEff = SnapXAstBridge.extractArg(text, 0, 'COLOR');
            const resolvedEff = resolveMenuValue('graphicEffect', rawEff, {strictClosed: true});
            if (!resolvedEff.recognized) {
                throw new Error(`未知图形特效「${resolvedEff.native}」，可选：${listCanonicalMenuLabels('graphicEffect').join('、')}`);
            }
            const val = SnapXAstBridge.extractArg(text, 1, '0');
            block.fields.EFFECT = { name: 'EFFECT', value: resolvedEff.native };
            SnapXAstBridge.compileExpressionInput(target, block, 'VALUE', val, false, vm);
        } else if (text.startsWith('改变特效(')) {
            block.opcode = 'looks_changeeffectby';
            const rawEff = SnapXAstBridge.extractArg(text, 0, 'COLOR');
            const resolvedEff = resolveMenuValue('graphicEffect', rawEff, {strictClosed: true});
            if (!resolvedEff.recognized) {
                throw new Error(`未知图形特效「${resolvedEff.native}」，可选：${listCanonicalMenuLabels('graphicEffect').join('、')}`);
            }
            const change = SnapXAstBridge.extractArg(text, 1, '25');
            block.fields.EFFECT = { name: 'EFFECT', value: resolvedEff.native };
            SnapXAstBridge.compileExpressionInput(target, block, 'CHANGE', change, false, vm);
        } else if (text.startsWith('清除图形特效(') || text.startsWith('清除图形特效')) {
            block.opcode = 'looks_cleargraphiceffects';
        } else if (text === '移到最前()' || text === '移到最前' || text === '移到最后()' || text === '移到最后') {
            block.opcode = 'looks_gotofrontback';
            block.fields.FRONT_BACK = { name: 'FRONT_BACK', value: text.includes('最前') ? 'front' : 'back' };
        } else if (text.startsWith('图层前移(') || text.startsWith('图层后移(')) {
            block.opcode = 'looks_goforwardbackwardlayers';
            block.fields.FORWARD_BACKWARD = { name: 'FORWARD_BACKWARD', value: text.startsWith('图层前移') ? 'forward' : 'backward' };
            SnapXAstBridge.compileExpressionInput(target, block, 'NUM', SnapXAstBridge.extractArg(text, 0, '1'), false, vm);
        } else if (text.startsWith('移到最(')) {
            block.opcode = 'looks_gotofrontback';
            const rawFb = SnapXAstBridge.extractStringArg(text, 0, 'front');
            const fb = (rawFb === '最前' || rawFb === '前' || rawFb === '.最前') ? 'front' : ((rawFb === '最后' || rawFb === '后' || rawFb === '.最后') ? 'back' : rawFb);
            block.fields.FRONT_BACK = { name: 'FRONT_BACK', value: fb };
        } else if (text.startsWith('移动图层(') || text.startsWith('移到第(')) {
            block.opcode = 'looks_goforwardbackwardlayers';
            const rawFb = SnapXAstBridge.extractStringArg(text, 0, 'forward');
            const fb = (rawFb === '前移' || rawFb === '向前' || rawFb === '前' || rawFb === '.前移') ? 'forward' : ((rawFb === '后移' || rawFb === '向后' || rawFb === '后' || rawFb === '.后移') ? 'backward' : rawFb);
            const num = SnapXAstBridge.extractArg(text, 1, '1');
            block.fields.FORWARD_BACKWARD = { name: 'FORWARD_BACKWARD', value: fb };
            SnapXAstBridge.compileExpressionInput(target, block, 'NUM', num, false, vm);
        }

        // 4. 声音 (Sound)
        else if (text.startsWith('播放声音(')) {
            block.opcode = 'sound_play';
            const rawArg = SnapXAstBridge.extractArg(text, 0, '喵');
            const snd = SnapXAstBridge.extractStringArg(text, 0, rawArg);
            const isExpr = !isQuotedMediaName(rawArg) && isNaN(Number(rawArg));

            const menuId = generateId('sound_menu');
            target.blocks.createBlock({
                id: menuId,
                opcode: 'sound_sounds_menu',
                inputs: {},
                fields: { SOUND_MENU: { name: 'SOUND_MENU', value: snd } },
                next: null,
                topLevel: false,
                parent: block.id,
                shadow: true
            });

            if (isExpr) {
                SnapXAstBridge.compileExpressionInput(target, block, 'SOUND_MENU', rawArg, true, vm);
                if (block.inputs.SOUND_MENU) {
                    block.inputs.SOUND_MENU.shadow = menuId;
                }
            } else {
                block.inputs.SOUND_MENU = { name: 'SOUND_MENU', block: menuId, shadow: menuId };
            }
        } else if (text.startsWith('播放声音等待播完(') || text.startsWith('播放声音直到结束(')) {
            block.opcode = 'sound_playuntildone';
            const rawArg = SnapXAstBridge.extractArg(text, 0, '喵');
            const snd = SnapXAstBridge.extractStringArg(text, 0, rawArg);
            const isExpr = !isQuotedMediaName(rawArg) && isNaN(Number(rawArg));

            const menuId = generateId('sound_menu');
            target.blocks.createBlock({
                id: menuId,
                opcode: 'sound_sounds_menu',
                inputs: {},
                fields: { SOUND_MENU: { name: 'SOUND_MENU', value: snd } },
                next: null,
                topLevel: false,
                parent: block.id,
                shadow: true
            });

            if (isExpr) {
                SnapXAstBridge.compileExpressionInput(target, block, 'SOUND_MENU', rawArg, true, vm);
                if (block.inputs.SOUND_MENU) {
                    block.inputs.SOUND_MENU.shadow = menuId;
                }
            } else {
                block.inputs.SOUND_MENU = { name: 'SOUND_MENU', block: menuId, shadow: menuId };
            }
        } else if (text.startsWith('停止所有声音(') || text.startsWith('停止所有声音')) {
            block.opcode = 'sound_stopallsounds';
        } else if (text.startsWith('设置音量(')) {
            block.opcode = 'sound_setvolumeto';
            const v = SnapXAstBridge.extractArg(text, 0, '100');
            SnapXAstBridge.compileExpressionInput(target, block, 'VOLUME', v, false, vm);
        } else if (text.startsWith('改变音量(')) {
            block.opcode = 'sound_changevolumeby';
            const v = SnapXAstBridge.extractArg(text, 0, '-10');
            SnapXAstBridge.compileExpressionInput(target, block, 'VOLUME', v, false, vm);
        } else if (text.startsWith('设置音效(')) {
            block.opcode = 'sound_seteffectto';
            const eff = SnapXAstBridge.extractStringArg(text, 0, 'PITCH');
            const val = SnapXAstBridge.extractArg(text, 1, '100');
            block.fields.EFFECT = { name: 'EFFECT', value: eff };
            SnapXAstBridge.compileExpressionInput(target, block, 'VALUE', val, false, vm);
        } else if (text.startsWith('改变音效(')) {
            block.opcode = 'sound_changeeffectby';
            const eff = SnapXAstBridge.extractStringArg(text, 0, 'PITCH');
            const val = SnapXAstBridge.extractArg(text, 1, '10');
            block.fields.EFFECT = { name: 'EFFECT', value: eff };
            SnapXAstBridge.compileExpressionInput(target, block, 'VALUE', val, false, vm);
        } else if (text.startsWith('清除音效(') || text.startsWith('清除音效')) {
            block.opcode = 'sound_cleareffects';
        }

        // 5. 控制 (Control)
        else if (text.startsWith('等待(')) {
            block.opcode = 'control_wait';
            const secs = SnapXAstBridge.extractArg(text, 0, '1');
            SnapXAstBridge.compileExpressionInput(target, block, 'DURATION', secs, false, vm);
        } else if (text.startsWith('等待帧(') || text.startsWith('等待帧')) {
            block.opcode = 'control_wait';
            SnapXAstBridge.compileExpressionInput(target, block, 'DURATION', '0.01', false, vm);
        } else if (/^等待直到(?:\s*\(|\s+)/.test(text)) {
            block.opcode = 'control_wait_until';
            const afterWu = text.replace(/^等待直到\s*/, '').trim();
            const cond = SnapXAstBridge.stripOuterParens(afterWu) || '真';
            SnapXAstBridge.compileExpressionInput(target, block, 'CONDITION', cond, false, vm);
        } else if (text.startsWith('停止(') || text.startsWith('停止')) {
            block.opcode = 'control_stop';
            const rawOpt = SnapXAstBridge.extractArg(text, 0, 'all');
            const resolvedOpt = resolveMenuValue('stopOption', rawOpt, {strictClosed: true});
            if (!resolvedOpt.recognized) {
                throw new Error(`未知停止选项「${resolvedOpt.native}」，可选：${listCanonicalMenuLabels('stopOption').join('、')}`);
            }
            let opt = resolvedOpt.native;
            if (opt === 'other scripts in sprite' && target?.isStage) opt = 'other scripts in stage';
            block.fields.STOP_OPTION = { name: 'STOP_OPTION', value: opt };
            block.mutation = {
                tagName: 'mutation', children: [],
                hasnext: opt === 'other scripts in sprite' || opt === 'other scripts in stage' ? 'true' : 'false'
            };
        } else if (text.startsWith('创建克隆(') || text.startsWith('克隆(') || text.startsWith('克隆自己') || text.startsWith('克隆 ') || text.startsWith('创建克隆 ')) {
            block.opcode = 'control_create_clone_of';
            const rawClone = text.startsWith('克隆自己') ? '.自己' : SnapXAstBridge.extractArg(text, 0, '_myself_');
            const resolvedClone = resolveMenuValue('cloneTarget', rawClone);
            const targetName = resolvedClone.recognized ? resolvedClone.native : SnapXAstBridge.extractStringArg(text, 0, '_myself_');
            const menuId = generateId('clonemenu');
            target.blocks.createBlock({
                id: menuId,
                opcode: 'control_create_clone_of_menu',
                inputs: {},
                fields: { CLONE_OPTION: { name: 'CLONE_OPTION', value: targetName } },
                next: null,
                topLevel: false,
                parent: block.id,
                shadow: true
            });
            SnapXAstBridge.connectTargetMenu(target, block, 'CLONE_OPTION', menuId,
                SnapXAstBridge.extractArg(text, 0, ''), '_myself_', vm);
        } else if (text.startsWith('删除此克隆体(') || text.startsWith('删除克隆(') || text.startsWith('删除此克隆体') || text.startsWith('删除克隆')) {
            block.opcode = 'control_delete_this_clone';
        } else if (text.startsWith('增加计数器(') || text.startsWith('增加计数器')) {
            block.opcode = 'control_incr_counter';
        } else if (text.startsWith('清空计数器(') || text.startsWith('清空计数器')) {
            block.opcode = 'control_clear_counter';
        }

        // 6. 侦测 (Sensing)
        else if (text.startsWith('询问并等待(') || text.startsWith('询问(')) {
            block.opcode = 'sensing_askandwait';
            const q = SnapXAstBridge.extractArg(text, 0, '你叫什么名字？');
            SnapXAstBridge.compileExpressionInput(target, block, 'QUESTION', q, true, vm);
        } else if (text.startsWith('重置计时器(') || text.startsWith('重置计时器')) {
            block.opcode = 'sensing_resettimer';
        } else if (text.startsWith('设置拖动模式(')) {
            block.opcode = 'sensing_setdragmode';
            const rawMode = SnapXAstBridge.extractArg(text, 0, 'draggable');
            const resolvedMode = resolveMenuValue('dragMode', rawMode, {strictClosed: true});
            if (!resolvedMode.recognized) {
                throw new Error(`未知拖动模式「${resolvedMode.native}」，可选：${listCanonicalMenuLabels('dragMode').join('、')}`);
            }
            block.fields.DRAG_MODE = { name: 'DRAG_MODE', value: resolvedMode.native };
        }

        // 7. 画笔 (Pen)
        else if (text.startsWith('全部擦除(') || text.startsWith('全部擦除')) {
            block.opcode = 'pen_clear';
        } else if (text.startsWith('落笔(') || text.startsWith('落笔')) {
            block.opcode = 'pen_penDown';
        } else if (text.startsWith('抬笔(') || text.startsWith('抬笔')) {
            block.opcode = 'pen_penUp';
        } else if (text.startsWith('图章(') || text.startsWith('图章') || text.startsWith('盖章(') || text.startsWith('盖章')) {
            block.opcode = 'pen_stamp';
        } else if (text.startsWith('设置画笔颜色(')) {
            block.opcode = 'pen_setPenColorToColor';
            const rawCol = SnapXAstBridge.extractArg(text, 0, '#4C97FF');
            const col = normalizeColorValue(rawCol);
            SnapXAstBridge.compileExpressionInput(target, block, 'COLOR', col, false, vm);
        } else if (text.startsWith('设置画笔参数(') || text.startsWith('改变画笔参数(')) {
            const change = text.startsWith('改变');
            block.opcode = change ? 'pen_changePenColorParamBy' : 'pen_setPenColorParamTo';
            const rawParam = SnapXAstBridge.extractArg(text, 0, '"color"');
            const param = SnapXAstBridge.extractStringArg(text, 0, 'color');
            const dynamic = !SnapXAstBridge.isSingleStringLiteral(rawParam) &&
                !['color', 'saturation', 'brightness', 'transparency'].includes(rawParam);
            const val = SnapXAstBridge.extractArg(text, 1, change ? '10' : '50');
            const menuId = generateId('penmenu');
            const menuBlock = {
                id: menuId,
                opcode: 'pen_menu_colorParam',
                inputs: {},
                fields: { colorParam: { name: 'colorParam', value: dynamic ? 'color' : param } },
                next: null,
                topLevel: false,
                parent: block.id,
                shadow: true
            };
            target.blocks.createBlock(menuBlock);
            block.inputs.COLOR_PARAM = { name: 'COLOR_PARAM', block: menuId, shadow: menuId };
            if (dynamic) {
                SnapXAstBridge.compileExpressionInput(target, block, 'COLOR_PARAM', rawParam, true, vm);
                block.inputs.COLOR_PARAM.shadow = menuId;
            }
            SnapXAstBridge.compileExpressionInput(target, block, 'VALUE', val, false, vm);
        } else if (text.startsWith('改变画笔透明度(')) {
            block.opcode = 'pen_changePenColorParamBy';
            const val = SnapXAstBridge.extractArg(text, 0, '10');
            const menuId = generateId('penmenu');
            const menuBlock = {
                id: menuId,
                opcode: 'pen_menu_colorParam',
                inputs: {},
                fields: { colorParam: { name: 'colorParam', value: 'transparency' } },
                next: null,
                topLevel: false,
                parent: block.id,
                shadow: true
            };
            target.blocks.createBlock(menuBlock);
            block.inputs.COLOR_PARAM = { name: 'COLOR_PARAM', block: menuId, shadow: menuId };
            SnapXAstBridge.compileExpressionInput(target, block, 'VALUE', val, false, vm);
        } else if (text.startsWith('设置画笔粗细(')) {
            block.opcode = 'pen_setPenSizeTo';
            const size = SnapXAstBridge.extractArg(text, 0, '1');
            SnapXAstBridge.compileExpressionInput(target, block, 'SIZE', size, false, vm);
        } else if (text.startsWith('改变画笔粗细(')) {
            block.opcode = 'pen_changePenSizeBy';
            const size = SnapXAstBridge.extractArg(text, 0, '1');
            SnapXAstBridge.compileExpressionInput(target, block, 'SIZE', size, false, vm);
        } else if (text.startsWith('设置画笔色调(')) {
            block.opcode = 'pen_setPenHueToNumber';
            const hue = SnapXAstBridge.extractArg(text, 0, '50');
            SnapXAstBridge.compileExpressionInput(target, block, 'HUE', hue, false, vm);
        } else if (text.startsWith('改变画笔色调(')) {
            block.opcode = 'pen_changePenHueBy';
            const hue = SnapXAstBridge.extractArg(text, 0, '10');
            SnapXAstBridge.compileExpressionInput(target, block, 'HUE', hue, false, vm);
        } else if (text.startsWith('设置画笔亮度(')) {
            block.opcode = 'pen_setPenShadeToNumber';
            const shade = SnapXAstBridge.extractArg(text, 0, '50');
            SnapXAstBridge.compileExpressionInput(target, block, 'SHADE', shade, false, vm);
        } else if (text.startsWith('改变画笔亮度(')) {
            block.opcode = 'pen_changePenShadeBy';
            const shade = SnapXAstBridge.extractArg(text, 0, '10');
            SnapXAstBridge.compileExpressionInput(target, block, 'SHADE', shade, false, vm);
        }

        // 8. 广播 (Events)
        else if (/^广播(?:并等待)?[ (]/.test(text)) {
            block.opcode = text.startsWith('广播并等待') ? 'event_broadcastandwait' : 'event_broadcast';
            const rawArg = SnapXAstBridge.extractArg(text, 0, '消息1');
            const isLiteral = (rawArg.startsWith('"') && rawArg.endsWith('"')) || (rawArg.startsWith("'") && rawArg.endsWith("'")) || (rawArg.startsWith('“') && rawArg.endsWith('”'));
            const msg = isLiteral ? SnapXAstBridge.extractStringArg(text, 0, '消息1') : 'message1';
            // 旧工程将消息直接存入字段。编辑同一脚本时不要凭空创建消息变量。
            if (isLiteral && target._backupBlocks) {
                const original = Object.values(target._backupBlocks).find(candidate =>
                    candidate.opcode === block.opcode && !candidate.inputs?.BROADCAST_INPUT &&
                    candidate.fields?.BROADCAST_OPTION?.value === msg);
                if (original) {
                    block.fields.BROADCAST_OPTION = {...original.fields.BROADCAST_OPTION};
                    return;
                }
            }
            const bObj = SnapXAstBridge.getOrCreateBroadcast(target, vm, msg);
            const menuBlockId = generateId('menu');
            const menuBlock = {
                id: menuBlockId,
                opcode: 'event_broadcast_menu',
                inputs: {},
                fields: { BROADCAST_OPTION: { name: 'BROADCAST_OPTION', id: bObj.id, value: bObj.name, variableType: 'broadcast_msg' } },
                next: null,
                topLevel: false,
                parent: block.id,
                shadow: true
            };
            target.blocks.createBlock(menuBlock);
            if (isLiteral) {
                block.inputs.BROADCAST_INPUT = { name: 'BROADCAST_INPUT', block: menuBlockId, shadow: menuBlockId };
            } else {
                SnapXAstBridge.compileExpressionInput(target, block, 'BROADCAST_INPUT', rawArg, false, vm);
                if (block.inputs.BROADCAST_INPUT) {
                    block.inputs.BROADCAST_INPUT.shadow = menuBlockId;
                }
            }
        }

        // 9. 变量与列表 (Data)
        else if (text.startsWith('设置变量(')) {
            block.opcode = 'data_setvariableto';
            const vName = SnapXAstBridge.extractStringArg(text, 0, '变量');
            const vVal = SnapXAstBridge.extractArg(text, 1, '0');
            const varObj = SnapXAstBridge.getOrCreateVariable(target, vName, vm);
            block.fields.VARIABLE = { name: 'VARIABLE', id: varObj.id, value: varObj.name, variableType: '' };
            SnapXAstBridge.compileExpressionInput(target, block, 'VALUE', vVal, false, vm);
        } else if (/^(?:\[[^\]]+\]|[a-zA-Z_一-龥☁][a-zA-Z0-9_一-龥☁]*)\s*\+=\s*.+$/.test(text)) {
            const pos = text.indexOf('+=');
            const rawName = text.slice(0, pos).trim();
            const variable = SnapXAstBridge.getOrCreateVariable(target, rawName.startsWith('[') ? rawName.slice(1, -1).trim() : rawName, vm);
            block.opcode = 'data_changevariableby';
            block.fields.VARIABLE = {name: 'VARIABLE', id: variable.id, value: variable.name, variableType: ''};
            SnapXAstBridge.compileExpressionInput(target, block, 'VALUE', text.slice(pos + 2).trim(), false, vm);
        } else if (/^(?:\[[^\]]+\]|[a-zA-Z_一-龥☁][a-zA-Z0-9_一-龥☁]*)\s*-=\s*.+$/.test(text)) {
            const pos = text.indexOf('-=');
            const rawName = text.slice(0, pos).trim();
            const variable = SnapXAstBridge.getOrCreateVariable(target, rawName.startsWith('[') ? rawName.slice(1, -1).trim() : rawName, vm);
            const rhs = text.slice(pos + 2).trim();
            const num = Number(rhs);
            const negated = (rhs !== '' && Number.isFinite(num)) ? String(-num) : `(0 - (${rhs}))`;
            block.opcode = 'data_changevariableby';
            block.fields.VARIABLE = {name: 'VARIABLE', id: variable.id, value: variable.name, variableType: ''};
            SnapXAstBridge.compileExpressionInput(target, block, 'VALUE', negated, false, vm);
        } else if (text.startsWith('改变变量(')) {
            block.opcode = 'data_changevariableby';
            const vName = SnapXAstBridge.extractStringArg(text, 0, '变量');
            const vVal = SnapXAstBridge.extractArg(text, 1, '1');
            const varObj = SnapXAstBridge.getOrCreateVariable(target, vName, vm);
            block.fields.VARIABLE = { name: 'VARIABLE', id: varObj.id, value: varObj.name, variableType: '' };
            SnapXAstBridge.compileExpressionInput(target, block, 'VALUE', vVal, false, vm);
        } else if (text.startsWith('显示变量(') || text.startsWith('显示变量 ') || text.startsWith('显示变量"')) {
            block.opcode = 'data_showvariable';
            const vName = SnapXAstBridge.extractStringArg(text, 0, '变量');
            const varObj = SnapXAstBridge.getOrCreateVariable(target, vName, vm);
            block.fields.VARIABLE = { name: 'VARIABLE', id: varObj.id, value: varObj.name, variableType: '' };
        } else if (text.startsWith('隐藏变量(') || text.startsWith('隐藏变量 ') || text.startsWith('隐藏变量"')) {
            block.opcode = 'data_hidevariable';
            const vName = SnapXAstBridge.extractStringArg(text, 0, '变量');
            const varObj = SnapXAstBridge.getOrCreateVariable(target, vName, vm);
            block.fields.VARIABLE = { name: 'VARIABLE', id: varObj.id, value: varObj.name, variableType: '' };
        } else if (/^(\[[^\]]+\]|[a-zA-Z_一-龥][a-zA-Z0-9_一-龥]*)\.(追加|插入|删除|清空)\(/.test(text)) {
            const mm = /^(\[[^\]]+\]|[a-zA-Z_一-龥][a-zA-Z0-9_一-龥]*)\.(追加|插入|删除|清空)\((.*)\)$/.exec(text);
            const rawOwner = mm[1];
            const listName = rawOwner.startsWith('[') ? rawOwner.slice(1, -1).trim() : rawOwner;
            const op = mm[2];
            const args = SnapXAstBridge.splitArgs(mm[3]);
            const listObj = SnapXAstBridge.getOrCreateList(target, listName, vm);
            block.fields.LIST = { name: 'LIST', id: listObj.id, value: listObj.name, variableType: 'list' };
            if (op === '追加') {
                block.opcode = 'data_addtolist';
                SnapXAstBridge.compileExpressionInput(target, block, 'ITEM', args[0] || '', true, vm);
            } else if (op === '清空') {
                block.opcode = 'data_deletealloflist';
            } else if (op === '删除') {
                block.opcode = 'data_deleteoflist';
                SnapXAstBridge.compileExpressionInput(target, block, 'INDEX', args[0] || '1', false, vm);
            } else if (op === '插入') {
                block.opcode = 'data_insertatlist';
                SnapXAstBridge.compileExpressionInput(target, block, 'INDEX', args[0] || '1', false, vm);
                SnapXAstBridge.compileExpressionInput(target, block, 'ITEM', args[1] || '', true, vm);
            }
        } else if (text.startsWith('加入列表(') || text.startsWith('列表添加(') || text.startsWith('加入列表 ') || text.startsWith('列表添加 ')) {
            block.opcode = 'data_addtolist';
            let item = 'item';
            let listName = '列表';
            const naturalMatch = text.match(/(?:加入列表|列表添加)\s+(.+?)\s+到\s+["“']?([^"”']+)["”']?/);
            if (naturalMatch) {
                item = naturalMatch[1].trim();
                listName = naturalMatch[2].trim();
            } else {
                item = SnapXAstBridge.extractArg(text, 0, 'item');
                listName = SnapXAstBridge.extractStringArg(text, 1, '列表');
            }
            const listObj = SnapXAstBridge.getOrCreateList(target, listName, vm);
            block.fields.LIST = { name: 'LIST', id: listObj.id, value: listObj.name, variableType: 'list' };
            SnapXAstBridge.compileExpressionInput(target, block, 'ITEM', item, true, vm);
        } else if (text.startsWith('删除列表项(') || text.startsWith('从列表删除(') || text.startsWith('删除列表 ') || text.startsWith('删除列表项 ') || text.startsWith('从列表删除 ')) {
            let idx = '1';
            let listName = '列表';
            const naturalMatch = text.match(/删除列表\s+["“']?([^"”']+)["”']?\s+的第\s+(.+?)\s+项/);
            if (naturalMatch) {
                listName = naturalMatch[1].trim();
                idx = naturalMatch[2].trim();
            } else {
                idx = SnapXAstBridge.extractArg(text, 0, '1');
                listName = SnapXAstBridge.extractStringArg(text, 1, '列表');
            }
            block.opcode = 'data_deleteoflist';
            const listObj = SnapXAstBridge.getOrCreateList(target, listName, vm);
            block.fields.LIST = { name: 'LIST', id: listObj.id, value: listObj.name, variableType: 'list' };
            SnapXAstBridge.compileExpressionInput(target, block, 'INDEX', idx, false, vm);
        } else if (text.startsWith('清空列表(') || text.startsWith('清空列表 ') || text.startsWith('清空列表"')) {
            block.opcode = 'data_deletealloflist';
            const listName = SnapXAstBridge.extractStringArg(text, 0, '列表');
            const listObj = SnapXAstBridge.getOrCreateList(target, listName, vm);
            block.fields.LIST = { name: 'LIST', id: listObj.id, value: listObj.name, variableType: 'list' };
        } else if (text.startsWith('插入列表项(') || text.startsWith('插入列表项 ') || text.startsWith('插入 ')) {
            block.opcode = 'data_insertatlist';
            let item = 'item';
            let idx = '1';
            let listName = '列表';
            const naturalMatch = text.match(/插入\s+(.+?)\s+到\s+["“']?([^"”']+)["”']?\s+的第\s+(.+?)\s+项/);
            if (naturalMatch) {
                item = naturalMatch[1].trim();
                listName = naturalMatch[2].trim();
                idx = naturalMatch[3].trim();
            } else {
                item = SnapXAstBridge.extractArg(text, 0, 'item');
                idx = SnapXAstBridge.extractArg(text, 1, '1');
                listName = SnapXAstBridge.extractStringArg(text, 2, '列表');
            }
            const listObj = SnapXAstBridge.getOrCreateList(target, listName, vm);
            block.fields.LIST = { name: 'LIST', id: listObj.id, value: listObj.name, variableType: 'list' };
            SnapXAstBridge.compileExpressionInput(target, block, 'ITEM', item, true, vm);
            SnapXAstBridge.compileExpressionInput(target, block, 'INDEX', idx, false, vm);
        } else if (text.startsWith('替换列表项(') || text.startsWith('替换列表(') || text.startsWith('替换列表项 ') || text.startsWith('替换列表 ') || text.startsWith('替换 ')) {
            block.opcode = 'data_replaceitemoflist';
            let idx = '1';
            let listName = '列表';
            let item = 'item';
            const naturalMatch = text.match(/替换\s+["“']?([^"”']+)["”']?\s+的第\s+(.+?)\s+项\s+(?:为|是)\s+(.+)/);
            if (naturalMatch) {
                listName = naturalMatch[1].trim();
                idx = naturalMatch[2].trim();
                item = naturalMatch[3].trim();
            } else {
                idx = SnapXAstBridge.extractArg(text, 0, '1');
                listName = SnapXAstBridge.extractStringArg(text, 1, '列表');
                item = SnapXAstBridge.extractArg(text, 2, 'item');
            }
            const listObj = SnapXAstBridge.getOrCreateList(target, listName, vm);
            block.fields.LIST = { name: 'LIST', id: listObj.id, value: listObj.name, variableType: 'list' };
            SnapXAstBridge.compileExpressionInput(target, block, 'INDEX', idx, false, vm);
            SnapXAstBridge.compileExpressionInput(target, block, 'ITEM', item, true, vm);
        } else if (text.startsWith('显示列表(') || text.startsWith('显示列表 ') || text.startsWith('显示列表"')) {
            block.opcode = 'data_showlist';
            const listName = SnapXAstBridge.extractStringArg(text, 0, '列表');
            const listObj = SnapXAstBridge.getOrCreateList(target, listName, vm);
            block.fields.LIST = { name: 'LIST', id: listObj.id, value: listObj.name, variableType: 'list' };
        } else if (text.startsWith('隐藏列表(') || text.startsWith('隐藏列表 ') || text.startsWith('隐藏列表"')) {
            block.opcode = 'data_hidelist';
            const listName = SnapXAstBridge.extractStringArg(text, 0, '列表');
            const listObj = SnapXAstBridge.getOrCreateList(target, listName, vm);
            block.fields.LIST = { name: 'LIST', id: listObj.id, value: listObj.name, variableType: 'list' };
        } else if (text.startsWith('设 ') || /^(\[[^\]]+\]|[a-zA-Z0-9_一-龥☁]+)\s*[:=]\s*(.+)$/.test(text)) {
            // 赋值语法：设 变量 = 值、变量 = 值 或 [带空格变量] = 值
            const bareMatch = text.match(/^(\[[^\]]+\]|[a-zA-Z0-9_一-龥☁]+)\s*[:=]\s*(.+)$/);
            if (bareMatch && BUILT_IN_COMMANDS.has(bareMatch[1])) {
                // 内置指令不作为变量赋值
            } else {
                block.opcode = 'data_setvariableto';
                let assignStr = text.startsWith('设 ') ? text.substring(2).trim() : text;
                const eqIdx = assignStr.indexOf('=') !== -1 ? assignStr.indexOf('=') : assignStr.indexOf(':');
                if (eqIdx !== -1) {
                    const rawVName = assignStr.substring(0, eqIdx).trim();
                    const vName = (rawVName.startsWith('[') && rawVName.endsWith(']')) ? rawVName.slice(1, -1).trim() : rawVName;
                    const vVal = assignStr.substring(eqIdx + 1).trim();
                    const varObj = SnapXAstBridge.getOrCreateVariable(target, vName, vm);
                    block.fields.VARIABLE = { name: 'VARIABLE', id: varObj.id, value: varObj.name, variableType: '' };
                    SnapXAstBridge.compileExpressionInput(target, block, 'VALUE', vVal, false, vm);
                }
            }
        } else if (text.startsWith('[') && text.endsWith(']')) {
            const innerName = text.slice(1, -1).trim();
            if (SnapXAstBridge.hasList(target, innerName, vm)) {
                block.opcode = 'data_listcontents';
                const listObj = SnapXAstBridge.getOrCreateList(target, innerName, vm);
                block.fields.LIST = { name: 'LIST', id: listObj.id, value: listObj.name, variableType: 'list' };
            } else {
                block.opcode = 'data_variable';
                const varObj = SnapXAstBridge.getOrCreateVariable(target, innerName, vm);
                block.fields.VARIABLE = { name: 'VARIABLE', id: varObj.id, value: varObj.name, variableType: '' };
            }
        } else {
            if (SnapXAstBridge.directProcedureName(text)) {
                return SnapXAstBridge.compileProcedureCall(target, block, '调用 ' + text, vm);
            }

            // 显式拦截常见反直觉/不支持语句，禁止静默编译为变量或游离表达式
            if (/^(?:\[[^\]]+\]|[a-zA-Z_一-龥☁][a-zA-Z0-9_一-龥☁]*)\s*(?:\+\+|--)$/.test(text)) {
                throw new Error(`不支持自增/自减语法「${text}」，请改用 += 1 或 -= 1`);
            }
            if (/^(?:\[[^\]]+\]|[a-zA-Z_一-龥☁][a-zA-Z0-9_一-龥☁]*)\s*(?:\*=|\/=|%=)\s*.+$/.test(text)) {
                throw new Error(`不支持复合赋值「${text}」，请显式写成 x = x * (...)`);
            }
            if (text === '退出重复' || text === 'break') {
                throw new Error('Scratch 没有原生 break，暂不支持「退出重复」（停止(.此脚本) 会结束整个脚本，而非只退出当前循环）');
            }
            if (/^返回(?:\s+|$)/.test(text)) {
                throw new Error('「返回」仅可在返回值函数（函数 名称(...) { ... }）中使用');
            }
            // 默认兜底：仅当有实际文本且非控制字符时
            if (text && text !== '}' && text !== '{') {
                if (text.startsWith('说') || text.startsWith('say')) {
                    block.opcode = 'looks_say';
                    SnapXAstBridge.compileExpressionInput(target, block, 'MESSAGE', text.replace(/^(?:说|say)\s*/, ''), true, vm);
                } else {
                    // 检查是否为独立表达式积木（如 `(-133 - ([CAMERA Y] / 1))` 或 `(1 + 2)` 或 `字符数("a")` 或 `[var]`）
                    // 尝试使用 compileExpressionInput 解析独立表达式
                    try {
                        const dummyParent = { id: 'temp_dummy_root', inputs: {}, detached: block.topLevel };
                        SnapXAstBridge.compileExpressionInput(target, dummyParent, 'EXPR', text, false, vm);
                        const createdId = dummyParent.inputs.EXPR?.block || dummyParent.inputs.EXPR?.shadow;
                        if (createdId) {
                            const createdBlock = target.blocks._blocks[createdId];
                            if (createdBlock) {
                                block.opcode = createdBlock.opcode;
                                block.inputs = createdBlock.inputs || {};
                                block.fields = createdBlock.fields || {};
                                block.mutation = createdBlock.mutation;
                                for (const inp of Object.values(block.inputs)) {
                                    const childId = inp?.block;
                                    if (childId && target.blocks._blocks[childId]) {
                                        target.blocks._blocks[childId].parent = block.id;
                                    }
                                    const shadowId = inp?.shadow;
                                    if (shadowId && target.blocks._blocks[shadowId]) {
                                        target.blocks._blocks[shadowId].parent = block.id;
                                    }
                                }
                                delete target.blocks._blocks[createdId];
                                return;
                            }
                        }
                    } catch (e) {
                        // ignore and continue
                    }
                }
            }
        }
    }

    /**
     * 剥除首尾匹配的成对外层括号，并智能清理未闭合的残余括号 (例如 "1)" -> "1", "(1)" -> "1")
     */
    static stripOuterParens(str) {
        let raw = (str || '').trim();
        let changed = true;
        while (changed) {
            changed = false;
            if ((raw.startsWith('(') && raw.endsWith(')')) || (raw.startsWith('（') && raw.endsWith('）'))) {
                let depth = 0;
                let inQuote = null;
                let matchedAtEnd = false;
                for (let i = 0; i < raw.length; i++) {
                    const char = raw[i];
                    if (inQuote) {
                        if (char === inQuote && raw[i - 1] !== '\\') inQuote = null;
                        continue;
                    }
                    if (char === '"' || char === "'" || char === '“' || char === '”') {
                        inQuote = char === '“' ? '”' : char;
                        continue;
                    }
                    if (char === '(' || char === '（') {
                        depth++;
                    } else if (char === ')' || char === '）') {
                        depth--;
                        if (depth === 0) {
                            if (i === raw.length - 1) matchedAtEnd = true;
                            break;
                        }
                    }
                }
                if (matchedAtEnd) {
                    raw = raw.slice(1, -1).trim();
                    changed = true;
                }
            }
        }

        // 清理非字符串字面量中末尾多余的不匹配右括号（如 "1)" 或 "-464)"）
        if (!SnapXAstBridge.isSingleStringLiteral(raw)) {
            let openCount = 0;
            let closeCount = 0;
            let inQ = null;
            for (let i = 0; i < raw.length; i++) {
                const c = raw[i];
                if (inQ) {
                    if (c === inQ && raw[i - 1] !== '\\') inQ = null;
                    continue;
                }
                if (c === '"' || c === "'" || c === '“' || c === '”') {
                    inQ = c === '“' ? '”' : c;
                    continue;
                }
                if (c === '(' || c === '（') openCount++;
                if (c === ')' || c === '）') closeCount++;
            }
            if (closeCount > openCount && (raw.endsWith(')') || raw.endsWith('）'))) {
                raw = raw.slice(0, -1).trim();
            }
        }

        return raw;
    }

    /**
     * 寻找表达式顶层二元运算符（按运算符优先级从低到高由右往左匹配）
     */
    static findTopLevelBinaryOp(str) {
        const raw = (str || '').trim();
        const tiers = [
            ['或', '||'],
            ['与', '且', '&&'],
            ['==', '!=', '<=', '>=', '=', '<', '>'],
            ['包含', 'contains'],
            ['+', '-'],
            ['*', '/', '%', 'mod']
        ];

        for (let tierIdx = 0; tierIdx < tiers.length; tierIdx++) {
            const ops = tiers[tierIdx];
            let parenDepth = 0;
            let bracketDepth = 0;
            let inQuote = null;

            for (let i = raw.length - 1; i >= 0; i--) {
                const char = raw[i];
                if (inQuote) {
                    if (char === inQuote && raw[i - 1] !== '\\') inQuote = null;
                    continue;
                }
                if (char === '"' || char === "'" || char === '“' || char === '”') {
                    inQuote = char === '“' ? '”' : char;
                    continue;
                }
                if (char === ')' || char === '）') { parenDepth++; continue; }
                if (char === '(' || char === '（') { parenDepth--; continue; }
                if (char === ']' || char === '】') { bracketDepth++; continue; }
                if (char === '[' || char === '【') { bracketDepth--; continue; }

                if (parenDepth === 0 && bracketDepth === 0) {
                    for (const op of ops) {
                        const len = op.length;
                        if (raw.substring(i - len + 1, i + 1) === op) {
                            const left = raw.substring(0, i - len + 1).trim();
                            const right = raw.substring(i + 1).trim();
                            // 当 + 或 - 处于表达式开头或前置为运算符/左括号时（一元正负号，如 * -0.3, (-8 * -0.3)）跳过
                            if ((op === '-' || op === '+') && (left === '' || /[+\-*/%<>=!&|与且或(（[【,非!]\s*$/.test(left))) {
                                continue;
                            }
                            // 当 包含 / contains 右侧为括号（即函数调用 包含(...)）或前置为 "列表" (即 "列表包含(...)") 时跳过，交由函数表达式处理器
                            if ((op === '包含' || op === 'contains') && (right.startsWith('(') || right.startsWith('（') || left.endsWith('列表') || left.endsWith('list'))) {
                                continue;
                            }
                            // 当左操作数为空、或为一元非（非/!）、或结尾为运算符/左括号时跳过（不是合法二元运算左操作数）
                            if (left === '' || left === '非' || left === '!' || /[+\-*/%<>=!&|与且或(（[【,非!]\s*$/.test(left)) {
                                continue;
                            }
                            if (left && right) {
                                return { left, op, right };
                            }
                        }
                    }
                }
            }
        }
        return null;
    }

    /**
     * 编译表达式输入槽为对应的 Shadow 或 Reporter Block
     */
    static readExplicitArgument(block, text) {
        const match = /^(布尔)?形参\(("(?:[^"\\]|\\.)*")\)$/.exec(text);
        if (!match) return false;
        block.opcode = match[1] ? 'argument_reporter_boolean' : 'argument_reporter_string_number';
        block.fields.VALUE = {name: 'VALUE', value: JSON.parse(match[2])};
        return true;
    }

    static connectTargetMenu(target, owner, slot, menuId, expression, fallback, vm) {
        const dynamic = expression && !SnapXAstBridge.isSingleStringLiteral(expression) &&
            (expression.startsWith('[') || expression.includes('(') || SnapXAstBridge.hasVariable(target, expression, vm));
        if (!dynamic) {
            owner.inputs[slot] = {name: slot, block: menuId, shadow: menuId};
            return;
        }
        target.blocks._blocks[menuId].fields[slot].value = fallback;
        SnapXAstBridge.compileExpressionInput(target, owner, slot, expression, true, vm);
        owner.inputs[slot].shadow = menuId;
    }

    static compileExpressionInput(target, parentBlock, inputName, expr, preferText = false, vm = null) {
        if (expr === null || expr === undefined || expr === '') {
            if (preferText) {
                SnapXAstBridge.addTextInput(target, parentBlock, inputName, '');
            } else {
                SnapXAstBridge.addNumberInput(target, parentBlock, inputName, '0');
            }
            return;
        }

        let raw = SnapXAstBridge.stripOuterParens(String(expr).trim());
        raw = lowerSubscripts(raw);
        if (raw.startsWith('形参(') || raw.startsWith('布尔形参(')) {
            const arg = {id: generateId('arg_rep'), inputs: {}, fields: {}, next: null,
                topLevel: false, parent: parentBlock.id, shadow: false};
            if (SnapXAstBridge.readExplicitArgument(arg, raw)) {
                target.blocks.createBlock(arg);
                parentBlock.inputs[inputName] = {name: inputName, block: arg.id, shadow: null};
                return;
            }
        }

        if (raw.startsWith('文本框(') && raw.endsWith(')') && SnapXAstBridge.isSingleStringLiteral(raw.slice(4, -1))) {
            SnapXAstBridge.addTextInput(target, parentBlock, inputName, SnapXAstBridge.extractStringArg(raw, 0, ''));
            return;
        }
        if (raw.startsWith('普通数字(') && raw.endsWith(')') && SnapXAstBridge.isSingleStringLiteral(raw.slice(5, -1))) {
            SnapXAstBridge.addNumberInput(target, parentBlock, inputName, SnapXAstBridge.extractStringArg(raw, 0, ''), 'math_number');
            return;
        }
        if (raw.startsWith('数字(') && raw.endsWith(')') && SnapXAstBridge.isSingleStringLiteral(raw.slice(3, -1))) {
            SnapXAstBridge.addNumberInput(target, parentBlock, inputName, SnapXAstBridge.extractStringArg(raw, 0, ''));
            return;
        }

        // 布尔常量 (真/假)
        if (raw === '真' || raw === 'true') {
            const notId = generateId('not');
            target.blocks.createBlock({
                id: notId,
                opcode: 'operator_not',
                inputs: {},
                fields: {},
                next: null,
                topLevel: false,
                parent: parentBlock.id,
                shadow: false
            });
            parentBlock.inputs[inputName] = { name: inputName, block: notId, shadow: null };
            return;
        }

        if (raw === '假' || raw === 'false') {
            if (inputName === 'CONDITION' || inputName === 'OPERAND' || inputName === 'OPERAND1' || inputName === 'OPERAND2') {
                return;
            }
            if (preferText) {
                SnapXAstBridge.addTextInput(target, parentBlock, inputName, 'false');
            } else {
                SnapXAstBridge.addNumberInput(target, parentBlock, inputName, '0');
            }
            return;
        }

        // 1. 常量字符串 / 数字字面量优先处理
        if (SnapXAstBridge.isSingleStringLiteral(raw)) {
            let val = raw.slice(1, -1);
            if (raw.startsWith('"') && raw.endsWith('"')) {
                try {
                    val = JSON.parse(raw);
                } catch (e) {
                    val = raw.slice(1, -1);
                }
            }
            SnapXAstBridge.addTextInput(target, parentBlock, inputName, val);
            return;
        }

        if (/^-?(?:\d+(?:\.\d+)?(?:[eE][+-]?\d+)?|0x[0-9a-fA-F]+|0b[01]+|0o[0-7]+|Infinity|NaN)$/i.test(raw)) {
            if (preferText) {
                SnapXAstBridge.addTextInput(target, parentBlock, inputName, raw);
            } else {
                SnapXAstBridge.addNumberInput(target, parentBlock, inputName, raw);
            }
            return;
        }

        if (raw.startsWith('#') && /^#[0-9a-fA-F]{6}$/.test(raw)) {
            SnapXAstBridge.addColorInput(target, parentBlock, inputName, raw);
            return;
        }

        // 0. 自定义积木形参优先处理（防止形参名中包含 +、-、/ 等字符被误判为二元运算）
        const isProcArgEarly = Boolean(target._activeProcArgs && target._activeProcArgs.includes(raw));
        if (isProcArgEarly) {
            const isBool = raw.endsWith('?') || raw.endsWith('？') || raw.includes('?');
            const argRepId = generateId('arg_rep');
            const argBlock = {
                id: argRepId,
                opcode: isBool ? 'argument_reporter_boolean' : 'argument_reporter_string_number',
                inputs: {},
                fields: { VALUE: { name: 'VALUE', value: raw } },
                next: null,
                topLevel: false,
                parent: parentBlock.id,
                shadow: false
            };
            target.blocks.createBlock(argBlock);
            parentBlock.inputs[inputName] = { name: inputName, block: argRepId, shadow: null };
            return;
        }

        // 2. 检查顶层二元运算 (a + b, a - b, a * b, a / b, a > b, a < b, a = b, a 与 b, a 或 b, a % b)
        const binaryOp = SnapXAstBridge.findTopLevelBinaryOp(raw);
        if (binaryOp) {
            const opMap = {
                '+': 'operator_add',
                '-': 'operator_subtract',
                '*': 'operator_multiply',
                '/': 'operator_divide',
                '>': 'operator_gt',
                '<': 'operator_lt',
                '=': 'operator_equals',
                '==': 'operator_equals',
                '与': 'operator_and',
                '且': 'operator_and',
                '&&': 'operator_and',
                '或': 'operator_or',
                '||': 'operator_or',
                '包含': 'operator_contains',
                'contains': 'operator_contains',
                '%': 'operator_mod',
                'mod': 'operator_mod'
            };
            // Scratch 没有这三种比较积木。只对比较结果取反，不重复求值两侧表达式。
            const inverse = {'!=': '=', '>=': '<', '<=': '>'}[binaryOp.op];
            const opcode = opMap[inverse || binaryOp.op];
            if (!opcode) throw new Error(`不支持的二元运算符: ${binaryOp.op}`);
            const opId = generateId('op');
            const opBlock = {
                id: opId,
                opcode,
                inputs: {},
                fields: {},
                next: null,
                topLevel: false,
                parent: parentBlock.id,
                shadow: false
            };

            let leftInputName = 'OPERAND1';
            let rightInputName = 'OPERAND2';
            if (opcode === 'operator_contains') {
                leftInputName = 'STRING1';
                rightInputName = 'STRING2';
            } else if (opcode === 'operator_and' || opcode === 'operator_or') {
                leftInputName = 'OPERAND1';
                rightInputName = 'OPERAND2';
            } else if (opcode.startsWith('operator_') && (opcode.includes('add') || opcode.includes('subtract') || opcode.includes('multiply') || opcode.includes('divide') || opcode.includes('mod'))) {
                leftInputName = 'NUM1';
                rightInputName = 'NUM2';
            }

            SnapXAstBridge.compileExpressionInput(target, opBlock, leftInputName, binaryOp.left, false, vm);
            SnapXAstBridge.compileExpressionInput(target, opBlock, rightInputName, binaryOp.right, false, vm);

            if (inverse) {
                const notId = generateId('not');
                opBlock.parent = notId;
                target.blocks.createBlock({id: notId, opcode: 'operator_not',
                    inputs: {OPERAND: {name: 'OPERAND', block: opId, shadow: null}}, fields: {},
                    next: null, topLevel: false, parent: parentBlock.id, shadow: false});
                parentBlock.inputs[inputName] = {name: inputName, block: notId, shadow: null};
            } else {
                parentBlock.inputs[inputName] = {name: inputName, block: opId, shadow: null};
            }
            target.blocks.createBlock(opBlock);
            return;
        }

        // 3. 逻辑非 (非 a / !a)
        const notMatch = raw.match(/^(?:非|!)\s*(.*)$/);
        if (notMatch) {
            const inner = (notMatch[1] || '').trim();
            const opId = generateId('not');
            const opBlock = {
                id: opId,
                opcode: 'operator_not',
                inputs: {},
                fields: {},
                next: null,
                topLevel: false,
                parent: parentBlock.id,
                shadow: false
            };
            if (inner && inner !== '0' && inner !== '假' && inner !== 'false') {
                SnapXAstBridge.compileExpressionInput(target, opBlock, 'OPERAND', inner, false, vm);
            }
            target.blocks.createBlock(opBlock);
            parentBlock.inputs[inputName] = { name: inputName, block: opId, shadow: null };
            return;
        }

        // 列表内容读取 列表内容(...)
        if (raw.startsWith('列表内容(')) {
            const listName = SnapXAstBridge.extractStringArg(raw, 0, '列表');
            const listObj = SnapXAstBridge.getOrCreateList(target, listName, vm);
            const listBlockId = generateId('listcontents');
            const listBlock = {
                id: listBlockId,
                opcode: 'data_listcontents',
                inputs: {},
                fields: { LIST: { name: 'LIST', id: listObj.id, value: listObj.name, variableType: 'list' } },
                next: null,
                topLevel: false,
                parent: parentBlock.id,
                shadow: false
            };
            target.blocks.createBlock(listBlock);
            parentBlock.inputs[inputName] = { name: inputName, block: listBlockId, shadow: null };
            return;
        }

        // 变量读取 [varName]
        const varMatch = raw.match(/^\[([^\]]+)\]$/);
        if (varMatch) {
            const varName = varMatch[1];
            const hasVar = SnapXAstBridge.hasVariable(target, varName, vm);
            const hasList = SnapXAstBridge.hasList(target, varName, vm);
            if (!hasVar && hasList) {
                const listObj = SnapXAstBridge.getOrCreateList(target, varName, vm);
                const listBlockId = generateId('listcontents');
                const listBlock = {
                    id: listBlockId,
                    opcode: 'data_listcontents',
                    inputs: {},
                    fields: { LIST: { name: 'LIST', id: listObj.id, value: listObj.name, variableType: 'list' } },
                    next: null,
                    topLevel: false,
                    parent: parentBlock.id,
                    shadow: false
                };
                target.blocks.createBlock(listBlock);
                parentBlock.inputs[inputName] = { name: inputName, block: listBlockId, shadow: null };
                return;
            }

            const varObj = SnapXAstBridge.getOrCreateVariable(target, varName, vm);
            const varBlockId = generateId('var');
            const varBlock = {
                id: varBlockId,
                opcode: 'data_variable',
                inputs: {},
                fields: { VARIABLE: { name: 'VARIABLE', id: varObj.id, value: varObj.name, variableType: '' } },
                next: null,
                topLevel: false,
                parent: parentBlock.id,
                shadow: false
            };
            target.blocks.createBlock(varBlock);
            parentBlock.inputs[inputName] = { name: inputName, block: varBlockId, shadow: null };
            return;
        }

        // 列表读取与操作
        if (raw.startsWith('列表项(')) {
            const idx = SnapXAstBridge.extractArg(raw, 0, '1');
            const listName = SnapXAstBridge.extractStringArg(raw, 1, '列表');
            const listObj = SnapXAstBridge.getOrCreateList(target, listName, vm, parentBlock.detached);
            const bId = generateId('itemlist');
            const b = {
                id: bId,
                opcode: 'data_itemoflist',
                inputs: {},
                fields: { LIST: { name: 'LIST', id: listObj.id, value: listObj.name, variableType: 'list' } },
                next: null,
                topLevel: false,
                parent: parentBlock.id,
                shadow: false
            };
            SnapXAstBridge.compileExpressionInput(target, b, 'INDEX', idx, false, vm);
            target.blocks.createBlock(b);
            parentBlock.inputs[inputName] = { name: inputName, block: bId, shadow: null };
            return;
        }
        if (raw.startsWith('查找列表编号(')) {
            const item = SnapXAstBridge.extractArg(raw, 0, 'item');
            const listName = SnapXAstBridge.extractStringArg(raw, 1, '列表');
            const listObj = SnapXAstBridge.getOrCreateList(target, listName, vm);
            const bId = generateId('itemnum');
            const b = {
                id: bId,
                opcode: 'data_itemnumoflist',
                inputs: {},
                fields: { LIST: { name: 'LIST', id: listObj.id, value: listObj.name, variableType: 'list' } },
                next: null,
                topLevel: false,
                parent: parentBlock.id,
                shadow: false
            };
            SnapXAstBridge.compileExpressionInput(target, b, 'ITEM', item, true, vm);
            target.blocks.createBlock(b);
            parentBlock.inputs[inputName] = { name: inputName, block: bId, shadow: null };
            return;
        }
        if (raw.startsWith('列表长度(')) {
            const listName = SnapXAstBridge.extractStringArg(raw, 0, '列表');
            const listObj = SnapXAstBridge.getOrCreateList(target, listName, vm);
            const bId = generateId('lenlist');
            const b = {
                id: bId,
                opcode: 'data_lengthoflist',
                inputs: {},
                fields: { LIST: { name: 'LIST', id: listObj.id, value: listObj.name, variableType: 'list' } },
                next: null,
                topLevel: false,
                parent: parentBlock.id,
                shadow: false
            };
            target.blocks.createBlock(b);
            parentBlock.inputs[inputName] = { name: inputName, block: bId, shadow: null };
            return;
        }
        if (raw.startsWith('列表包含(')) {
            const listName = SnapXAstBridge.extractStringArg(raw, 0, '列表');
            const item = SnapXAstBridge.extractArg(raw, 1, 'item');
            const listObj = SnapXAstBridge.getOrCreateList(target, listName, vm);
            const bId = generateId('containslist');
            const b = {
                id: bId,
                opcode: 'data_listcontainsitem',
                inputs: {},
                fields: { LIST: { name: 'LIST', id: listObj.id, value: listObj.name, variableType: 'list' } },
                next: null,
                topLevel: false,
                parent: parentBlock.id,
                shadow: false
            };
            SnapXAstBridge.compileExpressionInput(target, b, 'ITEM', item, true, vm);
            target.blocks.createBlock(b);
            parentBlock.inputs[inputName] = { name: inputName, block: bId, shadow: null };
            return;
        }

        // 数学函数 (sqrt, sin, cos, abs, floor, ceiling...)
        const mathOpMatch = raw.match(/^(sqrt|sin|cos|tan|asin|acos|atan|ln|log|e \^|10 \^|abs|floor|ceiling)\((.*)\)$/);
        if (mathOpMatch) {
            const mathId = generateId('math');
            const opBlock = {
                id: mathId,
                opcode: 'operator_mathop',
                inputs: {},
                fields: { OPERATOR: { name: 'OPERATOR', value: mathOpMatch[1] } },
                next: null,
                topLevel: false,
                parent: parentBlock.id,
                shadow: false
            };
            SnapXAstBridge.compileExpressionInput(target, opBlock, 'NUM', mathOpMatch[2], false, vm);
            target.blocks.createBlock(opBlock);
            parentBlock.inputs[inputName] = { name: inputName, block: mathId, shadow: null };
            return;
        }

        // 中文数学函数支持 (绝对值, 正弦, 余弦, 正切, 平方根, 向上取整, 向下取整, 自然对数, 常用对数等)
        const chineseMathMatch = raw.match(/^(?:绝对值|正弦|余弦|正切|反正弦|反余弦|反正切|平方根|向上取整|向下取整|天花板|地板|自然对数|常用对数|e的次方|10的次方)\s*(?:\((.*)\)|(.+))$/);
        if (chineseMathMatch) {
            const funcNameMatch = raw.match(/^(绝对值|正弦|余弦|正切|反正弦|反余弦|反正切|平方根|向上取整|向下取整|天花板|地板|自然对数|常用对数|e的次方|10的次方)/);
            const funcName = funcNameMatch ? funcNameMatch[1] : '绝对值';
            const numArg = (chineseMathMatch[1] || chineseMathMatch[2] || '0').trim();
            const opNameMap = {
                '绝对值': 'abs',
                '正弦': 'sin',
                '余弦': 'cos',
                '正切': 'tan',
                '反正弦': 'asin',
                '反余弦': 'acos',
                '反正切': 'atan',
                '平方根': 'sqrt',
                '向上取整': 'ceiling',
                '天花板': 'ceiling',
                '向下取整': 'floor',
                '地板': 'floor',
                '自然对数': 'ln',
                '常用对数': 'log',
                'e的次方': 'e ^',
                '10的次方': '10 ^'
            };
            const opVal = opNameMap[funcName] || 'abs';
            const mathId = generateId('math');
            const opBlock = {
                id: mathId,
                opcode: 'operator_mathop',
                inputs: {},
                fields: { OPERATOR: { name: 'OPERATOR', value: opVal } },
                next: null,
                topLevel: false,
                parent: parentBlock.id,
                shadow: false
            };
            SnapXAstBridge.compileExpressionInput(target, opBlock, 'NUM', numArg, false, vm);
            target.blocks.createBlock(opBlock);
            parentBlock.inputs[inputName] = { name: inputName, block: mathId, shadow: null };
            return;
        }

        if (raw.startsWith('平方根(')) {
            const mathId = generateId('math');
            const opBlock = {
                id: mathId,
                opcode: 'operator_mathop',
                inputs: {},
                fields: { OPERATOR: { name: 'OPERATOR', value: 'sqrt' } },
                next: null,
                topLevel: false,
                parent: parentBlock.id,
                shadow: false
            };
            const num = SnapXAstBridge.extractArg(raw, 0, '9');
            SnapXAstBridge.compileExpressionInput(target, opBlock, 'NUM', num, false, vm);
            target.blocks.createBlock(opBlock);
            parentBlock.inputs[inputName] = { name: inputName, block: mathId, shadow: null };
            return;
        }

        // 随机数
        if (raw.startsWith('随机数(') || raw.startsWith('随机数 ') || raw.startsWith('随机数（')) {
            let from = '1';
            let to = '10';
            if (raw.startsWith('随机数(') || raw.startsWith('随机数（')) {
                from = SnapXAstBridge.extractArg(raw, 0, '1');
                to = SnapXAstBridge.extractArg(raw, 1, '10');
            } else {
                const afterCmd = raw.replace(/^随机数\s+/, '').trim();
                const toIdx = afterCmd.indexOf(' 到 ');
                if (toIdx !== -1) {
                    from = afterCmd.slice(0, toIdx).trim();
                    to = afterCmd.slice(toIdx + 3).trim();
                } else {
                    from = SnapXAstBridge.extractArg(raw, 0, '1');
                    to = SnapXAstBridge.extractArg(raw, 1, '10');
                }
            }
            const opId = generateId('rand');
            const opBlock = {
                id: opId,
                opcode: 'operator_random',
                inputs: {},
                fields: {},
                next: null,
                topLevel: false,
                parent: parentBlock.id,
                shadow: false
            };
            SnapXAstBridge.compileExpressionInput(target, opBlock, 'FROM', from, false, vm);
            SnapXAstBridge.compileExpressionInput(target, opBlock, 'TO', to, false, vm);
            target.blocks.createBlock(opBlock);
            parentBlock.inputs[inputName] = { name: inputName, block: opId, shadow: null };
            return;
        }

        // 字符串运算
        if (raw.startsWith('连接(') || raw.startsWith('连接 ') || raw.startsWith('连接（')) {
            let s1 = 'hello';
            let s2 = 'world';
            if (raw.startsWith('连接(') || raw.startsWith('连接（')) {
                s1 = SnapXAstBridge.extractArg(raw, 0, 'hello');
                s2 = SnapXAstBridge.extractArg(raw, 1, 'world');
            } else {
                const afterCmd = raw.replace(/^连接\s+/, '').trim();
                const parsedTokens = SnapXAstBridge.splitArgs(afterCmd);
                if (parsedTokens.length >= 2) {
                    s1 = parsedTokens[0];
                    s2 = parsedTokens.slice(1).join(' ');
                } else {
                    // 智能提取首个 token 与剩余部分
                    let i = 0;
                    if (afterCmd[0] === '"' || afterCmd[0] === "'" || afterCmd[0] === '“') {
                        const q = afterCmd[0] === '“' ? '”' : afterCmd[0];
                        i++;
                        while (i < afterCmd.length) {
                            if (afterCmd[i] === '\\') { i += 2; continue; }
                            if (afterCmd[i] === q) { i++; break; }
                            i++;
                        }
                    } else if (afterCmd[0] === '(' || afterCmd[0] === '（') {
                        const closeP = afterCmd[0] === '（' ? '）' : ')';
                        let depth = 1;
                        i++;
                        while (i < afterCmd.length && depth > 0) {
                            if (afterCmd[i] === afterCmd[0]) depth++;
                            else if (afterCmd[i] === closeP) depth--;
                            i++;
                        }
                    } else {
                        while (i < afterCmd.length && !/\s/.test(afterCmd[i])) {
                            i++;
                        }
                    }
                    s1 = afterCmd.slice(0, i).trim() || 'hello';
                    s2 = afterCmd.slice(i).trim() || 'world';
                }
            }
            const opId = generateId('join');
            const opBlock = {
                id: opId,
                opcode: 'operator_join',
                inputs: {},
                fields: {},
                next: null,
                topLevel: false,
                parent: parentBlock.id,
                shadow: false
            };
            SnapXAstBridge.compileExpressionInput(target, opBlock, 'STRING1', s1, true, vm);
            SnapXAstBridge.compileExpressionInput(target, opBlock, 'STRING2', s2, true, vm);
            target.blocks.createBlock(opBlock);
            parentBlock.inputs[inputName] = { name: inputName, block: opId, shadow: null };
            return;
        }
        if (raw.startsWith('字符(') || raw.startsWith('第几个字符(')) {
            const l = SnapXAstBridge.extractArg(raw, 0, '1');
            const s = SnapXAstBridge.extractArg(raw, 1, 'world');
            const opId = generateId('letter');
            const opBlock = {
                id: opId,
                opcode: 'operator_letter_of',
                inputs: {},
                fields: {},
                next: null,
                topLevel: false,
                parent: parentBlock.id,
                shadow: false
            };
            SnapXAstBridge.compileExpressionInput(target, opBlock, 'LETTER', l, false, vm);
            SnapXAstBridge.compileExpressionInput(target, opBlock, 'STRING', s, true, vm);
            target.blocks.createBlock(opBlock);
            parentBlock.inputs[inputName] = { name: inputName, block: opId, shadow: null };
            return;
        }
        const lenMatch = raw.match(/^(?:字符数|字符串长度)\s*(?:\((.*)\)|(.+))$/);
        if (lenMatch || raw.startsWith('字符数(') || raw.startsWith('字符串长度(') || raw.startsWith('字符数 ') || raw.startsWith('字符串长度 ')) {
            const s = lenMatch ? (lenMatch[1] || lenMatch[2] || '').trim() : SnapXAstBridge.extractArg(raw, 0, 'world');
            const opId = generateId('length');
            const opBlock = {
                id: opId,
                opcode: 'operator_length',
                inputs: {},
                fields: {},
                next: null,
                topLevel: false,
                parent: parentBlock.id,
                shadow: false
            };
            SnapXAstBridge.compileExpressionInput(target, opBlock, 'STRING', s, true, vm);
            target.blocks.createBlock(opBlock);
            parentBlock.inputs[inputName] = { name: inputName, block: opId, shadow: null };
            return;
        }
        const containsMatch = raw.match(/^(?:包含\s*\((.+?)\s*,\s*(.+?)\)|(.+?)\s+包含\s+(.+))$/);
        if (containsMatch || raw.startsWith('包含(')) {
            let s1 = 'apple';
            let s2 = 'a';
            if (raw.startsWith('包含(')) {
                s1 = SnapXAstBridge.extractArg(raw, 0, 'apple');
                s2 = SnapXAstBridge.extractArg(raw, 1, 'a');
            } else if (containsMatch) {
                s1 = (containsMatch[1] || containsMatch[3] || 'apple').trim();
                s2 = (containsMatch[2] || containsMatch[4] || 'a').trim();
            }
            const opId = generateId('contains');
            const opBlock = {
                id: opId,
                opcode: 'operator_contains',
                inputs: {},
                fields: {},
                next: null,
                topLevel: false,
                parent: parentBlock.id,
                shadow: false
            };
            SnapXAstBridge.compileExpressionInput(target, opBlock, 'STRING1', s1, true, vm);
            SnapXAstBridge.compileExpressionInput(target, opBlock, 'STRING2', s2, true, vm);
            target.blocks.createBlock(opBlock);
            parentBlock.inputs[inputName] = { name: inputName, block: opId, shadow: null };
            return;
        }
        const roundMatch = raw.match(/^四舍五入\s*(?:\((.*)\)|(.+))$/);
        if (roundMatch || raw.startsWith('四舍五入(') || raw.startsWith('四舍五入 ')) {
            const num = roundMatch ? (roundMatch[1] || roundMatch[2] || '0').trim() : SnapXAstBridge.extractArg(raw, 0, '0');
            const opId = generateId('round');
            const opBlock = {
                id: opId,
                opcode: 'operator_round',
                inputs: {},
                fields: {},
                next: null,
                topLevel: false,
                parent: parentBlock.id,
                shadow: false
            };
            SnapXAstBridge.compileExpressionInput(target, opBlock, 'NUM', num, false, vm);
            target.blocks.createBlock(opBlock);
            parentBlock.inputs[inputName] = { name: inputName, block: opId, shadow: null };
            return;
        }

        // 列表长度/项数 Reporter
        const memberListLen = /^(\[[^\]]+\]|[a-zA-Z_一-龥][a-zA-Z0-9_一-龥]*)\.长度$/.exec(raw);
        if (memberListLen) {
            const listName = memberListLen[1].startsWith('[') ? memberListLen[1].slice(1, -1).trim() : memberListLen[1];
            const listObj = SnapXAstBridge.getOrCreateList(target, listName, vm);
            const bId = generateId('list_len');
            target.blocks.createBlock({
                id: bId, opcode: 'data_lengthoflist', inputs: {},
                fields: { LIST: { name: 'LIST', id: listObj.id, value: listObj.name, variableType: 'list' } },
                next: null, topLevel: false, parent: parentBlock.id, shadow: false
            });
            parentBlock.inputs[inputName] = { name: inputName, block: bId, shadow: null };
            return;
        }
        const memberListFn = /^(\[[^\]]+\]|[a-zA-Z_一-龥][a-zA-Z0-9_一-龥]*)\.(包含|查找)\((.*)\)$/.exec(raw);
        if (memberListFn) {
            const listName = memberListFn[1].startsWith('[') ? memberListFn[1].slice(1, -1).trim() : memberListFn[1];
            const listObj = SnapXAstBridge.getOrCreateList(target, listName, vm);
            const isContains = memberListFn[2] === '包含';
            const bId = generateId(isContains ? 'list_contains' : 'list_itemnum');
            const opBlock = {
                id: bId, opcode: isContains ? 'data_listcontainsitem' : 'data_itemnumoflist', inputs: {},
                fields: { LIST: { name: 'LIST', id: listObj.id, value: listObj.name, variableType: 'list' } },
                next: null, topLevel: false, parent: parentBlock.id, shadow: false
            };
            SnapXAstBridge.compileExpressionInput(target, opBlock, 'ITEM', memberListFn[3].trim(), true, vm);
            target.blocks.createBlock(opBlock);
            parentBlock.inputs[inputName] = { name: inputName, block: bId, shadow: null };
            return;
        }
        const listLenMatch = raw.match(/^(?:列表\s*["“']?([^"”']+)["”']?\s*的长度|列表长度\s*(?:\((.*)\)|(.+)))$/);
        if (listLenMatch || raw.startsWith('列表长度(') || raw.startsWith('列表长度 ')) {
            const listName = listLenMatch ? (listLenMatch[1] || listLenMatch[2] || listLenMatch[3] || '').trim() : SnapXAstBridge.extractStringArg(raw, 0, '列表');
            const listObj = SnapXAstBridge.getOrCreateList(target, listName, vm);
            const opId = generateId('listlen');
            const opBlock = {
                id: opId,
                opcode: 'data_lengthoflist',
                inputs: {},
                fields: { LIST: { name: 'LIST', id: listObj.id, value: listObj.name, variableType: 'list' } },
                next: null,
                topLevel: false,
                parent: parentBlock.id,
                shadow: false
            };
            target.blocks.createBlock(opBlock);
            parentBlock.inputs[inputName] = { name: inputName, block: opId, shadow: null };
            return;
        }

        // 侦测与外观状态返回值
        if (raw === 'x坐标()' || raw === 'x坐标') {
            const bId = generateId('xpos');
            target.blocks.createBlock({ id: bId, opcode: 'motion_xposition', inputs: {}, fields: {}, next: null, topLevel: false, parent: parentBlock.id, shadow: false });
            parentBlock.inputs[inputName] = { name: inputName, block: bId, shadow: null };
            return;
        }
        if (raw === 'y坐标()' || raw === 'y坐标') {
            const bId = generateId('ypos');
            target.blocks.createBlock({ id: bId, opcode: 'motion_yposition', inputs: {}, fields: {}, next: null, topLevel: false, parent: parentBlock.id, shadow: false });
            parentBlock.inputs[inputName] = { name: inputName, block: bId, shadow: null };
            return;
        }
        if (raw === '方向()' || raw === '方向') {
            const bId = generateId('dir');
            target.blocks.createBlock({ id: bId, opcode: 'motion_direction', inputs: {}, fields: {}, next: null, topLevel: false, parent: parentBlock.id, shadow: false });
            parentBlock.inputs[inputName] = { name: inputName, block: bId, shadow: null };
            return;
        }
        if (raw === '大小()' || raw === '大小') {
            const bId = generateId('size');
            target.blocks.createBlock({ id: bId, opcode: 'looks_size', inputs: {}, fields: {}, next: null, topLevel: false, parent: parentBlock.id, shadow: false });
            parentBlock.inputs[inputName] = { name: inputName, block: bId, shadow: null };
            return;
        }
        if (raw.startsWith('造型(') || raw === '造型编号' || raw === '造型名称') {
            let menu = 'number';
            if (raw === '造型名称') {
                menu = 'name';
            } else if (raw.startsWith('造型(')) {
                const arg = SnapXAstBridge.extractStringArg(raw, 0, 'number');
                if (arg === 'name' || arg === '名称' || arg === '造型名称') menu = 'name';
                else menu = 'number';
            }
            const bId = generateId('costume_num_name');
            target.blocks.createBlock({
                id: bId,
                opcode: 'looks_costumenumbername',
                inputs: {},
                fields: { NUMBER_NAME: { name: 'NUMBER_NAME', value: menu } },
                next: null,
                topLevel: false,
                parent: parentBlock.id,
                shadow: false
            });
            parentBlock.inputs[inputName] = { name: inputName, block: bId, shadow: null };
            return;
        }
        if (raw.startsWith('背景(') || raw === '背景编号' || raw === '背景名称') {
            let menu = 'number';
            if (raw === '背景名称') {
                menu = 'name';
            } else if (raw.startsWith('背景(')) {
                const arg = SnapXAstBridge.extractStringArg(raw, 0, 'number');
                if (arg === 'name' || arg === '名称' || arg === '背景名称') menu = 'name';
                else menu = 'number';
            }
            const bId = generateId('backdrop_num_name');
            target.blocks.createBlock({
                id: bId,
                opcode: 'looks_backdropnumbername',
                inputs: {},
                fields: { NUMBER_NAME: { name: 'NUMBER_NAME', value: menu } },
                next: null,
                topLevel: false,
                parent: parentBlock.id,
                shadow: false
            });
            parentBlock.inputs[inputName] = { name: inputName, block: bId, shadow: null };
            return;
        }
        if (raw.startsWith('读取属性(')) {
            const rawObj = SnapXAstBridge.extractArg(raw, 0, '.舞台');
            const rawProp = SnapXAstBridge.extractArg(raw, 1, '.x坐标');
            const objTrim = rawObj.trim();
            const obj = (objTrim === '.舞台' || objTrim === '"_stage_"' || objTrim === '"舞台"') ? '_stage_' : SnapXAstBridge.extractStringArg(raw, 0, '_stage_');
            const propTrim = rawProp.trim();
            const propMap = {
                '.x坐标': 'x position', '.y坐标': 'y position', '.方向': 'direction',
                '.造型编号': 'costume #', '.造型名称': 'costume name',
                '.背景编号': 'backdrop #', '.背景名称': 'backdrop name',
                '.大小': 'size', '.音量': 'volume'
            };
            const prop = propMap[propTrim] || SnapXAstBridge.extractStringArg(raw, 1, 'x position');
            const bId = generateId('sense_of');
            const menuId = generateId('sense_obj_menu');
            target.blocks.createBlock({
                id: menuId, opcode: 'sensing_of_object_menu', inputs: {},
                fields: { OBJECT: { name: 'OBJECT', value: obj } },
                next: null, topLevel: false, parent: bId, shadow: true
            });
            const sensor = {
                id: bId, opcode: 'sensing_of', inputs: {},
                fields: { PROPERTY: { name: 'PROPERTY', value: prop } },
                next: null, topLevel: false, parent: parentBlock.id, shadow: false
            };
            const objDot = objTrim === '.舞台';
            SnapXAstBridge.connectTargetMenu(target, sensor, 'OBJECT', menuId, objDot ? '' : rawObj, '_stage_', vm);
            target.blocks.createBlock(sensor);
            parentBlock.inputs[inputName] = { name: inputName, block: bId, shadow: null };
            return;
        }
        if (raw.startsWith('属性(')) {
            const prop = SnapXAstBridge.extractStringArg(raw, 0, 'x position');
            const obj = SnapXAstBridge.extractStringArg(raw, 1, '_stage_');
            const bId = generateId('sense_of');
            const menuId = generateId('sense_obj_menu');
            target.blocks.createBlock({
                id: menuId,
                opcode: 'sensing_of_object_menu',
                inputs: {},
                fields: { OBJECT: { name: 'OBJECT', value: obj } },
                next: null,
                topLevel: false,
                parent: bId,
                shadow: true
            });
            const sensor = {
                id: bId,
                opcode: 'sensing_of',
                inputs: {},
                fields: { PROPERTY: { name: 'PROPERTY', value: prop } },
                next: null,
                topLevel: false,
                parent: parentBlock.id,
                shadow: false
            };
            SnapXAstBridge.connectTargetMenu(target, sensor, 'OBJECT', menuId,
                SnapXAstBridge.extractArg(raw, 1, ''), '_stage_', vm);
            target.blocks.createBlock(sensor);
            parentBlock.inputs[inputName] = { name: inputName, block: bId, shadow: null };
            return;
        }
        if (raw.startsWith('当前时间(') || raw.startsWith('时间(')) {
            let menu = SnapXAstBridge.extractStringArg(raw, 0, 'YEAR');
            if (menu === '年') menu = 'YEAR';
            if (menu === '月') menu = 'MONTH';
            if (menu === '日' || menu === '日期') menu = 'DATE';
            if (menu === '星期') menu = 'DAYOFWEEK';
            if (menu === '时' || menu === '小时') menu = 'HOUR';
            if (menu === '分' || menu === '分钟') menu = 'MINUTE';
            if (menu === '秒') menu = 'SECOND';
            const bId = generateId('sense_cur');
            target.blocks.createBlock({
                id: bId,
                opcode: 'sensing_current',
                inputs: {},
                fields: { CURRENTMENU: { name: 'CURRENTMENU', value: menu } },
                next: null,
                topLevel: false,
                parent: parentBlock.id,
                shadow: false
            });
            parentBlock.inputs[inputName] = { name: inputName, block: bId, shadow: null };
            return;
        }
        if (raw === '音量()' || raw === '音量') {
            const bId = generateId('vol');
            target.blocks.createBlock({ id: bId, opcode: 'sound_volume', inputs: {}, fields: {}, next: null, topLevel: false, parent: parentBlock.id, shadow: false });
            parentBlock.inputs[inputName] = { name: inputName, block: bId, shadow: null };
            return;
        }
        if (raw === '回答()' || raw === '回答') {
            const bId = generateId('ans');
            target.blocks.createBlock({ id: bId, opcode: 'sensing_answer', inputs: {}, fields: {}, next: null, topLevel: false, parent: parentBlock.id, shadow: false });
            parentBlock.inputs[inputName] = { name: inputName, block: bId, shadow: null };
            return;
        }
        if (raw === '鼠标按下()' || raw === '鼠标按下') {
            const bId = generateId('msdown');
            target.blocks.createBlock({ id: bId, opcode: 'sensing_mousedown', inputs: {}, fields: {}, next: null, topLevel: false, parent: parentBlock.id, shadow: false });
            parentBlock.inputs[inputName] = { name: inputName, block: bId, shadow: null };
            return;
        }
        if (raw === '鼠标x坐标()' || raw === '鼠标x坐标') {
            const bId = generateId('msx');
            target.blocks.createBlock({ id: bId, opcode: 'sensing_mousex', inputs: {}, fields: {}, next: null, topLevel: false, parent: parentBlock.id, shadow: false });
            parentBlock.inputs[inputName] = { name: inputName, block: bId, shadow: null };
            return;
        }
        if (raw === '鼠标y坐标()' || raw === '鼠标y坐标') {
            const bId = generateId('msy');
            target.blocks.createBlock({ id: bId, opcode: 'sensing_mousey', inputs: {}, fields: {}, next: null, topLevel: false, parent: parentBlock.id, shadow: false });
            parentBlock.inputs[inputName] = { name: inputName, block: bId, shadow: null };
            return;
        }
        if (raw === '响度()' || raw === '响度') {
            const bId = generateId('loud');
            target.blocks.createBlock({ id: bId, opcode: 'sensing_loudness', inputs: {}, fields: {}, next: null, topLevel: false, parent: parentBlock.id, shadow: false });
            parentBlock.inputs[inputName] = { name: inputName, block: bId, shadow: null };
            return;
        }
        if (raw === '计时器()' || raw === '计时器') {
            const bId = generateId('timer');
            target.blocks.createBlock({ id: bId, opcode: 'sensing_timer', inputs: {}, fields: {}, next: null, topLevel: false, parent: parentBlock.id, shadow: false });
            parentBlock.inputs[inputName] = { name: inputName, block: bId, shadow: null };
            return;
        }
        if (raw === '2000年以来的天数()' || raw === '2000年以来的天数') {
            const bId = generateId('days2000');
            target.blocks.createBlock({ id: bId, opcode: 'sensing_dayssince2000', inputs: {}, fields: {}, next: null, topLevel: false, parent: parentBlock.id, shadow: false });
            parentBlock.inputs[inputName] = { name: inputName, block: bId, shadow: null };
            return;
        }
        if (raw === '用户名()' || raw === '用户名') {
            const bId = generateId('usr');
            target.blocks.createBlock({ id: bId, opcode: 'sensing_username', inputs: {}, fields: {}, next: null, topLevel: false, parent: parentBlock.id, shadow: false });
            parentBlock.inputs[inputName] = { name: inputName, block: bId, shadow: null };
            return;
        }
        if (raw === '计数器()' || raw === '计数器') {
            const bId = generateId('cnt');
            target.blocks.createBlock({ id: bId, opcode: 'control_get_counter', inputs: {}, fields: {}, next: null, topLevel: false, parent: parentBlock.id, shadow: false });
            parentBlock.inputs[inputName] = { name: inputName, block: bId, shadow: null };
            return;
        }
        if (raw.startsWith('碰到(') || raw.startsWith('碰到 ') || raw === '碰到边缘') {
            let obj = '_mouse_';
            if (raw === '碰到边缘') {
                obj = '_edge_';
            } else {
                const rawTouch = SnapXAstBridge.extractArg(raw, 0, '_mouse_');
                const resolvedTouch = resolveMenuValue('touchingTarget', rawTouch);
                obj = resolvedTouch.recognized ? resolvedTouch.native : SnapXAstBridge.extractStringArg(raw, 0, '_mouse_');
            }
            const bId = generateId('touch');
            const menuId = generateId('touchmenu');
            target.blocks.createBlock({
                id: menuId,
                opcode: 'sensing_touchingobjectmenu',
                inputs: {},
                fields: { TOUCHINGOBJECTMENU: { name: 'TOUCHINGOBJECTMENU', value: obj } },
                next: null,
                topLevel: false,
                parent: bId,
                shadow: true
            });
            const sensor = {
                id: bId,
                opcode: 'sensing_touchingobject',
                inputs: {},
                fields: {},
                next: null,
                topLevel: false,
                parent: parentBlock.id,
                shadow: false
            };
            const rawTouchArg = SnapXAstBridge.extractArg(raw, 0, '');
            const touchDot = /^\.[a-zA-Z_一-龥][a-zA-Z0-9_一-龥]*$/.test(rawTouchArg.trim());
            SnapXAstBridge.connectTargetMenu(target, sensor, 'TOUCHINGOBJECTMENU', menuId,
                touchDot ? '' : rawTouchArg, '_mouse_', vm);
            target.blocks.createBlock(sensor);
            parentBlock.inputs[inputName] = { name: inputName, block: bId, shadow: null };
            return;
        }
        if (raw.startsWith('颜色碰到颜色(')) {
            const c1 = SnapXAstBridge.extractArg(raw, 0, '#000000');
            const c2 = SnapXAstBridge.extractArg(raw, 1, '#FFFFFF');
            const bId = generateId('coltouchcol');
            const b = {
                id: bId,
                opcode: 'sensing_coloristouchingcolor',
                inputs: {},
                fields: {},
                next: null,
                topLevel: false,
                parent: parentBlock.id,
                shadow: false
            };
            SnapXAstBridge.compileExpressionInput(target, b, 'COLOR', normalizeColorValue(c1), false, vm);
            SnapXAstBridge.compileExpressionInput(target, b, 'COLOR2', normalizeColorValue(c2), false, vm);
            target.blocks.createBlock(b);
            parentBlock.inputs[inputName] = { name: inputName, block: bId, shadow: null };
            return;
        }
        if (raw.startsWith('碰到颜色(')) {
            const rawCol = SnapXAstBridge.extractArg(raw, 0, '#000000');
            const col = normalizeColorValue(rawCol);
            const bId = generateId('touchcol');
            const b = {
                id: bId,
                opcode: 'sensing_touchingcolor',
                inputs: {},
                fields: {},
                next: null,
                topLevel: false,
                parent: parentBlock.id,
                shadow: false
            };
            SnapXAstBridge.compileExpressionInput(target, b, 'COLOR', col, false, vm);
            target.blocks.createBlock(b);
            parentBlock.inputs[inputName] = { name: inputName, block: bId, shadow: null };
            return;
        }
        if (raw.startsWith('按键按下(') || raw.startsWith('按下键(') || raw.includes('被按住') || raw.includes('被按下')) {
            const keyArg = SnapXAstBridge.extractArg(raw, 0, 'space');
            const bId = generateId('key');
            const b = {
                id: bId,
                opcode: 'sensing_keypressed',
                inputs: {},
                fields: {},
                next: null,
                topLevel: false,
                parent: parentBlock.id,
                shadow: false
            };

            let isLiteral = false;
            let literalVal = '';
            if ((keyArg.startsWith('"') && keyArg.endsWith('"')) || (keyArg.startsWith("'") && keyArg.endsWith("'")) || (keyArg.startsWith('“') && keyArg.endsWith('”'))) {
                isLiteral = true;
                literalVal = keyArg.slice(1, -1);
            } else if (/^\.[a-zA-Z_一-龥][a-zA-Z0-9_一-龥]*$/.test(keyArg)) {
                isLiteral = true;
                literalVal = keyArg.slice(1);
            } else if (!keyArg.includes('(') && !keyArg.includes('[') && !keyArg.includes('+') && !keyArg.includes('-') && !keyArg.includes('*') && !keyArg.includes('/') && !keyArg.includes(' ') && !keyArg.includes('=')) {
                const isVar = target.lookupVariableByNameAndType ? target.lookupVariableByNameAndType(keyArg, '') : null;
                if (!isVar) {
                    isLiteral = true;
                    literalVal = keyArg;
                }
            }

            if (isLiteral) {
                const resolvedKey = resolveMenuValue('keyOption', keyArg || literalVal || 'space');
                if (resolvedKey.dotSyntax && !resolvedKey.recognized) {
                    throw new Error(`未知按键枚举「${keyArg.trim()}」，普通字母/数字请写引号（如 "w"），特殊键可选：${listCanonicalMenuLabels('keyOption').join('、')}`);
                }
                const key = resolvedKey.recognized ? resolvedKey.native : (literalVal || 'space');

                const menuId = generateId('keymenu');
                target.blocks.createBlock({
                    id: menuId,
                    opcode: 'sensing_keyoptions',
                    inputs: {},
                    fields: { KEY_OPTION: { name: 'KEY_OPTION', value: key } },
                    next: null,
                    topLevel: false,
                    parent: bId,
                    shadow: true
                });
                b.inputs.KEY_OPTION = { name: 'KEY_OPTION', block: menuId, shadow: menuId };
            } else {
                const menuId = generateId('keymenu');
                target.blocks.createBlock({
                    id: menuId,
                    opcode: 'sensing_keyoptions',
                    inputs: {},
                    fields: { KEY_OPTION: { name: 'KEY_OPTION', value: 'space' } },
                    next: null,
                    topLevel: false,
                    parent: bId,
                    shadow: true
                });
                SnapXAstBridge.compileExpressionInput(target, b, 'KEY_OPTION', keyArg, false, vm);
                if (b.inputs.KEY_OPTION) {
                    b.inputs.KEY_OPTION.shadow = menuId;
                }
            }

            target.blocks.createBlock(b);
            parentBlock.inputs[inputName] = { name: inputName, block: bId, shadow: null };
            return;
        }
        if (raw.startsWith('到(') || raw.includes('到鼠标的距离') || (raw.includes('到') && raw.includes('的距离'))) {
            let obj = '_mouse_';
            const m = raw.match(/到\(["“']([^"”']+)["”']\)/) || raw.match(/到["“']([^"”']+)["”']/);
            if (m) obj = m[1];
            const bId = generateId('dist');
            const menuId = generateId('distmenu');
            target.blocks.createBlock({
                id: menuId,
                opcode: 'sensing_distancetomenu',
                inputs: {},
                fields: { DISTANCETOMENU: { name: 'DISTANCETOMENU', value: obj } },
                next: null,
                topLevel: false,
                parent: bId,
                shadow: true
            });
            const sensor = {
                id: bId,
                opcode: 'sensing_distanceto',
                inputs: {},
                fields: {},
                next: null,
                topLevel: false,
                parent: parentBlock.id,
                shadow: false
            };
            SnapXAstBridge.connectTargetMenu(target, sensor, 'DISTANCETOMENU', menuId,
                SnapXAstBridge.extractArg(raw, 0, ''), '_mouse_', vm);
            target.blocks.createBlock(sensor);
            parentBlock.inputs[inputName] = { name: inputName, block: bId, shadow: null };
            return;
        }

        // 常量字符串 / 数字字面量
        if ((raw.startsWith('"') && raw.endsWith('"')) || (raw.startsWith("'") && raw.endsWith("'")) || (raw.startsWith('“') && raw.endsWith('”'))) {
            const val = raw.slice(1, -1);
            SnapXAstBridge.addTextInput(target, parentBlock, inputName, val);
            return;
        }

        if (/^-?(?:\d+(?:\.\d+)?(?:[eE][+-]?\d+)?|0x[0-9a-fA-F]+|0b[01]+|0o[0-7]+|Infinity|NaN)$/i.test(raw)) {
            SnapXAstBridge.addNumberInput(target, parentBlock, inputName, raw);
            return;
        }

        if (raw.startsWith('#')) {
            SnapXAstBridge.addColorInput(target, parentBlock, inputName, raw);
            return;
        }

        // 自定义积木形参读取或全局 boolean reporter (例如 is TurboWarp?, is compiled?, warp?, reset? 等)
        const isProcArg = Boolean(target._activeProcArgs && target._activeProcArgs.includes(raw));
        const isExplicitSpecialArg = raw === 'is compiled?' || raw === 'warp?' || raw === 'is TurboWarp?';
        const isSingleTokenQuery = (!raw.includes(' ') && (raw.endsWith('?') || raw.includes('?')) && !SnapXAstBridge.hasVariable(target, raw, vm) && /^[a-zA-Z0-9_?？]+$/.test(raw));
        const isQueryEndingInQuestion = (raw.endsWith('?') || raw.endsWith('？')) && !SnapXAstBridge.hasVariable(target, raw, vm) && /^[a-zA-Z0-9_一-龥 ?？\-+*/]+$/.test(raw);
        if (isProcArg || isExplicitSpecialArg || isSingleTokenQuery || isQueryEndingInQuestion) {
            const isBool = raw.endsWith('?') || raw.endsWith('？') || raw.includes('?');
            const argRepId = generateId('arg_rep');
            const argBlock = {
                id: argRepId,
                opcode: isBool ? 'argument_reporter_boolean' : 'argument_reporter_string_number',
                inputs: {},
                fields: { VALUE: { name: 'VALUE', value: raw } },
                next: null,
                topLevel: false,
                parent: parentBlock.id,
                shadow: false
            };
            target.blocks.createBlock(argBlock);
            parentBlock.inputs[inputName] = { name: inputName, block: argRepId, shadow: null };
            return;
        }

        // 列表操作关键字 (all, last, random, 全部, 末尾, 随机)
        const listKeywords = ['all', 'last', 'random', '全部', '末尾', '随机'];
        if (listKeywords.includes(raw.toLowerCase()) && !SnapXAstBridge.hasVariable(target, raw, vm)) {
            const kwVal = raw === '全部' ? 'all' : (raw === '末尾' ? 'last' : (raw === '随机' ? 'random' : raw));
            SnapXAstBridge.addNumberInput(target, parentBlock, inputName, kwVal);
            return;
        }

        // 标识符读取（尝试当做变量读取，如 `步长`, `得分`, `当前字符`）
        if (/^[a-zA-Z0-9_一-龥]+$/.test(raw) && raw !== '真' && raw !== '假') {
            const varObj = SnapXAstBridge.getOrCreateVariable(target, raw, vm);
            const varBlockId = generateId('var');
            const varBlock = {
                id: varBlockId,
                opcode: 'data_variable',
                inputs: {},
                fields: { VARIABLE: { name: 'VARIABLE', id: varObj.id, value: varObj.name, variableType: '' } },
                next: null,
                topLevel: false,
                parent: parentBlock.id,
                shadow: false
            };
            target.blocks.createBlock(varBlock);
            parentBlock.inputs[inputName] = { name: inputName, block: varBlockId, shadow: null };
            return;
        }

        if (preferText) {
            SnapXAstBridge.addTextInput(target, parentBlock, inputName, raw);
        } else {
            SnapXAstBridge.addNumberInput(target, parentBlock, inputName, raw);
        }
    }

    static defaultNumberOpcode(parentOpcode, inputName) {
        let opcode = 'math_number';
        if (inputName === 'INDEX' && parentOpcode.startsWith('data_')) opcode = 'math_integer';
        if (parentOpcode === 'control_repeat' && inputName === 'TIMES') opcode = 'math_whole_number';
        if (parentOpcode === 'control_for_each' && inputName === 'VALUE') opcode = 'math_whole_number';
        if (parentOpcode === 'operator_letter_of' && inputName === 'LETTER') opcode = 'math_whole_number';
        if (parentOpcode === 'looks_goforwardbackwardlayers' && inputName === 'NUM') opcode = 'math_integer';
        if (parentOpcode === 'control_wait' && inputName === 'DURATION') opcode = 'math_positive_number';
        if (parentOpcode === 'motion_pointindirection' && inputName === 'DIRECTION') opcode = 'math_angle';
        return opcode;
    }

    static addNumberInput(target, parentBlock, inputName, val, opcode = SnapXAstBridge.defaultNumberOpcode(parentBlock.opcode, inputName)) {
        const shadowId = generateId('num');
        const blockObj = {
            id: shadowId,
            opcode,
            inputs: {},
            fields: { NUM: { name: 'NUM', value: String(val) } },
            next: null,
            topLevel: false,
            parent: parentBlock.id,
            shadow: true
        };
        if (typeof target?.blocks?.createBlock === 'function') {
            target.blocks.createBlock(blockObj);
        } else if (target?.blocks?._blocks) {
            target.blocks._blocks[shadowId] = blockObj;
        }
        parentBlock.inputs[inputName] = { name: inputName, block: shadowId, shadow: shadowId };
    }

    static addTextInput(target, parentBlock, inputName, val) {
        const shadowId = generateId('txt');
        const blockObj = {
            id: shadowId,
            opcode: 'text',
            inputs: {},
            fields: { TEXT: { name: 'TEXT', value: String(val) } },
            next: null,
            topLevel: false,
            parent: parentBlock.id,
            shadow: true
        };
        if (typeof target?.blocks?.createBlock === 'function') {
            target.blocks.createBlock(blockObj);
        } else if (target?.blocks?._blocks) {
            target.blocks._blocks[shadowId] = blockObj;
        }
        parentBlock.inputs[inputName] = { name: inputName, block: shadowId, shadow: shadowId };
    }

    static addColorInput(target, parentBlock, inputName, val) {
        const shadowId = generateId('col');
        const blockObj = {
            id: shadowId,
            opcode: 'colour_picker',
            inputs: {},
            fields: { COLOUR: { name: 'COLOUR', value: String(val) } },
            next: null,
            topLevel: false,
            parent: parentBlock.id,
            shadow: true
        };
        if (typeof target?.blocks?.createBlock === 'function') {
            target.blocks.createBlock(blockObj);
        } else if (target?.blocks?._blocks) {
            target.blocks._blocks[shadowId] = blockObj;
        }
        parentBlock.inputs[inputName] = { name: inputName, block: shadowId, shadow: shadowId };
    }

    static extractArg(text, index, fallback = '') {
        const list = SnapXAstBridge.getArgumentsList(text);
        let val = list[index] !== undefined ? list[index] : fallback;
        if (typeof val === 'string') {
            val = val.replace(/[?？]+$/, '').trim();
            val = SnapXAstBridge.stripOuterParens(val);
        }
        return val;
    }

    static extractStringArg(text, index, fallback = '') {
        let raw = SnapXAstBridge.extractArg(text, index, fallback);
        let str = String(raw).trim();
        if ((str.startsWith('"') && str.endsWith('"')) || (str.startsWith("'") && str.endsWith("'"))) {
            try {
                return JSON.parse(str);
            } catch (e) {
                return str.slice(1, -1);
            }
        }
        if (str.startsWith('“') && str.endsWith('”')) {
            return str.slice(1, -1);
        }
        return str;
    }

    static splitArgs(inner, preserveTrailingSlot = false) {
        if (!inner || !inner.trim()) return [];
        const args = [];
        let current = '';
        let depth = 0;
        let bracketDepth = 0;
        let inQuote = false;
        let quoteChar = '';

        for (let i = 0; i < inner.length; i++) {
            const ch = inner[i];
            if (inQuote) {
                current += ch;
                if (ch === quoteChar) {
                    let bsCount = 0;
                    let k = i - 1;
                    while (k >= 0 && inner[k] === '\\') {
                        bsCount++;
                        k--;
                    }
                    if (bsCount % 2 === 0) {
                        inQuote = false;
                    }
                }
            } else if (bracketDepth > 0) {
                current += ch;
                if (ch === '[') bracketDepth++;
                else if (ch === ']') bracketDepth--;
            } else {
                if (ch === '"' || ch === "'" || ch === '“' || ch === '”') {
                    inQuote = true;
                    quoteChar = ch === '“' ? '”' : ch;
                    current += ch;
                } else if (ch === '[') {
                    bracketDepth++;
                    current += ch;
                } else if (ch === '(' || ch === '{') {
                    depth++;
                    current += ch;
                } else if (ch === ')' || ch === '}') {
                    depth--;
                    current += ch;
                } else if ((ch === ',' || ch === '，') && depth === 0) {
                    args.push(current.trim());
                    current = '';
                } else {
                    current += ch;
                }
            }
        }
        if (current.trim() || (preserveTrailingSlot && args.length)) {
            args.push(current.trim());
        }
        return args;
    }

    static isProcedureHeader(header) {
        return /^(?:不刷新\s+)?定义\b|^(?:不刷新\s+)?定义\s/.test(header.trimStart());
    }

    static parseProcedureHeader(header) {
        const trimmedHeader = header.trim();
        let warp = /^不刷新\s+定义\s+/.test(trimmedHeader);
        let clean = trimmedHeader.replace(/^(?:不刷新\s+)?定义\s*/, '').replace(/\{$/, '').trim();
        if (clean.includes('[不刷新屏幕]') || clean.includes('[warp]')) {
            warp = true;
            clean = clean.replace(/\[(不刷新屏幕|warp)\]/g, '').trim();
        }
        let explicitProccode = null;
        const proccodeMatch = clean.match(/\[(?:proccode|签名)\s*:\s*(?:["“']([^"”']+)["”']|([^\]]+))\]/i);
        if (proccodeMatch) {
            explicitProccode = (proccodeMatch[1] || proccodeMatch[2] || '').trim();
            clean = clean.replace(/\[(?:proccode|签名|原型)\s*:\s*[^\]]+\]/gi, '').trim();
        }

        let bracketDepth = 0;
        let inQuote = false;
        let quoteChar = '';
        let parenLevel = 0;
        let lastTopParenOpen = -1;
        let lastTopParenClose = -1;

        for (let i = 0; i < clean.length; i++) {
            const ch = clean[i];
            if (inQuote) {
                if (ch === quoteChar) {
                    let bsCount = 0;
                    let k = i - 1;
                    while (k >= 0 && clean[k] === '\\') { bsCount++; k--; }
                    if (bsCount % 2 === 0) inQuote = false;
                }
            } else if (bracketDepth > 0) {
                if (ch === '[') bracketDepth++;
                else if (ch === ']') bracketDepth--;
            } else {
                if (ch === '"' || ch === '“' || ch === '”') {
                    inQuote = true;
                    quoteChar = (ch === '“' ? '”' : (ch === '”' ? '“' : ch));
                } else if (ch === "'") {
                    inQuote = true;
                    quoteChar = "'";
                } else if (ch === '[') {
                    bracketDepth++;
                } else if (ch === '(') {
                    if (parenLevel === 0) {
                        lastTopParenOpen = i;
                    }
                    parenLevel++;
                } else if (ch === ')') {
                    parenLevel--;
                    if (parenLevel === 0) {
                        lastTopParenClose = i;
                    }
                }
            }
        }

        if (lastTopParenOpen !== -1 && lastTopParenClose !== -1 && lastTopParenClose > lastTopParenOpen) {
            const afterParen = clean.slice(lastTopParenClose + 1).trim();
            if (!afterParen) {
                const funcName = clean.slice(0, lastTopParenOpen).replace(/\s+/g, ' ').trim();
                const argsStr = clean.slice(lastTopParenOpen + 1, lastTopParenClose);
                const args = SnapXAstBridge.splitArgs(argsStr);
                return { funcName, args, warp, explicitProccode };
            }
        }

        return { funcName: clean.replace(/\s+/g, ' ').trim(), args: [], warp, explicitProccode };
    }

    static directProcedureName(text) {
        const match = text.match(/^([a-zA-Z0-9_一-龥/-]+)\s*\(.*\)$/);
        return match && !BUILT_IN_COMMANDS.has(match[1]) && !BUILT_IN_REPORTERS.has(match[1]) ? match[1] : null;
    }

    static compileProcedureCall(target, block, text, vm) {
        block.opcode = 'procedures_call';
        const override = text.match(/\s+\[warp: (null|"true"|"false"|"null")\]$/);
        const parsedCall = SnapXAstBridge.parseProcedureCall(override ? text.slice(0, override.index) : text);
        const funcName = parsedCall.funcName || 'my block';
        const normFunc = SnapXAstBridge.normalizeProcBaseName(funcName);
        const args = parsedCall.args;
        const defaultArgIds = args.map((_, idx) => `arg_${idx}`);

        const sigKey = `${funcName}#${args.length}`;
        const normSigKey = `${normFunc}#${args.length}`;
        let procInfo = target._procedureMap?.get(sigKey) || target._procedureMap?.get(normSigKey);
        if (!procInfo) {
            procInfo = target._procedureMap?.get(funcName) || target._procedureMap?.get(normFunc);
        }
        if (!procInfo && target._procedureMap) {
            for (const info of target._procedureMap.values()) {
                if (info.funcName === funcName || SnapXAstBridge.normalizeProcBaseName(info.proccode) === normFunc || SnapXAstBridge.normalizeProcBaseName(info.funcName) === normFunc) {
                    if (info.args.length === args.length) {
                        procInfo = info;
                        break;
                    }
                }
            }
        }

        let proccode = procInfo ? procInfo.proccode : `${funcName} ${args.map(() => '%s').join(' ')}`.trim();
        let argumentids = procInfo ? procInfo.argumentids : JSON.stringify(defaultArgIds);
        let warp = procInfo ? (procInfo.warp ? 'true' : 'false') : 'false';
        let argIds = procInfo ? procInfo.argIds : defaultArgIds;

        // 兜底备份搜索
        if (!procInfo) {
            const allBlocks = Object.assign({}, target._backupBlocks || {}, target.blocks?._blocks || {});
            let matchedProto = Object.values(allBlocks).find(b => {
                if (b.opcode !== 'procedures_prototype' || !b.mutation || !b.mutation.proccode) return false;
                const protoProccode = b.mutation.proccode;
                const protoArgCount = (protoProccode.match(/%[snba]/g) || []).length;
                if (protoArgCount !== args.length) return false;
                const baseName = SnapXAstBridge.normalizeProcBaseName(protoProccode);
                return baseName === normFunc || protoProccode.startsWith(funcName);
            });
            if (!matchedProto && vm?.runtime?.targets) {
                for (const t of vm.runtime.targets) {
                    const tBlocks = Object.assign({}, t._backupBlocks || {}, t.blocks?._blocks || {});
                    matchedProto = Object.values(tBlocks).find(b => {
                        if (b.opcode !== 'procedures_prototype' || !b.mutation || !b.mutation.proccode) return false;
                        const protoProccode = b.mutation.proccode;
                        const protoArgCount = (protoProccode.match(/%[snba]/g) || []).length;
                        if (protoArgCount !== args.length) return false;
                        const baseName = SnapXAstBridge.normalizeProcBaseName(protoProccode);
                        return baseName === normFunc || protoProccode.startsWith(funcName);
                    });
                    if (matchedProto) break;
                }
            }
            if (matchedProto && matchedProto.mutation && matchedProto.mutation.proccode) {
                proccode = matchedProto.mutation.proccode;
                if (matchedProto.mutation.argumentids) {
                    argumentids = matchedProto.mutation.argumentids;
                }
                if (matchedProto.mutation.warp !== undefined) {
                    warp = String(matchedProto.mutation.warp);
                }
                argIds = JSON.parse(argumentids || '[]');
            }
        }

        if (argIds.length !== args.length) {
            argIds = defaultArgIds;
            argumentids = JSON.stringify(argIds);
        }

        block.mutation = {
            tagName: 'mutation',
            children: [],
            proccode,
            argumentids,
            warp: override ? JSON.parse(override[1]) : (warp === 'true' || warp === true ? 'true' : 'false')
        };

        // 提取 proccode 中的形参类型占位符 (%s / %n vs %b)
        const typePlaceholders = (proccode.match(/%[snba]/g) || []);

        argIds.forEach((argId, i) => {
            const rawArg = args[i];
            if (rawArg === '空槽()' && !target._activeProcArgs?.includes(rawArg)) {
                block.inputs[argId] = {name: argId, block: null, shadow: null};
                return;
            }
            const typeChar = typePlaceholders[i] || '%s';
            const isBoolArg = typeChar === '%b';
            if (isBoolArg) {
                const cleanArg = typeof rawArg === 'string' ? rawArg.trim() : '';
                if (cleanArg === '0' || cleanArg === '假' || cleanArg === 'false' || cleanArg === '') {
                    return;
                }
                if (cleanArg === '1' || cleanArg === '真' || cleanArg === 'true' || cleanArg === '(非 假)' || cleanArg === '(非 0)' || cleanArg === '非 假' || cleanArg === '非 0') {
                    const notId = generateId('not');
                    target.blocks.createBlock({
                        id: notId,
                        opcode: 'operator_not',
                        inputs: {},
                        fields: {},
                        next: null,
                        topLevel: false,
                        parent: block.id,
                        shadow: false
                    });
                    block.inputs[argId] = { name: argId, block: notId, shadow: null };
                    return;
                }
            }
            SnapXAstBridge.compileExpressionInput(target, block, argId, rawArg !== undefined ? rawArg : (isBoolArg ? '' : '0'), false, vm);
        });
        return;
    }

    static parseProcedureCall(text) {
        let clean = text.trim().replace(/^调用\s*/, '').trim();
        let bracketDepth = 0;
        let inQuote = false;
        let quoteChar = '';
        let parenLevel = 0;
        let lastTopParenOpen = -1;
        let lastTopParenClose = -1;

        for (let i = 0; i < clean.length; i++) {
            const ch = clean[i];
            if (inQuote) {
                if (ch === quoteChar) {
                    let bsCount = 0;
                    let k = i - 1;
                    while (k >= 0 && clean[k] === '\\') { bsCount++; k--; }
                    if (bsCount % 2 === 0) inQuote = false;
                }
            } else if (bracketDepth > 0) {
                if (ch === '[') bracketDepth++;
                else if (ch === ']') bracketDepth--;
            } else {
                if (ch === '"' || ch === '“' || ch === '”') {
                    inQuote = true;
                    quoteChar = (ch === '“' ? '”' : (ch === '”' ? '“' : ch));
                } else if (ch === "'") {
                    inQuote = true;
                    quoteChar = "'";
                } else if (ch === '[') {
                    bracketDepth++;
                } else if (ch === '(') {
                    if (parenLevel === 0) {
                        lastTopParenOpen = i;
                    }
                    parenLevel++;
                } else if (ch === ')') {
                    parenLevel--;
                    if (parenLevel === 0) {
                        lastTopParenClose = i;
                    }
                }
            }
        }

        if (lastTopParenOpen !== -1 && lastTopParenClose !== -1 && lastTopParenClose > lastTopParenOpen) {
            const afterParen = clean.slice(lastTopParenClose + 1).trim();
            if (!afterParen) {
                const funcName = clean.slice(0, lastTopParenOpen).trim();
                const argsStr = clean.slice(lastTopParenOpen + 1, lastTopParenClose);
                const args = SnapXAstBridge.splitArgs(argsStr, true);
                return { funcName, args };
            }
        }

        return { funcName: clean, args: [] };
    }

    static getArgumentsList(text) {
        const firstParen = text.indexOf('(');
        const lastParen = text.lastIndexOf(')');
        if (firstParen !== -1 && lastParen !== -1 && lastParen > firstParen) {
            const inner = text.slice(firstParen + 1, lastParen);
            return SnapXAstBridge.splitArgs(inner);
        }
        // 支持无括号形式，例如: 移动 10, 设 a = 1, 广播 "跳跃"
        const trimmed = text.trim();
        const spaceIdx = trimmed.indexOf(' ');
        if (spaceIdx !== -1) {
            const rest = trimmed.slice(spaceIdx + 1).trim();
            if (rest) return [rest];
        }
        return [];
    }

    /**
     * 安全剔除语句行末的注释，同时不误伤字符串内的 //、自定义积木 // 或 ///、颜色代码中的 #
     */
}

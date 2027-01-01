import {lowerListAssignment} from './snapx-subscript.js';
import {expandRanges} from './snapx-range.js';
import {expandRecords} from './snapx-records.js';
import {expandLocals} from './snapx-locals.js';
import {SnapXAstBridge} from './snapx-ast-bridge.js';
import {resolveMenuValue, listCanonicalMenuLabels} from './snapx-menus.js';
import {validateProgram} from './snapx-frontend.js';
import {parseSpriteHeader} from './snapx-sprite-header.js';
/**
 * SnapX Studio 实时语法与 Scratch 3.0 兼容性静态诊断引擎 (VS Code / LSP 规范)
 * 具备深度词法、语法与语义静态分析能力：
 * - 顶层目标结构校验：舞台与角色声明、作用域内外约束、嵌套非法检测
 * - 括号与引号完整性：大括号 {} 作用域平衡、圆括号 () 完整性、方括号 [] 完整性、字符串引号闭合
 * - 控制流语法校验：如果 (条件) {、} 否则 {、重复 (次数) {、重复直到 (条件) { 等
 * - 自定义积木语法校验：定义 函数名(参数) {、调用 函数名(实参)、直接过程调用
 * - 变量与赋值语义校验：设 变量 = 值、单行声明、缺值与缺名诊断
 * - 事件监听语法校验：当 绿旗被点击 {、当 收到消息(...) { 等
 * - 指令参数校验：坐标参数、滑行参数、广播消息名等
 * - Scratch 3.0 官方兼容性与 SnapX 专有扩展特性提示
 */

export class SnapXDiagnostics {
    // Scratch debugger addons can register these procedures dynamically at
    // runtime. Imported projects preserve the addon marker as zero-width
    // characters around the visible name, but no static custom-block
    // definition exists in the SB3 itself. Recognize only that exact marker
    // shape; an ordinary unknown `log` or `warn` remains an error.
    static isRuntimeAddonProcedure(name) {
        const raw = String(name ?? '');
        const marker = '[\\u200B\\u200C\\u200D\\u2060\\uFEFF]';
        return new RegExp(`^${marker}+(?:log|warn)${marker}+$`, 'u').test(raw);
    }
    static sourceError(code, snapshot = false) {
        const report = SnapXDiagnostics.analyze(code);
        // Unknown native extension instructions can still be loaded from a snapshot.
        const issue = report.diagnostics.find(item => item.severity === 'error' &&
            (!snapshot || item.code.endsWith('_BRACE') || [
                'E006_STATEMENT_OUTSIDE_TARGET', 'E007_INVALID_TARGET_DECLARATION',
                'E005_UNMATCHED_PAREN', 'E005_UNMATCHED_BRACKET', 'E004_UNCLOSED_STRING', 'E020_COMMAND_SUFFIX'
            ].includes(item.code)));
        if (issue) {
            const location = '第 ' + issue.line + ' 行，第 ' + issue.column + ' 列';
            return Object.assign(new Error('源码语法错误：' + location + '：' + issue.message), {
                line: issue.line, column: issue.column, code: issue.code, detail: issue.message
            });
        }
        return null;
    }

    /**
     * 对 SnapX 中文 DSL 进行全量深度静态 AST 与语义诊断
     * @param {string} code - SnapX DSL 代码
     * @returns {object} 诊断报告
     */
    static analyze(code, vm = undefined) {
        if (!code || !code.trim()) {
            return {
                valid: true,
                can_convert_to_sb3: true,
                error_count: 0,
                warning_count: 0,
                diagnostics: []
            };
        }

        const diagnostics = [];
        const commandSuffixIssues = SnapXAstBridge.commandSuffixDiagnostics(code);
        const localUpdates = new Map();
        const sourceLines = [];
        const recordLines = [];
        let phase = 'E_RECORD';
        try {
            code = expandRecords(code, undefined, recordLines);
            phase = 'E_RANGE';
            const expanded = expandRanges(code, sourceLines);
            phase = 'E_LOCAL';
            expandLocals(expanded, (i, value) => localUpdates.set(sourceLines[i] ?? i, value));
        } catch (error) {
            if (phase === 'E_RECORD') recordLines.length = 0;
            const line = phase === 'E_LOCAL' ? (sourceLines[error.line - 1] ?? error.line - 1) + 1 : error.line;
            diagnostics.push({line, column: 1, severity: 'error', code: phase,
                message: error.message, can_convert_to_sb3: false});
        }
        const lines = code.split('\n');

        let braceBalance = 0;
        let inFunctionBody = false;
        let functionBraceDepth = 0;
        let declaredVarsInScope = new Map();
        let declaredListsInScope = new Map();
        let nativeVarAllowance = new Map();
        let nativeListAllowance = new Map();
        const allowancesFor = target => {
            const counts = type => {
                const result = new Map();
                for (const variable of Object.values(target?.variables || {})) {
                    if (variable.type !== type) continue;
                    result.set(variable.name, (result.get(variable.name) || 0) + 1);
                }
                return result;
            };
            return [counts(''), counts('list')];
        };
        let bracketBalance = 0;
        let inStage = false;
        let inSprite = false;
        let inBlockComment = false;
        let definitions = new Map();
        const calls = [];

        // 第一遍扫描：收集当前工程中所有已定义的自定义过程/积木名称
        const definedProcedures = new Set();
        const procRegex = /^\s*定义\s+([a-zA-Z0-9_一-龥/-]+)(?=\s*[(\[{])/gm;
        let match;
        while ((match = procRegex.exec(code)) !== null) {
            definedProcedures.add(match[1].trim());
        }

        const KNOWN_STATEMENT_PREFIXES = [
            '字符数(',
            // 顶层与结构属性
            '舞台', '角色', '备用', '备用 {', '备用{', '未知', '未知 {', '未知{', '宽度:', '高度:', '尺寸:', '坐标:', '初始位置:', '初始方向:', '初始大小:', '可见:', '可拖拽:', '旋转方式:',
            '大小:', '方向:', '造型:', '背景:', '造型列表:', '背景列表:', '造型列表', '背景列表', '造型 {', '背景 {', '造型', '背景',
            'x:', 'y:', '私有 变量', '私有变量', '全局 变量', '全局变量', '私有 列表', '私有列表',
            '名称:', '文件:', '旋转中心:', '分辨率:', '@位置', '@积木位置', '}', ']', '],', '},',
            // 变量与列表声明
            '变量', '私有 变量', '私有变量', '全局 变量', '全局变量', '列表', '私有 列表', '私有列表', '私有 变量 {', '私有变量 {', '私有 列表 {', '私有列表 {', '变量 {',
            // 事件头
            '当 绿旗被点击', '当绿旗被点击', '当 角色被点击', '当 舞台被点击', '当 作为克隆体启动', '当 克隆体启动',
            '当 收到消息', '当 按下键', '当 背景换成', '当 (', '当(', '当 ',
            // 控制流
            '如果', '否则', '} 否则 {', '}否则{', '} 否则', '否则 {', '重复', '等待', '等待帧', '停止', '克隆', '创建克隆', '删除此克隆体', '删除克隆', '对于', '遍历', '对变量', '同时执行', '增加计数器', '清空计数器',
            // 自定义函数 / 积木与过程调用
            '定义', '调用',
            // 变量与列表赋值与操作
            '设 ', '设', '变 ', '变', '将 ', '将',
            '设置变量', '改变变量', '显示变量', '隐藏变量',
            '加入列表', '从列表删除', '删除列表项', '清空列表', '插入列表项', '替换列表项', '显示列表', '隐藏列表',
            // 运动
            '移动', '右转', '左转', '转动', '移到', '面向角色', '面向方向', '面向', '改变x', '设置x', '改变y', '设置y',
            '滑行', '滑行到', '碰到边缘就反弹', '设置旋转方式',
            // 外观
            '说', '思考', '显示', '隐藏', '换成造型', '切换造型', '下一个造型', '换成背景', '切换背景', '下一个背景', '换成背景并等待',
            '设置大小', '改变大小', '设置特效', '改变特效', '清除图形特效', '移到最', '移到最前', '移到最后', '图层前移', '图层后移', '移动图层', '移到第', '可见 变量', '隐藏 变量', '可见 列表', '隐藏 列表', '不刷新 定义',
            // 声音
            '播放声音等待播完', '播放声音', '停止所有声音', '设置音效', '改变音效', '清除音效', '设置音量', '改变音量',
            '重置音量', '重置音效',
            // 广播
            '广播并等待', '广播',
            // 侦测
            '询问并等待', '询问', '重置计时器', '设置拖动模式',
            // 画笔扩展
            '全部擦除', '落笔', '抬笔', '图章', '盖章', '设置画笔颜色', '改变画笔颜色',
            '设置画笔粗细', '改变画笔粗细', '设置画笔参数', '改变画笔参数',
            '设置画笔色调', '改变画笔色调', '设置画笔亮度', '改变画笔亮度',
            '设置画笔透明度', '改变画笔透明度'
        ];

        lines.forEach((rawLine, index) => {
            const lineNum = index + 1;
            let line = rawLine.trim();

            if (!line) return;

            // 0. 自定义区域折叠注释 /@标签名 与闭合 / (属于 SnapX 高级属性，给出黄色警告提示，禁止直接导出为标准 .sb3)
            if (line.startsWith('/@')) {
                const foldTag = line.slice(2).trim() || '未命名区域';
                diagnostics.push({
                    line: lineNum,
                    column: 1,
                    severity: 'warning',
                    code: 'W005_ADVANCED_FOLDING',
                    message: `包含自定义代码折叠标记 [/@${foldTag}]，属于 SnapX 原生高级属性，无法直接编译/导出为标准 Scratch 3.0 (.sb3)，请保存为 .snapx 工程`,
                    can_convert_to_sb3: false
                });
                return;
            }
            if (line === '/') {
                return;
            }

            // 1. 处理块级注释 /* ... */
            if (inBlockComment) {
                if (line.includes('*/')) {
                    inBlockComment = false;
                    line = line.substring(line.indexOf('*/') + 2).trim();
                    if (!line) return;
                } else {
                    return;
                }
            }

            if (line.startsWith('/*')) {
                if (line.includes('*/')) {
                    line = line.substring(line.indexOf('*/') + 2).trim();
                    if (!line) return;
                } else {
                    inBlockComment = true;
                    return;
                }
            }

            // 2. 扫描行内字符，剥离单行注释并检查字符串引号配对与括号平衡
            let inStr = false;
            let strChar = '';
            let inBracket = false;
            let codeEnd = line.length;
            let lineBraceOpens = 0;
            let lineBraceCloses = 0;
            let parenBalance = 0;
            let lineBracketOpens = 0;
            let lineBracketCloses = 0;
            const isProcOrCall = line.startsWith('定义 ') || line.startsWith('调用 ') || line.startsWith('定义//') || line.startsWith('调用//');

            for (let i = 0; i < line.length; i++) {
                const c = line[i];
                const next = line[i + 1];

                if (!inStr) {
                    // 行注释: // (在函数定义/调用外或有空白分隔时) 或独立行首 #
                    if (c === '/' && next === '/' && !isProcOrCall && (i === 0 || /\s|\)|\}|,|;/.test(line[i - 1]))) {
                        codeEnd = i;
                        break;
                    }
                    if (c === '#' && i === 0) {
                        codeEnd = i;
                        break;
                    }
                    if (c === '[' && !inBracket) {
                        inBracket = true;
                        lineBracketOpens++;
                        continue;
                    }
                    if (c === ']' && inBracket) {
                        inBracket = false;
                        lineBracketCloses++;
                        continue;
                    }
                    if (c === '"' || c === '“' || c === '”') {
                        inStr = true;
                        strChar = c === '“' ? '”' : c;
                        continue;
                    }
                    // 单引号只有在不在方括号变量内、非单词内部且本行有闭合单引号时才视作字符串
                    if ((c === "'" || c === '‘' || c === '’') && !inBracket) {
                        const prev = i > 0 ? line[i - 1] : ' ';
                        if (!/[a-zA-Z0-9_一-龥]/.test(prev) && line.indexOf("'", i + 1) !== -1) {
                            inStr = true;
                            strChar = "'";
                            continue;
                        }
                    }
                    if (c === '(') parenBalance++;
                    if (c === ')') parenBalance--;
                    if (c === '[') lineBracketOpens++;
                    if (c === ']') lineBracketCloses++;
                    if (c === '{') lineBraceOpens++;
                    if (c === '}') lineBraceCloses++;
                } else {
                    if (c === '\\') {
                        if (i + 1 < line.length) {
                            i++;
                        }
                        continue;
                    }
                    if (c === strChar) {
                        inStr = false;
                        strChar = '';
                    }
                }
            }

            let cleanCode = lowerListAssignment(line.slice(0, codeEnd).trim());
            if (/^常量\s+/.test(cleanCode)) return;
            if (/^函数\s+/.test(cleanCode)) {
                if (!cleanCode.endsWith('{')) return;
                inFunctionBody = true;
                functionBraceDepth = braceBalance;
                cleanCode = cleanCode.replace(/^函数\s+/, '定义 ');
            }
            if (/^返回(?:\s+|$)/.test(cleanCode) && inFunctionBody) {
                cleanCode = cleanCode.replace(/^返回\s+/, '__snapx_return = ');
            }
            cleanCode = localUpdates.get(index) || cleanCode.replace(/^局部\s+/, '');
            if (/^循环\s+/.test(cleanCode)) cleanCode = '重复(1) {';
            if (!cleanCode) return;

            // 3. 检查单行字符串未闭合错误
            if (inStr) {
                if (cleanCode.includes('(') || cleanCode.includes('=') || cleanCode.includes(':')) {
                    diagnostics.push({
                        line: lineNum,
                        column: cleanCode.length,
                        severity: 'error',
                        code: 'E004_UNCLOSED_STRING',
                        message: `字符串未正确闭合，缺少结尾引号`,
                        can_convert_to_sb3: false
                    });
                }
            }

            // 4. 检查圆括号 () 与跨行方括号 [] 配对平衡
            if (parenBalance > 0) {
                diagnostics.push({
                    line: lineNum,
                    column: cleanCode.length,
                    severity: 'error',
                    code: 'E005_UNMATCHED_PAREN',
                    message: `缺少 ${parenBalance} 个闭合圆括号 ')'`,
                    can_convert_to_sb3: false
                });
            } else if (parenBalance < 0) {
                diagnostics.push({
                    line: lineNum,
                    column: 1,
                    severity: 'error',
                    code: 'E005_UNMATCHED_PAREN',
                    message: `多余的闭合圆括号 ')'`,
                    can_convert_to_sb3: false
                });
            }

            bracketBalance += lineBracketOpens - lineBracketCloses;
            if (bracketBalance < 0) {
                diagnostics.push({
                    line: lineNum,
                    column: 1,
                    severity: 'error',
                    code: 'E005_UNMATCHED_BRACKET',
                    message: `多余的闭合方括号 ']'`,
                    can_convert_to_sb3: false
                });
                bracketBalance = 0;
            }

            // 5. 高保真结构化大括号 {} 作用域分析 (排除了注释与字符串字面量后的绝对闭合平衡)
            braceBalance += lineBraceOpens - lineBraceCloses;
            if (inFunctionBody && braceBalance <= functionBraceDepth) inFunctionBody = false;

            if (braceBalance < 0) {
                diagnostics.push({
                    line: lineNum,
                    column: 1,
                    severity: 'error',
                    code: 'E001_UNMATCHED_BRACE',
                    message: `多余的闭合大括号 '}'`,
                    can_convert_to_sb3: false
                });
                braceBalance = 0;
            }

            // 6. 顶层结构（舞台与角色）作用域与嵌套校验
            if (cleanCode.startsWith('未知') || cleanCode.includes('未知 {') || cleanCode.includes('未知{')) {
                const opMatch = cleanCode.match(/操作码\s*:\s*["']?([^"',\}]+)/);
                const opName = opMatch ? opMatch[1] : '扩展/未知积木';
                diagnostics.push({
                    line: lineNum,
                    column: 1,
                    severity: 'error',
                    code: 'E099_UNKNOWN_BLOCK',
                    message: `存在未受支持的扩展或未知积木 [${opName}]，无法直接编译为标准积木`,
                    can_convert_to_sb3: false
                });
            }

            if (cleanCode.startsWith('舞台')) {
                if (inStage || inSprite) {
                    diagnostics.push({
                        line: lineNum,
                        column: 1,
                        severity: 'error',
                        code: 'E008_NESTED_TARGET',
                        message: `不能在已有${inStage ? '舞台' : '角色'}内部嵌套声明 '舞台'`,
                        can_convert_to_sb3: false
                    });
                }
                if (!cleanCode.includes('{')) {
                    diagnostics.push({
                        line: lineNum,
                        column: 1,
                        severity: 'error',
                        code: 'E010_MISSING_OPENING_BRACE',
                        message: `'舞台' 声明缺少起始大括号 '{'`,
                        can_convert_to_sb3: false
                    });
                }
                inStage = true;
                definitions = new Map();
                declaredVarsInScope = new Map();
                declaredListsInScope = new Map();
                [nativeVarAllowance, nativeListAllowance] = allowancesFor(vm?.runtime?.getTargetForStage?.());
                inSprite = false;
                return;
            }

            if (cleanCode.startsWith('角色')) {
                if (inStage || inSprite) {
                    diagnostics.push({
                        line: lineNum,
                        column: 1,
                        severity: 'error',
                        code: 'E008_NESTED_TARGET',
                        message: `不能在已有${inStage ? '舞台' : '角色'}内部嵌套声明新的 '角色'`,
                        can_convert_to_sb3: false
                    });
                }
                if (!parseSpriteHeader(cleanCode)) {
                    diagnostics.push({
                        line: lineNum,
                        column: 1,
                        severity: 'error',
                        code: 'E007_INVALID_TARGET_DECLARATION',
                        message: `角色声明无效，请检查名称、引号和转义，应为 '角色 角色名 { ... }'`,
                        can_convert_to_sb3: false
                    });
                }
                if (!cleanCode.includes('{')) {
                    diagnostics.push({
                        line: lineNum,
                        column: 1,
                        severity: 'error',
                        code: 'E010_MISSING_OPENING_BRACE',
                        message: `'角色' 声明缺少起始大括号 '{'`,
                        can_convert_to_sb3: false
                    });
                }
                inSprite = true;
                definitions = new Map();
                declaredVarsInScope = new Map();
                declaredListsInScope = new Map();
                const spriteName = parseSpriteHeader(cleanCode)?.name;
                const nativeTarget = vm?.runtime?.targets?.find(target => !target.isStage && target.isOriginal !== false && target.getName() === spriteName);
                [nativeVarAllowance, nativeListAllowance] = allowancesFor(nativeTarget);
                inStage = false;
                return;
            }

            if (cleanCode === '}' || cleanCode.startsWith('}')) {
                if (braceBalance === 0) {
                    inStage = false;
                    inSprite = false;
                }
                return;
            }

            // 7. 作用域检测：指令必须在舞台或角色内
            const inTarget = inStage || inSprite;
            if (!inTarget && cleanCode !== '{' && cleanCode !== '}') {
                diagnostics.push({
                    line: lineNum,
                    column: 1,
                    severity: 'error',
                    code: 'E006_STATEMENT_OUTSIDE_TARGET',
                    message: `指令 '${cleanCode.slice(0, 20)}...' 必须包含在 '角色 角色名 { ... }' 或 '舞台 { ... }' 内部`,
                    can_convert_to_sb3: false
                });
            }

            // 8. 控制流语法完备性检测
            if (cleanCode.startsWith('如果') || cleanCode.startsWith('} 否则 如果') || cleanCode.startsWith('}否则如果')) {
                if (!cleanCode.includes('{')) {
                    diagnostics.push({
                        line: lineNum,
                        column: 1,
                        severity: 'error',
                        code: 'E010_MISSING_OPENING_BRACE',
                        message: `'如果' 语句缺少起始括号 '{'`,
                        can_convert_to_sb3: false
                    });
                }
                if (/^如果\s*\{/.test(cleanCode) || /^如果\s*\(\s*\)\s*\{/.test(cleanCode)) {
                    diagnostics.push({
                        line: lineNum,
                        column: 1,
                        severity: 'error',
                        code: 'E009_MISSING_CONDITION',
                        message: `'如果' 语句缺少判断条件，应为 '如果 (条件) {'`,
                        can_convert_to_sb3: false
                    });
                }
            }

            if (cleanCode.startsWith('重复直到')) {
                if (!cleanCode.includes('{')) {
                    diagnostics.push({
                        line: lineNum,
                        column: 1,
                        severity: 'error',
                        code: 'E010_MISSING_OPENING_BRACE',
                        message: `'重复直到' 语句缺少起始括号 '{'`,
                        can_convert_to_sb3: false
                    });
                }
                if (/^重复直到\s*\{/.test(cleanCode) || /^重复直到\s*\(\s*\)\s*\{/.test(cleanCode)) {
                    diagnostics.push({
                        line: lineNum,
                        column: 1,
                        severity: 'error',
                        code: 'E009_MISSING_CONDITION',
                        message: `'重复直到' 缺少终止条件，应为 '重复直到 (条件) {'`,
                        can_convert_to_sb3: false
                    });
                }
            }

            if (cleanCode.startsWith('重复') && !cleanCode.startsWith('重复直到')) {
                if (!cleanCode.includes('{')) {
                    diagnostics.push({
                        line: lineNum,
                        column: 1,
                        severity: 'error',
                        code: 'E010_MISSING_OPENING_BRACE',
                        message: `'重复' 语句缺少起始括号 '{'`,
                        can_convert_to_sb3: false
                    });
                }
                if (/^重复\s*\(\s*\)\s*\{/.test(cleanCode)) {
                    diagnostics.push({
                        line: lineNum,
                        column: 1,
                        severity: 'error',
                        code: 'E016_INVALID_REPEAT_PARAM',
                        message: `'重复' 语句括号内缺少重复次数参数，例如 '重复(10) {'`,
                        can_convert_to_sb3: false
                    });
                }
            }

            if (cleanCode.startsWith('否则') || cleanCode.startsWith('} 否则') || cleanCode.startsWith('}否则')) {
                if (!cleanCode.includes('{')) {
                    diagnostics.push({
                        line: lineNum,
                        column: 1,
                        severity: 'error',
                        code: 'E010_MISSING_OPENING_BRACE',
                        message: `'否则' 语句缺少起始括号 '{'`,
                        can_convert_to_sb3: false
                    });
                }
            }

            // 9. 事件头完备性
            const isEventHeader = /^当(\s|\()/.test(cleanCode) ||
                cleanCode.startsWith('当绿旗被点击') ||
                cleanCode.startsWith('当角色被点击') ||
                cleanCode.startsWith('当舞台被点击') ||
                cleanCode.startsWith('当作为克隆体启动') ||
                cleanCode.startsWith('当克隆体启动');

            if (isEventHeader) {
                if (!cleanCode.includes('{')) {
                    diagnostics.push({
                        line: lineNum,
                        column: 1,
                        severity: 'error',
                        code: 'E010_MISSING_OPENING_BRACE',
                        message: `事件监听语句缺少起始括号 '{'`,
                        can_convert_to_sb3: false
                    });
                }
                if (cleanCode === '当 {' || cleanCode === '当{') {
                    diagnostics.push({
                        line: lineNum,
                        column: 1,
                        severity: 'error',
                        code: 'E017_INVALID_EVENT_DECLARATION',
                        message: `事件监听缺少事件类型，例如 '当 绿旗被点击 {' 或 '当 收到消息("xxx") {'`,
                        can_convert_to_sb3: false
                    });
                }
            }

            // 10. 自定义积木定义与调用
            if (/^(?:不刷新\s+)?定义\s+/.test(cleanCode)) {
                const {funcName, args} = SnapXAstBridge.parseProcedureHeader(cleanCode.replace(/^不刷新\s+/, ''));
                const key = SnapXAstBridge.normalizeProcBaseName(funcName);
                if (!definitions.has(key)) definitions.set(key, new Set());
                definitions.get(key).add(args.length);
            } else if (/^调用\s+/.test(cleanCode)) {
                const {funcName, args} = SnapXAstBridge.parseProcedureCall(cleanCode.replace(/\s+\[warp: (null|"true"|"false"|"null")\]$/, ''));
                if (funcName) calls.push({definitions, name: funcName, count: args.length,
                    line: lineNum, column: rawLine.indexOf('调用') + 1});
            }
            if (cleanCode.startsWith('定义')) {
                if (!cleanCode.includes('{')) {
                    diagnostics.push({
                        line: lineNum,
                        column: 1,
                        severity: 'error',
                        code: 'E010_MISSING_OPENING_BRACE',
                        message: `自定义积木定义缺少起始括号 '{'`,
                        can_convert_to_sb3: false
                    });
                }
                if (/^定义\s*\{/.test(cleanCode) || /^定义\s*\(\s*\)\s*\{/.test(cleanCode)) {
                    diagnostics.push({
                        line: lineNum,
                        column: 1,
                        severity: 'error',
                        code: 'E012_INVALID_PROCEDURE_DEF',
                        message: `自定义积木定义缺少函数名称，应为 '定义 函数名(参数1, ...) {'`,
                        can_convert_to_sb3: false
                    });
                }
            }

            if (cleanCode.startsWith('调用')) {
                if (/^调用\s*$/.test(cleanCode) || /^调用\s*\(\s*\)$/.test(cleanCode)) {
                    diagnostics.push({
                        line: lineNum,
                        column: 1,
                        severity: 'error',
                        code: 'E013_INVALID_PROCEDURE_CALL',
                        message: `自定义积木调用缺少函数名称，应为 '调用 函数名(...)'`,
                        can_convert_to_sb3: false
                    });
                }
            }

            // 11. 变量赋值语法检测
            if (/^设\s*=/.test(cleanCode) || /^将\s*=/.test(cleanCode)) {
                diagnostics.push({
                    line: lineNum,
                    column: 1,
                    severity: 'error',
                    code: 'E015_MISSING_VARIABLE_NAME',
                    message: `变量赋值缺少变量名称，应为 '设 变量名 = 值'`,
                    can_convert_to_sb3: false
                });
            }
            if (/^[^\s=:]+\s*\+?=\s*$/.test(cleanCode) || /^设\s+[^\s=:]+\s*=\s*$/.test(cleanCode)) {
                diagnostics.push({
                    line: lineNum,
                    column: 1,
                    severity: 'error',
                    code: 'E014_MISSING_ASSIGNMENT_VALUE',
                    message: `变量赋值缺少右侧数值或表达式`,
                    can_convert_to_sb3: false
                });
            }

            // 12. 常用运动指令参数完整性校验
            const moveMatch = cleanCode.match(/^移到\s*\(\s*(-?\d+)\s*\)/);
            if (moveMatch) {
                diagnostics.push({
                    line: lineNum,
                    column: 1,
                    severity: 'warning',
                    code: 'W103_INVALID_PARAM_COUNT',
                    message: `'移到(x, y)' 指令缺少 y 坐标参数，例如 '移到(0, 0)'`,
                    can_convert_to_sb3: true
                });
            }

            // 13. 检查是否为已声明的自定义过程直接调用 (如: 跳跃() 或 受伤(10))
            const directName = SnapXAstBridge.directProcedureName(cleanCode);
            const isDirectProcCall = directName && definedProcedures.has(directName);
            if (isDirectProcCall) {
                const {args} = SnapXAstBridge.parseProcedureCall('调用 ' + cleanCode);
                calls.push({definitions, name: directName, count: args.length,
                    line: lineNum, column: rawLine.indexOf(directName) + 1});
            }

            // 13a0. 声明位置检查：变量/列表声明只能写在舞台或角色顶层，不能写进事件/过程内
            if ((inStage || inSprite) && braceBalance >= 2) {
                const badDecl = /^(?:(?:可见|隐藏)\s+)?(?:私有\s*)?(?:变量|列表)\s*(?::\s*|\s+)(?:\[[^\]]+\]|"[^"]+"|'[^']+'|[^\s='"“”]+)\s*=/.exec(cleanCode);
                if (badDecl) {
                    const col = Math.max(1, rawLine.indexOf(cleanCode) + 1);
                    diagnostics.push({
                        line: lineNum, column: col, length: cleanCode.length, severity: 'error',
                        code: 'E027_DECL_IN_SCRIPT',
                        message: '声明只能写在角色或舞台内，不能放进事件或过程脚本',
                        can_convert_to_sb3: false
                    });
                }
            }
            // 13a1. 顶层动作与顶层控制块检查：不能直接把动作/循环/判断写在角色或舞台顶层（事件/定义/备用块外）
            const isTopLevelControlHeader = (inStage || inSprite) && braceBalance === 2 && lineBraceOpens > lineBraceCloses &&
                cleanCode.endsWith('{') && /^(?:如果|重复|重复直到|循环|等待直到)(?:\s|\(|$)/.test(cleanCode);
            const isTopLevelCall = (inStage || inSprite) && braceBalance === 1 &&
                !cleanCode.endsWith('{') && cleanCode !== '}' &&
                !cleanCode.startsWith('@') &&
                !/^(?:(?:可见|隐藏)\s+)?(?:私有\s*)?(?:变量|列表|常量|背景|造型|造型列表|背景列表|声音|大小|坐标|方向|可见|可见性|可拖拽|旋转方式|音量|图层|宽度|高度|初始位置|初始大小|初始方向|原注释|注释)\s*(?:[:：]|\s+)/.test(cleanCode) &&
                !/^(?:\]|\],|\},)$/.test(cleanCode) &&
                !/^["“']/.test(cleanCode) &&
                /^[a-zA-Z_\u3400-\u9fff][a-zA-Z0-9_\u3400-\u9fff]*\s*\(/.test(cleanCode);
            if (isTopLevelControlHeader || isTopLevelCall) {
                const col = Math.max(1, rawLine.indexOf(cleanCode) + 1);
                diagnostics.push({
                    line: lineNum, column: col, length: cleanCode.length, severity: 'error',
                    code: 'E026_TOP_LEVEL_ACTION',
                    message: '动作必须写在事件、定义或备用块内（例如 当 绿旗被点击 { ... }），不能直接写在角色或舞台顶层',
                    can_convert_to_sb3: false
                });
            }
            // 13a. 同作用域重复变量/列表声明检查（只查顶层 target 声明，braceBalance === 1）
            if ((inStage || inSprite) && braceBalance === 1) {
                const vd = /^(?:(?:可见|隐藏)\s+)?(?:变量|私有\s*变量)\s*:?\s*(?:\[([^\]]+)\]|"([^"]+)"|'([^']+)'|([^\s='"“”]+))\s*=/.exec(cleanCode);
                if (vd) {
                    const name = (vd[1] || vd[2] || vd[3] || vd[4] || '').trim();
                    if (name) {
                        const seen = (declaredVarsInScope.get(name) || 0) + 1;
                        declaredVarsInScope.set(name, seen);
                        if (seen > (nativeVarAllowance.get(name) || 1)) {
                            const col = Math.max(1, rawLine.indexOf(name) + 1);
                            diagnostics.push({
                                line: lineNum, column: col, length: name.length, severity: 'error',
                                code: 'E025_DUPLICATE_VAR',
                                message: `变量 '${name}' 在当前作用域重复声明`,
                                can_convert_to_sb3: false
                            });
                        }
                    }
                }
                const ld = /^(?:(?:可见|隐藏)\s+)?(?:列表|私有\s*列表)\s*:?\s*(?:\[([^\]]+)\]|"([^"]+)"|'([^']+)'|([^\s='"“”]+))\s*=/.exec(cleanCode);
                if (ld) {
                    const name = (ld[1] || ld[2] || ld[3] || ld[4] || '').trim();
                    if (name) {
                        const seen = (declaredListsInScope.get(name) || 0) + 1;
                        declaredListsInScope.set(name, seen);
                        if (seen > (nativeListAllowance.get(name) || 1)) {
                            const col = Math.max(1, rawLine.indexOf(name) + 1);
                            diagnostics.push({
                                line: lineNum, column: col, length: name.length, severity: 'error',
                                code: 'E025_DUPLICATE_VAR',
                                message: `列表 '${name}' 在当前作用域重复声明`,
                                can_convert_to_sb3: false
                            });
                        }
                    }
                }
            }

            // 13b. 显式拦截常见反直觉/不支持语句（禁止静默当成变量或游离表达式）
            const isBadIncDec = /^(?:\[[^\]]+\]|[a-zA-Z_一-龥☁][a-zA-Z0-9_一-龥☁]*)\s*(?:\+\+|--)$/.test(cleanCode);
            if (isBadIncDec) {
                const col = Math.max(1, rawLine.indexOf(cleanCode) + 1);
                diagnostics.push({
                    line: lineNum, column: col, length: cleanCode.length, severity: 'error',
                    code: 'E020_UNSUPPORTED_INC_DEC',
                    message: `不支持自增/自减 '${cleanCode}'，请改用 '+= 1' 或 '-= 1'`,
                    can_convert_to_sb3: false
                });
            }
            const isBadCompound = /^(?:\[[^\]]+\]|[a-zA-Z_一-龥☁][a-zA-Z0-9_一-龥☁]*)\s*(?:\*=|\/=|%=)\s*.+$/.test(cleanCode);
            if (isBadCompound) {
                const col = Math.max(1, rawLine.indexOf(cleanCode) + 1);
                diagnostics.push({
                    line: lineNum, column: col, length: cleanCode.length, severity: 'error',
                    code: 'E021_UNSUPPORTED_COMPOUND_ASSIGN',
                    message: `不支持复合赋值 '${cleanCode}'，请改写为 '变量 = 变量 运算符 表达式'`,
                    can_convert_to_sb3: false
                });
            }
            const isBadBreak = cleanCode === '退出重复' || cleanCode === 'break';
            if (isBadBreak) {
                const col = Math.max(1, rawLine.indexOf(cleanCode) + 1);
                diagnostics.push({
                    line: lineNum, column: col, length: cleanCode.length, severity: 'error',
                    code: 'E022_UNSUPPORTED_BREAK',
                    message: `Scratch 没有原生 break，暂不支持 '${cleanCode}'（'停止(.此脚本)' 会结束整个脚本而非只退出循环）`,
                    can_convert_to_sb3: false
                });
            }
            const isBadReturn = /^返回(?:\s+|$)/.test(cleanCode);
            if (isBadReturn) {
                const col = Math.max(1, rawLine.indexOf(cleanCode) + 1);
                diagnostics.push({
                    line: lineNum, column: col, length: cleanCode.length, severity: 'error',
                    code: 'E023_INVALID_RETURN',
                    message: `'返回' 仅可在返回值函数（函数 名称(...) { ... }）中使用`,
                    can_convert_to_sb3: false
                });
            }
            // 13c. 封闭枚举严格检查（含 [var] 参数，与编译器行为完全一致）及全行 按下键(.枚举) 检查
            const closedEnumChecks = [
                {re: /^(?:设置特效|改变特效)\s*\(\s*([^,，)]+)/, menu: 'graphicEffect', label: '图形特效'},
                {re: /^停止\s*\(\s*([^)]+?)\s*\)$/, menu: 'stopOption', label: '停止选项'},
                {re: /^设置旋转方式\s*\(\s*([^)]+?)\s*\)$/, menu: 'rotationStyle', label: '旋转方式'},
                {re: /^设置拖动模式\s*\(\s*([^)]+?)\s*\)$/, menu: 'dragMode', label: '拖动模式'}
            ];
            for (const chk of closedEnumChecks) {
                const m = cleanCode.match(chk.re);
                if (m) {
                    const arg = m[1].trim();
                    const r = resolveMenuValue(chk.menu, arg, {strictClosed: true});
                    if (!r.recognized) {
                        const col = Math.max(1, rawLine.indexOf(arg) + 1);
                        diagnostics.push({
                            line: lineNum, column: col, length: arg.length, severity: 'error',
                            code: 'E024_INVALID_ENUM',
                            message: `未知${chk.label} '${arg}'，可选：${listCanonicalMenuLabels(chk.menu).join('、')}`,
                            can_convert_to_sb3: false
                        });
                    }
                }
            }
            // Strip string literals before scanning `按下键(.xxx)` anywhere on the line (hat OR expression)
            const codeNoStrings = cleanCode.replace(/"(?:\\.|[^"\\])*"|'(?:\\.|[^'\\])*'/g, '""').replace(/（/g, '(').replace(/）/g, ')');
            for (const km of codeNoStrings.matchAll(/(?:按下键|按键按下)\s*\(\s*(\.[a-zA-Z0-9_\u3400-\u9fff]+)\s*\)/g)) {
                const arg = km[1].trim();
                const r = resolveMenuValue('keyOption', arg);
                if (!r.recognized) {
                    const col = Math.max(1, rawLine.indexOf(arg) + 1);
                    diagnostics.push({
                        line: lineNum, column: col, length: arg.length, severity: 'error',
                        code: 'E024_INVALID_ENUM',
                        message: `未知按键枚举 '${arg}'，普通字母/数字请写引号，特殊键可选：${listCanonicalMenuLabels('keyOption').join('、')}`,
                        can_convert_to_sb3: false
                    });
                }
            }

            // 14. 独立表达式、变量名、形参名或画布独立积木 (如: [变量名], (表达式), 标识符, 数值, 字符串)
            const isStandaloneExpr =
                !isBadIncDec && !isBadCompound && !isBadBreak && !isBadReturn && (
                    /^\[.*\]$/.test(cleanCode) ||
                    /^\(.*\)$/.test(cleanCode) ||
                    /^[a-zA-Z0-9_一-龥☁@#\-+*/%<>!=?？]+$/.test(cleanCode) ||
                    /^["“'].*["”']$/.test(cleanCode) ||
                    /^-?\d+(?:\.\d+)?$/.test(cleanCode)
                );

            // 15. 语句前缀匹配校验
            const matched = isBadIncDec || isBadCompound || isBadBreak || isBadReturn ||
                isDirectProcCall ||
                isStandaloneExpr ||
                KNOWN_STATEMENT_PREFIXES.some(prefix => cleanCode.startsWith(prefix)) ||
                /^调用\s+/.test(cleanCode) ||
                /^(?:不刷新\s+)?定义\s+/.test(cleanCode) ||
                /^(?:\[[^\]]+\]|[a-zA-Z0-9_一-龥☁]+)\s*(?:[:=]|\+=|-=)\s*.+$/.test(cleanCode) ||
                /^(?:\[[^\]]+\]|[a-zA-Z_一-龥][a-zA-Z0-9_一-龥]*)\.(?:追加|插入|删除|清空)\s*\(.*\)$/.test(cleanCode) ||
                /^["“'][^"”']+["”'](?:\s*\(.*\))?,?$/.test(cleanCode);

            if (!matched && cleanCode !== '{' && cleanCode !== '}') {
                if (cleanCode.includes('着色器') || cleanCode.includes('多边形') || cleanCode.includes('网络请求') || cleanCode.includes('文件读写') || cleanCode.includes('物理引擎')) {
                    diagnostics.push({
                        line: lineNum,
                        column: 1,
                        severity: 'warning',
                        code: 'W101_SNAPX_NATIVE_FEATURE',
                        message: `SnapX 专有扩展指令 '${cleanCode.slice(0, 25)}...' 无法转换为官方 .sb3，请保存为 .snapx 原生工程`,
                        can_convert_to_sb3: false
                    });
                } else if (cleanCode !== '空槽()' && !/^(?:布尔)?形参\("(?:[^"\\]|\\.)*"\)$/.test(cleanCode)) {
                    diagnostics.push({
                        line: lineNum,
                        column: 1,
                        severity: 'error',
                        code: 'E002_UNKNOWN_COMMAND',
                        message: `未知的 SnapX 指令语法: '${cleanCode.slice(0, 35)}'`,
                        can_convert_to_sb3: false
                    });
                }
            }
        });

        if (braceBalance > 0) {
            diagnostics.push({
                line: lines.length,
                column: 1,
                severity: 'error',
                code: 'E003_MISSING_CLOSING_BRACE',
                message: `缺少 ${braceBalance} 个闭合大括号 '}'`,
                can_convert_to_sb3: false
            });
        }

        if (bracketBalance > 0) {
            diagnostics.push({
                line: lines.length,
                column: 1,
                severity: 'error',
                code: 'E005_UNMATCHED_BRACKET',
                message: `缺少 ${bracketBalance} 个闭合方括号 ']'`,
                can_convert_to_sb3: false
            });
        }

        // A failed record pass leaves the original syntax in the command scanner.
        if (diagnostics[0]?.code === 'E_RECORD') {
            const lists = new Set();
            for (const raw of lines) {
                const decl = raw.match(/^\s*记录列表\s+([^\s:]+)\s*:/);
                if (decl) lists.add(decl[1]);
            }
            for (let i = diagnostics.length - 1; i > 0; i--) {
                const d = diagnostics[i];
                if (d.code !== 'E002_UNKNOWN_COMMAND') continue;
                const raw = lines[d.line - 1] || '';
                const operation = raw.match(/^\s*([^\s.]+)\.(?:清空|追加|删除)\s*\(/);
                if (d.line === diagnostics[0].line || /^\s*(?:结构|记录(?:列表)?)\s+/.test(raw) ||
                    (operation && lists.has(operation[1]))) diagnostics.splice(i, 1);
            }
        }
        // Resolve both call forms after collecting all definitions in the same target.
        for (const call of calls) {
            const counts = call.definitions.get(SnapXAstBridge.normalizeProcBaseName(call.name));
            if (counts?.has(call.count) || SnapXDiagnostics.isRuntimeAddonProcedure(call.name)) continue;
            diagnostics.push({line: call.line, column: call.column, severity: 'error',
                code: counts ? 'E019_PROCEDURE_ARITY' : 'E018_UNDEFINED_PROCEDURE', can_convert_to_sb3: false,
                message: counts ? `过程「${call.name}」需要 ${[...counts].join(' 或 ')} 个参数，实际传入 ${call.count} 个` :
                    '当前舞台或角色没有定义过程：' + call.name});
        }

        for (const d of diagnostics) {
            if (recordLines[d.line - 1] !== undefined) d.line = recordLines[d.line - 1] + 1;
        }
        diagnostics.push(...commandSuffixIssues);
        // 统一前端（Lexer + 递归下降表达式解析器 + 语义校验）补充检查
        try {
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
            const hasLineError = new Set(diagnostics.filter(d => d.severity === 'error').map(d => d.line));
            let feCode = code;
            try { feCode = SnapXAstBridge.lowerSource(code); } catch { feCode = code; }
            const feDiags = validateProgram(feCode, {
                externalSprites: extSprites.length ? extSprites : null,
                externalVars: {stage: extStageVars, target: extTargetVars},
                externalLists: {stage: extStageLists, target: extTargetLists},
                strictUnknownVars: true,
                strictSprites: true
            });
            const unresolvedRecordLists = new Set(lines.map(line => line.match(/^\s*记录列表\s+([^\s:]+)/)?.[1]).filter(Boolean));
            for (const d of feDiags) {
                if (d.code === 'E_LIST_SCOPE' && [...unresolvedRecordLists].some(name =>
                    (lines[d.line - 1] || '').trimStart().startsWith(name + '.'))) continue;
                if (diagnostics.some(x => x.line === d.line && x.code === d.code)) continue;
                // Avoid piling redundant E_ACTION on lines that already have a specific error (e.g., E020–E027)
                if (d.code === 'E_ACTION' && hasLineError.has(d.line)) continue;
                diagnostics.push(d);
            }
        } catch { /* never break legacy diagnostic call */ }

        const errorCount = diagnostics.filter(d => d.severity === 'error').length;
        const warningCount = diagnostics.filter(d => d.severity === 'warning').length;

        return {
            valid: errorCount === 0,
            can_convert_to_sb3: errorCount === 0 && warningCount === 0,
            error_count: errorCount,
            warning_count: warningCount,
            diagnostics
        };
    }
}

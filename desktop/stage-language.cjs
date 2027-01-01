const fs = require('node:fs'),
  path = require('node:path');
// Prepare only the language modules for the desktop build. Never edit the web compiler.
// Inject only at checked translation boundaries in the desktop copy. Stop the
// build if the shared compiler changes these seams instead of silently skipping a hook.
function hook(text, before, after) {
  if (text.split(before).length !== 2) throw Error('Review SnapX desktop adapter: ' + before);
  return text.replace(before, () => after);
}
function nativeBridge(text) {
  // The reference inserts spaces between the three words. A bracketed
  // [无限] remains an explicit count, even if that variable already exists.
  text = hook(text, '/^(?:无限(?:次)?|执行|执行无限次)$/.test(count)',
    String.raw`/^(?:无限(?:[ \t]*次)?|执行|执行无限次)$/.test(count)`);
  text = hook(text, 'return `克隆(${target})`;',
    `return target === JSON.stringify('_myself_') ? '克隆自己()' : \`克隆(\${target})\`;`);

  // processSectionBody also scans script lines for legacy assets and data.
  text = hook(text, "if (t.startsWith('变量 {') ||",
    "if (/^(?:变量|列表|造型|背景|声音)\\s*\\+?=/.test(t)) continue;\n            if (t.startsWith('变量 {') ||");
  // A keyword may itself be a variable. Skip declarations, not assignments.
  text = hook(text, "if (line.startsWith('宽度:') || line.startsWith('高度:') ||",
    "if (braceDepth === 0 && (line.startsWith('宽度:') || line.startsWith('高度:') ||");
  text = hook(text, "line.startsWith('私有 列表 ')) {", "line.startsWith('私有 列表 '))) {");
  text = hook(text, "const header = stmt.header;", "const header = stmt.header === 'forever' ? '重复' : stmt.header;");
  text = hook(text, "let opt = resolvedOpt.native;\n            if (opt === 'other scripts in sprite' && target?.isStage) opt = 'other scripts in stage';",
    "const opt = Names.normalizeStopOption(resolvedOpt.native, target.isStage);");
  text = hook(text, 'target.blocks._blocks[prevBlockId].next = blockId;',
    'const prev = target.blocks._blocks[prevBlockId];\n                if (!Names.canHaveNext(prev)) throw Error(prev.opcode + " 是终止积木，后面不能连接动作");\n                prev.next = blockId;');
  // Keep the bridge's binary precedence; canonicalize only the math function.
  text = hook(text, 'log|e \\^|10 \\^|abs', 'log|e *\\^|10 *\\^|abs');
  text = hook(text, 'value: mathOpMatch[1]', "value: mathOpMatch[1].replace(/ *\\^$/, ' ^')");
  text = hook(text, "if (raw.startsWith('数字(') && raw.endsWith(')') && SnapXAstBridge.isSingleStringLiteral(raw.slice(3, -1))) {",
    "if (raw === '空槽()') throw Error('普通输入不支持空槽()，请填写数字或文本');\n        if (raw.startsWith('数字(') && raw.endsWith(')') && (SnapXAstBridge.isSingleStringLiteral(raw.slice(3, -1).trim()) || raw.slice(3, -1).trim() && Number.isFinite(Number(raw.slice(3, -1))))) {");
  text = hook(text, "SnapXAstBridge.extractStringArg(raw, 0, ''));\n            return;\n        }\n\n        // 布尔常量",
    "SnapXAstBridge.extractStringArg(raw, 0, ''), 'math_number');\n            return;\n        }\n\n        // 布尔常量");
  for (const axis of ['x', 'y']) {
    for (const [prefix, suffix] of [['改变','增加'], ['设置','设为']]) {
      const cmd = prefix + axis;
      const alias = '将' + axis + '坐标' + suffix;
      const anchor = `text.startsWith('${cmd}(') || text.startsWith('${cmd} ')`;
      text = hook(text, anchor, `${anchor} || text.startsWith('${alias}(')`);
    }
  }
  const start = (anchor, content) => {
    text = hook(text, anchor, anchor + '\n        ' + content);
  };
  start(
    'static async applyDslToProject(vm, dslCode, {previous, initial, prepared} = {}) {',
    'if (vm?.runtime && typeof dslCode === "string") await Native.validateNative(SnapXAstBridge, vm, dslCode);',
  );
  text = hook(
    text,
    "if (opcode === 'sound_volume') return '音量()';\n\n        return null;",
    "if (opcode === 'sound_volume') return '音量()';\n        return Native.nativeText(SnapXAstBridge, targetBlock, blocks);",
  );
  start(
    'const line = SnapXAstBridge.opcodeToDslLine(block, blocks);',
    'if (line?.startsWith("扩展.")) {\n' +
      '            const code = leadingPrefix + indent + Native.nativeStack(SnapXAstBridge,line,block,blocks,indent,target,trailingSuffix);\n' +
      '            const next = SnapXAstBridge.blockStackToDsl(block.next,blocks,indent,target);\n' +
      '            return next ? code + "\\n" + next : code;\n        }',
  );
  text = hook(
    text,
    'SnapXAstBridge.compileSectionBlocks(target, section.body, vm);',
    `Names.withMenuTargets(vm, reserved, () =>
                Native.compileNativeSection(SnapXAstBridge, target, section.body, vm, () =>
                    compileBound(SnapXAstBridge, target, vm, () =>
                        SnapXAstBridge.compileSectionBlocks(target, section.body, vm))));`,
  );
  start(
    'if (JSON.stringify(previousSignatures) !== JSON.stringify(nextSignatures)) {\n            unchanged.clear();\n            unchangedCanonical.clear();\n        }',
    'Native.reserveNative(target,scriptBlocks,scriptKey,unchanged);',
  );
  start(
    "const stmtHeader = stmt.type === 'compound' ? stmt.header : stmt.text;",
    'if (Native.nativeStatement(SnapXAstBridge,block,stmtHeader,stmt,target,vm,generateId)) return;',
  );
  start(
    'let raw = SnapXAstBridge.stripOuterParens(String(expr).trim());',
    'if (Native.nativeExpression(SnapXAstBridge,raw,target,parentBlock,inputName,vm,generateId)) return;',
  );
  // Parse only declarations that the bridge would otherwise skip. Runtime
  // actions stay separate from these design-time values.
  start('        section.variables = [];',String.raw`let poseComment = false;
        for (const raw of section.bodyLines) {
            const line = raw.trim();
            if (poseComment) {
                if (line.includes('*/')) poseComment = false;
                continue;
            }
            if (line.startsWith('/*')) { poseComment = !line.includes('*/'); continue; }
                const pose = /^(可见性?|可拖拽|旋转方式):\s*(.*?)\s*$/.exec(line.replace(/\s+\/\/.*$/,'').trim());
                if (pose) {
                    const value = pose[2].replace(/^"(.*)"$/, '$1');
                    if (section.isStage) throw Error('舞台不支持角色属性：' + pose[1]);
                    if (pose[1] === '旋转方式') {
                        const styles = new Map([['左右翻转','left-right'],['左右旋转','left-right'],['任意旋转','all around'],['不旋转',"don't rotate"],['left-right','left-right'],['all around','all around'],["don't rotate","don't rotate"]]);
                        if (!styles.has(value)) throw Error('无法识别旋转方式：' + value);
                        section.rotationStyle = styles.get(value);
                    } else {
                        if (!['真','假','true','false'].includes(value)) throw Error(pose[1] + ' 需要真或假');
                        section[pose[1] === '可拖拽' ? 'draggable' : 'visible'] = value === '真' || value === 'true';
                    }
                }
        }`);
  start('const changeX = section.x !== undefined && section.x !== old?.x;', `if (!section.isStage) {
                if (section.visible !== undefined && section.visible !== old?.visible) target.setVisible(section.visible);
                if (section.draggable !== undefined && section.draggable !== old?.draggable) target.setDraggable(section.draggable);
                if (section.rotationStyle !== undefined && section.rotationStyle !== old?.rotationStyle) target.setRotationStyle(section.rotationStyle);
            }`);
  // Only retire declarations actually removed by this edit. Never sweep
  // imported variables absent from the source, or leave dangling block IDs.
  const retire = '        // Removing a target declaration from source must remove its original';
  text = hook(text,'            const declaredIds = new Set();',`            const declaredIds = new Set();
            if (old) {
                for (const [field,type] of [['variables',''],['lists','list']]) {
                    for (const {name} of old[field] || []) {
                        if (section[field]?.some(spec => spec.name === name)) continue;
                        const candidates = Object.values(target.variables || {}).filter(v => v.name === name && v.type === type);
                        if (candidates.length === 1 && !candidates[0].isCloud) removedDeclarations.push([target,candidates[0]]);
                    }
                }
            }`);
  start('static async applyDslToProject(vm, dslCode, {previous, initial, prepared} = {}) {','const removedDeclarations = [];');
  text = hook(text,retire,`        if (removedDeclarations.length) {
            const used = new Set();
            for (const owner of vm.runtime.targets) {
                for (const block of Object.values(owner.blocks?._blocks || {})) {
                    for (const field of Object.values(block.fields || {})) if (field.id) used.add(field.id);
                }
            }
            for (const [owner,variable] of removedDeclarations) {
                if (used.has(variable.id) || owner.variables[variable.id] !== variable) continue;
                owner.deleteVariable(variable.id);
                if (initial) initial.delete(variable);
            }
        }
` + retire);
  start('let raw = SnapXAstBridge.stripOuterParens(String(expr).trim());',String.raw`if (/^-\s*\(.+\)$/.test(raw) && SnapXAstBridge.stripOuterParens(raw.slice(1).trim()) !== raw.slice(1).trim()) raw = '0 - ' + raw.slice(1).trim();`);
  // In a live desktop project, media comes from Scratch or the numbered
  // resource folders. Never map a partial declaration list onto array slots.
  for (const key of ['costumes', 'sounds']) {
    const condition = `if (section.${key} && section.${key}.length > 0 && target.sprite) {`;
    text = hook(text, condition, condition.replace('if (', 'if (!previous && '));
  }
  start("if (opcode === 'procedures_call') {", 'const missing = Native.missingCall(SnapXAstBridge, block, blocks); if (missing) return missing;');
  text = require('./native-names.cjs')(text,hook);
  text = hook(text, `const cleanName = name.replace(/^["'“]|["'”]$/g, '').trim();`, 'const cleanName = name;');
  start('let raw = SnapXAstBridge.stripOuterParens(String(expr).trim());',
    `if (inputName === 'INDEX' && parentBlock.opcode.startsWith('data_') && ['last','any','random','all'].includes(raw)) {
            SnapXAstBridge.addNumberInput(target,parentBlock,inputName,raw,'math_integer'); return;
        }`);
  return "import { compileBound } from './native-reconcile.js';\nimport * as Native from './native-blocks.js';\n" + text;
}
function nativeDiagnostics(text) {
  text = hook(
    text,
    'static sourceError(code, snapshot = false) {',
    'static sourceError(code, snapshot = false, vm = undefined) {',
  );
  text = hook(
    text,
    'const report = SnapXDiagnostics.analyze(code);',
    'const report = SnapXDiagnostics.analyze(code, vm);',
  );
  text = hook(
    text,
    "(!snapshot || item.code.endsWith('_BRACE')",
    "(!snapshot || item.code === 'E_NATIVE_BLOCK' || item.code.endsWith('_BRACE')",
  );
  text = hook(text, "'改变x', '设置x', '改变y', '设置y',",
    "'改变x', '设置x', '改变y', '设置y', '将x坐标增加(', '将y坐标增加(', '将x坐标设为(', '将y坐标设为(', '清空(', '清空画笔(', '清空画笔', '将大小设为(', '播放声音并等待(', '添加到列表(',");
  text = hook(text, "const isEventHeader = /^当(\\s|\\()/.test(cleanCode) ||",
    String.raw`if (/^(?:舞台|角色)\.(?:[\p{L}\p{N}_]+|"(?:[^"\\]|\\.)*")\s*(?:\+=|=)/u.test(cleanCode)) return;` + "\n            const isEventHeader = /^当(\\s|\\()/.test(cleanCode) ||");
  text = hook(text, "if (cleanCode.startsWith('舞台')) {",
    "if (cleanCode.startsWith('舞台') && !/^舞台\\./.test(cleanCode)) {");
  text = hook(text, "if (cleanCode.startsWith('角色')) {",
    "if (cleanCode.startsWith('角色') && !/^角色\\./.test(cleanCode)) {");
  text = hook(
    text,
    'const diagnostics = [];',
    'const diagnostics = [];\n        const originalText = code;',
  );
  text = hook(
    text,
    'const matched = isBadIncDec || isBadCompound || isBadBreak || isBadReturn ||',
    'const matched = isBadIncDec || isBadCompound || isBadBreak || isBadReturn || /^forever\\s*\\{$/.test(cleanCode) || /^扩展\\.\\$?[a-zA-Z0-9_]+\\s*\\(/.test(cleanCode) ||',
  );
  text = hook(
    text,
    'const errorCount = diagnostics.filter',
    'diagnostics.push(...nativeIssues(SnapXAstBridge,originalText,vm));\n        const errorCount = diagnostics.filter',
  );
  text = hook(
    text,
    'can_convert_to_sb3: errorCount === 0 && warningCount === 0,',
    'can_convert_to_sb3: errorCount === 0 && !diagnostics.some(d=>d.severity === "warning" && d.code !== "W_NATIVE_BLOCK" && d.code !== "W_VARIABLE_SCOPE"),',
  );
  text = hook(text, 'const diagnostics = [];', 'let diagnostics = [];');
  text = hook(text, 'const errorCount = diagnostics.filter',
    'diagnostics = validateSource(SnapXAstBridge, originalText, diagnostics, vm);\n        const errorCount = diagnostics.filter');
  return "import { validateSource } from './desktop-validation.js';\nimport { nativeIssues } from './native-blocks.js';\n" + text;
}
async function stage(build) {
  const source = path.resolve(__dirname, '../../SnapX/scratch-gui/src/lib/snapx');
  const target = path.join(build, 'extension/language');
  fs.mkdirSync(target, { recursive: true });
  fs.copyFileSync(path.join(__dirname, 'native-names.js'), path.join(target, 'native-names.js'));
  fs.copyFileSync(path.join(__dirname, 'native-reconcile.js'), path.join(target, 'native-reconcile.js'));
  fs.copyFileSync(path.join(__dirname, 'desktop-validation.js'), path.join(target, 'desktop-validation.js'));
  fs.copyFileSync(path.join(__dirname, 'native-blocks.js'), path.join(target, 'native-blocks.js'));
  for (const name of fs.readdirSync(source)) {
    if (!name.endsWith('.js') || name === 'snapx-commands.js') continue;
    if (name === 'snapx-ast-bridge.js') {
      // A collapsed key may represent multiple native definitions. Compare
      // signatures with multiplicity, or one append can rebuild every stack.
      const bridge = nativeBridge(fs.readFileSync(path.join(source, name), 'utf8'));
      const old = 'signatures([...unchanged.keys()].flatMap(key => JSON.parse(key)))';
      if (bridge.split(old).length !== 2) throw Error('Review native procedure signature counting');
      fs.writeFileSync(
        path.join(target, name),
        bridge.replace(
          old,
          'signatures([...unchanged].flatMap(([key, ids]) => ids.flatMap(() => JSON.parse(key))))',
        ),
      );
    } else if (name === 'snapx-diagnostics.js') {
      fs.writeFileSync(
        path.join(target, name),
        nativeDiagnostics(fs.readFileSync(path.join(source, name), 'utf8')),
      );
    } else if (name === 'snapx-monarch.js') {
      const grammar = fs.readFileSync(path.join(source, name),'utf8');
      fs.writeFileSync(path.join(target,name), grammar);
    } else if (name === 'snapx-formatter.js') {
      fs.copyFileSync(path.join(source, name), path.join(target, name));
    } else fs.copyFileSync(path.join(source, name), path.join(target, name));
  }
  const { SNAPX_COMMANDS, CATEGORY_NAMES } = await import(
    'data:text/javascript;base64,' +
      fs.readFileSync(path.join(source, 'snapx-commands.js')).toString('base64')
  );
  const { enrichPinyinMeta, textToPinyins, textToInitials, pinyinsToXiaohe } = await import(
    'data:text/javascript;base64,' +
      fs.readFileSync(path.join(source, 'xiaohe-table.js')).toString('base64')
  );
  const commands = SNAPX_COMMANDS.map(({ name, id, category, template, detail, doc, keywords, pinyins, initials, isDefault }) => {
    const meta = enrichPinyinMeta({ name, pinyins, initials });
    return {
      name,
      id,
      category,
      template,
      detail,
      doc,
      pinyins: meta.pinyins,
      initials: meta.initials,
      xiaohe: meta.xiaohe,
      ...(typeof isDefault === 'boolean' ? { isDefault } : {}),
      ...(Array.isArray(keywords) && keywords.length ? { keywords: keywords.filter(k => /[\u4e00-\u9fff]/.test(k) || /^(?:forever|loop|repeat|until|break|stop|wait|if|else|clone|move|turn|goto|glide|point|say|think|show|hide|costume|backdrop|size|sound|volume|touch|mouse|key|ask|timer|random|add|delete|insert|replace|list|var|variable|set|change|pen|stamp|clear|broadcast|when|flag|function|def|return|stage|sprite)$/i.test(k)) } : {}),
    };
  });
  const templateFixes = {
    struct_function: { template: '函数 ${1:我的函数}(${2:参数1}) {\n    返回 ${2:参数1}\n}' },
    prop_rotationstyle: { template: '旋转方式: "${1:左右翻转}"', doc: '写在角色内、事件外。可选："左右翻转"、"任意旋转" 或 "不可旋转"。脚本内修改请用 设置旋转方式(.左右翻转)。' },
    prop_list: { template: '列表: "${1:我的列表}" = []' },
    event_whenbroadcastreceived: { name: '当 收到消息', template: '当 收到消息("${1:消息1}") {\n    $0\n}' },
    motion_movesteps: { template: '移动(${1:10})' },
    motion_turnright: { template: '右转(${1:15})' },
    motion_turnleft: { template: '左转(${1:15})' },
    motion_pointindirection: { template: '面向(${1:90})' },
    looks_sayforsecs: { template: '说("${1:你好！}", ${2:2})' },
    looks_switchcostumeto: { name: '换成造型', template: '换成造型("${1:造型1}")' },
    looks_setsizeto: { name: '设置大小', template: '设置大小(${1:100})', doc: '将角色大小设为指定百分比。也可写 将大小设为(100)。' },
    sound_playuntildone: { name: '播放声音等待播完', template: '播放声音等待播完("${1:喵}")', doc: '播放声音并等待播完。也可写 播放声音并等待("喵")。' },
    sensing_askandwait: { template: '询问并等待("${1:你叫什么名字？}")' },
    data_addtolist: { name: '列表.追加', template: '${1:列表1}.追加("${2:项}")', doc: '把一项内容加到列表末尾（规范写法）。也兼容旧写法 加入列表(值, "列表名")。' },
    data_deletealloflist: { name: '列表.清空', template: '${1:列表1}.清空()', doc: '清空指定列表中的所有项（规范写法）。也兼容 清空列表("列表名")。' },
    reporter_listlength: { name: '列表.长度', template: '${1:列表1}.长度', doc: '读取列表元素个数（规范写法）。也兼容 列表长度("列表名")。' },
    reporter_itemoflist: { name: '列表[i]', template: '${1:列表1}[${2:1}]', doc: '读取列表第 i 项（1 起计）。也兼容 列表项(i, "列表名")。' },
    event_whenkeypressed: { name: '当 按下键', template: '当 按下键(${1:.空格}) {\n    $0\n}', doc: '特殊键用前导点枚举：.空格、.上箭头、.下箭头、.左箭头、.右箭头、.任意键；字母数字用引号如 "a"。' },
    sensing_touchingobject: { name: '碰到', template: '碰到(${1:.鼠标指针})', doc: '判断是否碰到 .舞台边缘、.鼠标指针 或指定角色名（如 "Player"）。' },
    sensing_keypressed: { name: '按下键', template: '按下键(${1:.空格})', doc: '检测按键是否按下。特殊键用 .空格、.上箭头 等，普通键用引号如 "a"。' },
    pen_clear: { name: '全部擦除', template: '全部擦除()', doc: '擦除舞台上所有画笔痕迹。也可写 清空画笔() 或 清空()。' },
  };
  for (const cmd of commands) {
    const fix = templateFixes[cmd.id];
    if (fix) Object.assign(cmd, fix);
    if (cmd.template) cmd.template = cmd.template.replaceAll('${1:条件}', '${1:1 == 1}');
    if (cmd.id === 'sensing_touchingobject') cmd.doc = '判断是否碰到舞台边缘、鼠标指针或指定角色。有同名角色时优先匹配角色，可用 碰到边缘 明确指定边缘。';
    if (cmd.id === 'data_changevariableby') {
      cmd.name = '改变变量';
      cmd.template = '${1:得分} += ${2:1}';
      cmd.doc = '给变量增加指定数值（规范写法 += / -=）。舞台和角色有同名变量时，用 舞台.得分 += 1 或 角色.得分 += 1。';
    }
    if (cmd.template?.includes('${1:变量}')) {
      cmd.template = cmd.template.replace('${1:变量}', '${1:得分}');
      cmd.doc += ' 请先在事件外声明，例如 变量: 得分 = 0。';
    }
    if (cmd.template?.startsWith('变量:')) {
      cmd.name = '变量 得分 = 0';
      cmd.template = '变量 ${1:得分} = ${2:0}';
      cmd.doc = '写在舞台或角色的事件外，声明变量和初始值。变量: 得分 = 0 与变量: "得分" = 0 指向同一名称。名称含空格时保留引号。事件里写 得分 += 1，每次运行加一。';
    }
    if (cmd.template?.startsWith('可见:')) cmd.doc = '写在角色内、事件外，设置初始可见性。要在每次点击绿旗时隐藏本体，请先执行 隐藏()，再执行 克隆自己()，在克隆启动事件里执行 显示()。';
    if (cmd.name === '显示' || cmd.name === '隐藏') cmd.doc = '写在事件内，运行到这里时' + cmd.name + '执行这条指令的角色或克隆体。初始状态用 可见: 真 或 可见: 假。';
    if (/^改变[xy]$/.test(cmd.name)) cmd.doc += ' 也可写 将' + cmd.name.slice(-1) + '坐标增加(-5)。';
  }
  for (const [id, name, template, detail, keywords] of [
    ['control_create_clone_of','克隆','克隆(.自己)','创建自己或指定角色的克隆体（规范写法）。也兼容 克隆自己()。',['clone','克隆','克隆自己','复制']],
    ['control_start_as_clone','当作为克隆体启动','当 作为克隆体启动 {\n    $0\n}','写在角色内、其他事件外。每个新克隆体启动时运行一次。',['clone','克隆','启动']],
    ['control_delete_this_clone','删除此克隆体','删除此克隆体()','删除当前克隆体并结束它的脚本。',['clone','克隆','删除']],
    ['control_repeat_until','重复直到','重复直到 ${1:1 == 1} {\n    $0\n}','每轮开始前检查条件，成立时退出循环并执行下一条。',['until','break','退出循环','退出重复','跳出']],
    ['control_wait_until','等待直到','等待直到 ${1:1 == 1}','等待条件成立再继续。'],
    ['control_stop','停止','停止(${1:.此脚本})','可选 .此脚本、.其他脚本 或 .全部。停止 .此脚本 会结束整个脚本；只退出循环用 重复直到。',['stop','break','退出','终止']],
    ['data_increment','变量加值','${1:得分} += ${2:1}','在事件内给已声明的变量加值（减值用 -=）。舞台和角色有同名变量时请写 舞台.得分 += 1。'],
    ['data_decrement','变量减值','${1:得分} -= ${2:1}','在事件内给已声明的变量减值。支持任意表达式与 [含空格变量]。'],
    ['looks_seteffectto','设置特效','设置特效(${1:.虚像}, ${2:50})','设置图形特效。可选枚举：.颜色、.鱼眼、.旋涡、.像素化、.马赛克、.亮度、.虚像。'],
    ['looks_goforwardbackwardlayers','图层前移','图层前移(${1:1})','将角色向前移动指定层数（向后用 图层后移(n)）。'],
    ['looks_gotofrontback','移到最前','移到最前()','将角色移到最顶层（最底层用 移到最后()）。'],
    ['sensing_of','读取属性','读取属性(${1:.舞台}, ${2:.背景编号})','读取舞台或指定角色的属性/变量，例如 读取属性("Player", .x坐标)。'],
    ['data_list_insert','列表.插入','${1:列表1}.插入(${2:1}, "${3:项}")','在指定位置（1 起计）插入项，原项后移。也兼容 插入列表项(值, 位置, "列表名")。'],
    ['data_list_replace','列表[i] = v','${1:列表1}[${2:1}] = "${3:新值}"','替换列表已有项（越界不追加）。也兼容 替换列表项(位置, "列表名", 新值)。'],
    ['data_list_delete','列表.删除','${1:列表1}.删除(${2:1})','删除指定位置（1 起计）的项。也兼容 删除列表项(位置, "列表名")。'],
    ['data_list_contains','列表.包含','${1:列表1}.包含("${2:项}")','判断列表是否包含指定值（返回真/假）。也兼容 列表包含("列表名", 值)。'],
    ['data_list_find','列表.查找','${1:列表1}.查找("${2:项}")','返回项首次出现的编号（1 起计，未找到返回 0）。也兼容 查找列表编号(值, "列表名")。'],
    ['struct_nowarp_proc','不刷新 定义','不刷新 定义 ${1:绘制}() {\n    $0\n}','定义运行时不刷新屏幕的自定义过程（替代旧尾置 [不刷新屏幕]）。'],

  ]) {
    if (!commands.some(c => c.id === id || c.name === name)) commands.push({id,name,template,detail,doc:detail,...(keywords?{keywords}:{}),
      category: id.startsWith('data_') ? 'data' : id.startsWith('sensing_') ? 'sensing' : id.startsWith('looks_') ? 'looks' : id.startsWith('struct_') ? 'structure' : 'control'});
  }
  // Use the same entries for reference, insertion and editor suggestions.
  for (const [id, name, detail] of [
    ['data_showvariable', '显示变量', '在舞台上显示变量的实时数值'],
    ['data_hidevariable', '隐藏变量', '收起舞台上的变量读数，保留变量的值'],
    ['data_showlist', '显示列表', '在舞台上显示列表监视器'],
    ['data_hidelist', '隐藏列表', '收起舞台上的列表监视器，保留列表内容'],
  ]) {
    if (!commands.some(cmd => cmd.id === id || cmd.name === name)) {
      commands.push({ id, name, category: 'data', template: name + '("${1:得分}")', detail,
        doc: detail + '。在事件里使用，双引号内填写已声明的变量名。' });
    }
  }
  // Ensure every desktop-added or overridden entry has accurate pinyins / initials / xiaohe
  for (const cmd of commands) {
    const clean = String(cmd.name || '').split(':')[0].split('=')[0].replace(/^[.]/, '').trim();
    if (!Array.isArray(cmd.pinyins) || !cmd.pinyins.length || !cmd.initials || !cmd.xiaohe) {
      const py = textToPinyins(clean);
      cmd.pinyins = py;
      cmd.initials = textToInitials(py);
      cmd.xiaohe = pinyinsToXiaohe(py);
    }
    if (cmd.id === 'data_changevariableby') {
      cmd.pinyins = ['gai', 'bian', 'bian', 'liang'];
      cmd.initials = 'gbbl';
      cmd.xiaohe = pinyinsToXiaohe(cmd.pinyins);
    } else if (cmd.id === 'data_addtolist') {
      cmd.pinyins = ['lie', 'biao', 'zhui', 'jia'];
      cmd.initials = 'lbzj';
      cmd.xiaohe = pinyinsToXiaohe(cmd.pinyins);
    } else if (cmd.id === 'data_deletealloflist') {
      cmd.pinyins = ['lie', 'biao', 'qing', 'kong'];
      cmd.initials = 'lbqk';
      cmd.xiaohe = pinyinsToXiaohe(cmd.pinyins);
    } else if (cmd.id === 'reporter_listlength') {
      cmd.pinyins = ['lie', 'biao', 'chang', 'du'];
      cmd.initials = 'lbcd';
      cmd.xiaohe = pinyinsToXiaohe(cmd.pinyins);
    } else if (cmd.id === 'prop_variable') {
      cmd.pinyins = ['bian', 'liang'];
      cmd.initials = 'bl';
      cmd.xiaohe = pinyinsToXiaohe(cmd.pinyins);
    }
  }
  fs.writeFileSync(
    path.join(target, 'snapx-commands.js'),
    'export const CATEGORY_NAMES=' +
      JSON.stringify(CATEGORY_NAMES) +
      ';\nexport const SNAPX_COMMANDS=' +
      JSON.stringify(commands) +
      ';\nwindow.SnapXCommands={SNAPX_COMMANDS};\n',
  );
}
module.exports = stage;
if (require.main === module) stage(process.argv[2]);

// Guard every upstream seam; changing upstream syntax must fail the build.
module.exports = function names(text, hook) {
  const swap = (before,after) => { text = hook(text,before,after); };
  const line = (start,change) => {
    const old = text.split('\n').find(x=>x.trim().startsWith(start));
    if (!old) throw Error('Missing desktop adapter anchor: '+start);
    swap(old,change(old));
  };
  swap('static targetBlocksToDsl(target, vm) {', `static targetBlocksToDsl(target, vm) {
        return Names.withProcedures(target?.blocks?._blocks, () => SnapXAstBridge.readTargetScripts(target, vm), target, vm);
    }
    static readTargetScripts(target, vm) {`);
  swap(`const definition = Object.values(blocks).find(b => b.opcode === 'procedures_prototype' &&
                    b.mutation?.proccode === proccode && blocks[b.parent]?.topLevel);`,
       'const definition = Names.definition(blocks, proccode);');
  swap('static compileSectionBlocks(target, bodyText, vm) {', `static compileSectionBlocks(target, bodyText, vm) {
        if (!target || typeof bodyText !== 'string') return;
        const snapshot = Object.assign({}, target.blocks?._blocks || {});
        return Names.withProcedures(snapshot, () => SnapXAstBridge.compileWithSnapshot(target, bodyText, vm, snapshot), target, vm);
    }
    static compileWithSnapshot(target, bodyText, vm, snapshot) {`);
  swap("const backupBlocks = Object.assign({}, target.blocks?._blocks || {});", 'const backupBlocks = snapshot;');
  swap('SnapXAstBridge.restoreNativeInputs(target, backupBlocks, backupRoots);',
       'Names.withProcedures(target.blocks._blocks, () => SnapXAstBridge.restoreNativeInputs(target, backupBlocks, backupRoots), target, vm);');
  for (const type of ['var','list']) {
    const key = type+'DeclMatch';
    const kind = type === 'var' ? '变量' : '列表';
    line('const '+key+' = tNoComment.match(',s=>s.replace('tNoComment.match(',`Names.declaration(tNoComment,'${kind}') || tNoComment.match(`));
    if (type === 'var') {
      swap('let valStr = varDeclMatch[4].trim();', `const __vdNamed = Names.declaration(tNoComment,'${kind}'); let valStr = (__vdNamed ? __vdNamed[2] : varDeclMatch[4]).trim();`);
      swap('let visible = varDeclMatch[1] ? (varDeclMatch[1] === \'可见\') : undefined;', `let visible = (!__vdNamed && varDeclMatch[1]) ? (varDeclMatch[1] === '可见') : undefined;`);
      swap('(varDeclMatch[2] || varDeclMatch[3]).trim()', `__vdNamed ? __vdNamed[1] : (varDeclMatch[2] || varDeclMatch[3]).trim()`);
    } else {
      swap('const listName = (listDeclMatch[2] || listDeclMatch[3]).trim();', `const __ldNamed = Names.declaration(tNoComment,'${kind}'); const listName = __ldNamed ? __ldNamed[1] : (listDeclMatch[2] || listDeclMatch[3]).trim();`);
      swap('const listItems = JSON.parse(listDeclMatch[4]);', `const listItems = JSON.parse(__ldNamed ? __ldNamed[2] : listDeclMatch[4]);`);
      swap('if (listDeclMatch[1]) entry.visible = listDeclMatch[1] === \'可见\';', `if (!__ldNamed && listDeclMatch[1]) entry.visible = listDeclMatch[1] === '可见';`);
    }
  }
  const message = "SnapXAstBridge.compileExpressionInput(target, block, 'MESSAGE', msg, true, vm);";
  if (text.split(message).length !== 5) throw Error('Review message input');
  text = text.replaceAll(message, "SnapXAstBridge.compileExpressionInput(target, block, 'MESSAGE', msg, !Number.isFinite(Number(msg)), vm);");
  const strip = String.raw`const cleanName = name.replace(/^\[|\]$/g, '').trim();`;
  if (text.split(strip).length !== 5) throw Error('Review data binding');
  text = text.replaceAll(strip,'const cleanName = name;');
  swap("return `[${SnapXAstBridge.getFieldValue(targetBlock, 'VARIABLE', '变量')}]`;", "return `[${Names.variableToken(blocks, targetBlock, SnapXAstBridge.getFieldValue(targetBlock, 'VARIABLE', '变量'), true)}]`;");
  const token = 'JSON.stringify(varName)';
  if (text.split(token).length !== 5) throw Error('Review scalar output');
  text = text.replaceAll(token, 'Names.variableToken(blocks, block, varName)');
  const bind = 'const varObj = SnapXAstBridge.getOrCreateVariable(target, vName, vm);';
  const data = text.slice(text.indexOf("else if (text.startsWith('设置变量('))"), text.indexOf("} else if (text.startsWith('显示列表(')"));
  if (data.split(bind).length !== 5 && data.split(bind).length !== 6) throw Error('Review variable commands: ' + data.split(bind).length);
  let patchedData = data.replaceAll(bind, `const varObj = Names.scopedVariable(target, vm, SnapXAstBridge.extractArg(text, 0, ''), block) || SnapXAstBridge.getOrCreateVariable(target, vName, vm);`);
  patchedData = patchedData.replace(
    String.raw`} else if (/^(?:\[[^\]]+\]|[a-zA-Z_一-龥☁][a-zA-Z0-9_一-龥☁]*)\s*\+=\s*.+$/.test(text)) {`,
    String.raw`} else if (/^(?:(?:舞台|角色)\.(?:[\p{L}\p{N}_]+|"(?:[^"\\]|\\.)*")|[a-zA-Z_一-龥☁][a-zA-Z0-9_一-龥☁]*)\s*\+=\s*.+$/u.test(text)) {`
  );
  patchedData = patchedData.replace(
    "const variable = SnapXAstBridge.getOrCreateVariable(target, rawName.startsWith('[') ? rawName.slice(1, -1).trim() : rawName, vm);",
    "const lhs = rawName.startsWith('[') ? rawName.slice(1, -1).trim() : rawName; const variable = Names.scopedVariable(target, vm, lhs, block) || SnapXAstBridge.getOrCreateVariable(target, lhs, vm);"
  );
  swap(data, patchedData);
  swap(
    String.raw`} else if (text.startsWith('设 ') || /^(\[[^\]]+\]|[a-zA-Z0-9_一-龥☁]+)\s*[:=]\s*(.+)$/.test(text)) {`,
    String.raw`} else if (text.startsWith('设 ') || /^(?:(?:舞台|角色)\.(?:[\p{L}\p{N}_]+|"(?:[^"\\]|\\.)*")|(\[[^\]]+\]|[a-zA-Z0-9_一-龥☁]+))\s*[:=]\s*(.+)$/u.test(text)) {`
  );
  swap(
    "const varObj = SnapXAstBridge.getOrCreateVariable(target, vName, vm);",
    "const varObj = Names.scopedVariable(target, vm, vName, block) || SnapXAstBridge.getOrCreateVariable(target, vName, vm);"
  );
    swap("if (SnapXAstBridge.hasList(target, innerName, vm)) {", `const scoped = Names.scopedVariable(target, vm, innerName, block);
            if (scoped) {
                block.opcode = 'data_variable';
                block.fields.VARIABLE = {name:'VARIABLE',id:scoped.id,value:scoped.name,variableType:''};
            } else if (SnapXAstBridge.hasList(target, innerName, vm)) {`);
  swap('let raw = SnapXAstBridge.stripOuterParens(String(expr).trim());',String.raw`let raw = SnapXAstBridge.stripOuterParens(String(expr).trim());
        if (/^\[(?:(?:舞台|角色)\.(?:[\p{L}\p{N}_]+|"(?:[^"\\]|\\.)*")|"(?:[^"\\]|\\.)*")\]$/u.test(raw) || Names.scopedRefPattern.test(raw)) {
            const inner = raw.startsWith('[') ? raw.slice(1,-1) : raw;
            const id = generateId();
            const reporter = {id,opcode:'data_variable',fields:{},inputs:{},next:null,parent:parentBlock.id,shadow:false,topLevel:false};
            const variable = Names.scopedVariable(target, vm, inner, reporter) || SnapXAstBridge.getOrCreateVariable(target, Names.decode(inner), vm);
            reporter.fields.VARIABLE = {name:'VARIABLE',value:variable.name,id:variable.id,variableType:''};
            target.blocks._blocks[id] = reporter;
            parentBlock.inputs[inputName] = {name:inputName,block:id,shadow:null};
            return;
        }`);
  const replaceChecked = (before, after, count) => {
    if (text.split(before).length !== count + 1) throw Error('Review desktop adapter (' + count + '): ' + before);
    text = text.replaceAll(before, () => after);
  };
  // Seven stack blocks and five reporters print LIST fields. Keep the owner ID
  // in the spelling whenever both owners have a list with this name.
  for (const [owner, count] of [['block',7],['targetBlock',5]]) {
    const field = "SnapXAstBridge.getFieldValue(" + owner + ", 'LIST', '列表')";
    replaceChecked('const listName = ' + field + ';',
      'const listName = Names.variableToken(blocks, ' + owner + ', ' + field + ", false, 'list');", count);
  }
  replaceChecked('JSON.stringify(listName)', 'listName', 12);
  // Bind before getOrCreateList can turn a qualified name into a new local.
  const lookup = 'const listObj = SnapXAstBridge.getOrCreateList(target, listName, vm';
  const listField = "{ name: 'LIST', id: listObj.id, value: listObj.name, variableType: 'list' }";
  replaceChecked(lookup + ');\n            block.fields.LIST = ' + listField + ';',
    'block.fields.LIST = Names.listField(SnapXAstBridge, target, vm, text, listName);', 8);
  const reporters = /const listObj = SnapXAstBridge\.getOrCreateList\(target, listName, vm(, parentBlock\.detached)?\);([\s\S]*?fields: \{ LIST: )/g;
  const entries = [...text.matchAll(reporters)];
  if (entries.length < 6) throw Error('Review desktop list reporters: ' + entries.length);
  for (const [match, detached, body] of entries) {
    swap(match + listField, 'const field = Names.listField(SnapXAstBridge, target, vm, raw, listName' + (detached || '') + ');' + body + 'field');
  }
  // Each frozen menu conversion must be accounted for exactly once.
  for (const row of [
    "if (targetName === '鼠标' || targetName === '鼠标指针') targetName = '_mouse_';",
    "if (targetName === '随机' || targetName === '随机位置') targetName = '_random_';",
  ]) swap(row, '');
  swap("const targetName = resolvedClone.recognized ? resolvedClone.native : SnapXAstBridge.extractStringArg(text, 0, '_myself_');",
    "const targetName = text.startsWith('克隆自己') ? '_myself_' : (resolvedClone.recognized ? resolvedClone.native : SnapXAstBridge.extractStringArg(text, 0, '_myself_'));");
  swap("obj = resolvedTouch.recognized ? resolvedTouch.native : SnapXAstBridge.extractStringArg(raw, 0, '_mouse_');",
    "obj = resolvedTouch.dotSyntax ? resolvedTouch.native : (resolvedTouch.recognized && ['_mouse_','_edge_'].includes(rawTouch.trim().replace(/^[\"']|[\"']$/g,'')) ? resolvedTouch.native : SnapXAstBridge.extractStringArg(raw, 0, '_mouse_'));");
  for (const [key, value, kind, count] of [
    ['TO','targetName','motion',3], ['TOWARDS','targetName','motion',1], ['CLONE_OPTION','targetName','clone',1],
    ['TOUCHINGOBJECTMENU','obj','touch',1], ['DISTANCETOMENU','obj','distance',1],
  ]) {
    const field = key + ": { name: '" + key + "', value: " + value + ' }';
    replaceChecked(field, field.replace('value: ' + value, "value: Names.menuValue(vm, " + value + ", '" + kind + "')"), count);
  }
  swap("const formattedArgs = argNames.join(', ');", "const formattedArgs = argNames.map(Names.identifier).join(', ');");
  swap('const args = SnapXAstBridge.splitArgs(argsStr);','const args = SnapXAstBridge.splitArgs(argsStr).map(Names.decode);');
  swap('if (!targetBlock.topLevel && ((declared', `if (Names.identifier(name) === name && !/^(?:true|false|真|假)$/i.test(name) && !Number.isFinite(Number(name)) && !targetBlock.topLevel && ((declared`);
  for (const prefix of ['const cleanProcName =','const funcName = SnapXAstBridge.normalizeProcBaseName(proccode);'])
    line(prefix,s=>s.replace('SnapXAstBridge.normalizeProcBaseName(proccode)','Names.procName(SnapXAstBridge,blocks,proccode)'));
  const match = 'if ((cleanBName === funcName || cleanBName === SnapXAstBridge.normalizeProcBaseName(funcName) || bProccode === funcName) && bArgNames.length === args.length) {';
  if (text.split(match).length !== 3) throw Error('Review procedure lookup');
  text = text.replaceAll(match, 'if ((parsedProc.explicitProccode ? bProccode === parsedProc.explicitProccode : cleanBName === funcName || cleanBName === SnapXAstBridge.normalizeProcBaseName(funcName) || bProccode === funcName) && bArgNames.length === args.length) {');
  swap("if (clean.includes('[不刷新屏幕]') || clean.includes('[warp]')) {",String.raw`if (/\[(不刷新屏幕|warp)\]$/.test(clean)) {`);
  swap(String.raw`clean.replace(/\[(不刷新屏幕|warp)\]/g, '')`,String.raw`clean.replace(/\[(不刷新屏幕|warp)\]$/, '')`);
  line('clean = clean.replace(/\\[(?:proccode',()=>"            clean = clean.replace(proccodeMatch[0], '').trim();");
  const note = "lines.map(l => (l.startsWith('//') || l.startsWith('/*')) ? l : `// ${l}`)";
  if (!text.includes(note)) throw Error('Review native comments');
  text=text.replaceAll(note,'lines.map(Names.nativeNote)');
  swap(String.raw`map(line => line.replace(/^\/\/ ?/, ''))`, `map(Names.decodeNote)`);
  // Align reference aliases & built-in command synonyms so desktop code never falls through to missing procs.
  swap("else if (text.startsWith('全部擦除(') || text.startsWith('全部擦除')) {",
       String.raw`else if (/^(?:全部擦除|清空画笔|清空)(?:\s*\(\s*\))?$/.test(text)) {`);
  swap("} else if (text.startsWith('设置大小(')) {",
       "} else if (text.startsWith('设置大小(') || text.startsWith('将大小设为(')) {");
  swap("} else if (text.startsWith('播放声音等待播完(') || text.startsWith('播放声音直到结束(')) {",
       "} else if (text.startsWith('播放声音等待播完(') || text.startsWith('播放声音直到结束(') || text.startsWith('播放声音并等待(')) {");
  swap("} else if (text.startsWith('加入列表(') || text.startsWith('列表添加(') || text.startsWith('加入列表 ') || text.startsWith('列表添加 ')) {",
       "} else if (text.startsWith('加入列表(') || text.startsWith('列表添加(') || text.startsWith('添加到列表(') || text.startsWith('加入列表 ') || text.startsWith('列表添加 ')) {");
    swap("if (dslCode.includes('落笔') || dslCode.includes('全部擦除')",
       "if (dslCode.includes('落笔') || dslCode.includes('全部擦除') || dslCode.includes('清空画笔') || dslCode.includes('清空(')");
  return "import * as Names from './native-names.js';\n"+text;
};

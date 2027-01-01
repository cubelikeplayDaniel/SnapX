import test from 'node:test';
import assert from 'node:assert/strict';
import VM from 'scratch-vm';
import {flagStacks, mergeSnapX, projectBlocks, renameHeaders} from '../src/lib/snapx/snapx-sync.js';

test('同事件积木重排时草稿跟随 ID，即使两个积木的文本完全相同', () => {
    const target = {};
    const stacks = (...ids) => new Map([['stage',{target,chains:new Map([['h',{header:'当 绿旗被点击 {',ids:['h',...ids]}]])}]]);
    const code = (a,b) => `舞台 {\n当 绿旗被点击 {\n等待(${a})\n等待(${b})\n}\n}`;
    const merge = (a,b) => mergeSnapX(code(a,b),code(9,b),code(b,a),stacks('a','b'),stacks('b','a'));
    assert.equal(merge(1,1),code(1,9));
    assert.equal(merge(1,2),code(2,9));
    assert.throws(()=>mergeSnapX(code(1,2),code(9,2),code(2,8),stacks('a','b'),stacks('b','a')),/同步冲突/);
});

test('两个相同绿旗脚本按 ID 定位删除，不能把已删除项的编辑转到幸存项', () => {
    const blocks = {};
    const vm = {runtime:{targets:[{isStage:true, blocks:{_blocks:blocks}}]}};
    for (const id of ['b','a']) {
        blocks[id] = {id, opcode:'event_whenflagclicked', next:id+'1'};
        blocks[id+'1'] = {id:id+'1', parent:id, inputs:{}, next:id+'2'};
        blocks[id+'2'] = {id:id+'2', parent:id+'1', inputs:{}};
    }
    const before = flagStacks(vm);
    delete blocks.b2;
    blocks.b1.next = null;
    const after = flagStacks(vm);
    const code = tail => `舞台 {\n当 绿旗被点击 {\n改变x(7)\n改变x(7)\n}\n当 绿旗被点击 {\n${tail}\n}\n}`;
    const base = code('改变x(7)\n改变x(7)');
    const remote = code('改变x(7)');
    assert.equal(mergeSnapX(base, code('改变x(9)\n改变x(7)'), remote, before, after), code('改变x(9)'));
    assert.throws(() => mergeSnapX(base, code('改变x(7)\n改变x(9)'), remote, before, after));
});

test('删除或移走连续重复的积木时，不把另一侧的修改误套到幸存项', () => {
    const step = '改变x(7)\n';
    const changed = '改变x(9)\n';
    const tail = '改变y(8)\n';
    const base = step + step + tail;
    for (const remote of [step + tail, step + tail + step]) {
        for (const draft of [changed + step + tail, step + changed + tail]) {
            assert.throws(() => mergeSnapX(base, draft, remote), /同步冲突/);
            assert.throws(() => mergeSnapX(base, remote, draft), /同步冲突/);
        }
    }
    assert.equal(mergeSnapX(base, base.replace('8','6'), step + tail), step + tail.replace('8','6'));
});

test('同一积木不同参数合并，同参数、删除和命令替换保持冲突', () => {
    const base = '    移到(随机数(1, 5), 2)\n';
    const local = base.replace('随机数(1, 5)', '"a,b"');
    assert.equal(mergeSnapX(base, local, base.replace('2', '4')), local.replace('2', '4'));
    for (const other of ['', base.replace('5','9'), '    滑行(1, 2)\n', '    移到(1, 2, 3)\n']) {
        assert.throws(() => mergeSnapX(base, local, other), /同步冲突/);
    }
});

test('相邻多行调用按参数合并，结构改变和同槽竞争不猜测', () => {
    const base = '移到(11, 52)\n改变y(2)\n说("好")\n';
    const local = base.replace('11','37').replace('(2)','(8)');
    const remote = base.replace('52','37');
    const expected = local.replace('52','37');
    assert.equal(mergeSnapX(base,local,remote),expected);
    assert.equal(mergeSnapX(base,remote,local),expected);
    assert.equal(mergeSnapX(base,local,remote.replace('(2)','(8)').replace('好','到')),expected.replace('好','到'));
    assert.throws(()=>mergeSnapX(base,local,remote.replace('(2)','(9)')),/同步冲突/);
    assert.throws(()=>mergeSnapX(base,'改变y(8)\n移到(37, 52)\n说("好")\n',remote),/同步冲突/);
    assert.throws(()=>mergeSnapX(base,local.replace('改变y(8)','改变x(8)'),remote),/同步冲突/);
});

test('嵌套积木按输入合并，保留空文本，拒绝同槽冲突和嵌套结构替换', () => {
    const base = '    移到(随机数(1, 5), 随机数(6, 9))\n';
    const local = base.replace('1','3').replace('6','""');
    const remote = base.replace('5','4').replace('9','0');
    const expected = '    移到(随机数(3, 4), 随机数("", 0))\n';
    assert.equal(mergeSnapX(base,local,remote),expected);
    assert.equal(mergeSnapX(base,remote,local),expected);
    for (const change of ['随机数(2, 5)','随机数(1, 4, 5)','连接(1, 4)','7']) {
        assert.throws(()=>mergeSnapX(base,local,base.replace('随机数(1, 5)',change)),/同步冲突/);
    }
});

test('撤销删除后角色排到末尾，原有草稿和尾部注释仍留在原位', () => {
    const a = '角色 A {\n    改变变量("分数", 13)\n}';
    const b = '角色 B {\n}';
    const base = a + '\n\n' + b + '\n';
    const restored = b + '\n\n' + a + '\n';
    const source = base.replace('改变变量("分数", 13)', '分数 += 13') + '// 结尾';
    assert.equal(projectBlocks(base, source, restored), source);
    assert.equal(projectBlocks(base, base, restored), base);
});

test('删除有草稿的角色时阻止覆盖，其他角色的多处修改可以合并', () => {
    const a = '角色 A {\n    移动(1)\n}\n';
    const b = '角色 B {\n    移动(2)\n}\n';
    const draft = a.replace('移动(1)', '// 保留\n    移动(3)') + b;
    assert.throws(() => mergeSnapX(a + b, draft, b), /草稿/);
    assert.equal(mergeSnapX(a + b, draft, a), draft.slice(0, -b.length));
    assert.equal(mergeSnapX(a + b, draft, a + b.replace('2', '4')), draft.replace('2', '4'));
});

test('同一角色内多处代码与积木改动可合并，同一行真正冲突才拦截', () => {
    const base = '舞台 {\n}\n角色 A {\n    移动(1)\n    等待(1)\n    说("好")\n}';
    const local = base.replace('移动(1)', '移动(2)').replace('说("好")', '// 我的注释\n    说("好")');
    const remote = base.replace('等待(1)', '等待(3)');
    assert.equal(mergeSnapX(base, local, remote), local.replace('等待(1)', '等待(3)'));
    assert.throws(() => mergeSnapX(base, local, base.replace('移动(1)', '移动(4)')), /同步冲突/);
});

test('复制、修改和删除副本时，原角色注释和简写不被另一角色的相同语句干扰', () => {
    const stage = '舞台 {\n    变量: "步数" = 0\n}\n';
    const a = '角色 A {\n    改变变量("步数", 42)\n}\n';
    const b = a.replace('A', 'B');
    const src = '舞台 {\n}\n角色 A {\n    // 原角色\n    步数 += 42\n}\n';
    const both = stage + a + b;
    assert.equal(projectBlocks(stage + a, src, both), src + b);
    const copy = '角色 B {\n    步数 += 42\n}\n';
    assert.equal(projectBlocks(both, src + copy, both.replace('42', '17')), src.replace('42', '17') + copy);
    assert.equal(projectBlocks(both, src + copy, stage + a + b.replace('42', '9')), src + copy.replace('42', '9'));
    assert.equal(projectBlocks(both, src + copy, stage + a), src);
});

test('角色改名和积木参数回写保留源码注释、复合赋值和隐式声明', () => {
    const src = '角色 A {\n    // 计步\n    步数 += 42\n}';
    const base = '角色 A {\n    变量: "步数" = 0\n    改变变量("步数", 42)\n}';
    const changed = projectBlocks(base, src, base.replace('42', '17'));
    assert.equal(changed, src.replace('42', '17'));
    assert.equal(renameHeaders(changed, new Map([['a', 'A']]), new Map([['a', '新 名']])), changed.replace('A', '"新 名"'));
});
import {sanitizeChineseCodePunctuation as clean} from '../src/lib/snapx/snapx-indent.js';
import {SnapXAstBridge as bridge} from '../src/lib/snapx/snapx-ast-bridge.js';
import {SnapXDiagnostics as lint} from '../src/lib/snapx/snapx-diagnostics.js';
import {formatSnapXCode} from '../src/lib/snapx/snapx-formatter.js';

test('IDE 识别原生脱离形参和空分支，不放行错误参数', () => {
    const report = line => lint.analyze('舞台 {\n    备用 {\n        ' + line + '\n    }\n}');
    for (const line of ['形参("flags")', '布尔形参("ok?")', '如果 (假) {\n            空槽()\n        }']) {
        assert.equal(report(line).error_count, 0, line);
    }
    for (const line of ['空槽(1)', '形参(flags)', '未知指令()']) {
        assert.ok(report(line).error_count > 0, line);
    }
});

test('格式化保留复合赋值，重复格式化仍可编译', async () => {
    const vm = new VM();
    const code = formatSnapXCode('舞台 {\n变量 步数 = 0\n当 绿旗被点击 {\n步数+=1\n}\n}');
    assert.match(code, /步数 \+= 1/);
    assert.equal(formatSnapXCode(code), code);
    assert.equal(lint.analyze(code).error_count, 0);
    await bridge.applyDslToProject(vm, code);
    assert.match(bridge.projectToDsl(vm), /改变变量\("步数", 1\)/);
});

test('改名和脚本同时修改或插入，重载保留草稿，冲突不覆盖', () => {
    const base = '角色 A {\n    移动(1)\n}\n角色 B {\n}';
    const renamed = base.replace('A', '甲').replace('B', '乙');
    const beforeNames = new Map([['a', 'A'], ['b', 'B']]);
    const afterNames = new Map([['a', '甲'], ['b', '乙']]);
    for (const edit of ['移动(2)', '移动(1)\n    等待(2)', '分数 += 42\n        移动(1)']) {
        const draft = base.replace('移动(1)', edit);
        const local = renameHeaders(draft, beforeNames, afterNames);
        assert.equal(mergeSnapX(renameHeaders(base, beforeNames, afterNames), local, renamed), renamed.replace('移动(1)', edit));
        assert.equal(mergeSnapX(base, draft, base), draft);
    }
    assert.throws(() => mergeSnapX(base, base.replace('A', 'C'), renamed), /同步冲突/);
});

test('全角输入保留字符串、转义引号和注释', () => {
    assert.equal(clean('说（“你好，１２（３）”） // １２！\nｘ　＋＝　２'), '说("你好，１２（３）") // １２！\nx += 2');
    assert.equal(clean('说（"a\\"，Ｂ"）'), '说("a\\"，Ｂ")');
});

test('复合赋值生成原生改变变量积木', async () => {
    const vm = new VM();
    const code = '舞台 {\n    变量 分数 = 0\n    当 绿旗被点击 {\n        分数 = 1\n        分数 += 2\n    }\n}';
    assert.equal(lint.analyze(code).error_count, 0);
    assert.ok(lint.analyze(code.replace('+= 2', '+=')).error_count);
    await bridge.applyDslToProject(vm, code);
    assert.match(bridge.projectToDsl(vm), /改变变量\("分数", 2\)/);
});
test('隐式声音声明不阻止引用改名，也不改同名文本', () => {
    const src = '角色 信标 {\n    当 绿旗被点击 {\n        播放声音等待播完("提示")\n        说("提示")\n    }\n}';
    const base = src.replace('    当', '    声音: "提示"\n    当');
    const next = base.replace('声音: "提示"', '声音: "到站提示"').replace('播完("提示")', '播完("到站提示")');
    assert.equal(projectBlocks(base, src, next), src.replace('播完("提示")', '播完("到站提示")'));
});

test('循环内两分支内容相同时，删除只合并到对应分支的幸存项', () => {
    const blocks = {
        h:{id:'h', opcode:'event_whenflagclicked', next:'loop'},
        loop:{id:'loop', parent:'h', opcode:'control_repeat', inputs:{SUBSTACK:{block:'if'}}},
        if:{id:'if', parent:'loop', opcode:'control_if_else', inputs:{SUBSTACK:{block:'a'}, SUBSTACK2:{block:'b'}}}
    };
    const vm = {runtime:{targets:[{isStage:true, blocks:{_blocks:blocks}}]}};
    for (const id of ['a','b']) {
        blocks[id] = {id, parent:'if', inputs:{}, next:id+'2'};
        blocks[id+'2'] = {id:id+'2', parent:id, inputs:{}};
    }
    const pair = '改变x(7)\n改变x(7)';
    const code = body => ['舞台 {','当 绿旗被点击 {','重复执行(2) {','如果 (1 = 2) {',pair,'} 否则 {',body,'}','}','}','}'].join('\n');
    const before = flagStacks(vm);
    delete blocks.b2;
    blocks.b.next = null;
    const after = flagStacks(vm);
    const merge = draft => mergeSnapX(code(pair),code(draft),code('改变x(7)'),before,after);
    assert.equal(merge('改变x(9)\n改变x(7)'),code('改变x(9)'));
    assert.throws(() => merge('改变x(7)\n改变x(9)'));
});
test('循环中交换两个分支的相同积木，参数草稿跟随原 ID，控制结构变化则拦截', () => {
    const blocks = {
        h:{id:'h',opcode:'event_whenflagclicked',next:'loop'},
        loop:{id:'loop',parent:'h',opcode:'control_repeat',inputs:{SUBSTACK:{block:'if'}}},
        if:{id:'if',parent:'loop',opcode:'control_if_else',inputs:{SUBSTACK:{block:'a'},SUBSTACK2:{block:'b'}}},
        a:{id:'a',parent:'if',inputs:{}}, b:{id:'b',parent:'if',inputs:{}}
    };
    const vm = {runtime:{targets:[{isStage:true,blocks:{_blocks:blocks}}]}};
    const code = (a,b) => `舞台 {\n当 绿旗被点击 {\n重复(2) {\n如果 (1 > 2) {\n等待(${a})\n} 否则 {\n等待(${b})\n}\n}\n}\n}`;
    const before = flagStacks(vm);
    blocks.if.inputs = {SUBSTACK:{block:'b'},SUBSTACK2:{block:'a'}};
    const after = flagStacks(vm);
    const merge = draft => mergeSnapX(code(7,7),draft,code(7,7),before,after);
    assert.equal(merge(code(9,7)),code(7,9));
    assert.equal(merge(code(7,9)),code(9,7));
    assert.throws(()=>merge(code(9,7).replace('重复(2)','重复(3)')),/同步冲突/);
});
test('跨事件移动完整循环和条件，保留分支参数，拒绝内部换序', () => {
    const blocks = {
        h:{id:'h',opcode:'event_whenflagclicked',next:'loop'},
        k:{id:'k',opcode:'event_whenkeypressed',fields:{KEY_OPTION:{value:'space'}},next:'pre'},
        pre:{id:'pre',parent:'k',inputs:{}},
        loop:{id:'loop',parent:'h',opcode:'control_repeat',inputs:{SUBSTACK:{block:'if'}}},
        if:{id:'if',parent:'loop',opcode:'control_if_else',inputs:{SUBSTACK:{block:'a'},SUBSTACK2:{block:'b'}}},
        a:{id:'a',parent:'if',inputs:{}},b:{id:'b',parent:'if',inputs:{}}
    };
    const vm = {runtime:{targets:[{isStage:true,blocks:{_blocks:blocks}}]}};
    const body = '重复(2) {\n如果 (1 > 2) {\n等待(7)\n} 否则 {\n等待(7)\n}\n}\n';
    const code = (a,b)=>`舞台 {\n当 绿旗被点击 {\n${a}}\n当 按下键("space") {\n等待(4)\n${b}}\n}`;
    const before = flagStacks(vm);
    blocks.h.next = null;
    blocks.pre.next = 'loop';
    blocks.loop.parent = 'pre';
    const edited = body.replace('等待(7)','等待(11)');
    const merge = ()=>mergeSnapX(code(body,''),code(edited,''),code('',body),before,flagStacks(vm));
    assert.equal(merge(),code('',edited));
    blocks.if.inputs = {SUBSTACK:{block:'b'},SUBSTACK2:{block:'a'}};
    assert.throws(merge,/同步冲突/);
});

test('积木刷新把行尾注释放到上一行时不阻止绿旗', () => {
    const native = '舞台 {\n    改变变量("起点", 3) // 计分\n}';
    const source = '舞台 {\n    起点 += 3 // 计分\n}';
    const refreshed = '舞台 {\n    // 计分\n    改变变量("起点", 3)\n}';
    assert.equal(projectBlocks(native,source,refreshed),source);
    const changed = refreshed.replace(', 3)',', 5)');
    assert.equal(projectBlocks(refreshed,source,changed),source.replace('+= 3','+= 5'));
    assert.equal(projectBlocks(native,source,changed),source.replace('+= 3','+= 5'));
    const other = '\n    // 计分\n    改变变量("起点", 12)';
    const withOther = s=>s.replace('\n}',other+'\n}');
    assert.equal(projectBlocks(withOther(refreshed),withOther(source),withOther(changed)),
        withOther(source.replace('+= 3','+= 5')));
});

test('赋值草稿与原生数值同时变动，注释和嵌套输入分别合并', () => {
    for (const op of ['=','+=']) {
        const base = `    起点${op}  1\r\n`;
        const local = base.replace('1','1 // 计分');
        assert.equal(mergeSnapX(base,local,base.replace('1','3')),local.replace('1','3'));
        assert.throws(()=>mergeSnapX(base,local.replace('1','2'),base.replace('1','3')),/同步冲突/);
        const expr = base.replace('1','随机数(1, 5) // 范围');
        assert.equal(mergeSnapX(expr,expr.replace('1','3'),expr.replace('5','4')),expr.replace('1, 5','3, 4'));
    }
});

test('积木改值后保留赋值简写、运算符间距和注释中的括号', () => {
    for (const [op,kind] of [['+=','改变变量'],['=','设置变量']]) {
        const native = `舞台 {\n    ${kind}("分数", "a//b") // 计分 (1)\n}`;
        const source = `舞台 {\n    分数${op}  "a//b" // 计分 (1)\n}`;
        assert.equal(projectBlocks(native,source,native.replace('"a//b"','0')),source.replace('"a//b"','0'));
        assert.equal(projectBlocks(native,source,native.replace('计分','奖励')),source.replace('计分','奖励'));
    }
});

test('行尾注释与参数独立合并，字符串中的双斜线不截断调用', () => {
    const base = '    移到(随机数(1, 5), 0)\r\n';
    const draft = base.replace('1','3').replace('\r','  // 保留 (下限, 3)\r');
    assert.equal(mergeSnapX(base,draft,base.replace('5','4')),draft.replace('5','4'));
    const text = '说("https://example.org/a) // b") // 原文\n';
    const edit = text.replace('原文','备注 (1, 2)');
    assert.equal(mergeSnapX(text,text.replace('a)','z)'),edit),edit.replace('a)','z)'));
    assert.throws(()=>mergeSnapX(text,edit,text.replace('原文','另一条')),/同步冲突/);
    assert.throws(()=>mergeSnapX(base,draft,base.replace('1','2')),/同步冲突/);
});

test('插入副本时保留草稿中的空行和原语句注释', () => {
    const target = {};
    const header = '当 绿旗被点击 {';
    const stacks = ids=>new Map([['stage',{target,chains:new Map([['h',{header,ids:['h',...ids]}]])}]]);
    const code = (...body)=>['舞台 {',header,...body,'}','}'].join('\n');
    const step = '等待(7)';
    const draft = ['// 第一条','','等待(9)','// 第二条','等待(11)'];
    for (const [ids,expected] of [[['c','a','b'],[step,...draft]],[['a','c','b'],[...draft.slice(0,3),step,...draft.slice(3)]]]) {
        assert.equal(mergeSnapX(code(step,step),code(...draft),code(step,step,step),stacks(['a','b']),stacks(ids)),code(...expected));
    }
});

test('连续相同积木前后插入副本，草稿只修改原 ID', () => {
    const target = {};
    const stacks = ids=>new Map([['stage',{target,chains:new Map([['h',{header:'当 绿旗被点击 {',ids:['h',...ids]}]])}]]);
    const code = ns=>['舞台 {','当 绿旗被点击 {',...ns.map(n=>`等待(${n})`),'}','}'].join('\n');
    for (const ids of [['c','a','b'],['a','c','b'],['a','b','c'],['c','a','d','b']]) {
        const result = mergeSnapX(code([7,7]),code([9,11]),code(ids.map(()=>7)),stacks(['a','b']),stacks(ids));
        assert.equal(result,code(ids.map(id=>({a:9,b:11}[id]??7))));
    }
});

test('重复调用跨事件移动或交换时，草稿跟随 ID 而非行号', () => {
    const target = {};
    const headers = ['当 按下键("space") {','当 收到消息("开始") {'];
    const stacks = (...groups) => new Map([['stage',{target,chains:new Map(groups.map((ids,i)=>
        ['h'+i,{header:headers[i],ids:['h'+i,...ids]}]))}]]);
    const code = (...groups) => ['舞台 {',...groups.flatMap((ns,i)=>[headers[i],...ns.map(n=>`改变x(${n})`),'}']),'}'].join('\n');
    const merge = (after,remote) => mergeSnapX(code([7,7],[7]),code([7,11],[9]),remote,stacks(['a','b'],['c']),after);
    assert.equal(merge(stacks(['a'],['c','b']),code([7],[7,7])),code([7],[9,11]));
    assert.equal(merge(stacks(['a','c'],['b']),code([7,7],[7])),code([7,9],[11]));
    assert.throws(()=>merge(stacks(['a'],['c','b']),code([7],[7,13])),/同步冲突/);
});
test('按键和广播脚本内容相同，只有删除所在事件能按 ID 合并', () => {
    for (const index of [0,1]) {
        const blocks = {
            key:{id:'key',opcode:'event_whenkeypressed',fields:{KEY_OPTION:{value:'space'}}},
            msg:{id:'msg',opcode:'event_whenbroadcastreceived',fields:{BROADCAST_OPTION:{value:'开始'}}}
        };
        const vm = {runtime:{targets:[{isStage:true,blocks:{_blocks:blocks}}]}};
        const ids = ['key','msg'];
        for (const id of ids) {
            blocks[id].next = id+'1';
            blocks[id+'1'] = {id:id+'1',parent:id,next:id+'2',inputs:{}};
            blocks[id+'2'] = {id:id+'2',parent:id+'1',inputs:{}};
        }
        const before = flagStacks(vm);
        const id = ids[index];
        blocks[id+'1'].next = null;
        delete blocks[id+'2'];
        const after = flagStacks(vm);
        const pair = '改变x(7)\n改变x(7)';
        const code = (i, body) => ['舞台 {','当 按下键("space") {',i===0?body:pair,'}',
            '当 收到消息("开始") {',i===1?body:pair,'}','}'].join('\n');
        const merge = (i, body) => mergeSnapX(code(i,pair),code(i,body),code(i,'改变x(7)'),before,after);
        assert.equal(merge(index,'改变x(9)\n改变x(7)'),code(index,'改变x(9)'));
        assert.throws(() => merge(index,'改变x(7)\n改变x(9)'));
        assert.throws(() => merge(1-index,'改变x(9)\n改变x(7)'));
    }
});

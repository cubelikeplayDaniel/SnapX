import test from 'node:test';
import assert from 'node:assert/strict';
import VirtualMachine from 'scratch-vm';
import {readFileSync} from 'node:fs';
import {SnapXAstBridge as bridge} from '../src/lib/snapx/snapx-ast-bridge.js';

test('不等于和含等号的比较：行边界、等值、空白及重编译', async () => {
    const cases = ['(29 % 7) != 1', '(30 % 7) != 1', '"" != 0', '2 >= 2', '1 >= 2', '3 >= 2',
        '2 <= 2', '1 <= 2', '3 <= 2', '(2 != 3) 且 (1 <= 1)'];
    let code = '舞台 {\n    列表: "结果" = []\n    当 绿旗被点击 {\n' + cases.map((expr, i) =>
        `        如果 (${expr}) {\n            加入列表(${i}, "结果")\n        }`).join('\n') + '\n    }\n}';
    for (let pass = 0; pass < 2; pass++) {
        const vm = new VirtualMachine();
        try {
            await bridge.applyDslToProject(vm, code);
            code = bridge.projectToDsl(vm);
            vm.greenFlag();
            vm.runtime._step();
            const list = Object.values(vm.runtime.getTargetForStage().variables).find(v => v.name === '结果');
            assert.deepEqual(list.value.map(Number), [1, 2, 3, 5, 6, 7, 9]);
        } finally {
            vm.quit();
        }
    }
});

test('旧式广播接收积木重编译时保留 calc 原字段，不新增消息', async () => {
    const vm = new VirtualMachine();
    try {
        await vm.loadProject(readFileSync(new URL('../static/calc.sb3', import.meta.url)));
        const stage = vm.runtime.getTargetForStage();
        const messages = () => Object.values(stage.variables).filter(v => v.type === 'broadcast_msg')
            .map(v => [v.name, v.id]).sort();
        const before = messages();
        const sprite = vm.runtime.targets.find(t => t.getName() === 'm');
        const setup = () => Object.values(sprite.blocks._blocks).find(b =>
            b.opcode === 'event_whenbroadcastreceived' && b.fields.BROADCAST_OPTION.value === 'setup');
        const original = {...setup().fields.BROADCAST_OPTION};
        const previous = bridge.projectToDsl(vm);
        const edited = previous.replace('当 收到消息("setup") {', '$&\n        等待(0.12345678)');
        assert.notEqual(edited, previous);
        await bridge.applyDslToProject(vm, edited, {previous});
        const blocks = Object.values(vm.runtime.targets.find(t => t.getName() === 'm').blocks._blocks);
        assert.ok(blocks.some(b => b.fields.NUM?.value === '0.12345678'));
        const hat = blocks.find(b => b.opcode === 'event_whenbroadcastreceived' && b.fields.BROADCAST_OPTION.value === 'setup');
        assert.deepEqual(hat.fields.BROADCAST_OPTION, original);
        assert.deepEqual(messages(), before);
    } finally {
        vm.quit();
    }
});

test('画笔保留文本颜色、选色器、计算式和动态参数', async () => {
    const vm = new VirtualMachine();
    const rebuilt = new VirtualMachine();
    await bridge.applyDslToProject(vm, `舞台 {
}
角色 m {
    变量 "p" = "brightness"
    当 绿旗被点击 {
        设置画笔颜色(文本框("#ffffff"))
        设置画笔颜色("#ffffff")
        设置画笔颜色(10 + 20)
        改变画笔参数([p], 5)
    }
}`);
    await bridge.applyDslToProject(rebuilt, bridge.projectToDsl(vm));
    for (const project of [vm, rebuilt]) {
        const blocks = project.runtime.targets.find(t => t.getName() === 'm').blocks._blocks;
        const colors = Object.values(blocks).filter(b => b.inputs.COLOR).map(b => blocks[b.inputs.COLOR.block]);
        assert.deepEqual(colors.map(b => b.opcode), ['text', 'colour_picker', 'operator_add']);
        assert.equal(colors[0].fields.TEXT.value, '#ffffff');
        const slot = Object.values(blocks).find(b => b.inputs.COLOR_PARAM).inputs.COLOR_PARAM;
        assert.equal(blocks[slot.block].fields.VARIABLE.value, 'p');
        assert.equal(blocks[slot.shadow].opcode, 'pen_menu_colorParam');
        project.quit();
    }
});

test('画笔菜单与同名广播和局部变量在重编译后保持独立', async () => {
    const vm = new VirtualMachine();
    await bridge.applyDslToProject(vm, `舞台 {
}
角色 m {
    变量 "g" = 1
    当 绿旗被点击 {
        设置变量("g", 2)
        设置画笔参数("brightness", [g])
        改变画笔参数("transparency", 75)
    }
}`);
    const stage = vm.runtime.getTargetForStage();
    stage.createVariable('message', 'g', 'broadcast_msg', false);
    const target = vm.runtime.targets.find(t => t.getName() === 'm');
    const local = target.lookupVariableByNameAndType('g', '', true);
    assert.ok(local);
    await bridge.applyDslToProject(vm, bridge.projectToDsl(vm));
    const blocks = Object.values(target.blocks._blocks);
    assert.deepEqual(blocks.filter(b => b.opcode === 'pen_menu_colorParam').map(b => b.fields.colorParam.value),
        ['brightness', 'transparency']);
    assert.equal(stage.lookupVariableByNameAndType('g', ''), null);
    assert.deepEqual(blocks.filter(b => b.fields.VARIABLE).map(b => b.fields.VARIABLE.id), [local.id, local.id]);
});

test('同名列表按原有 ID 恢复，空表不覆盖字库', async () => {
    const vm = new VirtualMachine();
    await bridge.applyDslToProject(vm, '舞台 {\n}\n角色 textengine {\n    变量: "ct" = false\n}');
    const target = vm.runtime.targets.find(t => t.getName() === 'textengine');
    target.createVariable('glyphs', 'font', 'list', false);
    target.createVariable('empty', 'font', 'list', false);
    target.variables.glyphs.value = ['00', '020115021013'];
    const code = bridge.projectToDsl(vm);
    target.variables.glyphs.value = [];
    await bridge.applyDslToProject(vm, code);
    assert.deepEqual(target.variables.glyphs.value, ['00', '020115021013']);
    assert.deepEqual(target.variables.empty.value, []);
    assert.equal(target.lookupVariableByNameAndType('ct', '').value, false);
});

test('Unicode 字符表包含行分隔符和段落分隔符时完整恢复', async () => {
    const vm = new VirtualMachine();
    const items = [']', '\u2028', '\u2029', '001', '末尾'];
    await bridge.applyDslToProject(vm, `舞台 {\n    列表: "_unicode" = ${JSON.stringify(items)}\n}`);
    const table = vm.runtime.getTargetForStage().lookupVariableByNameAndType('_unicode', 'list');
    assert.deepEqual(table.value, items);
});

test('超大列表在编辑器同步时保留，独立导出仍包含数据', async () => {
    const vm = new VirtualMachine();
    await bridge.applyDslToProject(vm, '舞台 {\n    列表: "RAM" = []\n}');
    const ram = vm.runtime.getTargetForStage().lookupVariableByNameAndType('RAM', 'list');
    const data = Array(100001).fill('001');
    ram.value = data;
    const code = bridge.projectToDsl(vm, {compactLists: true});
    assert.ok(!code.includes('"001"'));
    await bridge.applyDslToProject(vm, code);
    assert.equal(ram.value, data);
    assert.ok(bridge.projectToDsl(vm).includes(JSON.stringify(data)));
});

test('独立列表读取保留悬空引用，不给其他角色创建全局列表', async () => {
    const vm = new VirtualMachine();
    await bridge.applyDslToProject(vm, `舞台 {
}
角色 Empty {
    备用 {
        列表项(1, "mem")
    }
}
角色 main {
    列表: "mem" = [37]
    当 绿旗被点击 {
        加入列表(1, "log")
    }
}`);
    const stage = vm.runtime.getTargetForStage();
    const empty = vm.runtime.targets.find(t => t.getName() === 'Empty');
    const item = Object.values(empty.blocks._blocks).find(b => b.opcode === 'data_itemoflist');
    assert.equal(item.fields.LIST.value, 'mem');
    assert.equal(stage.lookupVariableByNameAndType('mem', 'list'), null);
    assert.ok(stage.lookupVariableByNameAndType('log', 'list'));
    assert.deepEqual(vm.runtime.targets.find(t => t.getName() === 'main')
        .lookupVariableByNameAndType('mem', 'list', true).value, [37]);
});

test('克隆后的等待直到允许空格，往返保留条件与后续指令', async () => {
    const vm = new VirtualMachine();
    let source = `舞台 {
    变量: "落点" = 0
}
角色 星币 {
    当 绿旗被点击 {
        克隆自己()
        等待直到 (落点 > 300)
        隐藏()
    }
}`;
    for (let pass = 0; pass < 2; pass++) {
        await bridge.applyDslToProject(vm, source);
        const blocks = vm.runtime.targets.find(t => t.getName() === '星币').blocks._blocks;
        const clone = Object.values(blocks).find(b => b.opcode === 'control_create_clone_of');
        const wait = blocks[clone.next];
        assert.equal(wait.opcode, 'control_wait_until');
        assert.equal(blocks[wait.inputs.CONDITION.block].opcode, 'operator_gt');
        assert.equal(blocks[wait.next].opcode, 'looks_hide');
        source = bridge.projectToDsl(vm);
    }
});

test('空数字、空文本、空格、文本零和数字零往返后仍是不同输入', () => {
    for (const [type, opcode, field, value, expected] of [
        [4, 'math_number', 'NUM', '', '数字("")'],
        [10, 'text', 'TEXT', '', '""'],
        [10, 'text', 'TEXT', ' ', '" "'],
        [10, 'text', 'TEXT', '0', '"0"'],
        [4, 'math_number', 'NUM', '0', '0']
    ]) {
        const read = slot => bridge.getInputValue({inputs: {A: slot}}, 'A', {});
        assert.equal(read([1, [type, value]]), expected);
        assert.equal(read([3, 'missing', [type, value]]), expected);
        assert.equal(read([2, null]), null);
        const target = {blocks: {_blocks: {}}};
        const parent = {id: 'p', inputs: {}};
        bridge.compileExpressionInput(target, parent, 'A', expected);
        const child = target.blocks._blocks[parent.inputs.A.block];
        assert.equal(child.opcode, opcode);
        assert.equal(child.fields[field].value, value);
        assert.equal(bridge.getInputValue(parent, 'A', target.blocks._blocks), expected);
    }
});

test('第一次接入变量保留移动、距离和克隆菜单，显式选择新角色优先', async () => {
    const vm = new VirtualMachine();
    const source = `舞台 {
    变量: "起点" = 0
}
角色 信标 {
    变量: "目标" = "西岸"
    当 绿旗被点击 {
        移到("灯塔")
        起点 = 到("灯塔")
        克隆("灯塔")
        移到(40, 0)
    }
}
角色 灯塔 {
    当 作为克隆体启动 {
        起点 += 1
        删除此克隆体()
    }
}
角色 西岸 {
    当 作为克隆体启动 {
        起点 += 10
        删除此克隆体()
    }
}`;
    await bridge.applyDslToProject(vm, source);
    const choices = () => {
        const all = vm.runtime.targets.find(t=>t.getName()==='信标').blocks._blocks;
        return ['TO','DISTANCETOMENU','CLONE_OPTION'].map(name=>{
            const slot = Object.values(all).find(b=>b.inputs[name]).inputs[name];
            return [slot.block === slot.shadow, all[slot.shadow].fields[name].value];
        });
    };
    await bridge.applyDslToProject(vm, source.replaceAll('("灯塔")','([目标])'));
    assert.deepEqual(choices(),Array(3).fill([false,'灯塔']));
    await bridge.applyDslToProject(vm, source.replaceAll('("灯塔")','("西岸")'));
    assert.deepEqual(choices(),Array(3).fill([true,'西岸']));
});

test('同一事件同时替换多个克隆变量，隐藏菜单留在各自分支和语句', async () => {
    const vm = new VirtualMachine();
    const source = `舞台 {
    变量: "甲" = "灯塔"
    变量: "乙" = "西岸"
    变量: "丙" = "灯塔"
    变量: "丁" = "西岸"
    当 绿旗被点击 {
        如果 (甲 = "灯塔") {
            克隆([甲])
            克隆([乙])
        } 否则 {
            克隆([甲])
        }
    }
}`;
    const slots = () => {
        const all = vm.runtime.getTargetForStage().blocks._blocks;
        const branch = Object.values(all).find(b => b.opcode === 'control_if_else');
        const first = all[branch.inputs.SUBSTACK.block];
        return [first, all[first.next], all[branch.inputs.SUBSTACK2.block]].map(block => {
            const input = block.inputs.CLONE_OPTION;
            return [all[input.block].fields.VARIABLE.value, all[input.shadow].fields.CLONE_OPTION];
        });
    };
    await bridge.applyDslToProject(vm, source);
    slots().forEach(([,field],i) => {field.value = ['北','南','东'][i];});
    await bridge.applyDslToProject(vm, source.replace(/克隆\(\[甲\]\)/g,'克隆([丙])').replace('克隆([乙])','克隆([丁])'));
    assert.deepEqual(slots().map(([v,f]) => [v,f.value]), [['丙','北'],['丁','南'],['丙','东']]);
});

test('替换目标变量保留隐藏菜单，新增指令不抢占相邻菜单', async () => {
    const vm = new VirtualMachine();
    const source = `舞台 {
    变量: "甲" = "灯塔"
    变量: "乙" = "西岸"
    变量: "丙" = "东岸"
    当 绿旗被点击 {
        克隆([甲])
        克隆([乙])
    }
}`;
    const menus = () => {
        const all = vm.runtime.getTargetForStage().blocks._blocks;
        const result = [];
        let id = Object.values(all).find(b => b.opcode === 'event_whenflagclicked').next;
        while (id) {
            const slot = all[id].inputs.CLONE_OPTION;
            result.push([all[slot.block].fields.VARIABLE.value, all[slot.shadow].fields.CLONE_OPTION]);
            id = all[id].next;
        }
        return result;
    };
    await bridge.applyDslToProject(vm, source);
    menus().forEach(([,field],i) => {field.value = i ? '西岸' : '灯塔';});
    const edited = source.replace('克隆([甲])','克隆([丙])');
    await bridge.applyDslToProject(vm, edited);
    assert.deepEqual(menus().map(([v,f])=>[v,f.value]), [['丙','灯塔'],['乙','西岸']]);
    // The first reporter now has the same value as its unchanged neighbour.
    await bridge.applyDslToProject(vm, edited.replace('克隆([丙])','克隆([乙])'));
    assert.deepEqual(menus().map(([v,f])=>[v,f.value]), [['乙','灯塔'],['乙','西岸']]);
    await bridge.applyDslToProject(vm, edited);
    assert.deepEqual(menus().map(([v,f])=>[v,f.value]), [['丙','灯塔'],['乙','西岸']]);
    await bridge.applyDslToProject(vm, edited.replace('克隆([丙])','克隆([甲])\n        克隆([丙])'));
    assert.deepEqual(menus().map(([v,f])=>[v,f.value]), [['甲','_myself_'],['丙','灯塔'],['乙','西岸']]);
});

test('重编译保留各事件下被变量覆盖的克隆菜单，主动选择固定角色时使用新值',async()=>{
    const vm = new VirtualMachine();
    const source = `舞台 {
    变量: "目标" = "灯塔"
    当 绿旗被点击 {
        克隆([目标])
        等待(1)
    }
    当 按下键("space") {
        克隆([目标])
    }
}
角色 东岸 {
}`;
    await bridge.applyDslToProject(vm,source);
    const slots = () => {
        const all = vm.runtime.getTargetForStage().blocks._blocks;
        return ['event_whenflagclicked','event_whenkeypressed'].map(op=>{
            const hat = Object.values(all).find(b=>b.opcode===op);
            const input = all[hat.next].inputs.CLONE_OPTION;
            return [all[input.block].opcode,all[input.shadow].fields.CLONE_OPTION];
        });
    };
    slots().forEach(([,field],i)=>{field.value=i?'西岸':'灯塔';});
    await bridge.applyDslToProject(vm,source.replace('等待(1)','等待(2)'));
    assert.deepEqual(slots().map(([op,f])=>[op,f.value]),[['data_variable','灯塔'],['data_variable','西岸']]);
    await bridge.applyDslToProject(vm,source.replace('克隆([目标])','克隆("东岸")'));
    assert.deepEqual(slots().map(([op,f])=>[op,f.value]),[['control_create_clone_of_menu','东岸'],['data_variable','西岸']]);
});

test('重编译保留独立影子和原有空槽，不覆盖新连接', async () => {
    const vm = new VirtualMachine();
    const source = `舞台 {
    定义 检查(条件?) {
        等待(1)
    }
    当 绿旗被点击 {
        调用 检查(0)
    }
}`;
    await bridge.applyDslToProject(vm, source);
    const target = vm.runtime.getTargetForStage();
    const call = () => Object.values(target.blocks._blocks).find(b => b.opcode === 'procedures_call');
    const [id] = JSON.parse(call().mutation.argumentids);
    target.blocks.createBlock({id: 'loose', opcode: 'argument_reporter_boolean', topLevel: true,
        x: 30, y: 40, shadow: true, parent: null, next: null, inputs: {}, fields: {VALUE: {name: 'VALUE', value: '旧'}}});
    call().inputs[id] = {name: id, block: null, shadow: null};
    call().inputs.old = {name: 'old', block: null, shadow: 'loose'};
    await bridge.applyDslToProject(vm, source.replace('等待(1)', '等待(2)'));
    assert.deepEqual(call().inputs[id], {name: id, block: null, shadow: null});
    assert.equal(call().inputs.old.shadow, 'loose');
    assert.equal(target.blocks._blocks.loose.x, 30);
    assert.ok(target.blocks.getScripts().includes('loose'));
    await bridge.applyDslToProject(vm, source.replace('检查(0)', '检查(真)'));
    assert.equal(target.blocks._blocks[call().inputs[id].block].opcode, 'operator_not');
});

test('相同调用按脚本位置恢复空槽并保留时长输入类型', async () => {
    const vm = new VirtualMachine();
    const source = `舞台 {
    定义 检查(条件?) {
        等待(1)
    }
    当 绿旗被点击 {
        调用 检查(0)
        调用 检查(0)
    }
}`;
    await bridge.applyDslToProject(vm, source);
    const target = vm.runtime.getTargetForStage();
    const inspect = () => {
        const blocks = target.blocks._blocks;
        const find = opcode => Object.values(blocks).find(b => b.opcode === opcode);
        const first = blocks[find('event_whenflagclicked').next];
        return [first, blocks[first.next], blocks[find('control_wait').inputs.DURATION.block]];
    };
    const [a, b, duration] = inspect();
    const [id] = JSON.parse(a.mutation.argumentids);
    b.inputs[id] = {name: id, block: null, shadow: null};
    duration.opcode = 'math_positive_number';
    delete target.blocks._blocks[a.id];
    target.blocks._blocks[a.id] = a;
    await bridge.applyDslToProject(vm, source.replace('等待(1)', '等待(1)\n        等待(2)'));
    const [first, second, after] = inspect();
    assert.equal(first.inputs[id], undefined);
    assert.deepEqual(second.inputs[id], b.inputs[id]);
    assert.equal(after.opcode, 'math_positive_number');
});

test('编辑一个脚本不重建同角色的其他脚本', async () => {
    const vm = new VirtualMachine();
    const source = `舞台 {
    当 绿旗被点击 {
        等待(1)
    }
    当 按下键("a") {
        等待(2)
    }
}`;
    await bridge.applyDslToProject(vm, source);
    const target = vm.runtime.getTargetForStage();
    const [first, other] = target.blocks.getScripts();
    target.blocks._blocks[first].x = 819;
    const changed = bridge.projectToDsl(vm).replace('等待(2)', '等待(3)');
    await bridge.applyDslToProject(vm, changed);
    assert.equal(target.blocks._blocks[first].x, 819);
    assert.ok(!target.blocks._blocks[other]);
    assert.ok(bridge.projectToDsl(vm).includes('等待(3)'));
});

test('资源名含空串、双引号或反斜杠时保持对应位置', async () => {
    const vm = new VirtualMachine();
    await bridge.applyDslToProject(vm, '舞台 {\n}\n角色 test {\n}');
    const target = vm.runtime.targets.find(t => t.getName() === 'test');
    const names = ['', '"', '\\', 'last'];
    target.sprite.costumes_ = names.map(name => ({name, dataFormat: 'svg'}));
    target.sprite.sounds = names.map(name => ({name, dataFormat: 'wav'}));
    const code = bridge.projectToDsl(vm);
    const section = bridge.parseTargetSections(code).find(s => s.name === 'test');
    assert.deepEqual(section.costumes.map(c => c.name), names);
    assert.deepEqual(section.sounds.map(c => c.name), names);
});

test('旧式广播和广播并等待在编辑相邻指令后保留原字段', async () => {
    const vm = new VirtualMachine();
    await bridge.applyDslToProject(vm, '舞台 {\n    当 绿旗被点击 {\n        广播("setup")\n        广播并等待("text")\n    }\n}');
    const stage = vm.runtime.getTargetForStage();
    const messages = () => Object.values(stage.blocks._blocks).filter(b =>
        b.opcode === 'event_broadcast' || b.opcode === 'event_broadcastandwait');
    for (const b of messages()) {
        const menu = stage.blocks._blocks[b.inputs.BROADCAST_INPUT.block];
        b.fields = menu.fields;
        delete stage.blocks._blocks[menu.id];
        b.inputs = {};
    }
    const source = bridge.projectToDsl(vm);
    assert.ok(source.includes('广播("setup")'));
    assert.ok(source.includes('广播并等待("text")'));
    await bridge.applyDslToProject(vm, source.replace('当 绿旗被点击 {', '当 绿旗被点击 {\n        等待(1)'));
    assert.deepEqual(messages().map(b => b.fields.BROADCAST_OPTION.value), ['setup', 'text']);
    await bridge.applyDslToProject(vm, source.replace('setup', 'new'));
    assert.ok(messages()[0].inputs.BROADCAST_INPUT);
    assert.ok(bridge.projectToDsl(vm).includes('广播("new")'));
});

test('编辑脚本时保留独立画布注释的空白和布局', async () => {
    const vm = new VirtualMachine();
    await bridge.applyDslToProject(vm, '舞台 {\n    当 绿旗被点击 {\n        等待(1)\n    }\n}');
    const stage = vm.runtime.getTargetForStage();
    stage.createComment('note', null, '  A\n\n B  ', 10, 30, 160, 80, true);
    const note = stage.comments.note;
    const source = bridge.projectToDsl(vm);
    await bridge.applyDslToProject(vm, source.replace('等待(1)', '等待(2)'));
    assert.equal(stage.comments.note, note);
    assert.equal(Object.keys(stage.comments).length, 1);
});

test('连续脚本间的注释属于后一个脚本，单向挂载和空注释不丢失', async () => {
    const vm = new VirtualMachine();
    await bridge.applyDslToProject(vm, '舞台 {\n    当 绿旗被点击 {\n        等待(1)\n    }\n    定义 计算() {\n        等待(2)\n    }\n}');
    const stage = vm.runtime.getTargetForStage();
    const [hat, def] = stage.blocks.getScripts();
    stage.createComment('fn', def, 'A\nB', 80, 90, 140, 120, false);
    delete stage.blocks._blocks[def].comment;
    stage.createComment('empty', stage.blocks._blocks[hat].next, '', 20, 30, 80, 70, true);
    const source = bridge.projectToDsl(vm);
    await bridge.applyDslToProject(vm, source.replace('等待(1)', '等待(3)'));
    assert.equal(stage.comments.fn.blockId, def);
    assert.deepEqual(Object.values(stage.comments).map(c => c.text).sort(), ['', 'A\nB']);
});

test('按键事件独立重建时只解码一次，兼容方括号按键', async () => {
    const keys = [String.fromCharCode(92), '"', '[x]', ')', 'left arrow'];
    const source = keys.map(key => '    当 按下键(' + JSON.stringify(key) + ') {\n    }').join('\n');
    const first = new VirtualMachine();
    const second = new VirtualMachine();
    await bridge.applyDslToProject(first, '舞台 {\n' + source + '\n    当 按下[空格] {\n    }\n}');
    await bridge.applyDslToProject(second, bridge.projectToDsl(first));
    const blocks = second.runtime.getTargetForStage().blocks;
    assert.deepEqual(blocks.getScripts().map(id => blocks._blocks[id].fields.KEY_OPTION.value), [...keys, 'space']);
});

test('备用脚本脱离函数后仍保留参数类型，不读同名变量', async () => {
    const vm = new VirtualMachine();
    await bridge.applyDslToProject(vm, '舞台 {\n    变量 "value" = 3\n    备用 {\n        等待(形参("value"))\n    }\n    备用 {\n        布尔形参("flag")\n    }\n}');
    const rebuilt = new VirtualMachine();
    await bridge.applyDslToProject(rebuilt, bridge.projectToDsl(vm));
    const blocks = rebuilt.runtime.getTargetForStage().blocks._blocks;
    const wait = Object.values(blocks).find(b => b.opcode === 'control_wait');
    const arg = blocks[wait.inputs.DURATION.block];
    assert.equal(arg.opcode, 'argument_reporter_string_number');
    assert.equal(arg.fields.VALUE.value, 'value');
    assert.ok(Object.values(blocks).some(b => b.topLevel && b.opcode === 'argument_reporter_boolean' && b.fields.VALUE.value === 'flag'));
});

test('删除列表项保留索引，只有清空列表生成独立清空指令', async () => {
    for (const index of ['1', 'last', 'all', '" all "', '"全部"', '"all of"', '数字("")']) {
        const vm = new VirtualMachine();
        const copy = new VirtualMachine();
        await bridge.applyDslToProject(vm, '舞台 {\n    当 绿旗被点击 {\n        删除列表项(' + index + ', "L")\n        清空列表("L")\n    }\n}');
        await bridge.applyDslToProject(copy, bridge.projectToDsl(vm));
        const stage = copy.runtime.getTargetForStage();
        const blocks = stage.blocks._blocks;
        const del = blocks[blocks[stage.blocks.getScripts()[0]].next];
        assert.equal(del.opcode, 'data_deleteoflist');
        assert.equal(blocks[del.next].opcode, 'data_deletealloflist');
        const slot = blocks[del.inputs.INDEX.block];
        assert.equal(Object.values(slot.fields)[0].value, index === '数字("")' ? '' : index.replace(/^"|"$/g, ''));
    }
});

test('独立重建不合并函数名里的连续下划线', async () => {
    const vm = new VirtualMachine();
    const copy = new VirtualMachine();
    const names = ['_op_mul', '__op_mul'];
    const defs = names.map(name => '    定义 ' + name + '() {\n        等待(1)\n    }').join('\n');
    await bridge.applyDslToProject(vm, '舞台 {\n' + defs + '\n    当 绿旗被点击 {\n        调用 _op_mul()\n        调用 __op_mul()\n    }\n}');
    await bridge.applyDslToProject(copy, bridge.projectToDsl(vm));
    const blocks = Object.values(copy.runtime.getTargetForStage().blocks._blocks);
    for (const opcode of ['procedures_prototype', 'procedures_call']) {
        assert.deepEqual(blocks.filter(b => b.opcode === opcode).map(b => b.mutation.proccode).sort(), [...names].sort());
    }
});

test('运行删除列表项时按原始索引执行，不擅自清空列表', async () => {
    for (const [index, expected] of [['1', 'bc'], ['last', 'ab'], ['all', ''], ['" all "', 'abc'],
        ['"全部"', 'abc'], ['"all of"', 'abc'], ['数字("")', 'abc'], ['0', 'abc']]) {
        const vm = new VirtualMachine();
        try {
            await bridge.applyDslToProject(vm, '舞台 {\n    当 绿旗被点击 {\n        删除列表项(' + index + ', "L")\n    }\n}');
            const list = Object.values(vm.runtime.getTargetForStage().variables).find(v => v.type === 'list');
            list.value = ['a', 'b', 'c'];
            vm.greenFlag();
            for (let i = 0; i < 3; i++) vm.runtime._step();
            assert.deepEqual(list.value, [...expected], index);
        } finally {
            vm.quit();
        }
    }
});

test('独立重建保留带括号的造型菜单和数值槽类型', async () => {
    const vm = new VirtualMachine();
    const copy = new VirtualMachine();
    await bridge.applyDslToProject(vm, '舞台 {\n}\n角色 demo {\n    当 绿旗被点击 {\n        换成造型("space (small)")\n        等待(数字(""))\n        删除列表项(last, "L")\n    }\n}');
    await bridge.applyDslToProject(copy, bridge.projectToDsl(vm));
    const blocks = copy.runtime.targets.find(t => t.getName() === 'demo').blocks._blocks;
    const slot = (op, key) => blocks[Object.values(blocks).find(b => b.opcode === op).inputs[key].block];
    const costume = slot('looks_switchcostumeto', 'COSTUME');
    assert.equal(costume.opcode, 'looks_costume');
    assert.equal(costume.fields.COSTUME.value, 'space (small)');
    const duration = slot('control_wait', 'DURATION');
    assert.equal(duration.opcode, 'math_positive_number');
    assert.equal(duration.fields.NUM.value, '');
    assert.equal(slot('data_deleteoflist', 'INDEX').opcode, 'math_integer');
});

test('收到消息保留引号内的括号和方括号', async () => {
    const vm = new VirtualMachine();
    const name = 'pc key (Key) [A]';
    await bridge.applyDslToProject(vm, '舞台 {\n    当 收到消息(' + JSON.stringify(name) + ') {\n        等待(1)\n    }\n}');
    const stage = vm.runtime.getTargetForStage();
    const hat = stage.blocks._blocks[stage.blocks.getScripts()[0]];
    assert.equal(hat.fields.BROADCAST_OPTION.value, name);
    stage.blocks._blocks[stage.blocks._blocks[hat.next].inputs.DURATION.block].opcode = 'math_number';
    await bridge.applyDslToProject(vm, bridge.projectToDsl(vm).replace('等待(1)', '等待(1)\n        等待(2)'));
    const first = stage.blocks._blocks[stage.blocks._blocks[stage.blocks.getScripts()[0]].next];
    assert.equal(stage.blocks._blocks[first.inputs.DURATION.block].opcode, 'math_number');
});

test('保留原生孤立积木及其注释，但不恢复主动删除的脚本与影子', async () => {
    const vm = new VirtualMachine();
    await bridge.applyDslToProject(vm, '舞台 {\n    当 绿旗被点击 {\n        等待(1)\n    }\n}');
    const stage = vm.runtime.getTargetForStage();
    const orphan = {id: 'orphan', opcode: 'control_wait', next: null, parent: null, topLevel: false,
        shadow: false, fields: {}, inputs: {DURATION: {name: 'DURATION', block: 'num', shadow: 'num'}}};
    stage.blocks.createBlock(orphan);
    stage.blocks.createBlock({id: 'num', opcode: 'math_positive_number', parent: 'orphan', topLevel: false,
        next: null, shadow: true, inputs: {}, fields: {NUM: {name: 'NUM', value: ''}}});
    stage.createComment('note', 'orphan', 'keep', 10, 20, 100, 80, false);
    await bridge.applyDslToProject(vm, '舞台 {\n}');
    assert.deepEqual(stage.blocks.getScripts(), []);
    assert.deepEqual(Object.keys(stage.blocks._blocks).sort(), ['num', 'orphan']);
    assert.equal(stage.blocks._blocks.num.fields.NUM.value, '');
    assert.equal(stage.comments.note.blockId, 'orphan');
});

test('独立重建保留调用积木自己的刷新标记，普通调用不附加标记', async () => {
    const vm = new VirtualMachine();
    const copy = new VirtualMachine();
    const flags = ['true', 'false', null, 'null'];
    const calls = flags.map(() => '        调用 step()').join('\n');
    await bridge.applyDslToProject(vm, '舞台 {\n    定义 step() [不刷新屏幕] {\n    }\n    当 绿旗被点击 {\n' + calls + '\n    }\n}');
    const get = machine => Object.values(machine.runtime.getTargetForStage().blocks._blocks)
        .filter(b => b.opcode === 'procedures_call');
    get(vm).forEach((b, i) => { b.mutation.warp = flags[i]; });
    const source = bridge.projectToDsl(vm);
    assert.equal(source.split('[warp: ').length - 1, 3);
    await bridge.applyDslToProject(copy, source);
    assert.deepEqual(get(copy).map(b => b.mutation.warp), flags);
});

test('列表项纯源码重建区分数字框和相同内容的文本框', async () => {
    const vm = new VirtualMachine();
    const copy = new VirtualMachine();
    const values = ['', '0', '0255', '255', ' '];
    const lines = values.flatMap(v => ['数字(' + JSON.stringify(v) + ')', JSON.stringify(v)])
        .map(item => '        加入列表(' + item + ', "L")').join('\n');
    await bridge.applyDslToProject(vm, '舞台 {\n    当 绿旗被点击 {\n' + lines + '\n    }\n}');
    await bridge.applyDslToProject(copy, bridge.projectToDsl(vm));
    const blocks = copy.runtime.getTargetForStage().blocks._blocks;
    const items = Object.values(blocks).filter(b => b.opcode === 'data_addtolist').map(b => blocks[b.inputs.ITEM.block]);
    assert.deepEqual(items.map(b => [b.opcode, Object.values(b.fields)[0].value]),
        values.flatMap(v => [['math_number', v], ['text', v]]));
    assert.equal(bridge.getInputValue({opcode: 'data_addtolist', inputs: {ITEM: [1, [4, '0255']]}}, 'ITEM', {}), '数字("0255")');
});

test('自定义积木的显式空槽与零、空数字和空文本独立往返', async () => {
    const vm = new VirtualMachine();
    const copy = new VirtualMachine();
    await bridge.applyDslToProject(vm, '舞台 {\n    定义 probe(a, b, c, d) {\n    }\n    当 绿旗被点击 {\n        调用 probe(空槽(), 0, 数字(""), "")\n    }\n}');
    const source = bridge.projectToDsl(vm);
    assert.ok(source.includes('调用 probe(空槽(), 0, 数字(""), "")'));
    await bridge.applyDslToProject(copy, source);
    const blocks = copy.runtime.getTargetForStage().blocks._blocks;
    const call = Object.values(blocks).find(b => b.opcode === 'procedures_call');
    const [empty, zero, blank, text] = JSON.parse(call.mutation.argumentids).map(id => call.inputs[id]);
    assert.equal(empty.block, null);
    assert.equal(empty.shadow, null);
    assert.equal(blocks[zero.block].fields.NUM.value, '0');
    assert.equal(blocks[blank.block].fields.NUM.value, '');
    assert.equal(blocks[text.block].fields.TEXT.value, '');
});

test('旧式广播重建后触发接收方，广播并等待在接收方结束后继续', async () => {
    for (const command of ['广播', '广播并等待']) {
        const original = new VirtualMachine();
        const copy = new VirtualMachine();
        try {
            const source = '舞台 {\n    变量 "收到" = 0\n    变量 "快照" = -1\n    当 绿旗被点击 {\n        ' +
                command + '("setup")\n        设置变量("快照", [收到])\n    }\n    当 收到消息("setup") {\n        设置变量("收到", 1)\n    }\n}';
            await bridge.applyDslToProject(original, source);
            const blocks = original.runtime.getTargetForStage().blocks._blocks;
            const sender = Object.values(blocks).find(b => b.inputs.BROADCAST_INPUT);
            const menu = sender.inputs.BROADCAST_INPUT.block;
            sender.fields = blocks[menu].fields;
            delete blocks[menu];
            delete sender.inputs.BROADCAST_INPUT;
            await bridge.applyDslToProject(copy, bridge.projectToDsl(original));
            const value = name => copy.runtime.getTargetForStage().lookupVariableByNameAndType(name, '').value;
            copy.greenFlag();
            for (let step = 0; step < 8; step++) copy.runtime._step();
            assert.equal(Number(value('收到')), 1, command);
            assert.equal(Number(value('快照')), command === '广播' ? 0 : 1, command);
        } finally {
            original.quit();
            copy.quit();
        }
    }
});

test('条件与嵌套分支的显式空槽在重建后保留，新增指令优先', async () => {
    const vm = new VirtualMachine();
    const copy = new VirtualMachine();
    const source = '舞台 {\n    当 绿旗被点击 {\n        如果 (空槽()) {\n            如果 (真) {\n                空槽()\n            }\n        } 否则 {\n            空槽()\n        }\n    }\n}';
    await bridge.applyDslToProject(vm, source);
    await bridge.applyDslToProject(copy, bridge.projectToDsl(vm));
    const stage = copy.runtime.getTargetForStage();
    const outer = () => Object.values(stage.blocks._blocks).find(b => b.opcode === 'control_if_else');
    assert.equal(outer().inputs.CONDITION.block, null);
    assert.equal(outer().inputs.SUBSTACK2.block, null);
    assert.equal(stage.blocks._blocks[outer().inputs.SUBSTACK.block].inputs.SUBSTACK.block, null);
    await bridge.applyDslToProject(copy, source.replace('否则 {', '否则 {\n            等待(1)'));
    assert.equal(stage.blocks._blocks[outer().inputs.SUBSTACK2.block].opcode, 'control_wait');
});

test('原生普通数字框在专用槽里仍保留类型和空白', async () => {
    const vm = new VirtualMachine();
    const copy = new VirtualMachine();
    await bridge.applyDslToProject(vm, '舞台 {\n    当 绿旗被点击 {\n        等待(数字(""))\n        等待(1)\n    }\n}');
    const inputs = machine => {
        const blocks = machine.runtime.getTargetForStage().blocks._blocks;
        return Object.values(blocks).filter(b => b.opcode === 'control_wait').map(b => blocks[b.inputs.DURATION.block]);
    };
    inputs(vm)[0].opcode = 'math_number';
    const source = bridge.projectToDsl(vm);
    assert.ok(source.includes('等待(普通数字(""))'));
    assert.ok(source.includes('等待(1)'));
    await bridge.applyDslToProject(copy, source);
    assert.deepEqual(inputs(copy).map(b => [b.opcode, b.fields.NUM.value]), [['math_number', ''], ['math_positive_number', '1']]);
});

test('与积木缺少任一输入都不应进入真分支', async () => {
    for (const missing of [[], ['OPERAND1'], ['OPERAND2'], ['OPERAND1', 'OPERAND2']]) {
        const vm = new VirtualMachine();
        const copy = new VirtualMachine();
        try {
            await bridge.applyDslToProject(vm, '舞台 {\n    变量 "命中" = 0\n    当 绿旗被点击 {\n        如果 (真 与 真) {\n            设置变量("命中", 1)\n        }\n    }\n}');
            const and = stage => Object.values(stage.blocks._blocks).find(b => b.opcode === 'operator_and');
            const original = vm.runtime.getTargetForStage();
            for (const name of missing) delete and(original).inputs[name];
            await bridge.applyDslToProject(copy, bridge.projectToDsl(vm));
            const stage = copy.runtime.getTargetForStage();
            assert.deepEqual(Object.keys(and(stage).inputs), Object.keys(and(original).inputs));
            copy.greenFlag();
            for (let i = 0; i < 3; i++) copy.runtime._step();
            assert.equal(Number(stage.lookupVariableByNameAndType('命中', '').value), missing.length ? 0 : 1);
        } finally {
            vm.quit();
            copy.quit();
        }
    }
});

test('停止其他脚本后保留当前脚本的下一条指令', async () => {
    const vm = new VirtualMachine();
    await bridge.applyDslToProject(vm, `舞台 {
    当 绿旗被点击 {
        停止("其他脚本")
        设置变量("index", 1)
    }
}`);
    const blocks = vm.runtime.getTargetForStage().blocks._blocks;
    const stop = Object.values(blocks).find(b => b.opcode === 'control_stop');
    assert.equal(stop.mutation.hasnext, 'true');
    assert.equal(blocks[stop.next].opcode, 'data_setvariableto');
});

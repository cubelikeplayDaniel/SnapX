import test from 'node:test';
import assert from 'node:assert';
import VirtualMachine from 'scratch-vm';
import Storage from '@turbowarp/scratch-storage';
import fs from 'node:fs';
import JSZip from '@turbowarp/jszip';
import { SnapXArchive } from '../src/lib/snapx/snapx-archive.js';
import { SnapXDiagnostics } from '../src/lib/snapx/snapx-diagnostics.js';
import { SnapXAstBridge } from '../src/lib/snapx/snapx-ast-bridge.js';

// Supply embedded SVGs so the headless VM never needs to render fallback skins.
const fixture = await JSZip.loadAsync(fs.readFileSync(new URL('../../examples/slipstream/星隙航线.sb3', import.meta.url)));
const scene = JSON.parse(await fixture.file('project.json').async('string'));
const initial = new JSZip();
scene.targets = scene.targets.slice(0, 2);
for (const target of scene.targets) {
    const costume = target.costumes[0];
    costume.name = target.isStage ? '背景1' : '造型1';
    if (!target.isStage) target.name = '角色1';
    Object.assign(target, {costumes: [costume], blocks: {}, variables: {}, lists: {}, comments: {}, broadcasts: {}});
    initial.file(costume.md5ext, await fixture.file(costume.md5ext).async('uint8array'));
}
scene.extensions = [];
initial.file('project.json', JSON.stringify(scene));
const initialBytes = await initial.generateAsync({type: 'uint8array'});

async function createVM() {
    const vm = new VirtualMachine();
    vm.attachStorage(new Storage());
    await vm.loadProject(initialBytes);
    return vm;
}

test('原生 SB3 造型丢失或声音为空时保留原舞台和角色', async t => {
    const vm = await createVM();
    t.after(() => vm.quit());
    const before = [...vm.runtime.targets];
    const zip = await JSZip.loadAsync(initialBytes);
    const file = scene.targets[1].costumes[0].md5ext;
    zip.remove(file);
    await assert.rejects(SnapXArchive.loadSnapXIntoVm(await zip.generateAsync({type:'uint8array'}),vm),
        e => e.message.includes('角色1/造型1') && e.message.includes(file));
    zip.file(file,await initial.file(file).async('uint8array'));
    const copy = JSON.parse(JSON.stringify(scene));
    copy.targets[1].sounds.push({name:'提示',assetId:'empty',dataFormat:'wav'});
    zip.file('project.json',JSON.stringify(copy));
    zip.file('empty.wav',new Uint8Array(0));
    await assert.rejects(SnapXArchive.loadSnapXIntoVm(await zip.generateAsync({type:'uint8array'}),vm),
        /角色1\/提示 素材缺失或为空：empty\.wav/);
    before.forEach((target,i)=>assert.equal(vm.runtime.targets[i],target));
});

test('原生 SB3 无舞台时保留原工程，只有舞台时可正常替换', async t => {
    const vm = await createVM();
    t.after(() => vm.quit());
    const before = [...vm.runtime.targets];
    const zip = await JSZip.loadAsync(initialBytes);
    zip.file('project.json', JSON.stringify({...scene, targets:[]}));
    const bad = await zip.generateAsync({type:'uint8array'});
    await assert.rejects(SnapXArchive.checkSb3(bad.buffer), /project\.json：targets/);
    await assert.rejects(SnapXArchive.loadSnapXIntoVm(bad,vm), /project\.json：targets/);
    assert.equal(vm.runtime.targets.length, before.length);
    before.forEach((target,i) => assert.equal(vm.runtime.targets[i], target));
    zip.file('project.json', JSON.stringify({...scene, targets:[scene.targets[0]]}));
    await SnapXArchive.loadSnapXIntoVm(await zip.generateAsync({type:'uint8array'}),vm);
    assert.equal(vm.runtime.targets.length,1);
    assert.notEqual(vm.runtime.getTargetForStage(),before[0]);
});

test('归档保留孤立积木，源码删除的脚本不复活', async () => {
    const source = await createVM();
    const dest = new VirtualMachine();
    try {
        await SnapXArchive.loadSnapXIntoVm('舞台 {\n    当 绿旗被点击 {\n        等待(7)\n    }\n}', source);
        const blocks = source.runtime.getTargetForStage().blocks;
        blocks.createBlock({id: 'detached', opcode: 'looks_hide', inputs: {}, fields: {},
            parent: 'missing', next: null, topLevel: false, shadow: false});
        const blob = await SnapXArchive.exportSnapX(source, '舞台 {\n}');
        await SnapXArchive.loadSnapXIntoVm(blob, dest);
        const restored = dest.runtime.getTargetForStage().blocks;
        assert.deepEqual(restored.getScripts(), []);
        assert.deepEqual(Object.values(restored._blocks).map(b => [b.opcode, b.topLevel]), [['looks_hide', false]]);
    } finally {
        source.quit();
        dest.quit();
    }
});

test('跨角色移动脚本后保存重开，注释和执行归属不变', async () => {
    const source = await createVM();
    const script = '    当 绿旗被点击 {\n        // 只执行一次\n        验证次数 += 1\n    }\n';
    const project = (a, b) => `舞台 {\n    变量: "验证次数" = 0\n}\n角色 A {\n${a}}\n角色 B {\n${b}}`;
    const previous = project(script, '');
    const moved = project('', script);
    const owners = vm => vm.runtime.targets.flatMap(t => Object.values(t.blocks._blocks)
        .filter(b => b.opcode === 'data_changevariableby').map(() => t.getName()));
    await SnapXArchive.loadSnapXIntoVm(previous, source);
    assert.deepEqual(owners(source), ['A']);
    await SnapXAstBridge.applyDslToProject(source, moved, {previous});
    assert.deepEqual(owners(source), ['B']);
    const blob = await SnapXArchive.exportSnapX(source, moved);
    const dest = new VirtualMachine();
    const restored = await SnapXArchive.loadSnapXIntoVm(blob, dest);
    assert.match(restored.code, /只执行一次/);
    assert.deepEqual(owners(dest), ['B']);
    dest.greenFlag();
    for (let i = 0; i < 5; i++) dest.runtime._step();
    const count = Object.values(dest.runtime.getTargetForStage().variables).find(v => v.name === '验证次数');
    assert.equal(Number(count.value), 1);
    dest.stopAll();
});

test('从代码删除角色后不在积木区或反编译中复活', async () => {
    const vm = new VirtualMachine();
    const before = '舞台 {\n}\n角色 保留 {\n    当 绿旗被点击 {\n        移动(1)\n    }\n}\n角色 删除 {\n    当 绿旗被点击 {\n        移动(2)\n    }\n}';
    const after = '舞台 {\n}\n角色 保留 {\n    当 绿旗被点击 {\n        移动(1)\n    }\n}';
    await SnapXAstBridge.applyDslToProject(vm, before);
    await SnapXAstBridge.applyDslToProject(vm, after);
    assert.deepEqual(vm.runtime.targets.filter(t => !t.isStage).map(t => t.getName()), ['保留', '删除']);
    await SnapXAstBridge.applyDslToProject(vm, after, {previous: before});
    assert.deepEqual(vm.runtime.targets.filter(t => !t.isStage).map(t => t.getName()), ['保留']);
    assert.equal(SnapXAstBridge.projectToDsl(vm).includes('角色 删除'), false);
});

test('压缩显示的列表在保存重开后保留，显式源码覆盖场景值', async () => {
    const vm = await createVM();
    await SnapXArchive.loadSnapXIntoVm('舞台 {\n    列表: "短表" = [1]\n}', vm);
    const stage = vm.runtime.getTargetForStage();
    stage.createVariable('big', '大表', 'list', false);
    const data = Array.from({length: 100001}, (_, i) => i);
    stage.variables.big.value = data;
    const code = SnapXAstBridge.projectToDsl(vm, {compactLists: true}).replace('[1]', '[7]');
    assert.ok(code.includes('保留当前工程数据'));
    const dest = new VirtualMachine();
    const blob = await SnapXArchive.exportSnapX(vm, code);
    await SnapXArchive.loadSnapXIntoVm(blob, dest);
    const vars = Object.values(dest.runtime.getTargetForStage().variables);
    assert.deepStrictEqual(vars.find(v => v.name === '大表').value, data);
    assert.deepStrictEqual(vars.find(v => v.name === '短表').value, [7]);
});

test('折叠列表的提示不挂到后续脚本，保留手写注释', async () => {
    const vm = await createVM();
    const dest = new VirtualMachine();
    try {
        await SnapXArchive.loadSnapXIntoVm('舞台 {\n    当 绿旗被点击 {\n        // 列表说明：保留当前工程数据\n        等待(1)\n    }\n}', vm);
        const stage = vm.runtime.getTargetForStage();
        stage.createVariable('big', '大表', 'list', false);
        stage.variables.big.value = Array(100001).fill(1);
        const code = SnapXAstBridge.projectToDsl(vm, {compactLists: true}).replace('等待(1)', '等待(2)');
        assert.ok(code.includes('共 100001 项'));
        await SnapXArchive.loadSnapXIntoVm(await SnapXArchive.exportSnapX(vm, code), dest);
        const restored = dest.runtime.getTargetForStage();
        assert.deepEqual(Object.values(restored.comments).map(c => c.text), ['列表说明：保留当前工程数据']);
        assert.ok(SnapXAstBridge.projectToDsl(dest, {compactLists: true}).includes('等待(2)'));
    } finally {
        vm.quit();
        dest.quit();
    }
});

test('归档跨分块的 Unicode 补充平面字符可无损往返', async () => {
    const vm = await createVM();
    const code = '舞台 {\n}\n// '.padEnd(65535, 'x') + '𚇁' + 'y'.repeat(65534) + '𪇁';
    await SnapXArchive.loadSnapXIntoVm('舞台 {\n}', vm);
    const blob = await SnapXArchive.exportSnapX(vm, code);
    const restored = await SnapXArchive.loadSnapX(await blob.arrayBuffer());
    assert.equal(restored.code.slice(65535, 65537), '𚇁');
    assert.equal(restored.code.slice(-2), '𪇁');
    assert.equal(restored.code.length, code.length);
});

test('SnapX 统一加载器管线 (SnapXArchive.loadSnapXIntoVm)', async (t) => {
    await t.test('新 VM 恢复角色状态，同时以存档源码而非旧积木为准', async () => {
        const source = await createVM();
        await SnapXArchive.loadSnapXIntoVm(`舞台 {
}
角色 A {
    当 绿旗被点击 {
        移动(10)
    }
}`, source);
        const sprite = source.runtime.targets.find(t => !t.isStage);
        sprite.setVisible(false);
        sprite.setRotationStyle('left-right');
        const code = SnapXAstBridge.projectToDsl(source).replace('移动(10)', '移动(37)');
        assert.ok(code.includes('移动(37)'));
        const blob = await SnapXArchive.exportSnapX(source, code);
        const dest = new VirtualMachine();
        await SnapXArchive.loadSnapXIntoVm(blob, dest);
        const restored = dest.runtime.targets.find(t => t.getName() === 'A');
        assert.equal(restored.visible, false);
        assert.equal(restored.rotationStyle, 'left-right');
        assert.ok(SnapXAstBridge.projectToDsl(dest).includes('移动(37)'));
    });
    await t.test('1. 支持直接加载纯文本 DSL 代码并完整注入 Scratch VM', async () => {
        const vm = new VirtualMachine();
        const dsl = `
舞台 {
    背景: ["星空背景"]
    当 绿旗被点击 {
        设 变量 "测试时钟" = 0
    }
}

角色 战士 {
    x: 0
    y: 0
    大小: 100
    造型: ["站立"]
    当 绿旗被点击 {
        移动(10)
        说("SnapX 加载器测试成功！")
    }
}
`;
        const res = await SnapXArchive.loadSnapXIntoVm(dsl, vm);
        assert.strictEqual(res.success, true);
        assert.strictEqual(typeof res.code, 'string');

        const stage = vm.runtime.getTargetForStage();
        assert.ok(stage, '舞台 Target 应当被正确生成');

        const warrior = vm.runtime.targets.find(tg => !tg.isStage && tg.getName() === '战士');
        assert.ok(warrior, '角色「战士」Target 应当被正确生成');

        // 积木块数量应当大于 0
        const warriorBlocks = Object.keys(warrior.blocks._blocks || {});
        assert.ok(warriorBlocks.length >= 2, '战士应当拥有至少 2 个积木块');
    });

    await t.test('2. 支持将 ArrayBuffer 二进制流透明解包并注入 VM', async () => {
        const vm = new VirtualMachine();
        const dsl = `
舞台 {
    背景: ["背景1"]
}
角色 法师 {
    变量: "编码" = "001100110000"
    变量: "距离" = 15
    列表: "字段" = ["// ID", "// Costume"]
    当 绿旗被点击 {
        移动(15)
    }
}
`;
        const encoder = new TextEncoder();
        const buffer = encoder.encode(dsl).buffer;

        const res = await SnapXArchive.loadSnapXIntoVm(buffer, vm);
        assert.strictEqual(res.success, true);

        const mage = vm.runtime.targets.find(tg => !tg.isStage && tg.getName() === '法师');
        assert.ok(mage, '角色「法师」应当存在');

        assert.equal(SnapXDiagnostics.analyze(dsl).error_count, 0);
        assert.equal(mage.lookupVariableByNameAndType('编码', '').value, '001100110000');
        assert.equal(mage.lookupVariableByNameAndType('距离', '').value, 15);
        assert.deepEqual(mage.lookupVariableByNameAndType('字段', 'list').value, ['// ID', '// Costume']);
        const blocks = Object.values(mage.blocks._blocks || {});
        assert.ok(blocks.some(b => b.opcode === 'motion_movesteps'));
    });

    await t.test('3. 空内容或非法输入应当优雅报错抛出明确异常', async () => {
        const vm = new VirtualMachine();
        await assert.rejects(
            async () => {
                await SnapXArchive.loadSnapXIntoVm("   \n  ", vm);
            },
            /SnapX 文件内容为空/
        );
        const emptyRes = await SnapXArchive.loadSnapXIntoVm(null, vm);
        assert.strictEqual(emptyRes.success, false);
    });
});

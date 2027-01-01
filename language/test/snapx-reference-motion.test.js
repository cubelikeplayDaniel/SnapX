import test from 'node:test';
import assert from 'node:assert/strict';
import VM from 'scratch-vm';
import {SNAPX_COMMANDS} from '../src/lib/snapx/snapx-commands.js';
import {SnapXAstBridge as bridge} from '../src/lib/snapx/snapx-ast-bridge.js';
import {SnapXDiagnostics as lint} from '../src/lib/snapx/snapx-diagnostics.js';
import {flagStacks, projectBlocks, mergeSnapX} from '../src/lib/snapx/snapx-sync.js';

// Match the reference panel's snippet expansion, rather than hand-copying syntax.
const template = id => SNAPX_COMMANDS.find(c => c.id === id).template
    .replace(/\$\{\d+:([^}]+)\}/g, '$1').replace(/\$\d+/g, '');
const source = body => `舞台 {\n}\n角色 "Dango Cat" {\n${body}\n}`;
const step = vm => { for (let i = 0; i < 5; i++) vm.runtime._step(); };

test('参考中的按键与坐标模板编译为原生积木，回写重编译后仍能运行', async () => {
    const vm = new VM();
    try {
        const body = ['motion_setx', 'motion_sety', 'motion_changexby', 'motion_changeyby']
            .map(id => '        ' + template(id)).join('\n');
        const code = source('    ' + template('event_whenkeypressed').replace('    \n', body + '\n'));
        assert.equal(lint.analyze(code).error_count, 0);
        for (let pass = 0; pass < 2; pass++) {
            await bridge.applyDslToProject(vm, pass ? bridge.projectToDsl(vm) : code);
            const target = vm.runtime.targets.find(t => !t.isStage);
            const blocks = Object.values(target.blocks._blocks);
            assert.ok(!blocks.some(b => b.opcode.startsWith('procedures_')));
            assert.deepEqual(blocks.filter(b => b.opcode.startsWith('motion_')).map(b => b.opcode).sort(),
                ['motion_setx', 'motion_sety', 'motion_changexby', 'motion_changeyby'].sort());
            assert.equal(blocks.find(b => b.opcode === 'event_whenkeypressed').fields.KEY_OPTION.value, 'space');
            target.setXY(99, 99);
            vm.greenFlag();
            vm.postIOData('keyboard', {key: ' ', isDown: true}); step(vm);
            vm.postIOData('keyboard', {key: ' ', isDown: false});
            assert.deepEqual([target.x, target.y], [10, 10]);
        }
    } finally { vm.quit(); }
});

test('参考列出的原生键名实际触发对应按键事件', async () => {
    const vm = new VM();
    try {
        const doc = SNAPX_COMMANDS.find(c => c.id === 'event_whenkeypressed').doc;
        for (const [key, input] of [['space', ' '], ['up arrow', 'ArrowUp'], ['down arrow', 'ArrowDown'],
            ['left arrow', 'ArrowLeft'], ['right arrow', 'ArrowRight'], ['any', 'q'], ['a', 'a'], ['0', '0']]) {
            if (key.length > 1) assert.ok(doc.includes('"' + key + '"'));
            await bridge.applyDslToProject(vm, source(`    当 按下键(${JSON.stringify(key)}) {\n        改变x(10)\n    }`));
            const target = vm.runtime.targets.find(t => !t.isStage);
            target.setXY(0, 0);
            vm.greenFlag();
            vm.postIOData('keyboard', {key: input, isDown: true}); step(vm);
            vm.postIOData('keyboard', {key: input, isDown: false});
            assert.equal(target.x, 10, key);
        }
    } finally { vm.quit(); }
});

test('参考插入后积木数字10改25正确投影，同槽竞争仍保留冲突', async () => {
    const vm = new VM();
    try {
        const code = source('    ' + template('event_whenkeypressed')
            .replace('    \n', '        ' + template('motion_changexby') + '\n'));
        await bridge.applyDslToProject(vm, code);
        const baseline = bridge.projectToDsl(vm), before = flagStacks(vm);
        const target = vm.runtime.targets.find(t => !t.isStage);
        const motion = Object.values(target.blocks._blocks).find(b => b.opcode === 'motion_changexby');
        target.blocks.changeBlock({id: motion.inputs.DX.block, element: 'field', name: 'NUM', value: '25'});
        const remote = bridge.projectToDsl(vm), after = flagStacks(vm);
        const projected = projectBlocks(baseline, code, remote);
        const merged = mergeSnapX(code, code, projected, before, after);
        assert.equal(merged, code.replace('改变x(10)', '改变x(25)'));
        assert.equal(lint.analyze(merged).error_count, 0);
        await bridge.applyDslToProject(vm, merged, {previous: code});
        vm.postIOData('keyboard', {key: ' ', isDown: true}); step(vm);
        vm.postIOData('keyboard', {key: ' ', isDown: false});
        assert.equal(target.x, 25);
        assert.throws(() => mergeSnapX(code, code.replace('改变x(10)', '改变x(30)'), projected, before, after), /同步冲突/);
    } finally { vm.quit(); }
});

test('旧参考拼写不新增原生别名，未定义过程回写仍给出诊断', async () => {
    const vm = new VM();
    try {
        const code = source('    当 按下键("space") {\n        将x坐标增加(10)\n    }');
        assert.equal(bridge.directProcedureName('将x坐标增加(10)'), '将x坐标增加');
        await bridge.applyDslToProject(vm, code);
        const text = bridge.projectToDsl(vm);
        assert.match(text, /调用 将x坐标增加\(10\)/);
        assert.ok(lint.analyze(text).diagnostics.some(d => d.code === 'E018_UNDEFINED_PROCEDURE'));
        const target = vm.runtime.targets.find(t => !t.isStage);
        const number = Object.values(target.blocks._blocks).find(b => b.opcode === 'math_number');
        target.blocks.changeBlock({id: number.id, element: 'field', name: 'NUM', value: '25'});
        const remote = bridge.projectToDsl(vm);
        assert.match(remote, /调用 将x坐标增加\(25\)/);
        assert.ok(lint.analyze(remote).diagnostics.some(d => d.code === 'E018_UNDEFINED_PROCEDURE'));
        // Conflicting spellings originate in the invalid reference, not numeric-slot merging.
        assert.throws(() => projectBlocks(text, code, remote), /同步冲突/);
    } finally { vm.quit(); }
});

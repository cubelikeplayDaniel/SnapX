import test from 'node:test';
import assert from 'node:assert/strict';
import VM from 'scratch-vm';
import {SnapXAstBridge as bridge} from '../src/lib/snapx/snapx-ast-bridge.js';
import {SnapXDiagnostics as lint} from '../src/lib/snapx/snapx-diagnostics.js';

const source = [
    '舞台 {', '    常量 终点 = 6', '    常量 步 = -2', '    常量 提示 = "到达"',
    '    列表: "轨迹" = []', '    变量: "i" = 0', '    当 绿旗被点击 {',
    '        循环 i 从 1 到 $终点 步长 2 {', '            加入列表(i, "轨迹")', '        }',
    '        循环 i 从 5 到 1 步长 $步 {', '            加入列表(i, "轨迹")', '        }',
    '        循环 i 从 3 到 1 {', '            加入列表(99, "轨迹")', '        }',
    '        加入列表($提示, "轨迹")', '        加入列表("$提示", "轨迹")', '    }', '}'
].join('\n');

test('局部范围计数器不读取同名全局变量，正逆序和重建一致', async () => {
    let code = [
        '舞台 {', '    变量: "i" = 99', '    列表: "轨迹" = []',
        '    当 绿旗被点击 {', '        局部 i = 0',
        '        循环 i 从 5 到 1 步长 -2 {', '            加入列表(i, "轨迹")', '        }',
        '        循环 i 从 4 到 8 步长 2 {', '            加入列表(i, "轨迹")', '        }',
        '    }', '}'
    ].join('\n');
    for (let round = 0; round < 2; round++) {
        const vm = new VM();
        try {
            await bridge.applyDslToProject(vm, code);
            code = bridge.projectToDsl(vm);
            vm.greenFlag();
            for (let tick = 0; tick < 40; tick++) vm.runtime._step();
            const vars = Object.values(vm.runtime.getTargetForStage().variables);
            assert.deepEqual(vars.find(v => v.name === '轨迹').value.map(Number), [5,3,1,4,6,8]);
            assert.equal(Number(vars.find(v => v.name === 'i').value), 99);
        } finally { vm.quit(); }
    }
});

test('范围步进、逆序、空范围、常量和纯积木重建', async () => {
    const report = lint.analyze(source);
    assert.equal(report.error_count, 0, JSON.stringify(report.diagnostics));
    let text = source;
    for (let i = 0; i < 2; i++) {
        const vm = new VM();
        try {
            await bridge.applyDslToProject(vm, text);
            text = bridge.projectToDsl(vm);
            vm.greenFlag();
            for (let tick = 0; tick < 25; tick++) vm.runtime._step();
            const vars = Object.values(vm.runtime.getTargetForStage().variables);
            assert.deepEqual(vars.find(v => v.name === '轨迹').value.map(String),
                ['1', '3', '5', '5', '3', '1', '到达', '$提示'], text);
        } finally { vm.quit(); }
    }
});

test('范围边界在改写计数器前读取，正逆序均可重建', async () => {
    let code = `舞台 {
    变量: "i" = 3
    列表: "结果" = []
    当 绿旗被点击 {
        循环 i 从 1 到 i {
            加入列表(i, "结果")
        }
        循环 i 从 i + 2 到 i - 1 步长 -1 {
            加入列表(i, "结果")
        }
    }
}`;
    for (let round = 0; round < 2; round++) {
        const vm = new VM();
        try {
            await bridge.applyDslToProject(vm, code);
            code = bridge.projectToDsl(vm);
            vm.greenFlag();
            for (let tick = 0; tick < 40; tick++) vm.runtime._step();
            const result = Object.values(vm.runtime.getTargetForStage().variables).find(v => v.name === '结果');
            assert.deepEqual(result.value.map(Number), [1,2,3,5,4,3,2], code);
        } finally { vm.quit(); }
    }
});

test('删除最后一条常量声明后仍检查引用，保留文本与注释', async () => {
    const code = `舞台 {
    变量: "值" = 0
    当 绿旗被点击 {
        值 = "$上限" // $上限
        值 = $上限
    }
}`;
    assert.ok(lint.analyze(code).diagnostics.some(d => d.code === 'E_RANGE' && d.line === 5));
    await assert.rejects(bridge.applyDslToProject(null,code), e => e.line === 5 && e.message.includes('未声明常量：上限'));
    const literal = code.replace('        值 = $上限\n','');
    assert.equal(lint.analyze(literal).error_count,0);
    const vm = new VM();
    try {
        await bridge.applyDslToProject(vm,literal);
        vm.greenFlag();
        vm.runtime._step();
        assert.equal(Object.values(vm.runtime.getTargetForStage().variables).find(v => v.name === '值').value,'$上限');
    } finally { vm.quit(); }
});

test('原生角色和变量里的美元符保留，列表下标仍可使用常量', async () => {
    const code = [
        '舞台 {', '    变量: "$金额" = 42', '    列表: "价格" = [11,17]',
        '    常量 金额 = 2', '}', '角色 $信标 {', '    当 绿旗被点击 {',
        '        移到([$金额], 价格[$金额])', '    }', '}'
    ].join('\n');
    let text = code;
    for (let i = 0; i < 2; i++) {
        const vm = new VM();
        try {
            assert.equal(lint.analyze(text).error_count, 0, text);
            await bridge.applyDslToProject(vm, text);
            text = bridge.projectToDsl(vm);
            vm.greenFlag();
            vm.runtime._step();
            const sprite = vm.runtime.targets.find(t => t.getName() === '$信标');
            assert.deepEqual([sprite.x, sprite.y], [42,17], text);
        } finally { vm.quit(); }
    }
});

test('拒绝零步长、常量重写和重复声明', async () => {
    for (const bad of ['循环 i 从 1 到 2 步长 0 {', '$步 += 1', '常量 步 = 3']) {
        const code = source.replace('循环 i 从 1 到 $终点 步长 2 {', bad);
        assert.ok(lint.analyze(code).diagnostics.some(d => d.code === 'E_RANGE' && d.line === 8));
        await assert.rejects(bridge.applyDslToProject(null, code), /步长|常量/);
    }
});

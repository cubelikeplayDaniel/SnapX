import test from 'node:test';
import assert from 'node:assert/strict';
import VM from 'scratch-vm';
import {SnapXAstBridge as bridge} from '../src/lib/snapx/snapx-ast-bridge.js';
import {SnapXDiagnostics} from '../src/lib/snapx/snapx-diagnostics.js';

test('列表下标：嵌套读取、算术、空白写入、原生重建', async () => {
    const source = [
        '舞台 {', '    列表: "表" = [4,9,15]', '    列表: "索引" = [2]',
        '    变量: "位置" = 1', '    变量: "结果" = 0', '    当 绿旗被点击 {',
        '        表[位置 + 2] = 表[索引[[位置]]] + 8',
        '        结果 = 表[3] * 2', '        表[1] = ""', '        表[2] = "表[1]"', '    }', '}'
    ].join('\n');
    assert.equal(SnapXDiagnostics.analyze(source).error_count, 0);
    let text = source;
    for (let pass = 0; pass < 2; pass++) {
        const vm = new VM();
        try {
            await bridge.applyDslToProject(vm, text);
            const stage = vm.runtime.getTargetForStage();
            text = bridge.projectToDsl(vm);
            const ops = Object.values(stage.blocks._blocks).map(b => b.opcode);
            assert.equal(ops.filter(op => op === 'data_replaceitemoflist').length, 3, text);
            assert.equal(ops.filter(op => op === 'data_itemoflist').length, 3, text);
            vm.greenFlag();
            for (let step = 0; step < 6; step++) vm.runtime._step();
            const get = name => Object.values(stage.variables).find(v => v.name === name).value;
            assert.equal(Number(get('结果')), 34, text);
            assert.deepEqual(get('表').map(String), ['', '表[1]', '17']);
        } finally {
            vm.quit();
        }
    }
});

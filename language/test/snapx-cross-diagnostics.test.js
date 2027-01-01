import test from 'node:test';
import assert from 'node:assert/strict';
import VM from 'scratch-vm';
import {SnapXAstBridge as bridge} from '../src/lib/snapx/snapx-ast-bridge.js';
import {SnapXDiagnostics as lint} from '../src/lib/snapx/snapx-diagnostics.js';

const source = statement => `舞台 {
    变量: "结果" = 7
    列表: "项目" = [1, 2]
    当 绿旗被点击 {
        ${statement}
    }
}`;

// These codes come from the shared frontend. Checking only error_count could
// pass even when analyze silently skips the frontend and reports a legacy error.
const invalidCases = [
    {
        name: '命令参数中的多层未知调用',
        statement: '说(连接("前缀", 不存在(1)))',
        code: 'E_UNKNOWN_REPORTER', token: '不存在'
    },
    {
        name: '赋值表达式中的嵌套未知调用',
        statement: '结果 = 随机数(1, 不存在(2))',
        code: 'E_UNKNOWN_REPORTER', token: '不存在'
    },
    {
        name: '未声明的条件变量',
        statement: '如果 (未声明) {\n            说("继续")\n        }',
        code: 'E_UNDECLARED_VAR', token: '未声明'
    },
    {
        name: '未声明变量的显式方括号引用',
        statement: '结果 = [未声明]',
        code: 'E_UNDECLARED_VAR', token: '[未声明]'
    },
    {
        name: '未声明列表的成员引用',
        statement: '说(缺失列表.长度)',
        code: 'E_LIST_SCOPE', token: '缺失列表'
    },
    {
        name: '赋值表达式中的非法成员',
        statement: '结果 = 项目.不存在()',
        code: 'E_UNKNOWN_MEMBER', token: '不存在'
    },
    {
        name: '命令参数中的非法成员',
        statement: '说(项目.不存在())',
        code: 'E_UNKNOWN_MEMBER', token: '不存在'
    },
    {
        name: '成员动作参数不足',
        statement: '项目.追加()',
        code: 'E_ARGUMENT_COUNT', token: '追加'
    },
    {
        name: '赋值表达式中的成员参数不足',
        statement: '结果 = 项目.包含()',
        code: 'E_ARGUMENT_COUNT', token: '包含'
    },
    {
        name: '命令参数中的成员参数不足',
        statement: '说(项目.包含())',
        code: 'E_ARGUMENT_COUNT', token: '包含'
    },
    {
        name: '嵌套 reporter 参数不足',
        statement: '说(随机数(1))',
        code: 'E_ARGUMENT_COUNT', token: '随机数'
    }
];

for (const {name, statement, code, token} of invalidCases) {
    test(`Web analyze 执行共享 frontend：${name}`, () => {
        // The browser calls analyze without a VM. A missing VM must not make
        // the catch around frontend validation swallow the entire check.
        const report = lint.analyze(source(statement));
        const matching = report.diagnostics.filter(d => d.code === code);
        assert.equal(matching.length, 1, JSON.stringify(report));
        assert.equal(matching[0].severity, 'error');
        assert.equal(matching[0].line, 5);
        assert.equal(matching[0].can_convert_to_sb3, false);
        assert.ok(matching[0].column > 0);
        assert.ok(matching[0].length > 0);
        assert.ok(matching[0].message.includes(token.replace(/[\[\]]/g, '')), matching[0].message);
        assert.equal(report.valid, false);
        assert.equal(report.can_convert_to_sb3, false);
        assert.ok(report.error_count > 0);
    });

    test(`编译拒绝且 VM unchanged：${name}`, async () => {
        const vm = new VM();
        try {
            const original = source('结果 = 9');
            await bridge.applyDslToProject(vm, original);
            const before = vm.toJSON();
            const targets = [...vm.runtime.targets];
            // Distinct declarations expose partial application before rejection.
            const invalid = source(statement).replace('"结果" = 7', '"结果" = 999')
                .replace('"项目" = [1, 2]', '"项目" = [99]');
            try {
                await assert.rejects(bridge.applyDslToProject(vm, invalid, {previous: original}), error => {
                    assert.equal(error.code, code, error.message);
                    assert.equal(error.line, 5, error.message);
                    assert.ok(error.column > 0, error.message);
                    return true;
                });
            } finally {
                assert.equal(vm.toJSON(), before, '拒绝无效源码前后工程内容应一致');
                assert.equal(vm.runtime.targets.length, targets.length);
                targets.forEach((target, index) => assert.equal(vm.runtime.targets[index], target));
            }
        } finally {
            vm.quit();
        }
    });
}

test('合法 dotted 变量在赋值、命令参数和条件中不误报', async () => {
    const code = `舞台 {
    变量: "key.scratch" = 3
    变量: "key.bbc" = 4
    变量: "结果" = 0
    当 绿旗被点击 {
        结果 = key.scratch + key.bbc
        说(连接(key.scratch, key.bbc))
        如果 (key.scratch > key.bbc) {
            结果 = 1
        }
    }
}`;
    const report = lint.analyze(code);
    assert.equal(report.error_count, 0, JSON.stringify(report.diagnostics));
    assert.equal(report.valid, true);
    const vm = new VM();
    try {
        await bridge.applyDslToProject(vm, code);
        const names = Object.values(vm.runtime.getTargetForStage().variables).map(v => v.name);
        assert.ok(names.includes('key.scratch'));
        assert.ok(names.includes('key.bbc'));
    } finally {
        vm.quit();
    }
});

test('合法 dotted 过程形参独立于全局变量声明，编译后可传值运行', async () => {
    const code = `舞台 {
    变量: "结果" = 0
    列表: "记录" = []
    定义 记录值(key.scratch, key.bbc) {
        结果 = key.scratch + key.bbc
        加入列表(key.scratch, "记录")
        加入列表(key.bbc, "记录")
        如果 (key.scratch < key.bbc) {
            加入列表("已比较", "记录")
        }
    }
    当 绿旗被点击 {
        调用 记录值(11, 13)
    }
}`;
    const report = lint.analyze(code);
    assert.equal(report.error_count, 0, JSON.stringify(report.diagnostics));
    const vm = new VM();
    try {
        await bridge.applyDslToProject(vm, code);
        vm.greenFlag();
        for (let i = 0; i < 20; i++) vm.runtime._step();
        const variables = Object.values(vm.runtime.getTargetForStage().variables);
        assert.equal(Number(variables.find(v => v.name === '结果').value), 24);
        assert.deepEqual(variables.find(v => v.name === '记录').value, [11, 13, '已比较']);
        assert.equal(variables.some(v => ['key.scratch', 'key.bbc'].includes(v.name)), false);
    } finally {
        vm.quit();
    }
});

test('2000年以来的天数() 通过 Web 诊断并编译为可执行原生 reporter', async () => {
    const code = source('结果 = 2000年以来的天数()');
    const report = lint.analyze(code);
    assert.equal(report.error_count, 0, JSON.stringify(report.diagnostics));
    assert.equal(report.valid, true);
    const vm = new VM();
    try {
        await bridge.applyDslToProject(vm, code);
        const stage = vm.runtime.getTargetForStage();
        const reporters = Object.values(stage.blocks._blocks).filter(b => b.opcode === 'sensing_dayssince2000');
        assert.equal(reporters.length, 1);
        const before = vm.runtime.getOpcodeFunction('sensing_dayssince2000')();
        vm.greenFlag();
        for (let i = 0; i < 10; i++) vm.runtime._step();
        const value = stage.lookupVariableByNameAndType('结果', '').value;
        const after = vm.runtime.getOpcodeFunction('sensing_dayssince2000')();
        assert.equal(typeof value, 'number');
        assert.ok(Number.isFinite(value));
        assert.ok(value >= before && value <= after, String(value));
    } finally {
        vm.quit();
    }
});

test('command suffix scan handles large serialized values without rebuilding every character', () => {
    const payload = 'x'.repeat(2_000_000) + '@not_a_command [literal]';
    const code = `舞台 {\n    变量 "payload" = ${JSON.stringify(payload)}\n}`;
    assert.deepEqual(bridge.commandSuffixDiagnostics(code), []);
});

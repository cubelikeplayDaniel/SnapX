import test from 'node:test';
import assert from 'node:assert/strict';
import {SnapXAstBridge} from '../src/lib/snapx/snapx-ast-bridge.js';
import {SnapXArchive} from '../src/lib/snapx/snapx-archive.js';

test('直接调用与显式调用共享角色作用域、参数检查和空槽语义', () => {
    const source = '舞台 {\n    定义 更新(a,b) {\n        等待(0)\n    }\n}\n角色 信标 {\n    当 绿旗被点击 {\n        更新(1,2)\n    }\n}';
    assert.throws(() => SnapXArchive.prepareSource(source, false), e => e.code === 'E018_UNDEFINED_PROCEDURE' && e.line === 8);
    const local = source.slice(0,-1) + '    定义 更新(a,b) {\n        等待(0)\n    }\n}';
    for (const args of ['1','1,2,3']) assert.throws(() => SnapXArchive.prepareSource(local.replace('1,2',args), false),
        e => e.code === 'E019_PROCEDURE_ARITY' && e.column === 9);
    for (const args of ['1,','空槽(),0','1,2']) assert.doesNotThrow(() => SnapXArchive.prepareSource(local.replace('1,2',args),false));
    assert.equal(SnapXAstBridge.directProcedureName('等待(0)'),null);
});

test('显式调用按本角色的签名检查参数，区分缺参和空槽', () => {
    const source = args => `舞台 {
    当 绿旗被点击 {
        调用 更新(${args})
    }
    定义 更新(a, b) {
        等待(0)
    }
}`;
    for (const args of ['', '1', '1,2,3']) {
        assert.throws(() => SnapXArchive.prepareSource(source(args), false),
            e => e.code === 'E019_PROCEDURE_ARITY' && e.line === 3 && e.column === 9);
    }
    for (const args of ['1,', ', 0', '空槽(),0', '"a,b", 随机数(1, 2)', '"",0']) {
        assert.doesNotThrow(() => SnapXArchive.prepareSource(source(args), false));
    }
    assert.deepEqual(SnapXAstBridge.parseProcedureCall('调用 更新(1, )').args, ['1','']);
    assert.doesNotThrow(() => SnapXArchive.prepareSource(source('1'), true));
});

test('显式过程调用按角色查找，支持后置定义、递归和同名隔离', () => {
    const source = [
        '舞台 {', '    定义 更新(n) {', '        等待(0)', '    }', '}',
        '角色 信标 {', '    当 绿旗被点击 {', '        调用 更新(1)', '    }'
    ].join('\n');
    assert.throws(() => SnapXArchive.prepareSource(source + '\n}', false), e =>
        e.code === 'E018_UNDEFINED_PROCEDURE' && e.line === 8 && e.message.includes('更新'));
    const complete = source + '\n    定义 更新(n) {\n        如果 (形参("n") > 1) {\n            调用 更新(0)\n        }\n    }\n}';
    assert.doesNotThrow(() => SnapXArchive.prepareSource(complete, false));
    const named = complete.replaceAll('更新(', '更新 位置(左)(');
    assert.doesNotThrow(() => SnapXArchive.prepareSource(named, false));
    assert.throws(() => SnapXArchive.prepareSource(named.replace('调用 更新 位置(左)', '调用 更新 位置(右)'), false),
        e => e.code === 'E018_UNDEFINED_PROCEDURE' && e.line === 8);
    assert.throws(() => SnapXArchive.prepareSource(source + '\n    /*\n    定义 更新(n) {\n    }\n    */\n}', false),
        e => e.code === 'E018_UNDEFINED_PROCEDURE');
});

test('快照检查事件所属对象，不把未知扩展指令当成作用域错误', () => {
    const invalid = `舞台 {
}
角色 信标 {
}
当 绿旗被点击 {
    移到(99, 21)
}`;
    assert.throws(() => SnapXArchive.prepareSource(invalid, true), error =>
        error.line === 5 && error.code === 'E006_STATEMENT_OUTSIDE_TARGET');
    const extension = `舞台 {
}
角色 信标 {
    当 绿旗被点击 {
        外部积木(1)
    }
}`;
    assert.doesNotThrow(() => SnapXArchive.prepareSource(extension, true));
});

test('快照拒绝损坏的表达式，但允许文本中的括号', () => {
    const script = command => '舞台 {\n}\n角色 信标 {\n    当 绿旗被点击 {\n        ' + command + '\n    }\n}';
    for (const command of ["移到(100, 20","移到(100, 20))","移到([起点, 20)","说(\"未结束)"]) {
        assert.throws(() => SnapXArchive.prepareSource(script(command), true), /源码语法错误/);
    }
    assert.doesNotThrow(() => SnapXArchive.prepareSource(script('说("( [ { ")'), true));
});

test('未闭合的文本脚本不能停止或修改现有工程', async () => {
    let stopped = false;
    const vm = {stopAll: () => { stopped = true; }};
    const source = '舞台 {\n    当 绿旗被点击 {\n        等待(1)\n    }';
    await assert.rejects(SnapXArchive.loadSnapXIntoVm(source,vm), error =>
        error.line === 4 && error.code === 'E003_MISSING_CLOSING_BRACE' &&
        /源码语法错误.*第 4 行.*缺少.*大括号/.test(error.message));
    assert.equal(stopped,false);
});

test('同一 VM 导入和恢复期间拒绝重入，独立 VM 不受影响，恢复后可重试', async () => {
    const stage = {};
    let current = stage;
    let release;
    const gate = new Promise(resolve => { release = resolve; });
    let notify;
    const restoring = new Promise(resolve => { notify = resolve; });
    const vm = {
        runtime: {getTargetForStage: () => current, targets: []},
        saveProjectSb3: async () => '原工程',
        loadProject: async data => {
            assert.equal(data, '原工程');
            notify();
            await gate;
            current = stage;
        }
    };
    const attempt = target => SnapXArchive.withRecovery(target, async () => '成功');
    const first = SnapXArchive.withRecovery(vm, async begin => {
        await begin();
        current = {};
        throw new Error('替换失败');
    });
    try {
        await assert.rejects(attempt(vm), /正在导入/);
        await restoring;
        await assert.rejects(attempt(vm), /正在导入/);
        assert.equal(await attempt({}), '成功');
    } finally {
        release();
        await assert.rejects(first, /替换失败/);
    }
    assert.equal(current, stage);
    assert.equal(await attempt(vm), '成功');
    assert.equal(await attempt(vm), '成功');
});

import test from 'node:test';
import assert from 'node:assert/strict';
import VM from 'scratch-vm';
import {SnapXAstBridge as bridge} from '../src/lib/snapx/snapx-ast-bridge.js';
import {compactLocalScopes} from '../src/lib/snapx/snapx-local-scopes.js';

function counts(vm) {
    const blocks = vm.runtime.targets.flatMap(t => Object.values(t.blocks._blocks));
    return {
        definitions: blocks.filter(b => b.opcode === 'procedures_definition').length,
        arguments: blocks.filter(b => b.opcode.startsWith('argument_reporter_')).length
    };
}

async function execute(code, enabled, check, rebuild = false) {
    const vm = new VM();
    try {
        await bridge.applyDslToProject(vm, code);
        if (rebuild) {
            const native = JSON.parse(vm.toJSON());
            await vm.loadProject(native);
            await bridge.applyDslToProject(vm, bridge.projectToDsl(vm));
        }
        vm.setCompilerOptions({enabled});
        vm.greenFlag();
        for (let i = 0; i < 200 && vm.runtime.threads.length; i++) vm.runtime._step();
        assert.equal(vm.runtime.threads.length, 0);
        await check(vm);
    } finally { vm.quit(); }
}

const list = (vm, name) => Object.values(vm.runtime.getTargetForStage().variables).find(v => v.name === name).value;

test('九项连续初始化只需一个调用帧，过程签名只保留仍使用的值', async () => {
    const source = `舞台 {
    列表: "结果" = []
    定义 计算(n) {
${Array.from({length: 9}, (_, i) => `        局部 v${i} = ${i}`).join('\n')}
        等待(0)
        加入列表(v8, "结果")
    }
    当 绿旗被点击 {
        调用 计算(99)
    }
}`;
    for (const enabled of [false, true]) await execute(source, enabled, vm => {
        assert.deepEqual(list(vm, '结果').map(Number), [8]);
        assert.deepEqual(counts(vm), {definitions: 2, arguments: 3});
        const signature = Object.values(vm.runtime.getTargetForStage().blocks._blocks).find(b =>
            b.opcode === 'procedures_prototype' && b.mutation.proccode.startsWith('计算'));
        assert.deepEqual(JSON.parse(signature.mutation.argumentnames), ['n']);
    });
});

test('裸名原形参、同名显式变量和文本在等待、递归与原生往返后保留各自含义', async () => {
    const source = `舞台 {
    变量: "n" = 99
    列表: "结果" = []
    定义 下探(n) {
        局部 x = 10
        局部 y = 20
        等待(0)
        如果 (n > 0) {
            调用 下探(n - 1)
        }
        加入列表(n + x + y, "结果")
        加入列表([n], "结果")
        加入列表("n, 形参(\\\"n\\\") { //", "结果")
    }
    当 绿旗被点击 {
        调用 下探(2)
    }
    当 绿旗被点击 {
        调用 下探(0)
    }
}`;
    for (const enabled of [false, true]) for (const rebuild of [false, true]) {
        await execute(source, enabled, vm => {
            const values = list(vm, '结果');
            assert.deepEqual(values.filter((v, i) => i % 3 === 0).map(Number).sort(), [30, 30, 31, 32]);
            assert.deepEqual(values.filter((v, i) => i % 3 === 1).map(Number), [99, 99, 99, 99]);
            assert.deepEqual(values.filter((v, i) => i % 3 === 2), Array(4).fill('n, 形参("n") { //'));
        }, rebuild);
    }
});

test('无用的随机初始化仍求值一次，嵌套函数实参和顺序不会被转发折叠复制', async () => {
    const source = `舞台 {
    列表: "结果" = []
    函数 双(x) = x + x
    当 绿旗被点击 {
        局部 无用 = 随机数(1, 9)
        局部 a = @双(随机数(1, 9))
        局部 b = 随机数(1, 9)
        局部 c = a + b
        等待(0)
        加入列表(a, "结果")
        加入列表(b, "结果")
        加入列表(c, "结果")
    }
}`;
    for (const enabled of [false, true]) {
        const vm = new VM();
        const random = Math.random;
        let calls = 0;
        try {
            await bridge.applyDslToProject(vm, source);
            vm.setCompilerOptions({enabled});
            Math.random = () => [0.01, 0.3, 0.8][calls++];
            vm.greenFlag();
            for (let i = 0; i < 10 && vm.runtime.threads.length; i++) vm.runtime._step();
            assert.equal(calls, 3);
            assert.deepEqual(list(vm, '结果').map(Number), [6, 8, 14]);
        } finally { Math.random = random; vm.quit(); }
    }
});

test('未使用的参数读取不能捕获同名舞台变量，克隆各自保存等待前的局部值', async () => {
    const source = `舞台 {
    变量: "n" = 99
    列表: "结果" = []
}
角色 信标 {
    定义 计算(n) {
        局部 x = 1
        局部 y = 2
        等待(0)
        加入列表([n] + x + y, "结果")
    }
    当 绿旗被点击 {
        克隆("_myself_")
        调用 计算(10)
    }
    当 作为克隆体启动 {
        调用 计算(20)
        删除此克隆体()
    }
}`;
    for (const enabled of [false, true]) await execute(source, enabled, vm => {
        assert.deepEqual(list(vm, '结果').map(Number), [102, 102]);
        assert.equal(vm.runtime.targets.length, 2);
    }, true);
});

test('不完整、额外实参或不透明调用保留生成定义及原签名', () => {
    for (const call of ['调用 __snapx_scope_1(1,)', '调用 __snapx_scope_1(1 // )',
        '调用 __snapx_scope_1(1, 2)', '其他调用(__snapx_scope_1)']) {
        const source = `舞台 {
    当 绿旗被点击 {
        ${call}
    }
    定义 __snapx_scope_1(x) {
    }
}`;
        assert.equal(compactLocalScopes(source, new Set(['__snapx_scope_1'])), source);
    }
});

test('旧的同名辅助过程、字符串和注释不参与本轮裁剪', async () => {
    const source = `舞台 {
    列表: "结果" = []
    定义 __snapx_scope_1(n) {
        加入列表(n, "结果")
    }
    当 绿旗被点击 {
        局部 a = 1
        局部 b = 2
        调用 __snapx_scope_1(a + b) // __snapx_scope_2
    }
}`;
    for (const enabled of [false, true]) await execute(source, enabled, vm => {
        assert.deepEqual(list(vm, '结果').map(Number), [3]);
        const original = Object.values(vm.runtime.getTargetForStage().blocks._blocks).find(b =>
            b.opcode === 'procedures_prototype' && b.mutation.proccode === '__snapx_scope_1 %s');
        assert.deepEqual(JSON.parse(original.mutation.argumentnames), ['n']);
    });
});

test('零参数入口回填保留等待和递归，原过程参数或warp不同时不回填', async () => {
    const source = `舞台 {
    变量: "n" = 2
    列表: "结果" = []
    定义 下探() {
        局部 未使用 = 0
        等待(0)
        加入列表([n], "结果")
        如果 ([n] > 0) {
            改变变量("n", -1)
            调用 下探()
        }
    }
    当 绿旗被点击 {
        调用 下探()
    }
}`;
    for (const enabled of [false, true]) await execute(source, enabled, vm => {
        assert.deepEqual(list(vm, '结果').map(Number), [2, 1, 0]);
        assert.equal(counts(vm).definitions, 1);
    }, true);
    for (const header of ['定义 原过程(n)', '定义 原过程() [不刷新屏幕]']) {
        const text = `舞台 {
    ${header} {
        调用 __snapx_scope_1()
    }
    定义 __snapx_scope_1() {
        等待(0)
    }
}`;
        assert.equal(compactLocalScopes(text, new Set(['__snapx_scope_1'])), text);
    }
});

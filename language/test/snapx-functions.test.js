import test from 'node:test';
import assert from 'node:assert/strict';
import VM from 'scratch-vm';
import {SnapXAstBridge as bridge} from '../src/lib/snapx/snapx-ast-bridge.js';
import {SnapXDiagnostics as lint} from '../src/lib/snapx/snapx-diagnostics.js';

const code = `舞台 {
    列表: "结果" = []
    函数 双(x) = x + x
    函数 标签(x) = 连接("值,", @双(x))
    定义 计算(n) {
        局部 值 = @标签(@双(形参("n")))
        等待(0)
        加入列表(值, "结果")
        加入列表(@双(随机数(1, 9)), "结果")
    }
    当 绿旗被点击 {
        调用 计算(2)
    }
    当 绿旗被点击 {
        调用 计算(7)
    }
}`;

test('表达式函数：并发嵌套、文本返回、实参只求值一次', async () => {
    const report = lint.analyze(code);
    assert.equal(report.error_count,0,JSON.stringify(report.diagnostics));
    const vm = new VM();
    try {
        await bridge.applyDslToProject(vm,code);
        const stage = vm.runtime.getTargetForStage();
        assert.equal(Object.values(stage.blocks._blocks).filter(b=>b.opcode==='operator_random').length,1);
        vm.greenFlag();
        for (let i=0;i<20;i++) vm.runtime._step();
        const results = Object.values(stage.variables).find(v=>v.name==='结果').value;
        assert.equal(results.length,4);
        assert.ok(results.includes('值,8') && results.includes('值,28'),JSON.stringify(results));
    } finally { vm.quit(); }
});

test('绿旗和消息事件可直接调用函数，等待后仍保留各自的局部值', async () => {
    const source = `舞台 {
    变量: "得分" = 0
    列表: "记录" = []
    函数 加倍(x) = x + x
    当 绿旗被点击 {
        得分 = @加倍(5)
        局部 分 = @加倍(得分)
        广播并等待("统计")
        加入列表(分, "记录")
    }
    当 收到消息("统计") {
        局部 分 = @加倍(7)
        等待(0)
        加入列表(分, "记录")
    }
}`;
    const report = lint.analyze(source);
    assert.equal(report.error_count, 0, JSON.stringify(report.diagnostics));
    for (const enabled of [false, true]) {
        const vm = new VM();
        try {
            await bridge.applyDslToProject(vm, source);
            vm.setCompilerOptions({enabled});
            vm.greenFlag();
            for (let i=0; i<30; i++) vm.runtime._step();
            const vars = Object.values(vm.runtime.getTargetForStage().variables);
            assert.deepEqual(vars.find(v=>v.name==='记录').value.map(Number),[14,20]);
            assert.equal(Number(vars.find(v=>v.name==='得分').value),10);
            assert.equal(vars.some(v=>v.name==='分'),false);
        } finally { vm.quit(); }
    }
});

test('函数在分支和循环内使用当前值，重复直到每轮重算', async () => {
    const text = [
        '舞台 {', '    列表: "记录" = []', '    函数 双(x) = x + x',
        '    当 绿旗被点击 {', '        局部 i = 0',
        '        重复直到 (@双(i) > 5) {', '            i += 1',
        '            如果 (@双(i) = 4) {', '                加入列表(@双(@双(i)), "记录")',
        '            } 否则 {', '                加入列表(@双(i), "记录")', '            }',
        '        }', '        如果 (i = 3) {', '            加入列表(@双(i + 1), "记录")',
        '        }', '    }', '}'
    ].join('\n');
    const report = lint.analyze(text);
    assert.equal(report.error_count, 0, JSON.stringify(report.diagnostics));
    for (const enabled of [false,true]) {
        const vm = new VM();
        try {
            await bridge.applyDslToProject(vm,text);
            vm.setCompilerOptions({enabled});
            vm.greenFlag();
            for (let i=0;i<40 && vm.runtime.threads.length;i++) vm.runtime._step();
            const vars = Object.values(vm.runtime.getTargetForStage().variables);
            assert.deepEqual(vars.find(v=>v.name==='记录').value.map(Number),[2,8,6,8]);
        } finally { vm.quit(); }
    }
});

test('函数局部计算和条件返回保留空文本，拒绝缺失返回值', async () => {
    const text = [
        '舞台 {', '    列表: "记录" = []', '    函数 双(x) = x + x',
        '    函数 计分(x) {', '        局部 基础 = @双(x)',
        '        如果 (基础 > 5) {', '            返回 @双(基础)', '        }',
        '        返回 ""', '    }', '    当 绿旗被点击 {',
        '        加入列表(@计分(1), "记录")', '        加入列表(@计分(4), "记录")', '    }', '}'
    ].join('\n');
    const report = lint.analyze(text);
    assert.equal(report.error_count, 0, JSON.stringify(report.diagnostics));
    assert.ok(lint.analyze(text.replace('返回 ""','')).error_count > 0);
    for (const enabled of [false,true]) {
        const vm = new VM();
        try {
            await bridge.applyDslToProject(vm,text);
            vm.setCompilerOptions({enabled});
            vm.greenFlag();
            for (let i=0;i<40 && vm.runtime.threads.length;i++) vm.runtime._step();
            const vars = Object.values(vm.runtime.getTargetForStage().variables);
            assert.deepEqual(vars.find(v=>v.name==='记录').value.map(String),['','16']);
        } finally { vm.quit(); }
    }
});

test('多层返回与连续提前返回：互斥分支独立计算，保留空文本和零', async () => {
    const source = `舞台 {
    列表: "输出" = []
    函数 双(x) = x + x
    函数 结算(x) {
        如果 (x < 0) {
            返回 ""
        }
        如果 (x = 0) {
            返回 0
        }
        如果 (x > 10) {
            局部 分 = @双(x)
            如果 (分 > 30) {
                返回 30
            }
            返回 分
        } 否则 {
            局部 分 = x + 1
            返回 分
        }
    }
    当 绿旗被点击 {
        局部 i = -1
        重复 (5) {
            加入列表(@结算(i), "输出")
            i += 1
        }
        加入列表(@结算(12), "输出")
        加入列表(@结算(20), "输出")
    }
}`;
    const report = lint.analyze(source);
    assert.equal(report.error_count,0,JSON.stringify(report.diagnostics));
    assert.ok(lint.analyze(source.replace('返回 分','')).error_count > 0);
    for (const enabled of [false,true]) {
        const vm = new VM();
        try {
            await bridge.applyDslToProject(vm,source);
            vm.setCompilerOptions({enabled});
            vm.greenFlag();
            for (let i=0;i<100 && vm.runtime.threads.length;i++) vm.runtime._step();
            const values = Object.values(vm.runtime.getTargetForStage().variables).find(v=>v.name==='输出').value;
            assert.deepEqual(values.map(String),['','0','2','3','4','24','30']);
        } finally { vm.quit(); }
    }
});

import {expandFunctions} from '../src/lib/snapx/snapx-functions.js';

test('未调用函数也定位到定义内行，支持前向引用并报告间接递归路径', () => {
    const source = `舞台 {
    函数 甲(x) {
        局部 n = @乙(x)
        如果 (n > 0) {
            返回 @乙(@乙(n))
        }
        返回 "@不存在()" // @甲()
    }
    函数 乙(x) = x + 1
}`;
    assert.doesNotThrow(()=>expandFunctions(source));
    for (const [from,to,line,message] of [
        ['@乙(n)','@丙(n)',5,/未定义函数：丙/],
        ['@乙(x)','@乙(x,1)',3,/需要 1 个，收到 2 个/],
        ['x + 1','@甲(x)',9,/甲 → 乙 → 甲/],
        ['x + 1','@甲  (x)',9,/甲 → 乙 → 甲/],
        ['@乙(n)','@丙 \t(n)',5,/未定义函数：丙/]
    ]) {
        const invalid = source.replace(from,to);
        assert.throws(()=>expandFunctions(invalid),{line,message});
        assert.ok(lint.analyze(invalid).error_count > 0);
    }
});

test('表达式函数：拒绝递归、未知函数和缺少参数', () => {
    for (const invalid of ['@不存在(1)','@双()','@双(2,3)']) {
        assert.ok(lint.analyze(code.replace('@双(x))',invalid + ')')).error_count > 0);
    }
    assert.ok(lint.analyze(code.replace('x + x','@双(x)')).error_count > 0);
});


// Gemini's cam from variants.py, kept verbatim. The reference is GOI 454–472.
const camera = `    函数 镜头滚动(d, divide, cap) {
        局部 偏移 = d
        局部 绝对偏移 = abs(偏移)
        局部 比例 = 0
        局部 步长 = 0
        如果 ((绝对偏移 > 3)) {
            比例 = ((绝对偏移 + 25) / divide)
            如果 ((比例 > 1)) {
                步长 = 偏移
            } 否则 {
                步长 = (偏移 * 比例)
            }
            如果 ((abs(步长) > cap)) {
                步长 = (cap * (步长 / abs(步长)))
            }
            步长 = (cap * sin(((abs(步长) / cap) * 90)))
            如果 ((偏移 < 0)) {
                步长 = (0 - 步长)
            }
            返回 步长
        } 否则 {
            返回 0
        }
    }`;
const originalCamera = `    定义 t _ Get Scroll(d, divide, cap) [proccode: "t = Get Scroll %s %s %s"] [不刷新屏幕] {
        如果 ((abs(d) > "3")) {
            设置变量("tx", ((abs(d) + 25) / divide))
            如果 (([tx] > "1")) {
                设置变量("t", (d * 1))
            } 否则 {
                设置变量("t", (d * [tx]))
            }
            如果 ((abs([t]) > cap)) {
                设置变量("t", (cap * ([t] / abs([t]))))
            }
            设置变量("t", (cap * sin(((abs([t]) / cap) * 90))))
            如果 ((d < "0")) {
                设置变量("t", (0 - [t]))
            }
        } 否则 {
            设置变量("t", "0")
        }
    }`;

test('Gemini 原样镜头函数与 GOI 原过程在解释器和 JIT 中逐项一致', async () => {
    const cases = [
        [0,1500,40], [3,1500,40], [-3,1500,40],
        [3.001,1500,40], [-3.001,1500,40], [4,1500,40], [-4,1500,40],
        [50,1500,40], [-50,1500,40], [500,1500,40], [-500,1500,40],
        [1475,1500,40], [-1475,1500,40], [2000,1500,40], [-2000,1500,40],
        [100,50,1000], [-100,50,1000], [4,1,40], [-4,1,40]
    ];
    const source = `舞台 {
    列表: "原过程" = []
    列表: "镜头函数" = []
    变量: "t" = 0
    变量: "tx" = 0
${originalCamera}
${camera}
    当 绿旗被点击 {
${cases.map(args => `        调用 t _ Get Scroll(${args.join(', ')})
        加入列表([t], "原过程")
        加入列表(@镜头滚动(${args.join(', ')}), "镜头函数")`).join('\n')}
    }
}`;
    assert.equal(lint.analyze(source).error_count, 0);
    for (const enabled of [false,true]) {
        const vm = new VM();
        try {
            await bridge.applyDslToProject(vm, source);
            vm.setCompilerOptions({enabled});
            vm.greenFlag();
            if (enabled) assert.ok(vm.runtime.threads.length && vm.runtime.threads.every(thread => thread.isCompiled),
                '镜头对照驱动必须实际通过 JIT，不能以解释器回退作为 JIT 验收');
            for (let i=0;i<200 && vm.runtime.threads.length;i++) vm.runtime._step();
            assert.equal(vm.runtime.threads.length, 0);
            const vars = Object.values(vm.runtime.getTargetForStage().variables);
            const read = name => vars.find(v => v.name === name).value.map(Number);
            const expected = read('原过程');
            const actual = read('镜头函数');
            assert.equal(actual.length, cases.length);
            assert.deepEqual(actual, expected, JSON.stringify({enabled,cases}));
            assert.deepEqual(actual.slice(0,3), [0,0,0]);
            assert.deepEqual(actual.slice(9,15), [40,-40,40,-40,40,-40]);
            assert.ok(actual[15] > 100 && actual[15] < 1000);
            assert.equal(actual[16], -actual[15]);
        } finally { vm.quit(); }
    }
});

test('分支汇合、嵌套提前返回、分支局部作用域和并发调用', async () => {
    const source = `舞台 {
    列表: "结果" = []
    变量: "值" = 70
    函数 不捕获() = 值
    函数 汇合(x) {
        局部 值 = x
        如果 (x < 0) {
            局部 分 = 2
            如果 (x < -5) {
                返回 ""
            }
            值 = 0 - 值 + 分
        } 否则 {
            局部 分 = 3
            值 += 分
        }
        值 *= 2
        如果 (值 > 8) {
            如果 (值 > 20) {
                返回 0
            }
        }
        值 += 1
        返回 值
    }
    定义 计算(x) {
        局部 值 = @汇合(形参("x"))
        等待(0)
        加入列表(值, "结果")
        加入列表(@不捕获(), "结果")
    }
    当 绿旗被点击 {
        调用 计算(-6)
    }
    当 绿旗被点击 {
        调用 计算(-2)
    }
    当 绿旗被点击 {
        调用 计算(0)
    }
    当 绿旗被点击 {
        调用 计算(12)
    }
}`;
    assert.equal(lint.analyze(source).error_count, 0);
    for (const enabled of [false,true]) {
        const vm = new VM();
        try {
            await bridge.applyDslToProject(vm, source);
            vm.setCompilerOptions({enabled});
            vm.greenFlag();
            for (let i=0;i<100 && vm.runtime.threads.length;i++) vm.runtime._step();
            const vars = Object.values(vm.runtime.getTargetForStage().variables);
            const actual = vars.find(v => v.name === '结果').value.map(String).sort();
            assert.deepEqual(actual, ['', '9', '7', '0', '70', '70', '70', '70'].sort());
            assert.equal(Number(vars.find(v => v.name === '值').value), 70);
        } finally { vm.quit(); }
    }
});

test('函数实参从左到右各求值一次，未选分支不计算，条件只判定一次', async () => {
    const source = `舞台 {
    列表: "结果" = []
    函数 次序(a, b, unused) {
        局部 值 = 连接(a, b)
        如果 (随机数(1, 10) > 0) {
            值 = 连接(值, a)
        } 否则 {
            值 = 连接(值, 随机数(1, 10))
        }
        返回 连接(值, b)
    }
    当 绿旗被点击 {
        加入列表(@次序(随机数(1, 10), 随机数(1, 10), 随机数(1, 10)), "结果")
    }
}`;
    for (const enabled of [false,true]) {
        const vm = new VM();
        let calls = 0;
        const originalRandom = Math.random;
        try {
            await bridge.applyDslToProject(vm, source);
            vm.setCompilerOptions({enabled});
            // Both VM engines use Math.random. Instrument only execution so
            // compilation and block IDs do not consume the deterministic input.
            Math.random = () => (++calls - 0.5) / 10;
            vm.greenFlag();
            for (let i=0;i<100 && vm.runtime.threads.length;i++) vm.runtime._step();
            Math.random = originalRandom;
            const result = Object.values(vm.runtime.getTargetForStage().variables).find(v => v.name === '结果').value;
            assert.deepEqual(result.map(String), ['1212']);
            assert.equal(calls, 4);
        } finally { Math.random = originalRandom; vm.quit(); }
    }
});

test('非法语句、局部作用域和实际缺返回分别定位到源行，未调用也检查', () => {
    for (const [body,line,message] of [
        ['        移动(1)\n        返回 0',3,/函数不支持此语句/],
        ['        重复(2) {\n        }\n        返回 0',3,/函数不支持此语句/],
        ['        未声明 = 1\n        返回 0',3,/已声明且在作用域内的局部变量/],
        ['        x = 1\n        返回 x',3,/函数形参只读/],
        ['        局部 n = n + 1\n        返回 n',3,/尚未声明或不在作用域内/],
        ['        如果 (x > 0) {\n            局部 n = 1\n        }\n        返回 n',6,/尚未声明或不在作用域内/],
        ['        如果 (x > 0) {\n            局部 n = 1\n        }\n        n = 2\n        返回 0',6,/已声明且在作用域内/],
        ['        如果 (x > 0) {\n            返回 x\n        }',6,/未返回值的执行路径/],
        ['        返回 0\n        局部 n = 1',4,/返回后不能再写语句/]
    ]) {
        const source = `舞台 {\n    函数 测试(x) {\n${body}\n    }\n}`;
        assert.throws(() => expandFunctions(source), {line,message});
        assert.throws(() => bridge.lowerSource(source), {line,message});
        assert.ok(lint.analyze(source).diagnostics.some(d => d.line === line && message.test(d.message)));
    }
});

test('保留全工程函数可见性，角色调用舞台函数', async () => {
    const source = `舞台 {
    列表: "结果" = []
    函数 刻度(x) = x + 1
}
角色 游标 {
    函数 位置(x) = @刻度(x) * 2
    当 绿旗被点击 {
        加入列表(@位置(2), "结果")
    }
}`;
    const vm = new VM();
    try {
        await bridge.applyDslToProject(vm, source);
        vm.greenFlag();
        for (let i=0;i<20 && vm.runtime.threads.length;i++) vm.runtime._step();
        const result = Object.values(vm.runtime.getTargetForStage().variables).find(v => v.name === '结果').value;
        assert.deepEqual(result.map(Number), [6]);
    } finally { vm.quit(); }
});

test('连续分支更新与公共返回只展开一次，生成积木随分支数增长', async () => {
    const build = count => `舞台 {
    列表: "结果" = []
    函数 汇合(x) {
        局部 值 = x
${Array.from({length:count}, () => `        如果 (值 > 0) {
            值 += 1
        } 否则 {
            值 -= 1
        }`).join('\n')}
        返回 值
    }
    当 绿旗被点击 {
        加入列表(@汇合(1), "结果")
    }
}`;
    const sizes = [];
    for (const count of [8,16]) {
        const source = build(count);
        const expanded = expandFunctions(source);
        assert.equal((expanded.match(/如果 \(/g) || []).length, count);
        const vm = new VM();
        try {
            await bridge.applyDslToProject(vm, source);
            const stage = vm.runtime.getTargetForStage();
            sizes.push(Object.keys(stage.blocks._blocks).length);
            vm.greenFlag();
            for (let i=0;i<100 && vm.runtime.threads.length;i++) vm.runtime._step();
            assert.deepEqual(Object.values(stage.variables).find(v => v.name === '结果').value.map(Number), [count+1]);
        } finally { vm.quit(); }
    }
    assert.ok(sizes[1] < sizes[0] * 3, JSON.stringify(sizes));
});

test('函数显式变量、局部下标和内建调用不被同名局部捕获', async () => {
    const source = `舞台 {
    变量: "n" = 40
    列表: "数" = [7, 9]
    列表: "结果" = []
    函数 下标() = 2
    函数 读值(x) {
        局部 n = x
        局部 a = abs(0 - n)
        局部 abs = 2
        局部 i = abs
        返回 [n] + 数[i] + a
    }
    当 绿旗被点击 {
        局部 n = 100
        加入列表(@读值(3), "结果")
        加入列表(数[@下标()], "结果")
        数[@下标()] = @下标()
    }
}`;
    assert.equal(lint.analyze(source).error_count, 0);
    for (const enabled of [false,true]) {
        const vm = new VM();
        try {
            await bridge.applyDslToProject(vm, source);
            vm.setCompilerOptions({enabled});
            vm.greenFlag();
            for (let i=0;i<30 && vm.runtime.threads.length;i++) vm.runtime._step();
            const vars = Object.values(vm.runtime.getTargetForStage().variables);
            assert.deepEqual(vars.find(v => v.name === '结果').value.map(Number), [52,9]);
            assert.deepEqual(vars.find(v => v.name === '数').value.map(Number), [7,2]);
        } finally { vm.quit(); }
    }
});


test('列表下标里的未知函数和递归也在未调用定义中定位', () => {
    for (const [call,message] of [['@未知()',/未定义函数/],['@读()',/不能递归/]]) {
        const source = `舞台 {\n    列表: "数" = [1]\n    函数 读() = 数[${call}]\n}`;
        assert.throws(() => expandFunctions(source), {line:3,message});
    }
});

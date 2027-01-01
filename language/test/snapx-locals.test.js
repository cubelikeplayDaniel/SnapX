import test from 'node:test';
import assert from 'node:assert/strict';
import VM from 'scratch-vm';
import {SnapXAstBridge as bridge} from '../src/lib/snapx/snapx-ast-bridge.js';
import {SnapXDiagnostics as lint} from '../src/lib/snapx/snapx-diagnostics.js';

test('连续克隆不累积祖先的局部行，保留角色私有列表和每代结果', async () => {
    for (const enabled of [false,true]) {
        const vm = new VM();
        try {
            await bridge.applyDslToProject(vm, `舞台 {
    列表: "结果" = []
}
角色 信标 {
    列表: "家谱" = [42]
    当 绿旗被点击 {
        调用 接力()
    }
    当 作为克隆体启动 {
        调用 接力()
    }
    定义 接力() {
        局部 起始 = 列表长度("家谱")
        局部 n = 起始
        重复(2) {
            n += 1
            如果 (n = 起始 + 1) {
                如果 (n < 22) {
                    加入列表(n, "家谱")
                    克隆("_myself_")
                }
            }
            等待(0)
        }
        加入列表(n, "结果")
    }
}`);
            vm.setCompilerOptions({enabled});
            vm.greenFlag();
            for (let i=0;i<150 && vm.runtime.threads.length;i++) vm.runtime._step();
            const stage = vm.runtime.getTargetForStage();
            const sprites = vm.runtime.targets.filter(t=>!t.isStage);
            assert.equal(sprites.length,21);
            assert.deepEqual(Object.values(stage.variables).find(v=>v.name==='结果').value.map(Number).sort((a,b)=>a-b),
                Array.from({length:21},(_,i)=>i+3));
            const rows = sprites.map(t=>{
                const vars = Object.values(t.variables);
                assert.equal(Number(vars.find(v=>v.name==='家谱').value[0]),42);
                return vars.filter(v=>v.type==='list' && v.name.startsWith('__snapx_scope_')).map(v=>v.value.length).sort();
            });
            assert.deepEqual(rows, sprites.map(()=>[1,1]));
        } finally { vm.quit(); }
    }
});

const code = [
    '舞台 {', '    列表: "结果" = []', '    变量: "临时" = 99',
    '    定义 记录(n) {', '        局部 临时 = 形参("n") * 2',
    '        等待(0)', '        临时 += 1', '        调用 收集(临时)', '    }',
    '    定义 收集(x) {', '        局部 临时 = 形参("x") + 10', '        等待(0)',
    '        加入列表(临时, "结果")', '    }',
    '    当 绿旗被点击 {', '        调用 记录(2)', '    }',
    '    当 绿旗被点击 {', '        调用 记录(7)', '    }', '}'
].join('\n');

for (const nested of [false,true]) test(`${nested ? '嵌套过程' : '事件'}停止其他脚本时释放共享过程行，保留自己的循环和用户列表`, async () => {
    for (const enabled of [false,true]) {
        const vm = new VM();
        try {
            await bridge.applyDslToProject(vm, `舞台 {
    列表: "结果" = [42]
    当 绿旗被点击 {
        局部 次数 = 0
        重复(20) {
            次数 += 1
            广播("开始")
            等待(0)
            等待(0)
            ${nested ? '调用 中转()' : `停止("${enabled ? '其他脚本' : 'other scripts in sprite'}")`}
        }
        加入列表(次数, "结果")
    }
    ${nested ? `定义 中转() {
        收尾()
    }
    定义 收尾() {
        停止("其他脚本")
    }` : ''}
    当 收到消息("开始") {
        调用 工作()
    }
    定义 工作() {
        局部 n = 0
        重复(100) {
            n += 1
            调用 让出()
        }
        加入列表(n, "结果")
    }
    定义 让出() {
        等待(0)
    }
}`);
            vm.setCompilerOptions({enabled});
            vm.greenFlag();
            const vars = Object.values(vm.runtime.getTargetForStage().variables);
            const lists = vars.filter(v=>v.type==='list' && v.name.startsWith('__snapx_scope_'));
            let peak = 0;
            for (let i=0;i<500 && vm.runtime.threads.length;i++) {
                vm.runtime._step();
                peak = Math.max(peak,lists.reduce((n,v)=>n+v.value.length,0));
            }
            assert.deepEqual(vars.find(v=>v.name==='结果').value.map(Number),[42,20]);
            assert.equal(peak,2);
            assert.deepEqual(lists.map(v=>v.value.length).sort(),[0,0,1,1]);
        } finally { vm.quit(); }
    }
});

test('直接停止当前脚本时归还循环位置，无需重新点击绿旗', async () => {
    for (const enabled of [false,true]) {
        const vm = new VM();
        try {
            await bridge.applyDslToProject(vm, `舞台 {
    列表: "记录" = []
    定义 运行() {
        局部 i = 0
        重复(3) {
            i += 1
            如果 (i = 2) {
                加入列表(i, "记录")
                停止("${enabled ? '当前脚本' : 'this script'}")
            }
        }
        加入列表(99, "记录")
    }
    当 收到消息("开始") {
        调用 运行()
    }
    当 绿旗被点击 {
        重复(20) {
            广播并等待("开始")
        }
    }
}`);
            vm.setCompilerOptions({enabled});
            vm.greenFlag();
            for (let i=0;i<500 && vm.runtime.threads.length;i++) vm.runtime._step();
            const lists = Object.values(vm.runtime.getTargetForStage().variables).filter(v=>v.type==='list');
            assert.deepEqual(lists.find(v=>v.name==='记录').value.map(Number), Array(20).fill(2));
            assert.deepEqual(lists.filter(v=>v.name!=='记录').map(v=>v.value.length),[1,1]);
        } finally { vm.quit(); }
    }
});

test('中断后重新点绿旗只回收生成的循环存储，保留用户列表和两个并发结果', async () => {
    const text = `舞台 {
    列表: "__snapx_scope_5" = [42]
    列表: "结果" = []
    定义 运行(n) {
        局部 i = 形参("n")
        重复(8) {
            i += 1
            等待(0)
        }
        加入列表(i, "结果")
    }
    当 绿旗被点击 {
        调用 运行(2)
    }
    当 绿旗被点击 {
        调用 运行(7)
    }
}`;
    for (const enabled of [false,true]) {
        const vm = new VM();
        try {
            await bridge.applyDslToProject(vm, text);
            vm.setCompilerOptions({enabled});
            const lists = Object.values(vm.runtime.getTargetForStage().variables).filter(v=>v.type==='list');
            const user = '__snapx_scope_5';
            const storage = lists.filter(v=>v.name!==user && v.name!=='结果');
            assert.equal(storage.length,2);
            for (let n=0;n<5;n++) {
                vm.greenFlag();
                for (let k=0;k<(n===4?50:2);k++) vm.runtime._step();
                vm.stopAll();
                assert.equal(Math.max(...storage.map(v=>v.value.length)),2);
                assert.deepEqual(lists.find(v=>v.name===user).value.map(Number),[42]);
            }
            assert.deepEqual(lists.find(v=>v.name==='结果').value.map(Number).sort(),[10,15]);
        } finally { vm.quit(); }
    }
});

test('克隆在共用过程内删除，不改写原角色的循环局部值', async () => {
    const text = `舞台 {
    列表: "轨迹" = []
}
角色 信标 {
    定义 运行(n) {
        局部 值 = 形参("n")
        重复(3) {
            值 += 1
            如果 (形参("n") = 100) {
                加入列表(值, "轨迹")
                删除此克隆体()
            }
            克隆("_myself_")
            等待(0)
        }
        加入列表(值, "轨迹")
    }
    当 绿旗被点击 {
        调用 运行(0)
    }
    当 作为克隆体启动 {
        调用 运行(100)
    }
}`;
    for (const enabled of [false, true]) {
        const vm = new VM();
        try {
            await bridge.applyDslToProject(vm, text);
            vm.setCompilerOptions({enabled});
            vm.greenFlag();
            for (let i = 0; i < 100 && vm.runtime.threads.length; i++) vm.runtime._step();
            assert.equal(vm.runtime.threads.length, 0);
            assert.equal(vm.runtime.targets.length, 2);
            const log = Object.values(vm.runtime.getTargetForStage().variables).find(v => v.name === '轨迹');
            assert.deepEqual(log.value.map(Number), [101, 101, 101, 3]);
            const sprite = vm.runtime.targets.find(t => !t.isStage);
            const lists = Object.values(sprite.variables).filter(v => v.type === 'list');
            assert.deepEqual(lists.map(v => v.value.length), [1, 1]);
        } finally { vm.quit(); }
    }
});

test('递归等待后逐层恢复循环局部值，下一次调用复用全部位置', async () => {
    const text = `舞台 {
    列表: "记录" = []
    定义 下探(n) {
        局部 值 = 形参("n") * 10
        重复(1) {
            值 += 1
            如果 (形参("n") > 0) {
                调用 下探(形参("n") - 1)
            }
            等待(0)
            值 += 2
        }
        加入列表(值, "记录")
    }
    当 绿旗被点击 {
        调用 下探(3)
        调用 下探(2)
    }
}`;
    for (const enabled of [false, true]) {
        const vm = new VM();
        try {
            await bridge.applyDslToProject(vm, text);
            vm.setCompilerOptions({enabled});
            vm.greenFlag();
            for (let i = 0; i < 200 && vm.runtime.threads.length; i++) vm.runtime._step();
            assert.equal(vm.runtime.threads.length, 0);
            const lists = Object.values(vm.runtime.getTargetForStage().variables).filter(v => v.type === 'list');
            assert.deepEqual(lists.find(v => v.name === '记录').value.map(Number), [3,13,23,33,3,13,23]);
            assert.deepEqual(lists.filter(v => v.name !== '记录').map(v => v.value.length), [4,4]);
        } finally { vm.quit(); }
    }
});

for (const [hat,opcode] of [
    ['舞台被点击','event_whenstageclicked'],
    ['角色被点击','event_whenthisspriteclicked'],
    ['背景换成("夜空")','event_whenbackdropswitchesto']
]) test(`${hat}连续重启100次只占一行，最后一次完整执行`, async () => {
    for (const enabled of [false,true]) {
        const vm = new VM();
        try {
            const sprite = hat === '角色被点击';
            await bridge.applyDslToProject(vm, `舞台 {
    列表: "结果" = [42]
${sprite ? '}\n角色 信标 {' : ''}
    当 ${hat} {
        局部 i = 0
        重复(10) {
            i += 1
            等待(0)
        }
        加入列表(i, "结果")
    }
}`);
            vm.setCompilerOptions({enabled});
            vm.greenFlag();
            vm.runtime._step();
            const stage = vm.runtime.getTargetForStage();
            const target = sprite ? vm.runtime.targets[1] : stage;
            const lists = Object.values(target.variables).filter(v => v.name.startsWith('__snapx_scope_') && v.type === 'list');
            assert.equal(lists.length,2);
            let peak = 0;
            for (let n=0;n<100;n++) {
                vm.runtime.startHats(opcode, null, target);
                vm.runtime._step();
                peak = Math.max(peak,...lists.map(v=>v.value.length));
            }
            for (let n=0;n<60 && vm.runtime.threads.length;n++) vm.runtime._step();
            assert.deepEqual(Object.values(stage.variables).find(v=>v.name==='结果').value.map(Number),[42,10]);
            assert.equal(peak,1);
        } finally { vm.quit(); }
    }
});

test('广播重启只复用接收脚本自己的局部行，不干扰并发循环', async () => {
    const source = `舞台 {
    列表: "结果" = []
    当 绿旗被点击 {
        重复(50) {
            广播("刷新")
            等待(0)
        }
    }
    当 收到消息("刷新") {
        局部 i = 0
        重复(10) {
            i += 1
            等待(0)
        }
        加入列表(i, "结果")
    }
    当 绿旗被点击 {
        局部 j = 0
        重复(75) {
            j += 1
            等待(0)
        }
        加入列表(j, "结果")
    }
}`;
    for (const enabled of [false, true]) {
        const vm = new VM();
        try {
            await bridge.applyDslToProject(vm, source);
            vm.setCompilerOptions({enabled});
            vm.greenFlag();
            const vars = Object.values(vm.runtime.getTargetForStage().variables);
            const lists = vars.filter(v => v.type === 'list' && v.name.startsWith('__snapx_scope_'));
            assert.equal(lists.length, 4);
            for (let i = 0; i < 400 && vm.runtime.threads.length; i++) {
                vm.runtime._step();
                for (const list of lists) assert.ok(list.value.length <= 1, list.name);
            }
            assert.deepEqual(vars.find(v => v.name === '结果').value.map(Number).sort((a,b)=>a-b), [10,75]);
        } finally { vm.quit(); }
    }
});

test('五千次局部更新在解释与编译模式均保留原生循环和有界栈', async () => {
    for (const enabled of [false,true]) {
        const vm = new VM();
        try {
            await bridge.applyDslToProject(vm, `舞台 {
    变量: "值" = 0
    定义 求和() {
        局部 x = 0
        重复(5000) {
            x += 1
            等待(0)
        }
        重复直到 (x > 5002) {
            x += 1
        }
        值 = x
    }
    当 绿旗被点击 {
        调用 求和()
    }
}`);
            vm.setCompilerOptions({enabled});
            vm.greenFlag();
            for (let i=0; i<11000 && vm.runtime.threads.length; i++) {
                vm.runtime._step();
                for (const t of vm.runtime.threads) assert.ok(t.stack.length < 32);
            }
            assert.equal(Number(Object.values(vm.runtime.getTargetForStage().variables).find(v=>v.name==='值').value),5003);
        } finally { vm.quit(); }
    }
});

test('定次循环只求值一次，嵌套循环和条件更新保持并发隔离', async () => {
    const text = code.replace('临时 += 1', `重复(临时 / 2) {
            重复(2) {
                如果 (临时 > 0) {
                    临时 += 1
                }
            }
        }
        重复(0) {
            临时 = 0
        }
        临时 += 1`);
    const vm = new VM();
    try {
        const report = lint.analyze(text);
        assert.equal(report.error_count, 0, JSON.stringify(report.diagnostics));
        await bridge.applyDslToProject(vm, text);
        vm.greenFlag();
        for (let i = 0; i < 120 && vm.runtime.threads.length; i++) vm.runtime._step();
        const vars = Object.values(vm.runtime.getTargetForStage().variables);
        assert.deepEqual(vars.find(v=>v.name==='结果').value.map(Number).sort(), [19,39], bridge.projectToDsl(vm));
        assert.equal(Number(vars.find(v=>v.name==='临时').value), 99);
    } finally { vm.quit(); }
});

test('局部下标读写、空字符串和显式舞台引用互不干扰', async () => {
    const vm = new VM();
    try {
        await bridge.applyDslToProject(vm, `舞台 {
    变量: "i" = 1
    列表: "航线" = [36, 45]
    列表: "结果" = []
    定义 取值() {
        局部 i = 2 // 航线[i]
        局部 值 = 航线[i]
        航线[i] = ""
        加入列表(值, "结果")
        加入列表(航线[[i]], "结果")
        加入列表("航线[i]", "结果")
    }
    当 绿旗被点击 {
        调用 取值()
    }
}`);
        vm.greenFlag();
        for (let j = 0; j < 10; j++) vm.runtime._step();
        const get = name => Object.values(vm.runtime.getTargetForStage().variables).find(v=>v.name===name).value;
        assert.deepEqual(get('结果').map(String), ['45', '36', '航线[i]']);
        assert.deepEqual(get('航线').map(String), ['36', '']);
    } finally { vm.quit(); }
});

test('嵌套分支汇合后继续使用各自的局部值，未进入分支保留原值', async () => {
    const text = code.replace('临时 += 1', `如果 (临时 > 5) {
            临时 += 2
            如果 (临时 = 16) {
                等待(0)
                临时 *= 2
            } 否则 {
                临时 = 0
            }
        }
        临时 += 1`).replace('调用 记录(2)', '调用 记录(2)\n        调用 记录(4)');
    const vm = new VM();
    try {
        const report = lint.analyze(text);
        assert.equal(report.error_count, 0, JSON.stringify(report.diagnostics));
        await bridge.applyDslToProject(vm, text);
        vm.greenFlag();
        for (let i = 0; i < 40; i++) vm.runtime._step();
        const vars = Object.values(vm.runtime.getTargetForStage().variables);
        assert.deepEqual(vars.find(v=>v.name==='结果').value.map(Number).sort(), [11,15,43], bridge.projectToDsl(vm));
        assert.equal(Number(vars.find(v=>v.name==='临时').value), 99);
    } finally { vm.quit(); }
});

test('并发、等待、嵌套调用及局部重新赋值不覆盖同名舞台变量', async () => {
    const report = lint.analyze(code);
    assert.equal(report.error_count, 0, JSON.stringify(report.diagnostics));
    let text = code;
    for (let i = 0; i < 2; i++) {
        const vm = new VM();
        try {
            await bridge.applyDslToProject(vm, text);
            text = bridge.projectToDsl(vm);
            vm.greenFlag();
            vm.runtime._step();
            assert.ok(vm.runtime.threads.length >= 2);
            for (let j = 0; j < 12; j++) vm.runtime._step();
            const vars = Object.values(vm.runtime.getTargetForStage().variables);
            assert.deepEqual(vars.find(v=>v.name==='结果').value.map(Number).sort(), [15,25],text);
            assert.equal(Number(vars.find(v=>v.name==='临时').value),99);
        } finally { vm.quit(); }
    }
});

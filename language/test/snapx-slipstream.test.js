import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import VM from 'scratch-vm';
import {SnapXAstBridge as bridge} from '../src/lib/snapx/snapx-ast-bridge.js';

test('星隙航线：原生积木往返保留过门边界、位置回推和连击', async () => {
    const game = readFileSync(new URL('../../examples/slipstream/game.dsl', import.meta.url), 'utf8');
    const start = game.indexOf('    函数 过门分数(');
    const end = game.indexOf('    定义 地网()', start);
    assert.ok(start > 0 && end > start);
    const stage = game.slice(0, game.indexOf('角色 投影仪')).trimEnd();
    assert.ok(stage.endsWith('}'));
    // The first gate is at (0, 0). The final crossing rewinds x from 60 to 10.
    const cases = [
        [19, 0, 0, 0, 0, 160],
        [12, 16, 0, 0, 0, 280],
        [54, 0, 0, 0, 1, 460],
        [54, 1, 0, 0, 0, 460],
        [60, 0, 100, -50, 0, 620]
    ];
    const steps = cases.flatMap(([x,y,vx,distance,boost]) => [
        '横向 = ' + x, '高度 = ' + y, '横速 = ' + vx, '距离 = ' + distance,
        '加力 = ' + boost, '调用 过门()', '加入列表(得分, "分数轨迹")'
    ]);
    let source = [stage.slice(0,-1), '    列表: "分数轨迹" = []', game.slice(start,end),
        '    当 绿旗被点击 {', '        航速 = 100', ...steps.map(s=>'        '+s), '    }', '}'].join('\n');
    for (const pass of ['源码','原生重建']) {
        let native;
        for (const enabled of [false,true]) {
            const vm = new VM();
            try {
                await bridge.applyDslToProject(vm,source);
                native = bridge.projectToDsl(vm);
                vm.setCompilerOptions({enabled});
                vm.greenFlag();
                for (let i=0;i<60 && vm.runtime.threads.length;i++) vm.runtime._step();
                const vars = Object.values(vm.runtime.getTargetForStage().variables);
                const get = name => vars.find(v=>v.name===name).value;
                const mode = pass + (enabled ? ' 编译' : ' 解释');
                assert.deepEqual(get('分数轨迹').map(Number),cases.map(row=>row[5]),mode);
                assert.deepEqual(get('成绩').map(Number),[1,1,1,0,1],mode);
                assert.deepEqual(['命中','连击','最高连击'].map(name=>Number(get(name))),[4,1,3],mode);
            } finally { vm.quit(); }
        }
        source = native;
    }
});

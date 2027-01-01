import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {spawnSync} from 'node:child_process';
import {fileURLToPath} from 'node:url';

test('导出监视器按所属对象、数据类型和 ID 隔离，缺失对象保留原值', async () => {
    const {restoreLayers} = await import('../src/lib/snapx/safe-sb3-write.js');
    const scene = {
        targets: [
            {name:'Stage', isStage:true, variables:{shared:['分数',36]}},
            {name:'甲', lists:{shared:['排名',[17]]}},
            {name:'乙', lists:{shared:['排名',[25]]}}
        ],
        monitors: [
            {spriteName:null, id:'shared', opcode:'data_variable', value:0},
            {spriteName:'甲', id:'shared', opcode:'data_listcontents', value:[]},
            {spriteName:'乙', id:'shared', opcode:'data_listcontents', value:[]},
            {spriteName:'丙', id:'shared', opcode:'data_listcontents', value:['原值']},
            {spriteName:'乙', id:'shared', opcode:'data_variable', value:''}
        ]
    };
    for (const targets of [scene.targets, [...scene.targets].reverse()]) {
        const bytes = Buffer.from(JSON.stringify({...scene, targets}));
        const decode = enabled => JSON.parse(new TextDecoder().decode(restoreLayers(bytes, new Map(), enabled)));
        assert.deepEqual(decode(true).monitors.map(m => m.value), [36,[17],[25],['原值'],'']);
        assert.deepEqual(decode(false).monitors, scene.monitors);
    }
});

test('未点绿旗时两种交付文件中的监视器值与所属变量一致', async t => {
    const {default: JSZip} = await import('@turbowarp/jszip');
    const {project} = await import('../snapx-project.mjs');
    const root = fs.mkdtempSync(path.join(os.tmpdir(), 'snapx-initial-values-'));
    t.after(() => fs.rmSync(root, {recursive:true, force:true}));
    const src = path.join(root, '初值');
    const out = path.join(root, '输出');
    await project('init', src);
    fs.writeFileSync(path.join(src, '信标.snapx'), [
        '角色 信标 {', '    列表: "排名" = [17, 25]', '    列表: "空表" = []',
        '    当 绿旗被点击 {', '        显示变量("起点")', '        显示列表("排名")',
        '        显示列表("空表")', '    }', '}'
    ].join('\n'));
    await project('build', src, out);
    for (const [ext, entry] of [['sb3','project.json'], ['snapx','scene.json']]) {
        const zip = await JSZip.loadAsync(fs.readFileSync(path.join(out, '初值.' + ext)));
        const scene = JSON.parse(await zip.file(entry).async('string'));
        const values = Object.fromEntries(scene.monitors.map(m => [m.params.LIST || m.params.VARIABLE, m.value]));
        assert.deepEqual(values, {起点:36, 排名:[17,25], 空表:[]}, ext);
    }
});

test('双格式交付：绿旗后计分和排名绑定实际数据，第二次绿旗复位', async t => {
    const {default: VM} = await import('scratch-vm');
    const {SnapXArchive} = await import('../src/lib/snapx/snapx-archive.js');
    const {project} = await import('../snapx-project.mjs');
    const root = fs.mkdtempSync(path.join(os.tmpdir(), 'snapx-live-monitors-'));
    t.after(() => fs.rmSync(root, {recursive:true, force:true}));
    const src = path.join(root, '计分');
    const out = path.join(root, '输出');
    await project('init', src);
    fs.writeFileSync(path.join(src, '舞台.snapx'), '舞台 {\n    变量: "分数" = 0\n}\n');
    fs.writeFileSync(path.join(src, '信标.snapx'), [
        '角色 信标 {', '    列表: "排名" = []', '    当 绿旗被点击 {',
        '        分数 = 17', '        清空列表("排名")', '        加入列表(分数, "排名")',
        '        显示变量("分数")', '        显示列表("排名")', '    }',
        '    当 收到消息("得分") {', '        分数 += 8', '        加入列表(分数, "排名")', '    }', '}'
    ].join('\n'));
    await project('build', src, out);
    for (const ext of ['sb3','snapx']) {
        const vm = new VM();
        try {
            const bytes = fs.readFileSync(path.join(out, '计分.' + ext));
            if (ext === 'sb3') await vm.loadProject(bytes);
            else await SnapXArchive.loadSnapXIntoVm(bytes, vm);
            const runtime = vm.runtime;
            const score = Object.values(runtime.getTargetForStage().variables).find(v => v.name === '分数');
            const rank = Object.values(runtime.targets.find(t => t.getName() === '信标').variables).find(v => v.name === '排名');
            const check = (value, items) => {
                for (let tick = 0; tick < 12; tick++) runtime._step();
                assert.equal(Number(score.value), value, ext);
                assert.deepEqual(rank.value.map(Number), items, ext);
                const state = runtime.getMonitorState();
                for (const variable of [score,rank]) assert.equal(state.get(variable.id)?.get('visible'), true, ext + variable.name);
                assert.equal(Number(state.get(score.id).get('value')), value, ext);
                assert.deepEqual(Array.from(state.get(rank.id).get('value'), Number), items, ext);
            };
            vm.greenFlag();
            check(17, [17]);
            runtime.startHats('event_whenbroadcastreceived', {BROADCAST_OPTION: '得分'});
            check(25, [17,25]);
            vm.greenFlag();
            check(17, [17]);
        } finally { vm.quit(); }
    }
});

test('多文件构建错误指向源文件，不发布失败产物', t => {
    const root = fs.mkdtempSync(path.join(os.tmpdir(), 'snapx-lines-'));
    t.after(() => fs.rmSync(root, {recursive:true, force:true}));
    const cli = fileURLToPath(new URL('../snapx-project.mjs', import.meta.url));
    const run = (...args) => spawnSync(process.execPath, [cli, ...args], {cwd:root, encoding:'utf8'});
    const init = run('init', '工程');
    assert.equal(init.status, 0, init.stderr);
    const file = path.join(root, '工程', '信标.snapx');
    const text = fs.readFileSync(file, 'utf8');
    const monitors = text.replace('移到(起点, 0)', [
        '说("分数错")', '显示变量("分数错")', '显示列表("排名错")'
    ].join('\n        '));
    fs.writeFileSync(file, monitors);
    const invalidMonitors = run('build', '工程', '输出');
    assert.equal(invalidMonitors.status, 1, invalidMonitors.stderr);
    assert.match(invalidMonitors.stderr, /信标\.snapx:4: .*变量「分数错」/);
    assert.match(invalidMonitors.stderr, /信标\.snapx:5: .*列表「排名错」/);
    assert.equal(fs.existsSync(path.join(root, '输出')), false);
    fs.writeFileSync(file, monitors.replace('    当 ', '    列表: "排名错" = []\n    当 ').replace('显示变量("分数错")', '显示变量("起点")'));
    const validMonitors = run('build', '工程', '监视输出');
    assert.equal(validMonitors.status, 0, validMonitors.stderr);
    for (const ext of ['sb3','snapx']) assert.ok(fs.statSync(path.join(root,'监视输出','工程.' + ext)).size > 0);
    for (const statement of ['替换列表项(1, "路限", 42)', '路限[1] = 42', '删除列表项(1, "路限")']) {
        fs.writeFileSync(file, text.replace('移到(起点, 0)', statement));
        const invalid = run('build', '工程', '输出');
        assert.equal(invalid.status, 1, invalid.stderr);
        assert.match(invalid.stderr, /信标\.snapx:3: 信标：无法替换或删除未声明且未添加内容的列表「路限」/, invalid.stderr);
        assert.equal(fs.existsSync(path.join(root, '输出')), false);
    }
    fs.writeFileSync(file, text.replace('移到(起点, 0)', '加入列表(1, "路限")\n        路限[1] = 42\n        删除列表项(1, "路限")'));
    const populated = run('build', '工程', '修改输出');
    assert.equal(populated.status, 0, populated.stderr);
    const stageFile = path.join(root, '工程', '舞台.snapx');
    const stage = fs.readFileSync(stageFile, 'utf8');
    fs.writeFileSync(stageFile, stage.trimEnd().slice(0, -1) + '    当 绿旗被点击 {\n        等待(错名)\n    }\n}\n');
    fs.writeFileSync(file, text.replace('移到(起点, 0)', [
        '说("错名") // 路线[1]', '/*', '等待(错名)', '*/', '移到(错名, 路线[1])', '等待(错名)'
    ].join('\n        ')));
    const multiple = run('build', '工程', '输出');
    assert.equal(multiple.status, 1, multiple.stderr);
    assert.match(multiple.stderr, /舞台\.snapx:4: .*变量「错名」/);
    assert.match(multiple.stderr, /信标\.snapx:7: .*变量「错名」/);
    assert.match(multiple.stderr, /信标\.snapx:7: .*列表「路线」/);
    assert.equal((multiple.stderr.match(/读取了未声明且未赋值的变量「错名」/g) || []).length, 2, multiple.stderr);
    assert.match(multiple.stderr, /信标：读取了未声明且未赋值的变量「错名」/);
    assert.match(multiple.stderr, /信标：读取了未声明且未添加内容的列表「路线」/);
    assert.doesNotMatch(multiple.stderr, /at SnapXAstBridge/);
    assert.equal(fs.existsSync(path.join(root, '输出')), false);
    fs.writeFileSync(stageFile, stage);
    const scoped = text.replace('移到(起点, 0)', [
        '局部 距离 = 42', '移到(距离, 0)', '    }', '    当 收到消息("开始") {', '移到(距离, 0)'
    ].join('\n        '));
    for (const [source, expected] of [[scoped, 7], [scoped.replace('移到(距离', '移到([距离]'), 4],
        [scoped.replace('距离 = 42', '距离 = 距离'), 3]]) {
        fs.writeFileSync(file, source);
        const result = run('build', '工程', '输出');
        assert.equal(result.status, 1, result.stderr);
        assert.ok(result.stderr.includes('信标.snapx:' + expected + ': 信标：读取了未声明且未赋值的变量「距离」'), result.stderr);
        assert.equal(fs.existsSync(path.join(root, '输出')), false);
    }
    for (const ref of ['路线[1]', '列表项(1, "路线")', '列表长度("路线")']) {
        fs.writeFileSync(file, text.replace('起点', ref));
        const absent = run('build', '工程', '输出');
        assert.equal(absent.status, 1, absent.stderr);
        assert.match(absent.stderr, /信标\.snapx:3: 信标：读取/);
        assert.match(absent.stderr, /信标：读取了未声明且未添加内容的列表「路线」/);
        assert.equal(fs.existsSync(path.join(root, '输出')), false);
    }
    const empty = text.replace('    当 ', '    列表: "路线" = []\n    当 ').replace('起点', '列表长度("路线")');
    fs.writeFileSync(file, empty);
    const declared = run('build', '工程', '空列表输出');
    assert.equal(declared.status, 0, declared.stderr);
    fs.writeFileSync(file, text.replace('移到(起点, 0)', '加入列表(起点, "路线")\n        移到(路线[1], 0)'));
    const appended = run('build', '工程', '列表输出');
    assert.equal(appended.status, 0, appended.stderr);
    for (const ext of ['sb3','snapx']) assert.ok(fs.statSync(path.join(root,'列表输出','工程.' + ext)).size > 0);
    for (const ref of ['起奌', '[起奌]']) {
        fs.writeFileSync(file, text.replace('起点', ref));
        const typo = run('build', '工程', '输出');
        assert.equal(typo.status, 1, typo.stderr);
        assert.match(typo.stderr, /信标：读取了未声明且未赋值的变量「起奌」/);
        assert.equal(fs.existsSync(path.join(root, '输出')), false);
    }
    fs.writeFileSync(file, text.replace('    当 ', '    变量: "新值" = 0\n    当 ').replace('移到(起点, 0)', '移到([新值], 0)\n        新值 = 起点'));
    const assigned = run('build', '工程', '赋值输出');
    assert.equal(assigned.status, 0, assigned.stderr);
    fs.writeFileSync(file, text.replace('起点', '$上限'));
    const bad = run('build', '工程', '输出');
    assert.equal(bad.status, 1);
    assert.match(bad.stderr, /信标\.snapx:3: 未声明常量：上限/);
    assert.equal(fs.existsSync(path.join(root, '输出')), false);
    const missing = text.replace('移到(起点, 0)', '调用 未声明(1)');
    fs.writeFileSync(file, missing);
    const rejected = run('build', '工程', '输出');
    assert.equal(rejected.status, 1, rejected.stderr);
    assert.match(rejected.stderr, /信标\.snapx:3: 第 9 列 \[E018_UNDEFINED_PROCEDURE\].*未声明/);
    assert.doesNotMatch(rejected.stderr, /第 \d+ 行/);
    assert.equal(fs.existsSync(path.join(root, '输出')), false);
    const valid = missing.replace('未声明', '更新').trimEnd().slice(0,-1) + '    定义 更新(n) {\n        移到(起点, 0)\n    }\n}\n';
    fs.writeFileSync(file, valid.replace('更新(1)', '更新(1, 2)'));
    const extra = run('build', '工程', '输出');
    assert.equal(extra.status, 1, extra.stderr);
    assert.match(extra.stderr, /信标\.snapx:3: 第 9 列 \[E019_PROCEDURE_ARITY\].*需要 1 个参数，实际传入 2 个/);
    assert.equal(fs.existsSync(path.join(root, '输出')), false);
    fs.writeFileSync(file, valid);
    const good = run('build', '工程', '输出');
    assert.equal(good.status, 0, good.stderr);
    for (const ext of ['sb3','snapx']) assert.ok(fs.statSync(path.join(root,'输出','工程.' + ext)).size > 0);
});

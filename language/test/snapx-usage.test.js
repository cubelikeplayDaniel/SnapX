import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import VM from 'scratch-vm';
import {SnapXAstBridge as bridge} from '../src/lib/snapx/snapx-ast-bridge.js';
import {SnapXDiagnostics as lint} from '../src/lib/snapx/snapx-diagnostics.js';

const read = path => readFileSync(new URL(path, import.meta.url), 'utf8');
const manual = read('../../docs/USAGE.md');
const language = read('../../docs/LANGUAGE.md');
const reference = read('../../docs/REFERENCE.md');
const example = (page, id) => {
    const marker = `<!-- example:${id} -->`;
    const parts = page.split(marker);
    assert.equal(parts.length, 2, marker);
    const block = parts[1].trimStart().match(/^```snapx\r?\n([\s\S]+?)\r?\n```/);
    assert.ok(block, marker);
    const report = lint.analyze(block[1]);
    assert.equal(report.error_count, 0, JSON.stringify(report.diagnostics));
    return block[1];
};

test('原生监视器：全局变量与角色列表保存后随脚本显示', async () => {
    const vm = new VM();
    try {
        await bridge.applyDslToProject(vm, `舞台 {
    变量: "步数" = 0
}
角色 信标 {
    列表: "历史" = [1,2]
    当 绿旗被点击 {
        显示变量("步数")
        显示列表("历史")
    }
}`);
        const project = JSON.parse(vm.toJSON());
        assert.equal(project.monitors.length, 2);
        assert.ok(project.monitors.every(m => !m.visible));
        assert.equal(project.monitors.find(m => m.mode === 'list').spriteName, '信标');
        await vm.loadProject(JSON.stringify(project));
        vm.greenFlag();
        for (let i = 0; i < 5; i++) vm.runtime._step();
        const visible = JSON.parse(vm.toJSON()).monitors.filter(m => m.visible);
        assert.equal(visible.length, 2);
        bridge.ensureDataMonitors(vm.runtime);
        assert.deepEqual(JSON.parse(vm.toJSON()).monitors, visible);
    } finally { vm.quit(); }
});

test('手册覆盖桥接器内建词名', () => {
    const source = read('../src/lib/snapx/snapx-ast-bridge.js');
    for (const kind of ['COMMANDS', 'REPORTERS']) {
        const set = source.match(new RegExp(`const BUILT_IN_${kind} = new Set\\(\\[([\\s\\S]*?)\\]\\)`));
        assert.ok(set, kind);
        const names = [...set[1].matchAll(/'([^']+)'/g)].map(m => m[1]);
        assert.ok(names.length);
        assert.deepEqual(names.filter(name => !reference.includes('`' + name + '`') &&
            !reference.includes('`' + name + '(') && !reference.includes('`' + name + ' ')), []);
    }
});

test('手册点灯：绿旗、按键和重开', async () => {
    const code = example(manual, 'lamp');
    const vm = new VM();
    try {
        await bridge.applyDslToProject(vm, code);
        const lamp = vm.runtime.targets.find(t => t.getName() === '信标');
        const score = Object.values(vm.runtime.getTargetForStage().variables).find(v => v.name === '得分');
        const check = expected => {
            for (let i = 0; i < 30; i++) vm.runtime._step();
            assert.equal(Number(score.value), expected);
            assert.equal(lamp.x, expected);
        };
        vm.greenFlag();
        check(30);
        vm.runtime.startHats('event_whenkeypressed', {KEY_OPTION: 'space'});
        check(40);
        vm.greenFlag();
        check(30);
    } finally { vm.quit(); }
});

test('手册：带空格的名称与返回值按示例执行', async () => {
    const code = example(language, 'names');
    const vm = new VM();
    try {
        await bridge.applyDslToProject(vm, code);
        await vm.loadProject(vm.toJSON());
        vm.greenFlag();
        for (let i = 0; i < 30; i++) vm.runtime._step();
        const vars = Object.values(vm.runtime.getTargetForStage().variables);
        const value = name => vars.find(v => v.name === name).value;
        assert.equal(value('PLAYER X'), 12);
        assert.equal(value('得分'), 26);
        assert.deepEqual(value('CLOUD LIST'), [7]);
    } finally {
        vm.quit();
    }
});

for (const [id, expected] of [['score', {总分: 16, n: 100}], ['route', {站数: 1}]]) {
    test(`语法手册：${id} 保存重开后连续运行两次`, async () => {
        const vm = new VM();
        try {
            await bridge.applyDslToProject(vm, example(language, id));
            await vm.loadProject(vm.toJSON());
            for (let round = 0; round < 2; round++) {
                vm.greenFlag();
                for (let i = 0; i < 30; i++) vm.runtime._step();
                const vars = Object.values(vm.runtime.getTargetForStage().variables);
                for (const [name, value] of Object.entries(expected)) {
                    assert.equal(vars.find(v => v.name === name).value, value, name);
                }
                if (id === 'route') assert.equal(vm.runtime.targets.find(t => t.getName() === '信标').x, 86);
            }
        } finally { vm.quit(); }
    });
}

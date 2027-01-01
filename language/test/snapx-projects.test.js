// Optional private corpus: node tools/run-all-tests.js /absolute/path/to/*.sb3
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import {createHash} from 'node:crypto';
import VM from 'scratch-vm';
import Storage from '@turbowarp/scratch-storage';
import JSZip from '@turbowarp/jszip';
import {SnapXArchive} from '../src/lib/snapx/snapx-archive.js';
import {SnapXAstBridge} from '../src/lib/snapx/snapx-ast-bridge.js';
import {exportSb3} from '../src/lib/snapx/safe-sb3-write.js';

const marker = '0.12345678';

async function resources(bytes, prefix = '') {
    const zip = await JSZip.loadAsync(bytes);
    const scene = JSON.parse(await zip.file(prefix ? 'scene.json' : 'project.json').async('string'));
    const result = [];
    for (const target of scene.targets) {
        for (const item of [...target.costumes, ...target.sounds]) {
            const filename = `${item.assetId}.${item.dataFormat}`;
            const entry = zip.file(prefix + filename);
            assert.ok(entry, `${target.name}/${item.name} 缺少 ${filename}`);
            const hash = createHash('sha256').update(await entry.async('uint8array')).digest('hex');
            result.push([target.name, item.name, filename, item.rotationCenterX, item.rotationCenterY,
                item.bitmapResolution, item.rate, item.sampleCount, hash]);
        }
    }
    return result;
}

test('星隙航线：源码修改后各造型的顺序、中心和文件内容跨两种格式不变', async () => {
    const original = fs.readFileSync(new URL('../../examples/slipstream/星隙航线.sb3', import.meta.url));
    const expected = await resources(original);
    assert.equal(expected.length, 19);
    const source = new VM();
    const dest = new VM();
    try {
        source.attachStorage(new Storage());
        dest.attachStorage(new Storage());
        await source.loadProject(original);
        const code = SnapXAstBridge.projectToDsl(source);
        const edited = code.replace('{', '{\n    当 绿旗被点击 {\n        等待(0.12345678)\n    }');
        const archive = await SnapXArchive.exportSnapX(source, edited);
        assert.deepEqual(await resources(await archive.arrayBuffer(), 'assets/'), expected);
        await SnapXArchive.loadSnapXIntoVm(archive, dest);
        assert.match(SnapXAstBridge.projectToDsl(dest), /等待\(0\.12345678\)/);
        assert.deepEqual(await resources(await exportSb3(dest, 'arraybuffer')), expected);
    } finally {
        source.quit();
        dest.quit();
    }
});

test('运行后保存记录列表：SnapX 使用显式初值，SB3 保留保存时的列表', async () => {
    const source = new VM();
    const reopened = new VM();
    const native = new VM();
    const rows = vm => Object.values(vm.runtime.getTargetForStage().variables)
        .find(v => v.name === '__snapx_record_路').value;
    const run = vm => {
        vm.greenFlag();
        for (let i = 0; i < 15; i++) vm.runtime._step();
        vm.stopAll();
    };
    try {
        for (const vm of [source, reopened, native]) vm.attachStorage(new Storage());
        await source.loadProject(fs.readFileSync(new URL('../../examples/lantern-lab/native/月渡三灯.sb3', import.meta.url)));
        const code = SnapXAstBridge.projectToDsl(source).replace('{', `{
    结构 点(东, 北)
    记录列表 路: 点 = [[1, 2], [3, 4]]
    当 绿旗被点击 {
        路.删除(1)
        路.追加("", 0)
    }
`);
        await SnapXAstBridge.applyDslToProject(source, code);
        run(source);
        assert.deepEqual(rows(source), [3, 4, '', 0]);
        const archive = await SnapXArchive.exportSnapX(source, code);
        const sb3 = await exportSb3(source, 'arraybuffer');
        await SnapXArchive.loadSnapXIntoVm(archive, reopened);
        await native.loadProject(sb3);
        assert.deepEqual(rows(reopened), [1, 2, 3, 4]);
        assert.deepEqual(rows(native), [3, 4, '', 0]);
        run(reopened);
        run(native);
        assert.deepEqual(rows(reopened), [3, 4, '', 0]);
        assert.deepEqual(rows(native), ['', 0, '', 0]);
    } finally {
        for (const vm of [source, reopened, native]) vm.quit();
    }
});

test('记录清空：两种存档从不同初态反复绿旗，残行不阻止重建', async () => {
    const source = new VM();
    const reopened = new VM();
    const native = new VM();
    const rows = vm => Object.values(vm.runtime.getTargetForStage().variables)
        .find(v => v.name === '__snapx_record_路').value;
    try {
        for (const vm of [source, reopened, native]) vm.attachStorage(new Storage());
        await source.loadProject(fs.readFileSync(new URL('../../examples/lantern-lab/native/月渡三灯.sb3', import.meta.url)));
        const code = SnapXAstBridge.projectToDsl(source).replace('{', [
            '{', '    结构 点(东, 北)', '    记录列表 路: 点 = [[1, 2]]',
            '    变量: "比较结果" = 99', '    当 绿旗被点击 {', '        路.清空( ) // 重开',
            '        路.追加("", 0)', '        路.追加(3, 4)',
            '        如果 (路[1].东 = 路[1].北) {', '            比较结果 = 1',
            '        } 否则 {', '            比较结果 = 0', '        }', '    }', ''
        ].join('\n'));
        await SnapXAstBridge.applyDslToProject(source, code);
        rows(source).push(99);
        await SnapXArchive.loadSnapXIntoVm(await SnapXArchive.exportSnapX(source, code), reopened);
        await native.loadProject(await exportSb3(source, 'arraybuffer'));
        assert.deepEqual(rows(reopened), [1, 2]);
        assert.deepEqual(rows(native), [1, 2, 99]);
        for (const vm of [reopened, native]) {
            const blocks = Object.values(vm.runtime.getTargetForStage().blocks._blocks);
            assert.ok(blocks.some(b => b.opcode === 'data_deletealloflist' && b.fields.LIST.value === '__snapx_record_路'));
            for (const enabled of [false, true]) {
                vm.setCompilerOptions({enabled});
                vm.greenFlag();
                for (let i = 0; i < 15; i++) vm.runtime._step();
                vm.stopAll();
                assert.deepEqual(rows(vm).map(String), ['', '0', '3', '4']);
                const result = Object.values(vm.runtime.getTargetForStage().variables).find(v => v.name === '比较结果');
                assert.equal(String(result.value), '0');
            }
        }
        await assert.rejects(SnapXAstBridge.applyDslToProject(source, code.replace('路.清空( )', '路.清空(1)')), /不接受参数/);
    } finally {
        for (const vm of [source, reopened, native]) vm.quit();
    }
});

test('素材缺失时不导出残包，缺失或空文件不替换当前工程', async () => {
    const vm = new VM();
    try {
        vm.attachStorage(new Storage());
        await vm.loadProject(fs.readFileSync('static/calc.sb3'));
        const before = vm.toJSON();
        const stage = vm.runtime.getTargetForStage();
        const zip = await JSZip.loadAsync(fs.readFileSync(new URL('../../examples/slipstream/星隙航线.snapx', import.meta.url)));
        const scene = JSON.parse(await zip.file('scene.json').async('string'));
        const item = scene.targets.at(-1).costumes.at(-1);
        const name = `assets/${item.assetId}.${item.dataFormat}`;
        zip.remove(name);
        for (const empty of [false, true]) {
            if (empty) zip.file(name, new Uint8Array(0));
            const bytes = await zip.generateAsync({type: 'uint8array'});
            await assert.rejects(SnapXArchive.loadSnapXIntoVm(bytes, vm), /航电\/归航 素材缺失或为空/);
            assert.equal(vm.runtime.getTargetForStage(), stage);
            assert.equal(vm.toJSON(), before);
        }
        stage.getCostumes()[0].asset = null;
        await assert.rejects(SnapXArchive.exportSnapX(vm, SnapXAstBridge.projectToDsl(vm)), /素材未加载/);
    } finally {
        vm.quit();
    }
});

import {projectSnapshot} from '../snapx-project-snapshot.mjs';
const snapshot = (vm,edited) => projectSnapshot(vm,edited,marker);

for (const file of JSON.parse(process.env.SNAPX_PROJECTS || '[]').concat(
    'static/calc.sb3', 'static/minecraft.sb3', 'test/fixtures/monitor-variable.sb3')) {
    test(`修改源码后经 SnapX 与 SB3 两次重开：${file}`, async () => {
        const vm = new VM();
        const reopened = new VM();
        const native = new VM();
        try {
            for (const instance of [vm, reopened, native]) instance.attachStorage(new Storage());
            const original = fs.readFileSync(file);
            const expected = await resources(original);
            await vm.loadProject(original);
            const before = snapshot(vm, false);
            const code = SnapXAstBridge.projectToDsl(vm, {compactLists: true});
            const edited = code.replace('{', `{\n    当 绿旗被点击 {\n        等待(${marker})\n    }`);
            const archive = await SnapXArchive.exportSnapX(vm, edited);
            assert.deepEqual(await resources(await archive.arrayBuffer(), 'assets/'), expected, 'SnapX 素材');
            await SnapXArchive.loadSnapXIntoVm(archive, reopened);
            assert.deepEqual(snapshot(reopened, true), before, 'SnapX 重开');
            const sb3 = await exportSb3(reopened, 'arraybuffer');
            assert.deepEqual(await resources(sb3), expected, 'SB3 素材');
            await native.loadProject(sb3);
            assert.deepEqual(snapshot(native, true), before, 'SB3 重开');
        } finally {
            native.quit();
            reopened.quit();
            vm.quit();
        }
    });
}

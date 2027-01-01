import assert from 'node:assert/strict';
import {SNAPX_MENUS, resolveMenuValue, formatCanonicalEnum, listCanonicalMenuLabels, getMenuCompletionItems} from '../src/lib/snapx/snapx-menus.js';
import {SNAPX_CORE_SCHEMA, getCommandSchemaByName, getSlotMenu} from '../src/lib/snapx/snapx-schema.js';
import {SnapXAstBridge} from '../src/lib/snapx/snapx-ast-bridge.js';
import {SnapXDiagnostics} from '../src/lib/snapx/snapx-diagnostics.js';
import VM from 'scratch-vm';

const origStderr = process.stderr.write.bind(process.stderr);
const quiet = async fn => {
    process.stderr.write = () => true;
    try { return await fn(); } finally { process.stderr.write = origStderr; }
};

// 1. Menu domain separation & bidirectional mapping
assert.equal(SNAPX_MENUS.graphicEffect.kind, 'closed');
assert.equal(SNAPX_MENUS.gotoTarget.kind, 'mixed');
assert.equal(resolveMenuValue('graphicEffect', '.虚像').native, 'GHOST');
assert.equal(resolveMenuValue('graphicEffect', '"ghost"').native, 'GHOST');
assert.equal(resolveMenuValue('penParam', '.颜色').native, 'color'); // distinct from graphicEffect COLOR
assert.equal(resolveMenuValue('graphicEffect', '.颜色').native, 'COLOR');
assert.equal(resolveMenuValue('gotoTarget', '.随机位置').native, '_random_');
assert.equal(resolveMenuValue('touchingTarget', '.舞台边缘').native, '_edge_');
assert.equal(resolveMenuValue('stopOption', '.此脚本').native, 'this script');
assert.equal(resolveMenuValue('stopOption', '"该角色的其他脚本"').native, 'other scripts in sprite');
assert.equal(resolveMenuValue('keyOption', '.右箭头').native, 'right arrow');
assert.equal(resolveMenuValue('cloneTarget', '.自己').native, '_myself_');
assert.equal(formatCanonicalEnum('graphicEffect', 'BRIGHTNESS'), '.亮度');
assert.equal(formatCanonicalEnum('keyOption', 'up arrow'), '.上箭头');
assert.ok(listCanonicalMenuLabels('graphicEffect').includes('.虚像'));
assert.ok(getMenuCompletionItems('graphicEffect').some(i => i.insertText === '.亮度' && i.searchTerms.includes('ld')));

// 2. Minimal slot schema coverage
assert.equal(SNAPX_CORE_SCHEMA.length, 5);
assert.equal(getCommandSchemaByName('设置特效')?.id, 'looks.setEffect');
assert.equal(getSlotMenu('looks.setEffect', 'effect')?.kind, 'closed');
assert.equal(getCommandSchemaByName('替换列表项')?.id, 'list.replace');

// 3. Compile Swift-style Stage 1 features
const compileAndInspect = async code => quiet(async () => {
    const vm = new VM();
    try {
        await SnapXAstBridge.applyDslToProject(vm, code);
        const stage = vm.runtime.getTargetForStage();
        const sprite = vm.runtime.targets.find(t => !t.isStage);
        return {
            blocks: sprite?.blocks?._blocks || {},
            stageVars: Object.values(stage?.variables || {}),
            monitors: vm.runtime.getMonitorState()
        };
    } finally {
        vm.quit();
    }
});

const okCode = `舞台 {
    可见 变量 得分 = 0
}
角色 玩家 {
    变量 [最高 分数] = 0
    变量 a = 0
    变量 b = 0
    当 按下键(.右箭头) {
        [最高 分数] = 1
        [最高 分数] += 2
        [最高 分数] -= 1
        设置特效(.虚像, 20)
        设置旋转方式(.左右翻转)
        设置拖动模式(.可拖动)
        图层后移(2)
        移到最前()
        移到(.随机位置)
        克隆(.自己)
        如果 ((a > 0) && (b > 0) || (碰到(.舞台边缘))) {
            停止(.此脚本)
        }
    }
}`;
const okDiag = (SnapXDiagnostics.analyze(okCode).diagnostics || []).filter(d => d.severity === 'error');
assert.deepEqual(okDiag, [], 'Expected zero diagnostic errors for valid Stage 1 Swift syntax');

const res = await compileAndInspect(okCode);
assert.equal(res.monitors.get(res.stageVars.find(v => v.name === '得分').id)?.visible, true);
const bs = Object.values(res.blocks).filter(Boolean);
const find = op => bs.find(b => b.opcode === op);
assert.equal(find('event_whenkeypressed')?.fields?.KEY_OPTION?.value, 'right arrow');
assert.equal(find('looks_seteffectto')?.fields?.EFFECT?.value, 'GHOST');
assert.equal(find('motion_setrotationstyle')?.fields?.STYLE?.value, 'left-right');
assert.equal(find('sensing_setdragmode')?.fields?.DRAG_MODE?.value, 'draggable');
assert.equal(find('looks_goforwardbackwardlayers')?.fields?.FORWARD_BACKWARD?.value, 'backward');
assert.equal(find('looks_gotofrontback')?.fields?.FRONT_BACK?.value, 'front');
assert.equal(find('control_stop')?.fields?.STOP_OPTION?.value, 'this script');
assert.equal(find('motion_goto_menu')?.fields?.TO?.value, '_random_');
assert.equal(find('control_create_clone_of_menu')?.fields?.CLONE_OPTION?.value, '_myself_');
assert.equal(find('sensing_touchingobjectmenu')?.fields?.TOUCHINGOBJECTMENU?.value, '_edge_');
assert.ok(find('operator_and'), '&& must compile to operator_and');
assert.ok(find('operator_or'), '|| must compile to operator_or');
assert.ok(bs.some(b => b.opcode === 'data_setvariableto' && b.fields?.VARIABLE?.value === '最高 分数'));
assert.equal(bs.filter(b => b.opcode === 'data_changevariableby' && b.fields?.VARIABLE?.value === '最高 分数').length, 2);

// 4. Reject silent-trap inputs in BOTH diagnostics and compiler
const badCases = [
    ['x++', 'E020_UNSUPPORTED_INC_DEC'],
    ['x *= 2', 'E021_UNSUPPORTED_COMPOUND_ASSIGN'],
    ['退出重复', 'E022_UNSUPPORTED_BREAK'],
    ['返回 x + 1', 'E023_INVALID_RETURN'],
    ['设置特效(.光照, 10)', 'E024_INVALID_ENUM'],
    ['停止(.不存在)', 'E024_INVALID_ENUM']
];
for (const [stmt, codeId] of badCases) {
    const src = `角色 A {\n    当 绿旗被点击 {\n        ${stmt}\n    }\n}`;
    const ds = SnapXDiagnostics.analyze(src).diagnostics || [];
    assert.ok(ds.some(d => d.code === codeId), `Expected ${codeId} for ${stmt}, got ${JSON.stringify(ds)}`);
    await assert.rejects(() => compileAndInspect(src), `Compiler must reject ${stmt}`);
}

// Reject unknown dot-enum key (plain letter keys must be quoted "w")
const badKeySrc = '角色 A {\n    当 按下键(.w) {\n        显示()\n    }\n}';
const badKeyDs = SnapXDiagnostics.analyze(badKeySrc).diagnostics || [];
assert.ok(badKeyDs.some(d => d.code === 'E024_INVALID_ENUM'), 'Expected E024_INVALID_ENUM for 按下键(.w)');
await assert.rejects(() => compileAndInspect(badKeySrc), 'Compiler must reject 按下键(.w)');

console.log('PASS snapx-swift-stage1.test.js');

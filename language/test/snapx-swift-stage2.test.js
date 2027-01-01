import {formatSnapXCode} from '../src/lib/snapx/snapx-formatter.js';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import {formatToSwiftCanonical} from '../src/lib/snapx/snapx-printer.js';
import {buildSymbolIndex, inferSlotContext, getContextualCompletions} from '../src/lib/snapx/snapx-completion-engine.js';
import {SnapXAstBridge} from '../src/lib/snapx/snapx-ast-bridge.js';
import {SnapXDiagnostics} from '../src/lib/snapx/snapx-diagnostics.js';
import {expandFunctions} from '../src/lib/snapx/snapx-functions.js';
import VM from 'scratch-vm';

const origStderr = process.stderr.write.bind(process.stderr);
const quiet = async fn => {
    process.stderr.write = () => true;
    try { return await fn(); } finally { process.stderr.write = origStderr; }
};

// 1. Swift canonical printer: converts legacy Mandelbrot & GOI style without losing strings/shadowed params
const legacySample = `舞台 {
    变量: "score" = 0 [可见]
    变量: "raw" = "0"
    列表: "奖励" = [10, 20, 30]
}
角色 玩家 {
    当 按下键("up arrow") {
        设置变量("score", 0)
        改变变量("score", 1)
        改变变量("score", -2)
        设置变量("PLAYER X", ([PLAYER X] + 5))
        设置特效("GHOST", 20)
        设置旋转方式("left-right")
        设置拖动模式("draggable")
        移到最("front")
        移动图层("backward", 2)
        移到("_random_")
        克隆("_myself_")
        如果 (([score] = "0") 且 (碰到("_edge_"))) {
            停止("this script")
        }
    }
    定义 测试(x) [不刷新屏幕] {
        设置变量("x", (x + [x]))
        说(属性("x position", "_stage_"))
    }
}`;

const swift1 = formatToSwiftCanonical(legacySample);
const swift2 = formatToSwiftCanonical(swift1);
assert.equal(swift1, swift2, 'Canonical printer must be idempotent');
assert.ok(swift1.includes('可见 变量 score = 0'), swift1);
assert.ok(swift1.includes('变量 raw = "0"'), 'Must preserve string "0"');
assert.ok(swift1.includes('当 按下键(.上箭头) {'), swift1);
assert.ok(swift1.includes('score = 0'), swift1);
assert.ok(swift1.includes('score += 1'), swift1);
assert.ok(swift1.includes('score -= 2'), swift1);
assert.ok(swift1.includes('[PLAYER X] = [PLAYER X] + 5'), swift1);
assert.ok(swift1.includes('设置特效(.虚像, 20)'), swift1);
assert.ok(swift1.includes('设置旋转方式(.左右翻转)'), swift1);
assert.ok(swift1.includes('设置拖动模式(.可拖动)'), swift1);
assert.ok(swift1.includes('移到最前()'), swift1);
assert.ok(swift1.includes('图层后移(2)'), swift1);
assert.ok(swift1.includes('移到(.随机位置)'), swift1);
assert.ok(swift1.includes('克隆(.自己)'), swift1);
assert.ok(swift1.includes('如果 score == "0" 且 碰到(.舞台边缘) {'), swift1);
assert.ok(swift1.includes('停止(.此脚本)'), swift1);
assert.ok(swift1.includes('不刷新 定义 测试(x) {'), swift1);
assert.ok(swift1.includes('[x] = x + [x]'), 'Must NOT drop brackets on shadowed variable [x]');
assert.ok(swift1.includes('读取属性(.舞台, .x坐标)'), swift1);

// 2. Real GOI 2-Player sample: zero leaked English enums in canonical output
const goiPath = '/private/tmp/sx-goi-hunt/shared/goi-split-out/角色/2-Player.snapx';
if (fs.existsSync(goiPath)) {
    const goiRaw = fs.readFileSync(goiPath, 'utf8');
    const goiSwift = formatToSwiftCanonical(goiRaw);
    assert.ok(!goiSwift.includes('停止("this script")'), 'GOI canonical output must not leak this script');
    assert.ok(!goiSwift.includes('停止("other scripts in sprite")'), 'GOI canonical output must not leak other scripts in sprite');
    const legacySetCount = (goiRaw.match(/设置变量\(/g) || []).length;
    const swiftSetCount = (goiSwift.match(/设置变量\(/g) || []).length;
    assert.ok(swiftSetCount < legacySetCount * 0.05, `Expected 设置变量 to drop sharply: ${legacySetCount} -> ${swiftSetCount}`);
    const legacyChgCount = (goiRaw.match(/改变变量\(/g) || []).length;
    const swiftChgCount = (goiSwift.match(/改变变量\(/g) || []).length;
    assert.ok(swiftChgCount < legacyChgCount * 0.05, `Expected 改变变量 to drop sharply: ${legacyChgCount} -> ${swiftChgCount}`);
}

// 3. Compile Swift Stage 2 features (member list ops, bracketed subscript, 读取属性, 不刷新 定义, paren-less 如果/重复)
const stage2Code = `舞台 {
    可见 变量 得分 = 0
    列表 奖励 = [10, 20]
    列表 [count list] = [1, 2, 3]
}
角色 玩家 {
    当 按下键(.右箭头) {
        奖励.追加(30)
        奖励.插入(1, 5)
        奖励.删除(2)
        [count list][1] = 99
        如果 按下键(.右箭头) 且 奖励.长度 > 0 {
            得分 = 读取属性(.舞台, .背景编号)
            得分 += 奖励.包含(30)
            得分 += 奖励.查找(30)
        }
        重复 3 {
            得分 += 1
        }
        奖励.清空()
    }
    不刷新 定义 计算(n) {
        [n] = n + 1
    }
}`;
await quiet(async () => {
    const vm = new VM();
    try {
        await SnapXAstBridge.applyDslToProject(vm, stage2Code);
        const sprite = vm.runtime.targets.find(t => !t.isStage);
        const bs = Object.values(sprite.blocks._blocks).filter(Boolean);
        assert.ok(bs.some(b => b.opcode === 'data_addtolist' && b.fields?.LIST?.value === '奖励'));
        assert.ok(bs.some(b => b.opcode === 'data_insertatlist' && b.fields?.LIST?.value === '奖励'));
        assert.ok(bs.some(b => b.opcode === 'data_deleteoflist' && b.fields?.LIST?.value === '奖励'));
        assert.ok(bs.some(b => b.opcode === 'data_deletealloflist' && b.fields?.LIST?.value === '奖励'));
        assert.ok(bs.some(b => b.opcode === 'data_replaceitemoflist' && b.fields?.LIST?.value === 'count list'));
        assert.ok(bs.some(b => b.opcode === 'data_lengthoflist' && b.fields?.LIST?.value === '奖励'));
        assert.ok(bs.some(b => b.opcode === 'data_listcontainsitem' && b.fields?.LIST?.value === '奖励'));
        assert.ok(bs.some(b => b.opcode === 'data_itemnumoflist' && b.fields?.LIST?.value === '奖励'));
        assert.ok(bs.some(b => b.opcode === 'sensing_of' && b.fields?.PROPERTY?.value === 'backdrop #'));
        assert.ok(bs.some(b => b.opcode === 'sensing_of_object_menu' && b.fields?.OBJECT?.value === '_stage_'));
        assert.ok(bs.some(b => b.opcode === 'control_repeat'));
        const proto = bs.find(b => b.opcode === 'procedures_prototype');
        assert.equal(proto?.mutation?.warp, 'true', '不刷新 定义 must set warp=true');
        const ifb = bs.find(b => b.opcode === 'control_if');
        const cond = sprite.blocks._blocks[ifb.inputs.CONDITION.block];
        assert.equal(cond?.opcode, 'operator_and', 'Paren-less `如果 按下键(.右箭头) 且 ...` must parse whole condition');
    } finally {
        vm.quit();
    }
});

// 4. Reject invalid `当 得分 > 10 {` (must only allow 响度 / 计时器)
await assert.rejects(() => quiet(async () => {
    const vm = new VM();
    try {
        await SnapXAstBridge.applyDslToProject(vm, '角色 A {\n    当 得分 > 10 {\n        显示()\n    }\n}');
    } finally {
        vm.quit();
    }
}));

// 5. SlotContext + SymbolIndex dynamic completion tests
const fakeVm = {
    runtime: {
        getTargetForStage: () => ({
            isStage: true, isOriginal: true, getName: () => 'Stage',
            getCostumes: () => [{name: '夜空'}],
            broadcasts: {b1: '开始游戏'},
            variables: {v1: {name: '得分', type: ''}, l1: {name: '奖励', type: 'list'}}
        }),
        targets: [
            {isStage: false, isOriginal: true, getName: () => '玩家', getCostumes: () => [{name: '奔跑'}], getSounds: () => [{name: '跳跃'}], variables: {v2: {name: '速度', type: ''}}},
            {isStage: false, isOriginal: true, getName: () => '敌人', getCostumes: () => [{name: '巡逻'}], getSounds: () => [], variables: {}}
        ]
    }
};
const sym = buildSymbolIndex(fakeVm, '玩家', '变量 新变量 = 0\n');
assert.ok(sym.variables.includes('新变量'), 'Must include unsaved source declarations');
assert.ok(sym.variables.includes('速度'));
assert.deepEqual(sym.costumes, ['奔跑']);

const c1 = getContextualCompletions('设置特效(ld', sym);
assert.equal(c1.context.kind, 'argument');
assert.equal(c1.items[0]?.insertText, '.亮度', 'Pinyin prefix ld must hit .亮度 first');

const c2 = getContextualCompletions('设置特效(ghost', sym);
assert.equal(c2.items[0]?.insertText, '.虚像', 'English searchTerm ghost must insert Chinese .虚像');

const c3 = getContextualCompletions('移到(.', sym);
assert.ok(c3.items.some(i => i.insertText === '.鼠标指针'));
assert.ok(c3.items.some(i => i.insertText === '.随机位置'));
assert.ok(!c3.items.some(i => i.insertText === '.舞台边缘'), 'gotoTarget must NOT suggest .舞台边缘');

const c4 = getContextualCompletions('移到("', sym);
assert.ok(c4.items.some(i => i.insertText === '"玩家"'));
assert.ok(c4.items.some(i => i.insertText === '"敌人"'));

const c5 = getContextualCompletions('奖励.', sym);
assert.equal(c5.context.kind, 'member');
assert.ok(c5.items.some(i => i.label === '追加'));
assert.ok(c5.items.some(i => i.label === '长度'));

const c6 = getContextualCompletions('换成造型("', sym);
assert.deepEqual(c6.items.map(i => i.insertText), ['"奔跑"']);

console.log('PASS snapx-swift-stage2.test.js');

// 6. Stage 3 boundary fixes regression: `否则 如果` chain, paren-less `等待直到`, duplicate var/list diagnostics
const elseIfCode = `舞台 {
    可见 变量 mode = 0
}
角色 测试 {
    当 绿旗被点击 {
        等待直到 mode == 1
        如果 mode == 1 {
            说("one")
        } 否则 如果 mode == 2 {
            说("two")
        } 否则 {
            说("other")
        }
    }
}`;
await quiet(async () => {
    const vm = new VM();
    try {
        await SnapXAstBridge.applyDslToProject(vm, elseIfCode);
        const sprite = vm.runtime.targets.find(t => !t.isStage);
        const bs = sprite.blocks._blocks;
        const wu = Object.values(bs).find(b => b && b.opcode === 'control_wait_until');
        assert.ok(wu && bs[wu.inputs.CONDITION?.block]?.opcode === 'operator_equals', 'Paren-less 等待直到 must compile condition into CONDITION slot');
        const outerIf = Object.values(bs).find(b => b && b.opcode === 'control_if_else' && b.parent === wu.id);
        assert.ok(outerIf, 'Expected outer control_if_else');
        const innerIf = bs[outerIf.inputs.SUBSTACK2?.block];
        assert.equal(innerIf?.opcode, 'control_if_else', '否则 如果 must compile as nested control_if_else, NOT unconditional else');
        const innerCond = bs[innerIf.inputs.CONDITION?.block];
        assert.equal(innerCond?.opcode, 'operator_equals', '否则 如果 must keep its condition');
        const elseSay = bs[innerIf.inputs.SUBSTACK2?.block];
        assert.equal(elseSay?.opcode, 'looks_say', 'Final 否则 must attach to inner else-if');
    } finally {
        vm.quit();
    }
});

// Verify runtime behavior of `否则 如果` chain when mode=1, mode=2, mode=3
const elseIfRuntime = `舞台 {
    变量 mode = 0
    变量 out = ""
}
角色 测试 {
    当 绿旗被点击 {
        如果 mode == 1 {
            out = "one"
        } 否则 如果 mode == 2 {
            out = "two"
        } 否则 {
            out = "other"
        }
    }
}`;
for (const [m, expect] of [[1, 'one'], [2, 'two'], [3, 'other']]) {
    await quiet(async () => {
        const vm = new VM();
        try {
            await SnapXAstBridge.applyDslToProject(vm, elseIfRuntime);
            const stage = vm.runtime.getTargetForStage();
            Object.values(stage.variables).find(v => v.name === 'mode').value = m;
            vm.greenFlag();
            for (let i = 0; i < 5; i++) vm.runtime._step();
            assert.equal(Object.values(stage.variables).find(v => v.name === 'out').value, expect, `mode=${m} should yield ${expect}`);
        } finally {
            vm.quit();
        }
    });
}

// Verify duplicate variable & list declarations emit E025_DUPLICATE_VAR
const dupVarSrc = `舞台 {\n    可见 变量 score = 0\n    可见 变量 score = 1\n    列表 items = []\n    列表 "items" = []\n}`;
const dupDs = (SnapXDiagnostics.analyze(dupVarSrc).diagnostics || []).filter(d => d.code === 'E025_DUPLICATE_VAR');
assert.equal(dupDs.length, 2, `Expected 2 E025_DUPLICATE_VAR diagnostics, got ${JSON.stringify(dupDs)}`);

// Verify same variable name in DIFFERENT targets (Stage vs Sprite) is NOT flagged as duplicate
const crossTargetSrc = `舞台 {\n    变量 hp = 10\n}\n角色 玩家 {\n    变量 hp = 5\n}`;
const crossDs = (SnapXDiagnostics.analyze(crossTargetSrc).diagnostics || []).filter(d => d.code === 'E025_DUPLICATE_VAR');
assert.equal(crossDs.length, 0, 'Same var name in Stage and Sprite must not be flagged as duplicate');

// Verify stripTrailingComment appears only once in snapx-ast-bridge.js
const bridgeSrc = fs.readFileSync(new URL('../src/lib/snapx/snapx-ast-bridge.js', import.meta.url), 'utf8');
assert.equal((bridgeSrc.match(/static stripTrailingComment\(/g) || []).length, 1, 'stripTrailingComment must not be duplicated');

// 7. Regression tests for all 8 Astra audit findings (P0 x1, P1 x4, P2 x3)
// P0 #1: canonicalScriptKey collision on string contents MUST NOT reuse stale block
await quiet(async () => {
    const vm = new VM();
    try {
        const s1 = '角色 A {\n    当 绿旗被点击 {\n        说("例：(a==b)且")\n    }\n}';
        const s2 = '角色 A {\n    当 绿旗被点击 {\n        说("例：a==b且")\n    }\n}';
        await SnapXAstBridge.applyDslToProject(vm, s1);
        await SnapXAstBridge.applyDslToProject(vm, s2);
        const sprite = vm.runtime.targets.find(t => !t.isStage);
        const say = Object.values(sprite.blocks._blocks).find(b => b && b.opcode === 'looks_say');
        const txt = sprite.blocks._blocks[say.inputs.MESSAGE.block];
        assert.equal(txt?.fields?.TEXT?.value, '例：a==b且', 'String edit must update VM block, never reuse stale block');
    } finally {
        vm.quit();
    }
});

// P1 #2: List dynamic subscript L[i] must NOT collapse into variable Li
assert.equal(formatToSwiftCanonical('    说(L[i])').trim(), '说(L[i])');
assert.equal(formatToSwiftCanonical('    说([count list][i])').trim(), '说([count list][i])');
assert.equal(formatToSwiftCanonical('    说([score])').trim(), '说(score)');

// P1 #3: Never strip call parens on `非(a == b)`, never alter `[a=b]`, never alter strings
assert.equal(formatToSwiftCanonical('    如果 非(a == b) {').trim(), '如果 非(a == b) {');
assert.equal(formatToSwiftCanonical('    说([a=b])').trim(), '说([a=b])');
assert.equal(formatToSwiftCanonical('    说("例：(a==b)且")').trim(), '说("例：(a==b)且")');
assert.equal(formatToSwiftCanonical('    说("x = 1")').trim(), '说("x = 1")');

// P1 #4: `属性(...)` with nested call, paren in string, and prototype property key `constructor`
assert.equal(formatToSwiftCanonical('    说(属性("x position", 连接("A", [i])))').trim(), '说(读取属性(连接("A", i), .x坐标))');
assert.equal(formatToSwiftCanonical('    说(属性("大小", "A)B"))').trim(), '说(读取属性("A)B", "大小"))');
assert.equal(formatToSwiftCanonical('    说(属性("constructor", "猫"))').trim(), '说(读取属性("猫", "constructor"))');

// P1 #5: `migrate` must not leave `dstRoot` behind when validation fails
import {project} from '../snapx-project.mjs';
import os from 'node:os';
import path from 'node:path';
{
    const badRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'sx-mig-bad-'));
    const badDst = path.join(badRoot, 'out-bad');
    fs.writeFileSync(path.join(badRoot, 'project.json'), JSON.stringify({title: 'bad', sources: ['舞台.snapx'], targets: [{name: 'Stage', costumes: [{name: 'bg', file: 'assets/bg.svg', rotationCenterX: 1, rotationCenterY: 1}]}]}));
    fs.mkdirSync(path.join(badRoot, 'assets'));
    fs.writeFileSync(path.join(badRoot, 'assets/bg.svg'), '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 2 2"><rect width="2" height="2"/></svg>');
    fs.writeFileSync(path.join(badRoot, '舞台.snapx'), '舞台 {\n    当 绿旗被点击 {\n        x++\n    }\n}\n');
    let threw = false;
    try { await quiet(() => project('migrate', badRoot, badDst)); } catch { threw = true; }
    assert.ok(threw, 'Invalid migrate must throw');
    assert.equal(fs.existsSync(badDst), false, 'Failed migrate must NOT leave behind published dstRoot');
    fs.rmSync(badRoot, {recursive: true, force: true});
}

// P2 #6: `E024_INVALID_ENUM` must catch `[i]` in closed enum slots (matching compiler)
{
    const ds = (SnapXDiagnostics.analyze('角色 A {\n    当 绿旗被点击 {\n        设置特效([i], 2)\n    }\n}').diagnostics || []);
    assert.ok(ds.some(d => d.code === 'E024_INVALID_ENUM'), 'Expected E024_INVALID_ENUM for 设置特效([i], 2)');
}

// P2 #7: `E024_INVALID_ENUM` must catch `按下键(.不存在)` in expressions too
{
    const ds = (SnapXDiagnostics.analyze('角色 A {\n    当 绿旗被点击 {\n        说(按下键(.不存在))\n    }\n}').diagnostics || []);
    assert.ok(ds.some(d => d.code === 'E024_INVALID_ENUM'), 'Expected E024_INVALID_ENUM for 说(按下键(.不存在))');
    // And must NOT false-positive on string literal containing `按下键(.不存在)`
    const okDs = (SnapXDiagnostics.analyze('角色 A {\n    当 绿旗被点击 {\n        说("按下键(.不存在)")\n    }\n}').diagnostics || []);
    assert.equal(okDs.filter(d => d.code === 'E024_INVALID_ENUM').length, 0);
}

// P2 #8: Completion engine must JSON-escape sprite/resource names containing quotes/backslashes
{
    const escVm = {
        runtime: {
            getTargetForStage: () => ({isStage: true, isOriginal: true, getName: () => 'Stage', getCostumes: () => [], broadcasts: {b1: 'a"b'}, variables: {}}),
            targets: [{isStage: false, isOriginal: true, getName: () => '猫"A', getCostumes: () => [{name: 'c\\1"'}], getSounds: () => [], variables: {}}]
        }
    };
    const escSym = buildSymbolIndex(escVm, '猫"A', '');
    const rTarget = getContextualCompletions('移到(', escSym);
    assert.ok(rTarget.items.some(i => i.insertText === JSON.stringify('猫"A')), `Got ${JSON.stringify(rTarget.items)}`);
    const rCostume = getContextualCompletions('换成造型(', escSym);
    assert.ok(rCostume.items.some(i => i.insertText === JSON.stringify('c\\1"')), `Got ${JSON.stringify(rCostume.items)}`);
    const rBc = getContextualCompletions('广播(', escSym);
    assert.ok(rBc.items.some(i => i.insertText === JSON.stringify('a"b')), `Got ${JSON.stringify(rBc.items)}`);
}


// Quoted proc name containing parens must NOT confuse active shadowed param tracking
{
    const src = '角色 A {\n    定义 "foo (bar)"(x) [不刷新屏幕] {\n        设置变量("x", [x])\n    }\n}';
    const out = formatToSwiftCanonical(src);
    assert.ok(out.includes('不刷新 定义 "foo (bar)"(x) {'), out);
    assert.ok(out.includes('[x] = [x]'), out);
}
// Inline comment whitespace preservation
assert.equal(formatToSwiftCanonical('    设置变量("a", "b)c") // 注释'), '    a = "b)c" // 注释');
// OR-inside-AND precedence preservation
assert.equal(formatToSwiftCanonical('    如果 (((a = 1) 或 (b = 2)) 且 (c = 3)) {').trim(), '如果 ((a == 1) 或 (b == 2)) 且 c == 3 {');

// Function expansion must not treat @ inside serialized string data as a call.
// The bracketed name also contains an apostrophe, which used to make the
// subscript pass rewrite later `[...]` data inside the same string.
{
    const payload = '"prefix @not_a_call [literal] granny\\\'s garden"';
    const src = `舞台 {\n    变量 [granny's garden] = ${payload}\n}\n角色 A {\n    当 绿旗被点击 {\n        说(@echo(1))\n    }\n}`;
    const out = expandFunctions(src);
    assert.ok(out.includes(`变量 [granny's garden] = ${payload}`), out);
    assert.ok(!out.includes('列表项(literal'), out);
}


// Extra deep-check regressions (varDecl comments, 可见 列表, block comments, single-line else-if, fullwidth E024, 读取属性 completion, migrate self-nest)
await quiet(async () => {
    const vm = new VM();
    try {
        await SnapXAstBridge.applyDslToProject(vm, '舞台 {\n    可见 变量 score = 0 // 初始得分\n    可见 列表 items = [1, 2]\n}\n角色 A {\n    当 绿旗被点击 {\n        显示()\n    }\n}');
        const st = vm.runtime.getTargetForStage();
        const v = Object.values(st.variables).find(x => x.name === 'score');
        const l = Object.values(st.variables).find(x => x.name === 'items' && x.type === 'list');
        assert.equal(v?.value, 0);
        assert.equal(vm.runtime.getMonitorState().get(v.id)?.visible, true);
        assert.equal(vm.runtime.getMonitorState().get(l.id)?.visible, true);
    } finally { vm.quit(); }
});
{
    const src = '角色 A {\n    定义 foo(x) {\n        /* }\n        设置变量("x", 1) */\n        设置变量("x", [x])\n    }\n}';
    const out = formatToSwiftCanonical(src);
    assert.ok(out.includes('设置变量("x", 1) */'), out);
    assert.ok(out.includes('[x] = [x]'), out);
}
await quiet(async () => {
    const vm = new VM();
    try {
        await SnapXAstBridge.applyDslToProject(vm, '舞台 {\n    变量 a = 2\n    变量 r = ""\n}\n角色 T {\n    当 绿旗被点击 {\n        如果 a == 1 { r = "1" } 否则 如果 a == 2 { r = "2" } 否则 { r = "3" }\n    }\n}');
        vm.greenFlag(); for (let i = 0; i < 6; i++) vm.runtime._step();
        assert.equal(String(Object.values(vm.runtime.getTargetForStage().variables).find(v => v.name === 'r').value), '2');
    } finally { vm.quit(); }
});
assert.ok((SnapXDiagnostics.analyze('角色 A {\n    当 绿旗被点击 {\n        如果 （按下键（.w）） {\n            显示()\n        }\n    }\n}').diagnostics || []).some(d => d.code === 'E024_INVALID_ENUM'));
{
    const r = getContextualCompletions('读取属性(', { sprites: ['Player'], lists: [], costumes: [], sounds: [], broadcasts: [] });
    assert.equal(r.context.kind, 'argument');
    assert.ok(r.items.some(i => i.insertText === '"Player"'));
}
{
    const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'sx-mig-in-'));
    fs.mkdirSync(path.join(tmp, 'assets'));
    fs.writeFileSync(path.join(tmp, 'assets/bg.svg'), '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 2 2"><rect width="2" height="2"/></svg>');
    fs.writeFileSync(path.join(tmp, '舞台.snapx'), '舞台 {\n    变量: "a" = 0\n}\n');
    fs.writeFileSync(path.join(tmp, 'project.json'), JSON.stringify({title:'t', sources:['舞台.snapx'], targets:[{name:'Stage', costumes:[{name:'bg', file:'assets/bg.svg', rotationCenterX:1, rotationCenterY:1}]}]}));
    let rejected = false;
    try { await project('migrate', tmp, path.join(tmp, 'sub-out')); } catch { rejected = true; }
    fs.rmSync(tmp, { recursive: true, force: true });
    assert.ok(rejected);
}

console.log('PASS all 8 Astra audit regressions');


// 3. Stage 3 polish: formatter safety on Chinese Swift, inline block comments, -=, &&/||, else-if, [a=b]
{
    const sample = `舞台 {
    可见 变量 得分 = 0
    隐藏 列表 轨迹 = []
    不刷新 定义 画线(x, y) {
        如果 x==0&&y!=-1 {
            得分-=1
            [PLAYER X]-=2
            [a=b] = [c+d]
            轨迹.追加(x)
            设置特效(.虚像,50)
            移动(10)/* keep */
        } 否则 如果 x<=10||y>=20 {
            等待直到 按下键(.右箭头)
            读取属性("Player",.x坐标)
        } 否则 {
            停止(.此脚本)
        }
    }
}`;
    const once = formatSnapXCode(sample);
    assert.equal(formatSnapXCode(once), once, 'Swift formatter must be idempotent');
    assert.ok(once.includes('得分 -= 1'), once);
    assert.ok(once.includes('[PLAYER X] -= 2'), once);
    assert.ok(once.includes('[a=b] = [c+d]'), once);
    assert.ok(once.includes('如果 x == 0 && y != -1 {'), once);
    assert.ok(once.includes('} 否则 如果 x <= 10 || y >= 20 {'), once);
    assert.ok(once.includes('移动(10) /* keep */'), once);
    assert.ok(once.includes('读取属性("Player", .x坐标)'), once);
    assert.ok(!once.includes('{\n\n'), 'Must not insert blank line right after {');
}

// 4. Tight diagnostic spans for E020–E025 (used by desktop Quick Fix)
{
    const report = SnapXDiagnostics.analyze(`舞台 {
    变量 得分 = 0
    变量 得分 = 1
}
角色 A {
    当 绿旗被点击 {
        得分++
        得分 *= 2
        设置特效(.不存在, 10)
        如果 按下键(.w) {
            停止(.不存在)
        }
    }
}`);
    const dup = report.diagnostics.find(d => d.code === 'E025_DUPLICATE_VAR');
    assert.equal(dup.length, '得分'.length);
    const inc = report.diagnostics.find(d => d.code === 'E020_UNSUPPORTED_INC_DEC');
    assert.ok(inc.column > 1 && inc.length === '得分++'.length);
    const badKey = report.diagnostics.find(d => d.code === 'E024_INVALID_ENUM' && d.message.includes('.w'));
    assert.ok(badKey.column > 1 && badKey.length === 2);
}

console.log('stage2+3 formatter/diagnostics checks ok');

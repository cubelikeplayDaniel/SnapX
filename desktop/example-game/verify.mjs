import {readFileSync} from 'node:fs';
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {createRequire} from 'node:module';
import {SnapXAstBridge as bridge} from '../../../SnapX/scratch-gui/src/lib/snapx/snapx-ast-bridge.js';
import {exportSb3} from '../../../SnapX/scratch-gui/src/lib/snapx/safe-sb3-write.js';
const requireGUI = createRequire(new URL('../../../SnapX/scratch-gui/package.json',import.meta.url));
const VM = requireGUI('scratch-vm');
const Storage = requireGUI('@turbowarp/scratch-storage');
const JSZip = requireGUI('@turbowarp/jszip');
const read = name => readFileSync(new URL(name, import.meta.url));
const source = JSON.parse(read('sources.json'));
const starter = read('starter.sb3');
const zip = await JSZip.loadAsync(starter, {checkCRC32:true});
const blank = JSON.parse(await zip.file('project.json').async('string'));
const code = Object.values(source).join('\n');
function newVM() {
    const vm = new VM();
    vm.attachStorage(new Storage());
    return vm;
}
const vm = newVM();
const validate = requireGUI('scratch-parser');
const parse = bytes => new Promise((resolve, reject) =>
    validate(Buffer.from(bytes), false, error => error ? reject(error) : resolve()));
assert.deepEqual(blank.targets.map(t => t.name), Object.keys(source));
assert.deepEqual(blank.monitors, []);
assert.deepEqual(blank.extensions, []);
assert.deepEqual(bridge.parseTargetSections(code).map(t => t.isStage ? 'Stage' : t.name), Object.keys(source));
for (const t of blank.targets) {
    assert.deepEqual(t.blocks, {});
    assert.deepEqual(t.comments, {});
    assert.deepEqual(t.broadcasts, {});
    assert.equal(source[t.name], read('src/' + t.name + '.snapx').toString('utf8'));
    assert(t.costumes[t.currentCostume]);
    for (const asset of [...t.costumes, ...t.sounds]) {
        const bytes = await zip.file(asset.md5ext).async('nodebuffer');
        assert.equal(createHash('md5').update(bytes).digest('hex'), asset.assetId);
        if (asset.dataFormat === 'wav') {
            assert.equal(bytes.readUInt32LE(24), asset.rate);
            assert.equal(bytes.length, 44 + 2 * asset.sampleCount);
        } else {
            assert.equal(asset.dataFormat, 'svg');
            assert.doesNotMatch(bytes.toString(), /<(text|script|image|foreignObject)\b/i);
        }
    }
}
await parse(starter);
const layers = new Map(blank.targets.map(t => [t.isStage ? null : t.name, t.layerOrder]));
let compiled;
try {
    await vm.loadProject(starter);
    await bridge.applyDslToProject(vm, code);
    bridge.checkImplicitReads(vm);
    compiled = await exportSb3(vm, 'arraybuffer', layers);
} finally {
    vm.quit();
}
await parse(compiled);
const built = await JSZip.loadAsync(compiled, {checkCRC32:true});
const scene = JSON.parse(await built.file('project.json').async('string'));
assert.deepEqual(scene.extensions, []);
assert.deepEqual(scene.monitors, []);
assert.deepEqual(scene.targets.map(t => t.name), Object.keys(source));
for (const f of Object.keys(zip.files)) {
    if (f === 'project.json') continue;
    assert.deepEqual(await built.file(f).async('nodebuffer'), await zip.file(f).async('nodebuffer'), f);
}
const blocks = scene.targets.flatMap(t => Object.values(t.blocks));
for (const b of blocks) assert.match(b.opcode, /^(motion|looks|sound|event|sensing|control|data|operator|procedures)_/);
console.log('PASS 纯素材包、分体映射、SnapX 编译、Scratch 解析及素材往返：',
    scene.targets.length, '个目标，', blocks.length, '个积木对象。');

// Replay the serialized result in a fresh VM. Inputs only; no game-state writes or physics mocks.
async function replay(enabled) {
    const player = newVM();
    try {
        player.setCompilerOptions({enabled});
        await player.loadProject(compiled);
        const rt = player.runtime;
        const sprite = name => rt.getSpriteTargetByName(name);
        const variables = Object.fromEntries(Object.values(rt.getTargetForStage().variables).map(v => [v.name, v]));
        // The native set-variable input may store a numeric literal as text after SB3 reload.
        const value = name => name === '状态' ? variables[name].value : Number(variables[name].value);
        const key = (key, isDown) => player.postIOData('keyboard', {key, isDown});
        const tick = (n=1) => { for (let i=0; i<n; ++i) rt._step(); };
        const tap = name => { key(name,true); tick(); key(name,false); };
        const boat = sprite('猫船'), coin = sprite('金币'), pin = sprite('潮标');
        const units = sprite('个位'), tens = sprite('十位'), board = sprite('航牌'), button = sprite('开航键');
        const display = () => 10 * tens.currentCostume + units.currentCostume;
        function reset() {
            player.greenFlag(); tick(2);
            assert.equal(value('状态'),'待航');
            assert.equal(boat.x,0);
            assert(button.visible && !units.visible && !tens.visible && !coin.visible);
            assert.equal(board.currentCostume,4);
        }
        function start() {
            assert.equal(value('状态'),'航行');
            assert.deepEqual([value('得分'),value('爱心'),boat.x,coin.x,coin.y],[0,3,0,0,108]);
            assert(coin.visible && pin.visible && !button.visible && units.visible && tens.visible);
            assert.equal(display(),0);
        }
        reset();
        tap(' '); start();
        key('ArrowLeft',true);
        for (const x of [-2,-6,-12,-20,-28]) { tick(); assert.equal(boat.x,x); }
        key('ArrowLeft',false); tick(2); assert.equal(boat.x,-28);
        key('d',true); tick(35); assert.equal(boat.x,188);
        // Reach each rail before the next spawn. Its limits are frozen at spawn, not at inspection.
        key('a',true); tick(14); assert.equal(boat.x,188);
        assert.equal(coin.y,108);
        assert.equal(value('右限'),188);
        assert(coin.x <= 124 && coin.x >= -36);
        key('d',false); tick(56); assert.equal(boat.x,-188);
        key('a',false);
        assert.equal(coin.y,108);
        assert.equal(value('左限'),-188);
        assert(coin.x >= -124 && coin.x <= 36);
        reset();
        key(' ',true); tick(); start(); tick(41);
        assert.equal(display(),0);
        tick();
        assert.deepEqual([display(),value('爱心'),sprite('浪花').currentCostume],[1,3,0]);
        assert(!coin.visible && !pin.visible && sprite('浪花').visible);
        for (const lives of [2,1,0]) {
            tick(56);
            assert.deepEqual([display(),value('爱心'),board.currentCostume],[1,lives,lives]);
            assert.equal(sprite('浪花').currentCostume,1);
        }
        tick(14); assert.equal(value('状态'),'返港');
        assert.equal(board.currentCostume,5);
        assert.deepEqual([tens.size,units.size,tens.x,units.x],[160,160,-21,21]);
        assert(button.visible && !pin.visible && !coin.visible);
        tick(20); assert.equal(value('状态'),'返港');
        key(' ',false); tick(); tap(' '); start();
        // Catch threshold is strict: a stationary offset of 38 misses, 36 scores.
        for (const [offset,points] of [[38,0],[36,1]]) {
            reset(); tap(' '); start();
            key('ArrowRight',true); tick(6); key('ArrowRight',false); tick();
            if (offset === 38) tap('ArrowRight'); else tick();
            tick(34);
            assert.deepEqual([boat.x,display(),value('爱心')],[offset,points,2+points]);
        }
        reset();
        rt.startHats('event_whenthisspriteclicked',null,button); tick(); start();
        // Wait 12 ticks after every spawn, then steer by watching the actual coin and ship.
        for (let score=0; score<30; score++) {
            const origin=boat.x, goal=coin.x;
            assert(coin.visible && pin.visible);
            assert.equal(pin.x,goal);
            assert.equal(coin.y,108);
            assert(Math.abs(goal)<=188);
            if (score) assert(Math.abs(goal-origin)>=64);
            const speed = score<8 ? 5 : score<18 ? 6 : 7;
            assert.equal(value('落速'),speed);
            const reachable = (210/speed - 12) * 8 - 12;
            assert(Math.abs(goal-origin) <= reachable, JSON.stringify({score,origin,goal,reachable}));
            if (score) {
                assert(value('左限') >= Math.max(-188, origin-reachable));
                assert(value('右限') <= Math.min(188, origin+reachable));
                assert(goal >= value('左限') && goal <= value('右限'));
            }
            tick(12);
            assert.equal(coin.y,108-12*speed);
            const direction = goal>origin ? 'ArrowRight' : 'ArrowLeft';
            let held = false;
            for (let j=12; j<210/speed; j++) {
                assert.equal(coin.x,goal);
                assert.equal(display(),score);
                assert.equal(pin.x,goal);
                const steer = Math.abs(goal-boat.x)>4;
                if (held !== steer) key(direction,steer);
                held=steer; tick();
            }
            key(direction,false);
            assert.equal(value('得分'),score+1);
            assert.deepEqual([display(),value('爱心'),coin.visible],[score+1,3,false]);
            tick(14);
        }
        assert.deepEqual([value('状态'),display(),board.currentCostume],['满载',30,6]);
        assert(button.visible && !coin.visible);
        tick(20); assert.equal(display(),30);
        tap(' '); start();
        reset();
        console.log('PASS', enabled ? '加速模式' : '解释模式', '按住、松开、双键、边界、点击事件、漏接、重开、延迟操舵 30/30。');
    } finally {
        player.quit();
    }
}
await replay(false);
await replay(true);

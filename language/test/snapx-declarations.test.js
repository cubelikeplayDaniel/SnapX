import test from 'node:test';
import assert from 'node:assert/strict';
import VM from 'scratch-vm';
import {SnapXAstBridge as bridge} from '../src/lib/snapx/snapx-ast-bridge.js';
import {SnapXArchive} from '../src/lib/snapx/snapx-archive.js';

const first = "舞台 {\n    当 绿旗被点击 {\n        等待(1)\n    }\n}";
const second = "舞台 {\n    当 收到消息(\"结算\") {\n        等待(2)\n    }\n}";

test('舞台重复时不覆盖旧脚本，合并后两个事件都可编译', async () => {
    const vm = new VM();
    try {
        await bridge.applyDslToProject(vm,first);
        const before = vm.toJSON();
        const duplicate = first+'\n'+second;
        await assert.rejects(bridge.applyDslToProject(vm,duplicate,{previous:first}),{code:'E_DUPLICATE_STAGE'});
        assert.equal(vm.toJSON(),before);
        assert.throws(()=>SnapXArchive.prepareSource(duplicate,true),/舞台/);
        await bridge.applyDslToProject(vm,first.slice(0,-1)+second.slice(second.indexOf('当')),{previous:first});
        const blocks = vm.runtime.getTargetForStage().blocks;
        assert.deepEqual(blocks.getScripts().map(id=>blocks.getBlock(id).opcode).sort(),
            ['event_whenbroadcastreceived','event_whenflagclicked']);
    } finally { vm.quit(); }
});

test('带场景包加载前拒绝重名角色，允许无舞台的单角色源码预检', () => {
    const sprite = '角色 信标 {\n}';
    assert.throws(()=>SnapXArchive.prepareSource(first+'\n'+sprite+'\n'+sprite,true),/角色/);
    assert.doesNotThrow(()=>bridge.checkTargetDeclarations(bridge.parseTargetSections(sprite)));
});

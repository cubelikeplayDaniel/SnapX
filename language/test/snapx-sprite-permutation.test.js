import test from 'node:test';
import assert from 'node:assert/strict';
import {SnapXAstBridge as bridge} from '../src/lib/snapx/snapx-ast-bridge.js';

const sections = (names,values) => bridge.parseTargetSections(['舞台 {','}',...names.flatMap((name,i) => [
    '角色 '+name+' {','    当 绿旗被点击 {','        移动('+values[i]+')','    }','}'
])].join('\n'));

test('源码只换声明名会错配角色；完整重排、单次改名和相同正文不拦截', () => {
    const base = sections(['甲','乙','丙'],[1,2,3]);
    const check = (names,values) => bridge.checkSpritePermutation(base,sections(names,values));
    assert.throws(()=>check(['乙','甲','丙'],[1,2,3]),/甲 → 乙 → 甲/);
    assert.throws(()=>check(['乙','丙','甲'],[1,2,3]),/甲 → 乙 → 丙 → 甲/);
    check(['乙','甲','丙'],[2,1,3]);
    check(['丁','乙','丙'],[1,2,3]);
    bridge.checkSpritePermutation(sections(['甲','乙'],[1,1]),sections(['乙','甲'],[1,1]));
});

test('同时改多个名字或混合增删时不按顺序猜素材归属，独立增删和单个改名仍可用', () => {
    const base = sections(['甲','乙','丙'],[1,2,3]);
    const check = names => bridge.checkSpritePermutation(base,sections(names,names.map((_,i)=>i+1)));
    for (const names of [['戊','丁','丙'],['甲','丁'],['甲','乙','丁','戊']]) {
        assert.throws(()=>check(names),{code:'E_AMBIGUOUS_RENAME'});
    }
    check(['甲','乙','丁']);
    check(['甲']);
    check(['甲','乙','丙','丁','戊']);
});

test('新增和删除旁支不能掩盖名称交换；重复名称即使没有基线也拒绝', () => {
    const base = sections(['甲','乙','丙'],[1,2,3]);
    for (const changed of [sections(['丁','乙','甲','丙'],[4,1,2,3]),sections(['乙','甲'],[1,2])]) {
        assert.throws(()=>bridge.checkSpritePermutation(base,changed),{code:'E_SPRITE_PERMUTATION'});
    }
    assert.throws(()=>bridge.checkSpritePermutation([],sections(['乙','乙'],[1,2])),{code:'E_DUPLICATE_SPRITE'});
    bridge.checkSpritePermutation(base,sections(['丁','乙','甲'],[4,2,1]));
});

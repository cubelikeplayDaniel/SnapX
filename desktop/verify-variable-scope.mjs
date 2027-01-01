import assert from 'node:assert/strict';
import {mkdtemp, writeFile, rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import VM from '../../SnapX/scratch-gui/node_modules/scratch-vm/src/index.js';
import stage from './stage-language.cjs';
const temp = await mkdtemp(join(tmpdir(), 'sx-variable-'));
const vm = new VM();
try {
  await writeFile(join(temp,'package.json'),'{"type":"module"}');
  await stage(temp);
  const {SnapXAstBridge:B} = await import(join(temp,'extension/language/snapx-ast-bridge.js'));
  const {SnapXDiagnostics:D} = await import(join(temp,'extension/language/snapx-diagnostics.js'));
  const code=`舞台 {
    变量: "miss" = 0
}
角色 Apple {
    变量: "miss" = 0
    当 绿旗被点击 {
        设置变量(舞台.miss, [角色.miss])
        改变变量(角色.miss, 1)
        显示变量(舞台.miss)
        隐藏变量(角色.miss)
    }
}`;
  await B.applyDslToProject(vm, code);
  const apple=vm.runtime.targets.find(t=>!t.isStage);
  const global=vm.runtime.getTargetForStage().lookupVariableByNameAndType('miss','').id;
  const local=apple.lookupVariableByNameAndType('miss','').id;
  assert.notEqual(local,global);
  const bindings=()=>Object.fromEntries(Object.values(apple.blocks._blocks).filter(b=>b.fields.VARIABLE).map(b=>[b.opcode,b.fields.VARIABLE.id]));
  assert.deepEqual(bindings(),{data_setvariableto:global,data_variable:local,data_changevariableby:local,data_showvariable:global,data_hidevariable:local});
  const previous=B.projectToDsl(vm);
  for(const line of code.split('\n').filter(l=>l.includes('.miss')))assert.ok(previous.includes(line.trim()),previous);
  const next=previous.replace('改变变量(角色.miss, 1)','改变变量(舞台.miss, 2)').replace('[角色.miss]','[舞台.miss]');
  assert.deepEqual(D.analyze(next,vm).diagnostics.filter(d=>d.severity==='error'),[]);
  assert.ok(D.analyze(next.replace('改变变量(舞台.miss, 2)','miss += 1'),vm).diagnostics.some(d=>d.code==='W_VARIABLE_SCOPE'));
  assert.ok(D.analyze(next.replace('[舞台.miss]','[miss]'),vm).diagnostics.some(d=>d.code==='W_VARIABLE_SCOPE'));
  assert.ok(D.analyze(next.replace('[舞台.miss]','miss'),vm).diagnostics.some(d=>d.code==='W_VARIABLE_SCOPE'));
  await B.applyDslToProject(vm,next,{previous});
  assert.equal(bindings().data_changevariableby,global);
  assert.equal(bindings().data_variable,global);
  assert.equal(bindings().data_hidevariable,local);
  const shortScoped = B.projectToDsl(vm)
    .replace('设置变量(舞台.miss, [舞台.miss])','舞台.miss = 角色.miss')
    .replace('改变变量(舞台.miss, 2)','舞台.miss += 3');
  assert.deepEqual(D.analyze(shortScoped,vm).diagnostics.filter(d=>d.severity==='error'),[]);
  assert.deepEqual(D.analyze(shortScoped,vm).diagnostics.filter(d=>d.code==='W_VARIABLE_SCOPE'),[]);
  await B.applyDslToProject(vm,shortScoped,{previous:B.projectToDsl(vm)});
  assert.equal(bindings().data_setvariableto,global);
  assert.equal(bindings().data_changevariableby,global);
  assert.equal(bindings().data_variable,local);
  assert.equal(bindings().data_hidevariable,local);
  // Quoted scoped name with spaces + duplicate VM-backed variable tolerance vs new duplicate error
  const spaced = `舞台 {\n    变量: "my score" = 0\n}\n角色 A {\n    变量: "my score" = 0\n    当 绿旗被点击 {\n        舞台."my score" = 4\n        舞台."my score" += 2\n        说(角色."my score")\n    }\n}`;
  assert.deepEqual(D.analyze(spaced, new VM()).diagnostics.filter(d=>d.severity==='error'), []);
  const vm2 = new VM();
  try {
    await B.applyDslToProject(vm2, spaced);
    const t2 = vm2.runtime.targets.find(t=>!t.isStage);
    const g2 = vm2.runtime.getTargetForStage().lookupVariableByNameAndType('my score','').id;
    const l2 = t2.lookupVariableByNameAndType('my score','').id;
    assert.notEqual(g2, l2);
    const ops2 = Object.fromEntries(Object.values(t2.blocks._blocks).filter(b=>b.fields?.VARIABLE).map(b=>[b.opcode,b.fields.VARIABLE.id]));
    assert.equal(ops2.data_setvariableto, g2);
    assert.equal(ops2.data_changevariableby, g2);
    assert.equal(ops2.data_variable, l2);
    // Reject adding a brand new duplicate declaration (count 2 > existing 1)
    const extraDup = `舞台 {\n    变量: "my score" = 0\n    变量: "my score" = 1\n}`;
    assert.ok(D.analyze(extraDup, vm2).diagnostics.some(d=>d.code==='E_DUPLICATE'));
    // Allow existing duplicate declarations already present in the VM target
    vm2.runtime.getTargetForStage().createVariable('dup_id_2', 'my score', '', false);
    assert.ok(!D.analyze(extraDup, vm2).diagnostics.some(d=>d.code==='E_DUPLICATE'));
  } finally { vm2.quit(); }
  console.log('PASS same-name stage/sprite: assign, reporter, increment, show, hide, scope switch, warning, spaced names, duplicate tolerance');
} finally {vm.quit(); await rm(temp,{recursive:true,force:true});}

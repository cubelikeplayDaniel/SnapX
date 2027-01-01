const assert = require('node:assert/strict');
const fs = require('node:fs'),
  path = require('node:path');
const { fromZip } = require('./storage/project.cjs');
module.exports = async ({ win, js, data, capture, pause, wait }) => {
  const dir = path.join(data, 'project'),
    read = (f) => fs.readFileSync(path.join(dir, f), 'utf8');
  const meta = () => JSON.parse(read('project.json'));
  for (
    let i = 0;
    i < (process.argv.includes('--corpus') ? 640 : 160) && !(await js('!!window.snapxProject'));
    i++
  )
    await pause(125);
  assert.ok(await js('!!window.snapxProject'), 'split project unavailable');
  const act = (fn) => js('(' + fn.toString() + ')()');
  const get = () => js('snapxProject.list()');
  const info = await get(),
    stage = info.units.find((u) => u.name === null),
    role = info.units.find((u) => u.name !== null);
  console.log(
    'SNAPX split',
    info.title,
    info.units.length,
    info.selected,
    info.units.filter((u) => u.draft).map((u) => u.path),
  );
  if (!process.argv.includes('--corpus')) {
    if (!meta().studio) await js('sxStudio.save()');
    assert.equal(info.units.length, meta().sources.length);
    assert.equal(meta().studio.targetIds[role.path], role.id);
  }
  await js(
    'window.P=snapxProject;window.stageId=' +
      JSON.stringify(stage.id) +
      ';window.roleId=' +
      JSON.stringify(role.id) +
      ';window.modelFor=id=>sxTest.editors.all.find(w=>w.editor.uri.path.toString().endsWith("/"+P.read(id).path))?.editor.document.textEditorModel;true',
  );
  if(process.argv.includes('--agent-bridge'))return require('./probe-agent.cjs')({win,js,data,capture,pause,wait,act,info,role,stage});
  if (process.argv.includes('--native-blocks'))
    return require('./probe-native.cjs')({win,js,data,capture,pause,wait,act,info,role,stage});
  if (process.argv.includes('--studio-tools'))
    return require('./probe-tools.cjs')({win,js,data,capture,pause,wait,act,info,role,stage});
  if (process.argv.includes('--corpus') && process.argv.includes('--usage'))
    return require('./probe-usage.cjs')({ win, js, data, capture, pause, wait, act, info, role, stage });
  if (process.argv.includes('--corpus'))
    return require('./probe-corpus.cjs')({ js, data, capture, pause, wait, act, info, role, stage });
  if (process.argv.includes('--resume')) {
    assert.equal(role.name, '晨舟');
    assert.equal(role.id, fs.readFileSync(path.join(data, 'id'), 'utf8'));
    assert.equal(stage.draft, true);
    assert.equal(role.draft, false);
    assert.ok(await js('P.read(roleId).text.includes("// 独立修改")'));
    assert.ok(await js('P.read(stageId).text.endsWith("当 {")'));
    await act(async () => {
      await P.open(stageId);
      modelFor(stageId).setValue(P.read(stageId).synced);
      await P.flush();
      return sxStudio.save();
    });
    assert.ok(!(await get()).units.some((u) => u.draft));
    await capture('split-reopen');
    console.log('SNAPX retained two independent documents, sprite id and draft after restart');
    return;
  }
  if (process.argv.includes('--recover')) {
    assert.equal(await js('P.read(roleId).text.endsWith("// 意外退出")'), true);
    await js('sxStudio.save()');
    console.log('SNAPX crash recovery ok');
    return;
  }
  if (process.argv.includes('--crash')) {
    await act(async () => {
      await P.open(roleId);
      const m = modelFor(roleId);
      m.setValue(m.getValue() + '\n// 意外退出');
      await P.flush();
    });
    // A clean startup may have already projected version zero. Simulate a
    // crash only once the real automatic checkpoint contains our exact edit.
    const file = path.join(dir, '.snapx-studio/recovery.sxproj');
    const id = await js('roleId');
    const checkpointed = () => {
      if (!fs.existsSync(file)) return false;
      const draft = JSON.parse(fs.readFileSync(file, 'utf8'));
      return draft.version > meta().studio.version &&
        draft.units.some(u => u.id === id && u.text.endsWith('// 意外退出'));
    };
    for (let i = 0; i < 40 && !checkpointed(); i++) await pause(100);
    assert.ok(checkpointed(), '自动暂存必须包含退出前的编辑');
    return;
  }
  await act(async () => {
    await P.open(stageId);
    await P.open(roleId);
    await P.flush();
  });
  await wait('!!modelFor(stageId)&&!!modelFor(roleId)');
  assert.equal(await js('vm.editingTarget.getName()'), role.name);
  if (process.argv.includes('--agent'))
    await wait(
      'document.body.innerText.includes("project.json") && !document.body.innerText.includes("import.json")',
    );
  await capture('split-source');
  if (process.argv.includes('--roles')) {
    const state = meta();
    await act(async () => {
      await P.open(roleId);
      window.realRole = vm.editingTarget;
      const m = modelFor(roleId);
      m.setValue(m.getValue().replace('角色 信舟', '角色 渡船').replace('128, -58', '132, -58'));
      await P.flush();
    });
    assert.ok(await js('realRole===vm.editingTarget&&realRole.getName()==="渡船"'));
    assert.equal((await get()).units.find((u) => u.id === role.id).draft, false);
    await js('sxStudio.run("snapx.beside")');
    await wait('ScratchBlocks.getMainWorkspace()?.getAllBlocks().some(b=>b.getFieldValue("NUM")==="132")');
    await js(
      'window.setField=(old,v)=>ScratchBlocks.getMainWorkspace().getAllBlocks().find(b=>b.getFieldValue("NUM")===old).setFieldValue(v,"NUM");setField("132","127");true',
    );
    await wait('P.read(roleId).text.includes("127, -58")');
    await js(
      'modelFor(roleId).setValue(modelFor(roleId).getValue().replace("127, -58","125, -58"));setField("127","124");true',
    );
    await wait('P.list().units.find(x=>x.id===roleId).conflict');
    assert.equal(await js('sxStudio.run("core.save")'), false);
    await capture('split-review');
    await js('document.querySelector(".sx-review button[data-side=blocks]").click()');
    await wait('!P.list().units.some(u=>u.conflict)&&P.read(roleId).text.includes("124, -58")');
    const refused = await act(async () => {
      const doc = P.read(roleId);
      const p = P.propose({ ...doc, text: doc.text.replace('124, -58', '118, -58') });
      modelFor(roleId).setValue(doc.text.replace('124, -58', '117, -58'));
      await P.flush();
      const review = P.review(p.token);
      try {
        await P.apply(p.token);
        return false;
      } catch {
        return (
          review.conflict && P.read(roleId).text.includes('117, -58') && review.after.includes('118, -58')
        );
      }
    });
    assert.ok(refused, 'same-field agent edit must not overwrite human code');
    await act(async () => {
      vm.renameCostume(0, '新帆');
      vm.postSpriteInfo({ x: 47, y: -32 });
      await P.flush();
      await vm.duplicateSprite(realRole.id);
      await P.flush();
    });
    await wait('P.list().units.length===3');
    const copied = (await get()).units.find((u) => u.id !== role.id && u.id !== stage.id);
    assert.ok(copied && copied.id !== role.id && copied.path !== role.path);
    await js('sxStudio.save()');
    assert.equal(meta().sources.length, 3);
    await js(
      'vm.deleteSprite(vm.runtime.targets.find(t=>t.getName()===' +
        JSON.stringify(copied.name) +
        ').id);true',
    );
    await wait('P.list().units.length===2');
    await js('sxStudio.save()');
    assert.ok(!fs.existsSync(path.join(dir, copied.path)));
    const result = meta();
    assert.equal(result.sources.length, 2);
    assert.equal(result.studio.targetIds[role.path], role.id);
    const kept = result.scene.targets.find((t) => t.name === '渡船');
    assert.equal(kept.costumes[0].name, '新帆');
    assert.equal(kept.x, 47);
    assert.equal(kept.y, -32);
    assert.ok(read(role.path).includes('坐标: (47, -32)'), 'manual coordinates should appear in source');
    assert.deepEqual(result.scene.targets[0], state.scene.targets[0]);
    assert.ok(read(role.path).includes('117, -58'));
    await js('sxStudio.run("snapx.export")');
    await capture('split-roles');
    console.log(
      'SNAPX split roles: rename+code, two-way blocks, conflict, AI conflict, costume, duplicate/delete passed',
    );
    return;
  }
  if (process.argv.includes('--new')) {
    assert.equal(info.units.length, 2);
    assert.equal(role.name, '角色1');
    await js('sxStudio.run("snapx.fullSource")');
    await wait('document.querySelector(".sx-review pre")?.textContent===P.full()');
    await js('document.querySelector(".sx-review button").click()');
    await act(async () => {
      const d = P.read(roleId);
      const proposal = P.propose({
        ...d,
        text: d.text.replace('}', '    当 绿旗被点击 {\n        移到(81, 17)\n    }\n}'),
      });
      await P.apply(proposal.token);
      await sxStudio.run('snapx.green');
    });
    await wait('vm.editingTarget.x===81&&vm.editingTarget.y===17');
    await js('sxStudio.run("snapx.stop")');
    await js('sxStudio.save()');
    assert.notEqual(meta().scene.targets[1].x, 81);
    assert.ok(!read(role.path).includes('坐标: (81, 17)'));
    console.log('SNAPX split new: compiled and ran new project, initial x retained');
    return;
  }
  if (process.argv.includes('--defaults')) {
    assert.equal(await js('vm.editingTarget.x'), meta().scene.targets[1].x);
    assert.notEqual(await js('vm.editingTarget.x'), 81);
    await js('sxStudio.run("snapx.green")');
    await wait('vm.editingTarget.x===81');
    await js('sxStudio.run("snapx.export")');
    const exported = await fromZip(fs.readFileSync(path.join(data, 'delivered.sb3')));
    assert.equal(exported.scene.targets[1].x, meta().scene.targets[1].x);
    console.log('SNAPX split defaults verified after reopening and game export');
    return;
  }
  if (process.argv.includes('--agent')) {
    const stageBefore = await js('P.read(stageId).text');
    const result = await act(async () => {
      const file = P.read(roleId),
        end = file.text.lastIndexOf('}');
      const text =
        file.text.slice(0, end) +
        '\n    当 按下键("a") {\n        移到(61, 35)\n    }\n' +
        file.text.slice(end);
      const p = P.propose({ ...file, text, actor: 'agent' });
      vm.renameSprite(vm.editingTarget.id, '晨光号');
      vm.emitWorkspaceUpdate();
      await P.flush();
      const review = P.review(p.token);
      if (review.conflict) return { conflict: true };
      await P.apply(p.token);
      const errors = await P.check();
      return {
        name: vm.editingTarget.getName(),
        merged: review.merged === P.read(roleId).text,
        errors,
        header: P.read(roleId).text.split('\n')[0],
      };
    });
    assert.deepEqual(result, { name: '晨光号', merged: true, errors: [], header: '角色 晨光号 {' });
    assert.equal(await js('P.read(stageId).text'), stageBefore);
    await js('sxStudio.run("snapx.green")');
    await pause(300);
    await js('vm.postIOData("keyboard",{key:"a",isDown:true});true');
    await wait('vm.editingTarget.x===61&&vm.editingTarget.y===35');
    await js('vm.postIOData("keyboard",{key:"a",isDown:false});true');
    await js(
      'sxTest.editors.currentEditor.editor.getControl().revealLineInCenter(modelFor(roleId).getLineCount());true',
    );
    await capture('split-agent');
    await js('sxStudio.run("snapx.stop")');
    await js('sxStudio.run("core.save")');
    assert.equal(meta().sourceTargets[role.path], '晨光号');
    assert.notEqual(meta().scene.targets[1].x, 61);
    assert.ok(read(role.path).includes('移到(61, 35)'));
    await js('P.undo()');
    assert.equal(await js('vm.editingTarget.getName()'), '晨光号');
    assert.ok(!(await js('P.read(roleId).text.includes("移到(61, 35)")')));
    console.log('SNAPX split AI interaction coexists with human rename and survives undo');
    return;
  }
  if (process.argv.includes('--roundtrip')) {
    await js('sxStudio.run("snapx.export")');
    await js('sxStudio.run("snapx.packProject")');
    const scene = (await fromZip(fs.readFileSync(path.join(data, 'delivered.sb3')))).scene;
    assert.equal(scene.targets.length, info.units.length);
    console.log(
      'SNAPX roundtrip',
      scene.targets.map((t) => Object.keys(t.blocks).length).reduce((s, n) => s + n, 0),
    );
    return;
  }
  if (process.argv.includes('--old')) {
    await js('sxStudio.run("snapx.green")');
    await pause(200);
    assert.equal(await js('vm.editingTarget.x'), -85);
    await js('sxStudio.run("snapx.stop")');
    return;
  }
  const saved = meta();
  fs.writeFileSync(path.join(data, 'id'), role.id);
  console.log('SNAPX initial', await js('P.full().slice(0,1100)'));
  await act(async () => {
    await sxStudio.run('snapx.green');
    window.vmRef = vm;
    window.stops = 0;
    window.loads = 0;
    vm.on('PROJECT_STOP_ALL', () => stops++);
    vm.on('PROJECT_LOADED', () => loads++);
    window.originalRole = vm.editingTarget;
    await P.open(stageId);
    await P.open(roleId);
    return true;
  });
  await pause(250);
  assert.deepEqual(await js('[vm===vmRef,vm.editingTarget===originalRole,stops,loads]'), [true, true, 0, 0]);
  await js('vm.setEditingTarget(vm.runtime.getTargetForStage().id);vm.emitTargetsUpdate(false);true');
  await wait('P.list().selected===stageId&&sxTest.editors.currentEditor.editor.uri.path.base==="舞台.snapx"');
  await js('sxStudio.run("snapx.stop")');
  await js('P.open(roleId).then(()=>true)');
  await act(async () => {
    const m = modelFor(roleId);
    m.setValue(m.getValue() + '\n// 独立修改');
    vm.renameSprite(originalRole.id, '晨舟');
    vm.emitWorkspaceUpdate();
    await P.flush();
  });
  assert.equal((await get()).units.find((u) => u.id === role.id).name, '晨舟');
  assert.ok(await js('P.read(roleId).text.includes("晨舟")&&P.read(roleId).text.includes("独立修改")'));
  await js('P.flush()');
  const applied = await act(async () => {
    const doc = P.read(roleId);
    const m = modelFor(stageId);
    m.setValue(m.getValue() + '\n// 舞台修改');
    await P.flush();
    const p = P.propose({ ...doc, text: doc.text + '\n// AI 修改' });
    await P.apply(p.token);
    const kept = P.read(roleId).text.includes('AI 修改') && P.read(stageId).text.includes('舞台修改');
    await P.undo();
    return [kept, P.read(roleId).text === doc.text];
  });
  assert.deepEqual(applied, [true, true]);
  await js('sxStudio.run("snapx.beside")');
  await pause(350);
  await capture('split-blocks');
  await js('sxStudio.run("snapx.export")');
  await js('sxStudio.run("snapx.packProject")');
  const out = (await fromZip(fs.readFileSync(path.join(data, 'delivered.sb3')))).scene;
  const old = saved.scene.targets.find((t) => !t.isStage),
    now = out.targets.find((t) => !t.isStage);
  assert.equal(now.name, '晨舟');
  assert.equal(now.x, old.x);
  assert.equal(now.y, old.y);
  assert.deepEqual(out.targets[0].variables, saved.scene.targets[0].variables);
  assert.deepEqual(now.blocks, old.blocks);
  await act(async () => {
    await P.open(stageId);
    const stage = modelFor(stageId);
    stage.setValue(stage.getValue() + '\n当 {');
    await P.flush();
    await P.open(roleId);
    const m = modelFor(roleId);
    m.setValue(m.getValue() + '\n// 另一份草稿不影响我');
    await P.flush();
    return sxStudio.run('core.save');
  });
  assert.equal((await get()).units.find((u) => u.id === stage.id).draft, true);
  assert.equal((await get()).units.find((u) => u.id === role.id).draft, false);
  assert.ok(read(stage.path).endsWith('当 {'));
  assert.ok(read(role.path).includes('另一份草稿'));
  assert.equal(meta().sourceTargets[role.path], '晨舟');
  assert.equal(await js('sxStudio.dirty()'), false);
  await js('sxStudio.store()');
  await capture('split-draft');
  console.log('SNAPX split passed: no reload, ID rename, review+undo, design-time export, isolated draft');
};

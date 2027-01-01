// Loaded only from the isolated --verify --split --corpus path.
const assert = require('node:assert/strict');
const fs = require('node:fs'),
  path = require('node:path');
module.exports = async ({ js, data, capture, pause, wait, act, info, role, stage }) => {
  const out = (f) => path.join(data, f),
    step = (s) => fs.appendFileSync(out('steps'), s + '\n');
  const clean = async () => {
    const errors = await js('P.check()');
    assert.ok(!errors.length, JSON.stringify(errors).slice(0, 500));
    assert.ok(await js('!P.list().units.some(u=>u.draft||u.conflict)'), 'unexpected dirty document');
  };
  const play = async (name) => {
    step(name);
    await js(
      'window.started=0;window.ran=0;vm.on("PROJECT_START",()=>started++);vm.on("PROJECT_RUN_START",()=>ran++);true',
    );
    await js('sxStudio.run("snapx.green")');
    await wait('started>0 && ran>0');
    await pause(900);
    await capture(name);
    const run = await js(
      '({started,ran,threads:vm.runtime.threads.length,targets:vm.runtime.targets.length})',
    );
    fs.writeFileSync(out(name + '.json'), JSON.stringify(run));
    await js('sxStudio.run("snapx.stop")');
    await pause(180);
    await js('P.flush()');
  };
  const exported = process.argv.includes('--reimport');
  if (exported) {
    assert.ok(await js('P.full().includes("271828")'), 'edited block missing after import');
    await clean();
    await play('reimport');
    await clean();
    return;
  }
  if (process.argv.includes('--reopen')) {
    step('reopen');
    const prior = JSON.parse(fs.readFileSync(out('prior.json')));
    assert.deepEqual(
      info.units.map((u) => [u.id, u.path, u.name]),
      prior.ids,
      'IDs or name changed across save',
    );
    assert.equal(info.projectId, prior.projectId);
    assert.ok(stage.draft && !role.draft && role.name === prior.name);
    assert.ok(await js('P.read(stageId).text.endsWith("当 {") && P.read(roleId).text.includes("271828")'));
    await act(async () => {
      await P.open(stageId);
      modelFor(stageId).setValue(P.read(stageId).synced);
      await P.flush();
      await P.open(roleId);
      await P.flush();
    });
    await clean();
    step('rename-back');
    await js('vm.renameSprite(vm.editingTarget.id,' + JSON.stringify(prior.old) + ');true');
    await js('P.flush()');
    await clean();
    assert.equal(await js('P.read(roleId).name'), prior.old);
    step('export');
    await js('sxStudio.save()');
    await js('sxStudio.run("snapx.export")');
    assert.ok(fs.existsSync(out('delivered.sb3')));
    return;
  }
  step('switch');
  await clean();
  const selected = await act(async () => {
    const first = vm.runtime.getTargetForStage();
    for (const u of P.list().units) {
      await P.open(u.id);
      if (
        !modelFor(u.id) ||
        vm.runtime.getTargetForStage() !== first ||
        (u.name === null ? !vm.editingTarget.isStage : vm.editingTarget.getName() !== u.name)
      )
        return u.path;
    }
    await P.open(roleId);
    await P.flush();
    return '';
  });
  assert.equal(selected, '');
  await play('original');
  await clean();
  step('initial-export');
  await js('sxStudio.run("snapx.export")');
  fs.renameSync(out('delivered.sb3'), out('untouched.sb3'));
  step('draft+source');
  const name = 'SX验收314159';
  await act(async () => {
    await P.open(stageId);
    modelFor(stageId).setValue(P.read(stageId).text + '\n当 {');
    await P.flush();
    await P.open(roleId);
    const m = modelFor(roleId),
      s = m.getValue(),
      i = s.lastIndexOf('}');
    m.setValue(s.slice(0, i) + '\n    备用 {\n        等待(314159)\n    }\n' + s.slice(i));
    await P.flush();
  });
  const issues = await js('P.check()');
  assert.ok(
    await js(
      'P.list().units.every(u=>u.draft===(u.id===stageId)&&!u.conflict)&&P.read(roleId).synced.includes("314159")',
    ),
    JSON.stringify(issues).slice(0, 500),
  );
  step('blocks');
  await js('sxStudio.run("snapx.beside")');
  await js(
    'window.findField=v=>ScratchBlocks.getMainWorkspace()?.getAllBlocks().find(b=>b.getFieldValue("NUM")===v);true',
  );
  try {
    await wait('!!findField("314159")');
  } catch (e) {
    console.log(
      'Workspace evidence',
      JSON.stringify(
        await act(() => {
          const ws = ScratchBlocks.getMainWorkspace(),
            dict = vm.editingTarget.blocks._blocks;
          return {
            vm: Object.values(dict)
              .filter((b) => b.fields?.NUM?.value == 314159)
              .map((b) => [b.id, b.parent, dict[b.parent]?.opcode]),
            vmSize: Object.keys(dict).length,
            canvasSize: ws?.getAllBlocks().length,
            fields: ws
              ?.getAllBlocks()
              .filter((b) => b.getFieldValue('NUM') == 314159)
              .map((b) => [b.id, b.getFieldValue('NUM')]),
            source: P.read(roleId).text.slice(-180),
            synced: P.read(roleId).synced.slice(-180),
          };
        }),
      ),
    );
    throw e;
  }
  await js('findField("314159").setFieldValue("271828","NUM");true');
  await wait('P.read(roleId).text.includes("271828")');
  step('rename');
  await js('vm.renameSprite(vm.editingTarget.id,' + JSON.stringify(name) + ');true');
  await js('P.flush()');
  const prior = await js('({ids:P.list().units.map(u=>[u.id,u.path,u.name]),projectId:P.list().projectId})');
  assert.equal(await js('P.read(roleId).name'), name);
  assert.ok(await js('P.read(roleId).text.includes("SX验收314159")&&P.read(stageId).text.endsWith("当 {")'));
  fs.writeFileSync(out('prior.json'), JSON.stringify({ ...prior, name, old: role.name }));
  step('save');
  await js('sxStudio.save()');
  await capture('edited');
  step('saved');
};

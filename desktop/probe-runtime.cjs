const assert = require('node:assert/strict'),
  fs = require('node:fs'),
  path = require('node:path');
module.exports = async ({ win, js, data, wait, pause, capture, control }) => {
  const pkg = process.env.SX_TW_TEST_PACKAGE;
  const winID = win.id,
    wc = win.webContents;
  const before = () => js('snapxProject.full()');
  for (let i = 0; i < 250 && !(await js('!!window.snapxProject')); i++) await pause(100);
  await wait('!!window.snapxProject && !!window.vm?.renderer');
  const project = await js('snapxProject.list()');
  const doc = await before();
  const check = async (tag) => {
    assert.equal(win.id, winID);
    assert.equal(win.webContents, wc);
    assert.equal((await js('snapxProject.list()')).projectId, project.projectId);
    assert.equal(await before(), doc);
    assert.equal(await js('vm.runtime.targets.filter(t=>t.isOriginal).length'), project.units.length);
    const version = await js('window.sxComponents?.upstream?.["scratch-gui"] || "builtin"');
    console.log('RUNTIME', tag, winID, project.title, project.units.length, version);
    return version;
  };
  const next = control.stage(pkg);
  if (process.argv.includes('--reopen')) {
    assert.equal(await check('restart'), next.refs['scratch-gui']);
    await control.switchTo(control.previousPack());
    assert.equal(await check('restore bundled'), 'builtin');
    return;
  }
  assert.equal(await check('original'), 'builtin');
  assert.ok(await js('sxStudio.save()'));
  const bad = Buffer.from(fs.readFileSync(pkg));
  bad[bad.length - 1] ^= 1;
  const invalid = path.join(data, 'damaged.sxtw');
  fs.writeFileSync(invalid, bad);
  assert.throws(() => control.stage(invalid), /签名/);
  assert.equal(control.active.id, '');
  console.log('RUNTIME damaged package refused');
  const unit = project.units.find((u) => u.name !== null);
  await js('snapxProject.open(' + JSON.stringify(unit.id) + ').then(()=>true)');
  await pause(200);
  await js(
    'window.sxTwModel=sxTest.editors.all.find(w=>w.editor.uri.path.toString().endsWith(' +
      JSON.stringify('/' + unit.path) +
      ')).editor.document.textEditorModel;window.sxTwText=sxTwModel.getValue();sxTwModel.setValue(sxTwText+"\\n// hot update guard");true',
  );
  await assert.rejects(() => control.switchTo(next), /保存/);
  assert.ok(await js('sxTwModel.getValue().endsWith("// hot update guard")'));
  await js('sxTwModel.setValue(sxTwText);true');
  await pause(450);
  assert.ok(await js('sxStudio.save()'));
  console.log('RUNTIME unsaved edit kept');
  // Keep one real green-flag script alive long enough to check the native menu guard.
  await js(
    '(' +
      (async () => {
        const p = window.snapxProject,
          stage = p.read(p.list().units.find((x) => x.name === null).id);
        const proposal = p.propose({
          ...stage,
          text: stage.text.replace(/}\s*$/, '    当 绿旗被点击 {\n        等待(30)\n    }\n}\n'),
        });
        await p.apply(proposal.token);
        if (!(await sxStudio.save())) throw Error('fixture save');
        vm.greenFlag();
        return true;
      }).toString() +
      ')()',
  );
  await wait('vm.runtime.threads.some(t=>!t.updateMonitor)');
  await assert.rejects(() => control.switchTo(next), /停止/);
  await js('vm.stopAll();true');
  await pause(250);
  await js('snapxProject.undo().then(()=>sxStudio.save())');
  assert.equal(await before(), doc);
  console.log('RUNTIME running guard');
  await control.switchTo(next);
  assert.equal(await check('activated'), next.refs['scratch-gui']);
  // Test-only: choose restricted mode again after reloading our disposable workspace.
  await js(
    `Array.from(document.querySelectorAll('button')).find(b=>/No, I don|否，我不|不信任|不，我不/.test(b.innerText))?.click();true`,
  );
  await pause(250);
  await js('sxStudio.run("snapx.blocks").then(()=>true)');
  await wait('!!document.querySelector(".sx-library .blocklyFlyout .blocklyText")');
  await capture('updated');
  await js('sxStudio.run("snapx.green").then(()=>true)');
  await pause(450);
  if (project.title === 'dawn') {
    const at = await js(
      '(()=>{const r=document.querySelector("#stage-view canvas").getBoundingClientRect();return {x:Math.round(r.left+r.width/2),y:Math.round(r.top+r.height/2)}})()',
    );
    for (const type of ['mouseDown', 'mouseUp'])
      wc.sendInputEvent({ type, ...at, button: 'left', clickCount: 1 });
    wc.sendInputEvent({ type: 'keyDown', keyCode: 'Space' });
    await pause(140);
    wc.sendInputEvent({ type: 'keyUp', keyCode: 'Space' });
    await wait('vm.runtime.targets.some(t=>!t.isStage&&t.x===128)');
    await capture('after-key');
    console.log('RUNTIME updated stage received space x=128');
  }
  await js('vm.stopAll();true');
  await pause(220);
  await control.switchTo(control.previousPack());
  assert.equal(await check('rollback'), 'builtin');
  await control.switchTo(next);
  assert.equal(await check('reapply'), next.refs['scratch-gui']);
};

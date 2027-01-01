const assert = require('node:assert/strict'),
  fs = require('node:fs'),
  path = require('node:path');
module.exports = async ({ win, js, data, capture, pause, wait }) => {
  const run = (id) => js('sxStudio.run(' + JSON.stringify('snapx.' + id) + ')');
  const area = (id) =>
    js('sxTest.widgets.getWidget(' + JSON.stringify('snapx.' + id) + ').then(w=>sxTest.shell.getAreaFor(w))');
  assert.equal(await area('reference'), 'left');
  if (process.argv.includes('--resume')) {
    await wait(
      `window.vm?.editingTarget?.getName()==='跳跳二号'&&document.querySelector('.sx-state')?.textContent==='已同步'`,
    );
    assert.equal(await area('blocks'), 'main');
    assert.equal(await area('stage'), 'right');
    await wait(`ScratchBlocks.getMainWorkspace().getAllBlocks().some(b=>b.getFieldValue('NUM')==='135')`);
    await run('green');
    await wait('vm.editingTarget.x===135');
    await run('stop');
    await capture('restored-scratch');
    console.log('SNAPX Scratch restart OK');
    return;
  }
  // Start from Explorer, without pre-opening the reference view.
  await js(
    'window.sxDoc=sxTest.editors.all[0].editor.document.textEditorModel;window.sxOriginal=sxDoc.getValue();1',
  );
  await run('blocks');
  await pause(900);
  assert.equal(await area('blocks'), 'main');
  assert.equal(await area('stage'), 'right');
  console.log(
    'SNAPX view',
    await js(
      `[window.vm?.editingTarget?.getName(),document.querySelector('.sx-state')?.innerText,document.querySelectorAll('#view-0 .blocklyBlockCanvas .blocklyDraggable').length,document.querySelector('#stage-view canvas')?.offsetWidth,window.ScratchBlocks?.getMainWorkspace()?.getAllBlocks().map(b=>b.type).slice(0,12)]`,
    ),
  );
  assert.ok(
    await js(
      `document.querySelector('#roles-view [class*=stage-selector-wrapper]').getBoundingClientRect().width>45&&document.querySelector('#roles-view [class*=stage-selector-wrapper]').getBoundingClientRect().right<=document.querySelector('#roles-view').getBoundingClientRect().right+1`,
    ),
  );
  await wait(
    `document.querySelector('.sx-reference .blocklyFlyout')?.clientWidth>0 && !document.querySelector('.sx-blocks .blocklyFlyout')`,
  );
  assert.ok(
    await js(
      `(()=>{const ref=document.querySelector('.sx-reference').getBoundingClientRect(),scroll=document.querySelector('.sx-reference .blocklyFlyoutScrollbar').getBoundingClientRect();return scroll.right<=ref.right+1})()`,
    ),
    'Sidebar clips the flyout scrollbar',
  );
  await capture('blocks');
  await wait(`!!window.ScratchBlocks?.getMainWorkspace()?.getAllBlocks().some(b=>b.type==='motion_gotoxy')`);
  await js('window.sxVM=window.vm;sxDoc.setValue(sxOriginal.replace("-85", "105"))');
  await wait(
    `window.ScratchBlocks.getMainWorkspace().getAllBlocks().some(b=>b.getFieldValue('NUM')==='105')`,
  );
  await js(`document.querySelector('#stage-view [class*=green-flag_green-flag_]').click()`);
  await wait('vm.editingTarget.x===105');
  await run('stop');
  await js(
    `window.ScratchBlocks.getMainWorkspace().getAllBlocks().find(b=>b.getFieldValue('NUM')==='105').setFieldValue('123','NUM')`,
  );
  await wait('sxDoc.getValue().includes("123")');
  await js("sxStudio.run('core.save')");
  assert.ok(fs.readFileSync(path.join(data, 'SnapX', '起跳.snapx'), 'utf8').includes('123'));
  await js(`sxTest.shell.closeWidget('snapx.blocks').then(()=>true)`);
  await run('blocks');
  assert.ok(await js('sxVM===vm&&vm.editingTarget.x===105'));
  await run('costumes');
  await wait(`window.snapxTab===2&&document.querySelector('#view-2 canvas')?.offsetWidth>0`);
  await capture('costumes');
  await run('sounds');
  await wait(
    `window.snapxTab===3&&document.querySelector('#view-3 .sx-component')?.childElementCount>0&&!document.querySelector('#view-3').innerText.includes('出错了')`,
  );
  await capture('sounds');
  // Previously the first visit could mount Paint against an empty store.
  await run('costumes');
  await wait(`window.snapxTab===2 && document.querySelector('#view-2 canvas')?.offsetWidth>0 && !document.querySelector('#view-2').innerText.includes('出错了')`);
  await capture('costumes-reopen');
  await run('sounds');
  await wait(`window.snapxTab===3 && document.querySelector('#view-3 .sx-component')?.childElementCount>0 && !document.querySelector('#view-3').innerText.includes('出错了')`);
  await run('blocks');
  await pause(300);
  await run('beside');
  await pause(360);
  await capture('beside');
  const fits = `(()=>{const w=ScratchBlocks.getMainWorkspace(),r=document.querySelector('.sx-blocks').getBoundingClientRect();return w.getMetrics().viewWidth>200&&w.getTopBlocks().every(b=>{const box=b.getSvgRoot().getBoundingClientRect();return box.right<r.right&&box.left>=r.left})})()`;
  assert.ok(await js(fits));
  const locate = async () =>
    js(`(()=>{
    const w=ScratchBlocks.getMainWorkspace(), palette=w.getFlyout().getWorkspace();
    const b=palette.getAllBlocks().find(b=>b.type==='motion_movesteps' && b.getSvgRoot().getBoundingClientRect().width);
    if(!b) return null;
    const src=b.getSvgRoot().getBoundingClientRect(),dst=w.getParentSvg().getBoundingClientRect();
    return {sx:Math.round(src.left+15),sy:Math.round(src.top+11),dx:Math.round(dst.left+82),dy:Math.round(dst.top+dst.height*.68)};
  })()`);
  const mouse = (type, x, y, held = false) =>
    win.webContents.sendInputEvent({
      type,
      x: Math.round(x),
      y: Math.round(y),
      button: 'left',
      clickCount: 1,
      modifiers: held ? ['leftButtonDown'] : [],
    });
  const drag = async ({ sx, sy, dx, dy }) => {
    mouse('mouseMove', sx, sy);
    mouse('mouseDown', sx, sy);
    await pause(45);
    for (let i = 1; i <= 18; i++) {
      mouse('mouseMove', sx + ((dx - sx) * i) / 18, sy + ((dy - sy) * i) / 18, true);
      await pause(19);
    }
    mouse('mouseUp', dx, dy);
    await pause(340);
  };
  const result = () =>
    js(
      `ScratchBlocks.getMainWorkspace().getAllBlocks().filter(b=>b.type==='motion_movesteps').map(b=>{const r=b.getSvgRoot().getBoundingClientRect();return {left:r.left,top:r.top,id:b.id}})`,
    );

  const clickPoint = async (x, y) => {
    mouse('mouseMove', x, y);
    mouse('mouseDown', x, y);
    mouse('mouseUp', x, y);
    await pause(340);
  };
  const click = async (selector) => {
    const xy = await js(
      '(()=>{const r=document.querySelector(' +
        JSON.stringify(selector) +
        ').getBoundingClientRect();return [r.left+r.width/2,r.top+r.height/2]})()',
    );
    await clickPoint(...xy);
  };
  const graphical = `document.querySelector('.sx-reference .blocklyFlyout')?.clientWidth>0 && !document.querySelector('.sx-blocks .blocklyToolboxDiv') && ScratchBlocks.getMainWorkspace().getMetrics().toolboxWidth===0`;
  await wait(graphical);
  const toggle = '.sx-blocks .codicon-layout-sidebar-left';
  await click(toggle);
  await wait(`!document.querySelector('.sx-library').clientWidth`);
  await click(toggle);
  await wait(graphical);
  await wait(fits);
  await pause(380);
  const beforeDrop = await js('sxDoc.getValue()');
  const coords = await locate();
  assert.ok(coords, 'Missing motion block in the left panel');
  await drag(coords);
  await wait('sxDoc.getValue().includes("移动(10)")');
  const [dropped] = await result();
  assert.ok(
    dropped && Math.abs(dropped.left + 15 - coords.dx) < 3 && Math.abs(dropped.top + 11 - coords.dy) < 3,
    'Drop shifted between sidebar and split editor: ' + JSON.stringify({ coords, dropped }),
  );
  await capture('drag');
  const codePoint = await js(
    '(()=>{const r=sxTest.editors.all[0].node.getBoundingClientRect();return [r.left+80,r.top+80]})()',
  );
  await clickPoint(...codePoint);
  await wait(
    `document.querySelector('.sx-reference input').clientWidth>0 && !document.querySelector('.sx-library').clientWidth`,
  );
  await capture('reference-code');
  await click('.sx-blocks .blocklyMainBackground');
  await wait(graphical);
  await click('.sx-reference .scratchCategoryId-control');
  await wait(`!!document.querySelector('.sx-reference .scratchCategoryId-control.categorySelected')`);
  await capture('reference-control');
  await click('.sx-reference .scratchCategoryId-motion');
  await js('sxDoc.setValue(' + JSON.stringify(beforeDrop) + ')');
  await wait(`!ScratchBlocks.getMainWorkspace().getAllBlocks().some(b=>b.type==='motion_movesteps')`);
  console.log('SNAPX left palette, collapse, mouse drag, reverse sync, text and blocks focus OK');
  // The same coordinate was changed in two places. Resolve each way using the
  // real workbench controls, including the guard against saving stale data.
  const savedText = await js('sxDoc.getValue()');
  const setText = (value) => js('sxDoc.setValue(' + JSON.stringify(value) + ')');
  const ready = 'document.querySelector(".sx-state").textContent==="已同步"';
  await js(
    'window.allBlocks=()=>ScratchBlocks.getMainWorkspace().getAllBlocks(); window.setNum=(a,b)=>allBlocks().find(x=>x.getFieldValue("NUM")===a).setFieldValue(b,"NUM"); 1',
  );
  await js(
    'sxDoc.setValue(sxDoc.getValue().replace("-85, 80", "-85, 88").replace("等待(0.5)","等待(0.4)"));setNum("80","95");1',
  );
  await wait('document.querySelector(".sx-state").textContent.includes("查看差异")');
  assert.ok(await js('document.querySelector(".sx-state").textContent.includes("第 12 行")'));
  const diskCopy = fs.readFileSync(path.join(data, 'SnapX', '起跳.snapx'), 'utf8');
  assert.equal(await js('sxStudio.save()'), false);
  assert.equal(await js('sxStudio.dirty()'), 'review');
  assert.equal(fs.readFileSync(path.join(data, 'SnapX', '起跳.snapx'), 'utf8'), diskCopy);
  await wait('!!document.querySelector(".sx-review[open]")');
  assert.ok(
    await js(
      'document.querySelector(".sx-review").innerText.includes("88")&&document.querySelector(".sx-review").innerText.includes("95")',
    ),
  );
  await capture('sync-review');
  await js('document.querySelector(".sx-cancel").click()');
  await wait('!document.querySelector(".sx-review")');
  assert.ok(await js('sxDoc.getValue().includes("88")&&allBlocks().some(x=>x.getFieldValue("NUM")==="95")'));
  await run('reviewSync');
  await js('document.querySelector("[data-side=blocks]").click()');
  await wait(
    ready + '&&sxDoc.getValue().includes("-85, 95")&&allBlocks().some(x=>x.getFieldValue("NUM")==="0.4")',
  );
  await js('sxDoc.setValue(sxDoc.getValue().replace("-85, 95","-85, 87"));setNum("95","92");1');
  await wait('document.querySelector(".sx-state").textContent.includes("查看差异")');
  await js(
    'document.querySelector(".sx-state").click();document.querySelector("[data-side=source]").click()',
  );
  await wait(ready + '&&allBlocks().some(x=>x.getFieldValue("NUM")==="87")');
  console.log('SNAPX same-field review, absolute line, cancel and both resolutions OK');
  // Recreate the screenshot: a random destination and two detached stacks,
  // including an extra blank separator. Delete one and rename while pending.
  const fragment = [
    '    当 按下键("space") {',
    '        移到("_random_")',
    '    }',
    '    备用 {',
    '        等待(0.5)',
    '    }',
    '',
    '',
    '    备用 {',
    '        移动(10)',
    '    }',
    '}',
    '',
  ].join('\n');
  await setText(savedText.slice(0, savedText.indexOf('    当 绿旗')) + fragment);
  await wait(
    ready + '&&allBlocks().some(b=>b.type==="motion_goto")&&allBlocks().some(b=>b.type==="motion_movesteps")',
  );
  await js(
    'window.roleId=vm.editingTarget.id;window.hatId=allBlocks().find(b=>b.type==="event_whenkeypressed").id; sxDoc.setValue(sxDoc.getValue().replace("角色 跳跳", "角色 跳"));1',
  );
  await wait(
    ready +
      '&&vm.editingTarget.getName()==="跳"&&document.querySelector("#roles-view input").value==="跳"&&document.querySelector("#roles-view [class*=sprite-selector-item_sprite-name_]").textContent==="跳"',
  );
  assert.ok(await js('roleId===vm.editingTarget.id&&allBlocks().some(b=>b.id===hatId)'));
  await capture('sync-rename');
  await js(
    'allBlocks().find(b=>b.type==="control_wait").dispose(false,false);sxDoc.setValue(sxDoc.getValue().replace("角色 跳 {", "角色 跳跳 {"));1',
  );
  await wait(ready + '&&vm.editingTarget.getName()==="跳跳"&&!sxDoc.getValue().includes("等待(")');
  assert.ok(
    await js(
      'roleId===vm.editingTarget.id&&sxDoc.getValue().includes("移动(10)")&&sxDoc.getValue().includes("_random_")&&allBlocks().some(b=>b.id===hatId)',
    ),
  );
  console.log('SNAPX source rename, stable IDs, detached stack deletion + rename OK');
  // A simultaneous rename on both sides must never silently win.
  await js(
    'sxDoc.setValue(sxDoc.getValue().replace("角色 跳跳 {","角色 跳甲 {"));vm.renameSprite(roleId,"跳乙");1',
  );
  await wait('document.querySelector(".sx-state").textContent.includes("第 6 行")');
  await run('reviewSync');
  await wait('document.querySelector(".sx-review")?.innerText.includes("跳乙")');
  await js('document.querySelector("[data-side=source]").click()');
  await wait(ready + '&&vm.editingTarget.getName()==="跳甲"&&sxDoc.getValue().includes("角色 跳甲")');
  assert.ok(await js('roleId===vm.editingTarget.id&&allBlocks().some(b=>b.id===hatId)'));
  console.log('SNAPX both sides renamed same target OK');
  await setText(savedText);
  await wait(
    ready +
      '&&allBlocks().some(b=>b.getFieldValue("NUM")==="123")&&allBlocks().some(b=>b.getFieldValue("NUM")==="80")',
  );
  assert.ok(
    await js('sxTest.editors.all[0].isVisible&&sxTest.editors.all[0].editor.getControl().getModel()===sxDoc'),
  );
  await js(
    `sxDoc.setValue(sxDoc.getValue().replace('123','135')); vm.renameSprite(vm.editingTarget.id,'跳跳二号');`,
  );
  await wait(
    `sxDoc.getValue().includes('角色 跳跳二号') && ScratchBlocks.getMainWorkspace().getAllBlocks().some(b=>b.getFieldValue('NUM')==='135')`,
  );
  await js(`window.sxGood=sxDoc.getValue();sxDoc.setValue(sxGood+'\\n角色 半截 {')`);
  await wait(`document.querySelector('.sx-state').textContent.includes('草稿')`);
  assert.ok(
    await js(
      `vm.editingTarget.getName()==='跳跳二号'&&ScratchBlocks.getMainWorkspace().getAllBlocks().some(b=>b.getFieldValue('NUM')==='135')`,
    ),
  );
  await js('sxDoc.setValue(sxGood)');
  await wait(`document.querySelector('.sx-state').textContent==='已同步'`);
  assert.equal(await js('sxStudio.save()'), true);
  await run('green');
  await wait('vm.editingTarget.x===135');
  await run('stop');

  // Exercise Electron's actual blob download. Keep it out of the user's downloads directory.
  const file = path.join(data, 'out.sb3');
  const exported = new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(Error('导出未完成')), 7000);
    win.webContents.session.once('will-download', (_event, item) => {
      item.setSavePath(file);
      item.once('done', (_, status) => {
        clearTimeout(timer);
        if (status === 'completed') resolve();
        else reject(Error(status));
      });
    });
  });
  await run('export');
  await exported;
  const sb3 = JSON.parse(
    require('node:child_process').execFileSync('/usr/bin/unzip', ['-p', file, 'project.json'], {
      encoding: 'utf8',
    }),
  );
  assert.equal(sb3.targets[1].name, '跳跳二号');
  assert.ok(
    Object.values(sb3.targets[1].blocks).some((block) => String(block.inputs?.X?.[1]?.[1]) === '135'),
  );
  console.log('SNAPX SB3 OK');
  await js(`vm.renameCostume(0,'独有造型');`);
  await wait(`sxDoc.getValue().includes('独有造型')`);
  {
    const saved = await js('sxStudio.save()');
    assert.ok(saved);
  }
  await js('window.sxGood=sxDoc.getValue();true');
  const file2 = path.join(data, 'SnapX', '独立.snapx');
  const other = '舞台 {\n}\n角色 小方 {\n    当 绿旗被点击 {\n        移到(39, 41)\n    }\n}\n';
  fs.writeFileSync(file2, other);
  const openDoc = (name) =>
    js(
      `(async()=>{const file=${JSON.stringify(name)},open=sxTest.editors.all.find(w=>w.editor.uri.path.base===file);if(open)await sxTest.shell.activateWidget(open.id);else await sxTest.editors.open(sxTest.root.resolve(file),{preview:false,mode:'activate'});return true})()`,
    );
  await openDoc('独立.snapx');
  await run('blocks');
  await wait(`vm.editingTarget?.getName()==='小方'`);
  await run('green');
  await wait('vm.editingTarget.x===39&&vm.editingTarget.y===41');
  await run('stop');
  assert.ok(await js(`vm.editingTarget.sprite.costumes.every(c=>c.name!=='独有造型')`));
  assert.equal(await js('sxDoc.getValue()===sxGood'), true);
  await openDoc('起跳.snapx');
  await wait(
    `sxTest.editors.all.some(w=>w.editor.document.textEditorModel===sxDoc && w.isVisible && w.node.contains(document.activeElement))`,
  );
  await run('blocks');
  await wait(`vm.editingTarget.getName()==='跳跳二号'`);
  assert.equal(await js('vm.editingTarget.sprite.costumes[0].assetId'), sb3.targets[1].costumes[0].assetId);
  assert.equal(await js('vm.editingTarget.sprite.costumes[0].name'), '独有造型');
  assert.equal(await js('sxDoc.getValue()===sxGood'), true);
  await run('green');
  await wait('vm.editingTarget.x===135');
  await run('stop');
  assert.equal(fs.readFileSync(file2, 'utf8'), other);
  console.log('SNAPX two documents OK');
  await run('beside');
  await run('beside');
  await wait(fits);
  await capture('parallel');
  assert.equal(await js('sxTest.editors.all.filter(e=>e.editor.uri.path.base==="起跳.snapx").length'), 1);
  assert.ok(await js('sxTest.editors.all.some(w=>w.isVisible&&w.editor.document.textEditorModel===sxDoc)'));
  await js('sxStudio.save()');
  console.log('SNAPX view OK');
};

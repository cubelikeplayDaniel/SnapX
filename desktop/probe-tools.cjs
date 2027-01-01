const fs = require('node:fs'),
  path = require('node:path'),
  assert = require('node:assert/strict');
module.exports = async ({ win, js, data, capture, pause, wait, info, role, stage }) => {
  const save = (f, value) => fs.writeFileSync(path.join(data, f + '.json'), JSON.stringify(value, null, 2));
  const step = (s) => {
    console.log('TOOLS', s);
    fs.appendFileSync(path.join(data, 'tool.steps'), s + '\n');
  };
  const action = (id) => js('sxStudio.run(' + JSON.stringify('snapx.' + id) + ').then(()=>true)');
  const send = (e) => win.webContents.sendInputEvent(e);
  const click = async (expr) => {
    const pt = await js(
      '(()=>{const el=' +
        expr +
        ';if(!el)return;el.scrollIntoView({block:"nearest"}); const r=el.getBoundingClientRect(); if(!r.width||!r.height)return;return {x:Math.round(r.x+r.width/2),y:Math.round(r.y+r.height/2)}})()',
    );
    assert.ok(pt, 'not clickable: ' + expr);
    for (const type of ['mouseMove', 'mouseDown', 'mouseUp'])
      send({ type, ...pt, button: 'left', clickCount: 1 });
    await pause(110);
  };
  const visible = (selector, contains = '') =>
    'Array.from(document.querySelectorAll(' +
    JSON.stringify(selector) +
    ')).find(b=>b.clientWidth && b.innerText.includes(' +
    JSON.stringify(contains) +
    '))';
  const pick = async (s, txt) => {
    const expr = visible(s, txt);
    await wait('!!' + expr);
    await click(expr);
  };
  const input = (s) => {
    for (const keyCode of s) send({ type: 'char', keyCode });
  };
  const ed = 'sxTest.editors.currentEditor.editor.getControl()';
  const row = (panel, text) => visible('[id="snapx.' + panel + '"] .sx-hit', text);
  const view = async (mode) => {
    await action(mode);
    await wait('!!' + visible('.sx-tool [data-tool="' + mode + '"][aria-pressed="true"]'));
  };
  const verifyMode = (mode) =>
    wait('!!' + visible('.sx-tool [data-tool="' + mode + '"][aria-pressed="true"]'));
  const before = await js('P.full()');
  const original = await js('P.read(roleId).text');
  const marker = '// sxEdit725';
  if (process.argv.includes('--reopen')) {
    step('reopen');
    assert.ok(original.startsWith(marker));
    await view('changes');
    await wait('!!' + visible('.sx-empty', '没有未保存'));
    await view('history');
    await wait('!!' + row('revisions', '编辑源码'));
    assert.equal(await js('document.querySelectorAll(".sx-tool .sx-hit:not(:disabled)").length > 0'), true);
    assert.ok(
      await js('document.getElementById("snapx.revisions").innerText.includes("–") && P.history().length>1'),
    );
    await capture('history');
    assert.equal(before, fs.readFileSync(path.join(data, 'saved.snapx'), 'utf8'));
    step('reopened-ok');
    return;
  }
  step('outline');
  await view('outline');
  await pick('[id="snapx.explorer"] .sx-hit', '舞台');
  await wait('P.list().selected===stageId');
  await pick('[id="snapx.explorer"] .sx-hit', role.name);
  await wait('P.list().selected===roleId');
  step('messages');
  await pick('.sx-tool button[data-tool="messages"]');
  await verifyMode('messages');
  if (process.argv.includes('--events')) {
    await pick('[id="snapx.explorer"] .sx-hit', '接收');
    await wait(ed + '.getModel().getLineContent(' + ed + '.getPosition().lineNumber).includes("收到消息")');
    await capture('broadcasts');
  }
  step('media');
  await view('media');
  const asset = await js('vm.runtime.targets.find(t=>!t.isStage && t.isOriginal).sprite.costumes[0].name');
  await wait('!!' + row('explorer', asset));
  await capture('media');
  if (!process.argv.includes('--events')) {
    await click(row('explorer', asset));
    await wait(
      '!!document.querySelector(".sx-costumes")?.clientWidth && vm.editingTarget.getName()===' +
        JSON.stringify(role.name),
    );
    await view('outline');
    await click(row('explorer', role.name));
  }
  step('watch');
  await view('variables');
  await wait('!!' + visible('.sx-tool tbody tr'));
  await pick('.sx-tool button[title="固定监视"]');
  await pick('.sx-tool button', '仅固定');
  assert.equal(await js('document.querySelectorAll(".sx-tool tbody tr").length'), 1);
  await pick('.sx-tool button', '仅固定');
  await capture('watch');
  await view('sprites');
  await wait('!!' + visible('.sx-tool tbody tr', role.name));
  await pick('.sx-tool button', '冻结');
  const frozen = await js('document.querySelector(".sx-tool tbody").innerText');
  await action('green');
  await pause(470);
  if (!process.argv.includes('--events')) {
    await click('document.querySelector("#stage-view canvas")');
    send({ type: 'keyDown', keyCode: 'Space' });
    await pause(85);
    send({ type: 'keyUp', keyCode: 'Space' });
    await wait('vm.runtime.targets.some(t=>!t.isStage&&t.x===128)');
    await pause(400);
  }
  assert.equal(await js('document.querySelector(".sx-tool tbody").innerText'), frozen);
  await pick('.sx-tool button', '恢复刷新');
  await pause(420);
  const text = await js('document.querySelector(".sx-tool tbody").innerText');
  if (!process.argv.includes('--events')) {
    assert.ok(frozen.includes('x -144'), frozen);
    assert.ok(text.includes('x 128'), text);
  }
  save('sample', { frozen, running: text });
  await capture('sprites');
  await view('threads');
  await pause(380);
  const live = await js('document.querySelector("[id=\\"snapx.watch\\"] .sx-results").innerText');
  save('threads', live);
  if (process.argv.includes('--events')) {
    assert.match(live, /线程 1/);
    await capture('threads');
  }
  await action('stop');
  await pause(300);
  assert.equal(await js('P.full()'), before);
  assert.equal(await js('P.list().version'), info.version);
  if (process.argv.includes('--events')) {
    step('events-ok');
    return;
  }
  step('type');
  await view('outline');
  await click(row('explorer', role.name));
  await wait('P.list().selected===roleId');
  await js(ed + '.focus();' + ed + '.setPosition({lineNumber:1,column:1});true');
  input(marker);
  send({ type: 'keyDown', keyCode: 'Enter' });
  send({ type: 'char', keyCode: '\r' });
  send({ type: 'keyUp', keyCode: 'Enter' });
  await wait(
    'P.read(roleId).text.startsWith("// sxEdit725\\n") && P.read(roleId).synced===P.read(roleId).text',
  );
  step('diff');
  await view('changes');
  await wait('!!' + visible('.sx-add', 'sxEdit725'));
  await capture('diff');
  await view('outline');
  await click(row('explorer', '舞台'));
  await wait('P.list().selected===stageId');
  step('search');
  await view('search');
  await pick('.sx-tool input[aria-label="全文筛选"]');
  input('sxEdit725');
  await wait('!!' + row('explorer', 'sxEdit725'));
  await click(row('explorer', 'sxEdit725'));
  await wait('P.list().selected===roleId && ' + ed + '.getPosition().lineNumber===1');
  await capture('search');
  step('save');
  assert.ok(await js('sxStudio.save()'));
  assert.equal(await js('P.read(stageId).text'), before.slice(0, before.length - original.length - 1));
  fs.writeFileSync(path.join(data, 'saved.snapx'), await js('P.full()'));
  await js('sxStudio.store()');
  step('saved-ok');
};

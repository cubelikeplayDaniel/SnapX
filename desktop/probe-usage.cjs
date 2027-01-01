// A separate keyboard/pointer exercise, in a hidden, disposable copy. Do not
// use P.flush(), model.setValue(), VM setters or injected Blockly edits here.
const fs = require('node:fs'),
  path = require('node:path'),
  assert = require('node:assert/strict');
module.exports = async ({ win, js, data, capture, pause, wait, act, info, role, stage }) => {
  const step = (s) => fs.appendFileSync(path.join(data, 'steps'), s + '\n');
  const send = (e) => win.webContents.sendInputEvent(e);
  const press = (keyCode) => {
    send({ type: 'keyDown', keyCode });
    send({ type: 'keyUp', keyCode });
  };
  const type = (s) => {
    for (const keyCode of s) send({ type: 'char', keyCode });
  };
  const point = async (expression) => {
    const pt = await js(
      '(()=>{const el=' +
        expression +
        ';if(!el)return null;el.scrollIntoView({block:"nearest"});const r=el.getBoundingClientRect();if(!r.width||!r.height)return null;return {x:Math.round(r.x+r.width/2),y:Math.round(r.y+r.height/2)}})()',
    );
    assert.ok(pt, 'not visible: ' + expression);
    return pt;
  };
  const click = (pt) => {
    send({ type: 'mouseMove', ...pt });
    for (const type of ['mouseDown', 'mouseUp']) send({ type, button: 'left', clickCount: 1, ...pt });
  };
  const tap = async (expression) => click(await point(expression));
  const editor = 'sxTest.editors.currentEditor.editor.getControl()';
  const selected = (id) =>
    'P.list().selected===' +
    id +
    '&&sxTest.editors.currentEditor?.editor.document.textEditorModel===modelFor(' +
    id +
    ')';
  const stageTile = 'document.querySelector("#roles-view [class*=stage-selector-wrapper]")';
  const roleTile =
    'Array.from(document.querySelectorAll("#roles-view [class*=sprite-selector-item_sprite-name_]")).find(x=>x.textContent===P.read(roleId).name)';
  const nameBox = 'document.querySelector("#roles-view input")';
  const green = 'document.querySelector("#stage-view [class*=green-flag_green-flag_]")';
  const stop =
    'document.querySelector("#stage-view [class*=stop-all_stop-all_],#stage-view [class*=stop-all_stop-button_],#stage-view [class*=stop-all_stop_]")';
  const clean = 'P.list().units.every(x=>!x.conflict&&!x.draft)';
  if (process.argv.includes('--comment'))
    return require('./probe-comment.cjs')({
      js, data, capture, wait, act, step, send, roleTile, tap, selected, pause,
    });
  if (process.argv.includes('--session'))
    return require('./probe-session.cjs')({
      win,
      js,
      data,
      capture,
      pause,
      wait,
      act,
      info,
      role,
      stage,
      step,
      send,
      press,
      type,
      point,
      click,
      tap,
      editor,
      selected,
      stageTile,
      roleTile,
      nameBox,
      green,
      stop,
      clean,
    });
  const saved = path.join(data, 'usage.json');
  if (process.argv.includes('--reopen')) {
    step('reopen');
    const prior = JSON.parse(fs.readFileSync(saved));
    assert.equal(role.id, prior.role);
    assert.equal(info.projectId, prior.id);
    assert.equal(role.name, 'SXquick662');
    if (process.argv.includes('--pose'))
      assert.equal(await js('vm.runtime.targets.find(t=>!t.isStage&&t.getName()==="SXquick662").x'), 73);
    assert.equal(await js('P.read(stageId).text'), prior.draft);
    assert.ok(
      await js('P.read(roleId).text.includes("41327")&&P.list().units.find(x=>x.id===stageId).draft'),
    );
    step('undo-draft');
    await tap(stageTile);
    await wait(selected('stageId'));
    await js(editor + '.focus();' + editor + '.setPosition({lineNumber:1,column:2});true');
    press('Backspace');
    await wait(clean);
    assert.equal(await js('P.read(stageId).text'), prior.initial);
    await js('sxStudio.run("core.save")');
    step('export');
    await js('sxStudio.run("snapx.export")');
    await pause(680);
    if (process.argv.includes('--pose'))
      await wait('sxTest.problems.findMarkers({owner:"snapx"}).length===0');
    console.log(
      'markers after repair',
      await js(
        'JSON.stringify(sxTest.problems.findMarkers({owner:"snapx"}).slice(0,3).map(m=>[m.uri?.path?.base,m.data.message]))',
      ),
    );
    await capture('reopened');
    return;
  }
  step('select-stage');
  await wait('!!' + green);
  await tap(stageTile);
  await wait(selected('stageId'));
  const initial = await js('P.read(stageId).text');
  const sprite = await point(roleTile);
  step('type-and-switch');
  await js(editor + '.focus();' + editor + '.setPosition({lineNumber:1,column:1});true');
  type('!');
  click(sprite);
  await wait(selected('roleId'));
  await wait('P.list().units.find(x=>x.id===stageId).draft');
  const draft = await js('P.read(stageId).text');
  assert.equal(draft, '!' + initial);
  step('edit-and-rename');
  const rename = await point(nameBox);
  // Insert into Monaco's focused input, then immediately blur to the name box.
  await act(() => {
    const ed = sxTest.editors.currentEditor.editor.getControl(),
      m = ed.getModel();
    let lineNumber = m.getLineCount();
    while (lineNumber > 1 && !m.getLineContent(lineNumber).trim()) lineNumber--;
    const column = m.getLineContent(lineNumber).lastIndexOf('}') + 1;
    if (!column) throw Error('role closing brace missing');
    ed.focus();
    ed.setPosition({ lineNumber, column });
    ed.revealLine(lineNumber);
  });
  await act(() => {
    const data = new DataTransfer();
    data.setData('text/plain', '    备用 {\n        等待(41327)\n    }\n');
    document.activeElement.dispatchEvent(
      new ClipboardEvent('paste', { clipboardData: data, bubbles: true, cancelable: true }),
    );
  });
  click(rename);
  await wait('document.activeElement===' + nameBox);
  await js('document.activeElement.select()');
  type('SXquick662');
  send({ type: 'keyDown', keyCode: 'Enter' });
  send({ type: 'char', keyCode: '\r' });
  send({ type: 'keyUp', keyCode: 'Enter' });
  await wait('vm.editingTarget.getName()==="SXquick662"');
  await tap('document.querySelectorAll("#roles-view input")[1]');
  await wait(
    'P.read(roleId).name==="SXquick662"&&P.read(roleId).synced.includes("41327")&&!P.list().units.some(x=>x.conflict)',
  );
  assert.equal(await js('P.read(stageId).text'), draft);
  step('run');
  await js('window.usageRan=0;vm.on("PROJECT_START",()=>usageRan++);true');
  const geometry = await act(() => {
    const root = document.querySelector('#stage-view').getBoundingClientRect();
    const targets = ['[class*=green-flag_green-flag_]', 'canvas'].map((s) =>
      document.querySelector('#stage-view ' + s),
    );
    const boxes = targets.map((el) => el.getBoundingClientRect());
    const r = boxes[0],
      flag = document.elementFromPoint(r.x + r.width / 2, r.y + r.height / 2);
    return {
      size: [vm.runtime.stageWidth, vm.runtime.stageHeight],
      hit: targets[0] === flag || targets[0].contains(flag),
      fits: boxes.every(
        (b) =>
          b.width > 0 &&
          b.height > 0 &&
          b.x >= root.x - 2 &&
          b.right <= root.right + 2 &&
          b.y >= root.y - 2 &&
          b.bottom <= root.bottom + 2,
      ),
      boxes: [root, ...boxes].map((b) => [b.x, b.y, b.width, b.height].map(Math.round)),
    };
  });
  fs.writeFileSync(path.join(data, 'geometry.json'), JSON.stringify(geometry));
  assert.ok(geometry.fits && geometry.hit, 'stage or green flag clipped: ' + JSON.stringify(geometry));
  await tap(green);
  await wait('usageRan>0');
  await pause(720);
  await capture('playing');
  step('stop');
  await js('window.usageStopped=0;vm.runtime.on("PROJECT_STOP_ALL",()=>usageStopped++);true');
  await tap(stop);
  await wait('usageStopped>0 && !vm.runtime.threads.some(t=>!t.updateMonitor)');
  if (process.argv.includes('--pose')) {
    step('manual-position');
    const input = 'document.querySelectorAll("#roles-view input")[1]';
    await tap(input);
    await wait('document.activeElement===' + input);
    await js('document.activeElement.select()');
    type('73');
    send({ type: 'keyDown', keyCode: 'Enter' });
    send({ type: 'char', keyCode: '\r' });
    send({ type: 'keyUp', keyCode: 'Enter' });
    await wait('vm.editingTarget.x===73');
  }
  step('save');
  await js('sxStudio.run("core.save")');
  fs.writeFileSync(saved, JSON.stringify({ id: info.projectId, role: role.id, initial, draft }));
  await capture('save-with-draft');
  step('saved');
};

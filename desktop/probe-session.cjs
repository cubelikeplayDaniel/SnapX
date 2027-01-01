// Edit a property and run immediately, without a debounce gap. The second session
// edits another role, checks the graphic workspace and verifies the final export.
const fs = require('node:fs'),
  path = require('node:path'),
  assert = require('node:assert/strict');
module.exports = async ({
  js,
  press,
  data,
  capture,
  pause,
  wait,
  act,
  info,
  role,
  step,
  send,
  type,
  point,
  click,
  tap,
  editor,
  selected,
  stageTile,
  roleTile,
  green,
  stop,
  clean,
}) => {
  const save = () => js('sxStudio.run("core.save")');
  const local = (k) => path.join(data, k);
  const target = info.units.filter((u) => u.name !== null)[1] || role;
  const otherTile = roleTile.replace('roleId', 'nextId');
  await js('window.nextId=' + JSON.stringify(target.id) + ';true');
  const canvas = 'document.querySelector("#stage-view canvas")';
  const xBox = 'document.querySelectorAll("#roles-view input")[1]';
  const xRead = 'vm.runtime.targets.find(t=>t.isOriginal&&!t.isStage&&t.getName()===P.read(roleId).name).x';
  const whenReady = async (id, card) => {
    await tap(card);
    await wait(selected(id) + '&&vm.editingTarget.getName()===P.read(' + id + ').name');
  };
  const start = async () =>
    js(
      'window.countRun=0;window.countStop=0;vm.on("PROJECT_START",()=>countRun++);vm.runtime.on("PROJECT_STOP_ALL",()=>countStop++);true',
    );
  const end = async () => {
    const n = await js('countStop');
    await tap(stop);
    await wait('countStop>' + n + '&&!vm.runtime.threads.some(t=>!t.updateMonitor)');
  };
  await wait('!!' + green + '&&!!(' + roleTile + ')');
  if (!process.argv.includes('--reopen')) {
    step('select-first');
    await whenReady('roleId', roleTile);
    const initial = await js(xRead),
      x = initial === 73 ? 74 : 73;
    const expected = {
      x,
      initial,
      first: role.id,
      second: target.id,
      name: role.name,
      other: target.name,
      projectId: info.projectId,
    };
    fs.writeFileSync(local('session.json'), JSON.stringify(expected));
    await start();
    await act(() => {
      window.sample = { spaces: 0 };
      vm.on('PROJECT_START', () => {
        sample.beforeScripts = vm.editingTarget.x;
      });
      vm.runtime.on('KEY_PRESSED', (key) => {
        if (key === 'space') sample.spaces++;
      });
    });
    const flag = await point(green);
    step('coordinate-and-immediate-green');
    await tap(xBox);
    await wait('document.activeElement===' + xBox);
    await js('document.activeElement.select()');
    type(String(x));
    send({ type: 'keyDown', keyCode: 'Enter' });
    send({ type: 'char', keyCode: '\r' });
    send({ type: 'keyUp', keyCode: 'Enter' });
    click(flag);
    await wait('countRun>0');
    await pause(550);
    expected.running = await js(xRead);
    await capture('running');
    step('stage-key');
    await tap(canvas);
    send({ type: 'keyDown', keyCode: 'Space' });
    await pause(160);
    send({ type: 'keyUp', keyCode: 'Space' });
    await pause(370);
    expected.afterKey = await js(xRead);
    Object.assign(
      expected,
      await act(() => ({
        ...sample,
        backdrop: vm.runtime.getTargetForStage().currentCostume,
        held: vm.runtime.ioDevices.keyboard.getKeyIsDown('space'),
      })),
    );
    fs.writeFileSync(local('session.json'), JSON.stringify(expected));
    await capture('key');
    step('focus-and-release');
    send({ type: 'keyDown', keyCode: 'Right' });
    await wait('vm.runtime.ioDevices.keyboard.getKeyIsDown("right arrow")');
    await tap(editor + '.getDomNode()');
    await wait(editor + '.getDomNode().contains(document.activeElement)');
    expected.focus = await act(() => ({
      active: document.activeElement.className,
      domFocus: document.hasFocus(),
      arrow: vm.runtime.ioDevices.keyboard.getKeyIsDown('right arrow'),
    }));
    fs.writeFileSync(local('session.json'), JSON.stringify(expected));
    assert.equal(expected.focus.arrow, false, '角色在切回代码后仍收到方向键');
    send({ type: 'keyUp', keyCode: 'Right' });
    press('Space');
    await js('new Promise(done=>requestAnimationFrame(()=>done(true)))');
    assert.equal(await js('sample.spaces'), expected.spaces, '编辑器空格触发了游戏');
    expected.releasedOnBlur = true;
    step('stop-save');
    await end();
    await save();
    fs.writeFileSync(local('session.json'), JSON.stringify(expected));
    await capture('stopped');
    assert.equal(expected.beforeScripts, x, '回车没有提交坐标');
    assert.equal(expected.spaces, 1, '舞台空格未送达或重复触发');
    assert.equal(expected.held, false, '舞台空格未释放');
    return;
  }
  step('check-reopened');
  const expected = JSON.parse(fs.readFileSync(local('session.json')));
  assert.equal(expected.projectId, info.projectId);
  assert.equal(role.id, expected.first);
  assert.equal(target.id, expected.second);
  expected.reopened = await js(xRead);
  fs.writeFileSync(local('session.json'), JSON.stringify(expected));
  await capture('reopen');
  step('next-role');
  await whenReady('nextId', otherTile);
  const tile = await point(stageTile);
  await act(() => {
    const ed = sxTest.editors.currentEditor.editor.getControl(),
      m = ed.getModel();
    let lineNumber = m.getLineCount();
    while (lineNumber > 1 && !m.getLineContent(lineNumber).trim()) lineNumber--;
    const column = m.getLineContent(lineNumber).lastIndexOf('}') + 1;
    if (!column) throw Error('no sprite close');
    ed.focus();
    window.pastePosition = { lineNumber, column };
    ed.setPosition(pastePosition);
    ed.revealLine(lineNumber);
  });
  await wait(editor + '.getDomNode().contains(document.activeElement)&&' + selected('nextId'));
  await act(() => {
    const data = new DataTransfer();
    data.setData('text/plain', '    备用 {\n        等待(71329)\n    }\n');
    const m = modelFor(nextId);
    const before = m.getValue();
    const ed = sxTest.editors.currentEditor.editor.getControl();
    if (!ed.getPosition().equals(pastePosition)) throw Error('粘贴前编辑器光标已移动');
    document.activeElement.dispatchEvent(
      new ClipboardEvent('paste', { clipboardData: data, bubbles: true, cancelable: true }),
    );
    window.pasteTarget = {
      input: document.activeElement.className,
      changed: m.getValue() !== before,
      inserted: m.getLineContent(pastePosition.lineNumber + 1).includes('71329'),
    };
  });
  step('paste-and-switch');
  click(tile);
  await wait(selected('stageId'));
  const inspectPaste = () =>
    act(() => {
      const unit = P.read(nextId);
      return {
        pasteTarget,
        name: unit.name,
        tail: unit.text.slice(-180),
        synced: unit.synced.slice(-140),
        dirty: P.list()
          .units.filter((x) => x.conflict || x.draft)
          .map((x) => [x.name, x.draft, x.conflict]),
        focus: document.activeElement.tagName,
      };
    });
  try {
    await wait('P.read(nextId).synced.includes("71329")&&' + clean);
  } finally {
    fs.writeFileSync(local('paste.json'), JSON.stringify(await inspectPaste()));
  }
  assert.ok(await js('pasteTarget.changed && pasteTarget.inserted'), '切换前粘贴没有同步写入角色文档');
  await whenReady('nextId', otherTile);
  step('view-blocks');
  await js('sxStudio.run("snapx.blocks")');
  await wait(
    'window.snapxTab===0&&ScratchBlocks.getMainWorkspace()?.getAllBlocks().some(b=>b.getFieldValue("NUM")==="71329")',
  );
  await capture('other-blocks');
  step('save-again');
  await save();
  await js('sxStudio.run("snapx.export")');
  step('export');
  assert.equal(expected.reopened, expected.x, '启动前输入的 X 在重开时丢失');
};

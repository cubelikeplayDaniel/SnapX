// Exercise the real bubble handle in a disposable copy of Dawn. Only centering
// the viewport and invoking the workspace's undo/redo use Blockly commands.
const fs = require('node:fs'),
  path = require('node:path'),
  assert = require('node:assert/strict');
module.exports = async ({ js, data, capture, wait, act, step, send, roleTile, tap, selected, pause }) => {
  const file = path.join(data, 'motion.json');
  const state = () => js('JSON.stringify(vm.editingTarget.comments["sx-drag"])').then(JSON.parse);
  await wait('!!(' + roleTile + ')');
  await tap(roleTile);
  await wait(selected('roleId'));
  const initial = await state();
  if (process.argv.includes('--reopen')) {
    assert.deepEqual(initial, JSON.parse(fs.readFileSync(file)).after);
    await js('sxStudio.run("snapx.export")');
    step('export');
    return;
  }
  assert.deepEqual([initial.x, initial.y], [275, 45]);
  step('blocks');
  await js('sxStudio.run("snapx.blocks")');
  await wait('window.snapxTab===0&&!!ScratchBlocks.getMainWorkspace()?.getBlockById("h")?.comment?.bubble_');
  await js('ScratchBlocks.getMainWorkspace().centerOnBlock("h");true');
  await capture('bubble-before');
  const pt = await act(() => {
    const block = ScratchBlocks.getMainWorkspace().getBlockById('h');
    const r = block.comment.bubble_.bubbleGroup_.getBoundingClientRect();
    const x = Math.round(r.right - 90), y = Math.round(r.top + 10);
    return { x, y, handle: document.elementFromPoint(x, y)?.classList.contains('scratchCommentTopBar') };
  });
  assert.ok(pt.handle, '鼠标没有命中注释标题栏');
  const before = await state();
  assert.deepEqual(before, initial, '仅打开积木视图就改变了注释');
  const move = (type, i) => send({
    type, x: pt.x - i * 5, y: pt.y + i * 4, button: 'left', clickCount: 1,
    ...(type === 'mouseMove' && i ? { modifiers: ['leftButtonDown'] } : {}),
  });
  step('drag');
  move('mouseMove', 0);
  move('mouseDown', 0);
  for (let i = 1; i <= 10; i++) {
    move('mouseMove', i);
    await pause(24);
  }
  move('mouseUp', 10);
  await capture('bubble-after');
  const after = await state();
  assert.ok(after.x < before.x - 15 && after.y > before.y + 15);
  const replay = async (redo, target) => {
    step(redo ? 'redo' : 'undo');
    await js('ScratchBlocks.getMainWorkspace().undo(' + redo + ');true');
    await wait('vm.editingTarget.comments["sx-drag"].x===' + target.x);
    const current = await state();
    assert.deepEqual(current, target);
    return current;
  };
  const undo = await replay(false, before);
  const redo = await replay(true, after);
  fs.writeFileSync(file, JSON.stringify({ initial, before, after, pt, undo, redo }, null, 2));
  await js('sxStudio.run("core.save")');
  step('saved');
};

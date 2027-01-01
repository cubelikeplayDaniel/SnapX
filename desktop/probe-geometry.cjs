const fs = require('node:fs'),
  path = require('node:path'),
  assert = require('node:assert/strict');
// Inspect drawn glyphs relative to their OWN SVG path, not to a nested stack/next block.
function measure() {
  const result = {};
  for (const scope of ['.sx-library .blocklyFlyout', '.sx-blocks .blocklyWorkspace']) {
    const rows = [],
      boxes = [],
      overlaps = [];
    for (const image of document.querySelectorAll(scope + ' [data-shapes] image')) {
      const r = image.getBoundingClientRect();
      if (r.width && r.height) boxes.push({ r, name: '图标' });
    }
    for (const text of document.querySelectorAll(scope + ' [data-shapes] .blocklyText')) {
      const block = text.closest('[data-shapes]');
      const r = text.getBoundingClientRect();
      const p = block?.querySelector(':scope > .blocklyPath')?.getBoundingClientRect();
      if (!p || !r.width || r.bottom < 0 || r.top > innerHeight) continue;
      for (const prev of boxes) {
        const x = Math.min(prev.r.right, r.right) - Math.max(prev.r.left, r.left);
        const y = Math.min(prev.r.bottom, r.bottom) - Math.max(prev.r.top, r.top);
        if (x > 2 && y > 3) overlaps.push([prev.name, text.textContent, x, y]);
      }
      boxes.push({ r, name: text.textContent });
      rows.push({
        name: text.textContent,
        left: Math.round(r.left - p.left),
        right: Math.round(p.right - r.right),
        width: Math.round(r.width),
        block: Math.round(p.width),
        x: text.getAttribute('x'),
      });
    }
    result[scope] = {
      checked: rows.length,
      overlaps,
      errors: rows.filter((x) => x.left < -1 || x.right < -1),
      sample: rows.slice(0, 9),
    };
  }
  return result;
}
module.exports = async ({ win, js, data, capture, pause, wait }) => {
  const action = (id) => js('sxStudio.run(' + JSON.stringify('snapx.' + id) + ').then(()=>true)');
  await action('stage');
  await wait(
    'window.vm?.editingTarget && window.ScratchBlocks?.getMainWorkspace() && document.querySelector(".sx-state")?.textContent==="已同步"',
  );
  const workspace = 'ScratchBlocks.getMainWorkspace()';
  const probe =
    '(()=>{const ws=' +
    workspace +
    ';const f=ws.getAllBlocks().flatMap(b=>b.inputList.flatMap(i=>i.fieldRow)).find(f=>f.textElement_?.textContent);return {field:typeof ScratchBlocks.Field?.getCachedWidth, render:typeof ws.render, flyout:typeof ws.getFlyout().reflow, sample:f&&[f.getText(),f.size_.width,f.textElement_.getComputedTextLength(),typeof f.updateWidth], hidden:!ws.getParentSvg().getBoundingClientRect().width}})()';
  const switchTargets = async () => {
    for (const stage of [true, false]) {
      const selector = stage
        ? '#roles-view [class*=stage-selector-wrapper]'
        : '#roles-view [class*=sprite-selector-item_sprite-name_]';
      const pt = await js(
        '(()=>{const r=document.querySelector(' +
          JSON.stringify(selector) +
          ').getBoundingClientRect(); return {x:Math.round(r.x+r.width/2),y:Math.round(r.y+r.height/2)}})()',
      );
      for (const type of ['mouseMove', 'mouseDown', 'mouseUp'])
        win.webContents.sendInputEvent({ type, ...pt, button: 'left', clickCount: 1 });
      await wait('!!vm.editingTarget.isStage===' + stage);
      await pause(250);
    }
  };
  const resumed = process.argv.includes('--resume');
  const hidden = await js(probe);
  fs.writeFileSync(path.join(data, resumed ? 'restored-width.json' : 'hidden.json'), JSON.stringify(hidden));
  console.log('stage-only', hidden);
  await action('blocks');
  await wait(
    '!!document.querySelector(".sx-library .blocklyFlyout [data-shapes] .blocklyText") && !!document.querySelector(".sx-blocks [data-shapes] .blocklyText")',
  );
  const results = {};
  async function check(name) {
    if (resumed) name = 'restored-' + name;
    await capture(name);
    results[name] = await js('(' + measure.toString() + ')()');
    fs.writeFileSync(
      path.join(data, resumed ? 'restored.json' : 'geometry.json'),
      JSON.stringify(results, null, 2),
    );
  }
  await check('first');
  await js(
    'sxTest.shell.activateWidget(sxTest.editors.all.find(e=>e.editor.uri.path.ext===".snapx").id).then(()=>true)',
  );
  await pause(240);
  await switchTargets();
  console.log('after role switch', await js(probe));
  await action('blocks');
  await check('return');
  await js('sxTest.shell.collapsePanel("left").then(()=>true)');
  await pause(160);
  await action('blocks');
  await check('reopen');
  console.log('after reopen', await js(probe));
  await js('sxStudio.store()');
  assert.ok(hidden.sample?.[1] > 0, 'hidden field measured at zero');
  for (const snapshot of Object.values(results))
    for (const v of Object.values(snapshot)) {
      assert.ok(v.checked > 0, 'empty geometry');
      assert.deepEqual(v.errors, []);
      assert.deepEqual(v.overlaps, []);
    }
};

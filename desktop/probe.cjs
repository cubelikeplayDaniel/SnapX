const fs = require('node:fs'),
  path = require('node:path'),
  assert = require('node:assert/strict');
const pause = (n) => new Promise((resolve) => setTimeout(resolve, n));
module.exports = async (win, js, data, control) => {
  async function wait(test) {
    for (let i = 0; i < 50; i++) {
      if (await js(test)) return;
      await pause(125);
    }
    throw Error('timeout: ' + test + '; ' + (await js('document.body.innerText.slice(-500)')));
  }
  const capture = async (n) => {
    await pause(380);
    fs.writeFileSync(path.join(data, n + '.png'), (await win.webContents.capturePage()).toPNG());
  };
  if (process.argv.includes('--corpus')) {
    await js(`window.sxErrors=[];
     window.addEventListener('error',e=>{if(e.error)sxErrors.push(String(e.error.stack||e.message).slice(0,1400))});
     window.addEventListener('unhandledrejection',e=>sxErrors.push(String(e.reason?.stack||e.reason).slice(0,1400)));true`);
  }
  await wait('!!window.sxTest');
  await pause(650);
  await js(
    `Array.from(document.querySelectorAll('button')).find(b=>/No, I don|否，我不|不信任|不，我不/.test(b.innerText))?.click()`,
  );
  await pause(270);
  const info = await js(
    `[sxTest.editors.all.map(e=>e.editor.uri.path.base),sxTest.commands.commandIds.length,localStorage.getItem("localeId"),sxTest.commands.commandIds.filter(x=>/snapx|showCommands|file-search.openFile|search-in-workspace.open/.test(x))]`,
  );
  console.log('SNAPX', info);
  if (process.argv.includes('--runtime-update')) {
    await require('./probe-runtime.cjs')({ win, js, data, capture, pause, wait, control });
    require('electron').app.exit(0);
    return;
  }
  if (process.argv.includes('--geometry')) {
    await require('./probe-geometry.cjs')({ win, js, data, capture, pause, wait });
    require('electron').app.exit(0);
    return;
  }
  if (process.argv.includes('--split')) {
    try {
      await require('./probe-split.cjs')({ win, js, data, capture, pause, wait });
      if (process.argv.includes('--corpus')) {
        const errors = await js('window.sxErrors.slice(0,5)');
        if (errors.length) {
          fs.appendFileSync(path.join(data, 'unhandled.log'), errors.join('\n') + '\n');
          throw Error('Unhandled renderer error: ' + errors[0]);
        }
      }
    } catch (e) {
      await capture('split-failure');
      console.log(
        'SNAPX split failure',
        await js(
          "[document.body.innerText.slice(-750),document.querySelector('.sx-state')?.textContent,window.snapxProject?.list(),window.vm?.editingTarget?.getName()]",
        ).catch(() => null),
      );
      throw e;
    }
    require('electron').app.exit(0);
    return;
  }
  if (process.argv.includes('--scratch')) {
    try {
      await require('./probe-scratch.cjs')({ win, js, data, capture, pause, wait });
    } catch (e) {
      await capture('failure');
      console.log(
        'SNAPX failure',
        await js(
          `[document.body.innerText.slice(-300),window.vm?.runtime.targets.map(x=>x.getName()),window.snapxTab,document.querySelector('#sx-project-root')?.innerText.slice(-200)]`,
        ),
      );
      throw e;
    }
    win.close();
    return;
  }
  if (!process.argv.includes('--resume')) await capture('workbench');
  if (process.argv.includes('--resume')) {
    assert.equal(info[0].length, 3);
    assert.equal(info[0].filter((x) => x === '起跳.snapx').length, 2);
    assert.equal(
      await js(
        `sxTest.editors.all.filter(e=>e.editor.uri.path.base==='起跳.snapx').every(e=>e.editor.document.getText().includes('落盘验证'))`,
      ),
      true,
    );
    await capture('restored');
    console.log('SNAPX restart ok');
    win.close();
    return;
  }
  await js("sxStudio.run('snapx.reference')");
  assert.equal(
    await js("sxTest.widgets.getWidget('snapx.reference').then(w=>sxTest.shell.getAreaFor(w))"),
    'left',
  );
  await wait('!!document.querySelector(".sx-reference summary")');
  await js(
    `window.sxDoc=sxTest.editors.all[0].editor.getControl();window.sxOriginal=sxDoc.getValue();sxDoc.focus();sxDoc.setPosition({lineNumber:9,column:9});document.querySelector('.sx-entry summary').click()`,
  );
  await wait('!!document.querySelector(".sx-entry button:not(:disabled)")');
  await js(`document.querySelector('.sx-entry button:not(:disabled)').click()`);
  await wait('sxDoc.getValue()!==sxOriginal');
  await js(`sxDoc.trigger('test','undo',null)`);
  await wait('sxDoc.getValue()===sxOriginal');
  for (const [scheme, query] of [['full_pinyin', '移动'], ['full_pinyin', 'yd'], ['full_pinyin', 'yidong'], ['xiaohe', 'yids']]) {
    await js(`sxPinyin.setScheme(${JSON.stringify(scheme)})`);
    await js(
      `sxDoc.setValue(` +
        JSON.stringify(query) +
        `);sxDoc.setPosition({lineNumber:1,column:sxDoc.getValue().length+1});sxDoc.focus();sxDoc.trigger('test','editor.action.triggerSuggest',{})`,
    );
    const match = `Array.from(document.querySelectorAll('.suggest-widget .monaco-list-row')).some(row=>row.getBoundingClientRect().width>0&&row.textContent.includes('移动'))`;
    await wait(match);
    if (query === 'yids') await capture('completion');
    console.log('SNAPX completion', scheme, query, await js(match));
    win.webContents.sendInputEvent({ type: 'keyDown', keyCode: 'Escape' });
    win.webContents.sendInputEvent({ type: 'keyUp', keyCode: 'Escape' });
  }
  await js(`sxPinyin.setScheme("full_pinyin")`);
  for (const q of ['yd', 'yidong', '移动', '']) {
    await js(
      `(()=>{const input=document.querySelector('.sx-reference input');Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,'value').set.call(input,` +
        JSON.stringify(q) +
        `);input.dispatchEvent(new Event('input',{bubbles:true}))})()`,
    );
    await wait(`Array.from(document.querySelectorAll('.sx-entry summary')).some(e=>e.textContent.includes('移动'))`);
  }
  await js(`sxPinyin.setScheme("xiaohe")`);
  await js(`(()=>{const input=document.querySelector('.sx-reference input');Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,'value').set.call(input,"yids");input.dispatchEvent(new Event('input',{bubbles:true}))})()`);
  await wait(`Array.from(document.querySelectorAll('.sx-entry summary')).some(e=>e.textContent.includes('移动'))`);
  await js(`sxPinyin.setScheme("full_pinyin");(()=>{const input=document.querySelector('.sx-reference input');Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,'value').set.call(input,"");input.dispatchEvent(new Event('input',{bubbles:true}))})()`);
  console.log('SNAPX reference filter ok');
  await js(`sxDoc.setValue(sxOriginal+'\\n角色 语法错误 {')`);
  await wait('sxTest.problems.findMarkers({owner:"snapx"}).length>0');
  assert.equal(await js('sxStudio.dirty()'), true);
  await capture('diagnostics');
  await js(`sxDoc.setValue(sxOriginal.replace('跳跳','落盘验证'))`);
  await wait('sxTest.problems.findMarkers({owner:"snapx"}).length===0');
  assert.equal(await js('sxStudio.save()'), true);
  assert.ok(fs.readFileSync(path.join(data, 'SnapX', '起跳.snapx'), 'utf8').includes('落盘验证'));
  await js(`sxStudio.run('snapx.split')`);
  await wait('sxTest.editors.all.length===2');
  assert.equal(
    await js('sxTest.editors.all.every(e=>e.editor.getControl().getModel()===sxDoc.getModel())'),
    true,
  );
  await js(`sxStudio.run('search-in-workspace.open')`);
  await js(
    `sxTest.widgets.getOrCreateWidget('search-in-workspace').then(widget=>{window.sxSearch=widget;widget.updateSearchTerm('固定标签')})`,
  );
  await wait(`sxSearch.node.innerText.includes('说明.md')`);
  await capture('search');
  console.log('SNAPX search ok');
  await js(`sxStudio.run('fileNavigator:toggle')`);
  await js(`sxTest.editors.open(sxTest.root.resolve('说明.md'),{preview:false}).then(()=>true)`);
  await capture('split');
  await js("sxStudio.run('workbench.action.showCommands')");
  await wait("!!Array.from(document.querySelectorAll('.quick-input-widget')).find(e=>e.offsetWidth>0)");
  await capture('palette');
  await js("sxStudio.run('workbench.action.closeQuickOpen')");
  console.log('SNAPX check ok');
  win.close();
};

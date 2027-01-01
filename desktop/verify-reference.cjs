// Isolated hidden desktop check. Does not install probes into any .app.
// Usage: node verify-reference.cjs <prepared-build> <fresh-evidence-directory>
const fs = require('node:fs');
const path = require('node:path');
const os = require('node:os');
const cp = require('node:child_process');
const assert = require('node:assert/strict');

async function probe(win, js, data) {
  const pause = ms => new Promise(r => setTimeout(r, ms));
  const phase = process.argv.includes('--reopened') ? 'reopened' : 'edited';
  const log = s => { fs.appendFileSync(path.join(data, 'steps.log'), s + '\n'); console.log('REFERENCE', phase, s); };
  async function wait(expression) {
    for (let i = 0; i < 240; i++) {
      if (await js(expression)) return;
      await pause(125);
    }
    throw Error('Timed out: ' + expression + '\n' + await js('document.body.innerText.slice(-2200)'));
  }
  const capture = async name => fs.writeFileSync(path.join(data, name + '.png'),
    (await win.webContents.capturePage(undefined, {stayHidden: true})).toPNG());
  const act = id => js('sxStudio.run(' + JSON.stringify('snapx.' + id) + ').then(()=>true)');
  const press = (keyCode, modifiers = []) => {
    for (const type of ['keyDown', 'keyUp']) win.webContents.sendInputEvent({type, keyCode, modifiers});
  };
  async function tap(expression) {
    const p = await js(`(()=>{const e=${expression};if(!e)return null;e.scrollIntoView({block:'nearest'});const r=e.getBoundingClientRect();return r.width&&r.height?{x:Math.round(r.x+r.width/2),y:Math.round(r.y+r.height/2)}:null;})()`);
    assert.ok(p, 'Visible control: ' + expression);
    win.webContents.sendInputEvent({type: 'mouseMove', ...p});
    for (const type of ['mouseDown', 'mouseUp']) win.webContents.sendInputEvent({type, ...p, button: 'left', clickCount: 1});
  }
  const clean = 'snapxProject.list().units.every(u=>!u.draft&&!u.conflict)';
  async function input(text) {
    await js('(()=>{const c=sxTest.editors.currentEditor.editor.getControl();c.focus();c.setSelection(c.getModel().getFullModelRange());return true;})()');
    await js(`(()=>{const d=new DataTransfer();d.setData('text/plain',${JSON.stringify(text)});document.activeElement.dispatchEvent(new ClipboardEvent('paste',{clipboardData:d,bubbles:true,cancelable:true}));return true;})()`);
    await wait('sxTest.editors.currentEditor.editor.document.getText()===' + JSON.stringify(text));
    await wait(clean + ' && snapxProject.read(referenceRole.id).synced===' + JSON.stringify(text));
  }
  async function insert(name) {
    await act('reference');
    const entry = `Array.from(document.querySelectorAll('.sx-entry')).find(e=>e.querySelector('summary').textContent===${JSON.stringify(name)})`;
    await js(`(()=>{const e=${entry};e.parentElement.open=true;return true;})()`);
    if (!await js(`(${entry}).open`)) await tap(`(${entry}).querySelector('summary')`);
    const advertised = await js(`(${entry}).querySelector('code').textContent`);
    assert.ok(advertised.includes(name), advertised);
    await tap(`(${entry}).querySelector('button')`);
    log('reference inserted ' + advertised);
    return advertised;
  }
  async function greenAndSpace(n) {
    await js('window.referenceStarts=0;vm.once("PROJECT_START",()=>referenceStarts++);true');
    await tap('document.querySelector("#stage-view [class*=green-flag_green-flag_]")');
    await wait('referenceStarts===1 && vm.runtime.targets.find(t=>t.getName()==="Dango Cat")?.x===0');
    await tap('document.querySelector("#stage-view canvas")');
    press('Space');
    await wait('vm.runtime.targets.find(t=>t.getName()==="Dango Cat")?.x===' + n);
    const state = await js('(()=>{const t=vm.runtime.targets.find(t=>t.getName()==="Dango Cat");return {x:t.x,y:t.y,visible:t.visible};})()');
    assert.equal(state.y, 0); log('green flag + Chromium space ' + JSON.stringify(state));
    await act('stop');
    return state;
  }
  try {
    assert.equal(win.isVisible(), false);
    await wait('!!window.sxTest');
    for(let _t=0;_t<25;_t++){if(await js('(()=>{const b=Array.from(document.querySelectorAll("button")).find(b=>/No, I don|否，我不|不信任|不，我不/.test(b.innerText));if(!b)return false;b.click();return true})()'))break;await pause(100);}
    await wait('!!window.snapxProject && !!window.vm?.editingTarget');
    await act('stage');
    if (phase === 'edited') {
      await tap('document.querySelector("#roles-view [class*=action-menu_main-button_]")');
      await wait('Array.from(document.querySelectorAll("[class*=library-item_library-item-name_]")).some(e=>e.textContent==="Dango Cat")');
      await tap('Array.from(document.querySelectorAll("[class*=library-item_library-item-name_]")).find(e=>e.textContent==="Dango Cat")');
      await wait('snapxProject.list().units.some(u=>u.name==="Dango Cat")');
    }
    await js('window.referenceRole=snapxProject.list().units.find(u=>u.name==="Dango Cat");snapxProject.open(referenceRole.id).then(()=>true)');
    await wait('sxTest.editors.currentEditor?.editor.uri.path.toString().endsWith("/"+referenceRole.path)');
    if (phase === 'edited') {
      await input('角色 "Dango Cat" {\n    当 绿旗被点击 {\n        移到(0, 0)\n    }\n    \n}');
      await js('(()=>{const c=sxTest.editors.currentEditor.editor.getControl();c.setPosition({lineNumber:5,column:5});return true;})()');
      await insert('当 按下键');
      await js('(()=>{const c=sxTest.editors.currentEditor.editor.getControl();const m=c.getModel();const line=m.getValue().split("\\n").findIndex(l=>l.includes("当 按下键"))+2;c.setPosition({lineNumber:line,column:9});return true;})()');
      await insert('改变x');
      await wait(clean + ' && snapxProject.read(referenceRole.id).synced.includes("改变x(10)")');
      await act('beside');
      await wait('ScratchBlocks.getMainWorkspace()?.getAllBlocks().some(b=>b.type==="motion_changexby")');
      assert.equal(await js('Object.values(vm.editingTarget.blocks._blocks).some(b=>b.opcode.startsWith("procedures_"))'), false);
      await greenAndSpace(10);
      await capture('reference-native-10');
      log('edit native Blockly numeric input with Chromium keyboard');
      await tap('ScratchBlocks.getMainWorkspace().getAllBlocks().find(b=>b.type==="motion_changexby").getInputTargetBlock("DX").getField("NUM").getSvgRoot()');
      await wait('!!document.querySelector(".blocklyHtmlInput")');
      press('A', ['meta']);
      for (const keyCode of ['2', '5']) win.webContents.sendInputEvent({type: 'char', keyCode});
      press('Enter');
      await wait(clean + ' && snapxProject.read(referenceRole.id).text.includes("改变x(25)")');
      await greenAndSpace(25);
      await capture('block-edit-25');
      const ids = await js('Object.values(vm.editingTarget.blocks._blocks).filter(b=>b.opcode==="motion_changexby").map(b=>b.id)');
      const text = await js('snapxProject.read(referenceRole.id).text');
      await input(text.replace('改变x(25)', '改变x(30)'));
      await wait('ScratchBlocks.getMainWorkspace().getAllBlocks().some(b=>b.type==="motion_changexby"&&b.getInputTargetBlock("DX").getFieldValue("NUM")==="30")');
      const nextIds = await js('Object.values(vm.editingTarget.blocks._blocks).filter(b=>b.opcode==="motion_changexby").map(b=>b.id)');
      assert.ok(nextIds.every(id=>!ids.includes(id)), 'Source compile actually replaced the affected block');
      await greenAndSpace(30);
      await act('export');
      assert.ok(fs.existsSync(path.join(data, 'delivered.sb3')));
      assert.equal(await js('sxStudio.run("core.save")'), true);
    } else {
      await act('beside');
      await wait('ScratchBlocks.getMainWorkspace()?.getAllBlocks().some(b=>b.type==="motion_changexby")');
      await greenAndSpace(30);
      const text = await js('snapxProject.read(referenceRole.id).text');
      await input(text.replace('改变x(30)', '改变x(31)'));
      await greenAndSpace(31);
      await capture('reloaded-recompiled-31');
    }
    await act('check');
    const errors = await js('sxTest.problems.findMarkers({}).filter(m=>m.data.severity===1).map(m=>m.data.message)');
    assert.deepEqual(errors, []);
    fs.writeFileSync(path.join(data, 'final-source.snapx'), await js('snapxProject.full()'));
    fs.writeFileSync(path.join(data, 'passed.json'), JSON.stringify({phase, hidden:!win.isVisible(), errors,
      state:await js('snapxProject.list()')}, null, 2));
    log('PASS');
    require('electron').app.exit(0);
  } catch (error) {
    await capture('failure').catch(()=>{});
    fs.writeFileSync(path.join(data, 'failure.txt'), String(error.stack || error));
    throw error;
  }
}

async function verify(build, evidence) {
  assert.ok(fs.existsSync(path.join(build, 'lib/frontend/index.html')));
  assert.ok(!fs.existsSync(evidence), 'Use fresh evidence'); fs.mkdirSync(evidence, {recursive:true});
  const runtime = fs.mkdtempSync(path.join(os.tmpdir(), 'sx-reference-runtime-'));
  const target = path.join(runtime, 'app');
  fs.cpSync(path.resolve(__dirname, process.env.SX_BASE_APP ? path.join(path.resolve(process.env.SX_BASE_APP), 'Contents/Resources/app') : '../release/SnapX Studio 0.5.3-sync.app/Contents/Resources/app'), target, {recursive:true});
  fs.cpSync(path.join(build, 'lib'), path.join(target, 'lib'), {recursive:true});
  // Existing gzip siblings may serve an older frontend even when the JS changed.
  function ungzip(dir) { for (const e of fs.readdirSync(dir, {withFileTypes:true})) {
    const p = path.join(dir, e.name); if (e.isDirectory()) ungzip(p); else if (e.name.endsWith('.gz')) fs.rmSync(p);
  }}
  ungzip(path.join(target, 'lib/frontend'));
  fs.copyFileSync(__filename, path.join(target, 'verify-reference.cjs'));
  fs.writeFileSync(path.join(target, 'probe.cjs'), "module.exports=require('./verify-reference.cjs').probe;\n");
  const {Directory, loadFile} = require('./storage/project.cjs');
  const first = path.join(evidence, 'edited');
  await require('./verify-functions.cjs').prepare(first);
  const second = path.join(evidence, 'reopened');
  const electron = path.resolve(__dirname, '../node_modules/electron/dist/Electron.app/Contents/MacOS/Electron');
  for (const [data, extra] of [[first, []], [second, ['--reopened']]]) {
    if (extra.length) {
      fs.mkdirSync(data); fs.writeFileSync(path.join(data, '.snapx-verify'), '');
      const project = path.join(data, 'project'); fs.mkdirSync(project);
      await new Directory(project).prepare(await loadFile(path.join(first, 'delivered.sb3')));
      fs.writeFileSync(path.join(data, 'workspace'), project);
    }
    const log = fs.openSync(path.join(data, 'electron.log'), 'w');
    try { cp.execFileSync(electron, [target, '--verify', ...extra], {
      env:{...process.env, SX_TEST_DIRECTORY:data}, stdio:['ignore', log, log], timeout:150000,
    }); } finally { fs.closeSync(log); }
    assert.equal(JSON.parse(fs.readFileSync(path.join(data, 'passed.json'))).hidden, true);
  }
  fs.writeFileSync(path.join(evidence, 'runtime-path'), target);
  console.log('REFERENCE PASS', evidence);
}
module.exports = {probe, verify};
if (require.main === module) verify(path.resolve(process.argv[2]), path.resolve(process.argv[3]))
  .catch(error=>{console.error(error);process.exitCode=1;});

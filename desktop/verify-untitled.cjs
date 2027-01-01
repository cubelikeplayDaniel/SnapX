// Real packaged Electron regression, confined to the dedicated untitled app.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const cp = require('node:child_process');
const crypto = require('node:crypto');
const { Directory, fromZip } = require('./storage/project.cjs');
const appPath = path.resolve(process.env.SX_PACKAGE_PATH || path.join(__dirname, '../release/SnapX Studio 0.5.3-untitled.app'));
const source = n => [
  '角色 角色1 {',
  '    变量: "结果" = 0',
  '    变量: "旁路" = 0',
  '    变量: "临时数" = 99',
  '    函数 调整(x) {',
  '        局部 临时数 = x',
  '        如果 (临时数 > 5) {',
  `            临时数 = 临时数 + ${n}`,
  '        }',
  '        返回 临时数',
  '    }',
  '    当 绿旗被点击 {',
  '        结果 = @调整(8)',
  '        旁路 = @调整(3)',
  '        移到([结果], [旁路])',
  '        移动(2)',
  '    }',
  '}',
].join('\n');
function tree(root) {
  const entries = {};
  const visit = (dir, prefix = '') => {
    for (const e of fs.readdirSync(dir, {withFileTypes:true})) {
      const name = path.join(prefix,e.name), file = path.join(dir,e.name);
      if (e.isDirectory()) visit(file,name);
      else if (e.isFile()) entries[name] = crypto.createHash('sha256').update(fs.readFileSync(file)).digest('hex');
    }
  }; visit(root); return entries;
}
async function prepare(data) {
  await require('./verify-functions.cjs').prepare(data);
  fs.writeFileSync(path.join(data,'source.snapx'),source(12));
  return data;
}
function installProbe(app) {
  assert.equal(path.resolve(app), appPath);
  const resources = path.join(app,'Contents/Resources/app');
  for (const n of ['verify-untitled.cjs','verify-functions.cjs']) fs.copyFileSync(path.join(__dirname,n),path.join(resources,n));
  const probe = path.join(resources,'probe.cjs');
  if (!fs.readFileSync(probe,'utf8').includes('--untitled'))
    fs.appendFileSync(probe,'\nif (process.argv.includes("--untitled")) module.exports = require("./verify-untitled.cjs").probe;\n');
  cp.execFileSync('codesign',['--force','--sign','-',app],{stdio:'inherit'});
  cp.execFileSync('codesign',['--verify','--deep','--strict',app],{stdio:'inherit'});
}
async function probe(win,js,data) {
  const { dialog, Menu } = require('electron');
  const phase = process.argv.includes('--formal') ? 'formal' : process.argv.includes('--resume') ? 'resume' : process.argv.includes('--last') ? 'last' : 'create';
  const pause = ms => new Promise(r=>setTimeout(r,ms));
  const log = value => { console.log('UNTITLED',phase,value); fs.appendFileSync(path.join(data,'steps.log'),phase+' '+value+'\n'); };
  const capture = async name => fs.writeFileSync(path.join(data,phase+'-'+name+'.png'),(await win.webContents.capturePage(undefined,{stayHidden:true})).toPNG());
  async function wait(test) {
    for(let i=0;i<320;i++) { try { if(await js(test)) return; } catch(e) { if(win.isDestroyed()) throw e; } await pause(125); }
    throw Error('Timed out: '+test+'\n'+await js('document.body.innerText.slice(-1600)'));
  }
  const root = async()=>decodeURIComponent(new URL(win.webContents.getURL()).hash.slice(1));
  const press = (keyCode,modifiers=[])=>{ for(const type of ['keyDown','keyUp'])win.webContents.sendInputEvent({type,keyCode,modifiers}); };
  async function input(text,valid=true) {
    await js('sxTest.editors.currentEditor.editor.getControl().focus(); true');
    await wait('sxTest.editors.currentEditor.editor.getControl().getDomNode().contains(document.activeElement)');
    press('A',['meta']);
    await js('(() => { const c=sxTest.editors.currentEditor.editor.getControl(); c.setSelection(c.getModel().getFullModelRange()); return true; })()');
    await wait('(() => { const c=sxTest.editors.currentEditor.editor.getControl(), s=c.getSelection(), r=c.getModel().getFullModelRange(); return s && s.startLineNumber===r.startLineNumber && s.startColumn===r.startColumn && s.endLineNumber===r.endLineNumber && s.endColumn===r.endColumn; })()');
    await js(`(() => { const d=new DataTransfer(); d.setData('text/plain',${JSON.stringify(text)}); document.activeElement.dispatchEvent(new ClipboardEvent('paste',{clipboardData:d,bubbles:true,cancelable:true})); return true; })()`);
    await wait('sxTest.editors.currentEditor.editor.document.getText() === '+JSON.stringify(text));
    await wait(valid?'snapxProject.list().units.every(u=>!u.draft&&!u.conflict)':'snapxProject.list().units.some(u=>u.draft)');
  }
  async function tap(selector) {
    const p=await js(`(() => { const e=document.querySelector(${JSON.stringify(selector)}); if(!e)return null; const r=e.getBoundingClientRect(); return r.width&&r.height?{x:Math.round(r.x+r.width/2),y:Math.round(r.y+r.height/2)}:null; })()`);
    assert.ok(p,selector);
    win.webContents.sendInputEvent({type:'mouseMove',...p});
    for(const type of ['mouseDown','mouseUp'])win.webContents.sendInputEvent({type,...p,button:'left',clickCount:1});
  }
  async function ready(untitled) {
    await wait('!!window.sxTest');
    await js('Array.from(document.querySelectorAll("button")).find(b=>/No, I don|否，我不|不信任|不，我不/.test(b.innerText))?.click(); true');
    await wait('!!window.snapxProject && !!window.vm && sxTest.root.path.toString() === decodeURIComponent(location.hash.slice(1)) && snapxProject.list().untitled === '+untitled);
    await js('window.untitledRole = snapxProject.list().units.find(u=>u.name!==null); snapxProject.open(untitledRole.id).then(()=>true)');
    await wait('sxTest.editors.currentEditor?.editor.uri.path.toString().endsWith("/"+untitledRole.path)');
    assert.equal(win.isVisible(),false);
  }
  async function green(x) {
    await wait('!!document.querySelector("#stage-view [class*=green-flag_green-flag_]")');
    await js('window.untitledStarts=0; vm.once("PROJECT_START",()=>untitledStarts++); true');
    await tap('#stage-view [class*=green-flag_green-flag_]');
    await wait('untitledStarts>0 && vm.runtime.threads.every(t=>t.updateMonitor)');
    const state=await js('(()=>{const t=vm.runtime.targets.find(t=>t.isOriginal&&!t.isStage);return {x:t.x,y:t.y,vars:Object.fromEntries(Object.values(t.variables).map(v=>[v.name,v.value]))};})()');
    assert.equal(state.x,x); assert.equal(state.y,3); assert.equal(Number(state.vars['临时数']),99);
    log('green flag '+JSON.stringify(state)); return state;
  }
  const saves=[], messages=[];
  let saveAnswer, messageAnswer, quitAnswer;
  dialog.showSaveDialog=async(_w,o)=>{ saves.push(o.title||o.defaultPath); assert.ok(saveAnswer,'Unexpected save dialog');return typeof saveAnswer==='function'?saveAnswer(o):saveAnswer; };
  dialog.showMessageBox=async(_w,o)=>{ messages.push(o.message); if(o.buttons?.[0]==='全部保存') { assert.notEqual(quitAnswer,undefined,'Unexpected quit question'); return {response:quitAnswer}; } assert.notEqual(messageAnswer,undefined,'Unexpected message dialog: '+o.message); assert.deepEqual(o.buttons,['保存','不保存','取消']);return {response:messageAnswer}; };
  async function newWork() {
    const before=win.webContents.getURL();
    const item=Menu.getApplicationMenu().items.find(i=>i.label==='文件').submenu.items.find(i=>i.label==='新建作品');
    assert.equal(item.accelerator,'CmdOrCtrl+N');
    item.click();
    await wait('location.href !== '+JSON.stringify(before));
    await ready(true);
  }
  try {
    log('launch real packaged window hidden');
    if(phase==='create') {
      await ready(false);
      const original=tree(path.join(data,'project'));
      fs.writeFileSync(path.join(data,'original-tree.json'),JSON.stringify(original));
      await newWork();
      assert.equal(saves.length,0,'New work must not ask for a path');assert.equal(messages.length,0);
      const privateRoot=await root();
      assert.ok(privateRoot.startsWith(path.join(data,'untitled')+path.sep));
      assert.equal(await js('sxStudio.dirty()'),true);
      assert.ok(await js('document.body.innerText.includes("未命名作品")'));
      await input(source(12));
      await green(22);
      log('edit an actual block numeric field and synchronize source');
      await js('sxStudio.run("snapx.beside")');
      await wait('ScratchBlocks.getMainWorkspace()?.getAllBlocks().some(b=>b.type==="motion_movesteps")');
      await js('ScratchBlocks.getMainWorkspace().getAllBlocks().find(b=>b.type==="motion_movesteps").getInputTargetBlock("STEPS").setFieldValue("5","NUM"); true');
      await wait('snapxProject.read(untitledRole.id).text.includes("移动(5)")');
      const valid=await js('snapxProject.read(untitledRole.id).text');
      await green(25);
      await capture('valid-private');
      await js('sxStudio.run("snapx.export")');
      const exported=await fromZip(fs.readFileSync(path.join(data,'delivered.sb3')));
      assert.ok(Object.values(exported.scene.targets[1].blocks).some(b=>b.opcode==='motion_movesteps'));
      assert.equal(saves.length,0,'Export in verify uses its isolated path, no formal save');
      saveAnswer={canceled:true};
      assert.equal(await js('sxTest.commands.executeCommand("core.save")'),false);
      assert.equal(await root(),privateRoot);assert.equal(await js('sxStudio.dirty()'),true);
      // Editor document saves (including Theia autosave) must remain private.
      const countBeforeDocumentSave = saves.length;
      await js('sxTest.editors.currentEditor.editor.document.save().then(()=>true)');
      assert.equal(saves.length,countBeforeDocumentSave);
      assert.equal(await js('snapxProject.list().untitled && snapxProject.list().dirty'),true);
      const invalid=valid.slice(0,valid.lastIndexOf('}'));
      await input(invalid,false);
      await capture('invalid-private');
      fs.writeFileSync(path.join(data,'draft-state.json'),JSON.stringify({privateRoot,valid,invalid,role:await js('untitledRole')},null,2));
      assert.deepEqual(tree(path.join(data,'project')),original,'Original project unchanged');
      log('unrelated modified document keeps its own quit protection');
      const note = path.join(data,'outside-note.txt');fs.writeFileSync(note,'original note');
      await js(`sxTest.editors.open(sxTest.root.withPath(${JSON.stringify(note)}),{preview:false,mode:'activate'}).then(()=>true)`);
      await wait('sxTest.editors.currentEditor?.editor.uri.path.toString() === '+JSON.stringify(note));
      await input('modified isolated note',false);
      const count=messages.length;quitAnswer=1;win.close();
      for(let i=0;i<100&&messages.length===count;i++)await pause(50);
      assert.equal(messages.length,count+1);assert.equal(win.isDestroyed(),false);
      assert.equal(fs.readFileSync(note,'utf8'),'original note','Cancel quit does not save unrelated file');
      assert.equal(await js('sxStudio.externalDirty()'),true);
      quitAnswer=0;
      fs.writeFileSync(path.join(data,'verified-create.json'),JSON.stringify({hidden:!win.isVisible(),saves,messages,privateRoot,externalQuitProtected:true},null,2));
    } else if(phase==='resume') {
      const prior=JSON.parse(fs.readFileSync(path.join(data,'draft-state.json')));
      await ready(true);
      assert.equal(await root(),prior.privateRoot);
      assert.equal(await js('snapxProject.read(untitledRole.id).text'),prior.invalid);
      assert.equal(await js('snapxProject.read(untitledRole.id).synced'),prior.valid);
      await green(25);
      await capture('restored-invalid');
      log('cancel explicit switch; retain current invalid draft');
      const url=win.webContents.getURL();messageAnswer=2;
      assert.equal(await js('sxStudio.run("snapx.newProject")'),true); // run reports executed command; state is authoritative.
      assert.equal(win.webContents.getURL(),url);
      assert.equal(await js('snapxProject.read(untitledRole.id).text'),prior.invalid);
      saveAnswer={canceled:false,filePath:path.join(data,'project')};
      const error=await js('sxStudio.run("core.save").then(()=>null,e=>e.message)');
      assert.match(error,/EEXIST|exist/);
      assert.equal(await root(),prior.privateRoot);
      assert.deepEqual(tree(path.join(data,'project')),JSON.parse(fs.readFileSync(path.join(data,'original-tree.json'))));
      log('first save promotes invalid text plus last valid blocks');
      const formal=path.join(data,'正式作品');saveAnswer={canceled:false,filePath:formal};
      assert.equal(await js('sxStudio.run("core.save")'),true);
      await wait('decodeURIComponent(location.hash.slice(1)) === '+JSON.stringify(formal));await ready(false);
      assert.equal(await js('snapxProject.read(untitledRole.id).text'),prior.invalid);
      await green(25);
      await capture('formal-invalid');
      const saveCount=saves.length;
      await input(source(16));await green(26);
      assert.equal(await js('sxStudio.run("core.save")'),true);
      assert.equal(await js('sxStudio.dirty()'),false);
      assert.equal(saves.length,saveCount,'Subsequent save stays in place');
      const state=await new Directory(formal).open();
      assert.equal(state.units.find(u=>u.name!==null).text,source(16));
      const formalTree=tree(formal);
      await input(source(16)+'\n// 不保存的编辑');
      messageAnswer=1;await newWork();
      assert.deepEqual(tree(formal),formalTree,'Don’t Save must preserve last formal save');
      await input(source(12));
      const second=await root();messageAnswer=0;
      const savedOnSwitch=path.join(data,'切换时保存');saveAnswer={canceled:false,filePath:savedOnSwitch};
      await newWork();
      assert.notEqual(await root(),second);
      assert.equal((await new Directory(savedOnSwitch).open()).units.find(u=>u.name!==null).text,source(12));
      const lastRoot=await root();
      fs.writeFileSync(path.join(data,'last-root'),lastRoot);
      fs.writeFileSync(path.join(data,'verified-resume.json'),JSON.stringify({hidden:!win.isVisible(),saves,messages,formal,savedOnSwitch,lastRoot,originalUnchanged:true},null,2));
    } else if(phase==='last') {
      await ready(true);
      assert.equal(await root(),fs.readFileSync(path.join(data,'last-root'),'utf8'));
      assert.deepEqual(tree(path.join(data,'project')),JSON.parse(fs.readFileSync(path.join(data,'original-tree.json'))));
      await capture('restored-new');
      log('exercise Command-N through Electron key events');
      const previousRoot = await root(); messageAnswer=1;
      await js('sxTest.editors.currentEditor.editor.getControl().focus(); true');
      press('N',['meta']);
      await wait('decodeURIComponent(location.hash.slice(1)) !== '+JSON.stringify(previousRoot));
      await ready(true);
      assert.equal(saves.length,0);
      log('explicit close work Cancel preserves draft, Don’t Save archives it');
      await input(source(12));
      // A conflict must still allow Cancel or Don't Save; Save keeps the
      // existing review requirement. Make both edits through the real UI models.
      await js('sxStudio.run("snapx.beside")');
      await wait('ScratchBlocks.getMainWorkspace()?.getAllBlocks().some(b=>b.type==="motion_movesteps")');
      await js('(() => { const c=sxTest.editors.currentEditor.editor.getControl(); c.focus(); c.setSelection(c.getModel().getFullModelRange()); return true; })()');
      const conflicting=source(12).replace('移动(2)','移动(3)');
      await js(`(() => {const d=new DataTransfer(); d.setData('text/plain',${JSON.stringify(conflicting)}); document.activeElement.dispatchEvent(new ClipboardEvent('paste',{clipboardData:d,bubbles:true,cancelable:true})); ScratchBlocks.getMainWorkspace().getAllBlocks().find(b=>b.type==='motion_movesteps').getInputTargetBlock('STEPS').setFieldValue('4','NUM'); return true;})()`);
      await wait('snapxProject.list().units.some(u=>u.conflict)');
      const closedRoot=await root();messageAnswer=2;
      const close=Menu.getApplicationMenu().items.find(i=>i.label==='文件').submenu.items.find(i=>i.label==='关闭作品…');
      close.click();await pause(250);
      assert.equal(await root(),closedRoot);
      assert.equal(await js('snapxProject.read(untitledRole.id).text'),conflicting);
      messageAnswer=1;close.click();
      await wait('decodeURIComponent(location.hash.slice(1)) !== '+JSON.stringify(closedRoot));await ready(true);
      assert.ok(fs.existsSync(path.join(closedRoot,'.snapx-studio/recovery.sxproj')));
      log('generic Theia folder opening uses the same safe switch gate');
      const formal=path.join(data,'切换时保存');
      messageAnswer=2;
      // File-dialog UI belongs to Theia here; use its actual post-picker service
      // boundary to test navigation without displaying a chooser in a hidden run.
      await js('sxTest.commands.executeCommand("workbench.action.closeQuickOpen").catch(()=>{}); true');
      await js(`sxTest.workspace.openWorkspace(sxTest.root.withPath(${JSON.stringify(formal)}),{preserveWindow:true}).then(()=>true)`);
      assert.equal(await js('snapxProject.list().untitled'),true);
      messageAnswer=1;
      await js(`sxTest.workspace.openWorkspace(sxTest.root.withPath(${JSON.stringify(formal)}),{preserveWindow:true}).then(()=>true)`);
      await wait('decodeURIComponent(location.hash.slice(1)) === '+JSON.stringify(formal));await ready(false);
      await green(22);
      fs.writeFileSync(path.join(data,'verified-last.json'),JSON.stringify({hidden:!win.isVisible(),root:await root(),saves,messages,keyboardNew:true,explicitClose:true,genericOpen:true},null,2));
    } else {
      await ready(false);
      assert.equal(await root(),path.join(data,'切换时保存'));
      assert.equal(await js('snapxProject.read(untitledRole.id).text'),source(12));
      await green(22);
      await capture('formal-restarted');
      fs.writeFileSync(path.join(data,'verified-formal.json'),JSON.stringify({hidden:!win.isVisible(),root:await root(),saves,messages},null,2));
    }
    // Theia's backend writes recents at startup and on stop. Check after normal exit too in the runner.
    log('normal close checkpoints untitled without dialog');
    win.close();
  } catch(error) {
    await capture('failure').catch(()=>{});
    fs.writeFileSync(path.join(data,'failure-state-'+phase+'.json'),JSON.stringify(await js('({url:location.href,root:window.sxTest?.root?.toString(),project:window.snapxProject?.list(),navigation:window.untitledNavigation})').catch(()=>null),null,2));
    fs.writeFileSync(path.join(data,'failure-'+phase+'.txt'),String(error.stack||error));
    throw error;
  }
}
async function verify(data) {
  assert.ok(fs.existsSync(path.join(data,'.snapx-verify')));
  for(const flags of [[],['--resume'],['--last'],['--formal']]) {
    cp.execFileSync(path.join(appPath,'Contents/MacOS/Electron'),['--verify','--untitled',...flags],{env:{...process.env,SX_TEST_DIRECTORY:data},stdio:'inherit',timeout:210000});
    const phase=flags[0]==='--resume'?'resume':flags[0]==='--last'?'last':flags.length?'formal':'create';
    const result=JSON.parse(fs.readFileSync(path.join(data,'verified-'+phase+'.json')));assert.equal(result.hidden,true);
    if(phase==='create')assert.equal(fs.readFileSync(path.join(data,'outside-note.txt'),'utf8'),'modified isolated note');
    const recent=path.join(data,'config/recentworkspace.json');
    if(fs.existsSync(recent)) assert.ok(!fs.readFileSync(recent,'utf8').includes('/untitled/'),'Private roots leaked into Theia recents');
    assert.ok(!fs.readFileSync(path.join(data,'workspace'),'utf8').includes('/untitled/'));
    console.log('PASS UNTITLED',phase,JSON.stringify(result));
  }
}
module.exports={prepare,installProbe,probe,verify};
if(require.main===module)(async()=>{
  if(process.argv[2]==='--prepare')console.log(await prepare(path.resolve(process.argv[3]||fs.mkdtempSync(path.join(os.tmpdir(),'sx-untitled-profile-')))));
  else { assert.equal(process.argv[2],'--run'); await verify(path.resolve(process.argv[3])); }
})().catch(e=>{console.error(e);process.exitCode=1});

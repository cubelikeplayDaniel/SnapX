// Run the packaged main, backend and renderer with a private session copy only.
const fs = require('node:fs'), path = require('node:path'), assert = require('node:assert/strict');
const cp = require('node:child_process');
async function probe(win, js, data) {
  const {app, dialog} = require('electron');
  const events = [];
  for (const e of ['show','focus']) win.on(e,()=>events.push(e));
  const phase = process.argv.find(a=>a.startsWith('--phase=')).slice(8);
  const formal = path.join(data,'正式作品');
  const wait = async expr => {
    for(let n=0;n<240;n++) {
      try { if(await js(expr)) return; } catch {}
      await new Promise(done=>setTimeout(done,125));
    }
    throw Error('timeout '+expr+' '+await js('document.body.innerText.slice(-350)'));
  };
  const ready = async isPrivate => {
    await wait('!!window.sxTest');
    await js('Array.from(document.querySelectorAll("button")).find(b=>/No, I don|否，我不|不信任|不，我不/.test(b.innerText))?.click(); true');
    await wait('!!window.snapxProject && !!window.vm && snapxProject.list().untitled==='+isPrivate);
    const names=await js('snapxProject.list().units.map(u=>u.name)');
    assert.deepEqual(names,[null,'Dango Cat']);
    await js(`window.P=snapxProject;window.id=P.list().units[1].id; P.open(id).then(()=>true)`);
    await wait('sxTest.editors.currentEditor?.editor.uri.path.toString().endsWith("/Dango Cat.snapx")');
    const state=await js(`(()=>{const t=vm.runtime.targets.find(t=>t.isOriginal&&!t.isStage);return [t.getName(),t.x,t.y,t.sprite.costumes[0].name]})()`);
    assert.deepEqual(state,['Dango Cat',-15,30,'dango cat']);
    assert.equal(win.isVisible(),false);
    return state;
  };
  const state = await ready(phase!=='reopen');
  const original=fs.readFileSync(path.join(data,'expected.txt'),'utf8');
  const next=original.replace('{','{\n    // 启动回归');
  const read=()=>js('sxTest.editors.currentEditor.editor.document.getText()');
  assert.equal(await read(), phase==='reopen'?next:original);
  if(phase==='edit') {
    await js(`(async()=>{const m=sxTest.editors.currentEditor.editor.getControl().getModel();m.pushEditOperations([],[{range:m.getFullModelRange(),text:${JSON.stringify(next)}}],()=>null);await P.flush();return true})()`);
    await wait(`P.read(id).text===${JSON.stringify(next)} && P.list().units.every(u=>!u.draft&&!u.conflict)`);
    dialog.showSaveDialog=async()=>({canceled:false,filePath:formal});
    assert.equal(await js('sxStudio.run("core.save")'),true);
    await wait(`decodeURIComponent(location.hash.slice(1))===${JSON.stringify(formal)}`);
    await ready(false);
    assert.equal(await read(),next);
    assert.equal(await js('sxStudio.dirty()'),false);
  }
  assert.deepEqual(events,[]);
  fs.writeFileSync(path.join(data,phase+'.png'),(await win.webContents.capturePage(undefined,{stayHidden:true})).toPNG());
  fs.writeFileSync(path.join(data,phase+'.json'),JSON.stringify({phase,state,events,sourceVerified:true}));
  app.exit(0);
}
module.exports=probe;
if(require.main===module) {
  const pkg=path.resolve(process.argv[2]), baseline=path.resolve(process.argv[3]);
  const tmp=fs.mkdtempSync('/private/tmp/sx-r8-check-'), data=path.join(tmp,'user'), target=path.join(tmp,'app');
  console.log(tmp);
  const root=path.join(data,'untitled',path.basename(baseline));
  fs.cpSync(baseline,root,{recursive:true});
  fs.writeFileSync(path.join(data,'.snapx-verify'),'');
  fs.writeFileSync(path.join(data,'untitled/session.json'),JSON.stringify({root}));
  fs.copyFileSync(path.join(root,'角色/Dango Cat/Dango Cat.snapx'),path.join(data,'expected.txt'));
  fs.cpSync(path.join(pkg,'Contents/Resources/app'),target,{recursive:true});
  fs.copyFileSync(__filename,path.join(target,'probe.cjs'));
  for (const phase of ['first','edit','reopen']) {
    const fd=fs.openSync(path.join(data,phase+'.log'),'w');
    const run=cp.spawnSync(path.resolve(__dirname,'../node_modules/electron/dist/Electron.app/Contents/MacOS/Electron'),[target,'--verify','--phase='+phase],{timeout:48000,env:{...process.env,SX_TEST_DIRECTORY:data},stdio:['ignore',fd,fd]});
    fs.closeSync(fd);
    if(run.status!==0) throw Error(phase+' '+run.status+' '+fs.readFileSync(path.join(data,phase+'.log'),'utf8').slice(-1150));
    console.log(fs.readFileSync(path.join(data,phase+'.json'),'utf8'));
  }
  fs.rmSync(target,{recursive:true,force:true});
}

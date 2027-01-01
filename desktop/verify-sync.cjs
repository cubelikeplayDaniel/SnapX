// Real hidden Electron regression for live split files. Never installs in an old app.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const os = require('node:os');
const cp = require('node:child_process');
const {createHash} = require('node:crypto');
const {Directory,fromZip} = require('./storage/project.cjs');
const appPath=path.resolve(process.env.SX_PACKAGE_PATH || path.join(__dirname,'../release/SnapX Studio 0.5.3-sync.app'));
const source=(name,n=12)=>`角色 "${name}" {
    变量: "结果" = 0
    变量: "旁路" = 0
    变量: "临时数" = 99
    函数 调整(x) {
        局部 临时数 = x
        如果 (临时数 > 5) {
            临时数 += ${n}
        }
        返回 临时数
    }
    当 绿旗被点击 {
        结果 = @调整(8)
        旁路 = @调整(3)
        移到([结果], [旁路])
    }
}`;
function tree(root,hidden=false) {
  const result={};
  function walk(dir,base=''){for(const e of fs.readdirSync(dir,{withFileTypes:true})){
    if(!hidden&&e.name==='.snapx-studio')continue;
    const file=path.join(dir,e.name),rel=path.join(base,e.name);
    if(e.isDirectory())walk(file,rel);else if(e.isFile())result[rel]=createHash('sha256').update(fs.readFileSync(file)).digest('hex');
  }}walk(root);return result;
}
async function prepare(data){await require('./verify-functions.cjs').prepare(data);return data;}
function installProbe(app){
  assert.equal(path.resolve(app),appPath);
  const resources=path.join(app,'Contents/Resources/app');
  for(const n of ['verify-sync.cjs','verify-functions.cjs','verify-untitled.cjs','verify-tooltip.cjs'])fs.copyFileSync(path.join(__dirname,n),path.join(resources,n));
  const probe=path.join(resources,'probe.cjs');
  if(!fs.readFileSync(probe,'utf8').includes('--file-sync'))fs.appendFileSync(probe,'\nif(process.argv.includes("--file-sync"))module.exports=require("./verify-sync.cjs").probe;\nif(process.argv.includes("--untitled"))module.exports=require("./verify-untitled.cjs").probe;\nif(process.argv.includes("--tooltip-regression"))module.exports=require("./verify-tooltip.cjs").probe;\n');
  cp.execFileSync('codesign',['--force','--sign','-',app],{stdio:'inherit'});
  cp.execFileSync('codesign',['--verify','--deep','--strict',app],{stdio:'inherit'});
}
async function probe(win,js,data){
  const {dialog,Menu}=require('electron');
  const phase=process.argv.includes('--legacy')?'legacy':process.argv.includes('--formal')?'formal':'create';
  const pause=ms=>new Promise(r=>setTimeout(r,ms));
  const log=s=>{console.log('FILESYNC',phase,s);fs.appendFileSync(path.join(data,'steps.log'),phase+' '+s+'\n');};
  const capture=async name=>fs.writeFileSync(path.join(data,phase+'-'+name+'.png'),(await win.webContents.capturePage(undefined,{stayHidden:true})).toPNG());
  async function wait(test){for(let i=0;i<360;i++){try{if(await js(test))return;}catch(e){if(win.isDestroyed())throw e;}await pause(125);}throw Error('Timed out: '+test+'\n'+await js('document.body.innerText.slice(-1600)'));}
  async function disk(test){for(let i=0;i<160;i++){if(await test())return;await pause(100);}throw Error('Timed out waiting for filesystem projection');}
  const root=async()=>decodeURIComponent(new URL(win.webContents.getURL()).hash.slice(1));
  const press=(keyCode,modifiers=[])=>{for(const type of ['keyDown','keyUp'])win.webContents.sendInputEvent({type,keyCode,modifiers});};
  async function tap(expression,button='left'){
    const point=await js(`(()=>{const e=${expression};if(!e)return null;e.scrollIntoView({block:'nearest'});const r=e.getBoundingClientRect();return r.width&&r.height?{x:Math.round(r.x+r.width/2),y:Math.round(r.y+r.height/2)}:null;})()`);
    assert.ok(point,expression);win.webContents.sendInputEvent({type:'mouseMove',...point});
    for(const type of ['mouseDown','mouseUp'])win.webContents.sendInputEvent({type,...point,button,clickCount:1});
  }
  async function ready(untitled){
    await wait('!!window.sxTest');
    await js('Array.from(document.querySelectorAll("button")).find(b=>/No, I don|否，我不|不信任|不，我不/.test(b.innerText))?.click();true');
    await wait('!!window.snapxProject && !!window.vm && sxTest.root.path.toString()===decodeURIComponent(location.hash.slice(1)) && snapxProject.list().untitled==='+untitled);
    assert.equal(win.isVisible(),false);
    await js('window.syncErrors=[];window.addEventListener("error",e=>syncErrors.push(String(e.error?.stack||e.message)));window.addEventListener("unhandledrejection",e=>syncErrors.push(String(e.reason?.stack||e.reason)));true');
  }
  async function open(role){await js(`snapxProject.open(${JSON.stringify(role.id)}).then(()=>true)`);await wait('sxTest.editors.currentEditor?.editor.uri.path.toString().endsWith('+JSON.stringify('/'+role.path)+')');}
  async function input(text,valid=true){
    await js('(()=>{const c=sxTest.editors.currentEditor.editor.getControl();c.focus();c.setSelection(c.getModel().getFullModelRange());return true;})()');
    await js(`(()=>{const d=new DataTransfer();d.setData('text/plain',${JSON.stringify(text)});document.activeElement.dispatchEvent(new ClipboardEvent('paste',{clipboardData:d,bubbles:true,cancelable:true}));return true;})()`);
    await wait('sxTest.editors.currentEditor.editor.document.getText()==='+JSON.stringify(text));
    await wait(valid?'snapxProject.list().units.every(u=>!u.draft&&!u.conflict)':'snapxProject.list().units.some(u=>u.draft)');
    await js('sxStudio.dirty(true)');
  }
  async function green(name){
    await js('window.syncStarts=0;vm.once("PROJECT_START",()=>syncStarts++);true');
    await tap('document.querySelector("#stage-view [class*=green-flag_green-flag_]")');
    await wait('syncStarts>0 && vm.runtime.threads.every(t=>t.updateMonitor)');
    const result=await js(`(()=>{const t=vm.runtime.targets.find(t=>t.isOriginal&&!t.isStage&&t.getName()===${JSON.stringify(name)});return{x:t.x,y:t.y,vars:Object.fromEntries(Object.values(t.variables).map(v=>[v.name,v.value]))};})()`);
    assert.equal(result.x,20);assert.equal(result.y,3);assert.equal(Number(result.vars['临时数']),99);log('green flag '+JSON.stringify(result));
    await js('sxStudio.run("snapx.stop")');return result;
  }
  async function navigator(files){
    for(const file of files)await js(`sxTest.widgets.getOrCreateWidget('files').then(w=>{sxTest.shell.activateWidget(w.id);return w.model.revealFile(sxTest.root.resolve(${JSON.stringify(file)}));}).then(()=>true)`);
    await pause(250);
    const paths=await js(`sxTest.widgets.getWidget('files').then(w=>{const out=[];function visit(n){if(n?.uri)out.push(n.uri.path.toString());for(const c of n?.children||[])visit(c);}visit(w.model.root);return out;})`);
    fs.writeFileSync(path.join(data,phase+'-navigator.json'),JSON.stringify(paths,null,2));return paths;
  }
  async function remove(role){
    await open(role);await tap('Array.from(document.querySelectorAll("#roles-view [class*=sprite-selector-item_sprite-name_]")).find(e=>e.textContent==='+JSON.stringify(role.name)+')');
    await tap('document.querySelector("#roles-view [aria-label=Delete]")');
    await wait('!snapxProject.list().units.some(u=>u.id==='+JSON.stringify(role.id)+')');
    await js('sxStudio.dirty(true)');await disk(()=>!fs.existsSync(path.join(currentRoot,role.path)));
    await wait('!sxTest.editors.all.some(w=>w.editor.uri.path.toString().endsWith('+JSON.stringify('/'+role.path)+'))');
    // Allow language-service debounce to fire: a held model reference used to
    // recreate diagnostics for the deleted invalid source after tab closure.
    await pause(450);
    assert.deepEqual(await js(`sxTest.problems.findMarkers({uri:sxTest.root.resolve(${JSON.stringify(role.path)})})`),[], 'deleted role has no stale Problems');
  }
  async function addCat(){
    const ids=await js('snapxProject.list().units.map(u=>u.id)');
    await tap('document.querySelector("#roles-view [class*=action-menu_main-button_]")');
    await wait('Array.from(document.querySelectorAll("[class*=library-item_library-item-name_]")).some(e=>e.textContent==="Dango Cat")');
    await tap('Array.from(document.querySelectorAll("[class*=library-item_library-item-name_]")).find(e=>e.textContent==="Dango Cat")');
    await wait('snapxProject.list().units.some(u=>!'+JSON.stringify(ids)+'.includes(u.id))');await js('sxStudio.dirty(true)');
    return js('snapxProject.list().units.find(u=>!'+JSON.stringify(ids)+'.includes(u.id))');
  }
  async function media(role){
    await disk(()=>fs.existsSync(path.join(currentRoot,role.path)));
    const value=JSON.parse(fs.readFileSync(path.join(currentRoot,'.snapx-studio/recovery.sxproj'))),{scene,zip}=await fromZip(Buffer.from(value.sb3,'base64'));
    const t=scene.targets.find(t=>t.name===role.name);
    for(const [kind,folder] of [['costumes','造型'],['sounds','声音']])for(const item of t[kind]||[]){
      const content=await zip.file(item.assetId+'.'+item.dataFormat).async('nodebuffer');
      const dir=path.join(currentRoot,path.dirname(role.path),folder);
      assert.ok(fs.readdirSync(dir).some(n=>fs.readFileSync(path.join(dir,n)).equals(content)),kind+' bytes before Save');
    }
    log('all costume/sound bytes present before Save: '+role.name);return t;
  }
  let answer,saveAnswer,currentRoot;
  const messages=[],saves=[];
  dialog.showMessageBox=async(_w,o)=>{messages.push(o.message);assert.notEqual(answer,undefined,'Unexpected dialog '+o.message);return{response:answer};};
  dialog.showSaveDialog=async(_w,o)=>{saves.push(o.title);assert.ok(saveAnswer,'Unexpected path picker');return saveAnswer;};
  async function newWork(){const old=win.webContents.getURL();Menu.getApplicationMenu().items.find(i=>i.label==='文件').submenu.items.find(i=>i.label==='新建作品').click();await wait('location.href!=='+JSON.stringify(old));await ready(true);currentRoot=await root();}
  try{
    if(phase==='create'){
      await ready(false);fs.writeFileSync(path.join(data,'original-tree.json'),JSON.stringify(tree(path.join(data,'project'),true)));
      await newWork();assert.equal(saves.length,0);
      const old=await js('snapxProject.list().units.find(u=>u.name!==null)');await open(old);
      const invalid=source(old.name).slice(0,-1);await input(invalid,false);
      await js('sxStudio.store()');
      const layout=await js('Object.entries(localStorage).filter(([k])=>/layout/i.test(k))');assert.ok(layout.length,'saved old editor layout');
      await remove(old);assert.equal(fs.existsSync(path.dirname(path.join(currentRoot,old.path))),false,'empty old role folder pruned');
      await capture('deleted-before-save');
      const cat=await addCat();await media(cat);await open(cat);await input(source(cat.name));await green(cat.name);
      await pause(450);assert.deepEqual(await js('sxTest.problems.findMarkers()'),[],'valid remaining project has no Problems');
      const costumeDir=path.join(currentRoot,path.dirname(cat.path),'造型');
      const assetFiles=fs.readdirSync(costumeDir).map(n=>path.posix.dirname(cat.path)+'/造型/'+n);
      const paths=await navigator([cat.path,...assetFiles]);
      assert.ok(assetFiles.every(file=>paths.some(p=>p.endsWith(file))));assert.ok(paths.some(p=>p.endsWith(cat.path)));assert.ok(!paths.some(p=>p.endsWith(old.path)));
      await capture('added-before-save');await js('sxStudio.run("snapx.export")');
      const exported=await fromZip(fs.readFileSync(path.join(data,'delivered.sb3')));assert.deepEqual(exported.scene.targets.filter(t=>!t.isStage).map(t=>t.name),['Dango Cat']);
      await input(source(cat.name).slice(0,-1),false);
      // Restore the pre-deletion tab layout at normal shutdown to reproduce the
      // legacy combination: old manifest + new recovery + restored old editor.
      await js(`(()=>{const initial=new Map(${JSON.stringify(layout)});const set=Storage.prototype.setItem;Storage.prototype.setItem=function(k,v){return set.call(this,k,initial.has(k)?initial.get(k):v);};for(const [k,v]of initial)localStorage.setItem(k,v);return true;})()`);
      fs.writeFileSync(path.join(data,'legacy.json'),JSON.stringify({privateRoot:currentRoot,old,cat,invalid,layout},null,2));
    }else if(phase==='legacy'){
      const legacy=JSON.parse(fs.readFileSync(path.join(data,'legacy.json')));await ready(true);currentRoot=await root();assert.equal(currentRoot,legacy.privateRoot);
      await js('sxStudio.dirty(true)');await disk(()=>!fs.existsSync(path.join(currentRoot,legacy.old.path)));
      assert.equal(await js('snapxProject.list().units.some(u=>u.name==="角色1")'),false);
      await wait('!sxTest.editors.all.some(w=>w.editor.uri.path.toString().endsWith('+JSON.stringify('/'+legacy.old.path)+'))');
      // Reopening a stale URI (e.g. cached quick-open) must not register a target.
      await js(`sxTest.editors.open(sxTest.root.resolve(${JSON.stringify(legacy.old.path)}),{preview:false,mode:'activate'}).then(()=>true,()=>false)`);
      await wait('!sxTest.editors.all.some(w=>w.editor.uri.path.toString().endsWith('+JSON.stringify('/'+legacy.old.path)+'))');
      assert.equal(await js('vm.runtime.targets.filter(t=>t.isOriginal&&!t.isStage).length'),1);
      await media(legacy.cat);await open(legacy.cat);assert.equal(await js('snapxProject.read('+JSON.stringify(legacy.cat.id)+').text'),source(legacy.cat.name).slice(0,-1));
      await green(legacy.cat.name);await capture('legacy-deleted-not-revived');
      const archived=fs.readdirSync(path.join(currentRoot,'.snapx-studio')).filter(n=>/^deleted-/.test(n)).map(n=>JSON.parse(fs.readFileSync(path.join(currentRoot,'.snapx-studio',n))));
      assert.ok(archived.some(v=>v.text===legacy.invalid),'deleted dirty source preserved');
      await input(source(legacy.cat.name));saveAnswer={canceled:true};assert.equal(await js('sxStudio.run("core.save")'),false);assert.equal(await root(),currentRoot);
      const formal=path.join(data,'正式同步作品');saveAnswer={canceled:false,filePath:formal};assert.equal(await js('sxStudio.run("core.save")'),true);
      await wait('decodeURIComponent(location.hash.slice(1))==='+JSON.stringify(formal));await ready(false);currentRoot=formal;
      fs.writeFileSync(path.join(data,'formal-root'),formal);
      await capture('saved-formal');
    }else{
      await ready(false);currentRoot=await root();const formal=fs.readFileSync(path.join(data,'formal-root'),'utf8');assert.equal(currentRoot,formal);
      const role=await js('snapxProject.list().units.find(u=>u.name!==null)');await green(role.name);
      fs.writeFileSync(path.join(currentRoot,path.dirname(role.path),'自有.txt'),'keep user file');
      fs.writeFileSync(path.join(currentRoot,path.dirname(role.path),'外部.svg'),'unlisted external asset');
      const before=tree(currentRoot),outside=path.join(data,'external.txt');fs.writeFileSync(outside,'outside root');
      await open(role);await input(source(role.name).slice(0,-1),false);
      const duplicate=await addCat();await media(duplicate);
      await remove(role);assert.equal(fs.readFileSync(path.join(currentRoot,path.dirname(role.path),'自有.txt'),'utf8'),'keep user file');
      await navigator([duplicate.path,path.dirname(role.path)+'/自有.txt']);await capture('formal-unsaved-deletion');
      const url=win.webContents.getURL();answer=2;await js('sxStudio.run("snapx.newProject")');assert.equal(win.webContents.getURL(),url);assert.equal(fs.existsSync(path.join(currentRoot,role.path)),false);
      answer=1;await newWork();assert.deepEqual(tree(formal),before,'Don’t Save restores the formal save point and user files');assert.equal(fs.readFileSync(outside,'utf8'),'outside root');
      answer=1;await js(`sxTest.workspace.openWorkspace(sxTest.root.withPath(${JSON.stringify(formal)}),{preserveWindow:true}).then(()=>true)`);
      await wait('decodeURIComponent(location.hash.slice(1))==='+JSON.stringify(formal));await ready(false);currentRoot=formal;
      assert.deepEqual(await js('snapxProject.list().units.filter(u=>u.name!==null).map(u=>u.name)'),[role.name]);await green(role.name);await capture('dont-save-restored');
      await js('sxStudio.run("snapx.export")');const exported=await fromZip(fs.readFileSync(path.join(data,'delivered.sb3')));assert.deepEqual(exported.scene.targets.filter(t=>!t.isStage).map(t=>t.name),[role.name]);
      assert.deepEqual(tree(formal),before);assert.deepEqual(tree(path.join(data,'project'),true),JSON.parse(fs.readFileSync(path.join(data,'original-tree.json'))));
      // A later explicit Save must permanently retain deletion and all foreign files.
      await remove(role);await js('sxStudio.run("core.save")');assert.equal(await js('sxStudio.dirty()'),false);
      const saved=await new Directory(formal).open();assert.equal(saved.units.length,1);assert.equal(fs.existsSync(path.join(formal,role.path)),false);
      assert.equal(fs.readFileSync(path.join(formal,path.dirname(role.path),'外部.svg'),'utf8'),'unlisted external asset');await capture('saved-deletion');
    }
    const errors=await js('syncErrors');assert.deepEqual(errors,[],'Unhandled renderer errors');
    fs.writeFileSync(path.join(data,'verified-sync-'+phase+'.json'),JSON.stringify({phase,hidden:!win.isVisible(),root:await root(),project:await js('snapxProject.list()'),messages,saves,errors},null,2));
    log('normal close');answer=0;win.close();
  }catch(e){await capture('failure').catch(()=>{});fs.writeFileSync(path.join(data,'failure-sync-'+phase+'.txt'),String(e.stack||e));fs.writeFileSync(path.join(data,'failure-state-'+phase+'.json'),JSON.stringify(await js('({project:window.snapxProject?.list(),editors:window.sxTest?.editors.all.map(w=>w.editor.uri.toString()),text:document.body.innerText.slice(-3000)})').catch(()=>null),null,2));throw e;}
}
async function verify(data,untitled=false){
  assert.ok(fs.existsSync(path.join(data,'.snapx-verify')));
  const phases=untitled?[[],['--resume'],['--last'],['--formal']]:[[],['--legacy'],['--formal']];
  for(const flags of phases){
    cp.execFileSync(path.join(appPath,'Contents/MacOS/Electron'),['--verify',untitled?'--untitled':'--file-sync',...flags],{env:{...process.env,SX_TEST_DIRECTORY:data},stdio:'inherit',timeout:240000});
    const phase=untitled?(flags[0]==='--resume'?'resume':flags[0]==='--last'?'last':flags.length?'formal':'create'):(flags[0]==='--legacy'?'legacy':flags.length?'formal':'create');
    const report=JSON.parse(fs.readFileSync(path.join(data,'verified-'+(untitled?'':'sync-')+phase+'.json')));assert.equal(report.hidden,true);
    console.log('PASS',untitled?'UNTITLED':'FILESYNC',phase);
    const recent=path.join(data,'config/recentworkspace.json');if(fs.existsSync(recent))assert.ok(!fs.readFileSync(recent,'utf8').includes('/untitled/'));
    if(!untitled&&phase==='create'){
      const {privateRoot}=JSON.parse(fs.readFileSync(path.join(data,'legacy.json')));
      await require('./storage/working.cjs').rollback(new Directory(privateRoot)); // old manifest/files + newer recovery
      assert.ok(!fs.existsSync(path.join(privateRoot,'.snapx-studio/working.json')));
      assert.equal(JSON.parse(fs.readFileSync(path.join(privateRoot,'project.json'))).sources.length,2);
      assert.equal(JSON.parse(fs.readFileSync(path.join(privateRoot,'.snapx-studio/recovery.sxproj'))).units.some(u=>u.name==='角色1'),false);
    }
  }
}
async function verifyTooltip(data){
  assert.ok(fs.existsSync(path.join(data,'.snapx-verify')));
  cp.execFileSync(path.join(appPath,'Contents/MacOS/Electron'),['--verify','--tooltip-regression'],{env:{...process.env,SX_TEST_DIRECTORY:data},stdio:'inherit',timeout:150000});
  const report=JSON.parse(fs.readFileSync(path.join(data,'passed.json')));
  assert.equal(report.hiddenWindow,true);assert.equal(report.controls,35);assert.equal(report.noOrphans,true);
  console.log('PASS TOOLTIP',report.controls,'controls in packaged sync app');
}
module.exports={prepare,installProbe,probe,verify,verifyTooltip};
if(require.main===module)(async()=>{const data=path.resolve(process.argv[3]||fs.mkdtempSync(path.join(os.tmpdir(),'sx-sync-profile-')));if(process.argv[2]==='--prepare')console.log(await prepare(data));else{assert.equal(process.argv[2],'--run');if(process.argv.includes('--tooltip-suite'))await verifyTooltip(data);else await verify(data,process.argv.includes('--untitled-suite'));}})().catch(e=>{console.error(e);process.exitCode=1;});

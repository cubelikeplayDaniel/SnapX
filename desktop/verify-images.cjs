// Exercise candidate resources in an isolated Electron profile. Never patch the app.
const fs = require('node:fs');
const path = require('node:path');
const os = require('node:os');
const {spawnSync} = require('node:child_process');
const {randomUUID} = require('node:crypto');
const {Directory,fromZip,loadFile,fmt} = require('./storage/project.cjs');
const {Untitled} = require('./storage/untitled.cjs');
async function run() {
  const candidate = path.resolve(process.argv[2] || path.join(__dirname,'../release/SnapX Studio 0.5.3-terra-r12.app'));
  const temp = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(),'sx-images-')));
  console.log('Evidence:', temp);
  const app = path.join(temp,'app'), data = path.join(temp,'data');
  const drafts = new Untitled(data);
  const root = await drafts.create();
  const dir = new Directory(root);
  await dir.open();
  if(process.argv.includes('--apple-view')) {
    const snap=JSON.parse(fs.readFileSync(process.argv[process.argv.indexOf('--apple-view')+1],'utf8'));
    await dir.save(snap);await drafts.select(root);
    fs.writeFileSync(path.join(data,'.snapx-verify'),'');
    fs.cpSync(path.join(candidate,'Contents/Resources/app'),app,{recursive:true});
    fs.copyFileSync(path.join(__dirname,'probe-images.cjs'),path.join(app,'probe.cjs'));
    const fd=fs.openSync(path.join(temp,'view.log'),'w');
    const result=spawnSync(path.join(__dirname,'../node_modules/electron/dist/Electron.app/Contents/MacOS/Electron'),[app,'--verify','--phase=view'],{env:{...process.env,SX_TEST_DIRECTORY:data},stdio:['ignore',fd,fd],timeout:50000});
    fs.closeSync(fd);console.log(fs.readFileSync(path.join(temp,'view.log'),'utf8').split('\n').filter(l=>/APPLE|Error|connection|stacked/.test(l)).slice(-12).join('\n'));
    if(result.status!==0)throw Error('Apple view failed');return;
  }
  const raw = await loadFile(path.resolve(__dirname,'../dawn.sb3'));
  const {scene,zip} = await fromZip(Buffer.from(raw.sb3,'base64'));
  const stage = scene.targets.find(t=>t.isStage), cat = scene.targets.find(t=>!t.isStage);
  scene.targets=[stage,cat]; scene.monitors=[];
  for (const t of scene.targets) {
    t.blocks={}; t.comments={}; t.variables={}; t.lists={}; t.sounds=[];
    t.costumes=t.costumes.slice(0,1); t.currentCostume=0;
    t.costumes[0].name=t.isStage?'背景1':'dango cat';
  }
  Object.assign(cat,{name:'Dango Cat',x:-15,y:30,visible:true});
  if (process.argv.includes('--creation')) {
    const receiver=structuredClone(cat);
    Object.assign(receiver,{name:'Avery', x:0, y:-70, size:15});
    Object.assign(cat,{size:15});
    scene.targets.push(receiver);
  }
  zip.file('project.json',JSON.stringify(scene));
  const units=scene.targets.map(t=>{
    const name=t.isStage?null:t.name;
    const text=t.isStage?'舞台 {\n}\n':'角色 "Dango Cat" {\n    坐标: (-15, 30)\n    造型: "dango cat"\n}\n';
    if(name==='Avery') {
      const text='角色 Avery {\n    坐标: (0, -70)\n    造型: "dango cat"\n}\n';
      return {id:randomUUID(),name,text,synced:text,path:'角色/Avery/Avery.snapx'};
    }
    return {id:randomUUID(),name,text,synced:text,path:t.isStage?'舞台.snapx':'角色/Dango Cat/Dango Cat.snapx'};
  });
  await dir.save({format:fmt,projectId:randomUUID(),version:1,title:'造型回归',units,sb3:await zip.generateAsync({type:'base64'})});
  await drafts.select(root);
  fs.writeFileSync(path.join(data,'.snapx-verify'),'');
  fs.cpSync(path.join(candidate,'Contents/Resources/app'),app,{recursive:true});
  fs.copyFileSync(path.join(__dirname,'probe-images.cjs'),path.join(app,'probe.cjs'));
  for (const phase of process.argv.includes('--creation') ? ['creation'] : process.argv.includes('--score') ? ['score'] : process.argv.includes('--letters') ? ['letters'] : process.argv.includes('--svg-preview') ? ['preview'] : ['first','reopen','final','workflow']) {
    if (phase==='workflow') {
      // Start a separate private project, leaving the saved test project intact.
      const fresh=await drafts.create(), copy=new Directory(fresh);await copy.open();
      await copy.save({format:fmt,projectId:randomUUID(),version:1,title:'交叉操作',units:structuredClone(units),sb3:await zip.generateAsync({type:'base64'})});
      await drafts.select(fresh);
      fs.rmSync(path.join(data,'delivered.sb3'),{force:true});
    }
    const log=path.join(temp,phase+'.log'), fd=fs.openSync(log,'w');
    const result=spawnSync(path.join(__dirname,'../node_modules/electron/dist/Electron.app/Contents/MacOS/Electron'),[app,'--verify','--phase='+phase],{env:{...process.env,SX_TEST_DIRECTORY:data},stdio:['ignore',fd,fd],timeout:85000});
    fs.closeSync(fd);
    if (result.error || result.status!==0) throw result.error || Error(phase+' '+fs.readFileSync(log,'utf8').slice(-1250));
    if (/Error occurred in handler/.test(fs.readFileSync(log,'utf8'))) throw Error('IPC error: '+log);
    if (phase==='workflow') {
      const run=spawnSync(process.execPath,[path.resolve(__dirname,'../../SnapX/scratch-gui/snapx-project.mjs'),'run',path.join(data,'delivered.sb3'),'--ticks','30','--expect',JSON.stringify({'小丸子':{x:92,y:-33}})],{encoding:'utf8',timeout:30000});
      fs.writeFileSync(path.join(temp,'replay.log'),run.stdout+run.stderr);
      if (run.status!==0 || !run.stdout.includes('"ok":true')) throw Error('SB3 replay failed: '+temp);
    }
    console.log(phase,'PASS');
  }
  fs.rmSync(app,{recursive:true});
}
run().catch(e=>{console.error(e);process.exitCode=1;});

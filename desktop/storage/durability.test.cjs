// Run the same scenarios against source or a packaged storage directory.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs/promises');
const path = require('node:path');
const os = require('node:os');
const { randomUUID, createHash } = require('node:crypto');
const storage = process.env.SX_STORAGE_UNDER_TEST || __dirname;
const {Directory,fromZip,loadFile,materialize,fmt,atomic} = require(path.join(storage,'project.cjs'));
const working = require(path.join(storage,'working.cjs'));
const sha = b => createHash('sha256').update(b).digest('hex');
async function fixture(ctx,setup=()=>{}) {
  const root=await fs.mkdtemp(path.join(os.tmpdir(),'sx-durable-'));
  ctx.after(()=>fs.rm(root,{recursive:true,force:true}));
  const raw=await loadFile(path.join(__dirname,'../../dawn.sb3'));
  const {scene,zip}=await fromZip(Buffer.from(raw.sb3,'base64'));
  const target=scene.targets.find(t=>!t.isStage);
  const data={...raw,format:fmt,version:1,projectId:randomUUID(),units:scene.targets.map(t=>{
    const name=t.isStage?null:t.name, text=t.isStage?'舞台 {}':'角色 '+name+' {}';
    return {id:randomUUID(),name,path:t.isStage?'舞台.snapx':'角色/'+name+'/'+name+'.snapx',text,synced:text};
  })};
  await setup(scene,target,zip);
  zip.file('project.json',Buffer.from(JSON.stringify(scene)));
  data.sb3=await zip.generateAsync({type:'base64'});
  const dir=new Directory(root);await dir.prepare(raw);await dir.open();await dir.save(structuredClone(data));
  return {dir,root,data,scene,target};
}
async function change(data,fn){
  const copy=structuredClone(data),{scene,zip}=await fromZip(Buffer.from(copy.sb3,'base64'));
  fn(copy,scene);copy.version++;
  zip.file('project.json',Buffer.from(JSON.stringify(scene)));copy.sb3=await zip.generateAsync({type:'base64'});return copy;
}
async function add(dir,data){
  const u={id:randomUUID(),name:'临时',path:'角色/临时/临时.snapx',text:'角色 临时 {}',synced:'角色 临时 {}'};
  u.path=await dir.reserve(u);
  const next=await change(data,(d,s)=>{d.units.push(u);s.targets.push({...structuredClone(s.targets[1]),name:u.name});});
  await dir.project(structuredClone(next));return next;
}
async function delta(data,before,after,links){
  const edit={...structuredClone(data),delta:{before,after,links:links||before.targets.map((t,i)=>({name:t.isStage?null:t.name,before:i}))}};
  delete edit.sb3;const updated=await materialize(data,edit);return (await fromZip(Buffer.from(updated.sb3,'base64'))).scene;
}
test('01 failed save keeps live files, journal and recovery when another source changed externally',async ctx=>{
  const {dir,data}=await fixture(ctx),next=await add(dir,data),p=next.units.at(-1).path;
  await dir.put('舞台.snapx','外部版本');await assert.rejects(dir.save(structuredClone(next)),/磁盘/);
  assert.equal(String(await dir.get(p)),next.units.at(-1).text);assert.ok(await dir.get('.snapx-studio/working.json'));
  assert.equal(String(await dir.get('舞台.snapx')),'外部版本');assert.ok(await dir.get('.snapx-studio/recovery.sxproj'));
});
test('02 adding a costume does not write a new role’s unsaved code or syntax error to its live file',async ctx=>{
  const {dir,data}=await fixture(ctx),next=await add(dir,data),u=next.units.at(-1),saved=u.text;
  const changed=await change(next,(d,s)=>{d.units.at(-1).text+=' 未完成(';const t=s.targets.at(-1);t.costumes.push({...t.costumes[0],name:'第二造型'});});
  await dir.project(changed);assert.equal(String(await dir.get(u.path)),saved);
  assert.match(JSON.parse(await dir.get('.snapx-studio/recovery.sxproj')).units.at(-1).text,/未完成/);
});
test('03 interrupted second projection can restart and discard back to the original file',async ctx=>{
  const {dir,root}=await fixture(ctx),file='角色/临时/声音/录音.wav';
  await working.apply(dir,new Map([[file,Buffer.from('take1')]]));const put=dir.put.bind(dir);
  dir.put=async(f,b)=>{if(f===file)throw Error('power loss');return put(f,b);};
  await assert.rejects(working.apply(dir,new Map([[file,Buffer.from('take2')]])),/power loss/);
  const reopened=new Directory(root);await reopened.open();await reopened.discard();assert.equal(await reopened.get(file),null);
});
test('04 recovery detects a later file conflict before writing any earlier source',async ctx=>{
  const {dir,data,root}=await fixture(ctx),before=await dir.get('舞台.snapx');
  const rows=[];for(const u of data.units)rows.push({file:u.path,old:sha(await dir.get(u.path)),content:Buffer.from(u.text+' // new').toString('base64')});
  await dir.put('.snapx-studio/transaction.json',JSON.stringify(rows));await dir.put(data.units[1].path,'外部改动');
  await assert.rejects(new Directory(root).open(),/磁盘/);assert.deepEqual(await dir.get('舞台.snapx'),before);assert.ok(await dir.get('.snapx-studio/transaction.json'));
});
test('05 a saved deletion does not prevent adding the same costume back in the same session',async ctx=>{
  const {dir,data,root}=await fixture(ctx,(_,t)=>t.costumes.push({...t.costumes[0],name:'备用造型'}));
  const removed=await change(data,(_,s)=>s.targets[1].costumes.pop());await dir.save(removed);
  const restored=structuredClone(data);restored.version+=2;await dir.project(structuredClone(restored));await dir.save(restored);
  const read=await new Directory(root).open();const {scene}=await fromZip(Buffer.from(read.sb3,'base64'));
  assert.equal(scene.targets[1].costumes.at(-1).name,'备用造型');
});
test('06 deleting a sprite drops its unloaded monitors without removing global monitors',async ctx=>{
  const {data,scene}=await fixture(ctx,(s,t)=>{s.monitors=[{id:'missing-owner',opcode:'looks_size',spriteName:t.name,visible:false,params:{}},{id:'global',opcode:'sensing_timer',spriteName:null,visible:true,params:{}}];});
  const before=structuredClone(scene);before.monitors.shift();const after=structuredClone(before);after.targets=after.targets.filter(t=>t.isStage);data.units=data.units.filter(u=>u.name===null);
  const out=await delta(data,before,after,[{name:null,before:0}]);assert.deepEqual(out.monitors,after.monitors);
});
test('07 editing a different costume preserves native metadata on the untouched costume',async ctx=>{
  const {data,scene}=await fixture(ctx,(_,t)=>{t.costumes[0].nativeInfo={origin:'作者',scale:2};t.costumes.push({...t.costumes[0],name:'第二造型'});});
  const before=structuredClone(scene);for(const c of before.targets[1].costumes)delete c.nativeInfo;
  const after=structuredClone(before);after.targets[1].costumes.at(-1).name='新名称';
  const out=await delta(data,before,after);assert.deepEqual(out.targets[1].costumes[0],scene.targets[1].costumes[0]);assert.equal(out.targets[1].costumes.at(-1).name,'新名称');
});
test('08 a native SB3 extra media entry survives saving the split project and reopening',async ctx=>{
  const content=Buffer.from('<svg xmlns="http://www.w3.org/2000/svg"/>'),key=createHash('md5').update(content).digest('hex')+'.svg';
  const {root}=await fixture(ctx,(_,t,z)=>z.file(key,content));const read=await new Directory(root).open();const {zip}=await fromZip(Buffer.from(read.sb3,'base64'));
  assert.ok(zip.file(key),'extra asset missing');assert.deepEqual(await zip.file(key).async('nodebuffer'),content);
});
test('09 a user asset matching a generated path and bytes must not be adopted then deleted',async ctx=>{
  const {dir,data}=await fixture(ctx);
  const copy=await change(data,(_,s)=>{const t=s.targets[1];t.costumes.push({...t.costumes[0],name:'副本'});});
  const layout=await dir.layout(structuredClone(copy)),file=layout.config.scene.targets[1].costumes.at(-1).file;
  const existing=layout.writes.get(file);await dir.put(file,existing);
  try {await dir.project(structuredClone(copy));await dir.save(structuredClone(copy));}
  catch(e){assert.match(e.message,/外部|磁盘/);assert.deepEqual(await dir.get(file),existing);return;}
  const reverted=structuredClone(data);reverted.version+=2;await dir.project(reverted);
  assert.deepEqual(await dir.get(file),existing,'user file was removed');
});
test('10 a deleted global list cannot leave a monitor attached to a missing list',async ctx=>{
  const {data,scene}=await fixture(ctx,(s)=>{s.targets[0].lists.oldList=['待办',['a']];s.monitors=[{id:'oldList',opcode:'data_listcontents',spriteName:null,visible:false,params:{LIST:'待办'}}];});
  const before=structuredClone(scene);before.monitors=[];const after=structuredClone(before);delete after.targets[0].lists.oldList;
  const out=await delta(data,before,after);assert.deepEqual(out.monitors,[]);
});
test('11 an interrupted first save is selectable before its manifest has been written',async ctx=>{
  const {root,dir,data}=await fixture(ctx);
  const raw=await dir.get('project.json');await fs.unlink(path.join(root,'project.json'));
  await dir.put('.snapx-studio/transaction.json',JSON.stringify([{file:'project.json',old:null,content:raw.toString('base64')}]));
  assert.equal(await Directory.selectedRoot(root),root);assert.equal(await dir.get('project.json'),null,'picker must not write');
  const read=await new Directory(root).open();assert.equal(read.projectId,data.projectId);
});
test('12 valid long file names remain saveable when making an atomic copy',async ctx=>{
  const {root}=await fixture(ctx);const f=path.join(root,'a'.repeat(220)+'.snapx');await fs.writeFile(f,'原稿');await atomic(f,'已编辑');assert.equal(String(await fs.readFile(f)),'已编辑');
});
const images = require(path.join(storage,'images.cjs'));
test('numbered media: numeric order, invalid edits stay outside the project, stale scan rejected',async ctx=>{
  const {dir,target}=await fixture(ctx,(_,t)=>{
    t.costumes=[...Array(10)].map((_,i)=>({...t.costumes[0],name:i?'动作-'+(i+1):'dango cat'}));
  });
  const list=dir.config.scene.targets.find(t=>t.name===target.name).costumes;
  const base=path.posix.dirname(list[0].file);
  assert.equal(list[0].file,base+'/1-dango cat.svg');
  const img=await dir.get(list[0].file);
  for(const bad of ['0-失败.svg','11-未支持.webp','11-改错.sgv','11-无后缀','01-前导零.svg','没编号.svg','11-.svg','11-动作-2.svg','10-重复.svg','12-跳号.svg']) {
    const file=base+'/'+bad;
    await dir.put(file,img);
    const res=await images.scan(dir);
    assert.equal(res.errors.length,1,bad);assert.equal(res.plans.length,0);
    assert.deepEqual(await dir.get(file),img);
    await fs.unlink(path.join(dir.root,file));
  }
  const added=base+'/11-新.svg';await dir.put(added,img);
  const {plans:[plan]}=await images.scan(dir);
  assert.deepEqual(plan.rows.map(r=>r.name),target.costumes.map(c=>c.name).concat('新'));
  await dir.put(added,'外部改动');
  await assert.rejects(images.accept(dir,plan.token),/变化/);
  assert.equal((await dir.get(added)).toString(),'外部改动');
  assert.equal(await dir.get('.snapx-studio/working.json'),null);
});
test('numbered media: accept offline deletion, close gap and rollback to the saved generation',async ctx=>{
  const {dir,root,data}=await fixture(ctx,(_,t)=>{t.costumes=['A','B','C'].map(name=>({...t.costumes[0],name}));});
  const [,b,c]=dir.config.scene.targets[1].costumes;
  const bytes=await dir.get(b.file);
  await fs.unlink(path.join(root,b.file));
  const reopened=new Directory(root);await reopened.open();
  const {plans:[plan]}=await images.scan(reopened);
  assert.deepEqual(plan.rows.map(r=>r.old),[0,2]);
  await images.accept(reopened,plan.token);
  const next=await change(data,(_,s)=>s.targets[1].costumes.splice(1,1));
  await reopened.project(next);
  const shifted=c.file.replace('/3-C.', '/2-C.');
  assert.deepEqual(await reopened.get(shifted),bytes);assert.equal(await reopened.get(c.file),null);
  await reopened.discard();
  assert.deepEqual(await reopened.get(b.file),bytes);assert.deepEqual(await reopened.get(c.file),bytes);
  assert.equal(await reopened.get(shifted),null);
});
test('case-only costume edits preserve bytes across projection, rollback, Save and offline reopen',async ctx=>{
  const {dir,root,data}=await fixture(ctx,(_,t)=>{t.costumes[0].name='dango cat';});
  const file=dir.config.scene.targets[1].costumes[0].file;
  const upper=file.replace('dango cat','Dango Cat');
  const bytes=await dir.get(file);
  const exact=async f=>{
    const names=(await fs.readdir(path.join(root,path.dirname(f)))).map(s=>s.normalize('NFC'));
    assert.ok(names.includes(path.basename(f)),JSON.stringify(names));
    assert.deepEqual(await fs.readFile(path.join(root,f)),bytes);
  };
  const next=await change(data,(_,s)=>{s.targets[1].costumes[0].name='Dango Cat';});
  await fs.rename(path.join(root,file),path.join(root,upper));
  const {plans:[plan]}=await images.scan(dir);
  assert.equal(plan.rows[0].old,0);
  await images.accept(dir,plan.token);
  await dir.project(structuredClone(next));
  await exact(upper);
  await dir.discard();await exact(file);
  const second=new Directory(root);await second.open();
  await second.project(structuredClone(next));await exact(upper);
  await second.save(structuredClone(next));await exact(upper);
  await fs.rename(path.join(root,upper),path.join(root,file));
  const third=new Directory(root);await third.open();
  const {plans:[offline]}=await images.scan(third);await images.accept(third,offline.token);
  data.version = next.version + 1; // New revision with the original costume name.
  await third.project(structuredClone(data));await third.save(structuredClone(data));await exact(file);
  const fourth=new Directory(root);await fourth.open();assert.deepEqual(await images.scan(fourth),{plans:[],errors:[]});
});
const recoveryFile = '.snapx-studio/recovery.sxproj';
const workFile = '.snapx-studio/working.json';
const draft = (data,version) => {
  const copy=structuredClone(data);copy.version=version;copy.units[1].text+=' // v'+version;return copy;
};
async function painted(data,color) {
  const n=draft(data,data.version+1), {zip,scene}=await fromZip(Buffer.from(n.sb3,'base64'));
  const costume=scene.targets[1].costumes[0];
  const raw=Buffer.from(`<svg xmlns="http://www.w3.org/2000/svg" width="9" height="9"><circle r="4" fill="${color}"/></svg>`);
  const assetId=createHash('md5').update(raw).digest('hex');
  Object.assign(costume,{assetId,dataFormat:'svg',md5ext:assetId+'.svg'});
  zip.file(costume.md5ext,raw);zip.file('project.json',JSON.stringify(scene));
  n.sb3=await zip.generateAsync({type:'base64'});return {n,raw};
}
test('041–043 stale save, checkpoint, live edits and discard cannot take another writer’s generation',async ctx=>{
  const {dir,data,root}=await fixture(ctx), other=new Directory(root);await other.open();
  const {n}=await painted(data,'green');await dir.project(n);await dir.checkpoint(draft(n,5));
  const image=dir.liveImages.imageFiles.find(r=>r.id===data.units[1].id).file;
  const snapshot=()=>Promise.all([recoveryFile,workFile,image,'project.json'].map(f=>dir.get(f)));
  const before=await snapshot();assert.match(String(before[2]),/green/);
  for(const op of ['save','checkpoint','project','discard']) {
    await assert.rejects(other[op](draft(data,6)),/另一窗口/);assert.deepEqual(await snapshot(),before);
  }
  await assert.rejects(dir.checkpoint(draft(n,2)),/过期/);
  const fresh=new Directory(root);await fresh.open();await assert.rejects(fresh.save(draft(data,2)),/过期/);
  assert.deepEqual(await snapshot(),before);
});
test('concurrent writers: one commit, one intact recovery file; interrupted lock reclaimed',async ctx=>{
  const {dir,root,data}=await fixture(ctx),other=new Directory(root);await other.open();
  const results=await Promise.allSettled([dir.checkpoint(draft(data,3)),other.checkpoint(draft(data,4))]);
  assert.equal(results.filter(x=>x.status==='fulfilled').length,1);
  assert.equal(JSON.parse(await dir.get(recoveryFile)).version,results[0].status==='fulfilled'?3:4);
  await dir.put('.snapx-studio/writer.lock/999999-'+randomUUID(),'');
  await new Directory(root).open();
});
test('044 projection conflicts preserve both last good checkpoint and external bytes',async ctx=>{
  const {dir,data}=await fixture(ctx);await dir.checkpoint(draft(data,2));const before=await dir.get(recoveryFile);
  const file=dir.config.scene.targets[1].costumes[0].file;await dir.put(file,'external');
  const {n}=await painted(draft(data,2),'pink');await assert.rejects(dir.project(n),/磁盘/);
  assert.deepEqual(await dir.get(recoveryFile),before);assert.equal(String(await dir.get(file)),'external');
  const folder=path.join(dir.root,'.snapx-studio/conflicts');
  const archives=await fs.readdir(folder);assert.equal(archives.length,1);
  const copy=await loadFile(path.join(folder,archives[0]));assert.equal(copy.version,3);assert.equal(copy.sb3,n.sb3);
});
test('045 failed cache verification cannot advance previous.sxproj',async ctx=>{
  const {dir,data}=await fixture(ctx);await dir.save(draft(data,2));
  const f='.snapx-studio/previous.sxproj',before=await dir.get(f);assert.equal(JSON.parse(before).version,1);
  await dir.put(require(path.join(storage,'images.cjs')).cache(dir.base.imageFiles[0].hash),'broken');
  await assert.rejects(dir.save(draft(data,3)),/备份/);assert.deepEqual(await dir.get(f),before);
});
test('055,056,059 save/discard invalidate image plans and only net changes remain reversible',async ctx=>{
  const images=require(path.join(storage,'images.cjs'));
  const {dir,data}=await fixture(ctx),file=dir.config.scene.targets[1].costumes[0].file;
  const old=await dir.get(file),{n,raw}=await painted(data,'green');
  await dir.project(structuredClone(n));await dir.discard();assert.deepEqual(await images.scan(dir),{plans:[],errors:[]});
  await dir.put(file,raw);const {plans:[plan]}=await images.scan(dir);await dir.put(file,old);
  await dir.save(structuredClone(n));await assert.rejects(images.accept(dir,plan.token),/变化/);
  await dir.discard();assert.deepEqual(await dir.get(file),raw);
  await dir.project(draft(data,3));await dir.project(draft(n,4));await dir.put(file,'external');
  await dir.discard();assert.equal(String(await dir.get(file)),'external');
});
test('057 mixed manifest and state versions cannot downgrade recovery decisions',async ctx=>{
  const {dir,root,data}=await fixture(ctx),f='.snapx-studio/state.json',before=await dir.get(f);
  await dir.save(draft(data,4));await dir.put(f,before);await assert.rejects(new Directory(root).open(),/版本不一致/);
});
test('062,068 refuse case aliases and unowned same-byte files before taking ownership',async ctx=>{
  const {dir,data}=await fixture(ctx),copy=draft(data,2),u=copy.units[1],old=u.path;
  u.path=old.replace('.snapx','.SNAPX');await assert.rejects(dir.save(copy),/大小写/);
  u.path='角色/外部/外部.snapx';await dir.put(u.path,u.text);await assert.rejects(dir.save(copy),/磁盘/);
  assert.equal(String(await dir.get(u.path)),u.text);assert.equal(String(await dir.get(old)),data.units[1].text);
});
test('050,052,054 stage audio retires, case-folded names stay independent, empty replacements rejected',async ctx=>{
  const {dir,data,root}=await fixture(ctx,(scene,t,z)=>{
    const wav=Buffer.alloc(64);wav.write('RIFF');wav.writeUInt32LE(56,4);wav.write('WAVEfmt ',8);wav.writeUInt32LE(16,16);wav.writeUInt16LE(1,20);wav.writeUInt16LE(1,22);wav.writeUInt32LE(8000,24);wav.writeUInt32LE(16000,28);wav.writeUInt16LE(2,32);wav.writeUInt16LE(16,34);wav.write('data',36);wav.writeUInt32LE(20,40);
    const assetId=createHash('md5').update(wav).digest('hex'),md5ext=assetId+'.wav';z.file(md5ext,wav);
    const sound={assetId,md5ext,name:'Ping',dataFormat:'wav',rate:8000,sampleCount:10};
    scene.targets[0].sounds=[sound];t.sounds=[sound,{...sound,name:'ping'}];
  });
  const [stage,role]=dir.config.scene.targets;const file=role.sounds[1].file;
  assert.notEqual(file.toLowerCase(),role.sounds[0].file.toLowerCase());
  await dir.save(await change(data,(_,s)=>{s.targets[0].sounds=[];s.targets[1].sounds.shift();}));
  assert.equal(await dir.get(stage.sounds[0].file),null);await new Directory(root).open();
  await dir.put(file,'');await assert.rejects(new Directory(root).open(),/为空/);
});
test('067 saving unchanged source retains UTF-8 BOM',async ctx=>{
  const {dir,root,data}=await fixture(ctx),u=data.units[1];await dir.put(u.path,'\uFEFF'+u.text);
  const other=new Directory(root);await other.save(await other.open());assert.equal(String(await other.get(u.path)),'\uFEFF'+u.text);
});
const {Untitled}=require(path.join(storage,'untitled.cjs'));
const scanner=require(path.join(storage,'images.cjs'));
test('047 corrupt private pointer reports only owned candidates and preserves bytes',async ctx=>{
  const {root}=await fixture(ctx), u=new Untitled(root);
  assert.equal(await u.resume(),undefined);
  const a=await u.create(),b=await u.create();await fs.mkdir(path.join(u.root,randomUUID()));
  await fs.writeFile(u.pointer,'{');
  await assert.rejects(u.resume(),e=>{assert.equal(e.code,'SX_SESSION_INVALID');assert.deepEqual(e.candidates.sort(),[a,b].sort());return true;});
  assert.equal(await fs.readFile(u.pointer,'utf8'),'{');await u.select(b);assert.equal(await u.resume(),b);
});
test('048,049 missing and truncated state: preserve IDs, recovery and scan added numbered artwork',async ctx=>{
  const {dir,root,data}=await fixture(ctx), state='.snapx-studio/state.json';
  await dir.checkpoint(draft(data,2));const raw=await dir.get(recoveryFile);
  const original=dir.base.imageFiles, last=original.filter(o=>o.id===data.units[1].id).at(-1);
  await dir.put(path.posix.dirname(last.file)+'/'+(last.number+1)+'-新造型.'+last.ext,await dir.get(last.file));
  for (const damaged of [true,false]) {
    if(damaged) await dir.put(state,'{"version":');else await fs.unlink(path.join(root,state));
    const d=new Directory(root),saved=await d.open();assert.equal(d.latest,2);
    assert.deepEqual(saved.units.map(x=>x.id),data.units.map(x=>x.id));assert.deepEqual(saved.imageFiles,original);
    assert.deepEqual(await d.get(recoveryFile),raw);
    const scan=await scanner.scan(d);assert.deepEqual(scan.errors,[]);assert.equal(scan.plans[0].rows.at(-1).name,'新造型');
    if(damaged) assert.equal(String(await d.get('.snapx-studio/damaged-state-'+sha(Buffer.from('{"version":'))+'.json')),'{"version":');
  }
});
test('051 reorder native sanitized names without renaming or stealing a duplicate asset',async ctx=>{
  const {dir,data}=await fixture(ctx,(_,t)=>{t.costumes=[{...t.costumes[0],name:'甲/乙'},{...t.costumes[0],name:'副本'}];});
  const [a,b]=dir.base.imageFiles.filter(x=>x.id===data.units[1].id);
  for(const o of [a,b]) await fs.rename(path.join(dir.root,o.file),path.join(dir.root,o.file.replace(/\/\d+-/,'/'+(3-o.number)+'-')));
  const scan=await scanner.scan(dir);assert.deepEqual(scan.errors,[]);assert.deepEqual(scan.plans[0].rows.map(r=>[r.name,r.old]),[['副本',1],['甲/乙',0]]);
});
test('053 replace mono WAV by stereo with odd padded ancillary chunk, reject truncated data',async ctx=>{
  function wav(n,rate,channels){const b=Buffer.alloc(54+n*channels*2);b.write('RIFF');b.writeUInt32LE(b.length-8,4);b.write('WAVEJUNK',8);b.writeUInt32LE(1,16);b.write('fmt ',22);b.writeUInt32LE(16,26);b.writeUInt16LE(1,30);b.writeUInt16LE(channels,32);b.writeUInt32LE(rate,34);b.writeUInt32LE(rate*channels*2,38);b.writeUInt16LE(channels*2,42);b.writeUInt16LE(16,44);b.write('data',46);b.writeUInt32LE(n*channels*2,50);return b;}
  const {dir,root}=await fixture(ctx,(_,t,z)=>{const old=wav(80,8000,1),assetId=createHash('md5').update(old).digest('hex'),md5ext=assetId+'.wav';z.file(md5ext,old);t.sounds=[{assetId,md5ext,dataFormat:'wav',name:'a',rate:8000,sampleCount:80}];});
  const file=dir.config.scene.targets[1].sounds[0].file,next=wav(160,16000,2);await dir.put(file,next);
  const {scene,zip}=await fromZip(Buffer.from((await new Directory(root).open()).sb3,'base64'));
  const sound=scene.targets[1].sounds[0];assert.equal(sound.sampleCount,160);assert.equal(sound.rate,16000);assert.deepEqual(await zip.file(sound.md5ext).async('nodebuffer'),next);
  await dir.put(file,next.subarray(0,60));await assert.rejects(new Directory(root).open(),/WAV/);
});
test('060 missing recovery restores deleted source and costume together, no partial rollback on conflict',async ctx=>{
  const {dir,root,data}=await fixture(ctx), src=data.units[1].path,pic=dir.config.scene.targets[1].costumes[0].file;
  const raw=await dir.get(pic),old=await dir.get(src);
  await dir.project(await change(data,(v,s)=>{v.units.splice(1,1);s.targets.splice(1,1);}));
  assert.equal(await dir.get(src),null);await fs.unlink(path.join(root,recoveryFile));await dir.put(pic,'external');
  await assert.rejects(new Directory(root).open(),/外部修改/);assert.equal(await dir.get(src),null);assert.equal(String(await dir.get(pic)),'external');
  await fs.unlink(path.join(root,pic));await new Directory(root).open();assert.deepEqual(await dir.get(pic),raw);assert.deepEqual(await dir.get(src),old);assert.equal(await dir.get('.snapx-studio/working.json'),null);
});
test('061 editor-flushed reserved source resumes, rejects foreign/stale data, continues editing and saves',async ctx=>{
  const {dir,root,data}=await fixture(ctx), next=await add(dir,data), u=next.units.at(-1);
  next.version++;u.text+='\n// 草稿';await dir.checkpoint(structuredClone(next));await dir.put(u.path,u.text+'x');
  await assert.rejects(new Directory(root).open(),/外部修改/);await dir.put(u.path,u.text);
  for(const invalid of [{projectId:randomUUID()},{version:1}]){await dir.put(recoveryFile,JSON.stringify({...next,...invalid}));await assert.rejects(new Directory(root).open(),/外部修改/);}
  await dir.put(recoveryFile,JSON.stringify(next));const d=new Directory(root);await d.open();assert.equal(d.latest,next.version);
  const flushed = u.text;
  u.text+='\n// 第二次编辑';next.version++;
  await d.project(structuredClone(next));assert.equal(String(await d.get(u.path)),flushed);
  const reopened=new Directory(root);await reopened.open();assert.equal(reopened.latest,next.version);
  await reopened.save(structuredClone(next));assert.equal((await new Directory(root).open()).units.at(-1).text,u.text);
});
test('063 preserve native fields on rename when two costumes use the same bytes',async ctx=>{
  const {data,scene}=await fixture(ctx,(_,t)=>{t.costumes=['a','b'].map(name=>({...t.costumes[0],name,nativeHint:name}));});
  const before=structuredClone(scene);for(const c of before.targets[1].costumes)delete c.nativeHint;
  const after=structuredClone(before);after.targets[1].costumes[0].name='c';after.targets[1].costumes.reverse();
  const out=await delta(data,before,after);assert.deepEqual(out.targets[1].costumes.map(c=>[c.name,c.nativeHint]),[['b','b'],['c','a']]);
});

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs/promises');
const path = require('node:path');
const os = require('node:os');
const { randomUUID } = require('node:crypto');
const { Directory, loadFile, fromZip, fmt } = require('./project.cjs');
async function fixture(ctx) {
  const root = await fs.mkdtemp(path.join(os.tmpdir(),'sx-file-sync-'));
  ctx.after(()=>fs.rm(root,{recursive:true,force:true}));
  const raw = await loadFile(path.join(__dirname,'../../dawn.sb3'));
  const dir = new Directory(root);
  const data = {...raw, format:fmt, version:1, projectId:randomUUID(), units:[
    {id:randomUUID(),name:null,path:'舞台.snapx',text:'舞台 {}',synced:'舞台 {}'},
    {id:randomUUID(),name:'信舟',path:'角色/信舟/信舟.snapx',text:'角色 信舟 {}',synced:'角色 信舟 {}'},
  ]};
  await dir.prepare(raw);await dir.open();await dir.save(structuredClone(data));
  return {root,dir,data};
}
async function edit(data, change) {
  const next = structuredClone(data), {zip,scene} = await fromZip(Buffer.from(next.sb3,'base64'));
  change(next,scene);next.version++;zip.file('project.json',JSON.stringify(scene));
  next.sb3=await zip.generateAsync({type:'base64'});return next;
}
const deleted = data => edit(data,(next,scene)=>{next.units=next.units.filter(u=>u.name===null);scene.targets=scene.targets.filter(t=>t.isStage);});
async function visible(dir) {
  const result={};
  async function walk(base='') {for(const e of await fs.readdir(path.join(dir.root,base),{withFileTypes:true})) {
    if(e.name==='.snapx-studio')continue;const file=path.posix.join(base,e.name);
    if(e.isDirectory())await walk(file);else result[file]=(await dir.get(file)).toString('base64');
  }}await walk();return result;
}
test('live deletion retires exact source/media; discard restores saved files and preserves user files',async ctx=>{
  const {dir,data}=await fixture(ctx);
  await dir.put('角色/信舟/自有.txt','keep');
  const before=await visible(dir), next=await deleted(data);
  await dir.project(structuredClone(next));
  assert.equal(await dir.get(data.units[1].path),null);
  assert.equal((await dir.get('角色/信舟/自有.txt')).toString(),'keep');
  for(const x of dir.config.scene.targets[1].costumes)assert.equal(await dir.get(x.file),null);
  assert.equal(JSON.parse(await dir.get('project.json')).sources.length,2,'saved manifest is not advanced');
  await dir.discard();assert.deepEqual(await visible(dir),before);
});
test('live added sprite includes every costume and sound before save; discard archives only new owned files',async ctx=>{
  const {dir,data}=await fixture(ctx);const before=await visible(dir);
  const unit={...data.units[1],id:randomUUID(),name:'新增',path:'角色/新增/新增.snapx',text:'角色 新增 {}',synced:'角色 新增 {}'};
  unit.path=await dir.reserve(unit);
  const next=await edit(data,(n,s)=>{n.units.push(unit);const t=structuredClone(s.targets[1]);t.name=unit.name;s.targets.push(t);});
  await dir.project(structuredClone(next));
  const layout=await dir.layout(structuredClone(next));
  for(const [file,content]of layout.writes)if(file.startsWith('角色/新增/'))assert.deepEqual(await dir.get(file),content);
  await dir.put('角色/新增/用户.png','outside');
  const result=await dir.discard();assert.deepEqual(result.obsoleteSources,[unit.path]);
  assert.equal((await dir.get('角色/新增/用户.png')).toString(),'outside');
  const after=await visible(dir);delete after['角色/新增/用户.png'];assert.deepEqual(after,before);
});
test('restart reconstructs saved baseline after an interrupted projection and reapplies newer recovery',async ctx=>{
  const {dir,root,data}=await fixture(ctx);const next=await deleted(data);
  const write=dir.put.bind(dir);dir.put=async(file,value)=>{if(file==='.snapx-studio/working.json'){await write(file,value);throw Error('interrupt before first projection write');}return write(file,value);};
  await assert.rejects(dir.project(structuredClone(next)),/interrupt/);
  const resumed=new Directory(root),saved=await resumed.open();assert.equal(saved.units.length,2);
  const recovery=JSON.parse(await resumed.get('.snapx-studio/recovery.sxproj'));assert.equal(recovery.units.length,1);
  resumed.origin=recovery;await resumed.project(structuredClone(recovery));
  assert.equal(await resumed.get(data.units[1].path),null);
  await resumed.save(structuredClone(recovery));
  assert.equal((await new Directory(root).open()).units.length,1);
});
test('external replacement blocks discard before any mutation and preserves the recovery',async ctx=>{
  const {dir,data}=await fixture(ctx);await dir.project(await deleted(data));
  await dir.put(data.units[1].path,'external replacement');const before=await visible(dir);
  await assert.rejects(dir.discard(),/外部修改/);assert.deepEqual(await visible(dir),before);
  assert.ok(await dir.get('.snapx-studio/recovery.sxproj'));
});
test('shared media and untracked files survive permanent role deletion; externally modified owned media blocks retirement',async ctx=>{
  const {dir,data}=await fixture(ctx);
  const cfg=JSON.parse(await dir.get('project.json'));
  const asset=cfg.scene.targets[1].costumes[0];await dir.put('shared.svg',await dir.get(asset.file));asset.file='shared.svg';
  await dir.put('project.json',JSON.stringify(cfg));await dir.open();
  await dir.put('角色/信舟/用户.wav','user bytes');
  const next=await deleted(data);await dir.project(structuredClone(next));await dir.save(structuredClone(next));
  assert.ok(await dir.get('shared.svg'));assert.equal((await dir.get('角色/信舟/用户.wav')).toString(),'user bytes');
  assert.equal((await dir.open()).units.length,1);
});
test('modified managed asset and symlink are never removed by live projection',async ctx=>{
  const {dir,data,root}=await fixture(ctx);const asset=dir.config.scene.targets[1].costumes[0].file;
  await dir.put(asset,'external media');const before=await visible(dir);
  await assert.rejects(dir.project(await deleted(data)),/外部文件/);assert.deepEqual(await visible(dir),before);
  await fs.unlink(path.join(root,asset));await fs.symlink('/dev/null',path.join(root,asset));
  await assert.rejects(dir.project(await deleted(data)),/符号链接/);
});
test('opening reads the saved baseline without removing live recovered files from underneath editors',async ctx=>{
  const {dir,data,root}=await fixture(ctx);
  const unit={...data.units[1],id:randomUUID(),name:'恢复角色',path:'角色/恢复角色/恢复角色.snapx',text:'角色 恢复角色 {}',synced:'角色 恢复角色 {}'};
  unit.path=await dir.reserve(unit);
  const next=await edit(data,(n,s)=>{n.units.push(unit);const t=structuredClone(s.targets[1]);t.name=unit.name;s.targets.push(t);});
  await dir.project(structuredClone(next));const live=await visible(dir);
  const reopened=new Directory(root),saved=await reopened.open();
  assert.equal(saved.units.length,2);assert.deepEqual(await visible(dir),live);
  const recovery=JSON.parse(await reopened.get('.snapx-studio/recovery.sxproj'));reopened.origin=recovery;
  await reopened.project(recovery,true);assert.deepEqual(await visible(dir),live);
});

test('reserving a role never adopts an existing user directory or its media',async ctx=>{
  const {dir,data}=await fixture(ctx);
  await dir.put('角色/新增/造型/用户.svg','unowned image');
  const unit={...data.units[1],id:randomUUID(),name:'新增',path:'角色/新增/新增.snapx',text:'角色 新增 {}',synced:'角色 新增 {}'};
  const reserved=await dir.reserve(unit);
  assert.notEqual(path.posix.dirname(reserved),'角色/新增');
  assert.equal((await dir.get('角色/新增/造型/用户.svg')).toString(),'unowned image');
  await dir.discard();assert.equal(await dir.get(reserved),null);
  assert.equal((await dir.get('角色/新增/造型/用户.svg')).toString(),'unowned image');
});

test('restoring a retired role returns saved bytes immediately without publishing its draft', async ctx=>{
  const {dir,data,root}=await fixture(ctx);
  const before=await visible(dir), file=data.units[1].path;
  const undo=structuredClone(data);undo.version+=2;undo.units[1].text+=' // 尚未保存';
  await dir.project(await deleted(data));
  await dir.project(structuredClone(undo));
  assert.deepEqual(await visible(dir),before);
  const recovery=JSON.parse(await dir.get('.snapx-studio/recovery.sxproj'));
  assert.equal(recovery.units[1].text,undo.units[1].text);
  await dir.project(structuredClone(undo));
  assert.equal(String(await dir.get(file)),data.units[1].text);
  await dir.save(undo);
  const opened=await new Directory(root).open();
  assert.equal(opened.units[1].text,undo.units[1].text);
  assert.equal(opened.units[1].id,data.units[1].id);
});
test('reinstating a role rejects an external replacement before restoring any media',async ctx=>{
  const {dir,data}=await fixture(ctx);
  await dir.project(await deleted(data));
  data.version += 2; // Undo/recreate is a new edit, not a delayed old snapshot.
  await dir.put(data.units[1].path,'external replacement');
  const before=await visible(dir);
  await assert.rejects(dir.project(structuredClone(data)),/外部文件/);
  assert.deepEqual(await visible(dir),before);
  assert.ok(await dir.get('.snapx-studio/recovery.sxproj'));
});
test('restart after interrupted restoration tolerates a mix of restored assets and missing source',async ctx=>{
  const {dir,data,root}=await fixture(ctx);const before=await visible(dir);
  await dir.project(await deleted(data));
  data.version += 2; // Undo/recreate is a new edit, not a delayed old snapshot.
  const put=dir.put.bind(dir);
  dir.put=async(file,value)=>{if(file===data.units[1].path)throw Error('interrupted restore');return put(file,value);};
  await assert.rejects(dir.project(structuredClone(data)),/interrupted restore/);
  assert.equal(await dir.get(data.units[1].path),null);
  const resumed=new Directory(root);await resumed.open();
  const recovery=JSON.parse(await resumed.get('.snapx-studio/recovery.sxproj'));
  await resumed.project(recovery,true);
  assert.deepEqual(await visible(resumed),before);
  await resumed.discard();assert.deepEqual(await visible(resumed),before);
});
test('a new role with the deleted name cannot take its old file or survive discard',async ctx=>{
  const {dir,data}=await fixture(ctx);const before=await visible(dir);
  await dir.project(await deleted(data));
  data.version += 2; // Undo/recreate is a new edit, not a delayed old snapshot.
  const next=structuredClone(data), u=next.units[1];u.id=randomUUID();u.path=await dir.reserve(u);
  assert.notEqual(u.path,data.units[1].path);
  await dir.project(next);assert.equal(await dir.get(data.units[1].path),null);
  assert.equal(String(await dir.get(u.path)),u.text);
  await dir.discard();assert.deepEqual(await visible(dir),before);
});

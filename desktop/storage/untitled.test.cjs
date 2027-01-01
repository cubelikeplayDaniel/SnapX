const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs/promises');
const path = require('node:path');
const os = require('node:os');
const { randomUUID } = require('node:crypto');
const { Untitled } = require('./untitled.cjs');
const { Directory, loadFile, fromZip, fmt } = require('./project.cjs');
async function fixture(t) {
  const data = await fs.mkdtemp(path.join(os.tmpdir(), 'untitled-storage-'));
  t.after(() => fs.rm(data, { recursive: true, force: true }));
  return { data, drafts: new Untitled(data) };
}
test('private session survives restart and never owns an external directory or symlink', async t => {
  const { data, drafts } = await fixture(t);
  const root = await drafts.create();
  assert.equal((await fs.stat(drafts.root)).mode & 0o777, 0o700);
  await drafts.select(root);
  assert.equal(await new Untitled(data).resume(), root);
  const external = path.join(data, 'user-project');
  await fs.mkdir(external);
  await fs.writeFile(path.join(external, 'keep.txt'), 'user data');
  const link = path.join(drafts.root, randomUUID());
  await fs.symlink(external, link);
  assert.equal(await drafts.owns(link), false);
  assert.equal(await drafts.owns(external), false);
  await drafts.select(external);
  assert.equal(await drafts.resume(), undefined);
  assert.equal(await drafts.owns(root), true, 'Switch preserves archived private work');
  assert.equal(await fs.readFile(path.join(external, 'keep.txt'), 'utf8'), 'user data');
});
test('promotion preserves invalid draft plus last valid SB3 and refuses existing user folders', async t => {
  const { data, drafts } = await fixture(t);
  const root = await drafts.create(), dir = new Directory(root);
  const raw = await loadFile(path.join(__dirname, '../../dawn.sb3'));
  const edit = { ...raw, format: fmt, projectId: randomUUID(), version: 7,
    units: [
      { id: randomUUID(), name: null, path: '舞台.snapx', text: '舞台 {}', synced: '舞台 {}' },
      { id: randomUUID(), name: '信舟', path: '角色/信舟.snapx', text: '角色 信舟 {\n当 {', synced: '角色 信舟 {}' },
    ] };
  await dir.open();
  dir.origin = raw;
  await dir.save(edit);
  edit.version++;
  await dir.checkpoint(edit);
  await drafts.select(root);
  const existing = path.join(data, 'existing');
  await fs.mkdir(existing);
  await fs.writeFile(path.join(existing, 'user.txt'), 'unchanged');
  await assert.rejects(drafts.promote(dir, edit, existing), /EEXIST/);
  assert.equal(await fs.readFile(path.join(existing, 'user.txt'), 'utf8'), 'unchanged');
  assert.equal(await drafts.resume(), root);
  const formal = path.join(data, '正式作品');
  assert.deepEqual(await drafts.promote(dir, edit, formal), { root: formal });
  const reopened = await new Directory(formal).open();
  assert.equal(reopened.projectId, edit.projectId);
  assert.equal(reopened.title, '正式作品');
  assert.deepEqual(reopened.units, edit.units);
  assert.deepEqual((await fromZip(Buffer.from(reopened.sb3, 'base64'))).scene,
    (await fromZip(Buffer.from(raw.sb3, 'base64'))).scene);
  assert.equal(await drafts.owns(formal), false);
  assert.ok(await dir.get('.snapx-studio/recovery.sxproj'), 'Private recovery retained after promotion');
});

async function legacy(t) {
  const {data, drafts} = await fixture(t);
  const root = await drafts.create(), dir = new Directory(root);
  await dir.open();
  const raw = await loadFile(path.join(__dirname, '../../dawn.sb3'));
  const snapshot = { ...raw, format: fmt, projectId: randomUUID(), version: 0,
    units: [{ id: randomUUID(), name: null, path: '舞台.snapx', text: '舞台 {}', synced: '舞台 {}' },
      { id: randomUUID(), name: '信舟', path: '角色/信舟/信舟.snapx', text: '角色 信舟 {}', synced: '角色 信舟 {}' }] };
  dir.origin = raw;
  await dir.save(snapshot);
  const draft = structuredClone(snapshot), u = draft.units[1];
  draft.version = 4;
  const {scene, zip} = await fromZip(Buffer.from(draft.sb3, 'base64'));
  scene.targets[1].name = u.name = 'Dango Cat';
  u.id = randomUUID(); u.path = '角色/Dango Cat/Dango Cat.snapx';
  u.text = u.synced = '角色 "Dango Cat" {}';
  zip.file('project.json', JSON.stringify(scene));
  draft.sb3 = await zip.generateAsync({type:'base64'});
  const fresh = new Directory(root);
  await fresh.open(); fresh.origin = draft;
  const {writes,config} = await fresh.layout(draft);
  const asset = config.scene.targets[1].costumes[0].file;
  await fresh.put('.snapx-studio/recovery.sxproj', JSON.stringify(draft));
  await fresh.put(u.path, writes.get(u.path));
  await drafts.select(root);
  return {data, root, drafts, dir:fresh, draft, u, asset, writes};
}
for (const present of [false,true]) test(`legacy private sprite survives two starts and first save; existing costume: ${present}`, async t => {
  const {data,root,drafts,dir,draft,u,asset,writes} = await legacy(t);
  if (present) await dir.put(asset,writes.get(asset));
  for (let n=0;n<2;n++) {
    await new Untitled(data).hydrate(root);
    assert.deepEqual(await dir.get(u.path),writes.get(u.path));
    assert.deepEqual(await dir.get(asset),writes.get(asset));
    assert.equal((await new Directory(root).open()).version,0);
  }
  const current = new Directory(root); await current.open(); current.origin = draft;
  await current.project(draft);
  const formal = path.join(data,'保存'); await drafts.promote(current,draft,formal);
  const reopened = await new Directory(formal).open();
  assert.deepEqual(reopened.units,draft.units);
  assert.deepEqual(await new Directory(formal).get(asset),writes.get(asset));
});
test('different legacy media cannot claim even the matching source or change recovery',async t=>{
  const {root,drafts,dir,draft,asset}=await legacy(t);
  await dir.put(asset,'external');
  await assert.rejects(drafts.hydrate(root),/外部文件/);
  assert.equal(String(await dir.get(asset)),'external');
  assert.equal(await dir.get('.snapx-studio/working.json'),null);
  assert.equal(String(await dir.get('.snapx-studio/recovery.sxproj')),JSON.stringify(draft));
});
test('046,058 private checkpoint survives offline artwork edits and invalid promotion leaves target free', async t=>{
  const {data,drafts}=await fixture(t),root=await drafts.create(),dir=new Directory(root);
  await dir.open();const raw=await loadFile(path.join(__dirname,'../../dawn.sb3'));
  dir.origin=raw;
  const doc={...raw,format:fmt,version:1,projectId:randomUUID(),units:[
    {id:randomUUID(),name:null,path:'舞台.snapx',text:'舞台 {}',synced:'舞台 {}'},
    {id:randomUUID(),name:'信舟',path:'角色/信舟/信舟.snapx',text:'角色 信舟 {}',synced:'角色 信舟 {}'}]};
  await dir.save(structuredClone(doc));doc.version++;doc.units[1].text+=' // 私有';
  await dir.checkpoint(structuredClone(doc));
  const dest=path.join(data,'正式作品'),bad=structuredClone(doc);bad.units.push(bad.units[1]);
  await assert.rejects(drafts.promote(dir,bad,dest),/重复/);
  await assert.rejects(fs.stat(dest),{code:'ENOENT'});
  await drafts.promote(dir,structuredClone(doc),dest);
  assert.equal((await new Directory(dest).open()).units[1].text,doc.units[1].text);
  const f=dir.config.scene.targets[1].costumes[0].file;
  const svg='<svg xmlns="http://www.w3.org/2000/svg" width="8" height="8"><circle r="3"/></svg>';
  await dir.put(f,svg);await drafts.hydrate(root);
  assert.equal(String(await dir.get(f)),svg);
  const resumed=new Directory(root);await resumed.open();
  assert.equal((await require('./images.cjs').scan(resumed)).plans.length,1);
  assert.equal(JSON.parse(await resumed.get('.snapx-studio/recovery.sxproj')).units[1].text,doc.units[1].text);
});

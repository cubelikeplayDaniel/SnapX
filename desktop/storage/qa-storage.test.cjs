const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs/promises');
const path = require('node:path');
const os = require('node:os');
const {randomUUID} = require('node:crypto');
const {Directory, loadFile, fromZip, fmt} = require('./project.cjs');
const working = require('./working.cjs');
const recovery = '.snapx-studio/recovery.sxproj';
const journal = '.snapx-studio/working.json';
const external = Buffer.from('\uFEFF角色 信舟 { // 外部编辑\r\n}\r\n');

async function fixture(t) {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), 'sx-qa-storage-'));
  t.after(() => fs.rm(root, {recursive:true, force:true}));
  const dir = new Directory(root);
  const raw = await loadFile(path.join(__dirname, '../../dawn.sb3'));
  const file = '角色/信舟/信舟.snapx';
  const data = {...raw, format:fmt, version:1, projectId:randomUUID(), units:[
    {id:randomUUID(), name:null, path:'舞台.snapx', text:'舞台 {}', synced:'舞台 {}'},
    {id:randomUUID(), name:'信舟', path:file, text:'角色 信舟 {}', synced:'角色 信舟 {}'},
  ]};
  await dir.prepare(raw);
  await dir.open();
  await dir.save(structuredClone(data));
  const {zip, scene} = await fromZip(Buffer.from(data.sb3,'base64'));
  scene.targets = scene.targets.filter(t => t.isStage);
  zip.file('project.json', JSON.stringify(scene));
  const next = {...data, version:2, units:data.units.slice(0,1), sb3:await zip.generateAsync({type:'base64'})};
  const image = dir.config.scene.targets[1].costumes[0].file;
  return {root, dir, file, image, next};
}
async function retireFolders(root) {
  return (await fs.readdir(path.join(root,'.snapx-studio'))).filter(n => n.startsWith('retire-'));
}

test('P0-01: editor saves after preflight; abort the entire retirement without a stale journal', async t => {
  const {root, dir, file, image, next} = await fixture(t);
  const original = await dir.get(image), put = dir.put.bind(dir);
  dir.put = async (name, value) => {
    await put(name, value);
    if (name === recovery) await put(file, external);
  };
  await assert.rejects(dir.project(next), /磁盘内容已更改.*保留外部文件.*信舟\.snapx/);
  assert.deepEqual(await dir.get(file), external);
  assert.deepEqual(await dir.get(image), original);
  assert.equal(await dir.get(journal), null);
  assert.deepEqual(await retireFolders(root), []);
  assert.equal((await new Directory(root).open()).units[1].text, external.toString().slice(1));
});

test('P0-01: original name reused before restore; preserve both files and report the exact archive', async t => {
  const {root, dir, file} = await fixture(t);
  const get = dir.get.bind(dir);
  let backup;
  dir.get = async name => {
    if (!backup && name.startsWith('.snapx-studio/retire-')) {
      backup = path.join(root, name);
      await dir.put(file, '新建');
    }
    return get(name);
  };
  await assert.rejects(working.apply(dir, new Map([[file,null]]), () => dir.put(file,external)),
    e => !!backup && e.message.includes(backup));
  for (const retry of [() => working.validate(dir), () => dir.discard(), () => new Directory(root).open()]) {
    await assert.rejects(retry(), e => e.message.includes(backup));
    assert.deepEqual(await fs.readFile(backup), external);
    assert.equal(String(await dir.get(file)), '新建');
  }
});

test('P0-01: restart restores an unverified rename and never sweeps unrelated backups', async t => {
  const {root, dir, file, next} = await fixture(t);
  const unrelated = '.snapx-studio/retire-' + randomUUID();
  await dir.put(unrelated + '/precious', external);
  const get = dir.get.bind(dir);
  // Make both verification and immediate unwind unavailable until restart.
  dir.get = async name => {
    if (name.startsWith('.snapx-studio/retire-')) throw Error('interrupted read');
    return get(name);
  };
  await assert.rejects(dir.project(next), /已保留外部文件/);
  assert.equal(await get(file), null);
  const reopened = new Directory(root);
  const state = await reopened.open();
  assert.equal(String(await reopened.get(file)), state.units[1].text);
  assert.deepEqual(await reopened.get(unrelated + '/precious'), external);
  assert.deepEqual(await retireFolders(root), [path.basename(unrelated)]);
  assert.equal(await reopened.get('.snapx-studio/retiring.json'), null);
});

for (const bad of ['{', JSON.stringify({format:fmt, units:[], sb3:'', version:2})]) {
  test('P0-02: isolate ' + (bad === '{' ? 'truncated' : 'structurally invalid') + ' recovery, open saved generation once', async t => {
    const {root, dir, file} = await fixture(t);
    const manifest = await dir.get('project.json'), source = await dir.get(file);
    await dir.put(recovery, bad);
    const opened = new Directory(root), state = await opened.open();
    assert.equal(state.version, 1);
    assert.equal(state.units[1].text, String(source));
    assert.ok(state.corruptRecovery.reason);
    assert.equal(path.dirname(state.corruptRecovery.path), path.join(root,'.snapx-studio'));
    assert.match(path.basename(state.corruptRecovery.path), /^corrupt-.*\.sxproj$/);
    assert.deepEqual(await fs.readFile(state.corruptRecovery.path), Buffer.from(bad));
    assert.equal(await dir.get(recovery), null);
    assert.deepEqual(await dir.get('project.json'), manifest);
    assert.equal((await opened.open()).corruptRecovery, undefined);
  });
}

test('P0-02: corrupt draft with a pending deletion restores every saved file and reports rollback', async t => {
  const {root, dir, file, image, next} = await fixture(t);
  const source = await dir.get(file), costume = await dir.get(image);
  await dir.project(next);
  assert.equal(await dir.get(file), null);
  assert.ok(JSON.parse(await dir.get(journal)).some(e => e.file === file && e.after === null));
  await dir.put(recovery, '{');
  const state = await new Directory(root).open();
  assert.equal(state.corruptRecovery.rolledBack, true);
  assert.equal(await fs.readFile(state.corruptRecovery.path, 'utf8'), '{');
  assert.deepEqual(await dir.get(file), source);
  assert.deepEqual(await dir.get(image), costume);
  assert.equal(await dir.get(journal), null);
  assert.deepEqual(await retireFolders(root), []);
});

test('P0-02: failed rollback preserves the whole journal, external edit and damaged draft', async t => {
  const {root, dir, file, image, next} = await fixture(t);
  await dir.project(next);
  const before = await dir.get(journal);
  await dir.put(recovery, '{');
  await dir.put(image, 'external');
  const error = await new Directory(root).open().catch(e => e);
  const name = (await fs.readdir(path.join(root,'.snapx-studio'))).find(n => n.startsWith('corrupt-'));
  assert.match(error.message, /恢复稿损坏.*无法安全回滚.*外部修改/);
  assert.ok(error.message.includes(path.join(root,'.snapx-studio',name)));
  assert.equal(String(await dir.get('.snapx-studio/'+name)), '{');
  assert.equal(await dir.get(file), null);
  assert.deepEqual(await dir.get(journal), before);
  assert.equal(String(await dir.get(image)), 'external');
});

test('P0-02: an editor recreating a deleted source during rollback wins over the saved bytes', async t => {
  const {root, dir, file, next} = await fixture(t);
  await dir.project(next);
  await dir.put(recovery, '{');
  const opened = new Directory(root), put = opened.put.bind(opened);
  opened.put = async (name, value) => {
    await put(name, value);
    if (name.startsWith('.snapx-studio/working-history/')) await put(file, external);
  };
  await assert.rejects(opened.open(), /无法安全回滚.*corrupt-.*已保留外部文件/);
  assert.deepEqual(await dir.get(file), external);
  assert.ok(await dir.get(journal));
});

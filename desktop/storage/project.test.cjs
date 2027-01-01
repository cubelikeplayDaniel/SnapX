const test = require('node:test');
const assert = require('node:assert/strict');
const { Directory, loadFile, fmt, fromZip } = require('./project.cjs');
const { randomUUID } = require('node:crypto');
const path = require('node:path');
const fs = require('node:fs/promises');
const os = require('node:os');
async function fixture(ctx) {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), 'split-journal-'));
  ctx.after(() => fs.rm(root, { recursive: true, force: true }));
  const dir = new Directory(root);
  const raw = await loadFile(path.join(__dirname, '../../dawn.sb3'));
  const units = [
    { id: randomUUID(), path: '舞台.snapx', name: null, text: '舞台 {}', synced: '舞台 {}' },
    {
      id: randomUUID(),
      path: '角色/信舟/信舟.snapx',
      name: '信舟',
      text: '角色 信舟 {}',
      synced: '角色 信舟 {}',
    },
  ];
  const snapshot = { ...raw, format: fmt, units, projectId: randomUUID(), version: 1 };
  await dir.prepare(raw);
  await dir.open();
  await dir.save(structuredClone(snapshot));
  return { root, dir, snapshot };
}
test('interrupted multi-file save completes without losing the previous generation', async (ctx) => {
  const { dir, root, snapshot } = await fixture(ctx);
  const before = structuredClone(snapshot);
  snapshot.version++;
  snapshot.units[0].text += '\n当 {';
  snapshot.units[1].text += '\n// edit';
  const write = dir.put.bind(dir);
  dir.put = async (file, value) => {
    if (file === snapshot.units[1].path) throw Error('disk interrupted');
    return write(file, value);
  };
  await assert.rejects(dir.save(snapshot), /disk interrupted/);
  const restored = await new Directory(root).open();
  assert.equal(restored.version, 2);
  assert.deepEqual(restored.units, snapshot.units);
  assert.deepEqual(JSON.parse(await dir.get('.snapx-studio/previous.sxproj')).units, before.units);
  assert.deepEqual(
    (await fromZip(Buffer.from(restored.sb3, 'base64'))).scene,
    (await fromZip(Buffer.from(before.sb3, 'base64'))).scene,
  );
});
test('refuse stale disk and duplicate targets before overwriting', async (ctx) => {
  const { dir, snapshot } = await fixture(ctx);
  const other = structuredClone(snapshot);
  other.units[1].id = other.units[0].id;
  await assert.rejects(dir.save(other), /重复/);
  await dir.put('舞台.snapx', 'external');
  await assert.rejects(dir.save(snapshot), /磁盘/);
  assert.equal((await dir.get('舞台.snapx')).toString(), 'external');
});

// A large memory image is not editor text. Check the actual journal/write/reopen
// path with a deliberate interruption after staging the new manifest.
test('large native lists survive a rename, new asset, interrupted save and restart', async (ctx) => {
  const { dir, root, snapshot } = await fixture(ctx);
  const { scene, zip } = await fromZip(Buffer.from(snapshot.sb3, 'base64'));
  const values = Array(165000).fill('a large memory image as an immutable list of string values');
  values.splice(0, 5, '', 0, '0', '   ', false);
  scene.targets[0].lists.test = ['RAM', values];
  zip.file('project.json', JSON.stringify(scene));
  const base = { ...snapshot, sb3: await zip.generateAsync({ type: 'base64', compression: 'DEFLATE' }) };
  dir.origin = base;
  scene.targets[0].lists.test[1] = null;
  const before = structuredClone(scene),
    after = structuredClone(scene);
  after.targets[0].lists.test[0] = 'memory';
  const bytes = Buffer.from('<svg xmlns="http://www.w3.org/2000/svg" width="5" height="5"></svg>');
  const id = require('node:crypto').createHash('md5').update(bytes).digest('hex');
  after.targets[1].costumes.push({
    ...after.targets[1].costumes[0],
    assetId: id,
    md5ext: id + '.svg',
    dataFormat: 'svg',
    name: '新增',
  });
  const edit = {
    ...structuredClone(snapshot),
    version: 2,
    assets: [[id + '.svg', new Uint8Array(bytes)]],
    delta: {
      before,
      after,
      links: [
        { before: 0, name: null, external: ['test'] },
        { before: 1, name: snapshot.units[1].name },
      ],
    },
  };
  delete edit.sb3;
  const write = dir.put.bind(dir);
  dir.put = async (f, v) => {
    if (f === 'project.json') throw Error('power loss');
    await write(f, v);
  };
  await assert.rejects(dir.save(edit), /power loss/);
  assert.ok((await dir.get('.snapx-studio/transaction.json')).length < 1024 * 1024);
  await assert.rejects(dir.save(structuredClone(snapshot)), /上次保存中断/);
  const reloaded = await new Directory(root).open();
  const restored = await fromZip(Buffer.from(reloaded.sb3, 'base64'));
  assert.deepEqual(restored.scene.targets[0].lists.test, ['memory', values]);
  assert.deepEqual(await restored.zip.file(id + '.svg').async('nodebuffer'), bytes);
  assert.equal(await dir.get('.snapx-studio/manifest.next'), null);
});

test('a saved and reopened archive preserves astral characters across zip chunk boundaries', async (ctx) => {
  const { dir, root, snapshot } = await fixture(ctx);
  const { scene, zip } = await fromZip(Buffer.from(snapshot.sb3, 'base64'));
  scene.targets[0].lists.chars = ['glyphs', ['']];
  const offset = JSON.stringify(scene).indexOf('["glyphs",["') + '["glyphs",["'.length;
  const expected = 'x'.repeat(16383 - (offset % 16384)) + '𐒴𐒵𠒴𠒵'.repeat(16384);
  scene.targets[0].lists.chars[1][0] = expected;
  zip.file('project.json', Buffer.from(JSON.stringify(scene)));
  await dir.save({ ...snapshot, version: 2, sb3: await zip.generateAsync({ type: 'base64' }) });
  const opened = await new Directory(root).open();
  const actual = await fromZip(Buffer.from(opened.sb3, 'base64'));
  assert.equal(actual.scene.targets[0].lists.chars[1][0] === expected, true);
});

test('saving preserves live block order without discarding native block fields', async (ctx) => {
  const { snapshot } = await fixture(ctx);
  const { scene, zip } = await fromZip(Buffer.from(snapshot.sb3, 'base64'));
  const block = (opcode) => ({ opcode, topLevel: true, parent: null, next: null, fields: {}, inputs: {} });
  scene.targets[1].blocks = {
    a: { ...block('event_whenflagclicked'), nativeOnly: 42 },
    b: block('event_whenthisspriteclicked'),
  };
  zip.file('project.json', JSON.stringify(scene));
  const base = { ...snapshot, sb3: await zip.generateAsync({ type: 'base64' }) };
  const before = structuredClone(scene);
  delete before.targets[1].blocks.a.nativeOnly;
  const after = structuredClone(before);
  const { a, b } = after.targets[1].blocks;
  after.targets[1].blocks = { b, c: block('control_start_as_clone'), a };
  const links = scene.targets.map((t, before) => ({ name: t.isStage ? null : t.name, before }));
  const edit = { ...snapshot, delta: { before, after, links } };
  delete edit.sb3;
  const out = await require('./project.cjs').materialize(base, edit);
  const saved = (await fromZip(Buffer.from(out.sb3, 'base64'))).scene.targets[1].blocks;
  assert.deepEqual(Object.keys(saved), ['b', 'c', 'a']);
  assert.equal(saved.a.nativeOnly, 42);
  // Key order alone is observable on reopen, even though deep equality
  // treats these two block maps as equal.
  after.targets[1].blocks = { b, a };
  const reordered = { ...snapshot, delta: { before, after, links } };
  delete reordered.sb3;
  const onlyOrder = await require('./project.cjs').materialize(base, reordered);
  const reloaded = (await fromZip(Buffer.from(onlyOrder.sb3, 'base64'))).scene.targets[1].blocks;
  assert.deepEqual(Object.keys(reloaded), ['b', 'a']);
  assert.equal(reloaded.a.nativeOnly, 42);
});

test('monitor patches preserve native IDs, include explicit toggles, and skip generated hidden checkboxes', async (ctx) => {
  const { snapshot } = await fixture(ctx);
  const { scene, zip } = await fromZip(Buffer.from(snapshot.sb3, 'base64'));
  const sprite = scene.targets[1];
  sprite.lists.memory = ['RAM', []];
  scene.monitors = [
    {
      id: 'native_costumenumbername_name',
      opcode: 'looks_costumenumbername',
      params: { NUMBER_NAME: 'name' },
      spriteName: sprite.name,
      visible: false,
      raw: 42,
    },
  ];
  zip.file('project.json', Buffer.from(JSON.stringify(scene)));
  const base = { ...snapshot, sb3: await zip.generateAsync({ type: 'base64' }) };
  const before = structuredClone(scene);
  before.monitors[0].id = 'session_costumenumbername_name';
  delete before.monitors[0].raw;
  const after = structuredClone(before);
  after.monitors[0].visible = true;
  after.monitors.push({
    id: 'memory',
    opcode: 'data_listcontents',
    params: { LIST: 'RAM' },
    spriteName: sprite.name,
    visible: false,
  });
  const links = scene.targets.map((t, before) => ({ name: t.isStage ? null : t.name, before }));
  const save = async () => {
    const edit = { ...snapshot, delta: { before, after, links } };
    delete edit.sb3;
    const out = await require('./project.cjs').materialize(base, edit);
    return (await fromZip(Buffer.from(out.sb3, 'base64'))).scene.monitors;
  };
  assert.deepEqual(await save(), [{ ...scene.monitors[0], visible: true }]);
  after.monitors[1].visible = true;
  assert.deepEqual(await save(), [{ ...scene.monitors[0], visible: true }, after.monitors[1]]);
});

test('renaming a sprite updates hidden and omitted monitor owners without changing IDs or unrelated text', async (ctx) => {
  const { snapshot } = await fixture(ctx);
  const { scene, zip } = await fromZip(Buffer.from(snapshot.sb3, 'base64'));
  const sprite = scene.targets[1];
  const name = sprite.name;
  sprite.lists.local = [name, []];
  scene.monitors = [
    { id: 'local', opcode: 'data_listcontents', spriteName: name, params: { LIST: name }, visible: false },
    { id: 'unloaded', opcode: 'looks_size', spriteName: name, params: {}, visible: false },
    { id: 'global', opcode: 'data_variable', spriteName: null, params: { VARIABLE: name }, visible: true },
  ];
  zip.file('project.json', Buffer.from(JSON.stringify(scene)));
  const base = { ...snapshot, sb3: await zip.generateAsync({ type: 'base64' }) };
  const before = structuredClone(scene);
  before.monitors.splice(1, 1);
  const after = structuredClone(before);
  after.targets[1].name = '晨舟';
  const links = scene.targets.map((t, before) => ({ name: t.isStage ? null : t.name, before }));
  const units = snapshot.units.map((u) =>
    u.name === name ? { ...u, name: '晨舟', text: '角色 晨舟 {}', synced: '角色 晨舟 {}' } : u,
  );
  for (const visible of [false, true]) {
    after.monitors[0].visible = visible;
    const edit = { ...snapshot, units, delta: { before, after, links } };
    delete edit.sb3;
    const out = await require('./project.cjs').materialize(base, edit);
    const result = (await fromZip(Buffer.from(out.sb3, 'base64'))).scene;
    assert.deepEqual(result.monitors, [
      { ...scene.monitors[0], spriteName: '晨舟', visible },
      { ...scene.monitors[1], spriteName: '晨舟' },
      scene.monitors[2],
    ]);
  }
});

test('a second save without edits must not replace the previous revision', async (ctx) => {
  const { dir, root, snapshot } = await fixture(ctx);
  snapshot.version++;
  snapshot.units[0].text += '\n// 沿岸';
  await dir.save(snapshot);
  const prior = await dir.get('.snapx-studio/previous.sxproj');
  assert.equal(JSON.parse(prior).version, 1);
  await dir.save(snapshot);
  assert.deepEqual(await dir.get('.snapx-studio/previous.sxproj'), prior);
  const reopened = new Directory(root);
  const persisted = await reopened.open();
  await reopened.save(persisted);
  assert.deepEqual(await reopened.get('.snapx-studio/previous.sxproj'), prior);
});

test('native picker accepts the split directory and its manifest, never arbitrary adjacent JSON', async (ctx) => {
  const { root } = await fixture(ctx);
  const manifest = path.join(root, 'project.json');
  assert.equal(await Directory.selectedRoot(root), root);
  assert.equal(await Directory.selectedRoot(manifest), root);
  const other = path.join(root, 'other.json');
  await fs.copyFile(manifest, other);
  await assert.rejects(Directory.selectedRoot(other), /请选择分体工程/);
  await fs.writeFile(manifest, '{bad');
  await assert.rejects(Directory.selectedRoot(manifest), /有效的 JSON/);
  await fs.writeFile(manifest, '{"targets":[]}');
  await assert.rejects(Directory.selectedRoot(root), /请选择分体工程/);
  assert.equal(await fs.readFile(manifest, 'utf8'), '{"targets":[]}');
});

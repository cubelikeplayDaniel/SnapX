const { test } = require('node:test');
const assert = require('node:assert/strict');
const { scan, repair } = require('./procedures.cjs');
const { fromZip } = require('./project.cjs');
const { readFile } = require('node:fs/promises');
const { join } = require('node:path');
const fixture = () => {
  const args = (n) => Array.from({ length: n }, (_, i) => 'arg_' + i);
  const proto = (n) => ({
    opcode: 'procedures_prototype',
    mutation: {
      proccode: '△Fill' + ' %s'.repeat(n),
      argumentids: JSON.stringify(args(n)),
      warp: n === 8 ? 'true' : 'false',
    },
  });
  return {
    short: proto(2),
    long: proto(8),
    call: {
      opcode: 'procedures_call',
      mutation: { ...proto(2).mutation, tagName: 'mutation' },
      inputs: Object.fromEntries(args(8).map((k, i) => [k, [1, [4, i === 2 ? '' : String(i)]]])),
    },
  };
};
test('one unambiguous legacy overload repairs just its binding, retains every input and asset', async () => {
  const { zip, scene } = await fromZip(await readFile(join(__dirname, '../example-game/starter.sb3')));
  const target = scene.targets[1];
  target.blocks = fixture();
  zip.file('project.json', Buffer.from(JSON.stringify(scene)));
  const original = await zip.generateAsync({ type: 'nodebuffer' });
  const { changes, buffer } = await repair(original);
  assert.equal(changes.length, 1);
  const restored = await fromZip(buffer);
  assert.equal(changes[0].id, 'call');
  Object.assign(target.blocks.call.mutation, target.blocks.long.mutation);
  assert.deepEqual(restored.scene, scene);
  for (const name of Object.keys(zip.files)) {
    if (name === 'project.json' || zip.files[name].dir) continue;
    assert.deepEqual(
      await restored.zip.file(name).async('nodebuffer'),
      await zip.file(name).async('nodebuffer'),
    );
  }
  assert.deepEqual((await repair(buffer)).changes, []);
  assert.equal((await repair(buffer)).buffer, buffer);
  assert.deepEqual((await fromZip(original)).scene.targets[1].blocks, fixture());
});
test('never infer an overload from a different sprite, ambiguous signature or unrelated IDs', () => {
  for (const change of [
    (b) => {
      delete b.long;
    },
    (b) => {
      delete b.short;
    },
    (b) => {
      b.duplicate = structuredClone(b.long);
    },
    (b) => {
      b.long.mutation.proccode = 'Other' + ' %s'.repeat(8);
    },
    (b) => {
      b.long.mutation.proccode = '△Fill %b' + ' %s'.repeat(7);
    },
    (b) => {
      b.short.mutation.argumentids = '["x","y"]';
    },
    (b) => {
      b.call.mutation.argumentids = 'broken';
    },
    (b) => {
      delete b.call.inputs.arg_3;
    },
    (b) => {
      b.call.mutation = { ...b.long.mutation };
    },
    (b) => {
      b.long.mutation.argumentids = '[]';
    },
    (b) => {
      b.call.opcode = 'ext_call';
    },
    (b) => {
      b.call.mutation.proccode = b.short.mutation.proccode = '△Fill %s';
    },
  ]) {
    const blocks = fixture();
    change(blocks);
    const scene = {
      targets: [
        { name: 'Pen', blocks },
        { name: 'Other', blocks: { p: fixture().long } },
      ],
    };
    const before = structuredClone(scene);
    assert.deepEqual(scan(scene), [], String(change));
    assert.deepEqual(scene, before);
  }
});

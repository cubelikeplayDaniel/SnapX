import assert from 'node:assert/strict';
import { mkdtemp, writeFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import VM from '../../SnapX/scratch-gui/node_modules/scratch-vm/src/index.js';
import stage from './stage-language.cjs';
const temp = await mkdtemp(join(tmpdir(), 'sx-language-'));
await writeFile(join(temp, 'package.json'), '{"type":"module"}');
try {
  await stage(temp);
  const { SnapXAstBridge: B } = await import(join(temp, 'extension/language/snapx-ast-bridge.js'));
  const { SnapXDiagnostics: D } = await import(join(temp, 'extension/language/snapx-diagnostics.js'));
  const { nativeCalls } = await import(join(temp, 'extension/language/native-blocks.js'));
  const cases = [];
  const example =
    '舞台 {\n}\n角色 岸 {\n    当 绿旗被点击 {\n        等待(2 + 3)\n        如果 (1 < 2) {\n            移动(14)\n        } 否则 {\n            移动(7)\n        }\n        移动(33)\n    }\n}';
  const test = async (name, fn) => {
    const vm = new VM();
    try {
      await B.applyDslToProject(vm, example);
      const role = () => vm.runtime.targets.find((t) => !t.isStage);
      const bag = () => role().blocks._blocks;
      const get = (op) => Object.values(bag()).find((x) => x.opcode === op);
      const update = async (transform = (s) => s.replace('移动(33)', '移动(42)')) => {
        const previous = B.projectToDsl(vm);
        const next = transform(previous);
        assert.notEqual(next, previous);
        const errs = D.analyze(next, vm).diagnostics.filter((d) => d.severity === 'error');
        assert.deepEqual(errs, []);
        await B.applyDslToProject(vm, next, { previous });
        const seen = new Set();
        function visit(id, parent) {
          if (!id) return;
          const b = bag()[id];
          assert.ok(b, 'missing ' + id);
          assert.equal(b.parent, parent);
          assert.ok(!seen.has(id), 'shared block ' + id);
          seen.add(id);
          for (const slot of Object.values(b.inputs)) {
            visit(slot.block, id);
            if (slot.shadow !== slot.block) visit(slot.shadow, id);
          }
          visit(b.next, id);
        }
        for (const id of role().blocks.getScripts()) visit(id, null);
        assert.equal(seen.size, Object.keys(bag()).length);
        return B.projectToDsl(vm);
      };
      await fn({ vm, bag, get, update, role });
      console.log('PASS', name);
      cases.push(name);
    } catch (e) {
      console.error('FAIL', name, e.stack.slice(0, 530));
      process.exitCode = 1;
    } finally {
      vm.quit();
    }
  };
  await test('same name, 2 and 8 parameters: compile, export, import and edit', async ({ vm }) => {
    const check = (vm) => {
      const role = vm.runtime.targets.find((t) => !t.isStage);
      const all = Object.values(role.blocks._blocks);
      const calls = all.filter((b) => b.opcode === 'procedures_call');
      assert.equal(calls.length, 2);
      assert.deepEqual(calls.map((c) => Object.keys(c.inputs).length).sort(), [2, 8]);
      for (const c of calls) {
        const def = all.find(
          (d) => d.opcode === 'procedures_prototype' && d.mutation.proccode === c.mutation.proccode,
        );
        assert.ok(def, 'unknown procedure ' + c.mutation.proccode);
        assert.deepEqual(JSON.parse(c.mutation.argumentids), JSON.parse(def.mutation.argumentids));
        assert.deepEqual(Object.keys(c.inputs), JSON.parse(c.mutation.argumentids));
        assert.equal(c.mutation.proccode.match(/%[snb]/g).length, Object.keys(c.inputs).length);
      }
    };
    const code = [
      '舞台 {',
      '}',
      '角色 岸 {',
      '    当 绿旗被点击 {',
      '        调用 △Fill(1, 2)',
      '        调用 △Fill(1, 2, 3, 4, 5, 6, 7, 8)',
      '    }',
      '    定义 △Fill(a, b) {',
      '        移动(1)',
      '    }',
      '    定义 △Fill(a, b, c, d, e, f, g, h) {',
      '        移动(2)',
      '    }',
      '}',
    ].join('\n');
    await B.applyDslToProject(vm, code, { previous: B.projectToDsl(vm) });
    check(vm);
    const loaded = new VM();
    try {
      await loaded.loadProject(vm.toJSON());
      check(loaded);
      const previous = B.projectToDsl(loaded);
      assert.match(previous, /7, 8/);
      const next = previous.replace('7, 8', '7, 19');
      const errors = D.analyze(next, loaded).diagnostics.filter((d) => d.severity === 'error');
      assert.deepEqual(errors, []);
      await B.applyDslToProject(loaded, next, { previous });
      check(loaded);
      assert.match(B.projectToDsl(loaded), /7, 19/);
    } finally {
      loaded.quit();
    }
  });
  await test('boolean, command, nested reporter and mutation', async ({ vm, get, update, bag }) => {
    get('operator_lt').opcode = 'operator_newLogic';
    const w = get('control_wait');
    w.opcode = 'control_timed';
    w.mutation = { tagName: 'mutation', children: [], flavour: 'v2' };
    w.fields = { MODE: { name: 'MODE', value: 'a,b' } };
    get('operator_add').opcode = 'operator_plusNew';
    const src = B.projectToDsl(vm);
    assert.match(src, /扩展\.operator_newLogic/);
    assert.match(src, /扩展\.control_timed\(扩展\.operator_plusNew/);
    const text = await update();
    assert.match(text, /扩展\.operator_newLogic/);
    assert.equal(get('control_timed').mutation.flavour, 'v2');
    assert.equal(get('control_timed').fields.MODE.value, 'a,b');
    assert.equal(bag()[get('control_timed').inputs.DURATION.block].opcode, 'operator_plusNew');
    assert.equal(bag()[get('control_if_else').inputs.CONDITION.block].opcode, 'operator_newLogic');
  });
  await test('both branches + unusual opcode', async ({ vm, get, update, bag }) => {
    get('control_if_else').opcode = 'xyz_条件-test';
    const text = await update((s) => s.replace('移动(14)', '移动(8)'));
    assert.match(text, /移动\(8\)/);
    const b = get('xyz_条件-test');
    for (const k of ['SUBSTACK', 'SUBSTACK2'])
      assert.equal(bag()[b.inputs[k].block].opcode, 'motion_movesteps');
  });
  await test('text 0, number 0, blank number, empty text, empty slot', async ({ get, bag, update, vm }) => {
    const op = get('operator_add');
    op.opcode = 'operator_future';
    const a = bag()[op.inputs.NUM1.block];
    a.fields.NUM.value = '';
    bag()[op.inputs.NUM2.block].fields.NUM.value = '0';
    B.addTextInput(
      vm.runtime.targets.find((t) => !t.isStage),
      op,
      'EMPTY',
      '',
    );
    B.addTextInput(
      vm.runtime.targets.find((t) => !t.isStage),
      op,
      'ZERO',
      '0',
    );
    op.inputs.SLOT = { name: 'SLOT', block: null, shadow: null };
    const source = await update();
    assert.match(source, /数字\(""\)/);
    assert.match(source, /空槽\(\)/);
    assert.match(source, /"0"/);
    assert.equal(bag()[get('operator_future').inputs.EMPTY.block].fields.TEXT.value, '');
    assert.equal(bag()[get('operator_future').inputs.ZERO.block].fields.TEXT.value, '0');
  });
  await test('new from text, nested call and invalid edits', async ({ vm, get, update, bag }) => {
    const code = await update((s) =>
      s.replace('移动(33)', '扩展.music_setTempo(105)\n        移动(扩展.music_getTempo() + 7)'),
    );
    assert.match(code, /music_getTempo/);
    assert.ok(get('music_setTempo'));
    const before = vm.toJSON();
    for (const typo of [
      '扩展.music_bad()',
      '扩展.music_setTempo(1,2)',
      '扩展.music_setTempo(1,)',
      '扩展.music_setTempo(1',
    ]) {
      await assert.rejects(
        B.applyDslToProject(vm, code.replace('扩展.music_setTempo(105)', typo), { previous: code }),
      );
      assert.equal(vm.toJSON(), before);
    }
    const calls = nativeCalls(
      '// 扩展.music_x()\n/* 扩展.a()\n扩展.b() */\n说出("扩展.a()")\n[扩展.c()]\n扩展.out(扩展.in(1), "a,b")',
    );
    assert.deepEqual(
      calls.map((x) => x.op),
      ['out', 'in'],
    );
  });
  await test('two identical reporters with different hidden inputs', async ({
    vm,
    get,
    bag,
    update,
    role,
  }) => {
    await vm.extensionManager.loadExtensionURL('music');
    const moves = Object.values(bag()).filter((b) => b.opcode === 'motion_movesteps');
    for (const [i, b] of moves.entries()) {
      const key = 'rep' + i;
      role().blocks.createBlock({
        id: key,
        opcode: 'music_getTempo',
        inputs: {},
        fields: {},
        next: null,
        parent: b.id,
        shadow: false,
        topLevel: false,
      });
      b.inputs.STEPS.block = key;
    }
    const state = () =>
      Object.values(bag())
        .filter((b) => b.opcode === 'motion_movesteps')
        .map((b) => bag()[b.inputs.STEPS.shadow].fields.NUM.value);
    const orig = state();
    await update((s) => s.replace('等待((2 + 3))', '等待(5)'));
    assert.deepEqual(state(), orig);
  });
  await test('a failed special-slot write keeps the live block graph', async ({ vm, get, role }) => {
    const old = B.projectToDsl(vm);
    const before = vm.toJSON();
    const invalid = old.replace(
      '等待((2 + 3))',
      '扩展.music_setTempo(100) {\n            移动(1)\n        }',
    );
    assert.notEqual(old, invalid);
    await assert.rejects(B.applyDslToProject(vm, invalid, { previous: old }), /分支/);
    assert.equal(vm.toJSON(), before);
  });
  await test('missing native procedure survives same-stack edits without masking a new typo', async ({ vm, get }) => {
    const call = get('control_wait');
    call.opcode = 'procedures_call';
    call.mutation = {tagName:'mutation',children:[],proccode:'// %s',argumentids:'["DURATION"]',warp:'false'};
    const previous = B.projectToDsl(vm);
    const report = D.analyze(previous, vm);
    assert.ok(report.diagnostics.some(d => d.code === 'W_NATIVE_BLOCK' && d.message.includes('// %s')));
    assert.equal(report.error_count, 0);
    const next = previous.replace('移动(33)', '移动(34)');
    assert.notEqual(previous, next);
    await B.applyDslToProject(vm, next, { previous });
    assert.deepEqual(get('procedures_call').mutation, call.mutation);
    assert.ok(B.projectToDsl(vm).includes('移动(34)'));
    const typo = next.replace('移动(34)', '调用 未定义过程(34)');
    assert.ok(D.analyze(typo, vm).diagnostics.some(d => d.code === 'E018_UNDEFINED_PROCEDURE' && d.severity === 'error'));
  });
  await test('editing a live prototype invalidates lookup and warp inheritance immediately', async ({vm, get, bag}) => {
    const call = get('control_wait');
    call.opcode = 'procedures_call';
    call.mutation = {proccode:'测试 %s', argumentids:'["DURATION"]', warp:'true'};
    const blocks = bag();
    const render = () => B.projectToDsl(vm);
    assert.match(render(), /snapx_missing_proc_/);
    blocks.sxRoot = {id:'sxRoot',opcode:'procedures_definition',topLevel:true};
    blocks.sxProto = {id:'sxProto',opcode:'procedures_prototype',parent:'sxRoot',mutation:{proccode:'测试 %s',warp:'true'}};
    assert.doesNotMatch(render(), /snapx_missing_proc_|\[warp:/);
    blocks.sxProto.mutation.warp = 'false';
    assert.match(render(), /\[warp: "true"\]/);
    blocks.sxProto.mutation.proccode = '改名 %s';
    assert.match(render(), /snapx_missing_proc_/);
    blocks.sxProto.mutation.proccode = '测试 %s';
    assert.match(render(), /调用 测试/);
    delete blocks.sxProto;
    assert.match(render(), /snapx_missing_proc_/);
  });
  const slash = ['舞台 {','}', '角色 岸 {', '    定义 ///(c) {', '    }', '    定义 后续() {', '        调用 ///("x") // 注释 {', '    }', '}'].join('\n');
  assert.ok(!D.analyze(slash).diagnostics.some(x => x.code === 'E_NESTED_SCRIPT'));
  assert.ok(D.analyze(example.replace('如果 (1 < 2)', '重复 (2)')).diagnostics.some(x => x.code === 'E_ELSE'));
  console.log('PASS count', cases.length);
} finally {
  await rm(temp, { recursive: true, force: true });
}

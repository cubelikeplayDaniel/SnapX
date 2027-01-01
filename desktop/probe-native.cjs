const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { fromZip } = require('./storage/project.cjs');
module.exports = async ({ js, data, capture, pause, wait, act, role }) => {
  const reopen = process.argv.includes('--resume');
  const legacy = process.argv.includes('--legacy-native');
  const get = () => js('P.read(roleId)');
  await js('P.open(roleId).then(()=>true)');
  await wait('!!modelFor(roleId)');
  const source = (await get()).text;
  console.log('AUTO source', source);
  assert.match(source, /扩展\.music_setTempo\(/);
  assert.match(source, /移动\(扩展\.music_getTempo\(\)\)/);
  const check = async () => {
    await js('sxStudio.run("snapx.check")');
    await wait('sxTest.problems.findMarkers({owner:"snapx"}).length >= 2');
    const markers = await js('sxTest.problems.findMarkers({owner:"snapx"}).map(m=>m.data)');
    console.log('AUTO problems', JSON.stringify(markers).slice(0, 900));
    const text = (await get()).text;
    assert.equal(markers.length, 2);
    const tokens = markers.map((m) => {
      assert.equal(m.severity, 2);
      assert.match(m.message, /自动命名/);
      const { start: s, end: e } = m.range;
      assert.equal(s.line, e.line);
      return text.split('\n')[s.line].slice(s.character, e.character);
    });
    assert.deepEqual(tokens.sort(), ['扩展.music_getTempo', '扩展.music_setTempo']);
    await wait(
      'Array.from(document.querySelectorAll(".monaco-editor .squiggly-warning")).filter(x=>x.getBoundingClientRect().width>0).length >= 2',
    );
    const style = await js(
      '(()=>{const a=document.querySelector(".monaco-editor .squiggly-warning");const css=getComputedStyle(a);return [css.backgroundImage,css.borderBottomColor,css.getPropertyValue("--vscode-editorWarning-foreground")]})()',
    );
    console.log('AUTO underline', JSON.stringify(style).slice(0, 450));
    fs.writeFileSync(path.join(data, 'warnings.json'), JSON.stringify({ markers, tokens, style }, null, 2));
  };
  if (!reopen) {
    await check();
    await act(async () => {
      const m = modelFor(roleId);
      m.setValue(m.getValue().replace('music_setTempo(120)', 'music_setTempo(120, 1)'));
      await P.flush();
    });
    await wait(
      'sxTest.problems.findMarkers({owner:"snapx"}).some(m=>m.data.severity===1 && m.data.message.includes("参数"))',
    );
    assert.equal((await get()).synced, source);
    assert.ok(
      await js('Object.values(vm.editingTarget.blocks._blocks).some(b=>b.opcode==="music_getTempo")'),
    );
    await act(async () => {
      const m = modelFor(roleId);
      m.setValue(
        P.read(roleId)
          .synced.replace('music_setTempo(120)', 'music_setTempo(96)')
          .replace('移动(11)', '移动(18)'),
      );
      await P.flush();
      return sxStudio.save();
    });
    assert.match((await get()).synced, /music_setTempo\(96\)/);
    assert.match((await get()).synced, /移动\(18\)/);
  }
  await check();
  if (legacy) {
    await js('sxStudio.save()');
    const saved = fs.readFileSync(path.join(data, 'project', role.path), 'utf8');
    assert.match(saved, /扩展\.music_getTempo/);
    assert.ok(!saved.includes('未知 {'));
  }
  await js('sxStudio.run("snapx.green")');
  await wait('vm.editingTarget.x === 114');
  assert.equal(await js('vm.editingTarget.y'), 0);
  console.log('AUTO green flag: x=114');
  await js('sxStudio.run("snapx.stop")');
  await capture(legacy ? 'native-legacy' : reopen ? 'native-reopened' : 'native-edited');
  await js('sxStudio.run("snapx.export")');
  const doc = await fromZip(fs.readFileSync(path.join(data, 'delivered.sb3')));
  const blocks = doc.scene.targets.find((t) => !t.isStage).blocks;
  const first = Object.values(blocks).find((b) => b.opcode === 'event_whenflagclicked');
  const set = blocks[first.next],
    move = blocks[set.next],
    last = blocks[move.next];
  assert.equal(set.opcode, 'music_setTempo');
  assert.equal(Number(set.inputs.TEMPO[1][1]), 96);
  assert.equal(blocks[move.inputs.STEPS[1]].opcode, 'music_getTempo');
  assert.deepEqual(move.inputs.STEPS[2], [4, '8']);
  assert.equal(Number(last.inputs.STEPS[1][1]), 18);
  assert.equal(last.next, null);
  fs.writeFileSync(
    path.join(data, 'verified-' + (legacy ? 'legacy' : reopen ? 'reopen' : 'edit') + '.json'),
    JSON.stringify(
      { x: 114, tempo: 96, other: 18, shadow: move.inputs.STEPS[2], text: (await get()).text },
      null,
      2,
    ),
  );
};

// Compare two packaged workbenches using disposable native SB3s and hidden profiles.
const fs = require('node:fs'),
  path = require('node:path'),
  os = require('node:os');
const assert = require('node:assert/strict');
async function probe(win, js, data) {
  const events = [],
    cases = [];
  for (const e of ['show', 'focus']) win.on(e, () => events.push(e));
  const wait = async (e) => {
    for (let i = 0; i < 300; i++) {
      if (await js(e)) return;
      await new Promise((r) => setTimeout(r, 100));
    }
    throw Error('timeout ' + e);
  };
  const check = (name, value, expected) => {
    cases.push({ name, value, expected, pass: JSON.stringify(value) === JSON.stringify(expected) });
    fs.writeFileSync(path.join(data, 'results.json'), JSON.stringify({ events, cases }, null, 2));
  };
  await wait('!!window.snapxProject && !!window.sxTest');
  await js(
    `window.P=snapxProject; window.id=P.list().units.find(u=>u.name==='函数验收').id; window.T=vm.runtime.targets.find(t=>!t.isStage); window.src=()=>P.read(id).text; window.propose=text=>P.propose({...P.read(id),text}).token; window.edit=async text=>{const m=P.models().find(m=>m.getValue()===src());m.pushEditOperations([],[{range:m.getFullModelRange(),text}],()=>null);await P.flush();return P.check()}; window.attempt=async f=>{try{await f();return 'ok'}catch(e){return e.message}}; P.open(id).then(()=>true)`,
  );
  const run = (code) => js('(async()=>{' + code + '})()');
  const exportRole = async () => {
    await js('sxStudio.run("snapx.export").then(()=>true)');
    const { scene } = await require('./storage/project.cjs').fromZip(
      fs.readFileSync(path.join(data, 'delivered.sb3')),
    );
    return scene.targets.find((t) => !t.isStage);
  };
  if (process.argv.includes('--again')) {
    check('reopened', await js('[T.x,T.y,T.rotationStyle,T.draggable,src().includes("移动(35)")]'), [
      17,
      0,
      'all around',
      false,
      true,
    ]);
    await js('sxStudio.run("snapx.green").then(()=>true)');
    await wait('T.x===55');
    check('replay', await js('T.x'), 55);
  } else {
    const source = [
      '角色 函数验收 {',
      '    变量: "计数" = 1',
      '    列表: "队列" = [1,2]',
      '    当 绿旗被点击 {',
      '        设置x(20)',
      '        设置y(80)',
      '        移动(30)',
      '        设置旋转方式("left-right")',
      '        设置拖动模式("draggable")',
      '        计数 = 88',
      '    }',
      '}',
    ].join('\n');
    await js('window.base=' + JSON.stringify(source));
    const issues = await js('edit(base)');
    assert.deepEqual(issues, []);
    check('blocks', await js('Object.values(T.blocks._blocks).some(b=>b.opcode==="motion_movesteps")'), true);
    await js('sxStudio.run("snapx.blocks").then(()=>true)');
    await js('sxStudio.run("snapx.green").then(()=>true)');
    await wait('T.x===50');
    await js('sxStudio.run("snapx.stop").then(()=>P.flush()).then(()=>true)');
    check('live', await js('[T.x,T.y,T.rotationStyle,T.draggable]'), [50, 80, 'left-right', true]);
    const a = await exportRole();
    check(
      'runtime defaults',
      [a.x, a.y, a.rotationStyle, a.draggable, Object.values(a.variables)[0][1]],
      [0, 0, 'all around', false, 1],
    );

    await js('sxStudio.run("snapx.stage").then(()=>true)');
    await js('P.open(id).then(()=>true)');
    check('role selection', await js('vm.editingTarget.id===T.id'), true);
    check(
      'empty proposal rejected',
      await run(
        'const v=P.list().version;const msg=await attempt(()=>P.apply(propose(src())));return [msg!=="ok",P.list().version===v]',
      ),
      [true, true],
    );
    check(
      'undo concurrent text',
      await run(
        'const t=propose(src().replace("移动(30)","移动(32)"));await P.apply(t);await edit(src().replace("设置y(80)","设置y(81)"));const msg=await attempt(()=>P.undo());return [msg,src().includes("移动(30)"),src().includes("设置y(81)")]',
      ),
      ['ok', true, true],
    );
    check(
      'apply during human input',
      await run(
        'const t=propose(src().replace("移动(30)","移动(33)"));const m=P.models().find(m=>m.getValue()===src());let n=0;const d=m.onDidChangeContent(()=>{if(++n===1)queueMicrotask(()=>m.pushEditOperations([],[{range:m.getFullModelRange(),text:src().replace("设置y(81)","设置y(82)")}],()=>null))});const msg=await attempt(()=>P.apply(t));d.dispose();await P.flush();const undo=await attempt(()=>P.undo());return [msg,undo,src().includes("设置y(82)"),src().includes("移动(30)")]',
      ),
      ['ok', 'ok', true, true],
    );
    await js('edit(base)');

    check(
      'deleted role undo',
      await run(
        `const stage=P.list().units.find(u=>u.name===null);const prior=P.read(stage.id).text;const s=P.propose({...P.read(stage.id),text:prior.replace('{','{\\n    // 保留我的背景')}); await P.apply(s.token);await vm.duplicateSprite(T.id);await P.flush();const other=P.list().units.find(u=>u.name&&u.id!==id);const r=P.read(other.id);await P.apply(P.propose({...r,text:r.text.replace('移动(30)','移动(36)')}).token);vm.deleteSprite(vm.runtime.targets.find(t=>t.getName()===other.name).id);await P.flush();return [await attempt(()=>P.undo()),P.read(stage.id).text===prior]`,
      ),
      ['ok', true],
    );
    await js('P.open(id).then(()=>true)');

    check(
      'crlf proposal',
      await run(
        `const text=src().replace('移动(30)','移动(35)').replace(/\\r?\\n/g,'\\r\\n'); const token=propose(text);const msg=await attempt(()=>P.apply(token));await P.flush();return [msg,src().includes('移动(35)'),!src().includes('\\r'),(await P.check()).length]`,
      ),
      ['ok', true, true, 0],
    );
    await js('edit(base.replace("移动(30)","移动(35)"))');
    check(
      'failed rename remains clean',
      await run(
        'const prev=src();const msg=await attempt(()=>P.apply(propose(prev.replace("角色 函数验收","角色 _mouse_"))));return [msg!=="ok",src()===prev,T.getName(),(await P.check()).length]',
      ),
      [true, true, '函数验收', 0],
    );
    await run(
      'if(T.getName()!=="函数验收") vm.renameSprite(T.id,"函数验收");await P.flush();return edit(base.replace("移动(30)","移动(35)"))',
    );
    await js('vm.setEditingTarget(T.id);vm.postSpriteInfo({x:17});P.flush().then(()=>true)');
    const b = await exportRole();
    check('manual X', [b.x, b.y], [17, 0]);
    await js('edit(base.replace("移动(30)","移动(35)"))');
    check('coordinate conflict', await js('P.check()'), []);
    if (await js('P.list().units.some(u=>u.conflict)')) {
      require('electron').app.exit(1);
      return;
    }
    await js('sxStudio.save().then(()=>true)');
    await exportRole();
  }
  assert.deepEqual(events, []);
  assert(!win.isVisible() && !win.isFocused());
  fs.writeFileSync(
    path.join(data, 'frame.png'),
    (await win.webContents.capturePage(undefined, { stayHidden: true })).toPNG(),
  );
  require('electron').app.exit(0);
}
module.exports = probe;
async function test(app, dir) {
  assert(!fs.existsSync(dir));
  fs.mkdirSync(dir, { recursive: true });
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'sx-r7-')),
    target = path.join(tmp, 'app');
  fs.cpSync(path.join(app, 'Contents/Resources/app'), target, { recursive: true });
  fs.copyFileSync(__filename, path.join(target, 'probe.cjs'));
  const first = path.join(dir, 'first');
  await require('./verify-functions.cjs').prepare(first);
  const failures = [];
  for (const again of [false, true]) {
    const data = again ? path.join(dir, 'again') : first;
    if (again) {
      fs.mkdirSync(data);
      fs.writeFileSync(path.join(data, '.snapx-verify'), '');
      fs.cpSync(path.join(first, 'project'), path.join(data, 'project'), { recursive: true });
      fs.writeFileSync(path.join(data, 'workspace'), path.join(data, 'project'));
    }
    const log = fs.openSync(path.join(data, 'electron.log'), 'w');
    try {
      require('node:child_process').execFileSync(
        path.resolve(__dirname, '../node_modules/electron/dist/Electron.app/Contents/MacOS/Electron'),
        [target, '--verify', ...(again ? ['--again'] : [])],
        { timeout: 95000, env: { ...process.env, SX_TEST_DIRECTORY: data }, stdio: ['ignore', log, log] },
      );
    } finally {
      fs.closeSync(log);
    }
    const result = JSON.parse(fs.readFileSync(path.join(data, 'results.json')));
    failures.push(...result.cases.filter((x) => !x.pass));
  }
  fs.rmSync(tmp, { recursive: true, force: true });
  console.log(failures);
  if (failures.length) process.exitCode = 1;
}
if (require.main === module)
  test(path.resolve(process.argv[2]), path.resolve(process.argv[3])).catch((e) => {
    console.error(e);
    process.exitCode = 1;
  });

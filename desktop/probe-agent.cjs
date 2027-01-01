const fs = require('node:fs'),
  path = require('node:path'),
  assert = require('node:assert/strict');
const cp = require('node:child_process'),
  readline = require('node:readline');
// Spawn the same stdio entry an external client uses, not a renderer shortcut.
module.exports = async ({ win, js, data, capture, pause, wait, act, info, role }) => {
  const here = (f) => path.join(data, f);
  const child = cp.spawn(process.execPath, JSON.parse(fs.readFileSync(here('mcp.json'))), {
    env: { ...process.env, ELECTRON_RUN_AS_NODE: '1' },
    stdio: ['pipe', 'pipe', 'inherit'],
  });
  const lines = readline.createInterface({ input: child.stdout })[Symbol.asyncIterator]();
  let i = 0;
  async function rpc(method, params) {
    const id = ++i;
    child.stdin.write(JSON.stringify({ jsonrpc: '2.0', method, id, params }) + '\n');
    const line = await lines.next();
    if (line.done) throw Error('MCP process stopped');
    const reply = JSON.parse(line.value);
    if (reply.error) throw Error(reply.error.message);
    assert.equal(reply.id, id);
    return reply.result;
  }
  const log = [];
  async function call(name, args = {}, tag = name) {
    const result = await rpc('tools/call', { name: 'snapx_' + name, arguments: args });
    if (result.isError) throw Error(result.content[0].text);
    const value = JSON.parse(result.content[0].text);
    log.push([name, value.version]);
    for (const [i, image] of result.content.slice(1).entries())
      fs.writeFileSync(here(`${tag}-${i}.png`), Buffer.from(image.data, 'base64'));
    if (name === 'run') fs.writeFileSync(here(tag + '.json'), JSON.stringify(value, null, 2));
    return value;
  }
  async function confirm(promise, takeShot = false, accept = true) {
    const found = 'document.querySelector("dialog[open] .theia-button")';
    const pending = promise.then(
      (r) => ({ r }),
      (e) => ({ e }),
    );
    const early = await Promise.race([pending, wait('!!' + found).then(() => null)]);
    if (early) throw early.e || Error('未经过审阅');
    if (takeShot) await capture('review');
    await js(
      'document.querySelector("dialog[open] .theia-button' + (accept ? ':last-child' : '') + '").click()',
    );
    const { r, e } = await pending;
    if (e) throw e;
    return r;
  }
  try {
    const init = await rpc('initialize', {
      protocolVersion: '2025-11-25',
      capabilities: {},
      clientInfo: { name: 'verification', version: '1' },
    });
    child.stdin.write(JSON.stringify({ jsonrpc: '2.0', method: 'notifications/initialized' }) + '\n');
    const list = await rpc('tools/list', {});
    assert.ok(list.tools.length >= 10);
    assert.equal(list.tools.length, 17);
    const index = await call('list'),
      projectId = index.projectId,
      base = { projectId };
    const read = (id) => call('read', { ...base, id });
    const stageUnit = index.units.find((u) => u.name === null);
    const boatUnit = index.units.find((u) => u.name !== null);
    const syms = await call('symbols', { ...base, id: boatUnit.id });
    assert.ok(syms.symbols?.sprites?.includes(boatUnit.name));
    const compEnum = await call('complete', { ...base, id: boatUnit.id, lineBefore: '设置特效(ld' });
    assert.equal(compEnum.items[0]?.insertText, '.亮度');
    const compKey = await call('complete', { ...base, id: boatUnit.id, lineBefore: '按下键(.' });
    assert.ok(compKey.items.some((it) => it.insertText === '.空格'));
    const valOk = await call('validate', { ...base, id: boatUnit.id, text: (await read(boatUnit.id)).text });
    assert.equal(valOk.ok, true);
    const valBad = await call('validate', { ...base, id: boatUnit.id, text: `角色 ${boatUnit.name} {\n    当 绿旗被点击 {\n        x++\n    }\n}` });
    assert.equal(valBad.ok, false);
    assert.ok(valBad.diagnostics.some((d) => d.code === 'E020_UNSUPPORTED_INC_DEC'));
    const fmtSw = await call('format_swift', { ...base, id: stageUnit.id });
    assert.equal(typeof fmtSw.text, 'string');
    console.log('SNAPX NEW MCP TOOLS OK:', { sprites: syms.symbols.sprites.length, enumHit: compEnum.items[0].insertText, fmtChanged: fmtSw.changed });
    const propose = async (file, text) => {
      const { token } = await call('propose', { ...base, id: file.id, version: file.version, text });
      return { ...base, token };
    };
    const save = async () => {
      assert.ok(await js('sxStudio.save()'));
      await js('sxStudio.run("snapx.export").then(()=>true)');
      fs.accessSync(here('delivered.sb3'));
    };
    if (process.argv.includes('--coin')) {
      const source = JSON.parse(fs.readFileSync(here('sources.json'), 'utf8'));
      for (const u of index.units) {
        const file = await read(u.id);
        const text = source[u.name ?? 'Stage'];
        assert.ok(text, '无源码 ' + u.name);
        if (text.trim() === file.text.trim()) continue;
        console.log('SNAPX write', u.name);
        const prop = await propose(file, text);
        await confirm(call('apply', prop));
      }
      assert.deepEqual(await call('check', base), []);
      await save();
      await call('run', { ...base, steps: JSON.parse(fs.readFileSync(here('steps.json'), 'utf8')) }, 'coin');
      await js('sxStudio.run("snapx.record")');
      await pause(390);
      await capture('coin-ide');
      const center = await js(
        '(()=>{const r=(vm.renderer.canvas||vm.renderer.gl.canvas).getBoundingClientRect();return {x:Math.round(r.left+r.width/2),y:Math.round(r.top+r.height*215/360)}})()',
      );
      console.log('SNAPX click', center);
      await js(
        `window.sxClickTrace=[]; for(const kind of ['mousedown','mouseup','click'])window.addEventListener(kind,e=>{const canvas=vm.renderer.canvas||vm.renderer.gl.canvas;const r=canvas.getBoundingClientRect();const id=vm.renderer.pick(e.clientX-r.left,e.clientY-r.top);sxClickTrace.push([e.type,e.target.tagName,e.clientX,e.clientY,vm.runtime.targets.find(t=>t.drawableID===id)?.getName()])},true);true`,
      );
      const debug = win.webContents.debugger;
      debug.attach('1.3');
      try {
        const mouse = (type) =>
          debug.sendCommand('Input.dispatchMouseEvent', {
            type,
            ...center,
            button: type === 'mouseMoved' ? 'none' : 'left',
            buttons: type === 'mousePressed' ? 1 : 0,
            clickCount: type === 'mouseMoved' ? 0 : 1,
          });
        await mouse('mouseMoved');
        await pause(100);
        await mouse('mousePressed');
        await pause(65);
        await mouse('mouseReleased');
        await pause(100);
      } finally {
        debug.detach();
      }
      console.log('SNAPX events', JSON.stringify(await js('sxClickTrace')));
      assert.equal(await js('sxClickTrace[0][4]'), '开航键');
      const variable = (k) =>
        'Object.values(vm.runtime.getTargetForStage().variables).find(v=>v.name===' +
        JSON.stringify(k) +
        ').value';
      await wait(variable('状态') + '==="航行"');
      await wait('Number(' + variable('得分') + ')===1');
      await js('sxStudio.run("snapx.record")');
      await js('vm.stopAll()');
      await js('sxStudio.run("snapx.replay")');
      await wait('!!document.querySelector("dialog[open] img")');
      await capture('coin-replay');
      const playShot = await js('document.querySelectorAll("dialog[open] img")[1].src.split(",")[1]');
      fs.writeFileSync(here('replayed-frame.png'), Buffer.from(playShot, 'base64'));
      const events = await js('document.querySelector("dialog[open] pre").textContent');
      assert.match(events, /↓/);
      assert.match(events, /↑/);
      console.log('SNAPX stage clicks', events.slice(-250));
      await js('document.querySelector("dialog[open] button").click()');
      await js('sxStudio.run("snapx.replay")');
      await wait('document.querySelectorAll("dialog[open] img").length===4');
      await capture('coin-compare');
      await js('document.querySelector("dialog[open] button").click()');
      const entry = index.units.find((u) => u.name === '猫船');
      await js('P.open(' + JSON.stringify(entry.id) + ').then(()=>true)');
      await pause(300);
      const nav = await act(async () => {
        const ctrl = sxTest.editors.currentEditor.editor.getControl();
        const m = ctrl.getModel();
        const loc = m.getPositionAt(m.getValue().indexOf('绘制') + 1);
        ctrl.setPosition(loc);
        ctrl.focus();
        await sxStudio.run('snapx.definition');
        return m.uri.path;
      });
      await wait(
        'sxTest.editors.currentEditor.editor.getControl().getModel().uri.path.endsWith("舞台.snapx")',
      );
      console.log(
        'SNAPX F12',
        nav,
        await js('sxTest.editors.currentEditor.editor.getControl().getPosition().lineNumber'),
      );
      await capture('coin-navigation');
      await js('vm.greenFlag();true');
      await pause(300);
      await js('sxStudio.run("snapx.profile").then(()=>true)');
      const metrics = await js('document.querySelector(".sx-profile[open]")?.textContent');
      console.log('SNAPX measured', metrics?.slice(0, 370));
      assert.match(metrics, /运行帧.*平均.*ms/);
      assert.match(metrics, /脚本调度/);
      assert.ok(await js('!vm.runtime.profiler'));
      await capture('coin-profile');
      fs.writeFileSync(here('profile.txt'), metrics);
      await js('document.querySelector(".sx-profile[open] button:last-child").click();vm.stopAll();true');
    } else {
      assert.equal(role.name, '信舟');
      const file = await read(role.id);
      const newText = file.text.replace(/}\s*$/, `    当 按下键("z") {\n        移动(37)\n    }\n}\n`);
      console.log('SNAPX original', file.text.slice(-380));
      const prop = await propose(file, newText);
      await act(async () => {
        await P.open(roleId);
        window.humanActor = vm.editingTarget;
        vm.renameSprite(humanActor.id, '晨舟');
        vm.postSpriteInfo({ x: 47, y: -32 });
        await P.flush();
      });
      const reviewed = await call('review', prop);
      assert.equal(reviewed.conflict, false);
      assert.match(reviewed.merged, /晨舟/);
      assert.match(reviewed.merged, /移动\(37\)/);
      const current = await read(role.id);
      const steps = [
        { waitMs: 300, capture: true },
        { key: 'z', down: true, waitMs: 160, capture: true },
        { key: 'z', down: false, waitMs: 90 },
        { key: 'space', down: true, waitMs: 180 },
        { key: 'space', down: false, waitMs: 100 },
        { x: 15, y: 15, down: true, waitMs: 40 },
        { x: 15, y: 15, down: false, waitMs: 40 },
      ];
      const snapshot = () =>
        js('[humanActor.x,humanActor.y,humanActor.getName(),vm.runtime.threads.length,P.read(roleId).text]');
      const before = await snapshot();
      const original = await call('run', { ...base, steps: steps.slice(0, 3) }, 'control');
      assert.equal(original.frames[1].actors[1].x, original.frames[0].actors[1].x);
      const trial = await call('run', { ...prop, steps }, 'dawn');
      const actor = trial.frames.map((f) => f.actors.find((t) => t.name === '晨舟'));
      console.log('SNAPX trial', JSON.stringify(actor.map((t) => [t?.x, t?.y])));
      assert.equal(actor[1].x - actor[0].x, 37);
      assert.equal(actor[4].x, 128);
      assert.deepEqual(await snapshot(), before);
      assert.equal((await read(role.id)).text, current.text);
      await assert.rejects(confirm(call('apply', prop), true, false), /取消/);
      assert.equal((await read(role.id)).text, current.text);
      const applied = await confirm(call('apply', prop));
      assert.match((await read(role.id)).text, /移动\(37\)/);
      await confirm(call('undo', applied));
      assert.equal((await read(role.id)).text, current.text);
      const redo = await propose(await read(role.id), reviewed.merged);
      await confirm(call('apply', redo));
      const conflicting = await read(role.id);
      const overlap = await propose(conflicting, conflicting.text.replace('移动(37)', '移动(18)'));
      await act(async () => {
        const m = modelFor(roleId);
        m.setValue(m.getValue().replace('移动(37)', '移动(38)'));
        await P.flush();
      });
      assert.equal((await call('review', overlap)).conflict, true);
      await assert.rejects(call('apply', overlap), /冲突/);
      await act(async () => {
        const m = modelFor(roleId);
        m.setValue(m.getValue().replace('移动(38)', '移动(37)'));
        await P.flush();
      });
      assert.deepEqual(await call('check', base), []);
      assert.equal((await snapshot())[0], 47);
      await save();
      await capture('dawn-ide');
      const config = JSON.parse(fs.readFileSync(here('mcp.json')));
      const report = await require('./agent/role-check.cjs').inspect(config[1]);
      assert.equal(report.results[0].name, '晨舟');
      fs.writeFileSync(here('role-check.json'), JSON.stringify(report, null, 2));
      await require('./probe-assistant.cjs')({ js, wait, act, capture });
      const png = await js(
        '(()=>{const c=document.createElement("canvas");c.width=c.height=40;const ctx=c.getContext("2d");ctx.fillStyle="#ef8d22";ctx.fillRect(2,2,36,36);return c.toDataURL().split(",")[1]})()',
      );
      const created = await confirm(
        call('create_sprite', { ...base, version: (await call('list')).version, name: '灯塔', png }),
      );
      const lighthouse = await read(created.id);
      assert.equal(lighthouse.name, '灯塔');
      assert.equal(await js('vm.runtime.targets.find(t=>t.getName()==="灯塔").sprite.costumes.length'), 1);
      await confirm(call('undo', { ...base, version: created.version }));
      assert.equal((await call('list')).units.length, 2);
      const final = await call('history', base);
      assert.ok(final.some((h) => h.actor === 'mcp'));
      await assert.rejects(call('read', { id: role.id, projectId: 'different' }), /工程已切换/);
      if (process.argv.includes('--workbench')) {
        await act(async () => {
          await P.open(roleId);
          await P.flush();
          await sxStudio.save();
        });
        await act(async () => {
          const ctrl = sxTest.editors.currentEditor.editor.getControl(),
            m = ctrl.getModel();
          ctrl.focus();
          ctrl.setPosition(m.getPositionAt(m.getValue().indexOf('晨舟') + 1));
        });
        const key = async (keyCode, code, modifiers = []) => {
          for (const type of ['keyDown', 'keyUp'])
            win.webContents.sendInputEvent({ type, keyCode, code, modifiers });
        };
        await key('F2', 'F2');
        await pause(650);
        await capture('f2');
        assert.ok(
          await js(
            'document.activeElement instanceof HTMLInputElement && document.activeElement.value==="晨舟"',
          ),
          'F2 did not select name',
        );
        await win.webContents.insertText('晴舟');
        await pause(100);
        await key('Enter', 'Enter');
        await wait('P.read(roleId).name==="晴舟"');
        await capture('renamed');
        assert.ok(
          await js(
            'P.read(roleId).name==="晴舟" && P.read(roleId).text.includes("晴舟") && vm.runtime.targets.some(t=>t.isOriginal&&t.getName()==="晴舟")',
          ),
        );
        await act(async () => {
          const ctrl = sxTest.editors.currentEditor.editor.getControl();
          const m = ctrl.getModel();
          ctrl.focus();
          ctrl.setPosition(m.getPositionAt(m.getValue().indexOf('航次') + 1));
        });
        await key('F12', 'F12', ['shift']);
        await pause(800);
        await capture('references');
        assert.ok(
          await js(
            '!!document.querySelector(".peekview-widget,.sx-locations[open],.references-zone-widget")',
          ),
          'references missing',
        );
        await js('document.querySelector(".sx-locations[open] div button")?.click()');
        await pause(350);
        await wait(
          'sxTest.editors.currentEditor.editor.getControl().getModel().uri.path.endsWith("舞台.snapx")',
        );
        await wait(
          '!document.querySelector(".sx-locations[open]") && sxTest.editors.currentEditor.editor.getControl().getPosition().lineNumber === 4',
        );
        assert.ok(await js('sxStudio.save()'));
        assert.ok(await js('sxStudio.save()'));
        const history = JSON.parse(fs.readFileSync(here('project/.snapx-studio/previous.sxproj'), 'utf8'));
        const saved = fs.readFileSync(here('project/project.json'));
        console.log(
          'SNAPX history',
          history.version,
          history.units.map((u) => u.name),
        );
        assert.ok(history.units.some((u) => u.name === '晨舟'));
        const dialogs = require('electron').dialog,
          orig = dialogs.showSaveDialog;
        dialogs.showSaveDialog = async (_w, opt) => {
          assert.equal(opt.title, '创建分体工程目录');
          return { filePath: here('recovered'), canceled: false };
        };
        try {
          assert.equal(await js('sxStudio.dirty()'), false);
          assert.deepEqual(await js('window.sxErrors.slice(0,5)'), []);
          const track = () =>
            js(
              `window.sxErrors=[];window.addEventListener('error',e=>{if(e.error)sxErrors.push(String(e.error.stack||e.message).slice(0,1400))});window.addEventListener('unhandledrejection',e=>sxErrors.push(String(e.reason?.stack||e.reason).slice(0,1400)));true`,
            ).catch((e) => console.error('SNAPX track', e.message));
          win.webContents.once('dom-ready', track);
          await js(
            'void sxStudio.run("snapx.previousProject").catch(e=>console.error("SNAPX restore",e.message));true',
          );
          await pause(700);
          for (let n = 0; n < 110; n++) {
            if (
              await js(
                'location.hash.endsWith("/recovered")&&!!window.snapxProject?.list()?.units?.length',
              ).catch(() => false)
            )
              break;
            await pause(200);
          }
          await js(
            'Array.from(document.querySelectorAll("button")).find(b=>/No, I don|否，我不|不信任|不，我不/.test(b.innerText))?.click();true',
          );
          await pause(300);
          await capture('restored');
          const restored = await js('snapxProject.list()');
          assert.ok(await js('location.hash.endsWith("/recovered")'));
          const recovered = await new (require('./storage/project.cjs').Directory)(here('recovered')).open();
          assert.deepEqual(
            recovered.units.map((u) => u.text),
            history.units.map((u) => u.text),
          );
          assert.equal(recovered.projectId, restored.projectId);
          assert.notEqual(restored.projectId, projectId);
          assert.ok(restored.units.some((u) => u.name === '晨舟'));
          assert.deepEqual(fs.readFileSync(here('project/project.json')), saved);
          assert.ok(await js('sxStudio.save()'));
          fs.accessSync(here('recovered/project.json'));
          fs.writeFileSync(
            here('workbench.json'),
            JSON.stringify(
              {
                previous: history.version,
                restored: restored.units.map((u) => u.name),
                renamed: '晴舟',
                originalUnchanged: true,
              },
              null,
              2,
            ),
          );
          console.log('SNAPX restored', restored.projectId);
          // The old UI is gone. Verify the disk state using the same opener as a fresh launch.
          assert.equal(
            (await new (require('./storage/project.cjs').Directory)(here('project')).open()).units.find(
              (u) => u.id === role.id,
            ).name,
            '晴舟',
          );
          if (process.env.SX_LEGACY_SAMPLE) {
            const input = process.env.SX_LEGACY_SAMPLE,
              original = fs.readFileSync(input);
            const before = dialogs.showOpenDialog,
              show = dialogs.showMessageBox;
            let asked = false;
            dialogs.showOpenDialog = async () => ({ filePaths: [input], canceled: false });
            dialogs.showSaveDialog = async () => ({ filePath: here('fixed'), canceled: false });
            dialogs.showMessageBox = async (_win, o) => {
              assert.match(o.message, /发现 1 处/);
              assert.match(o.detail, /Pen：△Fill/);
              assert.equal(o.buttons[0], '修复后导入副本');
              asked = true;
              return { response: 0 };
            };
            try {
              assert.deepEqual(await js('window.sxErrors.slice(0,5)'), []);
              win.webContents.once('dom-ready', track);
              await js('void sxStudio.run("snapx.importProject").catch(e=>console.error(e.message));true');
              for (let n = 0; n < 240; n++) {
                await pause(165);
                if (
                  await js(
                    'location.hash.endsWith("/fixed")&&!!window.snapxProject?.list()?.units?.length',
                  ).catch(() => false)
                )
                  break;
              }
              assert.ok(asked);
              assert.ok(await js('location.hash.endsWith("/fixed")&&!!window.snapxProject'));
              assert.deepEqual(fs.readFileSync(input), original);
              const { Directory, fromZip } = require('./storage/project.cjs');
              const disk = await new Directory(here('fixed')).open();
              const { scene } = await fromZip(Buffer.from(disk.sb3, 'base64'));
              const b = scene.targets.find((t) => t.name === 'Pen').blocks.pD;
              assert.equal(JSON.parse(b.mutation.argumentids).length, 8);
              assert.equal(Object.keys(b.inputs).length, 8);
              await js(
                'Array.from(document.querySelectorAll("button")).find(b=>/No, I don|否，我不|不信任|不，我不/.test(b.innerText))?.click();true',
              );
              await pause(450);
              await capture('legacy-loaded');
              const issues = await js(
                'sxTest.problems.findMarkers({}).map(m=>({owner:m.owner,path:m.uri.path?.toString?.()||String(m.uri),data:m.data})).slice(0,10)',
              );
              fs.writeFileSync(here('legacy-markers.json'), JSON.stringify(issues, null, 2));
              console.log('SNAPX legacy markers', JSON.stringify(issues).slice(0, 620));
              await js(
                'window.started=0;window.ran=0;vm.on("PROJECT_START",()=>started++);vm.on("PROJECT_RUN_START",()=>ran++);vm.greenFlag();true',
              );
              await wait('started>0&&ran>0');
              await pause(1350);
              await capture('legacy-running');
              await js('vm.stopAll();true');
              console.log('SNAPX legacy copy', b.mutation.proccode, scene.targets.length);
            } finally {
              dialogs.showOpenDialog = before;
              dialogs.showMessageBox = show;
            }
          }
        } finally {
          dialogs.showSaveDialog = orig;
        }
      }
    }
    fs.writeFileSync(here('mcp-ok.json'), JSON.stringify({ init, log }, null, 2));
  } finally {
    child.stdin.end();
    child.kill();
  }
};

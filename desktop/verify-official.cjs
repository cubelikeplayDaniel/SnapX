// Run with Electron, pointing SX_OFFICIAL_MODULES at an isolated installation of @scratch/*.
const fs = require('node:fs'),
  path = require('node:path'),
  assert = require('node:assert/strict');
const { app, BrowserWindow } = require('electron');
const output = fs.mkdtempSync(
  path.join(process.env.SX_RESULTS_PARENT || require('node:os').tmpdir(), 'sx-official-'),
);
const dest = (n) => path.join(output, n);
app.setPath('userData', dest('profile'));
app.dock?.hide();
const modules = process.env.SX_OFFICIAL_MODULES;
const input = process.argv[2];
const pause = (ms) => new Promise((ok) => setTimeout(ok, ms));
async function play() {
  const w = new BrowserWindow({
    show: false,
    width: 510,
    height: 390,
    webPreferences: {
      backgroundThrottling: false,
      sandbox: true,
      nodeIntegration: false,
      contextIsolation: true,
    },
  });
  console.log('Official check', output);
  const versions = {};
  let html = '<meta charset="utf-8"><canvas width="480" height="360"></canvas>';
  for (const n of ['scratch-vm', 'scratch-render', 'scratch-storage']) {
    const root = path.join(modules, '@scratch', n);
    versions[n] = JSON.parse(fs.readFileSync(path.join(root, 'package.json'))).version;
    fs.copyFileSync(path.join(root, 'dist/web/' + n + '.js'), dest(n + '.js'));
    html += '<script src="./' + n + '.js"></script>';
  }
  fs.writeFileSync(dest('test.html'), html);
  const wc = w.webContents;
  wc.on('console-message', ({ level, message }) => {
    if (level === 'error') console.error(message.slice(0, 300));
  });
  await w.loadFile(dest('test.html'));
  const js = (s) => wc.executeJavaScript(s, true);
  const sb3 = fs.readFileSync(input).toString('base64');
  await js(`(async()=>{
  const ctor=(obj,name)=>{const c=typeof obj==='function'?obj:obj.default||obj[name];if(typeof c!=='function')throw Error(name+': '+Object.keys(obj));return c};
  window.vm=new (ctor(VirtualMachine,'VirtualMachine'))();vm.attachStorage(new (ctor(ScratchStorage,'ScratchStorage'))());
  window.render=new (ctor(ScratchRender,'ScratchRender'))(document.querySelector('canvas'));vm.attachRenderer(render);
  await vm.loadProject(Uint8Array.from(atob(${JSON.stringify(sb3)}),c=>c.charCodeAt(0)).buffer);
  window.state=()=>{const stage=vm.runtime.getTargetForStage();return {values:Object.fromEntries(Object.values(stage.variables).map(v=>[v.name,v.value])),actors:vm.runtime.targets.filter(t=>!t.isStage).map(t=>[t.getName(),t.x,t.y,t.currentCostume,t.visible])}};
  window.shot=()=>new Promise(ok=>{render.requestSnapshot(url=>ok(url.split(',')[1]));render.draw()});
  vm.start();vm.greenFlag();return true;
 })()`);
  const evidence = { versions, steps: [] };
  const frame = async (label) => {
    const state = await js('state()');
    evidence.steps.push({ label, ...state });
    fs.writeFileSync(dest(label + '.png'), Buffer.from(await js('shot()'), 'base64'));
    fs.writeFileSync(dest('report.json'), JSON.stringify(evidence, null, 2));
    console.log(label, state.values);
    return state;
  };
  const key = (key, down) => js('vm.postIOData("keyboard",' + JSON.stringify({ key, isDown: down }) + ')');
  const tap = async (k) => {
    await key(k, true);
    await pause(95);
    await key(k, false);
    await pause(65);
  };
  const until = async (predicate, ms) => {
    const end = Date.now() + ms;
    while (Date.now() < end) {
      const v = await js('state().values');
      if (predicate(v)) return v;
      await pause(44);
    }
    throw Error('timeout: ' + JSON.stringify(await js('state().values')));
  };
  await pause(380);
  const start = await frame('start');
  if (start.values['状态'] === undefined) {
    await tap('z');
    const shift = await frame('z');
    assert.equal(shift.actors[0][1] - start.actors[0][1], 37);
    await tap(' ');
    assert.equal((await frame('space')).actors[0][1], 128);
  } else {
    assert.equal(start.values['状态'], '待航');
    await tap(' ');
    await until((v) => v['得分'] === 1, 5000);
    await pause(105);
    const scored = await frame('score');
    assert.equal(String(scored.values['爱心']), '3');
    assert.equal(String(scored.values['得分']), '1');
    assert.equal(scored.actors.find((x) => x[0] === '个位')[3], 1);
    if (process.env.SX_FULL_ROUND === '1') {
      const drops = [];
      let held = '';
      let lastScore = 0,
        contact = 0,
        created = 0;
      let previous = Number(scored.values['金币高']);
      const begin = Date.now();
      while (Date.now() - begin < 83000) {
        const v = await js('state().values');
        const score = Number(v['得分']);
        if (score > lastScore) {
          assert.equal(score, lastScore + 1);
          lastScore = score;
          if ([8, 18, 29].includes(score)) await frame('tier-' + score);
        }
        if (Number(v['爱心']) !== 3) {
          await frame('miss');
          throw Error(
            'miss with reaction delay, score=' + score + ' drops=' + JSON.stringify(drops.slice(-2)),
          );
        }
        if (v['状态'] === '满载') break;
        const y = Number(v['金币高']);
        if (y > previous + 90) {
          created = Date.now();
          contact = Number(v['金币横']);
          drops.push({ score, x: contact, ship: Number(v['船位']), rate: v['落速'], range: v['航距'] });
        }
        previous = y;
        let next = '';
        const diff = contact - Number(v['船位']);
        if (
          created &&
          Date.now() - created >= Number(process.env.SX_REACTION_MS || 240) &&
          Number(v['间隔']) === 0 &&
          Math.abs(diff) > 9
        )
          next = diff > 0 ? 'ArrowRight' : 'ArrowLeft';
        if (held !== next) {
          if (held) await key(held, false);
          if (next) await key(next, true);
          held = next;
        }
        await pause(13);
      }
      if (held) await key(held, false);
      await pause(150);
      evidence.drops = drops;
      const won = await frame('won');
      assert.equal(won.values['状态'], '满载');
      assert.equal(Number(won.values['得分']), 30);
      assert.equal(Number(won.values['爱心']), 3);
      assert.equal(drops.length, 29);
      assert.equal(won.actors.find((x) => x[0] === '十位')[3], 3);
      assert.equal(won.actors.find((x) => x[0] === '个位')[3], 0);
    } else {
      await key('ArrowRight', true);
      await pause(230);
      await key('ArrowRight', false);
      await pause(100);
      const x = (await frame('move')).values['船位'];
      assert.ok(x > 2 && x < 150);
      await pause(145);
      assert.equal(await js('state().values["船位"]'), x);
      // Steer away from each new drop using keyboard input only.
      let last = '';
      const limit = Date.now() + 22000;
      while (Date.now() < limit) {
        const v = await js('state().values');
        if (v['状态'] === '返港') break;
        const next = v['金币横'] > 0 ? 'ArrowLeft' : 'ArrowRight';
        if (next !== last) {
          if (last) await key(last, false);
          await key(next, true);
          last = next;
        }
        if (v['间隔'] === 0 && v['金币高'] >= 96 && v['航距'] > 0)
          assert.ok(Math.abs(v['金币横'] - v['船位']) <= Number(v['航距']) + 24);
        await pause(52);
      }
      if (last) await key(last, false);
      await pause(120);
      const end = await frame('end');
      assert.equal(String(end.values['爱心']), '0');
      assert.equal(end.values['状态'], '返港');
      await tap(' ');
      const restart = await frame('restart');
      assert.equal(restart.values['状态'], '航行');
      assert.equal(String(restart.values['得分']), '0');
      assert.equal(String(restart.values['爱心']), '3');
    }
  }
  await js('vm.stopAll()');
  console.log('OFFICIAL PASS', versions);
  app.exit(0);
}
app
  .whenReady()
  .then(play)
  .catch((e) => {
    console.error(e);
    app.exit(1);
  });

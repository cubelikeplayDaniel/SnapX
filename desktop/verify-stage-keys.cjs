// Independent hidden Electron regression: no native show/focus or direct VM key injection.
const fs = require("node:fs");
const path = require("node:path");
const os = require("node:os");
const cp = require("node:child_process");
const assert = require("node:assert/strict");
async function probe(win, js, data) {
  const reopened = process.argv.includes("--reopened");
  const focusEmulation = process.env.SX_STAGE_FOCUS_EMULATION === "1";
  const pause = (ms) => new Promise((r) => setTimeout(r, ms));
  const results = [];
  const nativeEvents = [];
  for (const event of ["show", "focus"])
    win.on(event, () => nativeEvents.push(event));
  async function wait(e) {
    for (let i = 0; i < 200; i++) {
      if (await js(e)) return;
      await pause(100);
    }
    throw Error("Timed out " + e);
  }
  const act = (id) =>
    js("sxStudio.run(" + JSON.stringify("snapx." + id) + ").then(()=>true)");
  async function tap(e) {
    const p = await js(
      `(()=>{const e=${e};if(!e)return null;e.scrollIntoView({block:'nearest'});const r=e.getBoundingClientRect();return r.width&&r.height?{x:Math.round(r.x+r.width/2),y:Math.round(r.y+r.height/2)}:null;})()`,
    );
    assert.ok(p, "Visible " + e);
    for (const type of ["mouseMove", "mouseDown", "mouseUp"])
      win.webContents.sendInputEvent({
        type,
        ...p,
        button: "left",
        clickCount: 1,
      });
    await pause(120);
  }
  const key = (keyCode, modifiers = []) => {
    for (const type of ["keyDown", "keyUp"])
      win.webContents.sendInputEvent({ type, keyCode, modifiers });
  };
  const role = 'vm.runtime.targets.find(t=>t.getName()==="Dango Cat")';
  async function snapshot(label) {
    const state = await js(
      `({x:${role}.x,active:stageKeyDescribe(document.activeElement),focused:document.hasFocus(),keys:[...vm.runtime.ioDevices.keyboard._keysPressed],events:stageKeyTrace.splice(0)})`,
    );
    const record = { label, ...state };
    results.push(record);
    console.log("STAGE", label, JSON.stringify(state));
    return record;
  }
  async function trial(
    label,
    steps,
    keyCode = "Space",
    modifiers = [],
    expectedDelta = 25,
  ) {
    const before = await js(role + ".x");
    await steps();
    key(keyCode, modifiers);
    await pause(220);
    const s = await snapshot(label);
    s.delta = s.x - before;
    assert.equal(s.delta, expectedDelta, label + " movement");
    assert.deepEqual(s.keys, [], label + " released");
    const downs = s.events.filter((e) => e.type === "vm" && e.isDown);
    assert.equal(
      downs.length,
      expectedDelta ? 1 : 0,
      label + " no duplicate or stolen keydown",
    );
    return s;
  }
  try {
    assert.equal(win.isVisible(), false);
    if (focusEmulation) {
      win.webContents.debugger.attach("1.3");
      await win.webContents.debugger.sendCommand(
        "Emulation.setFocusEmulationEnabled",
        { enabled: true },
      );
    }
    await wait("!!window.sxTest");
for(let _t=0;_t<25;_t++){if(await js('(()=>{const b=Array.from(document.querySelectorAll("button")).find(b=>/No, I don|否，我不|不信任|不，我不/.test(b.innerText));if(!b)return false;b.click();return true})()'))break;await pause(100);}
    await wait("!!window.snapxProject && !!window.vm?.editingTarget");
    await act("stage");
    if (!reopened) {
      await tap(
        'document.querySelector("#roles-view [class*=action-menu_main-button_]")',
      );
      await wait(
        'Array.from(document.querySelectorAll("[class*=library-item_library-item-name_]")).some(e=>e.textContent==="Dango Cat")',
      );
      await tap(
        'Array.from(document.querySelectorAll("[class*=library-item_library-item-name_]")).find(e=>e.textContent==="Dango Cat")',
      );
      await wait('snapxProject.list().units.some(u=>u.name==="Dango Cat")');
    }
    await js(
      'window.stageKeyRole=snapxProject.list().units.find(u=>u.name==="Dango Cat");snapxProject.open(stageKeyRole.id).then(()=>true)',
    );
    await wait(
      'sxTest.editors.currentEditor?.editor.uri.path.toString().endsWith("/"+stageKeyRole.path)',
    );
    const source =
      '角色 "Dango Cat" {\n    当 绿旗被点击 {\n        设置x(-100)\n    }\n    当 按下键("space") {\n        改变x(25)\n    }\n    当 按下键("right arrow") {\n        改变x(1)\n    }\n}';
    if (!reopened) {
      await js(
        "(()=>{const c=sxTest.editors.currentEditor.editor.getControl();c.focus();c.setSelection(c.getModel().getFullModelRange());return true;})()",
      );
      await js(
        `(()=>{const d=new DataTransfer();d.setData('text/plain',${JSON.stringify(source)});document.activeElement.dispatchEvent(new ClipboardEvent('paste',{clipboardData:d,bubbles:true,cancelable:true}));return true;})()`,
      );
      await wait(
        "snapxProject.read(stageKeyRole.id).synced===" +
          JSON.stringify(source) +
          " && snapxProject.list().units.every(u=>!u.draft&&!u.conflict)",
      );
      assert.equal(await js('sxStudio.run("core.save")'), true);
    }
    await js(
      `(()=>{window.stageKeyTrace=[];window.stageKeyDescribe=e=>e?e.tagName+'#'+e.id+'.'+String(e.className).slice(0,130):null;for(const type of ['keydown','keyup','focusin','pointerdown'])document.addEventListener(type,e=>stageKeyTrace.push({type,key:e.key,target:stageKeyDescribe(e.target),active:stageKeyDescribe(document.activeElement),prevented:e.defaultPrevented}),true);const post=vm.postIOData.bind(vm);vm.postIOData=(dev,d)=>{if(dev==='keyboard')stageKeyTrace.push({type:'vm',...d});return post(dev,d);};return true;})()`,
    );
    await tap(
      'document.querySelector("#stage-view [class*=green-flag_green-flag_]")',
    );
    await wait(role + ".x===-100");
    await snapshot("saved-green");
    await trial("green-to-canvas", () =>
      tap('document.querySelector("#stage-view canvas")'),
    );
    await trial("canvas-again", () =>
      tap('document.querySelector("#stage-view canvas")'),
    );
    await trial("Monaco-to-canvas", async () => {
      await js("sxTest.editors.currentEditor.editor.getControl().focus();true");
      await snapshot("Monaco-focused");
      await tap('document.querySelector("#stage-view canvas")');
    });
    await trial("right-input-to-canvas", async () => {
      await tap('document.querySelector("#roles-view input")');
      await snapshot("right-input-focused");
      await tap('document.querySelector("#stage-view canvas")');
    });
    await trial("switch-role-to-canvas", async () => {
      await tap(
        'Array.from(document.querySelectorAll("#roles-view [class*=sprite-selector-item_sprite-name_]")).find(e=>e.textContent!=="Dango Cat")',
      );
      await tap(
        'Array.from(document.querySelectorAll("#roles-view [class*=sprite-selector-item_sprite-name_]")).find(e=>e.textContent==="Dango Cat")',
      );
      await tap('document.querySelector("#stage-view canvas")');
    });
    await trial(
      "right-arrow",
      () => tap('document.querySelector("#stage-view canvas")'),
      "Right",
      [],
      1,
    );
    await trial(
      "shortcut-space",
      () => tap('document.querySelector("#stage-view canvas")'),
      "Space",
      ["meta"],
      0,
    );
    await trial(
      "right-input-only",
      () => tap('document.querySelector("#roles-view input")'),
      "Space",
      [],
      0,
    );
    await trial(
      "Monaco-only",
      () => js("sxTest.editors.currentEditor.editor.getControl().focus();true"),
      "Space",
      [],
      0,
    );
    // No pause after click: keys may arrive in the same input burst as mouseup.
    await trial("immediate-canvas-key", async () => {
      await js("sxTest.editors.currentEditor.editor.getControl().focus();true");
      const p = await js(
        '(()=>{const r=document.querySelector("#stage-view canvas").getBoundingClientRect();return {x:Math.round(r.x+r.width*.8),y:Math.round(r.y+r.height*.25)};})()',
      );
      for (const type of ["mouseMove", "mouseDown", "mouseUp"])
        win.webContents.sendInputEvent({
          type,
          ...p,
          button: "left",
          clickCount: 1,
        });
    });
    await act("beside");
    await trial("blocks-split-to-canvas", async () => {
      // Click an empty area of the blocks canvas, never a centered script stack (clicking a stack runs it in Scratch).
      const bg = await js('(()=>{const r=document.querySelector(".blocklyMainBackground").getBoundingClientRect();return {x:Math.round(r.right-16),y:Math.round(r.top+16)};})()');
      for (const type of ["mouseMove", "mouseDown", "mouseUp"])
        win.webContents.sendInputEvent({ type, ...bg, button: "left", clickCount: 1 });
      await pause(120);
      await tap('document.querySelector("#stage-view canvas")');
    });
    await tap('document.querySelector("#stage-view canvas")');
    const beforeHold = await js(role + ".x");
    win.webContents.sendInputEvent({ type: "keyDown", keyCode: "Space" });
    await pause(180);
    assert.equal(await js(role + ".x"), beforeHold + 25);
    assert.equal(
      await js('vm.runtime.ioDevices.keyboard.getKeyIsDown("space")'),
      true,
    );
    await tap('document.querySelector("#roles-view input")');
    assert.equal(
      await js('vm.runtime.ioDevices.keyboard.getKeyIsDown("space")'),
      false,
      "Leaving stage releases held key",
    );
    win.webContents.sendInputEvent({ type: "keyUp", keyCode: "Space" });
    await snapshot("held-key-leave-stage");
    await trial("return-after-held-key", () =>
      tap('document.querySelector("#stage-view canvas")'),
    );
    await act("export");
    assert.ok(fs.existsSync(path.join(data, "delivered.sb3")));
    assert.equal(win.isVisible(), false);
    assert.equal(win.isFocused(), false);
    assert.deepEqual(nativeEvents, [], "Never show or focus native window");
    fs.writeFileSync(
      path.join(data, "passed.json"),
      JSON.stringify(
        {
          hidden: !win.isVisible(),
          nativeFocused: win.isFocused(),
          focusEmulation,
          reopened,
          nativeEvents,
          assertionsPassed: true,
          results,
        },
        null,
        2,
      ),
    );
    fs.writeFileSync(
      path.join(data, "final.png"),
      (
        await win.webContents.capturePage(undefined, { stayHidden: true })
      ).toPNG(),
    );
    require("electron").app.exit(0);
  } catch (e) {
    fs.writeFileSync(
      path.join(data, "trace.json"),
      JSON.stringify(results, null, 2),
    );
    fs.writeFileSync(path.join(data, "failure.txt"), String(e.stack || e));
    throw e;
  }
}

async function verify(build, evidence) {
  assert.ok(fs.existsSync(path.join(build, "lib/frontend/index.html")));
  assert.ok(!fs.existsSync(evidence), "Use fresh evidence");
  fs.mkdirSync(evidence, { recursive: true });
  const runtime = fs.mkdtempSync(
    path.join(os.tmpdir(), "sx-stage-keys-runtime-"),
  );
  const target = path.join(runtime, "app");
  fs.cpSync(
    path.resolve(
      __dirname,
      process.env.SX_BASE_APP ? path.join(path.resolve(process.env.SX_BASE_APP), "Contents/Resources/app") : "../release/SnapX Studio 0.5.3-sync.app/Contents/Resources/app",
    ),
    target,
    { recursive: true },
  );
  fs.cpSync(path.join(build, "lib"), path.join(target, "lib"), {
    recursive: true,
  });
  // Existing gzip siblings may serve an older frontend even when the JS changed.
  function ungzip(dir) {
    for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
      const p = path.join(dir, e.name);
      if (e.isDirectory()) ungzip(p);
      else if (e.name.endsWith(".gz")) fs.rmSync(p);
    }
  }
  ungzip(path.join(target, "lib/frontend"));
  fs.copyFileSync(__filename, path.join(target, "verify-stage-keys.cjs"));
  fs.writeFileSync(
    path.join(target, "probe.cjs"),
    "module.exports=require('./verify-stage-keys.cjs').probe;\n",
  );
  const first = path.join(evidence, "edited");
  await require("./verify-functions.cjs").prepare(first);
  const second = path.join(evidence, "reopened");
  const electron = path.resolve(
    __dirname,
    "../node_modules/electron/dist/Electron.app/Contents/MacOS/Electron",
  );
  for (const [data, extra] of [
    [first, []],
    [second, ["--reopened"]],
  ]) {
    if (extra.length) {
      fs.mkdirSync(data);
      fs.writeFileSync(path.join(data, ".snapx-verify"), "");
      const project = path.join(data, "project");
      fs.cpSync(path.join(first, "project"), project, { recursive: true });
      fs.writeFileSync(path.join(data, "workspace"), project);
    }
    const log = fs.openSync(path.join(data, "electron.log"), "w");
    try {
      cp.execFileSync(electron, [target, "--verify", ...extra], {
        env: { ...process.env, SX_TEST_DIRECTORY: data },
        stdio: ["ignore", log, log],
        timeout: 150000,
      });
    } finally {
      fs.closeSync(log);
    }
    assert.equal(
      JSON.parse(fs.readFileSync(path.join(data, "passed.json"))).hidden,
      true,
    );
  }
  fs.writeFileSync(path.join(evidence, "runtime-path"), target);
  console.log("STAGE KEYS PASS", evidence);
}
module.exports = { probe, verify };
if (require.main === module)
  verify(path.resolve(process.argv[2]), path.resolve(process.argv[3])).catch(
    (error) => {
      console.error(error);
      process.exitCode = 1;
    },
  );

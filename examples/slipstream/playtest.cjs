const {chromium} = require('playwright');
const {startProfile} = require('../runtime-profile.cjs');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

// Fly the original course independently of the project's compiled field layout.
const east = [0,86,147,54,-68,-145,-80,52,166,102,-19,-140,-168,-51,83,152,64,-70,-136,-32,102,166,82,0];
const north = [0,46,-28,-88,-62,16,91,54,-29,-102,-51,36,96,62,-21,72,106,26,-73,-104,-24,68,35,0];

async function fly(page, format) {
    const fast = format === 'snapx';
    const url = process.argv[2] || 'http://127.0.0.1:19858/editor.html';
    await page.goto(url + (fast ? '?fps=60&hqpen&offscreen&limitless' : ''), {waitUntil:'domcontentloaded'});
    await page.waitForFunction(() => window.vm?.runtime.targets.length > 1);
    await page.evaluate(async data => {
        await SnapXArchive.loadSnapXIntoVm(Uint8Array.from(atob(data), c=>c.charCodeAt(0)), vm);
        window.readGame = () => Object.fromEntries(Object.values(vm.runtime.getTargetForStage().variables)
            .filter(v=>!v.name.startsWith('星')).map(v=>[v.name,v.value]));
    }, fs.readFileSync(path.join(__dirname,`星隙航线.${format}`),'base64'));
    const shot = async name => {
        const clip = await page.evaluate(()=>vm.runtime.renderer.canvas.getBoundingClientRect().toJSON());
        await page.screenshot({clip,path:name});
    };
    const read = ()=>page.evaluate(()=>readGame());
    const press = key=>page.keyboard.press(key,{delay:90});
    await page.locator('img[class*="green-flag"]').first().click();
    await page.waitForTimeout(500);
    await shot(`/tmp/slip-${format}.png`);
    await press('Space');
    await page.waitForTimeout(350);
    await press('p');
    const paused = await read();
    console.log(format, 'pause at',paused.航程);
    assert.equal(paused.状态,'暂停');
    await page.waitForTimeout(300);
    assert.equal((await read()).航程,paused.航程);
    await page.evaluate(() => {
        const vars = Object.fromEntries(Object.values(vm.runtime.getTargetForStage().variables).map(v=>[v.name,v]));
        const profile = window.flightProfile = window.startProfile(vars.帧数.value, performance.now());
        const sample = now => {
            profile.observe(vars.帧数.value, now, {gate:vars.门号.value, state:vars.状态.value,
                threads:vm.runtime.threads.length, boost:vars.加力.value, score:vars.得分.value});
            if (vars.状态.value !== '结算') requestAnimationFrame(sample);
        };
        requestAnimationFrame(sample);
    });
    const start = Date.now();
    await press('p');
    if (fast) await page.keyboard.down('x');
    const keys = fast ? ['ArrowRight','ArrowLeft','ArrowUp','ArrowDown'] : ['d','a','w','s'];
    const held = new Set();
    let captured = false;
    while (true) {
        const g = await read();
        assert.ok(Date.now()-start<90000,'flight timeout');
        if (g.状态==='结算') {
            console.log(format, g.命中, g.得分, g.最高连击, g.成绩, (g.帧数-paused.帧数)*1000/(Date.now()-start),'fps');
            assert.equal(g.命中, fast?24:23);
            assert.equal(g.最高连击, fast?24:22);
            assert.ok(g.得分 >= (fast?6600:4900));
            await page.waitForTimeout(200);
            const report = await page.evaluate(()=>window.flightProfile.report());
            assert.equal(report.frames, g.帧数-paused.帧数);
            console.log(format, JSON.stringify(report));
            await shot(`/tmp/slip-finish-${format}.png`);
            break;
        }
        if (!captured && g.门号===5 && g.距离<74) {
            await shot(fast?path.join(__dirname,'preview.png'):'/tmp/slip-flight.png');
            captured=true;
        }
        const dx=east[g.门号-1]-g.横向-g.横速*0.075;
        const dy=north[g.门号-1]-g.高度-g.升速*0.075;
        const aim=[dx>6, dx< -6,dy>6,dy< -6];
        for (const [i,k] of keys.entries()) {
            const on=aim[i] && (fast || g.门号!==2);
            if (on===held.has(k)) continue;
            if (on) { await page.keyboard.down(k); held.add(k); }
            else { await page.keyboard.up(k); held.delete(k); }
        }
        await page.waitForTimeout(36);
    }
    for (const k of held) await page.keyboard.up(k);
    if (fast) await page.keyboard.up('x');
    await press('Space');
    await page.waitForTimeout(240);
    assert.equal((await read()).得分,0);
    assert.equal((await read()).门号,1);
    assert.equal((await read()).状态,'飞行');
}
(async()=>{
    const browser=await chromium.launch({channel:'chrome',headless:true,args:['--mute-audio']});
    try {
        const errors=[];
        for (const f of ['snapx','sb3']) {
            const page=await browser.newPage({viewport:{width:1440,height:900}});
            page.on('pageerror',e=>errors.push(e.message));
            await page.addInitScript({content:'window.startProfile = ' + startProfile.toString()});
            await fly(page,f);
            await page.close();
        }
        assert.deepEqual(errors,[]);
    } finally { await browser.close(); }
})();

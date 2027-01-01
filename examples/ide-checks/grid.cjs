const {chromium} = require('playwright');
const assert = require('node:assert/strict');
const path = require('node:path');
const fs = require('node:fs');

async function play(browser, ext) {
    const page = await browser.newPage({viewport:{width:1400,height:900}});
    await page.addInitScript(() => { delete window.showOpenFilePicker; });
    await page.goto(process.argv[2] || 'http://127.0.0.1:19858/editor.html',{waitUntil:'domcontentloaded'});
    await page.waitForFunction(() => window.vm?.runtime.targets.length > 1);
    const dir = process.env.GRID_BUILD || path.join(__dirname,'../grid-blind/dist');
    const file = fs.readdirSync(dir).find(f=>f.endsWith('.'+ext));
    await page.getByText(/^(文件|File)$/).first().click();
    const [chooser] = await Promise.all([page.waitForEvent('filechooser'),
        page.getByText(/从.*(电脑|计算机).*加载|从.*(电脑|计算机).*打开|Load from your computer/i).first().click()]);
    await chooser.setFiles(path.join(dir,file));
    await page.waitForFunction(()=>vm.runtime.targets.some(t=>t.getName()==='雪橇号'));
    const flag = page.locator('img[class*="green-flag"]').first();
    const check = async (steps,charge,win,x,y) => {
        await page.waitForTimeout(350);
        const state = await page.evaluate(()=>{
            const vars = Object.values(vm.runtime.getTargetForStage().variables);
            const get = name => vars.find(v=>v.name===name).value;
            const sled = vm.runtime.targets.find(t=>t.getName()==='雪橇号');
            return [+get('步数'),get('电池'),+get('胜利'),sled.x,sled.y];
        });
        console.log(ext,state);
        assert.deepEqual(state,[steps,charge,win,x,y]);
        const label = page.locator('[class*="monitor" i]:visible').getByText('仪表',{exact:true}).first();
        const display = await label.locator('..').innerText({timeout:3000});
        assert.ok(display.includes(String(steps)) && display.includes(charge),display);
        const scene = await page.evaluate(()=>['电芯','北辰站'].map(name=>{
            const t = vm.runtime.targets.find(t=>t.getName()===name);
            return [t.visible,t.currentCostume];
        }));
        assert.equal(scene[0][0],charge==='未取');
        assert.deepEqual(scene[1],[true,win]);
    };
    const move = async keys => {
        for (const key of keys) {
            await page.keyboard.press('Arrow'+key,{delay:110});
        }
    };
    await flag.click();
    await page.waitForTimeout(500);
    const start = -104;
    await check(0,'未取',0,-160,start);
    await move(['Left','Down','Right','Right','Up']);
    await check(2,'未取',0,0,start);
    await move(['Right','Right','Up','Up']);
    await check(6,'未取',0,160,56);
    await flag.click();
    await check(0,'未取',0,-160,start);
    await move(['Up','Up']);
    await check(2,'已装载',0,-160,56);
    await move(['Right','Right','Right','Right']);
    await check(6,'已送达',1,160,56);
    await move(['Down','Left']);
    await check(6,'已送达',1,160,56);
    await flag.click();
    await check(0,'未取',0,-160,start);
    await page.close();
}

(async()=>{
    const browser = await chromium.launch({channel:'chrome',headless:true});
    try { for (const ext of ['sb3','snapx']) await play(browser,ext); }
    finally { await browser.close(); }
})().catch(error=>{console.error(error);process.exitCode=1;});

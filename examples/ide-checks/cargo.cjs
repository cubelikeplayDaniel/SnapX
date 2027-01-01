const {chromium} = require('playwright');
const assert = require('node:assert/strict');
const path = require('node:path');

async function play(browser, format) {
    const folder = process.env.CARGO_BUILD || path.join(__dirname, '../cargo-blind/dist');
    const page = await browser.newPage({viewport:{width:1400,height:900}});
    // Exercise the GUI uploader without opening an OS picker.
    await page.addInitScript(() => { delete window.showOpenFilePicker; });
    await page.goto(process.argv[2] || 'http://127.0.0.1:19858/editor.html', {waitUntil:'domcontentloaded'});
    await page.waitForFunction(() => window.vm?.runtime.targets.length > 1);
    const file = path.join(folder, `港口分拣.${format}`);
    await page.getByText(/^(文件|File)$/).first().click({timeout:5000});
    const [chooser] = await Promise.all([
        page.waitForEvent('filechooser',{timeout:5000}),
        page.getByText(/从.*(电脑|计算机).*加载|从.*(电脑|计算机).*打开|Load from your computer/i).first().click({timeout:5000})
    ]);
    assert.ok((await chooser.element().getAttribute('accept')).split(',').includes('.'+format));
    await chooser.setFiles(file);
    await page.waitForFunction(() => vm.runtime.targets.some(t => t.getName() === '货箱'));
    const flag = page.locator('img[class*="green-flag"]').first();
    const check = async score => {
        await page.waitForTimeout(650);
        const state = await page.evaluate(() => {
            const vars = Object.values(vm.runtime.getTargetForStage().variables);
            const value = key => vars.find(v => v.name === key)?.value;
            const crate = vm.runtime.targets.find(t => t.getName() === '货箱');
            const queue = Object.values(crate.variables).find(v => v.name === '__snapx_record_待运');
            return [+value('得分'), queue.value, value('提示')];
        });
        console.log(format, state);
        assert.equal(state[0], score);
        assert.deepEqual(state[1], ['茶叶','左码头','咖啡','右码头','柑橘','左码头'].slice(score * 2));
        assert.equal(state[2], score === 3 ? '全部送达！绿旗再玩' : state[1].slice(0,2).join(' → '));
        const label = page.locator('[class*="monitor" i]:visible').getByText('得分', {exact:true}).first();
        await label.waitFor({state:'visible',timeout:3000});
        assert.equal((await label.locator('..').innerText()).replace(/\s/g,''), '得分' + score);
    };
    await flag.click();
    await check(0);
    for (const [key,score] of [['Right',0],['Left',1],['Right',2],['Left',3],['Right',3]]) {
        await page.keyboard.press('Arrow'+key,{delay:100});
        await check(score);
    }
    await flag.click();
    await check(0);
    await page.close();
}

(async () => {
    const browser = await chromium.launch({channel:'chrome',headless:true});
    try {
        for (const format of ['sb3','snapx']) await play(browser,format);
    } finally { await browser.close(); }
})().catch(error => {console.error(error); process.exitCode = 1;});

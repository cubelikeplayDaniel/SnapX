const {chromium} = require('playwright');
const assert = require('node:assert/strict');
const path = require('node:path');

async function play(page, format) {
    const file = path.join(process.argv[3], '潮汐拾光.' + format);
    await page.goto(process.argv[2], {waitUntil:'domcontentloaded'});
    await page.waitForFunction(() => window.vm?.runtime.targets.length > 1);
    if (format === 'snapx') {
        await page.getByText('SnapX', {exact:true}).first().click();
        await page.waitForFunction(() => window._snapxCurrentEditor?.editor);
    } else {
        await page.getByText(/^(文件|File)$/).first().click();
    }
    const command = format === 'snapx' ? /导入.*snapx|import.*snapx/i :
        /从.*(电脑|计算机).*加载|从.*(电脑|计算机).*打开|Load from your computer/i;
    const [chooser] = await Promise.all([
        page.waitForEvent('filechooser'), page.getByText(command).first().click()
    ]);
    await chooser.setFiles(file);
    await page.waitForFunction(() => ['小艇','星币'].every(name => vm.runtime.targets.some(t => t.getName() === name)));
    if (format === 'snapx') {
        await page.waitForFunction(() => window._snapxCurrentEditor.editor.getValue().includes('航程结束'));
    }
    const flag = page.locator('img[class*="green-flag"]').first();
    const check = async score => {
        await page.waitForFunction(n => {
            const labels = Array.from(document.querySelectorAll('[class*="monitor_value_"]'),
                node => node.parentElement.innerText.replace(/\s/g,''));
            return labels.includes('分数'+n) && labels.includes('剩余'+(10-n)) &&
                labels.includes(n ? '状态接住了+1' : '状态航行中') &&
                vm.runtime.targets.find(t => t.getName() === '小艇').x === 0;
        },score);
    };
    await flag.click();
    await check(0);
    await check(1);
    const clip = await page.evaluate(() => vm.runtime.renderer.canvas.getBoundingClientRect().toJSON());
    assert.ok(clip.width > 0 && clip.height > 0);
    await page.screenshot({clip,path:path.join(process.argv[3],format+'-catch.png')});
    await page.keyboard.down('ArrowRight');
    try {
        await page.waitForFunction(() => vm.runtime.targets.find(t => t.getName() === '小艇').x >= 24);
    } finally { await page.keyboard.up('ArrowRight'); }
    await flag.click();
    await check(0);
    console.log(format,'载入、接取、右移、重开通过');
}

(async () => {
    const browser = await chromium.launch({channel:'chrome',headless:true,args:['--mute-audio']});
    try {
        const page = await browser.newPage({viewport:{width:1440,height:940}});
        page.setDefaultTimeout(10000);
        await page.addInitScript(() => { delete window.showOpenFilePicker; });
        for (const format of ['sb3','snapx']) await play(page,format);
    } finally { await browser.close(); }
})().catch(error => { console.error(error); process.exitCode = 1; });

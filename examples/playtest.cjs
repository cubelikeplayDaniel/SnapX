const fs = require('node:fs');
const path = require('node:path');
const assert = require('node:assert/strict');
const {chromium} = require('playwright');

async function run(page, folder, title, format) {
    const bytes = fs.readFileSync(path.join(__dirname, folder, `${title}.${format}`), 'base64');
    await page.evaluate(async data => {
        await SnapXArchive.loadSnapXIntoVm(Uint8Array.from(atob(data), c => c.charCodeAt(0)), vm);
        window.values = () => Object.fromEntries(Object.values(vm.runtime.getTargetForStage().variables)
            .map(v => [v.name, v.value]));
    }, bytes);
    const flag = page.locator('img[class*="green-flag"]').first();
    const state = () => page.evaluate(() => values());
    const wait = async expected => {
        try {
            await page.waitForFunction(obj => Object.entries(obj).every(([key, v]) => values()[key] === v),
                expected, {timeout: 4000});
        } catch (err) {
            console.error(expected, await state());
            throw err;
        }
    };
    await page.waitForTimeout(400);
    await flag.click();
    const clip = await page.evaluate(() => {
        const {x, y, width, height} = vm.runtime.renderer.canvas.getBoundingClientRect();
        return {x, y, width, height};
    });
    const shot = async name => {
        await page.waitForTimeout(350);
        return page.screenshot({clip, path: name && format === 'sb3' ? path.join(__dirname, folder, `${name}.png`) : undefined});
    };
    if (folder === 'orbit') {
        await wait({频率: 5, 层: 18, 角: 362});
        const start = await shot('preview');
        for (const freq of [8, 13, 5]) {
            await page.keyboard.press('Space');
            await wait({频率: freq, 层: 18});
            assert.equal((await shot()).equals(start), freq === 5);
        }
        await page.keyboard.press('ArrowRight');
        await wait({相位: 15, 层: 18});
        assert.ok(!(await shot()).equals(start));
        await page.keyboard.press('ArrowLeft');
        await wait({相位: 0, 层: 18});
        const restored = await shot();
        if (!restored.equals(start)) fs.writeFileSync('/tmp/sx14-restored.png', restored);
        assert.ok(restored.equals(start));
    } else {
        const click = (col, row) => page.mouse.click(clip.x + (108 + col * 44) * clip.width / 480,
            clip.y + (92 + row * 44) * clip.height / 360);
        await wait({步数: 18, 开口: 0});
        await shot('preview');
        await page.keyboard.press('Space');
        await page.waitForTimeout(250);
        assert.equal((await state()).状态, '规划');
        await click(2, 2);
        await wait({步数: 14, 开口: 17});
        await click(2, 2);
        await wait({步数: 18, 开口: 0});
        await click(2, 4);
        await wait({步数: 10, 开口: 31});
        const {路线, 障碍} = await state();
        let cell = 29;
        for (const next of 路线.reverse()) {
            assert.ok(!障碍.includes(next) || next === 31);
            assert.equal(Math.abs((cell-1)%7 - (next-1)%7) + Math.abs(Math.floor((cell-1)/7) - Math.floor((next-1)/7)), 1);
            cell = next;
        }
        assert.equal(cell, 7);
        await page.keyboard.press('Space');
        await wait({状态: '行进'});
        await click(2, 2);
        await wait({状态: '送达', 开口: 31});
        assert.deepEqual(await page.evaluate(() => {
            const t = vm.runtime.targets.find(t => t.getName() === '信使');
            return [t.x, t.y];
        }), [132, 88]);
        await flag.click();
        await wait({步数: 18, 状态: '规划', 开口: 0});
    }
    console.log(title, format, 'PASS');
}

(async () => {
    const browser = await chromium.launch({channel:'chrome', headless:true, args:['--mute-audio']});
    try {
        const page = await browser.newPage({viewport:{width:1440,height:900}});
        const errors = [];
        page.on('pageerror', err => errors.push(err.message));
        await page.goto(process.argv[2] || 'http://127.0.0.1:8602/editor.html', {waitUntil:'domcontentloaded'});
        await page.waitForFunction(() => window.vm?.runtime.targets.length > 1);
        for (const format of ['sb3','snapx']) {
            await run(page, 'relay', '十步中继', format);
            await run(page, 'orbit', '极光花谱', format);
        }
        assert.deepEqual(errors, []);
    } finally {
        await browser.close();
    }
})();

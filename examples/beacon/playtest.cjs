// Requires Playwright on NODE_PATH and Chrome. No desktop window or VM writes.
const fs = require('node:fs');
const path = require('node:path');
const assert = require('node:assert/strict');
const {chromium} = require('playwright');

async function play(page, format) {
    const bytes = fs.readFileSync(path.join(__dirname, `灯塔邮差.${format}`), 'base64');
    await page.evaluate(async data => {
        await SnapXArchive.loadSnapXIntoVm(Uint8Array.from(atob(data), c => c.charCodeAt(0)), vm);
        window.readGame = () => {
            const stage = vm.runtime.getTargetForStage();
            const player = vm.runtime.targets.find(t => t.getName() === '邮差');
            const vars = Object.fromEntries(Object.values(stage.variables).map(v => [v.name, v.value]));
            return {x: player.x, y: player.y, backdrop: stage.currentCostume, ...vars};
        };
    }, bytes);
    const flag = page.locator('img[class*="green-flag"]').first();
    const wait = (predicate, arg) => page.waitForFunction(predicate, arg, {polling: 10, timeout: 4000});
    await flag.click();
    await wait(() => readGame().宽限 === 4);
    await page.keyboard.down('ArrowRight');
    await wait(() => readGame().落水 === 1);
    await page.keyboard.up('ArrowRight');
    await flag.click();
    await wait(() => readGame().落水 === 0 && readGame().x === -196);
    const route = [[-98, 0, 98, 196], [96, -10, -104, -196], [-92, 0, 106, 196]];
    for (const [index, platforms] of route.entries()) {
        const level = index + 1;
        const arrow = level === 2 ? 'ArrowLeft' : 'ArrowRight';
        for (const x of platforms) {
            await page.keyboard.down(arrow);
            await page.keyboard.press('Space', {delay: 75});
            await wait(([x, level]) => readGame().关卡 !== level || Math.abs(readGame().x - x) < 11, [x, level]);
            await page.keyboard.up(arrow);
            await wait(() => readGame().关卡 === 4 || (readGame().宽限 === 4 && Math.abs(readGame().横速) < 0.25));
        }
        await wait(level => readGame().关卡 === level + 1 && readGame().backdrop === level, level);
        assert.equal(await page.evaluate(() => readGame().落水), 0);
    }
    await wait(() => readGame().x === 0 && readGame().y === -40);
    console.log(`${format}: 落水、重开、十二次跳跃和结算通过`);
}

(async () => {
    const browser = await chromium.launch({channel: 'chrome', headless: true, args: ['--mute-audio']});
    try {
        const page = await browser.newPage({viewport: {width: 1440, height: 900}});
        const errors = [];
        page.on('pageerror', err => errors.push(err.message));
        await page.goto(process.argv[2] || 'http://127.0.0.1:8602/editor.html', {waitUntil: 'domcontentloaded'});
        await page.waitForFunction(() => window.vm?.runtime.targets.length > 1);
        for (const format of ['sb3', 'snapx']) await play(page, format);
        assert.deepEqual(errors, []);
    } finally {
        await browser.close();
    }
})();

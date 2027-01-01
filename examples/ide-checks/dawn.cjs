const {chromium} = require('playwright');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

async function check() {
    const browser = await chromium.launch({channel:'chrome',headless:true,args:['--mute-audio']});
    try {
        const page = await browser.newPage({viewport:{width:1440,height:960}});
        page.setDefaultTimeout(8000);
        page.on('dialog',dialog=>dialog.type()==='confirm' ? dialog.accept() : dialog.dismiss());
        const frames = new Map();
        // Exercise the browser file input; Chrome's OS picker emits no filechooser event.
        await page.addInitScript(() => { delete window.showOpenFilePicker; });
        await page.goto(process.argv[2],{waitUntil:'domcontentloaded'});
        await page.waitForFunction(()=>window.vm?.runtime.targets.length>1);
        for (const ext of ['sb3','snapx']) {
            const previous = await page.evaluate(()=>vm.runtime.getTargetForStage().id);
            await page.getByText(/^(文件|File)$/).first().click();
            const item = page.getByText(/从.*(电脑|计算机).*加载|从.*(电脑|计算机).*打开|Load from your computer/i).first();
            const [chooser] = await Promise.all([page.waitForEvent('filechooser'),item.click()]);
            const accept = await chooser.element().getAttribute('accept');
            assert.ok(accept && accept.includes('.'+ext), '文件选择器未声明支持 '+ext+': '+accept);
            await chooser.setFiles(path.join(process.argv[3],'晨光.'+ext));
            await page.waitForFunction(old=>{
                const stage = vm.runtime.getTargetForStage();
                const boat = vm.runtime.targets.find(t=>t.getName()==='信舟');
                return stage && stage.id!==old && boat && boat.blocks.getScripts().length>=2;
            },previous);
            for (const [action,day] of [['flag',false],['space',true],['space',false],['space',true],['flag',false]]) {
                if (action==='flag') await page.locator('img[class*="green-flag"]').first().click();
                else await page.keyboard.press('Space');
                await page.waitForFunction(day=>{
                    const boat = vm.runtime.targets.find(t=>t.getName()==='信舟');
                    const stage = vm.runtime.getTargetForStage();
                    return boat?.x===(day?128:-144) && boat.y===-58 && stage.getCostumes()[stage.currentCostume].name===(day?'清晨(东)':'夜航(西)');
                },day,{timeout:5000});
                const frame = await page.evaluate(async day=>{
                    const png = await new Promise(resolve=>vm.renderer.requestSnapshot(resolve));
                    const image = new Image();
                    image.src = png;
                    await image.decode();
                    const canvas = document.createElement('canvas');
                    canvas.width=480; canvas.height=360;
                    const ctx = canvas.getContext('2d');
                    ctx.drawImage(image,0,0,480,360);
                    const pixel = (x,y)=>Array.from(ctx.getImageData(x,y,1,1).data);
                    return {sky:pixel(220,18),hull:pixel(day?368:96,241),png:canvas.toDataURL()};
                },day);
                assert.ok(day ? frame.sky[1]>150 : frame.sky[1]<100,JSON.stringify(frame.sky));
                assert.ok(frame.hull[0]>190 && frame.hull[1]<160,JSON.stringify(frame.hull));
                if (frames.has(day)) assert.ok(frames.get(day)===frame.png,'画面与首次显示不一致：'+ext+' '+action);
                else frames.set(day,frame.png);
                if (process.argv[4]) fs.writeFileSync(path.join(process.argv[4],day?'day.png':'night.png'),Buffer.from(frame.png.split(',')[1],'base64'));
            }
            console.log(ext,'晨光昼夜、船体、往返和重开通过');
        }
    } finally { await browser.close(); }
}
check().catch(error=>{console.error(error);process.exitCode=1;});

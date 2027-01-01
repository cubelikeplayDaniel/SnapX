const {chromium} = require('playwright');
const assert = require('node:assert/strict');
const path = require('node:path');

async function play(page, format) {
    const file = path.join(process.argv[3], title + '.' + format);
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
    const meter = title === '载重表';
    const battery = title === '蓄电调度';
    const sprite = battery ? '电量 指针' : meter ? '游标' : '信标';
    await page.waitForFunction(name => vm.runtime.targets.some(t=>t.getName()===name),sprite);
    if (format==='snapx') await page.waitForFunction(name=>window._snapxCurrentEditor.editor.getValue().includes(name),battery?'函数 结余':meter?'校准':'清单');
    const flag = page.locator('img[class*="green-flag"]').first();
    if (battery) {
        for (const [phase,key,charge] of [['start',null,0],['boost','Space',7],['restore','r',0],['again','Space',7],['restart',null,0]]) {
            if (key) await page.keyboard.press(key);
            else await flag.click();
            const x = charge*34-170;
            await page.waitForFunction(({sprite,x,charge})=>{
                const target = vm.runtime.targets.find(t=>t.getName()===sprite);
                const vars = Object.values(vm.runtime.getTargetForStage().variables);
                const curve = vars.find(v=>v.name==='曲线')?.value;
                const labels = Array.from(document.querySelectorAll('[class*="monitor_value_"]'),
                    node=>node.parentElement.innerText.replace(/\s/g,''));
                return target?.x===x && target.y===0 && target.visible && labels.includes('电量'+charge) &&
                    JSON.stringify(curve)===JSON.stringify([9,10,3,charge]);
            },{sprite,x,charge});
            const clip = await page.evaluate(()=>vm.runtime.renderer.canvas.getBoundingClientRect().toJSON());
            const shot = await page.screenshot({clip,path:path.join(process.argv[3],format+'-'+phase+'.png')});
            const pixels = await page.evaluate(async ({png,x})=>{
                const image = new Image();
                image.src='data:image/png;base64,'+png;
                await image.decode();
                const canvas = document.createElement('canvas');
                canvas.width=480; canvas.height=360;
                const ctx = canvas.getContext('2d');
                ctx.drawImage(image,0,0,480,360);
                const sample = (u,v)=>Array.from(ctx.getImageData(u,v,1,1).data).slice(0,3);
                return [sample(240+x,180),sample(x===68?70:308,180),sample(240,250)];
            },{png:shot.toString('base64'),x});
            console.log(title,format,phase,charge,x,pixels);
            const colors = [[255,212,107],[84,220,194],[16,33,56]];
            pixels.forEach((p,i)=>assert.ok(p.every((v,c)=>Math.abs(v-colors[i][c])<30),
                `${format} ${phase} ${['指针','原位置轨道','背景'][i]}颜色异常：${p}`));
        }
        return;
    }
    async function verify(x, phase) {
        await page.waitForFunction(({x,meter,sprite})=>{
            const target = vm.runtime.targets.find(t=>t.getName()===sprite);
            const values = Object.values(vm.runtime.getTargetForStage().variables);
            const rows = values.find(v=>v.name===(meter?'校准':'明细'))?.value;
            if (!target || target.x!==x || target.y!==(meter?-18:9) || !rows) return false;
            if (meter) {
                const labels = Array.from(document.querySelectorAll('[class*="monitor_value_"]'),
                    node=>node.parentElement.innerText.replace(/\s/g,''));
                return rows.length===4 && rows[0]==='' && rows.slice(1).map(Number).join(',')==='0,24,30' &&
                    labels.includes('载重12') && labels.includes('读数24');
            }
            return rows.join(',')==='6,'+x+',9' && document.body.innerText.includes('明细') &&
                vm.runtime.getMonitorState().valueSeq().some(m=>m.get('visible') && m.get('opcode')==='data_listcontents' &&
                    String(m.get('value'))===rows.join(','));
        },{x,meter,sprite});
        const clip = await page.evaluate(()=>vm.runtime.renderer.canvas.getBoundingClientRect().toJSON());
        assert.ok(clip.width>0 && clip.height>0);
        const shot = await page.screenshot({clip,path:path.join(process.argv[3],format+'-'+phase+'.png')});
        const rgb = await page.evaluate(async ({png,x,meter})=>{
            const image = new Image();
            image.src='data:image/png;base64,'+png;
            await image.decode();
            const canvas = document.createElement('canvas');
            canvas.width=480; canvas.height=360;
            const ctx = canvas.getContext('2d');
            ctx.drawImage(image,0,0,480,360);
            return Array.from(ctx.getImageData(240+x,meter?210:182,1,1).data);
        },{png:shot.toString('base64'),x,meter});
        console.log(title,format,phase,x,rgb);
        assert.ok(meter ? rgb[0]<90 && rgb[2]<120 : rgb[0]>130 && rgb[1]<120 && rgb[2]<110);
    }
    await flag.click();
    await verify(meter?108:27,'start');
    if (meter) {
        for (const n of [13,14,15,15,0,1]) {
            await page.keyboard.press(n===0?'r':'Space');
            await page.waitForFunction(load=>{
                const vars = Object.values(vm.runtime.getTargetForStage().variables);
                const get = name => vars.find(v=>v.name===name)?.value;
                const p = vm.runtime.targets.find(t=>t.getName()==='游标');
                return Number(get('载重'))===load && Number(get('读数'))===2*load && p?.x===24*load-180 &&
                    p.y===-18 && vm.runtime.threads.length===0;
            },n);
            console.log(format,'载重',n);
        }
    }
    if (!meter) {
        await page.keyboard.press('Space');
        await verify(10,'discount');
    }
    await flag.click();
    await page.waitForFunction(()=>vm.runtime.threads.length===0);
    await verify(meter?108:27,'reset');
}

const title = process.argv[4];
async function menuFirst(page, editBlock = false) {
    const file = path.join(process.argv[3],title+'.snapx');
    const fs = require('node:fs');
    const zip = require('../../scratch-gui/node_modules/jszip');
    const source = async name => (await zip.loadAsync(fs.readFileSync(name))).file('code.snapx').async('string');
    let expected = (await source(file)).replace('角色 游标','角色 "东港\\\\表\\"甲\\"//乙"');
    await page.goto(process.argv[2],{waitUntil:'domcontentloaded'});
    await page.waitForFunction(()=>window.vm?.runtime.targets.length>1);
    const menu = () => page.getByText(/^(文件|File)$/).first().click();
    await menu();
    const chooser = page.waitForEvent('filechooser');
    await page.getByText('打开 / 导入 .snapx 工程或脚本',{exact:false}).first().click();
    await (await chooser).setFiles(file);
    await page.waitForFunction(()=>vm.runtime.targets.some(t=>t.getName()==='游标'));
    await page.evaluate(()=>vm.renameSprite(vm.runtime.targets.find(t=>t.getName()==='游标').id,'东港\\表"甲"//乙'));
    if (editBlock) {
        await page.evaluate(()=>{
            const blocks = vm.runtime.targets.find(t=>t.getName()==='东港\\表"甲"//乙').blocks;
            const moves = Object.values(blocks._blocks).filter(b=>b.opcode==='motion_gotoxy' &&
                Number(blocks.getBlock(b.inputs.Y.block)?.fields.NUM?.value)===-18);
            const all = Object.values(blocks._blocks);
            const definitions = new Map(all.filter(b=>b.opcode==='procedures_definition').map(b=>
                [blocks.getBlock(b.inputs.custom_block.block).mutation.proccode,b.next]));
            const order = [];
            const visited = new Set();
            function walk(id) {
                while (id && !visited.has(id)) {
                    visited.add(id);
                    const b = blocks.getBlock(id);
                    if (moves.includes(b)) order.push(b);
                    if (b.opcode==='procedures_call') walk(definitions.get(b.mutation.proccode));
                    walk(b.inputs.SUBSTACK?.block);
                    walk(b.inputs.SUBSTACK2?.block);
                    id = b.next;
                }
            }
            for (const hat of all.filter(b=>b.opcode==='event_whenflagclicked')) walk(hat.id);
            if (!order.length) throw Error('绿旗没有可编辑的移动');
            const move = order.pop();
            const flagMoves = new Set([...order, move]);
            order.length = 0;
            visited.clear();
            for (const hat of all.filter(b=>b.opcode==='event_whenbroadcastreceived' && b.fields.BROADCAST_OPTION.value==='复位')) walk(hat.id);
            const resetMoves = new Set(order);
            order.length = 0;
            visited.clear();
            for (const hat of all.filter(b=>b.opcode==='event_whenkeypressed')) walk(hat.id);
            if ([...resetMoves].some(b=>flagMoves.has(b)) || order.some(b=>flagMoves.has(b) || resetMoves.has(b)) ||
                flagMoves.size+resetMoves.size+order.length!==moves.length) throw Error('移动与事件没有一一对应');
            const input = blocks.getBlock(move.inputs.Y.block);
            if (Number(input.fields.NUM.value)!==-18) throw Error('游标起始高度错误');
            blocks.blocklyListen({type:'change',element:'field',blockId:input.id,name:'NUM',oldValue:'-18',newValue:'-38'});
            if (Number(blocks.getBlock(input.id).fields.NUM.value)!==-38) throw Error('VM 未接受 Y 修改');
            vm.emitWorkspaceUpdate();
        });
        const last = expected.lastIndexOf(', -18)');
        assert.ok(last >= 0);
        expected = expected.slice(0,last) + expected.slice(last).replace(', -18)',', -38)');
        assert.ok(expected.includes(', -38)'));
        await page.getByRole('tab',{name:'SnapX',exact:true}).click();
        await page.waitForFunction(()=>window._snapxCurrentEditor?.editor &&
            (_snapxCurrentEditor.state.syncStatus==='同步冲突' || _snapxCurrentEditor.editor.getValue().includes(', -38)')));
        assert.equal(await page.evaluate(()=>_snapxCurrentEditor.state.syncStatus==='同步冲突' ? _snapxCurrentEditor.state.syncDetail : ''),'');
        assert.equal(await page.evaluate(()=>_snapxCurrentEditor.editor.getValue()),expected);
    }
    await menu();
    const download = page.waitForEvent('download');
    await page.getByText('保存为 .snapx 原生工程',{exact:false}).first().click();
    const saved = path.join(process.argv[3],editBlock?'菜单混合编辑.snapx':'菜单改名.snapx');
    await (await download).saveAs(saved);
    assert.equal(await source(saved),expected);
    if (editBlock) {
        await page.evaluate(async data=>{
            await SnapXArchive.loadSnapXIntoVm(Uint8Array.from(atob(data),c=>c.charCodeAt(0)),vm);
        },fs.readFileSync(saved,'base64'));
        assert.equal(await page.evaluate(()=>_snapxCurrentEditor.editor.getValue()),expected);
        await page.locator('img[class*="green-flag"]').first().click();
        await page.waitForFunction(()=>vm.runtime.targets.some(t=>t.getName()==='东港\\表"甲"//乙' && t.x===108 && t.y===-38));
        if (expected.includes('当 收到消息("复位")')) {
            await page.keyboard.press('r');
            await page.waitForFunction(()=>vm.runtime.targets.some(t=>t.getName()==='东港\\表"甲"//乙' && t.x===-180 && t.y===-18));
            await page.keyboard.press('Space');
            await page.waitForFunction(()=>vm.runtime.targets.some(t=>t.getName()==='东港\\表"甲"//乙' && t.x===-156 && t.y===-18));
            console.log('重开后复位和加重保持独立高度 -18');
        }
        console.log('混合编辑保存重开后游标 (108,-38)');
        return;
    }
    await page.getByRole('tab',{name:'SnapX',exact:true}).click();
    await page.waitForFunction(()=>!!window._snapxCurrentEditor?.editor);
    assert.equal(await page.evaluate(()=>_snapxCurrentEditor.editor.getValue()),expected);
    console.log('文件菜单先导入、改名、保存、首次切到源码通过');
}
async function delayedEditor(page) {
    const file = path.join(process.argv[3], title + '.snapx');
    let release;
    const pending = new Promise(resolve => { release = resolve; });
    const loader = '**/static/monaco/vs/loader.js';
    await page.route(loader, async route => {
        await pending;
        await route.continue();
    });
    try {
        await page.goto(process.argv[2], {waitUntil:'domcontentloaded'});
        await page.waitForFunction(() => window.vm?.runtime.targets.length > 1);
        await page.getByRole('tab',{name:'SnapX',exact:true}).click();
        await page.waitForFunction(() => !!window._snapxCurrentEditor);
        const expected = await page.evaluate(async data => {
            const {code} = await SnapXArchive.loadSnapXIntoVm(Uint8Array.from(atob(data), c=>c.charCodeAt(0)), vm);
            if (_snapxCurrentEditor.editor) throw Error('未延迟编辑器');
            const target = vm.runtime.targets.find(t=>t.getName()==='游标');
            vm.renameSprite(target.id,'移\\动"A"/*B*/');
            return code.replace('角色 游标', '角色 "移\\\\动\\"A\\"/*B*/"');
        },require('node:fs').readFileSync(file,'base64'));
        const download = page.waitForEvent('download');
        await page.getByText(/^(文件|File)$/).first().click();
        await page.getByText('保存为 .snapx 原生工程',{exact:false}).first().click();
        const saved = path.join(process.argv[3],'启动中另存.snapx');
        await (await download).saveAs(saved);
        const zip = await require('../../scratch-gui/node_modules/jszip').loadAsync(require('node:fs').readFileSync(saved));
        assert.equal(await zip.file('code.snapx').async('string'),expected);
        assert.equal(JSON.parse(await zip.file('manifest.json').async('string')).sprites[0].name,'移\\动"A"/*B*/');
        release();
        await page.waitForFunction(()=>!!window._snapxCurrentEditor?.editor);
        assert.ok(expected.includes('函数 刻度') && expected.includes(JSON.stringify('移\\动"A"/*B*/')));
        assert.equal(await page.evaluate(()=>_snapxCurrentEditor.editor.getValue()),expected);
        await page.evaluate(async data => {
            await SnapXArchive.loadSnapXIntoVm(Uint8Array.from(atob(data), c=>c.charCodeAt(0)), vm);
        },require('node:fs').readFileSync(saved,'base64'));
        assert.equal(await page.evaluate(()=>_snapxCurrentEditor.editor.getValue()),expected);
        await page.locator('img[class*="green-flag"]').first().click();
        await page.waitForFunction(()=>vm.runtime.targets.some(t=>t.getName()==='移\\动"A"/*B*/' && t.x===108) &&
            Object.values(vm.runtime.getTargetForStage().variables).some(v=>v.name==='读数' && Number(v.value)===24));
        console.log('延迟启动保留函数源码并合并改名');
    } finally {
        release();
        await page.unroute(loader);
    }
}
(async () => {
    const browser = await chromium.launch({channel:'chrome',headless:true,args:['--mute-audio']});
    try {
        const page = await browser.newPage({viewport:{width:1440,height:940}});
        page.setDefaultTimeout(10000);
        page.on('pageerror',error=>console.error('页面异常',error.message));
        page.on('dialog',async dialog=>{
            if (dialog.type()==='beforeunload') return dialog.accept();
            console.error('页面提示',dialog.message());
            await dialog.dismiss();
        });
        const origin = new URL(process.argv[2]).origin;
        await page.route(/^https?:/, route => new URL(route.request().url()).origin === origin ?
            route.continue() : route.abort());
        await page.addInitScript(() => { delete window.showOpenFilePicker; });
        for (const format of ['sb3','snapx']) await play(page,format);
        if (title === '载重表') await delayedEditor(page);
        if (title === '载重表') await menuFirst(page);
        if (title === '载重表') await menuFirst(page,true);
    } finally { await browser.close(); }
})().catch(error => { console.error(error); process.exitCode = 1; });

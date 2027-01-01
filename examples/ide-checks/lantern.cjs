const {chromium} = require('playwright');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const source = path.join(__dirname, '../lantern-lab');
const formats = ['sb3','snapx'];

async function play(browser, format, folder, increment = 1) {
    const page = await browser.newPage({viewport:{width:1400,height:900}});
    // Exercise the GUI uploader without opening an OS picker.
    await page.addInitScript(() => { delete window.showOpenFilePicker; });
    await page.goto(process.argv[2] || 'http://127.0.0.1:19858/editor.html', {waitUntil:'domcontentloaded'});
    await page.waitForFunction(() => window.vm?.runtime.targets.length > 1);
    const file = path.join(folder, `月渡三灯.${format}`);
    await page.getByText(/^(文件|File)$/).first().click({timeout:5000});
    const [chooser] = await Promise.all([
        page.waitForEvent('filechooser',{timeout:5000}),
        page.getByText(/从.*(电脑|计算机).*加载|从.*(电脑|计算机).*打开|Load from your computer/i).first().click({timeout:5000})
    ]);
    assert.ok((await chooser.element().getAttribute('accept')).split(',').includes('.'+format));
    await chooser.setFiles(file);
    await page.waitForFunction(() => vm.runtime.targets.some(t => t.getName() === '渡舟'));
    const flag = page.locator('img[class*="green-flag"]').first();
    const check = async (bits, steps, selected, won = 0) => {
        steps *= increment;
        await page.waitForTimeout(350);
        const actual = await page.evaluate(() => {
            const stage = vm.runtime.getTargetForStage();
            const val = name => Object.values(stage.variables).find(v => v.name === name).value;
            const sprite = name => vm.runtime.targets.find(t => t.getName() === name);
            const costume = t => t.getCostumes()[t.currentCostume].name;
            return [val('灯态').join(''), +val('步数'), +val('选灯'), +val('胜利'),
                ['左灯','中灯','右灯'].map(n => Number(costume(sprite(n)) === '明')).join(''),sprite('渡舟').x];
        });
        console.log(format,actual);
        assert.deepEqual(actual,[bits,steps,selected,won,bits,won ? 0 : (selected-2)*132]);
        const label = page.getByText('步数',{exact:true}).first();
        await label.waitFor({state:'visible',timeout:2500});
        assert.equal((await label.locator('..').innerText()).replace(/\s/g,''), `步数${steps}`);
    };
    const shot = async state => {
        const clip = await page.evaluate(() => vm.runtime.renderer.canvas.getBoundingClientRect().toJSON());
        await page.screenshot({clip,path:`/tmp/lantern-${format}-${state}.png`});
    };
    const key = k => page.keyboard.press(k,{delay:90});
    await flag.click();
    await check('101',0,1);
    await shot('start');
    await key('ArrowLeft');
    await check('101',0,3);
    await key('ArrowRight');
    await key('Space');
    await check('011',1,1);
    await key('ArrowRight');
    await key('Space');
    await check('100',2,2);
    await key('ArrowRight');
    await key('Space');
    await check('111',3,3,1);
    await shot('win');
    await key('Space');
    await check('111',3,3,1);
    await flag.click();
    await check('101',0,1);
    await page.close();
}

async function roundtrip(browser) {
    const {execFileSync} = require('node:child_process');
    const temp = fs.mkdtempSync(path.join(require('node:os').tmpdir(),'snapx-lantern-'));
    const cli = (...args) => execFileSync(process.execPath,
        [path.join(__dirname,'../../scratch-gui/snapx-project.mjs'),...args], {stdio:'inherit'});
    const read = (file, entry) => execFileSync('unzip',['-p',file,entry]);
    const {targets} = JSON.parse(fs.readFileSync(path.join(source,'project.json'),'utf8'));
    const initial = path.join(temp,'initial');
    console.log('临时工程',temp);
    cli('build',source,initial);
    const baseline = JSON.parse(read(path.join(initial,'月渡三灯.sb3'),'project.json'));
    assert.ok(baseline.monitors.some(m => m.params.VARIABLE === '步数' && !m.visible));
    for (const input of formats) {
        const unpacked = path.join(temp,input);
        const output = path.join(temp,input+'-built');
        cli('unpack',path.join(initial,`月渡三灯.${input}`),unpacked);
        cli('build',unpacked,output);
        for (const format of formats) {
            console.log(`${input} -> ${format}`);
            const file = path.join(output,`月渡三灯.${format}`);
            const native = format === 'sb3';
            const scene = JSON.parse(read(file,native ? 'project.json' : 'scene.json'));
            assert.deepEqual(scene.monitors,baseline.monitors);
            assert.equal(scene.targets.length,targets.length);
            for (const [index,expected] of targets.entries()) {
                const actual = scene.targets[index];
                assert.equal(actual.name,expected.name);
                assert.equal(actual.layerOrder,index);
                assert.equal(actual.costumes.length,expected.costumes.length);
                for (const [i,costume] of expected.costumes.entries()) {
                    const stored = actual.costumes[i];
                    for (const field of ['name','rotationCenterX','rotationCenterY']) {
                        assert.equal(stored[field],costume[field],`${actual.name}: ${field}`);
                    }
                    const bytes = read(file,(native ? '' : 'assets/') + stored.md5ext);
                    assert.ok(bytes.equals(fs.readFileSync(path.join(source,costume.file))),costume.file);
                }
            }
            await play(browser,format,output);
        }
        // Distinct edits catch a stale block snapshot or a mix-up between inputs.
        const main = path.join(unpacked,'main.snapx');
        const code = fs.readFileSync(main,'utf8');
        const increment = input === 'sb3' ? 2 : 3;
        const change = n => input === 'sb3' ? `改变变量("步数", ${n})` : `步数 += ${n}`;
        assert.equal(code.split(change(1)).length,2,'应恰有一处步数增量');
        fs.writeFileSync(main,code.replace(change(1),change(increment)));
        const edited = path.join(temp,input+'-edited');
        cli('build',unpacked,edited);
        for (const format of formats) {
            console.log(`${input} +${increment} -> ${format}`);
            const file = path.join(edited,`月渡三灯.${format}`);
            const scene = JSON.parse(read(file,format === 'sb3' ? 'project.json' : 'scene.json'));
            const boat = scene.targets.find(t => t.name === '渡舟');
            const changes = Object.values(boat.blocks).filter(b => b.opcode === 'data_changevariableby' &&
                b.fields.VARIABLE[0] === '步数');
            assert.equal(changes.length,1);
            assert.equal(Number(changes[0].inputs.VALUE[1][1]),increment,'原生积木未采用新步数');
            assert.deepEqual(scene.monitors,baseline.monitors);
            await play(browser,format,edited,increment);
        }
    }
    fs.rmSync(temp,{recursive:true});
}

(async () => {
    const browser = await chromium.launch({channel:'chrome',headless:true});
    try {
        if (process.argv[3] === '--roundtrip') await roundtrip(browser);
        else for (const format of formats) await play(browser,format,process.argv[3] || path.join(source,'native'));
    } finally { await browser.close(); }
})().catch(error => {console.error(error); process.exitCode = 1;});

// Run against a local GOI v1.4 SB3. Keep assets and scene metadata identical across trials.
const {chromium} = require('playwright');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const gui = require('node:module').createRequire(require.resolve('../../scratch-gui/package.json'));
const Zip = gui('jszip');
const VM = gui('scratch-vm');

async function rebuild(input, useFormatting) {
    const {SnapXAstBridge: bridge} = await import('../../scratch-gui/src/lib/snapx/snapx-ast-bridge.js');
    const zip = await Zip.loadAsync(input);
    const project = JSON.parse(await zip.file('project.json').async('string'));
    const vm = new VM();
    try {
        await vm.loadProject(input);
        const old = vm.runtime.targets.map(t => t.blocks._blocks);
        const {formatSnapXCode} = await import('../../scratch-gui/src/lib/snapx/snapx-formatter.js');
        const source = bridge.projectToDsl(vm);
        const formatted = formatSnapXCode(source);
        const twice = formatSnapXCode(formatted);
        if (twice !== formatted) {
            const lines = twice.split('\n');
            const i = formatted.split('\n').findIndex((line,n)=>line!==lines[n]);
            throw new Error('GOI 重复格式化不一致: ' + i + ' ' + JSON.stringify(lines.slice(i-1,i+2)).slice(0,180));
        }
        await bridge.applyDslToProject(vm, useFormatting ? formatted : source);
        const compiled = JSON.parse(vm.toJSON());
        for (const [i,target] of project.targets.entries()) {
            const next = compiled.targets.find(t => t.name === target.name);
            assert.ok(next, target.name);
            assert.notEqual(vm.runtime.targets[i].blocks._blocks,old[i],target.name);
            for (const key of ['blocks','comments','variables','lists','broadcasts']) target[key] = next[key];
        }
        zip.file('project.json', JSON.stringify(project));
        return {bytes:await zip.generateAsync({type:'nodebuffer'}), source:bridge.projectToDsl(vm)};
    } finally { vm.quit(); }
}

async function trial(page, input, isSnapX) {
    const editor = new URL(process.env.SNAPX_IDE_URL || 'http://127.0.0.1:19858/editor.html');
    editor.search = '?fps=60&hqpen&clones=1000&offscreen&limitless';
    await page.goto(editor.href,
        {waitUntil:'domcontentloaded'});
    await page.waitForFunction(() => window.vm?.runtime.targets.length > 1);
    await page.evaluate(async ({data,archive}) => {
        const bytes = Uint8Array.from(atob(data), c => c.charCodeAt(0));
        if (archive) await SnapXArchive.loadSnapXIntoVm(bytes,vm);
        else await vm.loadProject(bytes);
    },{data:input.toString('base64'),archive:isSnapX});
    // Keep random input comparable across formats without changing project blocks.
    // GUI and loader randomness outside the execution ticks stays independent.
    await page.evaluate(({seed,fixed}) => {
        const random = Math.random;
        let tick = 0;
        const origin = vm.runtime.currentMSecs;
        if (fixed) {
            // Keep repeated time reads in the same VM step identical.
            vm.runtime.updateCurrentMSecs = () => {
                vm.runtime.currentMSecs = origin + Math.round(tick * 1000 / 60);
            };
        }
        vm.runtime.on('PROJECT_START', () => { tick = 0; });
        vm.runtime.on('BEFORE_EXECUTE', () => {
            let state = (seed + Math.imul(++tick, 0x9e3779b9)) >>> 0;
            if (fixed) vm.runtime.updateCurrentMSecs();
            Math.random = () => {
                state = (Math.imul(state, 1664525) + 1013904223) >>> 0;
                return state / 4294967296;
            };
        });
        vm.runtime.on('AFTER_EXECUTE', () => { Math.random = random; });
    }, {seed:Number(process.env.SNAPX_GOI_SEED || 20261215), fixed:process.env.SNAPX_GOI_FIXED_CLOCK === '1'});
    await page.evaluate(() => {
        window.goiFrames = new Promise((resolve,reject) => {
        const runtime = vm.runtime;
        const frames = [];
        const fade = [];
        let tick = 0, ready = 0, play = 0;
        const stop = () => {
            runtime.removeListener('PROJECT_START', start);
            runtime.removeListener('AFTER_EXECUTE', capture);
            clearTimeout(timeout);
        };
        const capture = () => {
            tick++;
            const player = runtime.targets.find(t => t.getName() === 'Player');
            const menu = runtime.targets.find(t => t.getName() === 'Splash' && t.visible &&
                t.getCostumes()[t.currentCostume]?.name === 'New Game');
            if (menu && !ready) ready = tick;
            const age = tick - ready;
            if (ready && age > 64 && !menu && !play && (Math.round(player.x) !== -3 || Math.round(player.y) !== -25)) play = tick;
            const step = tick - play;
            if (play && step <= 90) {
                const splash = runtime.targets.find(t => t.getName() === 'Splash' && t.visible && t.currentCostume === 11);
                fade.push({step, ghost:splash?.effects.ghost, time:performance.now(), clock:runtime.currentMSecs});
            }
            vm.postIOData('mouse',{canvasWidth:480,canvasHeight:360,
                x:play ? 240 + 125*Math.cos(step/12) : 285, y:play ? 180 + 100*Math.sin(step/12) : 210,
                isDown:Boolean(ready && age >= 60 && age < 68)});
            if (!play || ![60,90,120].includes(step)) return;
            const actors = runtime.targets.filter(t => ['Player','Head','Hammer','limbs'].includes(t.getName()));
            const state = actors.map(t => [t.getName(),t.visible,t.x,t.y,t.direction,t.size,t.currentCostume]);
            const renderer = vm.renderer;
            const snapshot = () => { renderer.draw(); return renderer.canvas.toDataURL(); };
            const image = snapshot();
            // Diagnostic render only; restore drawable visibility before the next VM tick.
            const without = (...names) => {
                const layer = runtime.targets.filter(t => t.visible && names.includes(t.getName()));
                try {
                    for (const t of layer) renderer.updateDrawableVisible(t.drawableID,false);
                    return snapshot();
                } finally {
                    for (const t of layer) renderer.updateDrawableVisible(t.drawableID,true);
                    renderer.draw();
                }
            };
            const layers = {};
            for (const t of runtime.targets.filter(t => t.visible && !t.isStage)) {
                const name = t.getName();
                if (!layers[name]) layers[name] = [];
                layers[name].push([t.currentCostume,t.x,t.y,t.direction,t.size,{...t.effects}]);
            }
            frames.push({step,tick,ready,play,state,image,layers,fade:step===90 ? fade : undefined,noTimer:without('Timer'),noWater:without('Water'),
                noSplash:without('Water','Splash')});
            if (step === 120) {stop(); resolve(frames);}
        };
        const timeout = setTimeout(() => {stop(); reject(Error('No gameplay: '+JSON.stringify({tick,ready,play})));},20000);
        const start = () => runtime.on('AFTER_EXECUTE',capture);
        runtime.once('PROJECT_START',start);
        });
    });
    await page.locator('img[class*="green-flag"]').first().click();
    return page.evaluate(() => window.goiFrames);
}

async function main() {
    const input = process.argv[2];
    const original = fs.readFileSync(input);
    const candidate = process.argv[3];
    const path = require('node:path');
    const temp = fs.mkdtempSync(path.join(require('node:os').tmpdir(),'snapx-goi-'));
    try {
        const outputs = [];
        if (candidate && candidate !== '--compiler') {
            outputs.push([candidate,fs.readFileSync(candidate)]);
        } else {
            // Keep the full compiler check: unchanged directory builds may reuse a block snapshot.
            const direct = await rebuild(original,false);
            const formatted = await rebuild(original,true);
            const expected = direct.source.split('\n');
            const actual = formatted.source.split('\n');
            for (let i = 0; i < Math.max(expected.length,actual.length); i++) {
                assert.equal(actual[i],expected[i],'GOI 格式化改变了编译后积木的反编译结果，第 ' + (i+1) + ' 行');
            }
            console.log('Matching reconstructed source lines:',expected.length);
            outputs.push(['compiler',direct.bytes],['formatted',formatted.bytes]);
            if (!candidate) {
                const {project} = await import('../../scratch-gui/snapx-project.mjs');
                const source = path.join(temp,'source');
                const release = path.join(temp,'release');
                await project('unpack',input,source);
                await project('build',source,release);
                for (const ext of ['.sb3','.snapx']) {
                    const files = fs.readdirSync(release).filter(name => name.endsWith(ext));
                    assert.equal(files.length,1,'Expected one output: ' + ext);
                    outputs.push([ext,fs.readFileSync(path.join(release,files[0]))]);
                }
            }
        }
        const browser = await chromium.launch({channel:'chrome',headless:true,args:['--mute-audio']});
        try {
            const page = await browser.newPage({viewport:{width:1440,height:900}});
            const controls = [await sample(page,original,false),await sample(page,original,false)];
            for (const [name,bytes] of outputs) {
                console.log('Checking',name);
                await compare(page,original,bytes,controls);
            }
        } finally {await browser.close();}
    } finally {fs.rmSync(temp,{recursive:true,force:true});}
}

async function sample(page,file,isSnapX) {
    const frames = await trial(page,file,isSnapX);
    console.log('VM ticks: menu, play, samples',frames[0].ready,frames[0].play,frames.map(f=>f.tick));
    const fade = frames.find(f => f.step === 90).fade;
    if (process.env.SNAPX_GOI_FIXED_CLOCK === '1') {
        for (const point of fade) assert.ok(Math.abs(point.clock - fade[0].clock - point.step*1000/60) <= 1,
            'Fixed clock not active at step ' + point.step);
    }
    const ramp = fade.filter(f => f.ghost > 0 && f.ghost < 100);
    console.log('Splash fade', {start:ramp[0]?.step, end:ramp.at(-1)?.step,
        elapsedToFirstMs:Math.round(ramp[0]?.time - fade[0].time), samples:ramp.length});
    assert.deepEqual(ramp.map(f=>f.ghost),Array.from({length:49},(_,i)=>2*(i+1)), 'Splash fade increments');
    assert.equal(ramp.at(-1).step-ramp[0].step,48,'Interrupted Splash fade');
    assert.equal(fade[ramp.at(-1).step+1]?.ghost,100,'Incomplete Splash fade');
    assert.equal(new Set(frames.map(f=>f.image)).size,3,'Static scene');
    assert.equal(new Set(frames.map(f=>JSON.stringify(f.state))).size,3,'Static actors');
    return frames;
}

async function compare(page,original,rebuilt,controls) {
    const [source, output] = await Promise.all([Zip.loadAsync(original), Zip.loadAsync(rebuilt)]);
    const isSnapX = Boolean(output.file('scene.json') && output.file('code.snapx'));
    const readProject = async (zip,key) => JSON.parse(await zip.file(key).async('string'));
    const before = await readProject(source,'project.json');
    const after = await readProject(output,isSnapX ? 'scene.json' : 'project.json');
    const layers = scene => scene.targets.map(t=>[t.name,t.layerOrder]);
    assert.deepEqual(layers(after),layers(before),'Target order or layerOrder changed');
    const assets = project => project.targets.flatMap(t => [...t.costumes,...t.sounds].map(asset =>
        [t.name,asset.name,asset.md5ext || asset.assetId + '.' + asset.dataFormat]));
    const expected = assets(before);
    assert.deepEqual(assets(after),expected,'Costume or sound references changed');
    const names = new Set(expected.map(ref => ref[2]));
    for (const name of names) {
        const entry = output.file(isSnapX ? 'assets/' + name : name);
        assert.ok(entry,'Missing asset: ' + name);
        assert.ok((await source.file(name).async('nodebuffer')).equals(await entry.async('nodebuffer')),
            'Changed asset: ' + name);
    }
    console.log('Verified asset references:',expected.length,'unique files:',names.size);
    const runs = [...controls,await sample(page,rebuilt,isSnapX)];
    const report = await page.evaluate(async runs => {
        const canvas = document.createElement('canvas');
        const ctx = canvas.getContext('2d');
        async function pixels(url) {
            const img = new Image();
            img.src = url;
            await img.decode();
            canvas.width = img.width;
            canvas.height = img.height;
            ctx.drawImage(img,0,0);
            return new Uint32Array(ctx.getImageData(0,0,img.width,img.height).data.buffer);
        }
        function diff(a,b) {
            const w = canvas.width;
            if (a.length !== b.length || a.length !== w * canvas.height) throw Error('Frame dimensions differ');
            let count = 0, left = w, top = canvas.height, right = 0, bottom = 0;
            for (let i=0;i<a.length;i++) if (a[i] !== b[i]) {
                count++;
                const x = i%w, y = Math.floor(i/w);
                left = Math.min(left,x); top = Math.min(top,y);
                right = Math.max(right,x); bottom = Math.max(bottom,y);
            }
            return count ? {count,bounds:[left,top,right,bottom]} : 0;
        }
        const rows = [];
        let probe;
        for (let i=0;i<runs[0].length;i++) {
            const frames = runs.map(r=>r[i]);
            const row = {step:frames[0].step,waterVisible:frames.map(f=>f.image!==f.noWater)};
            row.headCostumes = frames.map(f=>f.state.find(actor=>actor[0]==='Head')?.[6]);
            const names = new Set(frames.flatMap(f => Object.keys(f.layers)));
            row.changedLayers = frames.slice(1).map(f => [...names].filter(name =>
                JSON.stringify(f.layers[name]) !== JSON.stringify(frames[0].layers[name])));
            row.splash = frames.map(f => f.layers.Splash?.map(s => [s[0],s[5].ghost]) || []);
            for (const key of ['image','noTimer','noWater','noSplash']) {
                const [a,b,c] = await Promise.all(frames.map(f=>pixels(f[key])));
                if (!probe && key === 'noSplash') {
                    // Pixel probe on a copy only; never alter the captured runs.
                    const copy = a.slice();
                    copy[canvas.width + 2] ^= 1;
                    probe = diff(a,copy);
                }
                row[key] = {control:diff(a,b),converted:diff(a,c)};
            }
            rows.push(row);
        }
        return {size:[canvas.width,canvas.height],rows,probe};
    },runs);
    console.log(JSON.stringify(report));
    try {
        verifyFrames(report, runs);
    } catch (error) {
        const path = require('node:path');
        const dir = fs.mkdtempSync(path.join(require('node:os').tmpdir(), 'snapx-frame-diff-'));
        const samples = runs.map((frames, index) => frames.map(frame => {
            const {step, tick, ready, play, state, layers} = frame;
            const label = ['native-a','native-b','converted'][index];
            for (const key of ['image','noTimer','noWater','noSplash']) {
                const name = [label, step, key].join('-') + '.png';
                fs.writeFileSync(path.join(dir,name), Buffer.from(frame[key].split(',')[1], 'base64'));
            }
            return {label, step, tick, ready, play, state, layers, fade:frame.fade};
        }));
        fs.writeFileSync(path.join(dir,'frames.json'), JSON.stringify({report,samples},null,2));
        console.error('GOI frame evidence:', dir);
        throw error;
    }
}

function verifyFrames(report, runs) {
    const fixed = process.env.SNAPX_GOI_FIXED_CLOCK === '1';
    const timing = frames => frames.map(({ready,play,tick})=>[ready,play,tick]);
    for (const run of runs) {
        if (fixed) assert.deepEqual(timing(run),timing(runs[0]),'Fixed clock: VM ticks differ');
        assert.ok(run[0].ready > 0 && run[0].play > run[0].ready);
        assert.deepEqual(run.map(f=>f.tick-run[0].play),[60,90,120]);
    }
    assert.deepEqual(report.probe,{count:1,bounds:[2,1,2,1]},'Pixel probe failed');
    assert.deepEqual(report.rows.map(row=>row.step),[60,90,120]);
    for (const row of report.rows) {
        const label = 'GOI step ' + row.step;
        if (fixed) {
            assert.equal(row.image.control,0,label + ': fixed-clock native frames differ');
            assert.equal(row.image.converted,0,label + ': fixed-clock full frame changed');
        }
        const [first, second, converted] = row.waterVisible;
        if (first === second) {
            assert.equal(converted, first, label + ': Water visibility changed');
        }
        assert.equal(row.noSplash.control,0,label + ': native runs disagree outside Water and Splash');
        assert.equal(row.noSplash.converted,0,label + ': rebuilt image differs outside Water and Splash');
        if (row.splash.every(s => JSON.stringify(s) === JSON.stringify(row.splash[0]))) {
            assert.equal(row.noWater.control,0,label + ': native runs disagree at matched fade');
            assert.equal(row.noWater.converted,0,label + ': rebuilt image differs at matched fade');
        }
    }
    for (const run of runs.slice(1)) assert.deepEqual(run.map(f=>f.state),runs[0].map(f=>f.state));
}
main().catch(error => {console.error(error);process.exitCode = 1;});

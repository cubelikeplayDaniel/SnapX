const {chromium} = require('playwright');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const os = require('node:os');

async function check(page, folder) {
    const {project} = await import('../../scratch-gui/snapx-project.mjs');
    const src = path.join(folder, '试飞');
    const out = path.join(folder, 'out');
    await project('init', src);
    await project('build', src, out);
    const original = path.join(out, '试飞.sb3');
    const open = file => page.evaluate(async data => {
        await SnapXArchive.loadSnapXIntoVm(Uint8Array.from(atob(data), c => c.charCodeAt(0)), vm);
    }, fs.readFileSync(file, 'base64'));
    const tab = name => page.getByRole('tab', {name, exact:true}).click();
    const sourceHas = text => page.waitForFunction(s => window._snapxCurrentEditor?.editor?.getValue().includes(s), text);
    const flag = () => page.locator('img[class*="green-flag"]').first().click();
    await page.goto(process.argv[2] || 'http://127.0.0.1:19858/editor.html', {waitUntil:'domcontentloaded'});
    await page.waitForFunction(() => window.vm?.runtime.targets.length > 1);
    async function checkLiteralData() {
        await open(original);
        await tab('SnapX');
        await sourceHas('移到([起点], 0)');
        const text = '甲与乙   如果(   )';
        await page.evaluate(value=>{
            const editor = _snapxCurrentEditor.editor;
            editor.setValue(editor.getValue().replace('移到([起点], 0)', '起点=' + JSON.stringify(value) + '\n        移到(58,9)'));
        },text);
        await page.getByText('格式化',{exact:true}).first().click();
        await sourceHas(JSON.stringify(text));
        await tab('代码');
        await page.waitForFunction(value=>Object.values(vm.runtime.targets[1].blocks._blocks)
            .some(b=>b.fields.TEXT?.value===value),text);
        await flag();
        await page.waitForFunction(value=>vm.runtime.targets[1].x===58 && Object.values(vm.runtime.getTargetForStage().variables)
            .some(v=>v.name==='起点' && v.value===value),text);
        console.log('格式化后源码、积木与运行变量逐字相同');
        await open(original);
        await tab('SnapX');
        await sourceHas('移到([起点], 0)');
        const name = '甲与乙  合计';
        await page.evaluate(value=>{
            const editor = _snapxCurrentEditor.editor;
            editor.setValue(editor.getValue().replaceAll('起点',value).replace('], 0)','],17)'));
        },name);
        await page.getByText('格式化',{exact:true}).first().click();
        await sourceHas('移到([' + name + '], 17)');
        await tab('代码');
        await page.waitForFunction(value=>{
            const blocks = vm.runtime.targets[1].blocks._blocks;
            const move = Object.values(blocks).find(b=>b.opcode==='motion_gotoxy');
            const field = blocks[move?.inputs.X.block]?.fields.VARIABLE;
            return field?.value===value && vm.runtime.getTargetForStage().variables[field.id]?.name===value;
        },name,{timeout:5000});
        await flag();
        await page.waitForFunction(()=>vm.runtime.targets[1].x===36 && vm.runtime.targets[1].y===17,{},{timeout:5000});
        console.log('格式化后变量引用 ID 与舞台声明一致，运行位置 (36,17)');
        await open(original);
        await tab('SnapX');
        await sourceHas('移到([起点], 0)');
        await page.evaluate(()=>{
            const editor = _snapxCurrentEditor.editor;
            editor.setValue(editor.getValue().replaceAll('起点','甲与乙').replace('移到([甲与乙], 0)',
                '甲与乙=40\n        甲与乙+=7\n        移到([甲与乙],0)'));
        });
        await page.getByText('格式化',{exact:true}).first().click();
        await sourceHas('甲与乙 += 7');
        await tab('代码');
        await page.waitForFunction(()=>{
            const blocks = Object.values(vm.runtime.targets[1].blocks._blocks);
            const variable = Object.values(vm.runtime.getTargetForStage().variables).find(v=>v.name==='甲与乙');
            return variable && ['data_setvariableto','data_changevariableby','data_variable'].every(op=>
                blocks.some(b=>b.opcode===op && b.fields.VARIABLE?.id===variable.id));
        },null,{timeout:5000});
        await flag();
        await page.waitForFunction(()=>vm.runtime.targets[1].x===47,null,{timeout:5000});
        console.log('格式化后赋值、累加、读取同一变量，绿旗 X=47');
    }
    async function checkFormatUndo() {
        await open(original);
        await tab('SnapX');
        await sourceHas('移到([起点], 0)');
        const initial = await page.evaluate(()=>_snapxCurrentEditor.editor.getValue());
        const edited = initial.replace('移到([起点], 0)','移到(71,     9)');
        await page.evaluate(text=>{
            const editor = _snapxCurrentEditor.editor;
            editor.executeEdits('test-input',[{range:editor.getModel().getFullModelRange(),text}]);
        },edited);
        await tab('代码');
        const waitForX = x => page.waitForFunction(value=>{
            const blocks = vm.runtime.targets[1].blocks._blocks;
            const move = Object.values(blocks).find(b=>b.opcode==='motion_gotoxy');
            return move && Number(blocks[move.inputs.X.block]?.fields.NUM?.value)===value;
        },x,{timeout:5000});
        await waitForX(71);
        const id = await page.evaluate(()=>Object.values(vm.runtime.targets[1].blocks._blocks).find(b=>b.opcode==='motion_gotoxy').id);
        const {x,y} = await page.locator(`[data-id="${id}"]`).first().boundingBox();
        await page.mouse.move(x+12,y+15);
        await page.mouse.down();
        await page.mouse.move(x+115,y+158,{steps:22});
        await page.mouse.up();
        await sourceHas('备用 {');
        await tab('SnapX');
        const read = ()=>page.evaluate(()=>_snapxCurrentEditor.editor.getValue());
        const dragged = await read();
        await page.getByText('格式化',{exact:true}).first().click();
        assert.notEqual(await read(),dragged);
        for (const expected of [dragged,edited,initial]) {
            await page.evaluate(()=>_snapxCurrentEditor.editor.focus());
            await page.keyboard.press(process.platform==='darwin'?'Meta+z':'Control+z');
            await page.waitForFunction(text=>_snapxCurrentEditor.editor.getValue()===text,expected,{timeout:3000});
        }
        await tab('代码');
        await page.waitForFunction(()=>{
            const blocks = vm.runtime.targets[1].blocks._blocks;
            const hat = Object.values(blocks).find(b=>b.opcode==='event_whenflagclicked');
            return blocks[blocks[hat?.next]?.inputs.X?.block]?.opcode==='data_variable';
        });
        await flag();
        await page.waitForFunction(()=>vm.runtime.targets[1].x===36 && vm.runtime.targets[1].y===0);
        console.log('格式化、拖动、源码编辑依次撤销，绿旗恢复 (36,0)');
    }
    async function checkDragUndo() {
        await open(original);
        await tab('SnapX');
        await sourceHas('移到([起点], 0)');
        await tab('代码');
        const id = await page.evaluate(() => Object.values(vm.runtime.targets[1].blocks._blocks)
            .find(b => b.opcode === 'motion_gotoxy').id);
        const block = page.locator(`[data-id="${id}"]`).first();
        await block.waitFor({state:'visible'});
        const {x,y} = await block.boundingBox();
        await page.mouse.move(x+12,y+15);
        await page.mouse.down();
        await page.mouse.move(x+115,y+158,{steps:22});
        await page.mouse.up();
        const detached = value => page.waitForFunction(({id,value}) => {
            const b = vm.runtime.targets[1].blocks._blocks[id];
            const source = _snapxCurrentEditor.editor.getValue();
            return b && b.topLevel === value && source.includes('备用 {') === value &&
                source.split('移到([起点], 0)').length === 2;
        }, {id,value}, {timeout:4000});
        await detached(true);
        await tab('SnapX');
        await sourceHas('备用 {');
        await page.evaluate(()=>{
            const editor = _snapxCurrentEditor.editor;
            editor.setValue(editor.getValue().replace('舞台 {','舞台 {\n    当 绿旗被点击 {\n        等待(0.1)\n        起点 += 7\n    }'));
        });
        await page.waitForFunction(()=>Object.values(vm.runtime.getTargetForStage().blocks._blocks)
            .some(b=>b.opcode==='data_changevariableby') && _snapxCurrentEditor.state.syncStatus==='已同步');
        await tab('代码');
        await page.keyboard.press('Control+z');
        await detached(false);
        await tab('SnapX');
        await tab('代码');
        await page.keyboard.press('Control+Shift+z');
        await detached(true);
        await page.keyboard.press('Control+z');
        await detached(false);
        await flag();
        await page.waitForFunction(()=>vm.runtime.targets[1].x===36);
        await page.waitForFunction(()=>Object.values(vm.runtime.getTargetForStage().variables)
            .some(v=>v.name==='起点' && Number(v.value)===43));
        console.log('跨舞台编译后角色拖动可撤销和重做，绿旗 X=36，舞台起点=43');
    }
    async function checkBrokenScene() {
        await open(original);
        await tab('SnapX');
        await sourceHas('角色 信标');
        const zip = await require('../../scratch-gui/node_modules/jszip').loadAsync(fs.readFileSync(path.join(out,'试飞.snapx')));
        const binding = await page.evaluateHandle(()=>{
            const handle = {name:'旧工程.sb3'};
            window._snapxCurrentEditor.props.onSetFileHandle(handle);
            return handle;
        });
        await page.waitForFunction(h=>window._snapxCurrentEditor.props.fileHandle===h,binding,{timeout:3000});
        try {
            const invalid = await require('../../scratch-gui/node_modules/jszip').loadAsync(fs.readFileSync(path.join(out,'试飞.snapx')));
            invalid.file('scene.json','{"targets":[]}');
            const rejected = page.waitForEvent('filechooser');
            await page.getByText('导入 .snapx',{exact:true}).click();
            await (await rejected).setFiles({name:'无效.snapx',mimeType:'application/zip',buffer:await invalid.generateAsync({type:'nodebuffer'})});
            await page.getByText(/targets 必须包含且仅包含一个舞台/).first().waitFor();
            assert.ok(await page.evaluate(h=>window._snapxCurrentEditor.props.fileHandle===h,binding));
            const accepted = page.waitForEvent('filechooser');
            await page.getByText('导入 .snapx',{exact:true}).click();
            await (await accepted).setFiles(path.join(out,'试飞.snapx'));
            await page.waitForFunction(()=>window._snapxCurrentEditor.props.fileHandle===null,null,{timeout:3500});
            console.log('面板导入失败保留保存目标，成功解除旧绑定');
        } finally {
            await page.evaluate(()=>window._snapxCurrentEditor.props.onSetFileHandle(null));
            await binding.dispose();
        }
        await open(original);
        await sourceHas('角色 信标');
        zip.file('scene.json','{"targets":[]}');
        const draft = await page.evaluate(() => {
            const editor = window._snapxCurrentEditor.editor;
            editor.setValue(editor.getValue() + '\n// 未保存的试飞草稿\n当 绿旗被点击 {');
            return [editor.getValue(),vm.runtime.targets.map(t=>t.id)];
        });
        const chooser = page.waitForEvent('filechooser');
        await page.getByText('导入 .snapx',{exact:true}).click();
        await (await chooser).setFiles({name:'坏包.snapx',mimeType:'application/zip',buffer:await zip.generateAsync({type:'nodebuffer'})});
        await page.getByText(/targets 必须包含且仅包含一个舞台/).first().waitFor();
        assert.deepEqual(await page.evaluate(()=>[window._snapxCurrentEditor.editor.getValue(),vm.runtime.targets.map(t=>t.id)]),draft);
        console.log('损坏场景导入已阻止，舞台、角色和未保存草稿保留');
        const incomplete = await require('../../scratch-gui/node_modules/jszip').loadAsync(fs.readFileSync(path.join(out,'试飞.snapx')));
        const metadata = JSON.parse(await incomplete.file('manifest.json').async('string'));
        delete metadata.blockSnapshot;
        incomplete.file('manifest.json',JSON.stringify(metadata));
        incomplete.file('code.snapx','舞台 {\n    当 绿旗被点击 {\n        等待(1)\n    }');
        const invalidSource = path.join(folder,'场景源码未闭合.snapx');
        fs.writeFileSync(invalidSource,await incomplete.generateAsync({type:'nodebuffer'}));
        await assert.rejects(open(invalidSource),/源码语法错误/);
        assert.deepEqual(await page.evaluate(()=>[window._snapxCurrentEditor.editor.getValue(),vm.runtime.targets.map(t=>t.id)]),draft);
        console.log('无积木快照的场景包拒绝未闭合源码，舞台 ID、角色 ID 和草稿不变');
        metadata.blockSnapshot = true;
        incomplete.file('manifest.json',JSON.stringify(metadata));
        const badSnapshot = path.join(folder,'快照源码未闭合.snapx');
        fs.writeFileSync(badSnapshot,await incomplete.generateAsync({type:'nodebuffer'}));
        await assert.rejects(open(badSnapshot),/源码语法错误.*第 4 行.*缺少.*大括号/);
        assert.deepEqual(await page.evaluate(()=>[window._snapxCurrentEditor.editor.getValue(),vm.runtime.targets.map(t=>t.id)]),draft);
        console.log('带积木快照的场景包拒绝未闭合源码，舞台 ID、角色 ID 和草稿不变');
        incomplete.file('code.snapx',"舞台 {\n}\n角色 信标 {\n    当 绿旗被点击 {\n        移到(100, 20\n    }\n}");
        fs.writeFileSync(badSnapshot,await incomplete.generateAsync({type:'nodebuffer'}));
        await assert.rejects(open(badSnapshot),/源码语法错误.*第 5 行.*圆括号/);
        assert.deepEqual(await page.evaluate(()=>[window._snapxCurrentEditor.editor.getValue(),vm.runtime.targets.map(t=>t.id)]),draft);
        console.log('快照表达式不完整时，原工程和草稿不变');
        incomplete.file('code.snapx','舞台 {\n}\n角色 "信标\\q" {\n}');
        fs.writeFileSync(badSnapshot,await incomplete.generateAsync({type:'nodebuffer'}));
        const blocks = () => page.evaluate(()=>vm.runtime.targets.map(t=>JSON.stringify(t.blocks._blocks)));
        const priorBlocks = await blocks();
        await assert.rejects(open(badSnapshot),/第 3 行.*角色声明无效/);
        assert.deepEqual(await page.evaluate(()=>[window._snapxCurrentEditor.editor.getValue(),vm.runtime.targets.map(t=>t.id)]),draft);
        assert.deepEqual(await blocks(),priorBlocks);
        console.log('快照角色声明损坏时保留当前舞台、草稿和积木');
        incomplete.file('code.snapx',"舞台 {\n}\n角色 信标 {\n}\n当 绿旗被点击 {\n    移到(99, 21)\n}");
        fs.writeFileSync(badSnapshot,await incomplete.generateAsync({type:'nodebuffer'}));
        await assert.rejects(open(badSnapshot),/源码语法错误.*第 5 行.*必须包含/);
        assert.deepEqual(await page.evaluate(()=>[window._snapxCurrentEditor.editor.getValue(),vm.runtime.targets.map(t=>t.id)]),draft);
        console.log('快照事件位于角色外，导入被阻止，原工程和草稿不变');
        const native = await require('../../scratch-gui/node_modules/jszip').loadAsync(fs.readFileSync(original));
        const scene = JSON.parse(await native.file('project.json').async('string'));
        native.remove(scene.targets[1].costumes[0].md5ext);
        const broken = path.join(folder,'缺少造型.sb3');
        fs.writeFileSync(broken,await native.generateAsync({type:'nodebuffer'}));
        await assert.rejects(open(broken),/信标\/星光 素材缺失或为空/);
        assert.deepEqual(await page.evaluate(()=>[window._snapxCurrentEditor.editor.getValue(),vm.runtime.targets.map(t=>t.id)]),draft);
        console.log('缺失造型的 SB3 未替换原工程和草稿');
        for (const ext of ['sb3','snapx']) {
            const archive = await require('../../scratch-gui/node_modules/jszip').loadAsync(fs.readFileSync(path.join(out,'试飞.'+ext)));
            const prefix = ext === 'sb3' ? '' : 'assets/';
            const manifest = JSON.parse(await archive.file(ext === 'sb3' ? 'project.json' : 'scene.json').async('string'));
            const sceneName = ext === 'sb3' ? 'project.json' : 'scene.json';
            const originalScene = JSON.stringify(manifest);
            for (const [key, value] of Object.entries({variables:null, lists:['轨迹',0], comments:null, broadcasts:[]})) {
                const invalid = JSON.parse(originalScene);
                invalid.targets[1][key] = {bad:value};
                archive.file(sceneName, JSON.stringify(invalid));
                const file = path.join(folder,`损坏-${key}.${ext}`);
                fs.writeFileSync(file,await archive.generateAsync({type:'nodebuffer'}));
                await assert.rejects(open(file), error=>error.message.includes(`targets[1].${key}[bad]`));
                assert.deepEqual(await page.evaluate(()=>[window._snapxCurrentEditor.editor.getValue(),vm.runtime.targets.map(t=>t.id)]),draft);
            }
            archive.file(sceneName,originalScene);
            console.log(ext,'变量、列表、注释和广播条目损坏时保留旧工程与草稿');
            const costume = manifest.targets[1].costumes[0];
            archive.file(prefix+costume.assetId+'.'+costume.dataFormat,'<html>not an SVG</html>');
            const bad = path.join(folder,'错误图片.'+ext);
            fs.writeFileSync(bad,await archive.generateAsync({type:'nodebuffer'}));
            await assert.rejects(open(bad),/信标\/星光.*图片内容/);
            assert.deepEqual(await page.evaluate(()=>[window._snapxCurrentEditor.editor.getValue(),vm.runtime.targets.map(t=>t.id)]),draft);
            console.log(ext,'错误图片已拒绝，原舞台和草稿未变');
            const png = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=','base64');
            png[png.indexOf('IDAT')+5] ^= 1;
            archive.remove(prefix+costume.assetId+'.'+costume.dataFormat);
            costume.dataFormat = 'png';
            costume.md5ext = costume.assetId+'.png';
            archive.file(prefix+costume.md5ext,png);
            archive.file(ext==='sb3'?'project.json':'scene.json',JSON.stringify(manifest));
            fs.writeFileSync(bad,await archive.generateAsync({type:'nodebuffer'}));
            await assert.rejects(open(bad),/信标\/星光.*PNG/);
            assert.deepEqual(await page.evaluate(()=>[window._snapxCurrentEditor.editor.getValue(),vm.runtime.targets.map(t=>t.id)]),draft);
            console.log(ext,'单字节损坏 PNG 已拒绝，原舞台和草稿未变');
        }
        for (const ext of ['sb3','snapx']) {
            await page.evaluate(() => {
                const sprite = vm.runtime.targets[1];
                sprite.setXY(93, 27);
                Object.values(vm.runtime.getTargetForStage().variables).find(v=>v.name==='起点').value = 71;
                vm.setEditingTarget(sprite.id);
                const load = vm.loadProject;
                vm.loadProject = async function (data) {
                    vm.loadProject = load;
                    await load.call(vm, data);
                    if (vm.runtime.targets[1] === sprite || vm.runtime.targets[1].x === 93) throw new Error('工程未替换');
                    const incoming = vm.runtime.getTargetForStage();
                    let rejected = false;
                    try {
                        await SnapXArchive.loadSnapXIntoVm(data, vm);
                    } catch (err) {
                        if (!err.message.includes('正在导入')) throw err;
                        rejected = true;
                    }
                    if (!rejected || incoming !== vm.runtime.getTargetForStage()) throw new Error('并发导入未被隔离');
                    throw new Error('模拟场景替换后失败');
                };
            });
            await assert.rejects(open(path.join(out,'试飞.'+ext)),/模拟场景替换后失败/);
            await page.waitForTimeout(800);
            assert.deepEqual(await page.evaluate(()=>[vm.editingTarget.getName(),vm.runtime.targets[1].x,
                vm.runtime.targets[1].y,_snapxCurrentEditor.editor.getValue()]),['信标',93,27,draft[0]]);
            const restored = await page.evaluate(()=>{
                const stage = vm.runtime.getTargetForStage();
                const start = Object.values(stage.variables).find(v=>v.name==='起点');
                const blocks = Object.values(vm.runtime.targets[1].blocks._blocks);
                return [Number(start.value),blocks.some(b=>b.fields.VARIABLE?.id===start.id),
                    blocks.some(b=>b.opcode==='event_whenflagclicked')];
            });
            assert.deepEqual(restored,[71,true,true]);
            await flag();
            const errorToast = page.getByText(/绿旗未启动：源码语法错误：第 [0-9]+ 行，第 [0-9]+ 列：/).first();
            await errorToast.waitFor({timeout:4000});
            assert.ok((await errorToast.innerText()).includes("指令 '当 绿旗被点击 {...' 必须包含在 '角色 角色名 { ... }' 或 '舞台 { ... }' 内部"));
            assert.deepEqual(await page.evaluate(()=>[vm.runtime.targets[1].x,vm.runtime.targets[1].y,
                _snapxCurrentEditor.editor.getValue()]),[93,27,draft[0]]);
            const fixed = draft[0].split('// 未保存的试飞草稿')[0].trimEnd().replace('移到([起点], 0)','移到(117, 29)');
            await page.evaluate(text=>_snapxCurrentEditor.editor.setValue(text),fixed);
            await flag();
            await page.waitForFunction(()=>vm.runtime.targets[1].x===117 && vm.runtime.targets[1].y===29,null,{timeout:4000});
            assert.ok(await page.evaluate(()=>Object.values(vm.runtime.targets[1].blocks._blocks)
                .some(b=>b.opcode==='math_number' && Number(b.fields.NUM?.value)===117)));
            await open(original);
            await sourceHas('移到([起点], 0)');
            await page.evaluate(text=>_snapxCurrentEditor.editor.setValue(text),draft[0]);
            console.log(ext,'替换后故障恢复，草稿、角色坐标和绿旗运行通过');
        }
    }
    async function checkLayers() {
        const folderPath = path.join(folder,'图层');
        await project('init',folderPath);
        const manifest = path.join(folderPath,'project.json');
        const config = JSON.parse(fs.readFileSync(manifest));
        const star = config.targets[1].costumes[0];
        const blue = 'assets/蓝星.svg';
        fs.writeFileSync(path.join(folderPath,blue),fs.readFileSync(path.join(folderPath,star.file),'utf8')
            .replace('#ffd576','#1678ff'));
        config.targets.push({name:'蓝星',costumes:[{...star,file:blue}]});
        config.sources.push('蓝星.snapx');
        fs.writeFileSync(path.join(folderPath,'蓝星.snapx'),'角色 蓝星 {\n    当 绿旗被点击 {\n        移到(36, 0)\n    }\n}\n');
        for (const layer of [1,2]) {
            config.targets[2].layerOrder = layer;
            fs.writeFileSync(manifest,JSON.stringify(config));
            const release = path.join(folder,'layers-' + layer);
            await project('build',folderPath,release);
            for (const ext of ['sb3','snapx']) {
                await open(path.join(release,'图层.' + ext));
                await flag();
                await page.waitForFunction(() => ['信标','蓝星'].every(name =>
                    vm.runtime.targets.find(t => t.getName() === name)?.x === 36));
                const rgba = await page.evaluate(async () => {
                    const canvas = document.createElement('canvas');
                    canvas.width = 480;
                    canvas.height = 360;
                    const ctx = canvas.getContext('2d');
                    const renderer = vm.renderer;
                    const img = new Image();
                    // Capture before the browser clears the WebGL drawing buffer.
                    img.src = await new Promise((resolve,reject) => {
                        const timeout = setTimeout(() => reject(Error('舞台截图超时')),5000);
                        renderer.requestSnapshot(url => {
                            clearTimeout(timeout);
                            resolve(url);
                        });
                        renderer.draw();
                    });
                    await img.decode();
                    ctx.drawImage(img,0,0,480,360);
                    return Array.from(ctx.getImageData(276,180,1,1).data);
                });
                console.log('舞台重叠像素',ext,layer,rgba);
                assert.deepEqual(rgba,layer === 1 ? [255,213,118,255] : [22,120,255,255],ext + ' 蓝星层级 ' + layer);
            }
        }
    }
    function adpcmTone() {
        // Each block starts at its predictor; zero deltas at index 0 hold it constant.
        const blocks = 16, stride = 256, frames = 505, rate = blocks * frames * 2;
        const bytes = Buffer.alloc(60 + blocks * stride);
        bytes.write('RIFF');
        bytes.writeUInt32LE(bytes.length - 8, 4);
        bytes.write('WAVEfmt ', 8);
        bytes.writeUInt32LE(20, 16);
        bytes.writeUInt16LE(17, 20);
        bytes.writeUInt16LE(1, 22);
        bytes.writeUInt32LE(rate, 24);
        bytes.writeUInt32LE(blocks * stride * 2, 28);
        bytes.writeUInt16LE(stride, 32);
        bytes.writeUInt16LE(4, 34);
        bytes.writeUInt16LE(2, 36);
        bytes.writeUInt16LE(frames, 38);
        bytes.write('fact', 40);
        bytes.writeUInt32LE(4, 44);
        bytes.writeUInt32LE(blocks * frames, 48);
        bytes.write('data', 52);
        bytes.writeUInt32LE(blocks * stride, 56);
        for (let i = 0; i < blocks; i++) bytes.writeInt16LE(i % 2 ? -16384 : 16384, 60 + i * stride);
        return bytes;
    }
    async function checkSound(codec) {
        const dir = path.join(folder, codec, '声音');
        fs.mkdirSync(path.dirname(dir));
        await project('init', dir);
        const manifest = path.join(dir, 'project.json');
        const config = JSON.parse(fs.readFileSync(manifest));
        config.targets[1].sounds = [{name:'短音', file:'assets/短音.wav'}, {name:'提示', file:'assets/提示.wav'}];
        fs.writeFileSync(manifest, JSON.stringify(config));
        const wav = require('../../scratch-gui/node_modules/wav-encoder');
        const tone = Float32Array.from({length:12000}, (_, i) => 0.5 * Math.sin(2*Math.PI*440*i/24000));
        fs.writeFileSync(path.join(dir,'assets/短音.wav'), Buffer.from(await wav.encode({sampleRate:24000, channelData:[tone.slice(0,2400)]})));
        fs.writeFileSync(path.join(dir,'assets/提示.wav'), codec === 'ADPCM' ? adpcmTone() :
            Buffer.from(await wav.encode({sampleRate:24000, channelData:[tone]})));
        fs.writeFileSync(path.join(dir,'信标.snapx'), `角色 信标 {
    当 绿旗被点击 {
        移到(-80, 0)
        播放声音等待播完("提示")
        移到(80, 0)
    }
}`);
        const release = path.join(folder,codec,'sounds');
        await project('build', dir, release);
        for (const ext of ['sb3','snapx']) {
            await open(path.join(release,'声音.' + ext));
            await tab('SnapX');
            await sourceHas('播放声音等待播完("提示")');
            const reference = await page.evaluate(() => {
                const target = vm.runtime.targets[1];
                const names = () => Object.values(target.blocks._blocks)
                    .filter(b => b.opcode === 'sound_sounds_menu').map(b => b.fields.SOUND_MENU.value);
                const before = names();
                vm.renameSound(1, '到站提示');
                return [before, names(), target.sprite.sounds.map(s => s.name)];
            });
            assert.deepEqual(reference, [['提示'], ['到站提示'], ['短音','到站提示']]);
            await sourceHas('播放声音等待播完("到站提示")');
            const download = page.waitForEvent('download');
            await page.evaluate(async () => {
                await SnapXArchive.exportSnapX(vm, _snapxCurrentEditor.editor.getValue(), '声音改名');
            });
            const saved = path.join(folder,codec, `renamed-${ext}.snapx`);
            await (await download).saveAs(saved);
            await open(original);
            await sourceHas('移到([起点], 0)');
            await open(saved);
            await sourceHas('播放声音等待播完("到站提示")');
            assert.deepEqual(await page.evaluate(() => {
                const target = vm.runtime.targets[1];
                return [target.sprite.sounds.map(s => s.name), Object.values(target.blocks._blocks)
                    .filter(b => b.opcode === 'sound_sounds_menu').map(b => b.fields.SOUND_MENU.value)];
            }), [['短音','到站提示'], ['到站提示']]);
            await flag();
            await page.waitForFunction(() => {
                const t = vm.runtime.targets[1];
                return t.x === -80 && t.sprite.soundBank.getSoundPlayer(t.sprite.sounds[1].soundId).isPlaying &&
                    !t.sprite.soundBank.getSoundPlayer(t.sprite.sounds[0].soundId).isPlaying;
            }, null, {timeout:3000});
            const result = await page.evaluate(() => {
                const t = vm.runtime.targets[1];
                const player = t.sprite.soundBank.getSoundPlayer(t.sprite.sounds[1].soundId);
                const samples = player.buffer.getChannelData(0);
                return {duration:player.buffer.duration, peak:samples.reduce((p,v)=>Math.max(p,Math.abs(v)),0),
                    centers:Array.from({length:16}, (_,i)=>samples[Math.floor((i+0.5)*samples.length/16)]),
                    state:player.audioEngine.audioContext.state};
            });
            assert.equal(result.state,'running');
            assert.ok(Math.abs(result.duration - 0.5) < 0.005, JSON.stringify(result));
            if (codec === 'ADPCM') {
                // Check away from transitions where resampling can overshoot.
                assert.ok(result.centers.every((v,i) => Math.abs(v - (i % 2 ? -0.5 : 0.5)) < 0.02), JSON.stringify(result));
            } else assert.ok(Math.abs(result.peak - 0.5) < 0.02, JSON.stringify(result));
            await page.waitForFunction(() => vm.runtime.targets[1].x === 80, null, {timeout:3000});
            assert.equal(await page.evaluate(() => {
                const t = vm.runtime.targets[1];
                return t.sprite.soundBank.getSoundPlayer(t.sprite.sounds[1].soundId).isPlaying;
            }), false);
            console.log('声音改名、源码回写、重开播放',codec,ext,result.duration);
            await tab('代码');
        }
    }
    async function checkRecordInputs() {
        await open(original);
        await tab('SnapX');
        await sourceHas('角色 信标');
        const code = `舞台 {
    结构 坐标(东, 北)
    结构 航标(名称, 位置: 坐标)
    记录列表 航线: 航标 = []
}
角色 信标 {
    当 绿旗被点击 {
        航线.清空()
        航线.追加("渡口", 77, 0)
        航线[1].位置.北 = 89
        移到(航线[1].位置.东, 31)
    }
}`;
        await page.evaluate(text => _snapxCurrentEditor.editor.setValue(text),code);
        const waitForY = y => page.waitForFunction(value => {
            const blocks = vm.runtime.targets[1].blocks._blocks;
            return Object.values(blocks).some(b => b.opcode === 'motion_gotoxy' &&
                Number(blocks[b.inputs.Y.block]?.fields.NUM?.value) === value);
        }, y, {timeout:6000});
        await waitForY(31);
        await tab('代码');
        for (const [from,to] of [['77','123'],['89','']]) {
            const field = page.locator('.blocklyBlockCanvas text:visible').filter({hasText:new RegExp(`^${from}$`)});
            await field.click({timeout:6000});
            await page.locator('input.blocklyHtmlInput:visible').fill(to,{timeout:5000});
            await page.keyboard.press('Enter');
            await page.waitForFunction(old => !Object.values(vm.runtime.targets[1].blocks._blocks).some(b =>
                Object.values(b.fields).some(f => String(f.value) === old)),from,{timeout:5000});
        }
        await tab('SnapX');
        const edited = code.replace('77','123').replace('89','""');
        await page.waitForFunction(text => _snapxCurrentEditor.editor.getValue().trim() === text,edited,{timeout:6000});
        await page.evaluate(() => {
            const editor = _snapxCurrentEditor.editor;
            editor.setValue(editor.getValue().replace('东, 31)', '东, 47)'));
        });
        await waitForY(47);
        await flag();
        await page.waitForFunction(() => vm.runtime.targets[1].x === 123 && vm.runtime.targets[1].y === 47,null,{timeout:5000});
        const row = await page.evaluate(() => Object.values(vm.runtime.getTargetForStage().variables)
            .find(v => v.name === '__snapx_record_航线').value.map(String));
        assert.deepEqual(row,['渡口','123','']);
        console.log('原生追加、清空嵌套字段、源码再编译通过', row, '(123,47)');
        await tab('代码');
    }
    await checkRecordInputs();
    const manual = fs.readFileSync(path.join(__dirname,'../../docs/LANGUAGE.md'),'utf8');
    const routeExample = manual.match(/<!-- example:height -->\s*```snapx\r?\n([\s\S]+?)\r?\n```/);
    assert.ok(routeExample, '语法手册缺少航线限高示例');
    const route = routeExample[1];
    async function runRoute(limit, origin) {
        await flag();
        const firstHeight = Math.min(24,limit);
        for (const [x,y] of [[12,firstHeight],[50,limit]]) {
            await page.waitForFunction(([a,b]) => vm.runtime.targets[1].x === a && vm.runtime.targets[1].y === b,[x,y],{timeout:4000});
        }
        const values = await page.evaluate(() => Object.values(vm.runtime.getTargetForStage().variables)
            .find(v=>v.name==='__snapx_record_航线').value.map(String));
        assert.deepEqual(values,['起点','12',String(firstHeight),'终点','50',String(limit)]);
        console.log('手册航线计算',origin,values);
    }
    const routeDir = path.join(folder,'航线');
    const routeOut = path.join(folder,'航线输出');
    await project('init',routeDir);
    const split = route.indexOf('角色 信标 {');
    assert.ok(split > 0);
    fs.writeFileSync(path.join(routeDir,'舞台.snapx'),route.slice(0,split).replace('舞台 {', `舞台 {
    变量: "步数" = 12
    变量: "电池" = "已装载"
    当 绿旗被点击 {
        显示变量("步数")
        显示变量("电池")
    }`));
    const stageFile = path.join(routeDir,'舞台.snapx');
    fs.writeFileSync(stageFile,fs.readFileSync(stageFile,'utf8').replace(/\r?\n/g,'\r\n'));
    fs.writeFileSync(path.join(routeDir,'信标.snapx'),route.slice(split).replace(/\r\n/g,'\n'));
    await project('build',routeDir,routeOut);
    for (const ext of ['sb3','snapx']) {
        await open(path.join(routeOut,'航线.' + ext));
        await runRoute(80,ext);
        const boxes = [];
        for (const name of ['步数','电池']) {
            const label = page.locator('[class*="monitor" i]:visible').getByText(name,{exact:true}).first();
            await label.waitFor({state:'visible',timeout:3000});
            boxes.push(await label.locator('..').boundingBox());
        }
        const [a,b] = boxes;
        console.log('双监视器',ext,boxes);
        assert.ok(a.y+a.height<=b.y || b.y+b.height<=a.y || a.x+a.width<=b.x || b.x+b.width<=a.x,'监视器重叠');
    }
    await tab('SnapX');
    await sourceHas('上限 = 80');
    const archiveZip = require('../../scratch-gui/node_modules/jszip');
    const damagedZip = await archiveZip.loadAsync(fs.readFileSync(path.join(routeOut,'航线.snapx')));
    const truncated = Buffer.from([0xe4,0xb8]);
    damagedZip.file('code.snapx',Buffer.concat([await damagedZip.file('code.snapx').async('nodebuffer'),truncated]));
    const invalidManifest = await archiveZip.loadAsync(fs.readFileSync(path.join(routeOut,'航线.snapx')));
    const missingScene = await archiveZip.loadAsync(fs.readFileSync(path.join(routeOut,'航线.snapx')));
    missingScene.remove('scene.json');
    missingScene.file('code.snapx',(await missingScene.file('code.snapx').async('string')).replace('上限 = 80','上限 = 17'));
    const invalidSource = await archiveZip.loadAsync(fs.readFileSync(path.join(routeOut,'航线.snapx')));
    invalidSource.file('code.snapx',(await invalidSource.file('code.snapx').async('string')).replace('上限 = 80','另一个上限 = 80'));
    invalidManifest.file('manifest.json','{"blockSnapshot":"false"}');
    for (const [invalid,pattern] of [[truncated,/UTF-8/],[await damagedZip.generateAsync({type:'nodebuffer'}),/UTF-8/],
        [await missingScene.generateAsync({type:'nodebuffer'}),/scene\.json/],
        [await invalidSource.generateAsync({type:'nodebuffer'}),/未声明常量/],
        [await invalidManifest.generateAsync({type:'nodebuffer'}),/manifest\.json.*blockSnapshot/]]) {
        const message = await page.evaluate(async data => {
            const stage = vm.runtime.getTargetForStage();
            const text = _snapxCurrentEditor.editor.getValue();
            try { await SnapXArchive.loadSnapXIntoVm(new File([new Uint8Array(data)],'损坏.snapx'),vm); }
            catch (e) {
                if (stage !== vm.runtime.getTargetForStage() || text !== _snapxCurrentEditor.editor.getValue()) throw Error('原稿变化');
                return e.message;
            }
            return '未拒绝';
        },Array.from(invalid));
        assert.match(message,pattern);
    }
    console.log('网页导入缺失场景、损坏脚本、压缩包、未声明常量及错误清单均保留舞台与源码');
    await page.evaluate(() => {
        const editor = _snapxCurrentEditor.editor;
        editor.setValue(editor.getValue().replace('"步数" = 12','"步数" = 1234').replace('上限 = 80','上限 = 7'));
        vm.renameSprite(vm.runtime.targets[1].id,'东港 {一号}');
    });
    await sourceHas('角色 "东港 {一号}" {');
    await page.waitForFunction(() => Object.values(vm.runtime.targets[1].blocks._blocks).some(b =>
        b.opcode === 'math_number' && Number(b.fields.NUM?.value) === 7),null,{timeout:6000});
    await tab('代码');
    const pendingSplit = page.waitForEvent('download',{timeout:8000});
    await page.getByText(/^(文件|File)$/).first().click({timeout:3000});
    await page.getByText('保存为 .snapx 原生工程',{exact:false}).first().click({timeout:3000});
    const archivePath = path.join(folder,'分卷.snapx');
    await (await pendingSplit).saveAs(archivePath);
    const restoredDir = path.join(folder,'分卷恢复');
    await project('unpack',archivePath,restoredDir,'--split');
    for (const file of ['舞台.snapx','信标.snapx']) {
        const initial = fs.readFileSync(path.join(routeDir,file),'utf8');
        const edited = initial.replace('"步数" = 12','"步数" = 1234').replace('上限 = 80','上限 = 7')
            .replace('角色 信标 {','角色 "东港 {一号}" {');
        assert.notEqual(edited,initial);
        assert.equal(fs.readFileSync(path.join(restoredDir,file),'utf8'),edited);
    }
    const rebuiltDir = path.join(folder,'分卷构建');
    await project('build',restoredDir,rebuiltDir);
    for (const ext of ['sb3','snapx']) {
        await open(path.join(rebuiltDir,'分卷.'+ext));
        await runRoute(7,'分卷重建 '+ext);
        assert.equal(await page.evaluate(()=>vm.runtime.targets[1].getName()),'东港 {一号}');
        assert.equal(await page.evaluate(() => Number(Object.values(vm.runtime.getTargetForStage().variables)
            .find(v=>v.name==='步数').value)),1234);
    }
    await open(original);
    await tab('SnapX');
    await sourceHas('移到([起点], 0)');
    for (const limit of [80,70]) {
        await page.evaluate(text => _snapxCurrentEditor.editor.setValue(text),route.replace('上限 = 80',`上限 = ${limit}`));
        await page.waitForFunction(n => Object.values(vm.runtime.targets[1].blocks._blocks).some(b =>
            b.opcode === 'math_number' && Number(b.fields.NUM?.value) === n),limit,{timeout:6000});
        await runRoute(limit,'IDE');
    }
    await tab('代码');
    async function checkInterruptedLoops() {
        await open(original);
        await tab('SnapX');
        await sourceHas('移到([起点], 0)');
        await page.evaluate(text => _snapxCurrentEditor.editor.setValue(text), `舞台 {
    列表: "轨迹" = [42]
}
角色 信标 {
    当 绿旗被点击 {
        局部 轮次 = 0
        重复(4) {
            轮次 += 1
            重复(3) {
                广播("刷新")
                等待(0)
                等待(0)
            }
            调用 收尾()
            加入列表(轮次, "轨迹")
        }
        移到(轮次 * 25, 61)
    }
    当 收到消息("刷新") {
        调用 工作()
    }
    定义 收尾() {
        停止("其他脚本")
    }
    定义 让出() {
        等待(0)
    }
    定义 工作() {
        局部 步 = 0
        重复(100) {
            步 += 1
            如果 (步 = 1) {
                加入列表("启动", "轨迹")
            }
            调用 让出()
        }
        加入列表("未中断", "轨迹")
    }
}`);
        await page.waitForFunction(() => {
            const blocks = Object.values(vm.runtime.targets[1].blocks._blocks);
            return blocks.some(b => b.opcode === 'control_stop') && blocks.some(b => b.opcode === 'event_whenbroadcastreceived');
        }, null, {timeout:6000});
        const peak = await page.evaluateHandle(() => {
            const lists = Object.values(vm.runtime.targets[1].variables).filter(v => v.type === 'list' && v.name.startsWith('__snapx_scope_'));
            const state = {count:lists.length, max:0};
            state.sample = () => { state.max = Math.max(state.max,...lists.map(v => v.value.length)); };
            vm.runtime.on('AFTER_EXECUTE',state.sample);
            return state;
        });
        try {
            await flag();
            await page.waitForFunction(() => vm.runtime.targets[1].x === 100 && vm.runtime.targets[1].y === 61 && !vm.runtime.threads.length,null,{timeout:8000});
            const result = await page.evaluate(state => ({count:state.count, max:state.max,
                log:Object.values(vm.runtime.getTargetForStage().variables).find(v=>v.name==='轨迹').value.map(String),
                rows:Object.values(vm.runtime.targets[1].variables).filter(v=>v.type==='list' && v.name.startsWith('__snapx_scope_')).map(v=>v.value.length).sort()}),peak);
            assert.deepEqual(result.log,['42',...[1,2,3,4].flatMap(n=>['启动','启动','启动',String(n)])]);
            assert.equal(result.count,4);
            assert.equal(result.max,3);
            assert.deepEqual(result.rows,[0,0,1,1]);
            console.log('广播启动12次、嵌套停止4次、共享过程峰值3行、信标(100,61)通过');
        } finally {
            await page.evaluate(state => { vm.runtime.removeListener('AFTER_EXECUTE',state.sample); },peak);
            await peak.dispose();
        }
        await tab('代码');
    }
    await checkInterruptedLoops();
    await checkSound('PCM');
    await checkSound('ADPCM');
    await checkLayers();
    await open(original);
    await page.waitForFunction(() => vm.runtime.targets.length === 2 &&
        vm.editingTarget?.getName() === '信标' && !document.querySelector('input[value="蓝星"]'));
    await tab('SnapX');
    await sourceHas('移到([起点], 0)').catch(async error => {
        console.error(await page.evaluate(() => ({tabs:Array.from(document.querySelectorAll('[role=tab]'),
            t=>[t.textContent,t.getAttribute('aria-selected')]),source:window._snapxCurrentEditor?.editor?.getValue()})));
        throw error;
    });
    await page.evaluate(() => {
        const editor = _snapxCurrentEditor.editor;
        editor.setValue(editor.getValue().replace('移到([起点], 0)', '移到([起点], 45)\n        改变x(17)'));
    });
    const name = page.getByPlaceholder('名字', {exact:true});
    await name.fill('灯塔');
    await name.press('Enter');
    await sourceHas('角色 灯塔');
    await page.waitForFunction(() => Object.values(vm.runtime.targets[1].blocks._blocks).some(b=>b.opcode==='motion_changexby'));
    await flag();
    await page.waitForFunction(() => vm.runtime.targets[1].x === 53 && vm.runtime.targets[1].y === 45);
    console.log('源码与角色改名通过');
    await tab('造型');
    const costume = page.locator('input[value="星光"]:visible');
    await costume.fill('晨星', {timeout:6000});
    await page.keyboard.press('Enter');
    await page.waitForFunction(() => vm.runtime.targets[1].getCostumes()[0].name === '晨星');
    await tab('代码');
    const field = page.locator('.blocklyBlockCanvas text:visible').filter({hasText:/^17$/});
    await field.click({timeout:6000});
    const input = page.locator('input.blocklyHtmlInput:visible');
    await input.fill('29', {timeout:5000});
    await page.keyboard.press('Enter');
    await page.waitForFunction(() => Object.values(vm.runtime.targets[1].blocks._blocks).some(b=>Number(b.fields.NUM?.value)===29));
    await tab('SnapX');
    await sourceHas('晨星');
    await sourceHas('改变x(29)');
    console.log('造型和积木回写通过');
    const download = page.waitForEvent('download');
    await page.evaluate(async () => {
        await SnapXArchive.exportSnapX(vm, _snapxCurrentEditor.editor.getValue(), '同步验证');
    });
    const saved = path.join(folder, 'saved.snapx');
    await (await download).saveAs(saved);
    await open(original);
    await sourceHas('角色 信标');
    await open(saved);
    await sourceHas('角色 灯塔');
    await sourceHas('晨星');
    await sourceHas('改变x(29)');
    await flag();
    await page.waitForFunction(() => vm.runtime.targets[1].x === 65);
    assert.deepEqual(await page.evaluate(() => {
        const t = vm.runtime.targets[1];
        return [vm.runtime.targets.length, t.getName(), t.getCostumes()[0].name, t.x, t.y,
            Number(Object.values(vm.runtime.getTargetForStage().variables).find(v=>v.name==='起点').value)];
    }), [2,'灯塔','晨星',65,45,36]);
    const clip = await page.evaluate(() => vm.runtime.renderer.canvas.getBoundingClientRect().toJSON());
    await page.screenshot({clip, path:path.join(folder,'stage.png')});
    console.log('重开验证通过',folder);
    await page.evaluate(() => {
        const editor = _snapxCurrentEditor.editor;
        editor.setValue(editor.getValue().replace('舞台 {', `舞台 {
    变量: "i" = 99
    结构 航标(东, 北)
    记录列表 坐标: 航标 = [[15, 0], [25, 1]]
    列表: "记录" = []
    列表: "__snapx_record_点位_" = [99]
    记录 点位: 航标 = [1, 0]
    记录 点位_: 航标 = [2, ""]
    函数 加倍(x) = x + x
    函数 计分(x) {
        局部 基础 = @加倍(x)
        如果 (基础 > 50) {
            返回 基础 + 10
        } 否则 {
            返回 基础
        }
    }
    定义 读取(n) {
        局部 i = 形参("n")
        如果 (i = 1) {
            i += @加倍(0.5)
        } 否则 {
            i += 2
        }
        重复(i) {
            等待(0.02)
            i += @加倍(1)
        }
        加入列表(@计分(坐标[(i / 6) + 0.5].东 + i), "记录")
    }
    当 绿旗被点击 {
        清空列表("记录")
        点位.东 = 7
        调用 读取(@加倍(1) - 1)
    }
    当 绿旗被点击 {
        调用 读取(@加倍(1))
    }`).replace('改变x(29)', '改变x(39)'));
    });
    const runLocals = async (expectedX = 75, expectedScore = 84) => {
        await sourceHas('局部 i = 形参("n")');
        await sourceHas('调用 读取(@加倍(1))');
        await sourceHas('返回 基础 + 10');
        await sourceHas('坐标[(i / 6) + 0.5].东');
        await page.waitForFunction(() => Object.values(vm.runtime.getTargetForStage().blocks._blocks)
            .some(b => b.mutation?.proccode?.startsWith('__snapx_scope_')));
        await flag();
        await page.waitForFunction(x => vm.runtime.targets[1].x === x &&
            Object.values(vm.runtime.getTargetForStage().variables).some(v=>v.name==='记录' && v.value.length >= 2), expectedX);
        assert.deepEqual(await page.evaluate(() => {
            const get = name => Object.values(vm.runtime.getTargetForStage().variables).find(v=>v.name===name).value;
            return [Number(get('i')), get('记录').map(Number).sort(), vm.runtime.targets[1].y];
        }), [99,[42,expectedScore],45]);
    };
    await runLocals();
    const localDownload = page.waitForEvent('download');
    await page.evaluate(async () => {
        await SnapXArchive.exportSnapX(vm, _snapxCurrentEditor.editor.getValue(), '局部变量验证');
    });
    const localFile = path.join(folder, 'locals.snapx');
    await (await localDownload).saveAs(localFile);
    await open(original);
    await sourceHas('角色 信标');
    await open(localFile);
    await runLocals();
    console.log('并发局部下标读取及重开通过');
    const stageSource = () => page.evaluate(() => _snapxCurrentEditor.editor.getValue().split('角色 灯塔')[0]);
    const beforeEdit = await stageSource();
    assert.ok(beforeEdit.includes('结构 航标(东, 北)'));
    await tab('代码');
    await page.locator('.blocklyBlockCanvas text:visible').filter({hasText:/^39$/}).click({timeout:6000});
    await input.fill('49', {timeout:5000});
    await page.keyboard.press('Enter');
    await page.waitForFunction(() => Object.values(vm.runtime.targets[1].blocks._blocks).some(b=>Number(b.fields.NUM?.value)===49));
    await tab('SnapX');
    await sourceHas('改变x(49)');
    assert.equal(await stageSource(),beforeEdit);
    await runLocals(85);
    console.log('重开后修改灯塔积木，舞台源码逐字一致，灯塔位置与计分通过');
    const listeners = () => page.evaluate(() => vm.runtime.listeners('AFTER_EXECUTE').length);
    const baseline = await listeners();
    const monitorTab = page.getByText('运行监视', {exact:true});
    await monitorTab.click();
    const panel = page.locator('section[aria-label="运行监视"]');
    await panel.getByText(/P95 [0-9.]+ ms/).waitFor();
    const sampling = panel.getByRole('checkbox',{name:'性能采样'});
    assert.equal(await sampling.isChecked(),false);
    await page.evaluate(() => {
        vm.runtime.enableProfiling(() => {});
        window.otherProfiler = vm.runtime.profiler;
    });
    await sampling.click();
    await panel.getByText('采样器已占用').waitFor();
    assert.ok(await page.evaluate(() => vm.runtime.profiler === window.otherProfiler));
    await page.evaluate(() => { vm.runtime.disableProfiling(); delete window.otherProfiler; });
    await sampling.check();
    await panel.getByText(/脚本调度 平均 [0-9.]+ ms/).waitFor();
    await panel.getByText(/舞台绘制 平均 [0-9.]+ ms/).waitFor();
    await sampling.uncheck();
    assert.ok(await page.evaluate(() => vm.runtime.profiler === null));
    await sampling.check();
    await panel.getByText(/舞台绘制 平均 [0-9.]+ ms/).waitFor();
    await panel.getByRole('searchbox').fill('记录');
    await page.waitForFunction(() => {
        const text = document.querySelector('section[aria-label="运行监视"]').innerText;
        return text.includes('记录') && text.includes('84') && text.includes('42') && !text.includes('坐标');
    });
    console.log('监视面板',await panel.innerText());
    await panel.screenshot({path:path.join(folder,'monitor.png')});
    await monitorTab.click();
    await panel.waitFor({state:'detached'});
    assert.equal(await listeners(),baseline);
    assert.ok(await page.evaluate(() => vm.runtime.profiler === null));
    await tab('代码');
    await page.locator('.scratchCategoryMenuItem').filter({hasText:'变量'}).first().click({timeout:5000});
    async function toggleList(pattern) {
    const label = page.locator('.blocklyFlyout text').filter({hasText:pattern}).first();
    await label.waitFor({timeout:5000});
    const checkbox = await label.evaluateHandle(el => {
        const center = node => { const rect=node.getBoundingClientRect(); return rect.y+rect.height/2; };
        return Array.from(document.querySelectorAll('.blocklyFlyout [class*="checkbox" i]'))
            .find(node=>node.getBoundingClientRect().width>0 && Math.abs(center(node)-center(el))<10);
    });
    if (!checkbox.asElement()) throw new Error(await label.evaluate(el=>el.closest('g[data-id]')?.outerHTML.slice(0,500) || el.parentElement.outerHTML.slice(0,500)));
    // Blockly routes pointer events through a separate touch target over the checkbox.
    await checkbox.asElement().waitForElementState('stable', {timeout:5000});
    const box = await checkbox.asElement().boundingBox();
    await page.mouse.click(box.x + box.width / 2, box.y + box.height / 2);
    }
    const add = page.locator('[class*="add-button"]:visible, [class*="addButton"]:visible').filter({hasText:/^\+$/});
    const remove = page.locator('[class*="remove-button"]:visible, [class*="removeButton"]:visible').filter({hasText:'✖'});
    const values = key => page.evaluate(k => Object.values(vm.runtime.getTargetForStage().variables)
        .find(v=>v.name===k).value.map(String),key);
    await toggleList(/^记录$/);
    await add.click({timeout:4000});
    assert.deepEqual(await values('记录'),['42','84','']);
    await remove.click({timeout:4000});
    assert.deepEqual(await values('记录'),['42','84']);
    const listMenu = page.locator('.react-contextmenu--visible');
    const importItem = listMenu.getByRole('menuitem', {name:/导入|import/i});
    const exportItem = listMenu.getByRole('menuitem', {name:/导出|export/i});
    await add.click({button:'right'});
    await importItem.waitFor({timeout:4000});
    const chooser = page.waitForEvent('filechooser');
    await importItem.click();
    await (await chooser).setFiles({name:'列表.txt',mimeType:'text/plain',buffer:Buffer.from('起点\n\n0\n终点')});
    await page.waitForFunction(() => Object.values(vm.runtime.getTargetForStage().variables)
        .find(v=>v.name==='记录').value[0]==='起点');
    assert.deepEqual(await values('记录'),['起点','','0','终点']);
    console.log('普通列表右键文件导入保留空行与零');
    await toggleList(/^记录$/);
    console.log('普通列表添加空项、删除通过');
    await toggleList(/^__snapx_record_坐标$/);
    await page.locator('[class*="monitor" i]').getByText('25',{exact:true}).first().waitFor({timeout:4000});
    await add.click({button:'right'});
    await exportItem.waitFor({timeout:4000});
    assert.equal(await importItem.count(),0);
    await page.keyboard.press('Escape');
    await exportItem.waitFor({state:'hidden',timeout:4000});
    console.log('记录列表保留导出、隐藏导入');
    await add.click({timeout:4000});
    assert.deepEqual(await values('__snapx_record_坐标'),['15','0','25','1']);
    const cell = page.locator('[class*="list-value" i], [class*="listValue"]').filter({hasText:/^25$/}).first();
    await cell.click({timeout:5000});
    await remove.click({timeout:4000});
    assert.deepEqual(await values('__snapx_record_坐标'),['15','0','25','1']);
    await tab('SnapX');
    await cell.click({timeout:5000});
    const editCell = page.locator('input.no-drag:visible');
    await editCell.fill('31');
    const draft = text => page.evaluate(replacement => {
        const editor = _snapxCurrentEditor.editor;
        editor.setValue(editor.getValue().replace('[25, 1]',replacement));
    },text);
    await draft('[27, 1]');
    // Playwright dismisses unhandled confirmation dialogs, selecting the source value.
    await editCell.press('Enter');
    await sourceHas('[[15, 0], [27, 1]]');
    await page.waitForFunction(() => Object.values(vm.runtime.getTargetForStage().variables)
        .find(v=>v.name==='__snapx_record_坐标').value[2]==27);
    console.log('同格冲突取消后保留源码，自动同步到原生列表');
    await page.locator('[class*="list-value" i], [class*="listValue"]').filter({hasText:/^27$/}).first().click({timeout:5000});
    await editCell.fill('30',{timeout:3000});
    await page.evaluate(() => {
        const editor = _snapxCurrentEditor.editor;
        editor.setValue(editor.getValue().replace('[27, 1]','[27, 2]'));
    });
    await editCell.press('Enter');
    await sourceHas('[[15, 0], ["30", 2]]');
    await page.waitForFunction(() => Object.values(vm.runtime.getTargetForStage().variables)
        .find(v=>v.name==='__snapx_record_坐标').value[3]==2);
    const recordValues = () => page.evaluate(() => Object.values(vm.runtime.getTargetForStage().variables)
        .find(v=>v.name==='__snapx_record_坐标').value.map(String));
    assert.deepEqual(await recordValues(),['15','0','30','2']);
    console.log('回车提交后记录字段未错位');
    const cellDownload = page.waitForEvent('download');
    await page.evaluate(async () => {
        await SnapXArchive.exportSnapX(vm,_snapxCurrentEditor.editor.getValue(),'单元格回写');
    });
    const cellFile = path.join(folder,'cell.snapx');
    await (await cellDownload).saveAs(cellFile);
    await open(original);
    await sourceHas('角色 信标');
    await open(cellFile);
    await sourceHas('[[15, 0], ["30", 2]]');
    await runLocals(85,94);
    assert.deepEqual(await values('__snapx_record_点位_'),['99']);
    assert.deepEqual(await values('__snapx_record_点位__'),['7','0']);
    assert.deepEqual(await values('__snapx_record_点位___'),['2','']);
    console.log('保存重开后两个相近记录名与原生列表独立，零和空文本保留');
    await page.evaluate(() => {
        const editor = _snapxCurrentEditor.editor;
        const a = '    记录 点位: 航标 = [1, 0]';
        const b = '    记录 点位_: 航标 = [2, ""]';
        const variable = Object.values(vm.runtime.getTargetForStage().variables).find(v=>v.name==='__snapx_record_点位__');
        editor.setValue(editor.getValue().replace(a+'\n'+b,b+'\n'+a));
        const edit = {variableId:variable.id, index:1, value:'8', length:2, cancelled:false};
        vm.emit('SNAPX_LIST_CELL_EDIT',edit);
        if (edit.cancelled) throw new Error('重排声明后回写被取消');
    });
    await sourceHas('记录 点位_: 航标 = [2, ""]\n    记录 点位: 航标 = [1, "8"]');
    await page.waitForFunction(() => Object.values(vm.runtime.getTargetForStage().variables)
        .find(v=>v.name==='__snapx_record_点位___')?.value[1]==='8');
    const reordered = page.waitForEvent('download');
    await page.evaluate(async () => SnapXArchive.exportSnapX(vm,_snapxCurrentEditor.editor.getValue(),'重排声明'));
    const reorderedFile = path.join(folder,'reordered.snapx');
    await (await reordered).saveAs(reorderedFile);
    await open(original);
    await sourceHas('角色 信标');
    await open(reorderedFile);
    await sourceHas('记录 点位_: 航标 = [2, ""]\n    记录 点位: 航标 = [1, "8"]');
    await runLocals(85,94);
    assert.deepEqual(await values('__snapx_record_点位__'),['2','']);
    assert.deepEqual(await values('__snapx_record_点位___'),['7','8']);
    console.log('重排声明后回写原记录，重开运行通过');
    console.log('原生列表单元格回写、重开和重新计分通过');
    await tab('代码');
    await page.locator('.blocklyBlockCanvas text:visible').filter({hasText:/^49$/}).click({timeout:6000});
    await input.fill('59');
    await page.evaluate(() => {
        const editor = _snapxCurrentEditor.editor;
        editor.setValue(editor.getValue().replace('改变x(49)', '改变y(7)\n        改变x(49)'));
    });
    await page.keyboard.press('Enter');
    await tab('SnapX');
    await sourceHas('改变y(7)\n        改变x(59)');
    await page.waitForFunction(() => {
        const blocks = vm.runtime.targets[1].blocks._blocks;
        const y = Object.values(blocks).find(b=>b.opcode==='motion_changeyby');
        return y && blocks[y.next]?.opcode==='motion_changexby' &&
            Number(blocks[blocks[y.next].inputs.DX.block].fields.NUM.value)===59;
    });
    await flag();
    await page.waitForFunction(() => vm.runtime.targets[1].x===95 && vm.runtime.targets[1].y===52);
    console.log('源码插行与相邻积木改值合并，执行顺序和灯塔坐标 (95,52) 通过');
    await tab('代码');
    await page.locator('.blocklyBlockCanvas text:visible').filter({hasText:/^45$/}).click({timeout:6000});
    await input.fill('55');
    await page.evaluate(() => {
        const editor = _snapxCurrentEditor.editor;
        editor.setValue(editor.getValue().replace('移到([起点], 45)', '移到(40, 45)'));
    });
    await page.keyboard.press('Enter');
    await tab('SnapX');
    await sourceHas('移到(40, 55)');
    await page.waitForFunction(() => {
        const blocks = vm.runtime.targets[1].blocks._blocks;
        const move = Object.values(blocks).find(b => b.opcode==='motion_gotoxy');
        return move && Number(blocks[move.inputs.X.block]?.fields.NUM?.value)===40 &&
            Number(blocks[move.inputs.Y.block]?.fields.NUM?.value)===55;
    });
    await flag();
    await page.waitForFunction(() => vm.runtime.targets[1].x===99 && vm.runtime.targets[1].y===62);
    console.log('同一积木源码改 X、积木改 Y，运行坐标 (99,62) 通过');
    await page.evaluate(() => {
        const editor = _snapxCurrentEditor.editor;
        editor.setValue(editor.getValue().replace('移到(40, 55)', '移到(40, 55)\n        移到(40, 55)'));
    });
    const waitForMoves = expected => page.waitForFunction(coords => {
        const blocks = vm.runtime.targets[1].blocks._blocks;
        const hat = Object.values(blocks).find(b => b.opcode === 'event_whenflagclicked' && blocks[b.next]?.opcode === 'motion_gotoxy');
        let move = blocks[hat?.next];
        for (const [x, y] of coords) {
            if (move?.opcode !== 'motion_gotoxy' || Number(blocks[move.inputs.X.block]?.fields.NUM?.value) !== x ||
                Number(blocks[move.inputs.Y.block]?.fields.NUM?.value) !== y) return false;
            move = blocks[move.next];
        }
        return move?.opcode === 'motion_changeyby';
    }, expected);
    await waitForMoves([[40,55],[40,55]]);
    await tab('代码');
    const duplicates = page.locator('.blocklyBlockCanvas text:visible').filter({hasText:/^55$/});
    await duplicates.nth(1).click({timeout:6000});
    await input.fill('56');
    await page.evaluate(() => {
        const editor = _snapxCurrentEditor.editor;
        editor.setValue(editor.getValue().replace('移到(40, 55)', '移到(41, 55)'));
    });
    await page.keyboard.press('Enter');
    await tab('SnapX');
    await sourceHas('移到(41, 55)\n        移到(40, 56)');
    await waitForMoves([[41,55],[40,56]]);
    await flag();
    await page.waitForFunction(() => vm.runtime.targets[1].x === 99 && vm.runtime.targets[1].y === 63);
    console.log('重复积木定位：第一条改 X、第二条改 Y，原生链与运行坐标 (99,63) 通过');
    const otherStack = '    当 绿旗被点击 {\n        改变x(0)\n        改变x(0)\n    }';
    const checkOtherStack = async () => {
        await sourceHas(otherStack);
        await page.waitForFunction(() => {
            const blocks = vm.runtime.targets[1].blocks._blocks;
            const hats = Object.values(blocks).filter(b => b.opcode === 'event_whenflagclicked');
            const first = blocks[hats.find(h => blocks[h.next]?.opcode === 'motion_changexby')?.next];
            const second = blocks[first?.next];
            return hats.length === 2 && second && !second.next && [first,second].every(b =>
                b.opcode === 'motion_changexby' && String(blocks[b.inputs.DX.block].fields.NUM.value) === '0');
        });
    };
    await page.evaluate(extra => {
        const editor = _snapxCurrentEditor.editor;
        const text = editor.getValue().replace('移到(41, 55)', '移到(40, 56)');
        const pos = text.indexOf('    当 绿旗被点击 {', text.indexOf('角色 灯塔'));
        if (pos < 0) throw Error('缺少灯塔绿旗脚本');
        editor.setValue(text.slice(0,pos) + extra + '\n\n' + text.slice(pos));
    }, otherStack);
    await waitForMoves([[40,56],[40,56]]);
    await checkOtherStack();
    await tab('代码');
    const [first, second] = await page.evaluate(() => {
        const blocks = vm.runtime.targets[1].blocks._blocks;
        const start = Object.values(blocks).find(b => b.opcode === 'event_whenflagclicked' && blocks[b.next]?.opcode === 'motion_gotoxy').next;
        return [start, blocks[start].next];
    });
    const selected = page.locator('.blocklyBlockCanvas g[data-id]').filter({hasText:'56'});
    const index = await selected.evaluateAll((nodes,id) => nodes.findIndex(node=>node.dataset.id===id),second);
    assert.ok(index >= 0, '未找到第二条原生积木');
    await selected.nth(index).click({position:{x:10,y:18},timeout:4000});
    await page.evaluate(() => {
        const editor = _snapxCurrentEditor.editor;
        const text = editor.getValue();
        const pos = text.lastIndexOf('移到(40, 56)');
        if (pos < 0) throw new Error('缺少重复语句');
        editor.setValue(text.slice(0,pos) + text.slice(pos).replace('移到(40, 56)','移到(42, 56)'));
    });
    await page.keyboard.press('Delete');
    await page.waitForFunction(([a,b]) => {
        const blocks = vm.runtime.targets[1].blocks._blocks;
        return blocks[a] && !blocks[b];
    },[first, second],{timeout:4000});
    await tab('SnapX');
    await page.waitForFunction(() => _snapxCurrentEditor.state.syncStatus === '同步冲突',null,{timeout:4000});
    await sourceHas('移到(40, 56)\n        移到(42, 56)');
    await waitForMoves([[40,56]]);
    await checkOtherStack();
    console.log('重复积木删除验收：第二条已删除，第一条 ID 仍在，源码草稿未被覆盖');
    await page.evaluate(() => {
        const editor = _snapxCurrentEditor.editor;
        editor.setValue(editor.getValue().replace('移到(40, 56)\n        移到(42, 56)',
            '移到(42, 56)\n        移到(40, 56)'));
    });
    await waitForMoves([[42,56]]);
    await checkOtherStack();
    await sourceHas('移到(42, 56)\n        改变y(7)');
    await flag();
    await page.waitForFunction(() => vm.runtime.targets[1].x === 101 && vm.runtime.targets[1].y === 63);
    console.log('改为编辑幸存积木后自动合并，执行坐标 (101,63)');

    await open(original);
    await sourceHas('移到([起点], 0)');
    await page.evaluate(() => {
        const editor = _snapxCurrentEditor.editor;
        editor.setValue(editor.getValue().replace('移到([起点], 0)', '移到(随机数(11, 52), 0)\n        改变y(2)'));
    });
    await page.waitForFunction(() => Object.values(vm.runtime.targets[1].blocks._blocks).some(b=>b.opcode==='operator_random'),null,{timeout:5000});
    await tab('代码');
    await page.evaluate(() => {
        const editor = _snapxCurrentEditor.editor;
        const container = vm.runtime.targets[1].blocks;
        const random = Object.values(container._blocks).find(b=>b.opcode==='operator_random');
        editor.setValue(editor.getValue().replace('随机数(11, 52)', '随机数(37, 52)').replace('改变y(2)','改变y(8)'));
        container.changeBlock({id:random.inputs.TO.block,element:'field',name:'NUM',value:'37'});
        vm.emitWorkspaceUpdate();
    });
    await tab('SnapX');
    await sourceHas('移到(随机数(37, 37), 0)\n        改变y(8)');
    await page.waitForFunction(() => {
        const blocks = vm.runtime.targets[1].blocks._blocks;
        const move = Object.values(blocks).find(b=>b.opcode==='motion_gotoxy');
        const random = blocks[move.inputs.X.block];
        const dy = blocks[move.next];
        return dy?.opcode==='motion_changeyby' && Number(blocks[dy.inputs.DY.block].fields.NUM.value)===8 &&
            random.opcode==='operator_random' && ['FROM','TO'].every(k=>Number(blocks[random.inputs[k].block].fields.NUM.value)===37);
    });
    await flag();
    await page.waitForFunction(()=>vm.runtime.targets[1].x===37 && vm.runtime.targets[1].y===8);
    console.log('连续两行与嵌套随机数上下限分别修改，合并后运行位置 (37,8)');
    await page.evaluate(() => {
        const editor = _snapxCurrentEditor.editor;
        editor.setValue(editor.getValue().replace('移到(随机数(37, 37), 0)\n        改变y(8)', '移到(21, 6)\n        移到(21, 6)'));
    });
    const checkPair = lastX => page.waitForFunction(x => {
        const blocks = vm.runtime.targets[1].blocks._blocks;
        const hat = Object.values(blocks).find(b=>b.opcode==='event_whenflagclicked');
        const a = blocks[hat?.next], b = blocks[a?.next];
        return b && !b.next && [a,b].every((move,i)=>move.opcode==='motion_gotoxy' &&
            Number(blocks[move.inputs.X.block].fields.NUM?.value)===(i ? x : 21) &&
            Number(blocks[move.inputs.Y.block].fields.NUM?.value)===6);
    },lastX);
    await checkPair(21);
    await tab('代码');
    await page.evaluate(() => {
        const editor = _snapxCurrentEditor.editor;
        const blocks = vm.runtime.targets[1].blocks._blocks;
        const hat = Object.values(blocks).find(b=>b.opcode==='event_whenflagclicked');
        const a = blocks[hat.next], b = blocks[a.next];
        editor.setValue(editor.getValue().replace('移到(21, 6)','移到(83, 6)'));
        hat.next = b.id;
        b.parent = hat.id;
        b.next = a.id;
        a.parent = b.id;
        a.next = null;
        vm.emitWorkspaceUpdate();
    });
    await tab('SnapX');
    await sourceHas('移到(21, 6)\n        移到(83, 6)');
    await checkPair(83);
    await flag();
    await page.waitForFunction(()=>vm.runtime.targets[1].x===83 && vm.runtime.targets[1].y===6);
    console.log('同文本积木交换，原第一块的修改跟到第二块，运行位置 (83,6)');
    await open(original);
    await sourceHas('移到([起点], 0)');
    const pair = '                改变x(7)\n                改变x(7)';
    const nested = ['移到(0, 0)', '        重复(2) {', '            如果 (1 > 2) {', pair,
        '            } 否则 {', pair, '            }', '        }'].join('\n');
    await page.evaluate(body => {
        const editor = _snapxCurrentEditor.editor;
        editor.setValue(editor.getValue().replace('移到([起点], 0)', body));
    }, nested);
    const branchIds = await page.waitForFunction(() => {
        const blocks = vm.runtime.targets[1].blocks._blocks;
        const branch = Object.values(blocks).find(b => b.opcode === 'control_if_else');
        if (!branch || blocks[branch.parent]?.opcode !== 'control_repeat') return false;
        const first = blocks[branch.inputs.SUBSTACK2?.block];
        return first?.next && [first.id, first.next];
    });
    const ids = await branchIds.jsonValue();
    await tab('代码');
    await page.evaluate(() => {
        const editor = _snapxCurrentEditor.editor;
        const blocks = vm.runtime.targets[1].blocks._blocks;
        const branch = Object.values(blocks).find(b=>b.opcode==='control_if_else');
        editor.setValue(editor.getValue().replace('改变x(7)','改变x(11)'));
        const inputs = branch.inputs;
        [inputs.SUBSTACK.block,inputs.SUBSTACK2.block] = [inputs.SUBSTACK2.block,inputs.SUBSTACK.block];
        vm.emitWorkspaceUpdate();
    });
    await tab('SnapX');
    await sourceHas(nested.slice(0,nested.lastIndexOf(pair)) + pair.replace('(7)','(11)'));
    await page.waitForFunction(() => {
        const blocks = vm.runtime.targets[1].blocks._blocks;
        const branch = Object.values(blocks).find(b=>b.opcode==='control_if_else');
        if (!branch) return false;
        const a = blocks[branch.inputs.SUBSTACK.block], b = blocks[branch.inputs.SUBSTACK2.block];
        const dx = block => Number(blocks[block?.inputs.DX?.block]?.fields.NUM?.value);
        return dx(a)===7 && dx(blocks[a.next])===7 && dx(b)===11 && dx(blocks[b.next])===7;
    });
    await flag();
    await page.waitForFunction(()=>vm.runtime.targets[1].x===36 && vm.runtime.targets[1].y===0);
    console.log('循环内两条相同分支交换，改动跟随原积木进入否则分支，运行位置 (36,0)');
    await open(original);
    await sourceHas('移到([起点], 0)');
    await page.evaluate(body => {
        const editor = _snapxCurrentEditor.editor;
        editor.setValue(editor.getValue().replace('移到([起点], 0)',body));
    },nested);
    const restoredIds = await page.waitForFunction(() => {
        const blocks = vm.runtime.targets[1].blocks._blocks;
        const branch = Object.values(blocks).find(b=>b.opcode==='control_if_else');
        const first = blocks[branch?.inputs.SUBSTACK2?.block];
        return first?.next && [first.id,first.next];
    });
    ids.splice(0,2,...await restoredIds.jsonValue());
    await tab('代码');
    const nestedBlocks = page.locator('.blocklyBlockCanvas g[data-id]').filter({hasText:'7'});
    const nestedIndex = await nestedBlocks.evaluateAll((nodes,id) => nodes.findIndex(n=>n.dataset.id===id),ids[1]);
    assert.ok(nestedIndex >= 0, '缺少否则分支的第二块');
    await nestedBlocks.nth(nestedIndex).click({position:{x:10,y:18},timeout:4000});
    await page.evaluate(() => {
        const editor = _snapxCurrentEditor.editor;
        editor.setValue(editor.getValue().replace('} 否则 {\n                改变x(7)', '} 否则 {\n                改变x(9)'));
    });
    await page.keyboard.press('Delete');
    await page.waitForFunction(([a,b]) => {
        const blocks = vm.runtime.targets[1].blocks._blocks;
        return blocks[a] && !blocks[b];
    },ids,{timeout:4000});
    await tab('SnapX');
    await sourceHas(nested.slice(0,nested.lastIndexOf(pair)) + '                改变x(9)\n            }\n        }');
    await page.waitForFunction(() => {
        const blocks = vm.runtime.targets[1].blocks._blocks;
        const branch = Object.values(blocks).find(b => b.opcode === 'control_if_else');
        if (!branch) return false;
        const a = blocks[branch.inputs.SUBSTACK?.block], b = blocks[branch.inputs.SUBSTACK2?.block];
        const dx = block => Number(blocks[block?.inputs.DX?.block]?.fields.NUM?.value);
        return dx(a) === 7 && dx(blocks[a.next]) === 7 && !blocks[a.next].next && dx(b) === 9 && !b.next;
    });
    await flag();
    await page.waitForFunction(() => vm.runtime.targets[1].x === 18 && vm.runtime.targets[1].y === 0 &&
        Object.values(vm.runtime.getTargetForStage().variables).some(v=>v.name==='起点' && Number(v.value)===36));
    console.log('循环内删除否则分支重复积木，两个分支分别为 [7,7]、[9]，运行位置 (18,0)');

    await open(original);
    await sourceHas('移到([起点], 0)');
    const keyHeader = '当 按下键("space") {';
    const messageHeader = '当 收到消息("绿旗与角色被点击后按下键") {';
    const events = (key, message) => ['角色 信标 {', '    ' + keyHeader, ...key.map(n=>'        改变x('+n+')'),
        '    }', '', '    ' + messageHeader, ...message.map(n=>'        改变x('+n+')'), '    }', '',
        '    当 绿旗被点击 {', '        移到(0, 0)', '        广播并等待("绿旗与角色被点击后按下键")', '    }', '}'].join('\n');
    const setEvents = body => page.evaluate(text => {
        const editor = _snapxCurrentEditor.editor;
        const start = editor.getValue().indexOf('角色 信标 {');
        if (start < 0) throw Error('信标角色缺失');
        editor.setValue(editor.getValue().slice(0,start) + text);
    }, body);
    const waitEvents = (key,message) => page.waitForFunction(expected => {
        const blocks = vm.runtime.targets[1].blocks._blocks;
        return ['event_whenkeypressed','event_whenbroadcastreceived'].every((opcode,i) => {
            const hat = Object.values(blocks).find(b => b.opcode === opcode);
            if (opcode === 'event_whenbroadcastreceived' && hat?.fields.BROADCAST_OPTION?.value !== '绿旗与角色被点击后按下键') return false;
            let block = blocks[hat?.next];
            for (const value of expected[i]) {
                if (block?.opcode !== 'motion_changexby' || Number(blocks[block.inputs.DX.block].fields.NUM.value) !== value) return false;
                block = blocks[block.next];
            }
            return !block;
        });
    },[key,message]);
    const both = [7,7];
    await setEvents(events(both,[7]));
    await waitEvents(both,[7]);
    await tab('代码');
    await page.evaluate(text=>{
        const editor = _snapxCurrentEditor.editor;
        const blocks = vm.runtime.targets[1].blocks._blocks;
        const first = opcode=>blocks[Object.values(blocks).find(b=>b.opcode===opcode).next];
        const key = first('event_whenkeypressed'), msg = first('event_whenbroadcastreceived');
        const moved = blocks[key.next];
        editor.setValue(editor.getValue().slice(0,editor.getValue().indexOf('角色 信标 {'))+text);
        key.next = null;
        msg.next = moved.id;
        moved.parent = msg.id;
        vm.emitWorkspaceUpdate();
    },events([7,11],[9]));
    await tab('SnapX');
    await sourceHas(events([7],[9,11]));
    await waitEvents([7],[9,11]);
    await tab('代码');
    await flag();
    await page.waitForFunction(()=>vm.runtime.targets[1].x===20);
    await page.keyboard.press('Space');
    await page.waitForFunction(()=>vm.runtime.targets[1].x===27);
    console.log('跨事件移动：广播执行 9+11，空格再加 7，x=27');
    await tab('SnapX');
    await setEvents(events(both,both));
    await waitEvents(both,both);
    for (const isKey of [true,false]) {
        await tab('代码');
        const [keep,drop] = await page.evaluate(opcode => {
            const blocks = vm.runtime.targets[1].blocks._blocks;
            const head = Object.values(blocks).find(b => b.opcode === opcode).next;
            return [head,blocks[head].next];
        },isKey ? 'event_whenkeypressed' : 'event_whenbroadcastreceived');
        const candidates = page.locator('.blocklyBlockCanvas g[data-id]').filter({hasText:'7'});
        const at = await candidates.evaluateAll((nodes,id) => nodes.findIndex(n=>n.dataset.id===id),drop);
        assert.ok(at >= 0, '找不到待删除的事件积木');
        await candidates.nth(at).click({position:{x:10,y:18},timeout:4000});
        await setEvents(isKey ? events([9,7],both) : events([9],[13,7]));
        await page.keyboard.press('Delete');
        await page.waitForFunction(([a,b]) => {
            const blocks = vm.runtime.targets[1].blocks._blocks;
            return blocks[a] && !blocks[b];
        },[keep,drop],{timeout:4000});
        await tab('SnapX');
        const message = isKey ? both : [13];
        await sourceHas(events([9],message));
        await waitEvents([9],message);
    }
    await tab('代码');
    await flag();
    await page.waitForFunction(() => vm.runtime.targets[1].x === 13 && vm.runtime.targets[1].y === 0);
    await page.keyboard.press('Space');
    await page.waitForFunction(() => vm.runtime.targets[1].x === 22 &&
        Object.values(vm.runtime.getTargetForStage().variables).some(v=>v.name==='起点' && Number(v.value)===36));
    console.log('广播、空格事件分别删除与合并通过：绿旗广播 x=13，按空格 x=22');
    await tab('SnapX');
    const loopText = '        重复(2) {\n            改变x(5)\n        }';
    const fromKey = events([9,5],[13]).replace('        改变x(5)',loopText);
    await setEvents(fromKey);
    const checkLoop = (opcode,n)=>page.waitForFunction(([event,value])=>{
        const blocks = vm.runtime.targets[1].blocks._blocks;
        const hat = Object.values(blocks).find(b=>b.opcode===event);
        const loop = blocks[blocks[hat?.next]?.next];
        if (loop?.opcode!=='control_repeat') return false;
        const step = blocks[loop.inputs.SUBSTACK.block];
        return Number(blocks[step.inputs.DX.block].fields.NUM.value)===value;
    },[opcode,n]);
    await checkLoop('event_whenkeypressed',5);
    await tab('代码');
    await page.evaluate(()=>{
        const editor = _snapxCurrentEditor.editor;
        const blocks = vm.runtime.targets[1].blocks._blocks;
        const first = opcode=>blocks[Object.values(blocks).find(b=>b.opcode===opcode).next];
        const key = first('event_whenkeypressed'), msg = first('event_whenbroadcastreceived');
        editor.setValue(editor.getValue().replace('改变x(5)','改变x(11)'));
        msg.next = key.next;
        blocks[msg.next].parent = msg.id;
        key.next = null;
        vm.emitWorkspaceUpdate();
    });
    await tab('SnapX');
    await sourceHas(events([9],[13,5]).replace('        改变x(5)',loopText.replace('(5)','(11)')));
    await checkLoop('event_whenbroadcastreceived',11);
    await tab('代码');
    await flag();
    await page.waitForFunction(()=>vm.runtime.targets[1].x===35);
    await page.keyboard.press('Space');
    await page.waitForFunction(()=>vm.runtime.targets[1].x===44);
    console.log('跨事件移动完整循环：广播 13+2×11=35，空格后 x=44');
    await tab('SnapX');
    await setEvents(events([9],both));
    await waitEvents([9],both);
    await tab('代码');
    await page.evaluate(text=>{
        const editor = _snapxCurrentEditor.editor;
        const blocks = vm.runtime.targets[1].blocks._blocks;
        const hat = Object.values(blocks).find(b=>b.opcode==='event_whenbroadcastreceived');
        const first = blocks[hat.next];
        const copy = JSON.parse(JSON.stringify(first));
        const input = JSON.parse(JSON.stringify(blocks[first.inputs.DX.block]));
        copy.id += '_duplicate';
        input.id += '_duplicate';
        input.parent = copy.id;
        copy.inputs.DX.block = copy.inputs.DX.shadow = input.id;
        copy.next = first.id;
        editor.setValue(editor.getValue().slice(0,editor.getValue().indexOf('角色 信标 {'))+text);
        blocks[copy.id] = copy;
        blocks[input.id] = input;
        first.parent = hat.next = copy.id;
        vm.emitWorkspaceUpdate();
    },events([9],[11,13]).replace('        改变x(11)','        // 原第一条\n\n        改变x(11) // 保留 (11)'));
    await tab('SnapX');
    await sourceHas(events([9],[7,11,13]).replace('        改变x(11)','        // 原第一条\n\n        改变x(11) // 保留 (11)'));
    await waitEvents([9],[7,11,13]);
    await flag();
    await page.waitForFunction(()=>vm.runtime.targets[1].x===31);
    console.log('前插副本保持 7，注释和空行留在 11 前，原积木依次为 11、13，广播后 x=31');
    await open(original);
    await sourceHas('移到([起点], 0)');
    await page.evaluate(()=>{
        const editor = _snapxCurrentEditor.editor;
        editor.setValue(editor.getValue().replace('移到([起点], 0)','起点 += 1\n        移到([起点], 0)'));
    });
    await page.waitForFunction(()=>Object.values(vm.runtime.targets[1].blocks._blocks).some(b=>b.opcode==='data_changevariableby'));
    await tab('代码');
    await page.evaluate(()=>{
        const editor = _snapxCurrentEditor.editor;
        const container = vm.runtime.targets[1].blocks;
        const change = Object.values(container._blocks).find(b=>b.opcode==='data_changevariableby');
        editor.setValue(editor.getValue().replace('起点 += 1','起点 += 1 // 计分'));
        container.changeBlock({id:change.inputs.VALUE.block,element:'field',name:'NUM',value:'3'});
        vm.emitWorkspaceUpdate();
    });
    await tab('SnapX');
    await sourceHas('起点 += 3 // 计分');
    await page.waitForFunction(()=>{
        const blocks = vm.runtime.targets[1].blocks._blocks;
        const change = Object.values(blocks).find(b=>b.opcode==='data_changevariableby');
        return change && Number(blocks[change.inputs.VALUE.block].fields.NUM.value)===3 && _snapxCurrentEditor.state.syncStatus==='已同步';
    });
    await flag();
    await page.waitForFunction(()=>vm.runtime.targets[1].x===39 && Object.values(vm.runtime.getTargetForStage().variables).some(v=>v.name==='起点' && Number(v.value)===39));
    console.log('赋值注释与原生增量合并：起点和角色 X 均为 39');
    await tab('代码');
    await page.evaluate(()=>{
        const container = vm.runtime.targets[1].blocks;
        const change = Object.values(container._blocks).find(b=>b.opcode==='data_changevariableby');
        container.changeBlock({id:change.inputs.VALUE.block,element:'field',name:'NUM',value:'5'});
        vm.emitWorkspaceUpdate();
    });
    await tab('SnapX');
    await sourceHas('起点 += 5 // 计分');
    await page.waitForFunction(()=>{
        const blocks = vm.runtime.targets[1].blocks._blocks;
        const change = Object.values(blocks).find(b=>b.opcode==='data_changevariableby');
        return change && Number(blocks[change.inputs.VALUE.block].fields.NUM.value)===5 && _snapxCurrentEditor.state.syncStatus==='已同步';
    });
    await flag();
    await page.waitForFunction(()=>vm.runtime.targets[1].x===44 && Object.values(vm.runtime.getTargetForStage().variables).some(v=>v.name==='起点' && Number(v.value)===44));
    console.log('绿旗后再改增量，行尾注释保留，起点和角色 X 从 39 增至 44');
    const sourceBeforeSave = await page.evaluate(()=>{
        const sprite = vm.runtime.targets[1];
        sprite.setDirection(0);
        sprite.setXY(44.5, 12.25);
        const clone = sprite.makeClone();
        if (!clone) throw Error('无法创建测试克隆');
        vm.runtime.addTarget(clone);
        clone.setXY(-99, -88);
        return _snapxCurrentEditor.editor.getValue();
    });
    const snapshot = page.waitForEvent('download',{timeout:8000});
    await page.getByText(/^(文件|File)$/).first().click({timeout:3000});
    await page.getByText('保存为 .snapx 原生工程',{exact:false}).first().click({timeout:3000});
    const runningFile = path.join(folder,'运行后保存.snapx');
    await (await snapshot).saveAs(runningFile);
    const runningZip = await require('../../scratch-gui/node_modules/jszip').loadAsync(fs.readFileSync(runningFile));
    const metadata = JSON.parse(await runningZip.file('manifest.json').async('string'));
    assert.deepEqual(metadata.sprites.map(t=>[t.name,t.direction,t.x,t.y]),[['信标',0,44.5,12.25]]);
    assert.equal(await runningZip.file('code.snapx').async('string'),sourceBeforeSave);
    await open(original);
    await sourceHas('移到([起点], 0)');
    await open(runningFile);
    await sourceHas('起点 += 5 // 计分');
    assert.deepEqual(await page.evaluate(()=>{
        const sprite = vm.runtime.targets[1];
        return [vm.runtime.targets.length,sprite.direction,sprite.x,sprite.y,Object.values(vm.runtime.getTargetForStage().variables).find(v=>v.name==='起点').value];
    }),[2,0,44.5,12.25,36]);
    await flag();
    await page.waitForFunction(()=>vm.runtime.targets[1].x===41);
    console.log('菜单另存、重开：克隆未写入，方向 0、坐标小数、初值 36 保留，绿旗后 X=41');
    await checkDragUndo();
    await checkFormatUndo();
    await checkLiteralData();
    async function checkScore() {
        const dir = path.join(folder,'计分');
        await project('init',dir);
        const source = `舞台 {
    结构 货物(数量, 单价)
    记录列表 清单: 货物 = [[2,3],[5,4],[1,9]]
    列表: "明细" = []
    常量 件数 = 3
    常量 奖金 = 7
}
角色 信标 {
    变量: "i" = 0
    函数 计分(a, b) {
        局部 金额 = a * b
        如果 (金额 > 10) {
            返回 金额 + $奖金
        } 否则 {
            返回 金额
        }
    }
    当 绿旗被点击 {
        清空列表("明细")
        循环 i 从 1 到 $件数 {
            加入列表(@计分(清单[i].数量, 清单[i].单价), "明细")
        }
        移到(明细[2], 明细[3])
    }
}`;
        for (const bonus of [7,13]) {
            const parts = source.replace('奖金 = 7','奖金 = '+bonus).split('角色 信标 {');
            fs.writeFileSync(path.join(dir,'舞台.snapx'),parts[0]);
            fs.writeFileSync(path.join(dir,'信标.snapx'),'角色 信标 {'+parts[1]);
            const output = path.join(folder,'计分产物'+bonus);
            await project('build',dir,output);
            for (const ext of ['sb3','snapx']) {
                await open(path.join(output,'计分.'+ext));
                await tab('SnapX');
                assert.ok(await page.evaluate(n=>Object.values(vm.runtime.targets[1].blocks._blocks)
                    .some(b=>b.opcode==='math_number' && Number(b.fields.NUM?.value)===n),bonus));
                for (let round=0;round<2;round++) {
                    await page.evaluate(()=>vm.runtime.targets[1].setXY(-90,-90));
                    await flag();
                    await page.waitForFunction(()=>vm.runtime.targets[1].x!==-90 && !vm.runtime.threads.length,null,{timeout:4000});
                    const result = await page.evaluate(()=>[Object.values(vm.runtime.getTargetForStage().variables)
                        .find(v=>v.name==='明细').value.map(Number),vm.runtime.targets[1].x,vm.runtime.targets[1].y]);
                    assert.deepEqual(result,[[6,20+bonus,9],20+bonus,9]);
                }
                console.log('计分',ext,bonus,'两轮通过');
            }
        }
    }
    async function checkProcedure() {
        const dir = path.join(folder,'过程');
        const output = path.join(folder,'过程输出');
        await project('init',dir);
        fs.writeFileSync(path.join(dir,'信标.snapx'),`角色 信标 {
    当 绿旗被点击 {
        更新(起点, 17)
    }
    定义 更新(横, 纵) {
        移到(形参("横"), 形参("纵"))
    }
}`);
        await project('build',dir,output);
        for (const ext of ['sb3','snapx']) {
            await open(path.join(output,'过程.'+ext));
            await tab('SnapX');
            await sourceHas('更新(');
            const opcodes = await page.evaluate(()=>Object.values(vm.runtime.targets[1].blocks._blocks).map(b=>b.opcode));
            for (const op of ['procedures_definition','procedures_call','motion_gotoxy']) assert.ok(opcodes.includes(op),op);
            await page.evaluate(()=>vm.runtime.targets[1].setXY(-90,-90));
            await flag();
            await page.waitForFunction(()=>vm.runtime.targets[1].x===36 && vm.runtime.targets[1].y===17,null,{timeout:4000});
            console.log('后置过程',ext,'信标(36,17)通过');
        }
    }
    async function checkLiveMonitors() {
        const root = fs.mkdtempSync(path.join(folder, 'live-'));
        const src = path.join(root, '计分');
        const out = path.join(root, '输出');
        await project('init', src);
        fs.writeFileSync(path.join(src, '舞台.snapx'), '舞台 {\n    变量: "分数" = 0\n}\n');
        fs.writeFileSync(path.join(src, '信标.snapx'), [
            '角色 信标 {', '    列表: "排名" = []', '    当 绿旗被点击 {',
            '        分数 = 17', '        清空列表("排名")', '        加入列表(分数, "排名")',
            '        显示变量("分数")', '        显示列表("排名")', '    }',
            '    当 收到消息("得分") {', '        分数 += 8', '        加入列表(分数, "排名")', '    }', '}'
        ].join('\n'));
        await project('build', src, out);
        for (const ext of ['sb3','snapx']) {
            await open(path.join(out, '计分.' + ext));
            await tab('SnapX');
            await sourceHas('显示变量');
            const visible = async (score, count) => {
                const handle = await page.waitForFunction(({score,count}) => {
                    const wrapper = document.querySelector('[class*="stage_monitor-wrapper"]');
                    if (!wrapper) return false;
                    if (wrapper.innerText.includes('Invalid offset')) throw Error(wrapper.innerText);
                    const panels = ['data_variable','data_listcontents'].map(op => wrapper.querySelector('[data-opcode="' + op + '"]'));
                    if (!panels[0]?.innerText.includes('分数') || !panels[1]?.innerText.includes('排名')) return false;
                    if (panels[0].querySelector('[class*="monitor_value_"]')?.innerText.trim() !== String(score)) return false;
                    const rows = [...panels[1].querySelectorAll('[class*="monitor_list-row_"]')];
                    if (rows.length !== count || !rows.every((row,i) => row.innerText.trim().endsWith(i ? '25' : '17'))) return false;
                    if (vm.runtime.targets.find(t=>t.getName()==='信标').lookupVariableByNameAndType('排名','list').value.length !== count) return false;
                    return [vm.runtime.renderer.canvas, ...panels].map(node => {
                        const {left,right,top,bottom} = node.getBoundingClientRect();
                        return {left,right,top,bottom};
                    });
                }, {score,count}, {timeout:4000});
                const bounds = await handle.jsonValue();
                await handle.dispose();
                const [stage, a, b] = bounds;
                for (const m of [a,b]) assert.ok(m.left >= stage.left-1 && m.right <= stage.right+1 &&
                    m.top >= stage.top-1 && m.bottom <= stage.bottom+1 && m.right > m.left && m.bottom > m.top, JSON.stringify(bounds));
                assert.ok(a.bottom <= b.top || b.bottom <= a.top || a.right <= b.left || b.right <= a.left, JSON.stringify(bounds));
            };
            await flag();
            await visible(17,1);
            await page.evaluate(()=>vm.runtime.startHats('event_whenbroadcastreceived', {BROADCAST_OPTION:'得分'}));
            await visible(25,2);
            await flag();
            await visible(17,1);
            console.log('监视器显示、更新、重开、舞台边界和遮挡通过',ext);
        }
    }
    await checkLiveMonitors();
    await checkProcedure();
    await checkScore();
    await checkBrokenScene();
    await open(original);
    await tab('SnapX');
    await sourceHas('移到([起点], 0)');
    // Delay only the return of the real compile; exercise the actual controls and VM.
    const pending = await page.evaluateHandle(() => {
        const editor = _snapxCurrentEditor;
        const compile = editor.compileLatestCodeSync;
        const start = vm.greenFlag;
        const state = {waiting:0, starts:0};
        const gate = new Promise(resolve => { state.release = resolve; });
        editor.compileLatestCodeSync = async function () {
            await compile.call(this);
            state.waiting++;
            await gate;
        };
        vm.greenFlag = function () {
            state.starts++;
            return start.call(this);
        };
        state.restore = () => {
            editor.compileLatestCodeSync = compile;
            vm.greenFlag = start;
            state.release();
        };
        vm.runtime.targets[1].setXY(91, 23);
        return state;
    });
    try {
        await flag();
        await page.waitForFunction(s=>s.waiting===1,pending,{timeout:4000});
        await page.locator('img[class*="stop-all"]').first().click({timeout:4000});
        await page.evaluate(s=>s.release(),pending);
        assert.deepEqual(await page.evaluate(s=>[s.starts,vm.runtime.targets[1].x],pending),[0,91]);
        await flag();
        await page.waitForFunction(s=>s.starts===1 && vm.runtime.targets[1].x===36,pending,{timeout:4000});
        console.log('同步期间按停止取消待启动绿旗，再次点击正常运行');
    } finally {
        await page.evaluate(s=>s.restore(),pending);
        await pending.dispose();
    }
}

(async () => {
    const browser = await chromium.launch({channel:'chrome', headless:true, args:['--mute-audio']});
    try {
        const page = await browser.newPage({viewport:{width:1440,height:900}});
        const folder = fs.mkdtempSync(path.join(os.tmpdir(),'snapx-sync-'));
        page.setDefaultTimeout(15000);
        try { await check(page, folder); } catch (err) {
            console.error(err.message);
            console.error(await page.evaluate(()=>[window._snapxCurrentEditor?.editor?.getValue(),
                [...document.querySelectorAll('input')].filter(e=>e.offsetWidth).map(e=>e.value),
                [...document.querySelectorAll('.blocklyBlockCanvas')].map(e=>e.textContent.slice(-120))]));
            throw err;
        }
    } finally { await browser.close(); }
})();

const fs=require('node:fs'),path=require('node:path'),assert=require('node:assert/strict');
module.exports=async(win,js,data)=>{
 const {app,dialog}=require('electron');
 const phase=process.argv.find(a=>a.startsWith('--phase=')).slice(8);
 const pause=ms=>new Promise(r=>setTimeout(r,ms));
 const wait=async expr=>{for(let n=0;n<160;n++){if(await js(expr))return;await pause(100)}throw Error('timeout '+expr+' '+await js('document.body.innerText.slice(-460)'))};
 const ready=async()=>{
  await wait('!!window.sxTest');
  for(let _t=0;_t<25;_t++){if(await js('(()=>{const b=Array.from(document.querySelectorAll("button")).find(b=>/No, I don|否，我不|不信任|不，我不/.test(b.innerText));if(!b)return false;b.click();return true})()'))break;await pause(100);}
  await wait('!!window.snapxProject && !!window.vm');
  await js('window.P=snapxProject;window.id=P.list().units[1].id; P.open(id).then(()=>true)');
  await wait('sxTest.editors.currentEditor?.editor.uri.path.toString().endsWith("/Dango Cat.snapx")');
  await js('window.cat=vm.runtime.targets.find(t=>t.isOriginal&&!t.isStage);window.stage=vm.runtime.getTargetForStage();true');
 };
 if(phase==='view') {
  assert.equal(win.isVisible(),false);
  await wait('!!window.sxTest');
  for(let _t=0;_t<25;_t++){if(await js('(()=>{const b=Array.from(document.querySelectorAll("button")).find(b=>/No, I don|否，我不|不信任|不，我不/.test(b.innerText));if(!b)return false;b.click();return true})()'))break;await pause(100);}
  await wait('!!window.snapxProject && !!window.vm');
  await js('window.P=snapxProject;window.id=P.list().units.find(u=>u.name==="Apple").id;P.open(id).then(()=>true)');
  if(process.env.SX_SCOPE==='edit'){
    await wait('P.models().some(m=>m.getValue()===P.read(id).text)');
    const state=await js(`(async()=>{
      const m=P.models().find(m=>m.getValue()===P.read(id).text);
      const t=vm.runtime.targets.find(t=>t.isOriginal&&t.getName()==='Apple'), stage=vm.runtime.getTargetForStage();
      const ids=()=>Object.values(t.blocks._blocks).filter(b=>b.opcode==='data_changevariableby' && b.fields.VARIABLE.value==='miss').map(b=>[b.topLevel,b.fields.VARIABLE.id]).sort();
      const edit=async text=>{m.pushEditOperations([],[{range:m.getFullModelRange(),text}],()=>null);await P.flush();return ids()};
      const before=m.getValue(), initial=ids();
      const anchor='当 作为克隆体启动';
      const at=before.indexOf(anchor);
      const target='改变变量(舞台.miss, 1)';
      const pos=before.indexOf(target,at);
      const local=await edit(before.slice(0,pos)+'改变变量(角色.miss, 3)'+before.slice(pos+target.length));
      const both=await edit(before.replace('等待(2)','等待(2.1)'));
      const final=await edit(before);
      return {initial,local,both,final,globalId:stage.lookupVariableByNameAndType('miss','').id,localId:t.lookupVariableByNameAndType('miss','').id,source:m.getValue(),status:P.list().units.map(u=>[!!u.draft,!!u.conflict])};
    })()`);
    console.log('APPLE scope', JSON.stringify(state));
    assert.notEqual(state.globalId,state.localId);
    for(const rows of [state.initial,state.both,state.final])assert.deepEqual(rows,[[false,state.globalId],[true,state.globalId]]);
    assert.deepEqual(state.local,[[false,state.localId],[true,state.globalId]]);
    assert.ok(state.status.every(s=>!s.some(Boolean)));
    const recovery=path.join(await js('decodeURIComponent(location.hash.slice(1))'),'.snapx-studio/recovery.sxproj');
    for(let n=0;n<65;n++){
      await pause(100);
      if(!fs.existsSync(recovery)) continue;
      const saved=JSON.parse(fs.readFileSync(recovery));
      if(saved.version>659 && saved.units.find(u=>u.name==='Apple').text===state.source){
        fs.copyFileSync(recovery,path.join(data,'checked.sxproj'));
        console.log('APPLE checkpoint',saved.version);app.exit(0);return;
      }
    }
    throw Error('no new recovery '+recovery);
  }
  await js('sxStudio.run("snapx.blocks").then(()=>true)');
  await wait('!!window.ScratchBlocks?.getMainWorkspace()?.getTopBlocks(false).length');
  await pause(1100);
  const result=await js(`(()=>{const w=ScratchBlocks.getMainWorkspace();const box=e=>{const r=e.getBoundingClientRect();return [r.left,r.top,r.width,r.height].map(Math.round)};return {name:vm.editingTarget.getName(),bounds:box(w.getParentSvg()),tops:w.getTopBlocks(false).map(b=>[b.type,box(b.getSvgRoot()),b.getDescendants().length]),count:w.getAllBlocks().length,vmCount:Object.keys(vm.editingTarget.blocks._blocks).length,scale:w.scale}})()`);
  console.log('APPLE',JSON.stringify(result));
  fs.writeFileSync(path.join(data,'view.png'),(await win.webContents.capturePage(undefined,{stayHidden:true})).toPNG());
  assert.equal(result.name,'Apple');assert.equal(result.count,result.vmCount);assert.ok(result.tops.length===(process.env.SX_SCOPE ? 4 : process.env.SX_LEGACY ? 3 : 2) && result.tops.every(t=>t[1][2]>0&&t[1][3]>0) && result.tops.some(t=>t[0]==='control_start_as_clone'&&t[2]>5));
  if(process.env.SX_LEGACY){
    assert.ok(result.tops.some(t=>t[0]==='data_changevariableby'));
    assert.equal(await js(`P.read(id).text.includes('miss += 1') && P.list().units.find(u=>u.id===id).draft`),true);
  }
  if(process.env.SX_PLAY){
    await js(`window.getClone=()=>vm.runtime.targets.find(t=>!t.isOriginal&&t.getName()==='Apple');window.readScore=()=>['得分','miss'].map(n=>vm.runtime.getTargetForStage().lookupVariableByNameAndType(n,'').value);document.querySelector('#stage-view [class*=green-flag_green-flag_]').click();true`);
    for(const [hit,points,miss] of [[true,1,0],[true,2,0],[false,2,1]]){
      await wait('getClone()?.y>0');
      await js(`(()=>{const x=getClone().x;vm.runtime.targets.find(t=>t.getName()==='Avery').setXY(${hit} ? x : (x>0?-190:190),-150);return true})()`);
      await wait('!getClone()');
      const pair=await js('readScore().map(Number)');console.log('APPLE score',pair);assert.deepEqual(pair,[points,miss]);
    }
    if(process.env.SX_SCOPE){
      const monitors=await js(`Array.from(document.querySelectorAll('#stage-view [class*=monitor_monitor-container]')).map(e=>e.innerText)`);
      console.log('APPLE monitors',JSON.stringify(monitors));
      fs.writeFileSync(path.join(data,'score.png'),(await win.webContents.capturePage(undefined,{stayHidden:true})).toPNG());
    }
    await js('vm.stopAll();true');
  }
  app.exit(0);return;
 }
 await ready();
 const root=await js('decodeURIComponent(location.hash.slice(1))');
 const folder=path.join(root,'角色/Dango Cat/造型');
 const snapshot=()=>js('[cat.getCostumes().map(x=>x.name),stage.getCostumes().map(x=>x.name),cat.currentCostume,cat.x,cat.y,P.read(id).text]');
 console.log('start',await snapshot(),fs.readdirSync(folder));
 if(phase==='creation') {
  assert.equal(win.isVisible(),false);
  const edit=async (unit,code)=>{
   await js(`P.open(${unit}).then(()=>true)`);
   await js(`(async()=>{const c=sxTest.editors.currentEditor.editor.getControl();c.focus();c.setSelection(c.getModel().getFullModelRange());c.trigger('keyboard','paste',{text:${JSON.stringify(code)}});await P.flush();return true})()`);
   const bad=await js('P.list().units.filter(u=>u.draft||u.conflict)');
   if(bad.length)throw Error(JSON.stringify([bad,await js('P.check()')]).slice(0,1200));
  };
  await edit('P.list().units[0].id',`舞台 {
    变量: 得分 = 0
    当 绿旗被点击 {
        显示变量("得分")
    }
}
`);
  const src=`角色 "Dango Cat" {
    造型: "dango cat"
    可见: 假
    当 绿旗被点击 {
        隐藏()
        克隆自己()
    }
    当 作为克隆体启动 {
        移到(0, 150)
        等待(0.2)
        显示()
        将y坐标增加(-5)
        等待(0.2)
        重复直到 (y坐标 < -155) {
            改变y(-5)
            如果 (碰到("Avery")) {
                得分 += 1
                删除此克隆体()
            }
        }
        删除此克隆体()
    }
    当 按下键("space") {
        如果 (碰到("舞台边缘")) {
            隐藏()
        }
    }
}
`;
  await edit('id',src);
  const before=await js('JSON.stringify(cat.blocks._blocks)');
  for(const [replacement,reason] of [['删除克隆()\n                miss += 1','删除'],['删除此克隆体()\n                miss += 1','删除'],['退出重复()','重复直到'],['得分 + = 1','+='],['如果 (碰到("我的GPT")) {\n                    隐藏()\n                }','我的GPT']]){
    const invalid=src.replace('删除此克隆体()',replacement);
    const diagnostics=await js(`(async()=>{const c=sxTest.editors.currentEditor.editor.getControl();c.getModel().setValue(${JSON.stringify(invalid)});await P.flush();return JSON.stringify(await P.check())})()`);
    console.log('draft',reason,diagnostics.slice(0,360));
    if(reason==='我的GPT'){
      await wait(`sxTest.editors.currentEditor.editor.getControl().getModel().getAllDecorations().some(d=>d.options.className==='squiggly-warning'&&d.range.startLineNumber===18)`);
      const marked=await js(`(()=>{const m=sxTest.editors.currentEditor.editor.getControl().getModel();return m.getAllDecorations().filter(d=>d.options.className==='squiggly-warning').map(d=>m.getValueInRange(d.range))})()`);
      console.log('warning',marked);assert.ok(marked.includes('"我的GPT"'));continue;
    }
    assert.ok(diagnostics.includes(reason));assert.equal(await js('JSON.stringify(cat.blocks._blocks)'),before);
  }
  await edit('id',src);
  await js(`window.sxSample=()=>{const t=vm.runtime.targets.find(t=>!t.isOriginal);return [cat.visible,t?.visible,t?.y,stage.lookupVariableByNameAndType('得分','')?.value,vm.runtime.targets.filter(t=>!t.isOriginal).length]};true`);
  assert.equal(await js('cat.visible'),false);
  const menus=await js(`Object.values(cat.blocks._blocks).filter(b=>b.opcode==='sensing_touchingobjectmenu').map(b=>b.fields.TOUCHINGOBJECTMENU.value)`);
  assert.ok(menus.includes('_edge_')&&menus.includes('Avery'),JSON.stringify(menus));
  await js('sxStudio.run("snapx.reference").then(()=>true)');
  await wait(`!!document.querySelector('.sx-reference-text input')`);
  await js(`(()=>{const input=window.sxQuery=document.querySelector('.sx-reference-text input');input.focus();input.dispatchEvent(new CompositionEvent('compositionstart',{bubbles:true}));input.value='ke';input.dispatchEvent(new InputEvent('input',{bubbles:true,isComposing:true}));return true})()`);
  await pause(120);
  assert.equal(await js('document.activeElement===sxQuery && sxQuery.value==="ke"'),true);
  await js(`sxQuery.value='克隆';sxQuery.dispatchEvent(new CompositionEvent('compositionend',{data:'克隆',bubbles:true}));true`);
  await wait(`document.querySelectorAll('.sx-entry').length===3`);
  console.log('IME',await js(`Array.from(document.querySelectorAll('.sx-entry summary'),e=>e.textContent)`));
  for(const [x,expected] of [[0,1],[0,2],[210,2]]){
    await js(`vm.runtime.targets.find(t=>t.isOriginal&&t.getName()==='Avery').setXY(${x},-70);document.querySelector('#stage-view [class*=green-flag_green-flag_]').click();true`);
    await wait('sxSample()[2]===150');
    const first=await js('sxSample()');assert.equal(first[1],false);
    await wait('sxSample()[2]===145');
    const visible=await js('sxSample()');assert.equal(visible[1],true);
    await wait('sxSample()[2]<120');
    const mid=await js('sxSample()');
    await wait('sxSample()[4]===0');
    const last=await js('sxSample()');
    console.log('creation',x,first,visible,mid,last);
    assert.equal(last[3],expected);assert.equal(last[0],false);
    await wait(`Array.from(document.querySelectorAll('#stage-view [class*=monitor_monitor-container]')).some(e=>e.getClientRects().length&&e.innerText.replace(/\\s/g,'')==='得分${expected}')`);
  }
  await js('sxStudio.run("snapx.blocks").then(()=>true)');
  await wait(`!!document.querySelector('.sx-library .blocklyFlyout .blocklyText')`);
  console.log('toolbox',await js(`Array.from(document.querySelectorAll('.sx-library *')).filter(e=>e.textContent==='控制').map(e=>e.outerHTML.slice(0,150))`));
  await js(`(()=>{const el=Array.from(document.querySelectorAll('.sx-library *')).find(e=>e.textContent==='控制');if(el){for(const type of ['mousedown','mouseup','click'])el.dispatchEvent(new MouseEvent(type,{bubbles:true}))}return true})()`);
  await pause(550);
  await js(`(()=>{const w=ScratchBlocks.getMainWorkspace(),fly=w.getFlyout(),control=fly.getWorkspace().getAllBlocks().find(b=>b.type==='control_repeat');if(control)fly.scrollbar_.set(control.getRelativeToSurfaceXY().y*fly.getWorkspace().scale-30);return true})()`);
  await pause(300);
  const rows=await js(`Array.from(document.querySelectorAll('.sx-library .blocklyFlyout [data-shapes] .blocklyText')).filter(e=>/重复执行|如果|否则/.test(e.textContent)).map(e=>{const p=e.closest('[data-shapes]').querySelector('.blocklyPath').getBoundingClientRect(),r=e.getBoundingClientRect();return [e.textContent,r.left-p.left,p.right-r.right,e.getAttribute('x'),e.getComputedTextLength(),r.top,r.width]}).filter(row=>row[6]>0)`);
  console.log('geometry',JSON.stringify(rows.slice(0,12)));
  fs.writeFileSync(path.join(data,'creation.png'),(await win.webContents.capturePage(undefined,{stayHidden:true})).toPNG());
  assert.ok(rows.length>0&&rows.every(r=>r[1]>=-1&&r[2]>=-1));assert.equal(win.isVisible(),false);
  app.exit(0);return;
 }
 if(phase==='score') {
  assert.equal(win.isVisible(),false);
  await js('P.open(P.list().units[0].id).then(()=>true)');
  await wait('sxTest.editors.currentEditor?.editor.uri.path.toString().endsWith("舞台.snapx")');
  const src='舞台 {\n    变量: "得分" = 0\n    当 绿旗被点击 {\n        设 得分 = 0\n        \n        等待(1)\n        设 得分 = 得分 + 1\n    }\n}\n';
  await js(`(()=>{const c=sxTest.editors.currentEditor.editor.getControl();c.focus();c.setSelection(c.getModel().getFullModelRange());c.trigger('keyboard','paste',{text:${JSON.stringify(src)}});return true})()`);
  await js('sxStudio.run("snapx.reference").then(()=>true)');
  await wait(`Array.from(document.querySelectorAll('.sx-entry summary')).some(n=>n.textContent==='显示变量')`);
  await js(`(()=>{const c=sxTest.editors.currentEditor.editor.getControl();c.setPosition({lineNumber:5,column:9});const entry=Array.from(document.querySelectorAll('.sx-entry')).find(e=>e.querySelector('summary').textContent==='显示变量');entry.parentElement.open=true;entry.open=true;entry.querySelector('button').click();return true})()`);
  await wait(`Object.values(vm.runtime.getTargetForStage().blocks._blocks).some(b=>b.opcode==='data_showvariable')`);
  await js(`document.querySelector('#stage-view [class*=green-flag_green-flag_]').click();true`);
  const values=[];
  for(const delay of [400,1150]){
   await pause(delay);
   values.push(await js(`Array.from(document.querySelectorAll('#stage-view [class*=monitor_monitor-container]')).filter(e=>e.getClientRects().length&&e.innerText.includes('得分')).map(e=>e.innerText.replace(/\\s/g,''))`));
  }
  fs.writeFileSync(path.join(data,'score.png'),(await win.webContents.capturePage(undefined,{stayHidden:true})).toPNG());
  assert.deepEqual(values,[['得分0'],['得分1']]);app.exit(0);return;
 }
 if(phase==='letters') {
  assert.equal(win.isVisible(),false);
  const wc=win.webContents;
  wc.debugger.attach('1.3');
  await wc.debugger.sendCommand('Emulation.setFocusEmulationEnabled',{enabled:true});
  const alphabet='abcdefghijklmnopqrstuvwxyz';
  const act=key=>js('sxStudio.run("snapx.'+key+'").then(()=>true)');
  const type=async(label,read)=>{
   for(const ch of alphabet){
    const keyCode=ch.charCodeAt(0)-32;
    for(const type of ['keyDown','keyUp'])await wc.debugger.sendCommand('Input.dispatchKeyEvent',{type,code:'Key'+ch.toUpperCase(),key:ch,windowsVirtualKeyCode:keyCode,...(type==='keyDown'?{text:ch}:{})});
   }
   await pause(320);
   const result=await js(read);
   console.log('letters',label,JSON.stringify(result),await js('document.activeElement.className'));
   return result;
  };
  const results=[];
  for(const mode of ['start','stage','costumes','blocks']){
   if(mode!=='start'){await act(mode);await pause(500)}
   if(mode==='costumes'){
    await wait(`!!document.querySelector('#view-2 canvas')`);
    const paintKey=await js(`(()=>{const node=sxTest.shell.getWidgetById('snapx.costumes').node;node.focus();return !node.dispatchEvent(new KeyboardEvent('keydown',{key:'b',code:'KeyB',bubbles:true,cancelable:true}))})()`);
    console.log('letters paint shortcut B',paintKey);assert.ok(paintKey,'brush shortcut in paint');
   }
   await js('P.open(id).then(()=>true)');await pause(260);
   await js(`window.control=sxTest.editors.currentEditor.editor.getControl();control.focus();control.setPosition({lineNumber:1,column:1});true`);
   results.push(await type(mode,'control.getValue().split("角色")[0]'));
   await js('control.trigger("keyboard","undo",null);true');await pause(200);
   await act('reference');await pause(200);
   await js(`window.searchBox=document.querySelector('.sx-reference-text input');searchBox.focus();searchBox.select();true`);
   results.push(await type(mode+' search','searchBox.value'));
  }
  assert.ok(results.every(t=>t===alphabet),JSON.stringify(results));assert.equal(win.isVisible(),false);app.exit(0);return;
 }
 if(phase==='preview') {
  assert.equal(win.isVisible(),false);
  const rel='角色/Dango Cat/造型/1-dango cat.svg';
  const file=path.join(root,rel), bytes=fs.readFileSync(file), before=await snapshot();
  await js(`(async()=>{const w=await sxTest.widgets.getOrCreateWidget('files');await sxTest.shell.activateWidget(w.id);await w.model.revealFile(sxTest.root.resolve(${JSON.stringify(rel)}));return true})()`);
  await wait(`Array.from(document.querySelectorAll('.theia-TreeNode')).some(n=>n.textContent.includes('1-dango cat.svg'))`);
  await pause(400);
  const point=await js(`(()=>{const e=Array.from(document.querySelectorAll('.theia-TreeNode *')).find(n=>n.childElementCount===0&&n.textContent.trim()==='1-dango cat.svg');if(!e)throw Error('missing SVG label');e.scrollIntoView({block:'nearest'});const r=e.getBoundingClientRect();const x=Math.round(r.left+15),y=Math.round(r.y+r.height/2);return {x,y,hit:document.elementFromPoint(x,y)?.textContent.slice(0,80)}})()`);
  assert.equal(point.hit,'1-dango cat.svg');
  const {x,y}=point;
  // Dispatch to the actual tree label. Hidden macOS windows may route native
  // mouse events to the enclosing tree instead of the row under the pointer.
  const openImage=()=>js(`(()=>{const elem=document.elementFromPoint(${x},${y});if(elem.textContent.trim()!=='1-dango cat.svg')throw Error('tree moved');elem.dispatchEvent(new MouseEvent('dblclick',{bubbles:true,cancelable:true,detail:2,clientX:${x},clientY:${y}}));return true})()`);
  await openImage();
  await wait(`document.querySelector('.sx-svg-viewport img')?.naturalWidth>0 && document.querySelector('.sx-svg-viewport img').clientWidth>0`);
  await openImage();await pause(250);
  assert.equal(await js(`document.querySelectorAll('.sx-svg-preview').length`),1);
  await pause(220);
  const shot=await win.webContents.capturePage(undefined,{stayHidden:true});
  fs.writeFileSync(path.join(data,'svg-preview.png'),shot.toPNG());
  const metrics=await js(`(()=>{const img=document.querySelector('.sx-svg-viewport img');const c=document.createElement('canvas');c.width=img.naturalWidth;c.height=img.naturalHeight;const ctx=c.getContext('2d');ctx.drawImage(img,0,0);const pixels=ctx.getImageData(0,0,c.width,c.height).data;return [c.width,c.height,img.clientWidth,img.clientHeight,pixels.some((x,i)=>i%4===3&&x>0)]})()`);
  console.log('SVG dimensions, fitted viewport, visible pixels',metrics);assert.ok(metrics[4]);
  await js(`document.querySelector('.sx-svg-bar button').click();true`);
  await wait(`document.querySelector('.sx-svg-original img')?.clientWidth===${metrics[0]}`);
  await js(`document.querySelector('.sx-svg-bar button:last-child').click();true`);
  await wait(`sxTest.editors.currentEditor?.editor.uri.path.toString().endsWith('/1-dango cat.svg')`);
  assert.deepEqual(fs.readFileSync(file),bytes);assert.deepEqual(await snapshot(),before);
  assert.equal(win.isVisible(),false);app.exit(0);return;
 }
 if(phase==='workflow'){
 const input=async text=>{
  await js(`(()=>{const c=sxTest.editors.currentEditor.editor.getControl();c.focus();c.setSelection(c.getModel().getFullModelRange());const d=new DataTransfer();d.setData('text/plain',${JSON.stringify(text)});document.activeElement.dispatchEvent(new ClipboardEvent('paste',{clipboardData:d,bubbles:true,cancelable:true}));return true;})()`);
  await wait('P.read(id).text==='+JSON.stringify(text));
  return js('P.check()');
 };
 const shot=async name=>fs.writeFileSync(path.join(data,name+'.png'),(await win.webContents.capturePage(undefined,{stayHidden:true})).toPNG());
 const script=(await snapshot())[5].trimEnd().slice(0,-1)+'    当 绿旗被点击 {\n        移到(71, 23)\n    }\n}\n';
 assert.deepEqual(await input(script),[]);
 const play=async()=>{
  const point=await js(`(()=>{const r=document.querySelector('#stage-view [class*=green-flag_green-flag_]').getBoundingClientRect();return {x:Math.round(r.x+r.width/2),y:Math.round(r.y+r.height/2)}})()`);
  for(const type of ['mouseMove','mouseDown','mouseUp'])win.webContents.sendInputEvent({type,...point,button:'left',clickCount:1});
  await pause(550);
 };
 await play();assert.deepEqual((await snapshot()).slice(3,5),[71,23]);
 const history=async label=>{
  const edit=require('electron').Menu.getApplicationMenu().items.find(i=>i.label==='编辑');
  await edit.submenu.items.find(i=>i.label===label).click();
 };
 const bad=script.replace('71, 23)','71, ');
 assert.ok((await input(bad)).length);
 await history('撤销');await wait('P.read(id).text==='+JSON.stringify(script));
 await history('重做');await wait('P.read(id).text==='+JSON.stringify(bad));
 console.log('PASS Edit menu undo and redo Monaco draft');
 await js('P.open(P.list().units[0].id).then(()=>true)');
 await js('vm.renameSprite(cat.id,"小丸子");P.flush().then(()=>true)');
 fs.copyFileSync(path.join(folder,'1-dango cat.svg'),path.join(folder,'2-侧身.svg'));
 await pause(1150);
 const issues=await js('P.check()');
 assert.equal(issues.length,1);assert.equal(issues[0].line,6);
 assert.deepEqual(issues[0].message.match(/第\s*\d+\s*行/g),['第 6 行']);
 await wait(`sxTest.problems.findMarkers({uri:sxTest.root.resolve(P.read(id).path)}).some(m=>m.data.range.start.line===5)`);
 console.log('PASS local draft diagnostic',issues[0]);
 await js('P.open(id).then(()=>true)');await pause(300);await shot('invalid');
 assert.match((await snapshot())[5],/71, /);assert.match((await snapshot())[5],/小丸子/);assert.match((await snapshot())[5],/侧身/);
 await js('sxStudio.run("snapx.export").then(()=>true,()=>false)');
 assert.ok(!fs.existsSync(path.join(data,'delivered.sb3')));
 let picks=0;dialog.showSaveDialog=async()=>{picks++;return {canceled:true}};
 await js('sxStudio.run("core.save").then(()=>true,()=>false)');
 assert.equal(picks,1);assert.equal(await js('P.list().untitled'),true);
 assert.deepEqual(await input((await snapshot())[5].replace('71, ','92, -33)')),[]);
 for(const command of ['beside','costumes','sounds','blocks']){
  await js(`sxStudio.run("snapx.${command}").then(()=>true)`);await pause(600);
  const visible=await js(`['blocks','costumes','sounds'].filter(v=>sxTest.shell.getWidgetById('snapx.'+v)?.isVisible)`);
  assert.deepEqual(visible,[command==='beside'?'blocks':command]);
  assert.ok(await js('sxTest.editors.all.some(w=>w.isVisible && w.editor.uri.path.toString().endsWith("Dango Cat.snapx"))'));
  assert.ok(!await js('document.body.innerText.includes("呀，出错了")'));await shot(command);
 }
 await js('P.open(id).then(()=>true)');await pause(450);await play();
 assert.deepEqual((await snapshot()).slice(3,5),[92,-33]);await shot('repaired');
 await js('sxStudio.run("snapx.export").then(()=>true)');
 const {scene}=await require('./storage/project.cjs').fromZip(fs.readFileSync(path.join(data,'delivered.sb3')));
 assert.deepEqual(scene.targets.filter(t=>!t.isStage).map(t=>[t.name,t.x,t.y,t.costumes.map(c=>c.name)]),[['小丸子',-15,30,['dango cat','侧身']]]);
 console.log('PASS cross-view draft, rename, copy, cancel, repair, green flag, exported initial pose');
 } else if(phase==='first'){
  fs.copyFileSync(path.join(folder,'1-dango cat.svg'),path.join(folder,'2-dango cat 2.svg'));
  await pause(1800);
  console.log('copy',await snapshot(),fs.readdirSync(folder));
  fs.writeFileSync(path.join(root,'背景','2-海面.svg'),'<svg xmlns="http://www.w3.org/2000/svg" width="480" height="360"><rect width="480" height="360" fill="#468"/></svg>');
  fs.writeFileSync(path.join(folder,'3-蓝点.png'),Buffer.from(await js(`(()=>{const c=document.createElement('canvas');c.width=c.height=48;const ctx=c.getContext('2d');ctx.fillStyle='#5599ee';ctx.fillRect(0,0,48,48);return c.toDataURL().split(',')[1]})()`),'base64'));
  await pause(2100);
  console.log('more',await snapshot(),fs.readdirSync(folder));
  win.setContentSize(1280,614);
  await js('sxTest.shell.revealWidget("problems").then(()=>true)');
  await js('sxTest.shell.expandPanel("left");sxTest.shell.resize(125,"bottom");true');
  await wait('sxTest.shell.isExpanded("bottom") && sxTest.shell.isExpanded("left")');
  await pause(400);
  await js('sxStudio.run("snapx.costumes").then(()=>true)');
  await wait('!!document.querySelector("#view-2 canvas")');
  await wait('!sxTest.shell.isExpanded("left") && !sxTest.shell.isExpanded("bottom") && sxTest.shell.isExpanded("right")');
  await pause(900);
  const geom=await js(`(()=>{const p=document.querySelector('#view-2');const list=[p,...p.querySelectorAll('*')];return list.filter(x=>x.offsetWidth && (x.nodeName==='CANVAS'||x.children.length||x.title)).map(x=>{const r=x.getBoundingClientRect();return [String(x.className).split(' ')[0],x.title||'',...[r.x,r.y,r.width,r.height,x.offsetWidth,x.scrollWidth].map(Math.round)]})})()`);
  fs.writeFileSync(path.join(data,'geom.json'),JSON.stringify(geom,null,1));
  fs.writeFileSync(path.join(data,'paint.png'),(await win.webContents.capturePage(undefined,{stayHidden:true})).toPNG());
  console.log('panel',geom[0],geom.find(x=>x[0].includes('canvas-controls')));
  assert.equal((await snapshot())[0].length,3);
  assert.equal((await snapshot())[1].length,2);
  const click=async expr=>{
    const pt=await js(`(()=>{const r=(${expr}).getBoundingClientRect();return {x:Math.round(r.x+r.width/2),y:Math.round(r.y+r.height/2)}})()`);
    for (const type of ['mouseMove','mouseDown','mouseUp']) win.webContents.sendInputEvent({type,...pt,button:'left',clickCount:1});
    await pause(300);
  };
  const thumb=i=>`document.querySelectorAll('#view-2 .react-contextmenu-wrapper')[${i}]`;
  await click(thumb(2)); await wait('cat.currentCostume===2');
  await click(thumb(0)); await wait('cat.currentCostume===0');
  const zoom=`document.querySelector('#view-2 img[alt="Zoom In"]')`;
  const canvas=async()=> (await win.webContents.capturePage(undefined,{stayHidden:true})).toPNG();
  const before=await canvas();await click(zoom);assert.ok(!before.equals(await canvas()));
  await click(`document.querySelector('#view-2 img[alt="Zoom Reset"]')`);
  await js('P.open(id).then(()=>true)');
  await wait('sxTest.shell.isExpanded("bottom") && sxTest.shell.isExpanded("left")');
  await pause(500);
  fs.writeFileSync(path.join(data,'source.png'), await canvas());
  await js('Promise.all([sxTest.shell.collapsePanel("left"),sxTest.shell.collapsePanel("bottom")]).then(()=>true)');
  await js('sxStudio.run("snapx.costumes").then(()=>true)');await pause(400);
  await js('sxTest.shell.getWidgetById("snapx.costumes").close();true');await pause(450);
  assert.equal(await js('sxTest.shell.isExpanded("bottom") || sxTest.shell.isExpanded("left")'), false);
  console.log('PASS panels, thumbnails, zoom, restore, hidden on close');
  const formal=path.join(data,'正式作品');
  dialog.showSaveDialog=async()=>({canceled:false,filePath:formal});
  await js('sxStudio.run("snapx.export").then(()=>true)');
  assert.equal(await js('sxStudio.run("core.save")'),true);
  await wait(`decodeURIComponent(location.hash.slice(1))===${JSON.stringify(formal)}`);
  await ready();
  await pause(1100);
  console.log('saved',await snapshot());
  assert.equal((await snapshot())[0].length,3);
 } else if (phase==='reopen') {
  await pause(850);
  assert.equal((await snapshot())[0].length,3);
  const pic=f=>path.join(folder,f);
  const original=pic('1-dango cat.svg');
  const capital=pic('1-Dango Cat.svg'), unsupported=pic('1-Dango Cat.webp');
  const bytes=fs.readFileSync(original);
  fs.renameSync(original,capital);
  await wait(`cat.getCostumes()[0]?.name==="Dango Cat" && P.read(id).text.includes('造型: "Dango Cat"')`);
  await js('P.flush().then(()=>true)');
  assert.equal(await js('sxStudio.run("core.save")'),true);
  assert.deepEqual(fs.readFileSync(capital),bytes);
  assert.ok(fs.readdirSync(folder).includes('1-Dango Cat.svg'));
  fs.renameSync(capital,unsupported);
  await wait('document.body.innerText.includes("1-Dango Cat.webp")');
  assert.equal((await snapshot())[0][0],'Dango Cat');
  assert.deepEqual(fs.readFileSync(unsupported),bytes);
  fs.renameSync(unsupported,capital);
  await wait('document.body.innerText.includes("分体工程")');
  await js('vm.renameCostume(0,"dango cat");P.flush().then(()=>true)');
  assert.equal(await js('sxStudio.run("core.save")'),true);
  assert.ok(fs.readdirSync(folder).includes('1-dango cat.svg'));
  assert.deepEqual(fs.readFileSync(original),bytes);
  console.log('PASS case-only rename from disk and VM, unsupported suffix and recovery');
  for(const bad of ['乱写.svg','2-重复.svg','5-跳号.svg','4-蓝点.svg']) {
    fs.copyFileSync(original,pic(bad));
    await pause(900);
    assert.equal((await snapshot())[0].length,3);
    assert.ok((await js('sxDirectory("images")')).errors.length);
    fs.unlinkSync(pic(bad));
  }
  fs.writeFileSync(pic('4-损坏.svg'),'<svg');
  await pause(900);
  assert.equal((await snapshot())[0].length,3);
  assert.ok(await js('document.body.innerText.includes("SVG 格式无效")'));
  fs.unlinkSync(pic('4-损坏.svg'));
  fs.renameSync(original,pic('1-猫-起跳.svg'));
  await wait('cat.getCostumes()[0].name==="猫-起跳" && P.read(id).text.includes("猫-起跳")');
  await js('P.flush().then(()=>true)');
  fs.unlinkSync(pic('2-dango cat 2.svg'));
  await wait('cat.getCostumes().length===2 && !P.read(id).text.includes("dango cat 2")');
  await js('P.flush().then(()=>true)');
  assert.ok(fs.existsSync(pic('2-蓝点.png')));
  assert.equal(await js('sxStudio.run("core.save")'),true);
  fs.copyFileSync(pic('1-猫-起跳.svg'),pic('3-新造型.svg'));
  await wait('cat.getCostumes().length===3 && P.read(id).text.includes("新造型")');
  await js('P.flush().then(()=>true)');
  assert.equal(await js('sxStudio.run("core.save")'),true);
  await js('vm.deleteCostume(2);P.flush().then(()=>true)');
  assert.equal(await js('sxStudio.run("core.save")'),true);
  assert.ok(!fs.existsSync(pic('3-新造型.svg')));
  console.log('PASS invalid, duplicate, gap, rename, delete, renumber, reverse delete',await snapshot());
  fs.renameSync(pic('1-猫-起跳.svg'),pic('2-猫-起跳.svg'));
  fs.renameSync(pic('2-蓝点.png'),pic('1-蓝点.png'));
  await wait('cat.getCostumes()[0].name==="蓝点" && cat.currentCostume===1');
  await js('P.flush().then(()=>true)');
  assert.equal(await js('sxStudio.run("core.save")'),true);
  fs.unlinkSync(pic('1-蓝点.png'));
 } else {
  await pause(1200);
  assert.deepEqual((await snapshot())[0],['猫-起跳']);
  assert.equal(await js('sxStudio.run("core.save")'),true);
  assert.deepEqual(fs.readdirSync(folder).map(f=>f.normalize('NFC')),['1-猫-起跳.svg']);
  await js('sxStudio.run("snapx.export").then(()=>true)');
  fs.unlinkSync(path.join(folder,'1-猫-起跳.svg'));
  await wait('cat.getCostumes()[0]?.name==="空白造型" && P.read(id).text.includes("空白造型")');
  await js('P.flush().then(()=>true)');
  assert.ok(fs.existsSync(path.join(folder,'1-空白造型.svg')));
  console.log('PASS last costume removed, transparent fallback created');
  const {scene}=await require('./storage/project.cjs').fromZip(fs.readFileSync(path.join(data,'delivered.sb3')));
  assert.deepEqual(scene.targets.map(t=>t.costumes.length),[2,1]);
  console.log('PASS re-open and delete without re-import; SB3 archive checked');
 }
 assert.equal(win.isVisible(),false);app.exit(0);
};

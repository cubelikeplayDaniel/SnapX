const assert=require('node:assert/strict');
module.exports=async(win,js,data)=>{
 const {dialog,shell,app}=require('electron'),opened=[],asked=[];
 const pause=ms=>new Promise(r=>setTimeout(r,ms));
 async function wait(f,name){for(let n=0;n<110;n++){if(await f())return;await pause(100)}throw Error('timeout '+name+' '+JSON.stringify({asked,opened})+' '+await js('document.body.innerText.slice(-250)'))}
 await wait(()=>js('!!window.sxTest'),'studio');
 await js('Array.from(document.querySelectorAll("button")).find(b=>/No, I don|否，我不|不信任|不，我不/.test(b.innerText))?.click(); true');
 await wait(()=>js('!!window.sxTest.editors.currentEditor'),'project');
 const initial=win.webContents.getURL();
 const file=require('node:path').join(data,'link.svg');
 require('node:fs').writeFileSync(file,'<svg xmlns="http://www.w3.org/2000/svg"/>');
 await js('sxTest.editors.open(sxTest.root.withPath('+JSON.stringify(file)+'),{preview:false,mode:"activate"}).then(()=>true)');
 await wait(()=>js('sxTest.editors.currentEditor?.editor.uri.path.toString().endsWith("link.svg") && !!document.querySelector(".monaco-editor .detected-link")'),'svg link');
 dialog.showMessageBox=async(w,o)=>{asked.push(o.detail);return {response:asked.length===1?0:1}};
 shell.openExternal=async href=>{opened.push(href)};
 const pt=await js('(()=>{const c=sxTest.editors.currentEditor.editor.getControl();c.focus();const r=c.getDomNode().querySelector(".detected-link").getBoundingClientRect();return {x:Math.round(r.left+20),y:Math.round(r.top+r.height/2)}})()');
 const wc=win.webContents;
 wc.sendInputEvent({type:'mouseMove',...pt,modifiers:['meta']});await pause(200);
 for(const type of ['mouseDown','mouseUp'])wc.sendInputEvent({type,...pt,button:'left',clickCount:1,modifiers:['meta']});
 await wait(()=>opened.length,'cmd click');
 assert.deepEqual(opened,['http://www.w3.org/2000/svg']);
 await js('window.open("https://example.com/path","_blank");true');await wait(()=>asked.length===2,'cancel');await pause(100);
 await js('window.open("about:blank");true');await pause(150);
 assert.equal(asked.length,2);assert.equal(opened.length,1);assert.equal(wc.getURL(),initial);assert.equal(win.isVisible(),false);
 console.log('PASS SVG cmd click, cancel, blocked non-web, retained editor');app.exit(0);
};

// Install a probe only into a disposable, isolated verification copy.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const os = require('node:os');
const cp = require('node:child_process');
async function probe(win,js,data) {
  assert.equal(win.isVisible(),false);
  const {app} = require('electron');
  try {
    for(let n=0;n<300;n++) {
      if(await js('!!window.snapxProject && !!window.sxTest && !!window.vm')) break;
      await new Promise(resolve=>setTimeout(resolve,100));
    }
    const result=JSON.parse(await js(`(async()=>{try {
      const P=window.snapxProject, u=P.list().units.find(u=>u.name==='函数验收');
      await P.open(u.id);
      const T=vm.runtime.targets.find(t=>t.isOriginal&&!t.isStage);
      const m=P.models().find(m=>m.getValue()===P.read(u.id).text);
      const edit=async text=>{m.pushEditOperations([],[{range:m.getFullModelRange(),text}],()=>null);await P.flush()};
      const before=m.getValue();
      const code=before.slice(0,before.lastIndexOf('}'))+'当 绿旗被点击 {\\n    重复 无限 次 {\\n        克隆自己()\\n        等待(2)\\n    }\\n}\\n}\\n';
      await edit(code);
      const graph=()=>Object.values(T.blocks._blocks);
      const opcodes=graph().map(x=>x.opcode);
      const vars=Object.values(vm.runtime.getTargetForStage().variables).map(v=>v.name);
      const change=async v=>{const wait=graph().find(x=>x.opcode==='control_wait');if(!wait)throw Error(JSON.stringify(P.check()));
        const number=T.blocks._blocks[wait.inputs.DURATION.block];
        T.blocks.changeBlock({id:number.id,element:'field',name:'NUM',value:String(v)});
        vm.emitWorkspaceUpdate();await P.flush();};
      await change(4);
      const text=m.getValue();
      await edit(text.replace('等待(4)','等待(6)'));
      const seconds=graph().find(x=>x.opcode==='control_wait');
      const value=T.blocks._blocks[seconds.inputs.DURATION.block].fields.NUM.value;
      await change(7);
      return JSON.stringify({vars,opcodes,text,value,final:m.getValue(),status:P.list().units.map(x=>[x.draft,x.conflict])});
    } catch(e){return JSON.stringify({failure:String(e.stack||e)})}
    })()`));
    fs.writeFileSync(path.join(data,'apple.json'),JSON.stringify(result,null,2));
    if(result.failure) throw Error(result.failure);
    assert.ok(result.opcodes.includes('control_forever') && !result.opcodes.includes('control_repeat'));
    assert.ok(result.opcodes.includes('control_create_clone_of')&&!result.vars.includes('无限'));
    assert.match(result.text,/等待\(4\)/);assert.equal(Number(result.value),6);assert.match(result.final,/等待\(7\)/);
    assert.ok(result.status.every(([draft,conflict])=>!draft&&!conflict));
    assert.equal(win.isVisible(),false);
    fs.writeFileSync(path.join(data,'apple-pass'),'ok');app.exit(0);
  } catch(e) {fs.writeFileSync(path.join(data,'apple-error'),e.stack||String(e));app.exit(1);}
}
module.exports=probe;
if (require.main===module) (async()=>{
  const temp=fs.mkdtempSync(path.join(os.tmpdir(),'sx-apple-desktop-'));
  console.log('Evidence:',temp);
  const app=path.join(temp,'Test.app');
  const source=path.resolve(process.argv[2]);
  fs.accessSync(path.join(source,'Contents/Resources/app/probe.cjs'));
  await require('./verify-functions.cjs').prepare(temp);
  assert.ok(fs.existsSync(path.join(temp,'.snapx-verify')));
  cp.execFileSync('ditto',[source,app]);
  try {
    fs.copyFileSync(__filename,path.join(app,'Contents/Resources/app/probe.cjs'));
    cp.execFileSync('codesign',['--force','--sign','-',app]);
    cp.execFileSync(path.join(app,'Contents/MacOS/Electron'),['--verify'],{env:{...process.env,SX_TEST_DIRECTORY:temp},stdio:'inherit',timeout:90000});
    assert.ok(fs.existsSync(path.join(temp,'apple-pass')));
    console.log('PASS hidden desktop: forever, self clone, stage variables, 2 -> 4 -> 6 -> 7');
  }finally{
    for(const n of ['apple.json','apple-error'])if(fs.existsSync(path.join(temp,n))) console.log(fs.readFileSync(path.join(temp,n),'utf8').slice(0,1200));
    fs.rmSync(app,{recursive:true,force:true});
  }
})();

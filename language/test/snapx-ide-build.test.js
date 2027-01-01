const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const http = require('node:http');
const verifyIde = require('../../tools/verify-ide.cjs');

test('完整验收拒绝同名旧脚本和旧页面，即使服务返回成功',async t=>{
    const dir = fs.mkdtempSync(path.join(os.tmpdir(),'sx-ide-'));
    t.after(()=>fs.rmSync(dir,{recursive:true,force:true}));
    const html = '<script defer src="editor.js?v=1"></script>';
    fs.writeFileSync(path.join(dir,'editor.html'),html);
    fs.writeFileSync(path.join(dir,'editor.js'),'current');
    let entry = 'old', page = html;
    const server = http.createServer((req,res)=>res.end(req.url==='/ide/editor.js?v=1'?entry:page));
    await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
    t.after(()=>server.close());
    const url = `http://127.0.0.1:${server.address().port}/ide/editor.html`;
    await assert.rejects(verifyIde(url,dir),/editor\.js 与本次构建不一致/);
    entry = 'current';
    assert.equal(await verifyIde(url,dir),1);
    page = 'old';
    await assert.rejects(verifyIde(url,dir),/editor\.html 与本次构建不一致/);
});

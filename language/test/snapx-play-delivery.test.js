const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const build = require('../../tools/build-play-example.cjs');

test('网页试玩必须先通过同一份交付包的命名场景，失败时不能回退到结构校验', t=>{
    const root = fs.mkdtempSync(path.join(os.tmpdir(),'snapx-play-check-'));
    t.after(()=>fs.rmSync(root,{recursive:true,force:true}));
    const src = path.join(root,'源码'), out = path.join(root,'待试玩');
    fs.cpSync(path.resolve(__dirname,'../../examples/load-meter'),src,{recursive:true});
    const file = path.join(src,'acceptance.json');
    const suite = JSON.parse(fs.readFileSync(file));
    suite[0].steps[1].expect['@stage']['var:读数'] = 999;
    fs.writeFileSync(file,JSON.stringify(suite));
    const run = ()=>build(src,out,{stdio:'pipe',encoding:'utf8'});
    fs.unlinkSync(file);
    assert.throws(run,/缺少验收文件.*acceptance\.json/);
    assert.equal(fs.existsSync(out),false);
    fs.writeFileSync(file,JSON.stringify(suite));
    assert.throws(run,error=>{
        const report = JSON.parse(error.stdout.trim().split('\n').at(-1));
        assert.equal(report.code,'E_REPLAY');
        assert.equal(report.firstIssue.actual,24);
        assert.equal(report.firstIssue.expected,999);
        assert.equal(report.firstIssue.packages.length,2);
        return true;
    });
    assert.equal(fs.existsSync(out),false);
    suite[0].steps[1].expect['@stage']['var:读数'] = 24;
    fs.writeFileSync(file,JSON.stringify(suite));
    assert.deepEqual(run().sort(),['载重表.sb3','载重表.snapx']);
});

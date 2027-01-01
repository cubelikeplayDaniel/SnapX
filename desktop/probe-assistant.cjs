const assert = require('node:assert/strict');
const http = require('node:http');
module.exports = async function verify({ js, wait, act, capture }) {
  const requests = [];
  const service = http.createServer((req, res) => {
    let body = '';
    req.on('data', (b) => (body += b));
    req.on('end', () => {
      const data = JSON.parse(body);
      requests.push(data);
      if (requests.length === 2) return;
      res.setHeader('Content-Type', 'application/json');
      res.end(
        JSON.stringify({
          message: { content: requests.length === 1 ? '测试应答' : '移动(25)' },
          prompt_eval_count: 12,
          eval_count: 4,
        }),
      );
    });
  });
  await new Promise((r) => service.listen(0, '127.0.0.1', r));
  try {
    const endpoint = 'http://127.0.0.1:' + service.address().port;
    await js(`sxModel('save',{url:${JSON.stringify(endpoint)},model:'test-fixture',limit:512})`);
    await act(async () => {
      await P.open(roleId);
      const ctrl = sxTest.editors.currentEditor.editor.getControl();
      const model = ctrl.getModel();
      const offset = model.getValue().indexOf('移动(37)');
      if (offset < 0) throw Error('选区不存在');
      const { lineNumber: l, column: c } = model.getPositionAt(offset);
      ctrl.setSelection({
        startLineNumber: l,
        startColumn: c,
        endLineNumber: l,
        endColumn: c + '移动(37)'.length,
      });
      await sxStudio.run('snapx.assistant');
    });
    await wait('!!document.querySelector("[data-do=ask]")');
    await js(
      `document.querySelector('dialog textarea').value='只问问题';document.querySelector('[data-do=ask]').click()`,
    );
    await wait('document.querySelector("dialog pre").textContent==="测试应答"');
    assert.equal(JSON.parse(requests[0].messages[1].content).selection, '');
    assert.equal(requests[0].options.num_predict, 512);
    await js('document.querySelector("[data-do=explain]").click()');
    for (let i = 0; i < 100 && requests.length < 2; i++) await new Promise((r) => setTimeout(r, 25));
    assert.equal(JSON.parse(requests[1].messages[1].content).selection, '移动(37)');
    await js('document.querySelector("[data-stop]").click()');
    await wait('!document.querySelector("[data-do=patch]").disabled');
    assert.equal(await js('document.querySelector("dialog [role=status]").textContent'), '请求已取消');
    await js('document.querySelector("[data-do=patch]").click()');
    await wait('document.querySelectorAll("dialog[open]").length===2');
    await js(
      `(()=>{let m=modelFor(roleId);m.setValue(m.getValue().replace('移动(37)','移动(36)'));document.querySelectorAll('dialog[open]')[1].querySelector('button:last-child').click()})()`,
    );
    await wait('document.querySelector("dialog [role=status]").textContent.includes("工程已改变")');
    assert.match(await js('P.read(roleId).text'), /移动\(36\)/);
    await capture('assistant-conflict');
    await js('document.querySelector("[data-close]").click()');
    await act(async () => {
      const m = modelFor(roleId);
      m.setValue(m.getValue().replace('移动(36)', '移动(37)'));
      await P.flush();
    });
  } finally {
    service.closeAllConnections();
    service.close();
  }
};

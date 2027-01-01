import type { editor } from '@theia/monaco-editor-core';
const call = (op: string, data?: unknown) => (window as any).sxModel(op, data);
export async function assistant(control?: editor.ICodeEditor) {
  const project = (window as any).snapxProject;
  const model = control?.getModel(),
    selection = control?.getSelection();
  const selected = model && selection ? model.getValueInRange(selection) : '';
  const before = model?.getValue();
  const offset = model && selection ? model.getOffsetAt(selection.getStartPosition()) : 0;
  const cfg = await call('load');
  const d = document.createElement('dialog');
  d.className = 'sx-review';
  d.style.cssText = 'width:min(640px,85vw);max-height:80vh;overflow:auto;';
  d.innerHTML = `<h3>SnapX 助手</h3><details><summary>模型设置 · Ollama</summary>
 <form style="display:grid;gap:8px;margin:10px 0"><label>地址 <input name="url" size="46"></label><label>模型 <input name="model" size="30"></label><label>单次输出上限 <input name="limit" type="number" min="64" max="8192"></label><label>密钥 <input name="key" type="password" autocomplete="off"></label><label><input type="checkbox" name="clear"> 清除已保存的密钥</label><button class="theia-button">保存设置</button></form></details>
 <p data-endpoint></p><textarea style="width:98%;min-height:72px;resize:vertical" placeholder="描述问题，或选中源码后说明想怎样修改"></textarea>
 <p><button class="theia-button" data-do="ask">仅提问</button><button class="theia-button" data-do="explain">解释选区</button><button class="theia-button" data-do="patch">预览修改</button><button class="theia-button" data-stop>取消请求</button></p><pre style="white-space:pre-wrap;max-height:36vh;overflow:auto"></pre><span role="status"></span><button class="theia-button" data-close>关闭</button>`;
  const f = d.querySelector('form')!,
    field = (k: string) => f.elements.namedItem(k) as HTMLInputElement;
  const status = d.querySelector<HTMLElement>('[role=status]')!,
    out = d.querySelector('pre')!,
    stop = d.querySelector<HTMLButtonElement>('[data-stop]')!;
  function show() {
    for (const name of ['url', 'model', 'limit']) field(name).value = cfg[name];
    field('key').value = '';
    field('clear').checked = false;
    field('key').placeholder = cfg.hasKey ? '已保存，留空不更改' : '可选';
    d.querySelector('details')!.open = !cfg.model;
    d.querySelector('[data-endpoint]')!.textContent =
      (cfg.model || '模型未配置') +
      ' · ' +
      cfg.url +
      ' · 已选 ' +
      selected.length +
      ' 字。仅提问不发送源码。';
  }
  show();
  let pending = false;
  const set = (v: boolean) => {
    pending = v;
    stop.disabled = !v;
    for (const b of Array.from(d.querySelectorAll<HTMLButtonElement>('[data-do]')))
      b.disabled =
        v || !cfg.model || (b.dataset.do !== 'ask' && !selected) || (b.dataset.do === 'patch' && !project);
  };
  set(false);
  const report = (e: any) => {
    status.textContent = e.message || String(e);
  };
  f.onsubmit = async (e) => {
    e.preventDefault();
    try {
      const data = Object.fromEntries(new FormData(f).entries());
      await call('save', data);
      Object.assign(cfg, await call('load'));
      show();
      set(pending);
      status.textContent = '设置已保存';
    } catch (e) {
      report(e);
    }
  };
  stop.onclick = () => void call('cancel');
  d.querySelector<HTMLButtonElement>('[data-close]')!.onclick = () => d.close();
  d.onclose = () => {
    if (pending) void call('cancel');
    d.remove();
  };
  for (const button of Array.from(d.querySelectorAll<HTMLButtonElement>('[data-do]')))
    button.onclick = async () => {
      const mode = button.dataset.do!,
        question = d.querySelector('textarea')!.value;
      set(true);
      out.textContent = '';
      status.textContent = '正在请求…';
      try {
        if (mode !== 'explain' && !question.trim()) throw Error('请填写问题或修改要求');
        let file: any;
        if (mode === 'patch') {
          const i = project.models().indexOf(model);
          if (i < 0 || before !== model?.getValue()) throw Error('请重新选择分体工程中的源码');
          file = project.read(project.list().units[i].id);
        }
        const answer = await call('ask', {
          ...cfg,
          question,
          selection: mode === 'ask' ? '' : selected,
          mode,
        });
        if (!d.isConnected) return;
        if (answer.cancelled) {
          status.textContent = answer.timeout ? '请求超时' : '请求已取消';
          return;
        }
        status.textContent =
          '输入 ' + (answer.input ?? '未知') + ' · 输出 ' + (answer.output ?? '未知') + ' tokens';
        out.textContent = answer.text;
        if (file) {
          const text = file.text.slice(0, offset) + answer.text + file.text.slice(offset + selected.length);
          const proposal = project.propose({ ...file, text, actor: 'assistant' });
          await project.external({
            projectId: file.projectId,
            name: 'snapx_apply',
            args: { token: proposal.token },
          });
          status.textContent += ' · 已应用，工程尚未保存';
        }
      } catch (e) {
        report(e);
      } finally {
        set(false);
      }
    };
  document.body.append(d);
  d.showModal();
}

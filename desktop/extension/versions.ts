export async function versions() {
  const w = window as any;
  if (!w.snapxProject) throw Error('请先打开分体工程');
  const summary = await w.sxDirectory('versions');
  if (!summary.available) throw Error('请在分体工程根目录使用本地 Git 仓库，再查看历史。');
  const d = document.createElement('dialog');
  d.className = 'sx-review sx-versions';
  d.style.cssText = 'width:min(980px,86vw);max-height:82vh;overflow:auto';
  const h = document.createElement('h3');
  h.textContent = '本地 Git · 已保存的工程';
  d.append(h);
  const text = document.createElement('p');
  text.textContent = '未保存的编辑请查看「源码差异」。未跟踪的文件只列出名称。';
  d.append(text);
  for (const [title, value] of [
    ['文件状态', summary.status],
    ['最近提交', summary.history || '暂无提交'],
    ['源码与最近提交的差异', summary.changes || '已跟踪源码没有差异'],
  ]) {
    const name = document.createElement('strong');
    name.textContent = title;
    d.append(name);
    const pre = document.createElement('pre');
    pre.style.cssText =
      'max-height:32vh;overflow:auto;user-select:text;background:var(--theia-editor-background);padding:8px';
    pre.textContent = value;
    d.append(pre);
  }
  const close = document.createElement('button');
  close.className = 'theia-button';
  close.textContent = '关闭';
  close.onclick = () => d.close();
  d.append(close);
  d.onclose = () => d.remove();
  document.body.append(d);
  d.showModal();
}

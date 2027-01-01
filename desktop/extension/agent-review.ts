// Review the exact text about to be committed, never a model-generated summary.
export function confirmEdit(action: string, path: string, before: string, after: string, png?: string) {
  // Standalone MCP sessions may opt into an explicit, isolated approval mode.
  // Normal desktop sessions still require the visible human review dialog.
  if ((window as any).sxMcpApprovalMode === 'auto') return Promise.resolve(true);
  if ((window as any).sxMcpApprovalMode === 'required')
    return Promise.reject(Error('approval_required: this MCP session requires an explicit review channel'));
  const dialog = document.createElement('dialog');
  dialog.style.cssText =
    'color:var(--theia-foreground);background:var(--theia-editor-background);border:1px solid var(--theia-panel-border);width:80vw;padding:16px;';
  const title = document.createElement('strong');
  title.textContent = action + ' · ' + path;
  const box = document.createElement('div');
  box.style.cssText =
    'display:grid;grid-template-columns:minmax(0,1fr) minmax(0,1fr);gap:12px;margin:12px 0;';
  const lines = [before.split('\n'), after.split('\n')];
  let prefix = 0,
    suffix = 0;
  const n = Math.min(...lines.map((l) => l.length));
  while (prefix < n && lines[0][prefix] === lines[1][prefix]) prefix++;
  while (suffix < n - prefix && lines[0].at(-suffix - 1) === lines[1].at(-suffix - 1)) suffix++;
  for (const [i, arr] of lines.entries()) {
    const pane = document.createElement('div');
    pane.textContent = i ? '修改后' : '当前源码';
    const pre = document.createElement('pre');
    pre.style.cssText =
      'max-height:60vh;overflow:auto;padding:8px;background:var(--theia-sideBar-background);';
    for (let j = Math.max(0, prefix - 3); j < Math.min(arr.length, arr.length - suffix + 3); j++) {
      const line = document.createElement('div');
      line.textContent = j + 1 + '  ' + arr[j];
      if (j >= prefix && j < arr.length - suffix) line.style.background = i ? '#419f5440' : '#ef595940';
      pre.append(line);
    }
    pane.append(pre);
    box.append(pane);
  }
  dialog.append(title, box);
  if (png) {
    const image = document.createElement('img');
    image.src = 'data:image/png;base64,' + png;
    image.style.cssText = 'display:block;max-width:50vw;max-height:40vh;margin:10px 0';
    dialog.append(image);
  }
  for (const [label, value] of [
    ['取消', 'no'],
    [action, 'yes'],
  ]) {
    const button = document.createElement('button');
    button.className = 'theia-button';
    button.textContent = label;
    button.onclick = () => dialog.close(value);
    dialog.append(button);
  }
  document.body.append(dialog);
  return new Promise<boolean>((resolve) => {
    dialog.onclose = () => {
      dialog.remove();
      resolve(dialog.returnValue === 'yes');
    };
    dialog.showModal();
  });
}

// Never insert a made-up assignment target into a live project. Leave an
// incomplete (diagnosed) draft when no scalar variable has been declared.
export function variableSnippet(template: string, source = '') {
  const marker = '${1:得分}';
  if (!template.includes(marker) || /^(?:(?:可见|隐藏)\s+)?变量(?:\s*[:：]|\s+)/.test(template)) return template;
  const vm = (window as any).vm;
  const quoted = template.includes('"' + marker + '"');
  const names: string[] = [];
  // The editor may be ahead of the last compiled VM while typing.
  const simple = /^[a-zA-Z_一-龥][a-zA-Z0-9_一-龥]*$/;
  for (const line of source.split(/\r?\n/)) {
    const decl = line.match(/^\s*(?:(?:可见|隐藏)\s+)?变量(?:\s*[:：]\s*|\s+)("(?:\\.|[^"\\])*"|[a-zA-Z_一-龥][a-zA-Z0-9_一-龥]*)\s*=/);
    if (!decl) continue;
    try {
      const value = decl[1].startsWith('"') ? JSON.parse(decl[1]) : decl[1];
      if (value && (quoted || simple.test(value))) names.push(value);
    } catch { /* Keep incomplete quoted declarations out of the picker. */ }
  }
  for (const target of new Set([vm?.editingTarget, vm?.runtime?.getTargetForStage()])) {
    for (const variable of Object.values<any>(target?.variables || {})) {
      if (variable.type === '' && (quoted || /^[a-zA-Z_一-龥][a-zA-Z0-9_一-龥]*$/.test(variable.name))) names.push(variable.name);
    }
  }
  const name = names.includes('得分') ? '得分' : names[0];
  if (!name) return template.replace(marker, '$1');
  const stage = vm?.runtime?.getTargetForStage();
  const local = vm?.editingTarget;
  const has = (t: any) => Object.values<any>(t?.variables || {}).some(v => v.type === '' && v.name === name);
  if (local !== stage && has(local) && has(stage)) {
    const ref = '舞台.' + (simple.test(name) ? name : JSON.stringify(name));
    const slot = '${1:' + ref.replace(/[\\$}]/g, '\\$&') + '}';
    if (quoted) return template.replace('"' + marker + '"', () => slot);
    if (template.startsWith(marker + ' +=')) return '改变变量(' + slot + ', ${2:1})';
    if (template.includes(marker + ' =')) return '设置变量(' + slot + ', ${2:0})';
  }
  const token = quoted ? JSON.stringify(name).slice(1,-1) : name;
  return template.replace(marker, () => '${1:' + token.replace(/[\\$}]/g, '\\$&') + '}');
}

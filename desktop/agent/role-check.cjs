// An independent example consumer; it needs only the versioned local contract, no editor or VM imports.
const { request } = require('./socket.cjs');
async function inspect(socket) {
  const { projectId, version, units } = await request(socket, 'snapx_list', {});
  const results = [];
  for (const role of units.filter((u) => u.name !== null)) {
    const notes = [];
    if (role.draft) notes.push('有草稿');
    if (role.conflict) notes.push('有冲突');
    if (!role.scripts.length) notes.push('无脚本');
    if (role.scripts.some(s => /^(?:不刷新\s+)?定义\s/.test(s.header))) notes.push('含自定义过程');
    const seen = new Set();
    for (const { line, header } of role.scripts) {
      if (!header.startsWith('当 ')) continue;
      const cleanHeader = header.replace(/\s*\{\s*$/, '');
      if (seen.has(cleanHeader)) notes.push('并行事件，第 ' + line + ' 行：' + cleanHeader);
      seen.add(cleanHeader);
    }
    results.push({ id: role.id, name: role.name, scripts: role.scripts.length, notes });
  }
  return { projectId, version, results };
}
module.exports = { inspect };
if (require.main === module) {
  if (!process.argv[2]) {
    console.error('用法：node agent/role-check.cjs <agent.sock 路径>（请从 SnapX 的工具菜单复制连接配置）');
    process.exitCode = 1;
  } else {
    inspect(process.argv[2])
      .then((v) => console.log(JSON.stringify(v, null, 2)))
      .catch((e) => {
        console.error(e.message);
        process.exitCode = 1;
      });
  }
}

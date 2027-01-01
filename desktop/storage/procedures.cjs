// Recover old SnapX exports where a same-name overload inherited a shorter
// signature but the complete ordered arg_N inputs survived. Never guess names.
const { fromZip } = require('./project.cjs');
function ids(m) {
  try {
    const a = JSON.parse(m.argumentids);
    return Array.isArray(a) && a.every((v, i) => v === 'arg_' + i) ? a : null;
  } catch {
    return null;
  }
}
const base = (code) => (typeof code === 'string' ? code.replace(/(?:\s+%[snb])+$/, '') : '');
function scan(scene) {
  const repairs = [];
  for (const t of scene.targets) {
    const blocks = Object.values(t.blocks);
    const defs = blocks
      .filter((b) => b.opcode === 'procedures_prototype' && b.mutation?.proccode)
      .map((b) => b.mutation);
    for (const [id, b] of Object.entries(t.blocks)) {
      if (b.opcode !== 'procedures_call' || !b.mutation?.proccode) continue;
      const m = b.mutation,
        original = ids(m),
        actual = Object.keys(b.inputs || {});
      if (
        !original ||
        !original.length ||
        actual.length <= original.length ||
        !actual.every((v, i) => v === 'arg_' + i)
      )
        continue;
      if (!defs.some((d) => d.proccode === m.proccode && ids(d)?.length === original.length)) continue;
      const name = base(m.proccode);
      if (!name || name === m.proccode || (m.proccode.match(/%[snb]/g) || []).length !== original.length)
        continue;
      const choices = defs.filter(
        (d) =>
          base(d.proccode) === name &&
          ids(d)?.length === actual.length &&
          d.proccode.startsWith(m.proccode + ' ') &&
          (d.proccode.match(/%[snb]/g) || []).length === actual.length,
      );
      if (choices.length !== 1) continue;
      const match = choices[0];
      repairs.push({ target: t.name, id, from: m.proccode, to: match.proccode, count: actual.length });
      m.proccode = match.proccode;
      m.argumentids = match.argumentids;
      m.warp = match.warp;
    }
  }
  return repairs;
}
async function repair(input) {
  const { scene, zip } = await fromZip(input);
  const changes = scan(scene);
  if (!changes.length) return { changes, buffer: input };
  zip.file('project.json', Buffer.from(JSON.stringify(scene)));
  return { changes, buffer: await zip.generateAsync({ type: 'nodebuffer', compression: 'DEFLATE' }) };
}
module.exports = { repair, scan };
if (require.main === module) {
  const fs = require('node:fs/promises');
  (async () => {
    const [input, output] = process.argv.slice(2);
    if (!input) throw Error('请提供 SB3 文件路径，可选新副本路径');
    const { changes, buffer } = await repair(await fs.readFile(input));
    console.log(JSON.stringify(changes, null, 2));
    if (output && changes.length) await fs.writeFile(output, buffer, { flag: 'wx' });
  })().catch((e) => {
    console.error(e.message);
    process.exitCode = 1;
  });
}

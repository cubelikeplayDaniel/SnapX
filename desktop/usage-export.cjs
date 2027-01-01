// Extra checks for the keyboard/pointer path. Unlike the corpus test, this
// intentionally leaves the sprite renamed, so its genuine menu references move.
const { isDeepStrictEqual: equal } = require('node:util');
const referenceFields = new Map([
  ['motion_pointtowards_menu', 'TOWARDS'],
  // Old GOI encodes TOWARDS on the instruction instead of the menu shadow.
  ['motion_pointtowards', 'TOWARDS'],
  ['motion_goto_menu', 'TO'],
  ['motion_glideto_menu', 'TO'],
  ['sensing_distancetomenu', 'DISTANCETOMENU'],
  ['sensing_touchingobjectmenu', 'TOUCHINGOBJECTMENU'],
  ['sensing_of_object_menu', 'OBJECT'],
  ['control_create_clone_of_menu', 'CLONE_OPTION'],
]);
// Consumes the two private, already parsed test archives, not project state.
module.exports = async function compareUsage(before, after, pose) {
  const a = before.scene,
    b = after.scene;
  const i = a.targets.findIndex((t) => !t.isStage);
  const src = a.targets[i],
    dst = b.targets[i];
  if (!src || dst?.name !== 'SXquick662' || a.targets.length !== b.targets.length)
    throw Error('unexpected sprite name, order or count');
  const added = Object.keys(dst.blocks).filter((id) => !Object.hasOwn(src.blocks, id));
  const stack = dst.blocks[added[0]];
  if (
    added.length !== 1 ||
    !stack?.topLevel ||
    stack.opcode !== 'control_wait' ||
    String(stack.inputs?.DURATION?.[1]?.[1]) !== '41327'
  )
    throw Error('expected one new detached wait block in the renamed sprite');
  delete dst.blocks[added[0]];
  const oldName = src.name;
  src.name = dst.name;
  if (pose) src.x = 73;
  let references = 0;
  const expectRename = (x, y, field) => {
    if (x?.[field] === oldName) {
      if (y?.[field] !== dst.name) throw Error('stale sprite reference: ' + oldName);
      x[field] = dst.name;
      references++;
    }
  };
  for (const [idx, t] of a.targets.entries()) {
    for (const [id, block] of Object.entries(t.blocks)) {
      const field = referenceFields.get(block.opcode);
      if (field) expectRename(block.fields?.[field], b.targets[idx].blocks[id]?.fields?.[field], 0);
    }
    if (!equal(t, b.targets[idx])) throw Error('unexpected export change: ' + t.name);
  }
  for (const [idx, m] of (a.monitors || []).entries()) expectRename(m, b.monitors?.[idx], 'spriteName');
  if (!equal(a, b)) throw Error('unexpected change outside sprites');
  return { ...(await compareAssets(before, after)), references };
};

// Session edits leave both names alone; only one coordinate and the detached
// stack in the next sprite are allowed to change, even in very large archives.
module.exports.session = async function compareSession(before, output, expected) {
  const { scene } = output;
  const t = before.scene.targets.find((t) => !t.isStage);
  const other = before.scene.targets.filter((t) => !t.isStage).at(1) || t;
  const role = scene.targets.find((t) => t.name === other.name);
  t.x = expected.x;
  const fresh = Object.keys(role.blocks).filter((k) => !Object.hasOwn(other.blocks, k));
  const extra = role.blocks[fresh[0]];
  if (
    fresh.length !== 1 ||
    extra?.opcode !== 'control_wait' ||
    !extra.topLevel ||
    String(extra.inputs?.DURATION?.[1]?.[1]) !== '71329'
  )
    throw Error('第二次保存时，新增积木丢失或写错了角色');
  delete role.blocks[fresh[0]];
  for (const [i, target] of before.scene.targets.entries()) {
    const exported = scene.targets[i];
    const changed = Object.keys({ ...target, ...exported }).filter((k) => !equal(target[k], exported[k]));
    if (changed.length)
      throw Error(
        '导出差异 ' + target.name + ' ' + changed.join(',') + ' x=' + exported.x + ' 预期 ' + target.x,
      );
  }
  if (!equal(before.scene, scene)) throw Error('工程全局数据变化');
  return compareAssets(before, output);
};

module.exports.comment = async function compareComment(before, output, moved) {
  const original = before.scene.targets[1].comments['sx-drag'];
  original.x = moved.x;
  original.y = moved.y;
  if (!equal(before.scene, output.scene)) throw Error('拖动注释后导出的场景不一致');
  return compareAssets(before, output);
};

async function compareAssets(before, after) {
  const names = (zip) =>
    Object.keys(zip.files)
      .filter((k) => k !== 'project.json' && !zip.files[k].dir)
      .sort();
  const keys = names(before.zip);
  if (!equal(keys, names(after.zip))) throw Error('exported asset names differ');
  for (const k of keys) {
    const original = await before.zip.file(k).async('nodebuffer');
    if (!original.equals(await after.zip.file(k).async('nodebuffer'))) throw Error('asset changed: ' + k);
  }
  return { matched: keys.length };
}

// A runtime update contains only Scratch web assets. Nothing is extracted into the signed app.
const fs = require('node:fs');
const path = require('node:path');
const { verify, createHash } = require('node:crypto');
const { gunzipSync } = require('node:zlib');
const format = 'snapx-tw/1';
const publicKey = fs.readFileSync(path.join(__dirname, 'runtime-v1.pub'));
const digest = (bytes) => createHash('sha256').update(bytes).digest('hex');
const validId = (id) => typeof id === 'string' && /^[a-f0-9]{64}$/.test(id);
const validPath = (file) =>
  /^(js|static)\/[a-zA-Z0-9_.@ +\/-]+$/.test(file) &&
  !file.split('/').some((p) => !p || p === '.' || p === '..') &&
  !/\.(map|gz)$/i.test(file);
const limit = 48 * 1024 * 1024;
function readPack(file, expected) {
  const stat = fs.statSync(file);
  if (!stat.isFile() || stat.size <= 64 || stat.size > limit) throw Error('组件包大小异常');
  const bytes = fs.readFileSync(file),
    id = digest(bytes),
    payload = bytes.subarray(64);
  if ((expected && expected !== id) || !verify(null, payload, publicKey, bytes.subarray(0, 64)))
    throw Error('TurboWarp 组件包损坏或签名不匹配');
  const { protocol, refs, assets } = JSON.parse(
    gunzipSync(payload, { maxOutputLength: 128 * 1024 * 1024 }),
  );
  if (
    protocol !== format ||
    !assets ||
    !refs ||
    ![
      'scratch-gui',
      'scratch-vm',
      'scratch-blocks',
      'scratch-render',
      'scratch-audio',
      'scratch-paint',
    ].every((k) => /^[a-f0-9]{40}$/.test(refs[k]))
  )
    throw Error('组件版本与当前 SnapX 不兼容');
  const files = new Map();
  for (const [key, base64] of Object.entries(assets)) {
    if (!validPath(key) || typeof base64 !== 'string') throw Error('无效的组件文件');
    files.set(key, Buffer.from(base64, 'base64'));
  }
  if (
    !files.get('js/studio-scratch.js')?.length ||
    ![...files.keys()].some((k) => k.startsWith('static/blocks-media/'))
  )
    throw Error('组件缺少主程序或积木资源');
  return { id, refs, files, bytes };
}
function atomic(file, data) {
  const temp = file + '.' + require('node:crypto').randomUUID() + '.tmp';
  try {
    fs.writeFileSync(temp, data, { flag: 'wx', mode: 0o600, flush: true });
    fs.renameSync(temp, file);
  } finally {
    fs.rmSync(temp, { force: true });
  }
}
function packPath(dir, id) {
  if (!validId(id)) throw Error('无效组件标识');
  return path.join(dir, id + '.sxtw');
}
module.exports = { format, digest, validId, validPath, readPack, atomic, packPath };

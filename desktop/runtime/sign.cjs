// Developer-only packaging tool. The signing key is outside the source tree and never ships with Studio.
const fs = require('node:fs'),
  os = require('node:os'),
  path = require('node:path'),
  crypto = require('node:crypto');
const keyFile = path.join(os.homedir(), 'Library/Application Support/SnapX Studio Builder/runtime-v1.pem');
const pub = path.join(__dirname, 'runtime-v1.pub');
if (process.argv[2] === '--init') {
  if (fs.existsSync(pub) || fs.existsSync(keyFile))
    throw Error('Key already exists; refusing to replace it');
  const pair = crypto.generateKeyPairSync('ed25519');
  fs.mkdirSync(path.dirname(keyFile), { recursive: true, mode: 0o700 });
  fs.writeFileSync(keyFile, pair.privateKey.export({ format: 'pem', type: 'pkcs8' }), {
    mode: 0o600,
    flag: 'wx',
  });
  fs.writeFileSync(pub, pair.publicKey.export({ format: 'pem', type: 'spki' }), { flag: 'wx' });
  return;
}
const { format, validPath, readPack } = require('./archive.cjs');
const [build, output] = process.argv.slice(2),
  root = path.join(build, 'lib/frontend');
const refs = JSON.parse(fs.readFileSync(path.join(build, 'revisions.json')));
const assets = {};
for (const name of fs.readdirSync(root, { recursive: true }).sort()) {
  if (!validPath(name)) continue;
  const file = path.join(root, name);
  if (!fs.lstatSync(file).isFile()) continue;
  let data = fs.readFileSync(file);
  if (name === 'js/studio-scratch.js')
    data = Buffer.concat([
      data,
      Buffer.from('\n;window.sxComponents.upstream=' + JSON.stringify(refs) + ';\n'),
    ]);
  assets[name] = data.toString('base64');
}
const payload = require('node:zlib').gzipSync(JSON.stringify({ protocol: format, refs, assets }));
const sig = crypto.sign(null, payload, fs.readFileSync(keyFile));
if (!crypto.verify(null, payload, fs.readFileSync(pub), sig)) throw Error('Public key mismatch');
fs.writeFileSync(output, Buffer.concat([sig, payload]), { flag: 'wx' });
const verified = readPack(output);
console.log(verified.id, verified.files.size, verified.refs);

const { readPack, packPath } = require('./archive.cjs');
const path = require('node:path');
const types = {
  js: 'text/javascript',
  svg: 'image/svg+xml',
  png: 'image/png',
  jpeg: 'image/jpeg',
  jpg: 'image/jpeg',
  gif: 'image/gif',
  webp: 'image/webp',
  json: 'application/json',
  mp3: 'audio/mpeg',
  wav: 'audio/wav',
  ogg: 'audio/ogg',
  woff: 'font/woff',
  woff2: 'font/woff2',
  css: 'text/css',
  wasm: 'application/wasm',
};
// The renderer may only request assets from the revision selected by the native menu.
module.exports = function serve(dir) {
  let cached;
  return (req, res) => {
    const id = req.headers['x-snapx-component'];
    delete req.headers['x-snapx-component'];
    if (!id) {
      cached = undefined;
      return false;
    }
    if (!/^\/(js|static)\//.test(req.url)) return false;
    try {
      const file = decodeURIComponent(req.url.split('?')[0].slice(1));
      if (cached?.id !== id) {
        const { files } = readPack(packPath(dir, id), id);
        cached = { id, files };
      }
      const bytes = cached.files.get(file);
      if (file === 'js/studio-scratch.js') console.info('SNAPX serving runtime ' + id.slice(0, 12));
      if (!bytes) {
        res.writeHead(404);
        res.end();
        return true;
      }
      res.writeHead(200, {
        'Content-Type': types[path.extname(file).slice(1)] || 'application/octet-stream',
        'Content-Length': bytes.length,
        'Cache-Control': 'no-store',
      });
      res.end(req.method === 'HEAD' ? undefined : bytes);
    } catch (e) {
      console.error('SNAPX component load failed: ' + e.message);
      res.writeHead(503);
      res.end('Unavailable runtime');
    }
    return true;
  };
};

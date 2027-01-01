const http = require('node:http');
const key = process.env.SNAPX_SESSION;
delete process.env.SNAPX_SESSION;
const serveRuntime = require('./runtime/serve.cjs')(process.env.SX_COMPONENTS_DIR);
delete process.env.SX_COMPONENTS_DIR;
const emit = http.Server.prototype.emit;
http.Server.prototype.emit = function (event, ...args) {
  if (event === 'request' || event === 'upgrade') {
    const req = args[0];
    if (!key || req.headers['x-snapx-session'] !== key) {
      req.socket.destroy();
      return false;
    }
    delete req.headers['x-snapx-session'];
    if (event === 'request' && serveRuntime(req, args[1])) return true;
  }
  return emit.call(this, event, ...args);
};
process.on('disconnect', () => process.exit());
import('./lib/backend/main.js');

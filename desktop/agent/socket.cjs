const net = require('node:net');
const { check } = require('./catalog.cjs');

function request(socket, name, args, options = {}) {
  check(name, args);
  return new Promise((resolve, reject) => {
    const stream = net.createConnection({ path: socket, signal: options.signal });
    let result = '';
    let settled = false;
    const fail = (error) => {
      if (settled) return;
      settled = true;
      reject(error);
    };
    stream.setEncoding('utf8');
    stream.setTimeout(120000, () => stream.destroy(Error('工作台未响应')));
    stream.once('error', fail);
    stream.once('connect', () => stream.end(JSON.stringify({ name, args }) + '\n'));
    stream.on('data', (chunk) => {
      result += chunk;
      if (result.length > 24000000) stream.destroy(Error('返回值过大'));
    });
    stream.once('end', () => {
      if (settled) return;
      try {
        const reply = JSON.parse(result);
        if (reply.error) throw Error(reply.error);
        settled = true;
        resolve(reply.value);
      } catch (error) {
        fail(error);
      }
    });
  });
}

module.exports = { request };

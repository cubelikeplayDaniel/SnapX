// MCP stdio entry point. Protocol negotiation, JSON-RPC lifecycle, cancellation,
// and wire validation are owned by the official MCP server SDK. This adapter
// only bridges MCP tools to the private, project-scoped workbench socket.
const { McpServer, fromJsonSchema } = require('@modelcontextprotocol/server');
const { serveStdio } = require('@modelcontextprotocol/server/stdio');
const { tools } = require('./catalog.cjs');
const { request } = require('./socket.cjs');

const serverInfo = () => ({ name: 'snapx-studio', version: require('../package.json').version });

function toolResult(name, value) {
  const images = [];
  if (name === 'snapx_run' && Array.isArray(value?.frames)) {
    for (const frame of value.frames) {
      if (!frame?.png) continue;
      images.push({ type: 'image', mimeType: 'image/png', data: frame.png });
      delete frame.png;
      frame.image = images.length;
    }
  }

  const result = { content: [{ type: 'text', text: JSON.stringify(value) }, ...images] };
  // Structured output lets capable clients consume project/version/state data
  // without parsing prose. Keep text as well for older MCP clients.
  if (value !== null && typeof value === 'object' && !Array.isArray(value)) result.structuredContent = value;
  return result;
}

function createServer(socket) {
  const server = new McpServer(serverInfo(), { capabilities: { tools: { listChanged: false } } });
  for (const item of tools) {
    server.registerTool(
      item.name,
      {
        title: item.title || item.name,
        description: item.description,
        inputSchema: fromJsonSchema(item.inputSchema),
        ...(item.annotations ? { annotations: item.annotations } : {}),
      },
      async (args, extra) => {
        try {
          return toolResult(item.name, await request(socket, item.name, args, { signal: extra.signal }));
        } catch (error) {
          return { isError: true, content: [{ type: 'text', text: error.message || String(error) }] };
        }
      },
    );
  }
  return server;
}

function start(socket) {
  return serveStdio(() => createServer(socket), {
    onerror: (error) => process.stderr.write(`[snapx-mcp] ${error.stack || error.message || error}\n`),
  });
}

if (require.main === module) {
  if (process.argv[2] === '--project') {
    const project = process.argv[3];
    const autoApprove = process.argv.includes('--auto-approve');
    const outputFlag = process.argv.indexOf('--output-dir', 4);
    const outputDir = outputFlag < 0 ? undefined : (process.argv[outputFlag + 1] || '');
    require('./session.cjs')({ project, outputDir, autoApprove })
      .then(({ socket, close }) => {
        const mcp = start(socket);
        process.stdin.once('end', () => close());
        return mcp;
      })
      .catch((error) => {
        console.error(error.stack || error.message || String(error));
        process.exitCode = 1;
      });
  } else if (!process.argv[2]) {
    console.error('请提供 agent.sock（Windows 下为命名管道 \\\\.\\pipe\\snapx-studio-...），或使用 --project <分体工程目录> [--output-dir <交付目录>] 启动独立 MCP 会话');
    process.exitCode = 1;
  } else {
    start(process.argv[2]);
  }
}

module.exports = { request, createServer, start };

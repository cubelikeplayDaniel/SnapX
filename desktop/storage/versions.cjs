// Run only against an explicit split-project directory, never its parent repository.
const fs = require('node:fs/promises');
const path = require('node:path');
const { execFile } = require('node:child_process');
const { promisify } = require('node:util');
const execute = promisify(execFile);
async function review(dir) {
  const cwd = await fs.realpath(dir.root);
  const meta = await fs.lstat(path.join(cwd, '.git')).catch((e) => {
    if (e.code !== 'ENOENT') throw e;
    return null;
  });
  if (!meta || (!meta.isFile() && !meta.isDirectory())) return { available: false };
  const call = async (args) => {
    try {
      const result = await execute(
        '/usr/bin/git',
        [
          '--no-pager',
          '--no-optional-locks',
          '-c',
          'core.quotepath=false',
          '-c',
          'core.fsmonitor=false',
          '-c',
          'diff.autoRefreshIndex=false',
          ...args,
        ],
        {
          cwd,
          timeout: 10000,
          maxBuffer: 4 * 1024 * 1024,
          env: {
            PATH: '/usr/bin:/bin',
            LC_ALL: 'C',
            GIT_TERMINAL_PROMPT: '0',
            GIT_CONFIG_NOSYSTEM: '1',
            GIT_CONFIG_GLOBAL: '/dev/null',
          },
        },
      );
      return result.stdout;
    } catch (e) {
      throw Error(
        e.code === 'ERR_CHILD_PROCESS_STDIO_MAXBUFFER'
          ? '差异超过 4 MiB，请用 Git 客户端查看'
          : '无法读取本机 Git 仓库：' + (e.stderr || e.message).trim().slice(0, 240),
      );
    }
  };
  if ((await call(['rev-parse', '--show-toplevel'])).trimEnd() !== cwd)
    throw Error('当前分体工程不是仓库根目录');
  const paths = ['--', '.', ':(exclude).snapx-studio/**'];
  const status = await call(['status', '--short', '--branch', '--ignore-submodules=all', ...paths]);
  const hasHead = (
    await call(['rev-parse', '--verify', '--quiet', 'HEAD']).catch((e) => {
      if (e.message.includes('rev-parse --verify --quiet HEAD')) return '';
      throw e;
    })
  ).trim();
  const history = hasHead ? await call(['log', '-12', '--no-show-signature', '--format=%h  %cs  %s']) : '';
  const diff = (args) => call([
    'diff',
    '--no-ext-diff',
    '--no-textconv',
    '--no-color',
    '--ignore-submodules=all',
    '--stat',
    '--patch',
    ...args,
    '--',
    ':(icase)*.snapx',
    ':(exclude).snapx-studio/**',
  ]);
  const changes = hasHead ? await diff(['HEAD']) : [await diff(['--cached']),await diff([])].filter(Boolean).join('\n');
  return { available: true, status, history, changes };
}
module.exports = { review };

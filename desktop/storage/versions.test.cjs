const { test } = require('node:test'),
  assert = require('node:assert/strict'),
  fs = require('node:fs/promises'),
  path = require('node:path'),
  os = require('node:os');
const { review } = require('./versions.cjs');
test('only the project repository, including staged + unstaged changes, never writes the index', async (t) => {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), 'snapx-versions-'));
  t.after(() => fs.rm(root, { recursive: true, force: true }));
  const git = (...args) =>
    require('node:child_process').execFileSync(
      '/usr/bin/git',
      [
        '-c',
        'user.email=verify@example.invalid',
        '-c',
        'user.name=Test',
        '-c',
        'commit.gpgsign=false',
        '-c',
        'core.hooksPath=/dev/null',
        ...args,
      ],
      { cwd: root, env: { PATH: '/usr/bin:/bin', GIT_CONFIG_GLOBAL: '/dev/null', GIT_CONFIG_NOSYSTEM: '1' } },
    );
  git('init', '-q');
  const hidden = path.join(root, '.snapx-studio');
  await fs.mkdir(hidden);
  await fs.writeFile(path.join(hidden, 'previous.sxproj'), '{}');
  assert.equal((await review({ root: hidden })).available, false);
  assert.equal((await review({ root })).history, '');
  const file = path.join(root, '晨舟.snapx');
  await fs.writeFile(file, '移动(10)\n等待(1)\n');
  git('add', '--', '晨舟.snapx');
  git('commit', '-qm', '试航');
  await fs.writeFile(file, '移动(15)\n等待(1)\n');
  git('add', '--', '晨舟.snapx');
  await fs.writeFile(file, '移动(15)\n等待(2)\n');
  const idx = path.join(root, '.git/index'),
    before = await fs.readFile(idx);
  const r = await review({ root });
  assert.match(r.history, /试航/);
  assert.match(r.status, /MM 晨舟/);
  assert.doesNotMatch(r.status, /snapx-studio/);
  assert.match(r.changes, /\+移动\(15\)/);
  assert.match(r.changes, /\+等待\(2\)/);
  assert.deepEqual(await fs.readFile(idx), before);
});
test('064–066 first staged diff, upper case suffix, exclude private archived sources',async t=>{
  const root=await fs.realpath(await fs.mkdtemp(path.join(os.tmpdir(),'sx-index-')));
  t.after(()=>fs.rm(root,{recursive:true,force:true}));
  const git=(...args)=>require('node:child_process').execFileSync('/usr/bin/git',['-c','core.hooksPath=/dev/null','-c','user.name=Test','-c','user.email=test@example.invalid',...args],{cwd:root,env:{PATH:'/usr/bin:/bin',GIT_CONFIG_NOSYSTEM:'1',GIT_CONFIG_GLOBAL:'/dev/null'}});
  const file=path.join(root,'角色.SNAPX'),archive=path.join(root,'.snapx-studio/removed/旧.snapx');
  git('init','-q');await fs.mkdir(path.dirname(archive),{recursive:true});await fs.writeFile(file,'角色甲\n');await fs.writeFile(archive,'归档甲\n');git('add','.');
  const first=await review({root});assert.match(first.changes,/\+角色甲/);assert.doesNotMatch(first.changes,/归档|snapx-studio/);
  git('commit','-qm','init');await fs.appendFile(file,'角色乙\n');await fs.appendFile(archive,'归档乙\n');const last=await review({root});assert.match(last.changes,/\+角色乙/);assert.doesNotMatch(last.changes,/归档|snapx-studio/);
});

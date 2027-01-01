// Public v1 contract. No path, JS, shell command or VM object crosses the boundary.
const id = { type: 'string', minLength: 1, maxLength: 256 };
const project = { projectId: id };
const revision = { ...project, version: { type: 'integer', minimum: 0 } };
const proposal = { ...project, token: id };
const object = (properties, required = Object.keys(properties)) => ({
  type: 'object',
  properties,
  required,
  additionalProperties: false,
});
const readonlyTools = new Set([
  'list', 'read', 'references', 'check', 'run', 'history', 'symbols', 'complete', 'validate', 'format_swift',
]);
const tool = (name, description, properties = {}, required) => ({
  name: 'snapx_' + name,
  description,
  inputSchema: object(properties, required),
  annotations: {
    readOnlyHint: readonlyTools.has(name),
    destructiveHint: ['apply', 'save', 'undo', 'create_sprite'].includes(name),
    openWorldHint: false,
  },
});
const steps = {
  type: 'array',
  maxItems: 80,
  items: object(
    {
      waitMs: { type: 'integer', minimum: 0, maximum: 10000 },
      key: id,
      down: { type: 'boolean' },
      x: { type: 'number', minimum: -1024, maximum: 1024 },
      y: { type: 'number', minimum: -1024, maximum: 1024 },
      capture: { type: 'boolean' },
    },
    [],
  ),
};
const tools = [
  tool('list', '当前分体工程与角色、脚本目录。先调用，后续传同一 projectId。'),
  tool('read', '按稳定 ID 读一份源码和版本；draft 表示尚未编译。', { ...project, id }),
  tool('references', '在工作副本和草稿中查找文本，最多 200 条。', { ...project, name: id }),
  tool('check', '检查草稿和冲突，不覆盖草稿。', project),
  tool('propose', '提交一份完整角色或舞台源码供预览；沿用 read 返回的版本。不会应用。', {
    ...revision,
    id,
    text: { type: 'string', minLength: 1, maxLength: 1000000 },
  }),
  tool('review', '返回提案、当前内容、合并结果或冲突。', proposal),
  tool(
    'run',
    '从初始值在独立副本中绿旗试跑。可传未应用的 token。按顺序先发按键或 Scratch 坐标鼠标事件，再等待 waitMs 后记录状态；capture 取图，最后自动截一张。总等待不超过 30 秒。',
    { ...project, token: id, steps },
    ['projectId'],
  ),
  tool('apply', '请用户审阅并应用指定提案。需用户确认；不自动保存。', proposal),
  tool('save', '按预期版本保存到当前分体工程。传最新 list 或修改结果的 version；版本变化时不写入。', revision),
  tool('export', '按预期版本导出 SB3 副本并返回 artifactPath。独立会话需要启动者指定 --output-dir；不会替代分体工程保存。', revision),
  tool('undo', '撤销刚才应用的一次提案或刚执行的 snapx_create_sprite；传 apply 或 create_sprite 返回的版本。', revision),
  tool(
    'create_sprite',
    '创建一个带 PNG 造型的角色，需在工作台确认。png 为纯 base64，最多 1 MiB，宽高最多 1024。',
    {
      ...revision,
      name: { type: 'string', minLength: 1, maxLength: 64 },
      png: { type: 'string', minLength: 44, maxLength: 1398104 },
    },
  ),
  tool('history', '列出工作台最近的修改记录。', project),
  tool('symbols', '返回当前工程或指定角色的符号索引（角色、造型、背景、声音、广播、变量、列表、过程），供精准引用和避免拼错名称。', { ...project, id }, ['projectId']),
  tool('complete', '按光标前一行文本返回上下文补全候选（中文 .枚举、列表成员、角色、造型、声音、广播、变量）。', {
    ...project,
    id,
    lineBefore: { type: 'string', minLength: 0, maxLength: 4000 },
  }, ['projectId', 'lineBefore']),
  tool('validate', '只读校验一段候选 SnapX / 中文 Swift 源码（含桌面端规则与 E020-E025 诊断），不创建提案也不写入工程。', {
    ...project,
    id,
    text: { type: 'string', minLength: 1, maxLength: 1000000 },
  }),
  tool('format_swift', '只读预览把指定角色或舞台的当前源码归一化为中文 Swift 规范写法，不写入工程；如需应用可把返回值传给 snapx_propose。', { ...project, id }),
];
function validate(schema, v, k = 'arguments') {
  const fail = () => {
    throw Error('参数无效：' + k);
  };
  if (schema.type === 'object') {
    if (!v || typeof v !== 'object' || Array.isArray(v) || schema.required.some((x) => !Object.hasOwn(v, x)))
      fail();
    for (const [n, item] of Object.entries(v)) {
      if (!Object.hasOwn(schema.properties, n)) fail();
      validate(schema.properties[n], item, k + '.' + n);
    }
  } else if (schema.type === 'array') {
    if (!Array.isArray(v) || v.length > schema.maxItems) fail();
    v.forEach((x, i) => validate(schema.items, x, k + '[' + i + ']'));
  } else if (schema.type === 'integer' || schema.type === 'number') {
    if (
      !Number.isFinite(v) ||
      (schema.type === 'integer' && !Number.isSafeInteger(v)) ||
      v < schema.minimum ||
      v > schema.maximum
    )
      fail();
  } else if (
    typeof v !== schema.type ||
    (schema.type === 'string' && (v.length < schema.minLength || v.length > schema.maxLength))
  )
    fail();
}
function check(name, args) {
  const item = tools.find((t) => t.name === name);
  if (!item) throw Error('未知工具');
  validate(item.inputSchema, args);
  if (name === 'snapx_create_sprite') {
    const spriteName = args.name;
    if (
      !spriteName.trim() ||
      spriteName === '.' ||
      spriteName === '..' ||
      /[\\/\0:*?"<>|\x00-\x1f]/.test(spriteName)
    )
      throw Error('参数无效：arguments.name（角色名不能为空、.、.. 或包含路径或控制字符）');
  }
  if (name === 'snapx_run') {
    let delay = 0,
      images = 0;
    for (const s of args.steps || []) {
      if (
        (s.x === undefined) !== (s.y === undefined) ||
        (s.key !== undefined && (s.x !== undefined || s.down === undefined)) ||
        (s.down !== undefined && !s.key && s.x === undefined) ||
        (s.x !== undefined && s.down === undefined) ||
        (s.key === undefined && s.x === undefined && s.waitMs === undefined && s.capture === undefined)
      )
        throw Error('步骤无效：按键需提供 key、down；鼠标需同时提供 x、y、down；纯等待需提供 waitMs 或 capture');
      delay += s.waitMs || 0;
      if (s.capture) images++;
    }
    if (delay > 30000 || images > 5) throw Error('单次试跑最多 30 秒、5 张过程图');
  }
}
module.exports = { tools, check };

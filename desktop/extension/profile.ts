import type { ScratchStudio } from './scratch-views';
import { sampledOpcode, type WorkFile } from './tool-data';

// Use the runtime's existing clock for totals. Thread sightings are not CPU time.
type Metric = { count: number; total: number; max: number };
type Seen = { owner: string; entry: string; current: string; count: number; file?: WorkFile; line?: number };
let running = false;
export async function profile(studio: ScratchStudio) {
  const vm = studio.toolRuntime,
    rt = vm?.runtime;
  if (!rt || !studio.split?.active) throw Error('请先打开并运行分体工程');
  if (running || rt.profiler) throw Error('正在分析，请稍候');
  const files = studio.inspectFiles();
  const revision = studio.toolVersion;
  const metrics = new Map<string, Metric>(),
    seen = new Map<string, Seen>();
  const tick = (frame: any) => {
    const name = rt.profiler?.nameById(frame.id);
    if (!['Runtime._step', 'Sequencer.stepThreads', 'RenderWebGL.draw'].includes(name)) return;
    const m = metrics.get(name) || { count: 0, total: 0, max: 0 };
    m.count += frame.count;
    m.total += frame.totalTime;
    m.max = Math.max(m.max, frame.totalTime);
    metrics.set(name, m);
  };
  let rounds = 0;
  const collect = () => {
    rounds++;
    const perFrame = new Set<string>();
    for (const t of rt.threads) {
      if (!t.target || t.updateMonitor) continue;
      const target = t.target,
        name = target.isStage ? null : target.getName();
      const key = JSON.stringify([name, t.topBlock]);
      if (perFrame.has(key)) continue;
      perFrame.add(key);
      const current = sampledOpcode(t);
      const prior = seen.get(key);
      if (prior) {
        prior.count++;
        prior.current = current;
        continue;
      }
      const top = target.blocks.getBlock(t.topBlock),
        file = files.find((f) => f.name === name);
      const label = eventLabel(top);
      const owner = name || '舞台';
      const lines =
        file && label && file.text === file.synced && !file.conflict
          ? file.text.split('\n').flatMap((s, i) =>
              s
                .trim()
                .replace(/\s*\{\s*(?:\/\/.*)?$/, '')
                .replace(/\s+(?=(?:[^"]*"[^"]*")*[^"]*$)/g, '') ===
              label.replace(/\s+(?=(?:[^"]*"[^"]*")*[^"]*$)/g, '')
                ? [{ line: i + 1 }]
                : [],
            )
          : [];
      seen.set(key, {
        owner,
        entry: label || top?.opcode || '脚本',
        current,
        count: 1,
        file,
        line: lines.length === 1 ? lines[0].line : undefined,
      });
    }
  };
  running = true;
  let sampler: number | undefined, ours: any;
  try {
    rt.enableProfiling(tick);
    ours = rt.profiler;
    if (!ours) throw Error('当前运行内核没有可用的性能计时器');
    sampler = window.setInterval(collect, 50);
    await new Promise<void>((resolve) => window.setTimeout(resolve, 3000));
  } finally {
    clearInterval(sampler);
    if (ours && rt.profiler === ours) rt.disableProfiling();
    running = false;
  }
  if (studio.toolRuntime !== vm) throw Error('作品已切换，请重新分析');
  const d = document.createElement('dialog');
  d.className = 'sx-review sx-profile';
  d.style.cssText = 'max-height:80vh;overflow:auto';
  const put = (tag: string, text: string) => {
    const el = document.createElement(tag);
    el.textContent = text;
    d.append(el);
    return el;
  };
  put('h3', '运行分析 · 3 秒');
  const clock = metrics.get('Runtime._step');
  put('p', clock ? clock.count + ' 个运行帧 · 调度和绘制包含在整帧时间内' : '此时段没有采集到运行帧');
  for (const [id, label] of [
    ['Runtime._step', '运行帧'],
    ['Sequencer.stepThreads', '脚本调度'],
    ['RenderWebGL.draw', '舞台绘制'],
  ]) {
    const m = metrics.get(id);
    if (m?.count)
      put(
        'pre',
        label +
          '   平均 ' +
          (m.total / m.count).toFixed(2) +
          ' ms   最长 ' +
          m.max.toFixed(2) +
          ' ms   共 ' +
          m.count +
          ' 次',
      );
  }
  put('p', '脚本出现次数 / ' + rounds + ' 次观察（含等待，不能当成 CPU 耗时）。相同入口的克隆合并计数。');
  if (!seen.size) put('p', '没有观察到活跃脚本。可先点击绿旗或在采样时操作舞台。');
  for (const row of [...seen.values()].sort((a, b) => b.count - a.count).slice(0, 40)) {
    const label = row.count + ' / ' + rounds + '    ' + row.owner + ' · ' + row.entry + '    ' + row.current;
    if (row.file && row.line && revision === studio.toolVersion) {
      const b = put('button', label + '   :' + row.line);
      b.className = 'theia-button';
      b.style.display = 'block';
      b.onclick = async () => {
        try {
          await studio.revealSource(row.file!, row.line!);
          d.close();
        } catch (e) {
          b.textContent = String(e);
        }
      };
    } else put('pre', label);
  }
  const close = put('button', '关闭');
  close.className = 'theia-button';
  close.onclick = () => d.close();
  d.onclose = () => d.remove();
  document.body.append(d);
  d.showModal();
}
function eventLabel(b: any) {
  if (b?.opcode === 'event_whenflagclicked') return '当 绿旗被点击';
  if (b?.opcode === 'event_whenthisspriteclicked') return '当 角色被点击';
  const fields: Record<string, [string, string]> = {
    event_whenbroadcastreceived: ['收到消息', 'BROADCAST_OPTION'],
    event_whenkeypressed: ['按下键', 'KEY_OPTION'],
    event_whenbackdropswitchesto: ['背景换成', 'BACKDROP'],
  };
  const field = fields[b?.opcode];
  if (field && b.fields?.[field[1]])
    return '当 ' + field[0] + '(' + JSON.stringify(b.fields[field[1]].value) + ')';
  return '';
}

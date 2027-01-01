import { MessageService } from '@theia/core/lib/common/message-service';

type Step = { key?: string; down?: boolean; x?: number; y?: number; waitMs: number; capture?: boolean };
type Take = { projectId: string; version: number; steps: Step[]; shots: string[] };
export class Replay {
  private recording?: () => void;
  private take?: Take;
  private busy = false;
  constructor(private messages: MessageService) {}
  async record() {
    if (this.recording) {
      this.recording();
      return;
    }
    if (this.busy) throw Error('请等待上一次回放结束');
    const p = (window as any).snapxProject,
      vm = (window as any).vm;
    if (!p || !vm) throw Error('请先打开分体工程');
    const issues = await p.check();
    if (issues.length) throw Error('请先处理草稿或冲突');
    const { projectId, version } = p.list();
    const stage = (vm.renderer.canvas || vm.renderer.gl?.canvas) as HTMLCanvasElement;
    if (!stage || !stage.isConnected || !stage.getBoundingClientRect().width) throw Error('请先显示舞台');
    const take: Take = { projectId, version, steps: [{ waitMs: 0 }], shots: [] };
    const start = performance.now();
    let last = 0,
      mouseAt = -100;
    const keys = new Map<string, string>();
    let pressed = false;
    const now = () => Math.min(30000, Math.round(performance.now() - start));
    const add = (event: Partial<Step>) => {
      if (!this.recording) return;
      const t = now();
      take.steps.at(-1)!.waitMs = t - last;
      last = t;
      take.steps.push({ ...event, waitMs: 0 });
      if (take.steps.length >= 80) this.recording();
    };
    const key = (e: KeyboardEvent) => {
      const code = e.code || e.key.toLowerCase();
      if (e.type === 'keyup') {
        const held = keys.get(code);
        if (held !== undefined) { keys.delete(code); add({ key: held, down: false }); }
        return;
      }
      if (e.target !== document.body && (!(e.target instanceof HTMLElement) || !e.target.contains(stage)))
        return;
      if (
        e.metaKey ||
        e.ctrlKey ||
        e.altKey ||
        e.repeat ||
        e.isComposing ||
        e.target instanceof HTMLInputElement ||
        e.target instanceof HTMLTextAreaElement
      )
        return;
      if (e.key.length !== 1 && !['Enter', 'ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight'].includes(e.key))
        return;
      if (keys.has(code)) return;
      keys.set(code, e.key);
      add({ key: e.key, down: true });
    };
    const mouse = (e: MouseEvent) => {
      const move = e.type === 'mousemove';
      if (move && now() - mouseAt < 80) return;
      const r = stage.getBoundingClientRect();
      if (!r.width || !r.height) return;
      const dx = (e.clientX - r.left) / r.width,
        dy = (e.clientY - r.top) / r.height;
      if ((dx < 0 || dx > 1 || dy < 0 || dy > 1) && !(pressed && e.type === 'mouseup')) return;
      if (e.type === 'mouseup' && !pressed) return;
      if (!move) pressed = e.type === 'mousedown';
      mouseAt = now();
      add({
        x: Math.round((Math.min(1, Math.max(0, dx)) - 0.5) * (vm.runtime.stageWidth || 480)),
        y: Math.round((0.5 - Math.min(1, Math.max(0, dy))) * (vm.runtime.stageHeight || 360)),
        ...(!move ? { down: e.type === 'mousedown' } : {}),
      });
    };
    const listeners = ['mousemove', 'mousedown', 'mouseup'];
    const done = () => {
      this.recording = undefined;
      clearTimeout(timer);
      window.removeEventListener('keydown', key, true);
      window.removeEventListener('keyup', key, true);
      for (const k of listeners) window.removeEventListener(k, mouse, true);
      take.steps.at(-1)!.waitMs = now() - last;
      this.take = take;
      void this.messages.info(
        '已录制 ' +
          (take.steps.length - 1) +
          ' 个输入，' +
          (now() / 1000).toFixed(1) +
          ' 秒。通过工具菜单回放。',
      );
    };
    const timer = setTimeout(done, 30000);
    this.recording = done;
    window.addEventListener('keydown', key, true);
    window.addEventListener('keyup', key, true);
    for (const k of listeners) window.addEventListener(k, mouse, true);
    vm.greenFlag();
    void this.messages.info('从绿旗录制中。再次运行录制命令即可结束。');
  }
  async play() {
    this.recording?.();
    const take = this.take,
      p = (window as any).snapxProject;
    if (!take || !p || p.list().projectId !== take.projectId) throw Error('请先在本工程中录制操作');
    if (this.busy) throw Error('副本正在回放');
    this.busy = true;
    try {
      if ((await p.check()).length) throw Error('当前有草稿、冲突或素材错误，请修复后再回放，以免运行旧脚本');
      void this.messages.info('正在独立副本回放 ' + take.steps.length + ' 步…');
      const steps = take.steps.map((s, i) => ({ ...s, capture: i === Math.floor(take.steps.length / 2) }));
      const result = await p.external({ name: 'snapx_run', projectId: take.projectId, args: { steps } });
      const d = document.createElement('dialog');
      d.className = 'sx-review';
      d.style.cssText = 'max-width:90vw;max-height:85vh;overflow:auto';
      const desc = document.createElement('h3');
      desc.textContent =
        '操作回放 · 录制 v' +
        take.version +
        ' → 回放 v' +
        result.version +
        (result.stale ? '（回放期间已修改）' : '');
      d.append(desc);
      const images = result.frames.filter((f: any) => f.png).map((f: any) => f.png);
      const row = (title: string, src: string[]) => {
        const box = document.createElement('div');
        box.textContent = title;
        d.append(box);
        for (const png of src) {
          const img = new Image();
          img.style.cssText = 'width:min(36vw,420px);margin:6px';
          img.src = 'data:image/png;base64,' + png;
          d.append(img);
        }
      };
      if (take.shots.length) row('上次副本', take.shots);
      row('本次副本', images);
      take.shots = images;
      const lines = document.createElement('pre');
      lines.style.cssText = 'max-height:160px;overflow:auto';
      lines.textContent = result.frames
        .map((f: any, i: number) => {
          const s = steps[i];
          return (
            f.elapsed +
            ' ms  ' +
            (s.key ?? (s.x !== undefined ? '(' + s.x + ', ' + s.y + ')' : '绿旗')) +
            (s.down === undefined ? '' : s.down ? ' ↓' : ' ↑') +
            '   ' +
            f.threads +
            ' 线程 · ' +
            f.clones +
            ' 克隆'
          );
        })
        .join('\n');
      d.append(lines);
      const close = document.createElement('button');
      close.className = 'theia-button';
      close.textContent = '关闭';
      close.onclick = () => d.close();
      d.append(close);
      d.onclose = () => d.remove();
      document.body.append(d);
      d.showModal();
    } finally {
      this.busy = false;
    }
  }
}

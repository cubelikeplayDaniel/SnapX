import * as React from 'react';
import { ReactWidget } from '@theia/core/lib/browser/widgets/react-widget';
import { WidgetManager, WidgetFactory } from '@theia/core/lib/browser/widget-manager';
import { ApplicationShell } from '@theia/core/lib/browser/shell/application-shell';
import { CommandContribution, CommandRegistry } from '@theia/core/lib/common/command';
import { FrontendApplicationContribution } from '@theia/core/lib/browser/frontend-application-contribution';
import { MessageService } from '@theia/core/lib/common/message-service';
import { StatusBar, StatusBarAlignment } from '@theia/core/lib/browser/status-bar/status-bar';
import { interfaces } from '@theia/core/shared/inversify';
import { ScratchStudio } from './scratch-views';
import { sampledOpcode, sourceIndex, changedLines, valueOf, WorkFile, groupedHistory } from './tool-data';
import './studio-tools.css';

const navigation = { outline: '脚本', messages: '广播', search: '全文', media: '素材' };
const changes = { changes: '源码差异', history: '修改记录' };
const watches = { variables: '变量与列表', sprites: '角色与克隆', threads: '运行脚本' };
const panels = {
  explorer: ['作品导航', 'list-tree', 'left', 430, navigation],
  revisions: ['工程改动', 'diff', 'left', 440, changes],
  watch: ['运行监视', 'debug-alt', 'bottom', 210, watches],
} as const;
type Panel = keyof typeof panels;
type Mode = keyof typeof navigation | keyof typeof changes | keyof typeof watches;
const commands: Record<Mode, string> = { ...navigation, ...changes, ...watches };
const actors: Record<string, string> = {
  human: '编辑源码',
  blocks: '积木同步',
  delete: '删除角色',
  create: '新增角色',
  scene: '场景变化',
  resolve: '解决冲突',
  restore: '恢复工程',
};
const caption = (t: any) => (t.isStage ? '舞台' : t.getName());
const formatStat = (value: unknown) => {
  if (typeof value !== 'number' || !Number.isFinite(value)) return String(value ?? '');
  if (Number.isInteger(value)) return String(value);
  return String(Number(value.toFixed(2)));
};
const empty = (text: string) => <div className="sx-empty">{text}</div>;
class ToolView extends ReactWidget {
  private mode: Mode;
  private timer?: number;
  private revision = '';
  private filter = '';
  private pins = new Set<string>();
  private pinnedOnly = false;
  private frozen = false;
  private sample: { key: string; owner: string; label: string; detail: string; kind: string }[] = [];
  private sampleInfo = '';
  private owner?: object;
  private readonly page = 200;
  private limit = this.page;
  constructor(
    private panel: Panel,
    private studio: ScratchStudio,
    private messages: MessageService,
  ) {
    super();
    const [label, icon, , , tabs] = panels[panel];
    this.id = 'snapx.' + panel;
    this.title.label = label;
    this.title.caption = 'SnapX · ' + label;
    this.title.iconClass = 'codicon codicon-' + icon;
    this.title.closable = panel === 'watch';
    this.addClass('sx-tool');
    this.mode = Object.keys(tabs)[0] as Mode;
    this.toDispose.push({ dispose: () => this.stop() });
    this.update();
  }
  select(mode: Mode) {
    if (this.mode !== mode) {
      this.filter = '';
      this.limit = this.page;
      this.frozen = false;
      this.pinnedOnly = false;
    }
    this.mode = mode;
    this.refresh(true);
  }
  protected onAfterShow(msg) {
    super.onAfterShow(msg);
    this.start();
  }
  protected onAfterAttach(msg) {
    super.onAfterAttach(msg);
    if (this.isVisible) this.start();
  }
  protected onAfterHide(msg) {
    this.stop();
    super.onAfterHide(msg);
  }
  protected onBeforeDetach(msg) {
    this.stop();
    super.onBeforeDetach(msg);
  }
  private start() {
    this.stop();
    this.refresh(true);
    this.timer = window.setInterval(
      () => {
        if (this.isVisible) this.refresh(false);
      },
      this.panel === 'watch' ? 300 : 600,
    );
  }
  private stop() {
    window.clearInterval(this.timer);
    this.timer = undefined;
  }
  private refresh(force: boolean) {
    const version = this.studio.toolVersion;
    if (this.panel === 'watch') {
      const identity = this.studio.split || this.studio.toolRuntime?.runtime.getTargetForStage();
      if (this.owner !== identity) {
        this.owner = identity;
        this.frozen = false;
        this.pins.clear();
        this.pinnedOnly = false;
      }
      if (!this.frozen) this.observe();
      else if (!force) return;
    } else if (!force && version === this.revision && this.mode !== 'media') return;
    this.revision = version;
    this.update();
  }
  private invoke(p: Promise<unknown>) {
    void p.catch((e) => this.messages.error(e.message));
  }
  private observe() {
    const rt = this.studio.toolRuntime?.runtime;
    this.sample = [];
    if (!rt) return;
    const all = rt.targets,
      clones = all.filter((t) => t.isOriginal === false),
      threads = (rt.threads || []).filter((t) => !t.updateMonitor);
    this.sampleInfo =
      all.length - clones.length - 1 + ' 角色 · ' + clones.length + ' 克隆 · ' + threads.length + ' 线程';
    const owners = new Map<any, string>();
    const counts = new Map<any, number>();
    for (const t of all) {
      let owner = caption(t);
      if (t.isOriginal === false) {
        const index = (counts.get(t.sprite) || 0) + 1;
        counts.set(t.sprite, index);
        owner += ' · 克隆 ' + index;
      }
      owners.set(t, owner);
      if (this.mode === 'sprites') {
        const costume = t.sprite?.costumes?.[t.currentCostume]?.name || '—';
        this.sample.push({
          key: t.id,
          owner,
          kind: t.isStage ? '背景' : t.isOriginal === false ? '克隆' : '角色',
          label: costume,
          detail: t.isStage
            ? '音量 ' + formatStat(t.volume)
            : 'x ' +
              formatStat(t.x) +
              '    y ' +
              formatStat(t.y) +
              '    方向 ' +
              formatStat(t.direction) +
              '°    大小 ' +
              formatStat(t.size) +
              '%    ' +
              (t.visible ? '显示' : '隐藏'),
        });
      } else if (this.mode === 'variables') {
        for (const [id, v] of Object.entries<any>(t.variables || {})) {
          if (v.type === 'broadcast_msg') continue;
          this.sample.push({
            key: t.id + ':' + id,
            owner,
            kind: Array.isArray(v.value) ? '列表' : t.isStage ? '全局' : '局部',
            label: v.name,
            detail: valueOf(v.value),
          });
        }
      }
    }
    if (this.mode === 'threads')
      threads.forEach((th, i) => {
        const target = th.target,
          top = th.topBlock,
          opcode = (id) => target?.blocks?.getBlock(id)?.opcode || id;
        this.sample.push({
          key: String(i),
          owner: owners.get(target) || '—',
          kind: '线程 ' + (i + 1),
          label: String(opcode(top) ?? '—'),
          detail: sampledOpcode(th),
        });
      });
  }
  private get needle() {
    return this.filter.trim().toLowerCase();
  }
  private matches(...str: string[]) {
    return !this.needle || str.some((x) => x.toLowerCase().includes(this.needle));
  }
  private more(total: number) {
    return total > this.limit ? (
      <button
        className="sx-more"
        onClick={() => {
          this.limit += this.page;
          this.update();
        }}
      >
        显示更多 · {this.limit} / {total}
      </button>
    ) : null;
  }
  private watch() {
    if (!this.studio.toolRuntime) return this.startHint();
    const list = this.sample.filter(
      (r) => (!this.pinnedOnly || this.pins.has(r.key)) && this.matches(r.label, r.detail, r.owner, r.kind),
    );
    return (
      <>
        <div className="sx-sample">{this.frozen ? '已冻结快照' : this.sampleInfo}</div>
        {!list.length ? (
          empty(this.needle || this.pinnedOnly ? '没有匹配的监视项' : '当前没有' + commands[this.mode])
        ) : (
          <table>
            <thead>
              <tr>
                <th>范围</th>
                <th>所属</th>
                <th>{this.mode === 'sprites' ? '造型' : this.mode === 'threads' ? '入口' : '名称'}</th>
                <th>{this.mode === 'threads' ? '采样位置' : '当前值'}</th>
              </tr>
            </thead>
            <tbody>
              {list.slice(0, this.limit).map((r) => (
                <tr key={r.key}>
                  <td>
                    {this.mode !== 'threads' && (
                      <button
                        className={'codicon codicon-' + (this.pins.has(r.key) ? 'pinned' : 'pin')}
                        title={this.pins.has(r.key) ? '取消固定' : '固定监视'}
                        aria-pressed={this.pins.has(r.key)}
                        onClick={() => {
                          if (this.pins.has(r.key)) this.pins.delete(r.key);
                          else this.pins.add(r.key);
                          this.update();
                        }}
                      />
                    )}
                    {r.kind}
                  </td>
                  <td title={r.owner}>{r.owner}</td>
                  <td title={r.label}>{r.label}</td>
                  <td title={r.detail}>
                    {this.mode === 'sprites'
                      ? r.detail.split('    ').map((part, idx) => (
                          <span
                            key={idx}
                            style={{
                              display: 'inline-block',
                              whiteSpace: 'nowrap',
                              marginRight: idx < 4 ? '1.2em' : 0,
                            }}
                          >
                            {part}
                          </span>
                        ))
                      : r.detail}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
        {this.more(list.length)}
      </>
    );
  }
  private startHint() {
    return (
      <div className="sx-empty">
        打开作品后，
        <button className="sx-link" onClick={() => this.invoke(this.studio.show('stage'))}>
          载入舞台
        </button>
        读取数据。
      </div>
    );
  }
  private media() {
    const vm = this.studio.toolRuntime;
    if (!vm) return this.startHint();
    const assets: {
      id: string;
      owner: string;
      kind: 'costumes' | 'sounds';
      name: string;
      format: string;
      label: string;
    }[] = [];
    for (const t of vm.runtime.targets) {
      if (t.isOriginal === false) continue;
      for (const kind of ['costumes', 'sounds'] as const)
        for (const item of t.sprite?.[kind] || []) {
          const label = kind === 'sounds' ? '声音' : t.isStage ? '背景' : '造型',
            format = String(item.dataFormat || '').toUpperCase();
          if (this.matches(item.name, caption(t), label, format))
            assets.push({ id: t.id, owner: caption(t), kind, name: item.name, format, label });
        }
    }
    return (
      <>
        {empty(assets.length + ' 项 · 点击打开所属角色的编辑器')}
        {assets.slice(0, this.limit).map((a, i) => (
          <button
            key={i}
            className="sx-hit"
            title={a.owner + ' / ' + a.name}
            onClick={() => this.invoke(this.studio.openMedia(a.id, a.kind))}
          >
            <span>
              <i className={'codicon codicon-' + (a.kind === 'sounds' ? 'unmute' : 'file-media')} />
              {a.name}
            </span>
            <small>
              {a.owner} · {a.label} · {a.format}
            </small>
          </button>
        ))}
        {this.more(assets.length)}
      </>
    );
  }
  private revisions(files: WorkFile[]) {
    if (this.mode === 'history') {
      if (!this.studio.split) return empty('修改记录仅用于分体工程');
      const version = /^v?(\d+)(?:\s*[-–]\s*v?(\d+))?$/.exec(this.needle);
      const log = groupedHistory(this.studio.split.tools.history())
        .map((x) => ({ ...x, file: files.find((f) => f.id === x.id), label: actors[x.actor] || x.actor }))
        .filter(
          (x) =>
            version ? Number(version[1]) <= x.version && Number(version[2] ?? version[1]) >= x.first
              : this.matches(x.label, x.file?.path || ''),
        );
      if (!log.length) return empty('暂无修改记录');
      return (
        <>
          {log.slice(0, this.limit).map((x) => (
            <button
              className="sx-hit"
              key={x.version}
              disabled={!x.file}
              onClick={() => this.invoke(this.studio.revealSource(x.file!, 1))}
            >
              <span>
                v{x.first}
                {x.first !== x.version ? '–' + x.version : ''} · {x.label}
              </span>
              <small>{x.file?.path || '已移除 · ' + x.id.slice(0, 8)}</small>
            </button>
          ))}
          {this.more(log.length)}
        </>
      );
    }
    const changed = files
      .filter((f) => f.added || f.conflict || f.text !== (f.saved ?? f.synced) || f.text !== f.synced)
      .filter((f) => this.matches(f.path, f.name || '舞台'));
    if (!changed.length)
      return empty(
        this.needle
          ? '没有匹配的改动'
          : this.studio.split
            ? '没有未保存或待同步的源码差异'
            : '当前源码与运行版一致',
      );
    return (
      <>
        {changed.map((f) => {
          const saved = f.saved !== undefined && f.saved !== f.text,
            base = f.added ? '' : saved ? f.saved! : f.synced;
          const delta = changedLines(base, f.text);
          return (
            <div key={f.id} className="sx-delta">
              <button className="sx-hit" onClick={() => this.invoke(this.studio.revealSource(f, delta.line))}>
                <span>{f.name || f.path}</span>
                <small>
                  {f.added ? '新增 · 未保存' : saved ? '对比上次保存' : '对比运行版'} · L{delta.line}
                  {f.text !== f.synced ? ' · 草稿' : ''}
                </small>
              </button>
              {f.conflict && (
                <button className="sx-link" onClick={() => this.studio.reviewChanges()}>
                  查看同步冲突
                </button>
              )}
              {[delta.before, delta.after].map(
                (lines, i) =>
                  lines.length > 0 && (
                    <pre key={i} className={i ? 'sx-add' : 'sx-remove'}>
                      {lines
                        .slice(0, 10)
                        .map((l) => (i ? '+ ' : '− ') + l.slice(0, 300))
                        .join('\n')}
                      {lines.length > 10 ? '\n… 另 ' + (lines.length - 10) + ' 行' : ''}
                    </pre>
                  ),
              )}
            </div>
          );
        })}
      </>
    );
  }
  private body() {
    if (this.panel === 'watch') return this.watch();
    if (this.mode === 'media') return this.media();
    const files = this.studio.inspectFiles();
    if (!files.length) return empty('请打开 SnapX 源码或分体工程');
    if (this.panel === 'revisions') return this.revisions(files);
    if (this.mode === 'search' && !this.needle) return empty('在作品的全部源码和草稿中查找文字');
    const { rows, count } = sourceIndex(files, this.mode as 'messages' | 'outline' | 'search', this.filter);
    return (
      <>
        {empty(count + ' 处 · ' + files.length + ' 份源码')}
        {rows.map((row) => (
          <button
            key={row.file.id + ':' + row.line + ':' + row.column}
            className="sx-hit"
            title={row.file.path + ':' + row.line + ' · ' + row.text}
            onClick={() => this.invoke(this.studio.revealSource(row.file, row.line, row.column, row.length))}
          >
            <span>
              <i
                className={
                  'codicon codicon-' +
                  (row.kind === '接收'
                    ? 'arrow-down'
                    : row.kind === '发送' || row.kind === '等待'
                      ? 'arrow-up'
                      : row.kind === '当'
                        ? 'zap'
                        : row.kind === '角色' || row.kind === '舞台'
                          ? 'symbol-class'
                          : 'symbol-method')
                }
              />
              {row.label}
            </span>
            <small>
              {row.name} · {row.kind} · L{row.line}{row.column ? ':' + row.column : ''}
              {this.mode === 'search' && <div>{row.file.path}</div>}
            </small>
          </button>
        ))}
        {count > rows.length && empty('显示前 ' + rows.length + ' 项，请缩小范围')}
      </>
    );
  }
  protected render() {
    return (
      <>
        <div className="sx-tools-bar">
          {Object.keys(panels[this.panel][4]).map((mode: Mode) => (
            <button
              key={mode}
              data-tool={mode}
              aria-pressed={this.mode === mode}
              onClick={() => this.select(mode)}
            >
              {commands[mode]}
            </button>
          ))}
          {this.panel === 'watch' && (
            <>
              {this.mode !== 'threads' && (
                <button
                  aria-pressed={this.pinnedOnly}
                  onClick={() => {
                    this.pinnedOnly = !this.pinnedOnly;
                    this.update();
                  }}
                >
                  仅固定
                </button>
              )}
              <button
                aria-pressed={this.frozen}
                title="只冻结显示，作品继续运行"
                onClick={() => {
                  this.frozen = !this.frozen;
                  this.refresh(true);
                }}
              >
                {this.frozen ? '恢复刷新' : '冻结'}
              </button>
            </>
          )}
          <input
            className="theia-input"
            aria-label={commands[this.mode] + '筛选'}
            placeholder={this.mode === 'search' ? '查找未保存的源码…' : '筛选' + commands[this.mode] + '…'}
            value={this.filter}
            onChange={(e) => {
              this.filter = e.currentTarget.value;
              this.limit = this.page;
              this.update();
            }}
          />
        </div>
        <div className="sx-results" key={this.mode + this.filter}>
          {this.body()}
        </div>
      </>
    );
  }
}
export function registerTools(bind: interfaces.Bind) {
  for (const panel of Object.keys(panels) as Panel[])
    bind(WidgetFactory).toDynamicValue(({ container: c }) => ({
      id: 'snapx.' + panel,
      createWidget: () => new ToolView(panel, c.get(ScratchStudio), c.get(MessageService)),
    }));
  const dock = async (c: interfaces.Container, panel: Panel) => {
    const shell = c.get(ApplicationShell),
      widget = await c.get(WidgetManager).getOrCreateWidget<ToolView>('snapx.' + panel);
    const [, , area, rank] = panels[panel];
    if (!shell.getAreaFor(widget)) await shell.addWidget(widget, { area, rank });
    return widget;
  };
  bind(FrontendApplicationContribution).toDynamicValue(({ container: c }) => ({
    async onDidInitializeLayout() {
      await dock(c, 'explorer');
      await dock(c, 'revisions');
      await c.get<StatusBar>(StatusBar).setElement('snapx.watch', {
        alignment: StatusBarAlignment.LEFT,
        priority: 18,
        text: '$(debug-alt) 监视',
        command: 'snapx.variables',
        tooltip: '查看运行中的变量和列表',
      });
    },
  }));
  bind(CommandContribution).toDynamicValue(({ container: c }) => ({
    registerCommands(registry: CommandRegistry) {
      for (const panel of Object.keys(panels) as Panel[])
        for (const mode of Object.keys(panels[panel][4]) as Mode[]) {
          registry.registerCommand(
            { id: 'snapx.' + mode, label: 'SnapX: ' + panels[panel][0] + ' · ' + commands[mode] },
            {
              execute: async () => {
                const widget = await dock(c, panel);
                widget.select(mode);
                await c.get(ApplicationShell).revealWidget(widget.id);
                if (mode === 'search') widget.node.querySelector('input')?.focus();
              },
            },
          );
        }
    },
  }));
}

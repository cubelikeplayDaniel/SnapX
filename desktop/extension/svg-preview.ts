import URI from '@theia/core/lib/common/uri';
import { OpenHandler } from '@theia/core/lib/browser/opener-service';
import { WidgetFactory, WidgetManager } from '@theia/core/lib/browser/widget-manager';
import { BaseWidget } from '@theia/core/lib/browser/widgets/widget';
import { ApplicationShell } from '@theia/core/lib/browser/shell/application-shell';
import { EditorManager } from '@theia/editor/lib/browser/editor-manager';
import { FileService } from '@theia/filesystem/lib/browser/file-service';
import type { interfaces } from '@theia/core/shared/inversify';
import './svg-preview.css';

const id = 'snapx.svg-preview';
const accepts = (uri: URI) => uri.scheme === 'file' && /\/(造型|背景)\/[^/]+\.svg$/i.test(uri.path.toString());

class SvgPreview extends BaseWidget {
  private generation = 0;
  private readonly viewport = document.createElement('div');
  private readonly status = document.createElement('span');
  private readonly toggle = document.createElement('button');
  constructor(private readonly resource: URI, private readonly files: FileService, editors: EditorManager) {
    super();
    this.id = id + ':' + encodeURIComponent(resource.toString());
    this.title.label = resource.path.base;
    this.title.caption = resource.path.toString();
    this.title.iconClass = 'codicon codicon-file-media';
    this.title.closable = true;
    this.addClass('sx-svg-preview');
    this.node.tabIndex = 0;
    const bar = document.createElement('div');
    bar.className = 'sx-svg-bar';
    this.viewport.className = 'sx-svg-viewport';
    this.status.setAttribute('role', 'status');
    this.toggle.textContent = '原始大小';
    this.toggle.onclick = () => {
      const original = this.viewport.classList.toggle('sx-svg-original');
      this.toggle.textContent = original ? '适应窗口' : '原始大小';
    };
    const source = document.createElement('button');
    source.textContent = '查看源码';
    source.onclick = () => void editors.open(resource, {mode:'activate',preview:false});
    bar.append(this.status, this.toggle, source);
    this.node.append(bar, this.viewport);
    this.toDispose.push(files.onDidFilesChange(e => {
      if (e.contains(resource)) void this.refresh();
    }));
    void this.refresh();
  }
  getResourceUri() { return this.resource; }
  private async refresh() {
    const version = ++this.generation;
    const stale = () => this.isDisposed || version !== this.generation;
    this.toggle.disabled = true;
    this.status.textContent = '正在读取 SVG…';
    let url: string | undefined;
    try {
      const {value} = await this.files.readFile(this.resource);
      if (stale()) return;
      // Image context only. Never mount markup from a project into the IDE DOM.
      const img = new Image();
      img.alt = this.resource.path.base;
      url = URL.createObjectURL(new Blob([new Uint8Array(value.buffer)], {type:'image/svg+xml'}));
      img.src = url;
      await img.decode();
      if (stale()) return;
      this.viewport.replaceChildren(img);
      this.status.textContent = `SVG · ${img.naturalWidth} × ${img.naturalHeight}`;
      this.toggle.disabled = false;
    } catch {
      if (stale()) return;
      this.viewport.replaceChildren();
      this.status.textContent = url ? '无法预览，请检查 SVG 格式' : '文件不存在或无法读取';
    } finally {
      if (url) URL.revokeObjectURL(url);
    }
  }
}

export function registerSvgPreview(bind: interfaces.Bind) {
  bind(WidgetFactory).toDynamicValue(({container:c}) => ({
    id,
    createWidget: ({uri}: {uri:string}) => {
      const file = new URI(uri);
      if (!accepts(file)) throw Error('无效的 SVG 资源路径');
      return new SvgPreview(file, c.get(FileService), c.get(EditorManager));
    },
  }));
  bind(OpenHandler).toDynamicValue(({container:c}) => ({
    id, label:'SVG 预览',
    canHandle: (uri:URI) => accepts(uri) ? 500 : 0,
    async open(uri:URI, options?: {mode?:string}) {
      const shell = c.get(ApplicationShell);
      const view = await c.get(WidgetManager).getOrCreateWidget<SvgPreview>(id, {uri:uri.toString()});
      if (!shell.getAreaFor(view)) await shell.addWidget(view, {area:'main'});
      if (options?.mode === 'reveal') await shell.revealWidget(view.id);
      else if (options?.mode !== 'open') await shell.activateWidget(view.id);
      return view;
    },
  }));
}

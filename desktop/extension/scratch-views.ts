import { bindStageGeometry } from './stage-geometry';
import { SplitProject, archive } from './split-project';
import { WorkspaceService } from '@theia/workspace/lib/browser/workspace-service';
import type { WorkFile } from './tool-data';
import { installFieldMeasure } from './field-measure';
import { BlockLibrary } from './block-library';
import { interfaces } from '@theia/core/shared/inversify';
import { BaseWidget } from '@theia/core/lib/browser/widgets/widget';
import { WidgetManager, WidgetFactory } from '@theia/core/lib/browser/widget-manager';
import { ApplicationShell } from '@theia/core/lib/browser/shell/application-shell';
import { FrontendApplicationContribution } from '@theia/core/lib/browser/frontend-application-contribution';
import { CommandContribution, CommandRegistry } from '@theia/core/lib/common/command';
import { EditorManager } from '@theia/editor/lib/browser/editor-manager';
import { MonacoEditor } from '@theia/monaco/lib/browser/monaco-editor';
import { MessageService } from '@theia/core/lib/common/message-service';
import { editor } from '@theia/monaco-editor-core';
import { ScratchProject } from './scratch-project';
import { StatusBar, StatusBarAlignment } from '@theia/core/lib/browser/status-bar/status-bar';
import { ProblemManager } from '@theia/markers/lib/browser/problem/problem-manager';
import URI from '@theia/core/lib/common/uri';
import './scratch.css';
const views = {
  blocks: ['积木', 'extensions', 0],
  costumes: ['造型', 'paintcan', 2],
  sounds: ['声音', 'unmute', 3],
  stage: ['舞台与角色', 'device-camera-video', -1],
} as const;
type View = keyof typeof views;
const names = Object.keys(views) as View[];
const key = (view: View) => 'snapx.' + view;
const runtime = window as any;
const centeredWorkspaces = new WeakSet<object>();
const centeredTargets = new WeakSet<object>();
const wait = async (test: () => boolean) => {
  for (let i = 0; i < 160; i++) {
    if (test()) return;
    await new Promise((y) => setTimeout(y, 80));
  }
  throw Error('Scratch 初始化超时');
};
function element(name: string, id?: string) {
  const d = document.createElement('div');
  d.className = name;
  if (id) d.id = id;
  return d;
}

// Plain source text must be committed to the originating document before a
// sprite switch. Keep Monaco's paste operation (undo, selections, indentation),
// but avoid the asynchronous provider lookup for this specific input.
const boundInputs = new WeakSet<HTMLElement>();
function bindSourcePaste(control: editor.ICodeEditor) {
  const root = control.getDomNode();
  if (!root || boundInputs.has(root)) return;
  boundInputs.add(root);
  root.addEventListener(
    'paste',
    (event) => {
      const data = event.clipboardData;
      if (
        !data ||
        event.defaultPrevented ||
        data.files.length ||
        control.getModel()?.getLanguageId() !== 'snapx' ||
        !(event.target instanceof HTMLElement) ||
        event.target !== document.activeElement ||
        !event.target.matches('.native-edit-context, textarea.inputarea') ||
        data.types.includes('vscode-editor-data') ||
        data.types.includes('text/uri-list')
      )
        return;
      const text = data.getData('text/plain');
      if (!text) return;
      event.preventDefault();
      event.stopPropagation();
      control.trigger('keyboard', 'paste', { text, clipboardEvent: event });
    },
    true,
  );
}

// Theia focuses the widget itself when the stage is clicked. Scratch GUI's
// document listener only accepts keydown on body. Route just the widget's
// own keys; fields, blocks, Monaco, shortcuts and IME keep their normal input.
function bindStageKeys(node: HTMLElement) {
  const pressed = new Map<string, { key: string | number; keyCode: number }>();
  const release = () => {
    for (const data of pressed.values()) runtime.vm?.postIOData('keyboard', { ...data, isDown: false });
    pressed.clear();
  };
  const down = (event: KeyboardEvent) => {
    if (
      event.target !== node ||
      event.isComposing ||
      event.defaultPrevented ||
      event.ctrlKey ||
      event.metaKey ||
      event.altKey ||
      !runtime.vm
    )
      return;
    const data = {
      key: !event.key || event.key === 'Dead' ? event.keyCode : event.key,
      keyCode: event.keyCode,
    };
    pressed.set(event.code || event.key, data);
    runtime.vm.postIOData('keyboard', { ...data, isDown: true });
    if ([' ', 'ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown', 'Backspace', 'Delete'].includes(event.key)) {
      event.preventDefault();
      event.stopPropagation();
    }
  };
  const up = (event: KeyboardEvent) => {
    const code = event.code || event.key;
    const data = pressed.get(code);
    if (!data) return;
    pressed.delete(code);
    runtime.vm?.postIOData('keyboard', { ...data, isDown: false });
    event.stopPropagation();
  };
  // An inactive Electron window can move DOM focus without dispatching blur.
  // Release at the pointer boundary as well, including clicks on sprite inputs.
  const leave = (e: PointerEvent) => {
    if (pressed.size && !(e.target instanceof Element && e.target.closest('#stage-view'))) release();
  };
  document.addEventListener('pointerdown', leave, true);
  node.addEventListener('keydown', down);
  node.addEventListener('keyup', up);
  node.addEventListener('blur', release);
  window.addEventListener('blur', release);
  return {
    dispose() {
      release();
      document.removeEventListener('pointerdown', leave, true);
      node.removeEventListener('keydown', down);
      node.removeEventListener('keyup', up);
      node.removeEventListener('blur', release);
      window.removeEventListener('blur', release);
    },
  };
}

// The view is disposable; the React portals and project survive a tab close/reopen.
class ScratchView extends BaseWidget {
  constructor(
    readonly view: View,
    readonly studio: ScratchStudio,
  ) {
    super();
    this.id = key(view);
    this.title.label = views[view][0];
    this.title.caption = 'Scratch · ' + this.title.label;
    this.title.iconClass = 'codicon codicon-' + views[view][1];
    this.title.closable = true;
    this.addClass('sx-scratch');
    this.node.tabIndex = -1;
    this.node.append(studio.content(view));
    if (view === 'stage') this.toDispose.push(bindStageKeys(this.node));
    const restoreAfterLibrary = (event: KeyboardEvent) => {
      if (event.key !== 'Escape' || !['costumes', 'sounds'].includes(view)) return;
      const target = event.target;
      if (!(target instanceof Element) || !target.closest('.sx-project-root, .ReactModalPortal')) return;
      requestAnimationFrame(() => {
        if (this.isVisible && (document.activeElement === document.body || !document.activeElement))
          this.node.focus({ preventScroll: true });
      });
    };
    document.addEventListener('keydown', restoreAfterLibrary, true);
    this.toDispose.push({ dispose: () => document.removeEventListener('keydown', restoreAfterLibrary, true) });
    const resize = new ResizeObserver(() => this.refresh());
    resize.observe(this.node);
    this.toDispose.push({
      dispose: () => {
        resize.disconnect();
        if (view === 'costumes') studio.paintLayout(false);
        if (view === 'sounds') studio.soundLayout(false);
        if (view === 'blocks') studio.library.select(false);
        studio.park(view, this.node);
      },
    });
    this.node.addEventListener('pointerdown', () => this.refresh());
  }
  refresh() {
    if (this.isVisible) {
      this.studio.resize(this.view);
      this.studio.visible();
    }
  }
  protected onAfterHide(msg) {
    super.onAfterHide(msg);
    if (runtime.sxScratchActiveView === this.view) runtime.sxScratchActiveView = undefined;
    if (this.view === 'costumes') this.studio.paintLayout(false);
    if (this.view === 'blocks') this.studio.library.select(false);
    if (this.view === 'sounds') {
      this.studio.closeSoundLibrary();
      this.studio.soundLayout(false);
    }
  }
  protected onAfterShow(msg) {
    super.onAfterShow(msg);
    runtime.sxScratchActiveView = this.view;
    if (this.view === 'costumes') this.studio.paintLayout(true);
    if (this.view === 'blocks') this.studio.library.select(true);
    if (this.view === 'sounds') this.studio.soundLayout(true, this.node.clientWidth);
    requestAnimationFrame(() => this.refresh());
  }
  protected onAfterAttach(msg) {
    super.onAfterAttach(msg);
    if (this.view === 'costumes' && this.isVisible) this.studio.paintLayout(true);
    if (this.view === 'sounds' && this.isVisible) this.studio.soundLayout(true, this.node.clientWidth);
    requestAnimationFrame(() => this.refresh());
  }
  protected onActivateRequest() {
    if (this.view !== 'stage' && this.studio.stageFullscreen()) {
      this.studio.keepStageFocus();
      return;
    }
    if (this.view === 'costumes') this.studio.paintLayout(true);
    if (this.view === 'sounds') this.studio.soundLayout(true, this.node.clientWidth);
    if (this.view !== 'stage') this.studio.library.select(this.view === 'blocks');
    this.node.focus({ preventScroll: true });
    this.refresh();
  }
}
export class ScratchStudio {
  closeSoundLibrary() {
    // Do not leave a target-bound picker mounted while its editor is hidden.
    // Scratch otherwise reopens it against the newly selected target.
    if (runtime.ReduxStore?.getState()?.scratchGui?.modals?.soundLibrary) {
      runtime.ReduxStore.dispatch({
        type: 'scratch-gui/modals/CLOSE_MODAL',
        modal: 'soundLibrary',
      });
    }
  }
  // Keep the stage available while drawing or editing sounds. Track panel
  // ownership per view so switching directly between costumes and sounds
  // restores the user's sidebars only when leaving both views.
  private paintPanels?: ('left' | 'bottom')[];
  private soundPanels = new Set<'left' | 'right'>();
  private soundVisible = false;
  private paintVisible = false;
  private panelTransition = Promise.resolve();
  private soundEmptyObserver?: MutationObserver;
  private syncSoundEmpty() {
    const slot = this.panels.get('sounds')?.querySelector<HTMLElement>('#view-3');
    if (!slot) return;
    const comp = slot.querySelector<HTMLElement>(':scope > .sx-component');
    const detail = slot.querySelector<HTMLElement>("[class*='asset-panel_detail-area_']");
    if (!comp || !detail) return;
    const hasEditor = !!detail.querySelector("[class*='sound-editor_editor-container_'], .sx-sound-unavailable");
    const sounds = runtime.vm?.editingTarget?.sprite?.sounds;
    const hasSound = Array.isArray(sounds) ? sounds.length > 0 : hasEditor;
    const hasModal = !!detail.querySelector("[class*='modal_overlay_']");
    const showHint = !hasSound && !hasModal && !hasEditor;
    if (showHint) comp.dataset.emptySounds = 'true';
    else delete comp.dataset.emptySounds;
    let hint = detail.querySelector<HTMLElement>(':scope > .sx-sound-empty');
    if (showHint) {
      if (!hint) {
        hint = document.createElement('div');
        hint.className = 'sx-sound-empty';
        hint.setAttribute('role', 'status');
        hint.textContent = '当前角色暂无声音，点击左下角添加或录制声音';
        detail.append(hint);
      }
    } else if (hint) {
      hint.remove();
    }
  }
  private observeSoundEmpty() {
    const slot = this.panels.get('sounds')?.querySelector<HTMLElement>('#view-3');
    if (!slot) return;
    if (!this.soundEmptyObserver) {
      this.soundEmptyObserver = new MutationObserver(() => this.syncSoundEmpty());
      this.soundEmptyObserver.observe(slot, { childList: true, subtree: true });
    }
    this.syncSoundEmpty();
  }
  paintLayout(visible: boolean) {
    this.paintVisible = visible;
    this.panelTransition = this.panelTransition.then(async () => {
      if (this.paintVisible !== visible) return;
      const shell = this.c.get(ApplicationShell);
      if (visible) {
        if (this.paintPanels) return;
        const owned = (['left', 'bottom'] as const).filter(area => shell.isExpanded(area));
        if (this.soundPanels.has('left') && !owned.includes('left')) {
          this.soundPanels.delete('left');
          owned.push('left');
        }
        this.paintPanels = owned;
        await Promise.all((['left', 'bottom'] as const).filter(area => shell.isExpanded(area)).map(area => shell.collapsePanel(area)));
      } else if (this.paintPanels) {
        const restore = this.paintPanels;
        this.paintPanels = undefined;
        for (const area of restore) {
          if (area === 'left' && this.soundVisible) {
            this.soundPanels.add('left');
            continue;
          }
          if (!shell.isExpanded(area)) shell.expandPanel(area);
        }
      }
    }).catch(error => console.error('切换造型布局失败', error));
  }
  soundLayout(visible: boolean, width = 0) {
    this.soundVisible = visible;
    this.fitSoundLayout(visible, width);
  }
  fitSoundLayout(visible: boolean, width = 0) {
    this.soundVisible = visible;
    if (visible) this.observeSoundEmpty();
    this.panelTransition = this.panelTransition.then(async () => {
      if (this.soundVisible !== visible) return;
      const shell = this.c.get(ApplicationShell);
      const panel = this.panels.get('sounds');
      if (!visible) {
        for (const area of this.soundPanels) {
          if (area === 'left' && this.paintVisible) {
            if (!this.paintPanels) this.paintPanels = ['left'];
            else if (!this.paintPanels.includes('left')) this.paintPanels.push('left');
            continue;
          }
          if (!shell.isExpanded(area)) shell.expandPanel(area);
        }
        this.soundPanels.clear();
        return;
      }
      if (!panel?.isConnected || !panel.getClientRects().length) return;
      const measured = width || panel.clientWidth;
      const compactRight = window.innerWidth < 900 || (window.innerWidth < 1250 && measured < 280);
      if (shell.isExpanded('left') && !this.paintPanels?.includes('left')) {
        this.soundPanels.add('left');
        await shell.collapsePanel('left');
      }
      if (compactRight) {
        if (shell.isExpanded('right') && !this.soundPanels.has('right')) {
          this.soundPanels.add('right');
          await shell.collapsePanel('right');
        }
      } else if (window.innerWidth >= 1250 && this.soundPanels.has('right')) {
        this.soundPanels.delete('right');
        if (!shell.isExpanded('right')) shell.expandPanel('right');
      }
    }).catch(error => console.error('切换声音布局失败', error));
  }
  private panels = new Map<View, HTMLElement>();
  private parking = element('sx-park');
  private root = element('sx-project-root', 'sx-project-root');
  private state = document.createElement('button');
  private activeName = element('sx-label');
  private ready?: Promise<void>;
  private project?: ScratchProject | SplitProject;
  get split() {
    return this.project instanceof SplitProject ? this.project : undefined;
  }
  get toolRuntime() {
    return this.project?.active ? this.project.vm : undefined;
  }
  private get toolModel() {
    if (this.split && !this.split.active) return undefined;
    return this.editor()?.document.textEditorModel ?? (this.project?.active ? this.project.model : undefined);
  }
  get toolVersion() {
    if (this.split?.active) return this.split.inspectorVersion;
    const m = this.toolModel;
    return m ? m.uri.toString() + ':' + m.getVersionId() + ':' + !!this.toolRuntime : '';
  }
  inspectFiles(): WorkFile[] {
    if (this.split?.active) return this.split.inspectFiles();
    const m = this.toolModel;
    if (!m || m.isDisposed()) return [];
    const bound = this.project?.active && this.project.model === m ? this.project : undefined;
    return [
      {
        id: m.uri.toString(),
        path: m.uri.path.split('/').pop()!,
        name: null,
        text: m.getValue(),
        synced: bound?.lastSource ?? m.getValue(),
        saved: undefined,
        conflict: !!bound?.conflict,
      },
    ];
  }
  async revealSource(file: WorkFile, line: number, column?: number, length?: number) {
    const project = this.project;
    const split = this.split;
    if (!split && this.toolModel?.uri.toString() !== file.id) throw Error('文档已切换，请重新定位');
    const editors = this.c.get(EditorManager);
    const current = editors.currentEditor;
    const visibleModel = current?.isVisible && current.editor instanceof MonacoEditor
      ? current.editor.document.textEditorModel : undefined;
    const same = visibleModel && (split ? split.ownsInspectorModel(file.id, visibleModel)
      : visibleModel.uri.toString() === file.id);
    const { widget, model } = same ? { widget: current!, model: visibleModel! } : split
      ? await split.openInspectorFile(file.id)
      : {
          model: this.toolModel!,
          widget: await this.c
            .get(EditorManager)
            .open(new URI(file.id), { preview: false, mode: 'activate' }),
        };
    const e = widget.editor;
    if (project !== this.project || split !== this.split || model.isDisposed() ||
        (split && !split.ownsInspectorModel(file.id, model)) ||
        !(e instanceof MonacoEditor) || e.document.textEditorModel !== model)
      throw Error('文档已切换，请重新定位');
    const control = e.getControl();
    // Theia may resolve open() before publishing currentEditor. Always navigate
    // the returned widget, not the tab we were just looking at.
    let lineNumber = Math.max(1, Math.min(line, model.getLineCount()));
    if (file.text !== model.getValue()) {
      const anchor = file.text.split('\n')[line - 1]?.trim();
      if (anchor && anchor !== model.getLineContent(lineNumber).trim()) {
        const matches = model
          .getValue()
          .split('\n')
          .flatMap((s, i) => (s.trim() === anchor ? [i + 1] : []));
        if (matches.length !== 1) throw Error('该行已变更，请在更新后的列表中定位');
        lineNumber = matches[0];
      }
    }
    if (column && length) {
      const original = file.text.split('\n')[line - 1];
      if (model.getLineContent(lineNumber) !== original?.replace(/\r$/, ''))
        throw Error('匹配内容已变化，请重新搜索');
      const range = {startLineNumber: lineNumber, startColumn: column, endLineNumber: lineNumber, endColumn: column + length};
      control.setSelection(range);
      control.revealRangeInCenter(range);
    } else {
      control.setPosition({ lineNumber, column: model.getLineFirstNonWhitespaceColumn(lineNumber) || 1 });
      control.revealLineInCenter(lineNumber);
    }
    control.focus();
  }
  async openMedia(id: string, kind: 'costumes' | 'sounds') {
    const vm = this.toolRuntime,
      target = vm?.runtime.targets.find((t) => t.id === id && t.isOriginal !== false);
    if (!target) throw Error('角色已变更，请刷新素材');
    if (vm.editingTarget !== target) vm.setEditingTarget(id);
    await this.show(kind);
    if (kind === 'sounds') this.syncSoundEmpty();
  }
  private opening?: Promise<void>;
  private failure?: Error;
  private frame = 0;
  private blank?: ArrayBuffer;
  private readonly sessions = new Map<string, { source: string; bytes: ArrayBuffer }>();
  private transition = Promise.resolve();
  private readonly historyKey = 'snapx.source:' + location.hash;
  private tabObserver?: MutationObserver;
  private syncingScratchTab = false;
  readonly library: BlockLibrary;
  private last?: MonacoEditor;
  private layoutReady = false;
  constructor(private c: interfaces.Container) {
    this.state.className = 'sx-state';
    this.state.onclick = () => this.reviewChanges();
    this.parking.hidden = true;
    document.body.append(this.parking, this.root);
    const editors = c.get(EditorManager);
    editors.onCurrentEditorChanged((w) => {
      if (w?.editor instanceof MonacoEditor && w.editor.uri.path.ext === '.snapx') {
        bindSourcePaste(w.editor.getControl());
        if (this.layoutReady && w.isVisible && w.node.contains(document.activeElement))
          this.library.select(false);
        this.last = w.editor;
        if (this.split?.active && this.split.select(w.editor.document.textEditorModel)) return;
        if (
          this.layoutReady &&
          !this.project?.active &&
          Array.from(this.panels.values()).some((p) => p.clientWidth)
        )
          void this.requestConnection().catch(() => {});
      }
    });
    for (const view of names) {
      const host = element('sx-host sx-' + view);
      host.dataset.notice = '请先打开 .snapx 源码';
      this.panels.set(view, host);
      this.parking.append(host);
      if (view === 'stage') host.append(element('sx-slot', 'stage-view'), element('sx-slot', 'roles-view'));
      else {
        const tools = element('sx-viewbar');
        tools.setAttribute('role', 'group');
        tools.setAttribute('aria-label', 'Scratch 视图操作');
        for (const [cmd, title, icon] of [
          ['blocks', '积木', 'extensions'],
          ['costumes', '造型', 'paintcan'],
          ['sounds', '声音', 'unmute'],
          ['stage', '舞台', 'device-camera-video'],
        ]) {
          // The current view already has a draggable Theia tab.
          if (cmd === view) continue;
          const b = document.createElement('button');
          b.className = 'codicon codicon-' + icon;
          b.title = '打开' + title;
          b.setAttribute('aria-label', b.title);
          b.onclick = () => void c.get(CommandRegistry).executeCommand('snapx.' + cmd);
          tools.append(b);
        }
        if (view === 'blocks') {
          const library = document.createElement('button');
          library.className = 'codicon codicon-layout-sidebar-left';
          library.title = '显示或隐藏积木库';
          library.setAttribute('aria-label', library.title);
          tools.prepend(library, this.activeName, this.state);
          const beside = document.createElement('button');
          beside.className = 'codicon codicon-split-horizontal';
          beside.title = '并排查看源码和积木';
          beside.setAttribute('aria-label', beside.title);
          beside.onclick = () => void c.get(CommandRegistry).executeCommand('snapx.beside');
          tools.append(beside);
        }
        if (view === 'sounds' || view === 'costumes') {
          const exportMedia = document.createElement('button');
          exportMedia.className = 'codicon codicon-export';
          exportMedia.textContent = '导出 SB3';
          exportMedia.title = '导出当前作品为 SB3';
          exportMedia.style.marginLeft = 'auto';
          exportMedia.onclick = () => void c.get(CommandRegistry).executeCommand('snapx.export');
          tools.append(exportMedia);
        }
        host.append(tools, element('sx-slot', 'view-' + views[view][2]));
      }
    }
    this.library = new BlockLibrary(c.get(ApplicationShell), this.content('blocks'));
    // Scratch may change its selected editor tab itself (for example, adding a
    // sprite returns Scratch to Code). Keep Theia's tab in step with that state.
    this.tabObserver = new MutationObserver(() => this.syncScratchTab());
    this.tabObserver.observe(this.root, {
      subtree: true,
      attributes: true,
      attributeFilter: ['aria-selected', 'class'],
    });
  }
  content(view: View) {
    return this.panels.get(view)!;
  }
  park(view: View, node: HTMLElement) {
    const el = this.content(view);
    if (node.contains(el)) this.parking.append(el);
  }
  resize(view: View) {
    const panel = this.content(view);
    if (view === 'sounds' && panel.clientHeight) {
      this.observeSoundEmpty();
      this.fitSoundLayout(true, panel.clientWidth);
    }
    if (!panel.clientWidth || !panel.clientHeight) return;
    if (view === 'stage') {
      // TurboWarp can restore a project-specific stage size after the panel mounts.
      // Fit the stage separately so a 640px project doesn't clip its own controls
      // or shrink unrelated sprite properties. Keep enough room for the header.
      const width = Math.max(480, Number(runtime.vm?.runtime.stageWidth) || 480);
      const height = Math.max(1, Number(runtime.vm?.runtime.stageHeight) || 360);
      const space = Math.max(1, panel.clientWidth - 22);
      const scale = Math.max(0.27, Math.min(1, space / 484, (panel.clientHeight - 24) / 630));
      const fit = Math.min(
        1,
        space / (width + 4),
        Math.max(1, panel.clientHeight - 24 - 208 * scale) / (height + 62),
      );
      panel.style.setProperty('--sx-zoom', String(scale));
      panel.style.setProperty('--sx-stage-zoom', String(fit));
      panel.style.setProperty('--sx-stage-width', width + 'px');
      panel.style.setProperty('--sx-height', Math.ceil((height + 62) * fit) + 'px');
      return;
    }
    if (view === 'costumes') {
      const slot = panel.querySelector<HTMLElement>('#view-2');
      const slotHeight = slot?.clientHeight || panel.clientHeight - 32;
      const fit = Math.min(1, (panel.clientWidth - 4) / 730, (slotHeight - 4) / 356);
      panel.style.setProperty('--sx-paint-fit', String(Math.max(0.55, fit)));
    }
    const tab = views[view][2];
    if (runtime.snapxTab !== tab) runtime.snapxSelect?.(tab);
    cancelAnimationFrame(this.frame);
    this.frame = requestAnimationFrame(() => {
      if (view === 'blocks') {
        const b = runtime.ScratchBlocks,
          w = b?.getMainWorkspace?.();
        if (w && w.getParentSvg?.()?.isConnected) {
          this.library.bind(w, b.WidgetDiv);
          b.svgResize(w);
          this.library.reMeasure();
          const target = runtime.vm?.editingTarget;
          if (!centeredWorkspaces.has(w) || (target && !centeredTargets.has(target))) {
            const background = panel.querySelector('.blocklyMainBackground')?.getBoundingClientRect();
            const hasBlocks = !!this.pickInitialBlock(w);
            if (background && background.width > 48 && hasBlocks) {
              centeredWorkspaces.add(w);
              if (target) centeredTargets.add(target);
              this.focusInitialStack(panel, w);
              this.fitInitialStack(panel, w);
            }
          }
        }
      }
      window.dispatchEvent(new Event('resize'));
    });
  }
  private pickInitialBlock(workspace: any) {
    const tops: any[] = typeof workspace?.getTopBlocks === 'function' ? workspace.getTopBlocks(false) : [];
    const candidates: { block: any; x: number; y: number; dist: number; inCluster: boolean }[] = [];
    for (const block of tops) {
      if (!block || block.isShadow?.() || block.isInsertionMarker?.()) continue;
      const svg = block.getSvgRoot?.();
      if (!svg) continue;
      const xy = block.getRelativeToSurfaceXY?.();
      if (!xy || !Number.isFinite(xy.x) || !Number.isFinite(xy.y)) continue;
      candidates.push({ block, x: xy.x, y: xy.y, dist: Math.hypot(xy.x, xy.y), inCluster: false });
    }
    if (!candidates.length) return undefined;
    // Ignore far-away outliers when estimating the main cluster.
    const finite = candidates.filter((c) => Math.abs(c.x) < 1e5 && Math.abs(c.y) < 1e5);
    const pool = finite.length ? finite : candidates;
    if (pool.length >= 4) {
      const xs = pool.map((c) => c.x).sort((a, b) => a - b);
      const ys = pool.map((c) => c.y).sort((a, b) => a - b);
      const med = (arr: number[]) => arr[Math.floor(arr.length / 2)];
      const mx = med(xs), my = med(ys);
      const mad = (arr: number[], m: number) => med(arr.map((v) => Math.abs(v - m)).sort((a, b) => a - b));
      const rx = Math.max(2000, mad(xs, mx) * 4);
      const ry = Math.max(2000, mad(ys, my) * 4);
      for (const c of pool) {
        const nearOrigin = c.dist <= 2000;
        c.inCluster = nearOrigin || (Math.abs(c.x - mx) <= rx && Math.abs(c.y - my) <= ry);
      }
    } else {
      for (const c of pool) c.inCluster = true;
    }
    const clustered = pool.filter((c) => c.inCluster);
    const pickFrom = clustered.length ? clustered : pool;
    // Prefer a top-level block closest to the origin inside the main cluster,
    // keeping its top-left corner comfortably inside the initial viewport.
    pickFrom.sort((a, b) => a.dist - b.dist || a.y - b.y || a.x - b.x);
    return pickFrom[0].block;
  }
  private focusInitialStack(panel: HTMLElement, workspace: any) {
    const bg = panel.querySelector('.blocklyMainBackground')?.getBoundingClientRect();
    if (!bg || bg.width < 48 || bg.height < 48) return false;
    const block = this.pickInitialBlock(workspace);
    const scale = Number(workspace.scale) || 1;
    const metrics = workspace.getMetrics?.();
    if (!block || !metrics) {
      workspace.scrollCenter?.();
      return false;
    }
    const marginX = 24;
    const marginY = 24;
    const xy = block.getRelativeToSurfaceXY?.();
    const targetX = xy && Number.isFinite(xy.x) ? xy.x * scale : NaN;
    const targetY = xy && Number.isFinite(xy.y) ? xy.y * scale : NaN;
    if (!Number.isFinite(targetX) || !Number.isFinite(targetY)) return false;
    // Position using Blockly's metric coordinates first, then verify via the real SVG box.
    if (workspace.scrollbar && Number.isFinite(metrics.contentLeft) && Number.isFinite(metrics.contentTop)) {
      const desiredX = targetX - metrics.contentLeft - marginX;
      const desiredY = targetY - metrics.contentTop - marginY;
      workspace.scrollbar.set(desiredX, desiredY);
    } else if (typeof workspace.translate === 'function') {
      const tx = marginX - targetX;
      const ty = marginY - targetY;
      workspace.scrollX = tx;
      workspace.scrollY = ty;
      workspace.translate(tx + (metrics.absoluteLeft || 0), ty + (metrics.absoluteTop || 0));
    }
    // Refine against the rendered bounding rect in case metrics lag behind a dock resize
    // or Scratch's content padding clamped scrollbar.set().
    const rect = block.getSvgRoot?.()?.getBoundingClientRect?.();
    if (rect && rect.width > 0 && rect.height > 0) {
      const leftBound = bg.left + marginX;
      const topBound = bg.top + marginY;
      const rightBound = bg.right - marginX;
      const bottomBound = bg.bottom - marginY;
      const outOfView =
        rect.left < leftBound || rect.top < topBound || rect.left > rightBound || rect.top > bottomBound;
      if (outOfView) {
        const dx = rect.left - leftBound;
        const dy = rect.top - topBound;
        const nextX = (Number(workspace.scrollX) || 0) - dx;
        const nextY = (Number(workspace.scrollY) || 0) - dy;
        if (Number.isFinite(nextX) && Number.isFinite(nextY) && typeof workspace.translate === 'function') {
          workspace.scrollX = nextX;
          workspace.scrollY = nextY;
          workspace.translate(nextX + (metrics.absoluteLeft || 0), nextY + (metrics.absoluteTop || 0));
          // Keep Blockly's scrollbar handles aligned if metrics have valid extents.
          if (workspace.scrollbar && metrics.contentWidth > 0 && metrics.contentHeight > 0) {
            const clampedX = Math.max(0, Math.min(metrics.contentWidth, -nextX - metrics.contentLeft));
            const clampedY = Math.max(0, Math.min(metrics.contentHeight, -nextY - metrics.contentTop));
            workspace.scrollbar.hScroll?.setHandlePosition?.(clampedX * workspace.scrollbar.hScroll.ratio_);
            workspace.scrollbar.vScroll?.setHandlePosition?.(clampedY * workspace.scrollbar.vScroll.ratio_);
          }
        }
      }
    }
    return true;
  }
  // The dock shrinks twice as the reference sidebar and stage attach. A fixed
  // delay races both the dock transition and Scratch's initial XML refresh.
  private fitInitialStack(panel: HTMLElement, workspace: any) {
    const cancel = new AbortController();
    const target = runtime.vm?.editingTarget;
    let frame = 0;
    const stop = () => {
      cancel.abort();
      observer.disconnect();
      cancelAnimationFrame(frame);
    };
    const fit = () => {
      if (!panel.isConnected || runtime.vm?.editingTarget !== target ||
          runtime.ScratchBlocks?.getMainWorkspace?.() !== workspace) return stop();
      this.focusInitialStack(panel, workspace);
    };
    const observer = new ResizeObserver(() => {
      cancelAnimationFrame(frame);
      frame = requestAnimationFrame(fit);
    });
    for (const event of ['pointerdown', 'wheel', 'keydown'])
      panel.addEventListener(event, stop, { capture: true, signal: cancel.signal });
    observer.observe(panel);
    // Scratch can replace the whole stack after sizing, without resizing the panel.
    const canvas = panel.querySelector('.blocklyBlockCanvas');
    if (canvas) observer.observe(canvas);
    fit();
    window.setTimeout(stop, 2500);
  }
  private syncScratchTab() {
    if (this.syncingScratchTab) return;
    const tab = this.root.querySelector<HTMLElement>("[role='tab'][aria-selected='true']");
    if (!tab) return;
    const tabs = Array.from(this.root.querySelectorAll<HTMLElement>("[role='tab']"));
    const index = tabs.indexOf(tab);
    const view: View | undefined = index === 0 ? 'blocks' : index === 2 ? 'costumes' : index === 3 ? 'sounds' : undefined;
    if (!view) return;
    const shell = this.c.get(ApplicationShell);
    if (!(shell.activeWidget instanceof ScratchView)) return;
    const widget = shell.getWidgetById(key(view));
    if (!widget || widget === shell.activeWidget) return;
    this.syncingScratchTab = true;
    void shell.activateWidget(widget.id).finally(() => {
      this.syncingScratchTab = false;
      (widget as ScratchView).refresh();
    });
  }
  private async load() {
    const script = document.createElement('script');
    script.src = '/js/studio-scratch.js';
    await new Promise<void>((ok, fail) => {
      script.onload = () => ok();
      script.onerror = () => fail(Error('无法加载积木组件'));
      document.head.append(script);
    });
    installFieldMeasure(runtime.ScratchBlocks);
    runtime.sxComponents.reportError = (message: string) => { void this.c.get(MessageService).error(message); };
    runtime.sxComponents.mount(this.root);
    await wait(
      () => !!runtime.vm?.runtime.getTargetForStage() && !!runtime.vm.editingTarget && !!runtime.vm.renderer,
    );
    installFieldMeasure(runtime.ScratchBlocks);
    const vm = runtime.vm;
    bindStageGeometry(vm.renderer);
    vm.on('targetsUpdate', () => {
      this.syncSoundEmpty();
      if (runtime.sxScratchActiveView === 'blocks') {
        const target = vm.editingTarget;
        if (target && !centeredTargets.has(target)) this.resize('blocks');
      }
    });
    vm.stopAll();
    this.blank = await (await vm.saveProjectSb3()).arrayBuffer();
  }
  private editor(preferred?: string) {
    const manager = this.c.get(EditorManager);
    const all = manager.all.filter(
      (w) =>
        w.editor instanceof MonacoEditor &&
        !w.editor.document.textEditorModel.isDisposed() &&
        w.editor.document.textEditorModel.getLanguageId() === 'snapx',
    );
    const byUri = all.find(
      (w) => (w.editor as MonacoEditor).document.textEditorModel.uri.toString() === preferred,
    );
    const visible = all.filter((w) => w.isVisible);
    // A split editor can receive DOM focus before EditorManager publishes its current editor.
    const focused = visible.find((w) => w.node.contains(document.activeElement));
    const selected = visible.find((w) => w === manager.currentEditor);
    const model = this.project?.active ? this.project.model : undefined;
    const bound = all.find((w) => (w.editor as MonacoEditor).document.textEditorModel === model);
    const single =
      visible.length === 1 && !document.activeElement?.closest('.sx-scratch') ? visible[0] : undefined;
    const pick =
      byUri || focused || selected || single || visible.find((w) => w.editor === this.last) ||
      bound || all.find((w) => w.editor === this.last) || all[0];
    return pick?.editor as MonacoEditor | undefined;
  }
  private notice(text = '') {
    this.library.setBlocked(!!text);
    for (const host of this.panels.values()) {
      if (text) host.dataset.notice = text;
      else delete host.dataset.notice;
      host.querySelectorAll<HTMLElement>('.sx-slot').forEach((el) => (el.inert = !!text));
    }
  }
  private requestConnection(preferred?: string) {
    const model = this.editor(preferred)?.document.textEditorModel;
    const task = this.transition.then(() => this.connect(model));
    this.transition = task.catch((e) => {
      void this.c.get(MessageService).error(e.message);
    });
    return task;
  }
  private async connect(model?: editor.ITextModel) {
    if (this.opening) await this.opening;
    if (this.failure) throw this.failure;
    if (this.split) {
      if (model && !model.isDisposed()) this.split.select(model);
      return;
    }
    if (!model || model.isDisposed()) {
      if (!this.project?.active) this.notice('请先打开 .snapx 源码');
      return;
    }
    if (this.project?.model === model && this.project.active) return;
    this.ready ??= this.load().catch((e) => {
      this.notice(e.message);
      this.ready = undefined;
      throw e;
    });
    await this.ready;
    if (model.isDisposed()) return;
    const vm = runtime.vm,
      previous = this.project;
    const id = model.uri.toString(),
      sameFile = previous?.model.uri.toString() === id;
    if (previous?.active) await previous.flush();
    this.notice('正在载入作品…');
    vm.stopAll();
    try {
      if (previous) {
        if (!sameFile && previous.hasValidSource)
          this.sessions.set(previous.model.uri.toString(), {
            source: previous.lastSource,
            bytes: await (await vm.saveProjectSb3()).arrayBuffer(),
          });
        previous.dispose();
        this.project = undefined;
      }
      const saved = this.sessions.get(id);
      const example =
        new URLSearchParams(location.search).has('sample') &&
        model.uri.path === decodeURI(location.hash.slice(1)) + '/起跳.snapx';
      if (!sameFile) {
        let bytes = saved?.bytes || this.blank!;
        if (!saved && example) {
          const response = await fetch('/seed.sb3');
          if (!response.ok) throw Error('示例资源缺失');
          bytes = await response.arrayBuffer();
        }
        await vm.loadProject(bytes.slice(0));
      }
      if (model.isDisposed()) {
        this.notice('请重新打开 .snapx 源码');
        return;
      }
      const role = vm.runtime.targets.find((t) => t.isOriginal && !t.isStage);
      if (role) vm.setEditingTarget(role.id);
      vm.emitTargetsUpdate();
      vm.emitWorkspaceUpdate();
      this.library.reMeasure();
      this.syncSoundEmpty();
      this.activeName.textContent = model.uri.path.split('/').pop() || '';
      this.activeName.title = model.uri.path;
      const project = new ScratchProject(vm, model, runtime.sxComponents.sync, (text) => {
        this.state.textContent = text;
        const issue = project.active ? project.conflict : undefined;
        this.state.title = issue ? '对照源码和积木，选择要保留的修改' : text;
        this.state.disabled = !issue;
        const bar = this.c.get<StatusBar>(StatusBar);
        const line = Math.min(model.getLineCount(), issue?.line || 1) - 1;
        this.c.get(ProblemManager).setMarkers(
          new URI(model.uri.toString()),
          'snapx-sync',
          issue
            ? [
                {
                  source: 'SnapX',
                  severity: 2,
                  message: '源码和积木在这里有不同改动。点击底部「查看差异」选择要保留的内容。',
                  range: {
                    start: { line, character: 0 },
                    end: { line, character: model.getLineMaxColumn(line + 1) - 1 },
                  },
                },
              ]
            : [],
        );
        if (!project.active) void bar.removeElement('snapx.sync');
        else
          void bar.setElement('snapx.sync', {
            alignment: StatusBarAlignment.LEFT,
            priority: 19,
            text: (issue ? '$(warning) ' : text === '已同步' ? '$(check) ' : '$(sync) ') + text,
            tooltip: this.activeName.textContent + ' · ' + this.state.title,
            command: issue ? 'snapx.reviewSync' : undefined,
          });
        this.state.classList.toggle('sx-synced', text === '已同步');
        if (this.project === project)
          this.notice(
            !project.active ? '请打开 .snapx 源码后重新选择积木视图' : project.hasValidSource ? '' : text,
          );
      });
      this.project = project;
      localStorage.setItem(this.historyKey, id);
      this.sessions.delete(id);
      try {
        await project.start(sameFile ? previous?.lastSource : saved?.source);
      } catch {
        /* Draft remains editable. */
      }
      for (const name of names) this.resize(name);
    } catch (e) {
      this.notice('无法载入作品：' + e.message);
      throw e;
    }
  }
  async show(view: View, beside = false, focus = true) {
    const shell = this.c.get(ApplicationShell),
      widgets = this.c.get(WidgetManager);
    const source = this.editor()?.document.textEditorModel;
    const w = await widgets.getOrCreateWidget<ScratchView>(key(view));
    if (view === 'stage') {
      if (!shell.getAreaFor(w)) await shell.addWidget(w, { area: 'right', rank: 50 });
      shell.expandPanel('right');
      await shell.revealWidget(w.id);
      if (!localStorage.sxStageSize) {
        shell.resize(Math.min(442, Math.round(innerWidth * 0.34)), 'right');
        localStorage.sxStageSize = '1';
      }
    } else {
      const ref = source ? this.sourceWidget(source) : undefined;
      if (beside) {
        if (!ref) throw Error('请先打开 .snapx 源码');
        await shell.activateWidget(ref.id);
        if (shell.getAreaFor(w)) await shell.revealWidget(w.id);
        // Reuse an existing split. Re-adding a visible view would create a third group.
        if (!ref.isVisible || !w.isVisible)
          await shell.addWidget(w, { area: 'main', mode: 'split-right', ref });
      } else {
        // Scratch renders one active tab. Reuse its group even when Monaco
        // is beside it; two visible Scratch widgets would fight over the tab.
        const other = (['blocks', 'costumes', 'sounds'] as const)
          .map(v => shell.getWidgetById(key(v)))
          .find(candidate => candidate && candidate !== w && candidate.isVisible);
        if (other || !shell.getAreaFor(w))
          await shell.addWidget(w, { area: 'main', mode: 'tab-after', ref: other || ref });
      }
      if (focus) await shell.activateWidget(w.id);
      else await shell.revealWidget(w.id);
      if (view === 'blocks') {
        if (beside && ref) await shell.revealWidget(ref.id);
        await this.show('stage', false, false);
        this.library.select(true, true);
      }
    }
    if (focus) await this.requestConnection(source?.uri.toString());
    w.refresh();
  }
  private async openDirectory() {
    const root = (await this.c.get(WorkspaceService).roots)[0]?.resource;
    if (!root || !runtime.sxDirectory) return;
    const data = await runtime.sxDirectory('open');
    if (!data) return;
    this.notice('正在载入分体工程…');
    this.ready ??= this.load();
    await this.ready;
    const project = new SplitProject(
      runtime.vm,
      runtime.sxComponents.sync,
      this.c,
      root,
      (text, u) => {
        this.activeName.textContent = (project.untitled ? '未命名作品 ● · ' : '') + (u.path.split('/').pop() || u.path);
        this.activeName.title = u.path;
        this.state.textContent = text;
        this.state.title = text;
        this.state.disabled = !project.conflict;
        this.state.classList.toggle('sx-synced', text === '已同步');
        localStorage.setItem(this.historyKey, u.uri.toString());
        void this.c.get<StatusBar>(StatusBar).setElement('snapx.sync', {
          alignment: StatusBarAlignment.LEFT,
          priority: 19,
          text:
            (project.conflict ? '$(warning) ' : project.dirty ? '$(circle-filled) ' : '$(check) ') +
            (project.untitled ? '未命名作品 · 未保存（私有暂存） · ' + text : text === '已同步' ? (project.dirty ? '分体工程 · 未保存' : '分体工程') : text),
          tooltip: u.path + ' · ' + text,
          command: project.conflict ? 'snapx.reviewSync' : 'snapx.fullSource',
        });
      },
      (message) => {
        void this.c.get(MessageService).warn(message);
      },
    );
    this.project = project;
    await project.start(data, this.blank!, localStorage.getItem(this.historyKey) || undefined);
    this.notice();
    this.resize('stage');
    runtime.snapxProject = project.tools;
    runtime.sxDiagnostic = (model) => project.diagnostic(model);
    if (data.recovered) void this.c.get(MessageService).info('已恢复上次未保存的工程和草稿，请核对后保存。');
  }
  async restore() {
    this.opening = this.openDirectory();
    try {
      await this.opening;
    } catch (e) {
      this.failure = e;
      this.notice(e.message);
      throw e;
    } finally {
      this.opening = undefined;
    }
    if (this.split) {
      const fresh = !localStorage.getItem('snapx.layout:' + location.hash);
      await this.show('stage', false, false);
      if (fresh) {
        const shell = this.c.get(ApplicationShell);
        shell.expandPanel('left');
        shell.resize(230, 'left');
        shell.resize(Math.min(442, Math.round(innerWidth * 0.34)), 'right');
        localStorage.setItem('snapx.layout:' + location.hash, '1');
      }
    }
    const manager = this.c.get(WidgetManager);
    const active: View[] = [];
    for (const v of names) if ((await manager.getWidget(key(v)))?.isVisible) active.push(v);
    this.layoutReady = true;
    if (active.length) {
      await this.requestConnection(localStorage.getItem(this.historyKey) || undefined);
      for (const v of active) this.resize(v);
      const current = this.c.get(ApplicationShell).activeWidget;
      if (active.includes('blocks') && !this.c.get(EditorManager).all.some((w) => w === current))
        this.library.select(true);
    }
  }
  visible() {
    if (this.layoutReady && !this.ready) void this.requestConnection().catch(() => {});
  }
  stageFullscreen() {
    return !!this.content('stage').querySelector('[class*="stage-wrapper_full-screen_"]');
  }
  keepStageFocus() {
    void this.c.get(WidgetManager).getWidget<ScratchView>(key('stage')).then((widget) => {
      if (widget?.isVisible) widget.node.focus({ preventScroll: true });
    });
  }
  private sourceWidget(model: editor.ITextModel) {
    const editors = this.c.get(EditorManager);
    const matches = editors.all.filter(
      (w) => w.editor instanceof MonacoEditor && w.editor.document.textEditorModel === model,
    );
    return matches.find((w) => w === editors.currentEditor) || matches.find((w) => w.isVisible) || matches[0];
  }
  reviewChanges() {
    const project = this.project,
      issue = project?.conflict;
    if (!project || !issue || document.querySelector('.sx-review')) return;
    const dialog = document.createElement('dialog');
    dialog.className = 'sx-review';
    dialog.setAttribute('aria-labelledby', 'sx-review-title');
    const title = document.createElement('h3');
    title.id = 'sx-review-title';
    title.textContent =
      (this.split?.conflictPath || this.activeName.textContent) + ' · 第 ' + issue.line + ' 行起的差异';
    const hint = document.createElement('p');
    hint.textContent = '选择要保留的内容。取消会让两边保持原样，暂停同步。';
    const choices = element('sx-choices');
    dialog.append(title, hint, choices);
    for (const side of ['source', 'blocks'] as const) {
      const cell = element('sx-choice');
      const name = side === 'source' ? '源码' : '积木';
      const label = document.createElement('strong');
      label.textContent = name;
      const snippet = document.createElement('pre');
      snippet.textContent = (side === 'source' ? issue.left : issue.right) || '（此处为空）';
      const pick = document.createElement('button');
      pick.className = 'theia-button';
      pick.dataset.side = side;
      pick.textContent = '采用这段' + name;
      pick.onclick = () => {
        dialog.close();
        void project.choose(issue, side).catch((e) => this.c.get(MessageService).warn(e.message));
      };
      cell.append(label, snippet, pick);
      choices.append(cell);
    }
    const cancel = document.createElement('button');
    cancel.textContent = '取消';
    cancel.className = 'sx-cancel';
    cancel.autofocus = true;
    cancel.onclick = () => dialog.close();
    dialog.append(cancel);
    dialog.onclose = () => dialog.remove();
    (document.querySelector('#theia-app-shell') || document.body).append(dialog);
    dialog.showModal();
    cancel.focus();
  }
  async beforeSave(review = true) {
    if (this.opening) await this.opening;
    await this.transition.catch(() => {});
    // Invalid drafts still belong to the text editor and may be saved.
    if (this.project?.active) {
      if (this.split) await this.split.flush();
      else await this.project.flush().catch(() => {});
      if (review && this.project?.conflict) {
        this.reviewChanges();
        return false;
      }
    }
    return true;
  }
  async switchProject(mode: string, directSource?: string) {
    if (!(await this.beforeSave(false))) return false;
    const shell = this.c.get(ApplicationShell);
    if (mode === 'previous' && (!this.split || this.split.dirty || shell.canSaveAll()))
      throw Error('请先保存当前分体工程，再恢复上一次保存的版本');
    let source;
    if (mode === 'convert') {
      await this.runnable();
      if (this.split) throw Error('当前已是分体工程，请用 SXPROJ 备份');
      const p = this.project!;
      source = {
        title: p.model.uri.path
          .split('/')
          .pop()
          ?.replace(/\.snapx$/, ''),
        text: p.model.getValue(),
        synced: p.lastSource,
        sb3: await archive(runtime.vm),
      };
    }
    await runtime.sxStudio.store();
    return runtime.sxDirectory('switch', { mode, source: source ?? directSource });
  }
  async pack() {
    if (!this.split) throw Error('请先打开分体工程');
    return this.split.save('pack');
  }
  full() {
    if (!this.split) throw Error('请先打开分体工程');
    const dialog = document.createElement('dialog');
    dialog.className = 'sx-review';
    const title = document.createElement('h3');
    title.textContent = '完整源码 · 只读';
    const body = document.createElement('pre');
    body.textContent = this.split.source;
    body.style.cssText =
      'overflow:auto;max-height:65vh;user-select:text;font-family:var(--theia-code-font-family,monospace)';
    const close = document.createElement('button');
    close.className = 'theia-button';
    close.textContent = '关闭';
    close.onclick = () => dialog.close();
    dialog.append(title, body, close);
    dialog.onclose = () => dialog.remove();
    (document.querySelector('#theia-app-shell') || document.body).append(dialog);
    dialog.showModal();
  }
  async saveFromScratch() {
    if (!this.project?.active) return false;
    const source = this.sourceWidget(this.project.model);
    if (!source || !(source.editor instanceof MonacoEditor)) return false;
    const shell = this.c.get(ApplicationShell);
    // A click on a Scratch canvas or a native menu can leave the shell without an active widget.
    // Respect a focused text editor, including other files in the same group.
    const inScratch =
      document.activeElement?.closest('.sx-scratch') ||
      shell.activeWidget instanceof ScratchView ||
      shell.currentWidget instanceof ScratchView;
    const visibleEditors = this.c.get(EditorManager).all.filter((w) => w.isVisible);
    const blocksOnly =
      !visibleEditors.length &&
      Array.from(this.panels.entries()).some(([name, p]) => name !== 'stage' && p.clientWidth > 0);
    if (!inScratch && !blocksOnly) return false;
    await source.editor.document.save();
    return true;
  }
  private async runnable() {
    await this.show('stage');
    if (!this.project?.active) throw Error('请先打开 .snapx 源码');
    await this.project.flush();
  }
  async run() {
    await this.runnable();
    runtime.vm.greenFlag();
  }
  async export() {
    await this.runnable();
    if (this.split) {
      await this.split.save('export');
      return;
    }
    const file = await runtime.vm.saveProjectSb3();
    const a = document.createElement('a');
    a.href = URL.createObjectURL(file);
    a.download = (this.activeName.textContent || '作品').replace(/\.snapx$/, '') + '.sb3';
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 30000);
  }
}
export function registerScratch(bind: interfaces.Bind) {
  bind(ScratchStudio)
    .toDynamicValue(({ container }) => new ScratchStudio(container))
    .inSingletonScope();
  for (const view of names)
    bind(WidgetFactory).toDynamicValue(({ container: c }) => ({
      id: key(view),
      createWidget: () => new ScratchView(view, c.get(ScratchStudio)),
    }));
  bind(FrontendApplicationContribution).toDynamicValue(({ container: c }) => ({
    onDidInitializeLayout: () => {
      requestAnimationFrame(() =>
        c
          .get(ScratchStudio)
          .restore()
          .catch((e) => c.get(MessageService).error(e.message)),
      );
    },
  }));
  bind(CommandContribution).toDynamicValue(({ container: c }) => ({
    registerCommands(commands: CommandRegistry) {
      const add = (id: string, label: string, run: (host: ScratchStudio) => unknown) =>
        commands.registerCommand(
          { id: 'snapx.' + id, label: 'Scratch: ' + label },
          {
            execute: async () => {
              try {
                return await run(c.get(ScratchStudio));
              } catch (e) {
                void c.get(MessageService).error(e.message);
                throw e;
              }
            },
          },
        );
      for (const v of names) add(v, views[v][0], (s) => s.show(v));
      add('reviewSync', '查看同步差异', (s) => s.reviewChanges());
      add('beside', '并排查看源码和积木', (s) => s.show('blocks', true));
      add('green', '运行', (s) => s.run());
      add('stop', '停止', () => runtime.vm?.stopAll());
      add('export', '导出 SB3', (s) => s.export());
      add('newProject', '新建作品', (s) => s.switchProject('new'));
      add('closeProject', '关闭作品', (s) => s.switchProject('close'));
      add('openProject', '打开分体工程', (s) => s.switchProject('folder'));
      add('importProject', '导入 SB3 / SXPROJ / 源码副本', (s) => s.switchProject('import'));
      add('convertProject', '另存为分体工程', (s) => s.switchProject('convert'));
      add('previousProject', '从上次保存恢复副本', (s) => s.switchProject('previous'));
      add('packProject', '保存完整 SXPROJ 备份', (s) => s.pack());
      add('fullSource', '查看完整源码', (s) => s.full());
    },
  }));
}

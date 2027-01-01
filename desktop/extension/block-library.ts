import { ApplicationShell } from '@theia/core/lib/browser/shell/application-shell';
import type { Reference } from './reference';

// Scratch owns the flyout, its listeners and the prototype blocks. Move those nodes once,
// not a clone or a second Blockly workspace. Closing the view parks the same workspace.
export class BlockLibrary {
  private readonly body = document.createElement('div');
  private readonly toggle: HTMLButtonElement;
  private reference?: Reference;
  private graphical = false;
  private workspace?: any;
  private textWidth = 0;
  private paletteWidth = 312;
  private generation = 0;
  private inputObserver?: MutationObserver;
  private readonly size = new ResizeObserver(() => this.layout());

  constructor(
    private shell: ApplicationShell,
    private blocks: HTMLElement,
  ) {
    this.body.className = 'sx-library injectionDiv';
    this.body.setAttribute('aria-label', '可拖动的积木');
    this.toggle = blocks.querySelector<HTMLButtonElement>('.codicon-layout-sidebar-left')!;
    this.toggle.onclick = () => {
      if (this.graphical && this.reference?.isVisible) void this.shell.collapsePanel('left');
      else this.select(true, true);
    };
    // Clicking SVG does not always focus its Theia widget. Keep the library steady when
    // focus moves into the palette itself, the stage, a menu or the bottom panel.
    blocks.addEventListener(
      'pointerdown',
      (e) => {
        if (!this.toggle.contains(e.target as Node)) this.select(true);
      },
      true,
    );
    shell.onDidChangeActiveWidget(({ newValue: w }) => {
      if (w && shell.getAreaFor(w) === 'main') this.select(w.id === 'snapx.blocks');
    });
    // The focused editor can also change inside a split without an active-widget event
    // (notably while a native menu is open or the window is inactive).
    const follow = (e: Event) => {
      const main = (e.target as Element).closest?.('#theia-main-content-panel > .lm-DockPanel-widget');
      if (main && main.id !== 'snapx.blocks') this.select(false);
    };
    shell.node.addEventListener('focusin', follow, true);
    shell.node.addEventListener('pointerdown', follow, true);
    // The original drag layer lives in the central widget. Anchor it to the
    // same viewport origin so it remains visible while crossing an editor split.
    const anchor = () => {
      const svg = this.workspace?.getParentSvg();
      const layer = svg?.parentElement?.querySelector('.blocklyBlockDragSurface');
      if (!layer) return;
      const { left, top } = svg.getBoundingClientRect();
      layer.style.left = left + 'px';
      layer.style.top = top + 'px';
    };
    this.body.addEventListener('pointerdown', anchor, true);
    this.blocks.addEventListener('pointerdown', anchor, true);
    this.size.observe(this.body);
  }

  register(reference: Reference) {
    this.reference = reference;
    if (this.graphical) this.select(true, true);
  }

  mount(reference: Reference, slot: HTMLElement) {
    slot.append(this.body);
    reference.node.classList.toggle('sx-graphical', this.graphical);
    this.layout();
  }

  select(graphical: boolean, force = false) {
    const changed = graphical !== this.graphical;
    if (!changed && !force) return;
    this.graphical = graphical;
    const ref = this.reference;
    const generation = ++this.generation;
    if (!ref || ref.isDisposed) return;
    const width = ref.node.clientWidth;
    // Shell.resize includes the activity strip and divider. Read the actual inset
    // instead of assuming the default strip size (it can be hidden or moved).
    const outerWidth = (content: number) =>
      Math.ceil(
        content + ref.node.getBoundingClientRect().left - this.shell.node.getBoundingClientRect().left + 1,
      );
    if (changed && width) {
      if (graphical) {
        if (!this.textWidth || width < 310) this.textWidth = width;
      } else this.paletteWidth = width;
    }
    ref.node.classList.toggle('sx-graphical', graphical);
    if (graphical) {
      void this.shell.revealWidget(ref.id).then(() => {
        if (generation !== this.generation || !ref.isVisible) return;
        const current = ref.node.clientWidth;
        if (!this.textWidth && current) this.textWidth = current;
        if (current < 310) this.shell.resize(outerWidth(Math.max(312, this.paletteWidth)), 'left');
        this.layout();
      });
    } else if (ref.isVisible && this.textWidth && !this.blocks.clientWidth) {
      this.shell.resize(outerWidth(this.textWidth), 'left');
    }
    this.layout();
  }

  reMeasure() {
    if (!this.workspace) return;
    const flyout = this.workspace.getFlyout?.();
    if (this.measureFrame) cancelAnimationFrame(this.measureFrame);
    this.measureFrame = requestAnimationFrame(() => {
      this.measureFrame = 0;
      if (!this.workspace) return;
      const blocksCtor = (window as any).ScratchBlocks;
      if (blocksCtor?.Field?.cacheWidths_) blocksCtor.Field.cacheWidths_ = {};
      const workspaces = [flyout?.getWorkspace?.(), this.workspace];
      for (const ws of workspaces) {
        if (!ws?.getAllBlocks) continue;
        const all: any[] = ws.getAllBlocks();
        // Memoized real depth (no cap) so long scripts (>64 blocks) still render child shadows before parents.
        const depthCache = new Map<any, number>();
        const depthOf = (b: any): number => {
          if (depthCache.has(b)) return depthCache.get(b)!;
          const chain: any[] = [];
          const visiting = new Set<any>();
          let cur: any = b;
          let base = 0;
          while (cur) {
            if (depthCache.has(cur)) { base = depthCache.get(cur)!; break; }
            if (visiting.has(cur)) break;
            visiting.add(cur);
            chain.push(cur);
            cur = cur.getParent?.();
          }
          for (let i = chain.length - 1; i >= 0; i--) {
            base += 1;
            depthCache.set(chain[i], base);
          }
          return depthCache.get(b) ?? 0;
        };
        const ordered = all.slice().sort((a, b) => depthOf(b) - depthOf(a));
        for (const block of ordered) {
          for (const input of block.inputList || []) for (const field of input.fieldRow || []) {
            const label = field.textElement_;
            if (!label || !label.textContent?.trim()) continue;
            // field.render_() already invokes updateWidth() internally.
            if (typeof field.render_ === 'function') field.render_();
          }
          if (typeof block.render === 'function') block.render(false);
        }
      }
    });
  }

  private layout() {
    const visible = this.graphical && this.body.clientWidth > 0 && this.body.clientHeight > 0;
    this.toggle.setAttribute('aria-expanded', String(visible));
    if (!visible || !this.workspace) return;
    const flyout = this.workspace.getFlyout();
    if (!flyout) return;
    flyout.position();
    // Scratch measures the first flyout while Theia still hides its tab.
    // Invalidate only labels measured at zero, then let Blockly lay out
    // the whole row (including following sockets) at the visible font size.
    this.reMeasure();
  }
  private measureFrame = 0;

  setBlocked(blocked: boolean) {
    this.body.inert = blocked;
  }

  // Blockly mounts its HTML editor outside the SVG in one shared container.
  // Watch only that container: keyboard and quiet edits need not fire focusin.
  private bindInput(widgets: any) {
    this.inputObserver?.disconnect();
    const host: HTMLElement | undefined = widgets?.DIV;
    if (!host) return;
    this.inputObserver = new MutationObserver(() => {
      const input = host.querySelector<HTMLInputElement>('.blocklyHtmlInput');
      if (!input) return;
      const fieldBlock = widgets.owner_?.sourceBlock_;
      const owner = fieldBlock?.isShadow() ? fieldBlock.getParent() : fieldBlock;
      if (!owner) return;
      input.style.backgroundColor = owner.getColour();
      input.style.color = '#fff';
    });
    this.inputObserver.observe(host, { childList: true });
  }

  bind(workspace: any, widgets: any) {
    if (!workspace || this.workspace === workspace) return;
    const toolbox = workspace.getToolbox();
    const flyout = workspace.getFlyout();
    const svg = workspace.getParentSvg();
    const injection = svg.parentElement;
    const column = injection.querySelector('.blocklyToolboxDiv');
    const tray = injection.querySelector('.blocklyFlyout');
    const scroll = injection.querySelector('.blocklyFlyoutScrollbar');
    if (!toolbox || !flyout || !column || !tray || !scroll) return;
    this.workspace = workspace;
    this.bindInput(widgets);
    const add = document.createElement('button');
    add.className = 'sx-add-extension codicon codicon-extensions';
    add.title = '添加扩展';
    add.setAttribute('aria-label', add.title);
    add.onclick = () => this.blocks.querySelector<HTMLElement>('[class*="gui_extension-button_"]')?.click();
    this.body.replaceChildren(column, tray, scroll, add);
    // The upstream vertical toolbox reserves 310px inside the main SVG. After
    // docking, reserve zero. Only adapt this instance, never the Blockly prototypes.
    toolbox.width = 0;
    // A very narrow split can otherwise clamp the scroll offset to the first
    // block. Resizing the scrollbars on mouseup would move the entire script.
    const metrics = workspace.getMetrics.bind(workspace);
    workspace.getMetrics = () => {
      const m = metrics();
      if (!m) return m;
      const margin = 36;
      return {
        ...m,
        contentLeft: m.contentLeft - margin,
        contentTop: m.contentTop - margin,
        contentWidth: m.contentWidth + 2 * margin,
        contentHeight: m.contentHeight + 2 * margin,
      };
    };
    const palette = flyout.getWorkspace();
    const normalPosition = flyout.position.bind(flyout);
    const normalOrigin = palette.getOriginOffsetInPixels.bind(palette);
    palette.getInjectionDiv = () => this.body;
    palette.getOriginOffsetInPixels = () => {
      const src = palette.getCanvas().getScreenCTM();
      const dst = workspace.getCanvas().getScreenCTM();
      if (!src || !dst) return normalOrigin();
      // Both matrices include panel offsets, scrolling and zoom. Blockly still
      // applies its own block scale; only translate the two canvas origins here.
      const origin = workspace.getOriginOffsetInPixels();
      origin.x += src.e - dst.e;
      origin.y += src.f - dst.f;
      return origin;
    };
    flyout.position = () => {
      const height = this.body.clientHeight;
      if (!height || !flyout.isVisible()) return;
      const x = column.offsetWidth || 60;
      const width = this.body.clientWidth - x;
      if (width <= 0) return;
      flyout.DEFAULT_WIDTH = width;
      normalPosition();
      flyout.height_ = height;
      flyout.setBackgroundPath_(width, height);
      tray.setAttribute('height', String(height));
      tray.style.transform = 'translate(' + x + 'px,0px)';
      flyout.scrollbar_.setOrigin(x, 0);
      flyout.scrollbar_.resize();
    };
    workspace.resize();
    workspace.translate(workspace.scrollX, workspace.scrollY);
    this.layout();
  }
}

import { invalidSpriteName, invalidCostumeName, reservedSpriteName } from './sprite-name';
import { formatSpriteName } from './language/snapx-sprite-header';
import { runCopy } from './run-copy';
import { confirmEdit } from './agent-review';
import { WidgetManager } from '@theia/core/lib/browser/widget-manager';
import type { FileNavigatorWidget } from '@theia/navigator/lib/browser/navigator-widget';
import { editor, Range } from '@theia/monaco-editor-core';
import URI from '@theia/core/lib/common/uri';
import { MonacoTextModelService } from '@theia/monaco/lib/browser/monaco-text-model-service';
import { ApplicationShell } from '@theia/core/lib/browser/shell/application-shell';
import { EditorManager } from '@theia/editor/lib/browser/editor-manager';
import { MessageService } from '@theia/core/lib/common/message-service';
import { ProblemManager } from '@theia/markers/lib/browser/problem/problem-manager';
import { interfaces } from '@theia/core/shared/inversify';
import { DisposableCollection } from '@theia/core/lib/common/disposable';
import { SnapXAstBridge as Bridge } from './language/snapx-ast-bridge';
import { SnapXDiagnostics } from './language/snapx-diagnostics';
import { buildSymbolIndex, getContextualCompletions } from './language/snapx-completion-engine';
import { formatToSwiftCanonical } from './language/snapx-printer';
import { projectEdits, alternatives, sections, sameCanonicalStacksInDifferentOrder, SyncConflict } from './sync-text';
import { DesignScene, identity, originals } from './design-scene';

const host = (op: string, data?: unknown) => (window as any).sxDirectory(op, data);
const uuid = () => crypto.randomUUID();
const fileKey = (name: string | null) => (name === null ? 'stage' : 'sprite:' + name);
function sourceMap(code: string) {
  const map = sections(code);
  if (!map) return new Map<string, string>();
  const prefix = map.get('prefix') || '';
  map.delete('prefix');
  const keys = [...map.keys()];
  keys.forEach((k, i) => {
    let s = map.get(k)!;
    if (i < keys.length - 1) s = s.replace(/\n$/, '');
    map.set(k, (i ? '' : prefix) + s);
  });
  return map;
}
// Floating notes are already kept by the native project. Feeding their rendered
// lines back as the preamble of the next stack duplicates them as block comments.
// Remove only whole, unchanged native note lines in the compiler's input copy.
function compilerPair(target: any, old: string, next: string) {
  for (const c of Object.values<any>(target?.comments || {})) {
    if (!c?.text || (c.blockId && target.blocks._blocks[c.blockId])) continue;
    const text = c.text.trim();
    if (!text) continue;
    const literal =
      text.startsWith('//') || text.startsWith('/*')
        ? text
        : text.includes('\n')
          ? '/*\n    ' + text.split('\n').join('\n    ') + '\n    */'
          : '// ' + text;
    const note = '\n    ' + literal + '\n';
    const a = old.lastIndexOf(note),
      b = next.lastIndexOf(note);
    if (a < 0 || b < 0 || old.split(note).length !== next.split(note).length) continue;
    old = old.slice(0, a) + old.slice(a + note.length - 1);
    next = next.slice(0, b) + next.slice(b + note.length - 1);
  }
  return [old, next];
}
const toArray = (data: string) => Uint8Array.from(atob(data), (s) => s.charCodeAt(0)).buffer;
export async function archive(vm: any) {
  const blob = await vm.saveProjectSb3();
  return new Promise<string>((ok, bad) => {
    const reader = new FileReader();
    reader.onload = () => ok(String(reader.result).split(',')[1]);
    reader.onerror = () => bad(reader.error);
    reader.readAsDataURL(blob);
  });
}
type Review = { local: string; remote: string; projected: string; conflict: SyncConflict };
type Unit = {
  id: string;
  path: string;
  name: string | null;
  vmId: string;
  text: string;
  synced: string;
  baseline: string;
  model?: editor.ITextModel;
  doc?: any;
  bindings?: DisposableCollection;
  uri: URI;
  review?: Review;
  error?: any;
  removed?: boolean;
};
const live = (u: Unit) => u.model?.getValue() ?? u.text;
const describe = (u: Unit) => ({
  id: u.id,
  name: u.name,
  path: u.path,
  text: live(u),
  synced: u.synced,
  baseline: u.baseline,
});
function replace(model: editor.ITextModel, value: string) {
  const prev = model.getValue();
  if (prev === value) return;
  let start = 0,
    end = 0;
  const size = Math.min(prev.length, value.length);
  while (start < size && prev[start] === value[start]) start++;
  while (end < size - start && prev.at(-1 - end) === value.at(-1 - end)) end++;
  const range = Range.fromPositions(model.getPositionAt(start), model.getPositionAt(prev.length - end));
  model.pushStackElement();
  model.pushEditOperations([], [{ range, text: value.slice(start, value.length - end) }], () => null);
  model.pushStackElement();
}
export class SplitProject {
  private units: Unit[] = [];
  private fileView = '';
  private obsoleteSources = new Map<string, string>();
  private selected!: Unit;
  private initial = new WeakMap();
  private design!: DesignScene;
  private flags: any;
  private subs = new DisposableCollection();
  private delay?: number;
  private recover?: number;
  private pending = Promise.resolve();
  private changing = false;
  private manual = false;
  private navigating = false;
  private projectId = uuid() as string;
  private version = 0;
  private persisted = 0;
  // Immutable editor text from the last successful write. Running and recovery
  // snapshots must not silently advance the user's comparison point.
  private hasBaseline = false;
  private savedText = new Map<string, string>();
  inspectFiles() {
    return this.units.map((u) => ({
      ...describe(u),
      vmId: u.vmId,
      saved: this.savedText.get(u.id),
      added: this.hasBaseline && !this.savedText.has(u.id),
      conflict: !!u.review,
    }));
  }
  get inspectorVersion() {
    return this.version + ':' + this.persisted + ':' + this.selected?.id;
  }
  private title = '作品';
  private log: { version: number; actor: string; id: string }[] = [];
  private undoStack: { id: string; before: string; after: string }[] = [];
  untitled = false;
  active = false;
  get dirty() {
    return this.untitled || this.version !== this.persisted;
  }
  get model() {
    return this.selected.model!;
  }
  get hasValidSource() {
    return this.units.every((u) => !!u.synced);
  }
  get lastSource() {
    return this.combine();
  }
  get conflict() {
    return this.units.find((u) => u.review)?.review?.conflict;
  }
  get conflictPath() {
    return this.units.find((u) => u.review)?.path;
  }
  get source() {
    return this.units.map(live).join('\n');
  }
  private combine(changed?: Unit, text?: string) {
    return this.units.map((u) => (u === changed ? text : u.synced)).join('\n');
  }
  constructor(
    readonly vm: any,
    private api: any,
    private c: interfaces.Container,
    private root: URI,
    private report: (s: string, u: Unit) => void,
    private warn: (s: string) => void,
  ) {}
  private remote() {
    const options = { compactLists: true, initial: this.initial };
    return sourceMap(Bridge.projectToDsl(this.vm, options));
  }
  private make(target: any, canonical: string, data: any = {}): Unit {
    const name = identity(target),
      id = data.id || uuid();
    const safe =
      (name || '角色')
        .replace(/[\\/:*?"<>|\x00-\x1f]/g, '_')
        .replace(/^\.+|[. ]+$/g, '')
        .slice(0, 50) || '角色';
    let path = data.path || (name === null ? '舞台.snapx' : '角色/' + safe + '/' + safe + '.snapx');
    if (
      !data.path &&
      this.units.some((u) => u.path.normalize().toLowerCase() === path.normalize().toLowerCase())
    )
      path = '角色/' + safe + '-' + id.slice(0, 8) + '/' + safe + '.snapx';
    if (!canonical) throw Error('反编译没有返回对应角色：' + name);
    const unit: Unit = {
      name,
      id,
      path,
      uri: this.root.resolve(path),
      vmId: target.id,
      text: data.text ?? canonical,
      synced: data.synced ?? canonical,
      baseline: data.baseline ?? canonical,
    };
    if (data.conflict)
      unit.review = {
        ...data.conflict,
        conflict: new SyncConflict(data.conflict.source, data.conflict.blocks),
      };
    return unit;
  }
  private update(u: Unit, s: string) {
    if (live(u) === s) return;
    this.changing = true;
    try {
      if (u.model) replace(u.model, s);
      u.text = s;
    } finally {
      this.changing = false;
    }
  }
  // Files committed by the Electron directory writer may predate the Theia
  // watcher. Refresh at the transaction boundary instead of relying on retries.
  private async refreshExplorer(reveal = false) {
    const widget = await this.c.get(WidgetManager).getWidget<FileNavigatorWidget>('files');
    if (!widget) return;
    await widget.model.refresh();
    if (reveal) await widget.model.revealFile(this.selected.uri);
  }
  private async closeObsolete(paths: string[]) {
    for (const file of paths) {
      this.obsoleteSources.set(this.root.resolve(file).toString(), file);
      for (const widget of this.c.get(EditorManager).all.filter(w =>
        w.editor.uri.toString() === this.root.resolve(file).toString())) {
        const doc = widget.editor.document;
        if (doc.dirty) {
          await host('retire', { path: file, text: doc.getText(), reason: 'deleted-role-open-document' });
          await doc.revert?.({ soft: true });
        }
        widget.dispose();
      }
    }
  }
  private async bind(u: Unit) {
    const ref = await this.c.get(MonacoTextModelService).createModelReference(u.uri);
    const bindings = (u.bindings = new DisposableCollection());
    this.subs.push(bindings);
    bindings.push(ref);
    u.doc = ref.object;
    (ref.object as any).suppressOpenEditorWhenDirty = true;
    const model = (u.model = ref.object.textEditorModel);
    if (u.text !== model.getValue() && !ref.object.dirty) this.update(u, u.text);
    bindings.push(
      model.onDidChangeContent(() => {
        if (!this.changing && this.active && !u.removed) {
          this.touch('human', u);
          this.schedule(220);
        }
      }),
    );
    bindings.push(
      ref.object.onDidSaveModel(() => {
        if (this.active && this.dirty) void this.save(this.untitled ? 'checkpoint' : 'save').catch((e) => this.warn(e.message));
      }),
    );
  }
  async start(data: any, blank: ArrayBuffer, preferred?: string) {
    this.untitled = !!data.untitled;
    this.projectId = data.projectId || uuid();
    this.title = data.title || this.title;
    this.version = Number(data.version) || 0;
    this.persisted = this.version;
    this.log = data.log || [];
    const vm = this.vm;
    vm.stopAll();
    // Old builds allowed a next connection on a cap. Keep the unreachable
    // suffix as a separate stack; never guess that it should run before deletion.
    const detached = new Set<string>();
    const protectWorkspace = () => {
      for (const target of originals(vm)) {
        const blocks = target.blocks;
        let row = 0;
        for (const cap of Object.values(blocks._blocks) as any[]) {
          if (cap.opcode !== 'control_delete_this_clone' || !cap.next) continue;
          const tail = blocks._blocks[cap.next];
          if (!tail || tail.parent !== cap.id || tail.shadow || tail.topLevel)
            throw Error(target.getName() + '：克隆删除指令后的连接损坏，请保留原文件并打开历史副本。');
          const right = Math.max(0, ...blocks.getScripts().map((id:string) => Number(blocks._blocks[id]?.x) || 0));
          blocks.moveBlock({id: tail.id, oldParent: cap.id, newCoordinate: {x: right + 320, y: 60 + row++ * 120}});
          detached.add(target.id);
        }
      }
    };
    // installTargets emits targetsUpdate before its first workspaceUpdate.
    if (data.sb3) vm.on('targetsUpdate', protectWorkspace);
    try {
      await vm.loadProject(data.sb3 ? toArray(data.sb3) : blank.slice(0));
    } finally {
      if (data.sb3) vm.removeListener('targetsUpdate', protectWorkspace);
    }
    if (!data.sb3) {
      const error = SnapXDiagnostics.sourceError(data.text);
      if (error) throw error;
      await Bridge.applyDslToProject(vm, data.text, { initial: this.initial });
    }
    this.design = new DesignScene(vm, !!data.sb3, () => {
      if (this.active && this.manual) this.captureScene();
    });
    const canonical = this.remote(),
      original = sourceMap(data.synced || (!data.sb3 ? data.text : '')),
      draft = sourceMap(data.text || '');
    const targets = originals(vm);
    let files = data.units;
    if (files?.length === 1 && targets.length > 1 && !files[0].id) {
      const split = sourceMap(files[0].text);
      if (split.size !== targets.length) throw Error('请先修复原始单文件再拆分');
      throw Error('这是旧式单文件目录，请使用“导入源码副本”选择 ' + files[0].path);
    }
    if (files && files.length !== targets.length) throw Error('清单文件数与舞台和角色数不一致');
    const used = new Set();
    for (const target of targets) {
      const name = identity(target),
        k = fileKey(name);
      const entry =
        files?.find((f: any) => f.name === name) ||
        files?.find((f: any) => f.name === undefined && sourceMap(f.text).has(k));
      if (files && (!entry || used.has(entry.path))) throw Error('无法确认文件归属：' + name);
      if (entry) used.add(entry.path);
      const parts = entry || { text: draft.get(k), synced: original.get(k) };
      const unit = this.make(target, canonical.get(k)!, parts);
      if (detached.has(target.id)) {
        // Preserve the exact legacy source as an editable draft. New base is
        // the valid graph so that initial sync cannot restore the invalid link.
        unit.synced = unit.baseline = canonical.get(k)!;
      } else if (unit.text === unit.synced &&
          (!unit.review || (unit.review.local === unit.text && unit.review.remote === canonical.get(k))) &&
          sameCanonicalStacksInDifferentOrder(unit.baseline, canonical.get(k)!)) {
        // Old saves could reorder serialized roots without changing their
        // contents. Keep the exact source and loaded archive; rebase only the
        // decompiler comparison point when there is no competing source edit.
        unit.baseline = canonical.get(k)!;
        unit.review = undefined;
      }
      const initialBad = new Set<string>(
        (target.getCostumes?.() || []).map((c: any) => c?.name).filter((n: any) => typeof n === 'string' && invalidCostumeName(n)),
      );
      if (initialBad.size) this.initialBadCostumes.set(unit.id, initialBad);
      this.units.push(unit);
    }
    if (data.text && !files) {
      // Keep incomplete legacy text as an exact draft, even if a header is missing.
      if (this.source !== data.text) {
        const pieces = [...draft.values()];
        if (pieces.length === targets.length && pieces.join('\n') === data.text)
          this.units.forEach((u, i) => (u.text = pieces[i]));
        else if (data.text !== data.synced)
          throw Error('草稿缺少角色分界，已保留导入副本，请修复原文件后重试');
      }
    }
    this.flags = this.api.flagStacks(vm);
    this.selected =
      this.units.find((u) => u.uri.toString() === preferred) ||
      this.units.find((u) => u.id === data.selected) ||
      this.units.find((u) => u.name !== null) ||
      this.units[0];
    if (data.fresh) await host('initialize', await this.snapshot());
    this.hasBaseline = !data.recovered;
    if (!data.recovered) this.savedText = new Map(this.units.map((u) => [u.id, live(u)]));
    const manager = this.c.get(EditorManager), open = manager.open;
    const pendingOpens = new Map<string, Promise<any>>();
    const guardedOpen: typeof manager.open = (uri, options) => {
      const target = this.active && this.obsoleteSources.has(uri.toString()) ? this.selected.uri : uri;
      const key = target.path.toString();
      const splitReq = options?.widgetOptions && 'mode' in options.widgetOptions && String(options.widgetOptions.mode).startsWith('split');
      if (!splitReq) {
        const existing = manager.all.find((w) => w.editor.uri.path.toString() === key);
        if (existing) {
          const shell = this.c.get(ApplicationShell);
          if (options?.mode === 'reveal') return shell.revealWidget(existing.id).then(() => existing);
          if (options?.mode === 'open') return Promise.resolve(existing);
          return shell.activateWidget(existing.id).then(() => {
            (manager as any).addRecentlyVisible?.(existing);
            (manager as any).setCurrentEditor?.(existing);
            existing.editor?.focus?.();
            return existing;
          });
        }
        const inflight = pendingOpens.get(key);
        if (inflight) return inflight;
      }
      const p = Promise.resolve(open.call(manager, target, options)).finally(() => {
        if (!splitReq) pendingOpens.delete(key);
      });
      if (!splitReq) pendingOpens.set(key, p);
      return p;
    };
    manager.open = guardedOpen;
    this.subs.push({ dispose: () => { if (manager.open === guardedOpen) manager.open = open; } });
    await this.closeObsolete(data.obsoleteSources || []);
    for (const u of this.units) await this.bind(u);
    this.active = true;
    if (detached.size) this.warn('已将“删除此克隆体”后无法连接的动作保留为备用积木。请检查源码草稿，将需要执行的动作移到删除之前。');
    if (detached.size || data.recovered || this.units.some((u) => u.doc.dirty) || (!data.fresh && !data.format))
      this.touch('restore', this.selected);
    vm.runtime.on('COMPILE_ERROR', this.runtimeProblem);
    vm.runtime.on('PROJECT_START', this.clearRuntimeProblems);
    vm.on('PROJECT_CHANGED', this.onChange);
    vm.on('workspaceUpdate', this.onWorkspace);
    vm.on('targetsUpdate', this.onSelect);
    this.select(this.model);
    if (data.imageFiles) {
      if (!data.recovered) this.fileView=this.mediaView(originals(this.vm));
      await this.readImages();
    }
    await this.flush();
    await this.focus(this.selected);
    (window as any).sxRefreshDiagnostics?.();
    await this.refreshExplorer(true);
    this.subs.push({ dispose: () => this.c.get(ProblemManager).setMarkers(this.root.resolve('project.json'), 'snapx-images', []) });
    window.addEventListener('sx-images', this.imagesChanged);
    this.subs.push({dispose: () => window.removeEventListener('sx-images', this.imagesChanged)});
    this.imagesChanged();
  }
  private imageError = '';
  private imageNotice?: { message: string; cancel: () => void };
  private setImageError(message: string) {
    if (!this.active || this.imageError === message) return;
    this.imageError = message;
    if (!message) {
      this.imageNotice?.cancel();
      this.imageNotice = undefined;
    } else if (this.imageNotice?.message !== message) {
      this.imageNotice?.cancel();
      const handle = { message, cancel: () => {} };
      this.imageNotice = handle;
      void this.c.get(MessageService).showProgress({ text: message }, () => {
        if (this.imageNotice === handle) this.imageNotice = undefined;
      }).then((progress) => {
        handle.cancel = () => progress.cancel();
        if (!this.active || this.imageNotice !== handle) progress.cancel();
      }).catch(() => {
        if (this.imageNotice === handle) this.warn(message);
      });
    }
    this.c.get(ProblemManager).setMarkers(this.root.resolve('project.json'), 'snapx-images',
      message ? [{ source: 'SnapX · 素材', message, severity: 1,
        range: { start: { line: 0, character: 0 }, end: { line: 0, character: 1 } } }] : []);
    this.status();
  }
  private imagesChanged = () => {
    const task = this.pending.then(() => this.readImages());
    this.pending = task.catch((e:any) => {
      // A host/IPC failure is not a successful empty scan. Keep save and
      // export blocked until the next successful directory reconciliation.
      const message = '造型目录同步失败：' + (e?.message || String(e));
      this.setImageError(message);
    });
  };
  private async readImages() {
    if (!this.active) return;
    const {plans,errors} = await host('images');
    let changed = false;
    for (const plan of plans) {
      const u = this.units.find(u => u.id === plan.id);
      if (!u || !this.active) continue;
      const t = this.vm.runtime.getTargetById(u.vmId);
      if (!t) continue;
      const old = [...t.getCostumes()], selected = old[t.currentCostume], index = t.currentCostume;
      const added:any[] = [];
      try {
        if (JSON.stringify(old.map(c=>c.name)) !== JSON.stringify(plan.before)) throw Error('造型列表已变化，请核对目录');
        // Scratch requires one costume. Remove the last image too, but replace
        // it with a transparent drawing so the character and its code survive.
        if (!plan.rows.length) plan.rows.push({name:t.isStage?'空白背景':'空白造型',old:-1,ext:'svg',
          data:btoa(`<svg xmlns="http://www.w3.org/2000/svg" width="${t.isStage?480:1}" height="${t.isStage?360:1}"></svg>`)});
        for (const row of plan.rows) {
          if (!row.data) { row.costume=old[row.old]; continue; }
          const data = new Uint8Array(toArray(row.data));
          const vector = row.ext==='svg';
          if (vector) {
            const xml = new DOMParser().parseFromString(new TextDecoder().decode(data), 'image/svg+xml');
            if (xml.documentElement.localName!=='svg' || xml.querySelector('parsererror')) throw Error((row.file || row.name)+'：SVG 格式无效');
          } else {
            try {
              const bitmap = await createImageBitmap(new Blob([data])); bitmap.close();
            } catch { throw Error((row.file || row.name) + '：无法解码图片，请检查文件内容'); }
            const png = data[0]===137 && data[1]===80 && data[2]===78 && data[3]===71;
            if (row.ext==='png' ? !png : data[0]!==255 || data[1]!==216) throw Error((row.file || row.name)+'：扩展名与图片格式不符');
          }
          const storage = this.vm.runtime.storage;
          const format = vector?'svg':row.ext==='png'?'png':'jpg';
          const asset = storage.createAsset(vector?storage.AssetType.ImageVector:storage.AssetType.ImageBitmap,format,data,null,true);
          const md5 = asset.assetId+'.'+format;
          row.costume = {name:uuid(),asset,assetId:asset.assetId,dataFormat:format,md5,bitmapResolution:1};
        }
        for (const row of plan.rows) if (row.data) {
          if (!this.active || !this.vm.runtime.getTargetById(u.vmId)) throw Error('角色已更改');
          await this.vm.addCostume(row.costume.md5,row.costume,u.vmId);
          added.push(row.costume);
          t.setCostume(index);
          if (row.costume.broken) throw Error((row.file || row.name)+'：图片解码失败');
        }
        if (t.getCostumes().length!==old.length+added.length || old.some((c,i)=>t.getCostumes()[i]!==c || c.name!==plan.before[i])) throw Error('造型列表已变化');
        await host('accept-images',plan.token);
      } catch(e:any) {
        for (const c of added) { const i=t.getCostumes().indexOf(c); if (i>=0) t.deleteCostume(i); }
        errors.push(e.message); continue;
      }
      // Rename via Scratch to update dropdown references. Temporary names
      // allow swaps without Scratch appending an automatic numeric suffix.
      for (const row of plan.rows) if (row.old>=0 && old[row.old].name!==row.name) {
        row.temp=uuid(); t.renameCostume(row.old,row.temp);
      }
      for (const row of plan.rows) if (row.temp) t.renameCostume(row.old,row.name);
      const keep = new Set(plan.rows.map((r:any)=>r.costume));
      for (let i=old.length-1;i>=0;i--) if (!keep.has(old[i])) t.deleteCostume(i);
      for (const [i,row] of plan.rows.entries()) {
        const from = t.getCostumes().indexOf(row.costume);
        if (row.costume.name!==row.name) t.renameCostume(from,row.name);
        if (from!==i) t.reorderCostume(from,i);
      }
      const next = plan.rows.findIndex((r:any)=>old[r.old]===selected);
      t.setCostume(next<0?Math.min(index,plan.rows.length-1):next);
      this.manual = true;
      this.touch('import-image',u);
      changed = true;
    }
    const error = errors.join('\n');
    this.setImageError(error);
    if (changed && this.active) {
      this.fileView='';
      this.vm.emitTargetsUpdate(); this.vm.emitWorkspaceUpdate();
      await this.sync();
    }
  }
  // The VM may fall back to the interpreter after a compiler error. Only mark a
  // script if its entry can be matched uniquely; otherwise identify the sprite.
  private runtimeProblem = (target: any, error: any) => {
    const u = this.units.find((item) => item.vmId === target?.id);
    if (!this.active || !u?.model || u.model.isDisposed()) return;
    const m = u.model;
    const detail = String(error?.message ?? error).slice(0, 600);
    const opcode = detail.match(/(?:stacked block|input|opcode):\s*([\w.]+)/i)?.[1];
    let line = 0;
    if (opcode && live(u) === u.synced) {
      const matches = m.getLinesContent().flatMap((s, i) => (s.includes('扩展.' + opcode + '(') ? [i] : []));
      if (matches.length === 1) line = matches[0];
    }
    this.c.get(ProblemManager).setMarkers(u.uri, 'snapx-runtime', [
      {
        source: 'TurboWarp',
        message:
          (u.name || '舞台') +
          ' · 运行内核编译失败' +
          (line ? '' : '（无法精确定位，标在文件开头）') +
          '：' +
          detail,
        severity: 1,
        range: { start: { line, character: 0 }, end: { line, character: m.getLineMaxColumn(line + 1) - 1 } },
      },
    ]);
  };
  private clearRuntimeProblems = () => {
    for (const u of this.units) this.c.get(ProblemManager).setMarkers(u.uri, 'snapx-runtime', []);
  };
  private onChange = () => {
    if (!this.active) return;
    this.manual = true;
    this.schedule(110);
  };
  private onWorkspace = () => {
    if (this.active && this.delay === undefined) this.schedule(120);
  };
  private onSelect = () => {
    if (!this.active || this.navigating) return;
    const u = this.units.find((v) => v.vmId === this.vm.editingTarget?.id);
    if (!u) {
      this.onWorkspace();
      return;
    }
    if (u === this.selected) return;
    this.selected = u;
    this.status();
    void this.focus(u, true).catch((e) => this.warn(e.message));
  };
  ownsInspectorModel(id: string, model: editor.ITextModel) {
    return this.active && !model.isDisposed() && this.units.some(u => u.id === id && u.model === model);
  }
  async openInspectorFile(id: string) {
    const u = this.get(id);
    const widget = await this.c.get(EditorManager).open(u.uri, { preview: false, mode: 'activate' });
    if (!u.model || !this.ownsInspectorModel(id, u.model)) throw Error('文档已关闭，请重新定位');
    return { widget, model: u.model };
  }
  private focusQueue: Promise<void> = Promise.resolve();
  private async focus(u: Unit, keepView = false) {
    const task = this.focusQueue.then(async () => {
      const manager = this.c.get(EditorManager);
      const existing = manager.all.find(
        (w) => w.editor.uri.path.toString() === u.uri.path.toString(),
      );
      if (existing) {
        if (existing.isVisible && keepView) return;
        const shell = this.c.get(ApplicationShell);
        if (keepView) await shell.revealWidget(existing.id);
        else {
          await shell.activateWidget(existing.id);
          (manager as any).addRecentlyVisible?.(existing);
          (manager as any).setCurrentEditor?.(existing);
          existing.editor?.focus?.();
        }
        return;
      }
      const scratch =
        document.activeElement?.closest('.sx-scratch') || document.querySelector('.sx-blocks')?.clientWidth;
      if (keepView && scratch && !manager.all.some((w) => w.isVisible)) return;
      await manager.open(u.uri, { preview: false, mode: keepView ? 'reveal' : 'activate' });
    });
    this.focusQueue = task.catch(() => {});
    return task;
  }
  select(model: editor.ITextModel) {
    const u = this.units.find((u) => u.model === model);
    if (!u) {
      // Theia may restore an old tab after the recovery has removed its role.
      // Archive any dirty text and close only the known obsolete managed URI.
      if (this.obsoleteSources.has(model.uri.toString()))
        void this.closeObsolete([this.obsoleteSources.get(model.uri.toString())!]).catch(e => this.warn(e.message));
      return false;
    }
    this.selected = u;
    this.navigating = true;
    try {
      if (this.vm.editingTarget?.id !== u.vmId) {
        // setEditingTarget already publishes both UI updates.
        this.vm.setEditingTarget(u.vmId);
      }
    } finally {
      this.navigating = false;
    }
    this.status();
    return true;
  }
  private status() {
    const u = this.units.find((v) => v.review) || this.units.find((v) => v.error);
    this.report(
      this.imageError || (u ? u.path + ' · ' + (u.review?.conflict.message || '草稿 · ' + u.error.message) : '已同步'),
      this.selected,
    );
  }
  private touch(actor: string, u: Unit) {
    this.log.push({ version: ++this.version, actor, id: u.id });
    if (this.log.length > 100) this.log.shift();
    this.status();
    this.scheduleRecovery();
  }
  // A trailing debounce alone never fires while the user keeps typing.
  private recoveryDue?: number;
  private recovering?: Promise<void>;
  private cancelRecovery() {
    clearTimeout(this.recover);
    this.recover = undefined;
    this.recoveryDue = undefined;
  }
  private scheduleRecovery(retry = false) {
    if (!this.active || !this.dirty) return;
    const now = performance.now();
    this.recoveryDue ??= now + 3000;
    if (this.recovering) return; // Coalesce edits during a slow write.
    clearTimeout(this.recover);
    this.recover = window.setTimeout(() => {
      this.cancelRecovery();
      if (!this.active || !this.dirty) return;
      let failed = false;
      this.recovering = this.save('checkpoint').then(() => {}, (e) => {
        failed = true;
        if (this.active && !retry) this.warn(e.message);
      }).finally(() => {
        this.recovering = undefined;
        if (failed || this.recoveryDue !== undefined) this.scheduleRecovery(failed);
      });
    }, Math.max(0, Math.min(retry ? 3000 : 900, this.recoveryDue - now)));
  }
  private schedule(ms: number) {
    clearTimeout(this.delay);
    this.delay = window.setTimeout(() => void this.flush().catch((e) => this.warn(e.message)), ms);
  }
  dispose() {
    this.active = false;
    this.imageNotice?.cancel();
    this.imageNotice = undefined;
    clearTimeout(this.delay);
    this.cancelRecovery();
    this.vm.runtime.removeListener('COMPILE_ERROR', this.runtimeProblem);
    this.vm.runtime.removeListener('PROJECT_START', this.clearRuntimeProblems);
    this.clearRuntimeProblems();
    this.vm.removeListener('PROJECT_CHANGED', this.onChange);
    this.vm.removeListener('workspaceUpdate', this.onWorkspace);
    this.vm.removeListener('targetsUpdate', this.onSelect);
    this.design?.dispose();
    this.subs.dispose();
  }
  private lastBadCostume = new Map<string, string>();
  private initialBadCostumes = new Map<string, Set<string>>();
  private reconcile(u: Unit, target: any, remote: string, flags: any) {
    let name = identity(target);
    if (name !== null && name !== u.name && invalidSpriteName(name)) {
      this.vm.renameSprite(u.vmId, u.name);
      this.warn('角色名无效（不能含斜杠、控制字符、保留名或为 . / ..）：' + name);
      name = u.name;
    }
    const badCostume = target.getCostumes?.().find((c: any) =>
      invalidCostumeName(c?.name) && !this.initialBadCostumes.get(u.id)?.has(c.name));
    if (badCostume) {
      if (this.lastBadCostume.get(u.id) !== badCostume.name && !this.imageError) {
        this.lastBadCostume.set(u.id, badCostume.name);
        this.warn('造型名含无效字符（不能含斜杠、控制字符或为空）：' + badCostume.name);
      }
    } else {
      this.lastBadCostume.delete(u.id);
    }
    const local = live(u);
    if (u.review?.local === local && u.review.remote === remote) {
      if (!u.review.conflict.identical) return;
      if (u.review.conflict.identical) {
      // Older snapshots may contain a review with two identical choices.
      this.update(u, u.review.conflict.source);
      u.synced = u.review.projected;
      u.baseline = remote;
      u.review = undefined;
      this.touch('resolve', u);
      return;
      }
    }
    u.review = undefined;
    if (name === u.name && remote === u.baseline) return;
    const before = new Map([[u.vmId, u.name]]),
      after = new Map([[u.vmId, name]]);
    const rename = (text: string) => this.api.renameHeaders(text, before, after);
    const prev = rename(u.synced),
      draft = rename(local);
    let projected = remote;
    let projectionReady = false;
    try {
      projected = draft === remote ? remote : projectEdits(this.api, rename(u.baseline), prev, remote);
      projectionReady = true;
      const changed = sourceMap(local);
      if (
        name !== u.name &&
        changed.size === 1 &&
        !changed.has(fileKey(name)) &&
        !changed.has(fileKey(u.name))
      )
        throw new SyncConflict(local, projected);
      const merged = this.api.mergeSnapX(prev, draft, projected, this.flags, flags);
      this.update(u, merged);
      u.synced = projected;
      u.baseline = remote;
    } catch (e) {
      const conflict =
        e instanceof SyncConflict ? e : !projectionReady ? new SyncConflict(local, remote) :
          alternatives(this.api, prev, draft, projected, this.flags, flags);
      if (conflict.identical) {
        this.update(u, conflict.source);
        u.synced = projected;
        u.baseline = remote;
      } else u.review = { local, remote, projected, conflict };
    }
    u.name = name;
    this.touch('blocks', u);
  }
  private validate(u: Unit, code: string) {
    const text = this.combine(u, code);
    const lowered = Bridge.parseTargetSections(Bridge.lowerSource(text));
    const local = lowered.slice(this.units.indexOf(u),this.units.indexOf(u)+1);
    if (local.length !== 1 || local[0].isStage !== (u.name === null) || sourceMap(code).size !== 1)
      throw Error('每份文件只能声明绑定的舞台或一个角色');
    const section = local[0];
    if (!section.isStage && this.units.some((other) => other !== u && other.name === section.name))
      throw Error('角色名已被使用：' + section.name);
    // Scratch ignores these five dropdown sentinels in renameSprite. Reject
    // before a proposed edit can dirty the document or change its undo stack.
    if (!section.isStage && section.name !== u.name &&
        invalidSpriteName(section.name))
      throw Error(reservedSpriteName(section.name) ? 'Scratch 保留角色名：' + section.name : '角色名无效（不能含斜杠、控制字符或为 . / ..）：' + section.name);
    const offset = this.units
      .slice(0, this.units.indexOf(u))
      .reduce((sum, x) => sum + x.synced.split('\n').length, 0);
    // A snapshot may contain legacy blocks in another file. Only the edited
    // unit is committed here; use its exact language-service diagnostics.
    const end = offset + code.split('\n').length;
    const error = SnapXDiagnostics.analyze(text, this.vm).diagnostics.find(
      (item) => item.severity === 'error' && item.line > offset && item.line <= end,
    );
    if (error) {
      const line = Math.max(1, Math.min(code.split('\n').length, Number(error.line || 1) - offset));
      throw Object.assign(
        Error('第 ' + line + ' 行 · ' + error.message),
        { line, code: error.code, languageDiagnostic: true },
      );
    }
    const all = Bridge.parseTargetSections(text);
    if (
      all.length !== this.units.length ||
      !this.units.every((v) => v === u || all.some((s) => (s.isStage ? v.name === null : s.name === v.name)))
    )
      throw Error('工程角色绑定不一致，已保留草稿');
    // File imports and Scratch own the bytes and ordering. A source declaration
    // can reference an existing asset but must not create a placeholder or
    // rename an unrelated item by index. Validate before any sprite rename.
    const owner = this.vm.runtime.getTargetById(u.vmId);
    if (owner) {
      const checkMedia = (items: any[], assets: any[], kind: string) => {
        const names = new Set(assets.map(asset => asset.name));
        const seen = new Set<string>();
        for (const {name} of items || []) {
          if (!names.has(name) || seen.has(name)) {
            const reason = names.has(name) ? '重复声明' : '找不到';
            const rows = code.split('\n');
            const lines = rows.map((row, i) => row.trimStart().startsWith(kind) &&
              (row.includes(JSON.stringify(name)) || row.includes(name)) ? i+1 : 0).filter(Boolean);
            const line = lines[lines.length - 1] || 1;
            throw Object.assign(Error(`第 ${line} 行 · ${reason}${kind}「${name}」，请在${kind}视图管理素材`),
              { line, code: 'E_MEDIA_REFERENCE' });
          }
          seen.add(name);
        }
      };
      checkMedia(section.sounds,owner.getSounds(),'声音');
      checkMedia(section.costumes,owner.getCostumes(),section.isStage ? '背景' : '造型');
    }
    return section;
  }
  private async compile(u: Unit, code: string) {
    const section = this.validate(u, code),
      previous = Bridge.parseTargetSections(u.synced)[0];
    if (!section.isStage && section.name !== u.name) {
      this.vm.renameSprite(u.vmId, section.name);
      const current = this.vm.runtime.getTargetById(u.vmId)?.getName();
      if (current !== section.name) {
        if (current !== u.name) this.vm.renameSprite(u.vmId, u.name);
        throw Error('无法使用角色名：' + section.name);
      }
      // A rename can fully reconcile the text without entering the compile branch.
      // Capture its design state in this revision, before returning an undo token.
      this.design.capture(false);
      this.design.projectInitial(this.initial);
      // Rename via Scratch so dropdown references follow the same target. Rebase
      // every other unit before compilation, including incomplete drafts.
      const remote = this.remote(),
        flags = this.api.flagStacks(this.vm);
      for (const t of originals(this.vm)) {
        const v = this.units.find((v) => v.vmId === t.id)!;
        this.reconcile(v, t, remote.get(fileKey(identity(t)))!, flags);
      }
      (window as any).sxRefreshDiagnostics?.();
      if (u.review) return;
      code = live(u);
    }
    if (code !== u.synced) {
      const [prior, input] = compilerPair(this.vm.runtime.getTargetById(u.vmId), u.synced, code);
      const old = this.combine(u, prior),
        next = this.combine(u, input);
      const affected = new Set<Unit>();
      if (section.isStage && /(?:常量|函数)\s/.test(prior + '\n' + input)) {
        const before = Bridge.parseTargetSections(Bridge.lowerSource(old));
        const after = Bridge.parseTargetSections(Bridge.lowerSource(next));
        for (const v of this.units) {
          if (v === u || v.review) continue;
          const a = before.find((x: any) => !x.isStage && x.name === v.name);
          const b = after.find((x: any) => !x.isStage && x.name === v.name);
          if (a && b && a.body !== b.body) affected.add(v);
        }
      }
      await Bridge.applyDslToProject(this.vm, next, { previous: old, initial: this.initial });
      if (affected.size) {
        this.design.projectInitial(this.initial);
        const compiled = this.remote();
        for (const v of affected) {
          const remote = compiled.get(fileKey(v.name));
          if (remote !== undefined) v.baseline = remote;
        }
      }
      u.synced = code;
      this.design.capture(true, { id: u.vmId, previous, next: section });
      // Compilation can invalidate the entire position cache for a single
      // coordinate. Never decompile a transient pose into the merge base.
      this.design.projectInitial(this.initial);
      u.baseline = this.remote().get(fileKey(u.name))!;
      this.vm.emitWorkspaceUpdate();
    }
  }
  private mark(u: Unit) {
    // Language-service already places the precise diagnostic on the name.
    const problem = u.review?.conflict || (u.error?.languageDiagnostic ? undefined : u.error);
    const model = u.model!;
    const line = Math.max(0, Math.min(model.getLineCount(), problem?.line || 1) - 1);
    this.c.get(ProblemManager).setMarkers(
      u.uri,
      'snapx-split',
      problem
        ? [
            {
              source: 'SnapX',
              message: problem.message,
              severity: 1,
              range: {
                start: { line, character: 0 },
                end: { line, character: model.getLineMaxColumn(line + 1) - 1 },
              },
            },
          ]
        : [],
    );
  }
  private captureScene() {
    if (this.design.capture(this.manual)) this.touch('scene', this.selected);
    this.design.projectInitial(this.initial);
    this.manual = false;
  }
  private mediaView(targets:any[]) {
    return JSON.stringify(this.units.map(u => {
      const t = targets.find(t => t.id === u.vmId);
      return [u.id, u.path, t?.sprite.costumes?.map((x: any) => [x.name, x.assetId, x.dataFormat]),
        t?.sprite.sounds?.map((x: any) => [x.name, x.assetId, x.dataFormat])];
    }));
  }
  private async sync() {
    if (!this.active) return;
    this.captureScene();
    const targets = originals(this.vm),
      remote = this.remote(),
      flags = this.api.flagStacks(this.vm);
    for (const u of [...this.units]) {
      const target = targets.find((t: any) => t.id === u.vmId);
      if (!target) {
        await host('retire', describe(u));
        u.removed = true;
        // A retired role must not block undo of earlier, unrelated changes.
        this.undoStack = this.undoStack.filter(item => item.id !== u.id);
        for (const [key, proposal] of this.proposals) if (proposal.id === u.id) this.proposals.delete(key);
        await this.closeObsolete([u.path]);
        // The split project also owns a model reference. Release it after the
        // editor closes so a deleted draft cannot keep language diagnostics alive.
        u.text = live(u);
        u.bindings?.dispose();
        u.model = undefined;
        u.doc = undefined;
        this.units.splice(this.units.indexOf(u), 1);
        for (const owner of ['snapx', 'snapx-split', 'snapx-runtime'])
          this.c.get(ProblemManager).setMarkers(u.uri, owner, []);
        this.touch('delete', u);
        continue;
      }
      const canonical = remote.get(fileKey(identity(target)));
      if (!canonical) throw Error('无法确认角色绑定，已暂停同步');
      this.reconcile(u, target, canonical, flags);
    }
    for (const target of targets) {
      if (this.units.some((u) => u.vmId === target.id)) continue;
      const u = this.make(target, remote.get(fileKey(identity(target)))!);
      u.path = await host('reserve', describe(u));
      u.uri = this.root.resolve(u.path);
      await this.bind(u);
      this.units.push(u);
      this.touch('create', u);
    }
    (window as any).sxRefreshDiagnostics?.();
    this.onSelect();
    if (!this.units.includes(this.selected)) {
      this.select(this.units[0].model!);
      await this.focus(this.selected, true);
    }
    for (const u of this.units) {
      u.error = undefined;
      if (!u.review && live(u) !== u.synced) {
        try {
          await this.compile(u, live(u));
        } catch (e) {
          u.error = e;
        }
      }
      this.mark(u);
    }
    this.flags = this.api.flagStacks(this.vm);
    const view = this.mediaView(targets);
    if (view !== this.fileView) {
      await host('project', await this.snapshot());
      await this.refreshExplorer();
      this.fileView = view;
    }
    this.status();
  }
  flush(): Promise<void> {
    clearTimeout(this.delay);
    this.delay = undefined;
    const task = this.pending.then(() => this.sync());
    this.pending = task.catch(() => {});
    return task;
  }
  async choose(issue: SyncConflict, side: 'blocks' | 'source') {
    await this.flush();
    const u = this.units.find((u) => u.review?.conflict === issue);
    if (!u?.review || live(u) !== u.review.local) throw Error('内容已变化，请重新查看差异');
    this.update(u, issue[side]);
    u.synced = u.review.projected;
    u.baseline = u.review.remote;
    u.review = undefined;
    this.touch('resolve', u);
    await this.flush();
  }
  private async snapshot() {
    const version = this.version;
    const units = this.units.map((u) => ({
      ...describe(u),
      conflict: u.review && {
        local: u.review.local,
        remote: u.review.remote,
        projected: u.review.projected,
        source: u.review.conflict.source,
        blocks: u.review.conflict.blocks,
      },
    }));
    const delta = this.design.delta;
    const assets = this.design.newAssets();
    if (version !== this.version) throw Error('保存过程中工程已变化，请再次保存');
    return {
      format: 'snapx-studio/2',
      projectId: this.projectId,
      title: this.title,
      version,
      units,
      assets,
      delta,
      selected: this.selected.id,
      log: this.log,
    };
  }
  async save(op = 'save', navigate = true) {
    return !!(await this.persist(op, navigate));
  }
  private async persist(op: string, navigate: boolean, expectedVersion?: number): Promise<false | { version: number; artifactPath?: string }> {
    if (op === 'save' && this.recovering) await this.recovering;
    if (op==='save' || op==='export') {
      this.imagesChanged();
      await this.pending;
      if (this.imageError) throw Error(this.imageError);
    }
    await this.flush();
    if (op === 'checkpoint' && (!this.active || !this.dirty)) return { version: this.version };
    if (op === 'export' && this.units.some((u) => u.error || u.review))
      throw Error('请修复草稿或解决冲突后再导出 SB3；可以先保存工程备份');
    if (op === 'save' && this.conflict) throw Error('请先查看同步差异，双方版本已暂存');
    const data = await this.snapshot();
    if (expectedVersion !== undefined && (!this.active || expectedVersion !== data.version || expectedVersion !== this.version))
      throw Error('工程版本已改变，未写入。请重新读取并核对后再试。');
    const ok = await host(op, data);
    if (ok && op === 'save') {
      if (ok.root && this.version !== data.version) {
        await host('checkpoint', await this.snapshot());
        throw Error('选择保存位置期间作品发生变化，草稿已保留。请再次保存最新内容。');
      }
      this.untitled = false;
      this.persisted = data.version;
      if (!this.dirty) this.cancelRecovery();
      this.hasBaseline = true;
      this.savedText = new Map(data.units.map((u) => [u.id, u.text]));
      await this.refreshExplorer();
      for (const u of this.units)
        if (u.doc.dirty && live(u) === data.units.find((x) => x.id === u.id)?.text)
          await u.doc.revert({ soft: true });
      this.status();
      if (ok.root && navigate) await host('activate', ok.root);
    }
    return ok ? { version: data.version, artifactPath: ok.artifactPath as string | undefined } : false;
  }
  async release() {
    await this.discard();
    this.persisted = this.version;
    this.untitled = false;
    for (const u of this.units) if (u.doc.dirty) await u.doc.revert({ soft: true });
  }
  async discard() {
    const wasActive = this.active;
    this.active = false;
    clearTimeout(this.delay);
    this.cancelRecovery();
    await this.pending;
    await this.recovering;
    try {
      const result = await host('discard');
      await this.closeObsolete(result?.obsoleteSources || []);
    }
    catch (e) { this.active = wasActive; this.scheduleRecovery(); throw e; }
  }
  diagnostic(model: editor.ITextModel) {
    const u = this.units.find((u) => u.model === model);
    if (!u) return;
    const start = this.units
      .slice(0, this.units.indexOf(u))
      .reduce((sum, x) => sum + x.synced.split('\n').length, 0);
    return { text: this.combine(u, live(u)), start };
  }
  private get(id: string) {
    const u = this.units.find((u) => u.id === id);
    if (!u) throw Error('角色不存在或已删除');
    return u;
  }
  private readVersions = new Map<string, string>();
  private proposals = new Map<
    string,
    { id: string; version: number; before: string; after: string; actor: string }
  >();
  private lastExternal?: { version: number; id: string; created?: boolean };
  private async external({ name, args: a, projectId }: any) {
    if (!this.active || projectId !== this.projectId) throw Error('当前工程已关闭');
    const p = this.tools;
    if (name === 'snapx_list') return p.list();
    if (name === 'snapx_read') {
      const { id, name, path, text, version } = p.read(a.id);
      return { projectId, id, name, path, text, version, draft: live(this.get(id)) !== this.get(id).synced };
    }
    if (name === 'snapx_references') return p.references(a.name).slice(0, 200);
    if (name === 'snapx_history') return p.history();
    if (name === 'snapx_check') return p.check();
    if (name === 'snapx_symbols') {
      const targetUnit = a.id ? this.get(a.id) : this.selected;
      const targetName = targetUnit?.name ?? null;
      const symbols = buildSymbolIndex(this.vm, targetName, targetUnit ? live(targetUnit) : '');
      return { projectId, id: targetUnit?.id, targetName, version: this.version, symbols };
    }
    if (name === 'snapx_complete') {
      const targetUnit = a.id ? this.get(a.id) : this.selected;
      const targetName = targetUnit?.name ?? null;
      const symbols = buildSymbolIndex(this.vm, targetName, targetUnit ? live(targetUnit) : '');
      const result = getContextualCompletions(a.lineBefore, symbols);
      return { projectId, id: targetUnit?.id, version: this.version, ...result };
    }
    if (name === 'snapx_validate') {
      const u = this.get(a.id);
      const text = a.text.replace(/\r\n?|\n/g, u.model!.getEOL());
      const combined = this.combine(u, text);
      const offset = this.units
        .slice(0, this.units.indexOf(u))
        .reduce((sum, x) => sum + x.synced.split('\n').length, 0);
      const end = offset + text.split('\n').length;
      const diagnostics = SnapXDiagnostics.analyze(combined, this.vm).diagnostics
        .filter((d: any) => d.line > offset && d.line <= end)
        .map((d: any) => ({ ...d, line: d.line - offset }));
      let bindError: string | undefined;
      try { this.validate(u, text); } catch (e: any) { bindError = e?.message || String(e); }
      return {
        projectId,
        id: u.id,
        ok: !bindError && !diagnostics.some((d: any) => d.severity === 'error'),
        bindError,
        diagnostics,
      };
    }
    if (name === 'snapx_format_swift') {
      const u = this.get(a.id);
      const before = live(u);
      const after = formatToSwiftCanonical(before);
      return {
        projectId,
        id: u.id,
        path: u.path,
        version: this.version,
        changed: after !== before,
        beforeBytes: before.length,
        afterBytes: after.length,
        text: after,
      };
    }
    if (name === 'snapx_propose') {
      if (!this.readVersions.has(a.id + ':' + a.version)) throw Error('请先读取此角色的源码');
      const r = p.propose({ ...a, actor: 'mcp' });
      return { token: r.token, id: r.id, version: r.version, projectId };
    }
    await this.flush();
    if (name === 'snapx_review') return p.review(a.token);
    if (name === 'snapx_run') {
      const version = this.version;
      const review = a.token ? p.review(a.token) : null;
      if (review?.conflict) throw Error('提案有冲突，请先核对');
      const unit = review && this.get(review.id);
      const drafts = this.units.filter((u) => u.review || u.error || live(u) !== u.synced).map((u) => u.path);
      if (unit && drafts.includes(unit.path)) throw Error('目标角色含未解决的草稿');
      let patch: undefined | { before: string; after: string };
      if (unit && review) {
        const next = this.validate(unit, review.merged!);
        if (!next.isStage && next.name !== unit.name) throw Error('试跑仅支持改脚本；角色改名请单独应用');
        const [before, after] = compilerPair(
          this.vm.runtime.getTargetById(unit.vmId),
          unit.synced,
          review.merged!,
        );
        patch = { before: this.combine(unit, before), after: this.combine(unit, after) };
      }
      const bytes = await host('preview', await this.snapshot());
      const result = await runCopy(
        this.vm,
        toArray(bytes),
        async (vm) => {
          if (patch)
            await Bridge.applyDslToProject(vm, patch.after, {
              previous: patch.before,
              initial: new WeakMap(),
            });
        },
        a.steps || [],
      );
      return { projectId, version, stale: version !== this.version, drafts, ...result };
    }
    const version = this.version;
    if (name === 'snapx_create_sprite') {
      if (a.version !== version || this.units.some((u) => u.review || u.error))
        throw Error('请刷新工程并处理草稿后再创建');
      if (
        typeof a.name !== 'string' ||
        !/^[\p{L}\p{N}_][\p{L}\p{N}_ -]{0,63}$/u.test(a.name) ||
        a.name.trim() !== a.name ||
        reservedSpriteName(a.name) ||
        this.units.some((u) => u.name === a.name)
      )
        throw Error('角色名无效或已使用');
      const sprite = await host('sprite', { name: a.name, png: a.png });
      const header = formatSpriteName(a.name);
      const preview = `角色 ${header} {\n    造型: "造型1"\n}\n`;
      if (!(await confirmEdit('创建角色', a.name, '', preview, a.png)))
        throw Error('已取消');
      await this.flush();
      if (!this.active || this.version !== version) throw Error('审阅时工程已改变，请重新核对');
      const before = new Set(originals(this.vm).map((t: any) => t.id));
      await this.vm.addSprite(toArray(sprite));
      await this.flush();
      const u = this.units.find((u) => !before.has(u.vmId) && u.name === a.name);
      if (!u) throw Error('请检查新增角色的绑定');
      this.lastExternal = { version: this.version, id: u.id, created: true };
      return { projectId, version: this.version, id: u.id };
    }
    if (name === 'snapx_apply') {
      const r = p.review(a.token),
        u = this.get(r.id);
      if (r.conflict || u.review || u.error) throw Error('提案有冲突，未应用');
      if (r.current === r.merged) throw Error('没有需要应用的改动');
      if (!(await confirmEdit('应用提案', u.path, r.current, r.merged!))) throw Error('已取消');
      const applied = await p.apply(a.token, version);
      this.lastExternal = { version: applied, id: r.id };
      return { projectId, version: applied };
    }
    if (name === 'snapx_save') {
      const saved = await this.persist('save', false, a.version);
      if (!saved) throw Error('保存未完成');
      return { projectId, version: saved.version, dirty: this.dirty };
    }
    if (name === 'snapx_export') {
      const exported = await this.persist('export', false, a.version);
      if (!exported) throw Error('导出未完成');
      return { projectId, version: exported.version, exported: true, artifactPath: exported.artifactPath };
    }
    if (name === 'snapx_undo') {
      if (this.lastExternal?.created) {
        if (a.version !== this.lastExternal.version || version !== a.version)
          throw Error('创建后工程有改动，已保留角色');
        const u = this.get(this.lastExternal.id);
        if (!(await confirmEdit('撤销创建角色', u.path, live(u), ''))) throw Error('已取消');
        await this.flush();
        if (!this.active || this.version !== version) throw Error('审阅时工程已改变，请重新核对');
        this.vm.deleteSprite(u.vmId);
        await this.flush();
        this.lastExternal = undefined;
        return { projectId, version: this.version };
      }
      const item = this.undoStack.at(-1);
      if (
        !item ||
        !this.lastExternal ||
        item.id !== this.lastExternal.id ||
        a.version !== this.lastExternal.version ||
        version !== a.version
      )
        throw Error('只能撤销当前版本刚应用的提案');
      if (!(await confirmEdit('撤销提案', this.get(item.id).path, item.after, item.before)))
        throw Error('已取消');
      const undone = await p.undo(version);
      this.lastExternal = undefined;
      return { projectId, version: undone };
    }
    throw Error('未知操作');
  }
  // Serialize complete reviewed edits. flush() only serializes a VM sync;
  // reading and later popping an undo item must be one operation too.
  private operations = Promise.resolve();
  private enqueue<T>(run: () => Promise<T>): Promise<T> {
    const next = this.operations.then(run);
    this.operations = next.then(() => undefined, () => undefined);
    return next;
  }
  readonly tools = {
    external: (input: any): Promise<any> => this.external(input),
    protocol: 'snapx-project/1',
    models: () => this.units.map((u) => u.model).filter((m) => m && !m.isDisposed()),
    list: () => ({
      projectId: this.projectId,
      version: this.version,
      untitled: this.untitled,
      dirty: this.dirty,
      title: this.title,
      selected: this.selected.id,
      units: this.units.map((u) => ({
        id: u.id,
        name: u.name,
        path: u.path,
        draft: live(u) !== u.synced,
        conflict: !!u.review,
        scripts: live(u)
          .split('\n')
          .flatMap((l, i) =>
            /^\s*(当\s|备用\s*\{|函数\s|(?:不刷新\s+)?定义\s)/.test(l) ? [{ line: i + 1, header: l.trim() }] : [],
          ),
      })),
    }),
    read: (id: string) => {
      const u = this.get(id);
      if (!this.readVersions.has(id + ':' + this.version) && this.readVersions.size >= 64) this.readVersions.delete(this.readVersions.keys().next().value!);
      this.readVersions.set(id + ':' + this.version, live(u));
      return { ...describe(u), draft: !!u.error || live(u) !== u.synced, conflict: !!u.review, version: this.version, projectId: this.projectId };
    },
    references: (name: string) =>
      this.units.flatMap((u) =>
        live(u)
          .split('\n')
          .flatMap((l, i) =>
            name && l.includes(name) ? [{ id: u.id, path: u.path, line: i + 1, text: l }] : [],
          ),
      ),
    history: () => this.log.map((x) => ({ ...x })),
    full: () => this.source,
    open: async (id: string) => this.focus(this.get(id)),
    propose: (input: { projectId: string; id: string; version: number; text: string; actor?: string }) => {
      const base =
        input.version === this.version
          ? live(this.get(input.id))
          : this.readVersions.get(input.id + ':' + input.version);
      if (input.projectId !== this.projectId || base === undefined) throw Error('工程版本已变化，请重新读取');
      const u = this.get(input.id);
      if (u.review || u.error) throw Error('请先处理此角色的草稿');
      // Range offsets in Monaco use the document's EOL, including the
      // unchanged suffix. Normalize before preview, merging and undo.
      const text = input.text.replace(/\r\n?|\n/g, u.model!.getEOL());
      this.validate(u, text);
      const token = uuid(),
        entry = {
          id: u.id,
          version: input.version,
          before: base,
          after: text,
          actor: input.actor || 'agent',
        };
      if (this.proposals.size >= 32) this.proposals.delete(this.proposals.keys().next().value!);
      this.proposals.set(token, entry);
      return { token, ...entry };
    },
    review: (token: string) => {
      const proposal = this.proposals.get(token);
      if (!proposal) throw Error('提案不存在或已过期');
      const unit = this.get(proposal.id);
      const current = live(unit);
      try {
        if (unit.review || unit.error) throw Error('请先处理草稿');
        const merged = this.api.mergeSnapX(proposal.before, current, proposal.after);
        this.validate(unit, merged);
        return {
          ...proposal,
          current,
          merged,
          conflict: false,
        };
      } catch {
        return { ...proposal, current, merged: undefined, conflict: true };
      }
    },
    check: async () => {
      await this.flush();
      const issues = this.units.flatMap((u) =>
        u.error || u.review
          ? [
              {
                id: u.id,
                path: u.path,
                line: u.review?.conflict.line || u.error?.line || 1,
                message: u.review?.conflict.message || u.error?.message,
              },
            ]
          : [],
      );
      if (this.imageError) issues.push({ id: this.projectId, path: 'project.json', line: 1, message: this.imageError });
      return issues;
    },
    apply: (token: string, expected?: number) => this.enqueue(async () => {
      await this.flush();
      if (expected !== undefined && (!this.active || expected !== this.version))
        throw Error('审阅时工程已改变，请重新核对');
      const p = this.proposals.get(token);
      if (!p) throw Error('提案不存在或已过期');
      const u = this.get(p.id);
      if (u.review || u.error) throw Error('当前角色有未解决的修改');
      const before = live(u);
      let after = p.after;
      if (before !== p.before) {
        try {
          after = this.api.mergeSnapX(p.before, before, p.after);
        } catch {
          throw new SyncConflict(before, p.after);
        }
      }
      if (before === after) throw Error('没有需要应用的改动');
      await this.edit(u, after, p.actor);
      // During the asynchronous compile a human may have typed more. Only
      // invert the reviewed change; merge those later edits at undo time.
      if (!u.removed) this.undoStack.push({ id: p.id, before, after });
      this.proposals.delete(token);
      return this.version;
    }),
    undo: (expected?: number) => this.enqueue(async () => {
      await this.flush();
      if (expected !== undefined && (!this.active || expected !== this.version))
        throw Error('审阅时工程已改变，请重新核对');
      const item = this.undoStack.at(-1);
      if (!item) throw Error('没有可以撤销的工程修改');
      const u = this.get(item.id);
      if (u.review || u.error) throw Error('请先处理草稿');
      const value = this.api.mergeSnapX(item.after, live(u), item.before);
      if (value !== live(u)) await this.edit(u, value, 'undo');
      this.undoStack.pop();
      return this.version;
    }),
    flush: () => this.flush(),
  };
  private async edit(u: Unit, text: string, actor: string) {
    this.validate(u, text);
    this.update(u, text);
    this.touch(actor, u);
    await this.flush();
    if (u.error || u.review) throw u.error || u.review?.conflict;
  }
}

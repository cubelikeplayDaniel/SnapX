import { SyncConflict, projectEdits, singleRename, alternatives } from './sync-text';
import { editor, Range } from '@theia/monaco-editor-core';
import { SnapXAstBridge as Bridge } from './language/snapx-ast-bridge';
import { SnapXDiagnostics } from './language/snapx-diagnostics';
import { DisposableCollection } from '@theia/core/lib/common/disposable';

// Scratch owns the runnable project. Theia owns the text buffer (including incomplete edits).
export class ScratchProject {
  private subscriptions = new DisposableCollection();
  private initial = new WeakMap();
  private baseline = '';
  private synced = '';
  private names: Map<string, string> = new Map();
  private flags;
  private changing = false;
  private pending?: Promise<void>;
  private delay?: number;
  private attached = false;
  get active() {
    return this.attached && !this.model.isDisposed();
  }
  get hasValidSource() {
    return this.synced.length > 0;
  }
  get lastSource() {
    return this.synced;
  }
  constructor(
    readonly vm: any,
    readonly model: editor.ITextModel,
    private readonly api: any,
    private readonly report: (status: string) => void,
  ) {}
  private remote() {
    const options = { compactLists: true, initial: this.initial };
    return Bridge.projectToDsl(this.vm, options);
  }
  private record(text: string) {
    this.synced = text;
    this.baseline = this.remote();
    this.names = this.api.spriteNames(this.vm);
    this.flags = this.api.flagStacks(this.vm);
  }
  async start(original?: string) {
    this.record(original ?? '');
    this.attached = true;
    this.vm.on('PROJECT_CHANGED', this.queueVM);
    this.vm.on('workspaceUpdate', this.queueVM);
    this.subscriptions.push(this.model.onDidChangeContent(this.queueText));
    this.subscriptions.push(this.model.onWillDispose(() => this.dispose()));
    await this.flush();
  }
  dispose() {
    if (!this.attached) return;
    this.attached = false;
    this.report('未关联');
    clearTimeout(this.delay);
    this.vm.removeListener('PROJECT_CHANGED', this.queueVM);
    this.vm.removeListener('workspaceUpdate', this.queueVM);
    this.subscriptions.dispose();
  }
  private review?: { conflict: SyncConflict; local: string; remote: string; projected: string };
  get conflict() {
    return this.review?.conflict;
  }
  private schedule(ms: number) {
    clearTimeout(this.delay);
    this.delay = window.setTimeout(() => this.flush().catch(() => {}), ms);
  }
  private queueText = () => {
    if (this.changing || !this.active) return;
    this.schedule(220);
  };
  // Frequent VM notifications must not keep postponing an already queued edit.
  private queueVM = () => {
    if (this.active && this.delay === undefined) this.schedule(110);
  };
  private write(merged: string) {
    const local = this.model.getValue();
    if (merged !== local) {
      let a = 0,
        b = 0;
      const end = Math.min(local.length, merged.length);
      while (a < end && local[a] === merged[a]) a++;
      while (b < end - a && local.at(-1 - b) === merged.at(-1 - b)) b++;
      const range = Range.fromPositions(
        this.model.getPositionAt(a),
        this.model.getPositionAt(local.length - b),
      );
      this.changing = true;
      try {
        this.model.pushStackElement();
        this.model.pushEditOperations([], [{ range, text: merged.slice(a, merged.length - b) }], () => null);
        this.model.pushStackElement();
      } finally {
        this.changing = false;
      }
    }
  }
  private pauseForReview(conflict: SyncConflict, local: string, remote: string, projected: string): never {
    this.review = { conflict, local, remote, projected };
    throw conflict;
  }
  async choose(conflict: SyncConflict, side: 'source' | 'blocks') {
    if (!this.active) throw Error('请在原来的作品中重新查看差异');
    if (this.pending) await this.pending.catch(() => {});
    const item = this.review;
    if (
      !this.active ||
      item?.conflict !== conflict ||
      item.local !== this.model.getValue() ||
      item.remote !== this.remote()
    ) {
      if (this.active) await this.flush().catch(() => {});
      throw Error('内容已变化，请重新查看差异');
    }
    this.review = undefined;
    this.write(conflict[side]);
    // The VM still represents the projected side. Any retained text edits
    // must go through the normal compiler, including syntax/draft checks.
    this.record(item.projected);
    await this.flush();
  }
  private merge() {
    const local = this.model.getValue();
    let remote = this.remote();
    if (this.review?.local === local && this.review.remote === remote) throw this.review.conflict;
    this.review = undefined;
    let names: Map<string, string> = this.api.spriteNames(this.vm);
    const rename = (s: string) => this.api.renameHeaders(s, this.names, names);
    const change =
      local !== this.synced && this.synced ? singleRename(this.synced, local, this.names) : undefined;
    const current = change && names.get(change.id);
    if (
      change &&
      current === change.oldName &&
      this.api.renameHeaders(this.synced, this.names, new Map([[change.id, change.newName]])) === local &&
      !SnapXDiagnostics.sourceError(local)
    ) {
      // Route a pure source rename through Scratch's identity-aware operation.
      // This preserves block IDs, updated target references, assets and layout.
      if ([...names.values()].includes(change.newName)) throw Error('角色名已被使用：' + change.newName);
      this.vm.renameSprite(change.id, change.newName);
      names = this.api.spriteNames(this.vm);
      if (names.get(change.id) !== change.newName) throw Error('无法使用角色名：' + change.newName);
      this.vm.emitWorkspaceUpdate();
      remote = this.remote();
    }
    if (remote === this.baseline) return local;
    const flags = this.api.flagStacks(this.vm),
      previous = rename(this.synced);
    let projected: string;
    try {
      projected = rename(local) === remote ? remote : projectEdits(this.api, rename(this.baseline), previous, remote);
    } catch (e) {
      if (!/同步冲突/.test(e.message)) throw e;
      this.pauseForReview(new SyncConflict(local, remote), local, remote, remote);
    }
    let merged: string;
    const draft = rename(local);
    try {
      if (change && current && current !== change.oldName && current !== change.newName) {
        const byVm = this.api.renameHeaders(draft, new Map([[change.id, change.newName]]), names);
        const common = this.api.mergeSnapX(previous, byVm, projected, this.flags, flags);
        const bySource = this.api.renameHeaders(common, names, new Map([[change.id, change.newName]]));
        this.pauseForReview(new SyncConflict(bySource, common), local, remote, projected);
      }
      merged = this.api.mergeSnapX(previous, draft, projected, this.flags, flags);
    } catch (e) {
      if (e instanceof SyncConflict || !/同步冲突/.test(e.message)) throw e;
      const issue = alternatives(this.api, previous, draft, projected, this.flags, flags);
      if (!issue.identical) this.pauseForReview(issue, local, remote, projected);
      merged = issue.source;
    }
    this.write(merged);
    this.record(projected);
    return merged;
  }
  async flush() {
    clearTimeout(this.delay);
    this.delay = undefined;
    if (!this.attached || this.model.isDisposed()) return;
    if (this.pending) {
      await this.pending.catch(() => {});
      if (!this.active) return;
      return this.flush();
    }
    this.pending = Promise.resolve()
      .then(async () => {
        const code = this.merge();
        if (!this.hasValidSource || code !== this.synced) {
          const error = SnapXDiagnostics.sourceError(code, false, this.vm);
          if (error) throw error;
          if (!Bridge.parseTargetSections(code).length) throw Error('需要舞台或角色声明');
          this.report('编译中…');
          await Bridge.applyDslToProject(this.vm, code, {
            previous: this.synced || undefined,
            initial: this.initial,
          });
          if (!this.active) return;
          this.record(code);
          this.vm.emitWorkspaceUpdate();
        }
        if (this.active) this.report('已同步');
      })
      .catch((e) => {
        if (this.active) this.report(e instanceof SyncConflict ? e.message : '草稿 · ' + e.message);
        throw e;
      })
      .finally(() => {
        this.pending = undefined;
      });
    return this.pending;
  }
}

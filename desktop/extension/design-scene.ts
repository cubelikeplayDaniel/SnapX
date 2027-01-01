// Track the design projection separately from mutable VM state. A run, including
// one started from a hat rather than the green flag, must not change saved defaults.
const runtimeFields = [
  'x',
  'y',
  'direction',
  'rotationStyle',
  'draggable',
  'size',
  'visible',
  'currentCostume',
  'volume',
  'layerOrder',
  'tempo',
  'videoState',
  'videoTransparency',
];
const key = (t: any) => (t.isStage ? null : t.name);
const originals = (vm: any) => vm.runtime.targets.filter((t: any) => t.isOriginal !== false);
const identity = (t: any) => (t.isStage ? null : t.getName());
const same = (a: any, b: any) => JSON.stringify(a) === JSON.stringify(b);
export class DesignScene {
  readonly before: any;
  private saved: any;
  private last: any;
  private ids: string[];
  private readonly first: string[];
  private played = false;
  private running = false;
  // PROJECT_START is the last point before the flag scripts can change the
  // scene. RUN_START also fires for other hats and can arrive after they ran.
  private onFlag = () => {
    if (!this.running) this.beforeFlag?.();
    this.atStart();
  };
  private atStart = () => {
    this.running = true;
    this.played = true;
  };
  private onStop = () => {
    // Green flag also calls stopAll before starting; don't swallow an edit made while idle.
    if (this.running) this.atEnd();
  };
  private atEnd = () => {
    if (!this.running) return;
    this.running = false;
    this.capture(false);
  };
  private readonly external = new Map<string, Set<string>>();
  private readonly originalAssets = new Set<string>();
  constructor(
    private vm: any,
    imported = false,
    private readonly beforeFlag?: () => void,
  ) {
    if (imported)
      for (const t of originals(vm)) {
        // The backing archive owns these values. Do not serialize millions of
        // list entries through the renderer, context bridge and IPC on every edit.
        const keys = new Set<string>();
        for (const [id, v] of Object.entries<any>(t.variables)) {
          if (
            v.type === 'list' &&
            Array.isArray(v.value) &&
            (v.value.length > 100000 || v.value.some((x: any) => typeof x === 'string' && x.length > 1000000))
          )
            keys.add(id);
        }
        if (keys.size) this.external.set(t.id, keys);
      }
    this.before = this.saved = this.last = this.project();
    if (imported)
      for (const t of this.before.targets)
        for (const media of [...t.costumes, ...t.sounds])
          this.originalAssets.add(media.assetId + '.' + media.dataFormat);
    this.ids = this.first = this.idsFor(this.before);
    vm.on('PROJECT_START', this.onFlag);
    vm.on('PROJECT_RUN_START', this.atStart);
    vm.on('PROJECT_RUN_STOP', this.atEnd);
    // The VM forwards RUN_STOP but not the explicit Stop button event. Capture
    // the last animated pose before a user can immediately edit a coordinate.
    vm.runtime.on('PROJECT_STOP_ALL', this.onStop);
  }
  newAssets() {
    const added = new Map<string, Uint8Array>();
    for (const { fileName, fileContent } of this.vm.serializeAssets()) {
      if (!this.originalAssets.has(fileName)) added.set(fileName, fileContent);
    }
    return Array.from(added);
  }
  // A read-only serialization view. Never swap live list values, even during save.
  private project() {
    const runtime = Object.create(this.vm.runtime);
    runtime.targets = originals(this.vm).map((t: any) => {
      const keys = this.external.get(t.id);
      if (!keys?.size) return t;
      const view = Object.create(t);
      view.toJSON = () => {
        const data = t.toJSON(),
          variables = { ...data.variables };
        for (const id of keys)
          if (variables[id]?.type === 'list') variables[id] = { ...variables[id], value: null };
        return { ...data, variables };
      };
      return view;
    });
    return JSON.parse(this.vm.toJSON.call({ runtime }, undefined, { allowOptimization: false }));
  }
  private idsFor(scene: any) {
    const targets = originals(this.vm);
    return scene.targets.map((t: any) => targets.find((actual: any) => identity(actual) === key(t))?.id);
  }
  dispose() {
    this.vm.removeListener('PROJECT_START', this.onFlag);
    this.vm.removeListener('PROJECT_RUN_START', this.atStart);
    this.vm.removeListener('PROJECT_RUN_STOP', this.atEnd);
    this.vm.runtime.removeListener('PROJECT_STOP_ALL', this.onStop);
  }
  capture(manual: boolean, declared?: { id: string; previous: any; next: any }) {
    if (declared && this.external.has(declared.id)) {
      const target = this.vm.runtime.getTargetById(declared.id);
      for (const id of this.external.get(declared.id)!) {
        const name = target?.variables[id]?.name;
        const spec = declared.next.lists?.find((s: any) => s.name === name);
        if (
          spec &&
          !same(
            spec,
            declared.previous?.lists?.find((s: any) => s.name === name),
          )
        )
          this.external.get(declared.id)!.delete(id);
      }
    }
    const scene = this.project(),
      ids = this.idsFor(scene);
    const after = {
      ...scene,
      targets: scene.targets.map((t: any, i: number) => {
        const idx = this.ids.indexOf(ids[i]);
        if (idx < 0) return t;
        const orig = this.saved.targets[idx],
          last = this.last.targets[idx],
          result = { ...t };
        const change = declared?.id === ids[i] ? declared : undefined;
        for (const k of runtimeFields) {
          const deliberate =
            change && change.next[k] !== undefined && !same(change.previous?.[k], change.next[k]);
          if (!deliberate && (!manual || this.running || same(t[k], last[k]))) result[k] = orig[k];
        }
        for (const field of ['variables', 'lists']) {
          result[field] = { ...t[field] };
          for (const [id, v] of Object.entries<any>(t[field] || {})) {
            const old = orig[field]?.[id];
            if (!old) continue;
            const spec = change?.next[field]?.find((s: any) => s.name === v[0]);
            const prior = change?.previous?.[field]?.find((s: any) => s.name === v[0]);
            if (spec && !same(spec, prior)) continue;
            if (this.played || !manual || same(v, last[field]?.[id])) {
              const tuple = v.slice();
              tuple[1] = old[1];
              result[field][id] = tuple;
            }
          }
        }
        return result;
      }),
    };
    if (this.played && scene.monitors)
      after.monitors = scene.monitors.map((m: any) => {
        const old = this.saved.monitors?.find((v: any) => v.id === m.id);
        if (!old) return m;
        // A show/hide-variable script is runtime state, not a design edit.
        // Keep later user toggles even after a run.
        const prev = this.last.monitors?.find((v: any) => v.id === m.id);
        const changedByUser = manual && !this.running && m.visible !== prev?.visible;
        return { ...m, value: old.value, visible: changedByUser ? m.visible : old.visible };
      });
    const changed = !same(after, this.saved);
    this.last = scene;
    this.saved = after;
    this.ids = ids;
    return changed;
  }
  // The compiler caches [x,y,size,direction] by VM object. Project the design
  // values back into that cache without mixing in an animated sprite's position.
  projectInitial(initial: WeakMap<object, unknown>) {
    for (const target of originals(this.vm)) {
      if (target.isStage) continue;
      const t = this.saved.targets[this.ids.indexOf(target.id)];
      if (t) initial.set(target, [t.x ?? 0, t.y ?? 0, t.size ?? 100, t.direction ?? 90]);
    }
  }
  get delta() {
    return {
      before: this.before,
      after: this.saved,
      links: this.ids.map((id) => {
        const before = this.first.indexOf(id);
        return {
          before,
          name: before < 0 ? undefined : key(this.before.targets[before]),
          external: Array.from(this.external.get(id) || []),
        };
      }),
    };
  }
}
export { originals, identity };

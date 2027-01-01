// New Scratch runtime, storage and drawing surface. Never flag, pause or load the user's VM.
type Step = { key?: string; down?: boolean; x?: number; y?: number; waitMs?: number; capture?: boolean };
function send(vm: any, s: Step, width: number, height: number) {
  if (s.key) {
    const aliases: Record<string, string> = {
      space: ' ',
      left: 'ArrowLeft',
      right: 'ArrowRight',
      up: 'ArrowUp',
      down: 'ArrowDown',
      enter: 'Enter',
    };
    const key = aliases[s.key.toLowerCase()] || s.key;
    const codes: Record<string, number> = {
      ArrowLeft: 37,
      ArrowUp: 38,
      ArrowRight: 39,
      ArrowDown: 40,
      Enter: 13,
    };
    vm.postIOData('keyboard', {
      key,
      keyCode: codes[key] ?? key.toUpperCase().charCodeAt(0),
      isDown: s.down,
    });
  } else if (s.x !== undefined && s.y !== undefined) {
    vm.postIOData('mouse', {
      x: s.x + width / 2,
      y: height / 2 - s.y,
      canvasWidth: width,
      canvasHeight: height,
      ...(s.down === undefined ? {} : { isDown: s.down }),
    });
  }
}
function inspect(vm: any, elapsed: number, shot: boolean) {
  const targets = vm.runtime.targets;
  const actors = targets
    .filter((t: any) => t.isOriginal !== false)
    .map((t: any) => ({
      name: t.isStage ? null : t.getName(),
      x: t.x,
      y: t.y,
      visible: t.visible,
      size: t.size,
      direction: t.direction,
      costume: t.currentCostume,
      variables: Object.values(t.variables)
        .filter((v: any) => v.type !== 'broadcast_msg')
        .slice(0, 60)
        .map((v: any) => ({
          name: v.name,
          ...(Array.isArray(v.value)
            ? (v.value.length > 12 || v.value.slice(0, 12).some((x) => typeof x === 'string' && x.length > 100)
                ? { truncated: true, originalLength: v.value.length } : {})
            : (typeof v.value === 'string' && v.value.length > 256
                ? { truncated: true, originalLength: v.value.length } : {})),
          value: Array.isArray(v.value)
            ? v.value.slice(0, 12).map((x) => typeof x === 'string' ? x.slice(0, 100) : x)
            : typeof v.value === 'string'
              ? v.value.slice(0, 256)
              : v.value,
        })),
    }));
  let png: string | undefined;
  if (shot) {
    vm.renderer.requestSnapshot((url: string) => {
      png = url.split(',')[1];
    });
    vm.renderer.draw();
    if (!png) throw Error('舞台截图失败');
  }
  return { elapsed, actors, clones: targets.length - actors.length, threads: vm.runtime.threads.length, png };
}
export async function runCopy(
  live: any,
  content: ArrayBuffer,
  compile: (vm: any) => Promise<void>,
  steps: Step[],
) {
  const vm = new live.constructor();
  const canvas = document.createElement('canvas');
  const width = live.runtime.stageWidth || 480,
    height = live.runtime.stageHeight || 360;
  canvas.width = width;
  canvas.height = height;
  const renderer = new live.renderer.constructor(canvas);
  // Renderer.pick reads client dimensions. A detached canvas has zero width.
  canvas.style.cssText =
    'position:fixed;left:-20000px;top:0;opacity:0;pointer-events:none;width:' +
    width +
    'px;height:' +
    height +
    'px';
  canvas.setAttribute('aria-hidden', 'true');
  document.body.append(canvas);
  try {
    vm.attachStorage(new live.runtime.storage.constructor());
    vm.attachRenderer(renderer);
    vm.setStageSize(width, height);
    // Bitmap costumes require the same V2 adapter as the main Scratch VM.
    // Construct a fresh adapter from the live runtime's implementation so the
    // isolated VM uses the exact bundled adapter without sharing mutable state.
    const liveBitmapAdapter = live.runtime?.v2BitmapAdapter;
    if (!liveBitmapAdapter || typeof liveBitmapAdapter.constructor !== 'function') {
      throw Error('工作台未提供 V2 位图适配器，无法试跑位图造型');
    }
    const bitmapAdapter = new liveBitmapAdapter.constructor();
    bitmapAdapter.setStageSize?.(width, height);
    vm.attachV2BitmapAdapter(bitmapAdapter);
    vm.setFramerate(live.runtime.frameLoop?.framerate || 30);
    await vm.loadProject(content);
    await compile(vm);
    vm.start();
    vm.greenFlag();
    const frames: any[] = [];
    const start = performance.now();
    if (!steps.length) steps = [{ waitMs: 250 }];
    for (const [i, s] of steps.entries()) {
      send(vm, s, width, height);
      await new Promise((resolve) => setTimeout(resolve, s.waitMs ?? 0));
      frames.push(inspect(vm, Math.round(performance.now() - start), !!s.capture || i === steps.length - 1));
    }
    return { width, height, frames };
  } finally {
    vm.stopAll();
    vm.quit();
    vm.clear?.();
    renderer.gl?.getExtension('WEBGL_lose_context')?.loseContext();
    canvas.remove();
  }
}

// The Scratch GUI sends viewport coordinates (DOMRect); Scratch Render uses
// unzoomed CSS client pixels. Adapt only the desktop renderer's hit testing.
// Re-read the rectangle at pick time: Theia splitters, small stage and full screen
// all change the ratio without necessarily replacing the WebGL canvas.
const fitted = new WeakSet<object>();
export function bindStageGeometry(renderer: any) {
  if (fitted.has(renderer)) return;
  const canvas: HTMLCanvasElement = renderer.canvas || renderer.gl.canvas;
  const pick = renderer.pick.bind(renderer);
  renderer.pick = (x: number, y: number, w?: number, h?: number, ids?: number[]) => {
    const box = canvas.getBoundingClientRect();
    if (!box.width || !box.height || !canvas.clientWidth || !canvas.clientHeight) return -1;
    const sx = canvas.clientWidth / box.width,
      sy = canvas.clientHeight / box.height;
    return pick(
      x * sx,
      y * sy,
      w === undefined ? undefined : w * sx,
      h === undefined ? undefined : h * sy,
      ids,
    );
  };
  fitted.add(renderer);
}

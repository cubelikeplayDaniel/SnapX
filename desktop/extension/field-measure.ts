// Chromium gives SVG text a length of zero (or stale pre-font width) in hidden/switching subtrees.
// Theia parks both the workspace and the flyout independently. Measure failed/under-sized reads in
// the exact desktop font before Blockly positions dropdown arrows and aligns inputs.
function estimateMinWidth(text: string): number {
  let min = 0;
  for (const ch of text) {
    // CJK characters at 12pt (~16px) are ~14–16px wide; Latin chars are at least ~5px wide.
    min += /[\u2e80-\u9fff\uff00-\uffef]/.test(ch) ? 10 : 4;
  }
  return Math.max(4, min);
}
export function installFieldMeasure(blocks: any) {
  const field = blocks?.Field;
  if (!field?.getCachedWidth || field.getCachedWidth === installed) return;
  const original = field.getCachedWidth;
  const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
  svg.classList.add('sx-blocks', 'sx-text-ruler');
  svg.setAttribute('aria-hidden', 'true');
  const widths = new Map<string, number>();
  const clear = () => {
    widths.clear();
    svg.remove();
  };
  installed = field.getCachedWidth = function (text: SVGTextElement) {
    const content = text?.textContent || '';
    const trimmed = content.trim();
    const measured = original.call(this, text);
    if (!trimmed) return measured;
    const minReasonable = estimateMinWidth(trimmed);
    if (measured >= minReasonable) return measured;
    const key = (text.getAttribute('class') || '') + '\n' + (text.getAttribute('style') || '') + '\n' + content;
    const known = widths.get(key);
    if (known !== undefined && known >= minReasonable) return known;
    if (!svg.isConnected) {
      document.body.append(svg);
      queueMicrotask(clear);
    }
    const node = text.cloneNode(true) as SVGTextElement;
    node.removeAttribute('id');
    svg.replaceChildren(node);
    let width = 0;
    try { width = node.getComputedTextLength(); } catch { width = 0; }
    if (width >= minReasonable) {
      widths.set(key, width);
      if (field.cacheWidths_) {
        const bKey = content + '\n' + (text.className?.baseVal || '');
        field.cacheWidths_[bKey] = width;
      }
      return width;
    }
    return Math.max(measured, width, minReasonable);
  };
}
let installed: unknown;

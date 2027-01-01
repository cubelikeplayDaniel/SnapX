// Scratch Paint listens on document even after its portal is hidden. Monaco's
// EditContext is a div, so Paint's input/textarea exemption is insufficient.
module.exports = source => {
  const anchor = 'handleKeyPress (event) {';
  if (source.split(anchor).length !== 2) throw Error('Review Scratch Paint shortcut scope');
  return source.replace(anchor, anchor + `
            const owner = event.target instanceof Element && event.target.closest('[id="snapx.costumes"]');
            if (!owner || !owner.getClientRects().length || event.defaultPrevented ||
                event.isComposing || event.keyCode === 229 || event.target.isContentEditable ||
                event.target.closest('.monaco-editor, [role="textbox"]')) return;`);
};

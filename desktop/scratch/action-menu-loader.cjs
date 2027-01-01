// Desktop slots use CSS zoom. Render fixed-position tooltips outside the
// scaled slots so their viewport coordinates also avoid overflow clipping.
// The existing project overlay root retains the desktop theme variables.
module.exports = function (source) {
  if (this.resourcePath.endsWith('.css')) {
    // A fixed box at its previous off-screen position can shrink-wrap after a
    // window resize. Keep short menu labels measurable before positioning.
    return source + '\n.tooltip { white-space: nowrap; }\n';
  }
  const opening = source.match(/<ReactTooltip\b/g) || [];
  const closing = source.match(/place=\{tooltipPlace \|\| 'left'\}\s*\/>/g) || [];
  if (opening.length !== 2 || closing.length !== 2)
    throw Error('Review desktop ActionMenu tooltip adapter: expected main and secondary tooltips');
  return (
    "import {createPortal as sxTooltipPortal} from 'react-dom';\n" +
    source
      .replace(/<ReactTooltip\b/g, '{sxTooltipPortal(<ReactTooltip')
      .replace(
        /(place=\{tooltipPlace \|\| 'left'\}\s*\/>)/g,
        '$1, document.getElementById("sx-project-root"))}',
      )
  );
};

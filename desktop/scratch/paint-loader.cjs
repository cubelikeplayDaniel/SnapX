// TurboWarp lazily initializes Paint on tab 1, which is SnapX source in this fork.
// Theia can mount the costume portal first, including on layout restore. Register
// the real reducer when creating the desktop store, before mounting any portal.
module.exports = source => {
  const expected = "const {ScratchPaintReducer} = require('./tw-scratch-paint');";
  if (source.split(expected).length !== 2) throw Error('Review Scratch Paint store initialization');
  return source.replace(expected, "const {ScratchPaintReducer} = require('scratch-paint');");
};

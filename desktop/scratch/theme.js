// Use Scratch 3's own category palette, including the original extension colours.
const { BLOCKS_THREE, GUI_DARK, ACCENT_PURPLE, Theme } = require('../../../SnapX/scratch-gui/src/lib/themes');
const { themeInitialState } = require('../../../SnapX/scratch-gui/src/reducers/theme');

if (themeInitialState.theme.blocks === BLOCKS_THREE) {
  themeInitialState.theme = new Theme(ACCENT_PURPLE, GUI_DARK, BLOCKS_THREE);
}

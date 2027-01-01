// Only the project store and the Scratch components. No webpage shell, router or second editor.
const React = require('../../../SnapX/scratch-gui/node_modules/react');
const ReactDOM = require('../../../SnapX/scratch-gui/node_modules/react-dom');
// format-message mutates translation entries into { message, format } objects on lookup.
// Clone each locale map passed to setup() so Redux state.locales.messages keeps strings
// for Blocks.propTypes (avoids messages.pen.categoryName object PropTypes errors).
const formatMessage = require('../../../SnapX/scratch-gui/node_modules/format-message');
if (typeof formatMessage.setup === 'function' && !formatMessage.setup.__sxCloned) {
  const originalSetup = formatMessage.setup.bind(formatMessage);
  const wrappedSetup = function (opt) {
    if (opt && opt.translations && typeof opt.translations === 'object') {
      const cloned = {};
      for (const [locale, map] of Object.entries(opt.translations)) {
        cloned[locale] = map && typeof map === 'object' ? { ...map } : map;
      }
      return originalSetup({ ...opt, translations: cloned });
    }
    return originalSetup(opt);
  };
  wrappedSetup.__sxCloned = true;
  formatMessage.setup = wrappedSetup;
}
// Install before app-state-hoc constructs the shared Redux state.
require('./theme');
const withStore = require('../../../SnapX/scratch-gui/src/lib/app-state-hoc.jsx').default;
const GUI = require('../../../SnapX/scratch-gui/src/containers/gui.jsx').default;
const sync = require('../../../SnapX/scratch-gui/src/lib/snapx/snapx-sync');
const renderer = require('../../../SnapX/scratch-gui/node_modules/react-modal');
const App = withStore(GUI);
window.sxComponents = {
  sync,
  mount(root) {
    renderer.setAppElement(root);
    ReactDOM.render(
      React.createElement(App, {
        basePath: '/',
        canSave: false,
        canUseCloud: false,
        enableCommunity: false,
        isPlayerOnly: false,
        isFullScreen: false,
        projectId: '0',
      }),
      root,
    );
  },
};

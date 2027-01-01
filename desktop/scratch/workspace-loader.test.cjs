// Exercise the exact adapter installed in the desktop GUI. A layout event is
// not a drag. Keep genuine drags, history replay and detached notes working.
const test = require('node:test');
const assert = require('node:assert/strict');
const loader = require('./workspace-loader.cjs');

test('attached bubble layout is not a user move; drags, undo and edits survive reload', () => {
  const source = loader(`class Blocks {
    attachVM () {
      this.workspace.addChangeListener(this.props.vm.blockListener);
    }
    update(dom) {
      this.workspace.removeChangeListener(this.props.vm.blockListener);
      this.ScratchBlocks.Xml.clearWorkspaceAndLoadFromXml(dom, this.workspace);
      this.workspace.addChangeListener(this.props.vm.blockListener);
    }
  }`);
  const vm = { editingTarget: { comments: { a: { blockId: 'block' }, b: { blockId: null } } } };
  const events = [],
    listeners = new Set();
  vm.blockListener = (e) => events.push(e);
  const view = new (Function('document', 'return ' + source)({ querySelector: () => null }))();
  view.props = { vm };
  view.ScratchBlocks = {
    Events: { disable() {}, enable() {} },
    Xml: {
      clearWorkspaceAndLoadFromXml() {
        assert.equal(listeners.size, 0);
      },
    },
  };
  view.workspace = {
    addChangeListener: (fn) => listeners.add(fn),
    removeChangeListener: (fn) => listeners.delete(fn),
  };
  view.attachVM();
  view.update({ querySelectorAll: () => [] });
  assert.equal(listeners.size, 1);
  const [send] = listeners;
  const move = { type: 'comment_move', commentId: 'a', recordUndo: false, group: '' };
  send(move);
  send(move);
  assert.equal(events.length, 0);
  const actions = [
    { ...move, commentId: 'b' },
    { ...move, group: 'drag', recordUndo: true },
    { ...move }, // undo
    { ...move }, // redo
    { ...move, type: 'comment_change' },
    { type: 'move', blockId: 'block', recordUndo: true },
  ];
  for (const e of actions) send(e);
  assert.deepEqual(events, actions);
  view.update({ querySelectorAll: () => [] });
  assert.equal(listeners.size, 1);
  send(move);
  assert.deepEqual(events, actions);
  send({ ...move, recordUndo: true });
  send(move);
  assert.deepEqual(events.slice(-2), [{ ...move, recordUndo: true }, move]);
});

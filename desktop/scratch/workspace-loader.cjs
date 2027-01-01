// ScratchBlocks queues change events, so detaching the VM listener for the
// synchronous load is insufficient. Don't replay the UI's normalization of
// missing sockets and orphan shadows as user edits after reattaching it.
// Legacy exporters sometimes wrote a primitive shadow in a Boolean socket. One
// incompatible connection aborts Blockly's entire XML import. Skip only the
// impossible placeholder in the display copy, never edit the actual VM graph.
function prepareDisplay(dom) {
  const omitted = [];
  for (const input of dom.querySelectorAll(
    'value[name="CONDITION"], value[name="OPERAND"], value[name="OPERAND1"], value[name="OPERAND2"], block[type="procedures_call"] > value',
  )) {
    const owner = input.parentNode,
      kind = owner.getAttribute('type');
    const name = input.getAttribute('name');
    let booleanArgument = false;
    if (kind === 'procedures_call') {
      const mutation = Array.from(owner.children).find((n) => n.localName === 'mutation');
      if (!mutation) continue;
      let ids;
      try {
        ids = JSON.parse(mutation.getAttribute('argumentids'));
      } catch {
        continue;
      }
      const types = (mutation.getAttribute('proccode') || '').match(/%[bsn]/g) || [];
      booleanArgument =
        Array.isArray(ids) && ids.length === types.length && types[ids.indexOf(name)] === '%b';
    }
    if (
      !(
        booleanArgument ||
        (name === 'CONDITION' &&
          [
            'control_if',
            'control_if_else',
            'control_wait_until',
            'control_repeat_until',
            'control_while',
          ].includes(kind)) ||
        (kind === 'operator_not' && name === 'OPERAND') ||
        (['operator_and', 'operator_or'].includes(kind) && ['OPERAND1', 'OPERAND2'].includes(name))
      )
    )
      continue;
    const shadow = Array.from(input.children).find(
      (node) =>
        node.localName === 'shadow' &&
        [
          'text',
          'math_number',
          'math_integer',
          'math_whole_number',
          'math_positive_number',
          'math_angle',
        ].includes(node.getAttribute('type')),
    );
    if (!shadow) continue;
    omitted.push(kind + ' · ' + owner.getAttribute('id') + ' · ' + name);
    input.removeChild(shadow);
    if (!input.children.length) owner.removeChild(input);
  }
  const bar = document.querySelector('.sx-blocks .sx-viewbar');
  if (!bar) return;
  let notice = bar.querySelector('.sx-legacy-input');
  if (!omitted.length) {
    if (notice) notice.remove();
    return;
  }
  if (!notice) {
    notice = document.createElement('span');
    notice.className = 'sx-legacy-input';
    bar.appendChild(notice);
  }
  notice.textContent = omitted.length + ' 个条件输入未显示';
  notice.title = '旧工程的条件槽含文本或数字，画布无法显示，原数据已保留：\n' + omitted.join('\n');
}
module.exports = (source) => {
  const call = 'this.ScratchBlocks.Xml.clearWorkspaceAndLoadFromXml(dom, this.workspace);';
  if (source.split(call).length !== 2) throw Error('Review Scratch workspace import boundary');
  // A fresh workspace has no history. Before the first edit, Scratch can
  // still publish queued anchor adjustments with recordUndo=false. Ignore
  // those for attached comments only. Once edited, an identical move can
  // be undo/redo, so forward it as usual. Reset on each workspace reload.
  const listener = 'this.props.vm.blockListener';
  const attach = '    attachVM () {';
  if (source.split(listener).length !== 4 || source.split(attach).length !== 2)
    throw Error('Review Scratch comment event boundary');
  source = source.replaceAll(listener, 'this.sxBlockListener').replace(attach, () => attach + `
        this.sxBlockListener = event => {
            if (this.sxFreshWorkspace && event.type === 'comment_move' && !event.group &&
                event.recordUndo === false) {
                const target = this.props.vm.editingTarget;
                const comment = target && target.comments && target.comments[event.commentId];
                if (comment && comment.blockId) return;
            }
            if (event.recordUndo && event.type !== 'ui') this.sxFreshWorkspace = false;
            this.props.vm.blockListener(event);
        };`);
  return source.replace(
    call,
    [
      'this.sxFreshWorkspace = true;',
      'this.ScratchBlocks.Events.disable();',
      'try {',
      '(' + prepareDisplay.toString() + ')(dom);',
      call,
      '} finally { this.ScratchBlocks.Events.enable(); }',
    ].join('\n'),
  );
};

// The Theia panel may be parked while Scratch mounts the monitor. A zero
// rectangle is rejected, leaving all later resizes without a registered ID.
module.exports = (source) => {
  const replace = (anchor, next) => {
    if (source.split(anchor).length !== 2) throw Error('Review monitor lifecycle: ' + anchor);
    source = source.replace(anchor, () => next);
  };
  replace(
    'componentDidMount () {',
    `componentDidMount () {
  const measure = () => {
    if (!this.sxMonitorObserver || !this.element || !this.element.offsetWidth || !this.element.offsetHeight) return;
    if (!this.sxRegistered) {
      this.sxRegistered = true;
      this.sxRegisterMonitor();
    } else if (this.props.draggable) {
      this.props.resizeMonitorRect(this.props.id, this.element.offsetWidth, this.element.offsetHeight);
    }
  };
  this.sxMonitorObserver = new ResizeObserver(measure);
  this.sxMonitorObserver.observe(this.element);
  measure();
 }
 sxRegisterMonitor () {`,
  );
  // The observer covers both layout changes and reattaching a hidden panel.
  const start = source.indexOf('    componentDidUpdate () {');
  const end = source.indexOf('    componentWillUnmount () {');
  if (start < 0 || end <= start || !source.slice(start, end).includes('this.props.resizeMonitorRect('))
    throw Error('Review monitor resize');
  source = source.slice(0, start) + source.slice(end);
  replace(
    'componentWillUnmount () {',
    `componentWillUnmount () {
  this.sxMonitorObserver.disconnect();
  this.sxMonitorObserver=null;
  if(!this.sxRegistered) return;`,
  );
  return source;
};

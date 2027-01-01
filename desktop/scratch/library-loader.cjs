// Scratch's web tab strip is absent in Studio. In particular an asynchronous
// sprite import must not unmount the costume/sound portal the user is editing.
module.exports = function (source) {
  const replace = (before, after) => {
    if (source.split(before).length !== 2) throw Error('Review library adapter: ' + this.resourcePath);
    return source.replace(before, () => after);
  };
  if (this.resourcePath.endsWith('/sprite-library.jsx')) {
    return replace('this.props.onActivateBlocksTab();', '// Theia owns the selected editor tab.');
  }
  // The VM may substitute a fallback sound when the asset is missing. Resolve
  // the library item before committing to the originally selected target.
  return replace(
    `this.props.vm.addSound(vmSound).then(() => {
            this.props.onNewSound();
        });`,
    `const vm = this.props.vm;
        const target = vm.editingTarget;
        const storage = vm.runtime.storage;
        const [assetId, format] = vmSound.md5.split('.');
        Promise.resolve().then(() => storage.load(storage.AssetType.Sound, assetId, format))
            .then(asset => {
                if (!asset || !asset.data || !asset.data.length) throw Error('missing sound');
                if (!target || vm.runtime.getTargetById(target.id) !== target) return;
                vmSound.asset = asset;
                return vm.addSound(vmSound, target.id).then(() => {
                    if (vm.editingTarget === target) this.props.onNewSound();
                });
            }).catch(() => {
                window.sxComponents.reportError('未能添加声音「' + vmSound.name + '」。请检查网络后重试，或从本机上传声音。');
            });`,
  );
};

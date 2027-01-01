import JSZip from 'jszip';

export const restoreLayers = (bytes, layers, initializeMonitors = false) => {
    if (!layers && !initializeMonitors) return bytes;
    const scene = JSON.parse(new TextDecoder().decode(bytes));
    // The VM serializes placeholder monitor values before the first tick.
    const owners = new Map();
    for (const target of scene.targets) {
        const owner = target.isStage ? null : target.name;
        const order = layers?.get(owner);
        if (target.layerOrder == null && Number.isInteger(order)) target.layerOrder = order;
        if (initializeMonitors) owners.set(owner, target);
    }
    if (initializeMonitors) {
        for (const monitor of scene.monitors || []) {
            const target = owners.get(monitor.spriteName ?? null);
            if (!target) continue;
            const entries = monitor.opcode === 'data_variable' ? target.variables :
                monitor.opcode === 'data_listcontents' ? target.lists : null;
            if (entries && Object.prototype.hasOwnProperty.call(entries, monitor.id)) {
                monitor.value = entries[monitor.id][1];
            }
        }
    }
    return new TextEncoder().encode(JSON.stringify(scene));
};

// Keep the VM's UTF-8 bytes: ZIP string chunking can split a surrogate pair.
export const exportSb3 = async (vm, type = 'blob', layers, initializeMonitors = false, allowOptimization = true) => {
    const files = allowOptimization ? vm.saveProjectSb3DontZip() : (() => {
        const projectJson = vm.toJSON(undefined, {allowOptimization: false});
        const out = {'project.json': new TextEncoder().encode(projectJson)};
        for (const fileDesc of vm.serializeAssets()) out[fileDesc.fileName] = fileDesc.fileContent;
        return out;
    })();
    const zip = new JSZip();
    const date = new Date(1591657163000);
    for (const [name, bytes] of Object.entries(files)) {
        const compression = /\.(json|svg|wav|ttf|otf)$/.test(name) ? 'DEFLATE' : 'STORE';
        zip.file(name, name === 'project.json' ? restoreLayers(bytes, layers, initializeMonitors) : bytes, {date, compression});
    }
    return zip.generateAsync({type, mimeType: 'application/x.scratch.sb3'});
};

// Scratch VM emits ZIP files without an archive comment. Reject incomplete exports before opening a file.
export const validateSb3 = async blob => {
    if (!blob || blob.size < 22) throw new Error('Empty SB3 export');
    const header = new DataView(await blob.slice(0, 4).arrayBuffer());
    const end = new DataView(await blob.slice(-22).arrayBuffer());
    if (header.getUint32(0, true) !== 0x04034b50 || end.getUint32(0, true) !== 0x06054b50 ||
        !end.getUint16(10, true) || end.getUint32(12, true) + end.getUint32(16, true) !== blob.size - 22) {
        throw new Error('Incomplete SB3 export');
    }
};

export const writeSb3 = async (handle, blob) => {
    await validateSb3(blob);
    const writable = await handle.createWritable();
    try {
        await writable.write(blob);
        await writable.close();
    } catch (error) {
        // A failed close may already have ended the transaction.
        try {
            await writable.abort();
        } catch (abortError) {
            // Preserve the original write error.
        }
        throw error;
    }
};

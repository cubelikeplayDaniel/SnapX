import {restoreLayers} from './safe-sb3-write.js';
/**
 * SnapX Studio .snapx 与 Scratch 3.0 (.sb3) 统一归档包打包与解包器
 * 遵循纯净分体式架构 (Pure Split Architecture)：
 * 0 extended properties, 0 non-native VM modifications.
 */

import JSZip from '@turbowarp/jszip';
import downloadBlob from '../../lib/download-blob.js';
import { SnapXAstBridge } from './snapx-ast-bridge.js';
import {SnapXDiagnostics} from './snapx-diagnostics.js';
import {parseSpriteHeader} from './snapx-sprite-header.js';
import {alignHeaderNotes, projectBlocks, renameHeaders, spriteNames} from './snapx-sync.js';

// The VM survives project switches; the stage belongs to one loaded project.
const importedLayouts = new WeakMap();
const importedSources = new WeakMap();
const importing = new WeakSet();

function decodeText(bytes, name, preserveBom = false) {
    try {
        return new TextDecoder('utf-8', {fatal: true, ignoreBOM: preserveBom}).decode(bytes);
    } catch (error) {
        throw new Error(name + '：不是有效的 UTF-8，请检查文件编码或恢复原稿');
    }
}

async function readEntry(zip, name) {
    return decodeText(await zip.file(name).async('uint8array'), name, name === 'code.snapx');
}

// Only infer boundaries between complete targets. Keep the original whitespace
// on each side of the separator; a changed gap has no unique owner.
function targetLengths(code, next, files) {
    const headers = text => Array.from(text.matchAll(/^(?:舞台|角色)[^\r\n]*$/gm))
        .filter(([line]) => /^舞台\s*\{/.test(line) || parseSpriteHeader(line));
    const before = headers(code);
    const after = headers(next);
    if (before.length !== after.length || new Set(before.map(h => h[0])).size !== before.length ||
        before.some((h, i) => h[0] !== after[i][0])) return;
    const starts = new Map(before.map((h, i) => [h.index, after[i].index]));
    const lengths = [];
    let oldStart = 0, newStart = 0;
    for (const file of files.slice(0, -1)) {
        const boundary = oldStart + file.length;
        const following = starts.get(boundary + 1);
        if (following === undefined) return;
        const gap = /\}[ \t\r\n]*$/.exec(code.slice(oldStart, boundary + 1));
        if (!gap || !next.slice(newStart, following).endsWith(gap[0])) return;
        lengths.push(following - newStart - 1);
        oldStart = boundary + 1;
        newStart = following;
    }
    lengths.push(next.length - newStart);
    return lengths;
}

async function editedLayout(imported, next, before, after) {
    const {code: original, layout} = imported;
    if (original === next) return imported;
    if (!Array.isArray(layout.files) || !globalThis.crypto?.subtle) return;
    const files = [];
    const parts = [];
    let offset = 0;
    for (const entry of layout.files) {
        if (typeof entry?.file !== 'string' || !Number.isSafeInteger(entry.length) || entry.length < 0) return;
        if (files.length && original[offset++] !== '\n') return;
        parts.push(original.slice(offset, offset + entry.length));
        offset += entry.length;
        files.push({file: entry.file, length: entry.length});
    }
    if (!files.length || offset !== original.length) return;
    // Match the CLI's UTF-16 boundaries and UTF-8 digest. Never bless a stale layout.
    const digest = async text => {
        const header = JSON.stringify(files.map(({file, length}) => [file, length]));
        const bytes = new TextEncoder().encode(header + '\0' + text);
        const hash = await globalThis.crypto.subtle.digest('SHA-256', bytes);
        return Array.from(new Uint8Array(hash), byte => byte.toString(16).padStart(2, '0')).join('');
    };
    if (await digest(original) !== layout.sha256) return;
    // Monaco has one EOL setting for the whole buffer. Compare in that space,
    // but keep the original file contents for byte-exact unchanged sections.
    const lf = text => text.replace(/\r\n/g, '\n');
    const normalized = parts.map(lf);
    const code = normalized.join('\n');
    next = lf(next);
    if (code === next) return imported;
    files.forEach((file, i) => { file.length = normalized[i].length; });
    let left = 0, right = 0;
    const limit = Math.min(code.length, next.length);
    while (left < limit && code[left] === next[left]) left++;
    while (right < limit && code[code.length-1-right] === next[next.length-1-right]) right++;
    const delta = next.length - code.length;
    let start = 0, changed;
    for (const part of files) {
        const end = start + part.length;
        if (start <= left && end >= code.length - right && part.length + delta >= 0) {
            if (changed) return; // Repeated text at a boundary allows two splits.
            changed = part;
        }
        start = end + 1;
    }
    if (changed) changed.length += delta;
    else {
        // Resolve renames by VM identity, never by guessing a target's position.
        // Header lengths can change independently of edits in other files.
        const aligned = before ? normalized.map(part => renameHeaders(part, before, after)) : normalized;
        const lengths = targetLengths(aligned.join('\n'), next, aligned);
        if (!lengths) return;
        files.forEach((part, i) => { part.length = lengths[i]; });
    }
    offset = 0;
    const restored = files.map((file, i) => {
        const text = next.slice(offset, offset + file.length);
        offset += file.length + 1;
        const crlf = parts[i].includes('\r\n') && !/(^|[^\r])\n/.test(parts[i]);
        const saved = text === normalized[i] ? parts[i] : crlf ? text.replace(/\n/g, '\r\n') : text;
        file.length = saved.length;
        return saved;
    }).join('\n');
    return {code: restored, layout: {files, sha256: await digest(restored)}};
}

// PNG checksums cover each chunk's type and payload, not its length.
const pngCrcTable = Uint32Array.from({length: 256}, (_, value) => {
    for (let bit = 0; bit < 8; bit++) value = (value >>> 1) ^ ((value & 1) ? 0xedb88320 : 0);
    return value;
});

function hasPngChunks(bytes) {
    const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
    let hasData = false;
    for (let pos = 8; pos + 12 <= bytes.length;) {
        const length = view.getUint32(pos);
        if (pos + 12 + length > bytes.length) return false;
        const end = pos + 8 + length;
        let crc = 0xffffffff;
        for (let i = pos + 4; i < end; i++) crc = (crc >>> 8) ^ pngCrcTable[(crc ^ bytes[i]) & 255];
        if ((~crc >>> 0) !== view.getUint32(end)) return false;
        const type = String.fromCharCode(...bytes.subarray(pos + 4, pos + 8));
        if (pos === 8 && (type !== 'IHDR' || length !== 13 || !view.getUint32(16) || !view.getUint32(20))) return false;
        if (type === 'IDAT' && length) hasData = true;
        if (type === 'IEND') return hasData && length === 0;
        pos += 12 + length;
    }
    return false;
}

export function checkImage(bytes, format, file) {
    let valid;
    switch (format.toLowerCase()) {
    case 'svg': {
        const text = decodeText(bytes, file).trimStart();
        const root = text.replace(/^(?:(?:<\?[\s\S]*?\?>|<!--[\s\S]*?-->|<!DOCTYPE\s+svg\b[^>]*>)\s*)+/i, '');
        valid = /^<svg(?=[\s/>])[^>]*>/.test(root) &&
            (/^<svg\b[^>]*\/>/.test(root) || /<\/svg\s*>/.test(root));
        break;
    }
    case 'png':
        valid = bytes.length >= 45 && [137,80,78,71,13,10,26,10].every((v,i)=>bytes[i] === v) &&
            hasPngChunks(bytes);
        break;
    case 'jpeg':
    case 'jpg':
        valid = bytes.length > 4 && bytes[0] === 255 && bytes[1] === 216 && bytes[2] === 255 &&
            bytes.some((v,i)=>v === 218 && bytes[i-1] === 255) &&
            bytes.some((v,i)=>v === 217 && bytes[i-1] === 255);
        break;
    default: return;
    }
    if (!valid) throw new Error(file + '：图片内容不是完整的 ' + format.toUpperCase());
}

export class SnapXArchive {
    // deserializeProject clears the live runtime before it reads the targets.
    static validateScene(scene, snapshot, filename = 'scene.json') {
        const targets = scene?.targets;
        if (!Array.isArray(targets) || targets.filter(t => t?.isStage === true).length !== 1) {
            throw new Error(`${filename}：targets 必须包含且仅包含一个舞台`);
        }
        for (const [index, target] of targets.entries()) {
            const location = `${filename}：targets[${index}]`;
            if (typeof target?.isStage !== 'boolean' || typeof target.name !== 'string' ||
                !Array.isArray(target.costumes) || !target.costumes.length || !Array.isArray(target.sounds)) {
                throw new Error(`${location} 需要舞台标记、名称、至少一个造型和声音数组`);
            }
            // These maps are optional in source-first scenes. Once present, their
            // entries must be readable before the VM disposes the previous stage.
            const record = value => value !== null && typeof value === 'object' && !Array.isArray(value);
            for (const key of ['variables', 'lists', 'comments', 'broadcasts']) {
                const entries = target[key];
                if (entries === undefined) continue;
                if (!record(entries)) throw new Error(`${location}.${key} 需要对象`);
                for (const [id, entry] of Object.entries(entries)) {
                    let valid;
                    if (key === 'comments') valid = record(entry) && typeof entry.text === 'string';
                    else if (key === 'broadcasts') valid = typeof entry === 'string';
                    else valid = Array.isArray(entry) && typeof entry[0] === 'string' && entry.length >= 2 &&
                        (key !== 'lists' || Array.isArray(entry[1]));
                    if (!valid) throw new Error(`${location}.${key}[${id}] 数据格式错误`);
                }
            }
            if (snapshot && (!target.blocks || typeof target.blocks !== 'object' || Array.isArray(target.blocks) ||
                Object.values(target.blocks).some(block => !block || typeof block !== 'object'))) {
                throw new Error(`${location} 的积木快照 blocks 无效`);
            }
        }
    }

    static async checkSb3(input) {
        const zip = input instanceof JSZip ? input : await JSZip.loadAsync(input);
        if (!zip.file('project.json')) throw new Error('SB3 缺少 project.json');
        const text = await readEntry(zip, 'project.json');
        let scene;
        try {
            scene = JSON.parse(text);
        } catch {
            throw new Error('project.json：JSON 格式错误');
        }
        SnapXArchive.validateScene(scene, true, 'project.json');
        const checked = new Set();
        for (const target of scene.targets) {
            for (const asset of [...target.costumes, ...target.sounds]) {
                const name = asset.assetId + '.' + asset.dataFormat;
                if (checked.has(name)) continue;
                const entry = zip.file(name);
                const data = entry && await entry.async('uint8array');
                if (!data?.byteLength) {
                    throw new Error(target.name + '/' + asset.name + ' 素材缺失或为空：' + name);
                }
                checkImage(data, asset.dataFormat, target.name + '/' + asset.name + '：' + name);
                checked.add(name);
            }
        }
    }

    static async readManifest(zip) {
        if (!zip.file('manifest.json')) return null;
        const text = await readEntry(zip, 'manifest.json');
        let manifest;
        try {
            manifest = JSON.parse(text);
        } catch (error) {
            throw new Error('manifest.json：JSON 格式错误');
        }
        if (!manifest || typeof manifest !== 'object' || Array.isArray(manifest)) {
            throw new Error('manifest.json：清单必须是对象');
        }
        if ('blockSnapshot' in manifest && typeof manifest.blockSnapshot !== 'boolean') {
            throw new Error('manifest.json：blockSnapshot 必须是布尔值 true 或 false');
        }
        if (manifest.blockSnapshot && !zip.file('scene.json')) {
            throw new Error('工程快照缺少 scene.json，无法恢复场景和积木');
        }
        return manifest;
    }

    static importedSource(vm, editorBlocks) {
        const saved = importedSources.get(vm.runtime.getTargetForStage());
        if (!saved) return null;
        const names = spriteNames(vm);
        const base = renameHeaders(saved.blocks, saved.names, names);
        const source = renameHeaders(saved.code, saved.names, names);
        // Only an editor can display the merged result for review before saving.
        if (editorBlocks !== undefined) return projectBlocks(base, source, editorBlocks);
        if (alignHeaderNotes(base,SnapXAstBridge.projectToDsl(vm, {compactLists: true})) !== base) {
            throw new Error('积木或场景已变化，请先打开 SnapX 标签页核对同步结果，再保存');
        }
        return source;
    }

    static sourceWithoutEditor(vm) {
        const code = SnapXArchive.importedSource(vm);
        return code === null ? SnapXAstBridge.projectToDsl(vm) : code;
    }

    /**
     * 将当前 VM 工程打包为 .snapx ZIP 归档包
     * @param {VM} vm - Scratch VM 实例
     * @param {string} dslCode - SnapX 中文 DSL 源码
     * @param {string} projectName - 项目名称
     * @returns {Promise<Blob>}
     */
    static async exportSnapX(vm, dslCode, projectName = 'SnapX Project', layers, sourceLayout, initializeMonitors = false) {
        const zip = new JSZip();

        // 1. 生成 manifest.json
        const stage = vm.runtime.getTargetForStage();
        const imported = importedLayouts.get(stage);
        const targets = (vm.runtime.targets || []).filter(target => target.isOriginal !== false);

        const manifest = {
            format: "snapx",
            blockSnapshot: true,
            sourceLayout,
            version: "3.0.0",
            title: projectName,
            stage: {
                width: vm.runtime.stageWidth || 480,
                height: vm.runtime.stageHeight || 360,
                currentCostume: stage ? stage.currentCostume : 0
            },
            sprites: targets.filter(t => !t.isStage).map(t => ({
                name: t.getName(),
                x: t.x ?? 0,
                y: t.y ?? 0,
                size: t.size ?? 100,
                direction: t.direction ?? 90,
                visible: t.visible,
                draggable: t.draggable,
                rotationStyle: t.rotationStyle,
                currentCostume: t.currentCostume
            })),
            meta: {
                generator: "SnapX Studio Pure Split Architecture",
                updatedAt: new Date().toISOString()
            }
        };

        // 先编码再压缩，避免 ZIP 字符串分块时拆开 UTF-16 代理对。
        const encoder = new TextEncoder();

        // Preserve costume order, rotation centres, sound metadata and target state.
        // Compact source omits large lists. Keep their data in the scene;
        // explicit declarations in code.snapx still override scene values.
        // 保存源码无法表达的孤立积木、旧输入槽、位置和注释。
        zip.file('scene.json', restoreLayers(encoder.encode(vm.toJSON()), layers, initializeMonitors));

        // Collect VM state before the first await: the user may switch projects while hashing.
        const assetsFolder = zip.folder("assets");
        for (const target of targets) {
            if (target.isOriginal === false) continue;
            for (const item of [...target.getCostumes(), ...target.getSounds()]) {
                const fileName = `${item.assetId}.${item.dataFormat}`;
                if (item.broken || !item.asset?.data?.byteLength) {
                    throw new Error(`${target.getName()}/${item.name} 素材未加载或已损坏：${fileName}`);
                }
                // ZIP compression is asynchronous. Copy each distinct asset once,
                // even when multiple costumes or sprites share the same bytes.
                if (!assetsFolder.file(fileName)) {
                    assetsFolder.file(fileName, new Uint8Array(item.asset.data));
                }
            }
        }

        if (!sourceLayout && imported) {
            const saved = await editedLayout(imported, dslCode, importedSources.get(stage)?.names, spriteNames(vm));
            if (saved) {
                manifest.sourceLayout = saved.layout;
                dslCode = saved.code;
            }
        }
        zip.file('manifest.json', encoder.encode(JSON.stringify(manifest, null, 2)));
        zip.file('code.snapx', encoder.encode(dslCode));
        const blob = await zip.generateAsync({ type: "blob", compression: "DEFLATE" });
        if (typeof window !== 'undefined' && typeof document !== 'undefined') {
            downloadBlob(`${projectName}.snapx`, blob);
        }
        return blob;
    }

    /**
     * 从标准 Scratch 3.0 (.sb3) ZIP 归档中安全提取 project.json 及资产文件
     * @param {File|Blob|ArrayBuffer} fileOrBuffer - 用户选择或传入的 .sb3 压缩包
     * @returns {Promise<{projectJson: object, assets: Map<string, Uint8Array>}>}
     */
    static async loadSb3(fileOrBuffer) {
        const zip = await JSZip.loadAsync(fileOrBuffer);
        const projectEntry = zip.file("project.json");
        if (!projectEntry) {
            throw new Error(".sb3 文件损坏或未包含 project.json 结构清单");
        }
        const jsonText = await projectEntry.async("string");
        const projectJson = JSON.parse(jsonText);

        const assets = new Map();
        for (const [relativePath, zipEntry] of Object.entries(zip.files)) {
            if (!zipEntry.dir && relativePath !== "project.json") {
                const assetData = await zipEntry.async("uint8array");
                assets.set(relativePath, assetData);
            }
        }

        return { projectJson, assets };
    }

    /**
     * 读取并解压 .snapx 文件
     * @param {File|Blob|ArrayBuffer} fileOrBuffer - 用户选择的 .snapx 文件或 ArrayBuffer
     * @returns {Promise<{manifest: object, code: string, assets: Map<string, Uint8Array>}>}
     */
    static async loadSnapX(fileOrBuffer) {
        const zip = await JSZip.loadAsync(fileOrBuffer);

        const manifest = (await SnapXArchive.readManifest(zip)) || {};

        let code = "";
        if (zip.file("code.snapx")) {
            code = await readEntry(zip, 'code.snapx');
        }

        const assets = new Map();
        const assetsFolder = zip.folder("assets");
        if (assetsFolder) {
            const entries = Object.keys(zip.files).filter(k => k.startsWith("assets/") && !zip.files[k].dir);
            for (let path of entries) {
                const assetData = await zip.files[path].async("uint8array");
                const fileName = path.replace("assets/", "");
                assets.set(fileName, assetData);
            }
        }

        return { manifest, code, assets };
    }

    /**
     * 将 .snapx 格式（纯文本 DSL 或 ZIP 归档包）或标准 Scratch 3.0 (.sb3) 完整加载并注入到 Scratch VM
     * 针对标准 .sb3 归档实现原生直通架构 (Native Direct Passthrough)，避免冗余的双向 AST 注入。
     * @param {File|Blob|ArrayBuffer|string} input - 输入文件、数据流或纯文本源码
     * @param {VM} vm - Scratch VM 实例
     * @returns {Promise<{success: boolean, code: string, manifest?: object}>}
     */
    static async loadSnapXIntoVm(input, vm) {
        if (!input || !vm) return { success: false, code: "" };
        return SnapXArchive.withRecovery(vm, begin => SnapXArchive.importProject(input, vm, begin));
    }

    static async withRecovery(vm, operation) {
        // Keep ownership through rollback so an older snapshot cannot overwrite a newer import.
        if (importing.has(vm)) throw new Error('正在导入或恢复工程，请稍后重试');
        importing.add(vm);
        let backup;
        const begin = async () => {
            if (backup || !vm.saveProjectSb3) return;
            const stage = vm.runtime.getTargetForStage();
            if (!stage) return;
            const editor = typeof window !== 'undefined' && window._snapxCurrentEditor?.editor;
            const selected = vm.editingTarget && {stage: vm.editingTarget.isStage, name: vm.editingTarget.getName()};
            const synced = editor && window._snapxCurrentEditor.lastSyncedCode;
            const draft = editor ? editor.getValue() : undefined;
            const data = await vm.saveProjectSb3('uint8array');
            backup = {stage, selected, synced, draft, data, source: importedSources.get(stage), layout: importedLayouts.get(stage)};
        };
        try {
            return await operation(begin);
        } catch (error) {
            if (!backup || vm.runtime.getTargetForStage() === backup.stage) throw error;
            try {
                await vm.loadProject(backup.data);
                const stage = vm.runtime.getTargetForStage();
                if (backup.source) importedSources.set(stage, backup.source);
                if (backup.layout) importedLayouts.set(stage, backup.layout);
                const target = backup.selected?.stage ? stage : vm.runtime.targets.find(t =>
                    !t.isStage && t.getName() === backup.selected?.name);
                if (target) vm.setEditingTarget(target.id);
                if (typeof window !== 'undefined' && backup.draft !== undefined) {
                    window._snapxCurrentEditor?.restoreImportDraft(backup.synced, backup.draft);
                }
                vm.renderer?.draw();
            } catch (restoreError) {
                throw new Error(`导入失败：${error.message || error}；恢复失败：${restoreError.message || restoreError}`);
            } finally {
                const editor = typeof window !== 'undefined' && window._snapxCurrentEditor?.editor;
                if (editor && backup.draft !== undefined && editor.getValue() !== backup.draft) editor.setValue(backup.draft);
            }
            throw error;
        } finally {
            importing.delete(vm);
        }
    }

    static prepareSource(code, snapshot = false) {
        const prepared = SnapXAstBridge.lowerSource(code);
        const error = SnapXDiagnostics.sourceError(code, snapshot);
        if (error) throw error;
        const sections = SnapXAstBridge.parseTargetSections(code);
        SnapXAstBridge.checkTargetDeclarations(sections);
        if (!sections.length) {
            throw new Error('源码语法错误：缺少舞台或角色声明');
        }
        return prepared;
    }

    static async importProject(input, vm, begin) {

        let code = "";
        let manifest = null;
        let isZip = false;
        let isSb3NativeLoaded = false;
        let prepared;
        let previous;

        if (typeof input === 'string') {
            code = input;
        } else {
            let buffer = null;
            if (input instanceof ArrayBuffer) {
                buffer = input;
            } else if (typeof Uint8Array !== 'undefined' && input instanceof Uint8Array) {
                buffer = input.buffer.slice(input.byteOffset, input.byteOffset + input.byteLength);
            } else if (typeof Blob !== 'undefined' && input instanceof Blob) {
                buffer = await input.arrayBuffer();
            } else if (typeof File !== 'undefined' && input instanceof File) {
                buffer = await input.arrayBuffer();
            }

            if (buffer) {
                const bytes = new Uint8Array(buffer);
                // 检查 ZIP 幻数 (PK\x03\x04: 0x50 0x4B 0x03 0x04)
                if (bytes.length >= 4 && bytes[0] === 0x50 && bytes[1] === 0x4B && bytes[2] === 0x03 && bytes[3] === 0x04) {
                    isZip = true;
                    try {
                        const zip = await JSZip.loadAsync(buffer);
                        // 分支 1：标准 Scratch 3.0 (.sb3) 归档（包含 project.json 且无 code.snapx）
                        if (zip.file("project.json") && !zip.file("code.snapx")) {
                            await SnapXArchive.checkSb3(zip);
                            await begin();
                            await vm.loadProject(buffer);
                            code = SnapXAstBridge.projectToDsl(vm, {compactLists: true}) || "";
                            manifest = { format: "sb3", name: "Scratch Project" };
                            isSb3NativeLoaded = true;
                        } else if (zip.file("code.snapx")) {
                            // 分支 2：标准 .snapx 归档
                            code = await readEntry(zip, 'code.snapx');
                            manifest = await SnapXArchive.readManifest(zip);
                            if (zip.file('scene.json') && code.trim()) {
                                // Reject source errors before loadProject replaces the active stage.
                                prepared = SnapXArchive.prepareSource(code, manifest?.blockSnapshot);
                                const scene = JSON.parse(await readEntry(zip, 'scene.json'));
                                SnapXArchive.validateScene(scene, manifest?.blockSnapshot);
                                const project = new JSZip();
                                for (const target of scene.targets) {
                                    if (!manifest?.blockSnapshot) target.blocks = {};
                                    for (const asset of [...target.costumes, ...target.sounds]) {
                                        const name = `${asset.assetId}.${asset.dataFormat}`;
                                        if (project.file(name)) continue;
                                        const entry = zip.file(`assets/${name}`);
                                        const data = entry && await entry.async('uint8array');
                                        if (!data?.byteLength) {
                                            throw new Error(`${target.name}/${asset.name} 素材缺失或为空：${name}`);
                                        }
                                        checkImage(data, asset.dataFormat, target.name + '/' + asset.name + '：' + name);
                                        project.file(name, data);
                                    }
                                }
                                project.file('project.json', new TextEncoder().encode(JSON.stringify(scene)));
                                const data = await project.generateAsync({type: 'uint8array'});
                                await begin();
                                await vm.loadProject(data);
                                if (manifest?.blockSnapshot) {
                                    previous = SnapXAstBridge.projectToDsl(vm, {compactLists: true});
                                }
                            }
                        }
                    } catch (e) {
                        if (Number.isInteger(e?.line)) throw e;
                        throw new Error(`无法加载工程归档: ${e?.message || (typeof e === 'string' ? e : JSON.stringify(e))}`);
                    }
                }

                if (!isZip) {
                    code = decodeText(bytes, input.name || 'SnapX 脚本');
                }
            }
        }

        if (!code || !code.trim()) {
            throw new Error("SnapX 文件内容为空或未能成功提取有效代码");
        }

        // 分支 A：若是原生 .sb3 直通加载，VM 已经完整反序列化 Targets、Assets 与 Blocks，直接派发生命周期即可
        if (isSb3NativeLoaded) {
            if (typeof window !== 'undefined') {
                window.dispatchEvent(new CustomEvent('snapx_project_loaded', {
                    detail: { code, manifest }
                }));
            }
            if (typeof vm.emitWorkspaceUpdate === 'function') {
                try {
                    if (!vm.editingTarget && vm.runtime && vm.runtime.targets && vm.runtime.targets.length > 0) {
                        const firstNonStage = vm.runtime.targets.find(t => !t.isStage) || vm.runtime.targets[0];
                        vm.editingTarget = firstNonStage;
                    }
                    if (vm.editingTarget) {
                        vm.emitWorkspaceUpdate();
                    }
                } catch (e) {
                    // Safe in Node.js or headless environments
                }
            }
            if (vm.renderer && typeof vm.renderer.draw === 'function') {
                vm.renderer.draw();
            }
            return { success: true, code, manifest };
        }

        // Text-only projects have no scene load to trigger the preparation hook.
        if (prepared === undefined || prepared === null) {
            prepared = SnapXArchive.prepareSource(code);
            await begin();
        }
        // 分支 B：纯 DSL 代码或 .snapx 源码包，执行 AST 注入
        if (typeof vm.stopAll === 'function') vm.stopAll();
        if (previous !== code) await SnapXAstBridge.applyDslToProject(vm, code, {previous, prepared});

        const loadedStage = vm.runtime.getTargetForStage();
        if (loadedStage) {
            if (code) importedSources.set(loadedStage, {
                code, names: spriteNames(vm), blocks: SnapXAstBridge.projectToDsl(vm, {compactLists: true})
            });
            else importedSources.delete(loadedStage);
            if (manifest?.sourceLayout) importedLayouts.set(loadedStage, {code, layout: manifest.sourceLayout});
            else importedLayouts.delete(loadedStage);
        }
        // 通知 UI 和 Monaco 编辑器更新代码
        if (typeof window !== 'undefined') {
            window.dispatchEvent(new CustomEvent('snapx_project_loaded', {
                detail: { code, manifest }
            }));
        }

        if (typeof vm.emitWorkspaceUpdate === 'function') {
            try {
                if (!vm.editingTarget && vm.runtime && vm.runtime.targets && vm.runtime.targets.length > 0) {
                    const firstNonStage = vm.runtime.targets.find(t => !t.isStage) || vm.runtime.targets[0];
                    vm.editingTarget = firstNonStage;
                }
                if (vm.editingTarget) {
                    vm.emitWorkspaceUpdate();
                }
            } catch (e) {
                // Safe in Node.js or headless environments
            }
        }
        if (vm.renderer && typeof vm.renderer.draw === 'function') {
            vm.renderer.draw();
        }

        return { success: true, code, manifest };
    }
}

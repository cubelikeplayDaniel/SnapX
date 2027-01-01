// Pack media and initial values only. Runtime instructions come exclusively from src/*.snapx.
import {readFileSync, writeFileSync} from 'node:fs';
import {createHash} from 'node:crypto';
import {createRequire} from 'node:module';
import {artwork} from './art.mjs';

const local = name => new URL(name, import.meta.url);
const requireGUI = createRequire(local('../../../SnapX/scratch-gui/package.json'));
const JSZip = requireGUI('@turbowarp/jszip');
const zip = new JSZip();
const put = (name, data) => zip.file(name, data, {date: new Date('2024-01-01T00:00:00Z')});
function asset(bytes, dataFormat) {
    const assetId = createHash('md5').update(bytes).digest('hex');
    const md5ext = assetId + '.' + dataFormat;
    put(md5ext, bytes);
    return {assetId, md5ext, dataFormat};
}

// Mono 16-bit PCM chimes. Each tuple is [onset in seconds, Hz, decay in seconds].
function bell(name, notes) {
    const rate = 22050;
    const sampleCount = Math.ceil(rate * Math.max(...notes.map(([t,,d]) => t + d)));
    const wav = Buffer.alloc(44 + 2 * sampleCount);
    wav.write('RIFF'); wav.writeUInt32LE(wav.length - 8, 4);
    wav.write('WAVEfmt ', 8); wav.writeUInt32LE(16, 16);
    wav.writeUInt16LE(1, 20); wav.writeUInt16LE(1, 22);
    wav.writeUInt32LE(rate, 24); wav.writeUInt32LE(2 * rate, 28);
    wav.writeUInt16LE(2, 32); wav.writeUInt16LE(16, 34);
    wav.write('data', 36); wav.writeUInt32LE(2 * sampleCount, 40);
    for (let i = 0; i < sampleCount; i++) {
        let sample = 0;
        for (const [start, hz, length] of notes) {
            const t = i / rate - start;
            if (t < 0 || t >= length) continue;
            const phase = t * 2 * Math.PI * hz;
            const envelope = Math.min(1, t * 260) * (1 - t / length) ** 3;
            sample += envelope * (Math.sin(phase) + 0.2 * Math.sin(phase * 2.01));
        }
        wav.writeInt16LE(Math.round(sample * 9200), 44 + 2 * i);
    }
    return {name, ...asset(wav, 'wav'), rate, sampleCount, format:''};
}
const sounds = [
    bell('出海', [[0,392,.23],[.09,523,.24],[.18,659,.32]]),
    bell('叮咚', [[0,988,.15],[.065,1319,.29]]),
    bell('水花', [[0,330,.16],[.08,220,.26]]),
    bell('收帆', [[0,440,.32],[.14,392,.32],[.29,262,.52]]),
    bell('丰收', [[0,523,.28],[.1,659,.28],[.2,784,.28],[.3,1047,.52],[.32,1319,.44]])
];
const sources = Object.fromEntries(Object.keys(artwork).map(name =>
    [name, readFileSync(local('src/' + name + '.snapx'), 'utf8')]));
// Only literal initializers, with stable IDs for importing a single unit at a time.
const globals = {};
for (const [,name,value] of sources.Stage.matchAll(/^    变量: "([^"\n]+)" = (.+)$/gm)) {
    globals['bay_' + Object.keys(globals).length] = [name, JSON.parse(value)];
}
const targets = Object.entries(artwork).map(([name, art], layerOrder) => {
    const isStage = name === 'Stage';
    const costumes = Object.entries(art.costumes).map(([name,svg]) => {
        const [,w,h] = svg.match(/viewBox="0 0 (\d+) (\d+)"/);
        const [rotationCenterX,rotationCenterY] = art.pivot ?? [w/2,h/2];
        return {name, ...asset(Buffer.from(svg),'svg'), bitmapResolution:1, rotationCenterX, rotationCenterY};
    });
    return {
        isStage, name, variables:isStage ? globals : {}, lists:{}, broadcasts:{}, blocks:{}, comments:{},
        currentCostume:art.currentCostume ?? 0, costumes, sounds:isStage ? sounds : [], volume:85, layerOrder,
        ...(isStage ? {tempo:60,videoTransparency:50,videoState:'off',textToSpeechLanguage:null} : {
            visible:art.visible ?? true, x:art.x ?? 0, y:art.y ?? 0,
            size:100, direction:90, draggable:false, rotationStyle:"don't rotate"
        })
    };
});
const project = {targets, monitors:[], extensions:[], meta:{semver:'3.0.0',vm:'2.1.46',agent:'Sunset Bay'}};
put('project.json', JSON.stringify(project));
const bytes = await zip.generateAsync({type:'nodebuffer', compression:'DEFLATE'});
writeFileSync(local('sources.json'), JSON.stringify(sources,null,2) + '\n');
writeFileSync(local('starter.sb3'), bytes);
console.log(`starter.sb3: ${bytes.length} bytes, ${targets.length} targets, 0 blocks. sources.json: ${Object.keys(sources).join(', ')}`);

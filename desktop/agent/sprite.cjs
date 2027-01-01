// Build a single, script-free .sprite3. An agent may supply pixels, not an arbitrary project archive.
const fs = require('node:fs');
const path = require('node:path');
const zlib = require('node:zlib');
const { createHash } = require('node:crypto');
const PNG_SIGNATURE = '89504e470d0a1a0a';
function loadZip() {
  const bundled = path.join(__dirname, '../storage/jszip.cjs');
  return require(fs.existsSync(bundled) ? bundled : '../../../SnapX/scratch-gui/node_modules/@turbowarp/jszip');
}
function loadNativeImage() {
  if (!process.versions.electron) return null;
  try {
    const electron = require('electron');
    return electron && typeof electron === 'object' && electron.nativeImage?.createFromBuffer
      ? electron.nativeImage
      : null;
  } catch {
    return null;
  }
}
function verifyPngStructure(data) {
  if (data.length < 33 || data.subarray(0, 8).toString('hex') !== PNG_SIGNATURE)
    throw Error('请提供合法且不超过 1 MiB 的 PNG');
  let offset = 8;
  let width = 0;
  let height = 0;
  let chunkIndex = 0;
  let sawIend = false;
  while (offset < data.length) {
    if (offset + 12 > data.length) throw Error('PNG 数据已截断，缺少完整块头或校验值');
    const length = data.readUInt32BE(offset);
    const type = data.toString('ascii', offset + 4, offset + 8);
    const dataStart = offset + 8;
    const dataEnd = dataStart + length;
    const crcEnd = dataEnd + 4;
    if (length > 0x7fffffff || crcEnd > data.length) throw Error('PNG 块长度无效或数据已截断：' + type);
    const expectedCrc = data.readUInt32BE(dataEnd);
    const actualCrc = zlib.crc32(data.subarray(offset + 4, dataEnd)) >>> 0;
    if (actualCrc !== expectedCrc) throw Error('PNG 块校验失败（CRC 不匹配）：' + type);
    if (chunkIndex === 0) {
      if (type !== 'IHDR' || length !== 13) throw Error('PNG 首块必须是长度为 13 的 IHDR');
      width = data.readUInt32BE(dataStart);
      height = data.readUInt32BE(dataStart + 4);
      if (width < 1 || height < 1 || width > 1024 || height > 1024)
        throw Error('PNG 无法读取或尺寸超过 1024×1024');
    } else if (type === 'IHDR') {
      throw Error('PNG 只能包含一个 IHDR 块');
    }
    chunkIndex++;
    offset = crcEnd;
    if (type === 'IEND') {
      if (length !== 0) throw Error('PNG IEND 块长度必须为 0');
      sawIend = true;
      break;
    }
  }
  if (!sawIend) throw Error('PNG 缺少有效的 IEND 结束块');
  if (offset !== data.length) throw Error('PNG 的 IEND 结束块后存在多余数据');
  return { w: width, h: height };
}
module.exports = async function sprite({ name, png }) {
  if (typeof png !== 'string') throw Error('请提供不超过 1 MiB 的 PNG');
  const data = Buffer.from(png, 'base64');
  if (
    data.length < 33 ||
    data.length > 1024 * 1024 ||
    data.toString('base64') !== png ||
    data.subarray(0, 8).toString('hex') !== PNG_SIGNATURE
  )
    throw Error('请提供不超过 1 MiB 的 PNG');
  const { w, h } = verifyPngStructure(data);
  const nativeImage = loadNativeImage();
  if (nativeImage && nativeImage.createFromBuffer(data).isEmpty())
    throw Error('PNG 无法读取或尺寸超过 1024×1024');
  const zip = new (loadZip())();
  const assetId = createHash('md5').update(data).digest('hex'),
    md5ext = assetId + '.png';
  const target = {
    isStage: false,
    name,
    x: 0,
    y: 0,
    direction: 90,
    size: 100,
    visible: true,
    draggable: false,
    rotationStyle: 'all around',
    volume: 100,
    variables: {},
    lists: {},
    broadcasts: {},
    blocks: {},
    comments: {},
    sounds: [],
    currentCostume: 0,
    costumes: [
      {
        name: '造型1',
        dataFormat: 'png',
        assetId,
        md5ext,
        bitmapResolution: 1,
        rotationCenterX: w / 2,
        rotationCenterY: h / 2,
      },
    ],
  };
  zip.file(md5ext, data);
  zip.file('sprite.json', JSON.stringify(target));
  return zip.generateAsync({ type: 'base64' });
};

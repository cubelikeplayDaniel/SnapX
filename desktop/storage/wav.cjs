// Walk RIFF chunks: metadata and padding may precede or separate fmt and data.
function metadata(bytes,file) {
  const fail = () => { throw Error('无法读取替换后的 WAV 音频，请使用完整的 PCM 或浮点 WAV：' + file); };
  const tag = i => bytes.toString('ascii', i, i+4);
  if (bytes.length < 12 || tag(0) !== 'RIFF' || tag(8) !== 'WAVE') fail();
  const end = bytes.readUInt32LE(4)+8;
  if (end > bytes.length) fail();
  let rate, align, length;
  for (let pos=12; pos<end;) {
    if (pos+8>end) fail();
    const type=tag(pos), size=bytes.readUInt32LE(pos+4), start=pos+8;
    if (start+size>end) fail();
    if (type==='fmt ') {
      if (size<16 || rate) fail();
      let format=bytes.readUInt16LE(start);
      if (format===65534 && size>=40) format=bytes.readUInt16LE(start+24);
      if (![1,3].includes(format)) fail();
      rate=bytes.readUInt32LE(start+4); align=bytes.readUInt16LE(start+12);
      const channels=bytes.readUInt16LE(start+2), bits=bytes.readUInt16LE(start+14);
      if (!rate || !align || align!==channels*Math.ceil(bits/8)) fail();
    } else if (type==='data') {
      if (length!==undefined) fail();
      length=size;
    }
    pos=start+size+(size%2);
  }
  if (!length || !align || length%align) fail();
  return {rate,sampleCount:length/align,format:''};
}
module.exports={metadata};

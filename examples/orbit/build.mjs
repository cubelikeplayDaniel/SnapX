import {buildExample} from '../../scratch-gui/test/helpers/build-example.mjs';
const backdrop = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 480 360">
<rect width="480" height="360" fill="#081526"/>
<g fill="none" stroke="#19354b">
${[36,72,108,144].map(r=>`<circle cx="240" cy="180" r="${r}"/>`).join('')}
${Array.from({length:12},(_,i)=>`<path transform="rotate(${i*15} 240 180)" d="M96 180h288"/>`).join('')}
</g><g font-family="Arial" font-size="12" fill="#b7d3e4">
<text x="18" y="24" font-weight="bold" fill="#49eed3">ORBIT / 01</text>
<text x="460" y="24" text-anchor="end">POLAR STUDIES</text>
<text x="44" y="153">05</text><text x="44" y="184">08</text><text x="44" y="215">13</text>
<text x="18" y="341">SPACE   /   PETALS</text><text x="462" y="341" text-anchor="end">←   →   /   ROTATE</text>
</g></svg>`;
await buildExample(new URL('.',import.meta.url),'极光花谱',()=>({Stage:{costumes:{极坐标:backdrop}},
    绘图针:{costumes:{针:'<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 6 6"><circle cx="3" cy="3" r="3" fill="#49eed3"/></svg>'}}}));

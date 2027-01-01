import {buildExample} from '../../scratch-gui/test/helpers/build-example.mjs';
const grid = Array.from({length:35},(_,i)=>`<rect x="${88+i%7*44}" y="${72+Math.floor(i/7)*44}" width="40" height="40" rx="8" fill="#203953"/>`).join('');
const map = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 480 360">
<rect width="480" height="360" fill="#0e2035"/>${grid}
<circle cx="372" cy="92" r="14" fill="none" stroke="#6bf5be" stroke-width="4"/>
<path d="M258 303v16" stroke="#fff7cc" stroke-width="2"/>
<g font-family="Arial" fill="#e8f2ff" font-weight="bold">
<text x="24" y="32" font-size="18">TEN STEPS</text><text x="456" y="32" text-anchor="end" font-size="12" fill="#6bf5be">RELAY / 01</text>
<text x="240" y="55" font-size="12" text-anchor="middle">Click one orange gate to open a shortcut</text>
<text x="88" y="315" font-size="11">POWER</text>
<text x="240" y="345" text-anchor="middle" font-size="12" fill="#6bf5be">SPACE   /   SEND       •       GREEN FLAG   /   RESET</text></g></svg>`;
const robot = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 30 30"><rect x="2" y="4" width="26" height="22" rx="7" fill="#f7f9ec"/><rect x="6" y="8" width="18" height="12" rx="5" fill="#0e2035"/><path stroke="#6bf5be" stroke-width="3" d="M11 12v5m8-5v5"/></svg>`;
await buildExample(new URL('.',import.meta.url),'十步中继',()=>({Stage:{costumes:{电路:map}},
    导航:{costumes:{定位:'<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 2 2"><circle cx="1" cy="1" r="1"/></svg>'}},
    信使:{x:-132,y:-88,costumes:{信使:robot}}}));

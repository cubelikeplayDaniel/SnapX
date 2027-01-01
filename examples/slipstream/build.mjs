import {buildExample} from '../../scratch-gui/test/helpers/build-example.mjs';

const svg = (w,h,body) => `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${w} ${h}" font-family="Arial,sans-serif" font-weight="bold">${body}</svg>`;
const repeat = (n,f) => Array.from({length:n},(_,i)=>f(i)).join('');
const gradient = (id,...colors) => `<linearGradient id="${id}" x2="0" y2="1">${colors.map((c,i)=>`<stop offset="${i/(colors.length-1)}" stop-color="${c}"/>`).join('')}</linearGradient>`;
const label = (x,y,s,t,c='#eafaff') => `<text x="${x}" y="${y}" font-size="${s}" fill="${c}" text-anchor="middle">${t}</text>`;
const sky = svg(480,360,`<defs>${gradient('sky','#090e28','#232659','#865894','#fba28e','#413667','#101b3f','#07132b')}${gradient('moon','#ffd4ab','#e68187','#6f4984','#473979')}</defs>
<rect width="480" height="360" fill="url(#sky)"/>
${repeat(125,i=>`<circle cx="${(i*137)%480}" cy="${i*i%173}" r="${i%7===0?0.85:0.45}" fill="#e7ddff"/>`)}
<g transform="translate(71 103) rotate(-22)"><circle r="42" fill="url(#moon)"/>
<path d="M-39 -12Q0 2 41 -8M-41 3Q0 16 40 7M-35 21Q0 31 34 23" fill="none" stroke="#ffe2cb" stroke-opacity=".15" stroke-width="4"/>
<path fill="#ffcfba" d="M-40 -6C-160 13 160 13 40 -6C182 19 -182 19 -40 -6"/><path d="M-42 -7C-188 20 188 20 42 -7" fill="none" stroke="#ffc5a5"/></g>
<path fill="#564276" d="M0 136L40 169 62 156 109 183 138 177 207 194 290 188 348 165 369 172 423 133 433 139 480 101V216H0Z"/>
<path fill="#2d305e" d="M0 149L62 181 78 167 140 194 270 202 382 181 415 156 427 160 480 129V233H0Z"/>
<path fill="#141d40" d="M0 166L55 193 89 192 167 215 277 225 380 204 408 183 426 185 480 152V250H0Z"/>
<path fill="#0d1634" d="M0 197L97 233 197 247 332 243 480 201V286H0Z"/>`);

function ring(near) {
    if (!near) return svg(56,56,`<circle cx="28" cy="28" r="24" fill="none" stroke="#adcaff" stroke-width="3.5"/>`);
    const tint='#48ffdf';
    return svg(224,224,`<g transform="translate(112 112)" fill="none" stroke="${tint}">
    <circle r="96" stroke-width="23" opacity=".13"/><circle r="96" stroke="#13204a" stroke-width="12"/>
    <circle r="96" stroke-width="8"/><circle r="94" stroke="#faffff" stroke-width="3"/>
    ${repeat(4,i=>`<g transform="rotate(${i*90})"><path d="M-15 -104H15L0 -84Z" fill="#fffad1"/><path stroke-width="3" d="M29 -102A106 106 0 0 1 102 -29"/></g>`)}</g>`);
}
const panel = svg(480,360,`<path fill="#080f27" opacity=".92" d="M0 0H480V49H395L375 40H105L85 49H0ZM0 329H480V360H0Z"/>
${label(52,14,9,'S C O R E','#76efe1')}${label(439,14,9,'G A T E S','#76efe1')}${label(453,37,15,'/ 24')}
${label(240,16,9,'S L I P S T R E A M    /    0 1','#c1c7f8')}
${repeat(24,i=>`<rect x="${133+i*9}" y="26.5" width="7" height="5" rx="2" fill="#394363"/>`)}
${label(87,348,11,'W A S D    /    STEER')}${label(240,348,11,'X    /    BOOST','#7fffdf')}${label(390,348,11,'P    /    PAUSE')}`);
const digits = Object.fromEntries(Array.from({length:10},(_,i)=>['字'+i,svg(18,28,label(9,22,24,i))]));
function ship(boost) {
    return svg(96,100,`<defs>${gradient('hull','#ffffff','#b6d5f7','#5a71a1')}${gradient('jet',...(boost?['#fffed6','#ffad40','#fc426c']:['#ffffff','#50fdeb','#407cfa']))}</defs>
    ${repeat(2,i=>`<g transform="translate(48 50) scale(${i?-1:1} 1)">
    <path fill="url(#jet)" d="M7 8H20L14 ${boost?48:28}Z"/>
    <path fill="url(#hull)" stroke="#0a1335" stroke-width="2" d="M0 -26Q5 -23 8 -9L36 5 44 -2 42 13 18 9 14 14 0 11Z"/>
    <path fill="#fe7657" d="M20 1L36 6 43 0 41 10Z"/><path fill="#212d59" d="M5 -11L18 3 20 13H7Z"/>
    <path stroke="#89fffa" stroke-width="3" d="M9 11H18"/></g>`)}
    <path fill="url(#hull)" d="M48 24L56 52 48 67 40 52Z"/><path fill="#142249" d="M48 33L54 50 48 54 42 50Z"/><path fill="#63eaff" d="M48 36L51 47 46 44Z"/>`);
}
const banner = (title,hint) => svg(292,82,`<path fill="#090f29" fill-opacity=".91" stroke="#79eedf" d="M1 1H291L275 81H17Z"/>
${label(146,35,28,title)}${label(146,62,12,hint,'#72ffdb')}`);
await buildExample(new URL('.',import.meta.url),'星隙航线',()=>({
    Stage:{costumes:{暮海:sky}},
    投影仪:{costumes:{远环:ring(false),引导环:ring(true),面板:panel,...digits}},
    雨燕:{costumes:{巡航:ship(false),加速:ship(true)},y:-48},
    航电:{costumes:{启航:banner('SLIPSTREAM','SPACE   /   LAUNCH'),暂停:banner('PAUSED','P   /   RESUME'),归航:banner('FINISH','SPACE   /   REPLAY')},y:80}
}));

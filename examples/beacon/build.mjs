import {buildExample} from '../../scratch-gui/test/helpers/build-example.mjs';

const post = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 32 28">
<path fill="#ff5c3f" d="M13 13L0 9l4 5-4 4 14-1z"/>
<path fill="#102039" d="M9 21h5v5H8zm10 0h5l2 5h-7z"/>
<rect x="7" y="3" rx="8" width="20" height="21" fill="#fff7cf" stroke="#122842" stroke-width="2"/>
<rect x="11" y="8" rx="4" width="16" height="9" fill="#122842"/>
<path stroke="#9affdf" stroke-width="2" d="M16 10v4m7-4v4"/>
<path fill="#ff6544" d="M6 8Q10-3 24 3l2 3h5v2zM7 17h18v3H7z"/></svg>`;

function sky(i, xs, ys) {
    const [top, bottom, sun] = [['#13567b','#8de3cf','#fff2b7'],['#542c67','#ff9666','#ffd479'],
        ['#101639','#4854a1','#baffde'],['#10203b','#27747b','#fece72']][i];
    const repeat = (n, f) => Array.from({length:n}, (_,j)=>f(j)).join('');
    const light = i===1 ? 44 : 436;
    const platforms = xs.map((x,j)=>`<g transform="translate(${240+x} ${180-ys[j]})">
        <path fill="#102841" d="M-32 2H32L21 13 9 17 2 25-16 15-25 14Z"/>
        <path fill="#28516b" d="M-22 6H4L-12 13Z"/>
        <rect x="-33" width="66" height="5" rx="2" fill="${j===4?'#ffe379':'#c0ffe2'}"/>
        ${j===4?`<path fill="#fff2d2" d="M-10 0l4-43H6l4 43z"/><path fill="#ff5f45" d="M-8-11l17-8-1-9-15 7zM-13-48L0-58l13 10z"/>
        <path stroke="#122842" stroke-width="3" fill="#ffe379" d="M-7-48H7v11H-7z"/><path fill="#ffef98" opacity=".4" d="M0-43l${light>240?'-':''}90-16v32z"/>`:''}</g>`).join('');
    return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 480 360">
    <defs><linearGradient id="sky" x2="0" y2="1"><stop stop-color="${top}"/><stop offset="1" stop-color="${bottom}"/></linearGradient></defs>
    <rect width="480" height="360" fill="url(#sky)"/>
    ${repeat(55,j=>`<circle cx="${(j*137)%480}" cy="${(j*j*31)%186}" r="${j%3*.45+.35}" fill="#fff" opacity=".55"/>`)}
    <circle cx="${480-light+ (i===1?-65:65)}" cy="119" r="41" fill="${sun}" opacity=".16"/>
    <circle cx="${480-light+ (i===1?-65:65)}" cy="119" r="32" fill="${sun}"/>
    ${repeat(2,j=>`<path fill="#102840" opacity="${.18+j*.18}" d="M0 350 ${repeat(17,k=>`L${30*k} ${255+j*36-((k*43+17*j)%80)} `)}V360H0Z"/>`)}
    <path fill="#0b344d" d="M0 335${repeat(24,()=> 'q5 -5 10 0t10 0')}v28H0z"/>
    ${repeat(36,j=>`<path stroke="#64d6cf" opacity=".5" d="M${j*83%480} ${340+j*11%20}h${5+j%16}"/>`)}
    ${platforms}
    <g font-family="Arial,sans-serif" fill="#fff8e2" font-weight="bold">
    <text x="20" y="28" font-size="14">BEACON MAIL</text>
    <text x="460" y="28" text-anchor="end" font-size="13">${i===3?'DELIVERED':`0${i+1} / 03`}</text>
    <text x="240" y="351" text-anchor="middle" font-size="11">${i===3?'GREEN FLAG   /   REPLAY':'←   →    MOVE      /      SPACE    JUMP'}</text>
    ${i===3?'<text x="240" y="99" text-anchor="middle" font-size="28">03 / 03</text>':''}</g></svg>`;
}

await buildExample(new URL('.',import.meta.url),'灯塔邮差', ([stage])=>{
    const list = name => Object.values(stage.lists).find(row=>row[0]===name)[1];
    const stages = ['晨雾','晚霞','星夜','送达'].map((name,i)=>[name,sky(i,
        list('平台横坐标').slice(i*5,i*5+5), list('平台高度').slice(i*5,i*5+5))]);
    return {Stage:{costumes:Object.fromEntries(stages)}, 邮差:{costumes:{邮差:post},x:-196,y:-98}};
});

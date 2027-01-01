// 落日捞金 · 480 × 360. All coordinates are in stage pixels, including the hand lettering.
const ink = '#202145', milk = '#fff6d6', lemon = '#ffdc57', deep = '#10254a';
const repeat = (n, f) => Array.from({length:n}, (_,i) => f(i)).join('');
const svg = (w,h,body) => `<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}" viewBox="0 0 ${w} ${h}"><g stroke-linecap="round" stroke-linejoin="round">${body}</g></svg>`;
const group = (x,y,body,transform='') => `<g transform="translate(${x} ${y}) ${transform}">${body}</g>`;
const edge = (color,w) => color ? ` stroke="${color}" stroke-width="${w}"` : '';
const path = (d,fill,stroke,w) => `<path fill="${fill}"${edge(stroke,w)} d="${d}"/>`;
const line = (d,c=ink,w=2) => path(d,'none',c,w);
const oval = (x,y,a,b,c,s,w) => `<ellipse cx="${x}" cy="${y}" rx="${a}" ry="${b}" fill="${c}"${edge(s,w)}/>`;
const dot = (x,y,r,c,s,w) => oval(x,y,r,r,c,s,w);
const box = (x,y,a,b,r,c,s,w) => `<rect x="${x}" y="${y}" width="${a}" height="${b}" rx="${r}" fill="${c}"${edge(s,w)}/>`;
const gradient = (id,...colors) => `<linearGradient id="${id}" x1="0" y1="0" x2="0" y2="1">${colors.map((c,i)=>`<stop offset="${i/(colors.length-1)}" stop-color="${c}"/>`).join('')}</linearGradient>`;
const shine = (x,y,k,c=milk) => group(x,y,path('M0 -7Q1 -1 5 0Q1 1 0 7Q-1 1 -5 0Q-1 -1 0 -7Z',c),`scale(${k})`);
const cloud = (x,y,k) => group(x,y,
    path('M-70 0Q-68 -6 -50 -6Q-45 -19 -27 -15C-22 -44 15 -48 22 -17Q41 -23 49 -8Q70 -7 76 0Z','#ffd4a1')+
    path('M-69 0Q-62 -4 -42 -4Q-39 -15 -21 -10Q-12 -31 11 -19Q14 -17 15 -12Q30 -14 37 -6L67 0Z','#ffaf94')+
    line('M-83 5H-27M-56 11H-41M40 -13H74','#ffdbab',2.8),`scale(${k})`);
function lighthouse() {
    return group(41,176,
        path('M-12 9L-6 -43H6L12 9Z','#ffe2b5')+
        path('M-6 -42H6L7 -33H-7ZM-8 -24H8L9 -13H-9ZM-10 -3H10L12 8H-12Z','#ed5964')+
        path('M-12 9L-6 -43H0L-2 9Z','#a35974')+
        box(-9,-57,18,14,2,'#513762')+box(-5,-54,10,9,1,'#ffed8e')+
        line('M0 -54V-44M0 -68V-61','#49305c',1.6)+dot(0,-69,1.5,'#ffd878')+
        path('M-12 -56L0 -65L12 -56Z','#ac415f','#4e335d',1.7)+
        path('M-12 -44H12L10 -40H-10Z','#492c58')+box(2,-30,2.8,5,1.4,'#663758')+
        box(-2,-10,5,11,2,'#392752')+
        path('M-36 6V-8L-23 -15L-13 -8V6Z','#a46678')+
        path('M-40 -6L-24 -18L-9 -6Z','#613358')+box(-24,-6,5,6,1,'#ffe5ab')+
        line('M-13 -48V-43M13 -48V-43M-13 -47H13','#41284e',1.2));
}
function cliffs(x,y,k,mirror) {
    const pine = (x,y,k) => group(x,y,path('M0 -36L6 -20H3L9 -10H6L12 0H-12L-6 -10H-9L-3 -20H-6Z','#373360'),`scale(${k})`);
    return group(x,y,pine(5,-47,1.1)+pine(18,-43,.7)+pine(55,-33,.54)+pine(67,-27,.43)+
        path('M-6 7V-55L31 -48L38 -43L54 -42L59 -33L74 -31L94 -13L108 -11L119 7Z','#3b3160')+
        path('M-3 -53L29 -47L40 -40L53 -41L57 -33L74 -31L96 -12L78 -16L60 -26L29 -33L14 -44Z','#8f4a76')+
        path('M24 -30L43 -25L56 -7L43 -8ZM54 -29L71 -24L92 -3L75 -4Z','#5e3c70')+
        path('M-3 -7L16 -20L33 -5L50 -3L69 4H-3Z','#282f59')+
        line('M34 -47L43 -44L54 -44M74 -30L86 -21M99 -13L109 -11','#ff986f',2),
        `scale(${mirror?-k:k} ${k})`);
}
function bay() {
    const sky = `<defs>${gradient('sky','#5654b2','#ac77cd','#ff9191','#ffbe82','#ffdd84')}${gradient('bay','#53769e','#286b97','#155179','#13365d')}${gradient('sun','#fffcbb','#ffde78')}</defs>`+
        box(0,0,480,224,0,'url(#sky)')+
        `<g opacity=".13">${dot(341,190,109,'#fff59a')}${dot(341,190,83,'#fff59a')}</g>`+
        cloud(12,94,.93)+cloud(452,82,1.03)+cloud(130,146,.38)+cloud(265,179,.34)+
        line('M83 87H125M101 94H136M299 101H315M333 101H386M80 131H118M413 120H462','#ffcbac',2)+
        dot(341,190,58,'url(#sun)')+
        path('M267 171H342L287 175ZM348 188H413L382 192ZM254 198H325L287 202Z','#ffa282')+
        path('M0 213V167L67 175L87 171L108 186L132 179L179 206L201 200L227 208L250 199L277 205L304 214L352 214L395 200L408 186L425 179L459 171L480 179V225H0Z','#ba6b8a')+
        path('M0 217L60 172L113 197L140 199L162 209L180 208L211 218H246L273 212L295 220H377L402 210L411 199L430 194L467 152L480 146V224H0Z','#875184')+
        path('M0 219V158L72 187L96 203L116 204L153 219ZM367 220L407 206L430 188L454 191L480 148V222Z','#5f4880')+
        lighthouse()+cliffs(0,222,1,false)+cliffs(480,222,1.23,true)+
        [[105,37,.6],[277,27,.75],[438,103,.62],[148,56,.35],[39,116,.45],[368,124,.8],[203,22,.35]].map(a=>shine(...a)).join('')+
        [[386,144,.8],[411,137,.53],[401,157,.42],[112,158,.6],[127,162,.35]].map(([x,y,k])=>group(x,y,line('M-8 -3Q-3 -4 0 1Q3 -4 8 -3','#58305c',2.5),`scale(${k})`)).join('');
    const sea = box(0,221,480,139,0,'url(#bay)')+box(0,221,480,3,0,'#ffa591')+
        path('M-5 223H144L102 231L113 234H81L96 239L19 249L34 254H-5ZM480 223H364L410 231L388 233L427 240L415 245L485 251Z','#394876')+
        repeat(24,i=>{
            const a = (i*29)%53 + 22, x=344+((i*37)%41)-21;
            return box(x-a/2,222+i*3.3,a,1.7+(i%2),1.1,i<6?'#ffefa2':i<13?'#ffad76':'#ee8686');
        })+
        repeat(69,i=>{
            const y = 225+(i*47)%120, x=(37*i*i+103*i)%504-15;
            if (x>281 && x<376 && y<269) return '';
            return box(x,y,7+i%23,1.4+i%3*.4,.9,['#66bacc','#437fac','#a684b1','#6ca4c0'][i%4]);
        })+
        group(171,240,path('M-14 -4H14L9 0H-9Z','#302e56')+path('M0 -26V-6H-12Z','#fff1c4')+path('M2 -21L11 -7H2Z','#f47972')+line('M-20 3H17M1 7H9','#ababca',1.6))+
        [[91,259,.76],[404,266,.86],[149,306,.58],[291,239,.62],[27,298,.55],[354,278,.5]].map(a=>shine(...a)).join('')+
        repeat(3,i=>group(0,314+15*i,path('M0 -7Q40 -19 77 -5T146 -1T221 2T295 0T376 -4T480 -6V60H0Z',['#19779a','#145681','#10365f'][i])+line('M0 -7Q40 -19 77 -5T146 -1T221 2T295 0T376 -4T480 -6',['#56cfce','#37a4bc','#246c97'][i],3),`translate(${i===1?480:0} 0) scale(${i===1?-1:1} 1)`))+
        line('M20 325L41 323M55 323L60 324M129 338L156 334M383 318L401 316M406 316H416M283 348L310 346M319 347L325 348M70 350L86 351M440 341L462 344','#59b7c4',2.5);
    return svg(480,360,sky+sea);
}

// A harbour cat in an enamel-red launch. The deck lip is 76 px wide at y = 32.
function skipper(face) {
    const white='#fff1cc', orange='#f48743';
    const eyes = face===2 ? line('M-11 -7Q-9 -12 -6 -7M6 -7Q9 -12 11 -7',ink,2.4) : face===1 ? line('M-11 -7H-6M6 -7H11',ink,2.2) : oval(-8,-8,1.85,2.8,ink)+oval(8,-8,1.85,2.8,ink);
    return group(0,-24,
        path('M-15 10L-41 8L-36 3L-40 -3Q-25 3 -15 1Z','#ffb42e',ink,2)+
        path('M-17 -14L-16 -25Q-15 -29 -6 -20Q0 -22 6 -20Q15 -29 16 -25L17 -14Q24 -1 10 3H-10Q-24 -1 -17 -14Z',white,ink,2.6)+
        path('M-16 -13L-15 -24L-7 -18L-11 -11ZM8 -18L15 -24L16 -14L12 -11Z',orange)+
        path('M-15 -17V-22L-11 -18ZM11 -18L15 -22V-17Z','#ef6063')+
        oval(-13,-4,3,1.7,'#ff9980')+oval(13,-4,3,1.7,'#ff9980')+eyes+
        line('M-3 -5Q-2 -2 0 -5Q2 -2 3 -5',ink,1.35)+dot(0,-6,1,ink)+
        line('M-16 -6L-21 -8M-16 -4L-21 -3M16 -6L21 -8M16 -4L21 -3',ink,1.4)+
        group(-1,-19,path('M-9 1L-12 -5Q0 -13 12 -5L9 1Z',white,ink,2)+box(-10,-2,20,5,2,'#374876',ink,1.8)+dot(0,-3,2.7,lemon,ink,1.2),'rotate(-8)'));
}
function boat(face) {
    return svg(104,92,group(52,54,
        oval(0,23,49,7,'#12345e')+line('M-48 27H-27M-18 31H20M26 26H47','#65dbd1',2.4)+
        line('M27 -16V-43',ink,2.7)+path('M28 -42L45 -36L28 -31Z','#ff5d48',ink,2)+dot(27,-43,2.1,lemon)+
        box(-37,-20,74,13,3,'#673354',ink,3)+skipper(face)+
        path('M-42 -16Q0 -10 42 -16L35 6Q27 24 0 24Q-27 24 -35 6Z','#e34740',ink,3)+
        path('M-38 -11Q-9 -5 36 -10L30 4Q15 16 -27 9Z','#ff7545')+
        path('M-34 4Q0 14 34 4L29 12Q0 22 -29 12Z',milk)+
        path('M-30 12Q0 21 30 12Q25 24 0 24Q-25 24 -30 12Z','#21456c',ink,2)+
        path('M-43 -22Q0 -15 43 -22L41 -14Q0 -7 -41 -14Z','#ffbb42',ink,2.8)+
        line('M-40 -20Q0 -13 40 -20','#fff29f',2.2)+
        [-1,1].map(s=>oval(12*s,-18,4.7,3.5,milk,ink,1.8)+dot(24*s,-2,5.5,ink)+dot(24*s,-2,3.5,'#4fbed0')+dot(24*s-1,-3,1.5,milk)).join('')+
        dot(0,1,11,milk,ink,2)+dot(0,1,5,ink)+dot(0,1,3,'#406e8d')+
        line('M0 -7V-7.1M0 9V9.1M-8 1H-8.1M8 1H8.1','#fb5d44',5.2)+
        path('M-50 12Q-40 11 -32 19Q-19 17 -9 24Q-33 20 -46 24L-42 20ZM50 12Q40 11 32 19Q19 17 9 24Q33 20 46 24L42 20Z','#b1fdf1')+
        dot(-47,6,2,milk)+dot(44,9,2.3,milk)+dot(-36,26,1.4,milk)+shine(36,16,.6)));
}
function coin(x,y,k,spin=0) {
    const a = [1,.83,.56,.27,.16,.33,.59,.88][spin];
    const rim = 10*a+4;
    return group(x,y,
        oval(1,1,rim,14.5,'#ed6c1b','#692c40',2.5)+
        oval(-.6,-1,rim-.8,13.3,'#ffcf28','#ffed87',1.7)+
        (a>.24 ? group(-.6,-1,
            dot(0,0,10,'#ff9c19','#e0691b',1.6)+
            path('M0 -9L2.8 -3L9 -2L4 2L5 8L0 5L-5 8L-4 2L-9 -2L-2.8 -3Z','#fff590','#ffcb22',.9)+
            line('M-10 -7Q-7 -12 0 -12','#fffde1',2.5),`scale(${a} 1)`) : line('M-1 -10V9','#fff6bd',2))+
        shine(7*a,-10,spin%3===0?.93:.54,'#fffde0'),`scale(${k})`);
}
function falling(i) {
    return svg(44,54,group(22,33,line('M-6 -19V-25M3 -20V-29M9 -17V-21','#ffeda3',2)+
        shine(-15,-11,.65)+dot(14,8,1.6,'#fff7b9')+coin(0,0,1,i)));
}
const buoy = svg(52,24,group(26,12,oval(0,0,17,4,'#30567d','#fff397',2)+
    line('M-24 -8L-20 -4M24 -8L20 -4M0 -10V-6','#fff7b9',2.6)+oval(0,0,10,1.3,'#ffa739')));

// Stroke drawings. Glyphs share a 24-unit grid and need no system fonts.
const glyph = {
    落:'M2 4H22M7 2V6M17 2V6M3 9L5 10M2 14L4 15M3 22L6 18M13 8L9 12M12 9H20Q17 15 8 16M11 11Q16 15 22 16M11 18H20V22H11Z',
    日:'M5 3H19V21H5ZM6 12H18',
    捞:'M2 8H8M5 2V21L3 22M2 16L8 13M10 5H22M13 2V7M19 2V7M10 12V9H22V12M10 14H21L20 22H17M15 11Q15 19 9 22',
    金:'M2 10Q8 7 12 2Q16 7 22 10M7 10H17M4 14H20M12 10V22M5 17L7 20M19 17L17 20M2 22H22',
    开:'M3 4H21M2 12H22M8 4C8 16 8 18 3 22M17 5V22',
    航:'M6 2L5 5M2 22Q4 19 4 5H10V22H8M2 13L11 12M7 8V10M7 15V17M16 2L18 5M12 6H22M12 22Q15 20 15 10H20V21Q20 22 22 21',
    空:'M11 2L13 4M2 9V5H22V9M9 8L3 12M15 8L21 12M5 14H19M12 14V21M2 21H22',
    格:'M2 8H9M6 2V22M6 9L2 17M6 11L9 14M15 2L10 8M14 4H21Q19 10 10 13M13 7Q15 11 22 13M12 15H21V22H12Z',
    再:'M2 3H22M12 3V16M5 22V7H19V22H16M5 12H19M2 17H22',
    来:'M4 5H20M6 8L8 11M18 8L16 11M2 13H22M12 2V22M11 14Q9 18 2 21M13 14Q16 18 22 21',
    移:'M2 4L10 2M2 9H10M6 4V22M6 10L2 17M6 11L9 15M15 2L11 6M14 4H21Q18 10 11 12M13 7L16 9M17 11L11 16M15 13H22Q19 21 10 22M13 16L16 19',
    动:'M3 5H11M2 10H12M7 10L3 19L11 18M9 14L12 20M13 8H22L20 22H17M17 2Q17 16 12 22',
    接:'M2 8H8M5 2V22H3M2 16L8 12M15 2L16 4M10 5H21M12 6L14 9M19 6L17 9M9 10H22M10 14H22M15 12L12 17L21 22M19 14Q17 21 10 22',
    满:'M3 3L5 5M2 10L4 12M2 22L5 16M7 5H22M11 2V7M18 2V7M7 9H22M8 22V12H21V22H19M13 10Q13 16 10 19M12 16L14 19M17 10Q17 17 15 19M17 16L19 19',
    载:'M3 5H12M8 2V8M2 8H22M3 12H13M7 10L4 16H12M9 14V22M2 20L13 19M15 2Q15 17 21 22L22 19M21 11Q19 17 14 21M19 3L21 5',
    返:'M3 3L6 6M2 11H6V18L2 22M6 18Q9 22 22 21M9 17Q11 12 10 5L21 2M11 8H20Q19 15 12 18M13 10Q16 15 22 18',
    港:'M3 3L5 5M2 10L4 12M2 21L5 16M8 5H21M11 2V10M18 2V10M7 10H22M12 10L7 15M17 10L22 15M11 14H18V17H10V21Q12 23 20 21L21 19',
    本:'M2 7H22M12 2V22M11 8Q9 14 2 18M13 8Q16 14 22 18M7 17H17',
    次:'M3 5L6 8M2 20L7 13M13 2L9 10M12 6H22L20 11M15 10Q15 18 8 22M15 12Q16 18 22 22',
    得:'M7 2L2 7M7 8L2 14M5 12V22M10 2H20V10H10ZM10 6H20M9 13H21M8 16H22M18 14V22H15M11 18L13 20',
    分:'M9 2Q7 7 2 11M15 2Q18 8 22 11M6 11H18L17 21H13M10 11Q9 19 3 22'
};
function word(str,x,y,s,c=milk,w=2.5) {
    return group(x,y,[...str].map((ch,i)=>group((i-(str.length-1)/2)*27-12,-12,line(glyph[ch],c,w))).join(''),`scale(${s/24})`);
}
const figures = [
    'M0 -13Q-8.7 -13 -8.7 -5V5Q-8.7 13 0 13Q8.7 13 8.7 5V-5Q8.7 -13 0 -13Z',
    'M-6 -8L1 -13V13M-6 13H8',
    'M-8 -7Q-7 -13 0 -13C11 -13 10 -3 5 1L-8 12V13H9',
    'M-8 -12H8L-2 -1C11 -3 12 13 0 13Q-5 13 -8.5 9',
    'M5 13V-13H2L-9 4V5H9',
    'M8 -13H-7L-8 -1C11 -8 14 13 0 13Q-5 13 -8.5 10',
    'M6 -12C-3 -16 -10 -5 -9 5C-8 16 9 16 9 5C9 -5 -4 -5 -8 2',
    'M-8 -9V-13H9L-3 13',
    'M0 -1C-11 -1 -11 -13 0 -13C11 -13 11 -1 0 -1C-12 -1 -12 13 0 13C12 13 12 -1 0 -1Z',
    'M-6 12C3 16 10 5 9 -5C8 -16 -9 -16 -9 -5C-9 5 4 5 8 -2'
];
function number(n,x,y,k,c) {
    return group(x,y,[...String(n)].map((v,i)=>group((i-(String(n).length-1)/2)*26,0,line(figures[v],c,6))).join(''),`scale(${k})`);
}
function heart(x,y,k,on) {
    return group(x,y,path('M0 11C-25 -3 -10 -18 0 -8C10 -18 25 -3 0 11Z',on?'#ff515e':'#444264',on?'#ffba9b':'#73728b',1.7)+
        (on ? line('M-8 -4Q-7 -7 -4 -6','#fff1da',2.5) : ''),`scale(${k})`);
}
function hud(n) {
    return svg(480,360,box(12,10,156,48,16,ink,'#f0ac89',2)+coin(32,34,.86)+
        line('M110 44L116 23','#a999bc',2.6)+number(30,140,34,.62,lemon)+
        box(361,12,107,42,18,ink,'#f0ac89',2)+repeat(3,i=>heart(383+i*31,34,.95,i<n)));
}
function arrow(x,s) {
    return group(x,0,box(-12,-10,24,20,5,'#f7f0cf')+line('M7 0H-7L-2 -5M-7 0L-2 5',ink,2.7),`scale(${s} 1)`);
}
function intro() {
    const logo = (c,width,dy) => [...'落日捞金'].map((ch,i)=>group(240+(i-1.5)*69,89+dy+(i===0||i===3?4:-3),
        line(glyph[ch],Array.isArray(c)?c[i]:c,width),`rotate(${(i-1.5)*4}) scale(2.47) translate(-12 -12)`)).join('');
    return svg(480,360,
        group(75,71,coin(0,0,1.09,1),'rotate(-19)')+group(406,94,coin(0,0,.87),'rotate(29)')+
        shine(61,92,1.3)+shine(401,62,1.5)+shine(98,47,.84)+shine(369,42,.68)+
        logo(ink,6.3,7)+logo('#552342',6.1,4)+logo(ink,6,0)+logo('#ff893e',3.05,1.4)+logo([milk,milk,lemon,lemon],2.82,0)+
        group(240,162,box(-131,-18,262,36,18,ink)+arrow(-110,1)+arrow(-82,-1)+word('移动',-44,0,16)+
            dot(-11,0,2.2,'#bb8e9f')+word('接满',23,0,16)+number(30,69,0,.56,lemon)+coin(104,0,.77)));
}
function finish(won) {
    const c=won?lemon:'#ffb29c';
    return svg(480,360,box(112,29,256,159,25,'#63314a')+box(112,24,256,160,24,ink,'#ffcb79',3)+
        word(won?'满载':'返港',240,56,32,c,3.2)+
        line('M140 56H180M300 56H340',c,2.3)+shine(152,56,1.25)+shine(328,56,1.25)+
        word('本次得分',240,89,13,'#ffdaa0')+coin(169,132,1.13,1)+coin(311,132,1.13,7)+
        shine(192,115,.6)+shine(293,150,.7)+
        (won ? repeat(18,i=>group((i%2?383:40)+(i*23)%51,36+(i*41)%133,box(0,0,5,10,1,[lemon,milk,'#52e5d1'][i%3]),`rotate(${i*37})`)) : ''));
}
function button(s) {
    return svg(188,54,box(4,7,180,44,21,ink,ink,3)+box(4,4,180,43,21,'#f48a39',ink,3)+
        box(6,2,176,40,19,lemon,ink,2.9)+line('M16 12Q21 7 32 7H153','#fff2a6',2.5)+
        path('M26 15V31L39 23Z',ink,ink,2.6)+word(s,72,23,20,ink,3.2)+
        box(113,11,54,24,7,ink)+word('空格',140,23,14,milk,2.8));
}
const catchFx = svg(80,52,group(40,27,shine(-28,-1,1.3,lemon)+shine(23,-10,1)+shine(27,11,.7,lemon)+
    line('M-16 0H-3M-9 -7V7M3 -7L11 -13V12M5 12H17',ink,9)+line('M-16 0H-3M-9 -7V7M3 -7L11 -13V12M5 12H17',lemon,4.5)));
const missFx = svg(80,52,group(40,26,heart(6,0,1,true)+line('M-18 0H-10',ink,7)+line('M-18 0H-10',milk,3.5)+
    path('M-34 16Q-25 11 -16 19Q-22 13 -20 7Q-10 18 0 18Q14 19 21 7L20 18Q26 12 34 16Q26 23 0 23Q-28 23 -34 16Z','#bafffc','#21456c',1.4)+
    dot(-27,7,3,milk)+dot(28,5,2.2,milk)));
const digits = Object.fromEntries(figures.map((_,i)=>['数'+i,svg(28,40,number(i,14,22,1,'#713b63')+number(i,14,19,1,'#fffbe6'))]));
// Layer order is the insertion order. For transparent sprites set an explicit pivot when needed.
export const artwork = {
    Stage: {costumes:{夕照湾:bay()}},
    潮标: {y:-101, visible:false, costumes:{落点:buoy}},
    猫船: {y:-119, pivot:[52,54], costumes:{船长:boat(0),眨眼:boat(1),欢呼:boat(2)}},
    金币: {y:108, visible:false, pivot:[22,33], costumes:Object.fromEntries(Array.from({length:8},(_,i)=>['星币'+(i+1),falling(i)]))},
    浪花: {y:-86, visible:false, costumes:{入袋:catchFx,失手:missFx}},
    航牌: {currentCostume:4, costumes:{空心:hud(0),一心:hud(1),二心:hud(2),三心:hud(3),待航:intro(),返港:finish(false),满载:finish(true)}},
    十位: {x:-179,y:147, visible:false, costumes:digits},
    个位: {x:-152,y:147, visible:false, costumes:digits},
    开航键: {y:-35, costumes:{开航:button('开航'),再来:button('再来')}}
};

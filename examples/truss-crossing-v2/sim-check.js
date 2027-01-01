// 《桁架渡口 v2：液压纪元》1:1 物理校验器 + 20 关数据生成器 + 严格正反例测试套件
// 用法:
//   node 测试/sim-check.js              # 运行 20 关正例 + 全部严格负例校验
//   node 测试/sim-check.js --dump-json  # 同时写出 测试/levels.json

const fs = require('node:fs');
const path = require('node:path');

// 6 种核心建造件（与 SnapX 物理引擎 1:1 严格一致）
// tens/comp 为 PBD 累计轴力阈值（edgeForceAcc / 杆长，反映真实轴向拉压内力）
// 校准目标：
// - 健康桁架应力落在 25%~88%（清晰呈现蓝/绿/黄/橙热力）
// - L01 纯路面无桁架必断（>100%）
// - L14 重卡纯木桁架必断（>100%）
const MAT = {
  1: { name: '路面',     cost: 2.0, mass: 0.045, maxLen: 95,  tens: 0.052, comp: 0.046, stiff: 0.94, minComp: false },
  2: { name: '加强路面', cost: 3.4, mass: 0.070, maxLen: 105, tens: 0.125, comp: 0.115, stiff: 0.97, minComp: false },
  3: { name: '木材',     cost: 1.0, mass: 0.024, maxLen: 95,  tens: 0.042, comp: 0.036, stiff: 0.90, minComp: false },
  4: { name: '钢材',     cost: 3.0, mass: 0.056, maxLen: 130, tens: 0.135, comp: 0.125, stiff: 0.975, minComp: false },
  5: { name: '缆绳',     cost: 1.4, mass: 0.008, maxLen: 210, tens: 0.110, comp: 0.000, stiff: 0.92, minComp: true  },
  6: { name: '液压杆',   cost: 3.6, mass: 0.048, maxLen: 130, tens: 0.165, comp: 0.155, stiff: 0.98, minComp: false },
};

// 7 种差异明显的车型（坡度受力、牵引力、阻力、轮距）
const CAR_SPEC = {
  1: { name: '轿车',   mass: 1.25, halfBase: 13, maxSpeed: 2.35, power: 0.22, drag: 0.045 },
  2: { name: '货车',   mass: 2.55, halfBase: 18, maxSpeed: 1.85, power: 0.17, drag: 0.050 },
  3: { name: '重卡',   mass: 4.90, halfBase: 23, maxSpeed: 1.55, power: 0.145, drag: 0.055 },
  4: { name: '跑车',   mass: 1.00, halfBase: 13, maxSpeed: 3.70, power: 0.36, drag: 0.032 },
  5: { name: '越野',   mass: 1.85, halfBase: 15, maxSpeed: 2.15, power: 0.24, drag: 0.048 },
  6: { name: '校车',   mass: 3.20, halfBase: 21, maxSpeed: 1.72, power: 0.155, drag: 0.052 },
  7: { name: '翻斗车', mass: 3.75, halfBase: 19, maxSpeed: 1.65, power: 0.15, drag: 0.054 },
};

const WATER_Y = -98;
const GRAVITY = 0.46;
const DAMPING = 0.982;
const SUBSTEPS = 2;
const ITERATIONS = 14;
const DT = 0.56;

const dist = (x1, y1, x2, y2) => Math.hypot(x2 - x1, y2 - y1);

function calcBridgeCost(nodes, edges) {
  let sum = 0;
  for (const e of edges) {
    const a = nodes[e[0]], b = nodes[e[1]];
    sum += Math.round(dist(a.x, a.y, b.x, b.y) * MAT[e[2]].cost);
  }
  return sum;
}

function checkMatAllowed(edges, allowedStr) {
  const allowed = new Set(String(allowedStr).split('').map(Number));
  const bad = [];
  for (let i = 0; i < edges.length; i++) {
    if (!allowed.has(edges[i][2])) bad.push({ idx: i, mat: edges[i][2] });
  }
  return bad;
}

// ---------- 参考桥构造函数 ----------
function buildPratt(x0, x1, y0, y1, bays, archH, deckMat, diagMat, chordMat, extraAnchors = []) {
  const nodes = [];
  const edges = [];
  const idxDeck = [];
  for (let i = 0; i <= bays; i++) {
    const t = i / bays;
    nodes.push({
      x: Math.round(x0 + (x1 - x0) * t),
      y: Math.round(y0 + (y1 - y0) * t),
      fixed: (i === 0 || i === bays) ? 1 : 0,
      split: 0,
    });
    idxDeck.push(nodes.length - 1);
  }
  for (let i = 0; i < bays; i++) edges.push([idxDeck[i], idxDeck[i + 1], deckMat]);

  if (archH > 0) {
    const idxTop = [];
    for (let i = 1; i < bays; i++) {
      const t = i / bays;
      nodes.push({
        x: Math.round(x0 + (x1 - x0) * t),
        y: Math.round(y0 + (y1 - y0) * t) + archH,
        fixed: 0,
        split: 0,
      });
      idxTop.push(nodes.length - 1);
    }
    for (let i = 0; i < idxTop.length; i++) {
      edges.push([idxDeck[i + 1], idxTop[i], diagMat]);
      if (i > 0) edges.push([idxTop[i - 1], idxTop[i], chordMat]);
    }
    edges.push([idxDeck[0], idxTop[0], chordMat]);
    edges.push([idxDeck[bays], idxTop[idxTop.length - 1], chordMat]);
    for (let i = 0; i < idxTop.length - 1; i++) {
      if (i < (idxTop.length - 1) / 2) edges.push([idxTop[i], idxDeck[i + 2], diagMat]);
      else edges.push([idxTop[i + 1], idxDeck[i + 1], diagMat]);
    }
  }
  for (const a of extraAnchors) {
    nodes.push({ x: a.x, y: a.y, fixed: 1, split: 0 });
    const ai = nodes.length - 1;
    if (a.links) for (const li of a.links) edges.push([ai, li, a.mat || diagMat]);
  }
  return { nodes, edges };
}

function buildUnderslung(x0, x1, y0, y1, bays, depth, deckMat, diagMat, chordMat) {
  const nodes = [];
  const edges = [];
  const idxDeck = [];
  for (let i = 0; i <= bays; i++) {
    const t = i / bays;
    nodes.push({
      x: Math.round(x0 + (x1 - x0) * t),
      y: Math.round(y0 + (y1 - y0) * t),
      fixed: (i === 0 || i === bays) ? 1 : 0,
      split: 0,
    });
    idxDeck.push(nodes.length - 1);
  }
  for (let i = 0; i < bays; i++) edges.push([idxDeck[i], idxDeck[i + 1], deckMat]);
  const idxBot = [];
  for (let i = 1; i < bays; i++) {
    const t = i / bays;
    nodes.push({
      x: Math.round(x0 + (x1 - x0) * t),
      y: Math.round(y0 + (y1 - y0) * t) - depth,
      fixed: 0,
      split: 0,
    });
    idxBot.push(nodes.length - 1);
  }
  for (let i = 0; i < idxBot.length; i++) {
    edges.push([idxDeck[i + 1], idxBot[i], diagMat]);
    if (i > 0) edges.push([idxBot[i - 1], idxBot[i], chordMat]);
  }
  edges.push([idxDeck[0], idxBot[0], chordMat]);
  edges.push([idxDeck[bays], idxBot[idxBot.length - 1], chordMat]);
  for (let i = 0; i < idxBot.length - 1; i++) {
    if (i < (idxBot.length - 1) / 2) edges.push([idxBot[i], idxDeck[i + 2], diagMat]);
    else edges.push([idxBot[i + 1], idxDeck[i + 1], diagMat]);
  }
  return { nodes, edges };
}

function buildPierBridge(x0, xm, x1, y0, ym, y1, deckMat, trussMat) {
  const nodes = [
    { x: x0, y: y0, fixed: 1, split: 0 }, // 0
    { x: Math.round((x0 + xm) / 2), y: Math.round((y0 + y1) / 2), fixed: 0, split: 0 }, // 1
    { x: xm, y: Math.round((y0 + y1) / 2), fixed: 0, split: 0 }, // 2
    { x: Math.round((xm + x1) / 2), y: Math.round((y0 + y1) / 2), fixed: 0, split: 0 }, // 3
    { x: x1, y: y1, fixed: 1, split: 0 }, // 4
    { x: xm, y: ym, fixed: 1, split: 0 }, // 5 中墩
    { x: x0, y: y0 - 40, fixed: 1, split: 0 }, // 6
    { x: x1, y: y1 - 40, fixed: 1, split: 0 }, // 7
    { x: Math.round((x0 + xm) / 2), y: Math.round((y0 + y1) / 2) + 38, fixed: 0, split: 0 }, // 8
    { x: Math.round((xm + x1) / 2), y: Math.round((y0 + y1) / 2) + 38, fixed: 0, split: 0 }, // 9
  ];
  const edges = [
    [0, 1, deckMat], [1, 2, deckMat], [2, 3, deckMat], [3, 4, deckMat],
    [0, 8, trussMat], [8, 2, trussMat], [1, 8, trussMat],
    [2, 9, trussMat], [9, 4, trussMat], [3, 9, trussMat],
    [8, 9, trussMat],
    [2, 5, trussMat], [1, 5, trussMat], [3, 5, trussMat],
    [6, 1, trussMat], [7, 3, trussMat],
  ];
  return { nodes, edges };
}

function buildCableStayed(x0, x1, y0, y1, towerH, deckMat, trussMat, cableMat, bays = 4) {
  const nodes = [];
  const edges = [];
  const idxDeck = [];
  for (let i = 0; i <= bays; i++) {
    const t = i / bays;
    nodes.push({
      x: Math.round(x0 + (x1 - x0) * t),
      y: Math.round(y0 + (y1 - y0) * t),
      fixed: (i === 0 || i === bays) ? 1 : 0,
      split: 0,
    });
    idxDeck.push(nodes.length - 1);
  }
  for (let i = 0; i < bays; i++) edges.push([idxDeck[i], idxDeck[i + 1], deckMat]);
  nodes.push({ x: x0, y: y0 + towerH, fixed: 1, split: 0 });
  const tL = nodes.length - 1;
  nodes.push({ x: x1, y: y1 + towerH, fixed: 1, split: 0 });
  const tR = nodes.length - 1;
  for (let i = 1; i < bays; i++) {
    edges.push([tL, idxDeck[i], cableMat]);
    edges.push([tR, idxDeck[i], cableMat]);
  }
  const idxTop = [];
  for (let i = 1; i < bays; i++) {
    const t = i / bays;
    nodes.push({
      x: Math.round(x0 + (x1 - x0) * t),
      y: Math.round(y0 + (y1 - y0) * t) + 34,
      fixed: 0,
      split: 0,
    });
    idxTop.push(nodes.length - 1);
  }
  for (let i = 0; i < idxTop.length; i++) {
    edges.push([idxDeck[i + 1], idxTop[i], trussMat]);
    if (i > 0) edges.push([idxTop[i - 1], idxTop[i], trussMat]);
  }
  edges.push([idxDeck[0], idxTop[0], trussMat]);
  edges.push([idxDeck[bays], idxTop[idxTop.length - 1], trussMat]);
  for (let i = 0; i < idxTop.length - 1; i++) {
    edges.push([idxTop[i], idxDeck[i + 2], trussMat]);
  }
  return { nodes, edges };
}

// 核心！双叶液压开合吊桥（Drawbridge）：左右两片刚性桁架叶在中央分裂关节(split=1)断开，
// 液压杆连接高锚点(或下锚点)与桥叶上/下节点，伸长/收缩驱动两叶向上翻起让高船通过，再平滑合拢通车！
// 节点布局:
// 0: 左固定铰链(x0,y0) fixed=1
// 1: 左叶中/尖分裂节点(0,y0) fixed=0 split=1
// 2: 右固定铰链(x1,y0) fixed=1
// 3: 左叶上桁架节点(x0+w/2, y0+h) fixed=0
// 4: 右叶上桁架节点(x1-w/2, y0+h) fixed=0
// 5: 左液压固定锚(x0-22, y0+hy) fixed=1
// 6: 右液压固定锚(x1+22, y0+hy) fixed=1
// 液压杆: [5, 3, 6, scale=0.52] 与 [6, 4, 6, scale=0.52] (收缩拉起桥叶！)
function buildDoubleDrawbridge(x0, x1, y0, deckMat = 1, trussMat = 4, hydScale = 0.34, useSplit = 1, spanExtra = false) {
  const xm = Math.round((x0 + x1) / 2);
  const wHalf = xm - x0;
  if (!spanExtra) {
    const nodes = [
      { x: x0, y: y0, fixed: 1, split: 0 },                   // 0 左铰链
      { x: xm, y: y0, fixed: 0, split: useSplit },            // 1 中央分裂关节!
      { x: x1, y: y0, fixed: 1, split: 0 },                   // 2 右铰链
      { x: x0 + Math.round(wHalf * 0.45), y: y0 + 34, fixed: 0, split: 0 }, // 3 左上弦
      { x: x1 - Math.round(wHalf * 0.45), y: y0 + 34, fixed: 0, split: 0 }, // 4 右上弦
      { x: x0 - 24, y: y0 + 76, fixed: 1, split: 0 },         // 5 左液压高塔锚
      { x: x1 + 24, y: y0 + 76, fixed: 1, split: 0 },         // 6 右液压高塔锚
    ];
    const edges = [
      [0, 1, deckMat], [1, 2, deckMat],
      [0, 3, trussMat], [3, 1, trussMat],
      [2, 4, trussMat], [4, 1, trussMat],
      [5, 3, 6, hydScale], // 液压收缩 -> 大角度拉起左叶！
      [6, 4, 6, hydScale], // 液压收缩 -> 大角度拉起右叶！
    ];
    return { nodes, edges };
  }
  // 宽跨度 4 段双叶液压开合桥
  const q1 = Math.round(x0 + (x1 - x0) * 0.25);
  const q3 = Math.round(x0 + (x1 - x0) * 0.75);
  const nodes = [
    { x: x0, y: y0, fixed: 1, split: 0 },           // 0
    { x: q1, y: y0, fixed: 0, split: 0 },           // 1
    { x: xm, y: y0, fixed: 0, split: useSplit },    // 2 中央分裂!
    { x: q3, y: y0, fixed: 0, split: 0 },           // 3
    { x: x1, y: y0, fixed: 1, split: 0 },           // 4
    { x: q1, y: y0 + 38, fixed: 0, split: 0 },      // 5 左上弦
    { x: q3, y: y0 + 38, fixed: 0, split: 0 },      // 6 右上弦
    { x: x0 - 22, y: y0 + 68, fixed: 1, split: 0 }, // 7 左液压锚
    { x: x1 + 22, y: y0 + 68, fixed: 1, split: 0 }, // 8 右液压锚
  ];
  const edges = [
    [0, 1, deckMat], [1, 2, deckMat], [2, 3, deckMat], [3, 4, deckMat],
    [0, 5, trussMat], [1, 5, trussMat], [5, 2, trussMat],
    [4, 6, trussMat], [3, 6, trussMat], [6, 2, trussMat],
    [7, 5, 6, hydScale],
    [8, 6, 6, hydScale],
  ];
  return { nodes, edges };
}

function buildJumpRamp(x0, x1, y0, y1, deckMat = 2, trussMat = 3) {
  const nodes = [
    { x: x0, y: y0, fixed: 1, split: 0 },
    { x: x0 + 48, y: y0 + 18, fixed: 0, split: 0 },
    { x: x0 + 96, y: y0 + 44, fixed: 0, split: 0 },
    { x: x0 + 48, y: y0 - 16, fixed: 0, split: 0 },
    { x: x0 + 96, y: y0 + 10, fixed: 0, split: 0 },
    { x: x0, y: y0 - 40, fixed: 1, split: 0 },
    // 对岸接坡
    { x: x1, y: y1, fixed: 1, split: 0 },
    { x: x1 - 44, y: y1 - 8, fixed: 0, split: 0 },
    { x: x1, y: y1 - 40, fixed: 1, split: 0 },
  ];
  const edges = [
    [0, 1, deckMat], [1, 2, deckMat],
    [0, 3, trussMat], [1, 3, trussMat], [3, 4, trussMat], [1, 4, trussMat], [2, 4, trussMat],
    [5, 3, trussMat], [5, 1, trussMat],
    [6, 7, deckMat], [7, 8, trussMat],
  ];
  return { nodes, edges };
}

// ---------- 物理内核（1:1 映射 SnapX 角色: 物理引擎 + 车辆与航船） ----------
function createSimState(level, bridge, options = {}) {
  const nodes = [];
  const edges = [];
  const splitPair = []; // [origIdx, cloneIdx] for drawing seam

  // 复制节点
  for (let i = 0; i < bridge.nodes.length; i++) {
    const n = bridge.nodes[i];
    nodes.push({
      x: n.x, y: n.y, ox: n.x, oy: n.y, rx: n.x, ry: n.y,
      fixed: n.fixed ? 1 : 0, split: n.split ? 1 : 0,
      mass: 0.16, fx: 0, fy: 0, origin: i, side: 0,
    });
  }

  // 分裂关节拆解：若节点 split=1 且非固定，将其拆为左(side=-1)与右(side=+1)两个独立自由节点
  // 按相连杆件的另一端 x 坐标归属左叶或右叶
  const splitMapRight = new Map();
  for (let i = 0; i < bridge.nodes.length; i++) {
    const n = bridge.nodes[i];
    if (n.split && !n.fixed) {
      const cloneIdx = nodes.length;
      nodes.push({
        x: n.x, y: n.y, ox: n.x, oy: n.y, rx: n.x, ry: n.y,
        fixed: 0, split: 1, mass: 0.16, fx: 0, fy: 0, origin: i, side: 1,
      });
      nodes[i].side = -1;
      splitMapRight.set(i, cloneIdx);
      splitPair.push([i, cloneIdx]);
    }
  }

  for (const e of bridge.edges) {
    let a = e[0], b = e[1];
    const m = e[2];
    const hydScale = e[3] !== undefined ? e[3] : (m === 6 ? 0.45 : 1.0);
    // 如果端点之一是分裂节点，根据另一端点 x 与分裂节点 x 的关系归属左/右叶
    if (splitMapRight.has(a)) {
      const refX = nodes[b].rx;
      if (refX > nodes[a].rx + 0.5) a = splitMapRight.get(a);
    }
    if (splitMapRight.has(b)) {
      const refX = nodes[a].rx;
      if (refX > nodes[b].rx + 0.5) b = splitMapRight.get(b);
    }
    const rl = dist(nodes[a].rx, nodes[a].ry, nodes[b].rx, nodes[b].ry);
    edges.push({
      a, b, mat: m, restLen: rl, curLen: rl,
      broken: 0, stress: 0, signed: 0, hydScale,
    });
  }

  // 初始化车辆（支持双向 dir = +1/-1 与 phase 编排）
  const cars = (level.cars || []).map((c) => {
    const spec = CAR_SPEC[c.type];
    const dir = c.dir || 1;
    const startX = c.startX !== undefined ? c.startX : (dir === 1 ? level.leftX - 38 : level.rightX + 38);
    const goalX = c.goalX !== undefined ? c.goalX : (dir === 1 ? level.goalX : level.leftX - 34);
    const startY = dir === 1 ? level.leftY + 12 : level.rightY + 12;
    return {
      type: c.type,
      dir,
      x: startX,
      y: startY,
      vx: 0,
      vy: 0,
      angle: 0,
      omega: 0,
      mass: spec.mass,
      halfBase: spec.halfBase,
      maxSpeed: spec.maxSpeed,
      power: spec.power,
      drag: spec.drag,
      startX,
      goalX,
      phase: c.phase || 1,
      delay: c.delay || 0,
      state: 0, // 0=wait, 1=drive, 2=won, 3=crashed
      airborne: false,
    };
  });

  // 初始化船只
  const boats = (level.boats || []).map((b) => ({
    x: b.startX,
    startX: b.startX,
    goalX: b.goalX,
    dir: b.goalX >= b.startX ? 1 : -1,
    speed: b.speed || 2.1,
    topY: b.topY,
    halfW: b.halfW || 16,
    phase: b.phase || 1,
    state: 0, // 0=wait, 1=sail, 2=done, 3=hit
  }));

  // 初始化事件时间线
  const timeline = (level.timeline && level.timeline.length > 0)
    ? level.timeline.map((ev) => ({ ...ev, state: 0 }))
    : [{ kind: 'DRIVE', arg: 1, label: '车队通行', state: 0 }];

  return {
    nodes, edges, splitPair, cars, boats, timeline,
    curEv: 0,
    hydRatio: 0, // 0=合桥初始长度, 1=开桥目标倍率
    hydDisable: !!options.disableHydraulic,
    debris: [],
    sparks: [],
    maxStress: 0,
    maxTension: 0,
    maxComp: 0,
    brokenCount: 0,
    minDeckY: Infinity,
    frame: 0,
    failKind: '',
    phaseTimer: 0,
  };
}

function sampleDeck(sim, level, wx) {
  // 左岸平路 / 右岸平路
  if (wx <= level.leftX) return { hit: true, y: level.leftY, edgeIdx: -1, t: 0, slope: 0 };
  if (wx >= level.rightX) return { hit: true, y: level.rightY, edgeIdx: -1, t: 0, slope: 0 };
  let best = { hit: false, y: -999, edgeIdx: -1, t: 0, slope: 0 };
  for (let i = 0; i < sim.edges.length; i++) {
    const e = sim.edges[i];
    if (e.broken || (e.mat !== 1 && e.mat !== 2)) continue;
    const a = sim.nodes[e.a], b = sim.nodes[e.b];
    const minX = Math.min(a.x, b.x) - 1.5;
    const maxX = Math.max(a.x, b.x) + 1.5;
    if (wx < minX || wx > maxX) continue;
    const dx = b.x - a.x;
    if (Math.abs(dx) < 0.5) continue;
    const t = Math.max(0, Math.min(1, (wx - a.x) / dx));
    const y = a.y + (b.y - a.y) * t;
    if (y > best.y) {
      best = { hit: true, y, edgeIdx: i, t, slope: (b.y - a.y) / dx };
    }
  }
  return best;
}

function spawnDebrisAndSparks(sim, a, b, mat) {
  const mx = (a.x + b.x) * 0.5, my = (a.y + b.y) * 0.5;
  sim.debris.push(
    { x1: a.x, y1: a.y, x2: mx, y2: my, vx: -0.6 + Math.random() * 0.5, vy: 1.0, ang: 0, vang: -0.14, mat, life: 45 },
    { x1: mx, y1: my, x2: b.x, y2: b.y, vx: 0.1 + Math.random() * 0.5, vy: 0.9, ang: 0, vang: 0.14, mat, life: 45 },
  );
  for (let k = 0; k < 4; k++) {
    sim.sparks.push({ x: mx, y: my, vx: (Math.random() - 0.5) * 4, vy: Math.random() * 3.5 + 0.5, life: 16 });
  }
}

function simulate(level, bridge, maxFrames = 950, options = {}) {
  const sim = createSimState(level, bridge, options);
  const hydEdgesExist = sim.edges.some((e) => e.mat === 6);

  // 检查禁止材质（可选严格模式）
  if (options.enforceMats !== false) {
    const bad = checkMatAllowed(bridge.edges, level.mats);
    if (bad.length > 0) {
      return { ok: false, failKind: 'FORBIDDEN_MAT', bad, cost: calcBridgeCost(bridge.nodes, bridge.edges) };
    }
  }

  for (let frame = 1; frame <= maxFrames; frame++) {
    sim.frame = frame;
    const ev = sim.timeline[sim.curEv];
    if (!ev) {
      const cost = calcBridgeCost(bridge.nodes, bridge.edges);
      return {
        ok: true,
        cost,
        withinBudget: cost <= level.budget,
        maxStress: +(sim.maxStress * 100).toFixed(1),
        maxTension: +(sim.maxTension * 100).toFixed(1),
        maxComp: +(sim.maxComp * 100).toFixed(1),
        broken: sim.brokenCount,
        frames: frame,
        hydRatio: sim.hydRatio,
        debrisSpawned: sim.debris.length,
        stars: (cost <= level.budget ? 1 : 0) + (sim.brokenCount === 0 ? 1 : 0) + 1,
      };
    }

    // 1. 事件时间线驱动
    if (ev.kind === 'DRIVE') {
      if (ev.state === 0) {
        ev.state = 1;
        sim.phaseTimer = 0;
        for (const c of sim.cars) {
          if (c.phase === ev.arg && c.state === 0) c.state = 0; // wait delay
        }
      }
      sim.phaseTimer++;
      let allDone = true;
      for (const c of sim.cars) {
        if (c.phase !== ev.arg) continue;
        if (c.state === 0 && sim.phaseTimer >= c.delay) c.state = 1;
        if (c.state !== 2) allDone = false;
      }
      if (allDone) { ev.state = 2; sim.curEv++; sim.phaseTimer = 0; }
    } else if (ev.kind === 'HYD_OPEN') {
      ev.state = 1;
      if (!sim.hydDisable && hydEdgesExist) {
        sim.hydRatio = Math.min(1, sim.hydRatio + 0.028);
      } else {
        sim.phaseTimer++;
      }
      if (sim.hydRatio >= 1 || (!hydEdgesExist && sim.phaseTimer > 10) || (sim.hydDisable && sim.phaseTimer > 15)) {
        ev.state = 2; sim.curEv++; sim.phaseTimer = 0;
      }
    } else if (ev.kind === 'BOAT') {
      if (ev.state === 0) {
        ev.state = 1;
        for (const b of sim.boats) if (b.phase === ev.arg && b.state === 0) b.state = 1;
      }
      let allDone = true;
      for (const b of sim.boats) {
        if (b.phase !== ev.arg) continue;
        if (b.state !== 2) allDone = false;
      }
      if (allDone) { ev.state = 2; sim.curEv++; sim.phaseTimer = 0; }
    } else if (ev.kind === 'HYD_CLOSE') {
      ev.state = 1;
      sim.hydRatio = Math.max(0, sim.hydRatio - 0.030);
      if (sim.hydRatio <= 0) {
        sim.phaseTimer++;
        if (sim.phaseTimer >= 12) {
          ev.state = 2; sim.curEv++; sim.phaseTimer = 0;
        }
      }
    }

    // 2. 更新液压杆目标长度
    for (const e of sim.edges) {
      if (e.mat === 6) {
        const target = e.restLen * e.hydScale;
        e.curLen = e.restLen + (target - e.restLen) * sim.hydRatio;
      } else {
        e.curLen = e.restLen;
      }
    }

    // 3. 车辆推进（重力 + 坡度分量 + 牵引力 + 阻力 + 防穿模）
    for (const n of sim.nodes) { n.fx = 0; n.fy = 0; }
    for (let ci = 0; ci < sim.cars.length; ci++) {
      const c = sim.cars[ci];
      if (c.state !== 1) continue;

      const rad = (c.angle * Math.PI) / 180;
      const fwx = c.x + Math.cos(rad) * c.halfBase;
      const rwx = c.x - Math.cos(rad) * c.halfBase;
      const hf = sampleDeck(sim, level, fwx);
      const hr = sampleDeck(sim, level, rwx);

      if (hf.hit && hr.hit) {
        c.airborne = false;
        const slopeAvg = (hf.y - hr.y) / Math.max(1, fwx - rwx);
        const slopeAlongDir = slopeAvg * c.dir; // >0 上坡, <0 下坡
        const sinTheta = slopeAlongDir / Math.sqrt(1 + slopeAlongDir * slopeAlongDir);
        // 牵引力 - 重力坡度分量 - 阻力
        const acc = c.power - sinTheta * 0.28 - Math.abs(c.vx) * c.drag;
        let targetVx = c.vx + c.dir * acc;
        if (c.dir === 1) targetVx = Math.max(0.45, Math.min(c.maxSpeed * (slopeAlongDir < -0.08 ? 1.25 : 1.0), targetVx));
        else targetVx = Math.min(-0.45, Math.max(-c.maxSpeed * (slopeAlongDir < -0.08 ? 1.25 : 1.0), targetVx));

        // 防止同向车穿模（对向车允许错车并在桥梁上共同施压，不互相锁死）
        for (let cj = 0; cj < sim.cars.length; cj++) {
          if (ci === cj) continue;
          const o = sim.cars[cj];
          if (o.state !== 1 || o.dir !== c.dir) continue;
          const gap = (o.x - c.x) * c.dir;
          const minGap = c.halfBase + o.halfBase + 10;
          if (gap > 0 && gap < minGap) {
            targetVx *= 0.25;
          }
        }

        c.vx = targetVx;
        c.x += c.vx * DT;
        const fwx2 = c.x + Math.cos(rad) * c.halfBase;
        const rwx2 = c.x - Math.cos(rad) * c.halfBase;
        const hf2 = sampleDeck(sim, level, fwx2);
        const hr2 = sampleDeck(sim, level, rwx2);

        if (hf2.hit && hr2.hit) {
          const sy = (hf2.y + hr2.y) * 0.5 + 11.5;
          if (c.y <= sy + 20 && c.y >= sy - 26) {
            c.y += (sy - c.y) * 0.65;
            c.vy = (hf2.y - c.y + 11.5) * 0.12;
            const angT = (Math.atan2(hf2.y - hr2.y, fwx2 - rwx2) * 180) / Math.PI;
            c.angle += (angT - c.angle) * 0.42;
            // 把轮荷载注入桥面两端节点
            const load = c.mass * GRAVITY * 0.5;
            if (hf2.edgeIdx >= 0) {
              const e = sim.edges[hf2.edgeIdx];
              sim.nodes[e.a].fy -= load * (1 - hf2.t);
              sim.nodes[e.b].fy -= load * hf2.t;
            }
            if (hr2.edgeIdx >= 0) {
              const e = sim.edges[hr2.edgeIdx];
              sim.nodes[e.a].fy -= load * (1 - hr2.t);
              sim.nodes[e.b].fy -= load * hr2.t;
            }
            // 跳台起跳速度加成
            if (level.isJump && slopeAlongDir > 0.20) {
              c.vy = Math.max(c.vy, c.dir * c.vx * slopeAlongDir * 2.15 + 3.0);
            }
          } else {
            c.vy -= GRAVITY * DT * 0.9;
            c.y += c.vy * DT;
          }
        } else {
          // 刚脱离路面（如断桥边缘/跳台唇口）
          c.airborne = true;
          c.vy = Math.max(c.vy, level.isJump ? Math.abs(c.vx) * 0.48 + 3.4 : 0.2);
          c.y += c.vy * DT;
          // 断桥前轮先坠落并翻滚！
          if (!level.isJump) c.angle -= c.dir * 3.8;
        }
      } else {
        // 空中/坠落态
        c.airborne = true;
        c.x += c.vx * DT * 0.98;
        c.vy -= GRAVITY * DT * 1.15;
        c.y += c.vy * DT;
        if (!level.isJump) c.angle -= c.dir * 2.8;
        // 落到桥面或对岸接坡
        const hc = sampleDeck(sim, level, c.x);
        if (hc.hit && c.y <= hc.y + 13 && c.y >= hc.y - 16 && c.vy < 0) {
          c.y = hc.y + 11.5;
          c.vy = 0;
          c.airborne = false;
          c.angle *= 0.6;
        }
      }

      if (c.y < WATER_Y + 4) {
        c.state = 3;
        return {
          ok: false, failKind: 'CAR_WATER', broken: sim.brokenCount,
          maxStress: +(sim.maxStress * 100).toFixed(1), frame, debrisSpawned: sim.debris.length,
        };
      }
      if ((c.dir === 1 && c.x >= c.goalX) || (c.dir === -1 && c.x <= c.goalX)) {
        c.state = 2;
      }
    }

    // 4. 船只推进与净空碰撞检测
    for (const b of sim.boats) {
      if (b.state !== 1) continue;
      b.x += b.dir * b.speed * DT;
      // 与所有未断裂杆件做精确线段-船体矩形相交检测（支持开合抬起后从下方无碰撞通过！）
      const bxL = b.x - b.halfW, bxR = b.x + b.halfW;
      for (const e of sim.edges) {
        if (e.broken) continue;
        const na = sim.nodes[e.a], nb = sim.nodes[e.b];
        const eMinX = Math.min(na.x, nb.x), eMaxX = Math.max(na.x, nb.x);
        if (eMaxX < bxL || eMinX > bxR) continue;
        // 计算线段落在 [bxL, bxR] 区间内的最低 Y
        const dx = nb.x - na.x;
        let lowY = Math.min(na.y, nb.y);
        if (Math.abs(dx) > 0.5) {
          const t0 = Math.max(0, Math.min(1, (bxL - na.x) / dx));
          const t1 = Math.max(0, Math.min(1, (bxR - na.x) / dx));
          const y0 = na.y + (nb.y - na.y) * t0;
          const y1 = na.y + (nb.y - na.y) * t1;
          lowY = Math.min(y0, y1);
        }
        if (lowY < b.topY) {
          b.state = 3;
          return {
            ok: false, failKind: 'BOAT_HIT', frame, boatX: +b.x.toFixed(1),
            minEdgeY: +lowY.toFixed(1), boatTopY: b.topY, hydRatio: +sim.hydRatio.toFixed(2),
          };
        }
      }
      if ((b.dir === 1 && b.x >= b.goalX) || (b.dir === -1 && b.x <= b.goalX)) {
        b.state = 2;
      }
    }

    // 5. 桁架 Verlet + PBD 求解
    for (const n of sim.nodes) n.mass = 0.16;
    for (const e of sim.edges) {
      if (e.broken) continue;
      const hm = e.restLen * MAT[e.mat].mass * 0.5;
      sim.nodes[e.a].mass += hm;
      sim.nodes[e.b].mass += hm;
    }

    for (const e of sim.edges) e.forceAcc = 0;
    for (let s = 0; s < SUBSTEPS; s++) {
      for (const n of sim.nodes) {
        if (n.fixed) continue;
        const vx = (n.x - n.ox) * DAMPING;
        const vy = (n.y - n.oy) * DAMPING;
        n.ox = n.x;
        n.oy = n.y;
        const ay = -GRAVITY + n.fy / n.mass;
        n.x += vx;
        n.y += vy + ay * DT * DT * 0.6;
        if (n.y < WATER_Y - 12) { n.y = WATER_Y - 12; n.oy = n.y; }
      }
      for (let it = 0; it < ITERATIONS; it++) {
        for (const e of sim.edges) {
          if (e.broken) continue;
          const na = sim.nodes[e.a], nb = sim.nodes[e.b];
          const dx = nb.x - na.x, dy = nb.y - na.y;
          const d = Math.hypot(dx, dy);
          if (d < 0.001) continue;
          const m = MAT[e.mat];
          // 缆绳只抗拉不抗压
          if (m.minComp && d < e.curLen) continue;
          const diff = (d - e.curLen) / d;
          const wA = na.fixed ? 0 : 1 / na.mass;
          const wB = nb.fixed ? 0 : 1 / nb.mass;
          const wSum = wA + wB;
          if (wSum <= 0) continue;
          const cx = dx * diff * m.stiff;
          const cy = dy * diff * m.stiff;
          if (!na.fixed) { na.x += cx * (wA / wSum); na.y += cy * (wA / wSum); }
          if (!nb.fixed) { nb.x -= cx * (wB / wSum); nb.y -= cy * (wB / wSum); }
          // 累计真实 PBD 轴向修正量（>0 拉力, <0 压力）
          e.forceAcc += (d - e.curLen);
        }
      }
    }

    // 6. 应力计算（基于真实 PBD 累计轴力，区分拉/压 + 断杆生成碎片）
    for (const e of sim.edges) {
      if (e.broken) continue;
      const na = sim.nodes[e.a], nb = sim.nodes[e.b];
      const fNorm = e.forceAcc / Math.max(1, e.curLen);
      const m = MAT[e.mat];
      let inst = 0;
      if (fNorm >= 0) {
        inst = fNorm / m.tens;
        e.signed = 1;
        if (inst > sim.maxTension) sim.maxTension = inst;
      } else if (!m.minComp) {
        inst = -fNorm / m.comp;
        e.signed = -1;
        if (inst > sim.maxComp) sim.maxComp = inst;
      } else {
        e.signed = 0;
      }
      e.stress = e.stress * 0.58 + inst * 0.42;
      if (e.stress > sim.maxStress) sim.maxStress = e.stress;

      // 液压杆在开桥动作期不因运动惯性误断
      const isHydActive = (ev && (ev.kind === 'HYD_OPEN' || ev.kind === 'HYD_CLOSE' || ev.kind === 'BOAT'));
      if (e.stress >= 1.0 && frame > 4 && !(isHydActive && e.mat === 6)) {
        e.broken = 1;
        sim.brokenCount++;
        spawnDebrisAndSparks(sim, na, nb, e.mat);
      }
      if ((e.mat === 1 || e.mat === 2) && Math.min(na.y, nb.y) < sim.minDeckY) {
        sim.minDeckY = Math.min(na.y, nb.y);
      }
    }

    // 7. 自由碎片与火花更新
    for (const db of sim.debris) {
      if (db.life <= 0) continue;
      db.life--;
      db.vy -= GRAVITY * 0.35;
      db.x1 += db.vx; db.x2 += db.vx;
      db.y1 += db.vy; db.y2 += db.vy;
      db.ang += db.vang;
    }
    for (const sp of sim.sparks) {
      if (sp.life <= 0) continue;
      sp.life--;
      sp.vy -= 0.25;
      sp.x += sp.vx; sp.y += sp.vy;
    }
  }
  return { ok: false, failKind: 'TIMEOUT', broken: sim.brokenCount, maxStress: +(sim.maxStress * 100).toFixed(1) };
}

// ---------- 20 关完整配置 ----------
const LEVELS = [
  {
    id: 1, name: '溪流初渡', theme: 1, tag: '基础桁架',
    leftX: -60, leftY: 0, rightX: 60, rightY: 0, goalX: 122,
    budget: 560, mats: '13', isJump: false,
    cars: [{ type: 1, dir: 1, delay: 4, phase: 1 }],
    boats: [],
    timeline: [{ kind: 'DRIVE', arg: 1, label: '轿车过桥' }],
    ref: buildPratt(-60, 60, 0, 0, 2, 42, 1, 3, 3),
  },
  {
    id: 2, name: '加强桥面', theme: 1, tag: '加强路面',
    leftX: -80, leftY: 0, rightX: 80, rightY: 0, goalX: 138,
    budget: 980, mats: '123', isJump: false,
    cars: [{ type: 2, dir: 1, delay: 4, phase: 1 }],
    boats: [],
    timeline: [{ kind: 'DRIVE', arg: 1, label: '货车过桥' }],
    ref: buildPratt(-80, 80, 0, 0, 3, 46, 2, 3, 3),
  },
  {
    id: 3, name: '浅滩石墩', theme: 1, tag: '中央桥墩',
    leftX: -120, leftY: 0, rightX: 120, rightY: 0, goalX: 162,
    budget: 1850, mats: '123', isJump: false,
    cars: [{ type: 6, dir: 1, delay: 4, phase: 1 }],
    boats: [],
    timeline: [{ kind: 'DRIVE', arg: 1, label: '校车过桥' }],
    ref: buildPierBridge(-120, 0, 120, 0, -56, 0, 2, 3),
  },
  {
    id: 4, name: '货运试炼', theme: 2, tag: '重载编队',
    leftX: -100, leftY: 0, rightX: 100, rightY: 0, goalX: 148,
    budget: 1750, mats: '123', isJump: false,
    cars: [
      { type: 2, dir: 1, delay: 4, phase: 1 },
      { type: 7, dir: 1, delay: 62, phase: 1 },
    ],
    boats: [],
    timeline: [{ kind: 'DRIVE', arg: 1, label: '双车重载' }],
    ref: buildPratt(-100, 100, 0, 0, 4, 56, 2, 3, 3, [{x: -100, y: -38, links: [1]}, {x: 100, y: -38, links: [3]}]),
  },
  {
    id: 5, name: '双向会车', theme: 1, tag: '双向对开',
    leftX: -90, leftY: 0, rightX: 90, rightY: 0, goalX: 142,
    budget: 1420, mats: '123', isJump: false,
    cars: [
      { type: 1, dir: 1, startX: -130, goalX: 142, delay: 4, phase: 1 },
      { type: 5, dir: -1, startX: 130, goalX: -142, delay: 8, phase: 1 },
    ],
    boats: [],
    timeline: [{ kind: 'DRIVE', arg: 1, label: '双向会车' }],
    ref: buildPratt(-90, 90, 0, 0, 3, 46, 2, 3, 3),
  },
  {
    id: 6, name: '钢构初探', theme: 2, tag: '钢材桁架',
    leftX: -120, leftY: 0, rightX: 120, rightY: 0, goalX: 162,
    budget: 2900, mats: '1234', isJump: false,
    cars: [{ type: 7, dir: 1, delay: 4, phase: 1 }],
    boats: [],
    timeline: [{ kind: 'DRIVE', arg: 1, label: '翻斗重压' }],
    ref: buildPratt(-120, 120, 0, 0, 4, 54, 2, 4, 4),
  },
  {
    id: 7, name: '索道初体验', theme: 3, tag: '斜拉缆绳',
    leftX: -120, leftY: 0, rightX: 120, rightY: 0, goalX: 162,
    budget: 2850, mats: '12345', isJump: false,
    cars: [
      { type: 1, dir: 1, delay: 4, phase: 1 },
      { type: 5, dir: 1, delay: 56, phase: 1 },
    ],
    boats: [],
    timeline: [{ kind: 'DRIVE', arg: 1, label: '双车斜拉' }],
    ref: buildCableStayed(-120, 120, 0, 0, 88, 2, 3, 5, 4),
  },
  {
    id: 8, name: '坡道登高', theme: 2, tag: '上坡牵引',
    leftX: -100, leftY: -20, rightX: 100, rightY: 20, goalX: 150,
    budget: 2550, mats: '1234', isJump: false,
    cars: [{ type: 4, dir: 1, delay: 4, phase: 1 }],
    boats: [],
    timeline: [{ kind: 'DRIVE', arg: 1, label: '爬坡冲刺' }],
    ref: buildPratt(-100, 100, -20, 20, 4, 48, 2, 4, 4),
  },
  {
    id: 9, name: '顺流缓降', theme: 5, tag: '下坡制动',
    leftX: -110, leftY: 20, rightX: 110, rightY: -20, goalX: 155,
    budget: 2750, mats: '1234', isJump: false,
    cars: [{ type: 6, dir: 1, delay: 4, phase: 1 }],
    boats: [],
    timeline: [{ kind: 'DRIVE', arg: 1, label: '校车下坡' }],
    ref: buildPratt(-110, 110, 20, -20, 4, 52, 2, 4, 4),
  },
  {
    id: 10, name: '潮汐开合', theme: 4, tag: '液压吊桥',
    leftX: -100, leftY: 0, rightX: 100, rightY: 0, goalX: 150,
    budget: 2300, mats: '12346', isJump: false,
    cars: [{ type: 1, dir: 1, delay: 4, phase: 1 }],
    boats: [{ startX: -44, goalX: 44, topY: 10, halfW: 13, speed: 2.4, phase: 1 }],
    timeline: [
      { kind: 'HYD_OPEN', arg: 1, label: '液压抬桥' },
      { kind: 'BOAT', arg: 1, label: '帆船通航' },
      { kind: 'HYD_CLOSE', arg: 1, label: '合桥复位' },
      { kind: 'DRIVE', arg: 1, label: '轿车过桥' },
    ],
    ref: buildDoubleDrawbridge(-100, 100, 0, 2, 4, 0.35, 1, false),
  },
  {
    id: 11, name: '断崖飞跃', theme: 2, tag: '跳台飞跃',
    leftX: -120, leftY: 0, rightX: 110, rightY: -10, goalX: 158,
    budget: 1150, mats: '1234', isJump: true,
    cars: [{ type: 4, dir: 1, delay: 4, phase: 1 }],
    boats: [],
    timeline: [{ kind: 'DRIVE', arg: 1, label: '跑车跃谷' }],
    ref: buildJumpRamp(-120, 110, 0, -10, 2, 3),
  },
  {
    id: 12, name: '峡谷双跨', theme: 3, tag: '双向大跨',
    leftX: -120, leftY: 0, rightX: 120, rightY: 0, goalX: 164,
    budget: 3950, mats: '12345', isJump: false,
    cars: [
      { type: 5, dir: 1, startX: -158, goalX: 164, delay: 4, phase: 1 },
      { type: 2, dir: -1, startX: 158, goalX: -164, delay: 12, phase: 1 },
    ],
    boats: [],
    timeline: [{ kind: 'DRIVE', arg: 1, label: '双向重载' }],
    ref: buildCableStayed(-120, 120, 0, 0, 92, 2, 4, 5, 4),
  },
  {
    id: 13, name: '巨轮过境', theme: 4, tag: '双叶开合',
    leftX: -110, leftY: 0, rightX: 110, rightY: 0, goalX: 158,
    budget: 2550, mats: '123456', isJump: false,
    cars: [{ type: 2, dir: 1, delay: 4, phase: 1 }],
    boats: [{ startX: -52, goalX: 52, topY: 14, halfW: 16, speed: 2.1, phase: 1 }],
    timeline: [
      { kind: 'HYD_OPEN', arg: 1, label: '双叶抬升' },
      { kind: 'BOAT', arg: 1, label: '巨轮过境' },
      { kind: 'HYD_CLOSE', arg: 1, label: '双叶合拢' },
      { kind: 'DRIVE', arg: 1, label: '货车通行' },
    ],
    ref: buildDoubleDrawbridge(-110, 110, 0, 2, 4, 0.34, 1, false),
  },
  {
    id: 14, name: '重卡险滩', theme: 5, tag: '钢材必选',
    leftX: -120, leftY: 0, rightX: 120, rightY: 0, goalX: 164,
    budget: 2850, mats: '1234', isJump: false,
    cars: [{ type: 3, dir: 1, delay: 4, phase: 1 }],
    boats: [],
    timeline: [{ kind: 'DRIVE', arg: 1, label: '重卡过桥' }],
    ref: buildPratt(-120, 120, 0, 0, 4, 56, 2, 4, 4),
  },
  {
    id: 15, name: '轻木节流', theme: 1, tag: '极限预算',
    leftX: -80, leftY: 0, rightX: 80, rightY: 0, goalX: 136,
    budget: 820, mats: '123', isJump: false,
    cars: [
      { type: 1, dir: 1, delay: 4, phase: 1 },
      { type: 4, dir: 1, delay: 48, phase: 1 },
    ],
    boats: [],
    timeline: [{ kind: 'DRIVE', arg: 1, label: '双车节流' }],
    ref: buildPratt(-80, 80, 0, 0, 3, 44, 1, 3, 3),
  },
  {
    id: 16, name: '下承悬臂', theme: 5, tag: '下承桁架',
    leftX: -110, leftY: 10, rightX: 110, rightY: 10, goalX: 158,
    budget: 2650, mats: '1234', isJump: false,
    cars: [
      { type: 4, dir: 1, startX: -148, goalX: 158, delay: 4, phase: 1 },
      { type: 5, dir: -1, startX: 148, goalX: -158, delay: 14, phase: 1 },
    ],
    boats: [],
    timeline: [{ kind: 'DRIVE', arg: 1, label: '双向疾行' }],
    ref: buildUnderslung(-110, 110, 10, 10, 4, 48, 2, 4, 4),
  },
  {
    id: 17, name: '三联悬索', theme: 3, tag: '长跨斜拉',
    leftX: -130, leftY: 0, rightX: 130, rightY: 0, goalX: 168,
    budget: 4200, mats: '12345', isJump: false,
    cars: [
      { type: 6, dir: 1, startX: -165, goalX: 168, delay: 4, phase: 1 },
      { type: 1, dir: -1, startX: 165, goalX: -168, delay: 16, phase: 1 },
    ],
    boats: [],
    timeline: [{ kind: 'DRIVE', arg: 1, label: '校车对开' }],
    ref: buildCableStayed(-130, 130, 0, 0, 96, 2, 4, 5, 4),
  },
  {
    id: 18, name: '双阶段潮门', theme: 5, tag: '多阶段时间线',
    leftX: -100, leftY: 0, rightX: 100, rightY: 0, goalX: 152,
    budget: 2350, mats: '12346', isJump: false,
    cars: [
      { type: 1, dir: 1, delay: 4, phase: 1 },
      { type: 7, dir: 1, delay: 6, phase: 2 },
    ],
    boats: [{ startX: -50, goalX: 50, topY: 12, halfW: 15, speed: 2.2, phase: 1 }],
    timeline: [
      { kind: 'DRIVE', arg: 1, label: '阶段1:轿车' },
      { kind: 'HYD_OPEN', arg: 1, label: '液压抬桥' },
      { kind: 'BOAT', arg: 1, label: '驳船通航' },
      { kind: 'HYD_CLOSE', arg: 1, label: '合桥复位' },
      { kind: 'DRIVE', arg: 2, label: '阶段2:翻斗' },
    ],
    ref: buildDoubleDrawbridge(-100, 100, 0, 2, 4, 0.35, 1, false),
  },
  {
    id: 19, name: '港湾双航', theme: 4, tag: '双向开合',
    leftX: -110, leftY: 0, rightX: 110, rightY: 0, goalX: 158,
    budget: 2550, mats: '123456', isJump: false,
    cars: [
      { type: 2, dir: 1, startX: -148, goalX: 158, delay: 4, phase: 1 },
      { type: 1, dir: -1, startX: 148, goalX: -158, delay: 10, phase: 1 },
    ],
    boats: [
      { startX: -52, goalX: 52, topY: 13, halfW: 15, speed: 2.3, phase: 1 },
    ],
    timeline: [
      { kind: 'HYD_OPEN', arg: 1, label: '抬桥放船' },
      { kind: 'BOAT', arg: 1, label: '帆船通过' },
      { kind: 'HYD_CLOSE', arg: 1, label: '合桥复位' },
      { kind: 'DRIVE', arg: 1, label: '双向会车' },
    ],
    ref: buildDoubleDrawbridge(-110, 110, 0, 2, 4, 0.34, 1, false),
  },
  {
    id: 20, name: '终极跨海', theme: 4, tag: '终极综合',
    leftX: -120, leftY: 0, rightX: 120, rightY: 0, goalX: 164,
    budget: 2950, mats: '123456', isJump: false,
    cars: [
      { type: 4, dir: 1, startX: -158, goalX: 164, delay: 4, phase: 1 },
      { type: 5, dir: -1, startX: 158, goalX: -164, delay: 8, phase: 1 },
      { type: 3, dir: 1, startX: -158, goalX: 164, delay: 8, phase: 2 },
    ],
    boats: [
      { startX: -54, goalX: 54, topY: 14, halfW: 16, speed: 2.2, phase: 1 },
    ],
    timeline: [
      { kind: 'DRIVE', arg: 1, label: '阶段1:双向' },
      { kind: 'HYD_OPEN', arg: 1, label: '双叶抬桥' },
      { kind: 'BOAT', arg: 1, label: '巨轮通行' },
      { kind: 'HYD_CLOSE', arg: 1, label: '合桥复位' },
      { kind: 'DRIVE', arg: 2, label: '阶段2:重卡' },
    ],
    ref: buildDoubleDrawbridge(-120, 120, 0, 2, 4, 0.34, 1, false),
  },
];

// ---------- 运行全部 20 关正例 ----------
console.log('=== 20 关参考解物理校验 ===');
let passCount = 0;
for (const lv of LEVELS) {
  const res = simulate(lv, lv.ref);
  const okStr = (res.ok && res.withinBudget && res.broken === 0) ? 'PASS' : 'FAIL';
  if (okStr === 'PASS') passCount++;
  console.log(
    `L${String(lv.id).padStart(2, '0')} ${lv.name.padEnd(6, '　')} [${okStr}] ` +
    `cost=${res.cost}/${lv.budget} stress=${res.maxStress}% (T:${res.maxTension}% C:${res.maxComp}%) ` +
    `broken=${res.broken} frames=${res.frames || '-'} fail=${res.failKind || '-'}`
  );
}
console.log(`正例汇总: ${passCount}/20 通过`);

// ---------- 严格负例校验 ----------
console.log('\n=== 严格负例校验（必须全部如预期失败） ===');
const negTests = [
  {
    name: 'L01 纯路面（无桁架）必须断裂落水',
    expectFail: 'CAR_WATER',
    run: () => simulate(LEVELS[0], buildPratt(-60, 60, 0, 0, 2, 0, 1, 3, 3)),
  },
  {
    name: 'L14 重卡纯木桁架必须断裂落水',
    expectFail: 'CAR_WATER',
    run: () => simulate(LEVELS[13], buildPratt(-120, 120, 0, 0, 4, 56, 1, 3, 3)),
  },
  {
    name: 'L10 液压吊桥未分裂(split=0) 必然拉断/撞船失败',
    expectFail: ['BOAT_HIT', 'CAR_WATER'],
    run: () => simulate(LEVELS[9], buildDoubleDrawbridge(-100, 100, 0, 2, 4, 0.35, 0, false)),
  },
  {
    name: 'L10 液压吊桥未开启(hydDisable) 放高船必撞',
    expectFail: 'BOAT_HIT',
    run: () => simulate(LEVELS[9], buildDoubleDrawbridge(-90, 90, 0, 2, 4, 0.34, 1, false), 650, { disableHydraulic: true }),
  },
  {
    name: 'L01 使用禁用钢材必须拦截',
    expectFail: 'FORBIDDEN_MAT',
    run: () => simulate(LEVELS[0], buildPratt(-60, 60, 0, 0, 2, 42, 1, 4, 4)),
  },
  {
    name: 'L13 巨轮无液压纯静态钢桥必撞',
    expectFail: 'BOAT_HIT',
    run: () => simulate(LEVELS[12], buildPratt(-110, 110, 0, 0, 4, 48, 2, 4, 4)),
  },
];

let negPass = 0;
for (const nt of negTests) {
  const res = nt.run();
  const ok = !res.ok && (Array.isArray(nt.expectFail) ? nt.expectFail.includes(res.failKind) : res.failKind === nt.expectFail);
  if (ok) negPass++;
  console.log(`[${ok ? 'OK' : 'UNEXPECTED'}] ${nt.name} -> ok=${res.ok} fail=${res.failKind} stress=${res.maxStress ?? '-'}% broken=${res.broken ?? '-'} frame=${res.frame ?? '-'} debris=${res.debrisSpawned ?? '-'}`);
}
console.log(`负例汇总: ${negPass}/${negTests.length} 符合预期`);

if (process.argv.includes('--dump-json')) {
  const out = path.join(__dirname, 'levels.json');
  fs.writeFileSync(out, JSON.stringify({ MAT, CAR_SPEC, LEVELS }, null, 2));
  console.log('已输出:', out);
}

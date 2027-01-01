import assert from 'node:assert/strict';
import {stripTypeScriptTypes} from 'node:module';
import {mkdtemp, readFile, writeFile, rm} from 'node:fs/promises';
import {join} from 'node:path';
import VM from '../../SnapX/scratch-gui/node_modules/scratch-vm/src/index.js';
import stage from './stage-language.cjs';

const temp = await mkdtemp('/private/tmp/sx-fix-comp-');
const machines = [];
function fresh() {
  const vm = new VM();
  machines.push(vm);
  return vm;
}
const script = body => '当 绿旗被点击 {\n' + body + '\n}';
const project = (body, local = '', global = '') =>
  '舞台 {\n' + global + '\n}\n角色 A {\n' + local + '\n' + script(body) + '\n}';
const role = vm => vm.runtime.targets.find(t => !t.isStage);
const serialized = vm => JSON.parse(vm.toJSON()).targets;
const byOp = (target, op) => Object.values(target.blocks).filter(b => b.opcode === op);
try {
  await writeFile(join(temp,'package.json'),'{"type":"module"}');
  await stage(temp);
  const {SnapXAstBridge:B} = await import(join(temp,'extension/language/snapx-ast-bridge.js'));
  const {SnapXDiagnostics:D} = await import(join(temp,'extension/language/snapx-diagnostics.js'));
  const errors = (text,vm) => D.analyze(text,vm).diagnostics.filter(i => i.severity === 'error');
  const expect = (text,code,vm) => {
    const issues = errors(text,vm);
    const issue = issues.find(i => i.code === code);
    assert.ok(issue, code + ': ' + text + ' ' + JSON.stringify(issues));
    assert.equal(issue.can_convert_to_sb3,false);
    return issue;
  };
  async function compile(text,vm = fresh(),previous) {
    assert.deepEqual(errors(text,vm),[]);
    await B.applyDslToProject(vm,text,{previous});
    return vm;
  }
  const keys = ['变量','列表','造型','声音'];
  const kw = await compile(project(['变量 += 1','变量+=1','列表 += 1','造型 += 1','声音 += 1',
    '变量 = 5','改变变量("变量", 1)','角色.变量 += 1'].join('\n'),keys.map(k=>'变量: "'+k+'" = 0').join('\n')));
  const kt = serialized(kw)[1];
  assert.deepEqual(Object.values(kt.variables).map(v=>v[0]).sort(),keys.slice().sort());
  assert.equal(kt.sounds.length,0);
  assert.notEqual(kt.costumes[0].name,'+=');
  const actions = [];
  for (let b = byOp(kt,'event_whenflagclicked')[0]; b.next;) {
    b = kt.blocks[b.next];
    actions.push(b.fields.VARIABLE[0]);
    const [name,id] = b.fields.VARIABLE;
    kw.runtime.getOpcodeFunction(b.opcode)({VARIABLE:{name,id},VALUE:b.inputs.VALUE[1][1]},{target:role(kw)});
  }
  assert.deepEqual(actions,['变量','变量','列表','造型','声音','变量','变量','变量']);
  assert.equal(byOp(kt,'data_changevariableby').length,7);
  assert.equal(Number(role(kw).lookupVariableByNameAndType('变量','').value),7);
  console.log('PASS keyword assignments, assets and VM values');

  const options = [
    ['all','stopAll',['','全部','全部脚本','所有','所有脚本','all']],
    ['this script','stopThisScript',['当前脚本','这个脚本','该脚本','此脚本','this script']],
    ['other scripts in sprite','stopOtherTargetThreads',['其他脚本','该角色的其他脚本','当前角色的其他脚本',
      'other scripts in sprite','other scripts in stage','舞台的其他脚本']],
  ];
  for (const [option,callback,aliases] of options) {
    const other = callback === 'stopOtherTargetThreads';
    const bodies = aliases.map(alias => '停止(' + JSON.stringify(alias) + ')');
    if (option === 'all') bodies.push('停止()');
    const stacks = bodies.map(b => script(b + (other ? '\n说(1)' : ''))).join('\n');
    const vm = await compile('舞台 {\n'+stacks+'\n}\n角色 A {\n'+stacks+'\n}');
    for (const t of serialized(vm)) {
      const stops = byOp(t,'control_stop');
      assert.equal(stops.length,bodies.length);
      for (const b of stops) {
        const STOP_OPTION = b.fields.STOP_OPTION[0];
        assert.equal(STOP_OPTION,other && t.isStage ? 'other scripts in stage' : option);
        assert.equal(!!b.next,other);
        assert.equal(b.mutation.hasnext,String(other));
        const calls = [];
        vm.runtime.getOpcodeFunction('control_stop')({STOP_OPTION},{[callback]:()=>calls.push(callback)});
        assert.deepEqual(calls,[callback]);
      }
    }
  }
  const bad = project('停止("香蕉")');
  expect(bad,'E_STOP_OPTION');
  await assert.rejects(B.applyDslToProject(fresh(),bad),{code:'E_STOP_OPTION'});
  for (const stmt of ['停止()','停止("全部脚本")','停止("这个脚本")','重复 无限 次 {\n}',
    '重复无限次 {\n}','forever {\n}','重复 {\n}','删除此克隆体()']) {
    const tail = stmt+'\n// 注释\n\n说(1)';
    expect(project(tail),stmt.startsWith('删除') ? 'E_AFTER_DELETE' : 'E_AFTER_STOP');
    await assert.rejects(B.applyDslToProject(fresh(),project(tail)),/终止积木/);
    const vm = await compile(project(stmt));
    const t = serialized(vm)[1];
    const cap = t.blocks[byOp(t,'event_whenflagclicked')[0].next];
    assert.equal(cap.next,null);
    if (stmt.includes('{')) assert.equal(cap.opcode,'control_forever');
  }
  const count = await compile(project('重复 [无限] 次 {\n}\n说(1)','变量: 无限 = 2'));
  assert.ok(byOp(serialized(count)[1],'control_repeat')[0].next);
  const legacy = await compile(project('停止("其他脚本")\n说("旧")'));
  const original = Object.values(role(legacy).blocks._blocks).find(b=>b.opcode === 'control_stop');
  original.fields.STOP_OPTION.value = 'all';
  original.mutation.hasnext = 'false';
  const old = B.projectToDsl(legacy);
  expect(old.replace('"旧"','"新"'),'E_AFTER_STOP',legacy);
  await compile(old.replace('角色 A {','角色 A {\n'+script('说(2)')),legacy,old);
  assert.equal(role(legacy).blocks._blocks[original.id],original);
  console.log('PASS stop primitives, cap guards and unchanged legacy stack');

  const commands = ['移到("鼠标指针")','移到("随机位置")','滑行到("随机位置", 1)','面向("鼠标指针")',
    '说(碰到("舞台边缘"))','说(碰到("边缘"))','说(到("鼠标指针")的距离)','克隆("自己")'];
  const targets = ['鼠标指针','随机位置','舞台边缘','边缘','自己'];
  for (const literal of [false,true]) {
    const vm = await compile(project(commands.join('\n')) + (literal ? targets.map(k=>'\n角色 '+k+' {\n}').join('') : ''));
    const t = serialized(vm)[1];
    for (const [op,key,values] of [
      ['motion_goto_menu','TO',['_mouse_','_random_']], ['motion_glideto_menu','TO',['_random_']],
      ['motion_pointtowards_menu','TOWARDS',['_mouse_']], ['sensing_touchingobjectmenu','TOUCHINGOBJECTMENU',['_edge_','_edge_']],
      ['sensing_distancetomenu','DISTANCETOMENU',['_mouse_']], ['control_create_clone_of_menu','CLONE_OPTION',['_myself_']],
    ]) {
      const actual = byOp(t,op).map(b=>b.fields[key][0]);
      assert.deepEqual(actual.sort(),(literal ? values.map((val,i)=>val === '_edge_' ? targets[2+i] :
        val === '_mouse_' ? targets[0] : val === '_random_' ? targets[1] : '自己') : values).sort(),op);
    }
    if (literal) vm.runtime.getSpriteTargetByName('鼠标指针').setXY(63,21);
    const menu = byOp(t,'motion_goto_menu').find(b=>b.fields.TO[0] === (literal ? '鼠标指针' : '_mouse_'));
    vm.runtime.getOpcodeFunction('motion_goto')({TO:menu.fields.TO[0]},
      {target:role(vm),ioQuery:(_device,key)=>key === 'getScratchX' ? 31 : -14});
    assert.deepEqual([role(vm).x,role(vm).y],literal ? [63,21] : [31,-14]);
  }
  console.log('PASS six menus, later sprite collisions and motion primitive');

  const maths = await compile(project(['说(数字(0))','说(数字("0"))','说(数字(""))','说(数字(123))',
    '说(e^(2) + 10^(2))','移动(数字(0))','说("空槽()")','如果 (空槽()) {','空槽()','}'].join('\n')));
  const mathTarget = serialized(maths)[1];
  const messages = byOp(mathTarget,'looks_say').map(b=>b.inputs.MESSAGE[1]);
  assert.deepEqual(messages.filter(Array.isArray).map(x=>JSON.stringify(x)).sort(),
    [[4,'0'],[4,'0'],[4,''],[4,'123'],[10,'空槽()']].map(x=>JSON.stringify(x)).sort());
  const add = byOp(mathTarget,'operator_add')[0];
  const numbers = ['NUM1','NUM2'].map(slot=>{
    const pow = mathTarget.blocks[add.inputs[slot][1]];
    assert.equal(pow.opcode,'operator_mathop');
    return maths.runtime.getOpcodeFunction(pow.opcode)({OPERATOR:pow.fields.OPERATOR[0],NUM:pow.inputs.NUM[1][1]});
  });
  assert.deepEqual(numbers,[Math.exp(2),100]);
  assert.equal(maths.runtime.getOpcodeFunction(add.opcode)({NUM1:numbers[0],NUM2:numbers[1]}),Math.exp(2)+100);
  assert.equal(byOp(serialized(await compile(B.projectToDsl(maths)))[1],'operator_mathop').length,2);
  for (const stmt of ['说(空槽())','移动(空槽())','等待(空槽())','得分 = 空槽()','加入列表(空槽(), "L")']) {
    const code = project(stmt,'变量: 得分 = 0\n列表: L = []');
    expect(code,'E_EMPTY_SLOT');
    await assert.rejects(B.applyDslToProject(fresh(),code),/普通输入/);
  }
  console.log('PASS numeric shadows, exponent precedence, math primitives and empty slots');

  const declarations = '列表: L = []\n列表: "my list" = []';
  const listOps = ['加入列表(1, @)','删除列表项(1, @)','清空列表(@)','插入列表项(1, 1, @)',
    '替换列表项(1, @, 2)','说(列表项(1, @))','说(查找列表编号(1, @))','说(列表长度(@))',
    '说(列表包含(@, 1))','说(列表内容(@))','显示列表(@)','隐藏列表(@)'];
  const scoped = ['舞台.L','角色.L','舞台."my list"','角色."my list"'];
  const source = project(scoped.flatMap(key=>listOps.map(op=>op.replace('@',key))).join('\n'),declarations,declarations);
  const listVm = await compile(source);
  const printed = B.projectToDsl(listVm);
  for (const key of scoped) assert.equal(printed.split(key).length-1,listOps.length,key);
  const clean = await compile(printed);
  const loaded = fresh();
  await loaded.loadProject(clean.toJSON());
  for (const vm of [listVm,clean,loaded]) {
    const [stage,actor] = serialized(vm);
    for (const owner of [stage,actor]) {
      assert.equal(Object.keys(owner.lists).length,2);
      for (const [id,[name]] of Object.entries(owner.lists)) {
        const refs = Object.values(actor.blocks).filter(b=>b.fields?.LIST?.[1] === id);
        // SB3 inlines data_listcontents as [13, displayName, listId].
        const inline = byOp(actor,'looks_say').map(b=>b.inputs.MESSAGE[1]).filter(v=>v[0] === 13 && v[2] === id);
        assert.deepEqual(inline,[[13,name,id]]);
        assert.equal(new Set(refs.map(b=>b.opcode)).size,listOps.length-1,owner.name+'.'+name);
        assert.ok(refs.every(b=>b.fields.LIST[0] === name));
      }
    }
  }
  const edit = await compile(project('加入列表(1, 舞台.L)\n说(列表长度(舞台.L))',declarations,declarations));
  for (const owner of ['角色','舞台']) {
    const previous = B.projectToDsl(edit);
    await compile(previous.replaceAll(/(角色|舞台)\.L/g,owner+'.L'),edit,previous);
    const target = role(edit);
    const list = (owner === '角色' ? target : edit.runtime.getTargetForStage()).lookupVariableByNameAndType('L','list');
    const refs = Object.values(target.blocks._blocks).filter(b=>b.fields.LIST);
    assert.equal(refs.length,2);
    assert.ok(refs.every(b=>b.fields.LIST.id === list.id));
    for (const b of refs) {
      const field = b.fields.LIST;
      if (b.opcode === 'data_addtolist') edit.runtime.getOpcodeFunction(b.opcode)(
        {LIST:{name:field.value,id:field.id},ITEM:owner},{target});
    }
    assert.deepEqual(list.value,[owner]);
  }
  const missing = project('说(列表项(1, 舞台.L))','列表: L = []');
  expect(missing,'E_LIST_SCOPE');
  await assert.rejects(B.applyDslToProject(fresh(),missing),/找不到列表/);
  expect(project('说(角色.L[1])',declarations),'E_LIST_SCOPE');
  const literal = await compile(project('加入列表(1, "舞台.L")','列表: "舞台.L" = []'));
  assert.equal(byOp(serialized(literal)[1],'data_addtolist')[0].fields.LIST[0],'舞台.L');
  console.log('PASS 12 list operations x 4 scopes, clean recompilation, VM reload, rebinding and list primitive');

  const score = '变量: 得分 = 0';
  const vm = await compile(project('说(1)',score,score));
  for (const [expr,count] of [['"[得分]"',0],['["得分"]',1],['[得分]',1],['[舞台.得分]',0],['[角色.得分]',0]]) {
    const issues = D.analyze(project('说('+expr+')',score,score),vm).diagnostics;
    assert.equal(issues.filter(i=>i.code === 'W_VARIABLE_SCOPE').length,count,expr);
  }
  const wide = expect(project('    说（“你好”）'),'E_FULLWIDTH');
  assert.deepEqual([wide.line,wide.column,wide.length],[7,6,1]);
  expect(project('说(“你好”)'),'E_FULLWIDTH');
  assert.deepEqual(errors(project('说("你好，世界（1）") // （“注释”）\n/* ， */')),[]);
  console.log('PASS literal masking, quoted variable reads and fullwidth source positions');

  // Run the actual language-service check with just the editor shell stubbed.
  const service = await readFile(new URL('./extension/language-service.ts',import.meta.url),'utf8');
  const body = service.slice(service.indexOf('export function check('), service.indexOf('export function language('));
  await writeFile(join(temp,'markers.mjs'),[
    "import {SnapXDiagnostics} from './extension/language/snapx-diagnostics.js';",
    "const menuWarnings = () => [], id = 'snapx', URI = String;",
    stripTypeScriptTypes(body),
  ].join('\n'));
  const {check} = await import(join(temp,'markers.mjs'));
  const text = '角色 A {\n' + script('    说（“你好”）') + '\n}';
  const rows = text.split('\n');
  const model = {uri:'file:///A.snapx', getLineCount:()=>rows.length, getLineMaxColumn:i=>rows[i-1].length+1};
  const windowBefore = globalThis.window;
  let markers;
  try {
    globalThis.window = {vm, sxDiagnostic:()=>({start:2,text:'舞台 {\n}\n'+text})};
    check(model,{setMarkers:(_uri,_owner,items)=>{ markers = items; }});
  } finally { globalThis.window = windowBefore; }
  assert.equal(markers.length,1);
  assert.equal(markers[0].severity,1);
  assert.deepEqual(markers[0].range.start,{line:2,character:5});
  console.log('PASS language-service.check split-model mapping (stub editor)');
} finally {
  for (const vm of machines) vm.quit();
  await rm(temp,{recursive:true});
}

const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const Module = require('node:module');
const ts = require('../../node_modules/typescript');

const root = __dirname;
require.extensions['.ts'] = (mod, filename) => {
  const source = fs.readFileSync(filename, 'utf8');
  mod._compile(ts.transpileModule(source, { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 } }).outputText, filename);
};
class Range { constructor(sl, sc, el, ec) { Object.assign(this, { startLineNumber: sl, startColumn: sc, endLineNumber: el, endColumn: ec }); } }
const registrations = {};
const monaco = { Range, languages: { registerDefinitionProvider: (_, p) => registrations.definition = p,
  registerReferenceProvider: (_, p) => registrations.references = p,
  registerRenameProvider: (_, p) => registrations.rename = p } };
const originalLoad = Module._load;
Module._load = function(request, parent, isMain) {
  if (request === '@theia/monaco-editor-core') return monaco;
  return originalLoad.call(this, request, parent, isMain);
};
const nav = require(path.join(root, 'source-navigation.ts'));
const data = require(path.join(root, 'tool-data.ts'));
const uri = (name) => ({ path: '/' + name, toString() { return this.path; } });
function model(name, source) {
  let version = 1;
  return { uri: uri(name), getLinesContent: () => source.split('\n'), getValue: () => source,
    getVersionId: () => version, isDisposed: () => false, getLineContent: (n) => source.split('\n')[n - 1],
    getValueInRange: (r) => source.split('\n')[r.startLineNumber - 1].slice(r.startColumn - 1, r.endColumn - 1) };
}
function at(model, line, col) { return nav.locations(model, { lineNumber: line, column: col }); }

const role = model('Dango.snapx', '角色 "Dango Cat" {\n当 绿旗 被点击 {\n移到("Dango Cat")\n}');
global.window = { snapxProject: { models: () => [role], list: () => ({ units: [{ name: 'Dango Cat', draft: false, conflict: false }] }) } };
let result = at(role, 1, 8);
assert.equal(result.at.name, 'Dango Cat');
assert.deepEqual(result.matches.map(x => x.range.startLineNumber), [1, 3]);

const vars = model('vars.snapx', '变量: 分数 = 0\n分数 += 1\n说(分数)\n说([分数])\n说("分数")\n说("[分数]")');
global.window.snapxProject.models = () => [vars];
result = at(vars, 1, 5);
assert.deepEqual(result.matches.map(x => x.range.startLineNumber), [1, 2, 3, 4]);

const funcs = model('funcs.snapx', '函数 翻倍(x) = x * 2\n设置x(@翻倍(3))');
global.window.snapxProject.models = () => [funcs];
result = at(funcs, 1, 4);
assert.deepEqual(result.matches.map(x => x.range.startLineNumber), [1, 2]);

const lists = model('lists.snapx', '列表: 队列 = []\n说(队列[1])');
global.window.snapxProject.models = () => [lists];
assert.equal(at(lists, 2, 6), undefined, 'numeric list index is not a symbol');
result = at(lists, 1, 6);
assert.deepEqual(result.matches.map(x => x.range.startLineNumber), [1, 2]);

const messageFiles = [{ id: 'a', name: '舞台', path: '/stage', text: '广播("完成") // 注释 (完成)', saved: '', synced: '', conflict: false }];
assert.equal(data.sourceIndex(messageFiles, 'messages', '').rows[0].label, '完成');
const scanned = data.navigationLines('广播("文本 // (字面量)") // 注释 (完成)')[0];
assert.equal(data.navigationCalls(scanned)[0].args[0].text, '"文本 // (字面量)"');

global.window.snapxProject.models = () => [role];
nav.registerSourceNavigation();
const renamed = registrations.rename.provideRenameEdits(role, { lineNumber: 1, column: 8 }, '"Blue Cat"');
assert.equal(renamed.edits[0].textEdit.text, '"Blue Cat"');
assert.equal(registrations.rename.provideRenameEdits(role, { lineNumber: 1, column: 8 }, '舞台').edits.length, 1);
assert.equal(registrations.rename.provideRenameEdits(role, { lineNumber: 1, column: 8 }, '_custom').edits.length, 1);
assert.equal(registrations.rename.provideRenameEdits(role, { lineNumber: 1, column: 8 }, '_stage_').edits.length, 0);
assert.equal(registrations.rename.provideRenameEdits(role, { lineNumber: 1, column: 8 }, 'Dango Cat').edits.length, 0);
const stageDoc = model('stage.snapx', '舞台 {\n    变量: "miss" = 0\n}');
const appleDoc = model('apple.snapx', '角色 Apple {\n    变量: "miss" = 0\n    当 绿旗被点击 {\n        改变变量(舞台.miss, 1)\n        改变变量(角色.miss, 1)\n        舞台.miss += 2\n        说(角色.miss)\n    }\n}');
global.window.snapxProject.models = () => [stageDoc, appleDoc];
const globalRef = at(appleDoc, 4, 15);
assert.equal(globalRef.at.name, 'miss');
assert.equal(globalRef.at.scope, 'stage');
assert.deepEqual(globalRef.matches.map(x => [x.uri.path, x.range.startLineNumber]), [['/stage.snapx', 2], ['/apple.snapx', 4], ['/apple.snapx', 6]]);
const localRef = at(appleDoc, 5, 15);
assert.equal(localRef.at.name, 'miss');
assert.equal(localRef.at.scope, 'local');
assert.deepEqual(localRef.matches.map(x => [x.uri.path, x.range.startLineNumber]), [['/apple.snapx', 2], ['/apple.snapx', 5], ['/apple.snapx', 7]]);
console.log('source-navigation audit 021-027 + scoped vars: ok');

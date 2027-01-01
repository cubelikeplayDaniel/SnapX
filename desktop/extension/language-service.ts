import { variableSnippet } from './variable-snippet';
import { menuWarnings } from './tool-data';
import { registerSourceNavigation } from './source-navigation';
import * as monaco from '@theia/monaco-editor-core';
import URI from '@theia/core/lib/common/uri';
import { ProblemManager } from '@theia/markers/lib/browser/problem/problem-manager';
import { SnapXDiagnostics } from './language/snapx-diagnostics';
import { formatSnapXCode } from './language/snapx-formatter';
import { SNAPX_COMMANDS } from './language/snapx-commands';
import { buildSymbolIndex, getContextualCompletions, MODIFIER_ITEMS, buildDynamicSymbolItems } from './language/snapx-completion-engine';
import { PinyinEngine, SCHEME_OPTIONS, XIAOHE_KEY_LAYOUT } from './language/pinyin-engine';
import { listCanonicalMenuLabels } from './language/snapx-menus';
import { registerSnapXFoldingProvider } from './language/snapx-folding';
import { registerSnapXLanguage } from './language/snapx-monarch';
import { getCommandAtLine } from './language/snapx-hover';

const id = 'snapx';
const PINYIN_STORAGE_KEY = 'snapx.pinyinScheme';
function loadPinyinScheme(): string {
  try {
    const saved = localStorage.getItem(PINYIN_STORAGE_KEY);
    if (saved && SCHEME_OPTIONS.some((o) => o.id === saved)) return saved;
  } catch { /* ignore */ }
  return 'full_pinyin';
}
export const desktopPinyinEngine = new PinyinEngine(loadPinyinScheme());
const xiaoheHelper = new PinyinEngine('xiaohe').getActiveScheme();
const schemeListeners = new Set<(schemeId: string) => void>();
export function setPinyinScheme(schemeId: string) {
  if (!desktopPinyinEngine.setScheme(schemeId)) return false;
  try { localStorage.setItem(PINYIN_STORAGE_KEY, desktopPinyinEngine.getSchemeId()); } catch { /* ignore */ }
  for (const fn of schemeListeners) fn(desktopPinyinEngine.getSchemeId());
  return true;
}
export function onPinyinSchemeChange(fn: (schemeId: string) => void) {
  schemeListeners.add(fn);
  return () => { schemeListeners.delete(fn); };
}
export function getPinyinSchemeLabel(schemeId = desktopPinyinEngine.getSchemeId()) {
  if (schemeId === 'xiaohe') return '小鹤双拼';
  if (schemeId === 'microsoft') return '微软双拼';
  return '全拼/简拼';
}
export { SCHEME_OPTIONS, XIAOHE_KEY_LAYOUT };

// Preserve UTF-16 offsets and newlines while hiding strings and comments.
function sourceCode(text: string) {
  let quote = '', block = false, comment = false;
  const code: string[] = [];
  for (let i = 0; i < text.length; i++) {
    const ch = text[i], next = text[i + 1];
    if (comment) {
      if (ch === '\n') comment = false;
    } else if (block) {
      if (ch === '*' && next === '/') {
        code.push('  ');
        i++;
        block = false;
        continue;
      }
    } else if (quote) {
      if (ch === '\\' && next !== undefined) {
        code.push(' ', next === '\n' ? '\n' : ' ');
        i++;
        continue;
      }
      if (ch === quote) quote = '';
    } else if (ch === '#' || (ch === '/' && next === '/')) {
      comment = true;
    } else if (ch === '/' && next === '*') {
      block = true;
      code.push('  ');
      i++;
      continue;
    } else if (ch === '"' || ch === "'" || ch === '“') {
      quote = ch === '“' ? '”' : ch;
    } else {
      code.push(ch);
      continue;
    }
    code.push(ch === '\n' ? '\n' : ' ');
  }
  return { text: code.join(''), inLiteral: !!quote || block || comment };
}

export function classifyCursorZone(model: monaco.editor.ITextModel, pos: monaco.Position): 'code' | 'text' {
  const prefix = model.getValueInRange(new monaco.Range(1, 1, pos.lineNumber, pos.column));
  if (sourceCode(prefix).inLiteral) return 'text';
  // Also switch to Chinese when editing inside a declaration name? Keep declaration name in ASCII unless inside quotes.
  return 'code';
}

let imeTimer: ReturnType<typeof setTimeout> | undefined;
let lastSentZone: 'code' | 'text' | 'other' | null = null;
function scheduleInputSource(zone: 'code' | 'text' | 'other') {
  const bridge = (window as any).sxInputSource;
  if (!bridge || zone === lastSentZone) return;
  clearTimeout(imeTimer);
  imeTimer = setTimeout(() => {
    lastSentZone = zone;
    void bridge('context', { zone });
  }, 120);
}
export function resetInputSourceZone() {
  lastSentZone = null;
}

export function check(model: monaco.editor.ITextModel, problems: ProblemManager) {
  const context = (window as any).sxDiagnostic?.(model);
  const text = context?.text ?? model.getValue();
  let issues;
  try {
    issues = SnapXDiagnostics.analyze(text, (window as any).vm).diagnostics.slice();
    if (context) issues.push(...menuWarnings(text, (window as any).vm?.runtime?.targets || []));
    const hasDesktopTop = new Set(issues.filter(i => i.code === 'E_TOP_LEVEL_ACTION').map(i => i.line));
    const hasDesktopDecl = new Set(issues.filter(i => i.code === 'E_DECL_SCOPE').map(i => i.line));
    issues = issues.filter(i => !(i.code === 'E026_TOP_LEVEL_ACTION' && hasDesktopTop.has(i.line)) && !(i.code === 'E027_DECL_IN_SCRIPT' && hasDesktopDecl.has(i.line)));
  } catch (error) {
    issues = [{ line: error.line || 1, message: error.message, severity: 'error' }];
  }
  if (context)
    issues = issues
      .filter((issue) => issue.line > context.start && issue.line <= context.start + model.getLineCount())
      .map((issue) => ({ ...issue, line: issue.line - context.start }));
  problems.setMarkers(
    new URI(model.uri.toString()),
    id,
    issues.map((issue) => {
      const line = Math.min(model.getLineCount(), Math.max(1, Number(issue.line) || 1));
      const native = issue.code === 'E_SPLIT_ASSIGN' || issue.code === 'E_FULLWIDTH' || issue.code === 'W_MENU_REFERENCE' || issue.code === 'W_NATIVE_BLOCK' || issue.code === 'E_NATIVE_BLOCK' || issue.code === 'W_VARIABLE_SCOPE' || /^E02[0-7]_|^E_(?:TOP_LEVEL_ACTION|UNDECLARED_VAR|DECL_SCOPE)$/.test(String(issue.code || ''));
      const end = model.getLineMaxColumn(line) - 1;
      const column = Number(issue.column);
      const start = Math.min(end, Math.max(0,
        (Number.isFinite(column) && column > 0 ? column : model.getLineFirstNonWhitespaceColumn(line)) - 1));
      const length = Number(issue.length);
      return {
        source: 'SnapX',
        code: issue.code ? String(issue.code) : undefined,
        message: String(issue.message || issue.detail || issue.code),
        severity: issue.severity === 'error' ? 1 : 2,
        range: {
          start: { line: line - 1, character: start },
          end: { line: line - 1, character: native && Number.isFinite(length) && length > 0 ? Math.min(end, start + length) : end },
        },
      };
    }),
  );
  return issues.length;
}
export function language(problems: ProblemManager) {
  const providers = monaco.languages;
  registerSnapXLanguage({
    ...monaco,
    languages: {
      ...providers,
      register: () => providers.register({ id, extensions: ['.snapx'], aliases: ['SnapX'] }),
    },
  });
  registerSnapXFoldingProvider(monaco);
  registerSourceNavigation();
  providers.registerCompletionItemProvider(id, {
    triggerCharacters: [
      'a', 'b', 'c', 'd', 'e', 'f', 'g', 'h', 'i', 'j', 'k', 'l', 'm',
      'n', 'o', 'p', 'q', 'r', 's', 't', 'u', 'v', 'w', 'x', 'y', 'z',
      '.', '(', '"', '[', ',', ' ',
    ],
    provideCompletionItems(model, pos) {
      const lineBefore = model.getLineContent(pos.lineNumber).slice(0, pos.column - 1);
      const activeTarget = (window as any).vm?.editingTarget?.getName?.() ?? null;
      const sourceText = model.getValue();
      const sym = buildSymbolIndex((window as any).vm, activeTarget, sourceText);
      const ctx = getContextualCompletions(lineBefore, sym, desktopPinyinEngine);
      if (ctx.items && ctx.items.length > 0) {
        const startCol = Math.max(1, pos.column - (ctx.context.prefix || '').length);
        const ctxRange = new monaco.Range(pos.lineNumber, startCol, pos.lineNumber, pos.column);
        return {
          suggestions: ctx.items.map((it, idx) => ({
            label: it.label,
            filterText: [ctx.context.prefix || '', it.label, it.initials || '', (it.pinyins || []).join(''), it.xiaohe || '', ...(it.searchTerms || [])].join(' '),
            detail: it.detail,
            kind: ctx.context.kind === 'member'
              ? providers.CompletionItemKind.Method
              : providers.CompletionItemKind.EnumMember,
            insertText: it.insertText,
            insertTextRules: it.snippet ? providers.CompletionItemInsertTextRule.InsertAsSnippet : undefined,
            sortText: String(idx).padStart(3, '0'),
            range: ctxRange,
          })),
        };
      }
      const prefix = model.getValueInRange(new monaco.Range(1, 1, pos.lineNumber, pos.column));
      if (sourceCode(prefix).inLiteral) return { suggestions: [] };
      const word = model.getWordUntilPosition(pos);
      const fullWord = model.getWordAtPosition(pos);
      const range = new monaco.Range(pos.lineNumber, word.startColumn, pos.lineNumber, fullWord?.endColumn ?? pos.column);
      const query = word.word || '';
      const schemeId = desktopPinyinEngine.getSchemeId();
      const suggestions: monaco.languages.CompletionItem[] = [];
      const seen = new Set<string>();

      // 1. Dynamic project symbols (variables, lists, procedures) with full/initial/xiaohe pinyin support
      if (query) {
        const dynItems = buildDynamicSymbolItems(sym, desktopPinyinEngine, query);
        dynItems.forEach((it, idx) => {
          const key = it.kind + ':' + it.label;
          if (seen.has(key)) return;
          seen.add(key);
          const hint = schemeId === 'xiaohe' && it.xiaohe ? `[${it.xiaohe}] ` : (it.initials ? `[${it.initials}] ` : '');
          suggestions.push({
            label: it.label,
            filterText: [query, it.label, it.initials || '', (it.pinyins || []).join(''), it.xiaohe || ''].join(' '),
            detail: hint + it.detail,
            kind: it.kind === 'list' ? providers.CompletionItemKind.Struct
              : it.kind === 'function' ? providers.CompletionItemKind.Function
                : providers.CompletionItemKind.Variable,
            insertText: it.insertText,
            sortText: '0_' + String(idx).padStart(3, '0'),
            range,
          });
        });
      }

      // 2. Commands & modifiers scored by PinyinEngine (full pinyin / initials / hybrid / Xiaohe / Microsoft)
      const allCmds = [...MODIFIER_ITEMS.map((m) => ({
        id: 'mod_' + m.label,
        name: m.label,
        category: 'structure',
        template: m.insertText,
        detail: m.detail,
        doc: m.detail,
        pinyins: m.pinyins,
        initials: m.initials,
        keywords: m.searchTerms,
        isDefault: true,
      })), ...SNAPX_COMMANDS];
      const ranked = query
        ? desktopPinyinEngine.search(query, allCmds)
        : allCmds.map((item) => ({ item, score: 100 }));

      ranked.forEach((entry, idx) => {
        const cmd = entry.item as any;
        const key = 'cmd:' + cmd.name + ':' + cmd.id;
        if (seen.has(key)) return;
        seen.add(key);
        const pyArr = Array.isArray(cmd.pinyins) ? cmd.pinyins : [];
        const initStr = cmd.initials || '';
        const xiaoheStr = cmd.xiaohe || (pyArr.length ? pyArr.map((p: string) => xiaoheHelper.toShuangpin(p)).join('') : '');
        const hint = schemeId === 'xiaohe' && xiaoheStr
          ? `[双拼:${xiaoheStr}] `
          : (initStr ? `[${initStr}] ` : '');
        const docParts = [cmd.doc || cmd.detail || ''];
        if (pyArr.length) docParts.push(`\n\n- 全拼：\`${pyArr.join(' ')}\``);
        if (initStr) docParts.push(`- 简拼：\`${initStr}\``);
        if (xiaoheStr) docParts.push(`- 小鹤双拼：\`${xiaoheStr}\``);
        suggestions.push({
          label: cmd.name,
          filterText: [query, cmd.name, initStr, pyArr.join(''), xiaoheStr, ...(cmd.keywords || [])].join(' '),
          detail: hint + (cmd.detail || ''),
          documentation: { value: docParts.join('\n') },
          kind: providers.CompletionItemKind.Snippet,
          insertText: variableSnippet(cmd.template || cmd.name, sourceText),
          insertTextRules: providers.CompletionItemInsertTextRule.InsertAsSnippet,
          sortText: (cmd.isDefault === false ? '2_' : '1_') + String(idx).padStart(4, '0'),
          range,
        });
      });

      return { suggestions };
    },
  });
  providers.registerDocumentFormattingEditProvider(id, {
    provideDocumentFormattingEdits(model) {
      return [{ range: model.getFullModelRange(), text: formatSnapXCode(model.getValue()) }];
    },
  });
  providers.registerHoverProvider(id, {
    provideHover(model, pos) {
      const word = model.getWordAtPosition(pos);
      if (!word) return;
      const info = getCommandAtLine(model.getLineContent(pos.lineNumber), word.word);
      if (info)
        return {
          contents: [{ value: '**' + info.categoryName + ' · ' + info.name + '**' }, { value: info.doc }],
        };
    },
  });
  providers.registerCodeActionProvider(id, {
    provideCodeActions(model, _range, ctx) {
      const actions: monaco.languages.CodeAction[] = [];
      const res = model.uri;
      const versionId = model.getVersionId();
      const addEdit = (title: string, editRange: monaco.IRange, text: string, marker: monaco.editor.IMarkerData) => {
        actions.push({
          title,
          kind: 'quickfix',
          isPreferred: actions.length === 0,
          diagnostics: [marker],
          edit: { edits: [{ resource: res, versionId, textEdit: { range: editRange, text } }] },
        });
      };
      for (const m of ctx.markers) {
        const code = typeof m.code === 'string' ? m.code : m.code?.value || '';
        const lineText = model.getLineContent(m.startLineNumber);
        const span = model.getValueInRange(m);
        if (code === 'E020_UNSUPPORTED_INC_DEC' || /不支持自增\/自减/.test(m.message)) {
          const inc = span.match(/^(.+?)\s*(\+\+|--)$/);
          if (inc) {
            const fixed = `${inc[1]} ${inc[2] === '++' ? '+=' : '-='} 1`;
            addEdit(`改为 ${fixed}`, m, fixed, m);
          }
        } else if (code === 'E021_UNSUPPORTED_COMPOUND_ASSIGN' || /不支持复合赋值/.test(m.message)) {
          const cmp = span.match(/^(.+?)\s*(\*=|\/=|%=)\s*(.+)$/);
          if (cmp) {
            const op = cmp[2][0];
            const fixed = `${cmp[1]} = ${cmp[1]} ${op} ${cmp[3]}`;
            addEdit(`改为 ${fixed}`, m, fixed, m);
          }
        } else if (code === 'E024_INVALID_ENUM' || /未知(?:图形特效|停止选项|旋转方式|拖动模式|按键枚举)/.test(m.message)) {
          const keySingle = m.message.match(/未知按键枚举 '\.([a-zA-Z0-9])'/);
          if (keySingle) {
            const quoted = JSON.stringify(keySingle[1]);
            addEdit(`普通键加引号：${quoted}`, m, quoted, m);
          }
          const menuId = /图形特效/.test(m.message) ? 'graphicEffect'
            : /停止选项/.test(m.message) ? 'stopOption'
            : /旋转方式/.test(m.message) ? 'rotationStyle'
            : /拖动模式/.test(m.message) ? 'dragMode'
            : /按键枚举/.test(m.message) ? 'keyOption'
            : '';
          if (menuId) {
            for (const label of listCanonicalMenuLabels(menuId)) {
              addEdit(`替换为 ${label}`, m, label, m);
            }
          }
        } else if (code === 'E025_DUPLICATE_VAR' || /在当前作用域重复声明/.test(m.message)) {
          const lineRange = new monaco.Range(m.startLineNumber, 1, m.startLineNumber + 1, 1);
          addEdit(`删除重复声明行`, lineRange, '', m);
          const renamed = span + '2';
          if (lineText.includes(span)) {
            addEdit(`重命名为 ${renamed}`, m, renamed, m);
          }
        }
      }
      return { actions, dispose() {} };
    },
  });
  const attached = new WeakSet<monaco.editor.ITextModel>();
  function attach(model: monaco.editor.ITextModel) {
    if (attached.has(model) || model.getLanguageId() !== id || model.uri.scheme !== 'file') return;
    attached.add(model);
    let timer: ReturnType<typeof setTimeout>;
    const update = () => {
      clearTimeout(timer);
      timer = setTimeout(() => {
        if (!model.isDisposed() && model.getLanguageId() === id) check(model, problems);
      }, 280);
    };
    const watch = model.onDidChangeContent(update);
    update();
    const clear = () => {
      clearTimeout(timer);
      watch.dispose();
      attached.delete(model);
      problems.setMarkers(new URI(model.uri.toString()), id, []);
    };
    const change = model.onDidChangeLanguage(() => {
      change.dispose();
      dispose.dispose();
      clear();
    });
    const dispose = model.onWillDispose(() => {
      change.dispose();
      clear();
    });
  }
  monaco.editor.onDidCreateEditor((editor) => {
    if (!('onDidChangeCursorPosition' in editor)) return;
    const ed = editor as monaco.editor.ICodeEditor;
    const updateZone = () => {
      if (!ed.hasTextFocus?.()) return;
      const model = ed.getModel();
      const pos = ed.getPosition();
      if (!model || !pos || model.getLanguageId() !== id) return;
      scheduleInputSource(classifyCursorZone(model, pos));
    };
    ed.onDidChangeCursorPosition(updateZone);
    ed.onDidFocusEditorText(updateZone);
    ed.onDidBlurEditorText(() => {
      // Only clear zone; window blur restores original source, other inputs stay free
      lastSentZone = null;
    });
  });
  // Switch to Chinese when focusing SnapX text inputs outside Monaco (e.g., Blockly/stage text fields)
  document.addEventListener('focusin', (e) => {
    const t = e.target as HTMLElement | null;
    if (!t || t.closest('.monaco-editor')) return;
    if (t.matches('input[type="text"], input:not([type]), textarea') && !t.closest('.sx-reference')) {
      scheduleInputSource('text');
    } else if (t.closest('.sx-reference input')) {
      scheduleInputSource('code');
    }
  });
  window.addEventListener('blur', () => { lastSentZone = null; clearTimeout(imeTimer); });
  monaco.editor.onDidCreateModel(attach);
  monaco.editor.onDidChangeModelLanguage((e) => attach(e.model));
  monaco.editor.getModels().forEach(attach);
  Object.assign(window, {
    sxPinyin: {
      getScheme: () => desktopPinyinEngine.getSchemeId(),
      setScheme: setPinyinScheme,
      options: SCHEME_OPTIONS,
      xiaoheLayout: XIAOHE_KEY_LAYOUT,
    },
  });
  (window as any).sxRefreshDiagnostics = () => {
    for (const model of monaco.editor.getModels()) {
      if (!model.isDisposed() && model.getLanguageId() === id && model.uri.scheme === 'file') {
        check(model, problems);
      }
    }
  };
  monaco.languages.registerDocumentSymbolProvider(id, {
    provideDocumentSymbols(model) {
      const symbols: monaco.languages.DocumentSymbol[] = [];
      let target: monaco.languages.DocumentSymbol | undefined;
      const codeLines = sourceCode(model.getValue()).text.split(/\r?\n/);
      for (let i = 1; i <= model.getLineCount(); i++) {
        if (!/^\s*(?:(?:可见|隐藏|不刷新)\s+)?(舞台|角色|当|定义|函数|常量|变量|列表|造型|声音|背景)/.test(codeLines[i - 1])) continue;
        const line = model.getLineContent(i),
          match = line.match(/^\s*(?:(?:可见|隐藏|不刷新)\s+)?(舞台|角色|当|定义|函数|常量|变量|列表|造型|声音|背景)([^{}]*)/);
        if (!match) continue;
        const top = /^(舞台|角色)$/.test(match[1]);
        const range = new monaco.Range(i, line.search(/\S/) + 1, i, line.length + 1);
        const item = {
          name: match[0].trim(),
          detail: '',
          kind: top
            ? monaco.languages.SymbolKind.Class
            : /^(当|定义|函数)$/.test(match[1])
              ? monaco.languages.SymbolKind.Method
              : monaco.languages.SymbolKind.Field,
          range,
          selectionRange: range,
          tags: [],
          children: [],
        };
        if (top) {
          if (target)
            target.range = monaco.Range.lift(target.range).setEndPosition(
              i - 1,
              model.getLineMaxColumn(i - 1),
            );
          target = item;
          symbols.push(item);
        } else (target?.children || symbols).push(item);
      }
      if (target)
        target.range = monaco.Range.lift(target.range).setEndPosition(
          model.getLineCount(),
          model.getLineMaxColumn(model.getLineCount()),
        );
      return symbols;
    },
  });
}

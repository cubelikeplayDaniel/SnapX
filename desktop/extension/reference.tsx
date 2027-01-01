import { variableSnippet } from './variable-snippet';
import type { BlockLibrary } from './block-library';
import * as React from 'react';
import { ReactWidget } from '@theia/core/lib/browser/widgets/react-widget';
import { EditorManager } from '@theia/editor/lib/browser/editor-manager';
import { MonacoEditor } from '@theia/monaco/lib/browser/monaco-editor';
import { SNAPX_COMMANDS, CATEGORY_NAMES } from './language/snapx-commands';
import { desktopPinyinEngine, setPinyinScheme, onPinyinSchemeChange, SCHEME_OPTIONS, XIAOHE_KEY_LAYOUT } from './language-service';
import './reference.css';
export const referenceId = 'snapx.reference';
// The tree only inserts via the active Theia editor. Keep all changes on its undo stack.
export class Reference extends ReactWidget {
  private composing = false;
  private query = '';
  private readonly attachLibrary = (slot: HTMLDivElement | null) => {
    if (slot) this.library.mount(this, slot);
  };
  constructor(
    private readonly editors: EditorManager,
    private readonly library: BlockLibrary,
  ) {
    super();
    this.id = referenceId;
    this.title.label = '积木参考';
    this.title.caption = 'SnapX 积木参考';
    this.title.iconClass = 'codicon codicon-book';
    this.title.closable = false;
    this.addClass('sx-reference');
    this.toDispose.push(editors.onCurrentEditorChanged(() => this.update()));
    this.toDispose.push({ dispose: onPinyinSchemeChange(() => this.update()) });
    this.update();
  }
  private active() {
    const e = this.editors.currentEditor?.editor;
    return e instanceof MonacoEditor && e.getControl().getModel()?.getLanguageId() === 'snapx'
      ? e.getControl()
      : undefined;
  }
  private insert(text: string) {
    const e = this.active();
    if (!e) return;
    e.focus();
    const range = e.getSelection();
    if (!range) return;
    const model = e.getModel()!;
    const indent = model.getLineContent(range.startLineNumber).match(/^\s*/)?.[0] || '';
    const template = variableSnippet(text, model.getValue()).replace(/\n/g, '\n' + indent);
    let offset = -1, width = 0, rendered = '', last = 0, rank = Infinity;
    for (const token of template.matchAll(/\$(?:\{(\d+):((?:\\.|[^}])*)\}|(\d+))/g)) {
      rendered += template.slice(last, token.index);
      const value = (token[2] || '').replace(/\\([\\$}])/g, '$1');
      const order = Number(token[1] ?? token[3]) || Number.MAX_SAFE_INTEGER;
      if (order < rank) { rank = order; offset = rendered.length; width = value.length; }
      rendered += value;
      last = token.index! + token[0].length;
    }
    rendered += template.slice(last);
    const start = model.getOffsetAt(range.getStartPosition());
    e.pushUndoStop();
    if (e.executeEdits('snapx.reference', [{ range, text: rendered, forceMoveMarkers: true }]) && offset >= 0) {
      const a = model.getPositionAt(start + offset), b = model.getPositionAt(start + offset + width);
      e.setSelection({startLineNumber:a.lineNumber, startColumn:a.column, endLineNumber:b.lineNumber, endColumn:b.column});
    }
    e.pushUndoStop();
  }
  protected render() {
    const q = this.query.trim().toLowerCase();
    const groups = new Map<string, typeof SNAPX_COMMANDS>();
    const schemeId = desktopPinyinEngine.getSchemeId();
    const matchedList = q
      ? SNAPX_COMMANDS.filter((cmd) => {
          if (desktopPinyinEngine.score(q, cmd) > 0) return true;
          return [cmd.detail, cmd.template, cmd.doc].filter(Boolean).join(' ').toLowerCase().includes(q);
        })
      : SNAPX_COMMANDS;
    for (const cmd of matchedList) {
      const group = groups.get(cmd.category) || [];
      group.push(cmd);
      groups.set(cmd.category, group);
    }
    return (
      <>
        <div className="sx-palette-slot" ref={this.attachLibrary} />
        <div className="sx-reference-text">
          <div className="sx-pinyin-row">
            <select
              className="theia-select"
              aria-label="拼音/双拼方案"
              value={schemeId}
              onChange={(e) => setPinyinScheme(e.currentTarget.value)}
            >
              {SCHEME_OPTIONS.map((opt) => (
                <option key={opt.id} value={opt.id}>{opt.name}</option>
              ))}
            </select>
            {schemeId === 'xiaohe' && (
              <details className="sx-xiaohe-map">
                <summary>键位表</summary>
                <div className="sx-xiaohe-grid">
                  {XIAOHE_KEY_LAYOUT.map((row) => (
                    <span key={row.key}><b>{row.key}</b> {row.initial ? row.initial + '/' : ''}{row.finals.join(',')}</span>
                  ))}
                </div>
              </details>
            )}
          </div>
          <input
            className="theia-input"
            aria-label="查找积木"
            placeholder={schemeId === 'xiaohe' ? '查找积木（支持小鹤双拼 / 简拼）' : schemeId === 'microsoft' ? '查找积木（支持微软双拼 / 简拼）' : '查找积木（支持全拼 / 简拼 / 中文）'}
            defaultValue={this.query}
            onCompositionStart={() => { this.composing = true; }}
            onCompositionEnd={(e) => {
              this.composing = false;
              this.query = e.currentTarget.value;
              this.update();
            }}
            onKeyDown={(e) => { if (this.composing || e.nativeEvent.isComposing) e.stopPropagation(); }}
            onChange={(e) => {
              if (this.composing) return;
              this.query = e.currentTarget.value;
              this.update();
            }}
          />
          <div className="sx-catalog">
            {!groups.size && <p>未找到对应的积木</p>}
            {Array.from(groups, ([key, items], index) => (
              <details key={key} open={!!q || index === 0}>
                <summary>
                  <span aria-hidden="true" className="sx-category-dot" data-category={key} />
                  {CATEGORY_NAMES[key] || key} <small>{items.length}</small>
                </summary>
                {items.map((cmd, i) => (
                  <details key={cmd.id + '-' + i} className="sx-entry">
                    <summary>{cmd.name}</summary>
                    <code>
                      {(cmd.template || cmd.name).replace(/\$\{\d+:([^}]+)\}/g, '$1').replace(/\$0/g, '')}
                    </code>
                    <p>{(cmd.doc || cmd.detail || '').replace(/^#+\s*/gm, '').replace(/\*\*/g, '')}</p>
                    {cmd.template && (
                      <button
                        className="theia-button"
                        disabled={!this.active()}
                        onClick={() => this.insert(cmd.template!)}
                      >
                        插入到光标处
                      </button>
                    )}
                  </details>
                ))}
              </details>
            ))}
          </div>
        </div>
      </>
    );
  }
}

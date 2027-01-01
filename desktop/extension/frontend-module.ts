import { registerSvgPreview } from './svg-preview';
import { OpenHandler } from '@theia/core/lib/browser/opener-service';
import { KeybindingContribution } from '@theia/core/lib/browser/keybinding';
import { profile } from './profile';
import { versions } from './versions';
import { locations, showReferences, renameRole } from './source-navigation';
import { Replay } from './replay';
import { MessageService } from '@theia/core/lib/common/message-service';
import './workbench.css';
import { assistant } from './assistant';
import { registerTools } from './studio-tools';
import { ContainerModule } from '@theia/core/shared/inversify';
import { FrontendApplicationContribution } from '@theia/core/lib/browser/frontend-application-contribution';
import { ApplicationShell } from '@theia/core/lib/browser/shell/application-shell';
import { CommandContribution, CommandRegistry } from '@theia/core/lib/common/command';
import { EditorManager } from '@theia/editor/lib/browser/editor-manager';
import { WorkspaceService } from '@theia/workspace/lib/browser/workspace-service';
import { FileService } from '@theia/filesystem/lib/browser/file-service';
import { WidgetFactory, WidgetManager } from '@theia/core/lib/browser/widget-manager';
import { StatusBar, StatusBarAlignment } from '@theia/core/lib/browser/status-bar/status-bar';
import { ProblemManager } from '@theia/markers/lib/browser/problem/problem-manager';
import { OutputChannelManager } from '@theia/output/lib/browser/output-channel';
import { ShellLayoutRestorer } from '@theia/core/lib/browser/shell/shell-layout-restorer';
import { MonacoEditor } from '@theia/monaco/lib/browser/monaco-editor';
import { Reference, referenceId } from './reference';
import { check, language, desktopPinyinEngine, setPinyinScheme, onPinyinSchemeChange, getPinyinSchemeLabel, SCHEME_OPTIONS, resetInputSourceZone } from './language-service';

import { registerScratch, ScratchStudio } from './scratch-views';
async function dockReference(
  shell: ApplicationShell,
  widget: import('@theia/core/lib/browser/widgets/widget').BaseWidget,
) {
  const area = shell.getAreaFor(widget);
  if (area === 'left') return;
  if (area) widget.parent = null;
  await shell.addWidget(widget, { area: 'left', rank: 420 });
}
export default new ContainerModule((bind) => {
  registerScratch(bind);
  registerSvgPreview(bind);
  bind(OpenHandler).toDynamicValue(({ container: c }) => ({
    id: 'snapx.archive-import',
    label: '导入为 SnapX 分体工程副本',
    canHandle: (uri: any) => uri?.scheme === 'file' && /\.(sb3|sxproj)$/i.test(uri.path?.toString() || '') ? 600 : 0,
    async open(uri: any) {
      const studio = c.get(ScratchStudio);
      const filePath = uri.path.fsPath();
      const { response } = await new Promise<{ response: number }>((resolve) => {
        const dialog = document.createElement('dialog');
        dialog.className = 'sx-review';
        const title = document.createElement('h3');
        title.textContent = '导入作品副本';
        const msg = document.createElement('p');
        msg.textContent = `「${uri.path.base}」是二进制作品包，不能直接当文本打开。要把它导入为新的 SnapX 分体工程副本吗？（原文件保持不变）`;
        const actions = document.createElement('div');
        actions.style.cssText = 'display:flex;gap:8px;justify-content:flex-end;margin-top:14px;';
        const cancel = document.createElement('button');
        cancel.className = 'theia-button secondary';
        cancel.textContent = '取消';
        cancel.onclick = () => { dialog.close(); resolve({ response: 1 }); };
        const confirm = document.createElement('button');
        confirm.className = 'theia-button';
        confirm.textContent = '导入副本…';
        confirm.onclick = () => { dialog.close(); resolve({ response: 0 }); };
        dialog.oncancel = () => resolve({ response: 1 });
        dialog.onclose = () => dialog.remove();
        actions.append(cancel, confirm);
        dialog.append(title, msg, actions);
        document.body.append(dialog);
        dialog.showModal();
      });
      if (response === 0) await studio.switchProject('import', filePath);
      return undefined;
    },
  }));
  registerTools(bind);
  bind(KeybindingContribution).toConstantValue({
    registerKeybindings(registry) {
      registry.registerKeybinding({ command: 'snapx.newProject', keybinding: 'ctrlcmd+n' });
      registry.registerKeybinding({ command: 'snapx.saveProject', keybinding: 'ctrlcmd+s' });
      registry.registerKeybinding({
        command: 'snapx.definition',
        keybinding: 'f12',
        when: 'editorLangId == snapx',
      });
      registry.registerKeybinding({
        command: 'snapx.references',
        keybinding: 'shift+f12',
        when: 'editorLangId == snapx',
      });
      registry.registerKeybinding({
        command: 'snapx.rename',
        keybinding: 'f2',
        when: 'editorLangId == snapx',
      });
    },
  });
  bind(WidgetFactory).toDynamicValue(({ container: c }) => ({
    id: referenceId,
    createWidget: () => new Reference(c.get(EditorManager), c.get(ScratchStudio).library),
  }));
  bind(CommandContribution).toDynamicValue(({ container: c }) => ({
    registerCommands(registry: CommandRegistry) {
      registry.registerCommand({ id: 'snapx.cyclePinyinScheme', label: 'SnapX: 切换拼音 / 双拼补全方案' }, {
        execute: () => {
          const idx = SCHEME_OPTIONS.findIndex((o) => o.id === desktopPinyinEngine.getSchemeId());
          const next = SCHEME_OPTIONS[(idx + 1) % SCHEME_OPTIONS.length];
          setPinyinScheme(next.id);
          void c.get(MessageService).info(`补全方案已切换为：${next.name}`);
        },
      });
      registry.registerCommand({ id: 'snapx.inputSourceSettings', label: 'SnapX: 配置输入法自动切换' }, {
        execute: async () => {
          const bridge = (window as any).sxInputSource;
          if (!bridge) { void c.get(MessageService).info('当前平台不支持输入法自动切换'); return; }
          const st = await bridge('status');
          if (!st?.supported) { void c.get(MessageService).info('未找到 macOS 输入源组件'); return; }
          const dialog = document.createElement('dialog');
          dialog.className = 'sx-review';
          const makeOptions = (selected: string) =>
            (st.sources || []).map((src: any) => {
              const opt = document.createElement('option');
              opt.value = src.id;
              opt.textContent = `${src.name}${src.isAscii ? ' (英文)' : ''}`;
              opt.selected = src.id === selected;
              return opt;
            });
          dialog.innerHTML = `
            <h3>输入法自动切换</h3>
            <p style="margin:6px 0 12px;opacity:.85;">代码区自动切到英文配合拼音/双拼补全；进入引号字符串、注释或文本输入框时自动切回中文。切出 SnapX 自动还原，手动切换在本区域内优先保留。</p>
            <label style="display:flex;align-items:center;gap:8px;margin-bottom:10px;">
              <input type="checkbox" id="sx-ime-enabled" /> 启用自动切换
            </label>
            <label style="display:block;margin-bottom:8px;">代码输入源（英文）
              <select id="sx-ime-ascii" class="theia-select" style="width:100%;margin-top:4px;"></select>
            </label>
            <label style="display:block;margin-bottom:12px;">中文输入源（字符串/注释）
              <select id="sx-ime-zh" class="theia-select" style="width:100%;margin-top:4px;"></select>
            </label>
            <div style="display:flex;justify-content:flex-end;gap:8px;">
              <button type="button" class="theia-button secondary" id="sx-ime-cancel">取消</button>
              <button type="button" class="theia-button" id="sx-ime-save">保存</button>
            </div>`;
          const enabledEl = dialog.querySelector('#sx-ime-enabled') as HTMLInputElement;
          const asciiEl = dialog.querySelector('#sx-ime-ascii') as HTMLSelectElement;
          const zhEl = dialog.querySelector('#sx-ime-zh') as HTMLSelectElement;
          enabledEl.checked = !!st.enabled;
          for (const o of makeOptions(st.asciiId)) asciiEl.appendChild(o);
          for (const o of makeOptions(st.chineseId)) zhEl.appendChild(o);
          dialog.querySelector('#sx-ime-cancel')!.addEventListener('click', () => dialog.close());
          dialog.querySelector('#sx-ime-save')!.addEventListener('click', async () => {
            await bridge('config', { enabled: enabledEl.checked, asciiId: asciiEl.value, chineseId: zhEl.value });
            resetInputSourceZone();
            dialog.close();
            void (window as any).sxRefreshImeStatus?.();
            void c.get(MessageService).info(enabledEl.checked ? '已更新输入法自动切换配置' : '已关闭输入法自动切换');
          });
          dialog.addEventListener('close', () => dialog.remove());
          document.body.appendChild(dialog);
          dialog.showModal();
        },
      });
      registry.registerCommand({ id: 'snapx.saveProject', label: 'SnapX: 保存作品' }, {
        execute: () => (window as any).sxStudio.run('core.save'),
      });
      const source = () => {
        const e = c.get(EditorManager).currentEditor?.editor;
        return e instanceof MonacoEditor && e.getControl().getModel()?.getLanguageId() === 'snapx'
          ? e.getControl()
          : undefined;
      };
      registry.registerCommand(
        { id: 'snapx.rename', label: 'SnapX: 重命名角色' },
        {
          isEnabled: () => !!source(),
          execute: () => {
            const ctrl = source(),
              model = ctrl?.getModel(),
              pos = ctrl?.getPosition();
            if (!ctrl || !model || !pos) return;
            if (!renameRole(ctrl, model, pos))
              void c.get(MessageService).info('请在分体源码的角色声明处改名');
          },
        },
      );
      registry.registerCommand(
        { id: 'snapx.references', label: 'SnapX: 查找声明和引用' },
        {
          isEnabled: () => !!source(),
          execute: () => {
            const ctrl = source(),
              model = ctrl?.getModel(),
              pos = ctrl?.getPosition();
            if (!model || !pos) return;
            const project = (window as any).snapxProject,
              studio = c.get(ScratchStudio);
            if (
              !showReferences(model, pos, async (uri, line) => {
                const i = project.models().findIndex((item: any) => item.uri === uri);
                const id = project.list().units[i]?.id;
                const file = studio.inspectFiles().find((f) => f.id === id);
                if (!file) throw Error('文件已关闭');
                await studio.revealSource(file, line);
              })
            )
              void c.get(MessageService).info('请把光标放在角色、变量、广播或自定义积木名称上');
          },
        },
      );
      registry.registerCommand(
        { id: 'snapx.definition', label: 'SnapX: 转到定义或广播发送处' },
        {
          isEnabled: () => !!source(),
          execute: async () => {
            const ctrl = source(),
              m = ctrl?.getModel(),
              pos = ctrl?.getPosition();
            if (!m || !pos) return;
            const l = locations(m, pos);
            const targets =
              l?.matches.filter((e) =>
                l.at.kind === 'message' && l.at.definition ? !e.definition : e.definition,
              ) || [];
            const project = (window as any).snapxProject,
              studio = c.get(ScratchStudio);
            const idx = targets.length
              ? project.models().findIndex((item: any) => item.uri === targets[0].uri)
              : -1;
            if (idx < 0) {
              void c.get(MessageService).info('当前位置没有可跳转的定义');
              return;
            }
            const file = studio.inspectFiles().find((f) => f.id === project.list().units[idx].id);
            if (file) await studio.revealSource(file, targets[0].range.startLineNumber);
          },
        },
      );
      registry.registerCommand(
        { id: 'snapx.versions', label: 'SnapX: Git 历史与源码差异' },
        { execute: () => versions().catch((e) => c.get(MessageService).error(e.message)) },
      );
      registry.registerCommand(
        { id: 'snapx.profile', label: 'SnapX: 分析 3 秒运行耗时和活跃脚本' },
        {
          execute: () => {
            void c.get(MessageService).info('正在分析 3 秒运行耗时，可继续操作舞台');
            return profile(c.get(ScratchStudio)).catch((e) => c.get(MessageService).error(e.message));
          },
        },
      );
      const replay = new Replay(c.get(MessageService));
      registry.registerCommand(
        { id: 'snapx.record', label: 'SnapX: 开始或结束舞台录制' },
        { execute: () => replay.record().catch((e) => c.get(MessageService).error(e.message)) },
      );
      registry.registerCommand(
        { id: 'snapx.replay', label: 'SnapX: 副本回放与画面对照' },
        { execute: () => replay.play().catch((e) => c.get(MessageService).error(e.message)) },
      );
      registry.registerCommand(
        { id: 'snapx.assistant', label: 'SnapX: 源码助手' },
        { execute: () => assistant(source()) },
      );
      registry.registerCommand(
        { id: 'snapx.split', label: 'SnapX: 向右拆分编辑器' },
        {
          isEnabled: () => !!c.get(EditorManager).currentEditor,
          execute: () => {
            const m = c.get(EditorManager),
              ref = m.currentEditor!;
            return m.open(ref.editor.uri, { widgetOptions: { mode: 'split-right', ref }, preview: false });
          },
        },
      );
      registry.registerCommand(
        { id: referenceId, label: 'SnapX: 积木参考' },
        {
          execute: async () => {
            const shell = c.get(ApplicationShell),
              widget = await c.get(WidgetManager).getOrCreateWidget<Reference>(referenceId);
            await dockReference(shell, widget);
            await shell.revealWidget(referenceId);
          },
        },
      );
      registry.registerCommand(
        { id: 'snapx.format', label: 'SnapX: 格式化源码' },
        {
          isEnabled: () => !!source(),
          execute: () => source()?.getAction('editor.action.formatDocument')?.run(),
        },
      );
      registry.registerCommand(
        { id: 'snapx.check', label: 'SnapX: 检查当前文件' },
        {
          isEnabled: () => !!source(),
          execute: async () => {
            const model = source()!.getModel()!;
            const count = check(model, c.get(ProblemManager));
            c.get(OutputChannelManager)
              .getChannel('SnapX')
              .appendLine(model.uri.path + ' · ' + count + ' 个问题');
            await c.get(ApplicationShell).revealWidget('problems');
            return count;
          },
        },
      );
    },
  }));
  bind(FrontendApplicationContribution).toDynamicValue(({ container: c }) => ({
    initialize: () => language(c.get(ProblemManager)),
    async initializeLayout() {
      const root = (await c.get(WorkspaceService).roots)[0]?.resource;
      if (!root || root.path.base !== 'SnapX') return;
      const uri = root.resolve('起跳.snapx');
      if (!(await c.get(FileService).exists(uri))) return;
      await c.get(EditorManager).open(uri, { preview: false, mode: 'reveal' });
      const shell = c.get(ApplicationShell);
      shell.expandPanel('left');
      // Only change a fresh sample layout. Restored workspaces keep their own panel state.
      await shell.collapsePanel('bottom');
      shell.resize(230, 'left');
    },
    async onDidInitializeLayout(app) {
      const shell = c.get(ApplicationShell),
        editors = c.get(EditorManager),
        commands = c.get(CommandRegistry),
        root = (await c.get(WorkspaceService).roots)[0]?.resource;
      const ref = await c.get(WidgetManager).getOrCreateWidget<Reference>(referenceId);
      await dockReference(shell, ref);
      c.get(ScratchStudio).library.register(ref);
      const statusBar = c.get<StatusBar>(StatusBar);
      await statusBar.setElement('snapx.blocks', {
        alignment: StatusBarAlignment.LEFT,
        priority: 20,
        text: '$(extensions) 积木',
        command: 'snapx.blocks',
        tooltip: '打开积木视图',
      });
      const renderPinyinStatus = (schemeId: string) =>
        statusBar.setElement('snapx.pinyin', {
          alignment: StatusBarAlignment.RIGHT,
          priority: 12,
          text: `$(keyboard) ${getPinyinSchemeLabel(schemeId)}`,
          command: 'snapx.cyclePinyinScheme',
          tooltip: '点击切换补全拼音方案（全拼/简拼 ↔ 小鹤双拼 ↔ 微软双拼）',
        });
      await renderPinyinStatus(desktopPinyinEngine.getSchemeId());
      onPinyinSchemeChange((id) => { void renderPinyinStatus(id); });
      const renderImeStatus = async () => {
        const bridge = (window as any).sxInputSource;
        if (!bridge) return;
        const st = await bridge('status');
        if (!st?.supported) return;
        await statusBar.setElement('snapx.ime', {
          alignment: StatusBarAlignment.RIGHT,
          priority: 11,
          text: st.enabled ? '$(sync) 自动切中英' : '$(circle-slash) 手动输入法',
          command: 'snapx.inputSourceSettings',
          tooltip: st.enabled ? '已开启输入法自动切换（点击配置输入源或关闭）' : '已关闭输入法自动切换（点击开启或配置）',
        });
      };
      (window as any).sxRefreshImeStatus = renderImeStatus;
      void renderImeStatus();
      c.get(OutputChannelManager)
        .getChannel('SnapX')
        .appendLine('工作区：' + (root?.path.toString() || '未打开文件夹'));
      Object.assign(window, {
        sxStudio: {
          editHistory: async (id: 'undo' | 'redo') => {
            for (const widget of editors.all) {
              const editor = widget.editor;
              if (!widget.isVisible || !(editor instanceof MonacoEditor)) continue;
              const control = editor.getControl();
              if (!control.hasTextFocus()) continue;
              control.trigger('snapx.menu', id, null);
              return true;
            }
            // The native menu must not broadcast a second shortcut to Theia.
            const active = document.activeElement;
            if (
              (window as any).sxScratchActiveView === 'sounds' &&
              !(active instanceof HTMLInputElement) &&
              !(active instanceof HTMLTextAreaElement) &&
              !(active instanceof HTMLElement && active.isContentEditable)
            ) {
              // Consume an empty history as well: falling back to Chromium
              // could undo an unrelated edit after leaving the name input.
              if (document.querySelector('dialog[open], .dialogOverlay, .theia-dialog-overlay, [aria-modal="true"], .ReactModal__Overlay')) return true;
              const icon = id === 'redo' ? 'sound-editor_redo-icon' : 'sound-editor_undo-icon';
              const button = document.querySelector('#view-3 [class*="' + icon + '"]')?.closest('button');
              if (button && !button.disabled && button.getClientRects().length) button.click();
              return true;
            }
            return false;
          },
          run: async (id: string) => {
            if (id === 'file-search.openFile' && document.querySelector('dialog[open], .dialogOverlay, .theia-dialog-overlay, [aria-modal="true"]')) return false;
            if (id === 'file.saveAs' && c.get(ScratchStudio).split?.untitled) id = 'core.save';
            if (id === 'core.save' || id === 'core.saveAll') {
              const scratch = c.get(ScratchStudio);
              if (!(await scratch.beforeSave())) return false;
              if (scratch.split) {
                const untitled = scratch.split.untitled;
                if (!(await scratch.split.save())) return false;
                if (untitled) return true;
                if (
                  id === 'core.save' &&
                  (!editors.currentEditor || editors.currentEditor.editor.uri.path.ext === '.snapx')
                )
                  return true;
              } else if (id === 'core.save' && (await scratch.saveFromScratch())) return true;
            }
            await commands.executeCommand(id);
            return true;
          },
          dirty: async (switching = false) => {
            if (!(await c.get(ScratchStudio).beforeSave(!switching))) return 'review';
            return !!c.get(ScratchStudio).split?.dirty || shell.canSaveAll();
          },
          save: async (options?: { switching?: boolean }) => {
            if (!(await c.get(ScratchStudio).beforeSave())) return false;
            const project = c.get(ScratchStudio).split;
            const untitled = project?.untitled;
            if (project && !(await project.save('save', !options?.switching))) return false;
            if (untitled) return true;
            await shell.saveAll();
            return !shell.canSaveAll();
          },
          suspend: async () => {
            const project = c.get(ScratchStudio).split;
            return project?.untitled ? project.save('checkpoint') : false;
          },
          externalDirty: () => {
            const models = c.get(ScratchStudio).split?.tools.models() || [];
            return editors.all.some(w => w.editor.document.dirty &&
              !models.some(m => m?.uri.toString() === w.editor.uri.toString()));
          },
          saveExternal: async (discard = false) => {
            const models = c.get(ScratchStudio).split?.tools.models() || [];
            for (const w of editors.all) {
              if (!w.editor.document.dirty || models.some(m => m?.uri.toString() === w.editor.uri.toString())) continue;
              if (discard) await w.editor.document.revert?.({ soft: true });
              else await w.editor.document.save();
            }
            return !(window as any).sxStudio.externalDirty();
          },
          release: async () => {
            await c.get(ScratchStudio).split?.release();
            // Generic workspace/file edits also pass through the same native decision.
            for (const widget of editors.all) if (widget.editor.document.dirty)
              await widget.editor.document.revert?.({ soft: true });
            return true;
          },
          discard: () => c.get(ScratchStudio).split?.discard(),
          store: () => c.get(ShellLayoutRestorer).storeLayout(app),
        },
      });
      commands.registerHandler('core.save', {
        isEnabled: () => !!c.get(ScratchStudio).split?.active &&
          (!editors.currentEditor || editors.currentEditor.editor.uri.path.ext === '.snapx'),
        execute: () => (window as any).sxStudio.run('core.save'),
      });
      // Folder/recent pickers select a destination before calling this method.
      // Apply the same save/discard/cancel gate to generic Theia navigation.
      const workspace = c.get(WorkspaceService);
      const openWorkspace = workspace.openWorkspace.bind(workspace);
      workspace.openWorkspace = async (uri, options) => {
        if (uri.scheme !== 'file') return openWorkspace(uri, options);
        // Scratch also owns a beforeunload guard. Native navigation checks the
        // final dirty state and releases that guard only for this handoff.
        await (window as any).sxDirectory('switch', { mode: 'workspace', source: uri.path.toString() });
      };
      if (new URLSearchParams(location.search).has('verify'))
        Object.assign(window, {
          sxTest: {
            editors,
            shell,
            root,
            commands,
            widgets: c.get(WidgetManager),
            problems: c.get(ProblemManager),
            workspace: c.get(WorkspaceService),
          },
        });
    },
  }));
});

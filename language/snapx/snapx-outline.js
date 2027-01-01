/**
 * SnapX 角色与脚本大纲解析、面包屑导航与双向跳转系统
 */

import {parseSpriteHeader} from './snapx-sprite-header.js';

class SnapXOutline {
    constructor() {
        this.currentOutline = [];
        this.highlightDecorations = [];
    }

    /**
     * 解析代码文本中的舞台、角色与事件脚本层级
     * @param {string} code 源代码
     * @returns {Array} 结构化大纲节点数组
     */
    parse(code) {
        if (!code) return [];
        const lines = code.split("\n");
        const outline = [];
        let currentParent = null;

        for (let i = 0; i < lines.length; i++) {
            const line = lines[i];
            const lineNum = i + 1;
            const trimmed = line.trim();

            // 1. 匹配舞台块
            if (trimmed.startsWith("舞台") && trimmed.includes("{")) {
                currentParent = {
                    type: "stage",
                    name: "舞台",
                    startLine: lineNum,
                    endLine: lines.length,
                    children: []
                };
                outline.push(currentParent);
                continue;
            }

            // 2. 匹配角色块: 角色 角色名 {
            const spriteMatch = parseSpriteHeader(trimmed);
            if (spriteMatch) {
                currentParent = {
                    type: "sprite",
                    name: spriteMatch.name,
                    startLine: lineNum,
                    endLine: lines.length,
                    children: []
                };
                outline.push(currentParent);
                continue;
            }

            // 3. 匹配函数或事件脚本
            if (currentParent) {
                if (trimmed.startsWith("当 绿旗被点击") || trimmed.startsWith("当绿旗被点击")) {
                    currentParent.children.push({
                        type: "event",
                        name: "当 绿旗被点击",
                        line: lineNum
                    });
                } else if (trimmed.startsWith("当 按键被按下") || trimmed.startsWith("当按键被按下")) {
                    currentParent.children.push({
                        type: "event",
                        name: trimmed.slice(0, 20),
                        line: lineNum
                    });
                } else if (trimmed.startsWith("当 角色被点击") || trimmed.startsWith("当角色被点击")) {
                    currentParent.children.push({
                        type: "event",
                        name: "当 角色被点击",
                        line: lineNum
                    });
                } else if (trimmed.startsWith("当 收到消息") || trimmed.startsWith("当收到消息")) {
                    currentParent.children.push({
                        type: "event",
                        name: trimmed.slice(0, 20),
                        line: lineNum
                    });
                } else if (trimmed.startsWith("函数 ")) {
                    const funcMatch = trimmed.match(/^函数\s+([a-zA-Z0-9_一-龥]+)/);
                    if (funcMatch) {
                        currentParent.children.push({
                            type: "function",
                            name: `函数 ${funcMatch[1]}()`,
                            line: lineNum
                        });
                    }
                }
            }
        }

        this.currentOutline = outline;
        return outline;
    }

    /**
     * 在编辑器中精确定位并平滑滚动到指定角色或舞台
     * @param {object} editor Monaco 编辑器实例
     * @param {string} targetName 角色名称或 "舞台"
     */
    jumpToTarget(editor, targetName) {
        if (!editor || !targetName) return false;
        const model = editor.getModel();
        if (!model) return false;

        const code = model.getValue();
        this.parse(code);

        let targetLine = 1;
        if (targetName === "舞台" || targetName === "Stage") {
            const stageNode = this.currentOutline.find(n => n.type === "stage");
            if (stageNode) {
                targetLine = stageNode.startLine;
            }
        } else {
            const spriteNode = this.currentOutline.find(n => n.name === targetName);
            if (spriteNode) {
                targetLine = spriteNode.startLine;
            } else {
                // 模糊查找 "角色 <targetName>" 行
                const lines = code.split("\n");
                for (let i = 0; i < lines.length; i++) {
                    if (lines[i].includes(`角色`) && lines[i].includes(targetName)) {
                        targetLine = i + 1;
                        break;
                    }
                }
            }
        }

        // 滚动定位并设置光标
        editor.revealLineInCenterIfOutsideViewport(targetLine);
        editor.setPosition({ lineNumber: targetLine, column: 1 });
        editor.focus();

        // 临时高亮目标行 (闪烁提示)
        this.highlightDecorations = editor.deltaDecorations(this.highlightDecorations, [
            {
                range: new monaco.Range(targetLine, 1, targetLine, model.getLineMaxColumn(targetLine)),
                options: {
                    isWholeLine: true,
                    className: "snapx-line-highlight-pulse"
                }
            }
        ]);

        setTimeout(() => {
            if (editor && editor.getModel()) {
                this.highlightDecorations = editor.deltaDecorations(this.highlightDecorations, []);
            }
        }, 1200);

        return true;
    }

    /**
     * 根据光标当前行号获取面包屑层级链
     * @param {number} lineNumber 当前行号
     * @returns {Array<string>} 面包屑路径数组 (如 ["舞台", "小球", "当 绿旗被点击"])
     */
    getBreadcrumbsAtLine(lineNumber) {
        const path = ["SnapX"];
        for (const block of this.currentOutline) {
            if (lineNumber >= block.startLine) {
                path.push(block.name);
                if (block.children && block.children.length > 0) {
                    let closestChild = null;
                    for (const child of block.children) {
                        if (child.line <= lineNumber) {
                            closestChild = child;
                        } else {
                            break;
                        }
                    }
                    if (closestChild) {
                        path.push(closestChild.name);
                    }
                }
                break;
            }
        }
        return path;
    }
}

// 模块导出
if (typeof window !== "undefined") {
    window.SnapXOutline = SnapXOutline;
}

export { SnapXOutline };
export default SnapXOutline;

/**
 * SnapX Monaco 主题配色系统
 * 包含 Scratch 原生暗黑主题 (TurboWarp 风格)、VS Code Dark+、One Dark 与明亮主题
 */

function defineSnapXThemes(monaco) {
    if (!monaco) return;

    // 1. Scratch / TurboWarp 原生暗黑主题 (Default)
    monaco.editor.defineTheme("scratch-dark", {
        base: "vs-dark",
        inherit: true,
        rules: [
            // 积木 8 大分类专属着色与数值量着色
            { token: "keyword.structure", foreground: "C6ACF3" },
            { token: "keyword.events", foreground: "F4C47C" },
            { token: "keyword.motion", foreground: "76BEED" },
            { token: "keyword.looks", foreground: "88C9EE" },
            { token: "keyword.sound", foreground: "88C9EE" },
            { token: "keyword.control", foreground: "C6ACF3" },
            { token: "keyword.sensing", foreground: "88C9EE" },
            { token: "keyword.operators", foreground: "85D6BF" },
            { token: "keyword.data", foreground: "C6ACF3" },
            { token: "keyword.pen", foreground: "85D6BF" },
            { token: "keyword.reporter", foreground: "85D6BF" },

            // 字面量与符号
            { token: "string", foreground: "B4D797" },
            { token: "number", foreground: "85D6BF" },
            { token: "comment", foreground: "93A0AC", fontStyle: "italic" },
            { token: "delimiter", foreground: "D8DEE9" },
            { token: "operator", foreground: "E5C07B" },
            { token: "identifier", foreground: "ECEFF4" },
            { token: "custom.color.hex", foreground: "45D65B" },
            { token: "variable.enum", foreground: "F0B67F" }
        ],
        colors: {
            "editor.background": "#15181C",
            "editor.foreground": "#DDE5EB",
            "editorLineNumber.foreground": "#85919C",
            "editorLineNumber.activeForeground": "#DDE5EB",
            "editorGutter.background": "#15181C",
            "editorCursor.foreground": "#FFFFFF",
            "editor.selectionBackground": "#3B425288",
            "editor.inactiveSelectionBackground": "#3B425244",
            "editor.lineHighlightBackground": "#20282F",
            "editorIndentGuide.background": "#2A2A38",
            "editorIndentGuide.activeBackground": "#76BEED66",
            "editorWhitespace.foreground": "#303040",
            "minimap.background": "#15181C",
            "minimapSlider.background": "#FFFFFF12",
            "minimapSlider.hoverBackground": "#FFFFFF24",
            "minimapSlider.activeBackground": "#FFFFFF36",
            "scrollbarSlider.background": "#FFFFFF14",
            "scrollbarSlider.hoverBackground": "#FFFFFF26",
            "scrollbarSlider.activeBackground": "#FFFFFF3A"
        }
    });

    // 2. VS Code Dark+ 主题
    monaco.editor.defineTheme("vscode-dark-plus", {
        base: "vs-dark",
        inherit: true,
        rules: [
            { token: "keyword.structure", foreground: "569CD6", fontStyle: "bold" },
            { token: "keyword.events", foreground: "DCDCAA", fontStyle: "bold" },
            { token: "keyword.motion", foreground: "4EC9B0", fontStyle: "bold" },
            { token: "keyword.looks", foreground: "C586C0", fontStyle: "bold" },
            { token: "keyword.sound", foreground: "CE9178", fontStyle: "bold" },
            { token: "keyword.control", foreground: "C586C0", fontStyle: "bold" },
            { token: "keyword.sensing", foreground: "9CDCFE", fontStyle: "bold" },
            { token: "keyword.operators", foreground: "D4D4D4", fontStyle: "bold" },
            { token: "keyword.data", foreground: "4FC1FF", fontStyle: "bold" },
            { token: "keyword.pen", foreground: "6A9955", fontStyle: "bold" },
            { token: "keyword.reporter", foreground: "B5CEA8", fontStyle: "bold" },
            { token: "string", foreground: "CE9178" },
            { token: "number", foreground: "B5CEA8" },
            { token: "comment", foreground: "6A9955", fontStyle: "italic" },
            { token: "variable.enum", foreground: "4EC9B0" }
        ],
        colors: {
            "editor.background": "#1E1E1E",
            "editor.foreground": "#D4D4D4",
            "editorLineNumber.foreground": "#858585",
            "editorLineNumber.activeForeground": "#C6C6C6",
            "editorGutter.background": "#1E1E1E",
            "editorCursor.foreground": "#AEAFAD",
            "minimapSlider.background": "#FFFFFF10",
            "minimapSlider.hoverBackground": "#FFFFFF20",
            "minimapSlider.activeBackground": "#FFFFFF30"
        }
    });

    // 3. One Dark Pro 主题
    monaco.editor.defineTheme("one-dark-pro", {
        base: "vs-dark",
        inherit: true,
        rules: [
            { token: "keyword.structure", foreground: "E06C75", fontStyle: "bold" },
            { token: "keyword.events", foreground: "E5C07B", fontStyle: "bold" },
            { token: "keyword.motion", foreground: "61AFEF", fontStyle: "bold" },
            { token: "keyword.looks", foreground: "C678DD", fontStyle: "bold" },
            { token: "keyword.sound", foreground: "D19A66", fontStyle: "bold" },
            { token: "keyword.control", foreground: "C678DD", fontStyle: "bold" },
            { token: "keyword.sensing", foreground: "56B6C2", fontStyle: "bold" },
            { token: "keyword.operators", foreground: "98C379", fontStyle: "bold" },
            { token: "keyword.data", foreground: "E5C07B", fontStyle: "bold" },
            { token: "keyword.pen", foreground: "98C379", fontStyle: "bold" },
            { token: "keyword.reporter", foreground: "98C379", fontStyle: "bold" },
            { token: "string", foreground: "98C379" },
            { token: "number", foreground: "D19A66" },
            { token: "comment", foreground: "5C6370", fontStyle: "italic" },
            { token: "variable.enum", foreground: "D19A66" }
        ],
        colors: {
            "editor.background": "#282C34",
            "editor.foreground": "#ABB2BF",
            "editorLineNumber.foreground": "#4B5263",
            "editorLineNumber.activeForeground": "#ABB2BF",
            "editorGutter.background": "#282C34",
            "editorCursor.foreground": "#528BFF",
            "minimapSlider.background": "#FFFFFF10",
            "minimapSlider.hoverBackground": "#FFFFFF20",
            "minimapSlider.activeBackground": "#FFFFFF30"
        }
    });

    // 4. Scratch 原生亮色主题
    monaco.editor.defineTheme("scratch-light", {
        base: "vs",
        inherit: true,
        rules: [
            { token: "keyword.structure", foreground: "0969DA", fontStyle: "bold" },
            { token: "keyword.events", foreground: "CC9900", fontStyle: "bold" },
            { token: "keyword.motion", foreground: "2B75E6", fontStyle: "bold" },
            { token: "keyword.looks", foreground: "7744CC", fontStyle: "bold" },
            { token: "keyword.sound", foreground: "B040B0", fontStyle: "bold" },
            { token: "keyword.control", foreground: "E08800", fontStyle: "bold" },
            { token: "keyword.sensing", foreground: "3895BD", fontStyle: "bold" },
            { token: "keyword.operators", foreground: "3FA33F", fontStyle: "bold" },
            { token: "keyword.data", foreground: "E66A00", fontStyle: "bold" },
            { token: "keyword.pen", foreground: "009966", fontStyle: "bold" },
            { token: "keyword.reporter", foreground: "008855", fontStyle: "bold" },
            { token: "string", foreground: "B35900" },
            { token: "number", foreground: "008855" },
            { token: "comment", foreground: "6E7781", fontStyle: "italic" },
            { token: "variable.enum", foreground: "953800" }
        ],
        colors: {
            "editor.background": "#FFFFFF",
            "editor.foreground": "#24292F",
            "editorLineNumber.foreground": "#8C959F",
            "editorLineNumber.activeForeground": "#24292F",
            "editorGutter.background": "#F6F8FA",
            "editorCursor.foreground": "#0969DA",
            "minimapSlider.background": "#00000010",
            "minimapSlider.hoverBackground": "#00000020",
            "minimapSlider.activeBackground": "#00000030"
        }
    });
}

if (typeof window !== "undefined") {
    window.defineSnapXThemes = defineSnapXThemes;
}

export { defineSnapXThemes };
export default defineSnapXThemes;

"use strict";
var __createBinding = (this && this.__createBinding) || (Object.create ? (function(o, m, k, k2) {
    if (k2 === undefined) k2 = k;
    var desc = Object.getOwnPropertyDescriptor(m, k);
    if (!desc || ("get" in desc ? !m.__esModule : desc.writable || desc.configurable)) {
      desc = { enumerable: true, get: function() { return m[k]; } };
    }
    Object.defineProperty(o, k2, desc);
}) : (function(o, m, k, k2) {
    if (k2 === undefined) k2 = k;
    o[k2] = m[k];
}));
var __setModuleDefault = (this && this.__setModuleDefault) || (Object.create ? (function(o, v) {
    Object.defineProperty(o, "default", { enumerable: true, value: v });
}) : function(o, v) {
    o["default"] = v;
});
var __importStar = (this && this.__importStar) || (function () {
    var ownKeys = function(o) {
        ownKeys = Object.getOwnPropertyNames || function (o) {
            var ar = [];
            for (var k in o) if (Object.prototype.hasOwnProperty.call(o, k)) ar[ar.length] = k;
            return ar;
        };
        return ownKeys(o);
    };
    return function (mod) {
        if (mod && mod.__esModule) return mod;
        var result = {};
        if (mod != null) for (var k = ownKeys(mod), i = 0; i < k.length; i++) if (k[i] !== "default") __createBinding(result, mod, k[i]);
        __setModuleDefault(result, mod);
        return result;
    };
})();
Object.defineProperty(exports, "__esModule", { value: true });
exports.readFile = readFile;
exports.getActiveEditorContext = getActiveEditorContext;
exports.highlightMention = highlightMention;
exports.highlightLines = highlightLines;
const vscode = __importStar(require("vscode"));
const workspace_1 = require("./workspace");
const MAX_FILE_CONTEXT_CHARS = 160000;
const MAX_TOOL_READ_CHARS = 220000;
let activeDecoration;
async function readFile(args) {
    try {
        const request = normalizeReadRequest(args);
        const maxChars = Number.isFinite(request.maxChars) ? Number(request.maxChars) : MAX_TOOL_READ_CHARS;
        const reference = request.path || request.filePath || request.mention;
        if (!reference) {
            const active = getActiveEditorContext(maxChars);
            if (!active) {
                throw new Error("No active workspace editor is available to read.");
            }
            return {
                ok: true,
                tool: "read_file",
                data: {
                    path: active.filePath,
                    relativePath: active.relativePath,
                    languageId: active.languageId,
                    content: active.text,
                    cursor: active.cursor,
                    truncated: active.truncated
                }
            };
        }
        const { uri, parsed } = await (0, workspace_1.resolveWorkspaceUri)(reference);
        const raw = await (0, workspace_1.readTextFile)(uri);
        const startLine = request.startLine || parsed.startLine;
        const endLine = request.endLine || parsed.endLine;
        const sliced = sliceLines(raw, startLine, endLine);
        const truncated = (0, workspace_1.truncateText)(sliced.content, maxChars);
        if (startLine) {
            await highlightLines(uri, startLine, endLine || startLine);
        }
        return {
            ok: true,
            tool: "read_file",
            data: {
                path: uri.fsPath,
                relativePath: (0, workspace_1.getRelativePath)(uri),
                content: truncated.text,
                startLine: sliced.startLine,
                endLine: sliced.endLine,
                truncated: truncated.truncated
            }
        };
    }
    catch (error) {
        return {
            ok: false,
            tool: "read_file",
            error: getErrorMessage(error)
        };
    }
}
function getActiveEditorContext(maxChars = MAX_FILE_CONTEXT_CHARS) {
    const editor = vscode.window.activeTextEditor;
    if (!editor || editor.document.uri.scheme !== "file") {
        return undefined;
    }
    try {
        (0, workspace_1.assertInsideWorkspace)(editor.document.uri);
    }
    catch {
        return undefined;
    }
    const rawText = editor.document.getText();
    const truncated = (0, workspace_1.truncateText)(rawText, maxChars);
    const selectionText = editor.document.getText(editor.selection);
    return {
        filePath: editor.document.uri.fsPath,
        relativePath: (0, workspace_1.getRelativePath)(editor.document.uri),
        languageId: editor.document.languageId,
        text: truncated.text,
        cursor: {
            line: editor.selection.active.line + 1,
            character: editor.selection.active.character + 1
        },
        selection: {
            start: {
                line: editor.selection.start.line + 1,
                character: editor.selection.start.character + 1
            },
            end: {
                line: editor.selection.end.line + 1,
                character: editor.selection.end.character + 1
            },
            text: selectionText.length > 60000 ? selectionText.slice(0, 60000) : selectionText
        },
        truncated: truncated.truncated
    };
}
async function highlightMention(mention) {
    const parsed = (0, workspace_1.parseFileReference)(mention);
    if (!parsed.startLine) {
        return;
    }
    const { uri } = await (0, workspace_1.resolveWorkspaceUri)(mention);
    await highlightLines(uri, parsed.startLine, parsed.endLine || parsed.startLine);
}
async function highlightLines(uri, startLine, endLine) {
    (0, workspace_1.assertInsideWorkspace)(uri);
    const document = await vscode.workspace.openTextDocument(uri);
    const editor = await vscode.window.showTextDocument(document, {
        preview: true,
        preserveFocus: true
    });
    if (!activeDecoration) {
        activeDecoration = vscode.window.createTextEditorDecorationType({
            backgroundColor: new vscode.ThemeColor("editor.findMatchHighlightBackground"),
            border: "1px solid",
            borderColor: new vscode.ThemeColor("editor.findMatchBorder"),
            isWholeLine: true
        });
    }
    const safeStart = Math.max(0, Math.min(document.lineCount - 1, startLine - 1));
    const safeEnd = Math.max(safeStart, Math.min(document.lineCount - 1, endLine - 1));
    const ranges = [];
    for (let line = safeStart; line <= safeEnd; line += 1) {
        ranges.push(document.lineAt(line).range);
    }
    editor.setDecorations(activeDecoration, ranges);
    editor.revealRange(new vscode.Range(safeStart, 0, safeEnd, 0), vscode.TextEditorRevealType.InCenterIfOutsideViewport);
}
function normalizeReadRequest(args) {
    if (!args || typeof args !== "object") {
        return {};
    }
    return args;
}
function sliceLines(text, startLine, endLine) {
    if (!startLine) {
        return { content: text };
    }
    const lines = text.split(/\r?\n/);
    const start = Math.max(1, startLine);
    const end = Math.max(start, Math.min(lines.length, endLine || start));
    return {
        content: lines.slice(start - 1, end).join("\n"),
        startLine: start,
        endLine: end
    };
}
function getErrorMessage(error) {
    if (error instanceof Error) {
        return error.message;
    }
    return String(error || "Unknown error");
}
//# sourceMappingURL=readFile.js.map
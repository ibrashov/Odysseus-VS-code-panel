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
exports.editFile = editFile;
const vscode = __importStar(require("vscode"));
const diff_1 = require("./diff");
const workspace_1 = require("./workspace");
const readFile_1 = require("./readFile");
async function editFile(args, approvalGate) {
    try {
        const request = normalizeRequest(args);
        const reference = request.filePath || request.path || request.mention;
        if (!reference) {
            throw new Error("edit_file requires a workspace file path.");
        }
        const { uri } = await (0, workspace_1.resolveWorkspaceUri)(reference);
        const relativePath = (0, workspace_1.getRelativePath)(uri);
        const original = await (0, workspace_1.readTextFile)(uri);
        const updated = applyEditRequest(original, request);
        if (updated === original) {
            return {
                ok: true,
                tool: "edit_file",
                data: {
                    path: uri.fsPath,
                    relativePath,
                    applied: false,
                    diff: ""
                }
            };
        }
        const diff = (0, diff_1.createUnifiedDiff)(relativePath, original, updated);
        const approved = await approvalGate.confirmEdit(`Apply Odysseus edit to ${relativePath}?`, diff);
        if (!approved) {
            return {
                ok: true,
                tool: "edit_file",
                data: {
                    path: uri.fsPath,
                    relativePath,
                    applied: false,
                    cancelled: true,
                    diff
                }
            };
        }
        await (0, workspace_1.writeTextFile)(uri, updated);
        await openChangedDocument(uri);
        await highlightChangedRange(uri, request);
        return {
            ok: true,
            tool: "edit_file",
            data: {
                path: uri.fsPath,
                relativePath,
                applied: true,
                diff
            }
        };
    }
    catch (error) {
        return {
            ok: false,
            tool: "edit_file",
            error: getErrorMessage(error)
        };
    }
}
function applyEditRequest(original, request) {
    if (typeof request.content === "string") {
        return request.content;
    }
    if (Array.isArray(request.edits) && request.edits.length > 0) {
        return applyRangeEdits(original, request.edits);
    }
    if (typeof request.oldText === "string" && typeof request.newText === "string") {
        if (!original.includes(request.oldText)) {
            throw new Error("The requested oldText was not found in the file.");
        }
        return request.replaceAll
            ? original.split(request.oldText).join(request.newText)
            : original.replace(request.oldText, request.newText);
    }
    if (typeof request.newText === "string") {
        return request.newText;
    }
    throw new Error("edit_file requires content, range edits, or oldText/newText.");
}
function applyRangeEdits(original, edits) {
    const positioned = edits.map((edit) => ({
        edit,
        start: positionToOffset(original, edit.startLine, edit.startCharacter),
        end: positionToOffset(original, edit.endLine, edit.endCharacter)
    })).sort((a, b) => b.start - a.start);
    let updated = original;
    for (const item of positioned) {
        if (item.start > item.end) {
            throw new Error("Invalid edit range: start is after end.");
        }
        updated = `${updated.slice(0, item.start)}${item.edit.newText}${updated.slice(item.end)}`;
    }
    return updated;
}
function positionToOffset(text, line, character) {
    const safeLine = Math.max(1, Math.floor(line || 1));
    const safeCharacter = Math.max(1, Math.floor(character || 1));
    let currentLine = 1;
    let lineStart = 0;
    for (let index = 0; index < text.length && currentLine < safeLine; index += 1) {
        if (text[index] === "\n") {
            currentLine += 1;
            lineStart = index + 1;
        }
    }
    return Math.min(text.length, lineStart + safeCharacter - 1);
}
async function openChangedDocument(uri) {
    const document = await vscode.workspace.openTextDocument(uri);
    await vscode.window.showTextDocument(document, { preview: false, preserveFocus: true });
}
async function highlightChangedRange(uri, request) {
    const firstEdit = request.edits?.[0];
    if (firstEdit) {
        await (0, readFile_1.highlightLines)(uri, firstEdit.startLine, Math.max(firstEdit.startLine, firstEdit.endLine));
    }
}
function normalizeRequest(args) {
    return args && typeof args === "object" ? args : {};
}
function getErrorMessage(error) {
    if (error instanceof Error) {
        return error.message;
    }
    return String(error || "Unknown error");
}
//# sourceMappingURL=editFile.js.map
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
exports.applyDiff = applyDiff;
const path = __importStar(require("path"));
const vscode = __importStar(require("vscode"));
const diff_1 = require("./diff");
const workspace_1 = require("./workspace");
async function applyDiff(args, approvalGate) {
    try {
        const request = normalizeRequest(args);
        const patchText = String(request.diff || request.patch || "").trim();
        if (!patchText) {
            throw new Error("apply_diff requires a unified diff patch.");
        }
        const patches = parseUnifiedDiff(patchText);
        if (!patches.length) {
            throw new Error("No file patches were found in the unified diff.");
        }
        const previews = patches.map((patch) => patch.newPath === "/dev/null" ? patch.oldPath : patch.newPath);
        const approved = await approvalGate.confirmEdit(`Apply Odysseus diff to ${previews.length} file(s)?`, patchText);
        if (!approved) {
            return {
                ok: true,
                tool: "apply_diff",
                data: {
                    applied: false,
                    cancelled: true,
                    files: previews
                }
            };
        }
        for (const filePatch of patches) {
            await applyFilePatch(filePatch);
        }
        return {
            ok: true,
            tool: "apply_diff",
            data: {
                applied: true,
                files: previews
            }
        };
    }
    catch (error) {
        return {
            ok: false,
            tool: "apply_diff",
            error: getErrorMessage(error)
        };
    }
}
function parseUnifiedDiff(text) {
    const lines = text.replace(/\r\n/g, "\n").split("\n");
    const patches = [];
    let current;
    let currentHunk;
    const finish = () => {
        if (current && current.hunks.length > 0) {
            patches.push(current);
        }
        current = undefined;
        currentHunk = undefined;
    };
    for (const line of lines) {
        if (line.startsWith("diff --git ")) {
            finish();
            const match = line.match(/^diff --git\s+a\/(.+?)\s+b\/(.+)$/);
            current = {
                oldPath: match ? cleanDiffPath(`a/${match[1]}`) : "",
                newPath: match ? cleanDiffPath(`b/${match[2]}`) : "",
                hunks: []
            };
            continue;
        }
        if (line.startsWith("--- ")) {
            current = current || { oldPath: "", newPath: "", hunks: [] };
            current.oldPath = cleanDiffPath(line.slice(4));
            continue;
        }
        if (line.startsWith("+++ ")) {
            current = current || { oldPath: "", newPath: "", hunks: [] };
            current.newPath = cleanDiffPath(line.slice(4));
            continue;
        }
        if (line.startsWith("@@ ")) {
            current = current || { oldPath: "", newPath: "", hunks: [] };
            const match = line.match(/^@@\s+-(\d+)(?:,(\d+))?\s+\+(\d+)(?:,(\d+))?\s+@@/);
            if (!match) {
                throw new Error(`Invalid hunk header: ${line}`);
            }
            currentHunk = {
                oldStart: Number(match[1]),
                oldCount: Number(match[2] || "1"),
                newStart: Number(match[3]),
                newCount: Number(match[4] || "1"),
                lines: []
            };
            current.hunks.push(currentHunk);
            continue;
        }
        if (currentHunk && (/^[ +\\-]/.test(line) || line === "")) {
            currentHunk.lines.push(line);
        }
    }
    finish();
    return patches.filter((patch) => patch.oldPath || patch.newPath);
}
async function applyFilePatch(filePatch) {
    const targetPath = filePatch.newPath === "/dev/null" ? filePatch.oldPath : filePatch.newPath;
    const uri = resolvePatchUri(targetPath);
    if (filePatch.newPath === "/dev/null") {
        (0, workspace_1.assertInsideWorkspace)(uri);
        await vscode.workspace.fs.delete(uri, { recursive: false, useTrash: false });
        return;
    }
    let original = "";
    try {
        original = filePatch.oldPath === "/dev/null" ? "" : await (0, workspace_1.readTextFile)(uri);
    }
    catch (error) {
        if (filePatch.oldPath !== "/dev/null") {
            throw error;
        }
    }
    const updated = applyHunks(original, filePatch.hunks);
    await vscode.workspace.fs.createDirectory(vscode.Uri.file(path.dirname(uri.fsPath)));
    await (0, workspace_1.writeTextFile)(uri, updated);
    const document = await vscode.workspace.openTextDocument(uri);
    await vscode.window.showTextDocument(document, { preview: false, preserveFocus: true });
}
function applyHunks(original, hunks) {
    const originalLines = (0, diff_1.splitLines)(original);
    const finalNewline = original.endsWith("\n") || original.length === 0;
    const output = [];
    let oldIndex = 0;
    for (const hunk of hunks) {
        const hunkStart = Math.max(0, hunk.oldStart - 1);
        while (oldIndex < hunkStart) {
            output.push(originalLines[oldIndex] || "");
            oldIndex += 1;
        }
        for (const patchLine of hunk.lines) {
            if (patchLine.startsWith("\\")) {
                continue;
            }
            const kind = patchLine[0] || " ";
            const content = patchLine.slice(1);
            if (kind === " ") {
                assertPatchLine(originalLines[oldIndex], content);
                output.push(content);
                oldIndex += 1;
            }
            else if (kind === "-") {
                assertPatchLine(originalLines[oldIndex], content);
                oldIndex += 1;
            }
            else if (kind === "+") {
                output.push(content);
            }
        }
    }
    while (oldIndex < originalLines.length) {
        output.push(originalLines[oldIndex] || "");
        oldIndex += 1;
    }
    return (0, diff_1.joinLines)(output, finalNewline);
}
function assertPatchLine(actual, expected) {
    if ((actual || "") !== expected) {
        throw new Error(`Patch does not apply cleanly. Expected "${expected}" but found "${actual || ""}".`);
    }
}
function resolvePatchUri(filePath) {
    if (!filePath || filePath === "/dev/null") {
        throw new Error("Patch file path is empty.");
    }
    if (path.isAbsolute(filePath)) {
        return (0, workspace_1.assertInsideWorkspace)(vscode.Uri.file(filePath));
    }
    const clean = (0, workspace_1.normalizeSlashes)(filePath).replace(/^\/+/, "");
    const uri = vscode.Uri.joinPath((0, workspace_1.getWorkspaceRoot)(), ...clean.split("/").filter(Boolean));
    return (0, workspace_1.assertInsideWorkspace)(uri);
}
function cleanDiffPath(value) {
    const clean = value.trim().replace(/^"|"$/g, "");
    if (clean === "/dev/null") {
        return clean;
    }
    return (0, workspace_1.normalizeSlashes)(clean).replace(/^[ab]\//, "");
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
//# sourceMappingURL=applyDiff.js.map
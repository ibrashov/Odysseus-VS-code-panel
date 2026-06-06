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
exports.DEFAULT_EXCLUDE_GLOB = void 0;
exports.getWorkspaceRoot = getWorkspaceRoot;
exports.getWorkspaceRootPath = getWorkspaceRootPath;
exports.getRelativePath = getRelativePath;
exports.assertInsideWorkspace = assertInsideWorkspace;
exports.getOwningWorkspaceFolder = getOwningWorkspaceFolder;
exports.isPathInside = isPathInside;
exports.resolveWorkspaceUri = resolveWorkspaceUri;
exports.readTextFile = readTextFile;
exports.writeTextFile = writeTextFile;
exports.truncateText = truncateText;
exports.parseFileReference = parseFileReference;
exports.normalizeSlashes = normalizeSlashes;
exports.getBundledRipgrepPath = getBundledRipgrepPath;
const fs = __importStar(require("fs"));
const path = __importStar(require("path"));
const vscode = __importStar(require("vscode"));
exports.DEFAULT_EXCLUDE_GLOB = "{**/.git/**,**/node_modules/**,**/out/**,**/dist/**,**/build/**,**/.vscode-test/**,**/.venv/**,**/.pytest_cache/**}";
function getWorkspaceRoot() {
    const folder = vscode.workspace.workspaceFolders?.[0];
    if (!folder) {
        throw new Error("Open a workspace folder before using Odysseus tools.");
    }
    return folder.uri;
}
function getWorkspaceRootPath() {
    return getWorkspaceRoot().fsPath;
}
function getRelativePath(uri) {
    const folder = getOwningWorkspaceFolder(uri);
    if (!folder) {
        throw new Error(`Path is outside the workspace: ${uri.fsPath}`);
    }
    return normalizeSlashes(path.relative(folder.uri.fsPath, uri.fsPath));
}
function assertInsideWorkspace(uri) {
    if (!getOwningWorkspaceFolder(uri)) {
        throw new Error(`Refusing to access a path outside the workspace: ${uri.fsPath}`);
    }
    return uri;
}
function getOwningWorkspaceFolder(uri) {
    const folders = vscode.workspace.workspaceFolders || [];
    return folders.find((folder) => isPathInside(folder.uri.fsPath, uri.fsPath));
}
function isPathInside(rootPath, childPath) {
    const root = normalizeFsPath(path.resolve(rootPath));
    const child = normalizeFsPath(path.resolve(childPath));
    return child === root || child.startsWith(`${root}${path.sep}`);
}
async function resolveWorkspaceUri(reference) {
    const parsed = parseFileReference(reference);
    if (!parsed.pathPart) {
        throw new Error("File reference is empty.");
    }
    if (path.isAbsolute(parsed.pathPart)) {
        return { uri: assertInsideWorkspace(vscode.Uri.file(parsed.pathPart)), parsed };
    }
    const direct = await resolveDirectRelativePath(parsed.pathPart);
    if (direct) {
        return { uri: direct, parsed };
    }
    const glob = parsed.pathPart.includes("/") ? parsed.pathPart : `**/${parsed.pathPart}`;
    const matches = await vscode.workspace.findFiles(glob, exports.DEFAULT_EXCLUDE_GLOB, 40);
    if (!matches.length) {
        throw new Error(`Could not find @${parsed.pathPart} in the workspace.`);
    }
    matches.sort((a, b) => {
        const aBase = path.basename(a.fsPath).toLowerCase();
        const bBase = path.basename(b.fsPath).toLowerCase();
        const target = path.basename(parsed.pathPart).toLowerCase();
        const aRank = aBase === target ? 0 : 1;
        const bRank = bBase === target ? 0 : 1;
        if (aRank !== bRank) {
            return aRank - bRank;
        }
        return a.fsPath.length - b.fsPath.length;
    });
    return { uri: assertInsideWorkspace(matches[0]), parsed };
}
async function readTextFile(uri) {
    assertInsideWorkspace(uri);
    const bytes = await vscode.workspace.fs.readFile(uri);
    const text = Buffer.from(bytes).toString("utf8");
    if (text.includes("\u0000")) {
        throw new Error(`Refusing to read likely binary file: ${getRelativePath(uri)}`);
    }
    return text;
}
async function writeTextFile(uri, text) {
    assertInsideWorkspace(uri);
    await vscode.workspace.fs.writeFile(uri, Buffer.from(text, "utf8"));
}
function truncateText(text, maxChars) {
    if (text.length <= maxChars) {
        return { text, truncated: false };
    }
    return {
        text: text.slice(0, maxChars),
        truncated: true
    };
}
function parseFileReference(reference) {
    const raw = String(reference || "").trim();
    const withoutAt = raw.replace(/^@/, "").replace(/^["']|["']$/g, "").replace(/\\/g, "/");
    const match = withoutAt.match(/^(.*?)(?::(\d+)(?:-(\d+))?)?$/);
    const pathPart = (match?.[1] || withoutAt).replace(/^\/+/, "");
    const startLine = match?.[2] ? Number(match[2]) : undefined;
    const endLine = match?.[3] ? Number(match[3]) : startLine;
    return {
        raw,
        pathPart,
        startLine,
        endLine
    };
}
function normalizeSlashes(value) {
    return value.replace(/\\/g, "/");
}
function getBundledRipgrepPath() {
    const executable = process.platform === "win32" ? "rg.exe" : "rg";
    const candidate = path.join(vscode.env.appRoot, "node_modules", "@vscode", "ripgrep", "bin", executable);
    return fs.existsSync(candidate) ? candidate : "rg";
}
async function resolveDirectRelativePath(relativePath) {
    const clean = normalizeSlashes(relativePath).replace(/^\/+/, "");
    for (const folder of vscode.workspace.workspaceFolders || []) {
        const uri = vscode.Uri.joinPath(folder.uri, ...clean.split("/").filter(Boolean));
        try {
            await vscode.workspace.fs.stat(uri);
            return assertInsideWorkspace(uri);
        }
        catch {
            // Try the next workspace folder or fall back to findFiles.
        }
    }
    return undefined;
}
function normalizeFsPath(value) {
    const resolved = path.resolve(value);
    return process.platform === "win32" ? resolved.toLowerCase() : resolved;
}
//# sourceMappingURL=workspace.js.map
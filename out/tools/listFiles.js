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
exports.listFiles = listFiles;
const vscode = __importStar(require("vscode"));
const workspace_1 = require("./workspace");
async function listFiles(args) {
    try {
        const request = normalizeRequest(args);
        const maxResults = clamp(Number(request.maxResults || 800), 20, 5000);
        let pattern = "**/*";
        if (request.directory) {
            const { uri } = await (0, workspace_1.resolveWorkspaceUri)(request.directory);
            const relative = (0, workspace_1.getRelativePath)(uri).replace(/\/+$/, "");
            pattern = `${relative}/**/*`;
        }
        const uris = await vscode.workspace.findFiles(pattern, workspace_1.DEFAULT_EXCLUDE_GLOB, maxResults + 1);
        const files = uris
            .filter((uri) => uri.scheme === "file")
            .map((uri) => (0, workspace_1.getRelativePath)(uri))
            .sort((a, b) => a.localeCompare(b));
        const visibleFiles = files.slice(0, maxResults);
        return {
            ok: true,
            tool: "list_files",
            data: {
                files: visibleFiles,
                tree: buildTree(visibleFiles),
                truncated: files.length > maxResults
            }
        };
    }
    catch (error) {
        return {
            ok: false,
            tool: "list_files",
            error: getErrorMessage(error)
        };
    }
}
function buildTree(files) {
    const root = {};
    for (const file of files) {
        const parts = file.split("/");
        let cursor = root;
        for (const part of parts) {
            cursor[part] = cursor[part] || {};
            cursor = cursor[part];
        }
    }
    return printTree(root).join("\n");
}
function printTree(node, indent = "") {
    const names = Object.keys(node).sort((a, b) => a.localeCompare(b));
    const lines = [];
    names.forEach((name, index) => {
        const child = node[name];
        const isLast = index === names.length - 1;
        const branch = isLast ? "`-- " : "|-- ";
        lines.push(`${indent}${branch}${name}`);
        const childNames = Object.keys(child || {});
        if (childNames.length > 0) {
            lines.push(...printTree(child, `${indent}${isLast ? "    " : "|   "}`));
        }
    });
    return lines;
}
function normalizeRequest(args) {
    return args && typeof args === "object" ? args : {};
}
function clamp(value, min, max) {
    if (!Number.isFinite(value)) {
        return min;
    }
    return Math.min(max, Math.max(min, Math.floor(value)));
}
function getErrorMessage(error) {
    if (error instanceof Error) {
        return error.message;
    }
    return String(error || "Unknown error");
}
//# sourceMappingURL=listFiles.js.map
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
exports.searchWorkspace = searchWorkspace;
const child_process_1 = require("child_process");
const path = __importStar(require("path"));
const workspace_1 = require("./workspace");
async function searchWorkspace(args) {
    const request = normalizeRequest(args);
    const query = String(request.query || "").trim();
    if (!query) {
        return {
            ok: false,
            tool: "search_workspace",
            error: "Search query is empty."
        };
    }
    try {
        const maxResults = clamp(Number(request.maxResults || 100), 1, 500);
        const cwd = (0, workspace_1.getWorkspaceRootPath)();
        const rgPath = (0, workspace_1.getBundledRipgrepPath)();
        const rgArgs = [
            "--line-number",
            "--column",
            "--no-heading",
            "--color",
            "never",
            "--hidden",
            "--glob",
            "!**/.git/**",
            "--glob",
            "!**/node_modules/**",
            "--glob",
            "!**/out/**",
            "--glob",
            "!**/dist/**"
        ];
        if (!request.useRegex) {
            rgArgs.push("--fixed-strings");
        }
        if (request.glob) {
            rgArgs.push("--glob", request.glob);
        }
        rgArgs.push(query, ".");
        const matches = await runRipgrep(rgPath, rgArgs, cwd, maxResults);
        return {
            ok: true,
            tool: "search_workspace",
            data: matches
        };
    }
    catch (error) {
        return {
            ok: false,
            tool: "search_workspace",
            error: getErrorMessage(error)
        };
    }
}
function runRipgrep(command, args, cwd, maxResults) {
    return new Promise((resolve, reject) => {
        const child = (0, child_process_1.spawn)(command, args, {
            cwd,
            shell: false,
            windowsHide: true
        });
        const matches = [];
        let stdoutRemainder = "";
        let stderr = "";
        let truncated = false;
        child.stdout.setEncoding("utf8");
        child.stderr.setEncoding("utf8");
        child.stdout.on("data", (chunk) => {
            stdoutRemainder += chunk;
            const lines = stdoutRemainder.split(/\r?\n/);
            stdoutRemainder = lines.pop() || "";
            for (const line of lines) {
                const parsed = parseRgLine(line, cwd);
                if (parsed) {
                    matches.push(parsed);
                }
                if (matches.length >= maxResults) {
                    truncated = true;
                    child.kill();
                    break;
                }
            }
        });
        child.stderr.on("data", (chunk) => {
            stderr += chunk;
        });
        child.on("error", reject);
        child.on("close", (code) => {
            if (stdoutRemainder && matches.length < maxResults) {
                const parsed = parseRgLine(stdoutRemainder, cwd);
                if (parsed) {
                    matches.push(parsed);
                }
            }
            if (code && code !== 1 && !truncated) {
                reject(new Error(stderr.trim() || `ripgrep exited with code ${code}`));
                return;
            }
            resolve({
                matches,
                truncated
            });
        });
    });
}
function parseRgLine(line, cwd) {
    const match = line.match(/^(.*?):(\d+):(\d+):(.*)$/);
    if (!match) {
        return undefined;
    }
    const absolute = path.resolve(cwd, match[1]);
    const relative = (0, workspace_1.normalizeSlashes)(path.relative(cwd, absolute));
    return {
        file: relative,
        line: Number(match[2]),
        column: Number(match[3]),
        text: match[4]
    };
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
//# sourceMappingURL=searchWorkspace.js.map
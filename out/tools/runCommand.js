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
exports.runCommand = runCommand;
const child_process_1 = require("child_process");
const path = __importStar(require("path"));
const vscode = __importStar(require("vscode"));
const workspace_1 = require("./workspace");
const MAX_OUTPUT_CHARS = 80000;
async function runCommand(args, approvalGate) {
    try {
        const request = normalizeRequest(args);
        const parsed = normalizeCommand(request);
        const cwd = resolveCwd(request.cwd);
        const preview = formatCommand(parsed.command, parsed.args);
        const approved = await approvalGate.confirmCommand(preview, cwd);
        if (!approved) {
            return {
                ok: true,
                tool: "run_command",
                data: {
                    command: parsed.command,
                    args: parsed.args,
                    cwd,
                    exitCode: null,
                    stdout: "",
                    stderr: "Command cancelled by user.",
                    timedOut: false
                }
            };
        }
        const data = await spawnCommand(parsed.command, parsed.args, cwd, request.timeoutMs || 120000);
        return {
            ok: true,
            tool: "run_command",
            data
        };
    }
    catch (error) {
        return {
            ok: false,
            tool: "run_command",
            error: getErrorMessage(error)
        };
    }
}
function normalizeCommand(request) {
    if (request.commandLine) {
        return parseCommandLine(request.commandLine);
    }
    const command = String(request.command || "").trim();
    if (!command) {
        throw new Error("run_command requires a command.");
    }
    return {
        command,
        args: Array.isArray(request.args) ? request.args.map(String) : []
    };
}
function parseCommandLine(commandLine) {
    const text = String(commandLine || "").trim();
    if (!text) {
        throw new Error("Command line is empty.");
    }
    if (/[|<>;]/.test(text) || /&&|\|\||`|\$\(/.test(text)) {
        throw new Error("Shell operators are not supported. Provide one command and arguments only.");
    }
    const parts = [];
    let current = "";
    let quote;
    for (let index = 0; index < text.length; index += 1) {
        const char = text[index];
        if ((char === "\"" || char === "'") && !quote) {
            quote = char;
            continue;
        }
        if (char === quote) {
            quote = undefined;
            continue;
        }
        if (/\s/.test(char) && !quote) {
            if (current) {
                parts.push(current);
                current = "";
            }
            continue;
        }
        current += char;
    }
    if (quote) {
        throw new Error("Command line has an unterminated quote.");
    }
    if (current) {
        parts.push(current);
    }
    if (!parts.length) {
        throw new Error("Command line is empty.");
    }
    return {
        command: parts[0],
        args: parts.slice(1)
    };
}
function spawnCommand(command, args, cwd, timeoutMs) {
    return new Promise((resolve, reject) => {
        const child = (0, child_process_1.spawn)(command, args, {
            cwd,
            shell: false,
            windowsHide: true
        });
        let stdout = "";
        let stderr = "";
        let timedOut = false;
        const timeout = setTimeout(() => {
            timedOut = true;
            child.kill();
        }, timeoutMs);
        child.stdout.setEncoding("utf8");
        child.stderr.setEncoding("utf8");
        child.stdout.on("data", (chunk) => {
            stdout = trimOutput(stdout + chunk);
        });
        child.stderr.on("data", (chunk) => {
            stderr = trimOutput(stderr + chunk);
        });
        child.on("error", (error) => {
            clearTimeout(timeout);
            reject(error);
        });
        child.on("close", (exitCode) => {
            clearTimeout(timeout);
            resolve({
                command,
                args,
                cwd,
                exitCode,
                stdout,
                stderr,
                timedOut
            });
        });
    });
}
function resolveCwd(cwd) {
    const root = (0, workspace_1.getWorkspaceRootPath)();
    if (!cwd) {
        return root;
    }
    const absolute = path.isAbsolute(cwd) ? cwd : path.resolve(root, cwd);
    (0, workspace_1.assertInsideWorkspace)(vscode.Uri.file(absolute));
    return absolute;
}
function formatCommand(command, args) {
    return [command, ...args].map((part) => /\s/.test(part) ? JSON.stringify(part) : part).join(" ");
}
function trimOutput(value) {
    if (value.length <= MAX_OUTPUT_CHARS) {
        return value;
    }
    return value.slice(value.length - MAX_OUTPUT_CHARS);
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
//# sourceMappingURL=runCommand.js.map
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
exports.OdysseusAgent = void 0;
const vscode = __importStar(require("vscode"));
const TOOL_DEFINITIONS = [
    {
        type: "function",
        function: {
            name: "read_file",
            description: "Read the active file, or read a workspace file by @mention/path. Supports optional line ranges.",
            parameters: {
                type: "object",
                properties: {
                    path: { type: "string", description: "Workspace path, absolute workspace path, or @file:line-line mention." },
                    maxChars: { type: "number" }
                }
            }
        }
    },
    {
        type: "function",
        function: {
            name: "search_workspace",
            description: "Search all workspace files with ripgrep.",
            parameters: {
                type: "object",
                required: ["query"],
                properties: {
                    query: { type: "string" },
                    maxResults: { type: "number" },
                    useRegex: { type: "boolean" },
                    glob: { type: "string" }
                }
            }
        }
    },
    {
        type: "function",
        function: {
            name: "edit_file",
            description: "Apply targeted edits to a workspace file after an approval preview.",
            parameters: {
                type: "object",
                required: ["filePath"],
                properties: {
                    filePath: { type: "string" },
                    oldText: { type: "string" },
                    newText: { type: "string" },
                    content: { type: "string" },
                    replaceAll: { type: "boolean" },
                    edits: {
                        type: "array",
                        items: {
                            type: "object",
                            required: ["startLine", "startCharacter", "endLine", "endCharacter", "newText"],
                            properties: {
                                startLine: { type: "number" },
                                startCharacter: { type: "number" },
                                endLine: { type: "number" },
                                endCharacter: { type: "number" },
                                newText: { type: "string" }
                            }
                        }
                    }
                }
            }
        }
    },
    {
        type: "function",
        function: {
            name: "apply_diff",
            description: "Apply a unified diff patch after an approval preview.",
            parameters: {
                type: "object",
                required: ["diff"],
                properties: {
                    diff: { type: "string" }
                }
            }
        }
    },
    {
        type: "function",
        function: {
            name: "run_command",
            description: "Run a single terminal command in the workspace after an approval preview. Shell operators are rejected.",
            parameters: {
                type: "object",
                properties: {
                    commandLine: { type: "string" },
                    command: { type: "string" },
                    args: {
                        type: "array",
                        items: { type: "string" }
                    },
                    cwd: { type: "string" },
                    timeoutMs: { type: "number" }
                }
            }
        }
    },
    {
        type: "function",
        function: {
            name: "list_files",
            description: "Browse the workspace directory tree.",
            parameters: {
                type: "object",
                properties: {
                    directory: { type: "string" },
                    maxResults: { type: "number" }
                }
            }
        }
    }
];
class OdysseusAgent {
    tools;
    abortController;
    constructor(tools) {
        this.tools = tools;
    }
    async ask(request) {
        const config = vscode.workspace.getConfiguration("odysseusPanel");
        const endpoint = config.get("apiEndpoint", "").trim();
        const model = request.model || config.get("defaultModel", "odysseus-code");
        const messages = [
            {
                role: "system",
                content: buildSystemPrompt()
            },
            {
                role: "user",
                content: buildUserPrompt(request.prompt, request.activeContext)
            }
        ];
        if (!endpoint) {
            return this.localFallback(request.prompt);
        }
        const toolResults = [];
        try {
            this.abortController?.abort();
            this.abortController = new AbortController();
            for (let turn = 0; turn < 8; turn += 1) {
                const assistant = await this.callOdysseus(endpoint, model, messages);
                const text = assistant.content || "";
                const toolCalls = assistant.tool_calls || [];
                if (!toolCalls.length) {
                    return {
                        ok: true,
                        tool: "odysseus_agent",
                        data: {
                            text: text || "(empty response)",
                            toolResults
                        }
                    };
                }
                messages.push({
                    role: "assistant",
                    content: text,
                    tool_calls: toolCalls
                });
                for (const toolCall of toolCalls) {
                    const result = await this.runToolCall(toolCall);
                    toolResults.push(result);
                    messages.push({
                        role: "tool",
                        tool_call_id: toolCall.id,
                        content: JSON.stringify(result)
                    });
                }
            }
            return {
                ok: true,
                tool: "odysseus_agent",
                data: {
                    text: "Odysseus stopped after the maximum number of tool turns.",
                    toolResults
                }
            };
        }
        catch (error) {
            return {
                ok: false,
                tool: "odysseus_agent",
                error: getErrorMessage(error)
            };
        }
    }
    dispose() {
        this.abortController?.abort();
    }
    async callOdysseus(endpoint, model, messages) {
        const config = vscode.workspace.getConfiguration("odysseusPanel");
        const authToken = config.get("authToken", "");
        const headers = {
            "Content-Type": "application/json"
        };
        if (authToken) {
            headers.Authorization = `Bearer ${authToken}`;
        }
        const response = await fetch(endpoint, {
            method: "POST",
            headers,
            body: JSON.stringify({
                model,
                messages,
                tools: TOOL_DEFINITIONS,
                tool_choice: "auto",
                temperature: 0.2,
                stream: false
            }),
            signal: this.abortController?.signal
        });
        if (!response.ok) {
            const text = await response.text();
            throw new Error(text || `Odysseus API failed with HTTP ${response.status}`);
        }
        const raw = await response.json();
        return normalizeAssistantMessage(raw);
    }
    async runToolCall(toolCall) {
        const name = toolCall.function.name;
        const runner = this.tools[name];
        if (!runner) {
            return {
                ok: false,
                tool: name,
                error: `Unsupported tool: ${name}`
            };
        }
        let args = {};
        try {
            args = toolCall.function.arguments ? JSON.parse(toolCall.function.arguments) : {};
        }
        catch (error) {
            return {
                ok: false,
                tool: name,
                error: `Invalid tool arguments: ${getErrorMessage(error)}`
            };
        }
        return runner(args);
    }
    async localFallback(prompt) {
        const files = await this.tools.list_files({ maxResults: 80 });
        return {
            ok: true,
            tool: "odysseus_agent",
            data: {
                text: [
                    "Odysseus API endpoint is not configured.",
                    "",
                    "I can still use local tools from this panel: read_file, search_workspace, edit_file, apply_diff, run_command, and list_files.",
                    "",
                    `Your prompt: ${prompt}`
                ].join("\n"),
                toolResults: [files]
            }
        };
    }
}
exports.OdysseusAgent = OdysseusAgent;
function buildSystemPrompt() {
    return [
        "You are Odysseus, a local coding agent inside VS Code.",
        "Use the provided tools for all file and terminal work.",
        "Never claim that an edit or command has run unless the tool result says it did.",
        "All paths must stay inside the workspace.",
        "Destructive actions are approval-gated by VS Code and may be cancelled by the user.",
        "When editing, prefer targeted edits or unified diffs over full-file replacement unless full replacement is clearly safer."
    ].join("\n");
}
function buildUserPrompt(prompt, context) {
    if (!context) {
        return prompt;
    }
    return [
        prompt,
        "",
        "--- ACTIVE EDITOR CONTEXT ---",
        `path: ${context.relativePath}`,
        `language: ${context.languageId}`,
        `cursor: line ${context.cursor.line}, character ${context.cursor.character}`,
        `selection: line ${context.selection.start.line}:${context.selection.start.character} to ${context.selection.end.line}:${context.selection.end.character}`,
        context.selection.text ? `selected_text:\n${context.selection.text}` : "selected_text: <none>",
        context.truncated ? "file_content_truncated: true" : "file_content_truncated: false",
        "file_content:",
        "```",
        context.text,
        "```",
        "--- END ACTIVE EDITOR CONTEXT ---"
    ].join("\n");
}
function normalizeAssistantMessage(raw) {
    const value = raw;
    const choice = value.choices?.[0];
    const message = choice?.message || choice?.delta || value.message || value;
    return {
        role: "assistant",
        content: String(message.content || choice?.text || ""),
        tool_calls: Array.isArray(message.tool_calls) ? message.tool_calls : []
    };
}
function getErrorMessage(error) {
    if (error instanceof Error) {
        return error.message;
    }
    return String(error || "Unknown error");
}
//# sourceMappingURL=OdysseusAgent.js.map
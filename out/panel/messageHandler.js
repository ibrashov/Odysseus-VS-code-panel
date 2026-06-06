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
exports.MessageHandler = void 0;
const vscode = __importStar(require("vscode"));
const OdysseusAgent_1 = require("../agent/OdysseusAgent");
const approvalGate_1 = require("../agent/approvalGate");
const applyDiff_1 = require("../tools/applyDiff");
const editFile_1 = require("../tools/editFile");
const listFiles_1 = require("../tools/listFiles");
const readFile_1 = require("../tools/readFile");
const runCommand_1 = require("../tools/runCommand");
const searchWorkspace_1 = require("../tools/searchWorkspace");
class MessageHandler {
    context;
    webview;
    approvalGate;
    agent;
    constructor(context, webview) {
        this.context = context;
        this.webview = webview;
        this.approvalGate = new approvalGate_1.ApprovalGate(context);
        this.agent = new OdysseusAgent_1.OdysseusAgent({
            read_file: (args) => (0, readFile_1.readFile)(args),
            search_workspace: (args) => (0, searchWorkspace_1.searchWorkspace)(args),
            edit_file: (args) => (0, editFile_1.editFile)(args, this.approvalGate),
            apply_diff: (args) => (0, applyDiff_1.applyDiff)(args, this.approvalGate),
            run_command: (args) => (0, runCommand_1.runCommand)(args, this.approvalGate),
            list_files: (args) => (0, listFiles_1.listFiles)(args)
        });
    }
    async handle(message) {
        try {
            switch (message.type) {
                case "ready":
                    await this.postBootstrap();
                    return;
                case "sendPrompt":
                    await this.handlePrompt(message);
                    return;
                case "setApproval":
                    await this.handleApproval(message);
                    return;
                case "setModel":
                    await this.context.workspaceState.update("odysseusPanel.model", String(message.model || ""));
                    return;
                case "listFiles":
                    await this.postToolResult("listFiles", await (0, listFiles_1.listFiles)(message));
                    return;
                case "readFile":
                    await this.postToolResult("readFile", await (0, readFile_1.readFile)(message));
                    return;
                case "searchWorkspace":
                    await this.postToolResult("searchWorkspace", await (0, searchWorkspace_1.searchWorkspace)(message));
                    return;
                case "editFile":
                    await this.postToolResult("editFile", await (0, editFile_1.editFile)(message, this.approvalGate));
                    return;
                case "applyDiff":
                    await this.postToolResult("applyDiff", await (0, applyDiff_1.applyDiff)(message, this.approvalGate));
                    return;
                case "runCommand":
                    await this.postToolResult("runCommand", await (0, runCommand_1.runCommand)(message, this.approvalGate));
                    return;
                case "highlightMention":
                    await (0, readFile_1.highlightMention)(String(message.mention || ""));
                    return;
                default:
                    this.post({ type: "error", text: `Unknown Odysseus message: ${message.type}` });
            }
        }
        catch (error) {
            this.post({ type: "error", text: getErrorMessage(error) });
        }
    }
    async postActiveContext() {
        this.post({
            type: "activeContext",
            context: (0, readFile_1.getActiveEditorContext)()
        });
    }
    dispose() {
        this.agent.dispose();
    }
    async postBootstrap() {
        const config = vscode.workspace.getConfiguration("odysseusPanel");
        const configuredModels = config.get("models", ["odysseus-code", "odysseus-agent", "odysseus-fast"]);
        const savedModel = this.context.workspaceState.get("odysseusPanel.model");
        const defaultModel = savedModel || config.get("defaultModel", "odysseus-code");
        this.post({
            type: "bootstrap",
            approvalRequired: this.approvalGate.isApprovalRequired,
            model: defaultModel,
            models: configuredModels.includes(defaultModel) ? configuredModels : [defaultModel, ...configuredModels],
            context: (0, readFile_1.getActiveEditorContext)()
        });
        const files = await (0, listFiles_1.listFiles)({ maxResults: 1000 });
        this.post({ type: "workspaceFiles", files: files.data?.files || [] });
    }
    async handlePrompt(message) {
        const prompt = String(message.prompt || "").trim();
        if (!prompt) {
            return;
        }
        this.post({ type: "status", text: "Odysseus is thinking..." });
        await this.highlightMentions(prompt);
        const response = await this.agent.ask({
            prompt,
            model: String(message.model || ""),
            activeContext: (0, readFile_1.getActiveEditorContext)()
        });
        if (!response.ok) {
            this.post({ type: "error", text: response.error || "Odysseus failed to answer." });
            return;
        }
        this.post({
            type: "assistantMessage",
            text: response.data?.text || "",
            toolResults: response.data?.toolResults || []
        });
    }
    async handleApproval(message) {
        const value = Boolean(message.value);
        await this.approvalGate.setApprovalRequired(value);
        this.post({
            type: "approvalState",
            value: this.approvalGate.isApprovalRequired
        });
    }
    async highlightMentions(prompt) {
        const mentionMatches = prompt.match(/@([^\s"'`<>|]+)/g) || [];
        for (const mention of mentionMatches.slice(0, 5)) {
            await (0, readFile_1.highlightMention)(mention);
        }
    }
    async postToolResult(source, result) {
        this.post({
            type: "toolResult",
            source,
            result
        });
    }
    post(message) {
        this.webview.postMessage(message);
    }
}
exports.MessageHandler = MessageHandler;
function getErrorMessage(error) {
    if (error instanceof Error) {
        return error.message;
    }
    return String(error || "Unknown error");
}
//# sourceMappingURL=messageHandler.js.map
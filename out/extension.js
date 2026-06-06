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
exports.activate = activate;
exports.deactivate = deactivate;
const vscode = __importStar(require("vscode"));
const approvalGate_1 = require("./agent/approvalGate");
const OdysseusPanel_1 = require("./panel/OdysseusPanel");
const editFile_1 = require("./tools/editFile");
const runCommand_1 = require("./tools/runCommand");
const readFile_1 = require("./tools/readFile");
let panelProvider;
function activate(context) {
    panelProvider = new OdysseusPanel_1.OdysseusPanel(context);
    context.subscriptions.push(vscode.window.registerWebviewViewProvider(OdysseusPanel_1.OdysseusPanel.viewType, panelProvider, {
        webviewOptions: {
            retainContextWhenHidden: true
        }
    }));
    context.subscriptions.push(vscode.commands.registerCommand("odysseus.openPanel", async () => {
        await vscode.commands.executeCommand("workbench.view.extension.odysseusPanel");
        panelProvider?.focusInput();
    }));
    context.subscriptions.push(vscode.commands.registerCommand("odysseus.applyEdit", async (payload) => {
        const gate = new approvalGate_1.ApprovalGate(context);
        if (payload && typeof payload === "object") {
            const result = await (0, editFile_1.editFile)(payload, gate);
            showToolResult(result);
            return;
        }
        const active = (0, readFile_1.getActiveEditorContext)();
        if (!active) {
            vscode.window.showInformationMessage("Open a workspace file before applying an Odysseus edit.");
            return;
        }
        const replacement = await vscode.window.showInputBox({
            title: "Odysseus edit",
            prompt: "Replacement text for the current selection",
            ignoreFocusOut: true
        });
        if (replacement === undefined) {
            return;
        }
        const result = await (0, editFile_1.editFile)({
            filePath: active.filePath,
            edits: [{
                    startLine: active.selection.start.line,
                    startCharacter: active.selection.start.character,
                    endLine: active.selection.end.line,
                    endCharacter: active.selection.end.character,
                    newText: replacement
                }],
            description: "Command palette edit"
        }, gate);
        showToolResult(result);
    }));
    context.subscriptions.push(vscode.commands.registerCommand("odysseus.runWithApproval", async (payload) => {
        const gate = new approvalGate_1.ApprovalGate(context);
        const request = payload && typeof payload === "object"
            ? payload
            : {
                commandLine: await vscode.window.showInputBox({
                    title: "Odysseus command",
                    prompt: "Command to run in the workspace",
                    ignoreFocusOut: true
                })
            };
        if (!request || typeof request.commandLine !== "string") {
            return;
        }
        const result = await (0, runCommand_1.runCommand)(request, gate);
        showToolResult(result);
    }));
}
function deactivate() {
    panelProvider?.dispose();
    panelProvider = undefined;
}
function showToolResult(result) {
    if (!result.ok) {
        vscode.window.showErrorMessage(result.error || "Odysseus action failed.");
        return;
    }
    const output = vscode.window.createOutputChannel("Odysseus Panel");
    output.appendLine(JSON.stringify(result.data ?? {}, null, 2));
    output.show(true);
}
//# sourceMappingURL=extension.js.map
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
exports.ApprovalGate = void 0;
const vscode = __importStar(require("vscode"));
const APPROVAL_KEY = "odysseusPanel.approvalRequired";
const MAX_PREVIEW_CHARS = 7200;
class ApprovalGate {
    context;
    approvalRequired;
    constructor(context) {
        this.context = context;
        const configDefault = vscode.workspace
            .getConfiguration("odysseusPanel")
            .get("requireApproval", true);
        this.approvalRequired = this.context.workspaceState.get(APPROVAL_KEY, configDefault);
    }
    get isApprovalRequired() {
        return this.approvalRequired;
    }
    async setApprovalRequired(value) {
        this.approvalRequired = value;
        await this.context.workspaceState.update(APPROVAL_KEY, value);
    }
    async confirmEdit(title, diffPreview) {
        const detail = this.formatDetail(diffPreview, this.approvalRequired
            ? "Review the proposed file change before applying it."
            : "Approval toggle is off, but destructive file edits still require a final preview.");
        const choice = await vscode.window.showWarningMessage(title, { modal: true, detail }, "Apply", "Cancel");
        return choice === "Apply";
    }
    async confirmCommand(commandLine, cwd) {
        const detail = this.formatDetail(`cwd: ${cwd}\n\n${commandLine}`, this.approvalRequired
            ? "Review the command before running it in the workspace."
            : "Approval toggle is off, but terminal commands still require a final preview.");
        const choice = await vscode.window.showWarningMessage("Run Odysseus command?", { modal: true, detail }, "Run", "Cancel");
        return choice === "Run";
    }
    formatDetail(preview, lead) {
        const text = preview.length > MAX_PREVIEW_CHARS
            ? `${preview.slice(0, MAX_PREVIEW_CHARS)}\n\n... preview truncated ...`
            : preview;
        return `${lead}\n\n${text}`;
    }
}
exports.ApprovalGate = ApprovalGate;
//# sourceMappingURL=approvalGate.js.map
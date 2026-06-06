import * as vscode from "vscode";
import { OdysseusAgent } from "../agent/OdysseusAgent";
import { ApprovalGate } from "../agent/approvalGate";
import { applyDiff } from "../tools/applyDiff";
import { editFile } from "../tools/editFile";
import { listFiles } from "../tools/listFiles";
import { getActiveEditorContext, highlightMention, readFile } from "../tools/readFile";
import { runCommand } from "../tools/runCommand";
import { searchWorkspace } from "../tools/searchWorkspace";
import { WebviewMessage } from "../types";

export class MessageHandler {
  private readonly approvalGate: ApprovalGate;
  private readonly agent: OdysseusAgent;

  constructor(
    private readonly context: vscode.ExtensionContext,
    private readonly webview: vscode.Webview
  ) {
    this.approvalGate = new ApprovalGate(context);
    this.agent = new OdysseusAgent({
      read_file: (args) => readFile(args),
      search_workspace: (args) => searchWorkspace(args),
      edit_file: (args) => editFile(args, this.approvalGate),
      apply_diff: (args) => applyDiff(args, this.approvalGate),
      run_command: (args) => runCommand(args, this.approvalGate),
      list_files: (args) => listFiles(args)
    });
  }

  async handle(message: WebviewMessage): Promise<void> {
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
          await this.postToolResult("listFiles", await listFiles(message));
          return;
        case "readFile":
          await this.postToolResult("readFile", await readFile(message));
          return;
        case "searchWorkspace":
          await this.postToolResult("searchWorkspace", await searchWorkspace(message));
          return;
        case "editFile":
          await this.postToolResult("editFile", await editFile(message, this.approvalGate));
          return;
        case "applyDiff":
          await this.postToolResult("applyDiff", await applyDiff(message, this.approvalGate));
          return;
        case "runCommand":
          await this.postToolResult("runCommand", await runCommand(message, this.approvalGate));
          return;
        case "highlightMention":
          await highlightMention(String(message.mention || ""));
          return;
        default:
          this.post({ type: "error", text: `Unknown Odysseus message: ${message.type}` });
      }
    } catch (error) {
      this.post({ type: "error", text: getErrorMessage(error) });
    }
  }

  async postActiveContext(): Promise<void> {
    this.post({
      type: "activeContext",
      context: getActiveEditorContext()
    });
  }

  dispose(): void {
    this.agent.dispose();
  }

  private async postBootstrap(): Promise<void> {
    const config = vscode.workspace.getConfiguration("odysseusPanel");
    const configuredModels = config.get<string[]>("models", ["odysseus-code", "odysseus-agent", "odysseus-fast"]);
    const savedModel = this.context.workspaceState.get<string>("odysseusPanel.model");
    const defaultModel = savedModel || config.get<string>("defaultModel", "odysseus-code");

    this.post({
      type: "bootstrap",
      approvalRequired: this.approvalGate.isApprovalRequired,
      model: defaultModel,
      models: configuredModels.includes(defaultModel) ? configuredModels : [defaultModel, ...configuredModels],
      context: getActiveEditorContext()
    });

    const files = await listFiles({ maxResults: 1000 });
    this.post({ type: "workspaceFiles", files: files.data?.files || [] });
  }

  private async handlePrompt(message: WebviewMessage): Promise<void> {
    const prompt = String(message.prompt || "").trim();
    if (!prompt) {
      return;
    }

    this.post({ type: "status", text: "Odysseus is thinking..." });
    await this.highlightMentions(prompt);

    const response = await this.agent.ask({
      prompt,
      model: String(message.model || ""),
      activeContext: getActiveEditorContext()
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

  private async handleApproval(message: WebviewMessage): Promise<void> {
    const value = Boolean(message.value);
    await this.approvalGate.setApprovalRequired(value);
    this.post({
      type: "approvalState",
      value: this.approvalGate.isApprovalRequired
    });
  }

  private async highlightMentions(prompt: string): Promise<void> {
    const mentionMatches = prompt.match(/@([^\s"'`<>|]+)/g) || [];
    for (const mention of mentionMatches.slice(0, 5)) {
      await highlightMention(mention);
    }
  }

  private async postToolResult(source: string, result: unknown): Promise<void> {
    this.post({
      type: "toolResult",
      source,
      result
    });
  }

  private post(message: Record<string, unknown>): void {
    this.webview.postMessage(message);
  }
}

function getErrorMessage(error: unknown): string {
  if (error instanceof Error) {
    return error.message;
  }
  return String(error || "Unknown error");
}


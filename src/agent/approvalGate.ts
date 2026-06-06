import * as vscode from "vscode";

const APPROVAL_KEY = "odysseusPanel.approvalRequired";
const MAX_PREVIEW_CHARS = 7200;

export class ApprovalGate {
  private approvalRequired: boolean;

  constructor(private readonly context: vscode.ExtensionContext) {
    const configDefault = vscode.workspace
      .getConfiguration("odysseusPanel")
      .get<boolean>("requireApproval", true);
    this.approvalRequired = this.context.workspaceState.get<boolean>(APPROVAL_KEY, configDefault);
  }

  get isApprovalRequired(): boolean {
    return this.approvalRequired;
  }

  async setApprovalRequired(value: boolean): Promise<void> {
    this.approvalRequired = value;
    await this.context.workspaceState.update(APPROVAL_KEY, value);
  }

  async confirmEdit(title: string, diffPreview: string): Promise<boolean> {
    const detail = this.formatDetail(
      diffPreview,
      this.approvalRequired
        ? "Review the proposed file change before applying it."
        : "Approval toggle is off, but destructive file edits still require a final preview."
    );

    const choice = await vscode.window.showWarningMessage(
      title,
      { modal: true, detail },
      "Apply",
      "Cancel"
    );
    return choice === "Apply";
  }

  async confirmCommand(commandLine: string, cwd: string): Promise<boolean> {
    const detail = this.formatDetail(
      `cwd: ${cwd}\n\n${commandLine}`,
      this.approvalRequired
        ? "Review the command before running it in the workspace."
        : "Approval toggle is off, but terminal commands still require a final preview."
    );

    const choice = await vscode.window.showWarningMessage(
      "Run Odysseus command?",
      { modal: true, detail },
      "Run",
      "Cancel"
    );
    return choice === "Run";
  }

  private formatDetail(preview: string, lead: string): string {
    const text = preview.length > MAX_PREVIEW_CHARS
      ? `${preview.slice(0, MAX_PREVIEW_CHARS)}\n\n... preview truncated ...`
      : preview;
    return `${lead}\n\n${text}`;
  }
}


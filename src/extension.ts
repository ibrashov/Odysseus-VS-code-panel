import * as vscode from "vscode";
import { ApprovalGate } from "./agent/approvalGate";
import { OdysseusPanel } from "./panel/OdysseusPanel";
import { editFile } from "./tools/editFile";
import { runCommand } from "./tools/runCommand";
import { getActiveEditorContext } from "./tools/readFile";

let panelProvider: OdysseusPanel | undefined;

export function activate(context: vscode.ExtensionContext): void {
  panelProvider = new OdysseusPanel(context);

  context.subscriptions.push(
    vscode.window.registerWebviewViewProvider(OdysseusPanel.viewType, panelProvider, {
      webviewOptions: {
        retainContextWhenHidden: true
      }
    })
  );

  context.subscriptions.push(
    vscode.commands.registerCommand("odysseus.openPanel", async () => {
      await vscode.commands.executeCommand("workbench.view.extension.odysseusPanel");
      panelProvider?.focusInput();
    })
  );

  context.subscriptions.push(
    vscode.commands.registerCommand("odysseus.applyEdit", async (payload?: unknown) => {
      const gate = new ApprovalGate(context);
      if (payload && typeof payload === "object") {
        const result = await editFile(payload as never, gate);
        showToolResult(result);
        return;
      }

      const active = getActiveEditorContext();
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

      const result = await editFile({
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
    })
  );

  context.subscriptions.push(
    vscode.commands.registerCommand("odysseus.runWithApproval", async (payload?: unknown) => {
      const gate = new ApprovalGate(context);
      const request = payload && typeof payload === "object"
        ? payload
        : {
          commandLine: await vscode.window.showInputBox({
            title: "Odysseus command",
            prompt: "Command to run in the workspace",
            ignoreFocusOut: true
          })
        };

      if (!request || typeof (request as { commandLine?: unknown }).commandLine !== "string") {
        return;
      }

      const result = await runCommand(request as never, gate);
      showToolResult(result);
    })
  );
}

export function deactivate(): void {
  panelProvider?.dispose();
  panelProvider = undefined;
}

function showToolResult(result: { ok: boolean; error?: string; data?: unknown }): void {
  if (!result.ok) {
    vscode.window.showErrorMessage(result.error || "Odysseus action failed.");
    return;
  }

  const output = vscode.window.createOutputChannel("Odysseus Panel");
  output.appendLine(JSON.stringify(result.data ?? {}, null, 2));
  output.show(true);
}


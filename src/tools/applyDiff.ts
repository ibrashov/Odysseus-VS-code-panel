import * as path from "path";
import * as vscode from "vscode";
import { ApprovalGate } from "../agent/approvalGate";
import { ToolResult } from "../types";
import { joinLines, splitLines } from "./diff";
import {
  assertInsideWorkspace,
  getRelativePath,
  getWorkspaceRoot,
  normalizeSlashes,
  readTextFile,
  writeTextFile
} from "./workspace";

export interface ApplyDiffRequest {
  diff?: string;
  patch?: string;
}

export interface ApplyDiffData {
  applied: boolean;
  cancelled?: boolean;
  files: string[];
}

interface Hunk {
  oldStart: number;
  oldCount: number;
  newStart: number;
  newCount: number;
  lines: string[];
}

interface FilePatch {
  oldPath: string;
  newPath: string;
  hunks: Hunk[];
}

export async function applyDiff(args: ApplyDiffRequest | unknown, approvalGate: ApprovalGate): Promise<ToolResult<ApplyDiffData>> {
  try {
    const request = normalizeRequest(args);
    const patchText = String(request.diff || request.patch || "").trim();
    if (!patchText) {
      throw new Error("apply_diff requires a unified diff patch.");
    }

    const patches = parseUnifiedDiff(patchText);
    if (!patches.length) {
      throw new Error("No file patches were found in the unified diff.");
    }

    const previews = patches.map((patch) => patch.newPath === "/dev/null" ? patch.oldPath : patch.newPath);
    const approved = await approvalGate.confirmEdit(
      `Apply Odysseus diff to ${previews.length} file(s)?`,
      patchText
    );
    if (!approved) {
      return {
        ok: true,
        tool: "apply_diff",
        data: {
          applied: false,
          cancelled: true,
          files: previews
        }
      };
    }

    for (const filePatch of patches) {
      await applyFilePatch(filePatch);
    }

    return {
      ok: true,
      tool: "apply_diff",
      data: {
        applied: true,
        files: previews
      }
    };
  } catch (error) {
    return {
      ok: false,
      tool: "apply_diff",
      error: getErrorMessage(error)
    };
  }
}

function parseUnifiedDiff(text: string): FilePatch[] {
  const lines = text.replace(/\r\n/g, "\n").split("\n");
  const patches: FilePatch[] = [];
  let current: FilePatch | undefined;
  let currentHunk: Hunk | undefined;

  const finish = () => {
    if (current && current.hunks.length > 0) {
      patches.push(current);
    }
    current = undefined;
    currentHunk = undefined;
  };

  for (const line of lines) {
    if (line.startsWith("diff --git ")) {
      finish();
      const match = line.match(/^diff --git\s+a\/(.+?)\s+b\/(.+)$/);
      current = {
        oldPath: match ? cleanDiffPath(`a/${match[1]}`) : "",
        newPath: match ? cleanDiffPath(`b/${match[2]}`) : "",
        hunks: []
      };
      continue;
    }

    if (line.startsWith("--- ")) {
      current = current || { oldPath: "", newPath: "", hunks: [] };
      current.oldPath = cleanDiffPath(line.slice(4));
      continue;
    }

    if (line.startsWith("+++ ")) {
      current = current || { oldPath: "", newPath: "", hunks: [] };
      current.newPath = cleanDiffPath(line.slice(4));
      continue;
    }

    if (line.startsWith("@@ ")) {
      current = current || { oldPath: "", newPath: "", hunks: [] };
      const match = line.match(/^@@\s+-(\d+)(?:,(\d+))?\s+\+(\d+)(?:,(\d+))?\s+@@/);
      if (!match) {
        throw new Error(`Invalid hunk header: ${line}`);
      }
      currentHunk = {
        oldStart: Number(match[1]),
        oldCount: Number(match[2] || "1"),
        newStart: Number(match[3]),
        newCount: Number(match[4] || "1"),
        lines: []
      };
      current.hunks.push(currentHunk);
      continue;
    }

    if (currentHunk && (/^[ +\\-]/.test(line) || line === "")) {
      currentHunk.lines.push(line);
    }
  }

  finish();
  return patches.filter((patch) => patch.oldPath || patch.newPath);
}

async function applyFilePatch(filePatch: FilePatch): Promise<void> {
  const targetPath = filePatch.newPath === "/dev/null" ? filePatch.oldPath : filePatch.newPath;
  const uri = resolvePatchUri(targetPath);

  if (filePatch.newPath === "/dev/null") {
    assertInsideWorkspace(uri);
    await vscode.workspace.fs.delete(uri, { recursive: false, useTrash: false });
    return;
  }

  let original = "";
  try {
    original = filePatch.oldPath === "/dev/null" ? "" : await readTextFile(uri);
  } catch (error) {
    if (filePatch.oldPath !== "/dev/null") {
      throw error;
    }
  }

  const updated = applyHunks(original, filePatch.hunks);
  await vscode.workspace.fs.createDirectory(vscode.Uri.file(path.dirname(uri.fsPath)));
  await writeTextFile(uri, updated);

  const document = await vscode.workspace.openTextDocument(uri);
  await vscode.window.showTextDocument(document, { preview: false, preserveFocus: true });
}

function applyHunks(original: string, hunks: Hunk[]): string {
  const originalLines = splitLines(original);
  const finalNewline = original.endsWith("\n") || original.length === 0;
  const output: string[] = [];
  let oldIndex = 0;

  for (const hunk of hunks) {
    const hunkStart = Math.max(0, hunk.oldStart - 1);
    while (oldIndex < hunkStart) {
      output.push(originalLines[oldIndex] || "");
      oldIndex += 1;
    }

    for (const patchLine of hunk.lines) {
      if (patchLine.startsWith("\\")) {
        continue;
      }
      const kind = patchLine[0] || " ";
      const content = patchLine.slice(1);
      if (kind === " ") {
        assertPatchLine(originalLines[oldIndex], content);
        output.push(content);
        oldIndex += 1;
      } else if (kind === "-") {
        assertPatchLine(originalLines[oldIndex], content);
        oldIndex += 1;
      } else if (kind === "+") {
        output.push(content);
      }
    }
  }

  while (oldIndex < originalLines.length) {
    output.push(originalLines[oldIndex] || "");
    oldIndex += 1;
  }

  return joinLines(output, finalNewline);
}

function assertPatchLine(actual: string | undefined, expected: string): void {
  if ((actual || "") !== expected) {
    throw new Error(`Patch does not apply cleanly. Expected "${expected}" but found "${actual || ""}".`);
  }
}

function resolvePatchUri(filePath: string): vscode.Uri {
  if (!filePath || filePath === "/dev/null") {
    throw new Error("Patch file path is empty.");
  }
  if (path.isAbsolute(filePath)) {
    return assertInsideWorkspace(vscode.Uri.file(filePath));
  }

  const clean = normalizeSlashes(filePath).replace(/^\/+/, "");
  const uri = vscode.Uri.joinPath(getWorkspaceRoot(), ...clean.split("/").filter(Boolean));
  return assertInsideWorkspace(uri);
}

function cleanDiffPath(value: string): string {
  const clean = value.trim().replace(/^"|"$/g, "");
  if (clean === "/dev/null") {
    return clean;
  }
  return normalizeSlashes(clean).replace(/^[ab]\//, "");
}

function normalizeRequest(args: ApplyDiffRequest | unknown): ApplyDiffRequest {
  return args && typeof args === "object" ? args as ApplyDiffRequest : {};
}

function getErrorMessage(error: unknown): string {
  if (error instanceof Error) {
    return error.message;
  }
  return String(error || "Unknown error");
}


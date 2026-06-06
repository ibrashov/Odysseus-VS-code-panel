import * as vscode from "vscode";
import { ApprovalGate } from "../agent/approvalGate";
import { ToolResult } from "../types";
import { createUnifiedDiff } from "./diff";
import { getRelativePath, readTextFile, resolveWorkspaceUri, writeTextFile } from "./workspace";
import { highlightLines } from "./readFile";

export interface RangeEditRequest {
  startLine: number;
  startCharacter: number;
  endLine: number;
  endCharacter: number;
  newText: string;
}

export interface EditFileRequest {
  path?: string;
  filePath?: string;
  mention?: string;
  content?: string;
  oldText?: string;
  newText?: string;
  replaceAll?: boolean;
  edits?: RangeEditRequest[];
  description?: string;
}

export interface EditFileData {
  path: string;
  relativePath: string;
  applied: boolean;
  cancelled?: boolean;
  diff: string;
}

export async function editFile(args: EditFileRequest | unknown, approvalGate: ApprovalGate): Promise<ToolResult<EditFileData>> {
  try {
    const request = normalizeRequest(args);
    const reference = request.filePath || request.path || request.mention;
    if (!reference) {
      throw new Error("edit_file requires a workspace file path.");
    }

    const { uri } = await resolveWorkspaceUri(reference);
    const relativePath = getRelativePath(uri);
    const original = await readTextFile(uri);
    const updated = applyEditRequest(original, request);

    if (updated === original) {
      return {
        ok: true,
        tool: "edit_file",
        data: {
          path: uri.fsPath,
          relativePath,
          applied: false,
          diff: ""
        }
      };
    }

    const diff = createUnifiedDiff(relativePath, original, updated);
    const approved = await approvalGate.confirmEdit(
      `Apply Odysseus edit to ${relativePath}?`,
      diff
    );
    if (!approved) {
      return {
        ok: true,
        tool: "edit_file",
        data: {
          path: uri.fsPath,
          relativePath,
          applied: false,
          cancelled: true,
          diff
        }
      };
    }

    await writeTextFile(uri, updated);
    await openChangedDocument(uri);
    await highlightChangedRange(uri, request);

    return {
      ok: true,
      tool: "edit_file",
      data: {
        path: uri.fsPath,
        relativePath,
        applied: true,
        diff
      }
    };
  } catch (error) {
    return {
      ok: false,
      tool: "edit_file",
      error: getErrorMessage(error)
    };
  }
}

function applyEditRequest(original: string, request: EditFileRequest): string {
  if (typeof request.content === "string") {
    return request.content;
  }

  if (Array.isArray(request.edits) && request.edits.length > 0) {
    return applyRangeEdits(original, request.edits);
  }

  if (typeof request.oldText === "string" && typeof request.newText === "string") {
    if (!original.includes(request.oldText)) {
      throw new Error("The requested oldText was not found in the file.");
    }
    return request.replaceAll
      ? original.split(request.oldText).join(request.newText)
      : original.replace(request.oldText, request.newText);
  }

  if (typeof request.newText === "string") {
    return request.newText;
  }

  throw new Error("edit_file requires content, range edits, or oldText/newText.");
}

function applyRangeEdits(original: string, edits: RangeEditRequest[]): string {
  const positioned = edits.map((edit) => ({
    edit,
    start: positionToOffset(original, edit.startLine, edit.startCharacter),
    end: positionToOffset(original, edit.endLine, edit.endCharacter)
  })).sort((a, b) => b.start - a.start);

  let updated = original;
  for (const item of positioned) {
    if (item.start > item.end) {
      throw new Error("Invalid edit range: start is after end.");
    }
    updated = `${updated.slice(0, item.start)}${item.edit.newText}${updated.slice(item.end)}`;
  }
  return updated;
}

function positionToOffset(text: string, line: number, character: number): number {
  const safeLine = Math.max(1, Math.floor(line || 1));
  const safeCharacter = Math.max(1, Math.floor(character || 1));
  let currentLine = 1;
  let lineStart = 0;

  for (let index = 0; index < text.length && currentLine < safeLine; index += 1) {
    if (text[index] === "\n") {
      currentLine += 1;
      lineStart = index + 1;
    }
  }

  return Math.min(text.length, lineStart + safeCharacter - 1);
}

async function openChangedDocument(uri: vscode.Uri): Promise<void> {
  const document = await vscode.workspace.openTextDocument(uri);
  await vscode.window.showTextDocument(document, { preview: false, preserveFocus: true });
}

async function highlightChangedRange(uri: vscode.Uri, request: EditFileRequest): Promise<void> {
  const firstEdit = request.edits?.[0];
  if (firstEdit) {
    await highlightLines(uri, firstEdit.startLine, Math.max(firstEdit.startLine, firstEdit.endLine));
  }
}

function normalizeRequest(args: EditFileRequest | unknown): EditFileRequest {
  return args && typeof args === "object" ? args as EditFileRequest : {};
}

function getErrorMessage(error: unknown): string {
  if (error instanceof Error) {
    return error.message;
  }
  return String(error || "Unknown error");
}


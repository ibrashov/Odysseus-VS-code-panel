import * as vscode from "vscode";
import { ActiveEditorContext, ToolResult } from "../types";
import {
  assertInsideWorkspace,
  getRelativePath,
  parseFileReference,
  readTextFile,
  resolveWorkspaceUri,
  truncateText
} from "./workspace";

const MAX_FILE_CONTEXT_CHARS = 160000;
const MAX_TOOL_READ_CHARS = 220000;

let activeDecoration: vscode.TextEditorDecorationType | undefined;

export interface ReadFileRequest {
  path?: string;
  filePath?: string;
  mention?: string;
  maxChars?: number;
  startLine?: number;
  endLine?: number;
}

export interface ReadFileData {
  path: string;
  relativePath: string;
  languageId?: string;
  content: string;
  startLine?: number;
  endLine?: number;
  cursor?: {
    line: number;
    character: number;
  };
  truncated: boolean;
}

export async function readFile(args?: ReadFileRequest | unknown): Promise<ToolResult<ReadFileData>> {
  try {
    const request = normalizeReadRequest(args);
    const maxChars = Number.isFinite(request.maxChars) ? Number(request.maxChars) : MAX_TOOL_READ_CHARS;
    const reference = request.path || request.filePath || request.mention;

    if (!reference) {
      const active = getActiveEditorContext(maxChars);
      if (!active) {
        throw new Error("No active workspace editor is available to read.");
      }
      return {
        ok: true,
        tool: "read_file",
        data: {
          path: active.filePath,
          relativePath: active.relativePath,
          languageId: active.languageId,
          content: active.text,
          cursor: active.cursor,
          truncated: active.truncated
        }
      };
    }

    const { uri, parsed } = await resolveWorkspaceUri(reference);
    const raw = await readTextFile(uri);
    const startLine = request.startLine || parsed.startLine;
    const endLine = request.endLine || parsed.endLine;
    const sliced = sliceLines(raw, startLine, endLine);
    const truncated = truncateText(sliced.content, maxChars);

    if (startLine) {
      await highlightLines(uri, startLine, endLine || startLine);
    }

    return {
      ok: true,
      tool: "read_file",
      data: {
        path: uri.fsPath,
        relativePath: getRelativePath(uri),
        content: truncated.text,
        startLine: sliced.startLine,
        endLine: sliced.endLine,
        truncated: truncated.truncated
      }
    };
  } catch (error) {
    return {
      ok: false,
      tool: "read_file",
      error: getErrorMessage(error)
    };
  }
}

export function getActiveEditorContext(maxChars = MAX_FILE_CONTEXT_CHARS): ActiveEditorContext | undefined {
  const editor = vscode.window.activeTextEditor;
  if (!editor || editor.document.uri.scheme !== "file") {
    return undefined;
  }

  try {
    assertInsideWorkspace(editor.document.uri);
  } catch {
    return undefined;
  }

  const rawText = editor.document.getText();
  const truncated = truncateText(rawText, maxChars);
  const selectionText = editor.document.getText(editor.selection);

  return {
    filePath: editor.document.uri.fsPath,
    relativePath: getRelativePath(editor.document.uri),
    languageId: editor.document.languageId,
    text: truncated.text,
    cursor: {
      line: editor.selection.active.line + 1,
      character: editor.selection.active.character + 1
    },
    selection: {
      start: {
        line: editor.selection.start.line + 1,
        character: editor.selection.start.character + 1
      },
      end: {
        line: editor.selection.end.line + 1,
        character: editor.selection.end.character + 1
      },
      text: selectionText.length > 60000 ? selectionText.slice(0, 60000) : selectionText
    },
    truncated: truncated.truncated
  };
}

export async function highlightMention(mention: string): Promise<void> {
  const parsed = parseFileReference(mention);
  if (!parsed.startLine) {
    return;
  }
  const { uri } = await resolveWorkspaceUri(mention);
  await highlightLines(uri, parsed.startLine, parsed.endLine || parsed.startLine);
}

export async function highlightLines(uri: vscode.Uri, startLine: number, endLine: number): Promise<void> {
  assertInsideWorkspace(uri);
  const document = await vscode.workspace.openTextDocument(uri);
  const editor = await vscode.window.showTextDocument(document, {
    preview: true,
    preserveFocus: true
  });

  if (!activeDecoration) {
    activeDecoration = vscode.window.createTextEditorDecorationType({
      backgroundColor: new vscode.ThemeColor("editor.findMatchHighlightBackground"),
      border: "1px solid",
      borderColor: new vscode.ThemeColor("editor.findMatchBorder"),
      isWholeLine: true
    });
  }

  const safeStart = Math.max(0, Math.min(document.lineCount - 1, startLine - 1));
  const safeEnd = Math.max(safeStart, Math.min(document.lineCount - 1, endLine - 1));
  const ranges: vscode.Range[] = [];
  for (let line = safeStart; line <= safeEnd; line += 1) {
    ranges.push(document.lineAt(line).range);
  }
  editor.setDecorations(activeDecoration, ranges);
  editor.revealRange(new vscode.Range(safeStart, 0, safeEnd, 0), vscode.TextEditorRevealType.InCenterIfOutsideViewport);
}

function normalizeReadRequest(args: ReadFileRequest | unknown): ReadFileRequest {
  if (!args || typeof args !== "object") {
    return {};
  }
  return args as ReadFileRequest;
}

function sliceLines(text: string, startLine?: number, endLine?: number): { content: string; startLine?: number; endLine?: number } {
  if (!startLine) {
    return { content: text };
  }

  const lines = text.split(/\r?\n/);
  const start = Math.max(1, startLine);
  const end = Math.max(start, Math.min(lines.length, endLine || start));
  return {
    content: lines.slice(start - 1, end).join("\n"),
    startLine: start,
    endLine: end
  };
}

function getErrorMessage(error: unknown): string {
  if (error instanceof Error) {
    return error.message;
  }
  return String(error || "Unknown error");
}


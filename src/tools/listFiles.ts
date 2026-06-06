import * as vscode from "vscode";
import { ToolResult } from "../types";
import { DEFAULT_EXCLUDE_GLOB, getRelativePath, resolveWorkspaceUri } from "./workspace";

export interface ListFilesRequest {
  directory?: string;
  maxResults?: number;
}

export interface ListFilesData {
  files: string[];
  tree: string;
  truncated: boolean;
}

export async function listFiles(args?: ListFilesRequest | unknown): Promise<ToolResult<ListFilesData>> {
  try {
    const request = normalizeRequest(args);
    const maxResults = clamp(Number(request.maxResults || 800), 20, 5000);
    let pattern = "**/*";

    if (request.directory) {
      const { uri } = await resolveWorkspaceUri(request.directory);
      const relative = getRelativePath(uri).replace(/\/+$/, "");
      pattern = `${relative}/**/*`;
    }

    const uris = await vscode.workspace.findFiles(pattern, DEFAULT_EXCLUDE_GLOB, maxResults + 1);
    const files = uris
      .filter((uri) => uri.scheme === "file")
      .map((uri) => getRelativePath(uri))
      .sort((a, b) => a.localeCompare(b));
    const visibleFiles = files.slice(0, maxResults);

    return {
      ok: true,
      tool: "list_files",
      data: {
        files: visibleFiles,
        tree: buildTree(visibleFiles),
        truncated: files.length > maxResults
      }
    };
  } catch (error) {
    return {
      ok: false,
      tool: "list_files",
      error: getErrorMessage(error)
    };
  }
}

function buildTree(files: string[]): string {
  const root: Record<string, unknown> = {};
  for (const file of files) {
    const parts = file.split("/");
    let cursor = root;
    for (const part of parts) {
      cursor[part] = cursor[part] || {};
      cursor = cursor[part] as Record<string, unknown>;
    }
  }
  return printTree(root).join("\n");
}

function printTree(node: Record<string, unknown>, indent = ""): string[] {
  const names = Object.keys(node).sort((a, b) => a.localeCompare(b));
  const lines: string[] = [];
  names.forEach((name, index) => {
    const child = node[name] as Record<string, unknown>;
    const isLast = index === names.length - 1;
    const branch = isLast ? "`-- " : "|-- ";
    lines.push(`${indent}${branch}${name}`);
    const childNames = Object.keys(child || {});
    if (childNames.length > 0) {
      lines.push(...printTree(child, `${indent}${isLast ? "    " : "|   "}`));
    }
  });
  return lines;
}

function normalizeRequest(args: ListFilesRequest | unknown): ListFilesRequest {
  return args && typeof args === "object" ? args as ListFilesRequest : {};
}

function clamp(value: number, min: number, max: number): number {
  if (!Number.isFinite(value)) {
    return min;
  }
  return Math.min(max, Math.max(min, Math.floor(value)));
}

function getErrorMessage(error: unknown): string {
  if (error instanceof Error) {
    return error.message;
  }
  return String(error || "Unknown error");
}


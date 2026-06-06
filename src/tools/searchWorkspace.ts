import { spawn } from "child_process";
import * as path from "path";
import { ToolResult } from "../types";
import { getBundledRipgrepPath, getWorkspaceRootPath, normalizeSlashes } from "./workspace";

export interface SearchWorkspaceRequest {
  query?: string;
  maxResults?: number;
  useRegex?: boolean;
  glob?: string;
}

export interface SearchMatch {
  file: string;
  line: number;
  column: number;
  text: string;
}

export interface SearchWorkspaceData {
  matches: SearchMatch[];
  truncated: boolean;
}

export async function searchWorkspace(args?: SearchWorkspaceRequest | unknown): Promise<ToolResult<SearchWorkspaceData>> {
  const request = normalizeRequest(args);
  const query = String(request.query || "").trim();
  if (!query) {
    return {
      ok: false,
      tool: "search_workspace",
      error: "Search query is empty."
    };
  }

  try {
    const maxResults = clamp(Number(request.maxResults || 100), 1, 500);
    const cwd = getWorkspaceRootPath();
    const rgPath = getBundledRipgrepPath();
    const rgArgs = [
      "--line-number",
      "--column",
      "--no-heading",
      "--color",
      "never",
      "--hidden",
      "--glob",
      "!**/.git/**",
      "--glob",
      "!**/node_modules/**",
      "--glob",
      "!**/out/**",
      "--glob",
      "!**/dist/**"
    ];

    if (!request.useRegex) {
      rgArgs.push("--fixed-strings");
    }
    if (request.glob) {
      rgArgs.push("--glob", request.glob);
    }
    rgArgs.push(query, ".");

    const matches = await runRipgrep(rgPath, rgArgs, cwd, maxResults);
    return {
      ok: true,
      tool: "search_workspace",
      data: matches
    };
  } catch (error) {
    return {
      ok: false,
      tool: "search_workspace",
      error: getErrorMessage(error)
    };
  }
}

function runRipgrep(command: string, args: string[], cwd: string, maxResults: number): Promise<SearchWorkspaceData> {
  return new Promise((resolve, reject) => {
    const child = spawn(command, args, {
      cwd,
      shell: false,
      windowsHide: true
    });
    const matches: SearchMatch[] = [];
    let stdoutRemainder = "";
    let stderr = "";
    let truncated = false;

    child.stdout.setEncoding("utf8");
    child.stderr.setEncoding("utf8");

    child.stdout.on("data", (chunk: string) => {
      stdoutRemainder += chunk;
      const lines = stdoutRemainder.split(/\r?\n/);
      stdoutRemainder = lines.pop() || "";

      for (const line of lines) {
        const parsed = parseRgLine(line, cwd);
        if (parsed) {
          matches.push(parsed);
        }
        if (matches.length >= maxResults) {
          truncated = true;
          child.kill();
          break;
        }
      }
    });

    child.stderr.on("data", (chunk: string) => {
      stderr += chunk;
    });

    child.on("error", reject);
    child.on("close", (code) => {
      if (stdoutRemainder && matches.length < maxResults) {
        const parsed = parseRgLine(stdoutRemainder, cwd);
        if (parsed) {
          matches.push(parsed);
        }
      }

      if (code && code !== 1 && !truncated) {
        reject(new Error(stderr.trim() || `ripgrep exited with code ${code}`));
        return;
      }

      resolve({
        matches,
        truncated
      });
    });
  });
}

function parseRgLine(line: string, cwd: string): SearchMatch | undefined {
  const match = line.match(/^(.*?):(\d+):(\d+):(.*)$/);
  if (!match) {
    return undefined;
  }
  const absolute = path.resolve(cwd, match[1]);
  const relative = normalizeSlashes(path.relative(cwd, absolute));
  return {
    file: relative,
    line: Number(match[2]),
    column: Number(match[3]),
    text: match[4]
  };
}

function normalizeRequest(args: SearchWorkspaceRequest | unknown): SearchWorkspaceRequest {
  return args && typeof args === "object" ? args as SearchWorkspaceRequest : {};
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


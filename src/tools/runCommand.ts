import { spawn } from "child_process";
import * as path from "path";
import * as vscode from "vscode";
import { ApprovalGate } from "../agent/approvalGate";
import { ToolResult } from "../types";
import { assertInsideWorkspace, getWorkspaceRootPath } from "./workspace";

export interface RunCommandRequest {
  command?: string;
  args?: string[];
  commandLine?: string;
  cwd?: string;
  timeoutMs?: number;
}

export interface RunCommandData {
  command: string;
  args: string[];
  cwd: string;
  exitCode: number | null;
  stdout: string;
  stderr: string;
  timedOut: boolean;
}

const MAX_OUTPUT_CHARS = 80000;

export async function runCommand(args: RunCommandRequest | unknown, approvalGate: ApprovalGate): Promise<ToolResult<RunCommandData>> {
  try {
    const request = normalizeRequest(args);
    const parsed = normalizeCommand(request);
    const cwd = resolveCwd(request.cwd);
    const preview = formatCommand(parsed.command, parsed.args);
    const approved = await approvalGate.confirmCommand(preview, cwd);

    if (!approved) {
      return {
        ok: true,
        tool: "run_command",
        data: {
          command: parsed.command,
          args: parsed.args,
          cwd,
          exitCode: null,
          stdout: "",
          stderr: "Command cancelled by user.",
          timedOut: false
        }
      };
    }

    const data = await spawnCommand(parsed.command, parsed.args, cwd, request.timeoutMs || 120000);
    return {
      ok: true,
      tool: "run_command",
      data
    };
  } catch (error) {
    return {
      ok: false,
      tool: "run_command",
      error: getErrorMessage(error)
    };
  }
}

function normalizeCommand(request: RunCommandRequest): { command: string; args: string[] } {
  if (request.commandLine) {
    return parseCommandLine(request.commandLine);
  }

  const command = String(request.command || "").trim();
  if (!command) {
    throw new Error("run_command requires a command.");
  }

  return {
    command,
    args: Array.isArray(request.args) ? request.args.map(String) : []
  };
}

function parseCommandLine(commandLine: string): { command: string; args: string[] } {
  const text = String(commandLine || "").trim();
  if (!text) {
    throw new Error("Command line is empty.");
  }
  if (/[|<>;]/.test(text) || /&&|\|\||`|\$\(/.test(text)) {
    throw new Error("Shell operators are not supported. Provide one command and arguments only.");
  }

  const parts: string[] = [];
  let current = "";
  let quote: "\"" | "'" | undefined;
  for (let index = 0; index < text.length; index += 1) {
    const char = text[index];
    if ((char === "\"" || char === "'") && !quote) {
      quote = char;
      continue;
    }
    if (char === quote) {
      quote = undefined;
      continue;
    }
    if (/\s/.test(char) && !quote) {
      if (current) {
        parts.push(current);
        current = "";
      }
      continue;
    }
    current += char;
  }
  if (quote) {
    throw new Error("Command line has an unterminated quote.");
  }
  if (current) {
    parts.push(current);
  }
  if (!parts.length) {
    throw new Error("Command line is empty.");
  }
  return {
    command: parts[0],
    args: parts.slice(1)
  };
}

function spawnCommand(command: string, args: string[], cwd: string, timeoutMs: number): Promise<RunCommandData> {
  return new Promise((resolve, reject) => {
    const child = spawn(command, args, {
      cwd,
      shell: false,
      windowsHide: true
    });

    let stdout = "";
    let stderr = "";
    let timedOut = false;
    const timeout = setTimeout(() => {
      timedOut = true;
      child.kill();
    }, timeoutMs);

    child.stdout.setEncoding("utf8");
    child.stderr.setEncoding("utf8");
    child.stdout.on("data", (chunk: string) => {
      stdout = trimOutput(stdout + chunk);
    });
    child.stderr.on("data", (chunk: string) => {
      stderr = trimOutput(stderr + chunk);
    });
    child.on("error", (error) => {
      clearTimeout(timeout);
      reject(error);
    });
    child.on("close", (exitCode) => {
      clearTimeout(timeout);
      resolve({
        command,
        args,
        cwd,
        exitCode,
        stdout,
        stderr,
        timedOut
      });
    });
  });
}

function resolveCwd(cwd?: string): string {
  const root = getWorkspaceRootPath();
  if (!cwd) {
    return root;
  }

  const absolute = path.isAbsolute(cwd) ? cwd : path.resolve(root, cwd);
  assertInsideWorkspace(vscode.Uri.file(absolute));
  return absolute;
}

function formatCommand(command: string, args: string[]): string {
  return [command, ...args].map((part) => /\s/.test(part) ? JSON.stringify(part) : part).join(" ");
}

function trimOutput(value: string): string {
  if (value.length <= MAX_OUTPUT_CHARS) {
    return value;
  }
  return value.slice(value.length - MAX_OUTPUT_CHARS);
}

function normalizeRequest(args: RunCommandRequest | unknown): RunCommandRequest {
  return args && typeof args === "object" ? args as RunCommandRequest : {};
}

function getErrorMessage(error: unknown): string {
  if (error instanceof Error) {
    return error.message;
  }
  return String(error || "Unknown error");
}


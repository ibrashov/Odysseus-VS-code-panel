import * as vscode from "vscode";
import { ActiveEditorContext, ToolResult } from "../types";

type ToolName = "read_file" | "search_workspace" | "edit_file" | "apply_diff" | "run_command" | "list_files";
type ToolRunner = (args: unknown) => Promise<ToolResult>;

export interface OdysseusTools {
  read_file: ToolRunner;
  search_workspace: ToolRunner;
  edit_file: ToolRunner;
  apply_diff: ToolRunner;
  run_command: ToolRunner;
  list_files: ToolRunner;
}

export interface AgentAskRequest {
  prompt: string;
  model: string;
  activeContext?: ActiveEditorContext;
}

export interface AgentAnswer {
  text: string;
  toolResults: ToolResult[];
}

interface ChatMessage {
  role: "system" | "user" | "assistant" | "tool";
  content: string;
  tool_call_id?: string;
  tool_calls?: ToolCall[];
}

interface ToolCall {
  id: string;
  type: "function";
  function: {
    name: ToolName;
    arguments: string;
  };
}

const TOOL_DEFINITIONS = [
  {
    type: "function",
    function: {
      name: "read_file",
      description: "Read the active file, or read a workspace file by @mention/path. Supports optional line ranges.",
      parameters: {
        type: "object",
        properties: {
          path: { type: "string", description: "Workspace path, absolute workspace path, or @file:line-line mention." },
          maxChars: { type: "number" }
        }
      }
    }
  },
  {
    type: "function",
    function: {
      name: "search_workspace",
      description: "Search all workspace files with ripgrep.",
      parameters: {
        type: "object",
        required: ["query"],
        properties: {
          query: { type: "string" },
          maxResults: { type: "number" },
          useRegex: { type: "boolean" },
          glob: { type: "string" }
        }
      }
    }
  },
  {
    type: "function",
    function: {
      name: "edit_file",
      description: "Apply targeted edits to a workspace file after an approval preview.",
      parameters: {
        type: "object",
        required: ["filePath"],
        properties: {
          filePath: { type: "string" },
          oldText: { type: "string" },
          newText: { type: "string" },
          content: { type: "string" },
          replaceAll: { type: "boolean" },
          edits: {
            type: "array",
            items: {
              type: "object",
              required: ["startLine", "startCharacter", "endLine", "endCharacter", "newText"],
              properties: {
                startLine: { type: "number" },
                startCharacter: { type: "number" },
                endLine: { type: "number" },
                endCharacter: { type: "number" },
                newText: { type: "string" }
              }
            }
          }
        }
      }
    }
  },
  {
    type: "function",
    function: {
      name: "apply_diff",
      description: "Apply a unified diff patch after an approval preview.",
      parameters: {
        type: "object",
        required: ["diff"],
        properties: {
          diff: { type: "string" }
        }
      }
    }
  },
  {
    type: "function",
    function: {
      name: "run_command",
      description: "Run a single terminal command in the workspace after an approval preview. Shell operators are rejected.",
      parameters: {
        type: "object",
        properties: {
          commandLine: { type: "string" },
          command: { type: "string" },
          args: {
            type: "array",
            items: { type: "string" }
          },
          cwd: { type: "string" },
          timeoutMs: { type: "number" }
        }
      }
    }
  },
  {
    type: "function",
    function: {
      name: "list_files",
      description: "Browse the workspace directory tree.",
      parameters: {
        type: "object",
        properties: {
          directory: { type: "string" },
          maxResults: { type: "number" }
        }
      }
    }
  }
];

export class OdysseusAgent {
  private abortController?: AbortController;

  constructor(private readonly tools: OdysseusTools) {}

  async ask(request: AgentAskRequest): Promise<ToolResult<AgentAnswer>> {
    const config = vscode.workspace.getConfiguration("odysseusPanel");
    const endpoint = config.get<string>("apiEndpoint", "").trim();
    const model = request.model || config.get<string>("defaultModel", "odysseus-code");
    const messages: ChatMessage[] = [
      {
        role: "system",
        content: buildSystemPrompt()
      },
      {
        role: "user",
        content: buildUserPrompt(request.prompt, request.activeContext)
      }
    ];

    if (!endpoint) {
      return this.localFallback(request.prompt);
    }

    const toolResults: ToolResult[] = [];
    try {
      this.abortController?.abort();
      this.abortController = new AbortController();

      for (let turn = 0; turn < 8; turn += 1) {
        const assistant = await this.callOdysseus(endpoint, model, messages);
        const text = assistant.content || "";
        const toolCalls = assistant.tool_calls || [];

        if (!toolCalls.length) {
          return {
            ok: true,
            tool: "odysseus_agent",
            data: {
              text: text || "(empty response)",
              toolResults
            }
          };
        }

        messages.push({
          role: "assistant",
          content: text,
          tool_calls: toolCalls
        });

        for (const toolCall of toolCalls) {
          const result = await this.runToolCall(toolCall);
          toolResults.push(result);
          messages.push({
            role: "tool",
            tool_call_id: toolCall.id,
            content: JSON.stringify(result)
          });
        }
      }

      return {
        ok: true,
        tool: "odysseus_agent",
        data: {
          text: "Odysseus stopped after the maximum number of tool turns.",
          toolResults
        }
      };
    } catch (error) {
      return {
        ok: false,
        tool: "odysseus_agent",
        error: getErrorMessage(error)
      };
    }
  }

  dispose(): void {
    this.abortController?.abort();
  }

  private async callOdysseus(endpoint: string, model: string, messages: ChatMessage[]): Promise<ChatMessage> {
    const config = vscode.workspace.getConfiguration("odysseusPanel");
    const authToken = config.get<string>("authToken", "");
    const headers: Record<string, string> = {
      "Content-Type": "application/json"
    };
    if (authToken) {
      headers.Authorization = `Bearer ${authToken}`;
    }

    const response = await fetch(endpoint, {
      method: "POST",
      headers,
      body: JSON.stringify({
        model,
        messages,
        tools: TOOL_DEFINITIONS,
        tool_choice: "auto",
        temperature: 0.2,
        stream: false
      }),
      signal: this.abortController?.signal
    });

    if (!response.ok) {
      const text = await response.text();
      throw new Error(text || `Odysseus API failed with HTTP ${response.status}`);
    }

    const raw = await response.json() as unknown;
    return normalizeAssistantMessage(raw);
  }

  private async runToolCall(toolCall: ToolCall): Promise<ToolResult> {
    const name = toolCall.function.name;
    const runner = this.tools[name];
    if (!runner) {
      return {
        ok: false,
        tool: name,
        error: `Unsupported tool: ${name}`
      };
    }

    let args: unknown = {};
    try {
      args = toolCall.function.arguments ? JSON.parse(toolCall.function.arguments) : {};
    } catch (error) {
      return {
        ok: false,
        tool: name,
        error: `Invalid tool arguments: ${getErrorMessage(error)}`
      };
    }

    return runner(args);
  }

  private async localFallback(prompt: string): Promise<ToolResult<AgentAnswer>> {
    const files = await this.tools.list_files({ maxResults: 80 });
    return {
      ok: true,
      tool: "odysseus_agent",
      data: {
        text: [
          "Odysseus API endpoint is not configured.",
          "",
          "I can still use local tools from this panel: read_file, search_workspace, edit_file, apply_diff, run_command, and list_files.",
          "",
          `Your prompt: ${prompt}`
        ].join("\n"),
        toolResults: [files]
      }
    };
  }
}

function buildSystemPrompt(): string {
  return [
    "You are Odysseus, a local coding agent inside VS Code.",
    "Use the provided tools for all file and terminal work.",
    "Never claim that an edit or command has run unless the tool result says it did.",
    "All paths must stay inside the workspace.",
    "Destructive actions are approval-gated by VS Code and may be cancelled by the user.",
    "When editing, prefer targeted edits or unified diffs over full-file replacement unless full replacement is clearly safer."
  ].join("\n");
}

function buildUserPrompt(prompt: string, context?: ActiveEditorContext): string {
  if (!context) {
    return prompt;
  }

  return [
    prompt,
    "",
    "--- ACTIVE EDITOR CONTEXT ---",
    `path: ${context.relativePath}`,
    `language: ${context.languageId}`,
    `cursor: line ${context.cursor.line}, character ${context.cursor.character}`,
    `selection: line ${context.selection.start.line}:${context.selection.start.character} to ${context.selection.end.line}:${context.selection.end.character}`,
    context.selection.text ? `selected_text:\n${context.selection.text}` : "selected_text: <none>",
    context.truncated ? "file_content_truncated: true" : "file_content_truncated: false",
    "file_content:",
    "```",
    context.text,
    "```",
    "--- END ACTIVE EDITOR CONTEXT ---"
  ].join("\n");
}

function normalizeAssistantMessage(raw: unknown): ChatMessage {
  const value = raw as {
    choices?: Array<{ message?: Partial<ChatMessage>; delta?: Partial<ChatMessage>; text?: string }>;
    message?: Partial<ChatMessage>;
    content?: string;
    tool_calls?: ToolCall[];
  };

  const choice = value.choices?.[0];
  const message = choice?.message || choice?.delta || value.message || value;
  return {
    role: "assistant",
    content: String(message.content || choice?.text || ""),
    tool_calls: Array.isArray(message.tool_calls) ? message.tool_calls as ToolCall[] : []
  };
}

function getErrorMessage(error: unknown): string {
  if (error instanceof Error) {
    return error.message;
  }
  return String(error || "Unknown error");
}


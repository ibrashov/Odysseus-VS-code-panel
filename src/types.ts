export interface CursorPosition {
  line: number;
  character: number;
}

export interface ActiveEditorContext {
  filePath: string;
  relativePath: string;
  languageId: string;
  text: string;
  cursor: CursorPosition;
  selection: {
    start: CursorPosition;
    end: CursorPosition;
    text: string;
  };
  truncated: boolean;
}

export interface ToolResult<T = unknown> {
  ok: boolean;
  tool: string;
  data?: T;
  error?: string;
}

export interface WebviewMessage {
  type: string;
  [key: string]: unknown;
}

export interface ChatRequest {
  prompt: string;
  model: string;
}


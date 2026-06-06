# Odysseus Panel

Odysseus Panel is a VS Code extension that adds a Codex/Claude Code style sidebar panel powered by an Odysseus AI agent endpoint. It runs inside VS Code, reads workspace context, exposes local coding tools, and asks for approval before file edits, diffs, or terminal commands are applied.

## Features

- Activity Bar sidebar named **Odysseus**.
- Three-panel interface: `ODYSSEUS`, `CHAT`, and `AGENT`.
- Dark UI styled to match VS Code's default dark theme.
- Chat history with user and assistant bubbles.
- Code blocks with lightweight syntax highlighting and copy buttons.
- `@filename` autocomplete from workspace files.
- Automatic active editor context with file content, cursor position, and selection.
- Workspace line highlighting for referenced `@file:line` mentions.
- Model selector and local work mode indicator.
- Approval toggle plus mandatory approval previews for destructive actions.

## Native Agent Tools

Odysseus can request these tools through the extension host:

| Tool | What it does |
| --- | --- |
| `read_file` | Reads the active editor file or a workspace file by path or `@mention`. |
| `search_workspace` | Searches workspace files with ripgrep. |
| `edit_file` | Applies targeted file edits after an approval modal. |
| `apply_diff` | Applies unified diff patches after an approval modal. |
| `run_command` | Runs one terminal command with `child_process.spawn` and `shell: false` after approval. |
| `list_files` | Lists and browses the workspace file tree. |

## Safety Model

Odysseus Panel is designed to work locally and cautiously.

- File paths are validated to stay inside the current VS Code workspace.
- File edits are never auto-applied. A modal shows a diff preview first.
- Unified diffs are never auto-applied. A modal shows the patch first.
- Terminal commands are never run silently. A modal shows the command and working directory first.
- Commands are executed with `shell: false`; shell operators such as `|`, `>`, `;`, `&&`, and `||` are rejected in command-line mode.
- The extension makes no network requests except to the configured Odysseus API endpoint.

## Requirements

- VS Code `1.85.0` or newer.
- Node.js and npm for building or packaging from source.
- A running Odysseus API endpoint that accepts OpenAI-compatible chat completions with tool calls.

Default endpoint:

```text
http://127.0.0.1:7000/v1/chat/completions
```

## Install From Source

Clone the repository:

```powershell
git clone https://github.com/ibrashov/Odysseus-VS-code-panel.git
cd Odysseus-VS-code-panel
```

Install dependencies:

```powershell
npm install
```

Compile the extension:

```powershell
npm run compile
```

Package it as a VSIX:

```powershell
npx @vscode/vsce package
```

Install the generated VSIX:

```powershell
code --install-extension .\odysseus-panel-0.1.0.vsix --force
```

Reload VS Code:

1. Open the Command Palette with `Ctrl+Shift+P`.
2. Run `Developer: Reload Window`.
3. Open the **Odysseus** icon in the Activity Bar.

You can also open it with `Ctrl+Shift+O` or the command `Odysseus: Open Panel`.

## Run In Extension Development Host

For development, open this repository in VS Code and press `F5`. VS Code will launch an Extension Development Host window with Odysseus Panel loaded.

If you change TypeScript files, rebuild with:

```powershell
npm run compile
```

Or keep the compiler running:

```powershell
npm run watch
```

## Configuration

Open VS Code settings and search for **Odysseus Panel**, or edit `settings.json` directly.

```json
{
  "odysseusPanel.apiEndpoint": "http://127.0.0.1:7000/v1/chat/completions",
  "odysseusPanel.authToken": "",
  "odysseusPanel.defaultModel": "odysseus-code",
  "odysseusPanel.models": [
    "odysseus-code",
    "odysseus-agent",
    "odysseus-fast"
  ],
  "odysseusPanel.requireApproval": true
}
```

### Settings

| Setting | Description |
| --- | --- |
| `odysseusPanel.apiEndpoint` | OpenAI-compatible Odysseus chat completions endpoint. |
| `odysseusPanel.authToken` | Optional bearer token sent to the endpoint. |
| `odysseusPanel.defaultModel` | Default model selected in the panel. |
| `odysseusPanel.models` | Models shown in the bottom model dropdown. |
| `odysseusPanel.requireApproval` | Default approval toggle state. Destructive actions still require preview even when this is off. |

## How To Use

### Chat With Odysseus

1. Open a workspace folder in VS Code.
2. Open a file you want Odysseus to understand.
3. Open the **Odysseus** panel from the Activity Bar.
4. Type a request in the input box.
5. Press the send button or use `Ctrl+Enter`.

The extension sends the active file content, cursor position, and selected text with every prompt.

### Reference Files With @mentions

Type `@` in the input to autocomplete workspace files.

Examples:

```text
Explain @src/extension.ts
Refactor @src/tools/runCommand.ts
Look at @src/panel/OdysseusPanel.ts:42-80
```

When a line reference is included, the extension opens the file and highlights those lines.

### Use Agent Tools Manually

Open the `AGENT` tab to directly run local tools:

- Search the workspace.
- Read a file.
- Run a command with approval.
- Apply a unified diff with approval.

This is useful for testing the extension even before your Odysseus endpoint is fully connected.

### Apply Edits Safely

When Odysseus proposes an edit through `edit_file` or `apply_diff`, VS Code shows an approval modal with a preview. Choose `Apply` to write the change or `Cancel` to reject it.

### Run Commands Safely

When Odysseus requests `run_command`, VS Code shows the exact command and working directory. Choose `Run` to execute it or `Cancel` to stop it.

Commands are executed without a shell, so complex shell pipelines should be broken into separate commands.

## Commands

| Command | Description |
| --- | --- |
| `Odysseus: Open Panel` | Opens the Odysseus Activity Bar panel. |
| `Odysseus: Apply Edit` | Applies an edit request with approval. |
| `Odysseus: Run With Approval` | Runs a command request with approval. |

Keybinding:

```text
Ctrl+Shift+O
```

## Project Structure

```text
odysseus-panel/
├── src/
│   ├── extension.ts
│   ├── panel/
│   │   ├── OdysseusPanel.ts
│   │   └── messageHandler.ts
│   ├── tools/
│   │   ├── readFile.ts
│   │   ├── searchWorkspace.ts
│   │   ├── editFile.ts
│   │   ├── applyDiff.ts
│   │   ├── runCommand.ts
│   │   └── listFiles.ts
│   └── agent/
│       ├── OdysseusAgent.ts
│       └── approvalGate.ts
├── media/
│   ├── main.js
│   ├── style.css
│   └── icon.svg
├── out/
├── package.json
└── tsconfig.json
```

## Troubleshooting

### I do not see the Odysseus icon

Reload VS Code after installing the VSIX:

```text
Ctrl+Shift+P -> Developer: Reload Window
```

Then right-click the Activity Bar and make sure **Odysseus** is checked.

### `Ctrl+Shift+O` opens another VS Code command

VS Code may already use that keybinding for another command. Open Keyboard Shortcuts and search for `Odysseus: Open Panel`, then assign your preferred shortcut.

### Odysseus says the API endpoint is not configured

Set `odysseusPanel.apiEndpoint` to your running Odysseus server. The endpoint should accept OpenAI-compatible chat completions.

### Commands do not run

Commands require approval. The command must also be a single executable plus arguments. Shell operators are intentionally rejected for safety.

### Edits do not apply

Edits require approval and must target files inside the open workspace. If a file is outside the workspace root, the extension refuses to write it.

## Build Check

Use this command before packaging or committing changes:

```powershell
npm run compile
```

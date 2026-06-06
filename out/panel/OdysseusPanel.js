"use strict";
var __createBinding = (this && this.__createBinding) || (Object.create ? (function(o, m, k, k2) {
    if (k2 === undefined) k2 = k;
    var desc = Object.getOwnPropertyDescriptor(m, k);
    if (!desc || ("get" in desc ? !m.__esModule : desc.writable || desc.configurable)) {
      desc = { enumerable: true, get: function() { return m[k]; } };
    }
    Object.defineProperty(o, k2, desc);
}) : (function(o, m, k, k2) {
    if (k2 === undefined) k2 = k;
    o[k2] = m[k];
}));
var __setModuleDefault = (this && this.__setModuleDefault) || (Object.create ? (function(o, v) {
    Object.defineProperty(o, "default", { enumerable: true, value: v });
}) : function(o, v) {
    o["default"] = v;
});
var __importStar = (this && this.__importStar) || (function () {
    var ownKeys = function(o) {
        ownKeys = Object.getOwnPropertyNames || function (o) {
            var ar = [];
            for (var k in o) if (Object.prototype.hasOwnProperty.call(o, k)) ar[ar.length] = k;
            return ar;
        };
        return ownKeys(o);
    };
    return function (mod) {
        if (mod && mod.__esModule) return mod;
        var result = {};
        if (mod != null) for (var k = ownKeys(mod), i = 0; i < k.length; i++) if (k[i] !== "default") __createBinding(result, mod, k[i]);
        __setModuleDefault(result, mod);
        return result;
    };
})();
Object.defineProperty(exports, "__esModule", { value: true });
exports.OdysseusPanel = void 0;
const vscode = __importStar(require("vscode"));
const messageHandler_1 = require("./messageHandler");
class OdysseusPanel {
    context;
    static viewType = "odysseusPanel.sidebar";
    view;
    handler;
    disposables = [];
    constructor(context) {
        this.context = context;
        this.disposables.push(vscode.window.onDidChangeActiveTextEditor(() => this.handler?.postActiveContext()), vscode.window.onDidChangeTextEditorSelection(() => this.handler?.postActiveContext()));
    }
    resolveWebviewView(webviewView) {
        this.view = webviewView;
        webviewView.webview.options = {
            enableScripts: true,
            localResourceRoots: [
                vscode.Uri.joinPath(this.context.extensionUri, "media")
            ]
        };
        this.handler = new messageHandler_1.MessageHandler(this.context, webviewView.webview);
        webviewView.webview.onDidReceiveMessage((message) => this.handler?.handle(message), undefined, this.context.subscriptions);
        webviewView.webview.html = this.getHtml(webviewView.webview);
    }
    focusInput() {
        this.view?.webview.postMessage({ type: "focusInput" });
    }
    dispose() {
        for (const disposable of this.disposables) {
            disposable.dispose();
        }
        this.handler?.dispose();
    }
    getHtml(webview) {
        const nonce = getNonce();
        const styleUri = webview.asWebviewUri(vscode.Uri.joinPath(this.context.extensionUri, "media", "style.css"));
        const scriptUri = webview.asWebviewUri(vscode.Uri.joinPath(this.context.extensionUri, "media", "main.js"));
        return `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="UTF-8">
  <meta http-equiv="Content-Security-Policy" content="default-src 'none'; img-src ${webview.cspSource}; style-src ${webview.cspSource}; script-src 'nonce-${nonce}';">
  <meta name="viewport" content="width=device-width, initial-scale=1.0">
  <link rel="stylesheet" href="${styleUri}">
  <title>Odysseus Panel</title>
</head>
<body>
  <div id="app" class="odysseus-shell">
    <header class="tabs" role="tablist" aria-label="Odysseus views">
      <button class="tab active" data-tab="odysseus" role="tab" aria-selected="true">ODYSSEUS</button>
      <button class="tab" data-tab="chat" role="tab" aria-selected="false">CHAT</button>
      <button class="tab" data-tab="agent" role="tab" aria-selected="false">AGENT</button>
    </header>

    <main class="content">
      <section id="tab-odysseus" class="tab-panel active" role="tabpanel">
        <div class="context-strip">
          <span class="context-label">Context</span>
          <span id="active-file" class="context-value">No active file</span>
        </div>
        <div id="odysseus-stream" class="message-list"></div>
      </section>

      <section id="tab-chat" class="tab-panel" role="tabpanel">
        <div id="chat-messages" class="message-list"></div>
      </section>

      <section id="tab-agent" class="tab-panel" role="tabpanel">
        <div class="agent-grid">
          <label class="field">
            <span>Search workspace</span>
            <input id="search-query" type="text" autocomplete="off" placeholder="Symbol, text, or filename">
          </label>
          <button id="search-run" class="primary">Search</button>
          <label class="field">
            <span>Read file</span>
            <input id="read-path" type="text" autocomplete="off" placeholder="@src/file.ts or current file">
          </label>
          <button id="read-run" class="primary">Read</button>
          <label class="field wide">
            <span>Command</span>
            <input id="command-line" type="text" autocomplete="off" placeholder="npm run compile">
          </label>
          <button id="command-run" class="primary danger">Run</button>
          <label class="field wide">
            <span>Unified diff</span>
            <textarea id="diff-input" rows="5" spellcheck="false" placeholder="Paste a unified diff"></textarea>
          </label>
          <button id="diff-run" class="primary danger">Apply diff</button>
        </div>
        <pre id="agent-output" class="agent-output"></pre>
      </section>
    </main>

    <footer class="composer">
      <div class="input-wrap">
        <textarea id="prompt" rows="3" spellcheck="false" placeholder="Ask for follow-up changes"></textarea>
        <button id="send" class="send" title="Send" aria-label="Send">&#8593;</button>
        <div id="mention-list" class="mention-list" hidden></div>
      </div>
      <div class="bottom-bar">
        <span class="local-mode">Work locally</span>
        <select id="model-select" aria-label="Model version"></select>
        <button id="approval-toggle" class="toggle on" type="button" aria-pressed="true">Ask for approval</button>
      </div>
    </footer>
  </div>
  <script nonce="${nonce}" src="${scriptUri}"></script>
</body>
</html>`;
    }
}
exports.OdysseusPanel = OdysseusPanel;
function getNonce() {
    const chars = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789";
    let value = "";
    for (let i = 0; i < 32; i += 1) {
        value += chars.charAt(Math.floor(Math.random() * chars.length));
    }
    return value;
}
//# sourceMappingURL=OdysseusPanel.js.map
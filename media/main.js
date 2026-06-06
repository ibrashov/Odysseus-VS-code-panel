(function () {
  const vscode = acquireVsCodeApi();

  const state = {
    activeTab: "odysseus",
    files: [],
    activeContext: null,
    mentionIndex: 0,
    mentionItems: [],
    approvalRequired: true
  };

  const tabs = Array.from(document.querySelectorAll(".tab"));
  const panels = {
    odysseus: document.getElementById("tab-odysseus"),
    chat: document.getElementById("tab-chat"),
    agent: document.getElementById("tab-agent")
  };
  const streams = {
    odysseus: document.getElementById("odysseus-stream"),
    chat: document.getElementById("chat-messages")
  };
  const prompt = document.getElementById("prompt");
  const send = document.getElementById("send");
  const mentionList = document.getElementById("mention-list");
  const modelSelect = document.getElementById("model-select");
  const approvalToggle = document.getElementById("approval-toggle");
  const activeFile = document.getElementById("active-file");
  const agentOutput = document.getElementById("agent-output");

  tabs.forEach((tab) => {
    tab.addEventListener("click", () => setTab(tab.dataset.tab));
  });

  send.addEventListener("click", sendPrompt);
  prompt.addEventListener("input", updateMentionList);
  prompt.addEventListener("click", updateMentionList);
  prompt.addEventListener("keydown", handlePromptKeydown);
  modelSelect.addEventListener("change", () => {
    vscode.postMessage({ type: "setModel", model: modelSelect.value });
  });
  approvalToggle.addEventListener("click", () => {
    state.approvalRequired = !state.approvalRequired;
    renderApprovalToggle();
    vscode.postMessage({ type: "setApproval", value: state.approvalRequired });
  });

  document.getElementById("search-run").addEventListener("click", () => {
    const query = document.getElementById("search-query").value.trim();
    vscode.postMessage({ type: "searchWorkspace", query, maxResults: 80 });
  });
  document.getElementById("read-run").addEventListener("click", () => {
    const filePath = document.getElementById("read-path").value.trim();
    vscode.postMessage({ type: "readFile", path: filePath });
  });
  document.getElementById("command-run").addEventListener("click", () => {
    const commandLine = document.getElementById("command-line").value.trim();
    vscode.postMessage({ type: "runCommand", commandLine });
  });
  document.getElementById("diff-run").addEventListener("click", () => {
    const diff = document.getElementById("diff-input").value;
    vscode.postMessage({ type: "applyDiff", diff });
  });

  window.addEventListener("message", (event) => {
    const message = event.data || {};
    if (message.type === "bootstrap") {
      state.approvalRequired = Boolean(message.approvalRequired);
      state.activeContext = message.context || null;
      renderModelSelect(message.models || [], message.model || "");
      renderApprovalToggle();
      renderActiveContext();
    }
    if (message.type === "workspaceFiles") {
      state.files = Array.isArray(message.files) ? message.files : [];
    }
    if (message.type === "activeContext") {
      state.activeContext = message.context || null;
      renderActiveContext();
    }
    if (message.type === "status") {
      addMessage("odysseus", "assistant", message.text || "");
    }
    if (message.type === "assistantMessage") {
      addMessage("chat", "assistant", message.text || "");
      addMessage("odysseus", "assistant", message.text || "");
      if (message.toolResults && message.toolResults.length) {
        renderAgentOutput(message.toolResults);
      }
    }
    if (message.type === "toolResult") {
      renderAgentOutput(message.result);
      addMessage("odysseus", "assistant", formatToolResult(message.source, message.result));
    }
    if (message.type === "approvalState") {
      state.approvalRequired = Boolean(message.value);
      renderApprovalToggle();
    }
    if (message.type === "error") {
      addMessage("chat", "error", message.text || "Unknown error");
      addMessage("odysseus", "error", message.text || "Unknown error");
    }
    if (message.type === "focusInput") {
      prompt.focus();
    }
  });

  vscode.postMessage({ type: "ready" });

  function setTab(name) {
    state.activeTab = name;
    tabs.forEach((tab) => {
      const active = tab.dataset.tab === name;
      tab.classList.toggle("active", active);
      tab.setAttribute("aria-selected", String(active));
    });
    Object.entries(panels).forEach(([key, panel]) => {
      panel.classList.toggle("active", key === name);
    });
  }

  function sendPrompt() {
    const text = prompt.value.trim();
    if (!text) {
      return;
    }
    addMessage("chat", "user", text);
    addMessage("odysseus", "user", text);
    vscode.postMessage({
      type: "sendPrompt",
      prompt: text,
      model: modelSelect.value
    });
    prompt.value = "";
    hideMentions();
    setTab("chat");
  }

  function handlePromptKeydown(event) {
    if (mentionList.hidden === false) {
      if (event.key === "ArrowDown") {
        event.preventDefault();
        state.mentionIndex = Math.min(state.mentionItems.length - 1, state.mentionIndex + 1);
        renderMentionList();
        return;
      }
      if (event.key === "ArrowUp") {
        event.preventDefault();
        state.mentionIndex = Math.max(0, state.mentionIndex - 1);
        renderMentionList();
        return;
      }
      if (event.key === "Enter" && state.mentionItems[state.mentionIndex]) {
        event.preventDefault();
        insertMention(state.mentionItems[state.mentionIndex]);
        return;
      }
      if (event.key === "Escape") {
        hideMentions();
        return;
      }
    }

    if (event.key === "Enter" && (event.ctrlKey || event.metaKey)) {
      event.preventDefault();
      sendPrompt();
    }
  }

  function updateMentionList() {
    const token = currentMentionToken();
    if (!token) {
      hideMentions();
      return;
    }
    const query = token.slice(1).toLowerCase();
    state.mentionItems = state.files
      .filter((file) => file.toLowerCase().includes(query))
      .slice(0, 8);
    state.mentionIndex = 0;
    renderMentionList();
  }

  function renderMentionList() {
    mentionList.textContent = "";
    if (!state.mentionItems.length) {
      hideMentions();
      return;
    }

    state.mentionItems.forEach((file, index) => {
      const item = document.createElement("button");
      item.type = "button";
      item.className = index === state.mentionIndex ? "mention active" : "mention";
      item.textContent = `@${file}`;
      item.addEventListener("mousedown", (event) => {
        event.preventDefault();
        insertMention(file);
      });
      mentionList.appendChild(item);
    });
    mentionList.hidden = false;
  }

  function insertMention(file) {
    const cursor = prompt.selectionStart;
    const before = prompt.value.slice(0, cursor);
    const after = prompt.value.slice(cursor);
    const match = before.match(/(^|\s)@([^\s@]*)$/);
    if (!match) {
      return;
    }
    const start = before.length - match[0].length + match[1].length;
    const replacement = `@${file} `;
    prompt.value = `${prompt.value.slice(0, start)}${replacement}${after}`;
    const nextCursor = start + replacement.length;
    prompt.setSelectionRange(nextCursor, nextCursor);
    prompt.focus();
    hideMentions();
  }

  function currentMentionToken() {
    const before = prompt.value.slice(0, prompt.selectionStart);
    const match = before.match(/(^|\s)(@([^\s@]*))$/);
    return match ? match[2] : "";
  }

  function hideMentions() {
    mentionList.hidden = true;
    state.mentionItems = [];
    state.mentionIndex = 0;
  }

  function renderModelSelect(models, selected) {
    modelSelect.textContent = "";
    models.forEach((model) => {
      const option = document.createElement("option");
      option.value = model;
      option.textContent = model;
      option.selected = model === selected;
      modelSelect.appendChild(option);
    });
  }

  function renderApprovalToggle() {
    approvalToggle.classList.toggle("on", state.approvalRequired);
    approvalToggle.classList.toggle("off", !state.approvalRequired);
    approvalToggle.setAttribute("aria-pressed", String(state.approvalRequired));
    approvalToggle.textContent = state.approvalRequired ? "Ask for approval" : "Approval off";
  }

  function renderActiveContext() {
    if (!state.activeContext) {
      activeFile.textContent = "No active file";
      return;
    }
    activeFile.textContent = `${state.activeContext.relativePath} : ${state.activeContext.cursor.line}:${state.activeContext.cursor.character}`;
  }

  function addMessage(streamName, role, text) {
    const stream = streams[streamName];
    if (!stream || !text) {
      return;
    }

    const bubble = document.createElement("article");
    bubble.className = `bubble ${role}`;
    const body = document.createElement("div");
    body.className = "bubble-body";
    renderMessageBody(body, String(text));
    bubble.appendChild(body);

    if (role === "assistant") {
      bubble.appendChild(renderFeedbackRow(text));
    }

    stream.appendChild(bubble);
    stream.scrollTop = stream.scrollHeight;
  }

  function renderMessageBody(container, text) {
    const parts = text.split(/```([\w.+-]*)\n?([\s\S]*?)```/g);
    for (let index = 0; index < parts.length; index += 1) {
      if (index % 3 === 0) {
        appendText(container, parts[index]);
      } else if (index % 3 === 1) {
        const language = parts[index] || "text";
        const code = parts[index + 1] || "";
        container.appendChild(renderCodeBlock(language, code));
        index += 1;
      }
    }
  }

  function appendText(container, text) {
    if (!text) {
      return;
    }
    const lines = text.split(/\n{2,}/);
    lines.forEach((line) => {
      const paragraph = document.createElement("p");
      paragraph.textContent = line;
      container.appendChild(paragraph);
    });
  }

  function renderCodeBlock(language, code) {
    const wrap = document.createElement("div");
    wrap.className = "code-block";
    const header = document.createElement("div");
    header.className = "code-header";
    const label = document.createElement("span");
    label.textContent = language;
    const copy = document.createElement("button");
    copy.type = "button";
    copy.textContent = "Copy";
    copy.addEventListener("click", async () => {
      await navigator.clipboard.writeText(code);
      copy.textContent = "Copied";
      setTimeout(() => {
        copy.textContent = "Copy";
      }, 1000);
    });
    const pre = document.createElement("pre");
    const codeEl = document.createElement("code");
    codeEl.innerHTML = highlightCode(code, language);
    pre.appendChild(codeEl);
    header.appendChild(label);
    header.appendChild(copy);
    wrap.appendChild(header);
    wrap.appendChild(pre);
    return wrap;
  }

  function highlightCode(code, language) {
    let html = escapeHtml(code);
    if (/^(js|jsx|ts|tsx|javascript|typescript)$/.test(language)) {
      html = html
        .replace(/\b(const|let|var|function|return|async|await|class|new|import|from|export|if|else|for|while|try|catch|throw|type|interface)\b/g, "<span class=\"tok-keyword\">$1</span>")
        .replace(/(&quot;.*?&quot;|'.*?'|`.*?`)/g, "<span class=\"tok-string\">$1</span>")
        .replace(/(\/\/.*)$/gm, "<span class=\"tok-comment\">$1</span>");
    } else if (/^(json|jsonc)$/.test(language)) {
      html = html.replace(/(&quot;[^&]+?&quot;)\s*:/g, "<span class=\"tok-keyword\">$1</span>:");
    } else if (/^(sh|bash|powershell|ps1)$/.test(language)) {
      html = html
        .replace(/\b(npm|node|git|rg|code|powershell|pwsh)\b/g, "<span class=\"tok-keyword\">$1</span>")
        .replace(/(#.*)$/gm, "<span class=\"tok-comment\">$1</span>");
    }
    return html;
  }

  function renderFeedbackRow(text) {
    const row = document.createElement("div");
    row.className = "feedback";
    [
      ["&#128077;", "Good response"],
      ["&#128078;", "Bad response"],
      ["&#8599;", "Share"]
    ].forEach(([symbol, title]) => {
      const button = document.createElement("button");
      button.type = "button";
      button.innerHTML = symbol;
      button.title = title;
      button.addEventListener("click", async () => {
        if (title === "Share") {
          await navigator.clipboard.writeText(String(text));
        }
        button.classList.toggle("selected");
      });
      row.appendChild(button);
    });
    return row;
  }

  function renderAgentOutput(value) {
    agentOutput.textContent = JSON.stringify(value, null, 2);
    setTab("agent");
  }

  function formatToolResult(source, result) {
    const value = result && typeof result === "object" ? result : { result };
    const ok = value.ok === false ? "failed" : "finished";
    return `${source} ${ok}\n\n\`\`\`json\n${JSON.stringify(value, null, 2)}\n\`\`\``;
  }

  function escapeHtml(value) {
    return String(value)
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;");
  }
}());


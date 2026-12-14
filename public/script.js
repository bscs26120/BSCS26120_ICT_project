/* ==========================================================================
   DocuMind AI — PDF Chatbot Frontend Logic
   ========================================================================== */

(() => {
  "use strict";

  /**
   * Backend API Configuration
   * - Same-Origin Reverse Proxy (Recommended when main.py has no CORS middleware):
   *   Keep API_BASE_URL as "" so requests go to "/chat" on your public HTTPS origin.
   * - Separate Backend Origin (Requires CORS or proxy):
   *   Set API_BASE_URL to your deployed HTTPS backend URL, e.g. "https://your-app.onrender.com".
   */
  const API_BASE_URL = "";
  const API_ENDPOINT = "/chat";
  const API_URL = `${API_BASE_URL.replace(/\/+$/, "")}${API_ENDPOINT}`;
  const STORAGE_KEYS = {
    SESSIONS: "documind_pdf_sessions_v1",
    ACTIVE_ID: "documind_active_session_v1",
    THEME: "documind_theme_v1",
  };

  // DOM References
  const appShell = document.getElementById("app-shell");
  const sidebarBackdrop = document.getElementById("sidebar-backdrop");
  const sidebarToggleBtn = document.getElementById("sidebar-toggle-btn");
  const sidebarCloseBtn = document.getElementById("sidebar-close-btn");
  const newChatBtn = document.getElementById("new-chat-btn");
  const topNewChatBtn = document.getElementById("top-new-chat-btn");
  const clearHistoryBtn = document.getElementById("clear-history-btn");
  const historyList = document.getElementById("history-list");
  const historyEmpty = document.getElementById("history-empty");
  const themeToggleBtn = document.getElementById("theme-toggle-btn");

  const connectionStatus = document.getElementById("connection-status");
  const connectionStatusText = document.getElementById("connection-status-text");

  const chatTitle = document.getElementById("chat-title");
  const sessionBadge = document.getElementById("session-badge");
  const chatViewport = document.getElementById("chat-viewport");
  const welcomeScreen = document.getElementById("welcome-screen");
  const messagesContainer = document.getElementById("messages-container");
  const suggestionGrid = document.getElementById("suggestion-grid");

  const composerForm = document.getElementById("composer-form");
  const messageInput = document.getElementById("message-input");
  const sendBtn = document.getElementById("send-btn");

  // Application State
  let sessions = [];
  let activeSessionId = null;
  let isWaitingForResponse = false;

  /* ------------------------------------------------------------------------
     Initialization
     ------------------------------------------------------------------------ */

  function init() {
    loadTheme();
    loadSessions();
    bindEvents();
    setConnectionStatus("ready", `Endpoint: ${API_URL}`);
    renderAll();
    updateComposerState();
    messageInput.focus();
  }

  function bindEvents() {
    composerForm.addEventListener("submit", handleFormSubmit);

    messageInput.addEventListener("input", () => {
      autoResizeTextarea();
      updateComposerState();
    });

    messageInput.addEventListener("keydown", (event) => {
      if (event.key === "Enter" && !event.shiftKey) {
        event.preventDefault();
        if (!isWaitingForResponse && messageInput.value.trim()) {
          sendMessage(messageInput.value.trim());
        }
      }
    });

    newChatBtn.addEventListener("click", () => startNewChat(true));
    topNewChatBtn.addEventListener("click", () => startNewChat(true));
    clearHistoryBtn.addEventListener("click", clearAllHistory);
    themeToggleBtn.addEventListener("click", toggleTheme);

    sidebarToggleBtn.addEventListener("click", toggleSidebar);
    sidebarCloseBtn.addEventListener("click", closeMobileSidebar);
    sidebarBackdrop.addEventListener("click", closeMobileSidebar);

    document.addEventListener("keydown", (event) => {
      if (event.key === "Escape") {
        closeMobileSidebar();
      }
    });

    suggestionGrid.addEventListener("click", (event) => {
      const card = event.target.closest(".suggestion-card");
      if (!card || isWaitingForResponse) return;
      const prompt = card.getAttribute("data-prompt");
      if (prompt) {
        sendMessage(prompt);
      }
    });
  }

  /* ------------------------------------------------------------------------
     Theme Management
     ------------------------------------------------------------------------ */

  function loadTheme() {
    const savedTheme = localStorage.getItem(STORAGE_KEYS.THEME);
    const theme = savedTheme === "light" ? "light" : "dark";
    document.documentElement.setAttribute("data-theme", theme);
  }

  function toggleTheme() {
    const current = document.documentElement.getAttribute("data-theme");
    const next = current === "light" ? "dark" : "light";
    document.documentElement.setAttribute("data-theme", next);
    localStorage.setItem(STORAGE_KEYS.THEME, next);
  }

  /* ------------------------------------------------------------------------
     Sidebar Navigation
     ------------------------------------------------------------------------ */

  function isMobileViewport() {
    return window.matchMedia("(max-width: 960px)").matches;
  }

  function toggleSidebar() {
    if (isMobileViewport()) {
      appShell.classList.toggle("sidebar-open");
    } else {
      appShell.classList.toggle("sidebar-collapsed");
    }
  }

  function closeMobileSidebar() {
    appShell.classList.remove("sidebar-open");
  }

  /* ------------------------------------------------------------------------
     Session & Storage Management
     ------------------------------------------------------------------------ */

  function createSessionId(preferDefault = false) {
    if (preferDefault) return "default";
    if (window.crypto && typeof window.crypto.randomUUID === "function") {
      return window.crypto.randomUUID();
    }
    return "session-" + Date.now() + "-" + Math.random().toString(36).slice(2, 8);
  }

  function createSessionObject(preferDefault = false) {
    return {
      id: createSessionId(preferDefault),
      title: "New Conversation",
      createdAt: Date.now(),
      updatedAt: Date.now(),
      messages: [],
    };
  }

  function loadSessions() {
    try {
      const raw = localStorage.getItem(STORAGE_KEYS.SESSIONS);
      const parsed = raw ? JSON.parse(raw) : [];
      sessions = Array.isArray(parsed) ? parsed.filter(isValidSession) : [];
    } catch {
      sessions = [];
    }

    const savedActiveId = localStorage.getItem(STORAGE_KEYS.ACTIVE_ID);
    const matching = sessions.find((s) => s.id === savedActiveId);

    if (matching) {
      activeSessionId = matching.id;
    } else if (sessions.length > 0) {
      activeSessionId = sessions[0].id;
    } else {
      const initialSession = createSessionObject(true);
      sessions = [initialSession];
      activeSessionId = initialSession.id;
      saveSessions();
    }
  }

  function isValidSession(session) {
    return (
      session &&
      typeof session.id === "string" &&
      typeof session.title === "string" &&
      Array.isArray(session.messages)
    );
  }

  function saveSessions() {
    try {
      localStorage.setItem(STORAGE_KEYS.SESSIONS, JSON.stringify(sessions));
      localStorage.setItem(STORAGE_KEYS.ACTIVE_ID, activeSessionId || "");
    } catch {
      // Ignore storage quota issues gracefully
    }
  }

  function getActiveSession() {
    return sessions.find((s) => s.id === activeSessionId) || null;
  }

  function startNewChat(focusInput = false) {
    if (isWaitingForResponse) return;

    const current = getActiveSession();
    // If current chat is already empty, just keep it active instead of creating duplicates
    if (current && current.messages.length === 0) {
      closeMobileSidebar();
      if (focusInput) messageInput.focus();
      return;
    }

    const newSession = createSessionObject(false);
    sessions.unshift(newSession);
    activeSessionId = newSession.id;
    saveSessions();
    setConnectionStatus("ready", `Endpoint: ${API_URL}`);
    renderAll();
    closeMobileSidebar();

    if (focusInput) {
      messageInput.focus();
    }
  }

  function selectSession(sessionId) {
    if (isWaitingForResponse || sessionId === activeSessionId) {
      closeMobileSidebar();
      return;
    }
    const target = sessions.find((s) => s.id === sessionId);
    if (!target) return;

    activeSessionId = target.id;
    saveSessions();
    setConnectionStatus("ready", `Endpoint: ${API_URL}`);
    renderAll();
    closeMobileSidebar();
    messageInput.focus();
  }

  function deleteSession(sessionId) {
    if (isWaitingForResponse) return;

    sessions = sessions.filter((s) => s.id !== sessionId);

    if (sessions.length === 0) {
      const fresh = createSessionObject(true);
      sessions = [fresh];
      activeSessionId = fresh.id;
    } else if (activeSessionId === sessionId) {
      activeSessionId = sessions[0].id;
    }

    saveSessions();
    renderAll();
  }

  function clearAllHistory() {
    if (isWaitingForResponse) return;
    const fresh = createSessionObject(true);
    sessions = [fresh];
    activeSessionId = fresh.id;
    saveSessions();
    renderAll();
    closeMobileSidebar();
    messageInput.focus();
  }

  /* ------------------------------------------------------------------------
     API Communication
     ------------------------------------------------------------------------ */

  function handleFormSubmit(event) {
    event.preventDefault();
    if (isWaitingForResponse) return;

    const text = messageInput.value.trim();
    if (!text) return;

    sendMessage(text);
  }

  async function sendMessage(questionText, options = {}) {
    const { skipUserAppend = false } = options;
    const session = getActiveSession();
    if (!session || isWaitingForResponse) return;

    const trimmed = questionText.trim();
    if (!trimmed) return;

    if (!skipUserAppend) {
      const userMsg = {
        role: "user",
        text: trimmed,
        timestamp: Date.now(),
      };
      session.messages.push(userMsg);
      if (session.messages.length === 1) {
        session.title = generateChatTitle(trimmed);
      }
      session.updatedAt = Date.now();
      saveSessions();

      messageInput.value = "";
      autoResizeTextarea();
      renderChatArea();
      renderSidebarHistory();
      renderHeader();
    }

    setBusyState(true);
    const loadingNode = appendLoadingBubble();
    scrollToBottom();

    try {
      const response = await fetch(API_URL, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
        },
        body: JSON.stringify({
          message: trimmed,
          session_id: session.id,
        }),
      });

      if (!response.ok) {
        let detail = "";
        try {
          const errBody = await response.json();
          if (errBody && errBody.detail) {
            detail = `: ${errBody.detail}`;
          }
        } catch {
          // Ignore non-JSON error body
        }
        throw new Error(`Server returned HTTP ${response.status}${detail}`);
      }

      const data = await response.json();
      if (!data || typeof data.answer !== "string") {
        throw new Error("Unexpected response format from backend.");
      }

      loadingNode.remove();

      const botMsg = {
        role: "bot",
        text: data.answer,
        timestamp: Date.now(),
      };
      session.messages.push(botMsg);
      session.updatedAt = Date.now();
      saveSessions();

      appendMessageBubble(botMsg);
      renderSidebarHistory();
      setConnectionStatus("ready", `Endpoint: ${API_URL}`);
    } catch (error) {
      loadingNode.remove();
      const friendlyMessage = formatNetworkError(error);
      appendErrorBubble(friendlyMessage, trimmed);
      setConnectionStatus("error", "Backend unreachable");
    } finally {
      setBusyState(false);
      scrollToBottom();
      messageInput.focus();
    }
  }

  function formatNetworkError(error) {
    if (window.location.protocol === "file:" && !API_BASE_URL) {
      return (
        "This page was opened as a local file (file://). Serve the site over HTTPS/HTTP " +
        "or configure API_BASE_URL in script.js to point to your deployed HTTPS backend."
      );
    }
    if (error instanceof TypeError) {
      return (
        `Unable to reach the backend at ${API_URL}. ` +
        "Verify the FastAPI server is online and that your hosting proxy or CORS configuration allows this request."
      );
    }
    return error && error.message ? error.message : "An unexpected error occurred while contacting the server.";
  }

  function setBusyState(busy) {
    isWaitingForResponse = busy;
    sendBtn.disabled = busy || !messageInput.value.trim();
    if (busy) {
      setConnectionStatus("busy", "Generating answer...");
    }
  }

  function setConnectionStatus(state, label) {
    connectionStatus.classList.remove("is-busy", "is-error");
    if (state === "busy") {
      connectionStatus.classList.add("is-busy");
    } else if (state === "error") {
      connectionStatus.classList.add("is-error");
    }
    connectionStatusText.textContent = label;
  }

  /* ------------------------------------------------------------------------
     Rendering Functions
     ------------------------------------------------------------------------ */

  function renderAll() {
    renderHeader();
    renderSidebarHistory();
    renderChatArea();
  }

  function renderHeader() {
    const session = getActiveSession();
    if (!session) return;

    chatTitle.textContent = session.title;
    const shortId =
      session.id === "default"
        ? "default"
        : session.id.length > 12
          ? `${session.id.slice(0, 8)}...`
          : session.id;
    sessionBadge.textContent = `Session: ${shortId}`;
    sessionBadge.title = `Active session_id: ${session.id}`;
  }

  function renderSidebarHistory() {
    const savedChats = sessions.filter((s) => s.messages.length > 0);
    historyList.innerHTML = "";

    const hasSaved = savedChats.length > 0;
    historyEmpty.hidden = hasSaved;
    clearHistoryBtn.hidden = !hasSaved;

    savedChats.forEach((session) => {
      const li = document.createElement("li");
      li.className = "history-item" + (session.id === activeSessionId ? " active" : "");

      const selectBtn = document.createElement("button");
      selectBtn.type = "button";
      selectBtn.className = "history-select-btn";
      selectBtn.addEventListener("click", () => selectSession(session.id));

      const iconWrap = document.createElement("span");
      iconWrap.className = "history-item-icon";
      iconWrap.setAttribute("aria-hidden", "true");
      iconWrap.innerHTML =
        '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M21 15a2 2 0 0 1-2 2H7l-4 4V5a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2z"></path></svg>';

      const meta = document.createElement("span");
      meta.className = "history-item-meta";

      const titleSpan = document.createElement("span");
      titleSpan.className = "history-item-title";
      titleSpan.textContent = session.title;

      const subSpan = document.createElement("span");
      subSpan.className = "history-item-sub";
      const count = session.messages.length;
      subSpan.textContent = `${count} ${count === 1 ? "message" : "messages"} · ${formatRelativeTime(session.updatedAt)}`;

      meta.appendChild(titleSpan);
      meta.appendChild(subSpan);
      selectBtn.appendChild(iconWrap);
      selectBtn.appendChild(meta);

      const deleteBtn = document.createElement("button");
      deleteBtn.type = "button";
      deleteBtn.className = "history-delete-btn";
      deleteBtn.setAttribute("aria-label", `Delete chat ${session.title}`);
      deleteBtn.title = "Delete chat";
      deleteBtn.innerHTML =
        '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><polyline points="3 6 5 6 21 6"></polyline><path d="M19 6l-1 14a2 2 0 0 1-2 2H8a2 2 0 0 1-2-2L5 6"></path><path d="M10 11v6"></path><path d="M14 11v6"></path></svg>';
      deleteBtn.addEventListener("click", (event) => {
        event.stopPropagation();
        deleteSession(session.id);
      });

      li.appendChild(selectBtn);
      li.appendChild(deleteBtn);
      historyList.appendChild(li);
    });
  }

  function renderChatArea() {
    const session = getActiveSession();
    messagesContainer.innerHTML = "";

    if (!session || session.messages.length === 0) {
      welcomeScreen.hidden = false;
      messagesContainer.hidden = true;
      return;
    }

    welcomeScreen.hidden = true;
    messagesContainer.hidden = false;

    session.messages.forEach((msg) => {
      appendMessageBubble(msg);
    });

    scrollToBottom();
  }

  function appendMessageBubble(msg) {
    welcomeScreen.hidden = true;
    messagesContainer.hidden = false;

    const row = document.createElement("article");
    row.className = `message-row ${msg.role}`;

    const avatar = document.createElement("div");
    avatar.className = "message-avatar";
    avatar.setAttribute("aria-hidden", "true");
    if (msg.role === "user") {
      avatar.textContent = "You";
    } else {
      avatar.innerHTML =
        '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M12 3l1.9 5.8a2 2 0 0 0 1.3 1.3L21 12l-5.8 1.9a2 2 0 0 0-1.3 1.3L12 21l-1.9-5.8a2 2 0 0 0-1.3-1.3L3 12l5.8-1.9a2 2 0 0 0 1.3-1.3L12 3z"></path></svg>';
    }

    const column = document.createElement("div");
    column.className = "message-column";

    const bubble = document.createElement("div");
    bubble.className = "message-bubble";

    if (msg.role === "user") {
      bubble.textContent = msg.text;
    } else {
      const contentDiv = document.createElement("div");
      contentDiv.className = "bubble-content";
      contentDiv.innerHTML = formatAssistantText(msg.text);
      bubble.appendChild(contentDiv);
    }

    const footer = document.createElement("div");
    footer.className = "message-footer";

    const timeSpan = document.createElement("span");
    timeSpan.textContent = formatClockTime(msg.timestamp);
    footer.appendChild(timeSpan);

    if (msg.role === "bot") {
      const copyBtn = document.createElement("button");
      copyBtn.type = "button";
      copyBtn.className = "bubble-action-btn";
      copyBtn.title = "Copy response";
      copyBtn.innerHTML =
        '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><rect x="9" y="9" width="13" height="13" rx="2" ry="2"></rect><path d="M5 15H4a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h9a2 2 0 0 1 2 2v1"></path></svg><span>Copy</span>';
      copyBtn.addEventListener("click", () => copyTextToClipboard(msg.text, copyBtn));
      footer.appendChild(copyBtn);
    }

    column.appendChild(bubble);
    column.appendChild(footer);

    row.appendChild(avatar);
    row.appendChild(column);
    messagesContainer.appendChild(row);
    return row;
  }

  function appendLoadingBubble() {
    welcomeScreen.hidden = true;
    messagesContainer.hidden = false;

    const row = document.createElement("div");
    row.className = "message-row bot";
    row.setAttribute("aria-label", "Chatbot is generating an answer");

    const avatar = document.createElement("div");
    avatar.className = "message-avatar";
    avatar.setAttribute("aria-hidden", "true");
    avatar.innerHTML =
      '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M12 3l1.9 5.8a2 2 0 0 0 1.3 1.3L21 12l-5.8 1.9a2 2 0 0 0-1.3 1.3L12 21l-1.9-5.8a2 2 0 0 0-1.3-1.3L3 12l5.8-1.9a2 2 0 0 0 1.3-1.3L12 3z"></path></svg>';

    const column = document.createElement("div");
    column.className = "message-column";

    const bubble = document.createElement("div");
    bubble.className = "message-bubble loading-bubble";
    bubble.innerHTML =
      '<div class="typing-dots" aria-hidden="true"><span></span><span></span><span></span></div>' +
      '<span class="loading-label">Searching knowledge &amp; drafting answer...</span>';

    column.appendChild(bubble);
    row.appendChild(avatar);
    row.appendChild(column);
    messagesContainer.appendChild(row);
    return row;
  }

  function appendErrorBubble(errorText, retryQuestion) {
    const row = document.createElement("div");
    row.className = "message-row bot is-error";

    const avatar = document.createElement("div");
    avatar.className = "message-avatar";
    avatar.setAttribute("aria-hidden", "true");
    avatar.innerHTML =
      '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="10"></circle><line x1="12" y1="8" x2="12" y2="12"></line><line x1="12" y1="16" x2="12.01" y2="16"></line></svg>';

    const column = document.createElement("div");
    column.className = "message-column";

    const bubble = document.createElement("div");
    bubble.className = "message-bubble";

    const msgPara = document.createElement("p");
    msgPara.textContent = errorText;
    bubble.appendChild(msgPara);

    if (retryQuestion) {
      const retryBtn = document.createElement("button");
      retryBtn.type = "button";
      retryBtn.className = "retry-btn";
      retryBtn.textContent = "Retry request";
      retryBtn.addEventListener("click", () => {
        if (isWaitingForResponse) return;
        row.remove();
        sendMessage(retryQuestion, { skipUserAppend: true });
      });
      bubble.appendChild(retryBtn);
    }

    column.appendChild(bubble);
    row.appendChild(avatar);
    row.appendChild(column);
    messagesContainer.appendChild(row);
  }

  /* ------------------------------------------------------------------------
     Helpers & Safe Text Formatting
     ------------------------------------------------------------------------ */

  function autoResizeTextarea() {
    messageInput.style.height = "auto";
    messageInput.style.height = Math.min(messageInput.scrollHeight, 160) + "px";
  }

  function updateComposerState() {
    sendBtn.disabled = isWaitingForResponse || !messageInput.value.trim();
  }

  function scrollToBottom() {
    requestAnimationFrame(() => {
      chatViewport.scrollTop = chatViewport.scrollHeight;
    });
  }

  function generateChatTitle(text) {
    const cleaned = text.replace(/\s+/g, " ").trim();
    return cleaned.length > 42 ? cleaned.slice(0, 42) + "..." : cleaned;
  }

  function formatClockTime(timestamp) {
    if (!timestamp) return "";
    try {
      return new Date(timestamp).toLocaleTimeString([], {
        hour: "2-digit",
        minute: "2-digit",
      });
    } catch {
      return "";
    }
  }

  function formatRelativeTime(timestamp) {
    if (!timestamp) return "Just now";
    const diffSec = Math.max(0, Math.floor((Date.now() - timestamp) / 1000));
    if (diffSec < 60) return "Just now";
    const diffMin = Math.floor(diffSec / 60);
    if (diffMin < 60) return `${diffMin}m ago`;
    const diffHr = Math.floor(diffMin / 60);
    if (diffHr < 24) return `${diffHr}h ago`;
    return new Date(timestamp).toLocaleDateString();
  }

  async function copyTextToClipboard(text, buttonEl) {
    try {
      await navigator.clipboard.writeText(text);
      const label = buttonEl.querySelector("span");
      buttonEl.classList.add("copied");
      if (label) label.textContent = "Copied";
      setTimeout(() => {
        buttonEl.classList.remove("copied");
        if (label) label.textContent = "Copy";
      }, 1600);
    } catch {
      // Clipboard API unavailable
    }
  }

  function escapeHtml(str) {
    return str
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;")
      .replace(/'/g, "&#39;");
  }

  function formatInlineMarkdown(escapedLine) {
    return escapedLine
      .replace(/`([^`]+)`/g, "<code>$1</code>")
      .replace(/\*\*([^*]+)\*\*/g, "<strong>$1</strong>")
      .replace(/\*([^*]+)\*/g, "<em>$1</em>");
  }

  function formatAssistantText(rawText) {
    const safe = escapeHtml(rawText || "");
    const lines = safe.split(/\r?\n/);
    const htmlParts = [];
    let inUl = false;
    let inOl = false;

    const closeLists = () => {
      if (inUl) {
        htmlParts.push("</ul>");
        inUl = false;
      }
      if (inOl) {
        htmlParts.push("</ol>");
        inOl = false;
      }
    };

    for (const rawLine of lines) {
      const line = rawLine.trim();

      if (!line) {
        closeLists();
        continue;
      }

      if (/^#{1,3}\s+/.test(line)) {
        closeLists();
        const headingText = line.replace(/^#{1,3}\s+/, "");
        htmlParts.push(`<h3>${formatInlineMarkdown(headingText)}</h3>`);
        continue;
      }

      if (/^[-*•]\s+/.test(line)) {
        if (inOl) {
          htmlParts.push("</ol>");
          inOl = false;
        }
        if (!inUl) {
          htmlParts.push("<ul>");
          inUl = true;
        }
        htmlParts.push(`<li>${formatInlineMarkdown(line.replace(/^[-*•]\s+/, ""))}</li>`);
        continue;
      }

      if (/^\d+\.\s+/.test(line)) {
        if (inUl) {
          htmlParts.push("</ul>");
          inUl = false;
        }
        if (!inOl) {
          htmlParts.push("<ol>");
          inOl = true;
        }
        htmlParts.push(`<li>${formatInlineMarkdown(line.replace(/^\d+\.\s+/, ""))}</li>`);
        continue;
      }

      closeLists();
      htmlParts.push(`<p>${formatInlineMarkdown(line)}</p>`);
    }

    closeLists();
    return htmlParts.join("");
  }

  document.addEventListener("DOMContentLoaded", init);
})();

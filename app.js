(() => {
  const STORAGE_SESSION_KEY = 'reynex_active_session_id';

  const state = {
    sessionId:
      window.currentSessionId ||
      window.activeSessionId ||
      localStorage.getItem(STORAGE_SESSION_KEY) ||
      '',
    sessions: [],
    messages: [],
    sending: false
  };

  function setActiveSession(id) {
    state.sessionId = id ? String(id) : '';
    window.currentSessionId = state.sessionId;
    window.activeSessionId = state.sessionId;
    if (state.sessionId) {
      localStorage.setItem(STORAGE_SESSION_KEY, state.sessionId);
    } else {
      localStorage.removeItem(STORAGE_SESSION_KEY);
    }
  }

  function escapeHtml(str = '') {
    return String(str)
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;');
  }

  function formatInlineMarkdown(text = '') {
    let html = escapeHtml(text);

    html = html.replace(/!\[([^\]]*)\]\(([^)]+)\)/g, (_m, alt, url) => {
      const safeUrl = escapeHtml(url);
      const safeAlt = escapeHtml(alt || 'Picha iliyotengenezwa na Reynex AI');
      return `<div class="rx-img-box"><img src="${safeUrl}" alt="${safeAlt}" loading="lazy" /></div>`;
    });

    html = html.replace(/\[([^\]]+)\]\((https?:\/\/[^\s)]+)\)/g, (_m, label, url) => {
      return `<a href="${escapeHtml(url)}" target="_blank" rel="noopener noreferrer" class="rx-link">${escapeHtml(label)}</a>`;
    });

    html = html.replace(/\*\*([^*]+)\*\*/g, '<strong>$1</strong>');
    html = html.replace(/`([^`\n]+)`/g, '<code class="rx-inline-code">$1</code>');
    html = html.replace(/\n/g, '<br>');
    return html;
  }

  function formatMessageContent(rawContent = '') {
    const content = String(rawContent ?? '');
    const parts = content.split(/```([a-zA-Z0-9_-]*)\n?([\s\S]*?)```/g);

    if (parts.length === 1) {
      return `<div class="rx-prose">${formatInlineMarkdown(content)}</div>`;
    }

    let html = '';
    for (let i = 0; i < parts.length; i += 3) {
      const textPart = parts[i] || '';
      if (textPart.trim()) {
        html += `<div class="rx-prose">${formatInlineMarkdown(textPart.trim())}</div>`;
      }
      if (i + 2 < parts.length) {
        const lang = escapeHtml((parts[i + 1] || 'code').trim() || 'code');
        const codeBody = parts[i + 2] || '';
        html += `
          <div class="rx-code-block">
            <div class="rx-code-head">
              <span class="rx-code-lang">${lang}</span>
              <button type="button" class="rx-copy-btn" data-copy-code="1">Copy</button>
            </div>
            <pre><code>${escapeHtml(codeBody)}</code></pre>
          </div>
        `;
      }
    }
    return html;
  }

  function getElements() {
    const messagesContainer =
      document.querySelector('#messages, #chatMessages, .messages, .chat-messages, [data-messages]') ||
      document.querySelector('main');

    const sessionsContainer =
      document.querySelector(
        '#sessionsList, #recentSessions, .sessions-list, .recent-sessions, [data-sessions]'
      ) || null;

    const inputEl =
      document.querySelector(
        '#promptInput, #messageInput, #chatInput, textarea, input[type="text"]:not([readonly])'
      ) || null;

    const sendBtn =
      document.querySelector('#sendBtn, #submitBtn, button[type="submit"], [data-send]') || null;

    const modeSelect =
      document.querySelector('#modeSelect, #modelMode, select[name="mode"], [data-mode]') || null;

    const titleEl =
      document.querySelector('#sessionTitle, #currentSessionTitle, .session-title') || null;

    const newBtn =
      document.querySelector('#newChatBtn, #newSessionBtn, [data-new-session]') ||
      Array.from(document.querySelectorAll('button')).find((b) =>
        /^\s*(\+\s*new|new\s*session|new\s*chat)\s*$/i.test(b.textContent || '')
      ) ||
      null;

    const resetBtn =
      document.querySelector('#resetBtn, #clearBtn, [data-reset]') ||
      Array.from(document.querySelectorAll('button')).find((b) =>
        /^\s*reset\s*$/i.test(b.textContent || '')
      ) ||
      null;

    return {
      messagesContainer,
      sessionsContainer,
      inputEl,
      sendBtn,
      modeSelect,
      titleEl,
      newBtn,
      resetBtn
    };
  }

  function getSelectedMode() {
    const { modeSelect } = getElements();
    const raw = String(modeSelect?.value || window.reynexMode || 'auto').toLowerCase();
    if (raw.includes('code')) return 'code';
    if (raw.includes('pro')) return 'pro';
    return 'auto';
  }

  function setSessionTitle(title) {
    const { titleEl } = getElements();
    if (titleEl) {
      titleEl.textContent = title || 'New session';
    }
  }

  function renderSessions(sessions = []) {
    state.sessions = Array.isArray(sessions) ? sessions : [];
    const { sessionsContainer } = getElements();
    if (!sessionsContainer) return;

    if (!state.sessions.length) {
      sessionsContainer.innerHTML = `<div class="rx-empty-sessions">Hakuna mazungumzo ya hivi karibuni bado.</div>`;
      return;
    }

    sessionsContainer.innerHTML = state.sessions
      .map((s) => {
        const sid = String(s.id);
        const isActive = sid === state.sessionId;
        const title = s.title || 'New session';
        return `
          <button
            type="button"
            class="rx-recent-item ${isActive ? 'is-active' : ''}"
            data-session-id="${escapeHtml(sid)}"
            title="${escapeHtml(title)}"
          >
            <span class="rx-recent-dot"></span>
            <span class="rx-recent-title">${escapeHtml(title)}</span>
          </button>
        `;
      })
      .join('');
  }

  function renderMessages(messages = [], { thinking = false } = {}) {
    state.messages = Array.isArray(messages) ? messages : [];
    const { messagesContainer } = getElements();
    if (!messagesContainer) return;

    messagesContainer.classList.add('rx-gpt-stream');

    if (!state.messages.length && !thinking) {
      messagesContainer.innerHTML = `
        <div class="rx-gpt-row rx-gpt-assistant">
          <div class="rx-gpt-inner">
            <div class="rx-gpt-avatar">RX</div>
            <div class="rx-gpt-body">
              <div class="rx-gpt-role">Reynex AI</div>
              <div class="rx-gpt-content">
                <div class="rx-prose">Karibu kwenye <strong>Reynex AI</strong>. Uliza chochote au andika <code>/img maelezo ya picha</code> kutengeneza picha.</div>
              </div>
            </div>
          </div>
        </div>
      `;
      return;
    }

    const rowsHtml = state.messages.map((m) => {
      const role = m.role === 'assistant' ? 'assistant' : 'user';
      const label = role === 'assistant' ? 'Reynex AI' : 'Wewe';
      const avatar = role === 'assistant' ? 'RX' : 'W';
      return `
        <div class="rx-gpt-row rx-gpt-${role}">
          <div class="rx-gpt-inner">
            <div class="rx-gpt-avatar">${avatar}</div>
            <div class="rx-gpt-body">
              <div class="rx-gpt-role">${label}</div>
              <div class="rx-gpt-content">${formatMessageContent(m.content || '')}</div>
            </div>
          </div>
        </div>
      `;
    });

    if (thinking) {
      rowsHtml.push(`
        <div class="rx-gpt-row rx-gpt-assistant rx-thinking-row">
          <div class="rx-gpt-inner">
            <div class="rx-gpt-avatar">RX</div>
            <div class="rx-gpt-body">
              <div class="rx-gpt-role">Reynex AI</div>
              <div class="rx-gpt-content">
                <div class="rx-prose">Inafikiri...</div>
              </div>
            </div>
          </div>
        </div>
      `);
    }

    messagesContainer.innerHTML = rowsHtml.join('');
    messagesContainer.scrollTop = messagesContainer.scrollHeight;
  }

  async function fetchSessionsList() {
    try {
      const res = await fetch('/api/sessions');
      if (!res.ok) return;
      const data = await res.json();
      renderSessions(data.sessions || []);
    } catch (err) {
      console.error('Failed to load sessions:', err);
    }
  }

  async function loadSessionConversation(sessionId) {
    if (!sessionId) return;
    setActiveSession(sessionId);
    renderSessions(state.sessions);

    try {
      const res = await fetch(`/api/sessions/${encodeURIComponent(sessionId)}/messages`);
      if (!res.ok) return;
      const data = await res.json();
      if (data.session?.title) {
        setSessionTitle(data.session.title);
      }
      renderMessages(data.messages || []);
      await fetchSessionsList();
    } catch (err) {
      console.error('Failed to open session:', err);
    }
  }

  async function startNewSession() {
    setActiveSession('');
    setSessionTitle('New session');
    renderMessages([]);
    renderSessions(state.sessions);
    const { inputEl } = getElements();
    if (inputEl) inputEl.focus();
  }

  async function sendMessage() {
    if (state.sending) return;
    const { inputEl, sendBtn } = getElements();
    if (!inputEl) return;

    const text = String(inputEl.value || '').trim();
    if (!text) return;

    state.sending = true;
    if (sendBtn) sendBtn.disabled = true;

    inputEl.value = '';
    if (inputEl.tagName === 'TEXTAREA') {
      inputEl.style.height = '';
    }

    const optimisticMessages = [
      ...state.messages,
      { id: `tmp_${Date.now()}`, role: 'user', content: text }
    ];
    renderMessages(optimisticMessages, { thinking: true });

    try {
      const res = await fetch('/api/chat', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          message: text,
          mode: getSelectedMode(),
          sessionId: state.sessionId || undefined
        })
      });

      const rawText = await res.text();
      let data = {};
      try {
        data = JSON.parse(rawText);
      } catch {
        throw new Error(
          `Server imerudisha HTML/maandishi badala ya JSON (status ${res.status}). Hakikisha server inafanya kazi vizuri.`
        );
      }

      if (!res.ok) {
        throw new Error(data.error || `Hitilafu ya server (status ${res.status}).`);
      }

      if (data.sessionId) {
        setActiveSession(data.sessionId);
      }
      if (data.session?.title) {
        setSessionTitle(data.session.title);
      }

      if (Array.isArray(data.messages) && data.messages.length) {
        renderMessages(data.messages);
      } else {
        renderMessages([
          ...optimisticMessages,
          { id: `ai_${Date.now()}`, role: 'assistant', content: data.reply || '' }
        ]);
      }

      await fetchSessionsList();
    } catch (err) {
      renderMessages([
        ...optimisticMessages,
        {
          id: `err_${Date.now()}`,
          role: 'assistant',
          content: `**Hitilafu:** ${err.message || 'Imeshindikana kutuma ujumbe.'}`
        }
      ]);
    } finally {
      state.sending = false;
      if (sendBtn) sendBtn.disabled = false;
      if (inputEl) inputEl.focus();
    }
  }

  function bindEvents() {
    const { inputEl, sendBtn, newBtn, resetBtn } = getElements();

    if (sendBtn) {
      sendBtn.addEventListener('click', (e) => {
        e.preventDefault();
        sendMessage();
      });
    }

    if (inputEl) {
      inputEl.addEventListener('keydown', (e) => {
        if (e.key === 'Enter' && !e.shiftKey) {
          e.preventDefault();
          sendMessage();
        }
      });
    }

    if (newBtn) {
      newBtn.addEventListener('click', (e) => {
        e.preventDefault();
        startNewSession();
      });
    }

    if (resetBtn) {
      resetBtn.addEventListener('click', (e) => {
        e.preventDefault();
        startNewSession();
      });
    }

    document.addEventListener('click', (e) => {
      const sessionItem = e.target.closest('[data-session-id]');
      if (sessionItem) {
        const sid = sessionItem.getAttribute('data-session-id');
        if (sid) {
          e.preventDefault();
          loadSessionConversation(sid);
        }
        return;
      }

      const copyBtn = e.target.closest('[data-copy-code]');
      if (copyBtn) {
        const codeEl = copyBtn.closest('.rx-code-block')?.querySelector('code');
        const codeStr = codeEl ? codeEl.innerText : '';
        if (codeStr && navigator.clipboard) {
          navigator.clipboard.writeText(codeStr).then(() => {
            const oldText = copyBtn.textContent;
            copyBtn.textContent = 'Copied';
            setTimeout(() => {
              copyBtn.textContent = oldText || 'Copy';
            }, 1300);
          });
        }
      }
    });
  }

  async function init() {
    bindEvents();
    await fetchSessionsList();

    if (state.sessionId) {
      const exists = state.sessions.some((s) => String(s.id) === state.sessionId);
      if (exists) {
        await loadSessionConversation(state.sessionId);
        return;
      }
    }

    if (state.sessions.length > 0) {
      await loadSessionConversation(state.sessions[0].id);
    } else {
      renderMessages([]);
    }
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', init);
  } else {
    init();
  }
})();
(() => {
  const chatWindow = document.getElementById('chatWindow');
  const textInput = document.getElementById('textInput');
  const btnSend = document.getElementById('btnSend');
  const btnRecord = document.getElementById('btnRecord');
  const btnUpload = document.getElementById('btnUpload');
  const statusLine = document.getElementById('statusLine');
  const webhookInput = document.getElementById('webhookUrl');
  const btnResetSession = document.getElementById('btnResetSession');
  const btnOpenTerminal = document.getElementById('btnOpenTerminal');
  const btnWebhookSave = document.getElementById('btnWebhookSave');
  const fileInput = document.getElementById('fileInput');
  const profileEnabled = document.getElementById('profileEnabled');
  const profileStrictGrounding = document.getElementById('profileStrictGrounding');
  const profileTool = document.getElementById('profileTool');
  const profileModel = document.getElementById('profileModel');
  const profileOrchestratorMode = document.getElementById('profileOrchestratorMode');
  const profileVerifyOnComplex = document.getElementById('profileVerifyOnComplex');
  const profileFallbackToCodex = document.getElementById('profileFallbackToCodex');
  const profileFallbackCodexModel = document.getElementById('profileFallbackCodexModel');
  const profileAgentPresetId = document.getElementById('profileAgentPresetId');
  const profileCliProfileId = document.getElementById('profileCliProfileId');
  const btnProfileReload = document.getElementById('btnProfileReload');
  const btnProfileSave = document.getElementById('btnProfileSave');
  const profileStatus = document.getElementById('profileStatus');
  const terminalModeToggle = document.getElementById('terminalModeToggle');
  const modeBadge = document.getElementById('modeBadge');
  const agentWebhookSection = document.getElementById('agentWebhookSection');
  const agentSettings = document.getElementById('agentSettings');
  const chatShell = document.getElementById('chatShell');
  const terminalShell = document.getElementById('terminalShell');
  const terminalOutput = document.getElementById('terminalOutput');
  const terminalStatusLine = document.getElementById('terminalStatusLine');
  const terminalForm = document.getElementById('terminalForm');
  const terminalInput = document.getElementById('terminalInput');
  const btnSendTerminal = document.getElementById('btnSendTerminal');
  const btnStartWorkspace = document.getElementById('btnStartWorkspace');
  const btnStartRoot = document.getElementById('btnStartRoot');
  const btnStopTerminal = document.getElementById('btnStopTerminal');
  const btnCtrlCTerminal = document.getElementById('btnCtrlCTerminal');
  const btnClearTerminal = document.getElementById('btnClearTerminal');
  const terminalEnabledChip = document.getElementById('terminalEnabledChip');
  const terminalSessionChip = document.getElementById('terminalSessionChip');
  const terminalCwdChip = document.getElementById('terminalCwdChip');

  const CHAT_SESSION_KEY = 'vendroom.aichat.sessionId';
  const WEBHOOK_KEY = 'vendroom.aichat.webhook';
  const UI_MODE_KEY = 'vendroom.agent.uiMode';
  const INLINE_TERMINAL_ENABLED = false;
  const DEFAULT_WEBHOOK = `${window.location.origin}/aichat/webhook`;
  const LEGACY_WEBHOOKS = new Set([
    'https://n8n.vendroom.ru/webhook/vendroom-agent-v2',
    'https://n8n.vendroom.ru/webhook/vendroom-aichat'
  ]);
  const fallbackStorage = new Map();
  const searchParams = new URLSearchParams(window.location.search || '');

  function getStoredValue(key) {
    if (!key) return null;
    try {
      return localStorage.getItem(key);
    } catch (_) {
      return fallbackStorage.get(key) || null;
    }
  }

  function setStoredValue(key, value) {
    if (!key) return;
    try {
      localStorage.setItem(key, value);
    } catch (_) {
      fallbackStorage.set(key, value);
    }
  }

  function removeStoredValue(key) {
    if (!key) return;
    try {
      localStorage.removeItem(key);
    } catch (_) {
      fallbackStorage.delete(key);
    }
  }

  function generateSessionId() {
    const cryptoApi = globalThis.crypto;
    if (cryptoApi && typeof cryptoApi.randomUUID === 'function') {
      return cryptoApi.randomUUID();
    }
    return `sess-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`;
  }

  function normalizeUiMode(raw) {
    if (!INLINE_TERMINAL_ENABLED) return 'chat';
    return String(raw || '').trim().toLowerCase() === 'terminal' ? 'terminal' : 'chat';
  }

  let chatSessionId = getStoredValue(CHAT_SESSION_KEY) || generateSessionId();
  setStoredValue(CHAT_SESSION_KEY, chatSessionId);

  let currentMode = normalizeUiMode(searchParams.get('mode') || getStoredValue(UI_MODE_KEY) || 'chat');
  let terminalSessionId = null;
  let terminalCursor = 0;
  let terminalPollTimer = null;
  let terminalFeatureEnabled = false;

  if (webhookInput) {
    const storedWebhook = getStoredValue(WEBHOOK_KEY);
    if (storedWebhook && LEGACY_WEBHOOKS.has(storedWebhook.trim())) {
      removeStoredValue(WEBHOOK_KEY);
    }
    webhookInput.value = getStoredValue(WEBHOOK_KEY) || DEFAULT_WEBHOOK;
    webhookInput.addEventListener('change', () => {
      const url = webhookInput.value.trim();
      if (!url) {
        removeStoredValue(WEBHOOK_KEY);
        return;
      }
      try {
        new URL(url, window.location.origin);
        setStoredValue(WEBHOOK_KEY, url);
        setStatus('Webhook сохранен');
      } catch (_) {
        setStatus('Некорректный URL', true);
      }
    });
  }

  function requireWebhook() {
    const url = webhookInput ? webhookInput.value.trim() : DEFAULT_WEBHOOK;
    if (!url) {
      setStatus('Сначала укажите URL webhook.', true);
      return null;
    }
    try {
      new URL(url, window.location.origin);
      return url;
    } catch (_) {
      setStatus('Некорректный URL.', true);
      return null;
    }
  }

  function setStatus(message, isError = false) {
    if (!statusLine) return;
    statusLine.textContent = message || '';
    statusLine.style.color = isError ? '#ffbcbc' : '#9aa3b5';
  }

  function setProfileStatus(message, isError = false) {
    if (!profileStatus) return;
    profileStatus.textContent = message || '';
    profileStatus.style.color = isError ? '#ffbcbc' : '#9aa3b5';
  }

  function setTerminalStatus(message, isError = false) {
    if (!terminalStatusLine) return;
    terminalStatusLine.textContent = message || '';
    terminalStatusLine.style.color = isError ? '#ffbcbc' : '#9aa3b5';
  }

  function appendMessage(role, text, options = {}) {
    if (!chatWindow) return null;
    const bubble = document.createElement('div');
    bubble.className = ['chat-msg', role].filter(Boolean).join(' ');
    if (text) {
      const textNode = document.createElement('div');
      textNode.className = 'msg-text';
      if (role === 'bot' || role === 'bot rich') {
        renderBotText(textNode, text);
      } else {
        textNode.textContent = text;
      }
      bubble.appendChild(textNode);
    }
    const attachments = Array.isArray(options.attachments) ? options.attachments.filter(Boolean) : [];
    if (attachments.length) {
      const list = document.createElement('div');
      list.className = 'chat-attachments';
      renderAttachments(list, attachments);
      bubble.appendChild(list);
    }
    chatWindow.appendChild(bubble);
    chatWindow.scrollTop = chatWindow.scrollHeight;
    return bubble;
  }

  function hasProfileEditor() {
    return Boolean(
      profileEnabled &&
      profileStrictGrounding &&
      profileTool &&
      profileModel &&
      profileOrchestratorMode &&
      profileVerifyOnComplex &&
      profileFallbackToCodex &&
      profileFallbackCodexModel &&
      profileAgentPresetId &&
      profileCliProfileId &&
      btnProfileReload &&
      btnProfileSave &&
      profileStatus
    );
  }

  function hasInlineTerminal() {
    if (!INLINE_TERMINAL_ENABLED) return false;
    return Boolean(
      terminalShell &&
      terminalOutput &&
      terminalStatusLine &&
      terminalForm &&
      terminalInput &&
      btnSendTerminal &&
      btnStartWorkspace &&
      btnStartRoot &&
      btnStopTerminal &&
      btnCtrlCTerminal &&
      btnClearTerminal &&
      terminalEnabledChip &&
      terminalSessionChip &&
      terminalCwdChip
    );
  }

  function applyProfileToForm(profile = {}) {
    if (!hasProfileEditor()) return;
    profileEnabled.checked = profile.enabled !== false;
    profileStrictGrounding.checked = profile.strictGrounding !== false;
    profileTool.value = String(profile.tool || 'gemini').toLowerCase() === 'codex' ? 'codex' : 'gemini';
    profileModel.value = String(profile.model || 'auto');
    profileOrchestratorMode.value = ['quick', 'balanced', 'deep'].includes(String(profile.orchestratorMode || 'balanced'))
      ? String(profile.orchestratorMode || 'balanced')
      : 'balanced';
    profileVerifyOnComplex.checked = profile.verifyOnComplex !== false;
    profileFallbackToCodex.checked = profile.fallbackToCodex === true;
    profileFallbackCodexModel.value = String(profile.fallbackCodexModel || 'gpt-5.2-codex');
    profileAgentPresetId.value = String(profile.agentPresetId || '');
    profileCliProfileId.value = String(profile.cliProfileId || '');
  }

  function collectProfileFromForm() {
    return {
      enabled: profileEnabled.checked,
      strictGrounding: profileStrictGrounding.checked,
      tool: profileTool.value === 'codex' ? 'codex' : 'gemini',
      model: (profileModel.value || 'auto').trim() || 'auto',
      orchestratorMode: profileOrchestratorMode.value || 'balanced',
      verifyOnComplex: profileVerifyOnComplex.checked,
      fallbackToCodex: profileFallbackToCodex.checked,
      fallbackCodexModel: (profileFallbackCodexModel.value || 'gpt-5.2-codex').trim() || 'gpt-5.2-codex',
      agentPresetId: (profileAgentPresetId.value || '').trim(),
      cliProfileId: (profileCliProfileId.value || '').trim()
    };
  }

  async function fetchAgentProfile(method = 'GET', body = null) {
    const token = getStoredToken();
    if (!token) throw new Error('Не найден токен. Перелогиньтесь в кабинете.');
    const url = new URL(`${window.location.origin}/api/agent/profile`);
    url.searchParams.set('token', token);
    const options = {
      method,
      headers: { 'content-type': 'application/json' }
    };
    if (body && typeof body === 'object') {
      options.body = JSON.stringify({ ...body, token });
    }
    const res = await fetch(url.toString(), options);
    const text = await res.text();
    let data = null;
    try {
      data = text ? JSON.parse(text) : null;
    } catch (_) {
      data = null;
    }
    if (!res.ok) {
      throw new Error(data?.error || `HTTP ${res.status}`);
    }
    return data || {};
  }

  async function reloadAgentProfile() {
    if (!hasProfileEditor()) return;
    try {
      setProfileStatus('Загрузка настроек...');
      const data = await fetchAgentProfile('GET');
      applyProfileToForm(data.profile || {});
      setProfileStatus(`Настройки загружены (${data.source || 'default'}).`);
    } catch (error) {
      setProfileStatus(`Не удалось загрузить: ${error.message}`, true);
    }
  }

  async function saveAgentProfile() {
    if (!hasProfileEditor()) return;
    try {
      setProfileStatus('Сохранение...');
      btnProfileSave.disabled = true;
      const payload = collectProfileFromForm();
      const data = await fetchAgentProfile('PUT', payload);
      applyProfileToForm(data.profile || payload);
      setProfileStatus('Настройки сохранены.');
    } catch (error) {
      setProfileStatus(`Не удалось сохранить: ${error.message}`, true);
    } finally {
      btnProfileSave.disabled = false;
    }
  }

  function renderBotText(container, text) {
    const raw = String(text || '').replace(/\r\n/g, '\n').trim();
    if (!raw) {
      container.textContent = '';
      return;
    }
    const lines = raw.split('\n');
    const first = (lines[0] || '').trim();

    if (/^за период\b/i.test(first)) {
      renderSalesSummaryCard(container, lines);
      return;
    }

    const paragraphs = [];
    let listBuffer = [];
    let listType = null;

    function flushList() {
      if (!listBuffer.length) return;
      const list = document.createElement(listType === 'ol' ? 'ol' : 'ul');
      list.className = 'msg-list';
      listBuffer.forEach((item) => {
        const li = document.createElement('li');
        li.textContent = item;
        list.appendChild(li);
      });
      container.appendChild(list);
      listBuffer = [];
      listType = null;
    }

    function flushParagraphs() {
      if (!paragraphs.length) return;
      const p = document.createElement('p');
      p.className = 'msg-paragraph';
      p.textContent = paragraphs.join(' ');
      container.appendChild(p);
      paragraphs.length = 0;
    }

    lines.forEach((line) => {
      const trimmed = line.trim();
      if (!trimmed) {
        flushParagraphs();
        flushList();
        return;
      }
      const ordered = trimmed.match(/^\d+\.\s+(.+)/);
      const bullet = trimmed.match(/^[-*]\s+(.+)/);
      if (ordered) {
        flushParagraphs();
        if (listType && listType !== 'ol') flushList();
        listType = 'ol';
        listBuffer.push(ordered[1]);
        return;
      }
      if (bullet) {
        flushParagraphs();
        if (listType && listType !== 'ul') flushList();
        listType = 'ul';
        listBuffer.push(bullet[1]);
        return;
      }
      flushList();
      paragraphs.push(trimmed);
    });

    flushParagraphs();
    flushList();
  }

  function renderSalesSummaryCard(container, lines) {
    const card = document.createElement('div');
    card.className = 'metric-card';

    const title = document.createElement('div');
    title.className = 'metric-card-title';
    title.textContent = (lines[0] || '').replace(/:$/, '');
    card.appendChild(title);

    lines.slice(1).forEach((line) => {
      const trimmed = line.trim();
      const metric = trimmed.match(/^-\s*(.+?):\s*(.+)$/);
      if (metric) {
        const row = document.createElement('div');
        row.className = 'metric-row';
        const label = document.createElement('span');
        label.className = 'metric-label';
        label.textContent = metric[1];
        const value = document.createElement('span');
        value.className = 'metric-value';
        value.textContent = metric[2];
        row.appendChild(label);
        row.appendChild(value);
        card.appendChild(row);
      }
    });

    if (card.children.length === 1) {
      container.textContent = lines.join('\n');
      return;
    }
    container.appendChild(card);
  }

  async function sendJson(payload, displayText) {
    const url = requireWebhook();
    if (!url) return;
    setStatus('Отправка...');
    appendMessage('user', displayText != null ? displayText : (payload.chatInput || '[пусто]'));

    try {
      const res = await fetch(url, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload)
      });
      await handleResponse(res);
    } catch (error) {
      setStatus('Ошибка соединения', true);
      appendMessage('bot error', `Ошибка: ${error.message}`);
    }
  }

  async function handleResponse(res) {
    let data = null;
    const text = await res.text();
    try {
      data = text ? JSON.parse(text) : null;
    } catch (_) {}

    if (!res.ok) {
      const message = data?.error || text || 'Неизвестная ошибка';
      appendMessage('bot error', `HTTP ${res.status}: ${message}`);
      setStatus('Ответ с ошибкой', true);
      return;
    }

    let reply = '';
    if (Array.isArray(data)) {
      reply = data[0]?.output || data[0]?.text || JSON.stringify(data);
    } else {
      reply = data?.output || data?.reply || data?.message || data?.text || text || '[пустой ответ]';
    }

    const attachments = normalizeIncomingAttachments(data?.attachments || data?.files || data?.media);
    appendMessage('bot', reply, { attachments });
    const bridgeProfile = data?.meta?.bridgeProfile;
    if (bridgeProfile && typeof bridgeProfile === 'object') {
      const tool = bridgeProfile.tool || '-';
      const model = bridgeProfile.model || '-';
      const mode = bridgeProfile.orchestratorMode || '-';
      setStatus(`Готово • ${tool} • ${model} • ${mode}`);
    } else {
      setStatus('Готово');
    }
  }

  function getStoredToken() {
    try {
      return localStorage.getItem('token') || sessionStorage.getItem('token') || null;
    } catch (_) {
      return null;
    }
  }

  function getStoredOwnerId() {
    try {
      return localStorage.getItem('owner_id') || sessionStorage.getItem('owner_id') || null;
    } catch (_) {
      return null;
    }
  }

  function endpoint(path, params = {}) {
    const url = new URL(path, window.location.origin);
    Object.entries(params).forEach(([key, value]) => {
      if (value !== undefined && value !== null && value !== '') {
        url.searchParams.set(key, String(value));
      }
    });
    return url.toString();
  }

  async function terminalApiGet(path, params = {}) {
    const res = await fetch(endpoint(path, params), { method: 'GET' });
    const text = await res.text();
    let data = null;
    try {
      data = text ? JSON.parse(text) : {};
    } catch (_) {
      data = { error: text || 'Invalid JSON' };
    }
    if (!res.ok) throw new Error(data.error || `HTTP ${res.status}`);
    return data;
  }

  async function terminalApiPost(path, payload = {}) {
    const token = getStoredToken();
    const res = await fetch(endpoint(path), {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ ...payload, token })
    });
    const text = await res.text();
    let data = null;
    try {
      data = text ? JSON.parse(text) : {};
    } catch (_) {
      data = { error: text || 'Invalid JSON' };
    }
    if (!res.ok) throw new Error(data.error || `HTTP ${res.status}`);
    return data;
  }

  function setTerminalChip(el, text, tone = '') {
    if (!el) return;
    el.textContent = text;
    el.className = ['terminal-chip', tone].filter(Boolean).join(' ');
  }

  function cleanTerminalText(text) {
    return String(text || '')
      .replace(/\u001b\[[0-9;?]*[ -/]*[@-~]/g, '')
      .replace(/\r/g, '');
  }

  function appendTerminalOutput(text) {
    if (!terminalOutput || !text) return;
    terminalOutput.textContent += cleanTerminalText(text);
    terminalOutput.scrollTop = terminalOutput.scrollHeight;
  }

  function clearTerminalOutput() {
    if (terminalOutput) terminalOutput.textContent = '';
  }

  function setTerminalConnectedUi(connected, cwd = '-') {
    if (btnSendTerminal) btnSendTerminal.disabled = !connected || !terminalFeatureEnabled;
    if (btnStopTerminal) btnStopTerminal.disabled = !connected;
    if (btnCtrlCTerminal) btnCtrlCTerminal.disabled = !connected;
    if (btnStartWorkspace) btnStartWorkspace.disabled = !terminalFeatureEnabled;
    if (btnStartRoot) btnStartRoot.disabled = !terminalFeatureEnabled;
    setTerminalChip(terminalSessionChip, connected ? `session: ${terminalSessionId}` : 'session: -');
    setTerminalChip(terminalCwdChip, `cwd: ${cwd || '-'}`);
  }

  function stopTerminalPolling() {
    if (terminalPollTimer) {
      clearInterval(terminalPollTimer);
      terminalPollTimer = null;
    }
  }

  async function pollTerminalOutput() {
    if (!terminalSessionId) return;
    try {
      const token = getStoredToken();
      const data = await terminalApiGet(`/api/terminal/read/${encodeURIComponent(terminalSessionId)}`, {
        token,
        cursor: terminalCursor
      });
      if (data.output) appendTerminalOutput(data.output);
      terminalCursor = Number(data.cursor || terminalCursor);
      setTerminalConnectedUi(Boolean(data.running), data.cwd || '-');
      if (!data.running) {
        setTerminalStatus('Сессия завершена. Можно запустить новую.');
        terminalSessionId = null;
        stopTerminalPolling();
      }
    } catch (error) {
      setTerminalStatus(error.message || 'Ошибка чтения терминала', true);
      stopTerminalPolling();
    }
  }

  function startTerminalPolling() {
    stopTerminalPolling();
    terminalPollTimer = setInterval(() => {
      pollTerminalOutput().catch(() => {});
    }, 350);
  }

  async function loadInlineTerminalStatus({ silent = false } = {}) {
    if (!hasInlineTerminal()) return false;
    const token = getStoredToken();
    if (!token) {
      terminalFeatureEnabled = false;
      setTerminalChip(terminalEnabledChip, 'feature: token missing', 'bad');
      setTerminalConnectedUi(false);
      if (!silent) setTerminalStatus('Токен не найден. Авторизуйтесь в кабинете.', true);
      return false;
    }
    try {
      const info = await terminalApiGet('/api/terminal/status', { token });
      terminalFeatureEnabled = Boolean(info.enabled);
      if (terminalFeatureEnabled) {
        setTerminalChip(terminalEnabledChip, 'feature: enabled', 'ok');
        if (!silent && !terminalSessionId) setTerminalStatus('Готово. Запустите сессию.');
      } else {
        setTerminalChip(terminalEnabledChip, 'feature: disabled', 'bad');
        if (!silent) setTerminalStatus('Веб-терминал отключен для вашего кабинета.', true);
      }
      setTerminalConnectedUi(Boolean(terminalSessionId), info.defaultCwd || '-');
      return terminalFeatureEnabled;
    } catch (error) {
      terminalFeatureEnabled = false;
      setTerminalChip(terminalEnabledChip, 'feature: error', 'bad');
      setTerminalConnectedUi(false);
      if (!silent) setTerminalStatus(error.message || 'Не удалось получить статус терминала', true);
      return false;
    }
  }

  async function startInlineTerminal(mode) {
    const token = getStoredToken();
    if (!token) {
      setTerminalStatus('Токен не найден. Войдите в личный кабинет и откройте терминал снова.', true);
      return;
    }
    try {
      setTerminalStatus('Запуск сессии...');
      const data = await terminalApiPost('/api/terminal/start', { mode });
      terminalSessionId = String(data.sessionId || '');
      terminalCursor = 0;
      clearTerminalOutput();
      setTerminalConnectedUi(true, data.cwd || '-');
      setTerminalStatus(`Сессия запущена (${mode === 'root' ? '/' : 'workspace'}).`);
      startTerminalPolling();
      await pollTerminalOutput();
    } catch (error) {
      setTerminalStatus(error.message || 'Не удалось запустить терминал', true);
    }
  }

  async function stopInlineTerminal() {
    if (!terminalSessionId) return;
    try {
      await terminalApiPost(`/api/terminal/stop/${encodeURIComponent(terminalSessionId)}`, {});
      setTerminalStatus('Остановка сессии...');
    } catch (error) {
      setTerminalStatus(error.message || 'Не удалось остановить сессию', true);
    }
  }

  async function sendInlineCtrlC() {
    if (!terminalSessionId) return;
    try {
      await terminalApiPost(`/api/terminal/signal/${encodeURIComponent(terminalSessionId)}`, { signal: 'SIGINT' });
      setTerminalStatus('SIGINT отправлен.');
    } catch (error) {
      setTerminalStatus(error.message || 'Не удалось отправить сигнал', true);
    }
  }

  async function sendTerminalCommand(line) {
    if (!terminalSessionId) {
      setTerminalStatus('Сначала запустите сессию.', true);
      return;
    }
    const command = String(line || '').trim();
    if (!command) return;
    try {
      appendTerminalOutput(`\n$ ${command}\n`);
      await terminalApiPost(`/api/terminal/input/${encodeURIComponent(terminalSessionId)}`, { input: `${command}\n` });
      setTerminalStatus('Команда отправлена.');
    } catch (error) {
      setTerminalStatus(error.message || 'Не удалось отправить команду', true);
    }
  }

  function focusCurrentModeInput() {
    const target = currentMode === 'terminal' ? terminalInput : textInput;
    if (!target) return;
    window.setTimeout(() => {
      try {
        target.focus();
      } catch (_) {}
    }, 0);
  }

  function applyModeUi() {
    const terminalMode = currentMode === 'terminal';
    if (terminalModeToggle) {
      terminalModeToggle.checked = terminalMode;
      const toggleWrap = terminalModeToggle.closest('.mode-toggle');
      if (toggleWrap) toggleWrap.hidden = !INLINE_TERMINAL_ENABLED;
    }
    if (modeBadge) {
      modeBadge.textContent = terminalMode ? 'режим: терминал' : 'режим: чат';
      modeBadge.hidden = !INLINE_TERMINAL_ENABLED;
    }
    if (agentWebhookSection) agentWebhookSection.hidden = terminalMode;
    if (agentSettings) agentSettings.hidden = terminalMode;
    if (chatShell) chatShell.hidden = terminalMode;
    if (terminalShell) terminalShell.hidden = !terminalMode;
    if (btnResetSession) btnResetSession.hidden = terminalMode;
    if (btnOpenTerminal) btnOpenTerminal.textContent = terminalMode ? 'Отдельное окно' : 'Отдельный терминал';
    if (terminalMode && terminalSessionId) {
      startTerminalPolling();
      pollTerminalOutput().catch(() => {});
    } else if (!terminalMode) {
      stopTerminalPolling();
    }
    focusCurrentModeInput();
  }

  async function setAppMode(nextMode, { persist = true, silent = false } = {}) {
    const normalized = normalizeUiMode(nextMode);
    if (normalized === 'terminal' && hasInlineTerminal()) {
      const enabled = await loadInlineTerminalStatus({ silent });
      if (!enabled) {
        currentMode = 'chat';
        if (persist) setStoredValue(UI_MODE_KEY, currentMode);
        applyModeUi();
        return false;
      }
    }
    currentMode = normalized;
    if (persist) setStoredValue(UI_MODE_KEY, currentMode);
    applyModeUi();
    if (currentMode === 'terminal' && !terminalSessionId && terminalFeatureEnabled && !silent) {
      setTerminalStatus('Терминальный режим активен. Запустите сессию.');
    }
    return true;
  }

  if (btnSend) {
    btnSend.addEventListener('click', async () => {
      const text = (textInput?.value || '').trim();
      if (!text) {
        setStatus('Введите текст.', true);
        return;
      }
      if (btnSend.disabled) return;

      btnSend.disabled = true;
      btnSend.classList.add('is-loading');

      try {
        const payload = {
          chatInput: text,
          sessionId: chatSessionId,
          token: getStoredToken(),
          ownerId: getStoredOwnerId() ? Number(getStoredOwnerId()) : null,
          userId: getStoredValue('user_id') ? Number(getStoredValue('user_id')) : null,
          source: 'vendroom-web'
        };

        if (textInput) textInput.value = '';
        await sendJson(payload, text);
      } catch (error) {
        console.error('Send error', error);
        setStatus('Не удалось отправить сообщение', true);
      } finally {
        btnSend.disabled = false;
        btnSend.classList.remove('is-loading');
      }
    });
  }

  if (textInput) {
    textInput.addEventListener('keydown', (event) => {
      if (event.key === 'Enter' && !event.shiftKey && (event.ctrlKey || event.metaKey)) {
        event.preventDefault();
        btnSend?.click();
      }
    });
  }

  if (btnWebhookSave && webhookInput) {
    btnWebhookSave.addEventListener('click', () => {
      const url = webhookInput.value.trim();
      if (!url) {
        removeStoredValue(WEBHOOK_KEY);
        setStatus('Webhook сброшен');
        return;
      }
      try {
        new URL(url, window.location.origin);
        setStoredValue(WEBHOOK_KEY, url);
        setStatus('Webhook сохранен');
      } catch (_) {
        setStatus('Некорректный URL', true);
      }
    });
  }

  if (btnResetSession) {
    btnResetSession.addEventListener('click', () => {
      chatSessionId = generateSessionId();
      setStoredValue(CHAT_SESSION_KEY, chatSessionId);
      if (chatWindow) chatWindow.innerHTML = '';
      appendMessage('bot', 'Сессия сброшена.');
      setStatus('Новая сессия');
    });
  }

  if (btnOpenTerminal) {
    btnOpenTerminal.addEventListener('click', () => {
      try {
        window.open('/terminal', '_blank', 'noopener');
      } catch (_) {
        window.location.href = '/terminal';
      }
    });
  }

  if (terminalModeToggle) {
    terminalModeToggle.addEventListener('change', () => {
      setAppMode(terminalModeToggle.checked ? 'terminal' : 'chat').catch(() => {});
    });
  }

  if (hasProfileEditor()) {
    btnProfileReload.addEventListener('click', reloadAgentProfile);
    btnProfileSave.addEventListener('click', saveAgentProfile);
    reloadAgentProfile().catch(() => {});
  }

  function normalizeIncomingAttachments(rawList) {
    const list = Array.isArray(rawList) ? rawList : rawList ? [rawList] : [];
    return list.map((item, index) => ({
      kind: (item.kind || item.type || '').toLowerCase() || 'document',
      name: item.name || item.filename || `file-${index + 1}`,
      url: item.url || item.link || item.href
    })).filter((item) => item.url);
  }

  function renderAttachments(container, attachments = []) {
    attachments.forEach((attachment) => {
      const el = document.createElement('div');
      el.className = 'chat-attachment';
      el.innerHTML = `<a href="${attachment.url}" target="_blank" class="attachment-link">${attachment.name}</a>`;
      container.appendChild(el);
    });
  }

  if (btnUpload && fileInput) {
    btnUpload.addEventListener('click', () => fileInput.click());
    fileInput.addEventListener('change', () => {
      const files = Array.from(fileInput.files || []);
      fileInput.value = '';
      files.forEach(async (file) => {
        const url = requireWebhook();
        if (!url) return;

        setStatus(`Отправка ${file.name}...`);
        const formData = new FormData();
        formData.append('file', file);
        formData.append('sessionId', chatSessionId);
        formData.append('token', getStoredToken() || '');
        formData.append('chatInput', `[Файл: ${file.name}]`);

        appendMessage('user', `[Отправка файла] ${file.name}`);

        try {
          const res = await fetch(url, { method: 'POST', body: formData });
          await handleResponse(res);
        } catch (_) {
          appendMessage('bot error', 'Ошибка отправки файла');
        }
      });
    });
  }

  let recorder = null;
  let chunks = [];

  async function startRecording() {
    const RecorderCtor = globalThis.MediaRecorder;
    if (!navigator.mediaDevices?.getUserMedia || typeof RecorderCtor !== 'function') return;
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      recorder = new RecorderCtor(stream);
      chunks = [];
      recorder.ondataavailable = (event) => chunks.push(event.data);
      recorder.onstop = async () => {
        const blob = new Blob(chunks, { type: 'audio/webm' });
        if (blob.size < 100) return;

        const url = requireWebhook();
        if (!url) return;

        setStatus('Отправка голоса...');
        const formData = new FormData();
        formData.append('file', blob, 'voice.webm');
        formData.append('sessionId', chatSessionId);
        formData.append('token', getStoredToken() || '');
        formData.append('chatInput', '[Голосовое сообщение]');

        appendMessage('user', '[Голосовое сообщение]');

        try {
          const res = await fetch(url, { method: 'POST', body: formData });
          await handleResponse(res);
        } catch (_) {
          appendMessage('bot error', 'Ошибка отправки голоса');
        }

        stream.getTracks().forEach((track) => track.stop());
      };
      recorder.start();
      if (btnRecord) btnRecord.classList.add('recording');
      setStatus('Запись...');
    } catch (_) {
      setStatus('Нет доступа к микрофону', true);
    }
  }

  function stopRecording() {
    if (recorder && recorder.state !== 'inactive') {
      recorder.stop();
      if (btnRecord) btnRecord.classList.remove('recording');
    }
  }

  if (btnRecord) {
    btnRecord.addEventListener('mousedown', startRecording);
    btnRecord.addEventListener('touchstart', (event) => {
      event.preventDefault();
      startRecording();
    });
    ['mouseup', 'mouseleave', 'touchend'].forEach((eventName) => btnRecord.addEventListener(eventName, stopRecording));
  }

  if (btnStartWorkspace) {
    btnStartWorkspace.addEventListener('click', () => {
      startInlineTerminal('workspace').catch(() => {});
    });
  }

  if (btnStartRoot) {
    btnStartRoot.addEventListener('click', () => {
      startInlineTerminal('root').catch(() => {});
    });
  }

  if (btnStopTerminal) {
    btnStopTerminal.addEventListener('click', () => {
      stopInlineTerminal().catch(() => {});
    });
  }

  if (btnCtrlCTerminal) {
    btnCtrlCTerminal.addEventListener('click', () => {
      sendInlineCtrlC().catch(() => {});
    });
  }

  if (btnClearTerminal) {
    btnClearTerminal.addEventListener('click', () => {
      clearTerminalOutput();
    });
  }

  if (terminalForm) {
    terminalForm.addEventListener('submit', (event) => {
      event.preventDefault();
      const value = terminalInput?.value || '';
      if (terminalInput) terminalInput.value = '';
      sendTerminalCommand(value).catch(() => {});
    });
  }

  window.addEventListener('beforeunload', () => {
    if (!terminalSessionId) return;
    try {
      navigator.sendBeacon(
        `/api/terminal/stop/${encodeURIComponent(terminalSessionId)}`,
        new Blob([JSON.stringify({ token: getStoredToken() })], { type: 'application/json' })
      );
    } catch (_) {}
  });

  appendMessage(
    'bot',
    INLINE_TERMINAL_ENABLED
      ? 'Чат готов. Спрашивайте о продажах, прибыли, складе или переключитесь в терминальный режим.'
      : 'Чат готов. Спрашивайте о продажах, прибыли и складе. Отдельный браузерный терминал доступен по кнопке «Отдельный терминал».'
  );
  if (!INLINE_TERMINAL_ENABLED && terminalShell) {
    terminalShell.hidden = true;
  }
  setTerminalConnectedUi(false);
  applyModeUi();
  setAppMode(currentMode, { persist: true, silent: true }).catch(() => {
    currentMode = 'chat';
    applyModeUi();
  });
})();

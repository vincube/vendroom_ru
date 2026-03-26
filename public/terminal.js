(() => {
  const statusEl = document.getElementById('status');
  const btnStartWorkspace = document.getElementById('btnStartWorkspace');
  const btnStartRoot = document.getElementById('btnStartRoot');
  const btnStop = document.getElementById('btnStop');
  const btnCtrlC = document.getElementById('btnCtrlC');
  const btnClear = document.getElementById('btnClear');
  const btnOpenAgent = document.getElementById('btnOpenAgent');
  const chipEnabled = document.getElementById('chipEnabled');
  const chipSession = document.getElementById('chipSession');
  const chipCwd = document.getElementById('chipCwd');
  const viewport = document.getElementById('terminalViewport');
  const fallbackShell = document.getElementById('fallbackShell');
  const fallbackOutput = document.getElementById('fallbackOutput');
  const fallbackForm = document.getElementById('fallbackForm');
  const fallbackInput = document.getElementById('fallbackInput');
  const quickForm = document.getElementById('quickForm');
  const quickInput = document.getElementById('quickInput');
  const quickRun = document.getElementById('quickRun');

  const POLL_FAST_MS = 70;
  const POLL_IDLE_MS = 180;
  const INPUT_FLUSH_MS = 28;
  const FIT_RETRY_DELAYS_MS = [0, 60, 180, 420];

  let token = null;
  let sessionId = null;
  let cursor = 0;
  let pollTimer = null;
  let flushTimer = null;
  let inputBuffer = '';
  let featureEnabled = false;
  let isPolling = false;
  let term = null;
  let fitAddon = null;
  let richMode = false;
  let fitTimers = [];
  let wheelCleanup = null;
  let wheelLineRemainder = 0;

  function safeFit() {
    if (!richMode || !fitAddon || !term) return;
    try {
      fitAddon.fit();
    } catch (_) {
      return;
    }
    const dims = getTerminalGeometry();
    if (dims.cols >= 20 && dims.rows >= 8) {
      viewport.dataset.cols = String(dims.cols);
      viewport.dataset.rows = String(dims.rows);
    }
  }

  function scheduleFit() {
    if (!richMode) return;
    fitTimers.forEach((timerId) => clearTimeout(timerId));
    fitTimers = [];
    FIT_RETRY_DELAYS_MS.forEach((delay) => {
      const timerId = setTimeout(() => {
        safeFit();
      }, delay);
      fitTimers.push(timerId);
    });
  }

  function getTerminalGeometry() {
    if (!richMode || !term) {
      return { cols: 120, rows: 32 };
    }
    try {
      if (fitAddon && typeof fitAddon.proposeDimensions === 'function') {
        const proposed = fitAddon.proposeDimensions();
        if (proposed && proposed.cols > 0 && proposed.rows > 0) {
          return {
            cols: Math.max(40, proposed.cols),
            rows: Math.max(12, proposed.rows)
          };
        }
      }
    } catch (_) {}
    return {
      cols: Math.max(40, Number(term.cols || 120)),
      rows: Math.max(12, Number(term.rows || 32))
    };
  }

  function initTerminalUi() {
    try {
      if (window.Terminal && window.FitAddon && window.FitAddon.FitAddon) {
        richMode = true;
        term = new window.Terminal({
          cursorBlink: true,
          cursorStyle: 'block',
          fontFamily: '"SFMono-Regular", Menlo, Monaco, Consolas, "Liberation Mono", "Courier New", monospace',
          fontSize: 13,
          lineHeight: 1.18,
          scrollback: 5000,
          scrollSensitivity: 2,
          fastScrollSensitivity: 4,
          convertEol: false,
          allowTransparency: true,
          theme: {
            background: 'rgba(0,0,0,0)',
            foreground: '#dce7f5',
            cursor: '#61b0ff',
            cursorAccent: '#08111a',
            selectionBackground: 'rgba(97,176,255,0.24)',
            black: '#0b1118',
            red: '#ff7a7a',
            green: '#5dd89d',
            yellow: '#f6c35f',
            blue: '#61b0ff',
            magenta: '#ba8cff',
            cyan: '#72d6ff',
            white: '#dce7f5',
            brightBlack: '#50606f',
            brightRed: '#ff9898',
            brightGreen: '#8ae8b7',
            brightYellow: '#ffd989',
            brightBlue: '#8ec6ff',
            brightMagenta: '#d3acff',
            brightCyan: '#99e6ff',
            brightWhite: '#ffffff'
          }
        });
        fitAddon = new window.FitAddon.FitAddon();
        term.loadAddon(fitAddon);
        term.open(viewport);
        attachViewportWheelOverride();
        scheduleFit();
        term.writeln('Vendroom browser terminal ready.');
        term.writeln('Запустите сессию и печатайте прямо в окно терминала.');
        term.onData((data) => {
          queueInput(data);
        });
        return;
      }
    } catch (_) {}

    richMode = false;
    viewport.style.display = 'none';
    fallbackShell.classList.add('active');
    fallbackShell.setAttribute('aria-hidden', 'false');
    fallbackOutput.textContent = 'Xterm CDN недоступен. Включен резервный режим терминала.\n';
  }

  function getToken() {
    try {
      return localStorage.getItem('token') || sessionStorage.getItem('token') || '';
    } catch (_) {
      return '';
    }
  }

  function setStatus(message, isError = false) {
    statusEl.textContent = message || '';
    statusEl.style.color = isError ? '#ff9d9d' : '#8ea2b8';
  }

  function updateButtons() {
    const connected = Boolean(sessionId);
    btnStartWorkspace.disabled = !featureEnabled || connected;
    btnStartRoot.disabled = !featureEnabled || connected;
    btnStop.disabled = !connected;
    btnCtrlC.disabled = !connected;
    if (quickInput) quickInput.disabled = !connected;
    if (quickRun) quickRun.disabled = !connected;
  }

  function updateSessionInfo(cwd = '-') {
    chipSession.textContent = sessionId
      ? `session: ${sessionId}`
      : 'session: -';
    chipCwd.textContent = `cwd: ${cwd || '-'}`;
    updateButtons();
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

  async function apiGet(path, params = {}) {
    const res = await fetch(endpoint(path, params), { method: 'GET' });
    const text = await res.text();
    let data = {};
    try {
      data = text ? JSON.parse(text) : {};
    } catch (_) {
      data = { error: text || 'Invalid JSON' };
    }
    if (!res.ok) throw new Error(data.error || `HTTP ${res.status}`);
    return data;
  }

  async function apiPost(path, payload = {}) {
    const res = await fetch(endpoint(path), {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ ...payload, token })
    });
    const text = await res.text();
    let data = {};
    try {
      data = text ? JSON.parse(text) : {};
    } catch (_) {
      data = { error: text || 'Invalid JSON' };
    }
    if (!res.ok) throw new Error(data.error || `HTTP ${res.status}`);
    return data;
  }

  function sanitizeFallbackOutput(text) {
    return String(text || '')
      .replace(/\u001b\[[0-9;?]*[ -/]*[@-~]/g, '')
      .replace(/\u001b\][^\u0007]*(\u0007|\u001b\\)/g, '')
      .replace(/\r/g, '');
  }

  function terminalWrite(text) {
    if (!text) return;
    if (richMode && term) {
      term.write(String(text));
      return;
    }
    fallbackOutput.textContent += sanitizeFallbackOutput(text);
    fallbackOutput.scrollTop = fallbackOutput.scrollHeight;
  }

  function terminalReset() {
    if (richMode && term) {
      term.reset();
      return;
    }
    fallbackOutput.textContent = '';
  }

  function attachViewportWheelOverride() {
    if (!richMode || !viewport) return;
    if (wheelCleanup) {
      wheelCleanup();
      wheelCleanup = null;
    }
    const xtermViewport = viewport.querySelector('.xterm-viewport');
    if (!xtermViewport) return;
    const onWheel = (event) => {
      if (!term) return;
      if (event.ctrlKey) return;
      const mode = Number(event.deltaMode || 0);
      let deltaY = Number(event.deltaY || 0);
      if (!Number.isFinite(deltaY) || deltaY === 0) return;
      let lineDelta = deltaY;
      if (mode === 0) lineDelta = deltaY / 18;
      if (mode === 2) lineDelta = deltaY * Math.max(12, (term.rows || 24));
      wheelLineRemainder += lineDelta;
      const wholeLines = wheelLineRemainder > 0
        ? Math.floor(wheelLineRemainder)
        : Math.ceil(wheelLineRemainder);
      if (wholeLines !== 0) {
        term.scrollLines(wholeLines);
        wheelLineRemainder -= wholeLines;
      }
      term.focus();
      event.preventDefault();
      event.stopPropagation();
      event.stopImmediatePropagation?.();
    };
    xtermViewport.addEventListener('wheel', onWheel, { passive: false, capture: true });
    viewport.addEventListener('wheel', onWheel, { passive: false, capture: true });
    wheelCleanup = () => {
      xtermViewport.removeEventListener('wheel', onWheel, { capture: true });
      viewport.removeEventListener('wheel', onWheel, { capture: true });
    };
  }

  function terminalClear() {
    if (richMode && term) {
      term.clear();
      return;
    }
    fallbackOutput.textContent = '';
  }

  function terminalFocus() {
    if (richMode && term) {
      term.focus();
      return;
    }
    if (fallbackInput) fallbackInput.focus();
  }

  function stopPolling() {
    if (pollTimer) {
      clearTimeout(pollTimer);
      pollTimer = null;
    }
  }

  async function flushInput(force = false) {
    if (!sessionId || !inputBuffer) return;
    if (!force && flushTimer) return;
    const payload = inputBuffer;
    inputBuffer = '';
    if (flushTimer) {
      clearTimeout(flushTimer);
      flushTimer = null;
    }
    try {
      await apiPost(`/api/terminal/input/${encodeURIComponent(sessionId)}`, { input: payload });
      pollOutput({ eager: true }).catch(() => {});
    } catch (error) {
      setStatus(error.message || 'Не удалось отправить ввод в терминал', true);
    }
  }

  function queueInput(data) {
    if (!sessionId) {
      setStatus('Сначала запустите сессию.', true);
      return;
    }
    inputBuffer += data;
    if (flushTimer) return;
    flushTimer = setTimeout(() => {
      flushTimer = null;
      flushInput(true).catch(() => {});
    }, INPUT_FLUSH_MS);
  }

  function submitQuickCommand(rawValue, { echoFallback = false } = {}) {
    const value = String(rawValue || '').trim();
    if (!value) return;
    if (!sessionId) {
      setStatus('Сначала запустите сессию.', true);
      return;
    }
    queueInput(`${value}\n`);
    if (echoFallback && !richMode) {
      terminalWrite(`$ ${value}\n`);
    }
    if (quickInput) quickInput.value = '';
    terminalFocus();
  }

  function schedulePoll(delay = POLL_IDLE_MS) {
    stopPolling();
    pollTimer = setTimeout(() => {
      pollTimer = null;
      pollOutput().catch(() => {});
    }, delay);
  }

  async function pollOutput({ eager = false } = {}) {
    if (!sessionId || isPolling) return;
    isPolling = true;
    try {
      const data = await apiGet(`/api/terminal/read/${encodeURIComponent(sessionId)}`, {
        token,
        cursor
      });
      const hasOutput = Boolean(data.output);
      if (hasOutput) terminalWrite(String(data.output));
      cursor = Number(data.cursor || cursor);
      updateSessionInfo(data.cwd || '-');
      if (!data.running) {
        setStatus('Сессия завершена. Можно запустить новую.');
        sessionId = null;
        updateSessionInfo('-');
        stopPolling();
      } else if (!eager) {
        schedulePoll(hasOutput ? POLL_FAST_MS : POLL_IDLE_MS);
      }
    } catch (error) {
      setStatus(error.message || 'Ошибка чтения терминала', true);
      stopPolling();
    } finally {
      isPolling = false;
    }
  }

  function startPolling() {
    schedulePoll(POLL_FAST_MS);
  }

  async function startSession(mode) {
    if (!token) {
      setStatus('Токен не найден. Войдите в кабинет и откройте терминал снова.', true);
      return;
    }
    if (sessionId) {
      await stopSession(true);
    }
    try {
      setStatus('Запуск сессии...');
      scheduleFit();
      const geometry = getTerminalGeometry();
      const data = await apiPost('/api/terminal/start', {
        mode,
        cols: geometry.cols,
        rows: geometry.rows
      });
      sessionId = String(data.sessionId || '');
      cursor = 0;
      inputBuffer = '';
      terminalReset();
      updateSessionInfo(data.cwd || '-');
      setStatus(`Сессия запущена (${mode === 'root' ? '/' : 'workspace'}).`);
      startPolling();
      await pollOutput();
      terminalFocus();
    } catch (error) {
      setStatus(error.message || 'Не удалось запустить терминал', true);
    }
  }

  async function stopSession(silent = false) {
    if (!sessionId) return;
    try {
      await flushInput(true);
      await apiPost(`/api/terminal/stop/${encodeURIComponent(sessionId)}`, {});
      if (!silent) setStatus('Сессия остановлена.');
    } catch (error) {
      if (!silent) setStatus(error.message || 'Не удалось остановить сессию', true);
    } finally {
      sessionId = null;
      updateSessionInfo('-');
      stopPolling();
    }
  }

  async function sendCtrlC() {
    if (!sessionId) return;
    try {
      await apiPost(`/api/terminal/signal/${encodeURIComponent(sessionId)}`, { signal: 'SIGINT' });
      setStatus('SIGINT отправлен.');
      terminalFocus();
    } catch (error) {
      setStatus(error.message || 'Не удалось отправить Ctrl+C', true);
    }
  }

  async function loadStatus() {
    token = getToken();
    if (!token) {
      chipEnabled.textContent = 'feature: token missing';
      chipEnabled.className = 'chip bad';
      featureEnabled = false;
      updateButtons();
      setStatus('Токен не найден. Авторизуйтесь в кабинете.', true);
      return;
    }
    try {
      const info = await apiGet('/api/terminal/status', { token });
      featureEnabled = Boolean(info.enabled);
      if (featureEnabled) {
        chipEnabled.textContent = 'feature: enabled';
        chipEnabled.className = 'chip ok';
        setStatus(
          richMode
            ? 'Готово. Запустите сессию и печатайте прямо в окно терминала.'
            : 'Готово. Xterm не загрузился, но резервный режим терминала доступен.'
        );
      } else {
        chipEnabled.textContent = 'feature: disabled';
        chipEnabled.className = 'chip bad';
        setStatus('Веб-терминал отключен для вашего кабинета.', true);
      }
      updateButtons();
    } catch (error) {
      featureEnabled = false;
      chipEnabled.textContent = 'feature: error';
      chipEnabled.className = 'chip bad';
      updateButtons();
      setStatus(error.message || 'Не удалось получить статус терминала', true);
    }
  }

  btnStartWorkspace.addEventListener('click', () => {
    startSession('workspace').catch(() => {});
  });

  btnStartRoot.addEventListener('click', () => {
    startSession('root').catch(() => {});
  });

  btnStop.addEventListener('click', () => {
    stopSession(false).catch(() => {});
  });

  btnCtrlC.addEventListener('click', () => {
    sendCtrlC().catch(() => {});
  });

  btnClear.addEventListener('click', () => {
    terminalClear();
    terminalFocus();
  });

  btnOpenAgent.addEventListener('click', () => {
    window.location.href = '/aichat?mode=chat';
  });

  if (fallbackForm) {
    fallbackForm.addEventListener('submit', (event) => {
      event.preventDefault();
      const value = fallbackInput.value || '';
      fallbackInput.value = '';
      submitQuickCommand(value, { echoFallback: true });
    });
  }

  if (quickForm) {
    quickForm.addEventListener('submit', (event) => {
      event.preventDefault();
      submitQuickCommand(quickInput ? quickInput.value : '', { echoFallback: false });
    });
  }

  window.addEventListener('resize', () => {
    scheduleFit();
  });

  window.addEventListener('beforeunload', () => {
    if (!sessionId) return;
    try {
      navigator.sendBeacon(
        `/api/terminal/stop/${encodeURIComponent(sessionId)}`,
        new Blob([JSON.stringify({ token })], { type: 'application/json' })
      );
    } catch (_) {}
  });

  initTerminalUi();
  updateSessionInfo('-');
  loadStatus().catch(() => {});
})();

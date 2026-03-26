(function(){
  function getAuthValue(key) {
    try {
      return localStorage.getItem(key) || sessionStorage.getItem(key);
    } catch (_) {
      try { return sessionStorage.getItem(key); } catch (__){ return null; }
    }
  }

  function canManageMachineVisibility() {
    const authMode = String(getAuthValue('auth_mode') || 'owner').trim().toLowerCase();
    if (authMode !== 'member') return true;
    return String(getAuthValue('member_is_admin') || '') === '1';
  }

  function authPayload(scopeMemberId) {
    const token = getAuthValue('token');
    const ownerId = parseInt(getAuthValue('owner_id'), 10);
    const userId = parseInt(getAuthValue('user_id'), 10);
    const memberSessionToken = getAuthValue('member_session_token') || '';
    return {
      token,
      ownerId,
      userId,
      scopeMemberId: parseInt(scopeMemberId, 10) || 0,
      memberSessionToken: memberSessionToken || undefined
    };
  }

  async function api(endpoint, payload) {
    const res = await fetch(`/api/${endpoint}`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload)
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok || data.success === false) throw new Error(data.error || 'Request failed');
    return data;
  }

  document.addEventListener('DOMContentLoaded', () => {
    const machineVisibilityCard = document.getElementById('machine-visibility-settings');
    if (!canManageMachineVisibility()) {
      if (machineVisibilityCard) machineVisibilityCard.style.display = 'none';
      return;
    }

    const scopeSelect = document.getElementById('mv-scope-select');
    const enabledSwitch = document.getElementById('mv-enabled-switch');
    const openModalBtn = document.getElementById('mv-open-modal');
    const saveSwitchBtn = document.getElementById('mv-save-switch');
    const statusEl = document.getElementById('mv-status');
    const memberListEl = document.getElementById('member-list');
    const memberCreateForm = document.getElementById('member-create-form');
    const memberCreateStatus = document.getElementById('member-create-status');
    const modalEl = document.getElementById('machineVisibilityModal');
    if (!scopeSelect || !enabledSwitch || !openModalBtn || !saveSwitchBtn || !statusEl || !memberListEl || !memberCreateForm || !memberCreateStatus || !modalEl) return;

    const modal = window.bootstrap ? new bootstrap.Modal(modalEl) : null;
    const modalScopeLabel = document.getElementById('mv-modal-scope-label');
    const modalEnabledSwitch = document.getElementById('mv-modal-enabled-switch');
    const modalStatus = document.getElementById('mv-modal-status');
    const modalSearch = document.getElementById('mv-search');
    const modalTableBody = document.getElementById('mv-table-body');
    const refreshBtn = document.getElementById('mv-refresh');
    const selectAllBtn = document.getElementById('mv-select-all');
    const clearAllBtn = document.getElementById('mv-clear-all');
    const saveListBtn = document.getElementById('mv-save-list');

    let members = [];
    let currentScopeMemberId = 0;
    let currentVisibility = { enabled: false, items: [] };

    function selectedScopeText() {
      const option = scopeSelect.options[scopeSelect.selectedIndex];
      return option ? option.textContent : 'Вся организация';
    }

    function openModal() {
      if (modal) {
        modal.show();
        return;
      }
      modalEl.style.display = 'block';
      modalEl.classList.add('show');
      modalEl.removeAttribute('aria-hidden');
      document.body.classList.add('modal-open');
      let backdrop = document.getElementById('machineVisibilityBackdrop');
      if (!backdrop) {
        backdrop = document.createElement('div');
        backdrop.id = 'machineVisibilityBackdrop';
        backdrop.className = 'modal-backdrop fade show';
        document.body.appendChild(backdrop);
      }
    }

    function closeModal() {
      if (modal) {
        modal.hide();
        return;
      }
      modalEl.style.display = 'none';
      modalEl.classList.remove('show');
      modalEl.setAttribute('aria-hidden', 'true');
      document.body.classList.remove('modal-open');
      const backdrop = document.getElementById('machineVisibilityBackdrop');
      if (backdrop) backdrop.remove();
    }

    function renderMembers() {
      if (!members.length) {
        memberListEl.innerHTML = '<div class="list-group-item text-muted">Пока нет созданных пользователей.</div>';
        return;
      }
      memberListEl.innerHTML = members.map((member) => {
        const name = member.display_name || member.login;
        const badge = member.is_admin ? '<span class="badge text-bg-primary ms-2">admin</span>' : '';
        const status = member.status === 'active' ? 'Активен' : member.status;
        return `
          <div class="list-group-item d-flex justify-content-between align-items-center gap-3">
            <div>
              <div class="fw-semibold">${escapeHtml(name)}${badge}</div>
              <div class="small text-muted">login: ${escapeHtml(member.login)} | member_id: ${member.member_id} | статус: ${escapeHtml(status)}</div>
            </div>
            <div class="d-flex gap-2 flex-wrap justify-content-end">
              <button type="button" class="btn btn-sm btn-outline-primary js-edit-member-scope" data-member-id="${member.member_id}">Открыть список</button>
              <button type="button" class="btn btn-sm btn-outline-secondary js-edit-member" data-member-id="${member.member_id}">Изменить</button>
              <button type="button" class="btn btn-sm btn-outline-warning js-password-member" data-member-id="${member.member_id}">Пароль</button>
              <button type="button" class="btn btn-sm btn-outline-danger js-delete-member" data-member-id="${member.member_id}">Удалить</button>
            </div>
          </div>
        `;
      }).join('');
      memberListEl.querySelectorAll('.js-edit-member-scope').forEach((btn) => {
        btn.addEventListener('click', async () => {
          scopeSelect.value = String(btn.dataset.memberId || '0');
          await handleScopeChange();
          openModal();
        });
      });
      memberListEl.querySelectorAll('.js-edit-member').forEach((btn) => {
        btn.addEventListener('click', async () => {
          const member = members.find(item => String(item.member_id) === String(btn.dataset.memberId));
          if (!member) return;
          const nextLogin = window.prompt('Новый логин', member.login || '');
          if (nextLogin == null) return;
          const nextDisplayName = window.prompt('Имя пользователя', member.display_name || '');
          if (nextDisplayName == null) return;
          const nextIsAdmin = window.confirm('Сделать пользователя администратором?\n\nОК = да, Отмена = нет');
          statusEl.textContent = 'Сохранение пользователя...';
          try {
            await api('machine-visibility/member-update', {
              ...authPayload(0),
              memberId: member.member_id,
              login: nextLogin.trim(),
              displayName: nextDisplayName.trim(),
              isAdmin: nextIsAdmin
            });
            statusEl.textContent = 'Пользователь обновлён.';
            await loadContext();
          } catch (error) {
            statusEl.textContent = `Ошибка обновления пользователя: ${error.message}`;
          }
        });
      });
      memberListEl.querySelectorAll('.js-password-member').forEach((btn) => {
        btn.addEventListener('click', async () => {
          const member = members.find(item => String(item.member_id) === String(btn.dataset.memberId));
          if (!member) return;
          const nextPassword = window.prompt(`Новый пароль для ${member.display_name || member.login}`);
          if (nextPassword == null) return;
          statusEl.textContent = 'Смена пароля...';
          try {
            await api('machine-visibility/member-password', {
              ...authPayload(0),
              memberId: member.member_id,
              password: nextPassword
            });
            statusEl.textContent = 'Пароль обновлён.';
          } catch (error) {
            statusEl.textContent = `Ошибка смены пароля: ${error.message}`;
          }
        });
      });
      memberListEl.querySelectorAll('.js-delete-member').forEach((btn) => {
        btn.addEventListener('click', async () => {
          const member = members.find(item => String(item.member_id) === String(btn.dataset.memberId));
          if (!member) return;
          const ok = window.confirm(`Удалить пользователя ${member.display_name || member.login}?\n\nБудут удалены его сессии и персональные настройки списка автоматов.`);
          if (!ok) return;
          statusEl.textContent = 'Удаление пользователя...';
          try {
            await api('machine-visibility/member-delete', {
              ...authPayload(0),
              memberId: member.member_id
            });
            if (String(currentScopeMemberId) === String(member.member_id)) {
              currentScopeMemberId = 0;
              scopeSelect.value = '0';
            }
            statusEl.textContent = 'Пользователь удалён.';
            await loadContext();
          } catch (error) {
            statusEl.textContent = `Ошибка удаления пользователя: ${error.message}`;
          }
        });
      });
    }

    function renderScopeOptions() {
      const currentValue = String(currentScopeMemberId || 0);
      scopeSelect.innerHTML = '<option value="0">Вся организация</option>';
      members.forEach((member) => {
        const option = document.createElement('option');
        option.value = String(member.member_id);
        option.textContent = `${member.display_name || member.login} (${member.login})`;
        scopeSelect.appendChild(option);
      });
      if ([...scopeSelect.options].some(option => option.value === currentValue)) {
        scopeSelect.value = currentValue;
      } else {
        scopeSelect.value = '0';
      }
      currentScopeMemberId = parseInt(scopeSelect.value, 10) || 0;
    }

    function renderVisibilityTable() {
      const term = (modalSearch.value || '').trim().toLowerCase();
      const rows = (currentVisibility.items || []).filter((item) => {
        const hay = `${item.machine_name || ''} ${item.machine_address || ''} ${item.terminal_id || ''}`.toLowerCase();
        return !term || hay.includes(term);
      });

      if (!rows.length) {
        modalTableBody.innerHTML = '<tr><td colspan="4" class="text-muted text-center">Нет записей для отображения.</td></tr>';
        return;
      }

      modalTableBody.innerHTML = rows.map((item, index) => `
        <tr data-machine-id="${item.machine_id}">
          <td class="text-center">
            <input type="checkbox" class="form-check-input js-mv-display" data-index="${index}" ${item.display !== false ? 'checked' : ''}>
          </td>
          <td>${escapeHtml(item.machine_name || String(item.machine_id || ''))}</td>
          <td>${escapeHtml(item.machine_address || '')}</td>
          <td>${item.terminal_id != null ? escapeHtml(String(item.terminal_id)) : ''}</td>
        </tr>
      `).join('');

      modalTableBody.querySelectorAll('.js-mv-display').forEach((checkbox) => {
        checkbox.addEventListener('change', (event) => {
          const machineId = event.target.closest('tr')?.dataset.machineId;
          const item = currentVisibility.items.find(row => String(row.machine_id) === String(machineId));
          if (item) item.display = !!event.target.checked;
        });
      });
    }

    async function loadVisibility(scopeMemberId, options = {}) {
      currentScopeMemberId = parseInt(scopeMemberId, 10) || 0;
      statusEl.textContent = 'Загрузка списка...';
      try {
        const data = await api('machine-visibility/get', {
          ...authPayload(currentScopeMemberId),
          fallbackToOwner: options.fallbackToOwner === true
        });
        currentVisibility = {
          enabled: !!data.enabled,
          items: Array.isArray(data.items) ? data.items.map(item => ({ ...item, display: item.display !== false })) : []
        };
        enabledSwitch.checked = currentVisibility.enabled;
        modalEnabledSwitch.checked = currentVisibility.enabled;
        modalScopeLabel.textContent = selectedScopeText();
        statusEl.textContent = `Записей в списке: ${currentVisibility.items.length}. Режим: ${currentVisibility.enabled ? 'включен' : 'выключен'}.`;
        modalStatus.textContent = '';
        renderVisibilityTable();
      } catch (error) {
        statusEl.textContent = `Ошибка загрузки списка: ${error.message}`;
        modalStatus.textContent = statusEl.textContent;
      }
    }

    async function loadContext() {
      statusEl.textContent = 'Загрузка настроек...';
      try {
        const data = await api('machine-visibility/context', authPayload(0));
        members = Array.isArray(data.members) ? data.members : [];
        renderMembers();
        renderScopeOptions();
        await loadVisibility(scopeSelect.value, { fallbackToOwner: false });
      } catch (error) {
        statusEl.textContent = `Ошибка загрузки контекста: ${error.message}`;
      }
    }

    async function saveVisibilityState(showSuccessMessage) {
      const payload = authPayload(currentScopeMemberId);
      payload.enabled = !!enabledSwitch.checked;
      payload.items = currentVisibility.items || [];
      statusEl.textContent = 'Сохранение...';
      modalStatus.textContent = 'Сохранение...';
      try {
        const data = await api('machine-visibility/save', payload);
        currentVisibility = {
          enabled: !!data.enabled,
          items: Array.isArray(data.items) ? data.items.map(item => ({ ...item, display: item.display !== false })) : []
        };
        enabledSwitch.checked = currentVisibility.enabled;
        modalEnabledSwitch.checked = currentVisibility.enabled;
        if (window.MachineVisibility && window.MachineVisibility.clearCache) window.MachineVisibility.clearCache(currentScopeMemberId);
        renderVisibilityTable();
        const msg = showSuccessMessage ? 'Список сохранён.' : 'Режим сохранён.';
        statusEl.textContent = msg;
        modalStatus.textContent = msg;
      } catch (error) {
        statusEl.textContent = `Ошибка сохранения: ${error.message}`;
        modalStatus.textContent = statusEl.textContent;
      }
    }

    async function handleScopeChange() {
      currentScopeMemberId = parseInt(scopeSelect.value, 10) || 0;
      modalScopeLabel.textContent = selectedScopeText();
      await loadVisibility(currentScopeMemberId, { fallbackToOwner: false });
    }

    enabledSwitch.addEventListener('change', () => {
      modalEnabledSwitch.checked = enabledSwitch.checked;
    });
    modalEnabledSwitch.addEventListener('change', () => {
      enabledSwitch.checked = modalEnabledSwitch.checked;
    });
    scopeSelect.addEventListener('change', handleScopeChange);
    saveSwitchBtn.addEventListener('click', () => saveVisibilityState(false));
    openModalBtn.addEventListener('click', async () => {
      modalScopeLabel.textContent = selectedScopeText();
      modalEnabledSwitch.checked = enabledSwitch.checked;
      renderVisibilityTable();
      openModal();
    });
    modalSearch.addEventListener('input', renderVisibilityTable);
    selectAllBtn.addEventListener('click', () => {
      currentVisibility.items.forEach(item => { item.display = true; });
      renderVisibilityTable();
    });
    clearAllBtn.addEventListener('click', () => {
      currentVisibility.items.forEach(item => { item.display = false; });
      renderVisibilityTable();
    });
    refreshBtn.addEventListener('click', async () => {
      modalStatus.textContent = 'Обновление из Vendista...';
      try {
        const data = await api('machine-visibility/refresh', authPayload(currentScopeMemberId));
        currentVisibility = {
          enabled: !!data.enabled,
          items: Array.isArray(data.items) ? data.items.map(item => ({ ...item, display: item.display !== false })) : []
        };
        enabledSwitch.checked = currentVisibility.enabled;
        modalEnabledSwitch.checked = currentVisibility.enabled;
        if (window.MachineVisibility && window.MachineVisibility.clearCache) window.MachineVisibility.clearCache(currentScopeMemberId);
        renderVisibilityTable();
        const msg = `Из Vendista загружено. Новых: ${data.addedCount || 0}, обновлено: ${data.updatedCount || 0}.`;
        modalStatus.textContent = msg;
        statusEl.textContent = msg;
      } catch (error) {
        modalStatus.textContent = `Ошибка обновления: ${error.message}`;
      }
    });
    saveListBtn.addEventListener('click', () => saveVisibilityState(true));
    modalEl.querySelectorAll('[data-bs-dismiss="modal"]').forEach((btn) => {
      btn.addEventListener('click', closeModal);
    });

    memberCreateForm.addEventListener('submit', async (event) => {
      event.preventDefault();
      const login = document.getElementById('member-login').value.trim();
      const password = document.getElementById('member-password').value;
      const displayName = document.getElementById('member-display-name').value.trim();
      const isAdmin = document.getElementById('member-is-admin').checked;
      memberCreateStatus.textContent = 'Создание пользователя...';
      try {
        const data = await api('machine-visibility/member-create', {
          ...authPayload(0),
          login,
          password,
          displayName,
          isAdmin
        });
        memberCreateForm.reset();
        memberCreateStatus.textContent = `Пользователь создан: ${data.member.login} (member_id ${data.member.member_id}).`;
        await loadContext();
        scopeSelect.value = String(data.member.member_id);
        await handleScopeChange();
      } catch (error) {
        memberCreateStatus.textContent = `Ошибка создания: ${error.message}`;
      }
    });

    loadContext();
  });

  function escapeHtml(str) {
    return String(str == null ? '' : str)
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&#39;');
  }
})();

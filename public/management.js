document.addEventListener('DOMContentLoaded', function() {
    const urlParams = new URLSearchParams(window.location.search);
    const terminalId = urlParams.get('terminal_id');
    const machineName = urlParams.get('machine_name');
    const token = localStorage.getItem('token');

    let currentSettings = {};

    if (machineName) {
        document.getElementById('machine-name').textContent = `Управление автоматом: ${decodeURIComponent(machineName)}`;
    }

    if (!token) {
        window.location.href = 'login.html';
        return;
    }

    if (!terminalId) {
        document.getElementById('management-container').innerHTML = '<div class="alert alert-danger">ID терминала не указан. Вернитесь на главную и выберите автомат.</div>';
        return;
    }

    // Initial load of data
    loadManagementData(terminalId, token);

    // Event Listeners for buttons
    document.getElementById('editSettingsBtn').addEventListener('click', enableSettingsEdit);
    document.getElementById('saveSettingsBtn').addEventListener('click', saveSettings);
    document.getElementById('cancelEditBtn').addEventListener('click', cancelSettingsEdit);
    document.getElementById('sendCommandBtn').addEventListener('click', sendCommand);

    async function loadManagementData(terminalId, token) {
        showLoading('ingredients-container');
        showLoading('settings-container');
        showLoading('packet-log-container');

        try {
            // Fetch ingredients
            const ingredientsResponse = await fetch('/api/management/machineIngredients', {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ terminalId, token })
            });
            const ingredientsData = await ingredientsResponse.json();
            if (!ingredientsResponse.ok) throw new Error(ingredientsData.error || 'Ошибка загрузки ингредиентов');
            renderIngredients(ingredientsData);

            // Fetch terminal settings
            const settingsResponse = await fetch('/api/management/terminalSettings', {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ terminalId, token })
            });
            const settingsData = await settingsResponse.json();
            if (!settingsResponse.ok) throw new Error(settingsData.error || 'Ошибка загрузки настроек терминала');
            currentSettings = settingsData; // Store for editing
            renderSettings(currentSettings);

            // Fetch packet log
            const packetLogResponse = await fetch('/api/management/packetLog', {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ terminalId, token, itemsOnPage: 20, pageNumber: 1 })
            });
            const packetLogData = await packetLogResponse.json();
            if (!packetLogResponse.ok) throw new Error(packetLogData.error || 'Ошибка загрузки лога пакетов');
            renderPacketLog(packetLogData);

        } catch (error) {
            showError({ message: error.message }, 'management-container');
        }
    }

    function escapeHtml(s){
        return String(s==null? '': s)
            .replace(/&/g,'&amp;')
            .replace(/</g,'&lt;')
            .replace(/>/g,'&gt;')
            .replace(/"/g,'&quot;')
            .replace(/'/g,'&#39;');
    }

    function renderIngredients(ingredients) {
        let html = '';
        if (ingredients && ingredients.length > 0) {
            html += '<table class="table table-striped table-bordered"><thead><tr><th>Ингредиент</th><th>Загрузка</th><th>Критический уровень</th><th>Емкость</th></tr></thead><tbody>';
            ingredients.forEach(ing => {
                html += `<tr><td>${escapeHtml(ing.ingredient_name)}</td><td>${escapeHtml(ing.loading)}</td><td>${escapeHtml(ing.critical || '-')}</td><td>${escapeHtml(ing.capacity)}</td></tr>`;
            });
            html += '</tbody></table>';
        } else {
            html += '<p>Нет данных по ингредиентам.</p>';
        }
        document.getElementById('ingredients-container').innerHTML = html;
    }

    function renderSettings(settings, editable = false) {
        let html = '<table class="table table-striped table-bordered"><tbody>';
        for (const key in settings) {
            if (Object.hasOwnProperty.call(settings, key)) {
                html += `<tr><td>${escapeHtml(key)}</td><td>`;
                if (editable) {
                    html += `<input type="text" class="form-control" data-setting-key="${escapeHtml(key)}" value="${escapeHtml(JSON.stringify(settings[key]))}">';
                } else {
                    html += `${escapeHtml(JSON.stringify(settings[key]))}`;
                }
                html += `</td></tr>`;
            }
        }
        html += '</tbody></table>';
        document.getElementById('settings-container').innerHTML = html;

        if (editable) {
            document.getElementById('editSettingsBtn').style.display = 'none';
            document.getElementById('saveSettingsBtn').style.display = 'inline-block';
            document.getElementById('cancelEditBtn').style.display = 'inline-block';
        } else {
            document.getElementById('editSettingsBtn').style.display = 'inline-block';
            document.getElementById('saveSettingsBtn').style.display = 'none';
            document.getElementById('cancelEditBtn').style.display = 'none';
        }
    }

    function enableSettingsEdit() {
        renderSettings(currentSettings, true);
    }

    async function saveSettings() {
        const updatedSettings = {};
        document.querySelectorAll('#settings-container input').forEach(input => {
            const key = input.dataset.settingKey;
            try {
                updatedSettings[key] = JSON.parse(input.value);
            } catch (e) {
                updatedSettings[key] = input.value; // Fallback to string if not valid JSON
            }
        });

        try {
            const response = await fetch('/api/management/updateTerminalSettings', {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ terminalId, token, settings: updatedSettings })
            });
            const result = await response.json();
            if (!response.ok) throw new Error(result.error || 'Ошибка сохранения настроек');
            alert('Настройки успешно сохранены!');
            currentSettings = updatedSettings; // Update cached settings
            renderSettings(currentSettings, false);
        } catch (error) {
            alert(`Ошибка: ${error.message}`);
            console.error('Error saving settings:', error);
        }
    }

    function cancelSettingsEdit() {
        renderSettings(currentSettings, false);
    }

    async function sendCommand() {
        const commandId = document.getElementById('commandId').value;
        const parameter1 = document.getElementById('parameter1').value;
        const strParameter1 = document.getElementById('strParameter1').value;

        try {
            const response = await fetch('/api/management/sendCommand', {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ terminalId, token, commandId, parameter1, str_parameter1: strParameter1 })
            });
            const result = await response.json();
            if (!response.ok) throw new Error(result.error || 'Ошибка отправки команды');
            alert('Команда успешно отправлена!');
            // Optionally refresh packet log after sending command
            loadManagementData(terminalId, token); 
        } catch (error) {
            alert(`Ошибка: ${error.message}`);
            console.error('Error sending command:', error);
        }
    }

    function renderPacketLog(packetLog) {
        let html = '';
        if (packetLog && packetLog.length > 0) {
            html += '<table class="table table-striped table-bordered"><thead><tr><th>Дата/Время</th><th>Описание</th></tr></thead><tbody>';
            packetLog.forEach(log => {
                html += `<tr><td>${escapeHtml(new Date(log.time).toLocaleString())}</td><td>${escapeHtml(log.description)}</td></tr>`;
            });
            html += '</tbody></table>';
        } else {
            html += '<p>Нет данных лога пакетов.</p>';
        }
        document.getElementById('packet-log-container').innerHTML = html;
    }

    function showLoading(containerId) { document.getElementById(containerId).innerHTML = `<div class="loader"><div class="spinner-border text-primary" role="status"><span class="visually-hidden">Загрузка...</span></div><p class="mt-2">Загрузка данных...</p></div>`; }
    function showError(error, containerId) { document.getElementById(containerId).innerHTML = `<div class="alert alert-danger">${error.message || 'Произошла неизвестная ошибка'}</div>`; }
});
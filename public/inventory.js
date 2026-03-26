document.addEventListener('DOMContentLoaded', () => {
    const machineSelect = $('#machineSelectDropdownInput');
    const displayArea = $('#inventoryDisplayArea');
    const refreshBtn = $('#refreshInventoryBtn');
    
    const replenishModal = $('#replenishModal');
    const adjustModal = $('#adjustModal');
    let activeProductId = null;

    async function apiCall(endpoint, params) {
        const token = localStorage.getItem('token');
        if (!token) throw new Error('Token not found');
        const response = await fetch(`/api/${endpoint}`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ ...params, token })
        });
        if (!response.ok) {
            const err = await response.json().catch(() => ({ error: 'Request failed' }));
            throw new Error(err.error);
        }
        return response.json();
    }

    async function populateMachineFilter() {
        try {
            const cachedList = localStorage.getItem('machineListCache');
            let machines = [];
            if (cachedList) {
                try {
                    machines = JSON.parse(cachedList);
                } catch (e) { console.error("Failed to parse machine cache", e); }
            }
            if (machines.length === 0) {
                const result = await apiCall('machineList', { ItemsOnPage: 2000 });
                machines = result.items || [];
                localStorage.setItem('machineListCache', JSON.stringify(machines));
            }

            machineSelect.empty().append(new Option('', '')).trigger('change'); // Add a placeholder

            machines.forEach(m => {
                const displayText = `${m.name || ''} | ${m.address || ''}`.replace(/\s*\|\s*$/, '').trim();
                machineSelect.append(new Option(displayText, m.id));
            });

            machineSelect.select2({
                width: '100%',
                placeholder: "Выберите или найдите автомат...",
                allowClear: true
            });

        } catch (error) {
            console.error("Failed to populate machine filter:", error);
        }
    }

    // --- Event Listeners ---
    machineSelect.on('select2:select', e => {
        const machineId = e.params.data.id;
        if (machineId) loadAndDisplayInventory(machineId);
    });

    refreshBtn.on('click', () => {
        const machineId = machineSelect.val();
        if (machineId) {
            loadAndDisplayInventory(machineId);
        } else {
            alert('Сначала выберите автомат.');
        }
    });

    displayArea.on('click', '.replenish-btn', function() {
        const row = $(this).closest('tr');
        activeProductId = row.data('product-id');
        const productName = row.find('td:first').text();
        $('#replenishProductName').text(productName);
        replenishModal.show();
    });

    displayArea.on('click', '.adjust-btn', function() {
        const row = $(this).closest('tr');
        activeProductId = row.data('product-id');
        const productName = row.find('td:first').text();
        const currentQuantity = row.find('.quantity-value').text();
        $('#adjustProductName').text(productName);
        $('#actualQuantity').val(currentQuantity);
        adjustModal.show();
    });

    $('.closeModalBtn').on('click', () => {
        replenishModal.hide();
        adjustModal.hide();
        $('#replenishQuantity, #actualQuantity, #adjustmentReason').val('');
    });

    $('#saveReplenishBtn').on('click', handleReplenishSave);
    $('#saveAdjustBtn').on('click', handleAdjustSave);

    // --- Functions ---
    async function loadAndDisplayInventory(machineId) {
        if (!machineId || isNaN(parseInt(machineId, 10))) {
            displayArea.html('<div class="alert alert-warning">Не удалось определить ID автомата.</div>');
            return;
        }
        displayArea.html('<div class="text-center"><div class="spinner-border text-primary"></div><p>Загрузка матрицы и остатков...</p></div>');
        
        const ownerId = localStorage.getItem('owner_id');
        const token = localStorage.getItem('token');
        if (!ownerId || !token) {
            displayArea.html('<div class="alert alert-danger">Ошибка: ID организации или токен не найдены.</div>');
            return;
        }

        try {
            const response = await fetch(`/api/inventory/view/${machineId}?ownerId=${ownerId}&token=${token}`);
            const result = await response.json();

            if (!result.success) throw new Error(result.error);

            renderInventoryTable(result);

        } catch (error) {
            displayArea.html(`<div class="alert alert-danger">Ошибка загрузки остатков: ${error.message}</div>`);
        }
    }

    function renderInventoryTable(data) {
        const { productMatrix, localInventory } = data;
        const matrixProducts = productMatrix?.products || [];

        if (matrixProducts.length === 0) {
            displayArea.html('<p class="text-center text-muted">Для данного автомата не настроена товарная матрица или не удалось ее загрузить.</p>');
            return;
        }

        let tableHtml = `
            <table class="table table-striped table-hover">
                <thead>
                    <tr>
                        <th class="text-center">Слот</th>
                        <th>Товар</th>
                        <th class="text-center">Текущий остаток</th>
                        <th class="text-end">Действия</th>
                    </tr>
                </thead>
                <tbody>
        `;

        const localInventoryMap = new Map((localInventory || []).map(item => [item.product_name.toLowerCase(), item]));

        matrixProducts.sort((a, b) => a.item_id - b.item_id).forEach(matrixItem => {
            const productName = matrixItem.product_name;
            const localInventoryItem = localInventoryMap.get(productName.toLowerCase());
            const localQuantity = localInventoryItem ? localInventoryItem.quantity : 0;
            const localProductId = localInventoryItem ? localInventoryItem.product_id : matrixItem.product_id; // Fallback to matrix product_id

            tableHtml += `
                <tr data-product-id="${localProductId}">
                    <td class="text-center">${matrixItem.item_id}</td>
                    <td>${productName}</td>
                    <td class="text-center"><span class="quantity-value">${localQuantity}</span></td>
                    <td class="text-end">
                        <button class="btn btn-sm btn-success replenish-btn">Пополнить</button>
                        <button class="btn btn-sm btn-warning adjust-btn">Скорректировать</button>
                    </td>
                </tr>
            `;
        });

        tableHtml += '</tbody></table>';
        displayArea.html(tableHtml);
    }

    async function handleReplenishSave() {
        const addedQuantity = parseInt($('#replenishQuantity').val(), 10);
        if (!addedQuantity || addedQuantity <= 0) {
            alert('Введите корректное количество для пополнения.');
            return;
        }
        const payload = {
            ownerId: parseInt(localStorage.getItem('owner_id'), 10),
            userId: parseInt(localStorage.getItem('user_id'), 10),
            machineId: parseInt(machineSelect.val(), 10),
            productId: activeProductId,
            addedQuantity: addedQuantity
        };
        try {
            const result = await apiCall('inventory/replenish', payload);
            if (!result.success) throw new Error(result.error);
            const row = displayArea.find(`tr[data-product-id="${activeProductId}"]`);
            row.find('.quantity-value').text(result.quantity);
            row.addClass('table-success');
            setTimeout(() => row.removeClass('table-success'), 2000);
            $('.closeModalBtn').click();
        } catch (error) {
            alert(`Ошибка пополнения: ${error.message}`);
        }
    }

    async function handleAdjustSave() {
        const actualQuantity = parseInt($('#actualQuantity').val(), 10);
        if (isNaN(actualQuantity) || actualQuantity < 0) {
            alert('Введите корректное фактическое количество.');
            return;
        }

        const machineId = parseInt(machineSelect.val(), 10);
        const row = displayArea.find(`tr[data-product-id="${activeProductId}"]`);
        const currentQuantity = row.length ? parseInt(row.find('.quantity-value').text(), 10) || 0 : 0;
        const quantityChange = actualQuantity - currentQuantity;
        const productName = row.length ? row.find('td').eq(1).text().trim() : 'Товар не найден';

        const selectedMachineText = machineSelect.find('option:selected').text() || '';
        const parts = selectedMachineText.split('|').map(part => part.trim()).filter(Boolean);
        const machineLabel = parts[1] || parts[0] || `Автомат #${machineId}`;
        const qtyText = `${quantityChange > 0 ? '+' : ''}${quantityChange}шт.`;
        const reasonText = $('#adjustmentReason').val().trim();
        const expenseDescription = `${machineLabel}; ${productName} ${qtyText}`;

        const payload = {
            ownerId: parseInt(localStorage.getItem('owner_id'), 10),
            userId: parseInt(localStorage.getItem('user_id'), 10),
            machineId,
            productId: activeProductId,
            actualQuantity,
            reason: reasonText || 'Ручная корректировка',
            expenseDescription
        };
        try {
            const result = await apiCall('inventory/adjust', payload);
            if (!result.success) throw new Error(result.error);
            const row = displayArea.find(`tr[data-product-id="${activeProductId}"]`);
            row.find('.quantity-value').text(result.quantity);
            row.addClass('table-warning');
            setTimeout(() => row.removeClass('table-warning'), 2000);
            $('.closeModalBtn').click();
        } catch (error) {
            alert(`Ошибка корректировки: ${error.message}`);
        }
    }

    // Initial Load
    populateMachineFilter();
});

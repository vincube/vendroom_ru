document.addEventListener('DOMContentLoaded', () => {
    const $ = window.jQuery;
    if (!$) {
        console.error('jQuery is not loaded. Cannot initialize inventory filters.');
        return;
    }

    const machineFilter = $('#machineFilter');
    const productFilter = $('#productFilter');
    const ownerId = localStorage.getItem('owner_id');

    if (!ownerId) {
        console.error('Inventory Filters: Owner ID not found.');
        return;
    }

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

    async function populateFilters() {
        try {
            function normalizeMachines(raw) {
                try {
                    let arr = Array.isArray(raw) ? raw : (raw && raw.items) || [];
                    return arr.map(m => ({
                        id: m.id ?? m.machine_id ?? m.terminal_id ?? null,
                        name: m.name ?? m.text ?? '',
                        address: m.address ?? '',
                    }));
                } catch (e) { console.error('normalizeMachines failed', e); return []; }
            }

            const cachedMachines = localStorage.getItem('machineListCache');
            let allMachines = [];
            if (cachedMachines) {
                try {
                    allMachines = normalizeMachines(JSON.parse(cachedMachines));
                } catch (e) { console.error('Failed to parse machine cache', e); }
            }
            
            if (allMachines.length === 0) {
                const result = await apiCall('machineList', { ItemsOnPage: 2000, ownerId: ownerId });
                allMachines = normalizeMachines(result);
                try { localStorage.setItem('machineListCache', JSON.stringify(allMachines)); } catch(_){}
            }

            machineFilter.find('option').remove();
            const machinesCount = allMachines.length;
            machineFilter.append(new Option(`Все автоматы${machinesCount ? ` (${machinesCount})` : ''}`, ''));

            allMachines.forEach(m => {
                const displayText = `${m.name || ''}${m.address ? ' | ' + m.address : ''}`.trim();
                if (m.id != null) {
                    machineFilter.append(new Option(displayText || String(m.id), m.id));
                }
            });

            const productsRes = await apiCall('getLocalProducts', {});
            let products = (productsRes.success && Array.isArray(productsRes.items)) ? productsRes.items : [];

            productFilter.find('option').remove();
            const productsCount = products.length;
            productFilter.append(new Option(`Все товары${productsCount ? ` (${productsCount})` : ''}`, ''));

            products.forEach(p => {
                const name = p.name || p.product_name || '';
                const id = p.id ?? p.product_id ?? null;
                if (id != null) {
                    productFilter.append(new Option(name || String(id), id));
                }
            });

            // Инициализация Select2
            const $body = $(document.body);
            machineFilter.select2({ 
                width: '100%', 
                placeholder: "Все автоматы", 
                allowClear: true, 
                theme: 'bootstrap-5', 
                dropdownParent: machineFilter.closest('.card-body') // Привязка к родительской карточке
            });
            productFilter.select2({ 
                width: '100%', 
                placeholder: "Все товары", 
                allowClear: true, 
                theme: 'bootstrap-5', 
                dropdownParent: productFilter.closest('.card-body') // Привязка к родительской карточке
            });

        } catch (error) {
            console.error("Failed to populate inventory filters:", error);
        }
    }

    // Запускаем инициализацию
    populateFilters();
});

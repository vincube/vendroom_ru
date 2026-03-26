// --- START: Self-contained Inventory Actions Block for creation.html ---
(function() {
    'use strict';

    // Wait for the main DOM to be ready
    document.addEventListener('DOMContentLoaded', () => {
        // Find elements that are assumed to exist on the page
        const mainDisplayArea = document.getElementById('mainDisplayArea');
        const machineSelectDropdownInput = document.getElementById('machineSelectDropdownInput');

        if (!mainDisplayArea || !machineSelectDropdownInput) {
            console.error('Creation page is missing required elements for inventory actions.');
            return;
        }

        // This function creates and shows a popover for inventory actions
        function showInventoryPopover(anchorElement) {
            const existingPopover = document.getElementById('inventory-actions-popover');
            if (existingPopover) {
                existingPopover.remove();
            }

            const row = anchorElement.closest('tr');
            const cell = anchorElement.closest('td');
            if (!row || !cell) return;

            const productId = parseInt(cell.dataset.productId, 10);
            const productName = row.cells[1] ? row.cells[1].textContent.trim() : 'Неизвестный товар';

            if (!productId) {
                window.showStatus('Не удалось определить ID товара для этого слота.', 'warning');
                return;
            }

            const popover = document.createElement('div');
            popover.id = 'inventory-actions-popover';
            popover.className = 'inventory-popover';
            popover.innerHTML = `
                <div class="list-group">
                    <button type="button" class="list-group-item list-group-item-action text-success" data-action="replenish"><i class="bi bi-plus-circle me-2"></i>Пополнить</button>
                    <button type="button" class="list-group-item list-group-item-action text-warning" data-action="adjust"><i class="bi bi-pencil-square me-2"></i>Скорректировать</button>
                </div>
            `;
            document.body.appendChild(popover);
            const rect = anchorElement.getBoundingClientRect();
            popover.style.position = 'absolute';
            popover.style.top = `${window.scrollY + rect.bottom + 2}px`;
            popover.style.left = `${window.scrollX + rect.left - popover.offsetWidth + rect.width}px`;
            popover.style.display = 'block';
            popover.style.zIndex = '1060';

            popover.addEventListener('click', (e) => {
                const button = e.target.closest('button');
                if (!button) return;
                const action = button.dataset.action;
                window.__activeProductIdForInv = productId;

                if (action === 'replenish') {
                    const modal = document.getElementById('replenishModal');
                    modal.querySelector('#replenishProductName').textContent = productName;
                    modal.querySelector('#replenishQuantity').value = '';
                    window.openModal(modal);
                } else if (action === 'adjust') {
                    const modal = document.getElementById('adjustModal');
                    const currentQty = row.querySelector('.db-qty')?.textContent.trim() || '0';
                    modal.querySelector('#adjustProductName').textContent = productName;
                    modal.querySelector('#actualQuantity').value = currentQty;
                    modal.querySelector('#adjustmentReason').value = '';
                    
                    // Store all necessary context globally for the save handler
                    window.__activeProductNameForInv = productName;
                    window.__activeProductCurrentQty = parseInt(currentQty, 10) || 0;

                    window.openModal(modal);
                }
                popover.remove();
            });

            setTimeout(() => {
                document.addEventListener('click', function onClickOutside(event) {
                    if (!popover.contains(event.target) && !anchorElement.contains(event.target)) {
                        popover.remove();
                        document.removeEventListener('click', onClickOutside);
                    }
                });
            }, 0);
        }

        async function handleReplenishSave() {
            const machineId = machineSelectDropdownInput.dataset.selectedMachineId;
            const addedQuantity = parseInt(document.getElementById('replenishQuantity').value, 10);
            if (!machineId || !window.__activeProductIdForInv || !addedQuantity || addedQuantity <= 0) {
                window.showStatus('Данные неполные или некорректны.', 'error');
                return;
            }
            const payload = {
                ownerId: parseInt(localStorage.getItem('owner_id'), 10),
                userId: parseInt(localStorage.getItem('user_id'), 10),
                machineId: parseInt(machineId, 10),
                productId: window.__activeProductIdForInv,
                addedQuantity,
            };
            const btn = document.getElementById('saveReplenishBtn_cr');
            window.setLoadingState(true, btn, 'Сохранение...');
            try {
                const result = await window.apiCall('inventory/replenish', payload);
                if (!result.success) throw new Error(result.error);
                const row = mainDisplayArea.querySelector(`td.actions-cell[data-product-id="${window.__activeProductIdForInv}"]`);
                if (row) {
                    const qtyCell = row.closest('tr').querySelector('.db-qty');
                    if (qtyCell) qtyCell.textContent = result.quantity;
                }
                window.showStatus('Остаток пополнен.', 'success');
                window.closeModal(document.getElementById('replenishModal'));
            } catch (error) {
                window.showStatus(`Ошибка: ${error.message}`, 'error');
            } finally {
                window.setLoadingState(false, btn);
            }
        }

        async function handleAdjustSave() {
            const machineId = machineSelectDropdownInput.dataset.selectedMachineId;
            const actualQuantity = parseInt(document.getElementById('actualQuantity').value, 10);

            if (!machineId || !window.__activeProductIdForInv || isNaN(actualQuantity) || actualQuantity < 0) {
                window.showStatus('Данные неполные или некорректны.', 'error');
                return;
            }

            // --- START: Build TWO distinct reason strings ---
            const machineAddress = window.currentSelectedMachineFullData?.machine?.address?.trim() || '';
            const machineName = window.currentSelectedMachineFullData?.machine?.name?.trim();
            const productName = window.__activeProductNameForInv || 'Товар не найден';
            const currentQuantity = window.__activeProductCurrentQty || 0;
            const quantityChange = actualQuantity - currentQuantity;
            const userComment = document.getElementById('adjustmentReason').value.trim();

            // 1. Simple reason for inventory_log
            const simpleReason = userComment || 'Ручная корректировка';

            // 2. Detailed description for expenses table
            const machineLabel = machineAddress || machineName || `Автомат #${machineId}`;
            const qtyText = `${quantityChange > 0 ? '+' : ''}${quantityChange}шт.`;
            const detailedDescription = `${machineLabel}; ${productName} ${qtyText}`;
            // --- END: Build two strings ---

            const payload = {
                ownerId: parseInt(localStorage.getItem('owner_id'), 10),
                userId: parseInt(localStorage.getItem('user_id'), 10),
                machineId: parseInt(machineId, 10),
                productId: window.__activeProductIdForInv,
                actualQuantity,
                reason: simpleReason, // Send the simple reason for the log
                expenseDescription: detailedDescription, // Send the detailed description for the expense report
            };
            const btn = document.getElementById('saveAdjustBtn_cr');
            window.setLoadingState(true, btn, 'Сохранение...');
            try {
                const result = await window.apiCall('inventory/adjust', payload);
                if (!result.success) throw new Error(result.error);
                const row = mainDisplayArea.querySelector(`td.actions-cell[data-product-id="${window.__activeProductIdForInv}"]`);
                if (row) {
                    const qtyCell = row.closest('tr').querySelector('.db-qty');
                    if (qtyCell) qtyCell.textContent = result.quantity;
                }
                window.showStatus('Остаток скорректирован.', 'success');
                window.closeModal(document.getElementById('adjustModal'));
            } catch (error) {
                window.showStatus(`Ошибка: ${error.message}`, 'error');
            } finally {
                window.setLoadingState(false, btn);
            }
        }

// Initializes all event listeners for this block
function initializeInventoryActions() {
    // Use cloning to remove any previously attached event listeners, preventing double-submission.
    const saveReplenishBtn = document.getElementById('saveReplenishBtn_cr');
    if (saveReplenishBtn) {
        const newBtn = saveReplenishBtn.cloneNode(true);
        saveReplenishBtn.parentNode.replaceChild(newBtn, saveReplenishBtn);
        newBtn.onclick = handleReplenishSave;
    }

    const saveAdjustBtn = document.getElementById('saveAdjustBtn_cr');
    if (saveAdjustBtn) {
        const newBtn = saveAdjustBtn.cloneNode(true);
        saveAdjustBtn.parentNode.replaceChild(newBtn, saveAdjustBtn);
        newBtn.onclick = handleAdjustSave;
    }

    // Use event delegation for the edit buttons in the table
    mainDisplayArea.addEventListener('click', (event) => {
        const editButton = event.target.closest('.inv-edit-btn');
        if (editButton) {
            event.preventDefault();
            event.stopPropagation();
            showInventoryPopover(editButton);
        }
    });
    
    // Wire up close buttons for modals
    document.querySelectorAll('.closeInvModalBtn').forEach(btn => {
        btn.addEventListener('click', () => {
            window.closeModal(document.getElementById('replenishModal'));
            window.closeModal(document.getElementById('adjustModal'));
        });
    });
}

        // Expose necessary functions to the global scope if they are not already
        if (typeof window.openModal !== 'function') {
            window.openModal = function(el) { if(el) el.style.display = 'block'; };
        }
        if (typeof window.closeModal !== 'function') {
            window.closeModal = function(el) { if(el) el.style.display = 'none'; };
        }
        if (typeof window.setLoadingState !== 'function') {
            window.setLoadingState = function(isLoading, btn, text) { if(btn) btn.disabled = isLoading; };
        }
        if (typeof window.showStatus !== 'function') {
            window.showStatus = function(msg, type) { console.log(`${type}: ${msg}`); };
        }
        if (typeof window.apiCall !== 'function') {
            // Define a basic apiCall if it's not globally available from another script
            window.apiCall = async function(endpoint, params) {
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
            };
        }
        
        // Run the initialization
        initializeInventoryActions();
    });
})();
// --- END: Self-contained Inventory Actions Block ---

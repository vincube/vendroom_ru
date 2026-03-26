const test = require('node:test');
const assert = require('node:assert/strict');

const inventoryService = require('../services/inventoryService');

test('planStaleInventoryClosure returns warehouse return for positive stale quantity', () => {
    const plan = inventoryService.__test.planStaleInventoryClosure({ oldQuantity: 7, oldSlot: 3 });

    assert.deepEqual(plan, {
        shouldClose: true,
        logQuantityChange: -7,
        logReason: 'Замена товара в матрице',
        warehouseMovement: {
            movementType: 'RETURN_FROM_MACHINE',
            quantityChange: 7,
            costPriceMode: 'last_stock_in',
            commentMode: 'return_positive'
        }
    });
});

test('planStaleInventoryClosure closes zero stale quantity without warehouse movement', () => {
    const plan = inventoryService.__test.planStaleInventoryClosure({ oldQuantity: 0, oldSlot: 5 });

    assert.deepEqual(plan, {
        shouldClose: true,
        logQuantityChange: 0,
        logReason: 'Замена товара в матрице',
        warehouseMovement: null
    });
});

test('planStaleInventoryClosure reduces warehouse for negative stale quantity in active slot', () => {
    const plan = inventoryService.__test.planStaleInventoryClosure({ oldQuantity: -4, oldSlot: 2 });

    assert.deepEqual(plan, {
        shouldClose: true,
        logQuantityChange: 0,
        logReason: 'Замена товара в матрице (закрытие отрицательного остатка -4шт.)',
        warehouseMovement: {
            movementType: 'LOAD_TO_MACHINE',
            quantityChange: -4,
            costPriceMode: 'zero',
            commentMode: 'close_negative'
        }
    });
});

test('planStaleInventoryClosure ignores already-closed negative tails without active slot', () => {
    const plan = inventoryService.__test.planStaleInventoryClosure({ oldQuantity: -9, oldSlot: 0 });

    assert.equal(plan, null);
});

test('buildByMachineQuantityFilter keeps existing behavior when quantity filter is empty', () => {
    const filter = inventoryService.__test.buildByMachineQuantityFilter('', 2);

    assert.deepEqual(filter, {
        sql: 'AND i.quantity > 0',
        params: []
    });
});

test('buildByMachineQuantityFilter excludes empty-slot rows when quantity filter is set', () => {
    const filter = inventoryService.__test.buildByMachineQuantityFilter(5, 3);

    assert.deepEqual(filter, {
        sql: 'AND i.quantity > 0 AND i.quantity <= $3 AND COALESCE(i.slot, 0) > 0',
        params: [5]
    });
});

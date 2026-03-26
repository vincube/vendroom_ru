const express = require('express');
const router = express.Router();
const warehouseService = require('../services/warehouseService');

// POST /api/warehouse/stock-in
router.post('/stock-in', async (req, res) => {
    try {
        const { ownerId, userId, items } = req.body;
        const result = await warehouseService.recordStockIn({ ownerId, userId, items });
        res.json(result);
    } catch (error) {
        console.error('POST /api/warehouse/stock-in', error);
        res.status(500).json({ success: false, error: error.message });
    }
});

// POST /api/warehouse/expense
router.post('/expense', async (req, res) => {
    try {
        const { ownerId, userId, amount, description, category } = req.body;
        const result = await warehouseService.recordExpense({ ownerId, userId, amount, description, category });
        res.json({ success: true, data: result });
    } catch (error) {
        console.error('POST /api/warehouse/expense', error);
        res.status(500).json({ success: false, error: error.message });
    }
});

router.post('/stock-log', async (req, res) => {
    try {
        const { ownerId, productId, movementType, dateFrom, dateTo, pageNumber, itemsPerPage } = req.body;
        const result = await warehouseService.getStockLog({ ownerId, productId, movementType, dateFrom, dateTo, pageNumber, itemsPerPage });
        res.json(result);
    } catch (error) {
        console.error('POST /api/warehouse/stock-log', error);
        res.status(500).json({ success: false, error: error.message });
    }
});

router.post('/expenses-log', async (req, res) => {
    try {
        const { ownerId, dateFrom, dateTo, category, description, pageNumber, itemsPerPage } = req.body;
        const result = await warehouseService.getExpensesLog({ ownerId, dateFrom, dateTo, category, description, pageNumber, itemsPerPage });
        res.json(result);
    } catch (error) {
        console.error('POST /api/warehouse/expenses-log', error);
        res.status(500).json({ success: false, error: error.message });
    }
});

router.post('/expense/delete', async (req, res) => {
    try {
        const { id, ownerId } = req.body;
        const result = await warehouseService.deleteExpense({ id, ownerId });
        res.json({ success: true, data: result });
    } catch (error) {
        console.error('POST /api/warehouse/expense/delete', error);
        res.status(500).json({ success: false, error: error.message });
    }
});

router.post('/stock-in/batch', async (req, res) => {
    try {
        const { ownerId, userId, items, operationDate } = req.body;
        const result = await warehouseService.recordStockIn({ ownerId, userId, items, operationDate });
        res.json({ success: true, data: result });
    } catch (error) {
        console.error('POST /api/warehouse/stock-in/batch', error);
        res.status(500).json({ success: false, error: error.message });
    }
});

router.post('/expenses/batch', async (req, res) => {
    try {
        const { ownerId, userId, expenses, operationDate } = req.body;
        const result = await warehouseService.recordExpensesBatch({ ownerId, userId, expenses, operationDate });
        res.json({ success: true, data: result });
    } catch (error) {
        console.error('POST /api/warehouse/expenses/batch', error);
        res.status(500).json({ success: false, error: error.message });
    }
});

router.post('/initialize-machine-loads', async (req, res) => {
    try {
        const { ownerId, userId, operationDate } = req.body;
        const result = await warehouseService.initializeMachineLoads({ ownerId, userId, operationDate });
        res.json({ success: true, data: result });
    } catch (error) {
        console.error('POST /api/warehouse/initialize-machine-loads', error);
        res.status(500).json({ success: false, error: error.message });
    }
});

router.post('/summary', async (req, res) => {
    try {
        const { ownerId } = req.body;
        const result = await warehouseService.getWarehouseSummary({ ownerId });
        res.json(result);
    } catch (error) {
        console.error('POST /api/warehouse/summary', error);
        res.status(500).json({ success: false, error: error.message });
    }
});

router.post('/write-off', async (req, res) => {
    try {
        const { ownerId, userId, items, operationDate } = req.body;
        const result = await warehouseService.recordWriteOffs({ ownerId, userId, items, operationDate });
        res.json({ success: true, data: result });
    } catch (error) {
        console.error('POST /api/warehouse/write-off', error);
        res.status(500).json({ success: false, error: error.message });
    }
});

router.post('/stock-log/delete', async (req, res) => {
    try {
        const { id, ownerId } = req.body;
        const result = await warehouseService.deleteStockLogEntry({ id, ownerId });
        res.json(result);
    } catch (error) {
        console.error('POST /api/warehouse/stock-log/delete', error);
        res.status(500).json({ success: false, error: error.message });
    }
});

module.exports = router;

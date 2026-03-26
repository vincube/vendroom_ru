const db = require('./db');

/**
 * Records a generic stock movement.
 * @param {object} params
 * @param {number} params.ownerId
 * @param {number} params.userId
 * @param {number} params.productId
 * @param {string} params.movementType - e.g., 'STOCK_IN', 'LOAD_TO_MACHINE'
 * @param {number} params.quantityChange - Positive for additions, negative for removals.
 * @param {number} params.costPricePerItem - Cost in kopecks. Should be 0 for movements out of the warehouse.
 * @param {string} [params.comment]
 * @param {number} [params.relatedMachineId]
 * @returns {Promise<object>} The created stock_log record.
 */
async function recordStockMovement({ ownerId, userId, productId, movementType, quantityChange, costPricePerItem = 0, comment = null, relatedMachineId = null, operationDate = null }, dbClient = null) {
    if (!ownerId || !productId || !movementType || !quantityChange) {
        throw new Error('Missing required parameters for stock movement.');
    }

    const runner = dbClient || db;

    // Ensure we use a valid LOCAL products.id even if a Vendista product ID was passed from the client
    let localProductId = productId;
    try {
        const checkLocal = await runner.query('SELECT id FROM products WHERE id = $1', [productId]);
        if (checkLocal.rows.length === 0) {
            // Try to resolve by Vendista product id within the same owner (or ownerless legacy rows)
            const resolve = await runner.query(
                'SELECT id FROM products WHERE vendista_item_id = $1 AND (owner_id = $2 OR owner_id IS NULL) ORDER BY owner_id NULLS LAST LIMIT 1',
                [productId, ownerId]
            );
            if (resolve.rows.length) {
                localProductId = resolve.rows[0].id;
            } else {
                throw new Error(`Unknown product reference: ${productId}. Товар не найден в локальном справочнике.`);
            }
        }
    } catch (e) {
        // Re-throw with a clean message so the client sees a useful error
        throw new Error(e.message || 'Не удалось сопоставить товар с локальным справочником');
    }

    const sql = `
        INSERT INTO stock_log (owner_id, user_id, product_id, movement_type, quantity_change, cost_price_per_item, comment, related_machine_id, operation_date)
        VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9)
        RETURNING *;
    `;
    const params = [
        ownerId,
        userId,
        localProductId,
        movementType,
        quantityChange,
        costPricePerItem,
        comment,
        relatedMachineId,
        operationDate || new Date()
    ];

    const result = await runner.query(sql, params);
    return result.rows[0];
}

/**
 * Records a stock movement (e.g., new stock arrival) into the warehouse log.
 * @param {object} params
 * @param {number} params.ownerId
 * @param {number} params.userId
 * @param {Array<object>} params.items - Array of items to add.
 * @returns {Promise<object>} The result of the insertion.
 */
async function recordStockIn({ ownerId, userId, items, operationDate = null }) {
    if (!ownerId || !Array.isArray(items) || items.length === 0) {
        throw new Error('Owner ID and a non-empty array of items are required.');
    }

    const client = await db.getPool().connect();
    try {
        await client.query('BEGIN');

        const insertedItems = [];
        for (const item of items) {
            if (!item.productId || !item.quantity || item.costPrice === undefined) {
                throw new Error('Each item must have productId, quantity, and costPrice.');
            }
            const newRecord = await recordStockMovement({
                ownerId,
                userId,
                productId: item.productId,
                movementType: 'STOCK_IN',
                quantityChange: item.quantity, // Positive for stock in
                costPricePerItem: item.costPrice, // Cost in kopecks
                comment: item.comment,
                operationDate: operationDate // Pass operationDate
            }, client);
            insertedItems.push(newRecord);
        }

        await client.query('COMMIT');
        return { success: true, inserted: insertedItems.length, items: insertedItems };
    } catch (error) {
        await client.query('ROLLBACK');
        console.error('Failed to record stock in', error);
        throw error;
    } finally {
        client.release();
    }
}

async function initializeMachineLoads({ ownerId, userId, operationDate }) {
    if (!ownerId || !userId || !operationDate) {
        throw new Error('Owner ID, User ID, and Operation Date are required.');
    }

    const client = await db.getPool().connect();
    try {
        await client.query('BEGIN');

        // 1. Get all machines for the owner
        const machinesResult = await client.query('SELECT id FROM machines WHERE owner_id = $1', [ownerId]);
        const machineIds = machinesResult.rows.map(r => r.id);

        let totalLoadsCreated = 0;

        for (const machineId of machineIds) {
            // 2. Get current inventory for the machine from the local DB
            const inventoryResult = await client.query(
                'SELECT product_id, quantity FROM inventory WHERE machine_id = $1 AND owner_id = $2',
                [machineId, ownerId]
            );
            const inventoryMap = new Map(inventoryResult.rows.map(i => [i.product_id, i.quantity]));

            // 3. Get sales for the machine (last 90 days only for performance), grouped by product
            const salesResult = await client.query(
                `SELECT item_id as product_id, COUNT(*) as sold_quantity 
                 FROM sales 
                 WHERE machine_id = $1 AND owner_id = $2 
                   AND sale_time >= NOW() - INTERVAL '90 days'
                 GROUP BY item_id`,
                [machineId, ownerId]
            );
            const salesMap = new Map(salesResult.rows.map(s => [s.product_id, parseInt(s.sold_quantity, 10)]));

            // 4. Combine and calculate total load (sanitize product ids)
            const combinedProducts = new Set([...inventoryMap.keys(), ...salesMap.keys()]);
            const productIds = Array.from(combinedProducts)
              .map(pid => parseInt(pid, 10))
              .filter(pid => Number.isFinite(pid) && pid > 0);

            for (const productId of productIds) {
                const currentStock = inventoryMap.get(productId) || 0;
                const totalSold = salesMap.get(productId) || 0;
                const totalLoaded = currentStock + totalSold;

                if (totalLoaded > 0) {
                    // 5. Create 'LOAD_TO_MACHINE' record
                    await recordStockMovement({
                        ownerId,
                        userId,
                        productId: productId,
                        movementType: 'LOAD_TO_MACHINE',
                        quantityChange: -totalLoaded, // Negative because it's moving OUT of the warehouse
                        costPricePerItem: 0, // Cost is not relevant for this movement type
                        comment: 'Автоматическая инициализация загрузок',
                        relatedMachineId: machineId,
                        operationDate: operationDate
                    }, client); // Pass the client to use the same transaction
                    totalLoadsCreated++;
                }
            }
        }

        await client.query('COMMIT');
        return { success: true, machinesProcessed: machineIds.length, totalLoadRecordsCreated: totalLoadsCreated };
    } catch (error) {
        await client.query('ROLLBACK');
        console.error('Failed to initialize machine loads', error);
        throw error;
    } finally {
        client.release();
    }
}

/**
 * Records a general expense.
 * @param {object} params
 * @param {number} params.ownerId
 * @param {number} params.userId
 * @param {number} params.amount - Amount in kopecks.
 * @param {string} params.description
 * @param {string} params.category
 * @returns {Promise<object>} The newly created expense record.
 */
async function recordExpense({ ownerId, userId, amount, description, category }) {
    if (!ownerId || !amount || !description) {
        throw new Error('Owner ID, amount, and description are required.');
    }

    const sql = `
        INSERT INTO expenses (owner_id, user_id, amount, description, category)
        VALUES ($1, $2, $3, $4, $5)
        RETURNING *;
    `;
    const params = [ownerId, userId, amount, description, category];
    const result = await db.query(sql, params);
    return result.rows[0];
}

async function getStockLog({ ownerId, productId, movementType, dateFrom, dateTo, pageNumber = 1, itemsPerPage = 50 }) {
    if (!ownerId) {
        throw new Error('Owner ID is required to fetch stock log.');
    }

    let query = `
        SELECT
            sl.id,
            sl.owner_id,
            sl.user_id,
            sl.product_id,
            p.name AS product_name,
            sl.movement_type,
            sl.quantity_change,
            sl.cost_price_per_item,
            sl.movement_time,
            sl.operation_date, -- Выбираем дату операции
            sl.comment,
            sl.related_machine_id
        FROM
            stock_log sl
        JOIN
            products p ON sl.product_id = p.id
        WHERE
            sl.owner_id = $1
    `;
    const queryParams = [ownerId];
    let paramIndex = 2;

    if (productId) {
        query += ` AND sl.product_id = $${paramIndex++}`;
        queryParams.push(productId);
    }
    if (movementType && movementType !== 'ALL') {
        query += ` AND sl.movement_type = $${paramIndex++}`;
        queryParams.push(movementType);
    }
    if (dateFrom) {
        query += ` AND sl.operation_date >= $${paramIndex++}`;
        queryParams.push(dateFrom);
    }
    if (dateTo) {
        query += ` AND sl.operation_date <= $${paramIndex++}`;
        queryParams.push(dateTo);
    }

    // Count total items for pagination
    const countQuery = `SELECT COUNT(*) FROM (${query}) AS subquery`;
    const countResult = await db.query(countQuery, queryParams);
    const totalItems = parseInt(countResult.rows[0].count, 10);
    const totalPages = Math.ceil(totalItems / itemsPerPage);

    // Add ordering and pagination
    query += ` ORDER BY sl.operation_date DESC, sl.id DESC LIMIT $${paramIndex++} OFFSET $${paramIndex++}`;
    queryParams.push(itemsPerPage);
    queryParams.push((pageNumber - 1) * itemsPerPage);

    const result = await db.query(query, queryParams);

    return {
        success: true,
        items: result.rows,
        page: pageNumber,
        totalPages: totalPages,
        totalItems: totalItems
    };
}

async function getExpensesLog({ ownerId, dateFrom, dateTo, category, description, pageNumber = 1, itemsPerPage = 50 }) {
    if (!ownerId) {
        throw new Error('Owner ID is required to fetch expenses log.');
    }

    let query = `
        SELECT
            id,
            owner_id,
            user_id,
            amount,
            description,
            category,
            expense_time,
            operation_date -- Выбираем дату операции
        FROM
            expenses
        WHERE
            owner_id = $1
    `;
    const queryParams = [ownerId];
    let paramIndex = 2;

    if (dateFrom) {
        query += ` AND operation_date >= $${paramIndex++}`;
        queryParams.push(dateFrom);
    }
    if (dateTo) {
        query += ` AND operation_date <= $${paramIndex++}`;
        queryParams.push(dateTo);
    }
    if (category) {
        query += ` AND category ILIKE $${paramIndex++}`;
        queryParams.push(`%${category}%`);
    }
    if (description) {
        query += ` AND description ILIKE $${paramIndex++}`;
        queryParams.push(`%${description}%`);
    }

    // Count total items for pagination
    const countQuery = `SELECT COUNT(*) FROM (${query}) AS subquery`;
    const countResult = await db.query(countQuery, queryParams);
    const totalItems = parseInt(countResult.rows[0].count, 10);
    const totalPages = Math.ceil(totalItems / itemsPerPage);

    // Add ordering and pagination
    query += ` ORDER BY operation_date DESC, id DESC LIMIT $${paramIndex++} OFFSET $${paramIndex++}`;
    queryParams.push(itemsPerPage);
    queryParams.push((pageNumber - 1) * itemsPerPage);

    const result = await db.query(query, queryParams);

    return {
        success: true,
        items: result.rows,
        page: pageNumber,
        totalPages: totalPages,
        totalItems: totalItems
    };
}

async function getExpensesTotal({ ownerId, dateFrom, dateTo }) {
    if (!ownerId) {
        throw new Error('Owner ID is required to fetch expenses total.');
    }

    let query = `SELECT COALESCE(SUM(amount),0) AS total_amount FROM expenses WHERE owner_id = $1`;
    const params = [ownerId];
    let paramIdx = 2;
    if (dateFrom) {
        query += ` AND operation_date >= $${paramIdx++}`;
        params.push(dateFrom);
    }
    if (dateTo) {
        query += ` AND operation_date <= $${paramIdx++}`;
        params.push(dateTo);
    }
    const result = await db.query(query, params);
    const value = result.rows[0]?.total_amount || 0;
    return Number(value);
}

async function deleteExpense({ id, ownerId }) {
    if (!id || !ownerId) {
        throw new Error('Expense ID and Owner ID are required for deletion.');
    }

    const sql = `
        DELETE FROM expenses
        WHERE id = $1 AND owner_id = $2
        RETURNING id;
    `;
    const params = [id, ownerId];
    const result = await db.query(sql, params);
    if (result.rows.length === 0) {
        throw new Error(`Expense with ID ${id} not found or not owned by ownerId ${ownerId}.`);
    }
    return { success: true, deletedCount: result.rowCount };
}

/**
 * Records multiple expenses in a batch.
 * @param {object} params
 * @param {number} params.ownerId
 * @param {number} params.userId
 * @param {Array<object>} params.expenses - Array of expense objects (amount, description, category).
 * @returns {Promise<object>} The result of the batch insertion.
 */
async function recordExpensesBatch({ ownerId, userId, expenses, operationDate = null }, dbClient = null) {
    if (!ownerId || !Array.isArray(expenses) || expenses.length === 0) {
        throw new Error('Owner ID and a non-empty array of expenses are required.');
    }

    const client = dbClient || await db.getPool().connect();
    try {
        if (!dbClient) await client.query('BEGIN'); // Start transaction only if we created the client

        const insertedExpenses = [];
        for (const expense of expenses) {
            const { amount, description, category } = expense;
            if (!amount || !description) {
                throw new Error('Each expense must have amount and description.');
            }
            const sql = `
                INSERT INTO expenses (owner_id, user_id, amount, description, category, operation_date)
                VALUES ($1, $2, $3, $4, $5, $6)
                RETURNING *;
            `;
            const params = [ownerId, userId, amount, description, category, operationDate];
            const result = await client.query(sql, params);
            insertedExpenses.push(result.rows[0]);
        }

        if (!dbClient) await client.query('COMMIT'); // Commit only if we created the client
        return { success: true, insertedCount: insertedExpenses.length, items: insertedExpenses };
    } catch (error) {
        if (!dbClient) await client.query('ROLLBACK'); // Rollback only if we created the client
        console.error('Failed to record expenses batch', error);
        throw error;
    } finally {
        if (!dbClient) client.release(); // Release client only if we created it
    }
}

async function recordWriteOffs({ ownerId, userId, items, operationDate = null }) {
    if (!ownerId || !Array.isArray(items) || items.length === 0) {
        throw new Error('Owner ID and a non-empty array of items are required for write-off.');
    }

    const client = await db.getPool().connect();
    try {
        await client.query('BEGIN');

        let totalLossValue = 0;
        const writtenOffItems = [];

        for (const item of items) {
            if (!item.productId || !item.quantity || item.quantity <= 0) {
                throw new Error('Each write-off item must have a valid productId and a positive quantity.');
            }

            // Get the last cost price for the product
            const costResult = await client.query(
                `SELECT cost_price_per_item FROM stock_log WHERE product_id = $1 AND movement_type = 'STOCK_IN' AND owner_id = $2 ORDER BY operation_date DESC, id DESC LIMIT 1`,
                [item.productId, ownerId]
            );
            const lastCost = costResult.rows.length > 0 ? costResult.rows[0].cost_price_per_item : 0;
            totalLossValue += lastCost * item.quantity;

            const newRecord = await recordStockMovement({
                ownerId,
                userId,
                productId: item.productId,
                movementType: 'WRITE_OFF',
                quantityChange: -Math.abs(item.quantity),
                costPricePerItem: lastCost, // Record the cost at the time of write-off
                comment: item.comment,
                operationDate: operationDate
            }, client);
            writtenOffItems.push(newRecord);
        }

        // Create a single, aggregated expense entry for the write-off
        if (totalLossValue > 0) {
            await recordExpensesBatch({
                ownerId,
                userId,
                operationDate,
                expenses: [{
                    amount: totalLossValue,
                    description: `Списание товаров от ${new Date(operationDate).toLocaleDateString('ru-RU')}`,
                    category: 'Списания'
                }]
            }, client);
        }

        await client.query('COMMIT');
        return { success: true, writtenOffCount: writtenOffItems.length, items: writtenOffItems };
    } catch (error) {
        await client.query('ROLLBACK');
        console.error('Failed to record write-offs', error);
        throw error;
    } finally {
        client.release();
    }
}

async function getWarehouseSummary({ ownerId }) {
    if (!ownerId) {
        throw new Error('Owner ID is required for warehouse summary.');
    }

    const sql = `
        SELECT
            p.id AS product_id,
            p.name AS product_name,
            SUM(sl.quantity_change) AS on_hand_quantity,
            (
                SELECT cost_price_per_item
                FROM stock_log
                WHERE product_id = p.id AND movement_type = 'STOCK_IN' AND owner_id = $1
                ORDER BY operation_date DESC, id DESC
                LIMIT 1
            ) AS last_cost_price
        FROM
            stock_log sl
        JOIN
            products p ON sl.product_id = p.id
        WHERE
            sl.owner_id = $1
        GROUP BY
            p.id, p.name
        HAVING
            SUM(sl.quantity_change) != 0
        ORDER BY
            p.name;
    `;

    try {
        const { rows } = await db.query(sql, [ownerId]);
        return { success: true, items: rows };
    } catch (error) {
        console.error('Error fetching warehouse summary:', error);
        throw error;
    }
}

async function deleteStockLogEntry({ id, ownerId }) {
    if (!id || !ownerId) {
        throw new Error('Stock Log Entry ID and Owner ID are required for deletion.');
    }

    const sql = `
        DELETE FROM stock_log
        WHERE id = $1 AND owner_id = $2
        RETURNING id;
    `;
    const params = [id, ownerId];
    const result = await db.query(sql, params);
    if (result.rows.length === 0) {
        throw new Error(`Stock Log Entry with ID ${id} not found or not owned by ownerId ${ownerId}.`);
    }
    return { success: true, deletedCount: result.rowCount };
}

module.exports = {
    recordStockIn,
    recordExpense,
    recordStockMovement,
    getStockLog,
    getExpensesLog,
    getExpensesTotal,
    deleteExpense,
    recordExpensesBatch,
    initializeMachineLoads,
    getWarehouseSummary,
    recordWriteOffs,
    deleteStockLogEntry
};

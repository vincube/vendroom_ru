const db = require('./db');

async function getUnifiedInventoryLog(params) {
    const { ownerId, machineId, dateFrom, dateTo, logSource = 'all' } = params;

    if (!ownerId) {
        return { success: false, error: 'Owner ID is required' };
    }

    const queryParams = [ownerId];
    let machineFilter = '';
    let dateFilter = '';

    if (machineId) {
        queryParams.push(machineId);
        machineFilter = `AND machine_id = $${queryParams.length}`;
    }

    if (dateFrom) {
        queryParams.push(dateFrom);
        dateFilter += ` AND timestamp >= $${queryParams.length}`;
    }

    if (dateTo) {
        queryParams.push(dateTo);
        dateFilter += ` AND timestamp <= $${queryParams.length}`;
    }

    const inventoryLogQuery = `
        SELECT 
            il.id,
            il.timestamp,
            il.user_id,
            il.owner_id,
            il.machine_id,
            m.name as machine_name,
            il.product_id,
            p.name as product_name,
            il.change_type,
            il.quantity_change,
            il.reason,
            0 as cost_price_per_item, -- No cost in inventory_log
            'machine' as log_source
        FROM inventory_log il
        LEFT JOIN products p ON p.id = il.product_id
        LEFT JOIN machines m ON m.id = il.machine_id AND m.owner_id = il.owner_id
        WHERE il.owner_id = $1 ${machineFilter.replaceAll('machine_id', 'il.machine_id')} ${dateFilter.replaceAll('timestamp', 'il.timestamp')}
    `;

    const stockLogQuery = `
        SELECT 
            sl.id,
            sl.movement_time as timestamp,
            sl.user_id,
            sl.owner_id,
            sl.related_machine_id as machine_id,
            m.name as machine_name,
            sl.product_id,
            p.name as product_name,
            sl.movement_type as change_type,
            sl.quantity_change,
            sl.comment as reason,
            sl.cost_price_per_item,
            'warehouse' as log_source
        FROM stock_log sl
        LEFT JOIN products p ON p.id = sl.product_id
        LEFT JOIN machines m ON m.id = sl.related_machine_id AND m.owner_id = sl.owner_id
        WHERE sl.owner_id = $1 ${machineFilter.replaceAll('machine_id', 'sl.related_machine_id')} ${dateFilter.replaceAll('timestamp', 'sl.movement_time')}
    `;

    let finalQuery;

    if (logSource === 'machine') {
        finalQuery = inventoryLogQuery;
    } else if (logSource === 'warehouse') {
        finalQuery = stockLogQuery;
    } else { // 'all'
        finalQuery = `(${inventoryLogQuery}) UNION ALL (${stockLogQuery})`;
    }

    finalQuery += ' ORDER BY timestamp DESC LIMIT 1000'; // Add a reasonable limit

    try {
        const { rows } = await db.query(finalQuery, queryParams);
        return { success: true, items: rows };
    } catch (error) {
        console.error('Error executing unified log query:', error);
        return { success: false, error: 'Failed to fetch unified log data', details: error.message };
    }
}

async function getProfitabilityReport({ ownerId, productId, machineId, dateFrom, dateTo, groupBy = 'detailed', includeLosses = false, allowedMachineIds = null }) {
    if (!ownerId) {
        throw new Error('Owner ID is required for profitability report.');
    }

    const queryParams = [ownerId];
    let productFilter = '';
    let machineFilter = '';
    // Use date-based filtering consistently to avoid partial-day issues.
    // For sales (timestamp), cast to ::date so "Дата по" includes the entire day.
    let salesDateFilter = '';
    // For costs/expenses, fields are already dates.
    let costsDateFilter = '';

    if (productId) {
        queryParams.push(productId);
        productFilter = ` AND p.id = $${queryParams.length}`;
    }
    const normalizedAllowedMachineIds = Array.isArray(allowedMachineIds)
        ? allowedMachineIds.map(v => parseInt(v, 10)).filter(v => Number.isFinite(v))
        : null;

    if (machineId) {
        const selectedMachineId = parseInt(machineId, 10);
        if (normalizedAllowedMachineIds && !normalizedAllowedMachineIds.includes(selectedMachineId)) {
            machineFilter = ` AND 1 = 0`;
        } else {
            queryParams.push(selectedMachineId);
            machineFilter = ` AND s.machine_id = $${queryParams.length}`;
        }
    } else if (normalizedAllowedMachineIds) {
        if (!normalizedAllowedMachineIds.length) {
            machineFilter = ` AND 1 = 0`;
        } else {
            queryParams.push(normalizedAllowedMachineIds);
            machineFilter = ` AND s.machine_id = ANY($${queryParams.length})`;
        }
    }
    if (dateFrom) {
        queryParams.push(dateFrom);
        // Cast sale_time to date for inclusive day range
        salesDateFilter = ` AND s.sale_time::date >= $${queryParams.length}::date`;
        costsDateFilter = ` AND sl.operation_date >= $${queryParams.length}`;
    }
    if (dateTo) {
        queryParams.push(dateTo);
        // Cast sale_time to date for inclusive day range
        salesDateFilter += ` AND s.sale_time::date <= $${queryParams.length}::date`;
        costsDateFilter += ` AND sl.operation_date <= $${queryParams.length}`;
    }

    let reportQuery;

    const baseCTE = `
        WITH ProductCostsInRange AS (
            SELECT
                sl.product_id,
                SUM((sl.cost_price_per_item::numeric) * (sl.quantity_change::numeric)) AS total_cost_cents,
                SUM(sl.quantity_change) AS total_qty
            FROM stock_log sl
            WHERE sl.owner_id = $1 AND sl.movement_type = 'STOCK_IN' ${costsDateFilter}
            GROUP BY sl.product_id
        ),
        ProductCostsAllTime AS (
            SELECT
                sl.product_id,
                SUM((sl.cost_price_per_item::numeric) * (sl.quantity_change::numeric)) AS total_cost_cents,
                SUM(sl.quantity_change) AS total_qty
            FROM stock_log sl
            WHERE sl.owner_id = $1 AND sl.movement_type = 'STOCK_IN'
            GROUP BY sl.product_id
        ),
        ProductCosts AS (
            SELECT
                COALESCE(r.product_id, a.product_id) AS product_id,
                CASE
                    WHEN COALESCE(r.total_qty, 0) > 0 THEN (r.total_cost_cents / r.total_qty)
                    WHEN COALESCE(a.total_qty, 0) > 0 THEN (a.total_cost_cents / a.total_qty)
                    ELSE 0
                END AS weighted_cost_price_per_item
            FROM ProductCostsAllTime a
            FULL JOIN ProductCostsInRange r ON r.product_id = a.product_id
        ),
        SalesData AS (
            SELECT 
                s.machine_id, s.item_id, s.item_price_cents, p.id AS local_product_id, p.name AS product_name, m.address
            FROM sales s
            JOIN products p ON s.item_id = p.vendista_item_id AND (p.owner_id = $1 OR p.owner_id IS NULL)
            LEFT JOIN machines m ON s.machine_id = m.id AND m.owner_id = $1
            WHERE s.owner_id = $1 ${productFilter} ${machineFilter} ${salesDateFilter}
        ),
        WriteOffsInRange AS (
            SELECT
                sl.product_id,
                SUM(ABS(sl.quantity_change::numeric) * COALESCE(sl.cost_price_per_item::numeric, 0)) AS writeoff_cents
            FROM stock_log sl
            WHERE sl.owner_id = $1 AND sl.movement_type = 'WRITE_OFF' ${costsDateFilter}
            GROUP BY sl.product_id
        ),
        ExpensesInRange AS (
            SELECT COALESCE(SUM(amount), 0) AS expenses_cents
            FROM expenses
            WHERE owner_id = $1 ${costsDateFilter.replaceAll('sl.operation_date','operation_date')}
        ),
        RevByProdTotal AS (
            SELECT d.local_product_id, SUM(d.item_price_cents) AS revenue_cents
            FROM SalesData d
            GROUP BY d.local_product_id
        ),
        RevByProdAddr AS (
            SELECT COALESCE(d.address, d.machine_id::text) AS machine_name, d.local_product_id, SUM(d.item_price_cents) AS revenue_cents
            FROM SalesData d
            GROUP BY machine_name, d.local_product_id
        )
    `;

    switch (groupBy) {
        case 'product':
            reportQuery = `
                ${baseCTE}
                , Grouped AS (
                    SELECT
                        d.local_product_id,
                        d.product_name,
                        SUM(d.item_price_cents) as total_revenue_cents,
                        SUM(ROUND(COALESCE(pc.weighted_cost_price_per_item, 0))) as total_cost_cents,
                        COUNT(d.item_id) as total_quantity_sold
                    FROM SalesData d
                    LEFT JOIN ProductCosts pc ON d.local_product_id = pc.product_id
                    GROUP BY d.local_product_id, d.product_name
                )
                SELECT 
                    g.product_name,
                    g.total_revenue_cents,
                    g.total_cost_cents,
                    (g.total_revenue_cents - g.total_cost_cents ${includeLosses ? `- COALESCE(w.writeoff_cents,0)` : ``}) AS total_profit_cents,
                    g.total_quantity_sold,
                    false as is_total_row
                FROM Grouped g
                ${includeLosses ? `LEFT JOIN WriteOffsInRange w ON w.product_id = g.local_product_id` : ``}
                UNION ALL
                SELECT 
                    'Всего по товарам' AS product_name,
                    SUM(g.total_revenue_cents) AS total_revenue_cents,
                    SUM(g.total_cost_cents) AS total_cost_cents,
                    (SUM(g.total_revenue_cents - g.total_cost_cents) ${includeLosses ? `- COALESCE((SELECT SUM(writeoff_cents) FROM WriteOffsInRange),0) - COALESCE((SELECT expenses_cents FROM ExpensesInRange),0)` : ``}) AS total_profit_cents,
                    SUM(g.total_quantity_sold) AS total_quantity_sold,
                    true as is_total_row
                FROM Grouped g
                ORDER BY is_total_row DESC, total_profit_cents DESC
            `;
            break;
        case 'address':
            reportQuery = `
                ${baseCTE}
                , Grouped AS (
                    SELECT
                        COALESCE(d.address, d.machine_id::text) as machine_name,
                        SUM(d.item_price_cents) as total_revenue_cents,
                        SUM(ROUND(COALESCE(pc.weighted_cost_price_per_item, 0))) as total_cost_cents,
                        COUNT(d.item_id) as total_quantity_sold
                    FROM SalesData d
                    LEFT JOIN ProductCosts pc ON d.local_product_id = pc.product_id
                    GROUP BY machine_name
                )
                ${includeLosses ? `,
                AddrWriteOff AS (
                    SELECT rpa.machine_name,
                           SUM( COALESCE(w.writeoff_cents,0) * (rpa.revenue_cents / NULLIF(rpt.revenue_cents,0)) ) AS addr_writeoff_cents
                    FROM RevByProdAddr rpa
                    LEFT JOIN RevByProdTotal rpt ON rpt.local_product_id = rpa.local_product_id
                    LEFT JOIN WriteOffsInRange w ON w.product_id = rpa.local_product_id
                    GROUP BY rpa.machine_name
                )` : ``}
                SELECT g.machine_name,
                       g.total_revenue_cents,
                       g.total_cost_cents,
                       ${includeLosses ? `(g.total_revenue_cents - g.total_cost_cents - COALESCE(a.addr_writeoff_cents,0))` : `(g.total_revenue_cents - g.total_cost_cents)`} AS total_profit_cents,
                       g.total_quantity_sold,
                       false as is_total_row
                FROM Grouped g
                ${includeLosses ? `LEFT JOIN AddrWriteOff a ON a.machine_name = g.machine_name` : ``}
                UNION ALL
                                       SELECT 'Всего по адресам', 
                                       SUM(total_revenue_cents), 
                                       SUM(total_cost_cents), 
                                       (SUM(total_revenue_cents - total_cost_cents) ${includeLosses ? `- COALESCE((SELECT SUM(writeoff_cents) FROM WriteOffsInRange),0) - COALESCE((SELECT expenses_cents FROM ExpensesInRange),0)` : ``}), 
                                       SUM(total_quantity_sold), 
                                       true as is_total_row                 FROM Grouped
                ORDER BY is_total_row DESC, total_profit_cents DESC
            `;
            break;
        default: // 'detailed'
            reportQuery = `
                ${baseCTE}
                , Grouped AS (
                    SELECT
                        d.local_product_id,
                        d.product_name,
                        COALESCE(d.address, d.machine_id::text) as machine_name,
                        SUM(d.item_price_cents) as total_revenue_cents,
                        SUM(ROUND(COALESCE(pc.weighted_cost_price_per_item, 0))) as total_cost_cents,
                        COUNT(d.item_id) as total_quantity_sold
                    FROM SalesData d
                    LEFT JOIN ProductCosts pc ON d.local_product_id = pc.product_id
                    GROUP BY d.local_product_id, d.product_name, machine_name
                )
                SELECT 
                    g.product_name,
                    g.machine_name,
                    g.total_revenue_cents,
                    g.total_cost_cents,
                    ${includeLosses ? `(g.total_revenue_cents - g.total_cost_cents - COALESCE(w.writeoff_cents,0) * (g.total_revenue_cents / NULLIF(rpt.revenue_cents,0)))` : `(g.total_revenue_cents - g.total_cost_cents)`} AS total_profit_cents,
                    g.total_quantity_sold,
                    false as is_total_row 
                FROM Grouped g
                ${includeLosses ? `LEFT JOIN WriteOffsInRange w ON w.product_id = g.local_product_id LEFT JOIN RevByProdTotal rpt ON rpt.local_product_id = g.local_product_id` : ``}
                UNION ALL
                SELECT 'Всего', NULL, 
                       SUM(total_revenue_cents), 
                       SUM(total_cost_cents), 
                       (SUM(total_revenue_cents - total_cost_cents) ${includeLosses ? `- COALESCE((SELECT SUM(writeoff_cents) FROM WriteOffsInRange),0) - COALESCE((SELECT expenses_cents FROM ExpensesInRange),0)` : ``}), 
                       SUM(total_quantity_sold), 
                       true as is_total_row 
                FROM Grouped
                ORDER BY is_total_row DESC, total_profit_cents DESC
            `;
            break;
    }

    try {
        const result = await db.query(reportQuery, queryParams);
        // Inject total write-offs and expenses in totalRow fields for UI (optional)
        let items = result.rows;
        if (items && items.length){
            const hasTotal = items.some(r => r.is_total_row);
            if (hasTotal && includeLosses){
                let totalWriteoffs = 0, totalExpenses = 0;
                try {
                    const w = await db.query(`${baseCTE} SELECT COALESCE(SUM(writeoff_cents),0) AS s FROM WriteOffsInRange`, queryParams);
                    totalWriteoffs = (w.rows && w.rows[0] && w.rows[0].s) ? Number(w.rows[0].s) : 0;
                    const e = await db.query(`${baseCTE} SELECT COALESCE(expenses_cents,0) AS e FROM ExpensesInRange`, queryParams);
                    totalExpenses = (e.rows && e.rows[0] && e.rows[0].e) ? Number(e.rows[0].e) : 0;
                } catch(_){ }
                items = items.map(r => r.is_total_row ? Object.assign({}, r, { total_writeoff_cents: totalWriteoffs, total_expenses_cents: totalExpenses }) : r);
            }
        }
        const finalItems = items.length > 1 ? items : items.filter(r => !r.is_total_row);
        return { success: true, items: finalItems, groupBy: groupBy };
    } catch (error) {
        console.error('Error fetching profitability report:', error);
        throw new Error('Failed to fetch profitability report: ' + error.message);
    }
}

module.exports = { getUnifiedInventoryLog, getProfitabilityReport };

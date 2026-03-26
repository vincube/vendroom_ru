const db = require('./db');
const { _vendistaApiFetch } = require('./vendista');
const warehouseService = require('./warehouseService');

const LOCAL_TIMESTAMP_SQL = "TIMEZONE('Europe/Moscow', NOW())";

function isNumeric(val) {
    return val !== null && val !== '' && !isNaN(Number(val));
}

function normalizeTimestamp(raw) {
    if (!raw) return null;
    const str = String(raw).trim();
    return str.replace('T', ' ').replace(/([+-]\d{2}:?\d{2}|Z)$/i, '');
}

function formatQuantityDelta(qty) {
    if (!Number.isFinite(qty)) return '0шт.';
    const prefix = qty > 0 ? '+' : '';
    return `${prefix}${qty}шт.`;
}

async function getMachineMeta(client, ownerId, machineId) {
    const fallbackLabel = `Автомат #${machineId}`;
    if (!Number.isFinite(Number(machineId))) {
        return { label: fallbackLabel, address: null, name: null };
    }

    const machineRes = await client.query(
        'SELECT name, address FROM machines WHERE owner_id = $1 AND id = $2 LIMIT 1',
        [ownerId, machineId]
    );
    if (machineRes.rowCount > 0) {
        const row = machineRes.rows[0];
        const label = (row.address && row.address.trim()) || (row.name && row.name.trim()) || fallbackLabel;
        return { label, address: row.address, name: row.name };
    }

    const salesRes = await client.query(
        `SELECT machine_name AS name, machine_address AS address
         FROM sales
         WHERE owner_id = $1 AND machine_id = $2
         ORDER BY sale_time DESC
         LIMIT 1`,
        [ownerId, machineId]
    );
    if (salesRes.rowCount > 0) {
        const row = salesRes.rows[0];
        const label = (row.address && row.address.trim()) || (row.name && row.name.trim()) || fallbackLabel;
        return { label, address: row.address, name: row.name };
    }

    return { label: fallbackLabel, address: null, name: null };
}

function toNumberOrNull(value) {
    const num = Number(value);
    return Number.isFinite(num) ? num : null;
}

function sanitizeProductName(name, vendistaProductId) {
    const trimmed = typeof name === 'string' ? name.trim() : '';
    if (trimmed) return trimmed;
    if (Number.isFinite(vendistaProductId)) {
        return `Товар ${vendistaProductId}`;
    }
    return 'Товар без названия';
}

function planStaleInventoryClosure({ oldQuantity, oldSlot }) {
    const normalizedQuantity = Number(oldQuantity);
    const normalizedSlot = Number(oldSlot);
    const hasActiveSlot = Number.isFinite(normalizedSlot) && normalizedSlot > 0;
    const hasPositiveQuantity = Number.isFinite(normalizedQuantity) && normalizedQuantity > 0;

    // Only auto-close rows that still represent an active slot assignment,
    // or positive stock that must be returned from the machine.
    if (!hasActiveSlot && !hasPositiveQuantity) {
        return null;
    }

    if (normalizedQuantity > 0) {
        return {
            shouldClose: true,
            logQuantityChange: -normalizedQuantity,
            logReason: 'Замена товара в матрице',
            warehouseMovement: {
                movementType: 'RETURN_FROM_MACHINE',
                quantityChange: normalizedQuantity,
                costPriceMode: 'last_stock_in',
                commentMode: 'return_positive'
            }
        };
    }

    if (normalizedQuantity < 0) {
        return {
            shouldClose: true,
            logQuantityChange: 0,
            logReason: `Замена товара в матрице (закрытие отрицательного остатка ${formatQuantityDelta(normalizedQuantity)})`,
            warehouseMovement: {
                movementType: 'LOAD_TO_MACHINE',
                quantityChange: normalizedQuantity,
                costPriceMode: 'zero',
                commentMode: 'close_negative'
            }
        };
    }

    return {
        shouldClose: true,
        logQuantityChange: 0,
        logReason: 'Замена товара в матрице',
        warehouseMovement: null
    };
}

function buildByMachineQuantityFilter(quantityLte, nextParamIndex) {
    if (!isNumeric(quantityLte)) {
        return {
            sql: 'AND i.quantity > 0',
            params: []
        };
    }

    return {
        sql: `AND i.quantity > 0 AND i.quantity <= $${nextParamIndex} AND COALESCE(i.slot, 0) > 0`,
        params: [quantityLte]
    };
}

function parseBoolFlag(value, defaultValue = false) {
    if (value === undefined || value === null || value === '') return defaultValue;
    if (typeof value === 'boolean') return value;
    const normalized = String(value).trim().toLowerCase();
    if (['1', 'true', 'yes', 'on'].includes(normalized)) return true;
    if (['0', 'false', 'no', 'off'].includes(normalized)) return false;
    return defaultValue;
}

function buildServiceChangeTypeWhere({ includeLoaded, includeRemoved, includeAdjustments }) {
    const clauses = [];
    if (includeLoaded) clauses.push(`l.change_type IN ('REPLENISHMENT', 'SWAP_IN')`);
    if (includeRemoved) clauses.push(`l.change_type = 'SWAP_OUT'`);
    if (includeAdjustments) clauses.push(`l.change_type = 'ADJUSTMENT'`);
    return clauses.length ? `(${clauses.join(' OR ')})` : '1 = 0';
}

function parseSqlTimestampToMs(raw) {
    const str = normalizeTimestamp(raw);
    const match = str && str.match(/^(\d{4})-(\d{2})-(\d{2}) (\d{2}):(\d{2}):(\d{2})(?:\.(\d+))?$/);
    if (!match) return 0;
    const [, year, month, day, hour, minute, second, fraction = '0'] = match;
    const millis = Number(String(fraction).slice(0, 3).padEnd(3, '0')) || 0;
    return Date.UTC(
        Number(year),
        Number(month) - 1,
        Number(day),
        Number(hour),
        Number(minute),
        Number(second),
        millis
    );
}

function getServiceActionMeta(changeType, quantityChange) {
    const qty = Number(quantityChange) || 0;
    if (changeType === 'REPLENISHMENT') {
        return {
            bucket: 'load',
            direction: 'in',
            label: 'Загрузка',
            sourceLabel: 'Пополнение'
        };
    }
    if (changeType === 'SWAP_IN') {
        return {
            bucket: 'load',
            direction: 'in',
            label: 'Загрузка',
            sourceLabel: 'Смена товара'
        };
    }
    if (changeType === 'SWAP_OUT') {
        return {
            bucket: 'remove',
            direction: 'out',
            label: 'Изъятие',
            sourceLabel: 'Смена товара'
        };
    }
    if (changeType === 'ADJUSTMENT') {
        if (qty >= 0) {
            return {
                bucket: 'adjustment',
                direction: 'in',
                label: 'Корректировка +',
                sourceLabel: 'Корректировка'
            };
        }
        return {
            bucket: 'adjustment',
            direction: 'out',
            label: 'Корректировка -',
            sourceLabel: 'Корректировка'
        };
    }
    return {
        bucket: 'other',
        direction: qty >= 0 ? 'in' : 'out',
        label: changeType || 'Действие',
        sourceLabel: changeType || 'Действие'
    };
}

function createEmptyServiceSummary() {
    return {
        machinesServiced: 0,
        visitsCount: 0,
        rowsCount: 0,
        loadedQty: 0,
        removedQty: 0,
        adjustmentInQty: 0,
        adjustmentOutQty: 0,
        loadedCostCents: 0,
        loadedRetailCents: 0,
        removedCostCents: 0,
        removedRetailCents: 0,
        adjustmentInCostCents: 0,
        adjustmentInRetailCents: 0,
        adjustmentOutCostCents: 0,
        adjustmentOutRetailCents: 0,
        incassationCount: 0,
        incassatedAmountCents: 0
    };
}

function summarizeServiceSessions(sessions) {
    const summary = createEmptyServiceSummary();
    const machineIds = new Set();

    (Array.isArray(sessions) ? sessions : []).forEach(session => {
        if (Number.isFinite(Number(session.machine_id))) machineIds.add(Number(session.machine_id));
        summary.visitsCount += 1;
        const rows = Array.isArray(session.rows) ? session.rows : [];
        summary.rowsCount += rows.length;
        rows.forEach(row => {
            const qty = Number(row.quantity_abs) || 0;
            const cost = Number(row.cost_total_cents) || 0;
            const retail = Number(row.retail_total_cents) || 0;
            if (row.service_bucket === 'load') {
                summary.loadedQty += qty;
                summary.loadedCostCents += cost;
                summary.loadedRetailCents += retail;
            } else if (row.service_bucket === 'remove') {
                summary.removedQty += qty;
                summary.removedCostCents += cost;
                summary.removedRetailCents += retail;
            } else if (row.service_bucket === 'adjustment') {
                if (row.service_direction === 'in') {
                    summary.adjustmentInQty += qty;
                    summary.adjustmentInCostCents += cost;
                    summary.adjustmentInRetailCents += retail;
                } else {
                    summary.adjustmentOutQty += qty;
                    summary.adjustmentOutCostCents += cost;
                    summary.adjustmentOutRetailCents += retail;
                }
            }
        });
    });

    summary.machinesServiced = machineIds.size;
    return summary;
}

function aggregateServiceProducts(rows, bucket) {
    const normalizedRows = Array.isArray(rows) ? rows : [];
    const map = new Map();
    normalizedRows.forEach(row => {
        if (bucket && row.service_bucket !== bucket) return;
        const directionKey = row.service_bucket === 'adjustment' ? `:${row.service_direction}` : '';
        const productKey = `${row.product_id || 0}:${directionKey}`;
        if (!map.has(productKey)) {
            map.set(productKey, {
                product_id: row.product_id || null,
                product_name: row.product_name || 'Без названия',
                direction: row.service_direction,
                quantity: 0,
                cost_total_cents: 0,
                retail_total_cents: 0,
                events_count: 0,
                machines_count: 0,
                _machines: new Set()
            });
        }
        const target = map.get(productKey);
        target.quantity += Number(row.quantity_abs) || 0;
        target.cost_total_cents += Number(row.cost_total_cents) || 0;
        target.retail_total_cents += Number(row.retail_total_cents) || 0;
        target.events_count += 1;
        const machineId = Number(row.machine_id);
        if (Number.isFinite(machineId)) target._machines.add(machineId);
    });

    return Array.from(map.values())
        .map(item => ({
            product_id: item.product_id,
            product_name: item.product_name,
            direction: item.direction,
            quantity: item.quantity,
            cost_total_cents: item.cost_total_cents,
            retail_total_cents: item.retail_total_cents,
            events_count: item.events_count,
            machines_count: item._machines.size
        }))
        .sort((a, b) => {
            const qtyDiff = (Number(b.quantity) || 0) - (Number(a.quantity) || 0);
            if (qtyDiff !== 0) return qtyDiff;
            return String(a.product_name || '').localeCompare(String(b.product_name || ''), 'ru');
        });
}

function groupServiceRows(rows, sessionGapMinutes = 20) {
    const sortedRows = (Array.isArray(rows) ? rows : [])
        .slice()
        .sort((a, b) => {
            const machineDiff = (Number(a.machine_id) || 0) - (Number(b.machine_id) || 0);
            if (machineDiff !== 0) return machineDiff;
            const userDiff = (Number(a.user_id) || 0) - (Number(b.user_id) || 0);
            if (userDiff !== 0) return userDiff;
            const tsDiff = (Number(a.timestamp_ms) || 0) - (Number(b.timestamp_ms) || 0);
            if (tsDiff !== 0) return tsDiff;
            return (Number(a.id) || 0) - (Number(b.id) || 0);
        });

    const sessions = [];
    const sessionGapMs = Math.max(1, Number(sessionGapMinutes) || 20) * 60 * 1000;

    sortedRows.forEach(row => {
        const last = sessions[sessions.length - 1];
        const sameMachine = last && Number(last.machine_id) === Number(row.machine_id);
        const sameUser = last && Number(last.user_id || 0) === Number(row.user_id || 0);
        const withinGap = last && (Number(row.timestamp_ms) - Number(last.end_ts_ms) <= sessionGapMs);

        if (!last || !sameMachine || !sameUser || !withinGap) {
            sessions.push({
                session_id: `svc:${row.machine_id || 0}:${row.user_id || 0}:${row.timestamp_ms || 0}:${sessions.length + 1}`,
                machine_id: row.machine_id || null,
                machine_name: row.machine_name || '',
                machine_address: row.machine_address || '',
                terminal_id: row.terminal_id || null,
                user_id: row.user_id || null,
                started_at: row.timestamp,
                ended_at: row.timestamp,
                started_ts_ms: row.timestamp_ms || 0,
                end_ts_ms: row.timestamp_ms || 0,
                notes: new Set(),
                rows: []
            });
        }

        const session = sessions[sessions.length - 1];
        session.rows.push(row);
        if (row.reason) session.notes.add(String(row.reason).trim());
        if (row.source_label) session.notes.add(String(row.source_label).trim());
        if ((row.timestamp_ms || 0) > session.end_ts_ms) {
            session.end_ts_ms = row.timestamp_ms || 0;
            session.ended_at = row.timestamp;
        }
    });

    return sessions
        .map(session => {
            const orderedRows = session.rows
                .slice()
                .sort((a, b) => {
                    const slotA = Number.isFinite(Number(a.slot)) ? Number(a.slot) : Number.MAX_SAFE_INTEGER;
                    const slotB = Number.isFinite(Number(b.slot)) ? Number(b.slot) : Number.MAX_SAFE_INTEGER;
                    const slotDiff = slotA - slotB;
                    if (slotDiff !== 0) return slotDiff;
                    const tsDiff = (Number(a.timestamp_ms) || 0) - (Number(b.timestamp_ms) || 0);
                    if (tsDiff !== 0) return tsDiff;
                    return (Number(a.id) || 0) - (Number(b.id) || 0);
                });
            const summary = summarizeServiceSessions([{ ...session, rows: orderedRows }]);
            return {
                ...session,
                rows: orderedRows,
                notes: Array.from(session.notes).filter(Boolean),
                summary
            };
        })
        .sort((a, b) => (Number(b.end_ts_ms) || 0) - (Number(a.end_ts_ms) || 0));
}

function attachIncassationsToSessions(sessions, incassations, sessionGapMinutes = 20) {
    const normalizedSessions = Array.isArray(sessions) ? sessions : [];
    const normalizedIncassations = Array.isArray(incassations) ? incassations : [];
    const gapMs = Math.max(60, Number(sessionGapMinutes) || 20) * 60 * 1000;

    normalizedSessions.forEach(session => {
        session.incassations = [];
        session.incassated_amount_cents = 0;
    });

    const orphanIncassations = [];

    normalizedIncassations.forEach(inc => {
        const incTs = Number(inc.incassation_ts_ms) || 0;
        let bestSession = null;
        let bestDistance = Number.POSITIVE_INFINITY;

        normalizedSessions.forEach(session => {
            if (Number(session.machine_id) !== Number(inc.machine_id)) return;
            const start = Number(session.started_ts_ms) || 0;
            const end = Number(session.end_ts_ms) || 0;
            const nearWindowStart = start - gapMs;
            const nearWindowEnd = end + gapMs;
            if (incTs < nearWindowStart || incTs > nearWindowEnd) return;

            let distance = 0;
            if (incTs < start) distance = start - incTs;
            else if (incTs > end) distance = incTs - end;
            if (distance < bestDistance) {
                bestDistance = distance;
                bestSession = session;
            }
        });

        if (bestSession) {
            bestSession.incassations.push(inc);
            bestSession.incassated_amount_cents += Number(inc.incassated_amount_cents) || 0;
            inc.attached_session_id = bestSession.session_id;
        } else {
            orphanIncassations.push(inc);
        }
    });

    return {
        sessions: normalizedSessions,
        orphanIncassations
    };
}

async function resolveOwnerIdForUser(client, ownerId, userId) {
    const normalizedOwnerId = toNumberOrNull(ownerId);
    const normalizedUserId = toNumberOrNull(userId);
    if (!normalizedUserId) {
        if (!normalizedOwnerId) {
            throw new Error('Не удалось определить владельца: отсутствуют ownerId и userId.');
        }
        return normalizedOwnerId;
    }

    const ownerLookup = await client.query(
        `SELECT owner_id FROM app_users WHERE user_id = $1 ORDER BY updated_at DESC NULLS LAST LIMIT 1`,
        [normalizedUserId]
    );
    const ownerFromDb = toNumberOrNull(ownerLookup.rows[0]?.owner_id);
    if (Number.isFinite(ownerFromDb)) {
        if (normalizedOwnerId && normalizedOwnerId !== ownerFromDb) {
            console.warn(
                `[inventoryService] ownerId mismatch for user ${normalizedUserId}: passed ${normalizedOwnerId}, DB ${ownerFromDb}. Using DB value.`
            );
        }
        return ownerFromDb;
    }
    if (normalizedOwnerId) {
        return normalizedOwnerId;
    }
    throw new Error('Не удалось подтвердить владельца по userId.');
}

async function upsertProductRecord(client, { ownerId, vendistaProductId, productName }) {
    const normalizedOwnerId = toNumberOrNull(ownerId);
    if (!Number.isFinite(normalizedOwnerId)) {
        throw new Error('ownerId обязателен для работы с товарами.');
    }
    const normalizedVendistaId = toNumberOrNull(vendistaProductId);
    const safeName = sanitizeProductName(productName, normalizedVendistaId);

    if (Number.isFinite(normalizedVendistaId)) {
        const upsertSql = `
            INSERT INTO products (owner_id, name, vendista_item_id)
            VALUES ($1, $2, $3)
            ON CONFLICT (owner_id, vendista_item_id) DO UPDATE
            SET name = EXCLUDED.name
            RETURNING id, name, vendista_item_id;
        `;
        const res = await client.query(upsertSql, [normalizedOwnerId, safeName, normalizedVendistaId]);
        return res.rows[0];
    }

    const lookup = await client.query(
        'SELECT id, name, vendista_item_id FROM products WHERE owner_id = $1 AND vendista_item_id IS NULL AND name = $2 LIMIT 1',
        [normalizedOwnerId, safeName]
    );
    if (lookup.rowCount > 0) {
        return lookup.rows[0];
    }
    const insertSql = `
        INSERT INTO products (owner_id, name, vendista_item_id)
        VALUES ($1, $2, NULL)
        RETURNING id, name, vendista_item_id;
    `;
    const res = await client.query(insertSql, [normalizedOwnerId, safeName]);
    return res.rows[0];
}

async function resolveLocalProductRecord(client, { ownerId, productId, vendistaProductId, productName }) {
    const normalizedOwnerId = toNumberOrNull(ownerId);
    if (!Number.isFinite(normalizedOwnerId)) {
        throw new Error('ownerId обязателен для идентификации товара.');
    }
    const candidateLocalId = toNumberOrNull(productId);
    if (Number.isFinite(candidateLocalId)) {
        const existing = await client.query(
            'SELECT id, name, vendista_item_id FROM products WHERE owner_id = $1 AND id = $2',
            [normalizedOwnerId, candidateLocalId]
        );
        if (existing.rowCount > 0) {
            return existing.rows[0];
        }
        if (vendistaProductId == null) {
            vendistaProductId = candidateLocalId;
        }
    }
    const fallbackVendistaId = toNumberOrNull(
        vendistaProductId != null ? vendistaProductId : productId
    );
    return upsertProductRecord(client, {
        ownerId: normalizedOwnerId,
        vendistaProductId: fallbackVendistaId,
        productName
    });
}

async function getMachinesForFilter({ ownerId }) {
    if (!isNumeric(ownerId)) throw new Error('ownerId is required and must be a number.');
    const sql = `SELECT DISTINCT s.machine_id as id, s.machine_name as name, s.machine_address as address FROM sales s WHERE s.owner_id = $1 ORDER BY s.machine_name;`;
    const result = await db.query(sql, [ownerId]);
    return result.rows;
}

async function getProductsForFilter({ ownerId, searchTerm }) {
    if (!isNumeric(ownerId)) throw new Error('ownerId is required and must be a number.');
    const where = ['owner_id = $1'];
    const vals = [ownerId];
    if (searchTerm) {
        vals.push(`%${searchTerm.toLowerCase()}%`);
        where.push(`lower(name) LIKE $${vals.length}`);
    }
    const sql = `SELECT id, name FROM products WHERE ${where.join(' AND ')} ORDER BY name LIMIT 200;`;
    const result = await db.query(sql, vals);
    return result.rows;
}

async function getInventoryLog(filters) {
    const { ownerId, pageNumber = 1, itemsPerPage = 50, dateFrom, dateTo, machineId, productId, changeType, allowedMachineIds } = filters;
    if (!isNumeric(ownerId)) throw new Error('ownerId is required');

    const where = ['l.owner_id = $1'];
    const vals = [ownerId];

    const normalizedAllowedMachineIds = Array.isArray(allowedMachineIds)
        ? allowedMachineIds.map(v => parseInt(v, 10)).filter(v => Number.isFinite(v))
        : null;

    if (dateFrom) { vals.push(dateFrom); where.push(`l.timestamp::date >= $${vals.length}::date`); }
    if (dateTo) { vals.push(dateTo); where.push(`l.timestamp::date <= $${vals.length}::date`); }
    if (isNumeric(machineId)) {
        if (normalizedAllowedMachineIds && !normalizedAllowedMachineIds.includes(parseInt(machineId, 10))) {
            where.push('1 = 0');
        } else {
            vals.push(machineId);
            where.push(`l.machine_id = $${vals.length}`);
        }
    } else if (normalizedAllowedMachineIds) {
        if (!normalizedAllowedMachineIds.length) {
            where.push('1 = 0');
        } else {
            vals.push(normalizedAllowedMachineIds);
            where.push(`l.machine_id = ANY($${vals.length})`);
        }
    }
    if (isNumeric(productId)) { vals.push(productId); where.push(`l.product_id = $${vals.length}`); }
    if (changeType && changeType !== 'ALL') { vals.push(changeType); where.push(`l.change_type = $${vals.length}`); }

    const whereSql = `WHERE ${where.join(' AND ')}`;
    const countSql = `SELECT COUNT(*) as total_count, SUM(quantity_change) as total_change FROM inventory_log l ${whereSql}`;
    
    const offset = (pageNumber - 1) * itemsPerPage;
    const dataSql = `
        SELECT 
            l.id,
            TO_CHAR(l.timestamp, 'YYYY-MM-DD HH24:MI:SS.MS') as timestamp,
            l.change_type,
            l.quantity_change,
            l.reason,
            l.related_sale_id,
            l.user_id,
            l.slot,
            l.terminal_id,
            p.name as product_name,
            COALESCE(
                (SELECT s.machine_name FROM sales s WHERE s.machine_id = l.machine_id AND s.owner_id = l.owner_id ORDER BY s.sale_time DESC LIMIT 1),
                m.name
            ) as machine_name,
            COALESCE(
                (SELECT s.machine_address FROM sales s WHERE s.machine_id = l.machine_id AND s.owner_id = l.owner_id ORDER BY s.sale_time DESC LIMIT 1),
                m.address
            ) as machine_address
        FROM inventory_log l
        LEFT JOIN products p ON l.product_id = p.id
        LEFT JOIN machines m ON m.id = l.machine_id AND m.owner_id = l.owner_id
        ${whereSql}
        ORDER BY l.timestamp DESC
        LIMIT $${vals.length + 1} OFFSET $${vals.length + 2}
    `;

    const [countResult, dataResult] = await Promise.all([
        db.query(countSql, vals),
        db.query(dataSql, [...vals, itemsPerPage, offset])
    ]);

    const totalItems = parseInt(countResult.rows[0].total_count, 10) || 0;
    const totalChange = parseInt(countResult.rows[0].total_change, 10) || 0;

    return {
        items: dataResult.rows,
        totalItems,
        totalChange,
        page: pageNumber,
        pageSize: itemsPerPage,
        totalPages: Math.ceil(totalItems / itemsPerPage)
    };
}

async function getInventoryForMachine(ownerId, machineId) {
    const sql = `
        SELECT 
            p.id as product_id, 
            p.name as product_name, 
            COALESCE(i.quantity, 0) as quantity
        FROM products p
        LEFT JOIN inventory i ON p.id = i.product_id AND i.machine_id = $1 AND i.owner_id = $2
        WHERE p.owner_id = $2
        ORDER BY p.name;
    `;
    const result = await db.query(sql, [machineId, ownerId]);
    return result.rows;
}

async function adjustInventory({ ownerId, userId, machineId, productId, actualQuantity, reason, expenseDescription }) {
    const client = await db.getPool().connect();
    try {
        await client.query('BEGIN');
        ownerId = await resolveOwnerIdForUser(client, ownerId, userId);
        const productRecord = await resolveLocalProductRecord(client, { ownerId, productId });
        const localProductId = productRecord.id;
        const machineMeta = await getMachineMeta(client, ownerId, machineId);
        const machineLabel = machineMeta.label;
        const productLabel = productRecord.name || `Товар #${localProductId}`;

        const currentResult = await client.query('SELECT quantity FROM inventory WHERE owner_id = $1 AND machine_id = $2 AND product_id = $3', [ownerId, machineId, localProductId]);
        const currentQuantity = currentResult.rows[0]?.quantity || 0;
        const quantityChange = actualQuantity - currentQuantity;

        const upsertSql = `
            INSERT INTO inventory (owner_id, machine_id, product_id, quantity, updated_at) VALUES ($1, $2, $3, $4, NOW())
            ON CONFLICT (owner_id, machine_id, product_id) DO UPDATE SET quantity = EXCLUDED.quantity, updated_at = NOW() RETURNING slot, terminal_id;
        `;
        const upsertRes = await client.query(upsertSql, [ownerId, machineId, localProductId, actualQuantity]);
        const newSlot = upsertRes.rows[0].slot;
        const newTerminalId = upsertRes.rows[0].terminal_id;

        if (quantityChange !== 0) {
            const logSql = `
                INSERT INTO inventory_log (owner_id, user_id, machine_id, product_id, change_type, quantity_change, reason, slot, terminal_id, "timestamp")
                VALUES ($1, $2, $3, $4, 'ADJUSTMENT', $5, $6, $7, $8, ${LOCAL_TIMESTAMP_SQL});
            `;
            await client.query(logSql, [ownerId, userId, machineId, localProductId, quantityChange, reason, newSlot, newTerminalId]);

            // Create a corresponding expense record based on the cost price.
            // Positive quantityChange (found extra items) -> negative expense (contra-expense).
            // Negative quantityChange (missing items) -> positive expense (loss).
            const costRes = await client.query(
                `SELECT cost_price_per_item
                 FROM stock_log
                 WHERE owner_id = $1 AND product_id = $2 AND movement_type = 'STOCK_IN'
                 ORDER BY operation_date DESC, id DESC
                 LIMIT 1`,
                [ownerId, localProductId]
            );
            const lastCost = Number(costRes.rows[0]?.cost_price_per_item) || 0; // in kopecks per item
            const absQty = Math.abs(quantityChange);
            const amount = absQty * lastCost; // in kopecks

            if (amount > 0) {
                const signAdjustedAmount = quantityChange > 0 ? -amount : amount;
                const desc = expenseDescription && expenseDescription.trim()
                    ? expenseDescription.trim()
                    : `${machineLabel}; ${productLabel} ${formatQuantityDelta(quantityChange)}`;
                await warehouseService.recordExpensesBatch({
                    ownerId,
                    userId,
                    expenses: [{ amount: signAdjustedAmount, description: desc, category: 'Корректировка' }],
                    operationDate: new Date()
                }, client);
            }
        }
        await client.query('COMMIT');
        const responseProductId = Number(productId);
        return { product_id: Number.isFinite(responseProductId) ? responseProductId : localProductId, quantity: actualQuantity };
    } catch (e) {
        await client.query('ROLLBACK');
        throw e;
    } finally {
        client.release();
    }
}

// (moved require to top)

async function replenishInventory({ ownerId, userId, machineId, productId, addedQuantity }) {
    const client = await db.getPool().connect();
    try {
        await client.query('BEGIN');
        ownerId = await resolveOwnerIdForUser(client, ownerId, userId);
        const productRecord = await resolveLocalProductRecord(client, { ownerId, productId });
        const localProductId = productRecord.id;
        const machineMeta = await getMachineMeta(client, ownerId, machineId);
        const machineLabel = machineMeta.label;

        const upsertSql = `
            INSERT INTO inventory (owner_id, machine_id, product_id, quantity, updated_at) VALUES ($1, $2, $3, $4, NOW())
            ON CONFLICT (owner_id, machine_id, product_id) DO UPDATE SET quantity = inventory.quantity + EXCLUDED.quantity, updated_at = NOW() RETURNING quantity, slot, terminal_id;
        `;
        const res = await client.query(upsertSql, [ownerId, machineId, localProductId, addedQuantity]);
        const newQuantity = res.rows[0].quantity;
        const newSlot = res.rows[0].slot;
        const newTerminalId = res.rows[0].terminal_id;

        const logSql = `
            INSERT INTO inventory_log (owner_id, user_id, machine_id, product_id, change_type, quantity_change, reason, slot, terminal_id, "timestamp")
            VALUES ($1, $2, $3, $4, 'REPLENISHMENT', $5, 'Ручное пополнение', $6, $7, ${LOCAL_TIMESTAMP_SQL});
        `;
        await client.query(logSql, [ownerId, userId, machineId, localProductId, addedQuantity, newSlot, newTerminalId]);

        // Record stock movement out of warehouse
        await warehouseService.recordStockMovement({
            ownerId,
            userId,
            productId: localProductId,
            movementType: 'LOAD_TO_MACHINE',
            quantityChange: -addedQuantity, // Negative value for removal from stock
            costPricePerItem: 0, // Not relevant for this movement type
            comment: `Загрузка в автомат ${machineLabel}`,
            relatedMachineId: machineId
        });

        await client.query('COMMIT');
        const responseProductId = Number(productId);
        return { product_id: Number.isFinite(responseProductId) ? responseProductId : localProductId, quantity: newQuantity };
    } catch (e) {
        await client.query('ROLLBACK');
        throw e;
    } finally {
        client.release();
    }
}

async function batchSetInventory({ ownerId, userId, machineId, ingredients }) {
    if (!ingredients || ingredients.length === 0) {
        return { success: true, message: "No ingredients to update." };
    }
    const client = await db.getPool().connect();
    try {
        await client.query('BEGIN');
        ownerId = await resolveOwnerIdForUser(client, ownerId, userId);
        for (const item of ingredients) {
            const vendistaProductId = item.ingredient_id;
            const productName = item.product_name;
            const actualQuantity = item.loading;
            if (!productName) continue;

            const productRecord = await upsertProductRecord(client, {
                ownerId,
                vendistaProductId,
                productName
            });
            const localProductId = productRecord.id;

            const currentResult = await client.query('SELECT quantity FROM inventory WHERE owner_id = $1 AND machine_id = $2 AND product_id = $3', [ownerId, machineId, localProductId]);
            const currentQuantity = currentResult.rows[0]?.quantity || 0;
            const quantityChange = actualQuantity - currentQuantity;

            const upsertSql = `
                INSERT INTO inventory (owner_id, machine_id, product_id, quantity, updated_at) VALUES ($1, $2, $3, $4, NOW())
                ON CONFLICT (owner_id, machine_id, product_id) DO UPDATE SET quantity = EXCLUDED.quantity, updated_at = NOW();
            `;
            await client.query(upsertSql, [ownerId, machineId, localProductId, actualQuantity]);

            if (quantityChange !== 0) {
                const logSql = `
                    INSERT INTO inventory_log (owner_id, user_id, machine_id, product_id, change_type, quantity_change, reason, "timestamp")
                    VALUES ($1, $2, $3, $4, 'ADJUSTMENT', $5, 'Ручная установка остатков', ${LOCAL_TIMESTAMP_SQL});
                `;
                await client.query(logSql, [ownerId, userId, machineId, localProductId, quantityChange]);
            }
        }
        await client.query('COMMIT');
        return { success: true, updated: ingredients.length };
    } catch (e) {
        await client.query('ROLLBACK');
        throw e;
    } finally {
        client.release();
    }
}

async function updateInventoryOnSale({ ownerId, machineId, productId, productName, sellType, relatedSaleHash, saleTime, terminal_id }) {
    if (!productName) {
        console.warn(`Inventory update skipped: product name is missing for sale ${relatedSaleHash}`);
        return;
    }

    const client = await db.getPool().connect();
    let retrievedSlot = null;
    try {
        await client.query('BEGIN');

        const normalizedSaleTime = normalizeTimestamp(saleTime);

        const productRecord = await upsertProductRecord(client, {
            ownerId,
            vendistaProductId: productId,
            productName
        });
        const localProductId = productRecord.id;

        const updateSql = `
            INSERT INTO inventory (owner_id, machine_id, product_id, quantity, updated_at) VALUES ($1, $2, $3, -1, NOW())
            ON CONFLICT (owner_id, machine_id, product_id) DO UPDATE SET quantity = inventory.quantity - 1, updated_at = NOW();
        `;
        await client.query(updateSql, [ownerId, machineId, localProductId]);

        const sellTypeMapping = { 1: 'Продажа (нал)', 2: 'Продажа (безнал)', 4: 'Продажа (бонусы)' };
        const reason = sellTypeMapping[sellType] || `Продажа (тип ${sellType})`;

        // Look up the correct slot from the inventory table
        const slotResult = await client.query('SELECT slot FROM inventory WHERE owner_id = $1 AND machine_id = $2 AND product_id = $3', [ownerId, machineId, localProductId]);
        retrievedSlot = slotResult.rows[0]?.slot ?? null;

        const logSql = `
            INSERT INTO inventory_log (owner_id, machine_id, product_id, change_type, quantity_change, reason, "timestamp", slot, terminal_id)
            VALUES ($1, $2, $3, 'SALE', -1, $4, COALESCE($5::timestamp, ${LOCAL_TIMESTAMP_SQL}), $6, $7);
        `;
        await client.query(logSql, [ownerId, machineId, localProductId, reason, normalizedSaleTime, retrievedSlot, terminal_id]);

        await client.query('COMMIT');
    } catch (e) {
        await client.query('ROLLBACK');
        await logInventoryErrorToDb({
            ownerId,
            machineId,
            productId,
            error: e,
            context: 'updateInventoryOnSale',
            saleHash: relatedSaleHash,
            slot: retrievedSlot,
            terminal_id
        });
        console.error(`[inventoryService] Failed to update stock for sale ${relatedSaleHash}:`, e.message);
    } finally {
        client.release();
    }
}

async function setMachineInventoryState({ ownerId, userId, machineId, terminalId, inventoryState }) {
    const client = await db.getPool().connect();
    try {
        await client.query('BEGIN');
        ownerId = await resolveOwnerIdForUser(client, ownerId, userId);
        const machineMeta = await getMachineMeta(client, ownerId, machineId);
        const machineLabel = machineMeta.label;

        const normalizedState = Array.isArray(inventoryState) ? inventoryState : [];
        const vendistaIds = Array.from(new Set(
            normalizedState
                .map(item => Number(item?.product_id))
                .filter(Number.isFinite)
        ));

        let productByVendistaId = new Map();
        if (vendistaIds.length > 0) {
            const existingProductsRes = await client.query(
                'SELECT id, name, vendista_item_id FROM products WHERE owner_id = $1 AND vendista_item_id = ANY($2::int[])',
                [ownerId, vendistaIds]
            );
            productByVendistaId = new Map(existingProductsRes.rows.map(r => [r.vendista_item_id, r]));
        }

        const currentInventoryRes = await client.query(
            'SELECT product_id, quantity, slot, terminal_id FROM inventory WHERE owner_id = $1 AND machine_id = $2',
            [ownerId, machineId]
        );
        const currentInventoryMap = new Map(
            currentInventoryRes.rows.map(r => [r.product_id, { quantity: r.quantity, slot: r.slot, terminalId: r.terminal_id }])
        );

        const processedProductIds = new Set();
        const defaultTerminalId = Number.isFinite(Number(terminalId)) ? Number(terminalId) : null;

        for (const rawItem of normalizedState) {
            const vendistaProductId = Number(rawItem?.product_id);
            if (!Number.isFinite(vendistaProductId)) continue;

            const slotCandidate = Number(rawItem?.slot);
            const resolvedSlot = Number.isFinite(slotCandidate) ? slotCandidate : null;

            const perItemTerminal = Number(rawItem?.terminal_id);
            const resolvedTerminalId = Number.isFinite(perItemTerminal) ? perItemTerminal : defaultTerminalId;

            const actualQuantity = Number(rawItem?.loading);
            if (!Number.isFinite(actualQuantity)) continue;

            let productName = typeof rawItem?.product_name === 'string' ? rawItem.product_name.trim() : '';
            const existingProduct = productByVendistaId.get(vendistaProductId);

            if (!productName && existingProduct?.name) {
                productName = existingProduct.name;
            }
            if (!productName) {
                productName = `Товар ${vendistaProductId}`;
            }

            let productRow = existingProduct;
            if (!productRow || productRow.name !== productName) {
                productRow = await upsertProductRecord(client, {
                    ownerId,
                    vendistaProductId,
                    productName
                });
                if (Number.isFinite(vendistaProductId)) {
                    productByVendistaId.set(vendistaProductId, productRow);
                }
            }

            const localProductId = productRow.id;
            const existingEntry = currentInventoryMap.get(localProductId);
            const currentQuantity = existingEntry?.quantity || 0;
            const quantityChange = actualQuantity - currentQuantity;

            const upsertSql = `
                INSERT INTO inventory (owner_id, machine_id, product_id, quantity, slot, terminal_id, updated_at)
                VALUES ($1, $2, $3, $4, $5, $6, NOW())
                ON CONFLICT (owner_id, machine_id, product_id) DO UPDATE
                SET quantity = EXCLUDED.quantity,
                    slot = EXCLUDED.slot,
                    terminal_id = EXCLUDED.terminal_id,
                    updated_at = NOW()
                RETURNING slot, terminal_id;
            `;
            const upsertRes = await client.query(upsertSql, [
                ownerId,
                machineId,
                localProductId,
                actualQuantity,
                resolvedSlot,
                resolvedTerminalId
            ]);
            const persistedSlot = upsertRes.rows[0]?.slot ?? resolvedSlot;
            const persistedTerminalId = upsertRes.rows[0]?.terminal_id ?? resolvedTerminalId;

            if (quantityChange !== 0) {
                const changeType = existingEntry ? 'ADJUSTMENT' : 'SWAP_IN';
                const logSql = `
                    INSERT INTO inventory_log (owner_id, user_id, machine_id, product_id, change_type, quantity_change, reason, slot, terminal_id, "timestamp")
                    VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, ${LOCAL_TIMESTAMP_SQL});
                `;
                await client.query(logSql, [
                    ownerId,
                    userId,
                    machineId,
                    localProductId,
                    changeType,
                    quantityChange,
                    'Установка остатков из матрицы',
                    persistedSlot,
                    persistedTerminalId
                ]);

                // Reflect machine delta on warehouse stock as movements
                try {
                    if (quantityChange > 0) {
                        // Items loaded into machine -> decrease warehouse stock
                        await warehouseService.recordStockMovement({
                            ownerId,
                            userId,
                            productId: localProductId,
                            movementType: 'LOAD_TO_MACHINE',
                            quantityChange: -quantityChange,
                            costPricePerItem: 0,
                            comment: `Синхронизация остатков (матрица): загрузка в автомат ${machineLabel}`,
                            relatedMachineId: machineId,
                            operationDate: new Date()
                        });
                    } else if (quantityChange < 0) {
                        // Items removed from machine -> return to warehouse stock
                        let lastCostPrice = 0;
                        try {
                            const costQ = await client.query(
                                `SELECT cost_price_per_item 
                                 FROM stock_log 
                                 WHERE owner_id = $1 AND product_id = $2 AND movement_type = 'STOCK_IN' 
                                 ORDER BY operation_date DESC, id DESC 
                                 LIMIT 1`,
                                [ownerId, localProductId]
                            );
                            lastCostPrice = Number(costQ.rows[0]?.cost_price_per_item) || 0;
                        } catch { /* ignore cost lookup errors */ }
                        await warehouseService.recordStockMovement({
                            ownerId,
                            userId,
                            productId: localProductId,
                            movementType: 'RETURN_FROM_MACHINE',
                            quantityChange: Math.abs(quantityChange),
                            costPricePerItem: lastCostPrice,
                            comment: `Синхронизация остатков (матрица): возврат из автомата ${machineLabel}`,
                            relatedMachineId: machineId,
                            operationDate: new Date()
                        });
                    }
                } catch (wErr) {
                    // Do not fail whole operation due to warehouse sync issues; log and continue
                    console.warn('[inventoryService] Warehouse sync during setMachineInventoryState failed:', wErr.message || String(wErr));
                }
            }

            processedProductIds.add(localProductId);
        }

        for (const [productId, { quantity: oldQuantity, slot: oldSlot, terminalId: oldTerminal }] of currentInventoryMap.entries()) {
            const closurePlan = !processedProductIds.has(productId)
                ? planStaleInventoryClosure({ oldQuantity, oldSlot })
                : null;

            if (closurePlan?.shouldClose) {
                const updateRes = await client.query(
                    `UPDATE inventory
                     SET quantity = 0,
                         slot = 0,
                         terminal_id = COALESCE($4, terminal_id),
                         updated_at = NOW()
                     WHERE owner_id = $1 AND machine_id = $2 AND product_id = $3
                     RETURNING terminal_id;`,
                    [ownerId, machineId, productId, defaultTerminalId]
                );
                const persistedTerminalId = updateRes.rows[0]?.terminal_id ?? oldTerminal ?? defaultTerminalId;
                const logSlot = Number.isFinite(oldSlot) ? oldSlot : 0;

                const logSql = `
                    INSERT INTO inventory_log (owner_id, user_id, machine_id, product_id, change_type, quantity_change, reason, slot, terminal_id, "timestamp")
                    VALUES ($1, $2, $3, $4, 'SWAP_OUT', $5, $6, $7, $8, ${LOCAL_TIMESTAMP_SQL});
                `;
                await client.query(logSql, [
                    ownerId,
                    userId,
                    machineId,
                    productId,
                    closurePlan.logQuantityChange,
                    closurePlan.logReason,
                    logSlot,
                    persistedTerminalId
                ]);

                if (closurePlan.warehouseMovement) {
                    let movementCostPrice = 0;
                    if (closurePlan.warehouseMovement.costPriceMode === 'last_stock_in') {
                        const lastCostResult = await client.query(
                            `SELECT cost_price_per_item
                             FROM stock_log
                             WHERE owner_id = $1 AND product_id = $2 AND movement_type = 'STOCK_IN'
                             ORDER BY operation_date DESC, id DESC
                             LIMIT 1`,
                            [ownerId, productId]
                        );
                        movementCostPrice = lastCostResult.rows[0]?.cost_price_per_item || 0;
                    }

                    const movementComment = closurePlan.warehouseMovement.commentMode === 'close_negative'
                        ? `Синхронизация остатков (матрица): закрытие отрицательного остатка при замене товара в автомате ${machineLabel}`
                        : `Возврат из автомата ${machineLabel}`;

                    await warehouseService.recordStockMovement({
                        ownerId,
                        userId,
                        productId,
                        movementType: closurePlan.warehouseMovement.movementType,
                        quantityChange: closurePlan.warehouseMovement.quantityChange,
                        costPricePerItem: movementCostPrice,
                        comment: movementComment,
                        relatedMachineId: machineId
                    }, client);
                }
            }
        }

        await client.query('COMMIT');
        return { success: true };

    } catch (e) {
        await client.query('ROLLBACK');
        throw e;
    } finally {
        client.release();
    }
}

async function getInventoryView({ ownerId, machineId, token }) {
    const machineResult = await _vendistaApiFetch(`/machines/${machineId}`, 'get', token);
    if (!machineResult.success) throw new Error(machineResult.error || 'Не удалось получить данные автомата');
    const machine = machineResult.item;

    let productMatrix = null;
    if (machine.product_matrix_id) {
        const matrixResult = await _vendistaApiFetch(`/productmatrix/${machine.product_matrix_id}`, 'get', token);
        if (matrixResult.success) productMatrix = matrixResult.item;
    }

    const localInventory = await getInventoryForMachine(ownerId, machineId);

    return { success: true, productMatrix, localInventory };
}

async function initializeAllMachinesInventory({ ownerId, userId, token }) {
    const machineListResult = await _vendistaApiFetch('/machines', 'get', token, null, { ItemsOnPage: 2000 });
    if (!machineListResult.success) throw new Error('Не удалось получить список автоматов для инициализации.');

    const machines = machineListResult.items || [];
    let processedCount = 0;
    let errorCount = 0;

    for (const machine of machines) {
        try {
            const machineDetails = await _vendistaApiFetch(`/machines/${machine.id}`, 'get', token);
            if (!machineDetails.success || !machineDetails.item) {
                throw new Error('Не удалось получить детали автомата.');
            }
            const matrixId = machineDetails.item.product_matrix_id;
            if (!matrixId) {
                throw new Error('Матрица продуктов не привязана к автомату.');
            }

            const matrixResult = await _vendistaApiFetch(`/productmatrix/${matrixId}`, 'get', token);
            if (!matrixResult.success || !matrixResult.item || !Array.isArray(matrixResult.item.products)) {
                throw new Error('Не удалось получить состав товарной матрицы.');
            }
            const matrixProducts = matrixResult.item.products;

            const ingredientsResult = await _vendistaApiFetch(`/machines/${machine.id}/ingredients`, 'get', token);
            const ingredients = ingredientsResult.success && Array.isArray(ingredientsResult.items) ? ingredientsResult.items : [];
            const ingredientsMapByName = new Map(ingredients.map(ing => [ing.ingredient_name.trim().toLowerCase(), ing]));

            const inventoryState = matrixProducts.map(matrixProduct => {
                const productNameLower = matrixProduct.product_name.trim().toLowerCase();
                const correspondingIngredient = ingredientsMapByName.get(productNameLower);
                const loadingValue = correspondingIngredient ? (Number(correspondingIngredient.loading) || 0) : 0;
                
                return {
                    product_id: matrixProduct.product_id,
                    product_name: matrixProduct.product_name,
                    slot: matrixProduct.item_id,
                    loading: loadingValue
                };
            });

            await setMachineInventoryState({
                ownerId,
                userId,
                machineId: machine.id,
                terminalId: machine.terminal_id,
                inventoryState
            });
            processedCount++;
        } catch (e) {
            console.error(`Failed to initialize inventory for machine ${machine.id} (${machine.name}):`, e.message);
            errorCount++;
        }
    }
    return { processedCount, errorCount };
}

async function getInventorySummary({ ownerId, machineId, productId, allowedMachineIds }) {
    if (!isNumeric(ownerId)) throw new Error('ownerId is required and must be a number.');
    
    const where = ['i.owner_id = $1'];
    const vals = [ownerId];
    const normalizedAllowedMachineIds = Array.isArray(allowedMachineIds)
        ? allowedMachineIds.map(v => parseInt(v, 10)).filter(v => Number.isFinite(v))
        : null;

    if (isNumeric(machineId)) {
        const selectedMachineId = parseInt(machineId, 10);
        if (normalizedAllowedMachineIds && !normalizedAllowedMachineIds.includes(selectedMachineId)) {
            where.push('1 = 0');
        } else {
            vals.push(selectedMachineId);
            where.push(`i.machine_id = $${vals.length}`);
        }
    } else if (normalizedAllowedMachineIds) {
        if (!normalizedAllowedMachineIds.length) {
            where.push('1 = 0');
        } else {
            vals.push(normalizedAllowedMachineIds);
            where.push(`i.machine_id = ANY($${vals.length})`);
        }
    }
    if (isNumeric(productId)) {
        vals.push(productId);
        where.push(`i.product_id = $${vals.length}`);
    }

    const sql = `
        SELECT 
            p.id as product_id,
            p.name as product_name,
            SUM(i.quantity) as total_quantity
        FROM inventory i
        JOIN products p ON i.product_id = p.id
        WHERE ${where.join(' AND ')}
        GROUP BY p.id, p.name
        HAVING SUM(i.quantity) > 0
        ORDER BY p.name;
    `;
    const result = await db.query(sql, vals);
    return { success: true, items: result.rows };
}

// Returns per-product overlay for a machine from local DB:
// - current_quantity: current quantity from inventory
// - last_correction_qty: quantity immediately after the last correction/replenishment
// - vendista_item_id: mapping to Vendista product id (for matrix join)
// - slot: last known slot mapping
async function getMachineInventoryOverlay({ ownerId, machineId }) {
    if (!isNumeric(ownerId)) throw new Error('ownerId is required and must be a number.');
    if (!isNumeric(machineId)) throw new Error('machineId is required and must be a number.');

    const sql = `
        WITH inv AS (
            SELECT i.product_id, i.quantity, i.slot
            FROM inventory i
            WHERE i.owner_id = $1 AND i.machine_id = $2
        ),
        corr AS (
            SELECT l.product_id, MAX(l."timestamp") AS last_corr_ts
            FROM inventory_log l
            WHERE l.owner_id = $1 AND l.machine_id = $2 AND l.change_type IN ('REPLENISHMENT','ADJUSTMENT','SWAP_IN')
            GROUP BY l.product_id
        ),
        delta AS (
            SELECT l.product_id, COALESCE(SUM(l.quantity_change),0) AS sum_after
            FROM inventory_log l
            JOIN corr c ON c.product_id = l.product_id
            WHERE l.owner_id = $1 AND l.machine_id = $2 AND l."timestamp" > c.last_corr_ts
            GROUP BY l.product_id
        )
        SELECT 
            p.id as product_id,
            p.name as product_name,
            p.vendista_item_id,
            inv.slot,
            inv.quantity AS current_quantity,
            CASE WHEN c.last_corr_ts IS NULL THEN inv.quantity ELSE (inv.quantity - COALESCE(d.sum_after, 0)) END AS last_correction_qty,
            c.last_corr_ts
        FROM inv
        JOIN products p ON p.id = inv.product_id AND p.owner_id = $1
        LEFT JOIN corr c ON c.product_id = p.id
        LEFT JOIN delta d ON d.product_id = p.id
        ORDER BY inv.slot NULLS LAST, p.name;
    `;
    const result = await db.query(sql, [ownerId, machineId]);
    return { success: true, items: result.rows };
}

const { getCashDataSinceLastIncassation } = require('./incassationService');

async function getInventoryByMachine({ ownerId, quantityLte, machineId, allowedMachineIds }) {
    if (!isNumeric(ownerId)) throw new Error('ownerId is required and must be a number.');

    const vals = [ownerId];
    const normalizedAllowedMachineIds = Array.isArray(allowedMachineIds)
        ? allowedMachineIds.map(v => parseInt(v, 10)).filter(v => Number.isFinite(v))
        : null;
    let machineFilterSql = '';
    if (isNumeric(machineId)) {
        const selectedMachineId = parseInt(machineId, 10);
        if (normalizedAllowedMachineIds && !normalizedAllowedMachineIds.includes(selectedMachineId)) {
            machineFilterSql = `AND 1 = 0`;
        } else {
            vals.push(selectedMachineId);
            machineFilterSql = `AND i.machine_id = $${vals.length}`;
        }
    } else if (normalizedAllowedMachineIds) {
        if (!normalizedAllowedMachineIds.length) {
            machineFilterSql = `AND 1 = 0`;
        } else {
            vals.push(normalizedAllowedMachineIds);
            machineFilterSql = `AND i.machine_id = ANY($${vals.length})`;
        }
    }

    const quantityFilter = buildByMachineQuantityFilter(quantityLte, vals.length + 1);
    vals.push(...quantityFilter.params);
    const quantityFilterSql = quantityFilter.sql;

    const sql = `
        WITH filtered_inventory AS (
            SELECT * FROM inventory i WHERE i.owner_id = $1 ${machineFilterSql} ${quantityFilterSql}
        )
        SELECT 
            fi.machine_id,
            ms.allowed_errors,
            ms.uart_speed,
            ms.last_packet_time,
            (SELECT s.machine_name FROM sales s WHERE s.machine_id = fi.machine_id AND s.owner_id = fi.owner_id ORDER BY s.sale_time DESC LIMIT 1) as machine_name,
            (SELECT s.machine_address FROM sales s WHERE s.machine_id = fi.machine_id AND s.owner_id = fi.owner_id ORDER BY s.sale_time DESC LIMIT 1) as machine_address,
            json_agg(json_build_object('product_name', p.name, 'quantity', fi.quantity, 'slot', fi.slot, 'price', fi.price, 'error_code', fi.error_code) ORDER BY fi.slot) as products
        FROM filtered_inventory fi
        JOIN products p ON fi.product_id = p.id
        LEFT JOIN machine_status ms ON fi.machine_id = ms.machine_id
        GROUP BY fi.machine_id, fi.owner_id, ms.allowed_errors, ms.uart_speed, ms.last_packet_time
        ORDER BY machine_name;
    `;

    const result = await db.query(sql, vals);

    // Augment with cash status
    const augmentedRows = await Promise.all(result.rows.map(async (row) => {
        const cashData = await getCashDataSinceLastIncassation({ machineId: row.machine_id, ownerId });
        return {
            ...row,
            cash_status: cashData
        };
    }));

    return augmentedRows;
}

async function getServiceReport({
    ownerId,
    dateFrom,
    dateTo,
    machineId,
    productId,
    allowedMachineIds,
    includeLoaded = true,
    includeRemoved = true,
    includeAdjustments = true,
    sessionGapMinutes = 20
}) {
    if (!isNumeric(ownerId)) throw new Error('ownerId is required and must be a number.');

    const normalizedIncludeLoaded = parseBoolFlag(includeLoaded, true);
    const normalizedIncludeRemoved = parseBoolFlag(includeRemoved, true);
    const normalizedIncludeAdjustments = parseBoolFlag(includeAdjustments, true);

    const normalizedAllowedMachineIds = Array.isArray(allowedMachineIds)
        ? allowedMachineIds.map(v => parseInt(v, 10)).filter(v => Number.isFinite(v))
        : null;

    const serviceWhere = ['l.owner_id = $1'];
    const vals = [ownerId];

    if (dateFrom) {
        vals.push(dateFrom);
        serviceWhere.push(`l.timestamp::date >= $${vals.length}::date`);
    }
    if (dateTo) {
        vals.push(dateTo);
        serviceWhere.push(`l.timestamp::date <= $${vals.length}::date`);
    }

    if (isNumeric(machineId)) {
        const selectedMachineId = parseInt(machineId, 10);
        if (normalizedAllowedMachineIds && !normalizedAllowedMachineIds.includes(selectedMachineId)) {
            serviceWhere.push('1 = 0');
        } else {
            vals.push(selectedMachineId);
            serviceWhere.push(`l.machine_id = $${vals.length}`);
        }
    } else if (normalizedAllowedMachineIds) {
        if (!normalizedAllowedMachineIds.length) {
            serviceWhere.push('1 = 0');
        } else {
            vals.push(normalizedAllowedMachineIds);
            serviceWhere.push(`l.machine_id = ANY($${vals.length})`);
        }
    }

    if (isNumeric(productId)) {
        vals.push(parseInt(productId, 10));
        serviceWhere.push(`l.product_id = $${vals.length}`);
    }

    serviceWhere.push(buildServiceChangeTypeWhere({
        includeLoaded: normalizedIncludeLoaded,
        includeRemoved: normalizedIncludeRemoved,
        includeAdjustments: normalizedIncludeAdjustments
    }));

    const rowsSql = `
        SELECT
            l.id,
            TO_CHAR(l.timestamp, 'YYYY-MM-DD HH24:MI:SS.MS') AS timestamp,
            l.machine_id,
            l.product_id,
            l.change_type,
            l.quantity_change,
            l.reason,
            l.user_id,
            l.slot,
            l.terminal_id,
            COALESCE(p.name, 'Без названия') AS product_name,
            p.vendista_item_id,
            COALESCE(NULLIF(TRIM(m.name), ''), sales_meta.machine_name, l.machine_id::text) AS machine_name,
            COALESCE(NULLIF(TRIM(m.address), ''), sales_meta.machine_address, '') AS machine_address,
            COALESCE(i.price, 0) AS inventory_price_cents
        FROM inventory_log l
        LEFT JOIN products p
            ON p.id = l.product_id
        LEFT JOIN machines m
            ON m.id = l.machine_id
           AND m.owner_id = l.owner_id
        LEFT JOIN inventory i
            ON i.owner_id = l.owner_id
           AND i.machine_id = l.machine_id
           AND i.product_id = l.product_id
        LEFT JOIN LATERAL (
            SELECT s.machine_name, s.machine_address
            FROM sales s
            WHERE s.owner_id = l.owner_id
              AND s.machine_id = l.machine_id
            ORDER BY s.sale_time DESC, s.id DESC
            LIMIT 1
        ) sales_meta ON TRUE
        WHERE ${serviceWhere.join(' AND ')}
        ORDER BY l.machine_id, COALESCE(l.user_id, 0), l.timestamp, l.id
    `;

    const baseRowsResult = await db.query(rowsSql, vals);
    const baseRows = Array.isArray(baseRowsResult.rows) ? baseRowsResult.rows : [];

    const incWhere = ['i.owner_id = $1'];
    const incVals = [ownerId];
    if (dateFrom) {
        incVals.push(dateFrom);
        incWhere.push(`COALESCE(i.effective_time, i.incassation_time)::date >= $${incVals.length}::date`);
    }
    if (dateTo) {
        incVals.push(dateTo);
        incWhere.push(`COALESCE(i.effective_time, i.incassation_time)::date <= $${incVals.length}::date`);
    }
    if (isNumeric(machineId)) {
        const selectedMachineId = parseInt(machineId, 10);
        if (normalizedAllowedMachineIds && !normalizedAllowedMachineIds.includes(selectedMachineId)) {
            incWhere.push('1 = 0');
        } else {
            incVals.push(selectedMachineId);
            incWhere.push(`i.machine_id = $${incVals.length}`);
        }
    } else if (normalizedAllowedMachineIds) {
        if (!normalizedAllowedMachineIds.length) {
            incWhere.push('1 = 0');
        } else {
            incVals.push(normalizedAllowedMachineIds);
            incWhere.push(`i.machine_id = ANY($${incVals.length})`);
        }
    }

    const incassationSql = `
        WITH selected_inc AS (
            SELECT
                i.id,
                i.machine_id,
                i.terminal_id,
                i.owner_id,
                i.user_id,
                i.incassation_time,
                COALESCE(i.effective_time, i.incassation_time) AS effective_time,
                i.is_time_corrected,
                i.correction_reason,
                LAG(COALESCE(i.effective_time, i.incassation_time)) OVER (PARTITION BY i.machine_id ORDER BY COALESCE(i.effective_time, i.incassation_time), i.id) AS prev_incassation_time
            FROM incassations i
            WHERE ${incWhere.join(' AND ')}
        )
        SELECT
            si.id,
            si.machine_id,
            si.terminal_id,
            si.user_id,
            si.is_time_corrected,
            si.correction_reason,
            TO_CHAR(si.incassation_time AT TIME ZONE 'Europe/Moscow', 'YYYY-MM-DD HH24:MI:SS.MS') AS incassation_time,
            TO_CHAR(si.effective_time AT TIME ZONE 'Europe/Moscow', 'YYYY-MM-DD HH24:MI:SS.MS') AS effective_time,
            TO_CHAR(si.prev_incassation_time AT TIME ZONE 'Europe/Moscow', 'YYYY-MM-DD HH24:MI:SS.MS') AS prev_incassation_time,
            COALESCE(NULLIF(TRIM(m.name), ''), sales_meta.machine_name, si.machine_id::text) AS machine_name,
            COALESCE(NULLIF(TRIM(m.address), ''), sales_meta.machine_address, '') AS machine_address,
            COALESCE((
                SELECT SUM(s.item_price_cents)
                FROM sales s
                WHERE s.owner_id = si.owner_id
                  AND s.machine_id = si.machine_id
                  AND s.sell_type = 1
                  AND s.is_return = false
                  AND (si.prev_incassation_time IS NULL OR s.sale_time > si.prev_incassation_time AT TIME ZONE 'Europe/Moscow')
                  AND s.sale_time <= si.effective_time AT TIME ZONE 'Europe/Moscow'
            ), 0) AS incassated_amount_cents
        FROM selected_inc si
        LEFT JOIN machines m
          ON m.id = si.machine_id
         AND m.owner_id = si.owner_id
        LEFT JOIN LATERAL (
            SELECT s.machine_name, s.machine_address
            FROM sales s
            WHERE s.owner_id = si.owner_id
              AND s.machine_id = si.machine_id
            ORDER BY s.sale_time DESC, s.id DESC
            LIMIT 1
        ) sales_meta ON TRUE
        ORDER BY si.effective_time DESC, si.id DESC
    `;
    const incassationResult = await db.query(incassationSql, incVals);
    const incassations = Array.isArray(incassationResult.rows) ? incassationResult.rows.map(row => ({
        ...row,
        machine_id: Number(row.machine_id) || null,
        user_id: Number.isFinite(Number(row.user_id)) ? Number(row.user_id) : null,
        terminal_id: Number.isFinite(Number(row.terminal_id)) ? Number(row.terminal_id) : null,
        incassated_amount_cents: Number(row.incassated_amount_cents) || 0,
        incassation_ts_ms: parseSqlTimestampToMs(row.effective_time || row.incassation_time)
    })) : [];

    if (!baseRows.length) {
        const emptySummary = createEmptyServiceSummary();
        emptySummary.incassationCount = incassations.length;
        emptySummary.incassatedAmountCents = incassations.reduce((sum, item) => sum + (Number(item.incassated_amount_cents) || 0), 0);
        return {
            success: true,
            summary: emptySummary,
            loadedProducts: [],
            removedProducts: [],
            adjustmentProducts: [],
            sessions: [],
            incassations
        };
    }

    const productIds = Array.from(new Set(baseRows.map(row => parseInt(row.product_id, 10)).filter(Number.isFinite)));
    const machineIds = Array.from(new Set(baseRows.map(row => parseInt(row.machine_id, 10)).filter(Number.isFinite)));

    const [latestCostResult, inventoryPriceResult, machineRetailResult, productRetailResult] = await Promise.all([
        productIds.length
            ? db.query(
                `
                    SELECT DISTINCT ON (sl.product_id)
                        sl.product_id,
                        COALESCE(sl.cost_price_per_item, 0) AS cost_price_per_item
                    FROM stock_log sl
                    WHERE sl.owner_id = $1
                      AND sl.movement_type = 'STOCK_IN'
                      AND sl.product_id = ANY($2::int[])
                    ORDER BY sl.product_id, sl.operation_date DESC, sl.id DESC
                `,
                [ownerId, productIds]
            )
            : Promise.resolve({ rows: [] }),
        productIds.length && machineIds.length
            ? db.query(
                `
                    SELECT machine_id, product_id, COALESCE(price, 0) AS price
                    FROM inventory
                    WHERE owner_id = $1
                      AND product_id = ANY($2::int[])
                      AND machine_id = ANY($3::int[])
                      AND COALESCE(price, 0) > 0
                `,
                [ownerId, productIds, machineIds]
            )
            : Promise.resolve({ rows: [] }),
        productIds.length && machineIds.length
            ? db.query(
                `
                    SELECT DISTINCT ON (p.id, s.machine_id)
                        p.id AS product_id,
                        s.machine_id,
                        COALESCE(s.item_price_cents, 0) AS item_price_cents
                    FROM sales s
                    JOIN products p
                      ON p.owner_id = $1
                     AND p.vendista_item_id = s.item_id
                    WHERE s.owner_id = $1
                      AND p.id = ANY($2::int[])
                      AND s.machine_id = ANY($3::int[])
                      AND s.is_return IS DISTINCT FROM TRUE
                    ORDER BY p.id, s.machine_id, s.sale_time DESC, s.id DESC
                `,
                [ownerId, productIds, machineIds]
            )
            : Promise.resolve({ rows: [] }),
        productIds.length
            ? db.query(
                `
                    SELECT DISTINCT ON (p.id)
                        p.id AS product_id,
                        COALESCE(s.item_price_cents, 0) AS item_price_cents
                    FROM sales s
                    JOIN products p
                      ON p.owner_id = $1
                     AND p.vendista_item_id = s.item_id
                    WHERE s.owner_id = $1
                      AND p.id = ANY($2::int[])
                      AND s.is_return IS DISTINCT FROM TRUE
                    ORDER BY p.id, s.sale_time DESC, s.id DESC
                `,
                [ownerId, productIds]
            )
            : Promise.resolve({ rows: [] })
    ]);

    const latestCostByProduct = new Map(
        (latestCostResult.rows || []).map(row => [Number(row.product_id), Number(row.cost_price_per_item) || 0])
    );
    const inventoryPriceByMachineProduct = new Map(
        (inventoryPriceResult.rows || []).map(row => [`${Number(row.machine_id)}:${Number(row.product_id)}`, Number(row.price) || 0])
    );
    const retailPriceByMachineProduct = new Map(
        (machineRetailResult.rows || []).map(row => [`${Number(row.machine_id)}:${Number(row.product_id)}`, Number(row.item_price_cents) || 0])
    );
    const retailPriceByProduct = new Map(
        (productRetailResult.rows || []).map(row => [Number(row.product_id), Number(row.item_price_cents) || 0])
    );

    const enrichedRows = baseRows.map(row => {
        const machineKey = `${Number(row.machine_id)}:${Number(row.product_id)}`;
        const action = getServiceActionMeta(row.change_type, row.quantity_change);
        const quantityAbs = Math.abs(Number(row.quantity_change) || 0);
        const costPriceCents = latestCostByProduct.get(Number(row.product_id)) || 0;
        const retailPriceCents =
            inventoryPriceByMachineProduct.get(machineKey) ||
            retailPriceByMachineProduct.get(machineKey) ||
            retailPriceByProduct.get(Number(row.product_id)) ||
            0;

        return {
            ...row,
            machine_id: Number(row.machine_id) || null,
            product_id: Number(row.product_id) || null,
            slot: Number.isFinite(Number(row.slot)) ? Number(row.slot) : null,
            user_id: Number.isFinite(Number(row.user_id)) ? Number(row.user_id) : null,
            terminal_id: Number.isFinite(Number(row.terminal_id)) ? Number(row.terminal_id) : null,
            quantity_abs: quantityAbs,
            timestamp_ms: parseSqlTimestampToMs(row.timestamp),
            service_bucket: action.bucket,
            service_direction: action.direction,
            service_label: action.label,
            source_label: action.sourceLabel,
            cost_price_cents: costPriceCents,
            retail_price_cents: retailPriceCents,
            cost_total_cents: quantityAbs * costPriceCents,
            retail_total_cents: quantityAbs * retailPriceCents
        };
    });

    const sessionJoin = attachIncassationsToSessions(
        groupServiceRows(enrichedRows, sessionGapMinutes),
        incassations,
        sessionGapMinutes
    );
    const sessions = sessionJoin.sessions;
    const orphanIncassations = sessionJoin.orphanIncassations;
    const summary = summarizeServiceSessions(sessions);
    summary.incassationCount = incassations.length;
    summary.incassatedAmountCents = incassations.reduce((sum, item) => sum + (Number(item.incassated_amount_cents) || 0), 0);

    return {
        success: true,
        summary,
        loadedProducts: aggregateServiceProducts(enrichedRows, 'load'),
        removedProducts: aggregateServiceProducts(enrichedRows, 'remove'),
        adjustmentProducts: aggregateServiceProducts(enrichedRows, 'adjustment'),
        sessions,
        incassations,
        orphanIncassations
    };
}

async function logInventoryErrorToDb({ ownerId, machineId, productId, error, context, saleHash, slot, terminal_id }) {
    try {
        const reason = `Контекст: ${context || 'N/A'}. Ошибка: ${error.message || error}. SaleHash: ${saleHash || 'N/A'}`.substring(0, 255);
        const sql = `
            INSERT INTO inventory_log (owner_id, machine_id, product_id, change_type, quantity_change, reason, slot, terminal_id, "timestamp")
            VALUES ($1, $2, $3, 'ERROR', 0, $4, $5, $6, ${LOCAL_TIMESTAMP_SQL});
        `;
        await db.query(sql, [ownerId, machineId, productId, reason, slot, terminal_id]);
    } catch (dbError) {
        console.error('CRITICAL: Failed to write to inventory_log! Original error was:', error, 'DB error was:', dbError);
    }
}

async function deleteLogEntry(id, ownerId) {
  const query = `
    DELETE FROM inventory_log
    WHERE id = $1
      AND owner_id = $2
      AND change_type <> 'SALE';
  `;
  const result = await db.query(query, [id, ownerId]);
  return result;
}

module.exports = { 
    getInventoryForMachine, 
    adjustInventory, 
    replenishInventory, 
    updateInventoryOnSale, 
    batchSetInventory, 
    getMachinesForFilter, 
    getProductsForFilter, 
    getInventoryLog,
    setMachineInventoryState,
    getInventoryView,
    initializeAllMachinesInventory,
    getInventorySummary,
    getInventoryByMachine, // new
    getServiceReport,
    getMachineInventoryOverlay,
    deleteLogEntry,
    __test: {
        planStaleInventoryClosure,
        buildByMachineQuantityFilter,
        getServiceActionMeta,
        groupServiceRows
    }
};

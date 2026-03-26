const db = require('./db');
const machinesService = require('./machinesService');
const { _vendistaApiFetch } = require('./vendista');

const SERVICE_CHANGE_TYPES = ['REPLENISHMENT', 'SWAP_IN', 'SWAP_OUT', 'ADJUSTMENT'];

function toInt(value) {
    const n = parseInt(value, 10);
    return Number.isFinite(n) ? n : null;
}

function toFloat(value) {
    const n = Number(value);
    return Number.isFinite(n) ? n : null;
}

function normalizeAllowedMachineIds(values) {
    return Array.from(new Set((Array.isArray(values) ? values : [])
        .map(toInt)
        .filter(value => value != null)));
}

function buildMachineFilter(ids, startIndex) {
    if (!Array.isArray(ids)) return { sql: '', params: [] };
    if (!ids.length) return { sql: ' AND 1 = 0', params: [] };
    return {
        sql: ` AND machine_id = ANY($${startIndex})`,
        params: [ids]
    };
}

function effectivePointAddress(point) {
    const routeAddress = String(point.route_address || '').trim();
    if (routeAddress) return routeAddress;
    return String(point.source_address || '').trim();
}

function calcPriority(point) {
    let score = 0;
    if (!point.serviced_in_period) score += 30;
    if (point.error_slots > 0) score += 40 + point.error_slots * 3;
    if (point.low_stock_slots > 0) score += 25 + point.low_stock_slots * 2;
    if ((point.cash_rub || 0) >= 5000) score += 20;
    if (point.needs_geocode) score -= 10;
    return score;
}

async function syncRoutePointsFromLocal({ ownerId }) {
    const normalizedOwnerId = toInt(ownerId);
    if (!normalizedOwnerId) throw new Error('ownerId is required');

    const client = await db.getPool().connect();
    try {
        await client.query('BEGIN');
        await client.query(
            `UPDATE route_machine_points
                SET is_active = FALSE,
                    updated_at = NOW()
              WHERE owner_id = $1`,
            [normalizedOwnerId]
        );

        const machinesRes = await client.query(
            `SELECT id, owner_id, name, address, terminal_id
               FROM machines
              WHERE owner_id = $1`,
            [normalizedOwnerId]
        );

        let addedCount = 0;
        let updatedCount = 0;

        for (const machine of machinesRes.rows) {
            const result = await client.query(
                `INSERT INTO route_machine_points (
                    owner_id, machine_id, terminal_id, machine_name, source_address,
                    is_active, created_at, updated_at
                )
                VALUES ($1, $2, $3, $4, $5, TRUE, NOW(), NOW())
                ON CONFLICT (owner_id, machine_id) DO UPDATE SET
                    terminal_id = EXCLUDED.terminal_id,
                    machine_name = EXCLUDED.machine_name,
                    source_address = EXCLUDED.source_address,
                    is_active = TRUE,
                    geocode_status = CASE
                        WHEN COALESCE(NULLIF(route_machine_points.route_address, ''), '') = ''
                             AND COALESCE(route_machine_points.source_address, '') IS DISTINCT FROM COALESCE(EXCLUDED.source_address, '')
                        THEN 'pending'
                        ELSE route_machine_points.geocode_status
                    END,
                    latitude = CASE
                        WHEN COALESCE(NULLIF(route_machine_points.route_address, ''), '') = ''
                             AND COALESCE(route_machine_points.source_address, '') IS DISTINCT FROM COALESCE(EXCLUDED.source_address, '')
                        THEN NULL
                        ELSE route_machine_points.latitude
                    END,
                    longitude = CASE
                        WHEN COALESCE(NULLIF(route_machine_points.route_address, ''), '') = ''
                             AND COALESCE(route_machine_points.source_address, '') IS DISTINCT FROM COALESCE(EXCLUDED.source_address, '')
                        THEN NULL
                        ELSE route_machine_points.longitude
                    END,
                    geocode_message = CASE
                        WHEN COALESCE(NULLIF(route_machine_points.route_address, ''), '') = ''
                             AND COALESCE(route_machine_points.source_address, '') IS DISTINCT FROM COALESCE(EXCLUDED.source_address, '')
                        THEN NULL
                        ELSE route_machine_points.geocode_message
                    END,
                    updated_at = NOW()
                RETURNING (xmax = 0) AS inserted`,
                [
                    normalizedOwnerId,
                    machine.id,
                    machine.terminal_id || null,
                    machine.name || '',
                    machine.address || ''
                ]
            );
            if (result.rows[0]?.inserted) addedCount += 1;
            else updatedCount += 1;
        }

        await client.query('COMMIT');
        return {
            success: true,
            totalCount: machinesRes.rows.length,
            addedCount,
            updatedCount
        };
    } catch (error) {
        try { await client.query('ROLLBACK'); } catch (_) {}
        throw error;
    } finally {
        client.release();
    }
}

async function syncRoutePointsFromVendista({ ownerId, token }) {
    const normalizedOwnerId = toInt(ownerId);
    if (!normalizedOwnerId) throw new Error('ownerId is required');
    if (!token) throw new Error('token is required');

    const result = await _vendistaApiFetch('/machines', 'get', token, null, { ItemsOnPage: 2000 });
    if (!result || !result.success) {
        throw new Error(result?.error || 'Не удалось получить список автоматов из Vendista');
    }

    const items = Array.isArray(result.items) ? result.items : [];
    await machinesService.syncMachines(items, normalizedOwnerId);
    const sync = await syncRoutePointsFromLocal({ ownerId: normalizedOwnerId });
    return {
        ...sync,
        vendistaCount: items.length
    };
}

async function getMachineAggregateMaps({ ownerId, machineIds, dateFrom, dateTo, lowStockThreshold = 5, errorThreshold = 3 }) {
    const normalizedOwnerId = toInt(ownerId);
    const normalizedMachineIds = normalizeAllowedMachineIds(machineIds);
    if (!normalizedOwnerId || !normalizedMachineIds.length) {
        return {
            servicePeriodMap: new Map(),
            serviceAllMap: new Map(),
            incPeriodMap: new Map(),
            incAllMap: new Map(),
            inventoryMap: new Map(),
            cashMap: new Map()
        };
    }

    const machineFilter = buildMachineFilter(normalizedMachineIds, 2);

    const servicePeriodVals = [normalizedOwnerId, ...machineFilter.params];
    let servicePeriodDateSql = '';
    if (dateFrom) {
        servicePeriodVals.push(dateFrom);
        servicePeriodDateSql += ` AND timestamp::date >= $${servicePeriodVals.length}::date`;
    }
    if (dateTo) {
        servicePeriodVals.push(dateTo);
        servicePeriodDateSql += ` AND timestamp::date <= $${servicePeriodVals.length}::date`;
    }

    const servicePeriodPromise = db.query(
        `SELECT machine_id,
                COUNT(*) AS service_events,
                MAX(timestamp) AS last_service_at
           FROM inventory_log
          WHERE owner_id = $1
            ${machineFilter.sql}
            AND change_type = ANY($${servicePeriodVals.length + 1})
            ${servicePeriodDateSql}
          GROUP BY machine_id`,
        [...servicePeriodVals, SERVICE_CHANGE_TYPES]
    );

    const serviceAllPromise = db.query(
        `SELECT machine_id,
                MAX(timestamp) AS last_service_at
           FROM inventory_log
          WHERE owner_id = $1
            ${machineFilter.sql}
            AND change_type = ANY($${machineFilter.params.length + 2})
          GROUP BY machine_id`,
        [normalizedOwnerId, ...machineFilter.params, SERVICE_CHANGE_TYPES]
    );

    const incPeriodVals = [normalizedOwnerId, ...machineFilter.params];
    let incPeriodDateSql = '';
    if (dateFrom) {
        incPeriodVals.push(dateFrom);
        incPeriodDateSql += ` AND COALESCE(effective_time, incassation_time)::date >= $${incPeriodVals.length}::date`;
    }
    if (dateTo) {
        incPeriodVals.push(dateTo);
        incPeriodDateSql += ` AND COALESCE(effective_time, incassation_time)::date <= $${incPeriodVals.length}::date`;
    }
    const incPeriodPromise = db.query(
        `SELECT machine_id,
                COUNT(*) AS incassations_count,
                MAX(COALESCE(effective_time, incassation_time)) AS last_incassation_at
           FROM incassations
          WHERE owner_id = $1
            ${machineFilter.sql}
            ${incPeriodDateSql}
          GROUP BY machine_id`,
        incPeriodVals
    );

    const incAllPromise = db.query(
        `SELECT machine_id,
                MAX(COALESCE(effective_time, incassation_time)) AS last_incassation_at
           FROM incassations
          WHERE owner_id = $1
            ${machineFilter.sql}
          GROUP BY machine_id`,
        [normalizedOwnerId, ...machineFilter.params]
    );

    const inventoryPromise = db.query(
        `SELECT machine_id,
                COUNT(*) FILTER (WHERE COALESCE(slot, 0) > 0) AS active_slots,
                COUNT(*) FILTER (WHERE COALESCE(slot, 0) > 0 AND quantity <= $${machineFilter.params.length + 2}) AS low_stock_slots,
                COUNT(*) FILTER (WHERE COALESCE(slot, 0) > 0 AND COALESCE(error_code, 0) >= $${machineFilter.params.length + 3}) AS error_slots,
                COALESCE(SUM(CASE WHEN COALESCE(slot, 0) > 0 THEN quantity * COALESCE(price, 0) ELSE 0 END), 0) AS stock_value_rub
           FROM inventory
          WHERE owner_id = $1
            ${machineFilter.sql}
          GROUP BY machine_id`,
        [normalizedOwnerId, ...machineFilter.params, Number(lowStockThreshold) || 5, Number(errorThreshold) || 3]
    );

    const cashPromise = db.query(
        `WITH latest_inc AS (
            SELECT DISTINCT ON (machine_id)
                   machine_id,
                   COALESCE(effective_time, incassation_time) AS last_effective_time
              FROM incassations
             WHERE owner_id = $1
               ${machineFilter.sql}
             ORDER BY machine_id, COALESCE(effective_time, incassation_time) DESC, id DESC
        )
        SELECT m.id AS machine_id,
               COALESCE(SUM(s.item_price_cents), 0) AS cash_cents
          FROM machines m
          LEFT JOIN latest_inc li
            ON li.machine_id = m.id
          LEFT JOIN sales s
            ON s.owner_id = m.owner_id
           AND s.machine_id = m.id
           AND s.sell_type = 1
           AND s.is_return = FALSE
           AND (li.last_effective_time IS NULL OR s.sale_time > li.last_effective_time AT TIME ZONE 'Europe/Moscow')
         WHERE m.owner_id = $1
           AND m.id = ANY($2)
         GROUP BY m.id`,
        [normalizedOwnerId, normalizedMachineIds]
    );

    const [servicePeriodRes, serviceAllRes, incPeriodRes, incAllRes, inventoryRes, cashRes] = await Promise.all([
        servicePeriodPromise,
        serviceAllPromise,
        incPeriodPromise,
        incAllPromise,
        inventoryPromise,
        cashPromise
    ]);

    const toMap = (rows, mapper) => {
        const map = new Map();
        for (const row of rows || []) {
            const id = toInt(row.machine_id);
            if (id == null) continue;
            map.set(id, mapper(row));
        }
        return map;
    };

    return {
        servicePeriodMap: toMap(servicePeriodRes.rows, row => ({
            service_events: toInt(row.service_events) || 0,
            last_service_at: row.last_service_at || null
        })),
        serviceAllMap: toMap(serviceAllRes.rows, row => ({
            last_service_at: row.last_service_at || null
        })),
        incPeriodMap: toMap(incPeriodRes.rows, row => ({
            incassations_count: toInt(row.incassations_count) || 0,
            last_incassation_at: row.last_incassation_at || null
        })),
        incAllMap: toMap(incAllRes.rows, row => ({
            last_incassation_at: row.last_incassation_at || null
        })),
        inventoryMap: toMap(inventoryRes.rows, row => ({
            active_slots: toInt(row.active_slots) || 0,
            low_stock_slots: toInt(row.low_stock_slots) || 0,
            error_slots: toInt(row.error_slots) || 0,
            stock_value_rub: Number(row.stock_value_rub) || 0
        })),
        cashMap: toMap(cashRes.rows, row => ({
            cash_rub: (Number(row.cash_cents) || 0) / 100
        }))
    };
}

async function getPlannerPoints({
    ownerId,
    token,
    syncFromVendista = true,
    dateFrom,
    dateTo,
    machineId,
    search,
    hideServiced = false,
    dimServiced = true,
    includeIncassationAsService = false,
    onlyWithCash = false,
    cashMin = 0,
    onlyErrors = false,
    onlyLowStock = false,
    lowStockThreshold = 5,
    errorThreshold = 3,
    allowedMachineIds = null
}) {
    const normalizedOwnerId = toInt(ownerId);
    if (!normalizedOwnerId) throw new Error('ownerId is required');

    let syncInfo = null;
    if (syncFromVendista && token) {
        syncInfo = await syncRoutePointsFromVendista({ ownerId: normalizedOwnerId, token });
    } else {
        syncInfo = await syncRoutePointsFromLocal({ ownerId: normalizedOwnerId });
    }

    const normalizedAllowedMachineIds = normalizeAllowedMachineIds(allowedMachineIds);
    const vals = [normalizedOwnerId];
    let sql = `
        SELECT
            rp.id,
            rp.machine_id,
            rp.terminal_id,
            rp.machine_name,
            rp.source_address,
            rp.route_address,
            rp.latitude,
            rp.longitude,
            rp.geocode_status,
            rp.geocode_message,
            rp.geocoded_address,
            rp.last_geocoded_at,
            rp.is_active,
            rp.updated_at
        FROM route_machine_points rp
        WHERE rp.owner_id = $1
          AND rp.is_active = TRUE
    `;
    if (machineId != null) {
        const normalizedMachineId = toInt(machineId);
        if (normalizedMachineId == null || (normalizedAllowedMachineIds.length && !normalizedAllowedMachineIds.includes(normalizedMachineId))) {
            return { success: true, syncInfo, summary: { totalPoints: 0, visiblePoints: 0, selectedPeriodServiced: 0, missingGeocode: 0 }, points: [] };
        }
        vals.push(normalizedMachineId);
        sql += ` AND rp.machine_id = $${vals.length}`;
    } else if (normalizedAllowedMachineIds.length) {
        vals.push(normalizedAllowedMachineIds);
        sql += ` AND rp.machine_id = ANY($${vals.length})`;
    }
    if (search) {
        vals.push(`%${String(search).trim().toLowerCase()}%`);
        sql += ` AND (
            LOWER(COALESCE(rp.machine_name, '')) LIKE $${vals.length}
            OR LOWER(COALESCE(rp.source_address, '')) LIKE $${vals.length}
            OR LOWER(COALESCE(rp.route_address, '')) LIKE $${vals.length}
            OR LOWER(COALESCE(rp.terminal_id::text, '')) LIKE $${vals.length}
        )`;
    }
    sql += ` ORDER BY COALESCE(NULLIF(rp.machine_name, ''), rp.machine_id::text), COALESCE(NULLIF(rp.route_address, ''), rp.source_address, '')`;

    const baseRes = await db.query(sql, vals);
    const basePoints = baseRes.rows || [];
    const machineIds = basePoints.map(point => toInt(point.machine_id)).filter(value => value != null);
    const aggregates = await getMachineAggregateMaps({
        ownerId: normalizedOwnerId,
        machineIds,
        dateFrom,
        dateTo,
        lowStockThreshold,
        errorThreshold
    });

    const minCash = Number(cashMin) || 0;
    const points = [];
    const summaryPoints = [];
    for (const row of basePoints) {
        const machine_id = toInt(row.machine_id);
        const servicePeriod = aggregates.servicePeriodMap.get(machine_id) || {};
        const serviceAll = aggregates.serviceAllMap.get(machine_id) || {};
        const incPeriod = aggregates.incPeriodMap.get(machine_id) || {};
        const incAll = aggregates.incAllMap.get(machine_id) || {};
        const inventory = aggregates.inventoryMap.get(machine_id) || {};
        const cash = aggregates.cashMap.get(machine_id) || {};
        const point = {
            id: toInt(row.id),
            machine_id,
            terminal_id: toInt(row.terminal_id),
            machine_name: row.machine_name || String(machine_id || ''),
            source_address: row.source_address || '',
            route_address: row.route_address || '',
            effective_address: effectivePointAddress(row),
            latitude: toFloat(row.latitude),
            longitude: toFloat(row.longitude),
            geocode_status: row.geocode_status || 'pending',
            geocode_message: row.geocode_message || '',
            geocoded_address: row.geocoded_address || '',
            last_geocoded_at: row.last_geocoded_at || null,
            service_events_in_period: toInt(servicePeriod.service_events) || 0,
            incassations_in_period: toInt(incPeriod.incassations_count) || 0,
            last_service_at: serviceAll.last_service_at || null,
            last_service_in_period: servicePeriod.last_service_at || null,
            last_incassation_at: incAll.last_incassation_at || null,
            last_incassation_in_period: incPeriod.last_incassation_at || null,
            active_slots: toInt(inventory.active_slots) || 0,
            low_stock_slots: toInt(inventory.low_stock_slots) || 0,
            error_slots: toInt(inventory.error_slots) || 0,
            stock_value_rub: Number(inventory.stock_value_rub) || 0,
            cash_rub: Number(cash.cash_rub) || 0,
            dim_serviced: !!dimServiced
        };
        point.serviced_in_period = point.service_events_in_period > 0 || (includeIncassationAsService && point.incassations_in_period > 0);
        point.needs_geocode = !point.latitude || !point.longitude || point.geocode_status !== 'ok';
        point.priority_score = calcPriority(point);
        summaryPoints.push(point);

        if (hideServiced && point.serviced_in_period) continue;
        if (onlyWithCash && point.cash_rub < minCash) continue;
        if (!onlyWithCash && minCash > 0 && point.cash_rub < minCash) continue;
        if (onlyErrors && point.error_slots <= 0) continue;
        if (onlyLowStock && point.low_stock_slots <= 0) continue;
        points.push(point);
    }

    points.sort((a, b) => {
        if (b.priority_score !== a.priority_score) return b.priority_score - a.priority_score;
        return String(a.machine_name || '').localeCompare(String(b.machine_name || ''), 'ru');
    });

    const summary = {
        totalPoints: basePoints.length,
        visiblePoints: points.length,
        selectedPeriodServiced: summaryPoints.filter(point => point.serviced_in_period).length,
        pendingService: summaryPoints.filter(point => !point.serviced_in_period).length,
        missingGeocode: summaryPoints.filter(point => point.needs_geocode).length,
        totalCashRub: points.reduce((sum, point) => sum + (Number(point.cash_rub) || 0), 0),
        lowStockPoints: summaryPoints.filter(point => point.low_stock_slots > 0).length,
        errorPoints: summaryPoints.filter(point => point.error_slots > 0).length
    };

    return {
        success: true,
        syncInfo,
        summary,
        points
    };
}

async function savePointGeocode({ ownerId, machineId, latitude, longitude, status = 'ok', message = null, geocodedAddress = null }) {
    const normalizedOwnerId = toInt(ownerId);
    const normalizedMachineId = toInt(machineId);
    if (!normalizedOwnerId || !normalizedMachineId) throw new Error('ownerId and machineId are required');

    const result = await db.query(
        `UPDATE route_machine_points
            SET latitude = $3,
                longitude = $4,
                geocode_status = $5,
                geocode_message = $6,
                geocoded_address = $7,
                last_geocoded_at = NOW(),
                updated_at = NOW()
          WHERE owner_id = $1
            AND machine_id = $2
        RETURNING *`,
        [
            normalizedOwnerId,
            normalizedMachineId,
            toFloat(latitude),
            toFloat(longitude),
            String(status || 'ok'),
            message ? String(message) : null,
            geocodedAddress ? String(geocodedAddress) : null
        ]
    );
    if (!result.rowCount) throw new Error('Точка маршрута не найдена');
    return { success: true, point: result.rows[0] };
}

async function updatePointRouteAddress({ ownerId, machineId, routeAddress }) {
    const normalizedOwnerId = toInt(ownerId);
    const normalizedMachineId = toInt(machineId);
    if (!normalizedOwnerId || !normalizedMachineId) throw new Error('ownerId and machineId are required');

    const normalizedRouteAddress = String(routeAddress || '').trim();
    const result = await db.query(
        `UPDATE route_machine_points
            SET route_address = NULLIF($3, ''),
                latitude = NULL,
                longitude = NULL,
                geocode_status = 'pending',
                geocode_message = NULL,
                geocoded_address = NULL,
                last_geocoded_at = NULL,
                updated_at = NOW()
          WHERE owner_id = $1
            AND machine_id = $2
        RETURNING *`,
        [normalizedOwnerId, normalizedMachineId, normalizedRouteAddress]
    );
    if (!result.rowCount) throw new Error('Точка маршрута не найдена');
    return { success: true, point: result.rows[0] };
}

async function listRoutePlans({ ownerId }) {
    const normalizedOwnerId = toInt(ownerId);
    if (!normalizedOwnerId) throw new Error('ownerId is required');

    const result = await db.query(
        `SELECT p.id,
                p.title,
                p.route_date,
                p.start_address,
                p.notes,
                p.route_mode,
                p.created_by_user_id,
                p.created_by_member_id,
                p.created_at,
                p.updated_at,
                COUNT(pp.id) AS points_count
           FROM route_plans p
           LEFT JOIN route_plan_points pp
             ON pp.plan_id = p.id
          WHERE p.owner_id = $1
          GROUP BY p.id
          ORDER BY COALESCE(p.route_date, CURRENT_DATE) DESC, p.updated_at DESC, p.id DESC`,
        [normalizedOwnerId]
    );
    return { success: true, plans: result.rows || [] };
}

async function getRoutePlan({ ownerId, planId }) {
    const normalizedOwnerId = toInt(ownerId);
    const normalizedPlanId = toInt(planId);
    if (!normalizedOwnerId || !normalizedPlanId) throw new Error('ownerId and planId are required');

    const planRes = await db.query(
        `SELECT *
           FROM route_plans
          WHERE owner_id = $1
            AND id = $2
          LIMIT 1`,
        [normalizedOwnerId, normalizedPlanId]
    );
    if (!planRes.rowCount) throw new Error('Маршрут не найден');

    const pointsRes = await db.query(
        `SELECT *
           FROM route_plan_points
          WHERE plan_id = $1
          ORDER BY sort_order, id`,
        [normalizedPlanId]
    );
    return {
        success: true,
        plan: planRes.rows[0],
        points: pointsRes.rows || []
    };
}

async function saveRoutePlan({
    ownerId,
    planId = null,
    title,
    routeDate = null,
    startAddress = null,
    startLatitude = null,
    startLongitude = null,
    notes = null,
    routeMode = 'auto',
    createdByUserId = null,
    createdByMemberId = null,
    points = []
}) {
    const normalizedOwnerId = toInt(ownerId);
    if (!normalizedOwnerId) throw new Error('ownerId is required');
    const normalizedPoints = Array.isArray(points) ? points : [];
    if (!normalizedPoints.length) throw new Error('Нужно выбрать хотя бы одну точку');

    const client = await db.getPool().connect();
    try {
        await client.query('BEGIN');

        let routePlanId = toInt(planId);
        if (routePlanId) {
            const updated = await client.query(
                `UPDATE route_plans
                    SET title = $3,
                        route_date = $4,
                        start_address = $5,
                        start_latitude = $6,
                        start_longitude = $7,
                        notes = $8,
                        route_mode = $9,
                        updated_at = NOW()
                  WHERE owner_id = $1
                    AND id = $2
                RETURNING id`,
                [
                    normalizedOwnerId,
                    routePlanId,
                    String(title || '').trim() || `Маршрут ${new Date().toISOString().slice(0, 10)}`,
                    routeDate || null,
                    startAddress ? String(startAddress) : null,
                    toFloat(startLatitude),
                    toFloat(startLongitude),
                    notes ? String(notes) : null,
                    String(routeMode || 'auto')
                ]
            );
            if (!updated.rowCount) throw new Error('Маршрут не найден');
            await client.query(`DELETE FROM route_plan_points WHERE plan_id = $1`, [routePlanId]);
        } else {
            const inserted = await client.query(
                `INSERT INTO route_plans (
                    owner_id, title, route_date, start_address, start_latitude, start_longitude,
                    notes, route_mode, created_by_user_id, created_by_member_id, created_at, updated_at
                )
                VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, NOW(), NOW())
                RETURNING id`,
                [
                    normalizedOwnerId,
                    String(title || '').trim() || `Маршрут ${new Date().toISOString().slice(0, 10)}`,
                    routeDate || null,
                    startAddress ? String(startAddress) : null,
                    toFloat(startLatitude),
                    toFloat(startLongitude),
                    notes ? String(notes) : null,
                    String(routeMode || 'auto'),
                    toInt(createdByUserId),
                    toInt(createdByMemberId)
                ]
            );
            routePlanId = inserted.rows[0].id;
        }

        let sortOrder = 1;
        for (const point of normalizedPoints) {
            await client.query(
                `INSERT INTO route_plan_points (
                    plan_id, sort_order, machine_id, terminal_id, machine_name, route_address, latitude, longitude, notes, created_at
                )
                VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, NOW())`,
                [
                    routePlanId,
                    sortOrder++,
                    toInt(point.machine_id ?? point.machineId),
                    toInt(point.terminal_id ?? point.terminalId),
                    point.machine_name || point.machineName || '',
                    point.route_address || point.effective_address || point.address || '',
                    toFloat(point.latitude),
                    toFloat(point.longitude),
                    point.notes || null
                ]
            );
        }

        await client.query('COMMIT');
        return getRoutePlan({ ownerId: normalizedOwnerId, planId: routePlanId });
    } catch (error) {
        try { await client.query('ROLLBACK'); } catch (_) {}
        throw error;
    } finally {
        client.release();
    }
}

async function deleteRoutePlan({ ownerId, planId }) {
    const normalizedOwnerId = toInt(ownerId);
    const normalizedPlanId = toInt(planId);
    if (!normalizedOwnerId || !normalizedPlanId) throw new Error('ownerId and planId are required');

    const result = await db.query(
        `DELETE FROM route_plans
          WHERE owner_id = $1
            AND id = $2`,
        [normalizedOwnerId, normalizedPlanId]
    );
    return { success: true, deleted: result.rowCount || 0 };
}

module.exports = {
    syncRoutePointsFromLocal,
    syncRoutePointsFromVendista,
    getPlannerPoints,
    savePointGeocode,
    updatePointRouteAddress,
    listRoutePlans,
    getRoutePlan,
    saveRoutePlan,
    deleteRoutePlan
};

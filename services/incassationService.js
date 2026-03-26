const db = require('./db');

function isNumeric(value) {
    const n = Number(value);
    return Number.isFinite(n);
}

function parsePositiveInt(value, fallback = null) {
    const n = parseInt(value, 10);
    return Number.isFinite(n) && n > 0 ? n : fallback;
}

function parseSqlTimestampToMs(value) {
    if (!value) return 0;
    let str = String(value).trim().replace(' ', 'T');
    if (!/[zZ]|[+-]\d{2}:?\d{2}$/.test(str)) str += 'Z';
    const ts = Date.parse(str);
    return Number.isFinite(ts) ? ts : 0;
}

/**
 * Records an incassation event for a specific machine.
 * @param {object} params
 * @param {number} params.machineId
 * @param {number} params.terminalId
 * @param {number} params.ownerId
 * @param {number} params.userId
 * @returns {Promise<object>} The newly created incassation record.
 */
async function recordIncassation({ machineId, terminalId, ownerId, userId }) {
    if (!machineId || !ownerId) {
        throw new Error('Machine ID and Owner ID are required to record an incassation.');
    }

    const sql = `
        INSERT INTO incassations (machine_id, terminal_id, owner_id, user_id, incassation_time, effective_time)
        VALUES ($1, $2, $3, $4, NOW(), NOW())
        RETURNING *;
    `;
    const params = [machineId, terminalId, ownerId, userId];
    const result = await db.query(sql, params);
    return result.rows[0];
}

/**
 * Calculates the total cash sales for a machine since the last incassation.
 * @param {object} params
 * @param {number} params.machineId
 * @param {number} params.ownerId
 * @returns {Promise<object>} An object containing the total cash amount and the last incassation time.
 */
async function getCashDataSinceLastIncassation({ machineId, ownerId }) {
    if (!machineId || !ownerId) {
        throw new Error('Machine ID and Owner ID are required to get cash status.');
    }

    // Step 1: Load latest two incassations for period calculations.
    const incassationsResult = await db.query(
        `SELECT COALESCE(effective_time, incassation_time) AS effective_time
         FROM incassations
         WHERE machine_id = $1 AND owner_id = $2
         ORDER BY COALESCE(effective_time, incassation_time) DESC, id DESC
         LIMIT 2`,
        [machineId, ownerId]
    );
    const lastIncassationTime = incassationsResult.rows[0]?.effective_time || null;
    const previousIncassationTime = incassationsResult.rows[1]?.effective_time || null;

    // Helper: sum cash sales with optional open/closed bounds.
    const sumCashSalesQueryBase = `
        SELECT COALESCE(SUM(item_price_cents), 0) as total_cash
        FROM sales
        WHERE machine_id = $1 AND owner_id = $2 AND sell_type = 1 AND is_return = false
    `;
    async function sumCashSales({ afterTime = null, untilTime = null }) {
        const params = [machineId, ownerId];
        let sql = sumCashSalesQueryBase;
        if (afterTime) {
            params.push(afterTime);
            sql += ` AND sale_time > $${params.length}`;
        }
        if (untilTime) {
            params.push(untilTime);
            sql += ` AND sale_time <= $${params.length}`;
        }
        const result = await db.query(sql, params);
        return parseInt(result.rows[0]?.total_cash, 10) || 0;
    }

    // Step 2: Current uncollected cash (since last incassation).
    const totalCashInCents = await sumCashSales({ afterTime: lastIncassationTime });

    // Step 3: Previous incassation period sum:
    // (previous incassation, last incassation] or (-inf, last incassation] if only one exists.
    let previousIncassationCashInCents = null;
    if (lastIncassationTime) {
        previousIncassationCashInCents = await sumCashSales({
            afterTime: previousIncassationTime,
            untilTime: lastIncassationTime
        });
    }

    return {
        lastIncassationTime: lastIncassationTime || null,
        totalCashInRubles: totalCashInCents / 100,
        previousIncassationStartTime: previousIncassationTime || null,
        previousIncassationEndTime: lastIncassationTime || null,
        previousIncassationCashInRubles: previousIncassationCashInCents === null ? null : previousIncassationCashInCents / 100
    };
}

async function getIncassationJournal({ ownerId, machineId, dateFrom, dateTo, allowedMachineIds }) {
    if (!isNumeric(ownerId)) {
        throw new Error('ownerId is required.');
    }

    const normalizedAllowedMachineIds = Array.isArray(allowedMachineIds)
        ? allowedMachineIds.map(v => parseInt(v, 10)).filter(v => Number.isFinite(v))
        : null;

    const where = ['i.owner_id = $1'];
    const vals = [parseInt(ownerId, 10)];

    if (dateFrom) {
        vals.push(dateFrom);
        where.push(`COALESCE(i.effective_time, i.incassation_time)::date >= $${vals.length}::date`);
    }
    if (dateTo) {
        vals.push(dateTo);
        where.push(`COALESCE(i.effective_time, i.incassation_time)::date <= $${vals.length}::date`);
    }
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

    const sql = `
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
                i.corrected_by_user_id,
                i.corrected_by_member_id,
                i.corrected_at,
                LAG(COALESCE(i.effective_time, i.incassation_time))
                    OVER (PARTITION BY i.machine_id ORDER BY COALESCE(i.effective_time, i.incassation_time), i.id) AS prev_effective_time
            FROM incassations i
            WHERE ${where.join(' AND ')}
        )
        SELECT
            si.id,
            si.machine_id,
            si.terminal_id,
            si.user_id,
            si.is_time_corrected,
            si.correction_reason,
            si.corrected_by_user_id,
            si.corrected_by_member_id,
            TO_CHAR(si.incassation_time AT TIME ZONE 'Europe/Moscow', 'YYYY-MM-DD HH24:MI:SS.MS') AS incassation_time,
            TO_CHAR(si.effective_time AT TIME ZONE 'Europe/Moscow', 'YYYY-MM-DD HH24:MI:SS.MS') AS effective_time,
            TO_CHAR(si.prev_effective_time AT TIME ZONE 'Europe/Moscow', 'YYYY-MM-DD HH24:MI:SS.MS') AS prev_effective_time,
            TO_CHAR(si.corrected_at AT TIME ZONE 'Europe/Moscow', 'YYYY-MM-DD HH24:MI:SS.MS') AS corrected_at,
            COALESCE(NULLIF(TRIM(m.name), ''), sales_meta.machine_name, si.machine_id::text) AS machine_name,
            COALESCE(NULLIF(TRIM(m.address), ''), sales_meta.machine_address, '') AS machine_address,
            COALESCE((
                SELECT SUM(s.item_price_cents)
                FROM sales s
                WHERE s.owner_id = si.owner_id
                  AND s.machine_id = si.machine_id
                  AND s.sell_type = 1
                  AND s.is_return = false
                  AND (si.prev_effective_time IS NULL OR s.sale_time > si.prev_effective_time AT TIME ZONE 'Europe/Moscow')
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

    const result = await db.query(sql, vals);
    const items = Array.isArray(result.rows) ? result.rows.map(row => ({
        ...row,
        id: Number(row.id) || null,
        machine_id: Number(row.machine_id) || null,
        terminal_id: Number.isFinite(Number(row.terminal_id)) ? Number(row.terminal_id) : null,
        user_id: Number.isFinite(Number(row.user_id)) ? Number(row.user_id) : null,
        incassated_amount_cents: Number(row.incassated_amount_cents) || 0,
        is_time_corrected: !!row.is_time_corrected,
        effective_ts_ms: parseSqlTimestampToMs(row.effective_time)
    })) : [];

    const summary = items.reduce((acc, item) => {
        acc.count += 1;
        acc.totalAmountCents += Number(item.incassated_amount_cents) || 0;
        acc.machines.add(Number(item.machine_id) || 0);
        return acc;
    }, { count: 0, totalAmountCents: 0, machines: new Set() });

    return {
        success: true,
        summary: {
            count: summary.count,
            totalAmountCents: summary.totalAmountCents,
            machinesCount: Array.from(summary.machines).filter(Boolean).length
        },
        items
    };
}

async function updateIncassationEffectiveTime({
    ownerId,
    incassationId,
    effectiveTime,
    reason,
    correctedByUserId = null,
    correctedByMemberId = null
}) {
    if (!isNumeric(ownerId) || !isNumeric(incassationId)) {
        throw new Error('ownerId and incassationId are required.');
    }
    const normalizedReason = String(reason || '').trim();
    if (!normalizedReason) {
        throw new Error('Укажите причину корректировки.');
    }
    const normalizedEffectiveTime = String(effectiveTime || '').trim();
    if (!normalizedEffectiveTime) {
        throw new Error('Укажите новое время инкассации.');
    }

    const exists = await db.query(
        `SELECT id
           FROM incassations
          WHERE id = $1
            AND owner_id = $2`,
        [parseInt(incassationId, 10), parseInt(ownerId, 10)]
    );
    if (!exists.rowCount) {
        throw new Error('Запись инкассации не найдена.');
    }

    const result = await db.query(
        `UPDATE incassations
            SET effective_time = $3::timestamptz,
                is_time_corrected = TRUE,
                correction_reason = $4,
                corrected_by_user_id = $5,
                corrected_by_member_id = $6,
                corrected_at = NOW()
          WHERE id = $1
            AND owner_id = $2
        RETURNING id, machine_id, terminal_id, owner_id, user_id, incassation_time, effective_time, is_time_corrected, correction_reason, corrected_by_user_id, corrected_by_member_id, corrected_at`,
        [
            parseInt(incassationId, 10),
            parseInt(ownerId, 10),
            normalizedEffectiveTime,
            normalizedReason,
            parsePositiveInt(correctedByUserId),
            parsePositiveInt(correctedByMemberId)
        ]
    );
    return { success: true, item: result.rows[0] };
}

module.exports = {
    recordIncassation,
    getCashDataSinceLastIncassation,
    getIncassationJournal,
    updateIncassationEffectiveTime
};

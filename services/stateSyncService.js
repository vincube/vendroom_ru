const { robustFetch, API_BASE_URL, _vendistaApiFetch } = require('./vendista');
const db = require('./db');

// This function was temporarily removed but is needed by managementController
async function sendBulkCommand({ token, terminal_ids, command_id, str_parameter1 }) {
    if (!token || !Array.isArray(terminal_ids) || !terminal_ids.length) {
        throw new Error('Token and a non-empty array of terminal_ids are required.');
    }
    const url = `${API_BASE_URL}/terminals/commands?token=${encodeURIComponent(token)}`;
    const body = { ids: terminal_ids, command_id: command_id || 73, str_parameter1 };
    const res = await robustFetch(url, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
    return res.json().catch(() => ({}));
}

const NUM_SLOTS_CONST = 12;

function parseCustomPacketToFields(str) {
    const rawValues = str.replace("CustomPacketToExternalServer:", "").trim().split(/\s+/);
    const prices = [];
    const errors = [];
    let offset = 0;
    if (rawValues.length < 52) {
        console.error("parseCustomPacketToFields: rawValues length " + rawValues.length + " is less than 52. String: " + str);
        return null;
    }
    try {
        for (let i = 0; i < NUM_SLOTS_CONST; i++) {
            offset++; // Per original logic, seems to skip a counter/separator byte
            prices.push((parseInt(rawValues[offset++]) || 0) * 100 + (parseInt(rawValues[offset++]) || 0));
        }
        for (let e = 0; e < NUM_SLOTS_CONST; e++) {
            errors.push(parseInt(rawValues[offset++]) || 0);
        }
        const allowed_errors = parseInt(rawValues[offset++]) || 0;
        const speed_part1 = parseInt(rawValues[offset++]) || 0;
        const speed_part2 = parseInt(rawValues[offset++]) || 0;
        const speed_part3 = parseInt(rawValues[offset++]) || 0;
        const uart_speed = speed_part1 * 10000 + speed_part2 * 100 + speed_part3;
        return { prices, errors, allowed_errors, uart_speed };
    } catch (ex) {
        console.error("parseCustomPacketToFields Exception during parsing: " + ex.toString() + ". String: " + str);
        return null;
    }
}

async function updateDatabaseWithParsedState({ ownerId, machineId, parsedData, packetTime }) {
    const client = await db.getPool().connect();
    try {
        await client.query('BEGIN');

        // Step 1: Update machine_status table
        const statusQuery = `
            INSERT INTO machine_status (machine_id, owner_id, allowed_errors, uart_speed, last_packet_time, last_updated)
            VALUES ($1, $2, $3, $4, $5, NOW())
            ON CONFLICT (machine_id) DO UPDATE SET
                allowed_errors = EXCLUDED.allowed_errors,
                uart_speed = EXCLUDED.uart_speed,
                last_packet_time = EXCLUDED.last_packet_time,
                last_updated = NOW();
        `;
        await client.query(statusQuery, [machineId, ownerId, parsedData.allowed_errors, parsedData.uart_speed, packetTime]);

        // Step 2: Update inventory table for all slots
        if (parsedData.prices.length === NUM_SLOTS_CONST && parsedData.errors.length === NUM_SLOTS_CONST) {
            const valueRows = [];
            const queryParams = [machineId, ownerId];
            
            for (let i = 0; i < NUM_SLOTS_CONST; i++) {
                const slot = i + 1;
                const price = parsedData.prices[i];
                const errorCode = parsedData.errors[i];
                valueRows.push(`($${queryParams.length + 1}::integer, $${queryParams.length + 2}::integer, $${queryParams.length + 3}::integer)`);
                queryParams.push(slot, price, errorCode);
            }

            const inventoryUpdateQuery = `
                UPDATE inventory AS i
                SET
                    price = v.price,
                    error_code = v.error_code
                FROM (VALUES ${valueRows.join(', ')}) AS v(slot, price, error_code)
                WHERE i.machine_id = $1 AND i.owner_id = $2 AND i.slot = v.slot;
            `;
            await client.query(inventoryUpdateQuery, queryParams);
        }

        await client.query('COMMIT');
        return { success: true };
    } catch (error) {
        await client.query('ROLLBACK');
        console.error(`Failed to update DB for machine ${machineId}:`, error);
        throw error;
    } finally {
        client.release();
    }
}

async function syncAllMachineStates({ token, ownerId }) {
    if (!token || !ownerId) {
        throw new Error('Token and Owner ID are required.');
    }

    const machinesData = await _vendistaApiFetch('/machines', 'get', token, null, { ItemsOnPage: 5000 });
    if (!machinesData.success || !Array.isArray(machinesData.items)) {
        throw new Error('Failed to fetch machine list from Vendista API.');
    }

    const terminals = machinesData.items.filter(m => m.terminal_id != null);
    let syncedCount = 0;
    let failedCount = 0;
    const errors = [];

    for (const machine of terminals) {
        try {
            const packet = await getLatestPacket(token, machine.terminal_id);
            if (packet && packet.description) {
                await savePacketAndTrim(machine.terminal_id, ownerId, packet); // Save raw log
                const parsedData = parseCustomPacketToFields(packet.description);
                if (parsedData) {
                    await updateDatabaseWithParsedState({
                        ownerId,
                        machineId: machine.id,
                        terminalId: machine.terminal_id,
                        parsedData,
                        packetTime: packet.time
                    });
                    syncedCount++;
                } else {
                    throw new Error('Failed to parse packet data.');
                }
            } else {
                 // It's not an error if a machine has no packets, just means nothing to sync
            }
        } catch (e) {
            failedCount++;
            errors.push(`Автомат ${machine.id} (Терминал ${machine.terminal_id}): ${e.message}`);
            console.error(`Error syncing state for machine ${machine.id}:`, e.message);
        }
    }

    return {
        success: true,
        message: `Синхронизация завершена. Обработано: ${terminals.length}. Успешно: ${syncedCount}. Ошибки: ${failedCount}`,
        total: terminals.length,
        synced: syncedCount,
        failed: failedCount,
        errors
    };
}

async function getLatestPacket(token, terminalId) {
    const url = `${API_BASE_URL}/packetlog/${encodeURIComponent(terminalId)}?FilterText=CustomPacketToExternalServer&ItemsOnPage=1&OrderDesc=true&token=${encodeURIComponent(token)}`;
    try {
        const res = await robustFetch(url, { headers: { Accept: 'application/json' } });
        const data = await res.json().catch(() => ({}));
        const packet = data?.items?.find(it => it.description?.startsWith('CustomPacketToExternalServer:'));
        return packet || null;
    } catch (e) {
        console.error(`Failed to get packet for terminal ${terminalId}:`, e.message);
        return null;
    }
}

async function savePacketAndTrim(terminalId, ownerId, packet) {
    const client = await db.getPool().connect();
    try {
        await client.query('BEGIN');
        const insertQuery = `
            INSERT INTO machine_state_log (terminal_id, owner_id, packet_time, description)
            VALUES ($1, $2, $3, $4)
            ON CONFLICT (terminal_id, packet_time) DO NOTHING;
        `;
        await client.query(insertQuery, [terminalId, ownerId, packet.time, packet.description]);

        const trimQuery = `
            DELETE FROM machine_state_log
            WHERE id IN (
                SELECT id FROM machine_state_log
                WHERE terminal_id = $1 AND owner_id = $2
                ORDER BY packet_time DESC
                OFFSET 10
            );
        `;
        await client.query(trimQuery, [terminalId, ownerId]);

        await client.query('COMMIT');
        return { success: true };
    } catch (error) {
        await client.query('ROLLBACK');
        console.error(`Failed to save packet for terminal ${terminalId}:`, error);
        return { success: false, error: error.message };
    } finally {
        client.release();
    }
}

// sendBulkCommand is not needed for this logic, so it's removed for clarity.
// If other parts of the app need it, it should be kept.
// For now, assuming it was only for the old sync logic.

module.exports = { getLatestPacket, savePacketAndTrim, syncAllMachineStates, sendBulkCommand };
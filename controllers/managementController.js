const { API_BASE_URL, robustFetch } = require('../services/vendista');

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
            offset++;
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

async function updateData(params) {
    const { token, terminalId } = params;
    if (!token || !terminalId) {
        return { found: false, error: 'Токен и ID терминала обязательны', prices: [], errors: [], allowed_errors: null, uart_speed: null, timestamp: null, source: 'api' };
    }
    const url = `${API_BASE_URL}/packetlog/${encodeURIComponent(terminalId)}?FilterText=CustomPacketToExternalServer&ItemsOnPage=10&OrderDesc=true&token=${encodeURIComponent(token)}`;
    try {
        const resp = await robustFetch(url, { headers: { Accept: 'application/json' } });
        const data = await resp.json().catch(() => ({}));
        const items = data && data.items ? data.items : [];
        const packet = items.find(it => typeof it.description === 'string' && it.description.startsWith('CustomPacketToExternalServer:'));
        if (!packet) {
            return { found: false, error: "Нет данных журнала пакетов для терминала/фильтра.", prices: [], errors: [], allowed_errors: null, uart_speed: null, timestamp: null, source: 'api' };
        }

        const parsed = parseCustomPacketToFields(packet.description);
        if (!parsed) {
            return { found: false, error: "Не удалось разобрать данные пакета.", prices: [], errors: [], allowed_errors: null, uart_speed: null, timestamp: packet.time || null, source: 'api' };
        }

        return {
            found: true,
            prices: parsed.prices,
            errors: parsed.errors,
            allowed_errors: parsed.allowed_errors,
            uart_speed: parsed.uart_speed,
            timestamp: packet.time || null,
            source: 'api'
        };
    } catch (e) {
        return { found: false, error: e.message, prices: [], errors: [], allowed_errors: null, uart_speed: null, timestamp: null, source: 'api' };
    }
}

async function _vendistaJson(url, options = {}) {
  const res = await robustFetch(url, { headers: { Accept: 'application/json', ...(options.headers||{}) }, ...options });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    const msg = (data && (data.error || data.message)) || `HTTP ${res.status}`;
    throw new Error(msg);
  }
  return data;
}

async function machineIngredients(params) {
  const { token } = params || {};
  let { machineId, terminalId } = params || {};
  if (!token) return { error: 'token is required' };
  try {
    if (!machineId) {
      if (!terminalId) return { error: 'machineId or terminalId is required' };
      const term = await _vendistaJson(`${API_BASE_URL}/terminals/${encodeURIComponent(terminalId)}?token=${encodeURIComponent(token)}`);
      const termObj = term.item || term;
      machineId = termObj.machine_id || termObj.machineId || termObj.machineID;
      if (!machineId) return { error: 'Unable to resolve machineId for terminal' };
    }
    const ingr = await _vendistaJson(`${API_BASE_URL}/machines/${encodeURIComponent(machineId)}/ingredients?token=${encodeURIComponent(token)}`);
    return Array.isArray(ingr.items) ? ingr.items : (ingr.items || ingr);
  } catch (e) {
    return { error: e.message };
  }
}

async function terminalSettings(params) {
  const { token, terminalId } = params || {};
  if (!token || !terminalId) return { error: 'token and terminalId are required' };
  try {
    const term = await _vendistaJson(`${API_BASE_URL}/terminals/${encodeURIComponent(terminalId)}?token=${encodeURIComponent(token)}`);
    return term.item || term;
  } catch (e) {
    return { error: e.message };
  }
}

async function updateTerminalSettings(params) {
  const { token, terminalId, settings } = params || {};
  if (!token || !terminalId || !settings) return { success: false, error: 'token, terminalId and settings are required' };
  try {
    const res = await robustFetch(`${API_BASE_URL}/terminals/${encodeURIComponent(terminalId)}?token=${encodeURIComponent(token)}`, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(settings)
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) throw new Error((data && (data.error||data.message)) || `HTTP ${res.status}`);
    return { success: true, item: data.item || data };
  } catch (e) {
    return { success: false, error: e.message };
  }
}

async function packetLog(params) {
  const { token, terminalId, itemsOnPage = 20, pageNumber = 1 } = params || {};
  if (!token || !terminalId) return { error: 'token and terminalId are required', items: [] };
  try {
    const url = `${API_BASE_URL}/packetlog/${encodeURIComponent(terminalId)}?ItemsOnPage=${encodeURIComponent(itemsOnPage)}&PageNumber=${encodeURIComponent(pageNumber)}&OrderDesc=true&token=${encodeURIComponent(token)}`;
    const data = await _vendistaJson(url);
    const items = Array.isArray(data.items) ? data.items : [];
    return items;
  } catch (e) {
    return { error: e.message, items: [] };
  }
}

async function sendCommand(params) {
  const { token, terminalId, commandId, parameter1, str_parameter1 } = params || {};
  if (!token || !terminalId) return { success:false, error:'token and terminalId are required' };
  const body = {};
  if (typeof commandId !== 'undefined') body.command_id = Number(commandId);
  if (typeof parameter1 !== 'undefined') body.parameter1 = Number(parameter1);
  if (typeof str_parameter1 !== 'undefined') body.str_parameter1 = String(str_parameter1);
  try {
    const url = `${API_BASE_URL}/terminals/${encodeURIComponent(terminalId)}/commands?token=${encodeURIComponent(token)}`;
    const res = await robustFetch(url, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
    const data = await res.json().catch(()=>({}));
    if (!res.ok) throw new Error((data && (data.error||data.message)) || `HTTP ${res.status}`);
    return { success:true, result: data };
  } catch (e) {
    return { success:false, error: e.message };
  }
}

const { sendBulkCommand, syncAllMachineStates } = require('../services/stateSyncService');

async function sendBulkZaprosCommand(params) {
    const { token } = params;
    try {
        // 1. Fetch all machines to get their terminal_ids
        const machinesData = await _vendistaJson(`${API_BASE_URL}/machines?token=${encodeURIComponent(token)}&ItemsOnPage=5000`);
        const terminals = machinesData.items || [];
        const terminal_ids = terminals.map(t => t.terminal_id).filter(id => id != null);

        if (terminal_ids.length === 0) {
            return { success: false, message: 'Не найдено ни одного терминала для отправки команды.' };
        }

        // 2. Send the bulk command
        const result = await sendBulkCommand({
            token,
            terminal_ids,
            command_id: 73,
            str_parameter1: '{zapros}'
        });

        return { success: true, message: `Команда {zapros} отправлена на ${terminal_ids.length} терминалов.`, details: result };
    } catch (e) {
        return { success: false, error: e.message };
    }
}

async function syncStatesToDb(params) {
    const { token, ownerId } = params;
    if (!ownerId || !token) {
        return { success: false, error: 'ownerId and token are required' };
    }
    // Delegate all logic to the service layer
    return syncAllMachineStates({ token, ownerId });
}

const db = require('../services/db');

async function getStatesFromDb(params) {
    try {
        const { token, ownerId } = params;
        if (!ownerId || !token) {
            return { success: false, error: 'ownerId and token are required' };
        }

        // 1. Get latest states from our DB
        const query = `
            WITH latest_states AS (
                SELECT DISTINCT ON (terminal_id)
                    id, terminal_id, packet_time, description
                FROM machine_state_log
                WHERE owner_id = $1
                ORDER BY terminal_id, packet_time DESC
            )
            SELECT ls.terminal_id, ls.packet_time, ls.description FROM latest_states ls;
        `;
        const dbResult = await db.query(query, [ownerId]);
        if (dbResult.rows.length === 0) {
            return { success: true, items: [] };
        }

        // 2. Get all machines from API to map terminal_id -> machine info
        const machinesData = await _vendistaJson(`${API_BASE_URL}/machines?token=${encodeURIComponent(token)}&ItemsOnPage=5000`);
        const machines = machinesData.items || [];
        const machineMap = new Map(machines.map(m => [m.terminal_id, m]));

        // 3. Fetch product matrices (with caching)
        const matrixCache = new Map();
        const results = [];

        for (const row of dbResult.rows) {
            const machine = machineMap.get(row.terminal_id);
            if (!machine) continue;

            const parsedPacket = parseCustomPacketToFields(row.description);
            if (!parsedPacket) continue;

            let products = [];
            const matrixId = machine.product_matrix_id;
            if (matrixId) {
                if (matrixCache.has(matrixId)) {
                    products = matrixCache.get(matrixId);
                } else {
                    try {
                        const matrixData = await _vendistaJson(`${API_BASE_URL}/productmatrix/${matrixId}?token=${encodeURIComponent(token)}`);
                        products = matrixData?.item?.products || [];
                        matrixCache.set(matrixId, products);
                    } catch (e) {
                        console.error(`Failed to fetch matrix ${matrixId} for terminal ${row.terminal_id}:`, e.message);
                    }
                }
            }

            // 4. Merge data for the final report structure
            const tableRows = [];
            for (let i = 0; i < NUM_SLOTS_CONST; i++) {
                const product = products.find(p => p.item_id === (i + 1));
                tableRows.push({
                    slot: i + 1,
                    productName: product ? product.product_name : `Отсек ${i + 1}`,
                    price: parsedPacket.prices[i] || 0,
                    error: parsedPacket.errors[i] || 0,
                    loading: 'N/A', // This data is not in the packet
                    capacity: 'N/A' // This data is not in the packet
                });
            }

            results.push({
                name: machine.name || `Терминал ${row.terminal_id}`,
                address: machine.address || 'N/A',
                timestamp: row.packet_time,
                allowed_errors: parsedPacket.allowed_errors,
                uart_speed: parsedPacket.uart_speed,
                rows: tableRows // This matches what renderReadOnlyProductTable expects
            });
        }

        return { success: true, items: results };
    } catch (e) {
        console.error('Error in getStatesFromDb:', e);
        return { success: false, error: e.message };
    }
}

async function getCommandHistory(params) {
  const { token, terminalId } = params || {};
  if (!token || !terminalId) return { error: 'token and terminalId are required' };
  try {
    const url = `${API_BASE_URL}/terminals/${encodeURIComponent(terminalId)}/commands?token=${encodeURIComponent(token)}&ItemsOnPage=20&OrderDesc=true`;
    const data = await _vendistaJson(url);
    return data;
  } catch (e) {
    return { error: e.message };
  }
}

module.exports = { updateData, machineIngredients, terminalSettings, updateTerminalSettings, packetLog, sendCommand, sendBulkZaprosCommand, syncStatesToDb, getStatesFromDb, getCommandHistory };

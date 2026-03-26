const { _vendistaApiFetch } = require('../services/vendista');

function getTerminals(params) {
  return _vendistaApiFetch('/terminals', 'get', params.token, null, params);
}

function getAvailableTIDs(params) {
  const query = {
    ItemsOnPage: params.ItemsOnPage || 1000,
    OwnerId: params.OwnerId,
    NotUsedAsPrimary: params.NotUsedAsPrimary,
    NotUsedAsReserve: params.NotUsedAsReserve,
  };
  for (const k of Object.keys(query)) if (query[k] === undefined) delete query[k];
  return _vendistaApiFetch('/tid', 'get', params.token, null, query);
}

function getMachineModels(params) {
  return _vendistaApiFetch('/machinemodels', 'get', params.token, null, params);
}

function getTerminalById(params) {
  return _vendistaApiFetch(`/terminals/${params.id}`, 'get', params.token);
}

function updateTerminal(params) {
  return _vendistaApiFetch(`/terminals/${params.id}`, 'put', params.token, params.payload);
}

function updateTID(params) {
  return _vendistaApiFetch(`/tid/${params.id}`, 'put', params.token, params.payload);
}

const NUM_SLOTS_CONST = 12; // Defined here as it's used by parseCustomPacketToFields

function parseCustomPacketToFields(str) {
    const rawValues = str.replace("CustomPacketToExternalServer:", "").trim().split(/\s+/);
    const prices = [];
    const errors = [];
    let offset = 0;
    if (rawValues.length < 52) {
        console.log(`parseCustomPacketToFields: rawValues length ${rawValues.length} is less than 52. String: ${str}`);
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
        console.error(`parseCustomPacketToFields Exception during parsing: ${ex.toString()}. String: ${str}. RawValues: ${JSON.stringify(rawValues)}`);
        return null;
    }
}

async function getPacketLogData(params) {
    const { token, terminalId } = params;
    if (!token || !terminalId) {
        return { found: false, error: "Токен и terminalId обязательны (серверная проверка).", prices: [], errors: [], allowed_errors: null, uart_speed: null, timestamp: null, source: 'api' };
    }
    try {
        const jsonData = await _vendistaApiFetch(`/packetlog/${encodeURIComponent(terminalId)}?FilterText=CustomPacketToExternalServer&PageNumber=1&ItemsOnPage=10&OrderDesc=true`, 'get', token);
        if (jsonData.error) {
            return { found: false, error: jsonData.error, prices: [], errors: [], allowed_errors: null, uart_speed: null, timestamp: null, source: 'api' };
        }
        const items = jsonData.items || [];
        const result = { found: false, prices: [], errors: [], allowed_errors: null, uart_speed: null, timestamp: null, source: 'api' };
        for (let i = 0; i < items.length; i++) {
            const item = items[i];
            const desc = item.description || "";
            if (desc.startsWith("CustomPacketToExternalServer:")) {
                const parsedPacket = parseCustomPacketToFields(desc);
                if (parsedPacket) {
                    result.prices = parsedPacket.prices;
                    result.errors = parsedPacket.errors;
                    result.allowed_errors = parsedPacket.allowed_errors;
                    result.uart_speed = parsedPacket.uart_speed;
                    result.timestamp = item.time;
                    result.found = true;
                } else {
                    result.error = "Не удалось разобрать данные пакета.";
                }
                break;
            }
        }
        if (!result.found && items.length > 0 && !result.error) result.error = "Нет данных журнала пакетов для терминала/фильтра.";
        else if (items.length === 0 && !result.error) result.error = "Нет данных журнала пакетов для терминала/фильтра.";
        return result;
    } catch (error) {
        console.error('getPacketLogData Exception:', error);
        return { found: false, error: `Ошибка обновления данных: ${error.message}`, prices: [], errors: [], allowed_errors: null, uart_speed: null, timestamp: null, source: 'api' };
    }
}

async function sendCommand(params){
  const { token, terminalId, str_parameter1 } = params || {};
  if (!token) return { success:false, error:'Токен обязателен' };
  if (!terminalId) return { success:false, error:'terminalId обязателен' };
  if (typeof str_parameter1 === 'undefined') return { success:false, error:'str_parameter1 обязателен' };
  const body = { command_id: 73, parameter1: 1, str_parameter1: String(str_parameter1) };
  try{
    const result = await _vendistaApiFetch(`/terminals/${encodeURIComponent(terminalId)}/commands`, 'post', token, body);
    if (result && (result.success || result.item || result.items) || (result && !result.error)) {
      return { success:true, result };
    }
    return { success:false, error: (result && result.error) || 'Команда не принята' };
  }catch(e){
    return { success:false, error: e.message || String(e) };
  }
}

// Frontend sends { id, ingredientsPayload } where ingredientsPayload = { ingredients: [...] }
// Accept both ingredientsPayload and payload for backward compatibility
async function updateMachineIngredients(params) {
  if (!params || !params.id) {
    return { success: false, error: 'id is required' };
  }
  const body = params.ingredientsPayload || params.payload || {};
  try {
    const resp = await _vendistaApiFetch(`/machines/${params.id}/ingredients`, 'put', params.token, body);
    const ok = resp && (resp.success === true || resp.item || resp.items || resp.text !== undefined);
    return ok ? { success: true, result: resp } : { success: false, error: (resp && resp.error) || 'update failed' };
  } catch (e) {
    return { success: false, error: e.message || String(e) };
  }
}

module.exports = {
  sendCommand,
  getTerminals,
  getAvailableTIDs,
  getMachineModels,
  getTerminalById,
  updateTerminal,
  updateTID,
  getPacketLogData,
  updateMachineIngredients
};

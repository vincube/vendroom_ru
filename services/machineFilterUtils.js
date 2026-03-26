function toInt(value) {
  const n = parseInt(value, 10);
  return Number.isFinite(n) ? n : null;
}

function isAllowedId(id, allowedIds) {
  const normalizedId = toInt(id);
  if (allowedIds == null) return true;
  if (normalizedId == null) return false;
  return allowedIds.includes(normalizedId);
}

function filterItemsByAllowedMachineIds(items, allowedMachineIds, ...keys) {
  if (allowedMachineIds == null) return Array.isArray(items) ? items : [];
  const arr = Array.isArray(items) ? items : [];
  const candidateKeys = keys.length ? keys : ['machine_id', 'machineId', 'id'];
  return arr.filter((item) => {
    if (!item || typeof item !== 'object') return false;
    for (const key of candidateKeys) {
      if (isAllowedId(item[key], allowedMachineIds)) return true;
    }
    return false;
  });
}

function filterItemsByAllowedTerminalIds(items, allowedTerminalIds, ...keys) {
  if (allowedTerminalIds == null) return Array.isArray(items) ? items : [];
  const arr = Array.isArray(items) ? items : [];
  const candidateKeys = keys.length ? keys : ['term_id', 'terminal_id', 'terminalId', 'id'];
  return arr.filter((item) => {
    if (!item || typeof item !== 'object') return false;
    for (const key of candidateKeys) {
      if (isAllowedId(item[key], allowedTerminalIds)) return true;
    }
    return false;
  });
}

module.exports = {
  toInt,
  isAllowedId,
  filterItemsByAllowedMachineIds,
  filterItemsByAllowedTerminalIds
};

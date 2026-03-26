const { _vendistaApiFetch } = require('../services/vendista');
const db = require('../services/db');
const machinesService = require('../services/machinesService');

async function getMachineById(params) {
  return _vendistaApiFetch(`/machines/${params.id}`, 'get', params.token);
}
async function getMachineDetailsForView(params) {
  const { token, machineId } = params;
  if (!token || !machineId) return { success: false, error: 'Токен и ID автомата обязательны.' };

  const machineResult = await getMachineById({ token, id: machineId });
  if (!machineResult || !machineResult.success) {
    return { success: false, error: machineResult && machineResult.error ? machineResult.error : 'Не удалось получить данные автомата' };
  }
  const machine = machineResult.item || machineResult;

  let terminal = null;
  if (machine.terminal_id) {
    const t = await _vendistaApiFetch(`/terminals/${machine.terminal_id}`, 'get', token);
    if (t && t.success) terminal = t.item || t;
  }

  let productMatrix = null;
  let matrixError = null;
  if (machine.product_matrix_id) {
      const matrixResult = await _vendistaApiFetch(`/productmatrix/${machine.product_matrix_id}`, 'get', token);
      if (matrixResult.success) {
          productMatrix = matrixResult.item;
      } else {
          matrixError = `Не удалось загрузить матрицу (ID: ${machine.product_matrix_id}): ${matrixResult.error}`;
      }
  } else {
      matrixError = "Матрица продуктов не привязана к автомату.";
  }

  const ingredientsResult = await _vendistaApiFetch(`/machines/${machineId}/ingredients`, 'get', token);
  const ingredients = ingredientsResult.success ? (ingredientsResult.items || []) : [];
  const ingredientsError = ingredientsResult.success ? null : `Не удалось загрузить остатки: ${ingredientsResult.error}`;

  return { 
      success: true, 
      machine, 
      terminal, 
      productMatrix, 
      ingredients, 
      matrixError, 
      ingredientsError 
  };
}

async function addMachine(params) {
  return _vendistaApiFetch('/machines', 'post', params.token, params);
}

async function updateMachine(params) {
  if (!params || !params.id) return { success: false, error: 'id обязателен' };
  return _vendistaApiFetch(`/machines/${params.id}`, 'put', params.token, params);
}

async function deleteMachine(params) {
  if (!params || !params.id) return { success: false, error: 'id обязателен' };
  return _vendistaApiFetch(`/machines/${params.id}`, 'delete', params.token);
}

async function getMachineList(params) {
  const { token, ownerId } = params;
  if (!token) return { success: false, error: "Токен обязателен для получения списка автоматов." };
  if (!ownerId) return { success: false, error: "ID владельца обязателен." };

  const result = await _vendistaApiFetch('/machines', 'get', token, null, { ItemsOnPage: 1000 });

  if (result.success && Array.isArray(result.items)) {
    // Синхронизация с локальной базой данных через сервис
    await machinesService.syncMachines(result.items, ownerId);
  }

  return result.success ? { success: true, items: result.items || [] } : result;
}

async function getProductMatrix(params) {
  const { productMatrixId, token } = params;
  if (!productMatrixId || !token) return { success: false, error: "ID матрицы и токен обязательны." };
  const result = await _vendistaApiFetch(`/productmatrix/${productMatrixId}`, 'get', token);
  return result.success ? { success: true, products: (result.item && result.item.products) ? result.item.products : [] } : result;
}

async function getMachineIngredients(params) {
  const { machineId, token } = params;
  if (!machineId || !token) return { success: false, error: "ID машины и токен обязательны для загрузки ингредиентов." };
  const result = await _vendistaApiFetch(`/machines/${machineId}/ingredients`, 'get', token);
  return result.success ? { success: true, items: result.items || [] } : result;
}

module.exports = {
  getMachineById,
  getMachineDetailsForView,
  addMachine,
  updateMachine,
  deleteMachine,
  getMachineList,
  getProductMatrix,
  getMachineIngredients
};

// Override deleteMachine to also cleanup local DB records in `machines` and `inventory`
module.exports.deleteMachine = async function(params){
  if (!params || !params.id) return { success: false, error: 'id missing' };
  const vendistaRes = await _vendistaApiFetch(`/machines/${params.id}`, 'delete', params.token);
  try {
    const pool = db.getPool();
    if (pool) {
      // Remove inventory rows for this machine (best-effort). If ownerId provided, use it, else delete by machine_id only.
      const ownerIdNum = Number.isFinite(Number(params.ownerId)) ? Number(params.ownerId) : null;
      if (ownerIdNum != null) {
        await pool.query('DELETE FROM inventory WHERE machine_id = $1 AND owner_id = $2', [params.id, ownerIdNum]);
      } else {
        await pool.query('DELETE FROM inventory WHERE machine_id = $1', [params.id]);
      }
      // Remove machine record
      await pool.query('DELETE FROM machines WHERE id = $1', [params.id]);
    }
  } catch (e) {
    try { console.warn('Local DB cleanup failed after deleteMachine:', e.message || String(e)); } catch(_) {}
  }
  return vendistaRes;
};

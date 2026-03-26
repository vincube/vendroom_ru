const { API_BASE_URL, _vendistaApiFetch, robustFetch } = require('../services/vendista');
const db = require('../services/db');

function getProducts(params) {
  return _vendistaApiFetch('/products', 'get', params.token, null, params);
}

function getIngredients(params) {
  return _vendistaApiFetch('/ingredients', 'get', params.token, null, params);
}

// Get single recipe details by id
function getRecipeById(params) {
  if (!params || !params.id || !params.token) {
    return Promise.resolve({ success: false, error: 'id or token missing' });
  }
  return _vendistaApiFetch(`/recipes/${encodeURIComponent(params.id)}`, 'get', params.token);
}

function getProductById(params) {
  return _vendistaApiFetch(`/products/${encodeURIComponent(params.id)}`, 'get', params.token);
}

async function safeDelete(endpoint, token) {
  try {
    await _vendistaApiFetch(endpoint, 'delete', token);
  } catch (_) {
    /* swallow cleanup errors */
  }
}

// /api/productMatrix -> returns products array for matrix
async function productMatrix(params) {
  const { token, productMatrixId } = params;
  if (!token || !productMatrixId) {
    return { success: false, error: 'ID матрицы и токен обязательны' };
  }
  const url = `${API_BASE_URL}/productmatrix/${encodeURIComponent(productMatrixId)}?token=${encodeURIComponent(token)}`;
  const r = await robustFetch(url, { method: 'GET', headers: { Accept: 'application/json' } });
  const data = await r.json().catch(() => ({}));
  if (!r.ok) {
    return { success: false, error: data && data.message ? data.message : `HTTP ${r.status}` };
  }
  // Original UI expects array of products
  const items = (data.item && data.item.products) ? data.item.products : (Array.isArray(data) ? data : []);
  return items;
}

async function updateProductMatrix(params) {
    const { token, id, name, products, micromarket, offset } = params;
    if (!token || !id) {
        return { success: false, error: 'ID матрицы и токен обязательны' };
    }
    const body = {
        name: name,
        products: products,
        micromarket: micromarket,
        offset: offset
    };
    return _vendistaApiFetch(`/productmatrix/${id}`, 'put', token, body);
}

async function deleteProductMatrix(params) {
    const { token, id } = params;
    if (!token || !id) {
        return { success: false, error: 'ID матрицы и токен обязательны' };
    }
    return _vendistaApiFetch(`/productmatrix/${id}`, 'delete', token);
}

async function createFullProductStack_NEW(params) {
  const { token, productNameFromUser, ownerId } = params || {};
  const name = typeof productNameFromUser === 'string' ? productNameFromUser.trim() : '';
  if (!token || !name) {
    return { success: false, error: 'token or productNameFromUser missing', step: 'initial_validation' };
  }

  let ingredientId, recipeId, vendistaProductId;

  try {
    // Step 1: Create Ingredient in Vendista
    const ingredientResult = await _vendistaApiFetch('/ingredients', 'post', token, { name, measure: 3 });
    if (!ingredientResult?.item?.id) throw new Error((ingredientResult?.error || 'Ingredient creation failed') + ` at step: add_ingredient`);
    ingredientId = ingredientResult.item.id;
    const finalName = ingredientResult.item.name || name;

    // Step 2: Create Recipe in Vendista
    const recipePayload = { name: finalName, ingredients: [{ ingredient_id: ingredientId, count: 1, ingredient_name: finalName }] };
    const recipeResult = await _vendistaApiFetch('/recipes', 'post', token, recipePayload);
    if (!recipeResult?.item?.id) throw new Error((recipeResult?.error || 'Recipe creation failed') + ` at step: add_recipe`);
    recipeId = recipeResult.item.id;

    // Step 3: Create Product in Vendista
    const productPayload = { name: finalName, recipe_id: recipeId, subject_type: 1 };
    const productResult = await _vendistaApiFetch('/products', 'post', token, productPayload);
    if (!productResult?.item?.id) throw new Error((productResult?.error || 'Product creation failed') + ` at step: add_product`);
    vendistaProductId = productResult.item.id;

    // Step 4: Insert into LOCAL products table and get the local ID
    const localProductInsertSql = `
        INSERT INTO products (owner_id, name, vendista_item_id)
        VALUES ($1, $2, $3)
        ON CONFLICT (owner_id, vendista_item_id)
        DO UPDATE SET name = EXCLUDED.name
        RETURNING *;
    `;
    const ownerIdNum = Number.isFinite(Number(ownerId)) ? Number(ownerId) : null;
    const localProductResult = await db.query(localProductInsertSql, [ownerIdNum, finalName, vendistaProductId]);
    const localProduct = localProductResult.rows[0];

    if (!localProduct || !localProduct.id) {
        throw new Error('Failed to create or retrieve product in local database');
    }

    // Return the LOCAL product object to the frontend
    return { success: true, product: localProduct };

  } catch (err) {
    // Rollback Vendista creations on error
    if (recipeId) await safeDelete(`/recipes/${encodeURIComponent(recipeId)}`, token);
    if (ingredientId) await safeDelete(`/ingredients/${encodeURIComponent(ingredientId)}`, token);
    // The product in vendista is not created if recipe fails, so no need to delete it separately unless recipe creation succeeds and product fails.
    if (vendistaProductId) await safeDelete(`/products/${encodeURIComponent(vendistaProductId)}`, token);
    
    return { success: false, error: (err && err.message) || String(err || ''), step: 'unexpected' };
  }
}

async function deleteProductCascade(params) {
  const { token, productId, ownerId } = params || {};
  if (!token || !productId) {
    return { success: false, error: 'token or productId missing' };
  }
  try {
    const productInfo = await getProductById({ token, id: productId });
    const recipeId = productInfo && productInfo.item ? productInfo.item.recipe_id : null;

    await safeDelete(`/products/${encodeURIComponent(productId)}`, token);

    if (recipeId) {
      const recipeInfo = await _vendistaApiFetch(`/recipes/${encodeURIComponent(recipeId)}`, 'get', token);
      const ingredients = recipeInfo && recipeInfo.item && Array.isArray(recipeInfo.item.ingredients)
        ? recipeInfo.item.ingredients
        : [];
      await safeDelete(`/recipes/${encodeURIComponent(recipeId)}`, token);
      const ingredientId = ingredients.length > 0 && ingredients[0] && ingredients[0].ingredient_id
        ? ingredients[0].ingredient_id
        : null;
      if (ingredientId) {
        await safeDelete(`/ingredients/${encodeURIComponent(ingredientId)}`, token);
      }
    }

    // Local DB cleanup: remove product from inventory, then delete products without log history
    try {
      const pool = db.getPool();
      if (pool) {
        const client = await pool.connect();
        try {
          await client.query('BEGIN');
          const idsWhere = Number.isFinite(Number(ownerId))
            ? { sql: 'vendista_item_id = $1 AND owner_id = $2', params: [productId, Number(ownerId)] }
            : { sql: 'vendista_item_id = $1', params: [productId] };

          const sel = await client.query(`SELECT id FROM products WHERE ${idsWhere.sql}`, idsWhere.params);
          const localIds = sel.rows.map(r => r.id);
          if (localIds.length > 0) {
            await client.query('DELETE FROM inventory WHERE product_id = ANY($1::int[])', [localIds]);
            await client.query(
              'DELETE FROM products WHERE id = ANY($1::int[]) AND id NOT IN (SELECT DISTINCT product_id FROM inventory_log)',
              [localIds]
            );
          }
          await client.query('COMMIT');
        } catch (e) {
          await client.query('ROLLBACK');
          console.warn('Local DB cleanup failed after product delete:', e.message || String(e));
        } finally {
          client.release();
        }
      }
    } catch (_) {
      // ignore local cleanup errors, Vendista deletion already done
    }

    return { success: true };
  } catch (err) {
    return { success: false, error: (err && err.message) || String(err || '') };
  }
}

async function updateFullProductStackName(params) {
  const { token, productId, newProductName, ownerId } = params || {};
  // In this context, productId is the vendista_item_id
  if (!token) return { success: false, error: 'Токен обязателен' };
  if (!productId) return { success: false, error: 'ID товара (vendista) обязателен' };
  const newName = String(newProductName || '').trim();
  if (!newName) return { success: false, error: 'Новое имя не может быть пустым' };

  const client = await db.getPool().connect();
  let createdIngredientId = null;
  let createdRecipeId = null;
  try {
    await client.query('BEGIN');

    // 0. Получим текущие данные товара из Vendista, чтобы понять, чего не хватает
    let current;
    try {
      current = await _vendistaApiFetch(`/products/${encodeURIComponent(productId)}`, 'get', token);
    } catch (_) { current = null; }
    const currentItem = (current && (current.item || current)) || {};
    let recipeId = currentItem.recipe_id || null;

    // 1. Если у товара нет рецепта — создаём недостающие сущности (ингредиент + рецепт) и привяжем к товару
    if (!recipeId) {
      // 1.1 Создать ингредиент
      const ingRes = await _vendistaApiFetch('/ingredients', 'post', token, { name: newName, measure: 3 });
      if (!ingRes || !(ingRes.item && ingRes.item.id)) {
        throw new Error((ingRes && ingRes.error) || 'Не удалось создать ингредиент');
      }
      createdIngredientId = ingRes.item.id;

      // 1.2 Создать рецепт на основе ингредиента
      const recipePayload = { name: newName, ingredients: [{ ingredient_id: createdIngredientId, count: 1, ingredient_name: newName }] };
      const recRes = await _vendistaApiFetch('/recipes', 'post', token, recipePayload);
      if (!recRes || !(recRes.item && recRes.item.id)) {
        throw new Error((recRes && recRes.error) || 'Не удалось создать рецепт');
      }
      createdRecipeId = recRes.item.id;
      recipeId = createdRecipeId;
    }

    // 2. Обновить товар в Vendista: имя и (при необходимости) recipe_id
    const vendistaPayload = recipeId ? { name: newName, recipe_id: recipeId, subject_type: 1 } : { name: newName };
    const vendistaResult = await _vendistaApiFetch(`/products/${encodeURIComponent(productId)}`, 'put', token, vendistaPayload);

    const isVendistaSuccess = vendistaResult && (
      vendistaResult.success || vendistaResult.item || (vendistaResult.id === productId) || (vendistaResult.text && /ok/i.test(vendistaResult.text))
    );
    if (!isVendistaSuccess) {
      throw new Error((vendistaResult && vendistaResult.error) || 'Не удалось обновить товар в API Vendista');
    }

    // 3. Обновить локальную БД без зависимости от уникальных индексов (ручная логика)
    const ownerIdNum = Number.isFinite(Number(ownerId)) ? Number(ownerId) : null;
    let finalRow = null;
    if (ownerIdNum != null){
      // a) есть запись этого owner по vendista_item_id? → обновить имя
      const byVid = await client.query('SELECT id, name FROM products WHERE owner_id=$1 AND vendista_item_id=$2 LIMIT 1', [ownerIdNum, productId]);
      if (byVid.rows.length){
        finalRow = (await client.query('UPDATE products SET name=$1 WHERE id=$2 RETURNING *', [newName, byVid.rows[0].id])).rows[0];
      } else {
        // b) есть глобальная запись (owner_id IS NULL) с этим vendista id? → «захватить» её
        const free = await client.query('SELECT id, name FROM products WHERE owner_id IS NULL AND vendista_item_id=$1 LIMIT 1', [productId]);
        if (free.rows.length){
          finalRow = (await client.query('UPDATE products SET owner_id=$1, name=$2 WHERE id=$3 RETURNING *', [ownerIdNum, newName || free.rows[0].name, free.rows[0].id])).rows[0];
        } else {
          // c) есть запись этого owner по имени (без vendista id)? → привязать vendista id
          const byName = await client.query('SELECT id FROM products WHERE owner_id=$1 AND lower(name)=lower($2) LIMIT 1', [ownerIdNum, newName]);
          if (byName.rows.length){
            finalRow = (await client.query('UPDATE products SET vendista_item_id=$1 WHERE id=$2 RETURNING *', [productId, byName.rows[0].id])).rows[0];
          } else {
            // d) иначе — создать новую owner-строку
            finalRow = (await client.query('INSERT INTO products (owner_id, name, vendista_item_id) VALUES ($1,$2,$3) RETURNING *', [ownerIdNum, newName, productId])).rows[0];
          }
        }
      }
    } else {
      // Без owner → обновляем/создаём глобальную строку (owner_id IS NULL)
      const byVidGlobal = await client.query('SELECT id FROM products WHERE owner_id IS NULL AND vendista_item_id=$1 LIMIT 1', [productId]);
      if (byVidGlobal.rows.length){
        finalRow = (await client.query('UPDATE products SET name=$1 WHERE id=$2 RETURNING *', [newName, byVidGlobal.rows[0].id])).rows[0];
      } else {
        finalRow = (await client.query('INSERT INTO products (owner_id, name, vendista_item_id) VALUES (NULL,$1,$2) RETURNING *', [newName, productId])).rows[0];
      }
    }

    await client.query('COMMIT');
    return { success: true, item: finalRow || { name: newName, vendista_item_id: productId, recipe_id: recipeId || null } };

  } catch (e) {
    await client.query('ROLLBACK');
    // Если мы создали ингредиент/рецепт и дальше упали — попробуем убрать за собой
    try { if (createdRecipeId) await _vendistaApiFetch(`/recipes/${encodeURIComponent(createdRecipeId)}`, 'delete', token); } catch(_){ }
    try { if (createdIngredientId) await _vendistaApiFetch(`/ingredients/${encodeURIComponent(createdIngredientId)}`, 'delete', token); } catch(_){ }
    console.error('Error in updateFullProductStackName:', e);
    return { success: false, error: e.message || String(e) };
  } finally {
    client.release();
  }
}

async function getOrCreateProductMatrixByName(params){
  const { token, name, micromarket, products } = params || {};
  if (!token) return { success:false, error:'Токен обязателен' };
  const matrixName = String(name||'').trim();
  if (!matrixName) return { success:false, error:'name обязателен' };

  // 1) Search existing matrices by FilterText
  try{
    const search = await _vendistaApiFetch('/productmatrix', 'get', token, null, { FilterText: matrixName, ItemsOnPage: 100, PageNumber: 1 });
    const items = (search && (search.items || search.Items)) || [];
    const found = items.find(it => (it.name||'').trim().toLowerCase() === matrixName.toLowerCase());
    if (found) return { success:true, created:false, matrix: found };
  }catch(e){ /* ignore search errors, we'll try to create */ }

  // 2) Create new
  const body = {
    name: matrixName,
    micromarket: !!micromarket,
    products: Array.isArray(products) ? products.map(p => ({ product_id: Number(p.product_id)||0, item_id: Number(p.item_id)||0 })) : []
  };
  try{
    const created = await _vendistaApiFetch('/productmatrix', 'post', token, body);
    if (created && (created.success || created.item || created.id || created.ID || created.name)){
      return { success:true, created:true, matrix: created.item || created };
    }
    return { success:false, error:'Не удалось создать матрицу' };
  }catch(e){
    return { success:false, error: e.message || String(e) };
  }
}

async function getLocalProducts(req, res) {
    try {
        const { ownerId } = req.body; // Get ownerId from the request body
        if (!ownerId) {
            return res.status(400).json({ success: false, error: 'Owner ID is required' });
        }
        // Include legacy products with NULL owner_id as a fallback, but prefer owner-specific ones
        const { rows } = await db.query(
            'SELECT * FROM products WHERE owner_id = $1 OR owner_id IS NULL ORDER BY name ASC',
            [ownerId]
        );
        res.json({ success: true, items: rows });
    } catch (error) {
        console.error('Error fetching local products:', error);
        res.status(500).json({ success: false, error: 'Failed to fetch local products' });
    }
}

// Import a list of Vendista products into local DB for a specific owner (idempotent)
async function importProductsForOwner(params){
  const { ownerId, products } = params || {};
  const ownerIdNum = Number(ownerId);
  if (!Number.isFinite(ownerIdNum)) return { success:false, error:'ownerId is required' };
  if (!Array.isArray(products) || products.length===0) return { success:false, error:'products array required' };

  // Prepare list of vendista ids and names
  const items = products
    .map(p => ({ vid: Number(p?.product_id ?? p?.id), name: String(p?.product_name ?? p?.name ?? '').trim() }))
    .filter(p => Number.isFinite(p.vid) && p.name.length>0);
  if (!items.length) return { success:false, error:'no valid products' };

  const vids = Array.from(new Set(items.map(p=>p.vid)));
  const namesLower = Array.from(new Set(items.map(p=>p.name.toLowerCase())));

  const client = await db.getPool().connect();
  let created = 0, claimed = 0, skipped = 0, conflict = 0, updated = 0;
  const details = [];
  try{
    await client.query('BEGIN');

    // Fetch existing rows for these vendista ids
    const existingRes = await client.query(
      'SELECT id, owner_id, vendista_item_id, name FROM products WHERE vendista_item_id = ANY($1::int[])',
      [vids]
    );
    const byVid = new Map();
    for (const r of existingRes.rows){
      const arr = byVid.get(r.vendista_item_id) || [];
      arr.push(r);
      byVid.set(r.vendista_item_id, arr);
    }

    // Fetch existing rows for this owner by name (case-insensitive)
    const byName = new Map();
    if (namesLower.length){
      const ownerByNameRes = await client.query(
        'SELECT id, name, vendista_item_id FROM products WHERE owner_id = $1 AND lower(name) = ANY($2)',
        [ownerIdNum, namesLower]
      );
      for (const r of ownerByNameRes.rows){
        byName.set(r.name.toLowerCase(), r);
      }
    }

    for (const it of items){
      try{
        try{ await client.query('SAVEPOINT sp_it'); }catch(_){ }
        const list = byVid.get(it.vid) || [];
        const mine = list.find(r => r.owner_id === ownerIdNum);
        if (mine){
          // already have for this owner; optionally update name if mismatched
          if (it.name && mine.name !== it.name){
            await client.query('UPDATE products SET name=$1 WHERE id=$2', [it.name, mine.id]);
            updated++;
            details.push({ vid: it.vid, action: 'updated', from: mine.name, to: it.name });
          } else { skipped++; }
          if (!it.name || mine.name === it.name) details.push({ vid: it.vid, action: 'skipped', reason: 'already exists for owner with same name' });
          continue;
        }
        const free = list.find(r => r.owner_id == null);
        if (free){
          // claim global row for this owner (no duplicate vendista_item_id insert required)
          await client.query('UPDATE products SET owner_id=$1, name=$2 WHERE id=$3', [ownerIdNum, it.name || free.name, free.id]);
          claimed++;
          details.push({ vid: it.vid, action: 'claimed', id: free.id });
          continue;
        }
        if (list.length === 0){
          // нет записей с таким vendista id вообще — возможно, у этого owner уже есть строка с таким именем → обновим её
          const byNameRow = byName.get(it.name.toLowerCase());
          if (byNameRow){
            await client.query('UPDATE products SET vendista_item_id=$1 WHERE id=$2', [it.vid, byNameRow.id]);
            updated++;
            details.push({ vid: it.vid, action: 'linked_by_name', id: byNameRow.id });
            continue;
          }
          // иначе простая вставка новой owner-строки
          await client.query('INSERT INTO products (owner_id, name, vendista_item_id) VALUES ($1,$2,$3)', [ownerIdNum, it.name, it.vid]);
          created++;
          details.push({ vid: it.vid, action: 'created' });
          continue;
        }
        // есть строки с этим vendista id, но все принадлежат другим owner'ам → пробуем завести свою owner-строку
        await client.query('INSERT INTO products (owner_id, name, vendista_item_id) VALUES ($1,$2,$3)', [ownerIdNum, it.name, it.vid]);
        created++;
        details.push({ vid: it.vid, action: 'created' });
      }catch(e){
        // Любая ошибка в блоке — откатываемся к savepoint, чтобы транзакция не стала abort
        let msg = String(e && e.message || e || '');
        try{ await client.query('ROLLBACK TO SAVEPOINT sp_it'); }catch(_rb){}

        // Если поймали unique по (owner_id, name) — обновляем существующую owner-строку по имени (привязка vid)
        if (/unique/i.test(msg) && /owner.*name/i.test(msg)){
          try{
            const byNameRow = byName.get(it.name.toLowerCase());
            if (byNameRow){
              await client.query('UPDATE products SET vendista_item_id=$1 WHERE id=$2', [it.vid, byNameRow.id]);
              updated++;
              details.push({ vid: it.vid, action: 'linked_by_name', id: byNameRow.id });
              continue;
            }
          }catch(e2){
            msg = String(e2 && e2.message || e2 || msg);
          }
        }
        conflict++;
        details.push({ vid: it.vid, action: 'conflict', reason: msg });
      }
    }

    await client.query('COMMIT');
    return { success:true, created, claimed, updated, skipped, conflict, details };
  }catch(e){
    await client.query('ROLLBACK');
    return { success:false, error: e.message || String(e) };
  }finally{ client.release(); }
}

module.exports = { getProducts, getIngredients, getRecipeById, productMatrix, createFullProductStack_NEW, updateProductMatrix, deleteProductMatrix, deleteProductCascade, updateFullProductStackName, getOrCreateProductMatrixByName, getLocalProducts, importProductsForOwner };

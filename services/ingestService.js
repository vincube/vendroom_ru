const crypto = require('crypto');
const db = require('./db');
const { _vendistaApiFetch } = require('./vendista');

const { updateInventoryOnSale } = require('./inventoryService');

function normalizeTimestamp(raw) {
  if (!raw) return null;
  const str = String(raw).trim();
  return str.replace('T', ' ').replace(/([+-]\d{2}:?\d{2}|Z)$/i, '');
}

/**
 * Сохраняет массив данных о продажах в БД, избегая дубликатов.
 * @param {Array<object>} salesItems - Массив объектов продаж, полученных от API.
 */
async function saveSales(salesItems, ownerId) {
  if (!salesItems || !Array.isArray(salesItems) || salesItems.length === 0) {
    console.log('saveSales: No items to save.');
    return { success: true, processed: 0, inserted: 0, duplicates: 0 };
  }

  console.log(`saveSales: Received ${salesItems.length} items to process for owner ${ownerId}.`);

  let insertedCount = 0;
  let duplicateCount = 0;

  for (const sale of salesItems) {
    const apiOwner = (sale && (sale.owner_id ?? sale.ownerId ?? sale.main_owner_id));
    if (apiOwner != null && parseInt(apiOwner,10) !== parseInt(ownerId,10)) {
      continue;
    }
    const salePayload = JSON.stringify(sale);
    const dedup_hash = crypto.createHash('md5').update(salePayload).digest('hex');

    const client = await db.getPool().connect();
    try {
      await client.query('BEGIN');

      const rawInsertQuery = `
        INSERT INTO sales_raw (payload, dedup_hash, owner_id)
        VALUES ($1, $2, $3)
        ON CONFLICT (dedup_hash) DO NOTHING;
      `;
      const rawInsertResult = await client.query(rawInsertQuery, [salePayload, dedup_hash, ownerId]);

      if (rawInsertResult.rowCount === 0) {
        duplicateCount++;
        continue;
      }

      const normalizedTime = normalizeTimestamp(sale.time);
      const parsedInsertQuery = `
        INSERT INTO sales (raw_hash, sale_time, machine_id, terminal_id, division_id, item_id, item_name, item_price_cents, sell_type, is_return, machine_name, machine_address, owner_id)
        VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13);
      `;
      await client.query(parsedInsertQuery, [
        dedup_hash,
        normalizedTime,
        sale.machine_id,
        sale.terminal_id,
        sale.division_id,
        sale.item_id,
        sale.item_name,
        sale.item_price, // ЦЕНА
        sale.sell_type,
        sale.is_return || false,
        sale.machine_name,
        sale.machine_address,
        ownerId
      ]);

      await client.query('COMMIT');
      insertedCount++;

      // --- Update inventory on successful sale ---
      const validSaleTypes = [1, 2, 4]; // 1: cash, 2: cashless, 4: bonuses
      if (!sale.is_return && sale.item_name && validSaleTypes.includes(sale.sell_type)) {
        try {
          await updateInventoryOnSale({
            ownerId: ownerId,
            machineId: sale.machine_id,
            productId: sale.item_id,
            productName: sale.item_name,
            sellType: sale.sell_type, // Pass sell_type for detailed reason
            relatedSaleHash: dedup_hash,
            terminal_id: sale.terminal_id, // Pass terminal_id
            saleTime: normalizedTime
          });
        } catch (invError) {
          console.error(`Failed to update inventory for sale hash ${dedup_hash}:`, invError);
        }
      } else {
          // Log why the inventory update was skipped
          try {
              let reason = 'Продажа пропущена.';
              if (sale.is_return) {
                  reason = `Продажа пропущена: это возврат.`;
              } else if (!sale.item_name) {
                  reason = `Продажа пропущена: отсутствует название товара.`;
              } else {
                  reason = `Продажа пропущена: тип ${sale.sell_type} не влияет на остатки.`;
              }

              const logSkipSql = `INSERT INTO inventory_log (owner_id, machine_id, product_id, change_type, quantity_change, reason) VALUES ($1, $2, $3, 'INFO', 0, $4);`;
              
              const normalizedName = (sale.item_name || 'Unknown Product').trim() || 'Unknown Product';
              const normalizedVendistaId = Number.isFinite(Number(sale.item_id)) ? Number(sale.item_id) : null;
              let productResult;
              if (Number.isFinite(normalizedVendistaId)) {
                  const upsertById = `
                      INSERT INTO products (owner_id, name, vendista_item_id)
                      VALUES ($1, $2, $3)
                      ON CONFLICT (owner_id, vendista_item_id) DO UPDATE
                      SET name = EXCLUDED.name
                      RETURNING id;
                  `;
                  productResult = await client.query(upsertById, [ownerId, normalizedName, normalizedVendistaId]);
              } else {
                  const nameLookup = await client.query(
                      'SELECT id FROM products WHERE owner_id = $1 AND vendista_item_id IS NULL AND name = $2 LIMIT 1',
                      [ownerId, normalizedName]
                  );
                  if (nameLookup.rowCount > 0) {
                      productResult = nameLookup;
                  } else {
                      const insertByName = `
                          INSERT INTO products (owner_id, name, vendista_item_id)
                          VALUES ($1, $2, NULL)
                          RETURNING id;
                      `;
                      productResult = await client.query(insertByName, [ownerId, normalizedName]);
                  }
              }
              const localProductId = productResult.rows[0].id;
              await client.query(logSkipSql, [ownerId, sale.machine_id, localProductId, reason]);
          } catch (logError) {
              console.error(`Failed to log skipped sale info for hash ${dedup_hash}:`, logError);
          }
      }
    } catch (error) {
      await client.query('ROLLBACK');
      console.error('Error processing sale item, rolled back transaction:', error);
    } finally {
      client.release();
    }
  }

  console.log(`saveSales: Ingestion complete. Inserted: ${insertedCount}, Duplicates: ${duplicateCount}`);
  return {
    success: true,
    processed: salesItems.length,
    inserted: insertedCount,
    duplicates: duplicateCount
  };
}

/**
 * Получает данные о продажах из API Vendista и сохраняет их в базу данных.
 * @param {string} token - Токен авторизации для API.
 * @param {object} params - Параметры для запроса к API (например, даты, фильтры).
 */
async function fetchAndSaveSales(token, params, ownerId) {
  console.log('Starting sales ingestion with params:', params);
  try {
    const salesData = await _vendistaApiFetch('/sales', 'get', token, null, params);

    if (!salesData || !Array.isArray(salesData.items)) {
      console.log('No sales data or empty items received from API.');
      return { success: true, processed: 0, inserted: 0, duplicates: 0 };
    }

    return saveSales(salesData.items, ownerId);

  } catch (error) {
    console.error('Failed to ingest sales data:', error);
    return { success: false, error: error.message };
  }
}

module.exports = { saveSales, fetchAndSaveSales };

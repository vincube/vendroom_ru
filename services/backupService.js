
const db = require('./db');
const { Pool } = require('pg');

// IMPORTANT: Define the order of tables for deletion (children first) and insertion (parents first).
const TABLE_DELETION_ORDER = [
    'inventory_log',
    'inventory',
    'sales',
    'sales_raw',
    'incassations',
    'stock_log',
    'expenses',
    'machine_status',
    'machine_state_log',
    'products',
    'machines'
];

const TABLE_INSERTION_ORDER = [
    'products',
    'machines',
    'sales_raw',
    'sales',
    'inventory',
    'inventory_log',
    'incassations',
    'stock_log',
    'expenses',
    'machine_status',
    'machine_state_log'
];

/**
 * Exports all data for a given owner.
 * @param {number} ownerId The ID of the owner.
 * @returns {Promise<Object>} An object containing all data, keyed by table name.
 */
async function exportData({ ownerId }) {
    if (!ownerId) {
        throw new Error('ownerId is required for export.');
    }

    const output = {};
    const client = await db.getPool().connect();

    try {
        for (const table of TABLE_INSERTION_ORDER) {
            console.log(`Exporting table: ${table} for owner ${ownerId}`);
            const { rows } = await client.query(`SELECT * FROM ${table} WHERE owner_id = $1`, [ownerId]);
            output[table] = rows;
        }
    } finally {
        client.release();
    }

    return output;
}

/**
 * Deletes all data for an owner and imports new data from a JSON object.
 * This is a single, atomic transaction.
 * @param {number} ownerId The ID of the owner.
 * @param {Object} data The data object, matching the export format.
 */
async function importData({ ownerId, data }) {
    if (!ownerId || !data) {
        throw new Error('ownerId and data are required for import.');
    }

    const client = await db.getPool().connect();
    await client.query('BEGIN');

    try {
        // Step 1: Delete existing data for the owner in the correct order.
        for (const table of TABLE_DELETION_ORDER) {
            console.log(`Deleting data from table: ${table} for owner ${ownerId}`);
            await client.query(`DELETE FROM ${table} WHERE owner_id = $1`, [ownerId]);
        }

        // Step 2: Insert new data in the correct order.
        for (const table of TABLE_INSERTION_ORDER) {
            const rows = data[table];
            if (rows && rows.length > 0) {
                console.log(`Importing ${rows.length} rows into table: ${table}`);
                const columns = Object.keys(rows[0]);
                const colIdx = columns.map((_, i) => `$${i + 1}`).join(', ');
                const query = `INSERT INTO ${table} (${columns.join(', ')}) VALUES (${colIdx})`;
                
                // Using a loop for each row to avoid complex dynamic query generation for multi-row insert without pg-format
                // This is less performant but safer against SQL injection.
                for (const row of rows) {
                    const values = columns.map(col => row[col]);
                    await client.query(query, values);
                }
            }
        }

        await client.query('COMMIT');
        return { success: true, message: 'Import completed successfully.' };
    } catch (e) {
        await client.query('ROLLBACK');
        console.error('Import failed, transaction rolled back.', e);
        throw new Error(`Import failed: ${e.message}`);
    } finally {
        client.release();
    }
}

/**
 * Resets all data for a given owner.
 * @param {number} ownerId The ID of the owner.
 */
async function resetData({ ownerId }) {
    if (!ownerId) {
        throw new Error('ownerId is required for reset.');
    }

    const client = await db.getPool().connect();
    await client.query('BEGIN');

    try {
        for (const table of TABLE_DELETION_ORDER) {
            console.log(`Resetting table: ${table} for owner ${ownerId}`);
            await client.query(`DELETE FROM ${table} WHERE owner_id = $1`, [ownerId]);
        }
        await client.query('COMMIT');
        return { success: true, message: 'All data for the owner has been reset.' };
    } catch (e) {
        await client.query('ROLLBACK');
        console.error('Reset failed, transaction rolled back.', e);
        throw new Error(`Reset failed: ${e.message}`);
    } finally {
        client.release();
    }
}


module.exports = {
    exportData,
    importData,
    resetData,
};

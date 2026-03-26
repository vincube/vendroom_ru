/* eslint-disable camelcase */

exports.shorthands = undefined;

exports.up = pgm => {
    pgm.sql(`
        -- 1. Master product catalog
        CREATE TABLE products (
            id SERIAL PRIMARY KEY,
            name TEXT NOT NULL UNIQUE,
            vendista_item_id INTEGER UNIQUE,
            created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
        );

        -- 2. Current inventory snapshot
        CREATE TABLE inventory (
            machine_id INTEGER NOT NULL,
            product_id INTEGER NOT NULL REFERENCES products(id) ON DELETE CASCADE,
            quantity INTEGER NOT NULL DEFAULT 0,
            updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
            PRIMARY KEY (machine_id, product_id)
        );
        CREATE INDEX idx_inventory_product_id ON inventory (product_id);

        -- 3. Immutable inventory movement log
        CREATE TABLE inventory_log (
            id BIGSERIAL PRIMARY KEY,
            timestamp TIMESTAMPTZ NOT NULL DEFAULT NOW(),
            user_id INTEGER, -- Can be null for system actions like sales
            owner_id INTEGER NOT NULL,
            machine_id INTEGER NOT NULL,
            product_id INTEGER NOT NULL REFERENCES products(id) ON DELETE RESTRICT,
            change_type TEXT NOT NULL, -- e.g., 'SALE', 'REPLENISHMENT', 'ADJUSTMENT', 'SWAP_OUT', 'SWAP_IN'
            quantity_change INTEGER NOT NULL, -- Delta, e.g., -1, +100, -7
            reason TEXT,
            related_sale_id BIGINT REFERENCES sales(id) ON DELETE SET NULL
        );
        CREATE INDEX idx_inventory_log_machine_product ON inventory_log (machine_id, product_id, timestamp DESC);
        CREATE INDEX idx_inventory_log_owner_id ON inventory_log (owner_id, timestamp DESC);
    `);
};

exports.down = pgm => {
    pgm.sql(`
        DROP TABLE IF EXISTS inventory_log;
        DROP TABLE IF EXISTS inventory;
        DROP TABLE IF EXISTS products;
    `);
};
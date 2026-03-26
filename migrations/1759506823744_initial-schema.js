/* eslint-disable camelcase */

exports.shorthands = undefined;

exports.up = pgm => {
    pgm.sql(`
        CREATE TABLE IF NOT EXISTS sales_raw (
            id BIGSERIAL PRIMARY KEY,
            fetched_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
            source VARCHAR(32) NOT NULL DEFAULT 'vendista',
            payload JSONB NOT NULL,
            dedup_hash CHAR(32) NOT NULL UNIQUE
        );
        CREATE TABLE IF NOT EXISTS sales (
            id BIGSERIAL PRIMARY KEY,
            raw_hash CHAR(32) NOT NULL UNIQUE,
            sale_time TIMESTAMPTZ NOT NULL,
            machine_id INT,
            terminal_id TEXT,
            division_id INT,
            item_id INT,
            item_name TEXT,
            item_price_cents INT NOT NULL,
            sell_type INT NOT NULL,
            is_return BOOLEAN NOT NULL,
            machine_name TEXT,
            machine_address TEXT
        );
        CREATE INDEX IF NOT EXISTS idx_sales_time ON sales (sale_time);
        CREATE INDEX IF NOT EXISTS idx_sales_machine_time ON sales (machine_id, sale_time);
        CREATE INDEX IF NOT EXISTS idx_sales_sell_type_time ON sales (sell_type, sale_time);
    `);
};

exports.down = pgm => {
    pgm.sql(`
        DROP INDEX IF EXISTS idx_sales_sell_type_time;
        DROP INDEX IF EXISTS idx_sales_machine_time;
        DROP INDEX IF EXISTS idx_sales_time;
        DROP TABLE IF EXISTS sales;
        DROP TABLE IF EXISTS sales_raw;
    `);
};
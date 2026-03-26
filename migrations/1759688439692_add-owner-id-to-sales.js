/* eslint-disable camelcase */

exports.shorthands = undefined;

exports.up = pgm => {
    pgm.sql(`
        ALTER TABLE sales_raw
        ADD COLUMN owner_id INTEGER;

        ALTER TABLE sales
        ADD COLUMN owner_id INTEGER;

        CREATE INDEX idx_sales_owner_id ON sales (owner_id);
    `);
};

exports.down = pgm => {
    pgm.sql(`
        DROP INDEX IF EXISTS idx_sales_owner_id;

        ALTER TABLE sales
        DROP COLUMN owner_id;

        ALTER TABLE sales_raw
        DROP COLUMN owner_id;
    `);
};
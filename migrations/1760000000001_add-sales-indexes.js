/* eslint-disable camelcase */

exports.shorthands = undefined;

exports.up = pgm => {
  pgm.sql(`
    CREATE INDEX IF NOT EXISTS idx_sales_owner_time ON sales (owner_id, sale_time);
    CREATE INDEX IF NOT EXISTS idx_sales_owner_machine_time ON sales (owner_id, machine_id, sale_time);
    CREATE INDEX IF NOT EXISTS idx_sales_owner_sell_type_time ON sales (owner_id, sell_type, sale_time);
  `);
};

exports.down = pgm => {
  pgm.sql(`
    DROP INDEX IF EXISTS idx_sales_owner_sell_type_time;
    DROP INDEX IF EXISTS idx_sales_owner_machine_time;
    DROP INDEX IF EXISTS idx_sales_owner_time;
  `);
};


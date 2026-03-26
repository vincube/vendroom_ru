/* eslint-disable camelcase */

exports.shorthands = undefined;

exports.up = pgm => {
  pgm.sql(`
    ALTER TABLE sales
      ALTER COLUMN sale_time TYPE TIMESTAMP WITHOUT TIME ZONE
      USING sale_time::timestamp;

    ALTER TABLE inventory_log
      ALTER COLUMN timestamp TYPE TIMESTAMP WITHOUT TIME ZONE
      USING timestamp::timestamp;

    ALTER TABLE inventory_log
      ALTER COLUMN timestamp SET DEFAULT NOW()::timestamp;
  `);
};

exports.down = pgm => {
  pgm.sql(`
    ALTER TABLE inventory_log
      ALTER COLUMN timestamp SET DEFAULT NOW();

    ALTER TABLE inventory_log
      ALTER COLUMN timestamp TYPE TIMESTAMP WITH TIME ZONE
      USING timestamp AT TIME ZONE 'UTC';

    ALTER TABLE sales
      ALTER COLUMN sale_time TYPE TIMESTAMP WITH TIME ZONE
      USING sale_time AT TIME ZONE 'UTC';
  `);
};

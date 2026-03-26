/* eslint-disable camelcase */

exports.shorthands = undefined;

/**
 * @param {import("node-pg-migrate/dist/types").MigrationBuilder} pgm
 */
exports.up = pgm => {
    pgm.sql(`
        ALTER TABLE sales
        ALTER COLUMN sale_time TYPE TIMESTAMP WITHOUT TIME ZONE;
    `);
};

/**
 * @param {import("node-pg-migrate/dist/types").MigrationBuilder} pgm
 */
exports.down = pgm => {
    pgm.sql(`
        ALTER TABLE sales
        ALTER COLUMN sale_time TYPE TIMESTAMP WITH TIME ZONE;
    `);
};
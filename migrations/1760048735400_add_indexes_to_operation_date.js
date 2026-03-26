/* eslint-disable camelcase */

exports.shorthands = undefined;

/**
 * @param {import("node-pg-migrate/dist/types").MigrationBuilder} pgm
 */
exports.up = pgm => {
    // Index for stock_log table
    pgm.createIndex('stock_log', 'operation_date');

    // Index for expenses table
    pgm.createIndex('expenses', 'operation_date');
};

/**
 * @param {import("node-pg-migrate/dist/types").MigrationBuilder} pgm
 */
exports.down = pgm => {
    pgm.dropIndex('stock_log', 'operation_date');
    pgm.dropIndex('expenses', 'operation_date');
};

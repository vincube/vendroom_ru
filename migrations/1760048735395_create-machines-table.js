/* eslint-disable camelcase */

exports.shorthands = undefined;

exports.up = pgm => {
    pgm.createTable('machines', {
        id: { type: 'integer', primaryKey: true, notNull: true }, // Vendista machine ID
        owner_id: { type: 'integer', notNull: true },
        name: { type: 'text', notNull: true },
        address: { type: 'text' },
        terminal_id: { type: 'text' },
        product_matrix_id: { type: 'integer' },
        created_at: { type: 'timestamptz', notNull: true, default: pgm.func('current_timestamp') },
        updated_at: { type: 'timestamptz', notNull: true, default: pgm.func('current_timestamp') }
    });

    pgm.createIndex('machines', 'owner_id');
    pgm.createIndex('machines', 'name');
    pgm.createIndex('machines', 'address');
    pgm.createIndex('machines', 'terminal_id');
    pgm.createIndex('machines', 'product_matrix_id');
};

exports.down = pgm => {
    pgm.dropTable('machines');
};
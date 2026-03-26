/* eslint-disable camelcase */

exports.shorthands = undefined;

exports.up = pgm => {
    pgm.createTable('stock_log', {
        id: 'id',
        owner_id: { type: 'integer', notNull: true },
        product_id: { 
            type: 'integer', 
            notNull: true,
            references: 'products(id)',
            onDelete: 'cascade'
        },
        movement_type: { type: 'varchar(50)', notNull: true }, // e.g., STOCK_IN, LOAD_TO_MACHINE, RETURN_FROM_MACHINE, MANUAL_ADJUSTMENT
        quantity_change: { type: 'integer', notNull: true },
        cost_price_per_item: { type: 'integer', notNull: true, default: 0 }, // In kopecks
        movement_time: {
            type: 'timestamptz',
            notNull: true,
            default: pgm.func('current_timestamp')
        },
        user_id: { type: 'integer' },
        comment: { type: 'text' },
        related_machine_id: { type: 'integer' }
    });
    pgm.createIndex('stock_log', 'owner_id');
    pgm.createIndex('stock_log', 'product_id');
    pgm.createIndex('stock_log', 'movement_type');
    pgm.createIndex('stock_log', 'related_machine_id');
};

exports.down = pgm => {
    pgm.dropTable('stock_log');
};
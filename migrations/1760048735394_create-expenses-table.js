/* eslint-disable camelcase */

exports.shorthands = undefined;

exports.up = pgm => {
    pgm.createTable('expenses', {
        id: 'id',
        owner_id: { type: 'integer', notNull: true },
        expense_time: {
            type: 'timestamptz',
            notNull: true,
            default: pgm.func('current_timestamp')
        },
        amount: { type: 'integer', notNull: true }, // In kopecks
        description: { type: 'text', notNull: true },
        category: { type: 'varchar(100)' },
        user_id: { type: 'integer' }
    });
    pgm.createIndex('expenses', 'owner_id');
    pgm.createIndex('expenses', 'category');
};

exports.down = pgm => {
    pgm.dropTable('expenses');
};
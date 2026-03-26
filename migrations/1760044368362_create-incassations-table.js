/* eslint-disable camelcase */

exports.shorthands = undefined;

exports.up = pgm => {
    pgm.createTable('incassations', {
        id: 'id',
        machine_id: { type: 'integer', notNull: true },
        terminal_id: { type: 'integer' },
        owner_id: { type: 'integer', notNull: true },
        user_id: { type: 'integer' },
        incassation_time: {
            type: 'timestamptz',
            notNull: true,
            default: pgm.func('current_timestamp')
        }
    });
    pgm.createIndex('incassations', 'machine_id');
    pgm.createIndex('incassations', 'owner_id');
};

exports.down = pgm => {
    pgm.dropTable('incassations');
};
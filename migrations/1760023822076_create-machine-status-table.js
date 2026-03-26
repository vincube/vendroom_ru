/* eslint-disable camelcase */

exports.shorthands = undefined;

exports.up = pgm => {
    pgm.createTable('machine_status', {
        machine_id: { type: 'integer', primaryKey: true, notNull: true },
        owner_id: { type: 'integer', notNull: true },
        allowed_errors: { type: 'integer' },
        uart_speed: { type: 'integer' },
        last_packet_time: { type: 'timestamptz' },
        last_updated: { 
            type: 'timestamptz', 
            notNull: true, 
            default: pgm.func('current_timestamp') 
        }
    });
    pgm.createIndex('machine_status', 'owner_id');
};

exports.down = pgm => {
    pgm.dropTable('machine_status');
};
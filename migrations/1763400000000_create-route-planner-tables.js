/* eslint-disable camelcase */

exports.shorthands = undefined;

exports.up = pgm => {
    pgm.createTable('route_machine_points', {
        id: 'id',
        owner_id: { type: 'integer', notNull: true },
        machine_id: { type: 'integer', notNull: true },
        terminal_id: { type: 'integer' },
        machine_name: { type: 'text' },
        source_address: { type: 'text' },
        route_address: { type: 'text' },
        latitude: { type: 'double precision' },
        longitude: { type: 'double precision' },
        geocode_status: { type: 'text', notNull: true, default: 'pending' },
        geocode_message: { type: 'text' },
        geocoded_address: { type: 'text' },
        last_geocoded_at: { type: 'timestamptz' },
        is_active: { type: 'boolean', notNull: true, default: true },
        created_at: { type: 'timestamptz', notNull: true, default: pgm.func('current_timestamp') },
        updated_at: { type: 'timestamptz', notNull: true, default: pgm.func('current_timestamp') }
    });
    pgm.addConstraint('route_machine_points', 'route_machine_points_owner_machine_unique', {
        unique: ['owner_id', 'machine_id']
    });
    pgm.createIndex('route_machine_points', ['owner_id', 'is_active']);
    pgm.createIndex('route_machine_points', ['owner_id', 'terminal_id']);
    pgm.createIndex('route_machine_points', ['owner_id', 'geocode_status']);

    pgm.createTable('route_plans', {
        id: 'id',
        owner_id: { type: 'integer', notNull: true },
        title: { type: 'text', notNull: true },
        route_date: { type: 'date' },
        start_address: { type: 'text' },
        start_latitude: { type: 'double precision' },
        start_longitude: { type: 'double precision' },
        notes: { type: 'text' },
        route_mode: { type: 'text', notNull: true, default: 'auto' },
        created_by_user_id: { type: 'integer' },
        created_by_member_id: { type: 'integer' },
        created_at: { type: 'timestamptz', notNull: true, default: pgm.func('current_timestamp') },
        updated_at: { type: 'timestamptz', notNull: true, default: pgm.func('current_timestamp') }
    });
    pgm.createIndex('route_plans', ['owner_id', 'created_at']);
    pgm.createIndex('route_plans', ['owner_id', 'route_date']);

    pgm.createTable('route_plan_points', {
        id: 'id',
        plan_id: {
            type: 'integer',
            notNull: true,
            references: '"route_plans"',
            onDelete: 'CASCADE'
        },
        sort_order: { type: 'integer', notNull: true, default: 0 },
        machine_id: { type: 'integer', notNull: true },
        terminal_id: { type: 'integer' },
        machine_name: { type: 'text' },
        route_address: { type: 'text' },
        latitude: { type: 'double precision' },
        longitude: { type: 'double precision' },
        notes: { type: 'text' },
        created_at: { type: 'timestamptz', notNull: true, default: pgm.func('current_timestamp') }
    });
    pgm.createIndex('route_plan_points', ['plan_id', 'sort_order']);
};

exports.down = pgm => {
    pgm.dropTable('route_plan_points');
    pgm.dropTable('route_plans');
    pgm.dropTable('route_machine_points');
};

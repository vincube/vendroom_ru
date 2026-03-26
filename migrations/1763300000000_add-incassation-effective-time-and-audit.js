/* eslint-disable camelcase */

exports.shorthands = undefined;

exports.up = async pgm => {
    pgm.addColumns('incassations', {
        effective_time: { type: 'timestamptz' },
        is_time_corrected: { type: 'boolean', notNull: true, default: false },
        correction_reason: { type: 'text' },
        corrected_by_user_id: { type: 'integer' },
        corrected_by_member_id: { type: 'integer' },
        corrected_at: { type: 'timestamptz' }
    });

    pgm.sql(`
        UPDATE incassations
           SET effective_time = incassation_time
         WHERE effective_time IS NULL
    `);

    pgm.createIndex('incassations', 'effective_time');
    pgm.createIndex('incassations', ['owner_id', 'machine_id', 'effective_time']);
};

exports.down = pgm => {
    pgm.dropIndex('incassations', ['owner_id', 'machine_id', 'effective_time'], { ifExists: true });
    pgm.dropIndex('incassations', 'effective_time', { ifExists: true });
    pgm.dropColumns('incassations', [
        'effective_time',
        'is_time_corrected',
        'correction_reason',
        'corrected_by_user_id',
        'corrected_by_member_id',
        'corrected_at'
    ]);
};

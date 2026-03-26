/* eslint-disable camelcase */

exports.shorthands = undefined;

exports.up = pgm => {
    pgm.addColumns('inventory', {
        price: { type: 'integer', default: 0, notNull: true },
        error_code: { type: 'integer', default: 0, notNull: true }
    });
};

exports.down = pgm => {
    pgm.dropColumns('inventory', ['price', 'error_code']);
};
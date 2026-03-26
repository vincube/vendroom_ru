/* eslint-disable camelcase */

exports.up = async (pgm) => {
    // Add operation_date to stock_log table
    pgm.addColumn('stock_log', {
        operation_date: {
            type: 'timestamp',
            notNull: true,
            default: pgm.func('current_timestamp'),
        },
    });

    // Add operation_date to expenses table
    pgm.addColumn('expenses', {
        operation_date: {
            type: 'timestamp',
            notNull: true,
            default: pgm.func('current_timestamp'),
        },
    });
};

exports.down = async (pgm) => {
    pgm.dropColumn('stock_log', 'operation_date');
    pgm.dropColumn('expenses', 'operation_date');
};
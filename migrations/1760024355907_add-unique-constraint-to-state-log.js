/* eslint-disable camelcase */

exports.shorthands = undefined;

exports.up = pgm => {
    // Add a unique constraint to the combination of terminal_id and packet_time
    // This is necessary for the ON CONFLICT clause to work correctly when inserting logs
    pgm.addConstraint('machine_state_log', 'machine_state_log_terminal_packet_time_key', {
        unique: ['terminal_id', 'packet_time']
    });
};

exports.down = pgm => {
    pgm.dropConstraint('machine_state_log', 'machine_state_log_terminal_packet_time_key');
};
/* eslint-disable camelcase */

exports.shorthands = undefined;

exports.up = pgm => {
  pgm.sql('TRUNCATE machine_state_log;'); // Clear existing data to allow adding a NOT NULL column
  pgm.addColumn('machine_state_log', {
    owner_id: {
      type: 'integer',
      notNull: true,
      comment: 'ID владельца (для многопользовательской системы)'
    }
  });
  pgm.createIndex('machine_state_log', 'owner_id');
};

exports.down = pgm => {
  pgm.dropColumn('machine_state_log', 'owner_id');
};

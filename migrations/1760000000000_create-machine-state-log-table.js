/* eslint-disable camelcase */

exports.shorthands = undefined;

exports.up = pgm => {
  pgm.createTable('machine_state_log', {
    id: 'id',
    terminal_id: {
      type: 'integer',
      notNull: true,
      comment: 'ID терминала в системе Vendista'
    },
    packet_time: {
      type: 'timestamp with time zone',
      notNull: true,
      comment: 'Время получения пакета от автомата'
    },
    description: {
      type: 'text',
      notNull: true,
      comment: 'Полная строка данных, начинающаяся с CustomPacketToExternalServer:'
    },
    created_at: {
      type: 'timestamp with time zone',
      notNull: true,
      default: pgm.func('now()')
    }
  });

  pgm.createIndex('machine_state_log', 'terminal_id');
  pgm.createIndex('machine_state_log', 'packet_time');
};

exports.down = pgm => {
  pgm.dropTable('machine_state_log');
};

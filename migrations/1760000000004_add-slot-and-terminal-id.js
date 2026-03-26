/* eslint-disable camelcase */

exports.shorthands = undefined;

exports.up = pgm => {
  // Add columns to inventory table
  pgm.addColumn('inventory', {
    slot: { type: 'integer', comment: 'Номер слота (ячейки) в автомате' },
    terminal_id: { type: 'integer', comment: 'ID терминала для быстрой связи' }
  });

  // Add columns to inventory_log table
  pgm.addColumn('inventory_log', {
    slot: { type: 'integer', comment: 'Номер слота, в котором произошло изменение' },
    terminal_id: { type: 'integer', comment: 'ID терминала, в котором произошло изменение' }
  });

  // Add indexes for performance
  pgm.createIndex('inventory', 'slot');
  pgm.createIndex('inventory', 'terminal_id');
  pgm.createIndex('inventory_log', 'slot');
  pgm.createIndex('inventory_log', 'terminal_id');
};

exports.down = pgm => {
  pgm.dropColumn('inventory', 'slot');
  pgm.dropColumn('inventory', 'terminal_id');
  pgm.dropColumn('inventory_log', 'slot');
  pgm.dropColumn('inventory_log', 'terminal_id');
};

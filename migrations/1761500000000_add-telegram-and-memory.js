/* eslint-disable camelcase */

exports.shorthands = undefined;

exports.up = pgm => {
  pgm.addColumn('app_users', {
    telegram_id: {
      type: 'bigint',
      notNull: false
    },
    telegram_linked_at: {
      type: 'timestamptz',
      notNull: false
    }
  });
  pgm.sql(`
    CREATE UNIQUE INDEX IF NOT EXISTS ux_app_users_telegram_id
      ON app_users(telegram_id)
      WHERE telegram_id IS NOT NULL;
  `);

  pgm.createTable('telegram_link_requests', {
    id: 'id',
    app_user_id: { type: 'bigint', notNull: true, references: 'app_users(id)', onDelete: 'cascade' },
    owner_id: { type: 'integer' },
    link_code: { type: 'text', notNull: true },
    expires_at: { type: 'timestamptz', notNull: true },
    confirmed_at: { type: 'timestamptz' },
    telegram_id: { type: 'bigint' },
    telegram_username: { type: 'text' },
    telegram_first_name: { type: 'text' },
    created_at: { type: 'timestamptz', notNull: true, default: pgm.func('NOW()') }
  });
  pgm.createIndex('telegram_link_requests', 'link_code');
  pgm.createIndex('telegram_link_requests', 'app_user_id');

  pgm.createTable('agent_conversation_messages', {
    id: 'id',
    app_user_id: { type: 'bigint', references: 'app_users(id)', onDelete: 'cascade' },
    owner_id: { type: 'integer' },
    channel: { type: 'text', notNull: true, default: "'web'" },
    external_id: { type: 'text' },
    role: { type: 'text', notNull: true },
    content: { type: 'text', notNull: true },
    metadata: { type: 'jsonb', notNull: true, default: pgm.func("'{}'::jsonb") },
    created_at: { type: 'timestamptz', notNull: true, default: pgm.func('NOW()') }
  });
  pgm.createIndex('agent_conversation_messages', 'app_user_id');
  pgm.createIndex('agent_conversation_messages', 'owner_id');
  pgm.createIndex('agent_conversation_messages', 'created_at');

  pgm.createTable('agent_memory_summaries', {
    id: 'id',
    app_user_id: { type: 'bigint', references: 'app_users(id)', onDelete: 'cascade' },
    owner_id: { type: 'integer' },
    summary: { type: 'text', notNull: true },
    highlights: { type: 'jsonb', notNull: true, default: pgm.func("'{}'::jsonb") },
    last_window_start: { type: 'timestamptz' },
    updated_at: { type: 'timestamptz', notNull: true, default: pgm.func('NOW()') }
  });
  pgm.createIndex('agent_memory_summaries', 'app_user_id');
};

exports.down = pgm => {
  pgm.dropTable('agent_memory_summaries');
  pgm.dropTable('agent_conversation_messages');
  pgm.dropTable('telegram_link_requests');
  pgm.sql(`DROP INDEX IF EXISTS ux_app_users_telegram_id;`);
  pgm.dropColumns('app_users', ['telegram_id', 'telegram_linked_at']);
};

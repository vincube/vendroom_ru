/* eslint-disable camelcase */

exports.shorthands = undefined;

exports.up = pgm => {
  pgm.sql(`
    CREATE TABLE IF NOT EXISTS owner_members (
      member_id BIGSERIAL PRIMARY KEY,
      owner_id INT NOT NULL,
      login TEXT NOT NULL,
      password_hash TEXT NOT NULL,
      display_name TEXT,
      status TEXT NOT NULL DEFAULT 'active',
      is_admin BOOLEAN NOT NULL DEFAULT FALSE,
      owner_token_snapshot TEXT,
      created_by_user_id INT,
      last_login_at TIMESTAMPTZ,
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    );

    CREATE UNIQUE INDEX IF NOT EXISTS ux_owner_members_owner_login_lower
      ON owner_members (owner_id, LOWER(login));
    CREATE INDEX IF NOT EXISTS ix_owner_members_owner_id
      ON owner_members (owner_id);

    CREATE TABLE IF NOT EXISTS machine_visibility_settings (
      id BIGSERIAL PRIMARY KEY,
      owner_id INT NOT NULL,
      scope_member_id BIGINT NOT NULL DEFAULT 0,
      enabled BOOLEAN NOT NULL DEFAULT FALSE,
      updated_by_user_id INT,
      updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    );

    CREATE UNIQUE INDEX IF NOT EXISTS ux_machine_visibility_settings_scope
      ON machine_visibility_settings (owner_id, scope_member_id);

    CREATE TABLE IF NOT EXISTS machine_visibility_items (
      id BIGSERIAL PRIMARY KEY,
      owner_id INT NOT NULL,
      scope_member_id BIGINT NOT NULL DEFAULT 0,
      machine_id INT NOT NULL,
      terminal_id INT,
      machine_name TEXT,
      machine_address TEXT,
      display BOOLEAN NOT NULL DEFAULT TRUE,
      last_seen_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    );

    CREATE UNIQUE INDEX IF NOT EXISTS ux_machine_visibility_items_scope_machine
      ON machine_visibility_items (owner_id, scope_member_id, machine_id);
    CREATE INDEX IF NOT EXISTS ix_machine_visibility_items_owner_scope
      ON machine_visibility_items (owner_id, scope_member_id);
    CREATE INDEX IF NOT EXISTS ix_machine_visibility_items_terminal
      ON machine_visibility_items (terminal_id);
  `);
};

exports.down = pgm => {
  pgm.sql(`
    DROP INDEX IF EXISTS ix_machine_visibility_items_terminal;
    DROP INDEX IF EXISTS ix_machine_visibility_items_owner_scope;
    DROP INDEX IF EXISTS ux_machine_visibility_items_scope_machine;
    DROP TABLE IF EXISTS machine_visibility_items;

    DROP INDEX IF EXISTS ux_machine_visibility_settings_scope;
    DROP TABLE IF EXISTS machine_visibility_settings;

    DROP INDEX IF EXISTS ix_owner_members_owner_id;
    DROP INDEX IF EXISTS ux_owner_members_owner_login_lower;
    DROP TABLE IF EXISTS owner_members;
  `);
};

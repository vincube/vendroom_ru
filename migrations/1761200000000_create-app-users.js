/* eslint-disable camelcase */

exports.shorthands = undefined;

exports.up = pgm => {
  pgm.sql(`
    CREATE TABLE IF NOT EXISTS app_users (
      id BIGSERIAL PRIMARY KEY,
      email TEXT NOT NULL,
      user_id INT,
      owner_id INT,
      token TEXT,
      save_check CHAR(1) NOT NULL DEFAULT '0',
      name TEXT,
      phone TEXT,
      consent_given BOOLEAN NOT NULL DEFAULT FALSE,
      consent_ts TIMESTAMPTZ,
      consent_ip TEXT,
      consent_user_agent TEXT,
      last_login_at TIMESTAMPTZ,
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    );
    CREATE UNIQUE INDEX IF NOT EXISTS ux_app_users_email ON app_users(email);
    CREATE INDEX IF NOT EXISTS ix_app_users_user_id ON app_users(user_id);
    CREATE INDEX IF NOT EXISTS ix_app_users_owner_id ON app_users(owner_id);
  `);
};

exports.down = pgm => {
  pgm.sql(`
    DROP INDEX IF EXISTS ix_app_users_owner_id;
    DROP INDEX IF EXISTS ix_app_users_user_id;
    DROP INDEX IF EXISTS ux_app_users_email;
    DROP TABLE IF EXISTS app_users;
  `);
};


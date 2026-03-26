/* eslint-disable camelcase */

exports.shorthands = undefined;

exports.up = pgm => {
  pgm.sql(`
    CREATE TABLE IF NOT EXISTS owner_member_sessions (
      id BIGSERIAL PRIMARY KEY,
      session_token TEXT NOT NULL,
      owner_id INT NOT NULL,
      member_id BIGINT NOT NULL,
      owner_user_id INT,
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      last_seen_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      expires_at TIMESTAMPTZ NOT NULL
    );

    CREATE UNIQUE INDEX IF NOT EXISTS ux_owner_member_sessions_token
      ON owner_member_sessions (session_token);
    CREATE INDEX IF NOT EXISTS ix_owner_member_sessions_owner_member
      ON owner_member_sessions (owner_id, member_id);
  `);
};

exports.down = pgm => {
  pgm.sql(`
    DROP INDEX IF EXISTS ix_owner_member_sessions_owner_member;
    DROP INDEX IF EXISTS ux_owner_member_sessions_token;
    DROP TABLE IF EXISTS owner_member_sessions;
  `);
};

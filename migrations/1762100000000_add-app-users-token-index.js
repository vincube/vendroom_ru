/* eslint-disable camelcase */

exports.shorthands = undefined;

exports.up = pgm => {
    pgm.sql(`
        CREATE INDEX IF NOT EXISTS idx_app_users_token ON app_users(token);
    `);
};

exports.down = pgm => {
    pgm.sql(`
        DROP INDEX IF EXISTS idx_app_users_token;
    `);
};


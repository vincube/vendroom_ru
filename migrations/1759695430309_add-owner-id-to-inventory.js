/* eslint-disable camelcase */

exports.shorthands = undefined;

exports.up = pgm => {
    pgm.sql(`
        -- Add owner_id to products and inventory tables to support multi-user data separation
        ALTER TABLE products ADD COLUMN owner_id INTEGER;
        ALTER TABLE inventory ADD COLUMN owner_id INTEGER;

        -- A product name should be unique only within the scope of an owner
        ALTER TABLE products DROP CONSTRAINT products_name_key; -- Drop the old unique constraint on name
        ALTER TABLE products ADD UNIQUE (owner_id, name);

        -- The primary key for inventory must now include the owner
        ALTER TABLE inventory DROP CONSTRAINT inventory_pkey;
        ALTER TABLE inventory ADD PRIMARY KEY (owner_id, machine_id, product_id);
    `);
};

exports.down = pgm => {
    pgm.sql(`
        ALTER TABLE inventory DROP CONSTRAINT inventory_pkey;
        ALTER TABLE inventory ADD PRIMARY KEY (machine_id, product_id);
        ALTER TABLE inventory DROP COLUMN owner_id;

        ALTER TABLE products DROP CONSTRAINT products_owner_id_name_key;
        ALTER TABLE products ADD UNIQUE (name);
        ALTER TABLE products DROP COLUMN owner_id;
    `);
};
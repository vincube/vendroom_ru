/* eslint-disable camelcase */

exports.shorthands = undefined;

exports.up = pgm => {
  pgm.sql(`
    DO $$
    BEGIN
      IF EXISTS (
        SELECT 1
        FROM pg_constraint
        WHERE conrelid = 'public.products'::regclass
          AND conname = 'products_owner_id_name_key'
      ) THEN
        ALTER TABLE public.products DROP CONSTRAINT products_owner_id_name_key;
      END IF;
    END$$;
  `);
};

exports.down = pgm => {
  pgm.sql(`
    DO $$
    BEGIN
      IF NOT EXISTS (
        SELECT 1
        FROM pg_constraint
        WHERE conrelid = 'public.products'::regclass
          AND conname = 'products_owner_id_name_key'
      ) THEN
        ALTER TABLE public.products ADD CONSTRAINT products_owner_id_name_key UNIQUE (owner_id, name);
      END IF;
    END$$;
  `);
};

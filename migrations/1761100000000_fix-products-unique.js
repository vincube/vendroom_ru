/* eslint-disable camelcase */

exports.shorthands = undefined;

exports.up = pgm => {
  // 1) Drop global unique constraint on vendista_item_id if it exists
  // In earlier schema products(vendista_item_id) UNIQUE created implicit constraint products_vendista_item_id_key
  pgm.sql(`
    DO $$
    BEGIN
      IF EXISTS (
        SELECT 1 FROM pg_constraint
        WHERE conrelid = 'public.products'::regclass
          AND contype = 'u'
          AND conname = 'products_vendista_item_id_key'
      ) THEN
        ALTER TABLE public.products DROP CONSTRAINT products_vendista_item_id_key;
      END IF;
    END$$;
  `);

  // 2) Ensure owner-scoped uniqueness on (owner_id, vendista_item_id)
  pgm.sql(`
    CREATE UNIQUE INDEX IF NOT EXISTS ux_products_owner_vendista
    ON public.products(owner_id, vendista_item_id);
  `);

  // 3) Ensure owner-scoped uniqueness on (owner_id, name) already exists from previous migration,
  // but create it if somehow missing on this database.
  pgm.sql(`
    DO $$
    BEGIN
      IF NOT EXISTS (
        SELECT 1 FROM pg_indexes
        WHERE schemaname='public' AND indexname='products_owner_id_name_key'
      ) AND NOT EXISTS (
        SELECT 1 FROM pg_constraint
        WHERE conrelid='public.products'::regclass AND contype='u'
          AND pg_get_constraintdef(oid) LIKE 'UNIQUE (owner_id, name)%'
      ) THEN
        ALTER TABLE public.products ADD UNIQUE (owner_id, name);
      END IF;
    END$$;
  `);
};

exports.down = pgm => {
  // Recreate old unique if needed (not recommended), and drop owner-scoped index
  pgm.sql(`
    DROP INDEX IF EXISTS ux_products_owner_vendista;
    -- old behavior (global unique) — recreate only if you really need to rollback
    DO $$
    BEGIN
      IF NOT EXISTS (
        SELECT 1 FROM pg_constraint
        WHERE conrelid='public.products'::regclass AND contype='u' AND conname='products_vendista_item_id_key'
      ) THEN
        ALTER TABLE public.products ADD CONSTRAINT products_vendista_item_id_key UNIQUE (vendista_item_id);
      END IF;
    END$$;
  `);
};


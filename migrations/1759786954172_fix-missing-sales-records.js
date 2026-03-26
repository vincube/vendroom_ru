/* eslint-disable camelcase */

exports.shorthands = undefined;

exports.up = pgm => {
    pgm.sql(`
        DO $$
        DECLARE
            sale_raw_record RECORD;
            product_id_var INTEGER;
            sale_id_var BIGINT;
        BEGIN
            -- Ensure the 'Unknown Product' exists for each owner and get its ID
            -- This loop handles multiple owners, though we currently have one
            FOR sale_raw_record IN SELECT DISTINCT owner_id FROM sales_raw WHERE owner_id IS NOT NULL LOOP
                INSERT INTO products (name, owner_id) 
                VALUES ('Неизвестный товар', sale_raw_record.owner_id) 
                ON CONFLICT (owner_id, name) DO NOTHING;
            END LOOP;

            -- Find sales that are in raw but not in the main sales table
            FOR sale_raw_record IN 
                SELECT r.id, r.dedup_hash, r.payload, r.owner_id
                FROM sales_raw r
                LEFT JOIN sales s ON r.dedup_hash = s.raw_hash
                WHERE s.id IS NULL AND r.owner_id IS NOT NULL
            LOOP
                -- Get the ID for 'Unknown Product' for the specific owner
                SELECT id INTO product_id_var FROM products WHERE name = 'Неизвестный товар' AND owner_id = sale_raw_record.owner_id;

                -- Insert the missing sale record into the main sales table
                INSERT INTO sales (raw_hash, sale_time, machine_id, terminal_id, division_id, item_id, item_name, item_price_cents, sell_type, is_return, machine_name, machine_address, owner_id)
                VALUES (
                    sale_raw_record.dedup_hash,
                    (sale_raw_record.payload->>'time')::timestamp,
                    (sale_raw_record.payload->>'machine_id')::integer,
                    (sale_raw_record.payload->>'terminal_id')::text,
                    (sale_raw_record.payload->>'division_id')::integer,
                    (sale_raw_record.payload->>'item_id')::integer,
                    COALESCE(sale_raw_record.payload->>'item_name', 'Неизвестный товар'),
                    (sale_raw_record.payload->>'item_price')::integer,
                    (sale_raw_record.payload->>'sell_type')::integer,
                    COALESCE((sale_raw_record.payload->>'is_return')::boolean, false),
                    sale_raw_record.payload->>'machine_name',
                    sale_raw_record.payload->>'machine_address',
                    sale_raw_record.owner_id
                ) RETURNING id INTO sale_id_var;

                -- If it was a real sale (type 1, 2, 4) and had a valid item name originally, decrement stock
                -- We check the original payload name, not the coalesced one.
                IF (sale_raw_record.payload->>'sell_type')::integer IN (1, 2, 4) AND (sale_raw_record.payload->>'item_name') IS NOT NULL THEN
                    -- This part is complex as it requires re-linking to the correct product.
                    -- For this migration, we will focus only on inserting the sale record.
                    -- The stock for these items was likely not decremented and should be handled via a manual adjustment.
                END IF;

            END LOOP;
        END $$;
    `);
};

exports.down = pgm => {
    // This migration is for data correction and is not meant to be reversible.
};
#!/usr/bin/env node
require('dotenv').config();
/*
  Audit script: checks that inventory_log movements on machines
  have corresponding stock_log movements in warehouse.

  Usage:
    node scripts/audit_inventory_vs_warehouse.js --owner <ownerId> [--from YYYY-MM-DD] [--to YYYY-MM-DD] [--limit N]

  Output: CSV to stdout with fields:
    ts,product_id,product_name,machine_id,inv_change_type,inv_qty,expected_stock_type,expected_stock_qty,
    matched_stock_id,matched_stock_qty,matched_stock_ts,status
*/

const db = require('../services/db');

function parseArgs(argv){
  const args = { from: null, to: null, limit: 500 };
  for (let i=2;i<argv.length;i++){
    const a = argv[i];
    if (a === '--owner') args.ownerId = Number(argv[++i]);
    else if (a === '--from') args.from = argv[++i];
    else if (a === '--to') args.to = argv[++i];
    else if (a === '--limit') args.limit = Number(argv[++i]);
  }
  if (!Number.isFinite(args.ownerId)) throw new Error('Provide --owner <ownerId>');
  return args;
}

function csvEscape(v){
  if (v == null) return '';
  const s = String(v);
  if (/[",\n]/.test(s)) return '"' + s.replace(/"/g,'""') + '"';
  return s;
}

(async function main(){
  const { ownerId, from, to, limit } = parseArgs(process.argv);
  const where = ['l.owner_id = $1'];
  const vals = [ownerId];
  if (from){ vals.push(from); where.push(`l.timestamp >= $${vals.length}`); }
  if (to){ vals.push(to); where.push(`l.timestamp <= $${vals.length}`); }
  where.push(`l.quantity_change <> 0`);
  where.push(`l.change_type IN ('REPLENISHMENT','ADJUSTMENT','SWAP_IN','SWAP_OUT')`);

  const sql = `
    SELECT l.id, l.timestamp, l.machine_id, l.product_id, l.change_type, l.quantity_change,
           p.name AS product_name
    FROM inventory_log l
    LEFT JOIN products p ON p.id = l.product_id
    WHERE ${where.join(' AND ')}
    ORDER BY l.timestamp DESC
    LIMIT ${Math.max(1, Math.min(5000, Number(limit)||500))}
  `;

  const { rows } = await db.query(sql, vals);
  const header = [
    'ts','product_id','product_name','machine_id','inv_change_type','inv_qty',
    'expected_stock_type','expected_stock_qty','matched_stock_id','matched_stock_qty','matched_stock_ts','status'
  ];
  process.stdout.write(header.join(',')+'\n');

  // +/- 5 minutes window for matching
  for (const r of rows){
    const invQty = Number(r.quantity_change)||0;
    const expectedType = invQty > 0 ? 'LOAD_TO_MACHINE' : 'RETURN_FROM_MACHINE';
    const expectedQty = invQty > 0 ? -invQty : Math.abs(invQty);

    // time window
    const ts = new Date(r.timestamp);
    const fromTs = new Date(ts.getTime() - 5*60*1000);
    const toTs = new Date(ts.getTime() + 5*60*1000);

    const q = `
      SELECT id, movement_type, quantity_change, operation_date
      FROM stock_log
      WHERE owner_id = $1
        AND product_id = $2
        AND (related_machine_id = $3 OR related_machine_id IS NULL)
        AND movement_type IN ('LOAD_TO_MACHINE','RETURN_FROM_MACHINE')
        AND operation_date BETWEEN $4 AND $5
      ORDER BY ABS(EXTRACT(EPOCH FROM (operation_date - $6::timestamp))) ASC, id
      LIMIT 1
    `;
    const params = [ownerId, r.product_id, r.machine_id, fromTs, toTs, ts];
    const matchRes = await db.query(q, params);
    let status = 'NO_MATCH';
    let ms = null;
    if (matchRes.rows.length){
      ms = matchRes.rows[0];
      if (ms.movement_type !== expectedType) status = 'DIFF_TYPE';
      else if (Number(ms.quantity_change) !== expectedQty) status = 'DIFF_QTY';
      else status = 'OK';
    }

    const line = [
      r.timestamp, r.product_id, r.product_name || '', r.machine_id, r.change_type, invQty,
      expectedType, expectedQty,
      ms?.id || '', ms?.quantity_change || '', ms?.operation_date || '', status
    ].map(csvEscape).join(',');
    process.stdout.write(line+'\n');
  }

  process.exit(0);
})().catch(e=>{ console.error('Audit failed:', e); process.exit(1); });

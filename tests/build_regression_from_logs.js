#!/usr/bin/env node
/*
  Build dynamic regression prompts from real user logs.
  Usage:
    node tests/build_regression_from_logs.js --owner 28689 --limit 120 --out /tmp/reg_prompts.json
*/
const fs = require('fs');
const { execSync } = require('child_process');

function arg(name, fallback = null) {
  const idx = process.argv.indexOf(name);
  if (idx === -1 || idx + 1 >= process.argv.length) return fallback;
  return process.argv[idx + 1];
}

const owner = Number(arg('--owner', '28689'));
const limit = Math.max(20, Number(arg('--limit', '120')));
const outPath = arg('--out', '/tmp/reg_prompts.json');

if (!Number.isInteger(owner) || owner <= 0) {
  console.error('invalid --owner');
  process.exit(2);
}

const sql = [
  `SELECT content`,
  `FROM agent_conversation_messages`,
  `WHERE owner_id=${owner} AND role='user' AND content IS NOT NULL`,
  `ORDER BY created_at DESC`,
  `LIMIT ${Math.max(limit * 4, 200)};`
].join(' ');

const cmd = [
  `cd /home/ubuntu/vendroom_test`,
  `source .env >/dev/null 2>&1`,
  `PGPASSWORD=${process.env.DB_PASS || 'vendroompassword123'} psql -h ${process.env.DB_HOST || 'localhost'} -U ${process.env.DB_USER || 'vendroom_user'} -d ${process.env.DB_NAME || 'vendroom_db'} -Atc "${sql.replace(/"/g, '\\"')}"`
].join('; ');

const raw = execSync(cmd, { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] });
const lines = raw.split('\n').map((s) => s.trim()).filter(Boolean);

const seen = new Set();
const unique = [];
for (const line of lines) {
  const normalized = line.replace(/\s+/g, ' ').trim();
  if (!normalized || normalized.length < 3 || normalized.length > 260) continue;
  const key = normalized.toLowerCase();
  if (seen.has(key)) continue;
  seen.add(key);
  unique.push(normalized);
}

const score = (s) => {
  const t = s.toLowerCase();
  let sc = 0;
  if (/(реализац|выручк|продаж|прибыл|расход|склад|остатк|товар|автомат|статус|сравн|за\s+|весь\s+|год|месяц|вчера|сегодня|нал|безнал|аномал|офлайн|онлайн)/.test(t)) sc += 3;
  if (/\d{4}|\d{1,2}[./-]\d{1,2}/.test(t)) sc += 2;
  if (/(привет|спасибо|понял|ок|ясно|как дела)/.test(t)) sc -= 2;
  return sc;
};

unique.sort((a, b) => score(b) - score(a));
const picked = unique.slice(0, limit);

fs.writeFileSync(outPath, JSON.stringify({
  owner_id: owner,
  generated_at: new Date().toISOString(),
  total_raw: lines.length,
  total_unique: unique.length,
  prompts: picked
}, null, 2));

console.log(`saved ${picked.length} prompts to ${outPath}`);

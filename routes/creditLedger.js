const express = require('express');
const fs = require('fs');
const path = require('path');

const router = express.Router();

const DATA_DIR = path.resolve(__dirname, '..', 'data');
const LEDGER_PATH = path.join(DATA_DIR, 'credit-ledger.json');

function defaultLedger() {
  return {
    schemaVersion: 1,
    rev: 0,
    updatedAt: null,
    clients: [],
    projects: [],
    equipmentReceipts: [],
    shipments: [],
    payments: []
  };
}

function seedLedger() {
  const nowIso = new Date().toISOString();
  const today = nowIso.slice(0, 10);

  function cid(label) { return `seed_client_${label}`; }
  function pid(label) { return `seed_project_${label}`; }
  function sid(label) { return `seed_ship_${label}`; }
  function payid(label) { return `seed_pay_${label}`; }

  return {
    schemaVersion: 1,
    rev: 0,
    updatedAt: null,
    clients: [
      { id: cid('pilipchuk'), name: 'Александр Пилипчук г.Уфа', contacts: '79378498454', notes: '', tags: [], createdAt: nowIso },
      { id: cid('revshan'), name: 'Ревшан', contacts: '79222898376', notes: '', tags: [], createdAt: nowIso },
      { id: cid('mamanov'), name: 'Альберт Маманов', contacts: '79106602055', notes: '', tags: [], createdAt: nowIso },
      { id: cid('armavir'), name: 'Алексей Армавир', contacts: '', notes: '', tags: [], createdAt: nowIso },
      { id: cid('sudakov'), name: 'Судаков Евгений Михайлович', contacts: '79220007700', notes: 'конкурент', tags: [], createdAt: nowIso },
      { id: cid('dmitry_msk'), name: 'Дмитрий Москва', contacts: '79164980158', notes: 'Огромный заказ (детали не заполнены)', tags: [], createdAt: nowIso },
      { id: cid('vitaliy_vendor'), name: 'Виталий вендор от Олега', contacts: '79522545190', notes: '', tags: [], createdAt: nowIso },
      { id: cid('nikolay_msk'), name: 'Николай Москва', contacts: '', notes: 'В заказе', tags: [], createdAt: nowIso },
      { id: cid('krasnodar'), name: 'Краснодар', contacts: '', notes: '', tags: [], createdAt: nowIso },
      { id: cid('borisov'), name: 'Алексей Борисов', contacts: '79119386230', notes: '', tags: [], createdAt: nowIso },
      { id: cid('pavel_oren'), name: 'Павел Оренбург', contacts: '79128485914', notes: 'заказ на стойку 9 глов его автоматы', tags: [], createdAt: nowIso },
      { id: cid('samara_igor'), name: 'Самара Игорь', contacts: '79033000635', notes: '', tags: [], createdAt: nowIso }
    ],
    projects: [
      { id: pid('pilipchuk_1'), clientId: cid('pilipchuk'), name: 'Заказ 89 000', type: 'sale', status: 'closed', currency: 'RUB', unitPrice: null, upfrontPct: 100, creditMonths: 6, notes: 'Получатель: Стас. Комментарий: вендиста v3 не наша. Дата не указана (проставлено сегодня).', bom: [], createdAt: nowIso },

      { id: pid('revshan_60k'), clientId: cid('revshan'), name: 'Заказ 60 000 (терминал 161660)', type: 'sale', status: 'closed', currency: 'RUB', unitPrice: null, upfrontPct: 100, creditMonths: 6, notes: 'Получатель: Валера. Комментарий: автоматы не наши. Дата не указана (проставлено сегодня).', bom: [], createdAt: nowIso },
      { id: pid('revshan_200k'), clientId: cid('revshan'), name: 'Партии 50/50/50/60 — платеж 200 000, долг 10 000', type: 'sale', status: 'active', currency: 'RUB', unitPrice: null, upfrontPct: 100, creditMonths: 6, notes: 'Получатель: Валера. Получено одной суммой 200 000р. По одной отгрузке долг 10 000р. Вендиста стоит с картой ТЕЛЕ2. Даты не указаны (проставлено сегодня).', bom: [], createdAt: nowIso },

      { id: pid('mamanov_1'), clientId: cid('mamanov'), name: 'Заказ 99 000 (терминал 161660)', type: 'sale', status: 'closed', currency: 'RUB', unitPrice: null, upfrontPct: 100, creditMonths: 6, notes: 'Получатель: Валера. Дата не указана (проставлено сегодня).', bom: [], createdAt: nowIso },

      { id: pid('armavir_1'), clientId: cid('armavir'), name: 'Заказ 99 000 (терминал 161636)', type: 'sale', status: 'closed', currency: 'RUB', unitPrice: null, upfrontPct: 100, creditMonths: 6, notes: 'Получатель: Стас. Дата не указана (проставлено сегодня).', bom: [], createdAt: nowIso },

      { id: pid('sudakov_2'), clientId: cid('sudakov'), name: 'Два заказа по 99 000 (161663/161673)', type: 'sale', status: 'closed', currency: 'RUB', unitPrice: null, upfrontPct: 100, creditMonths: 6, notes: 'Получатель: Валера. Дата не указана (проставлено сегодня).', bom: [], createdAt: nowIso },

      { id: pid('dmitry_1'), clientId: cid('dmitry_msk'), name: 'Заказ 104 000 (терминал 161645)', type: 'sale', status: 'active', currency: 'RUB', unitPrice: null, upfrontPct: 100, creditMonths: 6, notes: 'Получатель: Валера. Комментарий: В заказе. Дата не указана (проставлено сегодня).', bom: [], createdAt: nowIso },

      { id: pid('vitaliy_2'), clientId: cid('vitaliy_vendor'), name: 'Два заказа 89 000 + 43 000', type: 'sale', status: 'active', currency: 'RUB', unitPrice: null, upfrontPct: 100, creditMonths: 6, notes: 'Получатель: Валера. Комментарий: В заказе / Комплакт в заказе. Дата не указана (проставлено сегодня).', bom: [], createdAt: nowIso },

      { id: pid('nikolay_1'), clientId: cid('nikolay_msk'), name: 'Заказ 104 000', type: 'sale', status: 'active', currency: 'RUB', unitPrice: null, upfrontPct: 100, creditMonths: 6, notes: 'Получатель: Стас. Комментарий: В заказе. Дата не указана (проставлено сегодня).', bom: [], createdAt: nowIso },

      { id: pid('krasnodar_1'), clientId: cid('krasnodar'), name: 'Заказ 126 000', type: 'sale', status: 'closed', currency: 'RUB', unitPrice: null, upfrontPct: 100, creditMonths: 6, notes: 'Получатель: Стас. Дата не указана (проставлено сегодня).', bom: [], createdAt: nowIso },

      { id: pid('borisov_2'), clientId: cid('borisov'), name: 'Два заказа по 104 000 (161676/161666)', type: 'sale', status: 'closed', currency: 'RUB', unitPrice: null, upfrontPct: 100, creditMonths: 6, notes: 'Получатель: Валера. Дата не указана (проставлено сегодня).', bom: [], createdAt: nowIso },

      { id: pid('pavel_1'), clientId: cid('pavel_oren'), name: 'Заказ 70 000 (стойка 9 голов)', type: 'sale', status: 'active', currency: 'RUB', unitPrice: 70000, upfrontPct: 100, creditMonths: 6, notes: 'Терминал не указан. Отгрузок/платежей нет.', bom: [], createdAt: nowIso },

      { id: pid('samara_1'), clientId: cid('samara_igor'), name: 'Заказ 57 000', type: 'sale', status: 'active', currency: 'RUB', unitPrice: 57000, upfrontPct: 100, creditMonths: 6, notes: 'Терминал не указан. Отгрузок/платежей нет.', bom: [], createdAt: nowIso }
    ],
    equipmentReceipts: [],
    shipments: [
      { id: sid('pilipchuk_1'), projectId: pid('pilipchuk_1'), date: today, terminalNumber: null, unitsQty: 1, unitPrice: 89000, notes: 'без терминала', createdAt: nowIso },

      { id: sid('revshan_1'), projectId: pid('revshan_60k'), date: today, terminalNumber: '161660', unitsQty: 1, unitPrice: 60000, notes: 'автоматы не наши', createdAt: nowIso },

      { id: sid('revshan_2'), projectId: pid('revshan_200k'), date: today, terminalNumber: null, unitsQty: 1, unitPrice: 50000, notes: '', createdAt: nowIso },
      { id: sid('revshan_3'), projectId: pid('revshan_200k'), date: today, terminalNumber: null, unitsQty: 1, unitPrice: 50000, notes: '', createdAt: nowIso },
      { id: sid('revshan_4'), projectId: pid('revshan_200k'), date: today, terminalNumber: null, unitsQty: 1, unitPrice: 50000, notes: '', createdAt: nowIso },
      { id: sid('revshan_5'), projectId: pid('revshan_200k'), date: today, terminalNumber: '161665', unitsQty: 1, unitPrice: 60000, notes: 'долг 10 000р. Вендиста стоит с картой ТЕЛЕ2', createdAt: nowIso },

      { id: sid('mamanov_1'), projectId: pid('mamanov_1'), date: today, terminalNumber: '161660', unitsQty: 1, unitPrice: 99000, notes: '', createdAt: nowIso },
      { id: sid('armavir_1'), projectId: pid('armavir_1'), date: today, terminalNumber: '161636', unitsQty: 1, unitPrice: 99000, notes: '', createdAt: nowIso },

      { id: sid('sudakov_1'), projectId: pid('sudakov_2'), date: today, terminalNumber: '161663', unitsQty: 1, unitPrice: 99000, notes: 'конкурент', createdAt: nowIso },
      { id: sid('sudakov_2'), projectId: pid('sudakov_2'), date: today, terminalNumber: '161673', unitsQty: 1, unitPrice: 99000, notes: 'конкурент', createdAt: nowIso },

      { id: sid('dmitry_1'), projectId: pid('dmitry_1'), date: today, terminalNumber: '161645', unitsQty: 1, unitPrice: 104000, notes: 'В заказе', createdAt: nowIso },

      { id: sid('vitaliy_1'), projectId: pid('vitaliy_2'), date: today, terminalNumber: null, unitsQty: 1, unitPrice: 89000, notes: 'В заказе', createdAt: nowIso },
      { id: sid('vitaliy_2'), projectId: pid('vitaliy_2'), date: today, terminalNumber: null, unitsQty: 1, unitPrice: 43000, notes: 'Комплакт в заказе', createdAt: nowIso },

      { id: sid('nikolay_1'), projectId: pid('nikolay_1'), date: today, terminalNumber: null, unitsQty: 1, unitPrice: 104000, notes: 'В заказе', createdAt: nowIso },

      { id: sid('krasnodar_1'), projectId: pid('krasnodar_1'), date: today, terminalNumber: null, unitsQty: 1, unitPrice: 126000, notes: '', createdAt: nowIso },

      { id: sid('borisov_1'), projectId: pid('borisov_2'), date: today, terminalNumber: '161676', unitsQty: 1, unitPrice: 104000, notes: '', createdAt: nowIso },
      { id: sid('borisov_2'), projectId: pid('borisov_2'), date: today, terminalNumber: '161666', unitsQty: 1, unitPrice: 104000, notes: '', createdAt: nowIso }
    ],
    payments: [
      { id: payid('pilipchuk_1'), projectId: pid('pilipchuk_1'), date: today, amount: 89000, method: '', notes: 'Получено (без даты, проставлено сегодня)', createdAt: nowIso },
      { id: payid('revshan_1'), projectId: pid('revshan_60k'), date: today, amount: 60000, method: '', notes: 'Получено (без даты, проставлено сегодня)', createdAt: nowIso },
      { id: payid('revshan_2'), projectId: pid('revshan_200k'), date: today, amount: 200000, method: '', notes: 'Получено одной суммой 200 000р. (без даты, проставлено сегодня)', createdAt: nowIso },
      { id: payid('mamanov_1'), projectId: pid('mamanov_1'), date: today, amount: 99000, method: '', notes: 'Получено (без даты, проставлено сегодня)', createdAt: nowIso },
      { id: payid('armavir_1'), projectId: pid('armavir_1'), date: today, amount: 99000, method: '', notes: 'Получено (без даты, проставлено сегодня)', createdAt: nowIso },
      { id: payid('sudakov_1'), projectId: pid('sudakov_2'), date: today, amount: 198000, method: '', notes: 'Получено (без даты, проставлено сегодня)', createdAt: nowIso },
      { id: payid('dmitry_1'), projectId: pid('dmitry_1'), date: today, amount: 104000, method: '', notes: 'Получено (без даты, проставлено сегодня)', createdAt: nowIso },
      { id: payid('vitaliy_1'), projectId: pid('vitaliy_2'), date: today, amount: 132000, method: '', notes: 'Получено (суммарно, без даты, проставлено сегодня)', createdAt: nowIso },
      { id: payid('nikolay_1'), projectId: pid('nikolay_1'), date: today, amount: 104000, method: '', notes: 'Получено (без даты, проставлено сегодня)', createdAt: nowIso },
      { id: payid('krasnodar_1'), projectId: pid('krasnodar_1'), date: today, amount: 126000, method: '', notes: 'Получено (без даты, проставлено сегодня)', createdAt: nowIso },
      { id: payid('borisov_1'), projectId: pid('borisov_2'), date: today, amount: 208000, method: '', notes: 'Получено (суммарно, без даты, проставлено сегодня)', createdAt: nowIso }
    ]
  };
}

function ensureDataDir() {
  fs.mkdirSync(DATA_DIR, { recursive: true });
}

function readLedger() {
  ensureDataDir();
  try {
    const raw = fs.readFileSync(LEDGER_PATH, 'utf8');
    const json = JSON.parse(raw);
    return sanitizeLedger(json);
  } catch (e) {
    const ledger = seedLedger();
    writeLedgerAtomic(ledger);
    return ledger;
  }
}

function sanitizeLedger(value) {
  const base = defaultLedger();
  const ledger = (value && typeof value === 'object') ? value : {};
  return {
    ...base,
    ...ledger,
    schemaVersion: 1,
    rev: Number.isFinite(ledger.rev) ? ledger.rev : base.rev,
    updatedAt: typeof ledger.updatedAt === 'string' ? ledger.updatedAt : base.updatedAt,
    clients: Array.isArray(ledger.clients) ? ledger.clients : base.clients,
    projects: Array.isArray(ledger.projects) ? ledger.projects : base.projects,
    equipmentReceipts: Array.isArray(ledger.equipmentReceipts) ? ledger.equipmentReceipts : base.equipmentReceipts,
    shipments: Array.isArray(ledger.shipments) ? ledger.shipments : base.shipments,
    payments: Array.isArray(ledger.payments) ? ledger.payments : base.payments
  };
}

function writeLedgerAtomic(ledger) {
  ensureDataDir();
  const tmpPath = `${LEDGER_PATH}.tmp`;
  const raw = JSON.stringify(ledger, null, 2);
  fs.writeFileSync(tmpPath, raw, 'utf8');
  fs.renameSync(tmpPath, LEDGER_PATH);
}

function isTruthy(v) {
  return v === true || v === 1 || v === '1' || v === 'true' || v === 'yes';
}

// GET /api/credit-ledger
router.get('/', (_req, res) => {
  const ledger = readLedger();
  return res.json(ledger);
});

// GET /api/credit-ledger/export
router.get('/export', (_req, res) => {
  const ledger = readLedger();
  const fileName = `credit-ledger_${new Date().toISOString().slice(0, 10)}.json`;
  res.setHeader('Content-Type', 'application/json; charset=utf-8');
  res.setHeader('Content-Disposition', `attachment; filename="${fileName}"`);
  return res.send(JSON.stringify(ledger, null, 2));
});

// PUT /api/credit-ledger?force=1
router.put('/', (req, res) => {
  const incoming = sanitizeLedger(req.body);
  const current = readLedger();
  const force = isTruthy(req.query.force);

  if (!force && incoming.rev !== current.rev) {
    return res.status(409).json({
      error: 'rev_conflict',
      message: 'Данные были изменены ранее. Обновите страницу и повторите сохранение.',
      currentRev: current.rev
    });
  }

  const next = {
    ...incoming,
    schemaVersion: 1,
    rev: current.rev + 1,
    updatedAt: new Date().toISOString()
  };

  try {
    writeLedgerAtomic(next);
    return res.json(next);
  } catch (e) {
    return res.status(500).json({ error: 'write_failed', message: e.message || String(e) });
  }
});

// POST /api/credit-ledger/import?force=1
router.post('/import', (req, res) => {
  const incoming = sanitizeLedger(req.body);
  const current = readLedger();
  const force = isTruthy(req.query.force);

  if (!force && incoming.rev !== current.rev) {
    return res.status(409).json({
      error: 'rev_conflict',
      message: 'Данные были изменены ранее. Обновите страницу и повторите импорт.',
      currentRev: current.rev
    });
  }

  const next = {
    ...incoming,
    schemaVersion: 1,
    rev: current.rev + 1,
    updatedAt: new Date().toISOString()
  };

  try {
    writeLedgerAtomic(next);
    return res.json(next);
  } catch (e) {
    return res.status(500).json({ error: 'write_failed', message: e.message || String(e) });
  }
});

module.exports = router;

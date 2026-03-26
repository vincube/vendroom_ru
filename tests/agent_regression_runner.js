#!/usr/bin/env node
const fs = require('fs');

const token = process.env.AGENT_TEST_TOKEN || 'fe38f8470367451f81228617';
const baseUrl = process.env.AGENT_TEST_URL || 'http://127.0.0.1:3003/aichat/webhook';
const extraPromptsPath = process.env.AGENT_TEST_EXTRA_PROMPTS || '';

const suites = [
  {
    name: 'sales_periods',
    sessionId: 'reg-sales-periods',
    cases: [
      { q: 'реализация за сентябрь 2025', expect: [/2025-09-01/, /2025-09-30/] },
      { q: 'реализация за январь 2025', expect: [/2025-01-01/, /2025-01-31/] },
      { q: 'реализация январь 2025', expect: [/2025-01-01/, /2025-01-31/] },
      { q: 'за январь 26', expect: [/2026-01-01/, /2026-01-31/] },
      { q: 'реализация за 01.02-15.02.2026', expect: [/2026-02-01/, /2026-02-15/] },
      { q: 'реализация за 15.02-01.02.2026', expect: [/2026-02-01/, /2026-02-15/] },
      { q: 'за 2025г', expect: [/2025-01-01/, /2025-12-31/] }
    ]
  },
  {
    name: 'comparisons',
    sessionId: 'reg-comparisons',
    cases: [
      { q: 'сравни реализацию января 2025 и 2026', expect: [/2026-01-01/, /2026-01-31/, /2025-01-01/, /2025-01-31/] },
      { q: 'снавни реализацию января 2025 и 2026', expect: [/2026-01-01/, /2026-01-31/, /2025-01-01/, /2025-01-31/] }
    ]
  },
  {
    name: 'profit_followups',
    sessionId: 'reg-profit-followup',
    cases: [
      { q: 'прибыль за ноябрь 25г.', expect: [/P&L/, /2025-11-01/, /2025-11-30/] },
      { q: 'за весь 2025г.', expect: [/P&L/, /2025-01-01/, /2025-12-31/] },
      { q: '2025г.', expect: [/P&L/, /2025-01-01/, /2025-12-31/] },
      { q: '2025г. это период с 01.01.2025 по 31.12.2025г.', expect: [/P&L/, /2025-01-01/, /2025-12-31/] }
    ]
  },
  {
    name: 'inventory_followups',
    sessionId: 'reg-inventory-followup',
    cases: [
      { q: 'остатки в автоматах', expect: [/Остатки по всем автоматам/] },
      { q: 'по всем адресам', expect: [/Полный список автоматов/, /Остатки по всем автоматам/] }
    ]
  },
  {
    name: 'warehouse_vs_machines',
    sessionId: 'reg-wh-vs-mach',
    cases: [
      { q: 'остатки на складе в сравнении с остатками в автоматах', expect: [/Сравнение остатков: склад vs автоматы/] },
      { q: 'остатки на складе в сравнении с остатками в автоматах по продукции', expect: [/Сравнение остатков: склад vs автоматы/, /По продукции/] }
    ]
  },
  {
    name: 'products',
    sessionId: 'reg-products',
    cases: [
      { q: 'по-товарам', expect: [/товар/i, /2026-|2025-/] },
      { q: 'выручка по товарам за март 2026', expect: [/Выручка по товарам/, /2026-03-01|2026-03-0/] }
    ]
  },
  {
    name: 'expenses_warehouse_anomalies',
    sessionId: 'reg-exp-ware-anom',
    cases: [
      { q: 'расходы за ноябрь 2025', expect: [/Расходы за период/, /2025-11-01/, /2025-11-30/] },
      { q: 'склад', expect: [/Склад \(текущее состояние\):/] },
      { q: 'аномалии продаж за февраль 2026', expect: [/Проверка аномалий за период/, /2026-02-01|2026-02-0/] },
      { q: 'инкассации за ноябрь 2025', expect: [/Инкассации за период/, /2025-11-01/, /2025-11-30/] },
      { q: 'инкассации за февраль 2026', expect: [/Инкассации за период/, /2026-02-01/, /2026-02-2|2026-02-29/] }
    ]
  },
  {
    name: 'machine_status',
    sessionId: 'reg-machine-status',
    cases: [
      { q: 'статус автоматов', expect: [/Статусы автоматов:|Статус Сети/i] },
      { q: 'какие оффлайн автоматы', expect: [/оффлайн|офлайн|нет оффлайн/i] },
      { q: 'только онлайн автоматы', expect: [/онлайн/i] }
    ]
  },
  {
    name: 'sales_payment_split',
    sessionId: 'reg-sales-pay',
    cases: [
      { q: 'реализация за февраль 2026', expect: [/2026-02-01/, /2026-02-28|2026-02-29/] },
      { q: 'нал и безнал', expect: [/Наличные|нал/i, /Безналичные|безнал/i] },
      { q: 'сколько будет нал плюс безнал', expect: [/Сумма нал \+ безнал/, /Итого/] }
    ]
  },
  {
    name: 'refunds_and_error_types',
    sessionId: 'reg-refunds-errors',
    cases: [
      { q: 'Возвраты денег, которые были вчера', expect: [/Банк \(возвраты\) за период|Возвраты за период/i, /Операций|Количество возвратов/i] },
      { q: 'банк возвраты за сегодня', expect: [/Банк \(возвраты\) за период|Банковские возвраты за период/i] },
      { q: 'ошибки за вчера. какие были? ошибка датчик или ошибка по времени', expect: [/Ошибки за период/, /87\/88\/89|датчика/i, /97\/98\/99|времени/i] },
      { q: 'выведи полную информацию по ошибкам адреса', expect: [/Ошибки за период/, /Подробно по позициям/] }
    ]
  },
  {
    name: 'dialog_meta',
    sessionId: 'reg-dialog-meta',
    cases: [
      { q: 'тогда выведи мои к тебе вопросы последние 6 шт.', expect: [/не вывожу историю ваших сообщений/i] },
      { q: 'а предыдущие выведи последние 10 вопросов от меня', expect: [/не вывожу историю ваших сообщений/i] },
      { q: 'ты вывел 5 от меня последних сообщений а я прошу вывести 15шт', expect: [/не вывожу историю ваших сообщений/i] },
      { q: 'ты контекст уже забыл?', expect: [/Контекст текущей сессии активен/i] }
    ]
  },
  {
    name: 'year_shortcuts',
    sessionId: 'reg-year-shortcuts',
    cases: [
      { q: '2026г.', expect: [/2026-01-01/, /2026-12-31/] },
      { q: 'за весь 2026г.', expect: [/2026-01-01/] },
      { q: '2025', expect: [/2025-01-01/, /2025-12-31/] }
    ]
  },
  {
    name: 'fuzzy_ru_phrases',
    sessionId: 'reg-fuzzy-ru',
    cases: [
      { q: 'выручка за фев 26', expect: [/2026-02-01|2026-02-0|2026-02-2/] },
      { q: 'реализация за ноя 2025', expect: [/2025-11-0|2025-11-3/] },
      { q: 'сравни ноябрь 2025 и 2026 по реализации', expect: [/2026-11-01|2025-11-01|Сравнение/] },
      { q: 'остатки по товарам во всех автоматах', expect: [/Остатки по товарам|Остатки по всем автоматам/] },
      { q: 'все адреса по остаткам', expect: [/Остатки по всем автоматам/] },
      { q: 'расходы за 2025г', expect: [/Расходы за период|2025-01-01|2025-12-31/] },
      { q: 'склад по товарам', expect: [/Склад|стоимости на складе/] },
      { q: 'покажи офлайн список', expect: [/офлайн|оффлайн|онлайн|Статусы/] },
      { q: 'покажи онлайн список', expect: [/онлайн|Статусы/] },
      { q: 'за вчера реализация', expect: [/За период|\\d{4}-\\d{2}-\\d{2}/] },
      { q: 'за сегодня реализация', expect: [/За период|\\d{4}-\\d{2}-\\d{2}/] },
      { q: 'за прошлый месяц реализация', expect: [/За период/] },
      { q: 'по товарам полный список', expect: [/Выручка по товарам/] },
      { q: 'реализация с 01.01.2025 по 31.01.2025', expect: [/2025-01-01/, /2025-01-31/] },
      { q: 'прибыль 2025', expect: [/P&L|2025-01-01|2025-12-31/] },
      { q: 'за весь 2024г', expect: [/2024-01-01|Уточните|нет данных|0,00/] },
      { q: 'сколько нал безнал за 2025', expect: [/Наличные|Безналичные|2025-01-01/] },
      { q: 'остатки на складе в сравнении с остатками в автоматах все', expect: [/Сравнение остатков: склад vs автоматы/] },
      { q: 'остатки на складе в сравнении с остатками в автоматах по продукции полный', expect: [/По продукции/] },
      { q: 'анализ аномалий за март 2026', expect: [/Проверка аномалий|Странных случаев/] }
    ]
  }
];

if (extraPromptsPath && fs.existsSync(extraPromptsPath)) {
  try {
    const payload = JSON.parse(fs.readFileSync(extraPromptsPath, 'utf8'));
    const prompts = Array.isArray(payload?.prompts) ? payload.prompts : Array.isArray(payload) ? payload : [];
    if (prompts.length) {
      suites.push({
        name: 'dynamic_from_logs',
        sessionId: 'reg-dynamic-logs',
        cases: prompts.slice(0, 120).map((q) => ({ q, expect: [/.+/] }))
      });
    }
  } catch (_) {
    // ignore malformed extra prompts file
  }
}

async function ask(q, sessionId) {
  const body = { token, chatInput: q, sessionId };
  for (let attempt = 0; attempt < 3; attempt += 1) {
    try {
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), 12000);
      const r = await fetch(baseUrl, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify(body),
        signal: controller.signal
      });
      clearTimeout(timer);
      let data = null;
      try {
        data = await r.json();
      } catch (_) {
        data = { error: 'non_json_response' };
      }
      return { status: r.status, data };
    } catch (error) {
      if (error && error.name === 'AbortError' && attempt === 2) {
        return {
          status: 598,
          data: { error: 'fetch_timeout' }
        };
      }
      if (attempt === 2) {
        return {
          status: 599,
          data: { error: `fetch_failed:${error.message || 'unknown'}` }
        };
      }
      await new Promise((resolve) => setTimeout(resolve, 300));
    }
  }
  return { status: 599, data: { error: 'fetch_failed' } };
}

(async () => {
  const results = [];
  for (const suite of suites) {
    for (const c of suite.cases) {
      const res = await ask(c.q, suite.sessionId);
      const output = String(res.data?.output || '');
      const hardError = res.status >= 400 || Boolean(res.data?.error) || /HTTP\s*400|Сервис ответа временно недоступен/i.test(output);
      const route = res.data?.meta?.runtimePath || null;
      const tools = res.data?.meta?.selectedTools || [];

      let passed = !hardError;
      let reason = hardError ? `error status=${res.status} message=${res.data?.error || output.slice(0, 120)}` : '';
      if (passed && Array.isArray(c.expect)) {
        for (const pattern of c.expect) {
          if (!pattern.test(output)) {
            passed = false;
            reason = `missing pattern: ${pattern}`;
            break;
          }
        }
      }

      results.push({
        suite: suite.name,
        q: c.q,
        passed,
        reason,
        status: res.status,
        route,
        tools,
        output: output.slice(0, 500)
      });
    }
  }

  const failed = results.filter((x) => !x.passed);
  const summary = {
    total: results.length,
    passed: results.length - failed.length,
    failed: failed.length,
    failedCases: failed
  };

  fs.writeFileSync('/tmp/agent_regression_results.json', JSON.stringify({ summary, results }, null, 2));
  console.log(JSON.stringify(summary, null, 2));
  if (failed.length) process.exit(2);
})();

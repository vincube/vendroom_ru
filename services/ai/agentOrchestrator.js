const fs = require('fs');
const path = require('path');
const runtimeConfig = require('../../config/agentRuntime');
const memoryService = require('../agentMemoryService');
const { executeTool, selectToolsForPrompt } = require('../agentTools');
const { runCliProvider } = require('./providers/cliProvider');
const sessionContextStore = new Map();
const MS_IN_DAY = 24 * 60 * 60 * 1000;
const OUT_OF_SCOPE_MESSAGE = 'Расширенные возможности доступны только по платной подписке. Я работаю только с данными и вопросами вашей организации в Vendroom.';
const COMPANY_DOCS_REFERENCES = [
  '/home/ubuntu/agent_ai_pro/docs/company_profile_and_pricing.md',
  '/home/ubuntu/agent_ai_pro/docs/pricing_rules.md',
  '/home/ubuntu/agent_ai_pro/docs/user_manual.txt',
  '/home/ubuntu/agent_ai_pro/docs/creation_automats_detailed_manual.md',
  '/home/ubuntu/agent_ai_pro/docs/first_start_installation_manual.md'
];

function sanitizeSessionId(raw) {
  const source = typeof raw === 'string' ? raw : '';
  const safe = source.replace(/[^a-zA-Z0-9:_-]/g, '_').slice(0, 96);
  return safe || `sess_${Date.now()}`;
}

function ensureWorkspaceDir(ownerId) {
  const root = runtimeConfig.workspaceRoot || path.join(__dirname, '..', '..', 'data', 'agent-workspaces');
  const ownerDir = path.join(root, String(ownerId));
  fs.mkdirSync(ownerDir, { recursive: true });
  return ownerDir;
}

function serializeMemoryContext(memoryContext) {
  const messages = Array.isArray(memoryContext.messages) ? memoryContext.messages : [];
  const lastMessages = messages.slice(-10).map((message) => ({
    role: message.role,
    content: message.content,
    channel: message.channel,
    at: message.created_at
  }));

  return {
    summary: memoryContext.summary || null,
    highlights: memoryContext.highlights || {},
    lastMessages
  };
}

function buildPrompt({ tenant, chatInput, memoryContext, toolResults }) {
  const instructions = runtimeConfig.openMode
    ? [
        'Ты универсальный ИИ-помощник в режиме открытого общения.',
        'Отвечай естественно и по делу на языке пользователя.',
        `Контекст владельца кабинета owner_id=${tenant.ownerId} доступен через TOOL_RESULTS.`,
        'Если в TOOL_RESULTS есть данные, опирайся на них в первую очередь и не выдумывай цифры.',
        'Типы продаж: 1=Наличные, 2=Безналичные, 3=Кредит, 4=Бонусы, 87/88/89=Ошибки датчика, 90=Лимит времени, 91=Внесено больше, 97/98/99=Ошибки времени.'
      ]
    : [
        'Ты Vendroom Agent для вендингового кабинета.',
        'Строго отвечай только на русском языке.',
        `Текущий owner_id: ${tenant.ownerId}.`,
        'Никогда не используй и не запрашивай данные других owner_id.',
        'Строгий запрет: не искать информацию в интернете и не отвечать на внешние/общие вопросы, не связанные с организацией пользователя.',
        `Если запрос вне области данных организации, отвечай дословно: "${OUT_OF_SCOPE_MESSAGE}"`,
        'Типы продаж: 1=Наличные, 2=Безналичные, 3=Кредит, 4=Бонусы, 87/88/89=Ошибки датчика, 90=Лимит времени, 91=Внесено больше, 97/98/99=Ошибки времени.',
        'Если данных не хватает, честно скажи, каких данных не хватает.',
        'Отвечай структурировано: краткий вывод, затем детали и рекомендации.'
      ];

  return [
    instructions.join('\n'),
    '\n=== MEMORY_CONTEXT ===\n',
    JSON.stringify(memoryContext, null, 2),
    '\n=== TOOL_RESULTS ===\n',
    JSON.stringify(toolResults, null, 2),
    '\n=== USER_MESSAGE ===\n',
    chatInput
  ].join('\n');
}

function isGreeting(text) {
  return /^(привет|здравствуй|здравствуйте|добрый день|добрый вечер|доброе утро|хай|hello|hi)\b/i.test(String(text || '').trim());
}

function isCasualInScopeSmallTalk(text) {
  const t = String(text || '').trim().toLowerCase();
  if (!t) return true;
  return /^(как дела|что умеешь|чем поможешь|спасибо|ок|понял|ясно|да|нет|хорошо|отлично|погнали|поехали|давай)\??$/.test(t);
}

function formatRub(value) {
  const amount = Number(value || 0);
  return new Intl.NumberFormat('ru-RU', {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2
  }).format(amount);
}

function formatSignedRub(value) {
  const amount = Number(value || 0);
  if (amount > 0) return `+${formatRub(amount)}`;
  return formatRub(amount);
}

function formatSignedPercent(value) {
  if (!Number.isFinite(value)) return 'n/a';
  const sign = value > 0 ? '+' : '';
  return `${sign}${value.toFixed(2)}%`;
}

function toIsoUtc(date) {
  return new Date(Date.UTC(date.getUTCFullYear(), date.getUTCMonth(), date.getUTCDate()))
    .toISOString()
    .slice(0, 10);
}

function parseIsoDate(value) {
  if (!value) return null;
  const m = String(value).trim().match(/^(\d{4})-(\d{2})-(\d{2})$/);
  if (!m) return null;
  const year = Number(m[1]);
  const month = Number(m[2]);
  const day = Number(m[3]);
  if (month < 1 || month > 12 || day < 1 || day > 31) return null;
  const d = new Date(Date.UTC(year, month - 1, day));
  if (d.getUTCFullYear() !== year || d.getUTCMonth() !== month - 1 || d.getUTCDate() !== day) return null;
  return d;
}

function shiftIsoDateByDays(isoDate, dayDelta) {
  const source = parseIsoDate(isoDate);
  if (!source) return null;
  const shifted = new Date(source.getTime() + dayDelta * MS_IN_DAY);
  return toIsoUtc(shifted);
}

function shiftIsoDateByYears(isoDate, yearDelta) {
  const source = parseIsoDate(isoDate);
  if (!source) return null;
  const y = source.getUTCFullYear() + yearDelta;
  const m = source.getUTCMonth();
  const d = source.getUTCDate();
  const shifted = new Date(Date.UTC(y, m, d));
  if (shifted.getUTCMonth() !== m) {
    const monthLastDay = new Date(Date.UTC(y, m + 1, 0));
    return toIsoUtc(monthLastDay);
  }
  return toIsoUtc(shifted);
}

function shiftIsoDateByMonths(isoDate, monthDelta) {
  const source = parseIsoDate(isoDate);
  if (!source) return null;
  const sourceYear = source.getUTCFullYear();
  const sourceMonth = source.getUTCMonth();
  const sourceDay = source.getUTCDate();
  const targetMonthIndex = sourceMonth + monthDelta;
  const targetYear = sourceYear + Math.floor(targetMonthIndex / 12);
  const normalizedMonth = ((targetMonthIndex % 12) + 12) % 12;
  const maxDay = new Date(Date.UTC(targetYear, normalizedMonth + 1, 0)).getUTCDate();
  const targetDay = Math.min(sourceDay, maxDay);
  return toIsoUtc(new Date(Date.UTC(targetYear, normalizedMonth, targetDay)));
}

function buildToolFilters(payload = {}) {
  const raw = {
    dateFrom: payload.dateFrom || payload.DateFrom,
    dateTo: payload.dateTo || payload.DateTo,
    machineId: payload.machineId || payload.MachineId,
    productId: payload.productId,
    groupBy: payload.groupBy,
    includeLosses: payload.includeLosses,
    thresholdMinutes: payload.thresholdMinutes,
    quantityLte: payload.quantityLte,
    topProductsLimit: payload.topProductsLimit,
    priceThresholdRub: payload.priceThresholdRub,
    excludedSellTypes: payload.excludedSellTypes
  };
  const filters = {};
  Object.entries(raw).forEach(([key, value]) => {
    if (value !== undefined && value !== null && value !== '') {
      filters[key] = value;
    }
  });
  return filters;
}

function deriveAnomalyFiltersFromChatInput(chatInput) {
  const text = String(chatInput || '').toLowerCase();
  const parsed = {};
  const match = text.match(/(?:менее|ниже|меньше|<)\s*(\d+(?:[.,]\d+)?)\s*(?:р|руб|₽)?/i);
  if (match) {
    const value = Number(String(match[1]).replace(',', '.'));
    if (Number.isFinite(value) && value >= 0) {
      parsed.priceThresholdRub = value;
    }
  }

  const excludedTypes = new Set();
  const exclusionIntent = /(не учитывать|исключить|без учета|без учёта|кроме)/.test(text);
  if (exclusionIntent) {
    const typeMatches = text.matchAll(/тип(?:ы)?\s*=?\s*([0-9,\s]+)/g);
    for (const m of typeMatches) {
      const values = String(m[1] || '')
        .split(/[,\s]+/)
        .map((x) => Number(x))
        .filter((x) => Number.isInteger(x) && x >= 0 && x <= 99);
      values.forEach((v) => excludedTypes.add(v));
    }

    // Support reversed wording: "4 тип", "4, 91 типы"
    const reverseTypeMatches = text.matchAll(/([0-9,\s]+)\s*тип(?:ы)?/g);
    for (const m of reverseTypeMatches) {
      const values = String(m[1] || '')
        .split(/[,\s]+/)
        .map((x) => Number(x))
        .filter((x) => Number.isInteger(x) && x >= 0 && x <= 99);
      values.forEach((v) => excludedTypes.add(v));
    }

    if (/бонус/.test(text)) excludedTypes.add(4);
    if (/кредит/.test(text)) excludedTypes.add(3);
    if (/безнал/.test(text)) excludedTypes.add(2);
    if (/налич/.test(text)) excludedTypes.add(1);
  }
  if (excludedTypes.size) {
    parsed.excludedSellTypes = Array.from(excludedTypes).sort((a, b) => a - b);
  }

  return parsed;
}

function isShortFollowup(text) {
  return /^(а|и|ну|ок|хорошо|тогда)?\s*(по|за|с|на)?\s*(этому|этому же|этому периоду|периоду|товарам|продажам|остаткам|прибыли|расходам|подробно|подробнее|детально|какие позиции|позиции|список)\??$/i.test(String(text || '').trim());
}

function isDetailFollowup(text) {
  return /(подроб|деталь|детально|какие\s+позиц|позици|полный\s+список|список|покажи\s+подробно|выдай\s+подробно|адрес|адреса|на\s+каких\s+адресах|точк|точег)/i.test(String(text || '').trim());
}

function isOrganizationScopedQuery(chatInput, previousContext = null) {
  const text = String(chatInput || '').toLowerCase().trim();
  if (!text) return true;
  if (isGreeting(text)) return true;
  if (isCasualInScopeSmallTalk(text)) return true;

  // Allow "2025" / "2025г." as a period-correction follow-up when previous period exists.
  if (/^\d{4}\s*(г|г\.|год|года)?\.?$/i.test(text) && previousContext?.dateFrom && previousContext?.dateTo) {
    return true;
  }

  // Allow short context follow-ups in existing dialog about cabinet analytics.
  if (previousContext?.lastIntent && text.length <= 80 && isShortFollowup(text)) return true;

  const orgScopeRegex = /(личн(ый|ом)\s+кабинет|кабинет|vendroom|вендрум|сайт|отчет|отчёт|инструкц|продаж|выручк|реализац|прибыл|убыт|расход|склад|остатк|автомат|инвентар|товар|номенклатур|анализ|сверк|аномал|sell_type|тип\s*\d+|дистанц|удаленн|удалённ|выдать\s+товар|команд)/;
  if (orgScopeRegex.test(text)) return true;

  const externalRegex = /(интернет|новост|погод|курс\s+доллар|курс\s+евро|крипт|биткоин|акци|бирж|политик|спорт|футбол|хоккей|баскетбол|песн|рецепт|анекдот|википед|google|гугл|ютуб|youtube|telegram|телеграм|instagram|инстаграм|tiktok|тикток|что происходит в мире|последние новости|сравни страны|история мира)/;
  if (externalRegex.test(text)) return false;

  // Soft mode: unknown but simple/general questions are allowed.
  // Hard reject only for clearly external topics above.
  return true;
}

function applyFollowupYearOverride(chatInput, previousContext) {
  const text = String(chatInput || '').trim();
  const match = text.match(/^(\d{4})\s*(г|г\.|год|года)?\.?$/i);
  if (!match || !previousContext?.dateFrom || !previousContext?.dateTo) return null;
  const year = Number(match[1]);
  if (!Number.isInteger(year) || year < 2000 || year > 2100) return null;

  const from = parseIsoDate(previousContext.dateFrom);
  const to = parseIsoDate(previousContext.dateTo);
  if (!from || !to) return null;

  const fromMonth = from.getUTCMonth();
  const fromDay = from.getUTCDate();
  const toMonth = to.getUTCMonth();
  const toDay = to.getUTCDate();
  const toMonthLastDay = new Date(Date.UTC(year, toMonth + 1, 0)).getUTCDate();
  const targetToDay = Math.min(toDay, toMonthLastDay);
  const fromMonthLastDay = new Date(Date.UTC(year, fromMonth + 1, 0)).getUTCDate();
  const targetFromDay = Math.min(fromDay, fromMonthLastDay);

  return {
    dateFrom: toIsoUtc(new Date(Date.UTC(year, fromMonth, targetFromDay))),
    dateTo: toIsoUtc(new Date(Date.UTC(year, toMonth, targetToDay)))
  };
}

function tryBuildDeterministicOperationalAnswer(chatInput) {
  const text = String(chatInput || '').toLowerCase();
  if (/(дистанц|удаленн|удалённ|как)\s*.*(выдать|выдач).*(товар)|как\s+дистанционно\s+выдать\s+товар/.test(text)) {
    return [
      'Для дистанционной выдачи нужен онлайн-терминал и доступ к управлению автоматом в кабинете.',
      '1. Откройте карточку нужного автомата.',
      '2. Выберите слот/товар и отправьте команду выдачи.',
      '3. Проверьте результат в журнале команд/пакетов.',
      'Если команда не проходит: проверьте связь терминала, токен и права доступа.'
    ].join('\n');
  }

  if (/(новый автомат|купил.*автомат|как.*включить.*автомат|подключить.*автомат|запустить.*автомат)/.test(text)) {
    return [
      'Запуск нового автомата (по регламенту):',
      '1. Проверьте установку после перевозки и включите питание.',
      '2. Подключитесь к панели автомата, задайте цены и выполните тестовый режим/тестовую выдачу.',
      '3. Настройте допустимые ошибки и убедитесь, что колбы не заблокированы.',
      '4. Привяжите установку к личному кабинету Vendroom и дождитесь подтверждения, что она авторизована.',
      '5. В кабинете проверьте онлайн-статус, матрицу товаров, затем выполните тестовую продажу.',
      '6. Убедитесь, что продажа появилась в отчетах и в журналах команд.',
      'Если нужно, дам пошагово именно под ваш этап: подключение, регистрация, матрица, тест.'
    ].join('\n');
  }

  return null;
}

function tryBuildDeterministicCompanyDocsAnswer(chatInput) {
  const text = String(chatInput || '').toLowerCase();
  const countMatch =
    text.match(/(?:на|для)\s*(\d{1,3})\s*автомат/) ||
    text.match(/(\d{1,3})\s*автомат/);
  const automatsCount = countMatch ? Number(countMatch[1]) : null;
  const asksReadyInstallations = /(готов(ых|ые|ая|ую)?\s*(установ|стойк)|готовая\s*стойка|установк[аи]\s+на\s*\d+\s*автомат)/.test(text);
  const asksNeon = /неон/.test(text);

  if (/(о компании|чем занимает|кто вы|что вы делаете|какой у вас продукт)/.test(text)) {
    return [
      'Коротко о компании:',
      'Vendroom модернизирует механические капсульные автоматы в электромеханические системы с удаленным управлением.',
      'Базовая цель: повысить управляемость и монетизацию сети через личный кабинет.',
      'В кабинете доступны: продажи, остатки, операции по автоматам, удаленные команды и аналитика.'
    ].join('\n');
  }

  if (asksReadyInstallations && automatsCount) {
    if (automatsCount === 7) {
      return [
        'Готовая стойка на 7 автоматов (3 больших + 4 маленьких):',
        `Без неона: 99 000 ₽${asksNeon ? ' (по запросу с неоном)' : ''}`,
        'С неоновой подсветкой: 104 000 ₽'
      ].join('\n');
    }
    if (automatsCount === 9) {
      return [
        'Готовая стойка на 9 автоматов (4 больших + 5 маленьких):',
        `Без неона: 120 000 ₽${asksNeon ? ' (по запросу с неоном)' : ''}`,
        'С неоновой подсветкой: 124 000 ₽',
        'Альтернатива (только комплект модернизации + работа по формуле): 81 000 ₽ под ключ.'
      ].join('\n');
    }
    return [
      `Для готовой установки на ${automatsCount} автоматов нужна калькуляция под конфигурацию.`,
      'По стандарту в прайсе фиксированы готовые варианты на 7 и 9 автоматов.',
      'Уточните: с неоном или без, и требуемую компоновку (большие/маленькие автоматы).'
    ].join('\n');
  }

  if (/(цена|стоимость|сколько стоит|комплект|прайс|7 автомат)/.test(text)) {
    if (automatsCount && Number.isFinite(automatsCount)) {
      if (automatsCount < 7) {
        return [
          `Для ${automatsCount} автоматов нужна отдельная калькуляция.`,
          'Нужно посчитать, всё зависит от объёма заказа и конфигурации.',
          'Уточните: неон (да/нет), тип стойки и адрес монтажа.'
        ].join('\n');
      }
      const kit = Math.round((53000 / 7) * automatsCount);
      const work = Math.round((10000 / 7) * automatsCount);
      const turnkey = kit + work;
      return [
        `Расчёт на ${automatsCount} автоматов (пропорционально базовому комплекту 7 автоматов):`,
        `Комплект: (53 000 / 7) × ${automatsCount} = ${formatRub(kit)} ₽`,
        `Работа: (10 000 / 7) × ${automatsCount} = ${formatRub(work)} ₽`,
        `Итого под ключ: ${formatRub(turnkey)} ₽`
      ].join('\n');
    }
    return [
      'Базовый ориентир по прайсу:',
      'Стандартный комплект на 7 автоматов: 53 000 ₽ (без работы).',
      'Работа по модернизации: 10 000 ₽.',
      'Итого под ключ: 63 000 ₽.',
      'Для другого количества автоматов расчет идет пропорционально; при необходимости посчитаю под ваш объем.'
    ].join('\n');
  }

  if (/(где смотреть|как пользоваться|инструкц|личн(ый|ого)\s+кабинет|какие разделы)/.test(text)) {
    return [
      'По личному кабинету Vendroom:',
      'Основные разделы: Dashboard (отчеты), продажи, склад/остатки, создание/редактирование автомата, управление автоматами.',
      'Для операций используйте: журнал движений, прибыльность, расходы, команды терминалу.',
      `Актуальные инструкции берутся из внутренних документов: ${COMPANY_DOCS_REFERENCES.join(', ')}`
    ].join('\n');
  }

  return null;
}

function tryBuildDeterministicSmallTalkAnswer(chatInput) {
  const text = String(chatInput || '').trim().toLowerCase();
  if (!text) return null;

  if (/^(привет|здравствуй|здравствуйте|добрый день|добрый вечер|доброе утро|хай|hello|hi)[!.?]*$/i.test(text)) {
    return 'Привет! Готов помочь по вашему кабинету Vendroom: продажи, прибыль, остатки, аномалии, команды по автоматам.';
  }
  if (/^(как дела|как ты|как сам|что нового)\??$/i.test(text)) {
    return 'Все в порядке. Готов разобрать ваши данные по кабинету или помочь с операциями по автоматам.';
  }
  if (/^(спасибо|благодарю|ок|понял|ясно|хорошо|отлично)[!.?]*$/i.test(text)) {
    return 'Пожалуйста. Продолжим — напишите задачу по кабинету.';
  }
  return null;
}

function tryBuildDeterministicDialogMetaAnswer(chatInput) {
  const text = String(chatInput || '').trim().toLowerCase();
  if (!text) return null;
  const asksHistory = (
    /(истори.*(чата|диалог|переписк)|что\s+я\s+тебе\s+(писал|спрашивал)|мои\s+вопросы|покажи\s+мои\s+сообщения)/.test(text)
    || (
      /(последн|предыдущ|до\s+этого)/.test(text)
      && /(вопрос|сообщени|переписк|чат)/.test(text)
      && /(мои|от\s+меня|к\s+тебе|я\s+просил|я\s+спрашивал|вывел)/.test(text)
    )
  );
  if (asksHistory) {
    return 'В этом режиме я не вывожу историю ваших сообщений. Продолжим по данным кабинета: укажите метрику и период.';
  }
  if (/(контекст.*забыл|забыл.*контекст)/.test(text)) {
    return 'Контекст текущей сессии активен. Уточните, что продолжить: продажи, возвраты, ошибки, склад или прибыль.';
  }
  return null;
}

function hasAnomalyIntent(chatInput) {
  const text = String(chatInput || '').toLowerCase();
  return /(аномал|странн|подозрит|нестандарт|менее\s*\d+|ниже\s*\d+|<\s*\d+|слишком\s*высок|слишком\s*низк|выброс)/.test(text);
}

function hasErrorIntent(chatInput, previousContext = null) {
  const text = String(chatInput || '').toLowerCase();
  if (/(ошибк|невыдач|не выдач|датчик|времени|по времени|sell[_\s-]*type|типы?\s*продаж)/.test(text)) return true;
  if (previousContext?.lastIntent === 'sales_types_breakdown' && isDetailFollowup(text)) return true;
  return false;
}

function parseProductRequestFlags(chatInput) {
  const text = String(chatInput || '').toLowerCase();
  const asksProducts = /(по\s+товар|товар[а-я]*|продукт[а-я]*|ассортимент|позиц|sku|номенклатур)/.test(text);
  const fullList = /((полный|весь)\s+список.*(товар|позиц|ассортимент|номенклатур)|по\s+всем\s+позиц|вс[еяи]+\s+позиц|все\s+товар|всем\s+товар|весь\s+ассортимент|вся\s+номенклатур)/.test(text);
  const topMatch = text.match(/топ[\s-]*(\d{1,3})/i);
  const topN = topMatch ? Math.max(1, Math.min(1000, Number(topMatch[1]))) : null;
  return { asksProducts, fullList, topN };
}

function parseInventoryRequestFlags(chatInput, previousContext = null) {
  const text = String(chatInput || '').toLowerCase();
  const followupFullList = /(выведи|покажи)?\s*(полный|весь)\s+список|по\s+всем\s+позициям|все\s+позиции|по\s+всем\s+адресам|все\s+адреса/.test(text);
  const prevIntent = previousContext?.lastIntent || null;
  const prevInventorySummary = prevIntent === 'inventory_machines';
  const prevInventoryProducts = prevIntent === 'inventory_products_in_machines';
  const asksAddresses = /(адрес|адресам|по\s+адресам|список\s+адресов)/.test(text);

  const asksMachineInventory = /(остатк.*автомат|во всех автоматах|в автоматах|сумм[ауы].*товар.*автомат|на какую сумму.*автомат)/.test(text)
    || asksAddresses
    || (followupFullList && prevInventorySummary);
  const asksProductsInMachines = /(остатк.*по товарам.*автомат|по товарам во всех автоматах|остатки товаров.*автомат)/.test(text)
    || (followupFullList && prevInventoryProducts);
  const fullList = /(полный|весь)\s+список|по\s+всем\s+позициям|все\s+позиции|все\s+автоматы|по\s+всем\s+адресам|все\s+адреса/.test(text)
    || followupFullList;
  const topMatch = text.match(/топ[\s-]*(\d{1,3})/i);
  const topN = topMatch ? Math.max(1, Math.min(1000, Number(topMatch[1]))) : null;

  return {
    asksMachineInventory,
    asksProductsInMachines,
    fullList,
    topN
  };
}

const SENSOR_ERROR_TYPES = [87, 88, 89];
const TIME_ERROR_TYPES = [97, 98, 99];
const SERVICE_WARNING_TYPES = [90, 91];

function sumBreakdownRows(rows, targetTypes, valueKey = 'sale_sum') {
  const target = new Set(targetTypes.map((x) => Number(x)));
  return (Array.isArray(rows) ? rows : []).reduce((acc, row) => {
    const type = Number(row.sell_type || 0);
    if (!target.has(type)) return acc;
    acc.count += Number(row.sale_count || 0);
    acc.sum += Number(row[valueKey] || 0);
    return acc;
  }, { count: 0, sum: 0 });
}

function detectErrorFocus(chatInput, previousContext = null) {
  const text = String(chatInput || '').toLowerCase();
  if (/датчик/.test(text) && !/времени|по времени/.test(text)) return 'sensor';
  if (/времени|по времени/.test(text) && !/датчик/.test(text)) return 'time';
  if (/90|91|служеб/.test(text)) return 'service';
  if (/ошиб/.test(text)) return 'all';
  if (previousContext?.lastIntent === 'sales_types_breakdown' && isDetailFollowup(text)) {
    return previousContext.lastErrorFocus || 'all';
  }
  return previousContext?.lastErrorFocus || null;
}

function parseComparisonMode(chatInput) {
  const text = String(chatInput || '').toLowerCase();
  const asksComparison = /(сравн|снавн|динам|по сравнению|разниц|относительно)/.test(text);
  if (!asksComparison) return null;
  if (/прошлогод|прошлым годом|к прошлому году|аналогичн.*прошл.*год/.test(text)) {
    return 'year_over_year';
  }
  if (/прошл(ый|ым)\s+месяц|предыдущ(ий|им)\s+месяц/.test(text)) {
    return 'prev_month';
  }
  return 'prev_period';
}

function tryBuildDeterministicDateAnswer(chatInput) {
  const text = String(chatInput || '').toLowerCase().trim();
  if (!/(какая\s+сегодня\s+дата|какой\s+сегодня\s+день|какое\s+сегодня\s+число|что\s+сегодня\s+за\s+дата|сегодняшняя\s+дата)/.test(text)) {
    return null;
  }
  const now = new Date();
  const iso = now.toISOString().slice(0, 10);
  return `Сегодня: ${iso}.`;
}

function normalizeYearToken(yearRaw, fallbackYear = null) {
  if (yearRaw === undefined || yearRaw === null || yearRaw === '') {
    return Number.isInteger(fallbackYear) ? fallbackYear : null;
  }
  let year = Number(yearRaw);
  if (!Number.isFinite(year)) return null;
  if (year < 100) year += 2000;
  if (year < 2000 || year > 2100) return null;
  return year;
}

function parseExplicitComparisonPair(chatInput) {
  const text = String(chatInput || '').toLowerCase();
  const monthMap = {
    январ: 0,
    янв: 0,
    феврал: 1,
    фев: 1,
    март: 2,
    мар: 2,
    апрел: 3,
    апр: 3,
    май: 4,
    мая: 4,
    июн: 5,
    июл: 6,
    авг: 7,
    август: 7,
    сен: 8,
    сентябр: 8,
    окт: 9,
    октябр: 9,
    ноя: 10,
    ноябр: 10,
    дек: 11,
    декабр: 11
  };
  const monthKeysRegex = Object.keys(monthMap).join('|');

  const monthYearPair = text.match(
    new RegExp(`(?:^|\\s|[,:;()])(${monthKeysRegex})[а-я]*\\s*(\\d{2,4})\\s*(?:г|г\\.|год|года)?\\s*(?:и|vs|с)\\s*(\\d{2,4})\\s*(?:г|г\\.|год|года)?(?:$|\\s|[,:;()])`, 'i')
  );
  if (monthYearPair) {
    const monthKey = monthYearPair[1];
    const yearA = normalizeYearToken(monthYearPair[2]);
    const yearB = normalizeYearToken(monthYearPair[3]);
    const monthIndex = Object.entries(monthMap).find(([key]) => new RegExp(`^${key}`, 'i').test(monthKey))?.[1];
    if (Number.isInteger(monthIndex) && Number.isInteger(yearA) && Number.isInteger(yearB)) {
      const baseYear = Math.max(yearA, yearB);
      const compareYear = Math.min(yearA, yearB);
      return {
        baseFilters: monthRangeUtc(baseYear, monthIndex, false),
        compareFilters: monthRangeUtc(compareYear, monthIndex, false),
        mode: 'custom_period'
      };
    }
  }

  const monthYearPairWithMonthBoth = text.match(
    new RegExp(`(?:^|\\s|[,:;()])(${monthKeysRegex})[а-я]*\\s*(\\d{2,4})\\s*(?:г|г\\.|год|года)?\\s*(?:и|vs|с)\\s*(${monthKeysRegex})[а-я]*\\s*(\\d{2,4})\\s*(?:г|г\\.|год|года)?(?:$|\\s|[,:;()])`, 'i')
  );
  if (monthYearPairWithMonthBoth) {
    const monthKeyA = monthYearPairWithMonthBoth[1];
    const yearA = normalizeYearToken(monthYearPairWithMonthBoth[2]);
    const monthKeyB = monthYearPairWithMonthBoth[3];
    const yearB = normalizeYearToken(monthYearPairWithMonthBoth[4]);
    const monthIndexA = Object.entries(monthMap).find(([key]) => new RegExp(`^${key}`, 'i').test(monthKeyA))?.[1];
    const monthIndexB = Object.entries(monthMap).find(([key]) => new RegExp(`^${key}`, 'i').test(monthKeyB))?.[1];
    if (
      Number.isInteger(monthIndexA) &&
      Number.isInteger(monthIndexB) &&
      Number.isInteger(yearA) &&
      Number.isInteger(yearB)
    ) {
      const comparePeriod = monthRangeUtc(yearA, monthIndexA, false);
      const basePeriod = monthRangeUtc(yearB, monthIndexB, false);
      return {
        baseFilters: basePeriod,
        compareFilters: comparePeriod,
        mode: 'custom_period'
      };
    }
  }

  const fullYearPair = text.match(/(?:^|\\s|[,:;()])(20\d{2})\s*(?:г|г\.|год|года)?\s*(?:и|vs|с)\s*(20\d{2})\s*(?:г|г\.|год|года)?(?:$|\\s|[,:;()])/i);
  if (fullYearPair) {
    const yearA = Number(fullYearPair[1]);
    const yearB = Number(fullYearPair[2]);
    if (Number.isInteger(yearA) && Number.isInteger(yearB)) {
      const baseYear = Math.max(yearA, yearB);
      const compareYear = Math.min(yearA, yearB);
      return {
        baseFilters: {
          dateFrom: `${baseYear}-01-01`,
          dateTo: `${baseYear}-12-31`
        },
        compareFilters: {
          dateFrom: `${compareYear}-01-01`,
          dateTo: `${compareYear}-12-31`
        },
        mode: 'custom_period'
      };
    }
  }

  return null;
}

function parseExplicitComparisonFilters(chatInput) {
  const text = String(chatInput || '').toLowerCase();
  if (!/(сравн|снавн|по сравнению|разниц|относительно)/.test(text)) return null;

  const monthMap = {
    январ: 0,
    янв: 0,
    феврал: 1,
    фев: 1,
    март: 2,
    мар: 2,
    апрел: 3,
    апр: 3,
    май: 4,
    мая: 4,
    июн: 5,
    июл: 6,
    авг: 7,
    август: 7,
    сен: 8,
    сентябр: 8,
    окт: 9,
    октябр: 9,
    ноя: 10,
    ноябр: 10,
    дек: 11,
    декабр: 11
  };
  const monthKeysRegex = Object.keys(monthMap).join('|');
  const monthYear = text.match(new RegExp(`с\\s+(${monthKeysRegex})[а-я]*\\s*(20\\d{2})\\s*(?:г|г\\.|год|года)?`, 'i'));
  if (monthYear) {
    const monthKey = monthYear[1];
    const year = Number(monthYear[2]);
    const monthIndex = Object.entries(monthMap).find(([key]) => new RegExp(`^${key}`, 'i').test(monthKey))?.[1];
    if (Number.isInteger(monthIndex) && Number.isInteger(year)) {
      return monthRangeUtc(year, monthIndex, false);
    }
  }

  const yearOnly = text.match(/с\s+(?:весь\s+)?(?:год\s*)?(20\d{2})\s*(?:г|г\.|год|года)?/i);
  if (yearOnly) {
    const year = Number(yearOnly[1]);
    if (Number.isInteger(year)) {
      return {
        dateFrom: `${year}-01-01`,
        dateTo: `${year}-12-31`
      };
    }
  }

  return null;
}

function monthRangeUtc(year, monthIndex, clampToToday = false) {
  const start = new Date(Date.UTC(year, monthIndex, 1));
  let end = new Date(Date.UTC(year, monthIndex + 1, 0));
  if (clampToToday) {
    const today = new Date();
    const todayUtc = new Date(Date.UTC(today.getUTCFullYear(), today.getUTCMonth(), today.getUTCDate()));
    if (end.getTime() > todayUtc.getTime()) end = todayUtc;
  }
  return { dateFrom: toIsoUtc(start), dateTo: toIsoUtc(end) };
}

function deriveDateFiltersFromChatInput(chatInput) {
  const rawText = String(chatInput || '').toLowerCase();
  const text = rawText
    .replace(/вечешн|вчершн|вчерашн|вчерш/g, 'вчерашн')
    .replace(/поза?вчер|позовчер|пазавчер/g, 'позавчер');
  const now = new Date();
  const today = now.toISOString().slice(0, 10);
  const currentYear = now.getFullYear();
  const tokenPattern = '(?:\\d{4}-\\d{2}-\\d{2}|\\d{1,2}[./-]\\d{1,2}(?:[./-]\\d{2,4})?)';
  const monthMap = {
    январ: 0,
    янв: 0,
    феврал: 1,
    фев: 1,
    март: 2,
    мар: 2,
    апрел: 3,
    апр: 3,
    май: 4,
    мая: 4,
    июн: 5,
    июл: 6,
    авг: 7,
    август: 7,
    сен: 8,
    сентябр: 8,
    окт: 9,
    октябр: 9,
    ноя: 10,
    ноябр: 10,
    дек: 11,
    декабр: 11
  };

  function toIsoFromParts(dayRaw, monthRaw, yearRaw) {
    const day = Number(dayRaw);
    const month = Number(monthRaw);
    let year = Number(yearRaw);
    if (!Number.isFinite(day) || !Number.isFinite(month)) return null;
    if (!Number.isFinite(year)) year = currentYear;
    if (year < 100) year += 2000;
    if (month < 1 || month > 12 || day < 1 || day > 31) return null;
    const d = new Date(Date.UTC(year, month - 1, day));
    if (d.getUTCFullYear() !== year || d.getUTCMonth() !== (month - 1) || d.getUTCDate() !== day) return null;
    return d.toISOString().slice(0, 10);
  }

  function parseRuDateToken(token) {
    const source = String(token || '').trim();
    const iso = source.match(/^(\d{4})-(\d{2})-(\d{2})$/);
    if (iso) return toIsoFromParts(iso[3], iso[2], iso[1]);
    const m = source.match(/^(\d{1,2})[./-](\d{1,2})(?:[./-](\d{2,4}))?$/);
    if (m) return toIsoFromParts(m[1], m[2], m[3]);
    return null;
  }

  function parseRuDateTokenWithFallbackYear(token, fallbackYear) {
    const source = String(token || '').trim();
    const m = source.match(/^(\d{1,2})[./-](\d{1,2})(?:[./-](\d{2,4}))?$/);
    if (!m) return parseRuDateToken(source);
    const resolvedYear = m[3] || String(fallbackYear || '');
    return toIsoFromParts(m[1], m[2], resolvedYear);
  }

  // Range like: "за 01.02-15.02.2026" or "01.02.2026-15.02.2026"
  const compactRangeMatch = text.match(
    /(?:^|\s)(?:за|с)?\s*(\d{1,2}[./-]\d{1,2}(?:[./-]\d{2,4})?)\s*[-–—]\s*(\d{1,2}[./-]\d{1,2}(?:[./-]\d{2,4})?)(?=$|\s|[,:;.!?])/i
  );
  if (compactRangeMatch) {
    const leftRaw = compactRangeMatch[1];
    const rightRaw = compactRangeMatch[2];
    const rightYearMatch = String(rightRaw).match(/[./-](\d{2,4})$/);
    const fallbackYear = rightYearMatch ? normalizeYearToken(rightYearMatch[1], currentYear) : currentYear;

    const from = parseRuDateTokenWithFallbackYear(leftRaw, fallbackYear);
    const to = parseRuDateTokenWithFallbackYear(rightRaw, fallbackYear);
    if (from && to) {
      const fromDate = parseIsoDate(from);
      const toDate = parseIsoDate(to);
      if (fromDate && toDate) {
        if (fromDate.getTime() <= toDate.getTime()) return { dateFrom: from, dateTo: to };
        return { dateFrom: to, dateTo: from };
      }
    }
  }

  const rangeRegex = new RegExp(`(?:\\bс\\b|\\bза\\b)?\\s*(${tokenPattern})\\s*по\\s*(${tokenPattern})`, 'i');
  const rangeMatch = text.match(rangeRegex);
  if (rangeMatch) {
    const from = parseRuDateToken(rangeMatch[1]);
    const to = parseRuDateToken(rangeMatch[2]);
    if (from && to) {
      return { dateFrom: from, dateTo: to };
    }
  }

  const singleDateRegex = new RegExp(`(?:за|на)\\s*(${tokenPattern})(?=$|\\s|[,:;.!?])`, 'i');
  const singleDateMatch = text.match(singleDateRegex);
  if (singleDateMatch) {
    const day = parseRuDateToken(singleDateMatch[1]);
    if (day) return { dateFrom: day, dateTo: day };
  }

  const monthKeysRegex = Object.keys(monthMap).join('|');
  const monthMatchWithPrep = text.match(new RegExp(`(?:за|в|по|с)\\s+(${monthKeysRegex})[а-я]*\\s*(\\d{2,4})?\\s*(?:г|г\\.|год|года)?`, 'i'));
  const monthMatchLoose = text.match(new RegExp(`(?:^|\\s|[,:;()])(${monthKeysRegex})[а-я]*\\s*(\\d{2,4})?\\s*(?:г|г\\.|год|года)?(?:$|\\s|[,:;()])`, 'i'));
  const monthMatch = monthMatchWithPrep || monthMatchLoose;
  if (monthMatch) {
    const monthKey = monthMatch[1];
    const year = normalizeYearToken(monthMatch[2], currentYear);
    const monthIndex = Object.entries(monthMap).find(([key]) => new RegExp(`^${key}`, 'i').test(monthKey))?.[1];
    if (Number.isInteger(monthIndex) && Number.isInteger(year)) {
      const isCurrentMonth = year === now.getFullYear() && monthIndex === now.getMonth();
      return monthRangeUtc(year, monthIndex, isCurrentMonth);
    }
  }

  if (/(с\s*)?начала года|с января|за год|в этом году/.test(text)) {
    return {
      dateFrom: `${now.getFullYear()}-01-01`,
      dateTo: today
    };
  }

  if (/этот месяц|текущ[ийего]+\s+месяц/.test(text)) {
    return monthRangeUtc(now.getFullYear(), now.getMonth(), true);
  }

  if (/прошл(ый|ого)\s+месяц/.test(text)) {
    const prevMonthDate = new Date(Date.UTC(now.getFullYear(), now.getMonth() - 1, 15));
    return monthRangeUtc(prevMonthDate.getUTCFullYear(), prevMonthDate.getUTCMonth(), false);
  }

  if (/за сегодня|сегодня/.test(text)) {
    return { dateFrom: today, dateTo: today };
  }

  if (/(вчера|вчераш).*(позавчер)|(позавчер).*(вчера|вчераш)/.test(text)) {
    const d = new Date(now.getTime() - 24 * 60 * 60 * 1000);
    const y = d.toISOString().slice(0, 10);
    return { dateFrom: y, dateTo: y };
  }

  if (/позавчер/.test(text)) {
    const d = new Date(now.getTime() - 2 * 24 * 60 * 60 * 1000);
    const y = d.toISOString().slice(0, 10);
    return { dateFrom: y, dateTo: y };
  }

  if (/за вчера|вчера|вчераш/.test(text)) {
    const d = new Date(now.getTime() - 24 * 60 * 60 * 1000);
    const y = d.toISOString().slice(0, 10);
    return { dateFrom: y, dateTo: y };
  }

  if (/за неделю|за 7 дн|последн(?:юю|ие) неделю/.test(text)) {
    const d = new Date(now.getTime() - 7 * 24 * 60 * 60 * 1000);
    return { dateFrom: d.toISOString().slice(0, 10), dateTo: today };
  }

  if (/за месяц|последн(?:ий|ие) месяц|30 дн/.test(text)) {
    const d = new Date(now.getTime() - 30 * 24 * 60 * 60 * 1000);
    return { dateFrom: d.toISOString().slice(0, 10), dateTo: today };
  }

  const fullYearMatch = text.match(/(?:^|\b)за\s*(?:весь\s+)?(?:год\s*)?(20\d{2})\s*(?:г|г\.|год|года)?\b/i);
  if (fullYearMatch) {
    const year = Number(fullYearMatch[1]);
    if (Number.isInteger(year)) {
      return {
        dateFrom: `${year}-01-01`,
        dateTo: `${year}-12-31`
      };
    }
  }

  const yearOnlyMatch = text.match(/^\s*(20\d{2})\s*(?:г|г\.|год|года)?\s*\.?\s*$/i);
  if (yearOnlyMatch) {
    const year = Number(yearOnlyMatch[1]);
    if (Number.isInteger(year)) {
      return {
        dateFrom: `${year}-01-01`,
        dateTo: `${year}-12-31`
      };
    }
  }

  return {};
}

function buildComparisonFilters(baseFilters, mode) {
  const from = baseFilters.dateFrom;
  const to = baseFilters.dateTo;
  if (!from || !to) return null;

  if (mode === 'year_over_year') {
    return {
      dateFrom: shiftIsoDateByYears(from, -1),
      dateTo: shiftIsoDateByYears(to, -1)
    };
  }

  if (mode === 'prev_month') {
    return {
      dateFrom: shiftIsoDateByMonths(from, -1),
      dateTo: shiftIsoDateByMonths(to, -1)
    };
  }

  const fromDate = parseIsoDate(from);
  const toDate = parseIsoDate(to);
  if (!fromDate || !toDate) return null;
  const spanDays = Math.round((toDate.getTime() - fromDate.getTime()) / MS_IN_DAY) + 1;
  const prevTo = shiftIsoDateByDays(from, -1);
  const prevFrom = shiftIsoDateByDays(prevTo, -(spanDays - 1));
  return { dateFrom: prevFrom, dateTo: prevTo };
}

function comparisonLabel(mode) {
  if (mode === 'year_over_year') return 'аналогичный период прошлого года';
  if (mode === 'prev_month') return 'прошлый месяц';
  if (mode === 'custom_period') return 'указанный период';
  return 'предыдущий период';
}

function diffWithPercent(currentValue, previousValue) {
  const current = Number(currentValue || 0);
  const previous = Number(previousValue || 0);
  const delta = current - previous;
  if (Math.abs(previous) < 0.00001) {
    return { current, previous, delta, percent: null };
  }
  return {
    current,
    previous,
    delta,
    percent: (delta / previous) * 100
  };
}

function tryBuildDeterministicSalesAnswer({ chatInput, filters, tooling, explicitPeriod, comparison, previousContext }) {
  const text = String(chatInput || '').toLowerCase();
  if (hasAnomalyIntent(chatInput)) return null;
  if (/(склад|на складе|warehouse)/.test(text)) return null;
  const asksInventoryValue = /(остатк.*автомат|во всех автоматах|в автоматах|сумм[ауы].*товар.*автомат|на какую сумму.*автомат)/.test(text);
  if (asksInventoryValue) return null;
  const asksForSalesAmount = /(реализац|выручк|сколько.*(продаж|реализац|выручк)|оборот)/.test(text);
  const asksImplicitSales = /(с начала года|за период|за месяц|за неделю|за вчера|за сегодня|вчера|сегодня|позавчер|вчераш|а за\b|а с\b)/.test(text)
    && !/(прибыл|убыт|расход|затрат|склад|остатк.*автомат|возврат|refund|ошибк|датчик|времени)/.test(text);
  const asksPaymentSplit = /(налич|безнал|способ.*оплат|оплат[аы])/i.test(text);
  const asksOnlyPayments = /только.*(нал|безнал)|^(нал|безнал)\s*\+\s*(нал|безнал)|нал\s*и\s*безнал/.test(text);
  const asksByDateShortcut = /(?:за|на|с)\s*(?:\d{4}-\d{2}-\d{2}|\d{1,2}[./-]\d{1,2}(?:[./-]\d{2,4})?)(?:\s*по\s*(?:\d{4}-\d{2}-\d{2}|\d{1,2}[./-]\d{1,2}(?:[./-]\d{2,4})?))?/.test(text);
  const asksComparisonOnly = /(сравн|по сравнению|разниц|относительно)/.test(text);
  const prevWasSalesIntent = /sales/.test(String(previousContext?.lastIntent || ''));
  const asksRelativeFollowup = prevWasSalesIntent && /(сегодня|вчера|вчераш|позавчер|значит|а\s+вчера|а\s+сегодня)/.test(text);
  const asksYearOnlyPeriod = /^\s*20\d{2}\s*(г|г\.|год|года)?\s*\.?\s*$/.test(text);
  const asksPeriodOnlyContinuation = explicitPeriod && prevWasSalesIntent && text.length <= 80
    && !/(прибыл|убыт|расход|склад|остатк|аномал|ошибк|возврат|товар)/.test(text);
  const productFlags = parseProductRequestFlags(chatInput);
  const asksProducts = productFlags.asksProducts || productFlags.fullList;
  const comparisonContinuation = asksComparisonOnly && Boolean(comparison) && prevWasSalesIntent;
  if (
    !asksForSalesAmount &&
    !asksByDateShortcut &&
    !asksProducts &&
    !asksImplicitSales &&
    !asksPaymentSplit &&
    !asksRelativeFollowup &&
    !asksYearOnlyPeriod &&
    !comparisonContinuation &&
    !asksPeriodOnlyContinuation
  ) return null;
  if (!tooling.selectedTools.includes('sales')) return null;

  const sales = tooling.results.sales;
  const totals = sales && sales.totals ? sales.totals : null;
  if (!totals) return null;

  const dateFrom = sales.period?.dateFrom || filters.dateFrom || null;
  const dateTo = sales.period?.dateTo || filters.dateTo || null;
  const hasPeriod = Boolean(dateFrom && dateTo);
  if (!hasPeriod) {
    return 'Уточните период, например: "реализация с 01.01.2026 по 28.02.2026".';
  }
  if (!explicitPeriod && !asksProducts && !asksOnlyPayments) {
    return 'Уточните период, например: "реализация с 01.01.2026 по 28.02.2026".';
  }

  if (asksProducts) {
    const topProducts = Array.isArray(sales.topProducts) ? sales.topProducts : [];
    if (!topProducts.length) {
      return `За период ${dateFrom} — ${dateTo} нет данных по товарам.`;
    }
    const lines = [
      `Выручка по товарам за период ${dateFrom} — ${dateTo}:`
    ];
    const limit = productFlags.fullList ? topProducts.length : (productFlags.topN || 15);
    topProducts.slice(0, limit).forEach((item, index) => {
      lines.push(`${index + 1}. ${item.name}: ${formatRub(item.sum)} ₽ (шт: ${Number(item.quantity || 0)})`);
    });
    return lines.join('\n');
  }

  const total = Number(totals.revenue || 0);
  const cash = Number(totals.cash || 0);
  const cashless = Number(totals.cashless || 0);
  const txCount = Number(totals.count?.total || 0);
  const cashCount = Number(totals.count?.cash || 0);
  const cashlessCount = Number(totals.count?.cashless || 0);
  const lines = [`За период ${dateFrom} — ${dateTo}:`];
  if (asksOnlyPayments) {
    lines.push(`- Наличные: ${formatRub(cash)} ₽`);
    lines.push(`- Безналичные: ${formatRub(cashless)} ₽`);
  } else {
    lines.push(`- Реализация (выручка): ${formatRub(total)} ₽`);
    lines.push(`- Наличные: ${formatRub(cash)} ₽`);
    lines.push(`- Безналичные: ${formatRub(cashless)} ₽`);
    lines.push(`- Количество продаж: ${txCount}`);
  }
  if (asksPaymentSplit && txCount > 0) {
    const cashPct = txCount > 0 ? (cashCount / txCount) * 100 : 0;
    const cashlessPct = txCount > 0 ? (cashlessCount / txCount) * 100 : 0;
    lines.push(`- Доля оплат: нал ${cashCount} (${cashPct.toFixed(2)}%), безнал ${cashlessCount} (${cashlessPct.toFixed(2)}%)`);
  }

  if (comparison && comparison.sales && comparison.mode) {
    const prevTotals = comparison.sales.totals || {};
    const period = comparison.sales.period || {};
    const revDiff = diffWithPercent(total, Number(prevTotals.revenue || 0));
    const txDiff = diffWithPercent(txCount, Number(prevTotals.count?.total || 0));
    lines.push('');
    lines.push(`Сравнение с периодом ${period.dateFrom} — ${period.dateTo} (${comparisonLabel(comparison.mode)}):`);
    lines.push(`- Выручка: ${formatRub(Number(prevTotals.revenue || 0))} ₽`);
    lines.push(`- Изменение выручки: ${formatSignedRub(revDiff.delta)} ₽ (${formatSignedPercent(revDiff.percent)})`);
    lines.push(`- Изменение количества продаж: ${txDiff.delta > 0 ? '+' : ''}${txDiff.delta} (${formatSignedPercent(txDiff.percent)})`);
  }

  return lines.join('\n');
}

function tryBuildSalesMathFollowupAnswer({ chatInput, previousContext }) {
  const text = String(chatInput || '').toLowerCase().trim();
  const asksCashPlusCashless = /(сколько\s+будет|посчитай|сумм|итог).*(нал|безнал)|нал\s*\+\s*безнал|безнал\s*\+\s*нал/.test(text);
  if (!asksCashPlusCashless) return null;

  const totals = previousContext?.lastSalesTotals;
  if (!totals) return null;

  const cash = Number(totals.cash || 0);
  const cashless = Number(totals.cashless || 0);
  const revenue = Number(totals.revenue || 0);
  const sum = cash + cashless;
  const diff = revenue - sum;
  const dateFrom = previousContext?.dateFrom || null;
  const dateTo = previousContext?.dateTo || null;
  const periodLabel = (dateFrom && dateTo) ? `за период ${dateFrom} — ${dateTo}` : 'за последний выбранный период';

  const lines = [
    `Сумма нал + безнал ${periodLabel}:`,
    `- Наличные: ${formatRub(cash)} ₽`,
    `- Безналичные: ${formatRub(cashless)} ₽`,
    `- Итого (нал + безнал): ${formatRub(sum)} ₽`
  ];

  if (Math.abs(diff) > 0.009) {
    lines.push(`- Разница с общей выручкой: ${formatSignedRub(diff)} ₽`);
    lines.push('Разница обычно формируется из других типов продаж (например, кредит/бонусы/служебные типы).');
  }

  return lines.join('\n');
}

function tryBuildDeterministicProfitabilityAnswer({ chatInput, filters, tooling, explicitPeriod, comparison, previousContext }) {
  const text = String(chatInput || '').toLowerCase();
  const asksProfit = /(прибыл|убыт|марж|рентаб|profit|p&l|pnl)/.test(text);
  const prevWasProfitIntent = String(previousContext?.lastIntent || '') === 'profitability';
  const asksPeriodOnlyContinuation = explicitPeriod && prevWasProfitIntent && text.length <= 80
    && !/(продаж|выручк|реализац|склад|остатк|аномал|товар|номенклатур|адрес|налич|безнал|оплат)/.test(text);
  if (!asksProfit && !asksPeriodOnlyContinuation) return null;
  if (!tooling.selectedTools.includes('profitability')) return null;
  const profitability = tooling.results.profitability;
  const summary = profitability && profitability.summary ? profitability.summary : null;
  if (!summary) return null;
  const dateFrom = profitability.period?.dateFrom || filters.dateFrom || null;
  const dateTo = profitability.period?.dateTo || filters.dateTo || null;
  if (!(dateFrom && dateTo) || !explicitPeriod) {
    return 'Уточните период, например: "прибыль с 01.02.2026 по 29.02.2026".';
  }

  const expenses = Number(profitability.expenses || 0);
  const grossProfit = Number(summary.profit || 0);
  const netProfit = grossProfit - expenses;
  const profitLabel = netProfit >= 0 ? 'Чистая прибыль' : 'Чистый убыток';
  const lines = [
    `P&L за период ${dateFrom} — ${dateTo}:`,
    `- Выручка: ${formatRub(summary.revenue)} ₽`,
    `- Себестоимость: ${formatRub(summary.cost)} ₽`,
    `- Валовая прибыль: ${formatRub(grossProfit)} ₽`,
    `- Расходы: ${formatRub(expenses)} ₽`,
    `- ${profitLabel}: ${formatRub(Math.abs(netProfit))} ₽`
  ];

  if (comparison && comparison.profitability && comparison.mode) {
    const prevSummary = comparison.profitability.summary || {};
    const prevExpenses = Number(comparison.profitability.expenses || 0);
    const prevNet = Number(prevSummary.profit || 0) - prevExpenses;
    const period = comparison.profitability.period || {};
    const diff = diffWithPercent(netProfit, prevNet);
    lines.push('');
    lines.push(`Сравнение с периодом ${period.dateFrom} — ${period.dateTo} (${comparisonLabel(comparison.mode)}):`);
    lines.push(`- Чистый результат: ${formatRub(prevNet)} ₽`);
    lines.push(`- Изменение: ${formatSignedRub(diff.delta)} ₽ (${formatSignedPercent(diff.percent)})`);
  }

  return lines.join('\n');
}

function tryBuildDeterministicExpensesAnswer({ chatInput, filters, tooling, explicitPeriod, comparison }) {
  const text = String(chatInput || '').toLowerCase();
  if (!/(расход|затрат|траты|expense)/.test(text)) return null;
  if (!tooling.selectedTools.includes('expenses')) return null;
  const expenses = tooling.results.expenses;
  if (!expenses || Number.isNaN(Number(expenses.total))) return null;
  const dateFrom = expenses.period?.dateFrom || filters.dateFrom || null;
  const dateTo = expenses.period?.dateTo || filters.dateTo || null;
  if (!(dateFrom && dateTo) || !explicitPeriod) {
    return 'Уточните период, например: "расходы с 01.02.2026 по 29.02.2026".';
  }
  const lines = [
    `Расходы за период ${dateFrom} — ${dateTo}:`,
    `- Всего расходов: ${formatRub(expenses.total)} ₽`
  ];
  const categories = Array.isArray(expenses.categories) ? expenses.categories : [];
  if (categories.length) {
    lines.push('- Топ категорий:');
    categories
      .sort((a, b) => Number(b.sum || 0) - Number(a.sum || 0))
      .slice(0, 5)
      .forEach((item, idx) => {
        lines.push(`  ${idx + 1}. ${item.name}: ${formatRub(item.sum)} ₽`);
      });
  }
  if (comparison && comparison.expenses && comparison.mode) {
    const prevTotal = Number(comparison.expenses.total || 0);
    const period = comparison.expenses.period || {};
    const diff = diffWithPercent(Number(expenses.total || 0), prevTotal);
    lines.push('');
    lines.push(`Сравнение с периодом ${period.dateFrom} — ${period.dateTo} (${comparisonLabel(comparison.mode)}):`);
    lines.push(`- Расходы: ${formatRub(prevTotal)} ₽`);
    lines.push(`- Изменение: ${formatSignedRub(diff.delta)} ₽ (${formatSignedPercent(diff.percent)})`);
  }
  return lines.join('\n');
}

function tryBuildDeterministicIncassationsAnswer({ chatInput, tooling, explicitPeriod }) {
  const text = String(chatInput || '').toLowerCase();
  if (!/(инкасс|incass)/.test(text)) return null;
  if (!tooling.selectedTools.includes('incassations')) return null;
  const data = tooling.results.incassations;
  if (!data || Number.isNaN(Number(data.total))) return null;
  const dateFrom = data.period?.dateFrom || null;
  const dateTo = data.period?.dateTo || null;
  if (!(dateFrom && dateTo) || !explicitPeriod) {
    return 'Уточните период, например: "инкассации за ноябрь 2025".';
  }

  const lines = [
    `Инкассации за период ${dateFrom} — ${dateTo}:`,
    `- Всего операций: ${Number(data.total || 0)}`
  ];

  const byMachine = Array.isArray(data.byMachine) ? data.byMachine : [];
  if (byMachine.length) {
    lines.push('- Топ автоматов по числу инкассаций:');
    byMachine.slice(0, 10).forEach((row, idx) => {
      lines.push(`  ${idx + 1}. ${row.machine}: ${Number(row.count || 0)} (последняя: ${row.lastIncassationTime || 'n/a'})`);
    });
  }

  return lines.join('\n');
}

function tryBuildDeterministicWarehouseAnswer({ chatInput, tooling }) {
  const text = String(chatInput || '').toLowerCase();
  if (!/(склад|остатк.*склад|стоимост.*склад|warehouse)/.test(text)) return null;
  if (!tooling.selectedTools.includes('warehouse')) return null;
  const warehouse = tooling.results.warehouse;
  if (!warehouse || Number.isNaN(Number(warehouse.totalValue))) return null;
  const lines = [
    'Склад (текущее состояние):',
    `- Общая стоимость: ${formatRub(warehouse.totalValue)} ₽`,
    `- Количество единиц: ${Number(warehouse.totalUnits || 0)}`
  ];
  const products = Array.isArray(warehouse.products) ? warehouse.products : [];
  if (products.length) {
    lines.push('- Топ по стоимости на складе:');
    products
      .sort((a, b) => Number(b.value || 0) - Number(a.value || 0))
      .slice(0, 5)
      .forEach((item, idx) => {
        lines.push(`  ${idx + 1}. ${item.name}: ${formatRub(item.value)} ₽ (шт: ${Number(item.quantity || 0)})`);
      });
  }
  return lines.join('\n');
}

function tryBuildDeterministicInventoryMachinesAnswer({ chatInput, tooling, previousContext }) {
  const flags = parseInventoryRequestFlags(chatInput, previousContext);
  if (!flags.asksMachineInventory && !flags.asksProductsInMachines) {
    return null;
  }
  if (!tooling.selectedTools.includes('inventory_machines')) return null;
  const data = tooling.results.inventory_machines;
  if (!data || Number.isNaN(Number(data.totalValue))) return null;
  const totalValue = Number(data.totalValue || 0);
  const totalQuantity = Number(data.totalQuantity || 0);
  const machineCount = Number(data.machineCount || 0);
  const lines = [
    'Остатки по всем автоматам (текущее состояние):',
    `- Общая стоимость товара: ${formatRub(totalValue)} ₽`,
    `- Общее количество единиц: ${totalQuantity}`,
    `- Количество автоматов: ${machineCount}`
  ];
  const machines = Array.isArray(data.machines) ? data.machines.slice() : [];
  if (flags.asksProductsInMachines) {
    const productAgg = new Map();
    machines.forEach((machine) => {
      const productRows = Array.isArray(machine.products) ? machine.products : [];
      productRows.forEach((row) => {
        const name = String(row.product_name || 'Товар');
        const qty = Number(row.quantity || 0);
        const price = Number(row.price || 0);
        const value = qty * price;
        const current = productAgg.get(name) || { name, quantity: 0, value: 0 };
        current.quantity += qty;
        current.value += value;
        productAgg.set(name, current);
      });
    });
    const list = Array.from(productAgg.values())
      .sort((a, b) => Number(b.value || 0) - Number(a.value || 0));
    const limit = flags.fullList ? list.length : (flags.topN || 20);
    lines.push(`- Остатки по товарам во всех автоматах (${flags.fullList ? 'полный список' : `топ ${limit}`}):`);
    list.slice(0, limit).forEach((row, idx) => {
      lines.push(`  ${idx + 1}. ${row.name}: ${formatRub(row.value)} ₽ (шт: ${Number(row.quantity || 0)})`);
    });
    return lines.join('\n');
  }

  if (machines.length) {
    const sorted = machines.sort((a, b) => Number(b.value || 0) - Number(a.value || 0));
    const limit = flags.fullList ? sorted.length : (flags.topN || 10);
    lines.push(flags.fullList ? '- Полный список автоматов по стоимости остатков:' : '- Топ автоматов по стоимости остатков:');
    sorted.slice(0, limit).forEach((m, idx) => {
      const label = m.address || m.name || `Автомат ${m.machineId}`;
      lines.push(`  ${idx + 1}. ${label}: ${formatRub(m.value)} ₽ (шт: ${Number(m.quantity || 0)})`);
    });
  }
  return lines.join('\n');
}

function tryBuildDeterministicMachineStatusAnswer({ chatInput, tooling }) {
  const text = String(chatInput || '').toLowerCase();
  const statusIntent = /(статус.*автомат|автомат.*статус|какие.*(онлайн|офлайн)|покажи.*(онлайн|офлайн)|оффлайн|офлайн|онлайн|терминал.*(онлайн|оффлайн|офлайн)|machine.*status)/.test(text);
  if (!statusIntent && !tooling.selectedTools.includes('machine_status')) {
    return null;
  }
  if (!tooling.selectedTools.includes('machine_status')) return null;
  const data = tooling.results.machine_status;
  if (data && data.error) {
    return `Не удалось получить статусы автоматов: ${data.error}`;
  }
  if (!data || Number.isNaN(Number(data.total))) return null;

  const total = Number(data.total || 0);
  const online = Number(data.online || 0);
  const offline = Number(data.offline || 0);
  const statuses = Array.isArray(data.statuses) ? data.statuses : [];

  const lines = [
    'Статусы автоматов:',
    `- Всего: ${total}`,
    `- Онлайн: ${online}`,
    `- Оффлайн: ${offline}`
  ];

  const asksOnlyOffline = /(только\s+оф+лайн|какие\s+оф+лайн|список\s+оф+лайн)/.test(text);
  const asksOnlyOnline = /(только\s+онлайн|какие\s+онлайн|список\s+онлайн)/.test(text);
  let list = statuses;
  if (asksOnlyOffline) {
    list = statuses.filter((row) => String(row.status || '').toLowerCase() === 'offline');
    lines.push('- Список оффлайн автоматов:');
  } else if (asksOnlyOnline) {
    list = statuses.filter((row) => String(row.status || '').toLowerCase() === 'online');
    lines.push('- Список онлайн автоматов:');
  } else {
    lines.push('- Проблемные (оффлайн) автоматы:');
    list = statuses.filter((row) => String(row.status || '').toLowerCase() === 'offline');
  }

  if (!list.length) {
    lines.push('  Нет записей по выбранному фильтру.');
    return lines.join('\n');
  }

  const limit = /все|полный/.test(text) ? list.length : 20;
  list.slice(0, limit).forEach((row, idx) => {
    const label = row.address || row.name || `Автомат ${row.machineId}`;
    const stamp = row.lastOnlineTime || row.lastPacketTime || row.lastSaleTime || 'n/a';
    lines.push(`  ${idx + 1}. ${label} — ${row.status} (последняя активность: ${stamp})`);
  });
  return lines.join('\n');
}

function hasWarehouseVsMachinesComparisonIntent(chatInput) {
  const text = String(chatInput || '').toLowerCase();
  const asksComparison = /(сравн|в сравнении|по сравнению|сопостав|разниц|относительно)/.test(text);
  const asksWarehouse = /(склад|остатк.*склад|на складе|warehouse)/.test(text);
  const asksMachines = /(остатк.*автомат|в автоматах|автоматах|по автоматам|inventory)/.test(text);
  return asksComparison && asksWarehouse && asksMachines;
}

function tryBuildDeterministicWarehouseVsMachinesAnswer({ chatInput, tooling }) {
  if (!hasWarehouseVsMachinesComparisonIntent(chatInput)) return null;
  if (!tooling.selectedTools.includes('warehouse')) return null;
  if (!tooling.selectedTools.includes('inventory_machines')) return null;

  const warehouse = tooling.results.warehouse;
  const machines = tooling.results.inventory_machines;
  if (!warehouse || !machines) return null;

  const warehouseValue = Number(warehouse.totalValue || 0);
  const warehouseUnits = Number(warehouse.totalUnits || 0);
  const machinesValue = Number(machines.totalValue || 0);
  const machinesUnits = Number(machines.totalQuantity || 0);

  const lines = [
    'Сравнение остатков: склад vs автоматы (текущее состояние):',
    `- Склад: ${formatRub(warehouseValue)} ₽, шт: ${warehouseUnits}`,
    `- Автоматы: ${formatRub(machinesValue)} ₽, шт: ${machinesUnits}`,
    `- Разница (автоматы - склад): ${formatSignedRub(machinesValue - warehouseValue)} ₽, шт: ${machinesUnits - warehouseUnits}`
  ];

  const text = String(chatInput || '').toLowerCase();
  const asksByProducts = /(по продукц|по товарам|по номенклатур|по sku)/.test(text);
  if (!asksByProducts) return lines.join('\n');

  const warehouseByName = new Map();
  const warehouseProducts = Array.isArray(warehouse.products) ? warehouse.products : [];
  warehouseProducts.forEach((row) => {
    const name = String(row.name || 'Товар').trim();
    const key = name.toLowerCase();
    const qty = Number(row.quantity || 0);
    const value = Number(row.value || 0);
    const prev = warehouseByName.get(key) || { name, quantity: 0, value: 0 };
    prev.quantity += qty;
    prev.value += value;
    warehouseByName.set(key, prev);
  });

  const machinesByName = new Map();
  const machineRows = Array.isArray(machines.machines) ? machines.machines : [];
  machineRows.forEach((machine) => {
    const products = Array.isArray(machine.products) ? machine.products : [];
    products.forEach((row) => {
      const name = String(row.product_name || 'Товар').trim();
      const key = name.toLowerCase();
      const qty = Number(row.quantity || 0);
      const price = Number(row.price || 0);
      const value = qty * price;
      const prev = machinesByName.get(key) || { name, quantity: 0, value: 0 };
      prev.quantity += qty;
      prev.value += value;
      machinesByName.set(key, prev);
    });
  });

  const allKeys = new Set([...warehouseByName.keys(), ...machinesByName.keys()]);
  const rows = Array.from(allKeys).map((key) => {
    const wh = warehouseByName.get(key) || { name: key, quantity: 0, value: 0 };
    const mc = machinesByName.get(key) || { name: wh.name, quantity: 0, value: 0 };
    return {
      name: wh.name || mc.name || 'Товар',
      warehouseQty: Number(wh.quantity || 0),
      warehouseValue: Number(wh.value || 0),
      machinesQty: Number(mc.quantity || 0),
      machinesValue: Number(mc.value || 0),
      diffQty: Number(mc.quantity || 0) - Number(wh.quantity || 0),
      diffValue: Number(mc.value || 0) - Number(wh.value || 0)
    };
  });

  rows.sort((a, b) => Math.abs(b.diffValue) - Math.abs(a.diffValue));
  const limit = /все|полный/.test(text) ? rows.length : 20;
  lines.push('- По продукции (топ расхождений):');
  rows.slice(0, limit).forEach((row, idx) => {
    lines.push(
      `  ${idx + 1}. ${row.name}: склад ${formatRub(row.warehouseValue)} ₽ (шт: ${row.warehouseQty}), автоматы ${formatRub(row.machinesValue)} ₽ (шт: ${row.machinesQty}), Δ ${formatSignedRub(row.diffValue)} ₽ (шт: ${row.diffQty})`
    );
  });
  return lines.join('\n');
}

function tryBuildDeterministicBankRefundsAnswer({ chatInput, filters, tooling, explicitPeriod, previousContext }) {
  const text = String(chatInput || '').toLowerCase();
  const asksRefunds = /(возврат|refund)/.test(text);
  const followupFromBank = previousContext?.lastIntent === 'bank_refunds' && isDetailFollowup(text);
  const asksBank = /(банк|эквайр|транзакц)/.test(text) || asksRefunds || followupFromBank;
  if (!asksBank) return null;
  if (!tooling.selectedTools.includes('bank_refunds')) return null;

  const data = tooling.results.bank_refunds;
  if (!data || data.error) return null;
  const dateFrom = data?.period?.dateFrom || filters.dateFrom || null;
  const dateTo = data?.period?.dateTo || filters.dateTo || null;
  if (!(dateFrom && dateTo) || !explicitPeriod) {
    return 'Уточните период, например: "банк возвраты за вчера".';
  }

  const lines = [
    `Банк (возвраты) за период ${dateFrom} — ${dateTo}:`,
    `- Режим "Только возвраты": ${data.isRefundsOnly ? 'включен' : 'выключен'}`,
    `- Сумма по вкладке: ${formatRub(Number(data.total || 0))} ₽`,
    `- Операций: ${Number(data.operationsCount || 0)}`,
    `- Успешных: ${Number(data.successCount || 0)}, неуспешных: ${Number(data.failedCount || 0)}`
  ];

  const wantsDetails = /(детал|списк|какие|покажи|операц|подроб|все\s+возврат|315)/.test(text) || followupFromBank;
  if (wantsDetails) {
    const opsAll = Array.isArray(data.operations) ? data.operations : [];
    const ops = opsAll.length ? opsAll : (Array.isArray(data.lastOperations) ? data.lastOperations : []);
    const wantsAll = /(все|весь|полный|целиком|315|все\s+операц|все\s+возврат|списком)/.test(text);
    const limit = wantsAll ? ops.length : 20;
    if (ops.length) {
      lines.push('- Последние операции:');
      ops.slice(0, limit).forEach((op, idx) => {
        lines.push(`${idx + 1}. ${op.date || 'Н/Д'} | ${op.terminal || 'Н/Д'} | ${op.address || 'Н/Д'} | ${formatRub(op.sum)} ₽ | ${op.status || 'Н/Д'}`);
      });
    }
  }

  return lines.join('\n');
}

function tryBuildDeterministicRefundsAndErrorTypesAnswer({ chatInput, filters, tooling, explicitPeriod, previousContext }) {
  const text = String(chatInput || '').toLowerCase();
  const asksRefunds = /(возврат|refund)/.test(text);
  const asksBankRefunds = /(банк|безнал).*возврат|возврат.*(банк|безнал)/.test(text);
  const asksBonuses = /бонус/.test(text);
  const asksCredits = /кредит/.test(text);
  const asksCash = /(налич|нал\b)/.test(text) && /(сумм|сколько)/.test(text);
  const asksCashless = /безнал/.test(text) && /(сумм|сколько)/.test(text);
  const followupFromErrors = previousContext?.lastIntent === 'sales_types_breakdown' && isDetailFollowup(text);
  const asksErrorTypes = followupFromErrors || (
    /(ошибк|невыдач|не выдач|датчик|времени|по времени)/.test(text)
  );
  if (!asksRefunds && !asksErrorTypes && !asksBonuses && !asksCredits && !asksCash && !asksCashless) return null;
  if (!tooling.selectedTools.includes('sales_types_breakdown')) return null;

  const data = tooling.results.sales_types_breakdown;
  const rows = Array.isArray(data?.byType) ? data.byType : [];
  const dateFrom = data?.period?.dateFrom || filters.dateFrom || null;
  const dateTo = data?.period?.dateTo || filters.dateTo || null;
  if (!(dateFrom && dateTo) || !explicitPeriod) {
    return 'Уточните период, например: "возвраты за вчера" или "ошибки датчика и времени за неделю".';
  }

  if (asksBonuses || asksCredits || asksCash || asksCashless) {
    const typeMap = [];
    if (asksBonuses) typeMap.push({ type: 4, label: 'Бонусы' });
    if (asksCredits) typeMap.push({ type: 3, label: 'Кредит' });
    if (asksCash) typeMap.push({ type: 1, label: 'Наличные' });
    if (asksCashless) typeMap.push({ type: 2, label: 'Безналичные' });
    if (!typeMap.length) return null;
    const lines = [`Суммы по типам оплат за период ${dateFrom} — ${dateTo}:`];
    typeMap.forEach(({ type, label }) => {
      const row = rows.find((r) => Number(r.sell_type || 0) === type) || {};
      lines.push(`- ${label}: ${formatRub(Number(row.sale_sum || 0))} ₽ (операций: ${Number(row.sale_count || 0)})`);
    });
    return lines.join('\n');
  }

  if (asksRefunds) {
    if (tooling.selectedTools.includes('bank_refunds')) return null;
    const totals = data?.totals || {};
    const cashRow = rows.find((row) => Number(row.sell_type) === 1) || {};
    const cashlessRow = rows.find((row) => Number(row.sell_type) === 2) || {};
    const totalReturns = Number(totals.return_sum || 0);
    const totalReturnsCount = Number(totals.return_count || 0);
    const cashReturns = Number(cashRow.return_sum || 0);
    const cashReturnsCount = Number(cashRow.return_count || 0);
    const cashlessReturns = Number(cashlessRow.return_sum || 0);
    const cashlessReturnsCount = Number(cashlessRow.return_count || 0);

    if (asksBankRefunds) {
      return [
        `Банковские возвраты за период ${dateFrom} — ${dateTo}:`,
        `- Безналичные возвраты: ${formatRub(cashlessReturns)} ₽`,
        `- Количество безналичных возвратов: ${cashlessReturnsCount}`,
        `- Возвраты всего (все типы): ${formatRub(totalReturns)} ₽, операций: ${totalReturnsCount}`
      ].join('\n');
    }

    return [
      `Возвраты за период ${dateFrom} — ${dateTo}:`,
      `- Возвраты всего: ${formatRub(totalReturns)} ₽`,
      `- Количество возвратов: ${totalReturnsCount}`,
      `- Наличные возвраты: ${formatRub(cashReturns)} ₽ (операций: ${cashReturnsCount})`,
      `- Безналичные возвраты: ${formatRub(cashlessReturns)} ₽ (операций: ${cashlessReturnsCount})`
    ].join('\n');
  }

  if (asksErrorTypes) {
    const sensor = sumBreakdownRows(rows, SENSOR_ERROR_TYPES, 'sale_sum');
    const time = sumBreakdownRows(rows, TIME_ERROR_TYPES, 'sale_sum');
    const serviceWarnings = sumBreakdownRows(rows, SERVICE_WARNING_TYPES, 'sale_sum');
    const lines = [
      `Ошибки за период ${dateFrom} — ${dateTo}:`,
      `- Ошибки датчика (87/88/89): ${sensor.count} событий, сумма: ${formatRub(sensor.sum)} ₽`,
      `- Ошибки времени (97/98/99): ${time.count} событий, сумма: ${formatRub(time.sum)} ₽`,
      `- Служебные типы 90/91: ${serviceWarnings.count} событий, сумма: ${formatRub(serviceWarnings.sum)} ₽`
    ];

    const wantsDetails = isDetailFollowup(text) || /(какие|покажи|позици|подроб|адрес|точк|точег|выведи)/.test(text);
    if (wantsDetails && tooling.selectedTools.includes('sales_anomalies')) {
      const anomalies = tooling.results.sales_anomalies;
      const cases = Array.isArray(anomalies?.nonStandardSellTypeCases) ? anomalies.nonStandardSellTypeCases : [];
      const sensorOnly = /датчик/.test(text) && !/времени|по времени|97|98|99/.test(text);
      const timeOnly = /времени|по времени/.test(text) && !/датчик|87|88|89/.test(text);
      const derivedFocus = detectErrorFocus(chatInput, previousContext) || 'all';
      const focus = sensorOnly
        ? 'sensor'
        : timeOnly
          ? 'time'
          : derivedFocus;
      const allowedTypes = focus === 'sensor'
        ? SENSOR_ERROR_TYPES
        : focus === 'time'
          ? TIME_ERROR_TYPES
          : [...SENSOR_ERROR_TYPES, ...TIME_ERROR_TYPES, ...SERVICE_WARNING_TYPES];
      const allowedSet = new Set(allowedTypes.map((x) => Number(x)));
      const filtered = cases.filter((row) => allowedSet.has(Number(row.sell_type || 0)));
      if (filtered.length) {
        const wantsAll = /(все|весь|полный|целиком|полную\s+информац|весь\s+список)/.test(text);
        const limit = wantsAll ? filtered.length : 30;
        lines.push('- Подробно по позициям:');
        filtered.slice(0, limit).forEach((row, idx) => {
          lines.push(`${idx + 1}. ${row.sale_time || 'Н/Д'} | ${row.machine || 'Н/Д'} | ${row.product || 'Товар'} | ${formatRub(Number(row.price || 0))} ₽ | sell_type=${row.sell_type}`);
        });
      } else {
        lines.push('- Подробных позиций по выбранному типу ошибок не найдено.');
      }
    }

    return lines.join('\n');
  }

  return null;
}

function tryBuildDeterministicSalesAnomaliesAnswer({ chatInput, filters, tooling, explicitPeriod }) {
  const text = String(chatInput || '').toLowerCase();
  if (!hasAnomalyIntent(chatInput)) return null;
  if (!tooling.selectedTools.includes('sales_anomalies')) return null;

  const data = tooling.results.sales_anomalies;
  if (!data || !data.summary) return null;
  const dateFrom = data.period?.dateFrom || filters.dateFrom || null;
  const dateTo = data.period?.dateTo || filters.dateTo || null;
  if (!(dateFrom && dateTo) || !explicitPeriod) {
    return 'Уточните период, например: "аномалии продаж с 01.02.2026 по 29.02.2026".';
  }

  const threshold = Number(data.thresholdRub || filters.priceThresholdRub || 10);
  const lowPriceCases = Array.isArray(data.lowPriceCases) ? data.lowPriceCases : [];
  const nonStandard = Array.isArray(data.nonStandardSellTypeCases) ? data.nonStandardSellTypeCases : [];
  const spikes = Array.isArray(data.spikeCases) ? data.spikeCases : [];
  const lines = [
    `Проверка аномалий за период ${dateFrom} — ${dateTo}:`,
    `- Порог низкой цены: < ${formatRub(threshold)} ₽`,
    `- Всего продаж в периоде: ${Number(data.totalSalesInRange || 0)}`,
    data.excludedSellTypes?.length
      ? `- Исключены типы sell_type: ${data.excludedSellTypes.join(', ')}`
      : null,
    `- Случаев с ценой ниже порога: ${lowPriceCases.length}`,
    `- Случаев с нестандартным типом оплаты: ${nonStandard.length}`,
    `- Подозрительных всплесков (>=8 однотипных продаж за минуту): ${spikes.length}`
  ].filter(Boolean);

  if (!lowPriceCases.length && !nonStandard.length && !spikes.length) {
    lines.push('Странных случаев не обнаружено.');
    return lines.join('\n');
  }

  const wantsAll = /(все|полный|полностью)/.test(text);
  const maxLow = wantsAll ? lowPriceCases.length : 100;
  const maxNonStd = wantsAll ? nonStandard.length : 60;
  const maxSpike = wantsAll ? spikes.length : 40;

  if (lowPriceCases.length) {
    lines.push('');
    lines.push(`Случаи с ценой < ${formatRub(threshold)} ₽ (${lowPriceCases.length}):`);
    lowPriceCases.slice(0, maxLow).forEach((row, idx) => {
      lines.push(
        `${idx + 1}. ${row.sale_time} | ${row.machine} | ${row.product} | ${formatRub(row.price)} ₽ | тип=${row.sell_type} (${row.sell_type_label || 'Нестандартный тип'})${row.is_return ? ' | возврат' : ''}`
      );
    });
  }

  if (nonStandard.length) {
    lines.push('');
    lines.push(`Нестандартные sell_type (${nonStandard.length}):`);
    nonStandard.slice(0, maxNonStd).forEach((row, idx) => {
      lines.push(
        `${idx + 1}. ${row.sale_time} | ${row.machine} | ${row.product} | ${formatRub(row.price)} ₽ | sell_type=${row.sell_type} (${row.sell_type_label || 'Нестандартный тип'})`
      );
    });
  }

  if (spikes.length) {
    lines.push('');
    lines.push(`Всплески повторяющихся продаж (${spikes.length}):`);
    spikes.slice(0, maxSpike).forEach((row, idx) => {
      lines.push(
        `${idx + 1}. ${row.minute}:00 | ${row.machine} | ${row.product} | ${formatRub(row.price)} ₽ | повторов=${row.count}`
      );
    });
  }

  return lines.join('\n');
}

function buildToolOnlyFallback({ chatInput, filters, tooling }) {
  const bankRefunds = tryBuildDeterministicBankRefundsAnswer({
    chatInput,
    filters,
    tooling,
    explicitPeriod: true
  });
  if (bankRefunds) return bankRefunds;

  const refundsAndErrors = tryBuildDeterministicRefundsAndErrorTypesAnswer({
    chatInput,
    filters,
    tooling,
    explicitPeriod: true
  });
  if (refundsAndErrors) return refundsAndErrors;

  const sales = tryBuildDeterministicSalesAnswer({
    chatInput,
    filters,
    tooling,
    explicitPeriod: true,
    comparison: null
  });
  if (sales) return sales;

  const pnl = tryBuildDeterministicProfitabilityAnswer({
    chatInput,
    filters,
    tooling,
    explicitPeriod: true,
    comparison: null
  });
  if (pnl) return pnl;

  const expenses = tryBuildDeterministicExpensesAnswer({
    chatInput,
    filters,
    tooling,
    explicitPeriod: true,
    comparison: null
  });
  if (expenses) return expenses;

  const incass = tryBuildDeterministicIncassationsAnswer({
    chatInput,
    tooling,
    explicitPeriod: true
  });
  if (incass) return incass;

  const warehouseVsMachines = tryBuildDeterministicWarehouseVsMachinesAnswer({
    chatInput,
    tooling
  });
  if (warehouseVsMachines) return warehouseVsMachines;

  const warehouse = tryBuildDeterministicWarehouseAnswer({
    chatInput,
    tooling
  });
  if (warehouse) return warehouse;

  const inventoryMachines = tryBuildDeterministicInventoryMachinesAnswer({
    chatInput,
    tooling
  });
  if (inventoryMachines) return inventoryMachines;

  const machineStatus = tryBuildDeterministicMachineStatusAnswer({
    chatInput,
    tooling
  });
  if (machineStatus) return machineStatus;

  const anomalies = tryBuildDeterministicSalesAnomaliesAnswer({
    chatInput,
    filters,
    tooling,
    explicitPeriod: true
  });
  if (anomalies) return anomalies;

  return 'Не удалось получить ответ от модели, но данные кабинета доступны. Уточните период и метрику (выручка, товары, прибыль), и я верну точные цифры.';
}

async function runTooling({ tenant, chatInput, payload }) {
  const selectedTools = Array.isArray(payload.__forcedTools) && payload.__forcedTools.length
    ? Array.from(new Set(payload.__forcedTools))
    : selectToolsForPrompt(chatInput);
  const filters = payload.__resolvedFilters || {
    ...deriveDateFiltersFromChatInput(chatInput),
    ...buildToolFilters(payload)
  };
  if (!selectedTools.length && (filters.dateFrom && filters.dateTo)) {
    selectedTools.push('sales');
  }
  const results = {};

  for (const toolName of selectedTools) {
    try {
      results[toolName] = await executeTool({
        toolName,
        ownerId: tenant.ownerId,
        token: tenant.token,
        filters
      });
    } catch (error) {
      results[toolName] = { error: error.message || 'tool_failed' };
    }
  }

  return { selectedTools, results };
}

async function runAgentChat({ tenant, payload }) {
  const chatInputRaw = (payload.chatInput || payload.prompt || '').toString().trim();
  if (!chatInputRaw) {
    const error = new Error('chatInput is required');
    error.statusCode = 400;
    throw error;
  }

  const maxInputChars = runtimeConfig.maxInputChars;
  const chatInput = chatInputRaw.length > maxInputChars
    ? chatInputRaw.slice(0, maxInputChars)
    : chatInputRaw;

  const clientSessionId = sanitizeSessionId(payload.sessionId || payload.session_id);
  const runtimeSessionId = `${tenant.ownerId}:${clientSessionId}`;
  const workspacePath = ensureWorkspaceDir(tenant.ownerId);
  const previousContext = sessionContextStore.get(runtimeSessionId) || null;

  if (!runtimeConfig.openMode && !isOrganizationScopedQuery(chatInput, previousContext)) {
    await memoryService.logMessage({
      appUserId: tenant.appUserId,
      ownerId: tenant.ownerId,
      channel: 'web',
      role: 'user',
      content: chatInput,
      metadata: { sessionId: runtimeSessionId, rejectedAsOutOfScope: true }
    });
    await memoryService.logMessage({
      appUserId: tenant.appUserId,
      ownerId: tenant.ownerId,
      channel: 'web',
      role: 'assistant',
      content: OUT_OF_SCOPE_MESSAGE,
      metadata: { sessionId: runtimeSessionId, policy: 'organization_scope_only' }
    });
    return {
      output: OUT_OF_SCOPE_MESSAGE,
      meta: {
        sessionId: runtimeSessionId,
        provider: runtimeConfig.provider,
        ownerId: tenant.ownerId,
        selectedTools: [],
        policy: 'organization_scope_only'
      }
    };
  }

  if (!runtimeConfig.openMode && isGreeting(chatInput)) {
    const output = 'Чат готов. Спрашивайте по продажам, прибыли, остаткам, аномалиям и операциям в вашем кабинете Vendroom.';
    await memoryService.logMessage({
      appUserId: tenant.appUserId,
      ownerId: tenant.ownerId,
      channel: 'web',
      role: 'user',
      content: chatInput,
      metadata: { sessionId: runtimeSessionId, greeting: true }
    });
    await memoryService.logMessage({
      appUserId: tenant.appUserId,
      ownerId: tenant.ownerId,
      channel: 'web',
      role: 'assistant',
      content: output,
      metadata: { sessionId: runtimeSessionId, greeting: true }
    });
    return {
      output,
      meta: {
        sessionId: runtimeSessionId,
        provider: runtimeConfig.provider,
        ownerId: tenant.ownerId,
        selectedTools: [],
        intent: 'greeting'
      }
    };
  }

  const smallTalkAnswer = !runtimeConfig.openMode ? tryBuildDeterministicSmallTalkAnswer(chatInput) : null;
  if (smallTalkAnswer) {
    await memoryService.logMessage({
      appUserId: tenant.appUserId,
      ownerId: tenant.ownerId,
      channel: 'web',
      role: 'user',
      content: chatInput,
      metadata: { sessionId: runtimeSessionId, intent: 'smalltalk' }
    });
    await memoryService.logMessage({
      appUserId: tenant.appUserId,
      ownerId: tenant.ownerId,
      channel: 'web',
      role: 'assistant',
      content: smallTalkAnswer,
      metadata: { sessionId: runtimeSessionId, intent: 'smalltalk' }
    });
    return {
      output: smallTalkAnswer,
      meta: {
        sessionId: runtimeSessionId,
        provider: runtimeConfig.provider,
        ownerId: tenant.ownerId,
        selectedTools: [],
        intent: 'smalltalk'
      }
    };
  }

  const dialogMetaAnswer = !runtimeConfig.openMode ? tryBuildDeterministicDialogMetaAnswer(chatInput) : null;
  if (dialogMetaAnswer) {
    await memoryService.logMessage({
      appUserId: tenant.appUserId,
      ownerId: tenant.ownerId,
      channel: 'web',
      role: 'user',
      content: chatInput,
      metadata: { sessionId: runtimeSessionId, intent: 'dialog_meta' }
    });
    await memoryService.logMessage({
      appUserId: tenant.appUserId,
      ownerId: tenant.ownerId,
      channel: 'web',
      role: 'assistant',
      content: dialogMetaAnswer,
      metadata: { sessionId: runtimeSessionId, intent: 'dialog_meta' }
    });
    sessionContextStore.set(runtimeSessionId, {
      ...(previousContext || {}),
      lastIntent: 'dialog_meta',
      updatedAt: Date.now()
    });
    return {
      output: dialogMetaAnswer,
      meta: {
        sessionId: runtimeSessionId,
        provider: runtimeConfig.provider,
        ownerId: tenant.ownerId,
        selectedTools: [],
        intent: 'dialog_meta'
      }
    };
  }

  const dateAnswer = !runtimeConfig.openMode ? tryBuildDeterministicDateAnswer(chatInput) : null;
  if (dateAnswer) {
    await memoryService.logMessage({
      appUserId: tenant.appUserId,
      ownerId: tenant.ownerId,
      channel: 'web',
      role: 'user',
      content: chatInput,
      metadata: { sessionId: runtimeSessionId, intent: 'date_info' }
    });
    await memoryService.logMessage({
      appUserId: tenant.appUserId,
      ownerId: tenant.ownerId,
      channel: 'web',
      role: 'assistant',
      content: dateAnswer,
      metadata: { sessionId: runtimeSessionId, intent: 'date_info' }
    });
    sessionContextStore.set(runtimeSessionId, {
      ...(previousContext || {}),
      lastIntent: 'date_info',
      updatedAt: Date.now()
    });
    return {
      output: dateAnswer,
      meta: {
        sessionId: runtimeSessionId,
        provider: runtimeConfig.provider,
        ownerId: tenant.ownerId,
        selectedTools: [],
        intent: 'date_info'
      }
    };
  }

  const docsAnswer = !runtimeConfig.openMode ? tryBuildDeterministicCompanyDocsAnswer(chatInput) : null;
  if (docsAnswer) {
    await memoryService.logMessage({
      appUserId: tenant.appUserId,
      ownerId: tenant.ownerId,
      channel: 'web',
      role: 'user',
      content: chatInput,
      metadata: { sessionId: runtimeSessionId, intent: 'company_docs' }
    });
    await memoryService.logMessage({
      appUserId: tenant.appUserId,
      ownerId: tenant.ownerId,
      channel: 'web',
      role: 'assistant',
      content: docsAnswer,
      metadata: { sessionId: runtimeSessionId, intent: 'company_docs' }
    });
    sessionContextStore.set(runtimeSessionId, {
      ...(previousContext || {}),
      lastIntent: 'company_docs',
      updatedAt: Date.now()
    });
    return {
      output: docsAnswer,
      meta: {
        sessionId: runtimeSessionId,
        provider: runtimeConfig.provider,
        ownerId: tenant.ownerId,
        selectedTools: [],
        intent: 'company_docs'
      }
    };
  }

  const operationalAnswer = !runtimeConfig.openMode ? tryBuildDeterministicOperationalAnswer(chatInput) : null;
  if (operationalAnswer) {
    await memoryService.logMessage({
      appUserId: tenant.appUserId,
      ownerId: tenant.ownerId,
      channel: 'web',
      role: 'user',
      content: chatInput,
      metadata: { sessionId: runtimeSessionId, intent: 'operations_help' }
    });
    await memoryService.logMessage({
      appUserId: tenant.appUserId,
      ownerId: tenant.ownerId,
      channel: 'web',
      role: 'assistant',
      content: operationalAnswer,
      metadata: { sessionId: runtimeSessionId, intent: 'operations_help' }
    });
    sessionContextStore.set(runtimeSessionId, {
      ...(previousContext || {}),
      lastIntent: 'operations_help',
      updatedAt: Date.now()
    });
    return {
      output: operationalAnswer,
      meta: {
        sessionId: runtimeSessionId,
        provider: runtimeConfig.provider,
        ownerId: tenant.ownerId,
        selectedTools: [],
        intent: 'operations_help'
      }
    };
  }

  const salesMathFollowupAnswer = !runtimeConfig.openMode ? tryBuildSalesMathFollowupAnswer({
    chatInput,
    previousContext
  }) : null;
  if (salesMathFollowupAnswer) {
    await memoryService.logMessage({
      appUserId: tenant.appUserId,
      ownerId: tenant.ownerId,
      channel: 'web',
      role: 'user',
      content: chatInput,
      metadata: { sessionId: runtimeSessionId, intent: 'sales_math_followup' }
    });
    await memoryService.logMessage({
      appUserId: tenant.appUserId,
      ownerId: tenant.ownerId,
      channel: 'web',
      role: 'assistant',
      content: salesMathFollowupAnswer,
      metadata: { sessionId: runtimeSessionId, intent: 'sales_math_followup' }
    });
    sessionContextStore.set(runtimeSessionId, {
      ...(previousContext || {}),
      lastIntent: 'sales_math_followup',
      updatedAt: Date.now()
    });
    return {
      output: salesMathFollowupAnswer,
      meta: {
        sessionId: runtimeSessionId,
        provider: runtimeConfig.provider,
        ownerId: tenant.ownerId,
        selectedTools: [],
        intent: 'sales_math_followup'
      }
    };
  }

  const memoryContextRaw = await memoryService.getContext({
    appUserId: tenant.appUserId,
    limit: 30
  });
  const memoryContext = serializeMemoryContext(memoryContextRaw);

  const explicitComparisonPair = parseExplicitComparisonPair(chatInput);
  const derivedFilters = explicitComparisonPair?.baseFilters || deriveDateFiltersFromChatInput(chatInput);
  const yearOverride = applyFollowupYearOverride(chatInput, previousContext);
  const anomalyFilters = deriveAnomalyFiltersFromChatInput(chatInput);
  const payloadFilters = buildToolFilters(payload);
  const productFlags = parseProductRequestFlags(chatInput);
  const inventoryFlags = parseInventoryRequestFlags(chatInput, previousContext);
  const followupFullList = /(выведи|покажи)?\s*(полный|весь)\s+список|по\s+всем\s+позициям|все\s+позиции/.test(String(chatInput || '').toLowerCase());
  const explicitFromRequest = Boolean(
    (derivedFilters.dateFrom && derivedFilters.dateTo) ||
    (payloadFilters.dateFrom && payloadFilters.dateTo)
  );
  const inheritedFilters = (!explicitFromRequest && previousContext && previousContext.dateFrom && previousContext.dateTo)
    ? { dateFrom: previousContext.dateFrom, dateTo: previousContext.dateTo }
    : {};

  const productLimitFilters = productFlags.fullList
    ? { topProductsLimit: 1000 }
    : productFlags.topN
      ? { topProductsLimit: productFlags.topN }
      : {};

  const mergedFilters = {
    ...inheritedFilters,
    ...(yearOverride || {}),
    ...derivedFilters,
    ...anomalyFilters,
    ...payloadFilters,
    ...productLimitFilters
  };
  if (!mergedFilters.dateFrom || !mergedFilters.dateTo) {
    const now = new Date();
    const fallbackMonth = monthRangeUtc(now.getFullYear(), now.getMonth(), true);
    mergedFilters.dateFrom = mergedFilters.dateFrom || fallbackMonth.dateFrom;
    mergedFilters.dateTo = mergedFilters.dateTo || fallbackMonth.dateTo;
  }
  const explicitPeriod = Boolean(
    explicitFromRequest ||
    (inheritedFilters.dateFrom && inheritedFilters.dateTo)
  );

  const toolingPayload = { ...payload, __resolvedFilters: mergedFilters };
  const chatInputLower = String(chatInput || '').toLowerCase();
  const detailFollowup = isDetailFollowup(chatInputLower);
  const errorIntent = hasErrorIntent(chatInput, previousContext);
  const paymentTypeIntent = /(бонус|кредит|безнал|налич)/.test(chatInputLower) && /(сумм|сколько|итог)/.test(chatInputLower);
  if (detailFollowup && previousContext?.lastIntent === 'sales_types_breakdown') {
    toolingPayload.__forcedTools = ['sales_types_breakdown', 'sales_anomalies'];
  }
  if (detailFollowup && previousContext?.lastIntent === 'bank_refunds') {
    toolingPayload.__forcedTools = ['bank_refunds'];
  }
  if (errorIntent) {
    toolingPayload.__forcedTools = ['sales_types_breakdown', 'sales_anomalies'];
  }
  if (paymentTypeIntent) {
    toolingPayload.__forcedTools = ['sales_types_breakdown'];
  }
  if (/(возврат|refund|банк.*возврат|возврат.*(банк|безнал)|эквайр|транзакц)/.test(chatInputLower)) {
    toolingPayload.__forcedTools = ['bank_refunds'];
  }
  if (hasAnomalyIntent(chatInput)) {
    toolingPayload.__forcedTools = ['sales_anomalies'];
  }
  if (/(какие.*(онлайн|оф+лайн)|покажи.*(онлайн|оф+лайн)|оффлайн|офлайн|статус.*автомат|автомат.*статус|терминал.*(онлайн|оф+лайн)|machine.*status)/.test(chatInputLower)) {
    toolingPayload.__forcedTools = ['machine_status'];
  }
  if (
    explicitPeriod &&
    String(previousContext?.lastIntent || '') === 'profitability' &&
    !/(продаж|выручк|реализац|склад|остатк|аномал|товар|номенклатур|адрес|расход|налич|безнал|оплат)/.test(chatInputLower)
  ) {
    toolingPayload.__forcedTools = ['profitability'];
  }
  if (!errorIntent && (inventoryFlags.asksMachineInventory || inventoryFlags.asksProductsInMachines)) {
    if (hasWarehouseVsMachinesComparisonIntent(chatInput)) {
      toolingPayload.__forcedTools = ['warehouse', 'inventory_machines'];
    } else {
      toolingPayload.__forcedTools = ['inventory_machines'];
    }
  } else if (followupFullList && previousContext?.lastIntent === 'sales_products') {
    toolingPayload.__forcedTools = ['sales'];
    if (!toolingPayload.__resolvedFilters.topProductsLimit) {
      toolingPayload.__resolvedFilters.topProductsLimit = 1000;
    }
  }
  const tooling = await runTooling({ tenant, chatInput, payload: toolingPayload });

  const comparisonMode = parseComparisonMode(chatInput);
  const explicitComparisonFilters = explicitComparisonPair?.compareFilters || parseExplicitComparisonFilters(chatInput);
  let comparison = null;
  if (comparisonMode || explicitComparisonFilters || explicitComparisonPair?.mode) {
    const mode = explicitComparisonPair?.mode || (explicitComparisonFilters ? 'custom_period' : comparisonMode);
    const compareFilters = explicitComparisonFilters || buildComparisonFilters(mergedFilters, mode);
    if (compareFilters?.dateFrom && compareFilters?.dateTo) {
      comparison = { mode };
      let selectedMetric = 'sales';
      if (tooling.selectedTools.includes('profitability')) selectedMetric = 'profitability';
      else if (tooling.selectedTools.includes('expenses')) selectedMetric = 'expenses';
      try {
        comparison[selectedMetric] = await executeTool({
          toolName: selectedMetric,
          ownerId: tenant.ownerId,
          token: tenant.token,
          filters: {
            ...mergedFilters,
            dateFrom: compareFilters.dateFrom,
            dateTo: compareFilters.dateTo
          }
        });
      } catch (error) {
        comparison.error = error.message || 'comparison_tool_failed';
      }
    }
  }

  const deterministicOutput = tryBuildDeterministicSalesAnswer({
    chatInput,
    filters: mergedFilters,
    tooling,
    explicitPeriod,
    comparison,
    previousContext
  });
  const deterministicPnlOutput = deterministicOutput
    ? null
    : tryBuildDeterministicProfitabilityAnswer({
        chatInput,
        filters: mergedFilters,
        tooling,
        explicitPeriod,
        comparison,
        previousContext
      });
  const deterministicExpensesOutput = (deterministicOutput || deterministicPnlOutput)
    ? null
    : tryBuildDeterministicExpensesAnswer({
        chatInput,
        filters: mergedFilters,
        tooling,
        explicitPeriod,
        comparison
      });
  const deterministicIncassationsOutput = (deterministicOutput || deterministicPnlOutput || deterministicExpensesOutput)
    ? null
    : tryBuildDeterministicIncassationsAnswer({
        chatInput,
        tooling,
        explicitPeriod
      });
  const deterministicBankRefundsOutput = (deterministicOutput || deterministicPnlOutput || deterministicExpensesOutput || deterministicIncassationsOutput)
    ? null
    : tryBuildDeterministicBankRefundsAnswer({
        chatInput,
        filters: mergedFilters,
        tooling,
        explicitPeriod,
        previousContext
      });
  const deterministicRefundsErrorsOutput = (deterministicOutput || deterministicPnlOutput || deterministicExpensesOutput || deterministicIncassationsOutput || deterministicBankRefundsOutput)
    ? null
    : tryBuildDeterministicRefundsAndErrorTypesAnswer({
        chatInput,
        filters: mergedFilters,
        tooling,
        explicitPeriod,
        previousContext
      });
  const deterministicWarehouseOutput = (deterministicOutput || deterministicPnlOutput || deterministicExpensesOutput || deterministicIncassationsOutput || deterministicBankRefundsOutput || deterministicRefundsErrorsOutput || hasWarehouseVsMachinesComparisonIntent(chatInput))
    ? null
    : tryBuildDeterministicWarehouseAnswer({
        chatInput,
        tooling
      });
  const deterministicWarehouseVsMachinesOutput = (deterministicOutput || deterministicPnlOutput || deterministicExpensesOutput)
    ? null
    : tryBuildDeterministicWarehouseVsMachinesAnswer({
        chatInput,
        tooling
      });
  const deterministicInventoryMachinesOutput = (deterministicOutput || deterministicPnlOutput || deterministicExpensesOutput || deterministicWarehouseOutput || deterministicWarehouseVsMachinesOutput)
    ? null
    : tryBuildDeterministicInventoryMachinesAnswer({
        chatInput,
        tooling,
        previousContext
      });
  const deterministicMachineStatusOutput = (
    deterministicOutput ||
    deterministicPnlOutput ||
    deterministicExpensesOutput ||
    deterministicWarehouseOutput ||
    deterministicWarehouseVsMachinesOutput ||
    deterministicInventoryMachinesOutput
  )
    ? null
    : tryBuildDeterministicMachineStatusAnswer({
        chatInput,
        tooling
      });
  const deterministicAnomaliesOutput = (
    deterministicOutput ||
    deterministicPnlOutput ||
    deterministicExpensesOutput ||
    deterministicIncassationsOutput ||
    deterministicBankRefundsOutput ||
    deterministicRefundsErrorsOutput ||
    deterministicWarehouseOutput ||
    deterministicWarehouseVsMachinesOutput ||
    deterministicInventoryMachinesOutput ||
    deterministicMachineStatusOutput
  )
    ? null
    : tryBuildDeterministicSalesAnomaliesAnswer({
        chatInput,
        filters: mergedFilters,
        tooling,
        explicitPeriod
      });

  await memoryService.logMessage({
    appUserId: tenant.appUserId,
    ownerId: tenant.ownerId,
    channel: 'web',
    role: 'user',
    content: chatInput,
    metadata: {
      sessionId: runtimeSessionId,
      selectedTools: tooling.selectedTools
    }
  });

  const startedAt = Date.now();
  let output = runtimeConfig.openMode
    ? ''
    : (
      deterministicOutput ||
      deterministicPnlOutput ||
      deterministicExpensesOutput ||
      deterministicIncassationsOutput ||
      deterministicBankRefundsOutput ||
      deterministicRefundsErrorsOutput ||
      deterministicWarehouseVsMachinesOutput ||
      deterministicWarehouseOutput ||
      deterministicInventoryMachinesOutput ||
      deterministicMachineStatusOutput ||
      deterministicAnomaliesOutput
    );
  if (!output) {
    const finalPrompt = buildPrompt({
      tenant,
      chatInput,
      memoryContext,
      toolResults: {
        selected: tooling.selectedTools,
        data: tooling.results,
        comparison
      }
    });
    try {
      const llmResult = await runCliProvider({
        provider: runtimeConfig.provider,
        prompt: finalPrompt,
        workspacePath
      });
      output = (llmResult.text || '').trim() || 'Не удалось получить содержательный ответ от модели.';
    } catch (error) {
      output = buildToolOnlyFallback({
        chatInput,
        filters: mergedFilters,
        tooling
      });
      console.warn('[AGENT_PROVIDER_FALLBACK]', JSON.stringify({
        provider: runtimeConfig.provider,
        ownerId: tenant.ownerId,
        sessionId: runtimeSessionId,
        message: error.message || 'provider_failed'
      }));
    }
  }

  await memoryService.logMessage({
    appUserId: tenant.appUserId,
    ownerId: tenant.ownerId,
    channel: 'web',
    role: 'assistant',
    content: output,
    metadata: {
      sessionId: runtimeSessionId,
      provider: runtimeConfig.provider,
      latencyMs: Date.now() - startedAt,
      selectedTools: tooling.selectedTools
    }
  });

  const lastIntent = deterministicInventoryMachinesOutput
    ? (inventoryFlags.asksProductsInMachines ? 'inventory_products_in_machines' : 'inventory_machines')
    : deterministicWarehouseVsMachinesOutput
      ? 'warehouse_vs_machines'
    : deterministicAnomaliesOutput
      ? 'sales_anomalies'
    : deterministicIncassationsOutput
      ? 'incassations'
    : deterministicBankRefundsOutput
      ? 'bank_refunds'
    : deterministicRefundsErrorsOutput
      ? 'sales_types_breakdown'
    : deterministicMachineStatusOutput
      ? 'machine_status'
    : deterministicWarehouseOutput
      ? 'warehouse'
      : deterministicExpensesOutput
        ? 'expenses'
        : deterministicPnlOutput
          ? 'profitability'
          : deterministicOutput
            ? (productFlags.asksProducts || productFlags.fullList ? 'sales_products' : 'sales')
            : (tooling.selectedTools[0] || null);
  const lastErrorFocus = lastIntent === 'sales_types_breakdown'
    ? (detectErrorFocus(chatInput, previousContext) || previousContext?.lastErrorFocus || 'all')
    : (previousContext?.lastErrorFocus || null);

  const salesTotals = tooling?.results?.sales?.totals;
  if (mergedFilters.dateFrom && mergedFilters.dateTo) {
    sessionContextStore.set(runtimeSessionId, {
      ...(previousContext || {}),
      dateFrom: mergedFilters.dateFrom,
      dateTo: mergedFilters.dateTo,
      lastIntent,
      lastSalesTotals: salesTotals && typeof salesTotals === 'object'
        ? {
            revenue: Number(salesTotals.revenue || 0),
            cash: Number(salesTotals.cash || 0),
            cashless: Number(salesTotals.cashless || 0),
            count: {
              total: Number(salesTotals.count?.total || 0),
              cash: Number(salesTotals.count?.cash || 0),
              cashless: Number(salesTotals.count?.cashless || 0)
            }
          }
        : (previousContext?.lastSalesTotals || null),
      lastErrorFocus,
      updatedAt: Date.now()
    });
  } else if (lastIntent) {
    sessionContextStore.set(runtimeSessionId, {
      ...(previousContext || {}),
      lastIntent,
      lastErrorFocus,
      updatedAt: Date.now()
    });
  }

  return {
    output,
    meta: {
      sessionId: runtimeSessionId,
      provider: runtimeConfig.provider,
      ownerId: tenant.ownerId,
      latencyMs: Date.now() - startedAt,
      selectedTools: tooling.selectedTools
    }
  };
}

module.exports = {
  runAgentChat
};

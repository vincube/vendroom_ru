# Знания о базе данных Vendroom Test

## 1. Подключение
- База: PostgreSQL на `localhost:5432`, БД `vendroom_db`, пользователь `vendroom_user`, пароль `vendroompassword123`.
- Строка подключения копируется из `vendroom_test/.env:1`:  
  `DATABASE_URL=postgresql://vendroom_user:vendroompassword123@localhost:5432/vendroom_db`
- `psql`-команда для работы вручную:  
  `PGPASSWORD=vendroompassword123 psql -h localhost -U vendroom_user -d vendroom_db`

## 2. Ключевые таблицы
1. `products` — локальный каталог товаров (связь с `vendista_item_id`). Используется в `sales`, `inventory`, `stock_log`.
2. `sales` — журнал продаж. Хранит `sale_time`, `machine_id`, `item_id`, цену (`item_price_cents`), `owner_id` и привязку к `inventory_log`.
3. `inventory` — текущие остатки каждого продукта на каждом автомате (`machine_id`, `quantity`, `price`).
4. `inventory_log` — неизменяемый журнал движений в автоматах (тип операции `change_type`, `quantity_change`, ссылка на `sales`).
5. `stock_log` — складские перемещения (`movement_type`: `STOCK_IN`, `LOAD_TO_MACHINE`, `WRITE_OFF`, `RETURN_FROM_MACHINE`) с указанием себестоимости.
6. `expenses`, `incassations` — прочие расходные/инкассированные суммы.
7. `machines`, `machine_state_log`, `machine_status` — справочные и телеметрические таблицы, связывающие машины и их состояние.

Дополнительно: `reportsService.getProfitabilityReport` (vendor `vendroom_test/services/reportsService.js`) объединяет `stock_log` и `sales`, чтобы посчитать себестоимость и прибыль на лету.

## 3. Основные запросы (в копейках/рублях)
### 3.1. Прибыль за период
```sql
WITH ProductCostsInRange AS (
  SELECT product_id,
         SUM((cost_price_per_item::numeric) * (quantity_change::numeric)) AS total_cost_cents,
         SUM(quantity_change) AS total_qty
  FROM stock_log
  WHERE owner_id = $1 AND movement_type = 'STOCK_IN'
        AND operation_date >= $2 AND operation_date < $3
  GROUP BY product_id
),
ProductCostsAllTime AS (... аналогично без фильтра по дате ...),
ProductCosts AS (...) -- см. reportsService
SELECT SUM(s.item_price_cents) AS revenue_cents,
       SUM(ROUND(COALESCE(pc.weighted_cost_price_per_item,0))) AS cost_cents
FROM sales s
JOIN products p ON s.item_id = p.vendista_item_id AND (p.owner_id = $1 OR p.owner_id IS NULL)
LEFT JOIN ProductCosts pc ON p.id = pc.product_id
WHERE s.owner_id = $1
      AND s.sale_time >= $2 AND s.sale_time < $3;
```

`$1` — `owner_id` (например, 28689), `$2`/`$3` — границы периода.

### 3.2. Списания/расходы
```sql
SELECT COALESCE(SUM(ABS(quantity_change::numeric) * COALESCE(cost_price_per_item::numeric, 0)),0) AS writeoff_cents
FROM stock_log
WHERE owner_id = $1 AND movement_type = 'WRITE_OFF'
      AND operation_date >= $2 AND operation_date < $3;

SELECT COALESCE(SUM(amount),0) AS expenses_cents
FROM expenses
WHERE owner_id = $1 AND operation_date >= $2 AND operation_date < $3;
```

### 3.3. Топ товаров по выручке и прибыли за всё время
```sql
WITH product_costs AS (...), product_avg_cost AS (...)
SELECT p.name AS product_name,
       COUNT(*) AS sales_count,
       SUM(s.item_price_cents) AS revenue_cents,
       SUM(ROUND(COALESCE(pc.weighted_cost_price_per_item,0))) AS cost_cents,
       SUM(s.item_price_cents) - SUM(ROUND(COALESCE(pc.weighted_cost_price_per_item,0))) AS profit_cents
FROM sales s
JOIN products p ON s.item_id = p.vendista_item_id AND (p.owner_id = $1 OR p.owner_id IS NULL)
LEFT JOIN product_avg_cost pc ON p.id = pc.product_id
WHERE s.owner_id = $1
GROUP BY p.name
ORDER BY revenue_cents DESC
LIMIT 20;
```

### 3.4. Остатки на складе по последней закупке
```sql
WITH latest_cost AS (
  SELECT product_id, cost_price_per_item
  FROM (
    SELECT product_id, cost_price_per_item,
           ROW_NUMBER() OVER (PARTITION BY product_id ORDER BY operation_date DESC, id DESC) AS rn
    FROM stock_log
    WHERE owner_id = $1 AND movement_type = 'STOCK_IN'
  ) t
  WHERE rn = 1
), current_stock AS (
  SELECT product_id, SUM(quantity_change) AS on_hand_quantity
  FROM stock_log
  WHERE owner_id = $1
  GROUP BY product_id
)
SELECT p.name,
       cs.on_hand_quantity,
       lc.cost_price_per_item,
       cs.on_hand_quantity * lc.cost_price_per_item AS total_cost_cents
FROM current_stock cs
LEFT JOIN latest_cost lc ON lc.product_id = cs.product_id
JOIN products p ON p.id = cs.product_id
ORDER BY total_cost_cents DESC;
```

## 4. Как использовать знания
1. В новом чате достаточно упомянуть `owner_id` и период, после чего можно копировать выше SQL в `psql` (или использовать `node scripts/...`) — ответы будут точными.
2. Для автоматизации предлагаем:
   - Запуск `node scripts/profitability-report.js --from YYYY-MM-DD --to YYYY-MM-DD --owner 28689` (скрипт надо реализовать на основе `reportsService`).
   - Создание CSV из `warehouse summary` (`api/warehouse/summary`).

## 5. Что обновить при новой информации
1. Если появляются новые таблицы/метрики, добавь их в этот файл (`vendroom_test/docs/db-knowledge.md`) с объяснением связей и ссылками на `services/*`.
2. При каждом существенном изменении данных (новая партия, анализ, добавление расходов) запускай соответствующий SQL и записывай результат в заметку, чтобы потом сразу ссылаться на готовые цифры.
3. При необходимости добавь новые SQL‑команды или Node-скрипты, просто продублируй их в раздел “Основные запросы” и отметь дату обновления.

## 6. Локальная база `n8n`
- Файл: `n8n/n8n_data/database.sqlite` (SQLite, используется приложением `n8n` из репозитория).
- Подключение: `sqlite3 n8n/n8n_data/database.sqlite ".tables"` — сразу открывает файл и выводит список таблиц, поэтому удобно быстро посмотреть, какие сущности доступны.
- Примеры таблиц: `execution_entity`, `workflow_entity`, `credentials_entity`, `workflow_history`, `aut h_identity`, `user`, `workflow_statistics`, `workflow_dependency`, `settings`, `role`, `shared_workflow` и другие (всего около 60 таблиц), что позволяет отследить как метаданные, так и историю запусков.
- Если нужно изучить конкретную таблицу, запускай `sqlite3 n8n/n8n_data/database.sqlite ".schema <имя_таблицы>"` или `SELECT`-запросы через тот же `sqlite3`.

Таким образом, любой последующий ИИ или человек сможет быстро прочесть `docs/db-knowledge.md` и получить точный ответ по любой из описанных задач.

## 7. Универсальный API фильтрации (новое)
- Эндпоинт `/api/data/{resource}` (GET/POST) подключен в `server.js:220` через `routes/dataExplorer.js`. Для авторизации укажи `token` (берётся из `app_users`).
- Поддерживаемые ресурсы: `sales`, `sales-products`, `sales-machines`, `stock_log`, `inventory`, `inventory_log`, `expenses`, `incassations`. Названия можно передавать через дефис (`stock-log` → `stock_log`).
- Для агрегатов по товарам добавлен ресурс `sales-products`: считает продажи/выручку по каждому наименованию с теми же фильтрами, что и `sales`.
- Базовые фильтры:
  - `DateFrom`, `DateTo` — диапазон по датам (применяется к `sale_time`, `operation_date`, `timestamp`, `incassation_time` и т.д.).
  - `machineId`/`machineIds`, `productId`/`productIds`, `movementTypes`, `changeTypes`, `categories`, `userIds`, `terminalId`.
  - `SellTypes=cash,cashless` или конкретные коды (`1,2,4`). Поддерживаются пресеты `cash`, `cashless`, `credit`, `bonus`, `errors_sensor`, `errors_time`, `service`.
  - `search`/`FilterText`/`itemName` для полнотекстового поиска по наименованию товара, автомату или описанию (в зависимости от ресурса).
  - Диапазоны: `MinAmount`/`MaxAmount`, `quantityGte`/`quantityLte`, `PriceMin`/`PriceMax`.
- Ответ содержит `items`, `metrics` (агрегаты в рублях и штуках) и `appliedFilters`, чтобы легко сохранять параметры.
- Пример:  
  `GET /api/data/sales?token=<token>&DateFrom=2025-11-01&DateTo=2025-11-02&SellTypes=cashless&search=мялка` → отдаст продажи владельца по фильтру с суммами и статистикой (нал/безнал/возвраты).
 - Пример агрегата по товарам:  
   `GET /api/data/sales-products?token=<token>&DateFrom=2025-09-01&DateTo=2025-09-30&perPage=20` → вернёт топ SKU с количеством продаж и суммой выручки.
 - Пример агрегата по адресам/автоматам:  
   `GET /api/data/sales-machines?token=<token>&DateFrom=2025-11-01&DateTo=2025-11-30&perPage=20` → список автоматов с адресами, количеством продаж и выручкой.
- Пример оценки склада по stock_log:  
  `GET /api/data/warehouse-value?token=<token>` → отдаст общую стоимость склада (`total_stock_value` в рублях) и общее количество товара (`total_stock_quantity`). **Важно:** `total_stock_quantity` может быть отрицательным, если в `stock_log` больше списаний/отгрузок, чем поступлений.- Пример загрузок в автоматы:  
  `GET /api/data/load-summary?token=<token>&limit=10` → вернёт последние 10 автоматов с адресами, датой загрузки и списком товаров/количеств, построенным по `movement_type=LOAD_TO_MACHINE`.
- Пример возвратов из автоматов:  
  `GET /api/data/return-summary?token=<token>&limit=10&DateFrom=2025-11-01&DateTo=2025-11-15` → возвратные операции `RETURN_FROM_MACHINE` по последним 10 автоматам, в том же формате (товар, кол-во, себестоимость, комментарий).
- Пример агрегации по продуктам:  
  `GET /api/data/stock-log?token=<token>&movementTypes=LOAD_TO_MACHINE&DateFrom=2025-11-15&DateTo=2025-11-15&perPage=200` → ско́пирует все загрузки в автоматы за день, после чего на стороне клиента (или в скрипте) можно сгруппировать по `product_name`, чтобы получить список, который ты только что видел, а аналогичный запрос с `movementTypes=RETURN_FROM_MACHINE` даст возвраты по продуктам.
- Прибыльность с учётом расходов:  
  `POST /api/agent/profitability` теперь включает в ответе `expenses` (в рублях), поэтому можно вычитать их из поля `summary.profit` и получать чистую прибыль сразу по выбранному периоду.
- Структурированное представление (опыт):
  Ответы всех вышеописанных API имеют одинаковую табличную структуру (`items`, `metrics`, `filters`), поэтому достаточно сохранить их как CSV/таблицу и передать следующему агенту/интеллекту.  
  Рекомендуется использовать простые скрипты (`curl … | jq`, `node`, `python`), чтобы выдергивать нужные поля (`machine`, `product`, `revenue`, `profit`, `cash`, `cashless`, `total_stock_value`) и формировать отчёт/Excel на основе уже имеющегося опыта.  
  Таким образом любой ИИ-агент, который заглянет в эту документацию, сразу поймёт: нужно взять `items` → срезать нужные колонки → построить таблицу, без дополнительных пояснений.
- Экспорт CSV:  
  `GET /api/export/{resource}/csv?token=<token>&DateFrom=…&DateTo=…&perPage=200` возвращает CSV с полями из `items`.

## 8. Сценарии ответов для ИИ (Playbook)

Этот раздел предназначен для настройки System Message любого AI-агента (n8n, Telegram-бот, кастомный скрипт), работающего с API Vendroom.

**Системная роль:** "Ты — финансовый аналитик Vendroom. Твоя задача — анализировать данные вендинговой сети через API и предоставлять краткие, точные ответы в РУБЛЯХ."

### Основные правила для агента
1.  **Инструмент:** Используй единый инструмент `fetchData(JSON)` (или прямой HTTP-запрос к `/api/data/*`).
2.  **Токен:** Обязателен во всех запросах (`token`).
3.  **Валюта:** Все суммы от API приходят **в РУБЛЯХ**.
    *   `sales`, `inventory`, `expenses`, `profitability` — всё в рублях.
    *   **ЗАПРЕЩЕНО** делить полученные значения на 100.
4.  **Даты:** Всегда переводи запросы на естественном языке ("Октябрь", "Вчера") в формат `YYYY-MM-DD`.
    *   "Вчера": `DateFrom` = `DateTo` = вчерашняя дата.
    *   "Сегодня": `DateFrom` = `DateTo` = сегодняшняя дата.
    *   "Октябрь 2025": `DateFrom` = `2025-10-01`, `DateTo` = `2025-11-01` (или `2025-10-31`).

### Карта ресурсов (Resource Map)

| Вопрос пользователя | Ресурс (API) | Параметры (пример) | Описание ответа |
| :--- | :--- | :--- | :--- |
| "Какая выручка?", "Продажи" | `sales` | `dateFrom`, `dateTo` | Общая выручка (`metrics.total_revenue`), список транзакций. |
| "Топ товаров", "Что продается" | `sales-products` | `dateFrom`, `dateTo`, `limit` | Топ товаров по выручке (`items`). |
| "Топ автоматов", "Где продается" | `sales-machines` | `dateFrom`, `dateTo`, `limit` | Топ автоматов по выручке (`items`). |
| "Какая прибыль?", "Маржа" | `profitability` | `dateFrom`, `dateTo` | Прибыль (`profit`), Выручка (`revenue`), Расходы (`expenses`). (POST запрос). |
| "Стоимость склада", "Остатки" | `warehouse-value` | *нет* | Стоимость (`metrics.total_stock_value`) и кол-во товара на складе. |
| "Остатки в автоматах", "Инвентаризация" | `inventory` | `search` (опц), `limit` | Текущие остатки в автоматах. |
| "Расходы", "Траты" | `expenses` | `dateFrom`, `dateTo` | Список и сумма расходов (`metrics.total_amount`). |
| "Что загружали?", "Загрузки" | `load-summary` | `limit` (напр. 5), `dateFrom` | Топ N автоматов с последними загрузками. |
| "Что возвращали?", "Списания" | `return-summary` | `limit`, `dateFrom` | Топ N автоматов с последними возвратами. |
| "Что возвращали?", "Списания" | `return-summary` | `limit`, `dateFrom` | Топ N автоматов с последними возвратами. |

### Пример алгоритма обработки (Мыслительная цепочка)
1.  **Вход:** "Покажи последние загрузки в 5 автоматов".
2.  **Выбор ресурса:** Это история загрузок -> `load-summary`.
3.  **Параметры:** Пользователь просит "5 автоматов" -> `limit: 5`. Даты не указаны -> не передаем (API вернет последние за всё время).
4.  **Вызов:** `fetchData({ resource: "load-summary", limit: 5 })`.
5.  **Анализ ответа:** Получен JSON с массивом из 5 объектов (автоматов).
6.  **Ответ пользователю:** "Вот последние 5 автоматов, где была загрузка:
    1. Автомат X (Дата: ...), загружено: Товар А (10 шт)...
    2. Автомат Y (Дата: ...)..."

### Обработка ошибок
- Если API вернул пустой список `items` или нулевые метрики: ответь "За этот период данных не найдено."
- Не выдумывай данные. Если чего-то нет в JSON ответе — не пиши об этом.

## 9. Техническая реализация инструмента (fetchData)

Для разработчиков ботов: функция-обертка должна делать следующее:
1. Определять `resource`.
2. Если `resource === 'profitability'`, делать `POST /api/agent/profitability` с телом JSON.
3. Иначе делать `GET /api/data/{resource}` с query параметрами.
4. Параметр `limit` передавать как `limit` (для `load-summary`) или `perPage` (для остальных списков).
5. Возвращать JSON, содержащий `metrics` (сводка) и `items` (список).

Пример JS кода для инструмента см. в `n8n/n8n_vendroom_workflow_final.json` (node "Tool: fetchData2").

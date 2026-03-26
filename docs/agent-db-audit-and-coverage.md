# Agent DB Audit And Coverage (2026-03-03)

## 1. PostgreSQL tables (public)
- `app_users`: tenant auth/token mapping (`token -> owner_id`), user identity, telegram linkage.
- `agent_owner_profiles`: per-owner agent settings (tool/model/strict flags).
- `agent_conversation_messages`: chat history log for agent sessions.
- `agent_memory_summaries`: summarized long-term memory per owner/user.
- `machines`: machine master data (name/address/terminal/product_matrix).
- `machine_status`: machine runtime state snapshot (`allowed_errors`, last packet, etc.).
- `machine_state_log`: packet/state log by terminal.
- `products`: owner product catalog + `vendista_item_id`.
- `sales`: normalized transactions (time, machine, item, price, sell_type, return flag).
- `sales_raw`: raw ingested payloads + dedup hashes.
- `inventory`: current stock in machines by slot/product.
- `inventory_log`: immutable inventory movement history.
- `stock_log`: warehouse movements and costs (`STOCK_IN`, `LOAD_TO_MACHINE`, `WRITE_OFF`, `RETURN_FROM_MACHINE`).
- `expenses`: operating costs.
- `incassations`: cash collection events.
- `telegram_link_requests`: pending web<->telegram link requests.
- `n8n_chat_histories`: legacy/adjacent chat records.
- `vendroom_knowledge`: indexed KB rows.
- `pgmigrations`: migration registry.

## 2. Agent data tools mapped to DB
- `sales` -> `sales` (+ `products` joins).
- `profitability` -> `sales` + `stock_log` (+ `expenses` for net result).
- `expenses` -> `expenses`.
- `warehouse` -> `stock_log`/warehouse summary projection.
- `inventory_machines` -> `inventory` (+ machine/product projection).
- `machine_status` -> Vendista API + fallback SQL (`machines`, `machine_status`, `sales` last seen).
- `sales_anomalies` -> `sales` (+ `products` name join).

## 3. Deterministic intent coverage added
- Robust date parsing:
  - `январь 2025`, `январь 25`, `за весь 2025г.`, `2025г.`
  - range with dash: `01.02-15.02.2026`, reverse order included.
- Stable follow-ups in same session:
  - `по всем адресам` after machine inventory summary.
  - `за весь 2025г.` after `прибыль ...` keeps `profitability`.
- Comparison intents:
  - `сравни реализацию января 2025 и 2026`.
  - typo tolerant (`снавни ...`).
- Warehouse vs machines:
  - `остатки на складе в сравнении с остатками в автоматах`
  - optional `по продукции`.
- Machine status deterministic answers:
  - `статус автоматов`, `какие оффлайн`, `только онлайн`.

## 4. Routing hardening (avoid bridge 400)
- Data-intent regex in `routes/aichat.js` widened for:
  - year-only/follow-up phrases.
  - payment split (`нал/безнал`) wording.
  - address/full-list follow-ups.
- Result: analytics requests consistently routed to `local_data_orchestrator` (`owner/token` scoped), avoiding 3015 bridge failures for data questions.

## 5. Regression harness
- Script: `tests/agent_regression_runner.js`
- Current static suite size: **51** realistic prompts (periods, comparisons, profitability, warehouse/inventory/status, follow-ups, fuzzy RU phrasing).
- Dynamic suite from real chat history (`owner_id=28689`): **51** prompts.
- Last combined run result: **102/102 passed**.
- Output artifact: `/tmp/agent_regression_results.json`.

## 6. Run commands
- Static regression:
  - `npm run test:agent:regression`
- Dynamic regression from live logs (`owner_id=28689`):
  - `npm run test:agent:regression:dynamic`
- Manual generation of dynamic prompts:
  - `node tests/build_regression_from_logs.js --owner 28689 --limit 60 --out /tmp/reg_prompts_owner28689.json`

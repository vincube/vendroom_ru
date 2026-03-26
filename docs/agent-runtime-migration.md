# Agent Runtime Migration (n8n -> local CLI)

## Runtime Modes

- `AGENT_RUNTIME_MODE=proxy_n8n`: legacy proxy behavior.
- `AGENT_RUNTIME_MODE=local`: run local orchestrator + CLI provider.
- `AGENT_RUNTIME_MODE=bridge_3015`: route chat to `cli_wrapper_service_pro_v2` on port `3015` (`/api/cabinet-agent/webhook`).

## Bridge 3015 Mode

Required/important env vars:

- `AGENT_BRIDGE_3015_URL` (default `http://127.0.0.1:3015/api/cabinet-agent/webhook`)
- `AGENT_BRIDGE_3015_TIMEOUT_MS` (default `120000`)
- `AGENT_BRIDGE_3015_SECRET` (optional, should match `vendroom_bridge_secret` in 3015)
- `AGENT_BRIDGE_3015_TOOL` / `AGENT_BRIDGE_3015_MODEL` (optional defaults for bridge)

Payload mapping in bridge mode:

- `ownerId` берётся из tenant token (`app_users.owner_id`)
- `chatInput`, `sessionId`, `tool`, `model` берутся из входного запроса при наличии
- `x-vendroom-bridge-secret` автоматически добавляется при заданном `AGENT_BRIDGE_3015_SECRET`

### Hybrid routing in `bridge_3015`

Для запросов по данным кабинета (продажи/реализация/прибыль/расходы/остатки/аномалии/периоды) используется локальный
`runAgentChat` в `vendroom_test` (owner-scoped SQL/tools), а не внешний bridge.

Это гарантирует:

- доступ к полной БД только в рамках `token -> owner_id`;
- корректную обработку периодов (`вчера`, `за месяц`, `февраль 2026`, и т.п.);
- отсутствие ложных ответов из «истории чата» вместо данных БД.

В `meta` ответа такой путь помечается как:

- `runtimePath: "local_data_orchestrator"`

## Owner Profile Settings (Cabinet)

Per-owner agent profile is stored in `agent_owner_profiles` and applied automatically in `bridge_3015` mode.

API:

- `GET /api/agent/profile` (tenant token required)
- `PUT /api/agent/profile` (tenant token required)

Supported profile fields:

- `enabled`
- `tool` (`gemini` | `codex`)
- `model`
- `orchestratorMode` (`quick` | `balanced` | `deep`)
- `verifyOnComplex`
- `strictGrounding`
- `fallbackToCodex`
- `fallbackCodexModel`
- `agentPresetId`
- `cliProfileId`

Notes:

- If `enabled=false`, chat returns a controlled message and does not call model runtime.
- If `strictGrounding=true`, technical/commercial answers are forced to use indexed KB context; without KB support agent must refuse guessing.
- If Gemini fails and `fallbackToCodex=true`, bridge retries through Codex.

## Security Guarantees

1. `/api/agent/*` no longer trusts `ownerId` from request body.
2. Tenant context is resolved by token from `app_users`.
3. If body `ownerId` mismatches token owner, server emits `[SECURITY_AUDIT] owner_mismatch` log.

## Local Runtime Flow

1. `POST /aichat/webhook` receives chat payload.
2. Tenant context resolved (`token -> appUserId + ownerId`).
3. Orchestrator loads memory context and selects safe tools.
4. Tools query only owner-scoped data.
5. Prompt is executed by CLI provider (`gemini` or `codex`).
6. User/assistant messages persisted into memory tables.

## Rollout Plan

1. On staging/test switch to `bridge_3015` with `AGENT_FALLBACK_N8N=true`.
2. Verify `/aichat/webhook` with real tenant tokens.
3. Validate `GET/PUT /api/agent/profile` and profile application in `meta.bridgeProfile`.
4. Enable shared secret (`vendroom_bridge_secret` + `AGENT_BRIDGE_3015_SECRET`).
5. After stability period, disable n8n fallback.

## Known Limitation

- Multipart (`file/voice`) in `local` mode currently proxies to n8n when
  `AGENT_ALLOW_MULTIPART_PROXY=true` and fallback is enabled.
  JSON chat payload works fully in local mode.

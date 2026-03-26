# Repository Guidelines

## Язык общения (важно)
- Всегда отвечай на запросы по-русски, начиная с первого сообщения. Не начинай диалог на английском, если пользователь не попросил об обратном.

## Project Structure & Module Organization
- `public/` – Front-end assets (HTML, CSS, JS). Key files:
  - `mobile-ux-overrides.css`, `mobile-extras.css` – mobile scaling and UX tweaks.
  - `inventory.html`, `inventory_log.html` – inventory pages.
  - `inventory.js`, `inventory_log.js` – page scripts.
- `routes/` – Express routes (API endpoints).
- `services/` – Business logic and DB access (e.g., `inventoryService.js`).
- `controllers/` – Vendista-facing controller helpers.

## Build, Test, and Development Commands
- Install dependencies: `npm install`
- Run server (typical): `npm start` or `node server.js` (adjust to your entry point)
- Lint (if configured): `npm run lint`
- Format (if configured): `npm run format`

## Coding Style & Naming Conventions
- JavaScript/Node: ES2019+; prefer async/await, 2-space indentation.
- Naming: camelCase for variables/functions; PascalCase for classes; kebab-case for files.
- Front-end: avoid inline styles; prefer page-scoped selectors using `body[data-page="…"]`.
- Keep functions small and focused; avoid side effects in helpers.

## Testing Guidelines
- Unit tests: place under `tests/` (Jest or similar). Name: `*.test.js`.
- API tests: supertest against Express routes where applicable.
- Run tests: `npm test`. Aim for meaningful coverage of services and controllers.

## Commit & Pull Request Guidelines
- Commits: concise imperative subject (≤72 chars), body for rationale when needed.
  - Example: `fix(inventory): compute page multiplier from slider`
- PRs: include scope/summary, linked issues, screenshots (for UI), and test notes.
- Keep diffs focused; avoid unrelated formatting churn.

## Agent-Specific Notes (CSS/UX)
- Mobile scaling: prefer CSS vars via `mobile-extras.css` and page-level rules in `mobile-ux-overrides.css`.
  - Example: `@media (max-width:900px){ body[data-page="inventory-log"]{ --page-table-mult:.4; } }`
- Use `data-page` on `<body>` to scope styles and JS.
- For tables: favor `font-size: inherit !important; padding: 0 !important;` on `th, td` for predictable scaling.

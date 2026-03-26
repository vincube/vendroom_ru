Local PostgreSQL setup
======================

1) Start a local Postgres via Docker

   - Prerequisites: Docker Desktop installed and running.
   - From the project root:

     docker compose up -d postgres

   - This starts Postgres 15 on localhost:5432 with DB/user/password = vendista.

2) Configure the app

   - Copy .env.example to .env and adjust values as needed.
   - Ensure DATABASE_URL is set, e.g.:

     DATABASE_URL=postgres://vendista:vendista@localhost:5432/vendista

3) Install dependencies and run

     npm install
     npm run start

   The server will auto-create tables on first use (sales_raw, sales) when DATABASE_URL is present.

4) How data is ingested

   - When you load the “Продажи (Список)” tab, the server fetches sales from Vendista and,
     in the background, ingests the items into Postgres (idempotently).
   - Then you can open the “Продажи (база)” tab (added dynamically) to see the same report
     served from the database. The same filters (машина, даты, возвраты, группировка) apply.

5) Troubleshooting

   - If Postgres is not reachable, /api/db endpoints return 503 or 500.
   - Ensure Docker container is healthy: docker ps; docker logs vendista-postgres
   - Ensure DATABASE_URL matches your local connection.

6) AI knowledge table

   - Run `node scripts/seed-knowledge.js` after setting `.env` to create `vendroom_knowledge`
     and populate it with sample entries. You can re-run the script any time to refresh data.
   - The server exposes `GET /api/knowledge?q=...` (and optional `limit`) so n8n or other clients
     can pull relevant facts before invoking the AI agent.

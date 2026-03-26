const path = require('path');
const { randomUUID } = require('crypto');

require('dotenv').config({ path: path.resolve(__dirname, '..', '.env') });

const { query } = require('../services/db');

const TABLE = 'vendroom_knowledge';

async function ensureTable() {
  await query(`
    CREATE TABLE IF NOT EXISTS ${TABLE} (
      id UUID PRIMARY KEY,
      title TEXT NOT NULL,
      content TEXT NOT NULL,
      tags TEXT[],
      source TEXT,
      created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
      updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
    );
  `);
  await query(`
    CREATE UNIQUE INDEX IF NOT EXISTS ${TABLE}_unique_title ON ${TABLE} (title);
  `);
}

async function seedSamples() {
  const samples = [
    {
      title: 'Vendroom AI чат',
      content: 'Vendroom AI Chat работает через n8n и нормализует входящие webhook-запросы с Telegram и веб-интерфейса.',
      tags: ['platform', 'chat'],
      source: 'seed'
    },
    {
      title: 'Правила общения Валеры',
      content: 'Валера говорит по-русски, кратко, использует домашний стиль и не рассказывает личные данные без запроса.',
      tags: ['style', 'personality'],
      source: 'seed'
    },
    {
      title: 'Подключение знаний',
      content: 'Для обогащения контекста запросов можно подключать таблицу vendroom_knowledge и вставлять результаты в meta.knowledgeSummary.',
      tags: ['knowledge', 'ai'],
      source: 'seed'
    }
  ];

  for (const sample of samples) {
    await query(
      `
      INSERT INTO ${TABLE} (id, title, content, tags, source)
      VALUES ($1, $2, $3, $4, $5)
      ON CONFLICT (title) DO UPDATE
        SET content = EXCLUDED.content,
            tags = EXCLUDED.tags,
            source = EXCLUDED.source,
            updated_at = now();
      `,
      [randomUUID(), sample.title, sample.content, sample.tags, sample.source]
    );
  }
}

async function main() {
  try {
    await ensureTable();
    await seedSamples();
    console.log('Knowledge table ready.');
  } catch (error) {
    console.error('Failed to seed knowledge', error);
    process.exitCode = 1;
  }
}

main();

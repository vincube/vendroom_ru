const express = require('express');
const router = express.Router();
const fetch = require('node-fetch');
const fs = require('fs');
const path = require('path');
const db = require('../services/db');
const userRepo = require('../services/userRepo');

const API_BASE_URL = process.env.API_BASE_URL || 'https://api.vendista.ru:99';

async function isEmailAllowedFromDb(email){
  if (!email) return false;
  const pool = db.getPool();
  if (!pool) throw new Error('DATABASE_URL is not set');
  const res = await pool.query('SELECT 1 FROM app_users WHERE LOWER(email) = LOWER($1) LIMIT 1', [email]);
  return res.rowCount > 0;
}

async function persistUserToken({ email, token, payload }) {
  if (!email) return;
  try {
    await userRepo.upsertUserOnLogin({
      email,
      token: token || null,
      userId: payload?.userId || payload?.user_id || null,
      ownerId: payload?.ownerId || payload?.owner_id || null,
      name: payload?.name || null,
      phone: payload?.phone || null
    });
  } catch (err) {
    console.warn('upsert user failed', err.message || err);
  }
}

// POST /api/token (preferred)
router.post('/token', async (req, res) => {
  try {
    const { login, password } = req.body || {};
    if (!login || !password) return res.status(400).json({ error: 'Отсутствуют обязательные параметры' });
    const allowed = await isEmailAllowedFromDb(login);
    if (!allowed) return res.status(403).json({ error: 'Данный пользователь не зарегистрирован в системе Vendroom.' });
    const url = `${API_BASE_URL}/token?login=${encodeURIComponent(login)}&password=${encodeURIComponent(password)}`;
    const r = await fetch(url);
    const data = await r.json().catch(() => ({}));
    if (r.ok && data) {
      await persistUserToken({ email: login, token: data.token, payload: data });
    }
    return res.status(r.status).json(data);
  } catch (e) {
    console.error('POST /api/token', e);
    return res.status(500).json({ error: 'Внутренняя ошибка авторизации' });
  }
});



// POST /api/auth/logout (stateless)
// Front-end expects this to exist; clear auth cookies if any and return ok
router.post('/auth/logout', async (_req, res) => {
  try {
    res.setHeader('Set-Cookie', 'token=; Max-Age=0; Path=/; SameSite=Lax');
  } catch (_) {}
  return res.json({ success: true });
});

module.exports = router;

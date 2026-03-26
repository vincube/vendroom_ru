const fetch = require('node-fetch');

// Base API URL (from .env)
const API_BASE_URL = process.env.API_BASE_URL || 'https://api.vendista.ru:99';

/**
 * Robust fetch with timeout + retries for 429/5xx
 */
async function robustFetch(url, options = {}, { retries = 2, timeoutMs = 30000 } = {}) {
  for (let attempt = 0; attempt <= retries; attempt++) {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeoutMs);
    try {
      const res = await fetch(url, { ...options, signal: controller.signal });
      if (res.status === 429 || (res.status >= 500 && res.status < 600)) {
        if (attempt < retries) {
          const backoff = Math.min(1000 * Math.pow(2, attempt), 4000);
          await new Promise(r => setTimeout(r, backoff));
          continue;
        }
      }
      return res;
    } catch (e) {
      if (attempt < retries) {
        const backoff = Math.min(1000 * Math.pow(2, attempt), 4000);
        await new Promise(r => setTimeout(r, backoff));
        continue;
      }
      throw e;
    } finally {
      clearTimeout(timer);
    }
  }
}

/**
 * Simple JSON fetch with error reporting
 */
async function fetchApiData(url, errorMessagePrefix) {
  try {
    const response = await robustFetch(url, { method: 'GET', headers: { Accept: 'application/json' } });
    if (!response.ok) {
      const text = await response.text();
      throw new Error(`${errorMessagePrefix}: ${response.status} - ${text.slice(0, 200)}`);
    }
    return response.json();
  } catch (e) {
    console.error(`Exception in fetchApiData (${errorMessagePrefix}):`, e);
    throw e;
  }
}

// Removed addQueryParam function

/**
 * Unified Vendista API call
 */
async function _vendistaApiFetch(endpoint, method = 'get', token = null, payload = null, queryParams = {}) {
  const urlObj = new URL(`${API_BASE_URL}${endpoint}`);
  
  if (token) urlObj.searchParams.append('token', token);
  
  if (queryParams && typeof queryParams === 'object') {
    for (const [k, v] of Object.entries(queryParams)) {
      if (v !== undefined && v !== null && v !== '') { // Only append if value is not empty
        urlObj.searchParams.append(k, v);
      }
    }
  }
  
  const url = urlObj.toString(); // This will correctly form the URL with ? and &
  function redactUrl(u){
    try{
      const x = new URL(u);
      ['token','authorization','auth','idempotency-key','login','password'].forEach((k)=>{
        if (x.searchParams.has(k)) x.searchParams.set(k, '[redacted]');
      });
      return x.pathname + (x.search || '');
    }catch(_){ return u; }
  }
  if (process.env.DEBUG_API_URLS === '1') {
    try{ console.log('API:', redactUrl(url)); }catch(_){ }
  }

  const headers = { Accept: 'application/json' };

  const opts = { method: method.toUpperCase(), headers };
  if (payload != null && opts.method !== 'GET') {
    headers['Content-Type'] = 'application/json';
    opts.body = JSON.stringify(payload);
  }

  const res = await robustFetch(url, opts);
  const ct = res.headers.get('content-type') || '';
  try {
    if (ct.includes('application/json')) {
      return await res.json();
    } else {
      const text = await res.text();
      return { success: res.ok, text };
    }
  } catch (e) {
    return { success: false, error: 'Invalid JSON from API' };
  }
}

module.exports = { API_BASE_URL, fetchApiData, _vendistaApiFetch, fetch, robustFetch };

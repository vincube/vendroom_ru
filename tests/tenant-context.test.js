const test = require('node:test');
const assert = require('node:assert/strict');

const {
  normalizeToken,
  extractTokenFromRequest
} = require('../services/tenantContextService');

test('normalizeToken trims and rejects empty values', () => {
  assert.equal(normalizeToken('  abc  '), 'abc');
  assert.equal(normalizeToken('   '), null);
  assert.equal(normalizeToken(null), null);
});

test('extractTokenFromRequest reads bearer header first', () => {
  const req = {
    headers: { authorization: 'Bearer secret-token' },
    body: { token: 'body-token' },
    query: { token: 'query-token' }
  };
  assert.equal(extractTokenFromRequest(req), 'secret-token');
});

test('extractTokenFromRequest falls back to body and query', () => {
  const reqBodyOnly = {
    headers: {},
    body: { token: 'body-token' },
    query: {}
  };
  assert.equal(extractTokenFromRequest(reqBodyOnly), 'body-token');

  const reqQueryOnly = {
    headers: {},
    body: {},
    query: { token: 'query-token' }
  };
  assert.equal(extractTokenFromRequest(reqQueryOnly), 'query-token');
});

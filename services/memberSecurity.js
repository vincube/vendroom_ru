const crypto = require('crypto');

const SCRYPT_PREFIX = 'scrypt';
const KEY_LEN = 64;

function hashPassword(password) {
  const raw = typeof password === 'string' ? password : '';
  if (raw.length < 4) throw new Error('Пароль должен быть не короче 4 символов');
  const salt = crypto.randomBytes(16).toString('hex');
  const hash = crypto.scryptSync(raw, salt, KEY_LEN).toString('hex');
  return `${SCRYPT_PREFIX}$${salt}$${hash}`;
}

function verifyPassword(password, storedHash) {
  const raw = typeof password === 'string' ? password : '';
  const parts = String(storedHash || '').split('$');
  if (parts.length !== 3 || parts[0] !== SCRYPT_PREFIX) return false;
  const [, salt, hashHex] = parts;
  const calculated = crypto.scryptSync(raw, salt, KEY_LEN);
  const expected = Buffer.from(hashHex, 'hex');
  if (expected.length !== calculated.length) return false;
  return crypto.timingSafeEqual(expected, calculated);
}

module.exports = {
  hashPassword,
  verifyPassword
};

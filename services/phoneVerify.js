const telephony = require('./telephony');

async function startVerification(phone) {
  return telephony.startVerification(phone);
}

async function checkVerification(phone, code) {
  return telephony.checkVerification(phone, code);
}

function normalizePhone(raw) {
  if (!raw) return null;
  const trimmed = String(raw).trim();
  if (trimmed.startsWith('+')) return trimmed.replace(/[^\d+]/g, '');
  const digits = trimmed.replace(/\D/g, '');
  if (digits.length === 10) return `+1${digits}`;
  if (digits.length === 11 && digits.startsWith('1')) return `+${digits}`;
  return `+${digits}`;
}

module.exports = { startVerification, checkVerification, normalizePhone };

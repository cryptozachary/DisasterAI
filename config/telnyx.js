const API_BASE = 'https://api.telnyx.com/v2';

const apiKey = process.env.TELNYX_API_KEY || '';
const from = process.env.TELNYX_PHONE_NUMBER || '';
const connectionId = process.env.TELNYX_CONNECTION_ID || '';
const messagingProfileId = process.env.TELNYX_MESSAGING_PROFILE_ID || '';
const verifyProfileId = process.env.TELNYX_VERIFY_PROFILE_ID || '';
const publicKey = process.env.TELNYX_PUBLIC_KEY || '';

const isConfigured = Boolean(apiKey && from);

async function telnyxFetch(method, pathname, body) {
  if (!apiKey) throw new Error('TELNYX_API_KEY not configured');
  const res = await fetch(`${API_BASE}${pathname}`, {
    method,
    headers: {
      Authorization: `Bearer ${apiKey}`,
      'Content-Type': 'application/json',
      Accept: 'application/json',
    },
    body: body ? JSON.stringify(body) : undefined,
  });
  const text = await res.text();
  let data = null;
  try { data = text ? JSON.parse(text) : null; } catch { data = { raw: text }; }
  if (!res.ok) {
    const msg = data && data.errors ? data.errors.map((e) => e.detail || e.title).join('; ') : `HTTP ${res.status}`;
    const err = new Error(`Telnyx ${method} ${pathname} failed: ${msg}`);
    err.status = res.status;
    err.data = data;
    throw err;
  }
  return data;
}

module.exports = {
  apiKey,
  from,
  connectionId,
  messagingProfileId,
  verifyProfileId,
  publicKey,
  isConfigured,
  telnyxFetch,
};

const crypto = require('crypto');
const User = require('../models/User');

function sign(body, secret) {
  return crypto.createHmac('sha256', secret).update(body).digest('hex');
}

async function fire({ userId, event, payload }) {
  try {
    const user = await User.findById(userId).select('webhookUrl webhookSecret');
    if (!user || !user.webhookUrl) return;
    const body = JSON.stringify({ event, at: new Date().toISOString(), ...payload });
    const headers = { 'Content-Type': 'application/json', 'X-DisasterAI-Event': event };
    if (user.webhookSecret) headers['X-DisasterAI-Signature'] = sign(body, user.webhookSecret);
    const ctrl = new AbortController();
    const to = setTimeout(() => ctrl.abort(), 4000);
    try {
      await fetch(user.webhookUrl, { method: 'POST', headers, body, signal: ctrl.signal });
    } finally {
      clearTimeout(to);
    }
  } catch (err) {
    console.warn('webhook fire failed:', err.message);
  }
}

module.exports = { fire, sign };

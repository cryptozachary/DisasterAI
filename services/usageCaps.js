const User = require('../models/User');

const CAPS = {
  calls: parseInt(process.env.CAP_CALLS_PER_MONTH, 10) || 60,
  sms: parseInt(process.env.CAP_SMS_PER_MONTH, 10) || 200,
  aiTurns: parseInt(process.env.CAP_AI_TURNS_PER_MONTH, 10) || 800,
};

function monthKey(d = new Date()) {
  return `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, '0')}`;
}

async function snapshot(user) {
  const u = user.monthUsage || {};
  const fresh = u.month !== monthKey();
  return {
    month: monthKey(),
    calls: fresh ? 0 : u.calls || 0,
    sms: fresh ? 0 : u.sms || 0,
    aiTurns: fresh ? 0 : u.aiTurns || 0,
    caps: CAPS,
  };
}

async function check(userId, field) {
  const user = await User.findById(userId).select('monthUsage');
  if (!user) return { ok: false, reason: 'user-not-found' };
  const snap = await snapshot(user);
  if (snap[field] >= CAPS[field]) {
    return { ok: false, reason: 'cap-reached', field, limit: CAPS[field], used: snap[field] };
  }
  return { ok: true, remaining: CAPS[field] - snap[field] };
}

async function inc(userId, field, n = 1) {
  const user = await User.findById(userId).select('monthUsage');
  if (!user) return;
  const snap = await snapshot(user);
  snap[field] = (snap[field] || 0) + n;
  await User.updateOne(
    { _id: userId },
    { $set: { monthUsage: { month: snap.month, calls: snap.calls, sms: snap.sms, aiTurns: snap.aiTurns } } }
  );
}

module.exports = { check, inc, snapshot, CAPS };

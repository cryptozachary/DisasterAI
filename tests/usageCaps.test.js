const test = require('node:test');
const assert = require('node:assert/strict');

const { snapshot, CAPS } = require('../services/usageCaps');

test('snapshot resets when month differs', async () => {
  const stale = { monthUsage: { month: '1999-01', calls: 99, sms: 99, aiTurns: 99 } };
  const snap = await snapshot(stale);
  assert.equal(snap.calls, 0);
  assert.equal(snap.sms, 0);
  assert.equal(snap.aiTurns, 0);
  assert.notEqual(snap.month, '1999-01');
});

test('snapshot preserves counters when month matches', async () => {
  const d = new Date();
  const month = `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, '0')}`;
  const fresh = { monthUsage: { month, calls: 3, sms: 7, aiTurns: 12 } };
  const snap = await snapshot(fresh);
  assert.equal(snap.calls, 3);
  assert.equal(snap.sms, 7);
  assert.equal(snap.aiTurns, 12);
});

test('CAPS are positive integers', () => {
  for (const k of ['calls', 'sms', 'aiTurns']) {
    assert.equal(typeof CAPS[k], 'number');
    assert.ok(CAPS[k] > 0);
  }
});

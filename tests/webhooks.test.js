const test = require('node:test');
const assert = require('node:assert/strict');
const crypto = require('node:crypto');

const { sign } = require('../services/webhooks');

test('sign produces stable HMAC-SHA256 hex matching crypto', () => {
  const body = JSON.stringify({ event: 'panic.triggered', foo: 'bar' });
  const secret = 'test-secret';
  const expected = crypto.createHmac('sha256', secret).update(body).digest('hex');
  assert.equal(sign(body, secret), expected);
});

test('sign differs when body or secret differs', () => {
  const a = sign('{}', 's1');
  const b = sign('{}', 's2');
  const c = sign('{"x":1}', 's1');
  assert.notEqual(a, b);
  assert.notEqual(a, c);
});

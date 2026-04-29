const test = require('node:test');
const assert = require('node:assert/strict');

const { resolved, voiceIdFor } = require('../services/voicePresets');

test('resolved() returns non-empty list with id+label+voiceId', () => {
  const list = resolved();
  assert.ok(list.length > 0);
  for (const v of list) {
    assert.equal(typeof v.id, 'string');
    assert.equal(typeof v.label, 'string');
    assert.equal(typeof v.voiceId, 'string');
  }
});

test('voiceIdFor returns a string for a known id and null for unknown', () => {
  const first = resolved()[0];
  assert.equal(typeof voiceIdFor(first.id), 'string');
  assert.equal(voiceIdFor('no-such-preset'), null);
  assert.equal(voiceIdFor(''), null);
  assert.equal(voiceIdFor(null), null);
});

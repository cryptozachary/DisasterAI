const test = require('node:test');
const assert = require('node:assert/strict');

const { compose, presets } = require('../services/scenarioTemplate');

test('presets returns non-empty lists with id+label', () => {
  const p = presets();
  for (const key of ['relationships', 'reasons', 'urgencies']) {
    assert.ok(p[key].length > 0, `${key} should be non-empty`);
    for (const item of p[key]) {
      assert.equal(typeof item.id, 'string');
      assert.equal(typeof item.label, 'string');
    }
  }
});

test('compose produces required scenario fields from valid inputs', () => {
  const s = compose({
    callerName: 'Sam',
    relationship: 'friend',
    reason: 'needs-help',
    urgency: 'urgent',
    detail: 'car broke down on the highway',
  });
  assert.ok(s.name.includes('Sam'));
  assert.ok(s.systemPrompt.includes('Sam'));
  assert.ok(s.systemPrompt.toLowerCase().includes('car broke down'));
  assert.ok(s.openingLine.includes('Sam'));
  assert.ok(s.openingLineAlt && s.openingLineAlt !== s.openingLine);
});

test('compose falls back to sensible defaults for unknown/empty ids', () => {
  const s = compose({});
  assert.ok(s.name.length > 0);
  assert.ok(s.systemPrompt.length > 0);
  assert.ok(s.openingLine.length > 0);
});

test('compose strips overly long caller names and detail', () => {
  const huge = 'x'.repeat(500);
  const s = compose({ callerName: huge, detail: huge });
  assert.ok(s.systemPrompt.length < 4000);
});

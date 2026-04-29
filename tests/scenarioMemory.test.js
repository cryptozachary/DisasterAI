const test = require('node:test');
const assert = require('node:assert/strict');

const { buildMemoryLine, summarizeTurns } = require('../services/scenarioMemory');

test('buildMemoryLine returns empty string for empty summary', () => {
  assert.equal(buildMemoryLine(''), '');
  assert.equal(buildMemoryLine(null), '');
  assert.equal(buildMemoryLine(undefined), '');
});

test('buildMemoryLine wraps a summary in the expected prefix', () => {
  const line = buildMemoryLine('they agreed to meet Saturday');
  assert.ok(line.startsWith('Previously with this user:'));
  assert.ok(line.includes('they agreed to meet Saturday'));
});

test('summarizeTurns returns empty string for empty turns (no API call)', async () => {
  assert.equal(await summarizeTurns([]), '');
  assert.equal(await summarizeTurns(null), '');
  assert.equal(await summarizeTurns(undefined), '');
});

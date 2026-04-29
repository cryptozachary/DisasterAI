const test = require('node:test');
const assert = require('node:assert/strict');

const { pickOpener } = require('../services/rescue');

test('pickOpener returns variant A when no alt exists', () => {
  const scenario = { openingLine: 'hello', openingLineAlt: null, openingAudioPath: '/a.mp3' };
  for (let i = 0; i < 20; i++) {
    const r = pickOpener(scenario);
    assert.equal(r.variant, 'A');
    assert.equal(r.text, 'hello');
    assert.equal(r.audioPath, '/a.mp3');
  }
});

test('pickOpener can pick B when alt exists and B has history', () => {
  const scenario = {
    openingLine: 'a',
    openingLineAlt: 'b',
    openingAudioPath: '/a.mp3',
    openingAudioPathAlt: '/b.mp3',
    variantA: { uses: 10, completions: 2, worked: 1, didntWork: 5, awkward: 0 },
    variantB: { uses: 10, completions: 9, worked: 9, didntWork: 0, awkward: 0 },
  };
  let bWins = 0;
  const N = 500;
  for (let i = 0; i < N; i++) {
    if (pickOpener(scenario).variant === 'B') bWins++;
  }
  assert.ok(bWins > N * 0.6, `expected B to win most of the time, got ${bWins}/${N}`);
});

test('pickOpener returns correct text+audio pair for chosen variant', () => {
  const scenario = {
    openingLine: 'a',
    openingLineAlt: 'b',
    openingAudioPath: '/a.mp3',
    openingAudioPathAlt: '/b.mp3',
  };
  for (let i = 0; i < 20; i++) {
    const r = pickOpener(scenario);
    if (r.variant === 'A') {
      assert.equal(r.text, 'a');
      assert.equal(r.audioPath, '/a.mp3');
    } else {
      assert.equal(r.text, 'b');
      assert.equal(r.audioPath, '/b.mp3');
    }
  }
});

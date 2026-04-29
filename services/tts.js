const fs = require('fs');
const path = require('path');
const crypto = require('crypto');

const elevenlabs = require('../config/elevenlabs');

const AUDIO_ROOT = path.join(__dirname, '..', 'public', 'audio');
const OPENERS_DIR = path.join(AUDIO_ROOT, 'openers');
const CACHE_DIR = path.join(AUDIO_ROOT, 'cache');

function ensureDirs() {
  for (const dir of [AUDIO_ROOT, OPENERS_DIR, CACHE_DIR]) {
    if (!fs.existsSync(dir)) fs.mkdirSync(dir, { recursive: true });
  }
}

function hashKey(text, voiceId) {
  return crypto.createHash('sha256').update(`${voiceId || ''}::${text}`).digest('hex').slice(0, 32);
}

function publicAudioUrl(relPath) {
  const base = process.env.PUBLIC_URL || `http://localhost:${process.env.PORT || 3000}`;
  return `${base.replace(/\/$/, '')}/public/audio/${relPath.replace(/\\/g, '/')}`;
}

async function renderOpener(scenario, variant = 'A') {
  ensureDirs();
  if (!elevenlabs.isEnabled()) return null;
  const line = variant === 'B' ? scenario.openingLineAlt : scenario.openingLine;
  if (!line) return null;
  const suffix = variant === 'B' ? '-b' : '';
  const filename = `${scenario._id}${suffix}.mp3`;
  const absPath = path.join(OPENERS_DIR, filename);
  const buf = await elevenlabs.synthesize(line, scenario.elevenLabsVoiceId);
  fs.writeFileSync(absPath, buf);
  return `openers/${filename}`;
}

async function renderRuntime(text, voiceId) {
  ensureDirs();
  if (!elevenlabs.isEnabled() || !elevenlabs.runtimeEnabled) return null;
  const key = hashKey(text, voiceId);
  const filename = `${key}.mp3`;
  const absPath = path.join(CACHE_DIR, filename);
  const relPath = `cache/${filename}`;
  if (fs.existsSync(absPath)) return relPath;
  try {
    const buf = await elevenlabs.synthesize(text, voiceId);
    fs.writeFileSync(absPath, buf);
    return relPath;
  } catch (err) {
    console.error('TTS runtime render failed:', err.message);
    return null;
  }
}

function openerAudioPath(scenario, variant = 'A') {
  const rel = variant === 'B' ? scenario.openingAudioPathAlt : scenario.openingAudioPath;
  if (!rel) return null;
  const abs = path.join(AUDIO_ROOT, rel);
  return fs.existsSync(abs) ? rel : null;
}

module.exports = { renderOpener, renderRuntime, publicAudioUrl, openerAudioPath, ensureDirs };

// Curated voice presets. Mapped to ElevenLabs voice IDs via env vars so
// admins can swap voices without code changes. IDs fall back to public
// ElevenLabs defaults that exist in most accounts.
const PRESETS = [
  { id: 'friend-f',  label: 'Friend (warm, female)',    envKey: 'ELEVENLABS_VOICE_FRIEND_F',  fallback: 'EXAVITQu4vr4xnSDxMaL' },
  { id: 'friend-m',  label: 'Friend (warm, male)',      envKey: 'ELEVENLABS_VOICE_FRIEND_M',  fallback: 'TxGEqnHWrfWFTfGW9XjX' },
  { id: 'boss-f',    label: 'Boss (firm, female)',      envKey: 'ELEVENLABS_VOICE_BOSS_F',    fallback: 'ThT5KcBeYPX3keUQqHPh' },
  { id: 'boss-m',    label: 'Boss (firm, male)',        envKey: 'ELEVENLABS_VOICE_BOSS_M',    fallback: 'VR6AewLTigWG4xSOukaG' },
  { id: 'mom',       label: 'Mom (caring)',             envKey: 'ELEVENLABS_VOICE_MOM',       fallback: 'oWAxZoHRU5Bnl44gLLrg' },
  { id: 'dad',       label: 'Dad (steady)',             envKey: 'ELEVENLABS_VOICE_DAD',       fallback: 'ErXwobaYiN019PkySvjV' },
  { id: 'neighbor',  label: 'Neighbor (casual)',        envKey: 'ELEVENLABS_VOICE_NEIGHBOR',  fallback: 'pNInz6obpgDQGcFmaJgB' },
];

function resolved() {
  return PRESETS.map((p) => ({
    id: p.id,
    label: p.label,
    voiceId: (process.env[p.envKey] || p.fallback || '').trim() || null,
  })).filter((p) => p.voiceId);
}

function voiceIdFor(presetId) {
  if (!presetId) return null;
  const match = resolved().find((p) => p.id === presetId);
  return match ? match.voiceId : null;
}

module.exports = { resolved, voiceIdFor };

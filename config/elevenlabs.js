const apiKey = process.env.ELEVENLABS_API_KEY || null;
const defaultVoiceId = process.env.ELEVENLABS_DEFAULT_VOICE_ID || 'EXAVITQu4vr4xnSDxMaL';
const modelId = process.env.ELEVENLABS_MODEL_ID || 'eleven_turbo_v2_5';
const runtimeEnabled = process.env.ELEVENLABS_RUNTIME === '1';

function isEnabled() {
  return Boolean(apiKey);
}

async function synthesize(text, voiceId) {
  if (!apiKey) throw new Error('ELEVENLABS_API_KEY not set');
  const vid = voiceId || defaultVoiceId;
  const res = await fetch(`https://api.elevenlabs.io/v1/text-to-speech/${vid}?output_format=mp3_44100_128`, {
    method: 'POST',
    headers: {
      'xi-api-key': apiKey,
      'Content-Type': 'application/json',
      Accept: 'audio/mpeg',
    },
    body: JSON.stringify({
      text,
      model_id: modelId,
      voice_settings: { stability: 0.45, similarity_boost: 0.75, style: 0.3, use_speaker_boost: true },
    }),
  });
  if (!res.ok) {
    const body = await res.text().catch(() => '');
    throw new Error(`ElevenLabs TTS failed ${res.status}: ${body.slice(0, 200)}`);
  }
  const buf = Buffer.from(await res.arrayBuffer());
  return buf;
}

module.exports = { isEnabled, synthesize, defaultVoiceId, modelId, runtimeEnabled };

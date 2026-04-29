const express = require('express');

const { telnyxFetch } = require('../config/telnyx');
const { openerFor, handleUserSpeech, markCompletion, saveRecording } = require('../services/dialogEngine');

const router = express.Router();

function encodeState(obj) {
  return Buffer.from(JSON.stringify(obj)).toString('base64');
}
function decodeState(str) {
  if (!str) return null;
  try { return JSON.parse(Buffer.from(str, 'base64').toString('utf8')); } catch { return null; }
}

async function cc(callControlId, action, payload) {
  return telnyxFetch('POST', `/calls/${encodeURIComponent(callControlId)}/actions/${action}`, payload);
}

async function speakOrPlay(callControlId, { text, audioUrl, voice, clientState }) {
  if (audioUrl) {
    return cc(callControlId, 'playback_start', {
      audio_url: audioUrl,
      client_state: encodeState(clientState),
    });
  }
  return cc(callControlId, 'speak', {
    payload: text,
    voice: voice || 'female',
    language: 'en-US',
    payload_type: 'text',
    client_state: encodeState(clientState),
  });
}

async function startTranscription(callControlId) {
  try {
    await cc(callControlId, 'transcription_start', {
      language: 'en',
      transcription_engine: 'A',
      interim_results: false,
    });
  } catch (err) {
    console.error('telnyx transcription_start failed', err.message);
  }
}

async function stopTranscription(callControlId) {
  try {
    await cc(callControlId, 'transcription_stop', {});
  } catch {}
}

router.post('/events', async (req, res) => {
  res.sendStatus(200);

  const evt = req.body && req.body.data;
  if (!evt) return;
  const type = evt.event_type;
  const payload = evt.payload || {};
  const callControlId = payload.call_control_id;
  const state = decodeState(payload.client_state);

  const { scenarioId, userId, variant, panic, record, test } = req.query;

  try {
    if (type === 'call.answered') {
      if (test === '1') {
        await speakOrPlay(callControlId, {
          text: 'This is a DisasterAI test call. If you hear this, your number is set up correctly. Goodbye.',
          clientState: { kind: 'wrap' },
        });
        return;
      }

      if (record === '1') {
        try {
          await cc(callControlId, 'record_start', { format: 'mp3', channels: 'single' });
        } catch (err) {
          console.error('telnyx record_start failed', err.message);
        }
      }

      const ctx = await openerFor({
        scenarioId,
        userId,
        variant,
        callSid: callControlId,
        isPanic: panic === '1',
      });
      if (!ctx.scenario) {
        await speakOrPlay(callControlId, {
          text: 'This rescue call is no longer available. Goodbye.',
          clientState: { kind: 'wrap' },
        });
        return;
      }

      if (ctx.scenario.ambientAudioUrl) {
        cc(callControlId, 'playback_start', { audio_url: ctx.scenario.ambientAudioUrl, loop: 'infinity' }).catch(() => {});
      }

      await speakOrPlay(callControlId, {
        text: ctx.opener.text,
        audioUrl: ctx.opener.audioUrl,
        voice: ctx.scenario.voice,
        clientState: { kind: 'opener' },
      });
      return;
    }

    if (type === 'call.speak.ended' || type === 'call.playback.ended') {
      if (!state) return;
      if (state.kind === 'wrap') {
        await cc(callControlId, 'hangup', {});
      } else if (state.kind === 'opener' || state.kind === 'runtime') {
        await startTranscription(callControlId);
      }
      return;
    }

    if (type === 'call.transcription') {
      const t = payload.transcription_data || {};
      if (!t.is_final) return;
      const userText = (t.transcript || '').trim();
      if (!userText) return;
      await stopTranscription(callControlId);

      const result = await handleUserSpeech({ callSid: callControlId, userText });
      if (!result.ok) {
        await speakOrPlay(callControlId, {
          text: 'This call is no longer active. Goodbye.',
          clientState: { kind: 'wrap' },
        });
        return;
      }
      await speakOrPlay(callControlId, {
        text: result.aiText,
        audioUrl: result.runtimeUrl,
        voice: result.scenario.voice,
        clientState: { kind: result.wrapUp ? 'wrap' : 'runtime' },
      });
      return;
    }

    if (type === 'call.hangup') {
      const durationSec = payload.call_duration_secs != null
        ? payload.call_duration_secs
        : (payload.end_time && payload.start_time
          ? Math.round((new Date(payload.end_time) - new Date(payload.start_time)) / 1000)
          : null);
      const hangupCause = payload.hangup_cause || '';
      let status = 'completed';
      if (hangupCause === 'call_rejected') status = 'busy';
      else if (hangupCause === 'originator_cancel' || hangupCause === 'timeout') status = 'no-answer';
      else if (hangupCause === 'normal_clearing') status = 'completed';
      await markCompletion(callControlId, status, durationSec);
      return;
    }

    if (type === 'call.recording.saved') {
      const urls = payload.recording_urls || {};
      const mp3 = urls.mp3 || urls.wav || null;
      await saveRecording(callControlId, mp3, payload.recording_id || null);
      return;
    }
  } catch (err) {
    console.error('telnyx voice event error', type, err.message);
  }
});

module.exports = router;

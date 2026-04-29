const express = require('express');

const { twiml } = require('../config/twilio');
const { openerFor, handleUserSpeech, markCompletion, saveRecording } = require('../services/dialogEngine');

const router = express.Router();

function actionUrl(callSid, scenarioId, variant) {
  const qs = new URLSearchParams({ scenarioId, callSid, variant: variant || 'A' });
  return `/voice/turn?${qs.toString()}`;
}

function speakInto(node, scenario, text, audioUrl) {
  if (audioUrl) {
    node.play(audioUrl);
  } else {
    node.say({ voice: scenario.voice || 'Polly.Joanna' }, text);
  }
}

function gatherOpts(callSid, scenarioId, variant) {
  return {
    input: 'speech',
    speechTimeout: 'auto',
    actionOnEmptyResult: true,
    action: actionUrl(callSid, scenarioId, variant),
    method: 'POST',
  };
}

router.post('/incoming', async (req, res) => {
  const { scenarioId, userId, panic, variant } = req.query;
  const callSid = req.body.CallSid;

  const response = new twiml.VoiceResponse();
  try {
    const ctx = await openerFor({ scenarioId, userId, variant, callSid, isPanic: panic === '1' });
    if (!ctx.scenario) {
      response.say('This rescue call is no longer available. Goodbye.');
      response.hangup();
      return res.type('text/xml').send(response.toString());
    }
    const { scenario, opener } = ctx;

    if (scenario.ambientAudioUrl) {
      response.play({ loop: 1 }, scenario.ambientAudioUrl);
    }

    const gather = response.gather(gatherOpts(callSid, scenarioId, opener.variant));
    speakInto(gather, scenario, opener.text, opener.audioUrl);

    response.redirect({ method: 'POST' }, actionUrl(callSid, scenarioId, opener.variant));
  } catch (err) {
    console.error('incoming error', err);
    response.say('Sorry, something went wrong.');
    response.hangup();
  }

  res.type('text/xml').send(response.toString());
});

router.post('/turn', async (req, res) => {
  const { scenarioId, callSid, variant } = req.query;
  const userSpeech = (req.body.SpeechResult || '').trim();

  const response = new twiml.VoiceResponse();
  try {
    if (!userSpeech) {
      const gather = response.gather(gatherOpts(callSid, scenarioId, variant));
      gather.say('Are you still there?');
      response.hangup();
      return res.type('text/xml').send(response.toString());
    }

    const result = await handleUserSpeech({ callSid, userText: userSpeech });
    if (!result.ok) {
      response.say('This call is no longer active. Goodbye.');
      response.hangup();
      return res.type('text/xml').send(response.toString());
    }

    const { scenario, aiText, wrapUp, runtimeUrl: audioUrl } = result;

    if (wrapUp) {
      speakInto(response, scenario, aiText, audioUrl);
      response.hangup();
    } else {
      const gather = response.gather(gatherOpts(callSid, scenarioId, variant));
      speakInto(gather, scenario, aiText, audioUrl);
      response.redirect({ method: 'POST' }, actionUrl(callSid, scenarioId, variant));
    }
  } catch (err) {
    console.error('turn error', err);
    response.say('Hold on, I have to go. Talk soon.');
    response.hangup();
  }

  res.type('text/xml').send(response.toString());
});

router.post('/status', async (req, res) => {
  const { CallSid, CallStatus, CallDuration } = req.body;
  try {
    await markCompletion(CallSid, CallStatus, CallDuration);
  } catch (err) {
    console.error('status error', err);
  }
  res.sendStatus(204);
});

router.post('/recording', async (req, res) => {
  const { CallSid, RecordingUrl, RecordingSid } = req.body;
  try {
    await saveRecording(CallSid, RecordingUrl ? `${RecordingUrl}.mp3` : null, RecordingSid || null);
  } catch (err) {
    console.error('recording error', err);
  }
  res.sendStatus(204);
});

module.exports = router;

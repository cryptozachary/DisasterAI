const twilioCfg = require('../../config/twilio');

const provider = 'twilio';

function requireClient() {
  if (!twilioCfg.isConfigured || !twilioCfg.client) {
    throw new Error('Twilio is not configured (TWILIO_ACCOUNT_SID / TWILIO_AUTH_TOKEN missing)');
  }
  return twilioCfg.client;
}

async function sendSms({ to, body, mediaUrl }) {
  const client = requireClient();
  const opts = { to, from: twilioCfg.from, body };
  if (mediaUrl && mediaUrl.length) opts.mediaUrl = mediaUrl;
  const msg = await client.messages.create(opts);
  return { sid: msg.sid, provider };
}

async function placeCall({ to, webhookBase, scenarioId, userId, variant, isPanic, record, recordingBase }) {
  const client = requireClient();
  const qs = new URLSearchParams({
    scenarioId: String(scenarioId),
    userId: String(userId),
    variant: variant || 'A',
  });
  if (isPanic) qs.set('panic', '1');

  const opts = {
    to,
    from: twilioCfg.from,
    url: `${webhookBase}/voice/incoming?${qs.toString()}`,
    method: 'POST',
    statusCallback: `${webhookBase}/voice/status`,
    statusCallbackMethod: 'POST',
    statusCallbackEvent: ['completed', 'no-answer', 'busy', 'failed'],
  };
  if (record) {
    opts.record = true;
    opts.recordingStatusCallback = `${recordingBase || webhookBase}/voice/recording`;
    opts.recordingStatusCallbackMethod = 'POST';
    opts.recordingStatusCallbackEvent = ['completed'];
  }
  const call = await client.calls.create(opts);
  return { sid: call.sid, provider };
}

async function placeTestCall({ to }) {
  const client = requireClient();
  const twimlBin = `<Response><Say voice="Polly.Joanna">This is a DisasterAI test call. If you hear this, your number is set up correctly. Goodbye.</Say><Hangup/></Response>`;
  const call = await client.calls.create({ to, from: twilioCfg.from, twiml: twimlBin });
  return { sid: call.sid, provider };
}

async function startVerification(phone) {
  const client = requireClient();
  if (!twilioCfg.verifySid) throw new Error('TWILIO_VERIFY_SID not configured');
  return client.verify.v2.services(twilioCfg.verifySid).verifications.create({ to: phone, channel: 'sms' });
}

async function checkVerification(phone, code) {
  const client = requireClient();
  if (!twilioCfg.verifySid) throw new Error('TWILIO_VERIFY_SID not configured');
  const check = await client.verify.v2.services(twilioCfg.verifySid).verificationChecks.create({ to: phone, code });
  return check.status === 'approved';
}

module.exports = { provider, sendSms, placeCall, placeTestCall, startVerification, checkVerification };

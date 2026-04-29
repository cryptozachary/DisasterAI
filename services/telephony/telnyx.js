const telnyxCfg = require('../../config/telnyx');

const provider = 'telnyx';

function requireCreds() {
  if (!telnyxCfg.isConfigured) {
    throw new Error('Telnyx is not configured (TELNYX_API_KEY / TELNYX_PHONE_NUMBER missing)');
  }
}

async function sendSms({ to, body, mediaUrl }) {
  requireCreds();
  const payload = { to, from: telnyxCfg.from, text: body };
  if (telnyxCfg.messagingProfileId) payload.messaging_profile_id = telnyxCfg.messagingProfileId;
  if (mediaUrl && mediaUrl.length) payload.media_urls = Array.isArray(mediaUrl) ? mediaUrl : [mediaUrl];
  const res = await telnyxCfg.telnyxFetch('POST', '/messages', payload);
  const id = res && res.data ? res.data.id : null;
  return { sid: id, provider };
}

async function placeCall({ to, webhookBase, scenarioId, userId, variant, isPanic, record }) {
  requireCreds();
  if (!telnyxCfg.connectionId) throw new Error('TELNYX_CONNECTION_ID not configured');

  const qs = new URLSearchParams({
    scenarioId: String(scenarioId),
    userId: String(userId),
    variant: variant || 'A',
  });
  if (isPanic) qs.set('panic', '1');
  if (record) qs.set('record', '1');

  const payload = {
    connection_id: telnyxCfg.connectionId,
    to,
    from: telnyxCfg.from,
    webhook_url: `${webhookBase}/voice/telnyx/events?${qs.toString()}`,
    webhook_url_method: 'POST',
    timeout_secs: 30,
    time_limit_secs: 600,
  };
  if (record) {
    payload.record = 'record-from-answer';
    payload.record_channels = 'single';
    payload.record_format = 'mp3';
  }
  const res = await telnyxCfg.telnyxFetch('POST', '/calls', payload);
  const sid = res && res.data ? res.data.call_control_id : null;
  return { sid, provider };
}

async function placeTestCall({ to, webhookBase }) {
  requireCreds();
  if (!telnyxCfg.connectionId) throw new Error('TELNYX_CONNECTION_ID not configured');
  const payload = {
    connection_id: telnyxCfg.connectionId,
    to,
    from: telnyxCfg.from,
    webhook_url: `${webhookBase}/voice/telnyx/events?test=1`,
    webhook_url_method: 'POST',
    timeout_secs: 30,
  };
  const res = await telnyxCfg.telnyxFetch('POST', '/calls', payload);
  const sid = res && res.data ? res.data.call_control_id : null;
  return { sid, provider };
}

async function startVerification(phone) {
  requireCreds();
  if (!telnyxCfg.verifyProfileId) throw new Error('TELNYX_VERIFY_PROFILE_ID not configured');
  return telnyxCfg.telnyxFetch('POST', '/verifications/sms', {
    phone_number: phone,
    verify_profile_id: telnyxCfg.verifyProfileId,
  });
}

async function checkVerification(phone, code) {
  requireCreds();
  if (!telnyxCfg.verifyProfileId) throw new Error('TELNYX_VERIFY_PROFILE_ID not configured');
  try {
    const res = await telnyxCfg.telnyxFetch(
      'POST',
      `/verifications/by_phone_number/${encodeURIComponent(phone)}/actions/verify`,
      { code, verify_profile_id: telnyxCfg.verifyProfileId }
    );
    const status = res && res.data ? res.data.response_code : null;
    return status === 'accepted';
  } catch (err) {
    if (err.status === 400 || err.status === 404) return false;
    throw err;
  }
}

module.exports = { provider, sendSms, placeCall, placeTestCall, startVerification, checkVerification };

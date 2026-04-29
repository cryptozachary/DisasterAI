const twilioProvider = require('./twilio');
const telnyxProvider = require('./telnyx');

const selected = (process.env.TELEPHONY_PROVIDER || 'twilio').toLowerCase();

const active = selected === 'telnyx' ? telnyxProvider : twilioProvider;

function webhookBase() {
  const base = process.env.PUBLIC_URL || `http://localhost:${process.env.PORT || 3000}`;
  return base.replace(/\/$/, '');
}

module.exports = {
  provider: active.provider,
  sendSms: (opts) => active.sendSms(opts),
  placeCall: (opts) => active.placeCall({ webhookBase: webhookBase(), ...opts }),
  placeTestCall: (opts) => active.placeTestCall({ webhookBase: webhookBase(), ...opts }),
  startVerification: (phone) => active.startVerification(phone),
  checkVerification: (phone, code) => active.checkVerification(phone, code),
  webhookBase,
  twilio: twilioProvider,
  telnyx: telnyxProvider,
};

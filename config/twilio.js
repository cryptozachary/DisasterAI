const twilio = require('twilio');

const hasCreds = Boolean(process.env.TWILIO_ACCOUNT_SID && process.env.TWILIO_AUTH_TOKEN);
const client = hasCreds
  ? twilio(process.env.TWILIO_ACCOUNT_SID, process.env.TWILIO_AUTH_TOKEN)
  : null;

module.exports = {
  client,
  twiml: twilio.twiml,
  from: process.env.TWILIO_PHONE_NUMBER,
  verifySid: process.env.TWILIO_VERIFY_SID,
  validateRequest: twilio.validateRequest,
  authToken: process.env.TWILIO_AUTH_TOKEN,
  isConfigured: hasCreds,
};

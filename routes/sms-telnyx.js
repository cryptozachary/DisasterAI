const express = require('express');
const { processInbound } = require('../services/inboundSms');
const telephony = require('../services/telephony');

const router = express.Router();

router.post('/telnyx/inbound', async (req, res) => {
  res.sendStatus(200);

  const evt = req.body && req.body.data;
  if (!evt) return;
  if (evt.event_type !== 'message.received') return;

  const payload = evt.payload || {};
  const fromPhone = payload.from && payload.from.phone_number;
  const body = payload.text || '';
  if (!fromPhone) return;

  try {
    const result = await processInbound({ fromPhone, body });
    if (result.reply) {
      await telephony.sendSms({ to: fromPhone, body: result.reply });
    }
  } catch (err) {
    console.error('telnyx sms inbound error', err.message);
  }
});

module.exports = router;

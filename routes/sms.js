const express = require('express');
const { twiml } = require('../config/twilio');
const { processInbound } = require('../services/inboundSms');

const router = express.Router();

router.post('/inbound', async (req, res) => {
  const fromPhone = req.body.From;
  const body = req.body.Body || '';
  const response = new twiml.MessagingResponse();

  try {
    const result = await processInbound({ fromPhone, body });
    if (result.reply) response.message(result.reply);
  } catch (err) {
    console.error('sms inbound error', err);
    response.message('Something went wrong. Stay safe.');
  }

  res.type('text/xml').send(response.toString());
});

module.exports = router;

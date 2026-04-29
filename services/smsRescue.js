const telephony = require('./telephony');
const openai = require('../config/openai');
const CallLog = require('../models/CallLog');
const { buildContext } = require('./context');
const usage = require('./usageCaps');

async function buildSmsThread(scenario) {
  const res = await openai.chat.completions.create({
    model: 'gpt-4o-mini',
    messages: [
      {
        role: 'system',
        content:
          'You write a short realistic text-message thread (3 messages, each under 160 characters) that gives the user a believable social reason to leave their current situation. Return the three messages separated by the literal delimiter "|||". No numbering, no quotes, no explanations. Never mention AI. Avoid violence, self-harm, graphic medical content.',
      },
      {
        role: 'user',
        content: `Scenario: ${scenario.name}. Tone and context: ${scenario.systemPrompt}`,
      },
    ],
    temperature: 0.8,
    max_tokens: 220,
  });
  const raw = res.choices?.[0]?.message?.content || scenario.openingLine;
  const parts = raw.split('|||').map((s) => s.trim()).filter(Boolean);
  return parts.length ? parts.slice(0, 3) : [scenario.openingLine];
}

function typingDelay(text) {
  const base = 800;
  const perChar = 25;
  return Math.min(5000, base + Math.min(text.length, 160) * perChar);
}

async function sendRescueSms({ user, scenario, tzOffsetMin = 0 }) {
  if (!user.phone) throw new Error('User has no phone number');

  const ctx = buildContext({ tzOffsetMin });
  const messages = await buildSmsThread(scenario);
  const turns = [];
  const sid = `sms-${Date.now()}-${user._id}`;

  const log = await CallLog.create({
    callSid: sid,
    userId: user._id,
    scenarioId: scenario._id,
    channel: 'sms',
    turns: [],
    outcome: 'in-progress',
    context: { ...ctx, tzOffsetMin },
  });

  for (let i = 0; i < messages.length; i++) {
    let body = messages[i];
    if (i === messages.length - 1) {
      body = `${body}\n(Reply KEEP, END, or HELP)`;
    }
    const mediaUrl = i === 0 && scenario.imageUrls && scenario.imageUrls.length
      ? scenario.imageUrls.slice(0, 3)
      : undefined;
    await telephony.sendSms({ to: user.phone, body, mediaUrl });
    usage.inc(user._id, 'sms', 1).catch(() => {});
    turns.push({ role: 'assistant', text: body });
    if (i < messages.length - 1) await new Promise((r) => setTimeout(r, typingDelay(body)));
  }

  log.turns = turns;
  log.outcome = 'completed';
  await log.save();

  return { sid, count: messages.length };
}

module.exports = { sendRescueSms, typingDelay };

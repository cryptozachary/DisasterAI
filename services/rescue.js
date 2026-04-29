const telephony = require('./telephony');
const CallLog = require('../models/CallLog');
const { buildContext, fetchWeather } = require('./context');
const usage = require('./usageCaps');
const webhooks = require('./webhooks');

function publicUrl(pathname) {
  const base = process.env.PUBLIC_URL || `http://localhost:${process.env.PORT || 3000}`;
  return `${base.replace(/\/$/, '')}${pathname}`;
}

function variantScore(v) {
  const uses = v.uses || 0;
  if (uses < 3) return 0.5;
  const completionRate = (v.completions || 0) / uses;
  const feedbackDenom = (v.worked || 0) + (v.didntWork || 0) + (v.awkward || 0);
  if (feedbackDenom === 0) return completionRate;
  const feedbackScore = ((v.worked || 0) - (v.didntWork || 0) - 0.5 * (v.awkward || 0)) / feedbackDenom;
  return Math.max(0.05, 0.5 * completionRate + 0.5 * (feedbackScore + 1) / 2);
}

function pickOpener(scenario) {
  if (!scenario.openingLineAlt) return { text: scenario.openingLine, variant: 'A', audioPath: scenario.openingAudioPath };
  const a = scenario.variantA || {};
  const b = scenario.variantB || {};
  const sA = variantScore(a);
  const sB = variantScore(b);
  const total = sA + sB || 1;
  const pickB = Math.random() < sB / total;
  return pickB
    ? { text: scenario.openingLineAlt, variant: 'B', audioPath: scenario.openingAudioPathAlt }
    : { text: scenario.openingLine, variant: 'A', audioPath: scenario.openingAudioPath };
}

async function placeRescueCall({ user, scenario, isPanic = false, allowRecording = false, tzOffsetMin = 0, lat = null, lng = null, calendarTitle = null }) {
  if (!user.phone) throw new Error('User has no phone number');

  const opener = pickOpener(scenario);
  const weather = await fetchWeather(lat, lng);
  const ctx = buildContext({ tzOffsetMin, weather, calendarTitle });

  const record = Boolean(allowRecording || user.allowRecording);

  const call = await telephony.placeCall({
    to: user.phone,
    scenarioId: scenario._id,
    userId: user._id || user.id,
    variant: opener.variant,
    isPanic,
    record,
  });

  await CallLog.create({
    callSid: call.sid,
    userId: user._id || user.id,
    scenarioId: scenario._id,
    channel: 'voice',
    turns: [{ role: 'assistant', text: opener.text }],
    outcome: 'in-progress',
    isPanic,
    openerVariant: opener.variant,
    context: { ...ctx, tzOffsetMin },
  });

  usage.inc(user._id || user.id, 'calls', 1).catch(() => {});
  webhooks.fire({
    userId: user._id || user.id,
    event: 'rescue.call_placed',
    payload: { callSid: call.sid, scenarioId: String(scenario._id), isPanic },
  });

  return call;
}

async function placeTestCall({ user }) {
  if (!user.phone) throw new Error('User has no phone number');
  return telephony.placeTestCall({ to: user.phone });
}

module.exports = { placeRescueCall, placeTestCall, publicUrl, pickOpener };

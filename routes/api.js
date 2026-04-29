const express = require('express');
const rateLimit = require('express-rate-limit');

const User = require('../models/User');
const Scenario = require('../models/Scenario');
const ScheduledCall = require('../models/ScheduledCall');
const SafetyTimer = require('../models/SafetyTimer');
const CallLog = require('../models/CallLog');
const LocationShare = require('../models/LocationShare');
const { requireAuth, requireVerifiedPhone } = require('../middleware/auth');
const { placeRescueCall, placeTestCall } = require('../services/rescue');
const { sendRescueSms } = require('../services/smsRescue');
const { runPanic } = require('../services/panic');
const { checkIn: checkInTimer } = require('../services/safetyTimer');
const { generateScenarioFromPrompt } = require('../services/conversation');
const { renderOpener } = require('../services/tts');
const { startShare, updateShare, endShare } = require('../services/locationShare');
const { inviteContact } = require('../services/circle');
const voicePresets = require('../services/voicePresets');
const usage = require('../services/usageCaps');
const webhooks = require('../services/webhooks');

const router = express.Router();

// NOTE: express-rate-limit uses in-memory store — correct for single-instance deploys
// only. When scaling horizontally, swap for a shared store (Redis / Mongo-backed).
async function enforceCap(userId, field, res) {
  const check = await usage.check(userId, field);
  if (!check.ok && check.reason === 'cap-reached') {
    res.status(429).json({ error: `Monthly ${field} limit reached (${check.limit}). Resets next month.` });
    return false;
  }
  return true;
}

const triggerLimiter = rateLimit({
  windowMs: 60 * 60 * 1000,
  max: 10,
  keyGenerator: (req) => (req.session.user && req.session.user.id) || req.ip,
  message: { error: 'Too many rescue calls this hour. Slow down.' },
  standardHeaders: true,
  legacyHeaders: false,
});

const panicLimiter = rateLimit({
  windowMs: 10 * 60 * 1000,
  max: 5,
  keyGenerator: (req) => (req.session.user && req.session.user.id) || req.ip,
  message: { error: 'Panic rate limit reached. Call 911 if this is a real emergency.' },
  standardHeaders: true,
  legacyHeaders: false,
});

async function resolveScenario(scenarioId, userId) {
  if (!scenarioId) return null;
  return Scenario.findOne({
    _id: scenarioId,
    $or: [{ isBuiltin: true }, { ownerId: userId }],
  });
}

router.post('/trigger-now', requireAuth, requireVerifiedPhone, triggerLimiter, async (req, res) => {
  try {
    if (!(await enforceCap(req.session.user.id, 'calls', res))) return;
    const user = await User.findById(req.session.user.id);
    const scenario = await resolveScenario(req.body.scenarioId, user._id);
    if (!scenario) return res.status(400).json({ error: 'scenario not found' });

    user.defaultScenarioId = scenario._id;
    await user.save();

    const delaySec = Math.max(0, Math.min(600, parseInt(req.body.delaySec || '0', 10)));
    const tzOffsetMin = parseInt(req.body.tzOffsetMin, 10) || 0;
    const lat = parseFloat(req.body.lat);
    const lng = parseFloat(req.body.lng);
    const calendarTitle = req.body.calendarTitle ? String(req.body.calendarTitle).slice(0, 140) : null;

    if (delaySec === 0) {
      const call = await placeRescueCall({
        user,
        scenario,
        tzOffsetMin,
        lat: isNaN(lat) ? null : lat,
        lng: isNaN(lng) ? null : lng,
        calendarTitle,
      });
      return res.json({ ok: true, callSid: call.sid });
    }

    const fireAt = new Date(Date.now() + delaySec * 1000);
    const sched = await ScheduledCall.create({
      userId: user._id,
      scenarioId: scenario._id,
      fireAt,
      channel: 'voice',
    });
    res.json({ ok: true, scheduledId: sched._id, fireAt });
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: 'could not place call' });
  }
});

function parseSchedulePayload(body) {
  const fireAt = new Date(body.fireAt);
  if (isNaN(fireAt.getTime())) return { error: 'invalid fireAt' };
  if (fireAt.getTime() < Date.now() - 60000) return { error: 'fireAt must be in the future' };
  const channel = ['sms', 'checkin'].includes(body.channel) ? body.channel : 'voice';
  const recurrence = ['daily', 'weekly'].includes(body.recurrence) ? body.recurrence : 'none';
  let recurrenceEndAt = null;
  if (body.recurrenceEndAt) {
    const d = new Date(body.recurrenceEndAt);
    if (!isNaN(d.getTime())) recurrenceEndAt = d;
  }
  const timezoneOffsetMin = parseInt(body.timezoneOffsetMin, 10);
  return {
    fireAt,
    channel,
    recurrence,
    recurrenceEndAt,
    timezoneOffsetMin: isNaN(timezoneOffsetMin) ? 0 : timezoneOffsetMin,
  };
}

router.post('/schedule', requireAuth, requireVerifiedPhone, async (req, res) => {
  try {
    const user = await User.findById(req.session.user.id);
    const scenario = await resolveScenario(req.body.scenarioId, user._id);
    if (!scenario) return res.status(400).json({ error: 'scenario not found' });

    const parsed = parseSchedulePayload(req.body);
    if (parsed.error) return res.status(400).json({ error: parsed.error });

    const sched = await ScheduledCall.create({
      userId: user._id,
      scenarioId: scenario._id,
      ...parsed,
    });
    res.json({ ok: true, scheduledId: sched._id });
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: 'could not schedule' });
  }
});

router.put('/schedule/:id', requireAuth, requireVerifiedPhone, async (req, res) => {
  try {
    const sched = await ScheduledCall.findOne({ _id: req.params.id, userId: req.session.user.id, status: 'pending' });
    if (!sched) return res.status(404).json({ error: 'not found' });
    if (req.body.scenarioId) {
      const scenario = await resolveScenario(req.body.scenarioId, req.session.user.id);
      if (!scenario) return res.status(400).json({ error: 'scenario not found' });
      sched.scenarioId = scenario._id;
    }
    const parsed = parseSchedulePayload({ ...sched.toObject(), ...req.body });
    if (parsed.error) return res.status(400).json({ error: parsed.error });
    sched.fireAt = parsed.fireAt;
    sched.channel = parsed.channel;
    sched.recurrence = parsed.recurrence;
    sched.recurrenceEndAt = parsed.recurrenceEndAt;
    sched.timezoneOffsetMin = parsed.timezoneOffsetMin;
    await sched.save();
    res.json({ ok: true });
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: 'could not update' });
  }
});

router.post('/schedule/:id/cancel', requireAuth, async (req, res) => {
  try {
    await ScheduledCall.updateOne(
      { _id: req.params.id, userId: req.session.user.id, status: 'pending' },
      { $set: { status: 'cancelled' } }
    );
    res.json({ ok: true });
  } catch (err) {
    res.status(500).json({ error: 'could not cancel' });
  }
});

router.post('/schedule/parse-calendar', requireAuth, (req, res) => {
  const text = String(req.body.text || '');
  let date = null;
  const icsMatch = text.match(/DTSTART[^:]*:([0-9T]+Z?)/i);
  if (icsMatch) {
    const raw = icsMatch[1];
    const iso = raw.replace(/^(\d{4})(\d{2})(\d{2})T(\d{2})(\d{2})(\d{2})(Z?)$/, '$1-$2-$3T$4:$5:$6$7');
    const d = new Date(iso);
    if (!isNaN(d.getTime())) date = d;
  }
  if (!date) {
    const iso = text.match(/\b(\d{4}-\d{2}-\d{2}[T ]\d{2}:\d{2}(:\d{2})?)/);
    if (iso) {
      const d = new Date(iso[1]);
      if (!isNaN(d.getTime())) date = d;
    }
  }
  if (!date) return res.status(400).json({ error: 'no date found in text' });
  const fireAt = new Date(date.getTime() + 20 * 60000);
  res.json({ ok: true, eventStart: date, fireAt });
});

router.post('/sms-rescue', requireAuth, requireVerifiedPhone, triggerLimiter, async (req, res) => {
  try {
    if (!(await enforceCap(req.session.user.id, 'sms', res))) return;
    const user = await User.findById(req.session.user.id);
    const scenario = await resolveScenario(req.body.scenarioId, user._id);
    if (!scenario) return res.status(400).json({ error: 'scenario not found' });
    await sendRescueSms({ user, scenario });
    res.json({ ok: true });
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: 'could not send sms' });
  }
});

router.post('/panic', requireAuth, requireVerifiedPhone, panicLimiter, async (req, res) => {
  try {
    const user = await User.findById(req.session.user.id);
    const { lat, lng, trigger } = req.body;
    const allowedTriggers = ['manual', 'shake', 'timer'];
    const triggerKind = allowedTriggers.includes(trigger) ? trigger : 'manual';
    const result = await runPanic({ user, lat, lng, trigger: triggerKind });
    res.json({ ok: true, ...result });
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: 'panic failed' });
  }
});

router.post('/panic/resolve', requireAuth, async (req, res) => {
  await User.updateOne({ _id: req.session.user.id }, { $set: { panicResolvedAt: new Date() } });
  await LocationShare.updateMany({ userId: req.session.user.id, status: 'active' }, { $set: { status: 'ended' } });
  res.json({ ok: true });
});

router.post('/location-share/start', requireAuth, async (req, res) => {
  const { lat, lng, reason } = req.body;
  const { share, url } = await startShare({ userId: req.session.user.id, lat, lng, reason: reason || 'manual' });
  res.json({ ok: true, token: share.token, url });
});

router.post('/location-share/:token/ping', async (req, res) => {
  const { lat, lng, accuracy } = req.body;
  const share = await updateShare({ token: req.params.token, lat, lng, accuracy });
  if (!share) return res.status(404).json({ error: 'not found' });
  res.json({ ok: true });
});

router.get('/location-share/:token', async (req, res) => {
  const share = await LocationShare.findOne({ token: req.params.token });
  if (!share) return res.status(404).json({ error: 'not found' });
  res.json({
    status: share.status,
    lat: share.lat,
    lng: share.lng,
    accuracy: share.accuracy,
    lastPingAt: share.lastPingAt,
    expiresAt: share.expiresAt,
    reason: share.reason,
  });
});

router.post('/location-share/:token/end', requireAuth, async (req, res) => {
  await endShare({ token: req.params.token, userId: req.session.user.id });
  res.json({ ok: true });
});

router.post('/contacts', requireAuth, async (req, res) => {
  const { name, phone } = req.body;
  if (!name || !phone) return res.status(400).json({ error: 'name and phone required' });
  await User.updateOne(
    { _id: req.session.user.id },
    { $push: { trustedContacts: { name, phone } } }
  );
  res.json({ ok: true });
});

router.post('/contacts/:id/invite', requireAuth, async (req, res) => {
  try {
    const user = await User.findById(req.session.user.id);
    const contact = await inviteContact({ user, contactId: req.params.id });
    res.json({ ok: true, optedIn: contact.optedIn });
  } catch (err) {
    res.status(400).json({ error: err.message });
  }
});

router.delete('/contacts/:id', requireAuth, async (req, res) => {
  await User.updateOne(
    { _id: req.session.user.id },
    { $pull: { trustedContacts: { _id: req.params.id } } }
  );
  res.json({ ok: true });
});

router.post('/safety-timer', requireAuth, requireVerifiedPhone, async (req, res) => {
  try {
    const { activity, checkInAt, reminderOffsetMin, rescueOffsetMin, panicOffsetMin, scenarioId, notes } = req.body;
    if (!activity || !checkInAt) return res.status(400).json({ error: 'activity and checkInAt required' });

    const when = new Date(checkInAt);
    if (isNaN(when.getTime())) return res.status(400).json({ error: 'invalid checkInAt' });

    const scenario = scenarioId
      ? await Scenario.findOne({
          _id: scenarioId,
          $or: [{ isBuiltin: true }, { ownerId: req.session.user.id }],
        })
      : null;

    const timer = await SafetyTimer.create({
      userId: req.session.user.id,
      activity: String(activity).slice(0, 140),
      notes: String(notes || '').slice(0, 500),
      checkInAt: when,
      reminderOffsetMin: clampInt(reminderOffsetMin, 1, 120, 5),
      rescueOffsetMin: clampInt(rescueOffsetMin, 2, 240, 10),
      panicOffsetMin: clampInt(panicOffsetMin, 5, 480, 20),
      scenarioId: scenario ? scenario._id : null,
    });
    res.json({ ok: true, id: timer._id });
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: 'could not create timer' });
  }
});

router.post('/safety-timer/:id/check-in', requireAuth, async (req, res) => {
  const timer = await checkInTimer({ userId: req.session.user.id, timerId: req.params.id });
  if (!timer) return res.status(404).json({ error: 'not found' });
  res.json({ ok: true });
});

router.post('/safety-timer/:id/cancel', requireAuth, async (req, res) => {
  await SafetyTimer.updateOne(
    { _id: req.params.id, userId: req.session.user.id, status: 'active' },
    { $set: { status: 'cancelled' } }
  );
  res.json({ ok: true });
});

router.post('/scenarios/:id/report', requireAuth, async (req, res) => {
  const reason = String(req.body.reason || '').slice(0, 200);
  const scenario = await Scenario.findById(req.params.id);
  if (!scenario) return res.status(404).json({ error: 'not found' });
  const updated = await Scenario.findOneAndUpdate(
    { _id: scenario._id },
    { $inc: { reportCount: 1 } },
    { new: true }
  );
  const AUTO_HIDE_THRESHOLD = parseInt(process.env.SCENARIO_AUTO_HIDE_REPORTS, 10) || 3;
  if (updated && updated.reportCount >= AUTO_HIDE_THRESHOLD && updated.isPublic) {
    await Scenario.updateOne({ _id: updated._id }, { $set: { isPublic: false, featured: false } });
  }
  console.warn(`Scenario report: ${scenario._id} by ${req.session.user.id}: ${reason}`);
  res.json({ ok: true });
});

router.post('/scenarios/:id/memory/clear', requireAuth, async (req, res) => {
  const ScenarioMemory = require('../models/ScenarioMemory');
  await ScenarioMemory.deleteOne({ userId: req.session.user.id, scenarioId: req.params.id });
  res.json({ ok: true });
});

router.post('/scenarios/:id/rate', requireAuth, async (req, res) => {
  const field = req.body.vote === 'up' ? 'ratingUp' : 'ratingDown';
  const scenario = await Scenario.findOne({
    _id: req.params.id,
    $or: [{ isBuiltin: true }, { ownerId: req.session.user.id }],
  });
  if (!scenario) return res.status(404).json({ error: 'not found' });
  await Scenario.updateOne({ _id: scenario._id }, { $inc: { [field]: 1 } });
  res.json({ ok: true });
});

router.post('/scenarios/import', requireAuth, async (req, res) => {
  const code = String(req.body.code || '').trim().toUpperCase();
  if (!code) return res.status(400).json({ error: 'code required' });
  const source = await Scenario.findOne({ shareCode: code });
  if (!source) return res.status(404).json({ error: 'scenario not found' });
  const existing = await Scenario.findOne({ ownerId: req.session.user.id, importedFrom: source._id });
  if (existing) return res.json({ ok: true, id: existing._id, duplicate: true });
  const copy = await Scenario.create({
    name: source.name,
    description: source.description,
    systemPrompt: source.systemPrompt,
    openingLine: source.openingLine,
    openingLineAlt: source.openingLineAlt,
    voice: source.voice,
    elevenLabsVoiceId: source.elevenLabsVoiceId,
    ambientAudioUrl: source.ambientAudioUrl,
    ownerId: req.session.user.id,
    importedFrom: source._id,
    isBuiltin: false,
  });
  res.json({ ok: true, id: copy._id });
});

router.post('/scenarios/:id/share-code', requireAuth, async (req, res) => {
  const scenario = await Scenario.findOne({ _id: req.params.id, ownerId: req.session.user.id });
  if (!scenario) return res.status(404).json({ error: 'not found' });
  if (!scenario.shareCode) {
    for (let i = 0; i < 5; i++) {
      const code = Scenario.generateShareCode();
      const clash = await Scenario.findOne({ shareCode: code });
      if (!clash) {
        scenario.shareCode = code;
        await scenario.save();
        break;
      }
    }
  }
  res.json({ ok: true, code: scenario.shareCode });
});

router.post('/scenarios/generate', requireAuth, async (req, res) => {
  try {
    const prompt = String(req.body.prompt || '').slice(0, 300);
    if (!prompt) return res.status(400).json({ error: 'prompt required' });
    const draft = await generateScenarioFromPrompt(prompt);
    if (!draft) return res.status(500).json({ error: 'could not generate' });
    const scenario = await Scenario.create({
      ...draft,
      ownerId: req.session.user.id,
      isBuiltin: false,
    });
    try {
      const rel = await renderOpener(scenario, 'A');
      if (rel) {
        scenario.openingAudioPath = rel;
        await scenario.save();
      }
    } catch {}
    res.json({ ok: true, id: scenario._id, scenario: draft });
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: 'generation failed' });
  }
});

router.post('/history/:callSid/outcome', requireAuth, async (req, res) => {
  const allowed = ['worked', 'didnt-work', 'awkward', ''];
  const userOutcome = allowed.includes(req.body.userOutcome) ? req.body.userOutcome : '';
  const log = await CallLog.findOne({ callSid: req.params.callSid, userId: req.session.user.id });
  if (!log) return res.status(404).json({ error: 'not found' });
  const prev = log.userOutcome;
  log.userOutcome = userOutcome;
  await log.save();

  const fieldFor = (v) => v === 'worked' ? 'worked' : v === 'didnt-work' ? 'didntWork' : v === 'awkward' ? 'awkward' : null;
  const inc = {};
  const variantKey = log.openerVariant === 'B' ? 'variantB' : 'variantA';
  const prevField = fieldFor(prev);
  const newField = fieldFor(userOutcome);
  if (prevField) inc[`${variantKey}.${prevField}`] = -1;
  if (newField) inc[`${variantKey}.${newField}`] = (inc[`${variantKey}.${newField}`] || 0) + 1;
  if (Object.keys(inc).length) {
    await Scenario.updateOne({ _id: log.scenarioId }, { $inc: inc });
  }
  res.json({ ok: true });
});

router.get('/history/:callSid/export', requireAuth, async (req, res) => {
  const log = await CallLog.findOne({ callSid: req.params.callSid, userId: req.session.user.id }).populate('scenarioId');
  if (!log) return res.status(404).send('not found');
  const header = [
    `Scenario: ${log.scenarioId ? log.scenarioId.name : 'Unknown'}`,
    `When: ${log.createdAt.toISOString()}`,
    `Channel: ${log.channel}  Outcome: ${log.outcome}  Duration: ${log.durationSec}s`,
    log.userOutcome ? `User outcome: ${log.userOutcome}` : null,
    '',
  ].filter(Boolean).join('\n');
  const body = log.turns
    .map((t) => `[${new Date(t.at).toISOString()}] ${t.role === 'assistant' ? 'Rescuer' : 'You'}: ${t.text}`)
    .join('\n');
  res.type('text/plain').set('Content-Disposition', `attachment; filename="transcript-${log.callSid}.txt"`).send(`${header}\n${body}\n`);
});

router.post('/settings', requireAuth, async (req, res) => {
  const { panicSafeword, allowRecording, defaultScenarioId, discreetMode, retentionDays, preferredVoicePreset, shakeToPanic, webhookUrl, webhookSecret } = req.body;
  const set = {};
  if (panicSafeword !== undefined) set.panicSafeword = String(panicSafeword || '').trim().slice(0, 40) || null;
  if (allowRecording !== undefined) set.allowRecording = Boolean(allowRecording);
  if (discreetMode !== undefined) set.discreetMode = Boolean(discreetMode);
  if (shakeToPanic !== undefined) set.shakeToPanic = Boolean(shakeToPanic);
  if (preferredVoicePreset !== undefined) {
    const v = String(preferredVoicePreset || '').trim();
    if (!v) set.preferredVoicePreset = null;
    else if (voicePresets.voiceIdFor(v)) set.preferredVoicePreset = v;
  }
  if (retentionDays !== undefined) {
    const n = parseInt(retentionDays, 10);
    set.retentionDays = isNaN(n) ? 0 : Math.max(0, Math.min(3650, n));
  }
  if (defaultScenarioId !== undefined) {
    if (defaultScenarioId) {
      const ok = await resolveScenario(defaultScenarioId, req.session.user.id);
      if (ok) set.defaultScenarioId = ok._id;
    } else {
      set.defaultScenarioId = null;
    }
  }
  if (webhookUrl !== undefined) {
    const raw = String(webhookUrl || '').trim();
    if (!raw) set.webhookUrl = null;
    else if (/^https:\/\//i.test(raw) && raw.length <= 500) set.webhookUrl = raw;
  }
  if (webhookSecret !== undefined) {
    const raw = String(webhookSecret || '').trim();
    set.webhookSecret = raw ? raw.slice(0, 100) : null;
  }
  await User.updateOne({ _id: req.session.user.id }, { $set: set });
  res.json({ ok: true });
});

router.get('/me/usage', requireAuth, async (req, res) => {
  const user = await User.findById(req.session.user.id).select('monthUsage');
  const snap = await usage.snapshot(user || {});
  res.json({ ok: true, ...snap });
});

router.get('/me/export', requireAuth, async (req, res) => {
  const userId = req.session.user.id;
  const ScheduledCall = require('../models/ScheduledCall');
  const PanicEvent = require('../models/PanicEvent');
  const ScenarioMemory = require('../models/ScenarioMemory');
  const [user, calls, scheduled, shares, panics, scenarios, memories] = await Promise.all([
    User.findById(userId).lean(),
    CallLog.find({ userId }).lean(),
    ScheduledCall.find({ userId }).lean(),
    LocationShare.find({ userId }).lean(),
    PanicEvent.find({ userId }).lean(),
    Scenario.find({ ownerId: userId }).lean(),
    ScenarioMemory.find({ userId }).lean(),
  ]);
  if (user) delete user.passwordHash;
  const payload = { exportedAt: new Date().toISOString(), user, calls, scheduled, shares, panics, scenarios, memories };
  res.type('application/json').set('Content-Disposition', `attachment; filename="disasterai-export-${userId}.json"`).send(JSON.stringify(payload, null, 2));
});

router.post('/me/delete', requireAuth, async (req, res) => {
  const userId = req.session.user.id;
  if (String(req.body.confirm || '').toLowerCase() !== 'delete') {
    return res.status(400).json({ error: 'type "delete" to confirm' });
  }
  const ScheduledCall = require('../models/ScheduledCall');
  const SafetyTimer = require('../models/SafetyTimer');
  const PanicEvent = require('../models/PanicEvent');
  const ScenarioMemory = require('../models/ScenarioMemory');
  await Promise.all([
    CallLog.deleteMany({ userId }),
    LocationShare.deleteMany({ userId }),
    ScheduledCall.deleteMany({ userId }),
    SafetyTimer.deleteMany({ userId }),
    PanicEvent.deleteMany({ userId }),
    ScenarioMemory.deleteMany({ userId }),
    Scenario.deleteMany({ ownerId: userId }),
  ]);
  await User.deleteOne({ _id: userId });
  req.session.destroy(() => res.json({ ok: true }));
});

router.post('/settings/test-call', requireAuth, requireVerifiedPhone, triggerLimiter, async (req, res) => {
  try {
    const user = await User.findById(req.session.user.id);
    const call = await placeTestCall({ user });
    res.json({ ok: true, sid: call.sid });
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: 'test call failed' });
  }
});

router.post('/privacy/wipe', requireAuth, async (req, res) => {
  const kind = String(req.body.kind || '');
  const userId = req.session.user.id;
  try {
    if (kind === 'recordings') {
      await CallLog.updateMany({ userId }, { $set: { recordingUrl: null, recordingSid: null } });
    } else if (kind === 'transcripts') {
      await CallLog.updateMany({ userId }, { $set: { turns: [] } });
    } else if (kind === 'location') {
      await LocationShare.deleteMany({ userId });
    } else if (kind === 'history') {
      await CallLog.deleteMany({ userId });
    } else if (kind === 'all') {
      await Promise.all([
        CallLog.deleteMany({ userId }),
        LocationShare.deleteMany({ userId }),
      ]);
    } else {
      return res.status(400).json({ error: 'unknown kind' });
    }
    res.json({ ok: true });
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: 'wipe failed' });
  }
});

router.get('/privacy/summary', requireAuth, async (req, res) => {
  const userId = req.session.user.id;
  const [calls, recordings, shares] = await Promise.all([
    CallLog.countDocuments({ userId }),
    CallLog.countDocuments({ userId, recordingUrl: { $ne: null } }),
    LocationShare.countDocuments({ userId }),
  ]);
  res.json({ ok: true, calls, recordings, shares });
});

router.get('/call-status/:callSid', requireAuth, async (req, res) => {
  const log = await CallLog.findOne({
    callSid: req.params.callSid,
    userId: req.session.user.id,
  }).select('outcome durationSec turns createdAt');
  if (!log) return res.status(404).json({ error: 'not found' });
  res.json({
    ok: true,
    outcome: log.outcome,
    durationSec: log.durationSec,
    turnCount: log.turns.length,
    createdAt: log.createdAt,
  });
});

router.get('/voices', requireAuth, (req, res) => {
  res.json({ ok: true, voices: voicePresets.resolved().map((v) => ({ id: v.id, label: v.label })) });
});

router.post('/onboarding/complete', requireAuth, async (req, res) => {
  await User.updateOne({ _id: req.session.user.id }, { $set: { hasCompletedOnboarding: true } });
  res.json({ ok: true });
});

function clampInt(v, min, max, fallback) {
  const n = parseInt(v, 10);
  if (isNaN(n)) return fallback;
  return Math.max(min, Math.min(max, n));
}

module.exports = router;

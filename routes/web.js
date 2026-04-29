const express = require('express');
const path = require('path');

const User = require('../models/User');
const Scenario = require('../models/Scenario');
const ScheduledCall = require('../models/ScheduledCall');
const CallLog = require('../models/CallLog');
const SafetyTimer = require('../models/SafetyTimer');
const LocationShare = require('../models/LocationShare');
const { requireAuth, requireVerifiedPhone } = require('../middleware/auth');

const router = express.Router();

router.get('/sw.js', (req, res) => {
  res.setHeader('Service-Worker-Allowed', '/');
  res.sendFile(path.join(__dirname, '..', 'public', 'sw.js'));
});

router.get('/', (req, res) => {
  if (req.session.user) return res.redirect('/dashboard');
  res.render('landing');
});

router.get('/dashboard', requireAuth, requireVerifiedPhone, async (req, res) => {
  const userId = req.session.user.id;
  const [user, scenarios, upcoming, recent, activeTimer] = await Promise.all([
    User.findById(userId),
    Scenario.find({ $or: [{ isBuiltin: true }, { ownerId: userId }] }).sort({ isBuiltin: -1, name: 1 }),
    ScheduledCall.find({ userId, status: 'pending', fireAt: { $gte: new Date() } })
      .populate('scenarioId')
      .sort({ fireAt: 1 }),
    CallLog.find({ userId }).populate('scenarioId').sort({ createdAt: -1 }).limit(8),
    SafetyTimer.findOne({ userId, status: 'active' }).sort({ checkInAt: 1 }),
  ]);

  const setupSteps = {
    phone: Boolean(user.phoneVerified),
    contact: Boolean((user.trustedContacts || []).length),
    testCall: Boolean(user.hasCompletedOnboarding),
  };
  const setupComplete = setupSteps.phone && setupSteps.contact && setupSteps.testCall;

  const panicUnresolved = user.lastPanicAt && !user.panicResolvedAt;
  res.render('dashboard', {
    user, scenarios, upcoming, recent, activeTimer, panicUnresolved,
    setupSteps, setupComplete,
  });
});

router.get('/onboarding', requireAuth, async (req, res) => {
  const user = await User.findById(req.session.user.id);
  res.render('onboarding', { user });
});

router.get('/settings', requireAuth, async (req, res) => {
  const user = await User.findById(req.session.user.id);
  const scenarios = await Scenario.find({ $or: [{ isBuiltin: true }, { ownerId: user._id }] }).sort({ isBuiltin: -1, name: 1 });
  const voicePresets = require('../services/voicePresets').resolved().map((v) => ({ id: v.id, label: v.label }));
  res.render('settings', { user, scenarios, voicePresets });
});

router.get('/analytics', requireAuth, async (req, res) => {
  const userId = req.session.user.id;
  const mongoose = require('mongoose');
  const uid = new mongoose.Types.ObjectId(userId);
  const [totals, outcomes, byScenario, byHour, panicCount, byDay] = await Promise.all([
    CallLog.aggregate([
      { $match: { userId: uid } },
      { $group: { _id: '$channel', count: { $sum: 1 }, avgDuration: { $avg: '$durationSec' } } },
    ]),
    CallLog.aggregate([
      { $match: { userId: uid, userOutcome: { $ne: '' } } },
      { $group: { _id: '$userOutcome', count: { $sum: 1 } } },
    ]),
    CallLog.aggregate([
      { $match: { userId: uid } },
      { $group: { _id: '$scenarioId', count: { $sum: 1 } } },
      { $sort: { count: -1 } },
      { $limit: 5 },
      { $lookup: { from: 'scenarios', localField: '_id', foreignField: '_id', as: 'scenario' } },
    ]),
    CallLog.aggregate([
      { $match: { userId: uid, 'context.hour': { $ne: null } } },
      { $group: { _id: '$context.hour', count: { $sum: 1 } } },
      { $sort: { _id: 1 } },
    ]),
    CallLog.countDocuments({ userId: uid, isPanic: true }),
    CallLog.aggregate([
      { $match: { userId: uid, createdAt: { $gte: new Date(Date.now() - 30 * 24 * 60 * 60 * 1000) } } },
      { $group: { _id: { $dateToString: { format: '%Y-%m-%d', date: '$createdAt' } }, count: { $sum: 1 } } },
      { $sort: { _id: 1 } },
    ]),
  ]);
  res.render('analytics', { totals, outcomes, byScenario, byHour, byDay, panicCount });
});

router.get('/privacy', requireAuth, async (req, res) => {
  const userId = req.session.user.id;
  const [user, calls, recordings, shares] = await Promise.all([
    User.findById(userId),
    CallLog.countDocuments({ userId }),
    CallLog.countDocuments({ userId, recordingUrl: { $ne: null } }),
    LocationShare.countDocuments({ userId }),
  ]);
  res.render('privacy', { user, calls, recordings, shares });
});

router.get('/schedule', requireAuth, requireVerifiedPhone, async (req, res) => {
  const userId = req.session.user.id;
  const [scenarios, items] = await Promise.all([
    Scenario.find({ $or: [{ isBuiltin: true }, { ownerId: userId }] }).sort({ isBuiltin: -1, name: 1 }),
    ScheduledCall.find({ userId, status: 'pending', fireAt: { $gte: new Date() } }).populate('scenarioId').sort({ fireAt: 1 }),
  ]);
  res.render('schedule', { scenarios, items, edit: null });
});

router.get('/schedule/:id/edit', requireAuth, requireVerifiedPhone, async (req, res) => {
  const userId = req.session.user.id;
  const [scenarios, edit] = await Promise.all([
    Scenario.find({ $or: [{ isBuiltin: true }, { ownerId: userId }] }).sort({ isBuiltin: -1, name: 1 }),
    ScheduledCall.findOne({ _id: req.params.id, userId, status: 'pending' }),
  ]);
  if (!edit) return res.status(404).render('error', { message: 'Schedule not found' });
  const items = await ScheduledCall.find({ userId, status: 'pending', fireAt: { $gte: new Date() } }).populate('scenarioId').sort({ fireAt: 1 });
  res.render('schedule', { scenarios, items, edit });
});

router.get('/scenarios', requireAuth, async (req, res) => {
  const userId = req.session.user.id;
  const q = String(req.query.q || '').trim();
  const tag = String(req.query.tag || '').trim().toLowerCase();
  const builtinFilter = { isBuiltin: true };
  if (q) builtinFilter.$or = [
    { name: { $regex: q, $options: 'i' } },
    { description: { $regex: q, $options: 'i' } },
  ];
  if (tag) builtinFilter.tags = tag;
  const [featured, builtin, mine, publicShared, allTags] = await Promise.all([
    Scenario.find({ isBuiltin: true, featured: true }).sort({ name: 1 }),
    Scenario.find(builtinFilter).sort({ ratingUp: -1, name: 1 }),
    Scenario.find({ ownerId: userId }).sort({ createdAt: -1 }),
    Scenario.find({ isPublic: true, ownerId: { $ne: userId } }).sort({ ratingUp: -1 }).limit(20),
    Scenario.distinct('tags', { isBuiltin: true }),
  ]);
  res.render('scenarios', { builtin, mine, featured, publicShared, allTags, q, tag });
});

router.post('/scenarios', requireAuth, async (req, res) => {
  const { name, description, systemPrompt, openingLine, openingLineAlt, voice, elevenLabsVoiceId, ambientAudioUrl, tags, isPublic } = req.body;
  if (!name || !systemPrompt || !openingLine) {
    req.session.flash = { type: 'error', message: 'Name, opening line, and prompt are required.' };
    return res.redirect('/scenarios');
  }
  const tagList = String(tags || '')
    .split(',')
    .map((t) => t.trim().toLowerCase())
    .filter(Boolean)
    .slice(0, 10);
  const scenario = await Scenario.create({
    name: name.slice(0, 80),
    description: (description || '').slice(0, 280),
    systemPrompt: systemPrompt.slice(0, 2000),
    openingLine: openingLine.slice(0, 500),
    openingLineAlt: (openingLineAlt || '').trim().slice(0, 500) || null,
    voice: voice || 'Polly.Joanna',
    elevenLabsVoiceId: (elevenLabsVoiceId || '').trim() || null,
    ambientAudioUrl: (ambientAudioUrl || '').trim() || null,
    tags: tagList,
    isPublic: isPublic === 'on' || isPublic === true,
    ownerId: req.session.user.id,
    isBuiltin: false,
  });

  try {
    const { renderOpener } = require('../services/tts');
    const rel = await renderOpener(scenario, 'A');
    if (rel) scenario.openingAudioPath = rel;
    if (scenario.openingLineAlt) {
      const relB = await renderOpener(scenario, 'B');
      if (relB) scenario.openingAudioPathAlt = relB;
    }
    await scenario.save();
  } catch (err) {
    console.warn('Opener render skipped:', err.message);
  }

  req.session.flash = { type: 'success', message: 'Scenario saved.' };
  res.redirect('/scenarios');
});

router.get('/scenarios/new', requireAuth, (req, res) => {
  res.render('scenarioNew');
});

router.get('/scenarios/new/wizard', requireAuth, (req, res) => {
  const { presets } = require('../services/scenarioTemplate');
  res.render('scenarioWizard', { presets: presets() });
});

router.post('/scenarios/new/wizard/preview', requireAuth, (req, res) => {
  const { compose } = require('../services/scenarioTemplate');
  res.json(compose(req.body || {}));
});

router.post('/scenarios/new/wizard', requireAuth, async (req, res) => {
  const { compose } = require('../services/scenarioTemplate');
  const draft = compose(req.body || {});
  const scenario = await Scenario.create({
    ...draft,
    ownerId: req.session.user.id,
    isBuiltin: false,
    isPublic: req.body.isPublic === 'on' || req.body.isPublic === true,
  });
  try {
    const { renderOpener } = require('../services/tts');
    const rel = await renderOpener(scenario, 'A');
    if (rel) scenario.openingAudioPath = rel;
    if (scenario.openingLineAlt) {
      const relB = await renderOpener(scenario, 'B');
      if (relB) scenario.openingAudioPathAlt = relB;
    }
    await scenario.save();
  } catch (err) {
    console.warn('Opener render skipped:', err.message);
  }
  req.session.flash = { type: 'success', message: 'Scenario created from wizard.' };
  res.redirect('/scenarios');
});

router.post('/scenarios/:id/delete', requireAuth, async (req, res) => {
  await Scenario.deleteOne({ _id: req.params.id, ownerId: req.session.user.id });
  res.redirect('/scenarios');
});

router.get('/history', requireAuth, async (req, res) => {
  const logs = await CallLog.find({ userId: req.session.user.id })
    .populate('scenarioId')
    .sort({ createdAt: -1 })
    .limit(50);
  res.render('history', { logs });
});

router.get('/history/:callSid', requireAuth, async (req, res) => {
  const log = await CallLog.findOne({
    callSid: req.params.callSid,
    userId: req.session.user.id,
  }).populate('scenarioId');
  if (!log) return res.status(404).render('error', { message: 'Call not found' });
  res.render('transcript', { log });
});

router.get('/contacts', requireAuth, async (req, res) => {
  const user = await User.findById(req.session.user.id);
  res.render('contacts', { contacts: user.trustedContacts || [] });
});

router.get('/panic', requireAuth, requireVerifiedPhone, async (req, res) => {
  const u = await User.findById(req.session.user.id);
  res.render('panic', { chromeless: false, discreetMode: u.discreetMode });
});

router.get('/share-in', (req, res) => {
  const text = String(req.query.text || req.query.url || req.query.title || '').slice(0, 500);
  if (!req.session.user) {
    req.session.flash = { type: 'success', message: 'Log in to use what you shared.' };
    return res.redirect('/auth/login');
  }
  if (text) req.session.flash = { type: 'success', message: 'Shared: ' + text };
  res.redirect('/panic');
});

router.get('/quick-panic', requireAuth, requireVerifiedPhone, async (req, res) => {
  const u = await User.findById(req.session.user.id);
  res.render('panic', { chromeless: true, discreetMode: u.discreetMode });
});

router.get('/quick-rescue', requireAuth, requireVerifiedPhone, async (req, res) => {
  const user = await User.findById(req.session.user.id);
  const scenarios = await Scenario.find({ $or: [{ isBuiltin: true }, { ownerId: user._id }] }).sort({
    isBuiltin: -1,
    name: 1,
  });
  res.render('quickRescue', { scenarios, defaultScenarioId: user.defaultScenarioId });
});

router.get('/safety', requireAuth, requireVerifiedPhone, async (req, res) => {
  const [scenarios, active, recent] = await Promise.all([
    Scenario.find({ $or: [{ isBuiltin: true }, { ownerId: req.session.user.id }] }).sort({ isBuiltin: -1, name: 1 }),
    SafetyTimer.find({ userId: req.session.user.id, status: 'active' }).sort({ checkInAt: 1 }),
    SafetyTimer.find({ userId: req.session.user.id, status: { $ne: 'active' } })
      .sort({ createdAt: -1 })
      .limit(10),
  ]);
  res.render('safety', { scenarios, active, recent });
});

router.get('/circle/:token', async (req, res) => {
  const user = await User.findOne({ 'trustedContacts.optInToken': req.params.token });
  if (!user) return res.status(404).render('error', { message: 'Invite not found or already used' });
  const contact = user.trustedContacts.find((c) => c.optInToken === req.params.token);
  res.render('circle', { ownerEmail: user.email, contact, token: req.params.token, confirmed: contact.optedIn });
});

router.post('/circle/:token/confirm', async (req, res) => {
  const { confirmByToken } = require('../services/circle');
  const result = await confirmByToken(req.params.token);
  if (!result) return res.status(404).render('error', { message: 'Invite not found' });
  res.render('circle', { ownerEmail: result.user.email, contact: result.contact, token: req.params.token, confirmed: true });
});

router.get('/share/:token', async (req, res) => {
  const share = await LocationShare.findOne({ token: req.params.token });
  if (!share) return res.status(404).render('error', { message: 'Share link not found or expired' });
  res.render('share', { share, token: req.params.token });
});

function requireAdmin(req, res, next) {
  const admins = String(process.env.ADMIN_EMAILS || '')
    .split(',')
    .map((s) => s.trim().toLowerCase())
    .filter(Boolean);
  const email = (req.session.user && req.session.user.email || '').toLowerCase();
  if (!admins.length || !admins.includes(email)) return res.status(404).render('error', { message: 'Not found' });
  next();
}

router.get('/admin/scenarios', requireAuth, requireAdmin, async (req, res) => {
  const threshold = parseInt(process.env.SCENARIO_AUTO_HIDE_REPORTS, 10) || 3;
  const raw = await Scenario.find({ reportCount: { $gte: 1 } }).sort({ reportCount: -1, updatedAt: -1 }).limit(100).lean();
  const ownerIds = [...new Set(raw.map((s) => s.ownerId).filter(Boolean).map(String))];
  const owners = ownerIds.length ? await User.find({ _id: { $in: ownerIds } }).select('email').lean() : [];
  const ownerMap = new Map(owners.map((o) => [String(o._id), o.email]));
  const flagged = raw.map((s) => ({ ...s, ownerEmail: s.ownerId ? ownerMap.get(String(s.ownerId)) : null }));
  res.render('adminScenarios', { flagged, threshold });
});

router.post('/admin/scenarios/:id/action', requireAuth, requireAdmin, async (req, res) => {
  const action = String(req.body.action || '');
  if (action === 'clear') await Scenario.updateOne({ _id: req.params.id }, { $set: { reportCount: 0 } });
  else if (action === 'hide') await Scenario.updateOne({ _id: req.params.id }, { $set: { isPublic: false, featured: false } });
  else if (action === 'unhide') await Scenario.updateOne({ _id: req.params.id }, { $set: { isPublic: true, reportCount: 0 } });
  else if (action === 'delete') await Scenario.deleteOne({ _id: req.params.id });
  res.redirect('/admin/scenarios');
});

router.get('/im-safe/:token', async (req, res) => {
  const PanicEvent = require('../models/PanicEvent');
  const event = await PanicEvent.findOne({ resolveToken: req.params.token });
  if (!event) return res.status(404).render('error', { message: 'Link not found or expired' });
  res.render('imSafe', { token: req.params.token, alreadyResolved: Boolean(event.resolvedAt) });
});

router.post('/im-safe/:token/confirm', async (req, res) => {
  const { resolveByToken } = require('../services/panic');
  const event = await resolveByToken({ resolveToken: req.params.token, by: 'user' });
  if (!event) return res.status(404).json({ error: 'not found or already resolved' });
  res.json({ ok: true });
});

router.get('/bystander/:token', async (req, res) => {
  const PanicEvent = require('../models/PanicEvent');
  const event = await PanicEvent.findOne({ bystanderToken: req.params.token });
  if (!event) return res.status(404).render('error', { message: 'Link not found or expired' });
  const owner = await User.findById(event.userId).select('email');
  const ownerName = owner ? owner.email.split('@')[0] : 'A friend';
  res.render('bystander', {
    bystanderToken: req.params.token,
    shareToken: event.shareToken,
    ownerName,
    alreadyResolved: Boolean(event.resolvedAt),
  });
});

router.post('/bystander/:token/respond', async (req, res) => {
  const allowed = ['on-the-way', 'marked-safe'];
  const action = allowed.includes(req.body.action) ? req.body.action : null;
  if (!action) return res.status(400).json({ error: 'invalid action' });
  const name = String(req.body.name || '').slice(0, 40);
  const { recordBystanderAction } = require('../services/panic');
  const event = await recordBystanderAction({ bystanderToken: req.params.token, action, contactName: name });
  if (!event) return res.status(404).json({ error: 'not found' });
  res.json({ ok: true });
});

module.exports = router;

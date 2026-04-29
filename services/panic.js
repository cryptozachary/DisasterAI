const crypto = require('crypto');
const telephony = require('./telephony');
const Scenario = require('../models/Scenario');
const User = require('../models/User');
const PanicEvent = require('../models/PanicEvent');
const { placeRescueCall } = require('./rescue');
const { startShare } = require('./locationShare');
const webhooks = require('./webhooks');

function publicUrl(pathname) {
  const base = process.env.PUBLIC_URL || `http://localhost:${process.env.PORT || 3000}`;
  return `${base.replace(/\/$/, '')}${pathname}`;
}

function token() {
  return crypto.randomBytes(10).toString('hex');
}

const PANIC_SCENARIO = {
  name: 'Panic escape',
  openingLine:
    "Hey, it's me — I'm outside right now and I need you to come out immediately. Don't hang up. Grab your things and walk toward the door while we talk.",
  systemPrompt:
    "You are a calm, firm friend on the phone guiding the user out of a situation they feel unsafe in. Tell them to walk toward a public area, keep you on the line, and describe what they see. 1 sentence turns. Do not sound alarming. Never reveal you are AI.",
  voice: 'Polly.Joanna',
};

async function runPanic({ user, lat, lng, silent = false, trigger = 'manual' }) {
  const contacts = user.trustedContacts || [];

  const event = await PanicEvent.create({
    userId: user._id || user.id,
    trigger: silent ? 'safeword' : trigger,
    silent,
    lat: lat || null,
    lng: lng || null,
    resolveToken: token(),
    bystanderToken: token(),
  });

  let shareUrl = null;
  let shareTokenValue = null;
  try {
    const { share, url } = await startShare({
      userId: user._id || user.id,
      lat,
      lng,
      ttlMin: 60,
      reason: silent ? 'safeword' : 'panic',
    });
    shareUrl = url;
    shareTokenValue = share.token;
    event.shareToken = shareTokenValue;
    await event.save();
  } catch (err) {
    console.warn('location share failed:', err.message);
  }

  const mapsLink = lat && lng ? `https://maps.google.com/?q=${lat},${lng}` : null;
  const bystanderUrl = publicUrl(`/bystander/${event.bystanderToken}`);

  const contactLines = [`[DisasterAI ${silent ? 'SAFEWORD' : 'PANIC'}] ${user.email} just triggered an alert.`];
  if (mapsLink) contactLines.push(`Location: ${mapsLink}`);
  contactLines.push(`Respond / live map: ${bystanderUrl}`);
  contactLines.push('This is NOT a substitute for 911. If you cannot reach them, call 911.');
  const contactBody = contactLines.join('\n');

  const smsResults = [];
  for (const c of contacts) {
    try {
      const msg = await telephony.sendSms({ to: c.phone, body: contactBody });
      smsResults.push({ contact: c.name, sid: msg.sid, ok: true });
    } catch (err) {
      smsResults.push({ contact: c.name, ok: false, error: err.message });
    }
  }

  if (user.phone) {
    try {
      await telephony.sendSms({
        to: user.phone,
        body: `DisasterAI: alert sent to ${smsResults.filter((r) => r.ok).length} contact(s). When safe, tap: ${publicUrl(
          '/im-safe/' + event.resolveToken
        )}`,
      });
    } catch (err) {
      console.warn('self-SMS failed:', err.message);
    }
  }

  let call = null;
  if (!silent) {
    let panicScenario = await Scenario.findOne({ name: 'Panic escape', isBuiltin: true });
    if (!panicScenario) {
      panicScenario = await Scenario.create({
        name: PANIC_SCENARIO.name,
        description: 'Internal scenario used by panic mode.',
        systemPrompt: PANIC_SCENARIO.systemPrompt,
        openingLine: PANIC_SCENARIO.openingLine,
        voice: PANIC_SCENARIO.voice,
        isBuiltin: true,
      });
    }
    call = await placeRescueCall({ user, scenario: panicScenario, isPanic: true });
    if (call && call.sid) {
      event.callSid = call.sid;
      await event.save();
    }
  }

  event.contactsNotified = smsResults.filter((r) => r.ok).length;
  await event.save();

  await User.updateOne(
    { _id: user._id || user.id },
    { $set: { lastPanicAt: new Date(), panicResolvedAt: null, panicFollowupSentAt: null } }
  );

  webhooks.fire({
    userId: user._id || user.id,
    event: 'panic.triggered',
    payload: {
      panicEventId: String(event._id),
      trigger: event.trigger,
      silent,
      lat,
      lng,
      contactsNotified: event.contactsNotified,
      callSid: call ? call.sid : null,
    },
  });

  return {
    callSid: call ? call.sid : null,
    smsResults,
    contactsNotified: event.contactsNotified,
    shareUrl,
    silent,
    panicEventId: String(event._id),
    resolveToken: event.resolveToken,
    bystanderToken: event.bystanderToken,
  };
}

async function resolveByToken({ resolveToken, by = 'user' }) {
  const event = await PanicEvent.findOne({ resolveToken });
  if (!event || event.resolvedAt) return null;
  event.resolvedAt = new Date();
  event.resolvedBy = by;
  await event.save();

  const user = await User.findById(event.userId);
  if (!user) return event;

  await User.updateOne({ _id: user._id }, { $set: { panicResolvedAt: new Date() } });

  const LocationShare = require('../models/LocationShare');
  await LocationShare.updateMany({ userId: user._id, status: 'active' }, { $set: { status: 'ended' } });

  const body = `DisasterAI: ${user.email} has marked themselves safe. No further action needed.`;
  for (const c of user.trustedContacts || []) {
    try {
      await telephony.sendSms({ to: c.phone, body });
    } catch (err) {
      console.warn('safe-SMS failed:', err.message);
    }
  }

  webhooks.fire({
    userId: user._id,
    event: 'panic.resolved',
    payload: { panicEventId: String(event._id), resolvedBy: by },
  });

  return event;
}

async function recordBystanderAction({ bystanderToken, action, contactName, contactPhone }) {
  const event = await PanicEvent.findOne({ bystanderToken });
  if (!event) return null;

  const user = await User.findById(event.userId);
  if (!user) return null;

  let matchedContact = null;
  if (contactPhone) {
    matchedContact = (user.trustedContacts || []).find((c) => c.phone === contactPhone) || null;
  }

  event.responders.push({
    contactId: matchedContact ? matchedContact._id : null,
    name: contactName || (matchedContact && matchedContact.name) || 'Bystander',
    action,
  });

  if (action === 'marked-safe' && !event.resolvedAt) {
    event.resolvedAt = new Date();
    event.resolvedBy = 'contact';
    await User.updateOne({ _id: user._id }, { $set: { panicResolvedAt: new Date() } });
  }

  event.lastResponderNotifiedAt = new Date();
  await event.save();

  if (user.phone && action === 'on-the-way') {
    const who = contactName || (matchedContact && matchedContact.name) || 'Someone';
    try {
      await telephony.sendSms({ to: user.phone, body: `DisasterAI: ${who} is on the way.` });
    } catch (err) {
      console.warn('on-the-way self-SMS failed:', err.message);
    }
  }

  webhooks.fire({
    userId: user._id,
    event: 'panic.bystander',
    payload: { panicEventId: String(event._id), action, name: contactName || null },
  });

  return event;
}

module.exports = { runPanic, resolveByToken, recordBystanderAction };

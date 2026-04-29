const User = require('../models/User');
const CallLog = require('../models/CallLog');
const Scenario = require('../models/Scenario');
const { findActiveByPhone, checkIn } = require('./safetyTimer');
const { nextSmsLine } = require('./conversation');
const { typingDelay } = require('./smsRescue');
const { findByContactPhone, statusForOwner } = require('./circle');
const scenarioMemory = require('./scenarioMemory');
const telephony = require('./telephony');

const SAFE_TOKENS = ['SAFE', 'IM SAFE', "I'M SAFE", 'OK', 'OKAY', 'CHECKIN', 'CHECK IN', 'CHECK-IN'];
const STATUS_TOKENS = ['STATUS', 'STATUS?', 'CHECK', '?'];
const JOIN_TOKENS = ['YES', 'JOIN', 'CONFIRM'];
const RESCUE_END_TOKENS = ['END', 'STOP RESCUE', 'ENDRESCUE', 'END RESCUE', 'DONE'];
const RESCUE_ESCALATE_TOKENS = ['HELP', 'ESCALATE', 'CALL', 'CALL ME'];
const RESCUE_KEEP_TOKENS = ['KEEP', 'KEEP GOING', 'MORE', 'CONTINUE', 'NEXT'];

async function findLatestSmsLog(userId) {
  return CallLog.findOne({ userId, channel: 'sms' }).sort({ createdAt: -1 });
}

/**
 * Process an inbound SMS and return { reply, handled }.
 * Side effects (DB writes, outbound SMS to third parties) are executed here.
 * The caller decides how to deliver `reply` (TwiML for Twilio, API send for Telnyx).
 */
async function processInbound({ fromPhone, body }) {
  const text = (body || '').trim();
  const normalized = text.toUpperCase();

  if (SAFE_TOKENS.includes(normalized)) {
    const active = await findActiveByPhone(fromPhone);
    if (active) {
      await checkIn({ userId: active.userId, timerId: active._id });
      return { reply: `Got it — "${active.activity}" marked safe. Timer cancelled.`, handled: true };
    }
    const user = await User.findOne({ phone: fromPhone });
    if (user && user.lastPanicAt && !user.panicResolvedAt) {
      user.panicResolvedAt = new Date();
      await user.save();
      for (const c of user.trustedContacts || []) {
        try {
          await telephony.sendSms({ to: c.phone, body: `[DisasterAI] ${user.email} has checked in safe. Stand down.` });
        } catch {}
      }
      return { reply: "Glad you're safe. Alert closed. Your contacts were told to stand down.", handled: true };
    }
    return { reply: 'No active safety timer on this number. Stay safe!', handled: true };
  }

  if (STATUS_TOKENS.includes(normalized)) {
    const owner = await findByContactPhone(fromPhone);
    if (owner) {
      const contact = owner.trustedContacts.find((c) => c.phone === fromPhone);
      if (contact) { contact.lastStatusAt = new Date(); await owner.save(); }
      return { reply: await statusForOwner(owner), handled: true };
    }
    return { reply: 'No DisasterAI circle found for this number.', handled: true };
  }

  if (JOIN_TOKENS.includes(normalized)) {
    const pending = await User.findOne({ 'trustedContacts.phone': fromPhone, 'trustedContacts.optedIn': false });
    if (pending) {
      const c = pending.trustedContacts.find((c) => c.phone === fromPhone);
      if (c) {
        c.optedIn = true;
        c.joinedCircleAt = new Date();
        await pending.save();
        return { reply: `You're in ${pending.email}'s trusted circle. Text STATUS any time to check on them.`, handled: true };
      }
    }
  }

  // Freeform: continue an active rescue SMS thread if one exists
  const user = await User.findOne({ phone: fromPhone });
  if (user) {
    const log = await findLatestSmsLog(user._id);
    const cutoff = Date.now() - 60 * 60 * 1000;
    if (log && log.createdAt.getTime() > cutoff && log.outcome !== 'cancelled') {
      const scenario = await Scenario.findById(log.scenarioId);
      if (scenario) {
        if (RESCUE_END_TOKENS.includes(normalized)) {
          log.turns.push({ role: 'user', text });
          log.outcome = 'cancelled';
          await log.save();
          if (log.turns.length >= 4) {
            scenarioMemory
              .updateFrom({ userId: user._id, scenarioId: scenario._id, turns: log.turns })
              .catch((err) => console.error('sms memory update failed', err));
          }
          return { reply: 'Rescue thread ended. Text anytime if you need another.', handled: true };
        }
        if (RESCUE_ESCALATE_TOKENS.includes(normalized)) {
          log.turns.push({ role: 'user', text });
          await log.save();
          try {
            const { placeRescueCall } = require('./rescue');
            placeRescueCall({ user, scenario }).catch((e) => console.error('escalate call failed', e));
          } catch (e) { console.error(e); }
          return { reply: 'Calling you now.', handled: true };
        }
        if (RESCUE_KEEP_TOKENS.includes(normalized)) {
          log.turns.push({ role: 'user', text: 'KEEP' });
          await log.save();
          await new Promise((r) => setTimeout(r, typingDelay('keep going')));
          const memoryLine = scenarioMemory.buildMemoryLine(await scenarioMemory.recallFor({ userId: user._id, scenarioId: scenario._id }));
          const reply = await nextSmsLine({ scenario, turns: log.turns.slice(0, -1), userText: 'keep going', context: log.context, memoryLine });
          if (reply) {
            log.turns.push({ role: 'assistant', text: reply });
            await log.save();
            return { reply, handled: true, viaApi: true };
          }
        }
        log.turns.push({ role: 'user', text });
        await log.save();
        await new Promise((r) => setTimeout(r, typingDelay(text)));
        const memoryLine2 = scenarioMemory.buildMemoryLine(await scenarioMemory.recallFor({ userId: user._id, scenarioId: scenario._id }));
        const reply = await nextSmsLine({ scenario, turns: log.turns.slice(0, -1), userText: text, context: log.context, memoryLine: memoryLine2 });
        if (reply) {
          log.turns.push({ role: 'assistant', text: reply });
          await log.save();
          return { reply, handled: true, viaApi: true };
        }
      }
    }
  }

  return {
    reply: 'This number sends rescue messages. Reply SAFE to check in on an active safety timer. Reply STOP to opt out.',
    handled: false,
  };
}

module.exports = { processInbound };

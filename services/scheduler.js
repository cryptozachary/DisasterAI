const cron = require('node-cron');
const ScheduledCall = require('../models/ScheduledCall');
const Scenario = require('../models/Scenario');
const User = require('../models/User');
const CallLog = require('../models/CallLog');
const SafetyTimer = require('../models/SafetyTimer');
const { placeRescueCall } = require('./rescue');
const { sendRescueSms } = require('./smsRescue');
const { tickTimers } = require('./safetyTimer');
const telephony = require('./telephony');

const CHECKIN_RESCUE_MIN = parseInt(process.env.CHECKIN_RESCUE_MIN, 10) || 5;
const CHECKIN_PANIC_MIN = parseInt(process.env.CHECKIN_PANIC_MIN, 10) || 15;

function nextRecurrenceDate(fireAt, recurrence) {
  const d = new Date(fireAt);
  if (recurrence === 'daily') d.setDate(d.getDate() + 1);
  else if (recurrence === 'weekly') d.setDate(d.getDate() + 7);
  else return null;
  return d;
}

async function fireDue() {
  const due = await ScheduledCall.find({ status: 'pending', fireAt: { $lte: new Date() } }).limit(20);
  for (const item of due) {
    try {
      const [user, scenario] = await Promise.all([
        User.findById(item.userId),
        Scenario.findById(item.scenarioId),
      ]);
      if (!user || !scenario) {
        item.status = 'failed';
        item.error = 'user or scenario missing';
        await item.save();
        continue;
      }

      if (item.channel === 'sms') {
        await sendRescueSms({ user, scenario });
      } else if (item.channel === 'checkin') {
        await SafetyTimer.create({
          userId: user._id,
          scenarioId: scenario._id,
          activity: `Check-in: ${scenario.name}`,
          checkInAt: item.fireAt,
          reminderOffsetMin: 0,
          rescueOffsetMin: CHECKIN_RESCUE_MIN,
          panicOffsetMin: CHECKIN_PANIC_MIN,
        });
      } else {
        const call = await placeRescueCall({ user, scenario });
        item.callSid = call.sid;
      }
      item.status = 'fired';
      await item.save();

      if (item.recurrence && item.recurrence !== 'none') {
        const next = nextRecurrenceDate(item.fireAt, item.recurrence);
        if (next && (!item.recurrenceEndAt || next <= item.recurrenceEndAt)) {
          await ScheduledCall.create({
            userId: item.userId,
            scenarioId: item.scenarioId,
            fireAt: next,
            channel: item.channel,
            recurrence: item.recurrence,
            recurrenceEndAt: item.recurrenceEndAt,
            timezoneOffsetMin: item.timezoneOffsetMin,
            parentScheduleId: item.parentScheduleId || item._id,
          });
        }
      }
    } catch (err) {
      console.error('scheduler fire error', err);
      item.status = 'failed';
      item.error = err.message;
      await item.save();
    }
  }
}

async function tickPanicFollowups() {
  const cutoff = new Date(Date.now() - 5 * 60000);
  const users = await User.find({
    lastPanicAt: { $ne: null, $lte: cutoff },
    panicResolvedAt: null,
    panicFollowupSentAt: null,
  }).limit(20);
  for (const user of users) {
    try {
      if (!user.phone) continue;
      await telephony.sendSms({
        to: user.phone,
        body: "DisasterAI: checking in. If you're safe now, tap here to close the alert: " + (process.env.PUBLIC_URL || '') + '/dashboard',
      });
      for (const c of user.trustedContacts || []) {
        await telephony.sendSms({
          to: c.phone,
          body: `[DisasterAI] Still no check-in from ${user.email} after 5 minutes. Please try to reach them. Call 911 if you cannot.`,
        });
      }
      user.panicFollowupSentAt = new Date();
      await user.save();
    } catch (err) {
      console.error('panic followup error', err);
    }
  }
}

async function tickRetention() {
  const users = await User.find({ retentionDays: { $gt: 0 } }).select('_id retentionDays').limit(200);
  for (const u of users) {
    const cutoff = new Date(Date.now() - u.retentionDays * 24 * 60 * 60 * 1000);
    try {
      await CallLog.deleteMany({ userId: u._id, createdAt: { $lt: cutoff } });
    } catch (err) {
      console.error('retention tick error', err);
    }
  }
}

function startScheduler() {
  cron.schedule('* * * * *', () => {
    fireDue().catch((err) => console.error('scheduler tick error', err));
    tickTimers().catch((err) => console.error('safety timer tick error', err));
    tickPanicFollowups().catch((err) => console.error('panic followup tick error', err));
  });
  cron.schedule('0 3 * * *', () => {
    tickRetention().catch((err) => console.error('retention error', err));
  });
  console.log('Scheduler started (every 1 minute, retention daily 03:00)');
}

module.exports = { startScheduler, fireDue, nextRecurrenceDate, tickRetention };

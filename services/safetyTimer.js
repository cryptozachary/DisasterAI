const SafetyTimer = require('../models/SafetyTimer');
const User = require('../models/User');
const Scenario = require('../models/Scenario');
const telephony = require('./telephony');
const { placeRescueCall } = require('./rescue');
const { runPanic } = require('./panic');

async function sendReminder(timer, user) {
  const body = `DisasterAI check-in: how's "${timer.activity}"? Reply SAFE if you're okay. If we don't hear back in ${timer.rescueOffsetMin - timer.reminderOffsetMin} min we'll call you, and in ${timer.panicOffsetMin - timer.reminderOffsetMin} min we'll alert your contacts.`;
  await telephony.sendSms({ to: user.phone, body });
  timer.reminderSentAt = new Date();
  await timer.save();
}

async function fireRescue(timer, user) {
  let scenario = null;
  if (timer.scenarioId) scenario = await Scenario.findById(timer.scenarioId);
  if (!scenario) scenario = await Scenario.findOne({ name: 'Best friend — crying', isBuiltin: true });
  if (!scenario) scenario = await Scenario.findOne({ isBuiltin: true });
  if (!scenario) throw new Error('No scenario available for safety rescue');
  await placeRescueCall({ user, scenario });
  timer.rescueFiredAt = new Date();
  timer.status = 'rescue-fired';
  await timer.save();
}

async function fireEscalation(timer, user) {
  await runPanic({ user, lat: null, lng: null });
  timer.panicFiredAt = new Date();
  timer.status = 'panic-fired';
  await timer.save();
}

async function tickTimers() {
  const now = new Date();
  const active = await SafetyTimer.find({ status: 'active' }).limit(50);

  for (const timer of active) {
    try {
      const user = await User.findById(timer.userId);
      if (!user || !user.phone) continue;

      const reminderAt = new Date(timer.checkInAt.getTime() + timer.reminderOffsetMin * 60000);
      const rescueAt = new Date(timer.checkInAt.getTime() + timer.rescueOffsetMin * 60000);
      const panicAt = new Date(timer.checkInAt.getTime() + timer.panicOffsetMin * 60000);

      if (now >= panicAt && !timer.panicFiredAt) {
        await fireEscalation(timer, user);
        continue;
      }
      if (now >= rescueAt && !timer.rescueFiredAt) {
        await fireRescue(timer, user);
        continue;
      }
      if (now >= reminderAt && !timer.reminderSentAt) {
        await sendReminder(timer, user);
      }
    } catch (err) {
      console.error('safety timer tick error', err);
    }
  }
}

async function checkIn({ userId, timerId }) {
  const q = timerId ? { _id: timerId, userId } : { userId, status: 'active' };
  const timer = await SafetyTimer.findOne(q).sort({ checkInAt: 1 });
  if (!timer) return null;
  timer.status = 'checked-in';
  timer.checkedInAt = new Date();
  await timer.save();
  return timer;
}

async function findActiveByPhone(phone) {
  const user = await User.findOne({ phone });
  if (!user) return null;
  return SafetyTimer.findOne({ userId: user._id, status: 'active' }).sort({ checkInAt: 1 });
}

module.exports = { tickTimers, checkIn, findActiveByPhone, sendReminder, fireRescue, fireEscalation };

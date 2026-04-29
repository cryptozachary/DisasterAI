const Scenario = require('../models/Scenario');
const CallLog = require('../models/CallLog');
const User = require('../models/User');
const { nextAssistantLine, detectWrapUp, detectSafeword } = require('./conversation');
const { renderRuntime, publicAudioUrl, openerAudioPath } = require('./tts');
const { runPanic } = require('./panic');
const { voiceIdFor } = require('./voicePresets');
const usage = require('./usageCaps');
const scenarioMemory = require('./scenarioMemory');

async function openerFor({ scenarioId, userId, variant, callSid, isPanic }) {
  const scenario = await Scenario.findById(scenarioId);
  if (!scenario) return { scenario: null };

  const chosenVariant = variant === 'B' && scenario.openingLineAlt ? 'B' : 'A';
  const openerText = chosenVariant === 'B' ? scenario.openingLineAlt : scenario.openingLine;

  let log = await CallLog.findOne({ callSid });
  if (!log) {
    log = await CallLog.create({
      callSid,
      userId,
      scenarioId,
      channel: 'voice',
      turns: [{ role: 'assistant', text: openerText }],
      outcome: 'in-progress',
      isPanic: Boolean(isPanic),
      openerVariant: chosenVariant,
    });
  }

  const stats = chosenVariant === 'B' ? 'variantB.uses' : 'variantA.uses';
  await Scenario.updateOne({ _id: scenarioId }, { $inc: { [stats]: 1 } });

  return {
    scenario,
    log,
    opener: {
      text: openerText,
      variant: chosenVariant,
      audioPath: openerAudioPath(scenario, chosenVariant),
      audioUrl: (() => {
        const rel = openerAudioPath(scenario, chosenVariant);
        return rel ? publicAudioUrl(rel) : null;
      })(),
    },
  };
}

async function handleUserSpeech({ callSid, userText }) {
  const log = await CallLog.findOne({ callSid });
  if (!log) return { ok: false };
  const scenario = await Scenario.findById(log.scenarioId);
  if (!scenario) return { ok: false };

  log.turns.push({ role: 'user', text: userText });

  const user = await User.findById(log.userId);
  if (user && user.panicSafeword && detectSafeword(userText, user.panicSafeword) && !log.safewordTriggered) {
    log.safewordTriggered = true;
    runPanic({ user, silent: true }).catch((err) => console.error('silent panic failed', err));
  }

  const wrapUp = detectWrapUp(userText);
  const summary = await scenarioMemory.recallFor({ userId: log.userId, scenarioId: log.scenarioId });
  const memoryLine = scenarioMemory.buildMemoryLine(summary);
  const aiText = await nextAssistantLine({
    scenario,
    turns: log.turns.slice(0, -1),
    userText,
    context: log.context,
    memoryLine,
  });
  log.turns.push({ role: 'assistant', text: aiText });
  await log.save();

  if (user) usage.inc(user._id, 'aiTurns', 1).catch(() => {});

  const userVoice = user && user.preferredVoicePreset ? voiceIdFor(user.preferredVoicePreset) : null;
  const runtimeRel = await renderRuntime(aiText, userVoice || scenario.elevenLabsVoiceId);
  const runtimeUrl = runtimeRel ? publicAudioUrl(runtimeRel) : null;

  return { ok: true, scenario, log, aiText, wrapUp, runtimeRel, runtimeUrl };
}

async function markCompletion(callSid, status, durationSec) {
  const mapOutcome = {
    completed: 'completed',
    'no-answer': 'no-answer',
    busy: 'busy',
    failed: 'failed',
    canceled: 'cancelled',
    cancelled: 'cancelled',
    hangup: 'completed',
  };
  const update = { outcome: mapOutcome[status] || 'completed' };
  if (durationSec != null) update.durationSec = parseInt(durationSec, 10) || 0;
  await CallLog.updateOne({ callSid }, { $set: update });

  const log = await CallLog.findOne({ callSid });
  if (log && update.outcome === 'completed' && (log.durationSec || 0) >= 15) {
    const field = log.openerVariant === 'B' ? 'variantB.completions' : 'variantA.completions';
    await Scenario.updateOne({ _id: log.scenarioId }, { $inc: { [field]: 1 } });
    if (log.turns && log.turns.length >= 4) {
      scenarioMemory
        .updateFrom({ userId: log.userId, scenarioId: log.scenarioId, turns: log.turns })
        .catch((err) => console.error('scenario memory update failed', err));
    }
  }
}

async function saveRecording(callSid, recordingUrl, recordingSid) {
  await CallLog.updateOne(
    { callSid },
    { $set: { recordingUrl: recordingUrl || null, recordingSid: recordingSid || null } }
  );
}

module.exports = { openerFor, handleUserSpeech, markCompletion, saveRecording };

const mongoose = require('mongoose');

const turnSchema = new mongoose.Schema(
  {
    role: { type: String, enum: ['assistant', 'user', 'system'], required: true },
    text: { type: String, required: true },
    at: { type: Date, default: Date.now },
  },
  { _id: false }
);

const callLogSchema = new mongoose.Schema(
  {
    callSid: { type: String, required: true, unique: true, index: true },
    userId: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true, index: true },
    scenarioId: { type: mongoose.Schema.Types.ObjectId, ref: 'Scenario', required: true },
    channel: { type: String, enum: ['voice', 'sms'], default: 'voice' },
    turns: [turnSchema],
    outcome: {
      type: String,
      enum: ['in-progress', 'completed', 'failed', 'no-answer', 'busy', 'cancelled'],
      default: 'in-progress',
    },
    userOutcome: {
      type: String,
      enum: ['', 'worked', 'didnt-work', 'awkward'],
      default: '',
    },
    durationSec: { type: Number, default: 0 },
    isPanic: { type: Boolean, default: false },
    safewordTriggered: { type: Boolean, default: false },
    openerVariant: { type: String, enum: ['A', 'B'], default: 'A' },
    recordingUrl: { type: String, default: null },
    recordingSid: { type: String, default: null },
    context: {
      hour: { type: Number, default: null },
      dow: { type: String, default: null },
      tod: { type: String, default: null },
      weather: { type: String, default: null },
      calendarTitle: { type: String, default: null },
      tzOffsetMin: { type: Number, default: null },
    },
  },
  { timestamps: true }
);

module.exports = mongoose.model('CallLog', callLogSchema);

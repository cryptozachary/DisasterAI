const mongoose = require('mongoose');

const scheduledCallSchema = new mongoose.Schema(
  {
    userId: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true, index: true },
    scenarioId: { type: mongoose.Schema.Types.ObjectId, ref: 'Scenario', required: true },
    fireAt: { type: Date, required: true, index: true },
    channel: { type: String, enum: ['voice', 'sms', 'checkin'], default: 'voice' },
    recurrence: { type: String, enum: ['none', 'daily', 'weekly'], default: 'none' },
    recurrenceEndAt: { type: Date, default: null },
    timezoneOffsetMin: { type: Number, default: 0 },
    parentScheduleId: { type: mongoose.Schema.Types.ObjectId, ref: 'ScheduledCall', default: null },
    status: {
      type: String,
      enum: ['pending', 'fired', 'failed', 'cancelled'],
      default: 'pending',
      index: true,
    },
    callSid: { type: String, default: null },
    error: { type: String, default: null },
  },
  { timestamps: true }
);

module.exports = mongoose.model('ScheduledCall', scheduledCallSchema);

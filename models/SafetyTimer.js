const mongoose = require('mongoose');

const safetyTimerSchema = new mongoose.Schema(
  {
    userId: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true, index: true },
    activity: { type: String, required: true, maxlength: 140 },
    notes: { type: String, default: '', maxlength: 500 },

    checkInAt: { type: Date, required: true, index: true },
    reminderOffsetMin: { type: Number, default: 5 },
    rescueOffsetMin: { type: Number, default: 10 },
    panicOffsetMin: { type: Number, default: 20 },

    scenarioId: { type: mongoose.Schema.Types.ObjectId, ref: 'Scenario', default: null },

    status: {
      type: String,
      enum: ['active', 'checked-in', 'rescue-fired', 'panic-fired', 'cancelled', 'completed'],
      default: 'active',
      index: true,
    },

    reminderSentAt: { type: Date, default: null },
    rescueFiredAt: { type: Date, default: null },
    panicFiredAt: { type: Date, default: null },
    checkedInAt: { type: Date, default: null },
  },
  { timestamps: true }
);

safetyTimerSchema.virtual('reminderAt').get(function () {
  return new Date(this.checkInAt.getTime() + this.reminderOffsetMin * 60000);
});
safetyTimerSchema.virtual('rescueAt').get(function () {
  return new Date(this.checkInAt.getTime() + this.rescueOffsetMin * 60000);
});
safetyTimerSchema.virtual('panicAt').get(function () {
  return new Date(this.checkInAt.getTime() + this.panicOffsetMin * 60000);
});

safetyTimerSchema.set('toJSON', { virtuals: true });
safetyTimerSchema.set('toObject', { virtuals: true });

module.exports = mongoose.model('SafetyTimer', safetyTimerSchema);

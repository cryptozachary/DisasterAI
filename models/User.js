const mongoose = require('mongoose');

const trustedContactSchema = new mongoose.Schema(
  {
    name: { type: String, required: true },
    phone: { type: String, required: true },
    optedIn: { type: Boolean, default: false },
    optInToken: { type: String, default: null, index: true },
    joinedCircleAt: { type: Date, default: null },
    lastStatusAt: { type: Date, default: null },
  },
  { _id: true }
);

const userSchema = new mongoose.Schema(
  {
    email: { type: String, required: true, unique: true, lowercase: true, trim: true },
    passwordHash: { type: String, required: true },
    phone: { type: String, default: null },
    phoneVerified: { type: Boolean, default: false },
    trustedContacts: [trustedContactSchema],
    defaultScenarioId: { type: mongoose.Schema.Types.ObjectId, ref: 'Scenario', default: null },
    panicSafeword: { type: String, default: null, maxlength: 40 },
    allowRecording: { type: Boolean, default: false },
    lastPanicAt: { type: Date, default: null },
    panicResolvedAt: { type: Date, default: null },
    panicFollowupSentAt: { type: Date, default: null },
    hasCompletedOnboarding: { type: Boolean, default: false },
    discreetMode: { type: Boolean, default: false },
    retentionDays: { type: Number, default: 0 },
    preferredVoicePreset: { type: String, default: null, maxlength: 40 },
    shakeToPanic: { type: Boolean, default: false },
    webhookUrl: { type: String, default: null, maxlength: 500 },
    webhookSecret: { type: String, default: null, maxlength: 100 },
    monthUsage: {
      month: { type: String, default: null },
      calls: { type: Number, default: 0 },
      sms: { type: Number, default: 0 },
      aiTurns: { type: Number, default: 0 },
    },
  },
  { timestamps: true }
);

module.exports = mongoose.model('User', userSchema);

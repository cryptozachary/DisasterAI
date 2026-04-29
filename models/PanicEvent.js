const mongoose = require('mongoose');

const responderSchema = new mongoose.Schema(
  {
    contactId: { type: mongoose.Schema.Types.ObjectId, default: null },
    name: { type: String, default: '' },
    action: { type: String, enum: ['on-the-way', 'marked-safe', 'called-911'], required: true },
    at: { type: Date, default: Date.now },
  },
  { _id: false }
);

const panicEventSchema = new mongoose.Schema(
  {
    userId: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true, index: true },
    trigger: { type: String, enum: ['manual', 'safeword', 'shake', 'timer'], default: 'manual' },
    silent: { type: Boolean, default: false },
    lat: { type: Number, default: null },
    lng: { type: Number, default: null },
    resolveToken: { type: String, required: true, unique: true, index: true },
    bystanderToken: { type: String, required: true, unique: true, index: true },
    shareToken: { type: String, default: null },
    callSid: { type: String, default: null },
    contactsNotified: { type: Number, default: 0 },
    resolvedAt: { type: Date, default: null },
    resolvedBy: { type: String, enum: ['user', 'contact', 'timeout', null], default: null },
    responders: [responderSchema],
    lastResponderNotifiedAt: { type: Date, default: null },
  },
  { timestamps: true }
);

module.exports = mongoose.model('PanicEvent', panicEventSchema);

const mongoose = require('mongoose');
const crypto = require('crypto');

const variantStatSchema = new mongoose.Schema(
  {
    uses: { type: Number, default: 0 },
    completions: { type: Number, default: 0 },
    worked: { type: Number, default: 0 },
    didntWork: { type: Number, default: 0 },
    awkward: { type: Number, default: 0 },
  },
  { _id: false }
);

const scenarioSchema = new mongoose.Schema(
  {
    name: { type: String, required: true },
    description: { type: String, default: '' },
    systemPrompt: { type: String, required: true },
    openingLine: { type: String, required: true },
    openingLineAlt: { type: String, default: null },
    variantA: { type: variantStatSchema, default: () => ({}) },
    variantB: { type: variantStatSchema, default: () => ({}) },
    voice: { type: String, default: 'Polly.Joanna' },
    elevenLabsVoiceId: { type: String, default: null },
    openingAudioPath: { type: String, default: null },
    openingAudioPathAlt: { type: String, default: null },
    ambientAudioUrl: { type: String, default: null },
    imageUrls: [{ type: String }],
    ratingUp: { type: Number, default: 0 },
    ratingDown: { type: Number, default: 0 },
    shareCode: { type: String, default: null, unique: true, sparse: true, index: true },
    importedFrom: { type: mongoose.Schema.Types.ObjectId, ref: 'Scenario', default: null },
    isBuiltin: { type: Boolean, default: false },
    ownerId: { type: mongoose.Schema.Types.ObjectId, ref: 'User', default: null },
    tags: [{ type: String, lowercase: true, trim: true }],
    featured: { type: Boolean, default: false, index: true },
    reportCount: { type: Number, default: 0 },
    isPublic: { type: Boolean, default: false, index: true },
  },
  { timestamps: true }
);

scenarioSchema.statics.generateShareCode = function () {
  return crypto.randomBytes(4).toString('hex').toUpperCase();
};

module.exports = mongoose.model('Scenario', scenarioSchema);

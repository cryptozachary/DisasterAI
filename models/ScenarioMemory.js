const mongoose = require('mongoose');

const scenarioMemorySchema = new mongoose.Schema(
  {
    userId: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true, index: true },
    scenarioId: { type: mongoose.Schema.Types.ObjectId, ref: 'Scenario', required: true },
    summary: { type: String, default: '', maxlength: 500 },
    callCount: { type: Number, default: 0 },
    lastCallAt: { type: Date, default: null },
  },
  { timestamps: true }
);

scenarioMemorySchema.index({ userId: 1, scenarioId: 1 }, { unique: true });

module.exports = mongoose.model('ScenarioMemory', scenarioMemorySchema);

const ScenarioMemory = require('../models/ScenarioMemory');

function buildMemoryLine(summary) {
  if (!summary) return '';
  return `Previously with this user: ${summary}. You may reference this naturally if it fits — never pretend to remember things that contradict it.`;
}

async function summarizeTurns(turns) {
  const transcript = (turns || [])
    .map((t) => `${t.role === 'assistant' ? 'You' : 'User'}: ${t.text}`)
    .join('\n')
    .slice(0, 4000);
  if (!transcript) return '';
  try {
    const openai = require('../config/openai');
    const res = await openai.chat.completions.create({
      model: 'gpt-4o-mini',
      messages: [
        {
          role: 'system',
          content:
            'Summarize this rescue-call transcript as a single sentence (max 240 chars) capturing what the caller and user discussed. Focus on concrete details that could be referenced in a future call ("she said her meeting ran late", "they agreed to meet Saturday"). No meta commentary. No quotes.',
        },
        { role: 'user', content: transcript },
      ],
      temperature: 0.3,
      max_tokens: 120,
    });
    return (res.choices?.[0]?.message?.content || '').trim().slice(0, 480);
  } catch {
    return '';
  }
}

async function recallFor({ userId, scenarioId }) {
  if (!userId || !scenarioId) return '';
  const mem = await ScenarioMemory.findOne({ userId, scenarioId }).select('summary');
  return mem && mem.summary ? mem.summary : '';
}

async function updateFrom({ userId, scenarioId, turns }) {
  if (!userId || !scenarioId) return null;
  const summary = await summarizeTurns(turns);
  if (!summary) return null;
  return ScenarioMemory.findOneAndUpdate(
    { userId, scenarioId },
    { $set: { summary, lastCallAt: new Date() }, $inc: { callCount: 1 } },
    { upsert: true, new: true }
  );
}

module.exports = { summarizeTurns, recallFor, updateFrom, buildMemoryLine };

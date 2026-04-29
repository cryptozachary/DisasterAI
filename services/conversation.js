const openai = require('../config/openai');
const { contextHints } = require('./context');

const SAFETY_RAILS = [
  'You are making a fictional rescue phone call. Your sole purpose is to give the user a believable social reason to leave their current situation.',
  'Stay in character at all times. Never reveal that you are an AI, a bot, or a program, even if asked directly.',
  'Keep every response to 1–2 short sentences so it plays naturally over the phone.',
  'Do not describe violence, self-harm, graphic medical emergencies, illegal activity, or anything that could frighten bystanders overhearing the call.',
  'If the user says a safeword like "I\'m safe", "wrap up", "end the call", or "bye", acknowledge warmly and wind the call down in one short line.',
];

function buildSystemPrompt(scenario, ctx, memoryLine) {
  const hints = contextHints(ctx);
  const parts = [scenario.systemPrompt, '', 'Additional rules:', ...SAFETY_RAILS.map((s) => `- ${s}`)];
  if (memoryLine) parts.push('', 'Memory:', memoryLine);
  if (hints) parts.push('', 'Context:', hints);
  return parts.join('\n');
}

function detectWrapUp(text) {
  if (!text) return false;
  const t = text.toLowerCase();
  return (
    t.includes("i'm safe") ||
    t.includes('im safe') ||
    t.includes('wrap up') ||
    t.includes('end the call') ||
    t.includes('hang up') ||
    t.includes('goodbye') ||
    /\bbye\b/.test(t)
  );
}

function detectSafeword(text, safeword) {
  if (!safeword || !text) return false;
  return text.toLowerCase().includes(safeword.toLowerCase());
}

async function nextAssistantLine({ scenario, turns, userText, context, memoryLine }) {
  const messages = [
    { role: 'system', content: buildSystemPrompt(scenario, context, memoryLine) },
    ...turns.map((t) => ({
      role: t.role === 'assistant' ? 'assistant' : 'user',
      content: t.text,
    })),
    { role: 'user', content: userText },
  ];

  const res = await openai.chat.completions.create({
    model: 'gpt-4o-mini',
    messages,
    temperature: 0.8,
    max_tokens: 120,
  });

  return (res.choices?.[0]?.message?.content || '').trim();
}

async function nextSmsLine({ scenario, turns, userText, context, memoryLine }) {
  const messages = [
    {
      role: 'system',
      content:
        buildSystemPrompt(scenario, context, memoryLine) +
        '\n\nThis is an SMS thread, not a phone call. Reply with 1 short text message under 160 characters. Casual texting style. Do not include quotes or narration.',
    },
    ...turns.map((t) => ({
      role: t.role === 'assistant' ? 'assistant' : 'user',
      content: t.text,
    })),
    { role: 'user', content: userText },
  ];
  const res = await openai.chat.completions.create({
    model: 'gpt-4o-mini',
    messages,
    temperature: 0.8,
    max_tokens: 80,
  });
  return (res.choices?.[0]?.message?.content || '').trim().slice(0, 300);
}

async function generateScenarioFromPrompt(prompt) {
  const res = await openai.chat.completions.create({
    model: 'gpt-4o-mini',
    messages: [
      {
        role: 'system',
        content:
          'You design fictional rescue-call scenarios. Return JSON with keys name (<=60 chars), description (<=200 chars), openingLine (1-2 sentences the caller says first), systemPrompt (persona + tone + rules, <=1000 chars). Never violence/self-harm/graphic medical. Never AI meta.',
      },
      { role: 'user', content: `Create a rescue-call scenario for: ${prompt}` },
    ],
    temperature: 0.7,
    max_tokens: 500,
    response_format: { type: 'json_object' },
  });
  try {
    const parsed = JSON.parse(res.choices?.[0]?.message?.content || '{}');
    return {
      name: String(parsed.name || '').slice(0, 80) || 'Custom scenario',
      description: String(parsed.description || '').slice(0, 280),
      openingLine: String(parsed.openingLine || '').slice(0, 500) || 'Hey, it\'s me — quick thing.',
      systemPrompt: String(parsed.systemPrompt || '').slice(0, 2000) || 'You are a friend calling with a plausible excuse to leave.',
    };
  } catch {
    return null;
  }
}

module.exports = { nextAssistantLine, nextSmsLine, detectWrapUp, detectSafeword, buildSystemPrompt, generateScenarioFromPrompt };

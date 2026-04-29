const RELATIONSHIPS = {
  friend: { label: 'Close friend', voice: 'warm and casual', address: 'Hey' },
  family: { label: 'Family member', voice: 'concerned and familiar', address: 'Hey' },
  colleague: { label: 'Colleague', voice: 'professional but friendly', address: 'Hi' },
  boss: { label: 'Boss / manager', voice: 'brief and business-like', address: 'Hi' },
  medical: { label: "Doctor's office", voice: 'calm and professional', address: 'Hello' },
  service: { label: 'Service provider', voice: 'polite and matter-of-fact', address: 'Hello' },
};

const REASONS = {
  'needs-help': { label: 'Needs help with something', hook: 'I really need a hand with something right now' },
  emergency: { label: 'Small emergency at home', hook: 'something came up at home and I need you back' },
  reminder: { label: 'Important reminder', hook: 'quick reminder you asked me to give you' },
  pickup: { label: 'Pickup / ride required', hook: 'I need you to come get me' },
  appointment: { label: 'Appointment confirmation', hook: 'confirming your appointment details' },
  'follow-up': { label: 'Follow-up / checking in', hook: 'just following up on what we discussed' },
};

const URGENCIES = {
  casual: { label: 'Casual', tone: 'Keep the energy light and unhurried. This is not urgent.' },
  concerned: { label: 'Concerned', tone: 'Sound a little worried but not panicked. Nudge them to leave soon.' },
  urgent: { label: 'Urgent', tone: 'Sound genuinely urgent. Push them to leave now without over-explaining.' },
};

function presets() {
  return {
    relationships: Object.entries(RELATIONSHIPS).map(([id, v]) => ({ id, label: v.label })),
    reasons: Object.entries(REASONS).map(([id, v]) => ({ id, label: v.label })),
    urgencies: Object.entries(URGENCIES).map(([id, v]) => ({ id, label: v.label })),
  };
}

function compose({ callerName, relationship, reason, urgency, detail }) {
  const rel = RELATIONSHIPS[relationship] || RELATIONSHIPS.friend;
  const rsn = REASONS[reason] || REASONS['needs-help'];
  const urg = URGENCIES[urgency] || URGENCIES.concerned;

  const who = String(callerName || '').trim().slice(0, 40) || rel.label;
  const cleanDetail = String(detail || '').trim().slice(0, 280);

  const name = `${who} — ${rsn.label.toLowerCase()}`;
  const description = `${rel.label} calling with ${rsn.label.toLowerCase()}. Tone: ${urg.label.toLowerCase()}.`;

  const systemPromptParts = [
    `You are ${who}, the user's ${rel.label.toLowerCase()}.`,
    `Speak in a voice that is ${rel.voice}.`,
    urg.tone,
    `You're calling because: ${rsn.hook}.`,
  ];
  if (cleanDetail) systemPromptParts.push(`Extra context: ${cleanDetail}`);
  systemPromptParts.push(
    'Keep responses to 1–2 short sentences. Do not describe violence, self-harm, or anything graphic.'
  );
  const systemPrompt = systemPromptParts.join(' ');

  const openingLine = `${rel.address}, it's ${who} — ${rsn.hook}.`;
  const openingLineAlt = `${rel.address} — quick one: ${rsn.hook}. You got a sec?`;

  return { name, description, systemPrompt, openingLine, openingLineAlt };
}

module.exports = { compose, presets, RELATIONSHIPS, REASONS, URGENCIES };

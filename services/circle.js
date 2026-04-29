const crypto = require('crypto');
const telephony = require('./telephony');
const User = require('../models/User');
const LocationShare = require('../models/LocationShare');

function publicUrl(pathname) {
  const base = process.env.PUBLIC_URL || `http://localhost:${process.env.PORT || 3000}`;
  return `${base.replace(/\/$/, '')}${pathname}`;
}

async function inviteContact({ user, contactId }) {
  const contact = user.trustedContacts.id(contactId);
  if (!contact) throw new Error('contact not found');
  if (!contact.optInToken) contact.optInToken = crypto.randomBytes(8).toString('hex');
  contact.optedIn = false;
  contact.joinedCircleAt = null;
  await user.save();

  const url = publicUrl(`/circle/${contact.optInToken}`);
  const body = `${user.email} added you to their DisasterAI trusted circle. You'll get live-location links if they trigger panic, and can text STATUS to check on them. Confirm: ${url}\nReply STOP to opt out.`;
  try {
    await telephony.sendSms({ to: contact.phone, body });
  } catch (err) {
    console.warn('invite sms failed:', err.message);
  }
  return contact;
}

async function confirmByToken(token) {
  const user = await User.findOne({ 'trustedContacts.optInToken': token });
  if (!user) return null;
  const contact = user.trustedContacts.find((c) => c.optInToken === token);
  if (!contact) return null;
  contact.optedIn = true;
  contact.joinedCircleAt = new Date();
  await user.save();
  return { user, contact };
}

async function findByContactPhone(phone) {
  return User.findOne({ 'trustedContacts.phone': phone, 'trustedContacts.optedIn': true });
}

async function statusForOwner(owner) {
  const active = await LocationShare.findOne({ userId: owner._id, status: 'active' }).sort({ createdAt: -1 });
  const lines = [`${owner.email}:`];
  if (owner.lastPanicAt && !owner.panicResolvedAt) {
    const mins = Math.round((Date.now() - owner.lastPanicAt.getTime()) / 60000);
    lines.push(`ALERT active (${mins}m ago). Not yet resolved.`);
  } else if (owner.lastPanicAt && owner.panicResolvedAt) {
    lines.push(`Last alert resolved ${new Date(owner.panicResolvedAt).toLocaleString()}.`);
  } else {
    lines.push('No active alerts.');
  }
  if (active) lines.push(`Live location: ${publicUrl(`/share/${active.token}`)}`);
  return lines.join('\n');
}

module.exports = { inviteContact, confirmByToken, findByContactPhone, statusForOwner };

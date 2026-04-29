const crypto = require('crypto');
const LocationShare = require('../models/LocationShare');

function publicUrl(pathname) {
  const base = process.env.PUBLIC_URL || `http://localhost:${process.env.PORT || 3000}`;
  return `${base.replace(/\/$/, '')}${pathname}`;
}

async function startShare({ userId, lat, lng, ttlMin = 60, reason = 'panic' }) {
  const token = crypto.randomBytes(8).toString('hex');
  const expiresAt = new Date(Date.now() + ttlMin * 60000);
  const share = await LocationShare.create({
    userId,
    token,
    lat: lat || null,
    lng: lng || null,
    expiresAt,
    reason,
  });
  return { share, url: publicUrl(`/share/${token}`) };
}

async function updateShare({ token, lat, lng, accuracy }) {
  return LocationShare.findOneAndUpdate(
    { token, status: 'active' },
    {
      $set: {
        lat: lat != null ? lat : undefined,
        lng: lng != null ? lng : undefined,
        accuracy: accuracy != null ? accuracy : undefined,
        lastPingAt: new Date(),
      },
    },
    { new: true }
  );
}

async function endShare({ token, userId }) {
  const q = { token, status: 'active' };
  if (userId) q.userId = userId;
  return LocationShare.findOneAndUpdate(q, { $set: { status: 'ended' } }, { new: true });
}

async function getShare(token) {
  return LocationShare.findOne({ token });
}

module.exports = { startShare, updateShare, endShare, getShare, publicUrl };

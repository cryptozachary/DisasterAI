function requireAuth(req, res, next) {
  if (!req.session.user) {
    if (req.accepts('html')) return res.redirect('/auth/login');
    return res.status(401).json({ error: 'unauthorized' });
  }
  next();
}

function requireVerifiedPhone(req, res, next) {
  if (!req.session.user) return res.redirect('/auth/login');
  if (!req.session.user.phoneVerified) return res.redirect('/auth/verify-phone');
  next();
}

module.exports = { requireAuth, requireVerifiedPhone };

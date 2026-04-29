const express = require('express');
const bcrypt = require('bcrypt');

const User = require('../models/User');
const { requireAuth } = require('../middleware/auth');
const {
  startVerification,
  checkVerification,
  normalizePhone,
} = require('../services/phoneVerify');

const router = express.Router();

function sessionUser(user) {
  return {
    id: user._id.toString(),
    email: user.email,
    phone: user.phone,
    phoneVerified: user.phoneVerified,
  };
}

router.get('/signup', (req, res) => {
  if (req.session.user) return res.redirect('/dashboard');
  res.render('auth/signup', { error: null });
});

router.post('/signup', async (req, res) => {
  const { email, password } = req.body;
  if (!email || !password || password.length < 8) {
    return res.render('auth/signup', { error: 'Email and a password of 8+ characters required.' });
  }
  try {
    const existing = await User.findOne({ email: email.toLowerCase() });
    if (existing) {
      return res.render('auth/signup', { error: 'An account with that email already exists.' });
    }
    const passwordHash = await bcrypt.hash(password, 12);
    const user = await User.create({ email: email.toLowerCase(), passwordHash });
    req.session.user = sessionUser(user);
    res.redirect('/auth/verify-phone');
  } catch (err) {
    console.error(err);
    res.render('auth/signup', { error: 'Could not create account.' });
  }
});

router.get('/login', (req, res) => {
  if (req.session.user) return res.redirect('/dashboard');
  res.render('auth/login', { error: null });
});

router.post('/login', async (req, res) => {
  const { email, password } = req.body;
  try {
    const user = await User.findOne({ email: (email || '').toLowerCase() });
    if (!user || !(await bcrypt.compare(password || '', user.passwordHash))) {
      return res.render('auth/login', { error: 'Invalid email or password.' });
    }
    req.session.user = sessionUser(user);
    if (!user.phoneVerified) return res.redirect('/auth/verify-phone');
    res.redirect('/dashboard');
  } catch (err) {
    console.error(err);
    res.render('auth/login', { error: 'Could not sign in.' });
  }
});

router.post('/logout', (req, res) => {
  req.session.destroy(() => res.redirect('/'));
});

router.get('/verify-phone', requireAuth, (req, res) => {
  res.render('auth/verifyPhone', {
    step: req.session.user.phone ? 'code' : 'phone',
    phone: req.session.user.phone,
    error: null,
  });
});

router.post('/verify-phone/start', requireAuth, async (req, res) => {
  const phone = normalizePhone(req.body.phone);
  if (!phone) {
    return res.render('auth/verifyPhone', { step: 'phone', phone: null, error: 'Enter a valid phone number.' });
  }
  try {
    await User.updateOne({ _id: req.session.user.id }, { $set: { phone, phoneVerified: false } });
    req.session.user.phone = phone;
    req.session.user.phoneVerified = false;
    await startVerification(phone);
    res.render('auth/verifyPhone', { step: 'code', phone, error: null });
  } catch (err) {
    console.error(err);
    res.render('auth/verifyPhone', { step: 'phone', phone, error: 'Could not send code. Check the number and try again.' });
  }
});

router.post('/verify-phone/check', requireAuth, async (req, res) => {
  const phone = req.session.user.phone;
  const code = (req.body.code || '').trim();
  if (!phone || !code) {
    return res.render('auth/verifyPhone', { step: 'code', phone, error: 'Enter the code we sent you.' });
  }
  try {
    const ok = await checkVerification(phone, code);
    if (!ok) {
      return res.render('auth/verifyPhone', { step: 'code', phone, error: 'That code is not valid.' });
    }
    await User.updateOne({ _id: req.session.user.id }, { $set: { phoneVerified: true } });
    req.session.user.phoneVerified = true;
    req.session.flash = { type: 'success', message: 'Phone verified.' };
    res.redirect('/dashboard');
  } catch (err) {
    console.error(err);
    res.render('auth/verifyPhone', { step: 'code', phone, error: 'Verification failed. Try again.' });
  }
});

module.exports = router;

require('dotenv').config();

const express = require('express');
const session = require('express-session');
const MongoStore = require('connect-mongo');
const path = require('path');

const db = require('./config/db');
const { startScheduler } = require('./services/scheduler');

const webRoutes = require('./routes/web');
const authRoutes = require('./routes/auth');
const apiRoutes = require('./routes/api');
const voiceRoutes = require('./routes/voice');
const voiceTelnyxRoutes = require('./routes/voice-telnyx');
const smsRoutes = require('./routes/sms');
const smsTelnyxRoutes = require('./routes/sms-telnyx');

const app = express();

app.set('view engine', 'ejs');
app.set('views', path.join(__dirname, 'views'));

app.use('/public', express.static(path.join(__dirname, 'public')));
app.use(express.json());
app.use(express.urlencoded({ extended: false }));

app.use(
  session({
    secret: process.env.SESSION_SECRET || 'dev-secret',
    resave: false,
    saveUninitialized: false,
    store: MongoStore.create({ mongoUrl: process.env.MONGO_URI }),
    cookie: { maxAge: 1000 * 60 * 60 * 24 * 30 },
  })
);

app.use((req, res, next) => {
  res.locals.user = req.session.user || null;
  res.locals.flash = req.session.flash || null;
  delete req.session.flash;
  next();
});

app.use('/', webRoutes);
app.use('/auth', authRoutes);
app.use('/api', apiRoutes);
app.use('/voice', voiceRoutes);
app.use('/voice/telnyx', voiceTelnyxRoutes);
app.use('/sms', smsRoutes);
app.use('/sms', smsTelnyxRoutes);

app.use((err, req, res, next) => {
  console.error(err);
  res.status(500).render('error', { message: err.message || 'Something went wrong' });
});

const PORT = process.env.PORT || 3000;

db.connect()
  .then(() => {
    app.listen(PORT, () => console.log(`DisasterAI listening on ${PORT}`));
    startScheduler();
  })
  .catch((err) => {
    console.error('Startup failed:', err);
    process.exit(1);
  });

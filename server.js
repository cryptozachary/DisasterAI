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

const isDev = process.env.NODE_ENV === 'development';
const ASSET_VERSION = String(Date.now());
const app = express();

app.set('view engine', 'ejs');
app.set('views', path.join(__dirname, 'views'));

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
  res.locals.isDev = isDev;
  res.locals.assetVersion = ASSET_VERSION;
  delete req.session.flash;
  next();
});

async function attachVite() {
  if (!isDev) {
    app.use('/public', express.static(path.join(__dirname, 'public')));
    return;
  }
  const { createServer: createViteServer } = await import('vite');
  const chokidar = require('chokidar');
  const vite = await createViteServer({
    configFile: path.join(__dirname, 'vite.config.mjs'),
  });
  app.use(vite.middlewares);

  const watcher = chokidar.watch(
    [path.join(__dirname, 'views/**/*.ejs')],
    { ignoreInitial: true }
  );
  watcher.on('change', (file) => {
    console.log('[vite] reload:', path.relative(__dirname, file));
    vite.ws.send({ type: 'full-reload', path: '*' });
  });
  console.log('[vite] middleware mode active — CSS HMR + EJS full-reload');
}

const PORT = process.env.PORT || 3000;

(async () => {
  try {
    await db.connect();
    await attachVite();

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

    app.listen(PORT, () => console.log(`DisasterAI listening on ${PORT}`));
    startScheduler();
  } catch (err) {
    console.error('Startup failed:', err);
    process.exit(1);
  }
})();

// Service worker — skip in dev (it caches /public/* and breaks Vite HMR)
if ('serviceWorker' in navigator) {
  if (window.__DEV__) {
    navigator.serviceWorker.getRegistrations().then(function (regs) {
      regs.forEach(function (r) { r.unregister(); });
    }).catch(function () {});
    if (window.caches && caches.keys) {
      caches.keys().then(function (keys) { keys.forEach(function (k) { caches.delete(k); }); }).catch(function () {});
    }
  } else {
    window.addEventListener('load', function () {
      navigator.serviceWorker.register('/sw.js').catch(function (err) {
        console.warn('SW registration failed', err);
      });
    });
  }
}

// Haptic helper (in case foot partial not present)
window.DA = window.DA || {};
window.DA.buzz = window.DA.buzz || function (pattern) {
  if (navigator.vibrate) { try { navigator.vibrate(pattern || 20); } catch (e) {} }
};

// iOS install tooltip — iOS Safari has no beforeinstallprompt; show a one-time Add-to-Home-Screen tip
(function () {
  try {
    var ua = window.navigator.userAgent || '';
    var isIOS = /iPad|iPhone|iPod/.test(ua) && !window.MSStream;
    var isStandalone = window.matchMedia('(display-mode: standalone)').matches || window.navigator.standalone === true;
    var dismissed = localStorage.getItem('da-ios-install-dismissed') === '1';
    if (!isIOS || isStandalone || dismissed) return;

    window.addEventListener('load', function () {
      setTimeout(function () {
        var el = document.createElement('div');
        el.className = 'ios-install';
        el.innerHTML =
          '<span>Install DisasterAI: tap <strong>Share</strong> → <strong>Add to Home Screen</strong>.</span>' +
          '<button aria-label="Dismiss">×</button>';
        el.querySelector('button').addEventListener('click', function () {
          localStorage.setItem('da-ios-install-dismissed', '1');
          el.remove();
        });
        document.body.appendChild(el);
      }, 2500);
    });
  } catch (e) {}
})();

// Shake-to-panic (opt-in)
(function () {
  if (!window.DA || !window.DA.shakeEnabled) return;
  if (typeof window.DeviceMotionEvent === 'undefined') return;

  var THRESHOLD = 22;             // m/s^2 acceleration spike
  var REQUIRED_HITS = 3;          // hits within window to count as a shake
  var WINDOW_MS = 1200;           // sliding window for hits
  var COOLDOWN_MS = 10000;        // avoid repeat triggers after firing
  var CANCEL_COOLDOWN_MS = 300000; // 5min lockout after user cancels a confirmation
  var CONFIRM_MS = 5000;          // longer confirmation window — reduces false positives

  var hits = [];
  var lastTrigger = 0;
  var lastCancel = 0;
  var confirmOverlay = null;
  var confirmTimer = null;

  function cleanupOverlay() {
    if (confirmTimer) { clearTimeout(confirmTimer); confirmTimer = null; }
    if (confirmOverlay && confirmOverlay.parentNode) confirmOverlay.parentNode.removeChild(confirmOverlay);
    confirmOverlay = null;
  }

  function firePanic() {
    cleanupOverlay();
    lastTrigger = Date.now();
    window.DA.buzz([80, 40, 80, 40, 200]);
    function send(coords) {
      var body = Object.assign({ trigger: 'shake' }, coords || {});
      fetch('/api/panic', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(body),
      }).then(function () {
        if (location.pathname !== '/panic') location.href = '/panic';
      }).catch(function () {});
    }
    if (navigator.geolocation) {
      navigator.geolocation.getCurrentPosition(
        function (p) { send({ lat: p.coords.latitude, lng: p.coords.longitude }); },
        function () { send(null); },
        { timeout: 4000 }
      );
    } else send(null);
  }

  function showConfirm() {
    if (confirmOverlay) return;
    window.DA.buzz([40, 30, 40]);
    confirmOverlay = document.createElement('div');
    confirmOverlay.setAttribute('role', 'alertdialog');
    confirmOverlay.style.cssText = 'position:fixed;inset:0;background:rgba(0,0,0,.75);z-index:10000;display:flex;align-items:center;justify-content:center;color:#fff;font-family:inherit;padding:20px;text-align:center';
    confirmOverlay.innerHTML =
      '<div style="max-width:320px">' +
      '<div style="font-size:22px;font-weight:600;margin-bottom:8px">Shake detected</div>' +
      '<div style="opacity:.8;margin-bottom:18px">Triggering panic in <span id="da-shake-n">3</span>s</div>' +
      '<button id="da-shake-cancel" style="background:#fff;color:#000;border:0;padding:14px 28px;border-radius:10px;font-size:16px;min-height:48px">Cancel</button>' +
      '</div>';
    document.body.appendChild(confirmOverlay);
    var steps = 5;
    var n = steps;
    var numEl = confirmOverlay.querySelector('#da-shake-n');
    if (numEl) numEl.textContent = String(n);
    var tick = setInterval(function () {
      n -= 1;
      if (numEl) numEl.textContent = String(Math.max(0, n));
      if (n <= 0) { clearInterval(tick); firePanic(); }
    }, Math.round(CONFIRM_MS / steps));
    confirmOverlay.querySelector('#da-shake-cancel').addEventListener('click', function () {
      clearInterval(tick);
      cleanupOverlay();
      hits = [];
      lastCancel = Date.now();
    });
  }

  window.addEventListener('devicemotion', function (e) {
    var a = e.accelerationIncludingGravity || e.acceleration;
    if (!a) return;
    var mag = Math.sqrt((a.x || 0) * (a.x || 0) + (a.y || 0) * (a.y || 0) + (a.z || 0) * (a.z || 0));
    if (mag < THRESHOLD) return;
    var now = Date.now();
    if (now - lastTrigger < COOLDOWN_MS) return;
    if (now - lastCancel < CANCEL_COOLDOWN_MS) return;
    hits.push(now);
    hits = hits.filter(function (t) { return now - t <= WINDOW_MS; });
    if (hits.length >= REQUIRED_HITS && !confirmOverlay) {
      hits = [];
      showConfirm();
    }
  });
})();

// Android / Chromium install prompt
(function () {
  var deferred = null;
  window.addEventListener('beforeinstallprompt', function (e) {
    e.preventDefault();
    deferred = e;
    if (localStorage.getItem('da-install-dismissed') === '1') return;
    window.addEventListener('load', function () {
      setTimeout(function () {
        if (!deferred) return;
        var el = document.createElement('div');
        el.className = 'ios-install';
        el.innerHTML =
          '<span>Install DisasterAI for one-tap access.</span>' +
          '<button class="btn-primary" style="margin-right:6px">Install</button>' +
          '<button aria-label="Dismiss">×</button>';
        var btns = el.querySelectorAll('button');
        btns[0].addEventListener('click', async function () {
          if (!deferred) return;
          deferred.prompt();
          try { await deferred.userChoice; } catch (e) {}
          deferred = null;
          el.remove();
        });
        btns[1].addEventListener('click', function () {
          localStorage.setItem('da-install-dismissed', '1');
          el.remove();
        });
        document.body.appendChild(el);
      }, 1500);
    });
  });
})();

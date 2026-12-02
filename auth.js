/* =====================================================================
   auth.js - sign-in and session handling for FireRescue 360
   Loaded by BOTH login.html and index.html (the protected dashboard).

   IMPORTANT: this is a FRONTEND DEMONSTRATION. Anything that runs in the
   browser can be read or changed by the person using it, so this is NOT
   production-secure authentication. Real access control must be enforced
   by a server. To connect one, set mode to "api" below (see README notes
   at the end of this file).
   ===================================================================== */

var FIRE_AUTH = {
  // "demo" = check the accounts listed below in the browser (demonstration only)
  // "api"  = send the email and password to your own server over HTTPS
  mode: "demo",

  // Used only when mode is "api"
  apiLoginUrl: "/api/auth/login",
  apiLogoutUrl: "/api/auth/logout", // optional, set to "" if you have none

  loginPage: "login.html",
  dashboardPage: "index.html",
  protectedPages: ["index.html"],   // pages that need a session

  sessionHours: 8,                  // normal session length
  rememberDays: 7,                  // session length when "Remember me" is ticked
  maxFailedAttempts: 5,             // wrong passwords allowed before a short lock
  lockoutSeconds: 30,

  // Demo accounts. Passwords are NOT stored here, only a salted PBKDF2-SHA256 hash.
  // To make a hash for another password, open the browser console on login.html and run:
  //   FireAuth.hashPassword("your password", "your-own-salt").then(console.log)
  hashIterations: 120000,
  demoAccounts: [
    {
      email: "dispatcher@firerescue360.example",
      name: "Station Dispatcher",
      role: "Dispatcher",
      salt: "fr360-demo-salt-v1",
      hash: "4d6744d651e8bf96e5a7b4dcb6c52079c3d0dd4e48032032664159b7e73348d7"
    }
  ],

  // Shown on the login page so people trying the demo can get in.
  // Set to null before any real use.
  demoHint: { email: "dispatcher@firerescue360.example", password: "Rescue@2026" }
};

var FireAuth = (function () {
  var SESSION_KEY = "fr360.session";          // session record (never contains a password)
  var EMAIL_KEY = "fr360.rememberedEmail";    // only set when "Remember me" is ticked
  var ATTEMPT_KEY = "fr360.loginAttempts";    // failed-attempt counter
  var DUMMY_SALT = "fr360-no-such-account";
  var DUMMY_HASH = new Array(65).join("0");   // 64 zeros, same length as a real hash
  var cfg = FIRE_AUTH;

  // ----- small storage helpers (storage can be blocked, so every call is guarded) -----
  function read(store, key) {
    try { return store.getItem(key); } catch (e) { return null; }
  }
  function write(store, key, value) {
    try { store.setItem(key, value); return true; } catch (e) { return false; }
  }
  function remove(store, key) {
    try { store.removeItem(key); } catch (e) {}
  }

  function toHex(bytes) {
    var out = "";
    for (var i = 0; i < bytes.length; i++) {
      out += (bytes[i] < 16 ? "0" : "") + bytes[i].toString(16);
    }
    return out;
  }

  function randomToken() {
    var bytes = new Uint8Array(32);
    window.crypto.getRandomValues(bytes);
    return toHex(bytes);
  }

  function delay(ms) {
    return new Promise(function (resolve) { setTimeout(resolve, ms); });
  }

  // Compares two strings without stopping at the first difference
  function safeEqual(a, b) {
    if (a.length !== b.length) { return false; }
    var diff = 0;
    for (var i = 0; i < a.length; i++) { diff |= a.charCodeAt(i) ^ b.charCodeAt(i); }
    return diff === 0;
  }

  function findAccount(email) {
    for (var i = 0; i < cfg.demoAccounts.length; i++) {
      if (cfg.demoAccounts[i].email.toLowerCase() === email) { return cfg.demoAccounts[i]; }
    }
    return null;
  }

  // PBKDF2-SHA256 through the browser's Web Crypto. Needs https, localhost or a local file.
  function hashPassword(password, salt) {
    if (!window.crypto || !window.crypto.subtle) {
      return Promise.reject(new Error("unsupported"));
    }
    var encoder = new TextEncoder();
    return window.crypto.subtle.importKey("raw", encoder.encode(password), "PBKDF2", false, ["deriveBits"])
      .then(function (key) {
        return window.crypto.subtle.deriveBits(
          { name: "PBKDF2", salt: encoder.encode(salt), iterations: cfg.hashIterations, hash: "SHA-256" }, key, 256);
      })
      .then(function (bits) { return toHex(new Uint8Array(bits)); });
  }

  // ----- session records -----
  // A session is usable only if it has the right shape, has not expired, and (in demo mode) belongs to a known account.
  function isValidSession(s) {
    if (!s || typeof s !== "object") { return false; }
    if (typeof s.token !== "string" || s.token.length < 16) { return false; }
    if (typeof s.email !== "string" || s.email === "") { return false; }
    if (typeof s.expiresAt !== "number" || s.expiresAt <= Date.now()) { return false; }
    if (typeof s.issuedAt !== "number" || s.issuedAt > Date.now() + 60000) { return false; }
    if (cfg.mode === "demo") {
      if (!/^[0-9a-f]{64}$/.test(s.token)) { return false; }
      if (findAccount(s.email) === null) { return false; }
    }
    return true;
  }

  // Returns the current session, or null. Broken or expired records are removed.
  function getSession() {
    var stores = [window.sessionStorage, window.localStorage];
    for (var i = 0; i < stores.length; i++) {
      var raw = read(stores[i], SESSION_KEY);
      if (raw === null) { continue; }
      try {
        var parsed = JSON.parse(raw);
        if (isValidSession(parsed)) { return parsed; }
      } catch (e) {}
      remove(stores[i], SESSION_KEY);
    }
    return null;
  }

  // "Remember me" keeps the session in localStorage (survives closing the browser).
  // Otherwise it lives in sessionStorage (ends when the tab closes).
  function saveSession(info, remember) {
    var now = Date.now();
    var lifetime = remember ? cfg.rememberDays * 86400000 : cfg.sessionHours * 3600000;
    var expiresAt = now + lifetime;
    if (typeof info.expiresAt === "number" && info.expiresAt > now && info.expiresAt < expiresAt) {
      expiresAt = info.expiresAt; // a server may shorten the session
    }
    var session = {
      token: info.token, email: info.email, name: info.name, role: info.role,
      issuedAt: now, expiresAt: expiresAt, remember: remember
    };
    var keep = remember ? window.localStorage : window.sessionStorage;
    var other = remember ? window.sessionStorage : window.localStorage;
    remove(other, SESSION_KEY);
    if (!write(keep, SESSION_KEY, JSON.stringify(session))) { return null; }
    return session;
  }

  // ----- failed-attempt lock -----
  function readAttempts() {
    try {
      var data = JSON.parse(read(window.localStorage, ATTEMPT_KEY));
      if (data && typeof data.count === "number" && typeof data.lockedUntil === "number") { return data; }
    } catch (e) {}
    return { count: 0, lockedUntil: 0 };
  }

  function lockoutRemaining() {
    var data = readAttempts();
    var left = Math.ceil((data.lockedUntil - Date.now()) / 1000);
    if (left <= 0 && data.lockedUntil !== 0) { remove(window.localStorage, ATTEMPT_KEY); }
    return left > 0 ? left : 0;
  }

  function recordFailure() {
    var data = readAttempts();
    data.count += 1;
    if (data.count >= cfg.maxFailedAttempts) {
      data.lockedUntil = Date.now() + cfg.lockoutSeconds * 1000;
      data.count = 0;
    }
    write(window.localStorage, ATTEMPT_KEY, JSON.stringify(data));
  }

  function clearFailures() {
    remove(window.localStorage, ATTEMPT_KEY);
  }

  // ----- signing in -----
  function finishSignIn(info, email, remember) {
    var session = saveSession(info, remember);
    if (session === null) { return { ok: false, code: "storage" }; }
    clearFailures();
    if (remember) { write(window.localStorage, EMAIL_KEY, email); } else { remove(window.localStorage, EMAIL_KEY); }
    return { ok: true, session: session };
  }

  function demoSignIn(email, password, remember) {
    var account = findAccount(email);
    // Hash even when the account does not exist, so timing does not reveal which emails are real
    return hashPassword(password, account ? account.salt : DUMMY_SALT).then(function (hash) {
      var good = account !== null && safeEqual(hash, account.hash);
      if (!good) {
        recordFailure();
        return { ok: false, code: "invalid" };
      }
      return finishSignIn({ token: randomToken(), email: account.email, name: account.name, role: account.role }, account.email, remember);
    });
  }

  // Expected server reply on success: { "token": "...", "name": "...", "role": "...", "expiresAt": 1767225600000 (optional) }
  function apiSignIn(email, password, remember) {
    return fetch(cfg.apiLoginUrl, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      credentials: "include",
      body: JSON.stringify({ email: email, password: password })
    }).then(function (response) {
      if (response.status === 401 || response.status === 403) {
        recordFailure();
        return { ok: false, code: "invalid" };
      }
      if (!response.ok) { return { ok: false, code: "network" }; }
      return response.json().then(function (data) {
        if (!data || typeof data.token !== "string") { return { ok: false, code: "network" }; }
        return finishSignIn({ token: data.token, email: email, name: data.name || email, role: data.role || "", expiresAt: data.expiresAt }, email, remember);
      });
    }).catch(function () {
      return { ok: false, code: "network" };
    });
  }

  // Resolves to { ok: true, session } or { ok: false, code, seconds? }. The password is never stored.
  function signIn(email, password, remember) {
    email = String(email).trim().toLowerCase();
    var wait = lockoutRemaining();
    if (wait > 0) { return Promise.resolve({ ok: false, code: "locked", seconds: wait }); }

    var work = cfg.mode === "api" ? apiSignIn(email, password, remember) : demoSignIn(email, password, remember);
    // A short minimum wait keeps the loading state visible and slows down guessing
    return Promise.all([work.catch(function (error) {
      return { ok: false, code: error && error.message === "unsupported" ? "unsupported" : "network" };
    }), delay(700)]).then(function (parts) {
      var result = parts[0];
      if (!result.ok && result.code === "invalid") {
        var left = lockoutRemaining();
        if (left > 0) { return { ok: false, code: "locked", seconds: left }; }
      }
      return result;
    });
  }

  // Clears the session only. Incident records live under a different key and are never touched here.
  function signOut() {
    remove(window.sessionStorage, SESSION_KEY);
    remove(window.localStorage, SESSION_KEY);
    if (cfg.mode === "api" && cfg.apiLogoutUrl) {
      try { fetch(cfg.apiLogoutUrl, { method: "POST", credentials: "include", keepalive: true }); } catch (e) {}
    }
  }

  // ----- redirects and page protection -----
  function currentFile() {
    var name = window.location.pathname.split("/").pop();
    try { name = decodeURIComponent(name); } catch (e) {}
    return name === "" ? cfg.dashboardPage : name;
  }

  // Only allows a "next" page that is one of our own protected pages (stops open redirects)
  function safeNext(raw) {
    var match = typeof raw === "string" ? /^([A-Za-z0-9._-]+\.html)(#[A-Za-z0-9_-]+)?$/.exec(raw) : null;
    if (match && cfg.protectedPages.indexOf(match[1]) !== -1) { return raw; }
    return cfg.dashboardPage;
  }

  function redirectToLogin(reason) {
    var url = cfg.loginPage + "?reason=" + encodeURIComponent(reason);
    var file = currentFile();
    if (reason !== "loggedout" && cfg.protectedPages.indexOf(file) !== -1) {
      url += "&next=" + encodeURIComponent(file + window.location.hash);
    }
    window.location.replace(url);
  }

  function hidePage() {
    document.documentElement.style.visibility = "hidden";
  }

  function recheck(reason) {
    if (getSession() === null) {
      hidePage();
      redirectToLogin(reason);
    }
  }

  // Call this at the top of every protected page, before it draws anything.
  // Returns true when the visitor has a valid session.
  function requireSession() {
    if (getSession() === null) {
      hidePage();
      redirectToLogin("required");
      return false;
    }
    // Back button after logout: the browser may show a stored copy of the page
    window.addEventListener("pageshow", function (event) {
      if (event.persisted) { recheck("loggedout"); }
    });
    // Logout (or a new login) in another tab
    window.addEventListener("storage", function (event) {
      if (event.key === SESSION_KEY || event.key === null) { recheck("loggedout"); }
    });
    // Session timeout while the page stays open
    setInterval(function () { recheck("expired"); }, 15000);
    return true;
  }

  function rememberedEmail() {
    return read(window.localStorage, EMAIL_KEY) || "";
  }

  return {
    config: cfg,
    getSession: getSession,
    signIn: signIn,
    signOut: signOut,
    requireSession: requireSession,
    redirectToLogin: redirectToLogin,
    safeNext: safeNext,
    lockoutRemaining: lockoutRemaining,
    rememberedEmail: rememberedEmail,
    hashPassword: function (password, salt) { return hashPassword(password, salt); }
  };
})();

/* ---------------------------------------------------------------------
   CONNECTING A REAL AUTHENTICATION BACKEND
   1. Set FIRE_AUTH.mode to "api" and apiLoginUrl to your endpoint.
   2. The endpoint receives POST JSON { "email", "password" } over HTTPS and
      answers 200 with { "token", "name", "role", "expiresAt" } (expiresAt optional),
      or 401/403 for wrong details. Remove demoAccounts and demoHint.
   3. Best practice is for the server to also set an HttpOnly, Secure, SameSite
      session cookie, and to check that cookie on EVERY request for incident data.
      The token kept here only drives what this page shows; it is not a safeguard.
   4. Do the incident reads and writes (the localStorage code in script.js) through
      the same authenticated server instead of the browser.
   --------------------------------------------------------------------- */

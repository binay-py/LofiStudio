// License server for Lofi Loop Studio.
// Stripe Checkout takes the payment; this server issues a license key for each paid checkout and
// answers the extension's activate / validate / deactivate calls. No npm packages needed (Node 18+).
const http = require("http"), crypto = require("crypto"), fs = require("fs"), path = require("path");

// ---------- config (.env file next to this script, or real environment variables) ----------
const envFile = path.join(__dirname, ".env");
if (fs.existsSync(envFile)) for (const line of fs.readFileSync(envFile, "utf8").split(/\r?\n/)) {
  const m = line.match(/^\s*([A-Z0-9_]+)\s*=\s*(.*?)\s*$/);
  if (m && process.env[m[1]] === undefined) process.env[m[1]] = m[2].replace(/^["']|["']$/g, "");
}
const cfg = {
  port: +process.env.PORT || 8787,
  stripeKey: process.env.STRIPE_SECRET_KEY || "",            // sk_live_... or sk_test_...
  webhookSecret: process.env.STRIPE_WEBHOOK_SECRET || "",     // whsec_...
  priceId: process.env.STRIPE_PRICE_ID || "",                 // price_... of the pro product; empty = accept any paid checkout on this account
  limit: +process.env.ACTIVATION_LIMIT || 1,                  // browsers per key
  dataFile: process.env.DATA_FILE || path.join(__dirname, "licenses.json"),
  stripeApi: process.env.STRIPE_API_BASE || "https://api.stripe.com",
  trustProxy: process.env.TRUST_PROXY === "1",                // set to 1 behind nginx / a load balancer so rate limits use the real client address
  googleClientId: process.env.GOOGLE_CLIENT_ID || "",         // ...apps.googleusercontent.com; empty = sign-in switched off
  googleTokenInfo: process.env.GOOGLE_TOKENINFO_URL || "https://oauth2.googleapis.com/tokeninfo",
  loginDays: +process.env.LOGIN_DAYS || 60,                   // how long a sign-in lasts
  resendKey: process.env.RESEND_API_KEY || "",                // password reset emails (resend.com); empty = "forgot password" says it is not set up
  resendApi: process.env.RESEND_API_BASE || "https://api.resend.com",
  mailFrom: process.env.MAIL_FROM || "Lofi Loop Studio <no-reply@example.com>",
  siteUrl: process.env.SITE_URL || "",                        // the website's address, for links in emails, e.g. https://lofiloop.example
};

// ---------- storage: one json file, written atomically ----------
// { licenses: { KEY: { key, email, session, paymentIntent, created, status, owner, instances: [{ id, name, created }] } }, sessions: { checkoutId: KEY },
//   users: { googleId: { sub, email, name, picture, created, key } }, logins: { token: { sub, created } } }
let db = { licenses: {}, sessions: {} };
if (fs.existsSync(cfg.dataFile)) db = JSON.parse(fs.readFileSync(cfg.dataFile, "utf8"));
db.users = db.users || {}; db.logins = db.logins || {}; db.resets = db.resets || {};
function save() { const tmp = cfg.dataFile + ".tmp"; fs.writeFileSync(tmp, JSON.stringify(db, null, 1)); fs.renameSync(tmp, cfg.dataFile); }

// LOFI-XXXXX-XXXXX-XXXXX-XXXXX, 100 random bits, no look-alike characters
function newKey() {
  const abc = "ABCDEFGHJKMNPQRSTVWXYZ23456789", b = crypto.randomBytes(20); let s = "";
  for (let i = 0; i < 20; i++) s += abc[b[i] % abc.length];
  return "LOFI-" + s.match(/.{5}/g).join("-");
}
const norm = k => String(k || "").trim().toUpperCase();

// ---------- stripe ----------
// look the checkout up at stripe (never trust what the browser says), and issue one key per paid checkout
const issuing = new Map();
function issue(sessionId) {
  if (db.sessions[sessionId]) return Promise.resolve({ license: db.licenses[db.sessions[sessionId]] });
  if (!issuing.has(sessionId)) issuing.set(sessionId, issueOnce(sessionId).finally(() => issuing.delete(sessionId)));
  return issuing.get(sessionId);
}
async function issueOnce(sessionId) {
  const r = await fetch(`${cfg.stripeApi}/v1/checkout/sessions/${encodeURIComponent(sessionId)}?expand[]=line_items`, { headers: { Authorization: "Bearer " + cfg.stripeKey } });
  if (!r.ok) return { error: "checkout not found" };
  const s = await r.json();
  if (s.payment_status !== "paid") return { error: "payment not completed yet" };
  if (cfg.priceId && !(s.line_items?.data || []).some(i => i.price?.id === cfg.priceId)) return { error: "that checkout is for a different product" };
  if (db.sessions[sessionId]) return { license: db.licenses[db.sessions[sessionId]] };
  const key = newKey();
  db.licenses[key] = { key, email: s.customer_details?.email || s.customer_email || "", session: sessionId, paymentIntent: typeof s.payment_intent === "string" ? s.payment_intent : s.payment_intent?.id || "", created: new Date().toISOString(), status: "active", instances: [] };
  db.sessions[sessionId] = key; save();
  return { license: db.licenses[key] };
}
// stripe signs each webhook: header "t=<time>,v1=<hmac sha256 of 't.body' with the endpoint secret>"
function verifyWebhook(raw, header) {
  const parts = Object.fromEntries(String(header || "").split(",").map(p => p.split("=").map(x => x.trim())).filter(p => p.length === 2 && p[0] !== "v1"));
  const sigs = String(header || "").split(",").map(p => p.trim()).filter(p => p.startsWith("v1=")).map(p => p.slice(3));
  if (!cfg.webhookSecret || !parts.t || !sigs.length || Math.abs(Date.now() / 1000 - +parts.t) > 300) return false;
  const want = crypto.createHmac("sha256", cfg.webhookSecret).update(parts.t + "." + raw).digest();
  return sigs.some(s => { const got = Buffer.from(s, "hex"); return got.length === want.length && crypto.timingSafeEqual(got, want); });
}

// ---------- license calls from the extension ----------
function activate({ key, instance_name }) {
  const l = db.licenses[norm(key)], name = String(instance_name || "").slice(0, 120);
  if (!l) return { activated: false, error: "license key not found. check for typos, or contact support." };
  if (l.status !== "active") return { activated: false, error: "this key has been disabled (refunded or revoked)." };
  let inst = name && l.instances.find(i => i.name === name);     // same browser again: reuse its slot
  if (!inst) {
    if (l.instances.length >= cfg.limit) return { activated: false, error: `this key has reached its activation limit (${cfg.limit}). press "remove key" on the other browser first, or contact support.` };
    inst = { id: crypto.randomUUID(), name, created: new Date().toISOString() }; l.instances.push(inst); save();
  }
  return { activated: true, instance_id: inst.id };
}
function validate({ key, instance_id }) {
  const l = db.licenses[norm(key)];
  if (!l) return { valid: false, error: "license key not found" };
  if (l.status !== "active") return { valid: false, error: "license disabled" };
  if (!l.instances.some(i => i.id === instance_id)) return { valid: false, error: "this browser is not activated for that key" };
  return { valid: true };
}
function deactivate({ key, instance_id }) {
  const l = db.licenses[norm(key)]; if (!l) return { deactivated: false, error: "license key not found" };
  const n = l.instances.length; l.instances = l.instances.filter(i => i.id !== instance_id);
  if (l.instances.length !== n) save();
  return { deactivated: l.instances.length !== n };
}

// ---------- accounts: sign in with Google, and pro that follows the account to any browser ----------
// google hands the page a signed id token; google's tokeninfo endpoint checks the signature, and we check it was made for our app
async function verifyGoogle(credential) {
  if (!cfg.googleClientId || !credential) return null;
  const r = await fetch(cfg.googleTokenInfo + "?id_token=" + encodeURIComponent(String(credential)));
  if (!r.ok) return null;
  const c = await r.json();
  if (c.aud !== cfg.googleClientId || !["accounts.google.com", "https://accounts.google.com"].includes(c.iss) || +c.exp * 1000 < Date.now() || String(c.email_verified) !== "true" || !c.sub) return null;
  return c;
}
function userOf(token) {
  const s = db.logins[String(token || "")];
  if (!s) return null;
  if (Date.now() - Date.parse(s.created) > cfg.loginDays * 864e5) { delete db.logins[token]; save(); return null; }
  return db.users[s.sub] || null;
}
const proOf = u => !!(u && u.key && db.licenses[u.key] && db.licenses[u.key].status === "active");
const publicUser = u => ({ email: u.email, name: u.name, picture: u.picture, google: !!u.google, password: !!u.pw });
// put a license on an account: refused if it already belongs to a different account
function attach(u, key) {
  const l = db.licenses[norm(key)];
  if (!l) return { error: "license key not found. check for typos, or contact support." };
  if (l.status !== "active") return { error: "this key has been disabled (refunded or revoked)." };
  if (l.owner && l.owner !== u.sub) return { error: "this key belongs to another account." };
  l.owner = u.sub; u.key = l.key; save();
  return { ok: true, key: l.key };
}
// one account per email address. google proves the address; a password account made with an address that was never proven
// gives way when the real owner signs in with google (its password is dropped), so nobody can squat someone else's email
const emailKey = e => "email:" + String(e || "").trim().toLowerCase();
const findByEmail = e => { const k = emailKey(e); return db.users[k] || Object.values(db.users).find(u => emailKey(u.email) === k) || null; };
function session(u) {
  const token = crypto.randomBytes(32).toString("hex");
  db.logins[token] = { sub: u.sub, created: new Date().toISOString() }; save();
  return { token, user: publicUser(u), pro: proOf(u), key: proOf(u) ? u.key : null };
}
async function login({ credential }) {
  const c = await verifyGoogle(credential);
  if (!c) return { error: cfg.googleClientId ? "google sign-in could not be confirmed. try again." : "sign-in is not set up on this server." };
  let u = db.users[c.sub] || findByEmail(c.email);           // accounts made before email accounts existed are keyed by google id
  if (u && u.pw && !u.verified) delete u.pw;
  if (!u) u = db.users[emailKey(c.email)] = { sub: emailKey(c.email), created: new Date().toISOString(), key: null };
  Object.assign(u, { email: c.email, name: c.name || u.name || "", picture: c.picture || "", google: c.sub, verified: true });
  return session(u);
}
// ---------- email + password ----------
const scrypt = (pw, salt) => new Promise((res, rej) => crypto.scrypt(String(pw), salt, 64, (e, k) => e ? rej(e) : res(k)));
const okEmail = e => /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(String(e || "").trim()) && String(e).length <= 200;
async function signup({ name, email, password }) {
  if (!okEmail(email)) return { error: "enter a valid email address." };
  if (String(password || "").length < 8 || String(password).length > 200) return { error: "use a password of at least 8 characters." };
  const had = findByEmail(email);
  if (had) return { error: had.pw ? "an account with this email already exists. sign in instead." : "this email already signs in with google. use the google button." };
  const salt = crypto.randomBytes(16).toString("hex");
  const u = db.users[emailKey(email)] = { sub: emailKey(email), email: String(email).trim(), name: String(name || "").trim().slice(0, 80), picture: "",
    created: new Date().toISOString(), key: null, verified: false, pw: { salt, hash: (await scrypt(password, salt)).toString("hex") } };
  return session(u);
}
async function passwordLogin({ email, password }) {
  const u = findByEmail(email), wrong = { error: "wrong email or password." };
  if (!u || !u.pw) { await scrypt(String(password || ""), "x".repeat(32)); return u && !u.pw ? { error: "this email signs in with google. use the google button." } : wrong; }
  const got = await scrypt(password, u.pw.salt), want = Buffer.from(u.pw.hash, "hex");
  return got.length === want.length && crypto.timingSafeEqual(got, want) ? session(u) : wrong;
}
// forgotten password: a one-hour, one-use link by email (needs RESEND_API_KEY). the answer is the same whether or not the email has an account
async function forgot({ email }) {
  if (!cfg.resendKey || !cfg.siteUrl) return { ok: false, error: "password reset by email is not set up yet. sign in with google, or contact support." };
  const u = findByEmail(email);
  if (u && u.pw) {
    const token = crypto.randomBytes(32).toString("hex"); db.resets[token] = { sub: u.sub, created: Date.now() }; save();
    const link = cfg.siteUrl.replace(/\/$/, "") + "/studio.html?reset=" + token;
    await fetch(cfg.resendApi + "/emails", { method: "POST", headers: { Authorization: "Bearer " + cfg.resendKey, "Content-Type": "application/json" },
      body: JSON.stringify({ from: cfg.mailFrom, to: [u.email], subject: "Reset your Lofi Loop Studio password",
        html: `<p>Someone asked to reset the password for this email on Lofi Loop Studio.</p><p><a href="${esc(link)}">Choose a new password</a> (the link works once, for one hour).</p><p>If it wasn't you, ignore this email.</p>` }) }).catch(() => { });
  }
  return { ok: true };
}
async function reset({ token, password }) {
  const r = db.resets[String(token || "")];
  if (!r || Date.now() - r.created > 3600e3 || !db.users[r.sub]) return { error: "this reset link has expired. ask for a new one." };
  if (String(password || "").length < 8 || String(password).length > 200) return { error: "use a password of at least 8 characters." };
  const u = db.users[r.sub], salt = crypto.randomBytes(16).toString("hex");
  u.pw = { salt, hash: (await scrypt(password, salt)).toString("hex") }; u.verified = true; delete db.resets[token];
  for (const [t, s] of Object.entries(db.logins)) if (s.sub === u.sub) delete db.logins[t];      // a new password signs out everywhere else
  return session(u);
}

// ---------- http ----------
const hits = new Map(), perMinute = +process.env.RATE_LIMIT || 30;   // address -> [count, window start]: license and sign-in calls a minute per address
function limited(req) {
  const ip = (cfg.trustProxy && String(req.headers["x-forwarded-for"] || "").split(",")[0].trim()) || req.socket.remoteAddress || "?";
  const now = Date.now(), h = hits.get(ip);
  if (!h || now - h[1] > 60000) { hits.set(ip, [1, now]); if (hits.size > 5000) for (const [k, v] of hits) if (now - v[1] > 60000) hits.delete(k); return false; }
  return ++h[0] > perMinute;
}
const readBody = req => new Promise((res, rej) => { const c = []; let n = 0;
  req.on("data", d => { n += d.length; if (n > 1e6) { rej(new Error("too large")); req.destroy(); } else c.push(d); });
  req.on("end", () => res(Buffer.concat(c).toString("utf8"))); req.on("error", rej); });
const cors = { "Access-Control-Allow-Origin": "*", "Access-Control-Allow-Headers": "Content-Type", "Access-Control-Allow-Methods": "POST, OPTIONS" };   // no cookies are used: sign-in travels as a token in the request body
const json = (res, code, obj) => { res.writeHead(code, { "Content-Type": "application/json", ...cors }); res.end(JSON.stringify(obj)); };
const esc = s => String(s).replace(/[&<>"]/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]));
const page = (res, code, title, body) => { res.writeHead(code, { "Content-Type": "text/html; charset=utf-8", "Cache-Control": "no-store" });
  res.end(`<!doctype html><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>${esc(title)}</title>
<style>body{margin:0;min-height:100vh;display:grid;place-items:center;background:#d8d7d1;color:#26251f;font:15px/1.5 system-ui,sans-serif}
main{background:#151612;color:#f4ecd8;border-radius:6px;padding:28px;max-width:560px;margin:20px;font-family:ui-monospace,Consolas,monospace}
h1{margin:0 0 12px;font-size:20px;font-weight:400;color:#e9c46a}p{margin:0 0 12px}
code{display:block;font-size:19px;letter-spacing:.04em;color:#e9c46a;border:1px solid #7d6a3a;border-radius:4px;padding:12px;margin:14px 0;overflow-wrap:anywhere;user-select:all}
button{font:600 12px system-ui,sans-serif;letter-spacing:.08em;text-transform:uppercase;background:#e9c46a;color:#151612;border:0;border-radius:3px;padding:10px 14px;cursor:pointer}</style>
<main>${body}</main>`); };

const server = http.createServer(async (req, res) => {
  try {
    const url = new URL(req.url, "http://x");
    if (req.method === "OPTIONS") { res.writeHead(204, cors); return res.end(); }
    if (req.method === "GET" && url.pathname === "/health") return json(res, 200, { ok: true });

    // stripe sends the buyer here after paying: success url = https://your-server/thanks?session_id={CHECKOUT_SESSION_ID}
    if (req.method === "GET" && url.pathname === "/thanks") {
      const id = url.searchParams.get("session_id") || "";
      if (!/^cs_(test|live)_[A-Za-z0-9]+$/.test(id)) return page(res, 400, "Lofi Loop Studio", "<h1>That link is not valid.</h1><p>Open the link from your Stripe checkout again.</p>");
      const r = await issue(id);
      if (r.error) return page(res, 402, "Lofi Loop Studio", `<h1>No key yet.</h1><p>${esc(r.error)}. If you just paid, wait a few seconds and reload this page.</p>`);
      return page(res, 200, "Your Lofi Loop Studio pro key", `<h1>Thank you for supporting Lofi Loop Studio.</h1><p>This is your pro key. Keep it somewhere safe:</p><code id="k">${esc(r.license.key)}</code>
<p><button id="c">Copy key</button></p><p>Open Lofi Loop Studio, paste the key into the License key box and press Activate. It works on ${cfg.limit} browser${cfg.limit === 1 ? "" : "s"} at a time; press "remove key" there to move it.</p>
<script>document.getElementById("c").onclick=function(){navigator.clipboard.writeText(document.getElementById("k").textContent);this.textContent="Copied"}</script>`);
    }

    if (req.method === "POST" && url.pathname === "/webhook") {
      const raw = await readBody(req);
      if (!verifyWebhook(raw, req.headers["stripe-signature"])) return json(res, 400, { error: "bad signature" });
      const ev = JSON.parse(raw), o = ev.data?.object || {};
      if (ev.type === "checkout.session.completed" || ev.type === "checkout.session.async_payment_succeeded") {
        const r = await issue(o.id);
        if (r.error && r.error !== "payment not completed yet" && r.error !== "that checkout is for a different product") return json(res, 500, { error: r.error });   // stripe retries later
      }
      if (ev.type === "charge.refunded" && o.refunded && o.payment_intent) {      // full refund: the key stops working
        let changed = false; for (const l of Object.values(db.licenses)) if (l.paymentIntent === o.payment_intent && l.status === "active") { l.status = "disabled"; changed = true; }
        if (changed) save();
      }
      return json(res, 200, { received: true });
    }

    const call = { "/api/activate": activate, "/api/validate": validate, "/api/deactivate": deactivate }[url.pathname];
    const isClaim = url.pathname === "/api/claim", acct = { "/api/login": 1, "/api/me": 1, "/api/logout": 1, "/api/link": 1, "/api/signup": 1, "/api/password": 1, "/api/forgot": 1, "/api/reset": 1 }[url.pathname];
    if (req.method === "POST" && acct) {
      if (limited(req)) return json(res, 429, { error: "too many tries. wait a minute and try again." });
      let body; try { body = JSON.parse(await readBody(req)); } catch (_) { return json(res, 400, { error: "bad request" }); }
      if (!body || typeof body !== "object") return json(res, 400, { error: "bad request" });
      if (url.pathname === "/api/login") { const r = await login(body); return json(res, r.error ? 401 : 200, r); }
      if (url.pathname === "/api/signup") { const r = await signup(body); return json(res, r.error ? 400 : 200, r); }
      if (url.pathname === "/api/password") { const r = await passwordLogin(body); return json(res, r.error ? 401 : 200, r); }
      if (url.pathname === "/api/forgot") { const r = await forgot(body); return json(res, r.error ? 400 : 200, r); }
      if (url.pathname === "/api/reset") { const r = await reset(body); return json(res, r.error ? 400 : 200, r); }
      const u = userOf(body.token);
      if (url.pathname === "/api/logout") { if (db.logins[body.token]) { delete db.logins[body.token]; save(); } return json(res, 200, { ok: true }); }
      if (!u) return json(res, 401, { error: "signed out. sign in again." });
      if (url.pathname === "/api/me") return json(res, 200, { user: publicUser(u), pro: proOf(u), key: proOf(u) ? u.key : null });
      const r = attach(u, body.key);      // /api/link: a key bought before signing in moves onto the account
      return json(res, 200, r.error ? { linked: false, error: r.error } : { linked: true, pro: true, key: r.key });
    }
    if (req.method === "POST" && (call || isClaim)) {
      if (limited(req)) return json(res, 429, { error: "too many tries. wait a minute and try again." });
      let body; try { body = JSON.parse(await readBody(req)); } catch (_) { return json(res, 400, { error: "bad request" }); }
      if (!body || typeof body !== "object") return json(res, 400, { error: "bad request" });
      if (isClaim) {
        // website flow: stripe sends the buyer back to the studio with the checkout id. confirm the payment, issue the key
        // and activate that browser in one step, so the buyer never has to copy a key. the key is returned so the page can keep it.
        const id = String(body.session_id || "");
        if (!/^cs_(test|live)_[A-Za-z0-9]+$/.test(id)) return json(res, 200, { activated: false, error: "that payment link is not valid." });
        const r = await issue(id);
        if (r.error) return json(res, 200, { activated: false, error: r.error === "payment not completed yet" ? "the payment has not gone through yet. reload this page in a moment." : "we couldn't confirm that payment (" + r.error + ")." });
        // signed in: the purchase goes onto the account, and pro works on any browser they sign in to
        const u = body.token && userOf(body.token);
        if (u) { const t = attach(u, r.license.key); return json(res, 200, t.error ? { activated: false, error: t.error } : { activated: true, account: true, key: t.key }); }
        const a = activate({ key: r.license.key, instance_name: body.instance_name });
        return json(res, 200, a.activated ? { ...a, key: r.license.key } : a);
      }
      return json(res, 200, call(body));
    }
    json(res, 404, { error: "not found" });
  } catch (e) { console.error(e); if (!res.headersSent) json(res, 500, { error: "server error" }); else res.end(); }
});

if (require.main === module) {
  if (!cfg.stripeKey || !cfg.webhookSecret) { console.error("Set STRIPE_SECRET_KEY and STRIPE_WEBHOOK_SECRET (see .env.example)."); process.exit(1); }
  server.listen(cfg.port, process.env.HOST || undefined, () => console.log(`license server on port ${cfg.port}, ${Object.keys(db.licenses).length} key(s) on file, limit ${cfg.limit} browser(s) per key`));
}
module.exports = { server, cfg };
